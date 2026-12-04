use crate::tls_proxy::{
    apply_cert_rule_to_client_builder, apply_proxy_to_client_builder, ClientCertificateInput,
    ProxyConfigInput,
};
use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use reqwest::{redirect, Client, Method};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::watch;

const MAX_NATIVE_RESPONSE_BYTES: u64 = 10 * 1024 * 1024; // 10 MiB hard ceiling matching JS limit

pub struct NativeHttpManager {
    active_requests: Mutex<HashMap<String, watch::Sender<bool>>>,
}

impl Default for NativeHttpManager {
    fn default() -> Self {
        Self {
            active_requests: Mutex::new(HashMap::new()),
        }
    }
}

impl NativeHttpManager {
    pub fn cancel_all(&self) {
        if let Ok(mut guard) = self.active_requests.lock() {
            for (_, tx) in guard.drain() {
                let _ = tx.send(true);
            }
        }
    }

    fn register(&self, request_id: &str) -> Result<watch::Receiver<bool>, String> {
        let (tx, rx) = watch::channel(false);
        let mut guard = self
            .active_requests
            .lock()
            .map_err(|_| "Native HTTP manager lock poisoned.".to_string())?;
        guard.insert(request_id.to_string(), tx);
        Ok(rx)
    }

    fn remove(&self, request_id: &str) {
        if let Ok(mut guard) = self.active_requests.lock() {
            guard.remove(request_id);
        }
    }

