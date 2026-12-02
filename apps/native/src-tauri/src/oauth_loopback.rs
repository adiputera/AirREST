use serde::Serialize;
use std::collections::HashMap;
use std::io::{ErrorKind, Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::oneshot;

const MIN_TIMEOUT_MS: u64 = 10_000;
const MAX_TIMEOUT_MS: u64 = 600_000;
const DEFAULT_TIMEOUT_MS: u64 = 300_000;
const MAX_REQUEST_BYTES: usize = 16 * 1024;

const DEFAULT_CSP: &str = "default-src 'none'; style-src 'unsafe-inline'";
const FRAGMENT_RELAY_CSP: &str = "default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-A//rnRSDSw6p7sDcM01bhko4ceC9Rf45s0YauIfzv4k='; connect-src 'self'";

const STATIC_SUCCESS_HTML: &str = r#"<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>AirREST Authorization Complete</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
  .card { background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 28px 32px; max-width: 420px; text-align: center; box-shadow: 0 20px 40px rgba(0,0,0,0.4); }
  h1 { font-size: 18px; margin: 0 0 10px; color: #34d399; }
  p { font-size: 14px; line-height: 1.5; color: #cbd5e1; margin: 0; }
</style>
</head>
<body>
  <div class="card">
    <h1>Authorization Complete</h1>
    <p>AirREST received the OAuth callback. You can close this browser tab and return to the application.</p>
  </div>
</body>
</html>"#;

const STATIC_FRAGMENT_HTML: &str = r#"<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>AirREST Authorization Complete</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
  .card { background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 28px 32px; max-width: 440px; text-align: center; box-shadow: 0 20px 40px rgba(0,0,0,0.4); }
  h1 { font-size: 18px; margin: 0 0 10px; color: #34d399; }
  p { font-size: 14px; line-height: 1.5; color: #cbd5e1; margin: 0; }
</style>
</head>
<body>
  <div class="card">
    <h1>Authorization Complete</h1>
    <p id="msg">Completing OAuth 2.0 authorization...</p>
  </div>
  <script>(function(){var h=window.location.hash||"";var s=document.getElementById("msg");if(h.length>1){fetch("/__oauth_fragment",{method:"POST",headers:{"Content-Type":"text/plain"},body:h}).then(function(r){if(!r.ok)throw new Error();if(s)s.textContent="AirREST received the OAuth token. You can close this browser tab and return to the application.";}).catch(function(){if(s)s.textContent="Could not send the OAuth token back to AirREST. Please copy this full URL and return to AirREST.";});}else{fetch("/__oauth_fragment",{method:"POST",headers:{"Content-Type":"text/plain"},body:""}).catch(function(){});if(s)s.textContent="No OAuth token or code was found in the redirect URL. Return to AirREST to inspect your configuration.";}})();</script>
</body>
</html>"#;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuthLoopbackPrepareResult {
    pub actual_callback_url: String,
    pub port: u16,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuthLoopbackWaitResult {
    pub status: String,
    pub callback_url: Option<String>,
    pub error: Option<String>,
}

struct PendingSession {
    listener: Option<TcpListener>,
    expected_path: String,
    actual_origin: String,
    capture_fragment: bool,
    cancel_tx: Option<oneshot::Sender<()>>,
}

#[derive(Default, Clone)]
pub struct OAuthLoopbackManager {
    sessions: Arc<Mutex<HashMap<String, PendingSession>>>,
}

impl OAuthLoopbackManager {
    pub fn cancel_all(&self) {
        if let Ok(mut guard) = self.sessions.lock() {
            for (_flow_id, mut session) in guard.drain() {
                if let Some(tx) = session.cancel_tx.take() {
                    let _ = tx.send(());
                }
            }
        }
    }

    pub fn prepare(
        &self,
        flow_id: &str,
        port: Option<u16>,
        path: Option<&str>,
        origin_host: Option<&str>,
        capture_fragment: bool,
    ) -> Result<OAuthLoopbackPrepareResult, String> {
        let clean_flow = flow_id.trim();
        if clean_flow.is_empty() || clean_flow.len() > 128 {
            return Err("Invalid OAuth loopback flow identifier.".to_owned());
        }

        let normalized_path = normalize_callback_path(path.unwrap_or("/"));
        let bind_port = port.unwrap_or(0);
        let listener = TcpListener::bind(("127.0.0.1", bind_port))
            .map_err(|err| format!("Failed to bind local OAuth callback port {bind_port}: {err}"))?;
        listener
            .set_nonblocking(true)
            .map_err(|err| format!("Failed to configure non-blocking OAuth listener: {err}"))?;
        let actual_port = listener
            .local_addr()
            .map_err(|err| format!("Failed to read bound OAuth callback port: {err}"))?
            .port();

        let host_label = match origin_host.map(str::trim) {
            Some("localhost") => "localhost",
            _ => "127.0.0.1",
        };
        let actual_origin = format!("http://{host_label}:{actual_port}");
        let actual_callback_url = format!("{actual_origin}{normalized_path}");

        if let Ok(mut guard) = self.sessions.lock() {
            if let Some(mut old) = guard.remove(clean_flow)
                && let Some(tx) = old.cancel_tx.take()
            {
                let _ = tx.send(());
            }
            guard.insert(
                clean_flow.to_owned(),
                PendingSession {
                    listener: Some(listener),
                    expected_path: normalized_path,
                    actual_origin: actual_origin.clone(),
                    capture_fragment,
                    cancel_tx: None,
                },
            );
        }

        Ok(OAuthLoopbackPrepareResult {
            actual_callback_url,
            port: actual_port,
        })
    }

    pub fn cancel(&self, flow_id: &str) {
        if let Ok(mut guard) = self.sessions.lock()
            && let Some(mut session) = guard.remove(flow_id.trim())
            && let Some(tx) = session.cancel_tx.take()
        {
            let _ = tx.send(());
        }
    }

    pub async fn wait(
        &self,
        flow_id: &str,
        timeout_ms: Option<u64>,
    ) -> Result<OAuthLoopbackWaitResult, String> {
        let clean_flow = flow_id.trim().to_owned();
        let (tx, mut rx) = oneshot::channel::<()>();

        let (listener, expected_path, actual_origin, capture_fragment) = {
            let mut guard = self
                .sessions
                .lock()
                .map_err(|_| "Failed to lock OAuth loopback state.".to_owned())?;
            let session = guard
                .get_mut(&clean_flow)
                .ok_or_else(|| "OAuth loopback listener was not prepared.".to_owned())?;
            let listener = session
                .listener
                .take()
                .ok_or_else(|| "OAuth loopback listener is already awaiting callback.".to_owned())?;
            session.cancel_tx = Some(tx);
            (
                listener,
                session.expected_path.clone(),
                session.actual_origin.clone(),
                session.capture_fragment,
            )
        };

        let clamped_ms = timeout_ms
            .unwrap_or(DEFAULT_TIMEOUT_MS)
            .clamp(MIN_TIMEOUT_MS, MAX_TIMEOUT_MS);
        let deadline = tokio::time::Instant::now() + Duration::from_millis(clamped_ms);
        let mut pending_callback_target: Option<String> = None;

        let result = loop {
            match listener.accept() {
                Ok((mut stream, _addr)) => {
                    if let Some(req) = read_http_request(&mut stream) {
                        let req_path = extract_path_without_query(&req.target);
                        if req.method.eq_ignore_ascii_case("GET")
                            && req_path != "/favicon.ico"
                            && callback_path_matches(&req_path, &expected_path)
                        {
                            if capture_fragment && !has_query_auth_signal(&req.target) {
                                pending_callback_target = Some(req.target);
                                write_http_response(
                                    &mut stream,
                                    "200 OK",
                                    "text/html; charset=utf-8",
                                    FRAGMENT_RELAY_CSP,
                                    STATIC_FRAGMENT_HTML,
                                );
                                continue;
                            }
                            write_http_response(
                                &mut stream,
                                "200 OK",
                                "text/html; charset=utf-8",
                                DEFAULT_CSP,
                                STATIC_SUCCESS_HTML,
                            );
                            let full_url = format!("{actual_origin}{}", req.target);
                            break OAuthLoopbackWaitResult {
                                status: "captured".to_owned(),
                                callback_url: Some(full_url),
                                error: None,
                            };
                        }
                        if req.method.eq_ignore_ascii_case("POST")
                            && req_path == "/__oauth_fragment"
                            && capture_fragment
                            && let Some(base_target) = pending_callback_target.take()
                        {
                            let raw_frag = req.body.trim();
                            let normalized_frag = if raw_frag.is_empty() {
                                String::new()
                            } else if raw_frag.starts_with('#') {
                                raw_frag.to_owned()
                            } else {
                                format!("#{raw_frag}")
                            };
                            write_http_response(
                                &mut stream,
                                "200 OK",
                                "application/json; charset=utf-8",
                                DEFAULT_CSP,
                                r#"{"ok":true}"#,
                            );
                            let full_url = format!("{actual_origin}{base_target}{normalized_frag}");
                            break OAuthLoopbackWaitResult {
                                status: "captured".to_owned(),
                                callback_url: Some(full_url),
                                error: None,
                            };
                        }
                    }
                    write_http_response(&mut stream, "404 Not Found", "text/plain; charset=utf-8", DEFAULT_CSP, "Not found");
                }
                Err(err) if err.kind() == ErrorKind::WouldBlock => {
                    tokio::select! {
                        _ = &mut rx => {
                            break OAuthLoopbackWaitResult {
                                status: "cancelled".to_owned(),
                                callback_url: None,
                                error: Some("OAuth 2.0 browser authorization was cancelled.".to_owned()),
                            };
                        }
                        _ = tokio::time::sleep_until(deadline) => {
                            break OAuthLoopbackWaitResult {
                                status: "cancelled".to_owned(),
                                callback_url: None,
                                error: Some("OAuth 2.0 loopback callback timed out.".to_owned()),
                            };
                        }
                        _ = tokio::time::sleep(Duration::from_millis(25)) => {}
                    }
                }
                Err(err) => {
                    break OAuthLoopbackWaitResult {
                        status: "cancelled".to_owned(),
                        callback_url: None,
                        error: Some(format!("OAuth loopback socket error: {err}")),
                    };
                }
            }
        };

        if let Ok(mut guard) = self.sessions.lock() {
            guard.remove(&clean_flow);
        }

        Ok(result)
    }
}

fn normalize_callback_path(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "/" {
        return "/".to_owned();
    }
    if trimmed.starts_with('/') {
        trimmed.to_owned()
    } else {
        format!("/{trimmed}")
    }
}

fn extract_path_without_query(target: &str) -> String {
    let no_frag = target.split('#').next().unwrap_or(target);
    let no_query = no_frag.split('?').next().unwrap_or(no_frag);
    if no_query.is_empty() {
        "/".to_owned()
    } else {
        no_query.to_owned()
    }
}

fn callback_path_matches(actual: &str, expected: &str) -> bool {
    if expected == "/" {
        return true;
    }
    let clean_expected = expected.trim_end_matches('/');
    let clean_actual = actual.trim_end_matches('/');
    clean_actual == clean_expected || clean_actual.starts_with(&format!("{clean_expected}/"))
}

fn has_query_auth_signal(target: &str) -> bool {
    let query = match target.split_once('?') {
        Some((_path, rest)) => rest.split('#').next().unwrap_or(rest),
        None => return false,
    };
    query.split('&').any(|pair| {
        let key = pair.split('=').next().unwrap_or("");
        matches!(key, "code" | "access_token" | "id_token" | "error")
    })
}

struct ParsedHttpRequest {
    method: String,
    target: String,
    body: String,
}

fn read_http_request(stream: &mut std::net::TcpStream) -> Option<ParsedHttpRequest> {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let mut buf = [0u8; MAX_REQUEST_BYTES];
    let mut total = 0usize;
    let mut header_end: Option<usize> = None;
    let mut expected_content_length: usize = 0;
    loop {
        match stream.read(&mut buf[total..]) {
            Ok(0) => break,
            Ok(n) => {
                total += n;
                if header_end.is_none()
                    && let Some(pos) = buf[..total].windows(4).position(|w| w == b"\r\n\r\n")
                {
                    let end = pos + 4;
                    header_end = Some(end);
                    if let Ok(hdrs) = std::str::from_utf8(&buf[..pos]) {
                        for line in hdrs.lines().skip(1) {
                            if let Some((k, v)) = line.split_once(':')
                                && k.trim().eq_ignore_ascii_case("content-length")
                                && let Ok(len) = v.trim().parse::<usize>()
                            {
                                expected_content_length = len.min(MAX_REQUEST_BYTES.saturating_sub(end));
                            }
                        }
                    }
                }
                if let Some(end) = header_end
                    && total >= end + expected_content_length
                {
                    break;
                }
                if total >= MAX_REQUEST_BYTES {
                    break;
                }
            }
            Err(_) => break,
        }
    }
    if total == 0 {
        return None;
    }
    let split_at = header_end.unwrap_or(total);
    let head = std::str::from_utf8(&buf[..split_at]).ok()?;
    let first_line = head.lines().next()?;
    let mut parts = first_line.split_whitespace();
    let method = parts.next()?.to_owned();
    if !method.eq_ignore_ascii_case("GET") && !method.eq_ignore_ascii_case("POST") {
        return None;
    }
    let target = parts.next()?;
    if !target.starts_with('/') {
        return None;
    }
    let body_end = split_at.saturating_add(expected_content_length).min(total);
    let body = if body_end > split_at {
        String::from_utf8_lossy(&buf[split_at..body_end]).into_owned()
    } else {
        String::new()
    };
    Some(ParsedHttpRequest {
        method,
        target: target.to_owned(),
        body,
    })
}

fn write_http_response(
    stream: &mut std::net::TcpStream,
    status: &str,
    content_type: &str,
    csp: &str,
    body: &str,
) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Security-Policy: {csp}\r\nX-Frame-Options: DENY\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}

#[tauri::command]
pub fn prepare_oauth_loopback(
    flow_id: String,
    port: Option<u16>,
    path: Option<String>,
    origin_host: Option<String>,
    capture_fragment: Option<bool>,
    manager: tauri::State<'_, OAuthLoopbackManager>,
) -> Result<OAuthLoopbackPrepareResult, String> {
    manager.prepare(
        &flow_id,
        port,
        path.as_deref(),
        origin_host.as_deref(),
        capture_fragment.unwrap_or(false),
    )
}

#[tauri::command]
pub async fn wait_oauth_loopback(
    flow_id: String,
    timeout_ms: Option<u64>,
    manager: tauri::State<'_, OAuthLoopbackManager>,
) -> Result<OAuthLoopbackWaitResult, String> {
    manager.wait(&flow_id, timeout_ms).await
}

#[tauri::command]
pub fn cancel_oauth_loopback(
    flow_id: String,
    manager: tauri::State<'_, OAuthLoopbackManager>,
) -> Result<(), String> {
    manager.cancel(&flow_id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpStream;

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn loopback_captures_callback_and_responds_with_csp_headers() {
        let manager = OAuthLoopbackManager::default();
        let prepared = manager
            .prepare("flow-1", None, Some("/oauth/callback"), Some("localhost"), false)
            .expect("prepare should bind ephemeral port");
        assert!(prepared.port > 0);
        assert!(prepared
            .actual_callback_url
            .starts_with(&format!("http://localhost:{}/oauth/callback", prepared.port)));

        let port = prepared.port;
        let wait_manager = manager.clone();
        let waiter = tokio::spawn(async move { wait_manager.wait("flow-1", Some(15_000)).await });

        let resp = tokio::task::spawn_blocking(move || {
            let mut client = TcpStream::connect(("127.0.0.1", port)).expect("connect loopback");
            client
                .write_all(b"GET /oauth/callback?code=abc123&state=xyz HTTP/1.1\r\nHost: localhost\r\n\r\n")
                .expect("send callback");
            let mut resp = String::new();
            client.read_to_string(&mut resp).expect("read http response");
            resp
        })
        .await
        .expect("blocking client join");

        assert!(resp.starts_with("HTTP/1.1 200 OK"));
        assert!(resp.contains("X-Frame-Options: DENY"));
        assert!(resp.contains("Content-Security-Policy: default-src 'none'"));
        assert!(resp.contains("Authorization Complete"));

        let wait_res = waiter.await.expect("join wait").expect("wait result");
        assert_eq!(wait_res.status, "captured");
        assert_eq!(
            wait_res.callback_url.as_deref(),
            Some(format!("http://localhost:{port}/oauth/callback?code=abc123&state=xyz").as_str())
        );
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn loopback_ignores_favicon_and_supports_cancellation() {
        let manager = OAuthLoopbackManager::default();
        let prepared = manager
            .prepare("flow-cancel", None, Some("/cb"), None, false)
            .expect("prepare should bind ephemeral port");

        let wait_manager = manager.clone();
        let waiter =
            tokio::spawn(async move { wait_manager.wait("flow-cancel", Some(15_000)).await });

        let port = prepared.port;
        let resp = tokio::task::spawn_blocking(move || {
            let mut client = TcpStream::connect(("127.0.0.1", port)).expect("connect for favicon");
            client
                .write_all(b"GET /favicon.ico HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")
                .expect("send favicon request");
            let mut resp = String::new();
            client.read_to_string(&mut resp).expect("read 404");
            resp
        })
        .await
        .expect("blocking favicon client join");
        assert!(resp.starts_with("HTTP/1.1 404 Not Found"));

        manager.cancel("flow-cancel");
        let wait_res = waiter.await.expect("join wait").expect("cancel wait");
        assert_eq!(wait_res.status, "cancelled");
        assert!(wait_res.callback_url.is_none());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn loopback_captures_implicit_fragment_via_post_relay() {
        let manager = OAuthLoopbackManager::default();
        let prepared = manager
            .prepare("flow-implicit", None, Some("/oauth/callback"), None, true)
            .expect("prepare should bind ephemeral port");
        let port = prepared.port;

        let wait_manager = manager.clone();
        let waiter =
            tokio::spawn(async move { wait_manager.wait("flow-implicit", Some(15_000)).await });

        let (get_resp, post_resp) = tokio::task::spawn_blocking(move || {
            let mut client1 = TcpStream::connect(("127.0.0.1", port)).expect("connect for GET");
            client1
                .write_all(b"GET /oauth/callback HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")
                .expect("send initial GET");
            let mut resp1 = String::new();
            client1.read_to_string(&mut resp1).expect("read fragment HTML");

            let body = "#access_token=imp_tok_123&token_type=Bearer&expires_in=3600&state=st1";
            let post_req = format!(
                "POST /__oauth_fragment HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: text/plain\r\nContent-Length: {}\r\n\r\n{}",
                body.len(),
                body
            );
            let mut client2 = TcpStream::connect(("127.0.0.1", port)).expect("connect for POST");
            client2.write_all(post_req.as_bytes()).expect("send fragment POST");
            let mut resp2 = String::new();
            client2.read_to_string(&mut resp2).expect("read fragment POST ack");
            (resp1, resp2)
        })
        .await
        .expect("blocking implicit relay join");

        assert!(get_resp.starts_with("HTTP/1.1 200 OK"));
        assert!(get_resp.contains("script-src 'sha256-A//rnRSDSw6p7sDcM01bhko4ceC9Rf45s0YauIfzv4k='"));
        assert!(post_resp.starts_with("HTTP/1.1 200 OK"));

        let wait_res = waiter.await.expect("join implicit wait").expect("wait result");
        assert_eq!(wait_res.status, "captured");
        assert_eq!(
            wait_res.callback_url.as_deref(),
            Some(
                format!(
                    "http://127.0.0.1:{port}/oauth/callback#access_token=imp_tok_123&token_type=Bearer&expires_in=3600&state=st1"
                )
                .as_str()
            )
        );
    }
}
