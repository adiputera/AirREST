use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::time::Duration;

#[cfg(any(target_os = "ios", test))]
pub const MIN_TIMEOUT_MS: u64 = 10_000;
#[cfg(any(target_os = "ios", test))]
pub const MAX_TIMEOUT_MS: u64 = 600_000;
#[cfg(any(target_os = "ios", test))]
pub const DEFAULT_TIMEOUT_MS: u64 = 300_000;
const MAX_URL_LEN: usize = 8 * 1024;
const MAX_SCHEME_LEN: usize = 128;
const MAX_FLOW_ID_LEN: usize = 128;

const RESERVED_SCHEMES: &[&str] = &["http", "https", "javascript", "data", "file", "about"];

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthenticatePayload {
    pub flow_id: Option<String>,
    pub url: String,
    pub callback_scheme: String,
    #[serde(default)]
    pub prefers_ephemeral: bool,
    pub timeout_ms: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WebAuthSessionRequest {
    pub flow_id: String,
    pub url: String,
    pub callback_scheme: String,
    pub prefers_ephemeral: bool,
    pub timeout: Duration,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WebAuthSessionResult {
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub callback_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

impl WebAuthSessionResult {
    pub fn captured(callback_url: String) -> Self {
        Self {
            status: "captured".to_owned(),
            callback_url: Some(callback_url),
            error: None,
        }
    }

    pub fn cancelled(error: Option<String>) -> Self {
        Self {
            status: "cancelled".to_owned(),
            callback_url: None,
            error,
        }
    }
}

/// Handle representing an in-flight platform authentication browser session.
pub trait WebAuthSessionHandle: Send {
    fn cancel(&self);
}

/// Generic platform contract for launching an interactive web authentication session.
/// Downstream forks and unit tests can supply alternative implementations without
/// changing the Tauri plugin command surface or session lifecycle manager.
pub trait WebAuthSessionLauncher: Send + Sync {
    fn start(
        &self,
        request: &WebAuthSessionRequest,
        on_complete: Box<dyn FnOnce(WebAuthSessionResult) + Send + 'static>,
    ) -> Result<Box<dyn WebAuthSessionHandle>, String>;
}

pub fn clamp_timeout_ms(timeout_ms: Option<u64>) -> u64 {
    timeout_ms
        .unwrap_or(DEFAULT_TIMEOUT_MS)
        .clamp(MIN_TIMEOUT_MS, MAX_TIMEOUT_MS)
}

pub fn validate_authorization_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_URL_LEN || trimmed.chars().any(char::is_control) {
        return Err("Invalid authorization URL.".to_owned());
    }
    let Some((scheme, rest)) = trimmed.split_once("://") else {
        return Err("Authorization URL must use http:// or https://.".to_owned());
    };
    let lower_scheme = scheme.to_ascii_lowercase();
    if (lower_scheme != "http" && lower_scheme != "https") || rest.trim().is_empty() {
        return Err("Authorization URL must use http:// or https://.".to_owned());
    }
    Ok(trimmed.to_owned())
}

pub fn validate_callback_scheme(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_SCHEME_LEN {
        return Err("Invalid callback URL scheme.".to_owned());
    }
    let mut chars = trimmed.chars();
    let Some(first) = chars.next() else {
        return Err("Invalid callback URL scheme.".to_owned());
    };
    if !first.is_ascii_alphabetic() {
        return Err("Callback URL scheme must start with an ASCII letter.".to_owned());
    }
    if !chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '.' | '-')) {
        return Err("Callback URL scheme contains unsupported characters.".to_owned());
    }
    let normalized = trimmed.to_ascii_lowercase();
    if RESERVED_SCHEMES.contains(&normalized.as_str()) {
        return Err(format!(
            "Callback URL scheme \"{normalized}\" is not supported for custom-scheme authentication sessions."
        ));
    }
    Ok(normalized)
}

