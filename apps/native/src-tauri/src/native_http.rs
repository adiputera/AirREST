use crate::ntlm_auth::{
    build_ntlm_type1_header, build_ntlm_type3_header, extract_ntlm_type2_from_headers,
    parse_ntlm_type2_bytes, NtlmConfigInput,
};
use crate::tls_proxy::{
    apply_cert_rule_to_client_builder, apply_proxy_to_client_builder, ClientCertificateInput,
    ProxyConfigInput,
};
use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use reqwest::{redirect, Client, Method};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;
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

    fn register(
        &self,
        request_id: &str,
    ) -> Result<(watch::Receiver<bool>, ActiveRequestGuard<'_>), String> {
        let (tx, rx) = watch::channel(false);
        let mut guard = self
            .active_requests
            .lock()
            .map_err(|_| "Native HTTP manager lock poisoned.".to_string())?;
        guard.insert(request_id.to_string(), tx);
        Ok((
            rx,
            ActiveRequestGuard {
                manager: self,
                request_id: request_id.to_string(),
            },
        ))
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
    pub ntlm: Option<NtlmConfigInput>,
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

    let mut client_builder = Client::builder()
        .tcp_nodelay(true)
        .redirect(redirect::Policy::none());

    match input.timeout_ms {
        Some(0) => {
            client_builder = client_builder.connect_timeout(Duration::from_millis(15_000));
        }
        Some(ms) => {
            let clamped = ms.clamp(500, 600_000);
            client_builder = client_builder
                .timeout(Duration::from_millis(clamped))
                .connect_timeout(Duration::from_millis(clamped.min(15_000)));
        }
        None => {
            let default_ms = 300_000;
            client_builder = client_builder
                .timeout(Duration::from_millis(default_ms))
                .connect_timeout(Duration::from_millis(15_000));
        }
    }

    if input.ignore_ssl_errors {
        client_builder = client_builder
            .danger_accept_invalid_certs(true)
            .danger_accept_invalid_hostnames(true);
    }
    if input.ntlm.is_some() {
        // NTLM authenticates the underlying TCP/TLS socket; require HTTP/1.1 keep-alive pool.
        client_builder = client_builder
            .http1_only()
            .pool_max_idle_per_host(1);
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
        if input.ntlm.is_some() && name.eq_ignore_ascii_case("authorization") {
            continue;
        }
        let h_name = HeaderName::from_bytes(name.as_bytes())
            .map_err(|_| format!("Invalid header name: {name}"))?;
        let h_val = HeaderValue::from_str(v)
            .map_err(|_| format!("Invalid header value for {name}"))?;
        header_map.append(h_name, h_val);
    }

    let decoded_body: Option<Vec<u8>> = if let Some(ref b64) = input.body_base64
        && !matches!(method, Method::GET | Method::HEAD)
    {
        Some(
            BASE64
                .decode(b64.as_bytes())
                .map_err(|_| "Invalid base64 request body payload.".to_string())?,
        )
    } else {
        None
    };

    let (mut cancel_rx, _active_guard) = manager.inner().register(&request_id)?;

    let mut response = if let Some(ref ntlm_cfg) = input.ntlm {
        let mut probe_headers = header_map.clone();
        let type1_val = HeaderValue::from_str(&build_ntlm_type1_header(ntlm_cfg))
            .map_err(|e| format!("Invalid NTLM Type 1 header: {e}"))?;
        probe_headers.insert(reqwest::header::AUTHORIZATION, type1_val);

        let probe_builder = client
            .request(method.clone(), parsed_url.as_str())
            .headers(probe_headers);
        let mut first_resp = tokio::select! {
            res = probe_builder.send() => res.map_err(|e| e.to_string()),
            _ = cancel_rx.changed() => Err("Request aborted.".to_string()),
        }?;

        if first_resp.status().as_u16() == 401
            && let Some(type2_bytes) = extract_ntlm_type2_from_headers(first_resp.headers())?
        {
            // Fully consume challenge body so Hyper returns the HTTP/1.1 connection to the pool.
            while first_resp.chunk().await.map_err(|e| e.to_string())?.is_some() {}

            let challenge = parse_ntlm_type2_bytes(&type2_bytes)?;
            let type3_val = HeaderValue::from_str(&build_ntlm_type3_header(ntlm_cfg, &challenge))
                .map_err(|e| format!("Invalid NTLM Type 3 header: {e}"))?;
            let mut auth_headers = header_map.clone();
            auth_headers.insert(reqwest::header::AUTHORIZATION, type3_val);

            let mut auth_builder = client
                .request(method.clone(), parsed_url.as_str())
                .headers(auth_headers);
            if let Some(ref body_vec) = decoded_body {
                auth_builder = auth_builder.body(body_vec.clone());
            }
            tokio::select! {
                res = auth_builder.send() => res.map_err(|e| e.to_string()),
                _ = cancel_rx.changed() => Err("Request aborted.".to_string()),
            }?
        } else {
            first_resp
        }
    } else {
        let mut req_builder = client
            .request(method.clone(), parsed_url.as_str())
            .headers(header_map);
        if let Some(body_vec) = decoded_body {
            req_builder = req_builder.body(body_vec);
        }

        tokio::select! {
            res = req_builder.send() => res.map_err(|e| e.to_string()),
            _ = cancel_rx.changed() => Err("Request aborted.".to_string()),
        }?
    };

    if method != Method::HEAD
        && let Some(content_len) = response.content_length()
        && content_len > MAX_NATIVE_RESPONSE_BYTES
    {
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
            let chunk = tokio::select! {
                res = response.chunk() => res.map_err(|e| e.to_string()),
                _ = cancel_rx.changed() => Err("Request aborted.".to_string()),
            }?;
            match chunk {
                Some(chunk) => {
                    if (body_bytes.len() as u64).saturating_add(chunk.len() as u64) > MAX_NATIVE_RESPONSE_BYTES {
                        return Err("Response size exceeded the 10 MiB limit.".to_string());
                    }
                    body_bytes.extend_from_slice(&chunk);
                }
                None => break,
            }
        }
    }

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