    fn cancel(&self, request_id: &str) {
        if let Ok(mut guard) = self.active_requests.lock()
            && let Some(tx) = guard.remove(request_id)
        {
            let _ = tx.send(true);
        }
    }
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NativeHttpRequestInput {
    pub request_id: String,
    pub method: String,
    pub url: String,
    #[serde(default)]
    pub headers: Vec<(String, String)>,
    pub body_base64: Option<String>,
    #[serde(default)]
    pub ignore_ssl_errors: bool,
    pub timeout_ms: Option<u64>,
    pub proxy: Option<ProxyConfigInput>,
    pub client_cert: Option<ClientCertificateInput>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NativeHttpResponseOutput {
    pub status: u16,
    pub status_text: String,
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub body_base64: String,
}

fn validate_url_protocol(raw_url: &str) -> Result<url::Url, String> {
    let parsed = url::Url::parse(raw_url.trim())
        .map_err(|_| format!("The URL \"{raw_url}\" is invalid."))?;
    let scheme = parsed.scheme().to_ascii_lowercase();
    if scheme != "http" && scheme != "https" {
        return Err(format!("Blocked unsafe protocol \"{scheme}:\"."));
    }
    Ok(parsed)
}

#[tauri::command]
pub async fn native_http_fetch(
    manager: tauri::State<'_, NativeHttpManager>,
    input: NativeHttpRequestInput,
) -> Result<NativeHttpResponseOutput, String> {
    let request_id = input.request_id.trim().to_string();
    if request_id.is_empty() {
        return Err("Missing native requestId.".to_string());
    }

    let parsed_url = validate_url_protocol(&input.url)?;
    let method = Method::from_bytes(input.method.trim().to_ascii_uppercase().as_bytes())
        .map_err(|_| format!("Invalid HTTP method: {}", input.method))?;

    let timeout_ms = input.timeout_ms.unwrap_or(180_000).clamp(500, 300_000);
    let mut client_builder = Client::builder()
        .tcp_nodelay(true)
        .timeout(Duration::from_millis(timeout_ms))
        .connect_timeout(Duration::from_millis(timeout_ms.min(15_000)))
        .redirect(redirect::Policy::none());

    if input.ignore_ssl_errors {
        client_builder = client_builder
            .danger_accept_invalid_certs(true)
            .danger_accept_invalid_hostnames(true);
    }

    client_builder = apply_proxy_to_client_builder(client_builder, input.proxy.as_ref())?;
    if let Some(ref cert_rule) = input.client_cert {
        client_builder = apply_cert_rule_to_client_builder(client_builder, cert_rule)?;
    }

    let client = client_builder
        .build()
        .map_err(|e| format!("Failed to build TLS HTTP client: {e}"))?;

    let mut header_map = HeaderMap::new();
    for (k, v) in &input.headers {
        let name = k.trim();
        if name.is_empty() || name.eq_ignore_ascii_case("origin") && v.is_empty() {
            continue;
        }
        let h_name = HeaderName::from_bytes(name.as_bytes())
            .map_err(|_| format!("Invalid header name: {name}"))?;
        let h_val = HeaderValue::from_str(v)
            .map_err(|_| format!("Invalid header value for {name}"))?;
        header_map.append(h_name, h_val);
    }

    let mut req_builder = client.request(method.clone(), parsed_url.as_str()).headers(header_map);
    if let Some(ref b64) = input.body_base64
        && !matches!(method, Method::GET | Method::HEAD)
    {
        let decoded = BASE64
            .decode(b64.as_bytes())
            .map_err(|_| "Invalid base64 request body payload.".to_string())?;
        req_builder = req_builder.body(decoded);
    }

    let mut cancel_rx = manager.register(&request_id)?;
    let _cleanup = CleanupGuard {
        manager_ptr: Arc::new(RequestDropCleanup {
            req_id: request_id.clone(),
        }),
    };
    let _ = &_cleanup;

    let send_res = tokio::select! {
        res = req_builder.send() => res.map_err(|e| e.to_string()),
        _ = cancel_rx.changed() => Err("Request aborted.".to_string()),
    };

    let mut response = match send_res {
        Ok(r) => r,
        Err(err) => {
            manager.remove(&request_id);
            return Err(err);
        }
    };

    if method != Method::HEAD
        && let Some(content_len) = response.content_length()
        && content_len > MAX_NATIVE_RESPONSE_BYTES
    {
        manager.remove(&request_id);
        return Err(format!(
            "Response size ({content_len} bytes) exceeded the 10 MiB limit."
        ));
    }

    let status = response.status().as_u16();
    let status_text = response
        .status()
        .canonical_reason()
        .unwrap_or("")
        .to_string();
    let final_url = response.url().to_string();
    let resp_headers: Vec<(String, String)> = response
        .headers()
        .iter()
        .map(|(k, v)| (k.as_str().to_string(), String::from_utf8_lossy(v.as_bytes()).to_string()))
        .collect();

    let mut body_bytes = Vec::new();
    if method != Method::HEAD {
        loop {
            let chunk_res = tokio::select! {
                res = response.chunk() => res.map_err(|e| e.to_string()),
                _ = cancel_rx.changed() => Err("Request aborted.".to_string()),
            };
            match chunk_res {
                Ok(Some(chunk)) => {
                    if (body_bytes.len() as u64).saturating_add(chunk.len() as u64) > MAX_NATIVE_RESPONSE_BYTES {
                        manager.remove(&request_id);
                        return Err("Response size exceeded the 10 MiB limit.".to_string());
                    }
                    body_bytes.extend_from_slice(&chunk);
                }
                Ok(None) => break,
                Err(err) => {
                    manager.remove(&request_id);
                    return Err(err);
                }
            }
        }
    }

    manager.remove(&request_id);

    Ok(NativeHttpResponseOutput {
        status,
        status_text,
        url: final_url,
        headers: resp_headers,
        body_base64: BASE64.encode(&body_bytes),
    })
}

#[tauri::command]
pub fn native_http_cancel(
    manager: tauri::State<'_, NativeHttpManager>,
    request_id: String,
) {
    manager.cancel(request_id.trim());
}

struct RequestDropCleanup {
    #[allow(dead_code)]
    req_id: String,
}

struct CleanupGuard {
    #[allow(dead_code)]
    manager_ptr: Arc<RequestDropCleanup>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_non_http_protocols() {
        assert!(validate_url_protocol("file:///etc/passwd").is_err());
        assert!(validate_url_protocol("ftp://example.com").is_err());
        assert!(validate_url_protocol("https://httpbin.org/get").is_ok());
    }

    #[test]
    fn cancels_registered_requests_cleanly() {
        let mgr = NativeHttpManager::default();
        let rx1 = mgr.register("r1").unwrap();
        let rx2 = mgr.register("r2").unwrap();
        assert!(!*rx1.borrow());
        mgr.cancel("r1");
        assert!(*rx1.borrow());
        assert!(!*rx2.borrow());
        mgr.cancel_all();
        assert!(*rx2.borrow());
    }
}