pub fn normalize_flow_id(raw: Option<&str>) -> Result<String, String> {
    match raw.map(str::trim).filter(|s| !s.is_empty()) {
        Some(value) => {
            if value.len() > MAX_FLOW_ID_LEN || value.chars().any(char::is_control) {
                return Err("Invalid authentication flow identifier.".to_owned());
            }
            Ok(value.to_owned())
        }
        None => {
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            Ok(format!("ios_auth_{now}"))
        }
    }
}

pub fn validate_request(payload: AuthenticatePayload) -> Result<WebAuthSessionRequest, String> {
    Ok(WebAuthSessionRequest {
        flow_id: normalize_flow_id(payload.flow_id.as_deref())?,
        url: validate_authorization_url(&payload.url)?,
        callback_scheme: validate_callback_scheme(&payload.callback_scheme)?,
        prefers_ephemeral: payload.prefers_ephemeral,
        timeout: Duration::from_millis(clamp_timeout_ms(payload.timeout_ms)),
    })
}

struct ActiveSessionEntry {
    handle: Box<dyn WebAuthSessionHandle>,
}

pub struct WebAuthSessionManager {
    launcher: Arc<dyn WebAuthSessionLauncher>,
    sessions: Arc<Mutex<HashMap<String, ActiveSessionEntry>>>,
}

impl Clone for WebAuthSessionManager {
    fn clone(&self) -> Self {
        Self {
            launcher: Arc::clone(&self.launcher),
            sessions: Arc::clone(&self.sessions),
        }
    }
}