struct ActiveRequestGuard<'a> {
    manager: &'a NativeHttpManager,
    request_id: String,
}

impl Drop for ActiveRequestGuard<'_> {
    fn drop(&mut self) {
        self.manager.remove(&self.request_id);
    }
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
        let (rx1, _g1) = mgr.register("r1").unwrap();
        let (rx2, _g2) = mgr.register("r2").unwrap();
        assert!(!*rx1.borrow());
        mgr.cancel("r1");
        assert!(*rx1.borrow());
        assert!(!*rx2.borrow());
        mgr.cancel_all();
        assert!(*rx2.borrow());
    }

    #[test]
    fn active_request_guard_removes_entry_on_drop_and_early_return() {
        let mgr = NativeHttpManager::default();

        {
            let (_rx, _guard) = mgr.register("req-normal").unwrap();
            assert!(mgr.active_requests.lock().unwrap().contains_key("req-normal"));
        }
        assert!(!mgr.active_requests.lock().unwrap().contains_key("req-normal"));

        let early_err = (|| -> Result<(), String> {
            let (_rx, _guard) = mgr.register("req-early-err")?;
            assert!(mgr.active_requests.lock().unwrap().contains_key("req-early-err"));
            Err("simulated early failure".to_string())
        })();
        assert_eq!(early_err, Err("simulated early failure".to_string()));
        assert!(!mgr.active_requests.lock().unwrap().contains_key("req-early-err"));

        {
            let (rx, _guard) = mgr.register("req-cancel-then-drop").unwrap();
            mgr.cancel("req-cancel-then-drop");
            assert!(*rx.borrow());
            assert!(!mgr.active_requests.lock().unwrap().contains_key("req-cancel-then-drop"));
        }
        assert!(!mgr.active_requests.lock().unwrap().contains_key("req-cancel-then-drop"));
    }

    #[tokio::test]
    async fn performs_keep_alive_ntlm_handshake_with_post_body() {
        use std::io::{Read, Write};
        use std::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock NTLM listener");
        let addr = listener.local_addr().unwrap();

        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept keep-alive client");
            let mut req1_buf = [0u8; 4096];
            let n1 = stream.read(&mut req1_buf).expect("read Type 1");
            let req1_str = String::from_utf8_lossy(&req1_buf[..n1]);
            assert!(req1_str.contains("Authorization: NTLM ") || req1_str.contains("authorization: NTLM "));

            let mut type2 = vec![0u8; 48];
            type2[0..8].copy_from_slice(b"NTLMSSP\0");
            type2[8..12].copy_from_slice(&2u32.to_le_bytes());
            type2[20..24].copy_from_slice(&0x0000_0201u32.to_le_bytes());
            type2[24..32].copy_from_slice(&[1, 2, 3, 4, 5, 6, 7, 8]);
            let b64_t2 = BASE64.encode(type2);
            let resp1 = format!(
                "HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: NTLM {b64_t2}\r\nContent-Length: 4\r\n\r\nauth"
            );
            stream.write_all(resp1.as_bytes()).unwrap();
            stream.flush().unwrap();

            // Must arrive on the SAME TCP socket (Type 3 + POST body)
            let mut req2_buf = [0u8; 4096];
            let n2 = stream.read(&mut req2_buf).expect("read Type 3 on same socket");
            let req2_str = String::from_utf8_lossy(&req2_buf[..n2]);
            assert!(req2_str.contains("Authorization: NTLM TlRMTVNTUAAD") || req2_str.contains("authorization: NTLM TlRMTVNTUAAD"));
            assert!(req2_str.contains("hello-ntlm"));

            let resp2 = "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok";
            stream.write_all(resp2.as_bytes()).unwrap();
            stream.flush().unwrap();
        });

        let client = Client::builder().http1_only().pool_max_idle_per_host(1).build().unwrap();
        let ntlm_cfg = NtlmConfigInput {
            username: "jdoe".to_string(),
            password: "secret".to_string(),
            domain: Some("CORP".to_string()),
            workstation: Some("DEVBOX".to_string()),
        };
        let url = format!("http://{addr}/api/protected");
        let r1 = client
            .post(&url)
            .header(reqwest::header::AUTHORIZATION, build_ntlm_type1_header(&ntlm_cfg))
            .send()
            .await
            .expect("Type 1 send");
        assert_eq!(r1.status().as_u16(), 401);
        let t2_bytes = extract_ntlm_type2_from_headers(r1.headers()).unwrap().unwrap();
        let _ = r1.bytes().await.unwrap();
        let challenge = parse_ntlm_type2_bytes(&t2_bytes).unwrap();
        let r2 = client
            .post(&url)
            .header(reqwest::header::AUTHORIZATION, build_ntlm_type3_header(&ntlm_cfg, &challenge))
            .body("hello-ntlm")
            .send()
            .await
            .expect("Type 3 send");
        assert_eq!(r2.status().as_u16(), 200);
        assert_eq!(r2.text().await.unwrap(), "ok");
        server.join().unwrap();
    }
}