impl WebAuthSessionManager {
    pub fn new(launcher: Arc<dyn WebAuthSessionLauncher>) -> Self {
        Self {
            launcher,
            sessions: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn begin(
        &self,
        request: &WebAuthSessionRequest,
    ) -> Result<mpsc::Receiver<WebAuthSessionResult>, String> {
        // Cancel any previous session using the same flow_id before launching a replacement.
        self.cancel(Some(&request.flow_id));

        let (tx, rx) = mpsc::channel();
        let tx_cell = Arc::new(Mutex::new(Some(tx)));
        let completed = Arc::new(AtomicBool::new(false));
        let completed_for_cb = Arc::clone(&completed);
        let sessions_ref = Arc::clone(&self.sessions);
        let flow_id_for_cb = request.flow_id.clone();

        let on_complete: Box<dyn FnOnce(WebAuthSessionResult) + Send + 'static> =
            Box::new(move |result| {
                completed_for_cb.store(true, Ordering::SeqCst);
                if let Ok(mut guard) = sessions_ref.lock() {
                    guard.remove(&flow_id_for_cb);
                }
                if let Ok(mut tx_guard) = tx_cell.lock()
                    && let Some(sender) = tx_guard.take()
                {
                    let _ = sender.send(result);
                }
            });

        let handle = self.launcher.start(request, on_complete)?;
        if !completed.load(Ordering::SeqCst)
            && let Ok(mut guard) = self.sessions.lock()
        {
            guard.insert(request.flow_id.clone(), ActiveSessionEntry { handle });
        }
        Ok(rx)
    }

    pub fn cancel(&self, flow_id: Option<&str>) {
        let removed: Vec<ActiveSessionEntry> = match self.sessions.lock() {
            Ok(mut guard) => match flow_id.map(str::trim).filter(|s| !s.is_empty()) {
                Some(id) => guard.remove(id).into_iter().collect(),
                None => guard.drain().map(|(_, entry)| entry).collect(),
            },
            Err(_) => Vec::new(),
        };
        for entry in removed {
            entry.handle.cancel();
        }
    }

    #[cfg(test)]
    pub fn active_count(&self) -> usize {
        self.sessions.lock().map(|g| g.len()).unwrap_or(0)
    }
}

#[cfg(target_os = "ios")]
mod apple {
    use super::{WebAuthSessionHandle, WebAuthSessionLauncher, WebAuthSessionRequest, WebAuthSessionResult};
    use block2::RcBlock;
    use dispatch2::DispatchQueue;
    use objc2::rc::Retained;
    use objc2::runtime::{AnyObject, Bool, NSObject};
    use objc2::{ClassType, class, define_class, msg_send};
    use std::ffi::{CStr, CString};
    use std::os::raw::c_char;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex};

    const AS_ERROR_DOMAIN: &str = "com.apple.AuthenticationServices.WebAuthenticationSession";
    const AS_ERROR_CANCELED_LOGIN: isize = 1;

    unsafe fn nsstring_from_rust(value: &str) -> Option<Retained<AnyObject>> {
        let cstr = CString::new(value).ok()?;
        let obj: *mut AnyObject = unsafe { msg_send![class!(NSString), stringWithUTF8String: cstr.as_ptr()] };
        unsafe { Retained::retain(obj) }
    }

    unsafe fn rust_string_from_nsstring(obj: *mut AnyObject) -> Option<String> {
        if obj.is_null() {
            return None;
        }
        let ptr: *const c_char = unsafe { msg_send![obj, UTF8String] };
        if ptr.is_null() {
            return None;
        }
        Some(unsafe { CStr::from_ptr(ptr) }.to_string_lossy().into_owned())
    }

    unsafe fn find_key_window_from_scene(scene: *mut AnyObject) -> *mut AnyObject {
        if scene.is_null() {
            return std::ptr::null_mut();
        }
        let key_win: *mut AnyObject = unsafe { msg_send![scene, keyWindow] };
        if !key_win.is_null() {
            return key_win;
        }
        let windows: *mut AnyObject = unsafe { msg_send![scene, windows] };
        if windows.is_null() {
            return std::ptr::null_mut();
        }
        let count: usize = unsafe { msg_send![windows, count] };
        let mut first_win: *mut AnyObject = std::ptr::null_mut();
        for idx in 0..count {
            let win: *mut AnyObject = unsafe { msg_send![windows, objectAtIndex: idx] };
            if win.is_null() {
                continue;
            }
            if first_win.is_null() {
                first_win = win;
            }
            let is_key: Bool = unsafe { msg_send![win, isKeyWindow] };
            if is_key.as_bool() {
                return win;
            }
        }
        first_win
    }

    unsafe fn find_presentation_anchor() -> *mut AnyObject {
        let app: *mut AnyObject = unsafe { msg_send![class!(UIApplication), sharedApplication] };
        if app.is_null() {
            return std::ptr::null_mut();
        }
        let window_scene_cls = class!(UIWindowScene);
        let scenes: *mut AnyObject = unsafe { msg_send![app, connectedScenes] };
        if !scenes.is_null() {
            let all_scenes: *mut AnyObject = unsafe { msg_send![scenes, allObjects] };
            if !all_scenes.is_null() {
                let count: usize = unsafe { msg_send![all_scenes, count] };
                let mut fallback_win: *mut AnyObject = std::ptr::null_mut();
                for idx in 0..count {
                    let scene: *mut AnyObject = unsafe { msg_send![all_scenes, objectAtIndex: idx] };
                    if scene.is_null() {
                        continue;
                    }
                    let is_window_scene: Bool =
                        unsafe { msg_send![scene, isKindOfClass: window_scene_cls] };
                    if !is_window_scene.as_bool() {
                        continue;
                    }
                    let win = unsafe { find_key_window_from_scene(scene) };
                    if win.is_null() {
                        continue;
                    }
                    let activation_state: isize = unsafe { msg_send![scene, activationState] };
                    // UISceneActivationStateForegroundActive == 0
                    if activation_state == 0 {
                        return win;
                    }
                    if fallback_win.is_null() {
                        fallback_win = win;
                    }
                }
                if !fallback_win.is_null() {
                    return fallback_win;
                }
            }
        }
        let key_win: *mut AnyObject = unsafe { msg_send![app, keyWindow] };
        if !key_win.is_null() {
            return key_win;
        }
        let windows: *mut AnyObject = unsafe { msg_send![app, windows] };
        if !windows.is_null() {
            return unsafe { msg_send![windows, firstObject] };
        }
        std::ptr::null_mut()
    }

    define_class!(
        #[unsafe(super(NSObject))]
        #[name = "AirRestAuthPresentationContextProvider"]
        struct AirRestAuthPresentationContextProvider;

        impl AirRestAuthPresentationContextProvider {
            #[unsafe(method(presentationAnchorForWebAuthenticationSession:))]
            fn presentation_anchor(&self, _session: *mut AnyObject) -> *mut AnyObject {
                unsafe { find_presentation_anchor() }
            }
        }
    );

    impl AirRestAuthPresentationContextProvider {
        fn new() -> Retained<Self> {
            let obj: *mut Self = unsafe { msg_send![Self::class(), new] };
            unsafe { Retained::from_raw(obj) }
                .expect("failed to allocate AirRestAuthPresentationContextProvider")
        }
    }

    struct AppleSessionInner {
        session_ptr: usize,
        provider_ptr: usize,
    }

    // SAFETY: Objective-C calls to `cancel` and final `release` are always dispatched
    // onto `DispatchQueue::main()`, ensuring UIKit / AuthenticationServices thread affinity.
    unsafe impl Send for AppleSessionInner {}
    unsafe impl Sync for AppleSessionInner {}

    impl Drop for AppleSessionInner {
        fn drop(&mut self) {
            let session_ptr = self.session_ptr;
            let provider_ptr = self.provider_ptr;
            DispatchQueue::main().exec_async(move || unsafe {
                if session_ptr != 0 {
                    let obj = session_ptr as *mut AnyObject;
                    drop(Retained::from_raw(obj));
                }
                if provider_ptr != 0 {
                    let obj = provider_ptr as *mut AnyObject;
                    drop(Retained::from_raw(obj));
                }
            });
        }
    }

    struct AppleWebAuthSessionHandle {
        cancelled: Arc<AtomicBool>,
        inner: Arc<Mutex<Option<Arc<AppleSessionInner>>>>,
    }

    impl WebAuthSessionHandle for AppleWebAuthSessionHandle {
        fn cancel(&self) {
            self.cancelled.store(true, Ordering::SeqCst);
            let inner = self.inner.lock().ok().and_then(|mut g| g.take());
            if let Some(session_inner) = inner {
                DispatchQueue::main().exec_async(move || unsafe {
                    if session_inner.session_ptr != 0 {
                        let session = session_inner.session_ptr as *mut AnyObject;
                        let _: () = msg_send![session, cancel];
                    }
                });
            }
        }
    }

    pub struct AppleWebAuthSessionLauncher;

    impl WebAuthSessionLauncher for AppleWebAuthSessionLauncher {
        fn start(
            &self,
            request: &WebAuthSessionRequest,
            on_complete: Box<dyn FnOnce(WebAuthSessionResult) + Send + 'static>,
        ) -> Result<Box<dyn WebAuthSessionHandle>, String> {
            let url = request.url.clone();
            let callback_scheme = request.callback_scheme.clone();
            let prefers_ephemeral = request.prefers_ephemeral;
            let callback_cell = Arc::new(Mutex::new(Some(on_complete)));
            let cancelled = Arc::new(AtomicBool::new(false));
            let cancelled_for_main = Arc::clone(&cancelled);
            let inner_slot: Arc<Mutex<Option<Arc<AppleSessionInner>>>> =
                Arc::new(Mutex::new(None));
            let inner_for_main = Arc::clone(&inner_slot);

            DispatchQueue::main().exec_async(move || {
                let finish = |result: WebAuthSessionResult| {
                    if let Ok(mut guard) = callback_cell.lock()
                        && let Some(cb) = guard.take()
                    {
                        cb(result);
                    }
                };
                if cancelled_for_main.load(Ordering::SeqCst) {
                    finish(WebAuthSessionResult::cancelled(None));
                    return;
                }
                let fail = |msg: String| {
                    finish(WebAuthSessionResult::cancelled(Some(msg)));
                };

                unsafe {
                    let Some(ns_url_str) = nsstring_from_rust(&url) else {
                        fail("Invalid authorization URL.".to_owned());
                        return;
                    };
                    let ns_url_raw: *mut AnyObject =
                        msg_send![class!(NSURL), URLWithString: &*ns_url_str];
                    let Some(ns_url) = Retained::retain(ns_url_raw) else {
                        fail("Invalid authorization URL.".to_owned());
                        return;
                    };
                    let Some(ns_scheme) = nsstring_from_rust(&callback_scheme) else {
                        fail("Invalid callback URL scheme.".to_owned());
                        return;
                    };

                    let cb_for_block = Arc::clone(&callback_cell);
                    let block = RcBlock::new(
                        move |callback_url: *mut AnyObject, error: *mut AnyObject| {
                            let result = if !callback_url.is_null() {
                                let abs_str: *mut AnyObject =
                                    msg_send![callback_url, absoluteString];
                                match rust_string_from_nsstring(abs_str) {
                                    Some(url_str) => WebAuthSessionResult::captured(url_str),
                                    None => WebAuthSessionResult::cancelled(Some(
                                        "Failed to read authentication callback URL.".to_owned(),
                                    )),
                                }
                            } else if !error.is_null() {
                                let code: isize = msg_send![error, code];
                                let domain_obj: *mut AnyObject = msg_send![error, domain];
                                let domain = rust_string_from_nsstring(domain_obj).unwrap_or_default();
                                if domain == AS_ERROR_DOMAIN && code == AS_ERROR_CANCELED_LOGIN {
                                    WebAuthSessionResult::cancelled(None)
                                } else {
                                    let desc_obj: *mut AnyObject =
                                        msg_send![error, localizedDescription];
                                    let desc = rust_string_from_nsstring(desc_obj).unwrap_or_else(
                                        || "Authentication session failed.".to_owned(),
                                    );
                                    WebAuthSessionResult::cancelled(Some(desc))
                                }
                            } else {
                                WebAuthSessionResult::cancelled(None)
                            };

                            if let Ok(mut guard) = cb_for_block.lock()
                                && let Some(cb) = guard.take()
                            {
                                cb(result);
                            }
                        },
                    );

                    let alloc: *mut AnyObject =
                        msg_send![class!(ASWebAuthenticationSession), alloc];
                    let session_raw: *mut AnyObject = msg_send![
                        alloc,
                        initWithURL: &*ns_url,
                        callbackURLScheme: &*ns_scheme,
                        completionHandler: &*block
                    ];
                    let Some(session) = Retained::from_raw(session_raw) else {
                        fail("Failed to initialize authentication session.".to_owned());
                        return;
                    };

                    let provider = AirRestAuthPresentationContextProvider::new();
                    let provider_obj: *const AnyObject =
                        Retained::as_ptr(&provider).cast::<AnyObject>();
                    let _: () = msg_send![&*session, setPresentationContextProvider: provider_obj];
                    let _: () = msg_send![
                        &*session,
                        setPrefersEphemeralWebBrowserSession: Bool::new(prefers_ephemeral)
                    ];

                    let started: Bool = msg_send![&*session, start];
                    if !started.as_bool() {
                        fail("Could not start the iOS authentication browser session.".to_owned());
                        return;
                    }

                    let session_inner = Arc::new(AppleSessionInner {
                        session_ptr: Retained::into_raw(session) as usize,
                        provider_ptr: Retained::into_raw(provider) as usize,
                    });
                    if cancelled_for_main.load(Ordering::SeqCst) {
                        let _: () = msg_send![
                            session_inner.session_ptr as *mut AnyObject,
                            cancel
                        ];
                        finish(WebAuthSessionResult::cancelled(None));
                        return;
                    }
                    if let Ok(mut guard) = inner_for_main.lock() {
                        *guard = Some(session_inner);
                    }
                }
            });

            Ok(Box::new(AppleWebAuthSessionHandle {
                cancelled,
                inner: inner_slot,
            }))
        }
    }
}

#[cfg(target_os = "ios")]
pub use apple::AppleWebAuthSessionLauncher;

#[cfg(target_os = "ios")]
#[tauri::command(rename = "authenticate")]
pub async fn authenticate(
    payload: AuthenticatePayload,
    manager: tauri::State<'_, WebAuthSessionManager>,
) -> Result<WebAuthSessionResult, String> {
    let request = validate_request(payload)?;
    let flow_id = request.flow_id.clone();
    let timeout = request.timeout;
    let rx = manager.begin(&request)?;
    let manager_clone = manager.inner().clone();

    let result = tauri::async_runtime::spawn_blocking(move || match rx.recv_timeout(timeout) {
        Ok(outcome) => outcome,
        Err(mpsc::RecvTimeoutError::Timeout) => {
            manager_clone.cancel(Some(&flow_id));
            WebAuthSessionResult::cancelled(Some("Authentication session timed out.".to_owned()))
        }
        Err(mpsc::RecvTimeoutError::Disconnected) => {
            manager_clone.cancel(Some(&flow_id));
            WebAuthSessionResult::cancelled(Some(
                "Authentication session ended unexpectedly.".to_owned(),
            ))
        }
    })
    .await
    .map_err(|_| "Authentication session task failed.".to_owned())?;

    Ok(result)
}

#[cfg(target_os = "ios")]
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CancelPayload {
    pub flow_id: Option<String>,
}

#[cfg(target_os = "ios")]
#[tauri::command(rename = "cancel")]
pub fn cancel(
    payload: Option<CancelPayload>,
    manager: tauri::State<'_, WebAuthSessionManager>,
) {
    let flow_id = payload.and_then(|p| p.flow_id);
    manager.cancel(flow_id.as_deref());
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct MockHandle {
        cancels: Arc<AtomicUsize>,
        on_cancel: Option<Arc<Mutex<Option<Box<dyn FnOnce(WebAuthSessionResult) + Send>>>>>,
    }

    impl WebAuthSessionHandle for MockHandle {
        fn cancel(&self) {
            self.cancels.fetch_add(1, Ordering::SeqCst);
            if let Some(cell) = &self.on_cancel
                && let Ok(mut guard) = cell.lock()
                && let Some(cb) = guard.take()
            {
                cb(WebAuthSessionResult::cancelled(None));
            }
        }
    }

    struct MockLauncher {
        cancels: Arc<AtomicUsize>,
        mode: &'static str,
    }

    impl WebAuthSessionLauncher for MockLauncher {
        fn start(
            &self,
            request: &WebAuthSessionRequest,
            on_complete: Box<dyn FnOnce(WebAuthSessionResult) + Send + 'static>,
        ) -> Result<Box<dyn WebAuthSessionHandle>, String> {
            match self.mode {
                "capture" => {
                    let cb_url = format!("{}://callback?code=abc123", request.callback_scheme);
                    on_complete(WebAuthSessionResult::captured(cb_url));
                    Ok(Box::new(MockHandle {
                        cancels: Arc::clone(&self.cancels),
                        on_cancel: None,
                    }))
                }
                "pending" => Ok(Box::new(MockHandle {
                    cancels: Arc::clone(&self.cancels),
                    on_cancel: Some(Arc::new(Mutex::new(Some(on_complete)))),
                })),
                _ => Err("launcher error".to_owned()),
            }
        }
    }

    #[test]
    fn validates_authorization_url() {
        assert_eq!(
            validate_authorization_url(" https://example.com/auth?a=1 ").unwrap(),
            "https://example.com/auth?a=1"
        );
        assert!(validate_authorization_url("http://localhost:8080/auth").is_ok());
        assert!(validate_authorization_url("").is_err());
        assert!(validate_authorization_url("javascript:alert(1)").is_err());
        assert!(validate_authorization_url("file:///etc/passwd").is_err());
        assert!(validate_authorization_url("https://example.com/\nauth").is_err());
    }

    #[test]
    fn validates_callback_scheme() {
        assert_eq!(validate_callback_scheme("My.App+Auth-1").unwrap(), "my.app+auth-1");
        assert!(validate_callback_scheme("").is_err());
        assert!(validate_callback_scheme("1app").is_err());
        assert!(validate_callback_scheme("bad_scheme").is_err());
        assert!(validate_callback_scheme("https").is_err());
        assert!(validate_callback_scheme("http").is_err());
        assert!(validate_callback_scheme("javascript").is_err());
    }

    #[test]
    fn clamps_timeout_and_validates_flow_id() {
        assert_eq!(clamp_timeout_ms(None), DEFAULT_TIMEOUT_MS);
        assert_eq!(clamp_timeout_ms(Some(100)), MIN_TIMEOUT_MS);
        assert_eq!(clamp_timeout_ms(Some(999_999)), MAX_TIMEOUT_MS);
        assert_eq!(normalize_flow_id(Some(" flow-1 ")).unwrap(), "flow-1");
        assert!(normalize_flow_id(None).unwrap().starts_with("ios_auth_"));
        assert!(normalize_flow_id(Some("bad\nid")).is_err());
    }

    #[test]
    fn manager_captures_and_clears_session() {
        let cancels = Arc::new(AtomicUsize::new(0));
        let manager = WebAuthSessionManager::new(Arc::new(MockLauncher {
            cancels,
            mode: "capture",
        }));
        let req = validate_request(AuthenticatePayload {
            flow_id: Some("f1".to_owned()),
            url: "https://example.com/authorize".to_owned(),
            callback_scheme: "exampleapp".to_owned(),
            prefers_ephemeral: true,
            timeout_ms: Some(30_000),
        })
        .unwrap();

        let rx = manager.begin(&req).unwrap();
        let outcome = rx.recv_timeout(Duration::from_secs(1)).unwrap();
        assert_eq!(outcome.status, "captured");
        assert_eq!(
            outcome.callback_url.as_deref(),
            Some("exampleapp://callback?code=abc123")
        );
        assert_eq!(manager.active_count(), 0);
    }

    #[test]
    fn manager_cancels_active_and_replaces_duplicate_flow_id() {
        let cancels = Arc::new(AtomicUsize::new(0));
        let manager = WebAuthSessionManager::new(Arc::new(MockLauncher {
            cancels: Arc::clone(&cancels),
            mode: "pending",
        }));
        let req = validate_request(AuthenticatePayload {
            flow_id: Some("dup".to_owned()),
            url: "https://example.com/authorize".to_owned(),
            callback_scheme: "exampleapp".to_owned(),
            prefers_ephemeral: false,
            timeout_ms: None,
        })
        .unwrap();

        let rx1 = manager.begin(&req).unwrap();
        assert_eq!(manager.active_count(), 1);
        let rx2 = manager.begin(&req).unwrap();
        assert_eq!(cancels.load(Ordering::SeqCst), 1);
        assert_eq!(rx1.recv_timeout(Duration::from_secs(1)).unwrap().status, "cancelled");
        assert_eq!(manager.active_count(), 1);

        manager.cancel(Some("dup"));
        assert_eq!(cancels.load(Ordering::SeqCst), 2);
        assert_eq!(rx2.recv_timeout(Duration::from_secs(1)).unwrap().status, "cancelled");
        assert_eq!(manager.active_count(), 0);
    }

    #[test]
    fn manager_propagates_launcher_error() {
        let cancels = Arc::new(AtomicUsize::new(0));
        let manager = WebAuthSessionManager::new(Arc::new(MockLauncher {
            cancels,
            mode: "error",
        }));
        let req = validate_request(AuthenticatePayload {
            flow_id: Some("err".to_owned()),
            url: "https://example.com/authorize".to_owned(),
            callback_scheme: "exampleapp".to_owned(),
            prefers_ephemeral: false,
            timeout_ms: None,
        })
        .unwrap();

        assert_eq!(manager.begin(&req).unwrap_err(), "launcher error");
        assert_eq!(manager.active_count(), 0);
    }
}
