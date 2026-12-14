//! Variable interpolation, load-curve math, URL sanitization, attachment decoding, and OS limits.

use super::types::{
    DataFileReadMode, KeyValuePairInput, LoadProfileConfigInput, NativeRequestItemInput,
};
use crate::crypto_utils::{civil_utc_from_unix_secs, now_unix_secs};
use base64::Engine as _;
use std::borrow::Cow;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

static GLOBAL_COUNTER: AtomicU64 = AtomicU64::new(1);

pub(super) fn next_counter_id() -> u64 {
    GLOBAL_COUNTER.fetch_add(1, Ordering::Relaxed)
}

pub(super) fn now_wall_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn pseudo_random_u64() -> u64 {
    let mut x = now_wall_ms() ^ next_counter_id().wrapping_mul(0x9E37_79B9_7F4A_7C15);
    x ^= x >> 12;
    x ^= x << 25;
    x ^= x >> 27;
    x.wrapping_mul(0x2545_F491_4F6C_DD1D)
}

pub(super) fn pseudo_uuid_v4() -> String {
    let a = pseudo_random_u64();
    let b = pseudo_random_u64();
    let bytes: [u8; 16] = [
        (a >> 56) as u8,
        (a >> 48) as u8,
        (a >> 40) as u8,
        (a >> 32) as u8,
        (a >> 24) as u8,
        (a >> 16) as u8,
        (((a >> 8) as u8) & 0x0f) | 0x40,
        a as u8,
        (((b >> 56) as u8) & 0x3f) | 0x80,
        (b >> 48) as u8,
        (b >> 40) as u8,
        (b >> 32) as u8,
        (b >> 24) as u8,
        (b >> 16) as u8,
        (b >> 8) as u8,
        b as u8,
    ];
    format!(
        "{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        bytes[0], bytes[1], bytes[2], bytes[3],
        bytes[4], bytes[5], bytes[6], bytes[7],
        bytes[8], bytes[9], bytes[10], bytes[11],
        bytes[12], bytes[13], bytes[14], bytes[15]
    )
}

pub(super) fn iso_timestamp_from_secs(secs: u64) -> String {
    let dt = civil_utc_from_unix_secs(secs);
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.000Z",
        dt.year, dt.month, dt.day, dt.hour, dt.min, dt.sec
    )
}

fn resolve_dynamic_variable_rust(key: &str) -> Option<String> {
    const FIRST_NAMES: &[&str] = &[
        "Alex", "Jordan", "Taylor", "Morgan", "Casey", "Riley", "Quinn", "Avery", "Sam", "Jamie",
        "Drew", "Parker",
    ];
    const LAST_NAMES: &[&str] = &[
        "Smith", "Johnson", "Brown", "Lee", "Garcia", "Miller", "Davis", "Wilson", "Martinez",
        "Anderson", "Thomas", "Moore",
    ];
    const WORDS: &[&str] = &[
        "alpha", "beacon", "cobalt", "delta", "ember", "falcon", "glacier", "horizon", "nimbus",
        "orbit", "prism", "quartz",
    ];
    const CITIES: &[&str] = &[
        "Austin", "Seattle", "Denver", "Toronto", "London", "Berlin", "Tokyo", "Sydney", "Dublin",
        "Singapore",
    ];
    const COUNTRIES: &[&str] = &[
        "United States", "Canada", "United Kingdom", "Germany", "Japan", "Australia",
        "Singapore", "Netherlands",
    ];

    match key {
        "$guid" | "$randomUUID" => Some(pseudo_uuid_v4()),
        "$timestamp" => Some(now_unix_secs().to_string()),
        "$isoTimestamp" => Some(iso_timestamp_from_secs(now_unix_secs())),
        "$randomInt" => Some(((pseudo_random_u64() % 1000) + 1).to_string()),
        "$randomBoolean" => Some(if pseudo_random_u64().is_multiple_of(2) {
            "true"
        } else {
            "false"
        }.to_string()),
        "$randomAlphaNumeric" => {
            const CHARS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
            let mut out = String::with_capacity(16);
            for _ in 0..16 {
                let idx = (pseudo_random_u64() as usize) % CHARS.len();
                out.push(CHARS[idx] as char);
            }
            Some(out)
        }
        "$randomHexColor" => Some(format!("#{:06x}", (pseudo_random_u64() & 0xff_ffff) as u32)),
        "$randomIP" => Some(format!(
            "{}.{}.{}.{}",
            (pseudo_random_u64() % 223) + 1,
            pseudo_random_u64() % 256,
            pseudo_random_u64() % 256,
            (pseudo_random_u64() % 254) + 1,
        )),
        "$randomFirstName" => {
            Some(FIRST_NAMES[(pseudo_random_u64() as usize) % FIRST_NAMES.len()].to_string())
        }
        "$randomLastName" => {
            Some(LAST_NAMES[(pseudo_random_u64() as usize) % LAST_NAMES.len()].to_string())
        }
        "$randomFullName" => Some(format!(
            "{} {}",
            FIRST_NAMES[(pseudo_random_u64() as usize) % FIRST_NAMES.len()],
            LAST_NAMES[(pseudo_random_u64() as usize) % LAST_NAMES.len()],
        )),
        "$randomUserName" => Some(format!(
            "{}_{}{}",
            FIRST_NAMES[(pseudo_random_u64() as usize) % FIRST_NAMES.len()].to_ascii_lowercase(),
            LAST_NAMES[(pseudo_random_u64() as usize) % LAST_NAMES.len()].to_ascii_lowercase(),
            (pseudo_random_u64() % 90) + 10,
        )),
        "$randomEmail" => Some(format!(
            "{}.{}{}@example.com",
            FIRST_NAMES[(pseudo_random_u64() as usize) % FIRST_NAMES.len()].to_ascii_lowercase(),
            LAST_NAMES[(pseudo_random_u64() as usize) % LAST_NAMES.len()].to_ascii_lowercase(),
            (pseudo_random_u64() % 900) + 100,
        )),
        "$randomPhoneNumber" => Some(format!(
            "+1-{}-{}-{}",
            (pseudo_random_u64() % 800) + 200,
            (pseudo_random_u64() % 900) + 100,
            (pseudo_random_u64() % 9000) + 1000,
        )),
        "$randomWord" => Some(WORDS[(pseudo_random_u64() as usize) % WORDS.len()].to_string()),
        "$randomCity" => Some(CITIES[(pseudo_random_u64() as usize) % CITIES.len()].to_string()),
        "$randomCountry" => {
            Some(COUNTRIES[(pseudo_random_u64() as usize) % COUNTRIES.len()].to_string())
        }
        "$randomUrl" => Some(format!(
            "https://example.com/{}/{}",
            WORDS[(pseudo_random_u64() as usize) % WORDS.len()],
            (pseudo_random_u64() % 9000) + 1000,
        )),
        "$randomDatePast" => {
            let days = (pseudo_random_u64() % 365) + 1;
            let ts = now_unix_secs().saturating_sub(days * 86_400);
            Some(iso_timestamp_from_secs(ts))
        }
        "$randomDateFuture" => {
            let days = (pseudo_random_u64() % 365) + 1;
            let ts = now_unix_secs().saturating_add(days * 86_400);
            Some(iso_timestamp_from_secs(ts))
        }
        "$randomPrice" => {
            let cents = (pseudo_random_u64() % 99_900) + 100;
            Some(format!("{}.{:02}", cents / 100, cents % 100))
        }
        _ => None,
    }
}

pub(crate) fn interpolate_variables(input: &str, vars: &HashMap<String, String>) -> String {
    if input.is_empty() || !input.contains("{{") {
        return input.to_string();
    }
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find("{{") {
        out.push_str(&rest[..start]);
        let after_open = &rest[start + 2..];
        if let Some(end) = after_open.find("}}") {
            let token = &after_open[..end];
            if token.contains('{') || token.contains('}') {
                out.push_str("{{");
                rest = after_open;
                continue;
            }
            let key = token.trim();
            if key.starts_with('$')
                && let Some(dyn_val) = resolve_dynamic_variable_rust(key)
            {
                out.push_str(&dyn_val);
                rest = &after_open[end + 2..];
                continue;
            }
            if let Some(val) = vars.get(key) {
                out.push_str(val);
            } else {
                out.push_str("{{");
                out.push_str(token);
                out.push_str("}}");
            }
            rest = &after_open[end + 2..];
        } else {
            out.push_str(&rest[start..]);
            rest = "";
            break;
        }
    }
    out.push_str(rest);
    out
}

pub(super) fn strip_json_comments(input: &str) -> String {
    if !input.contains("//") && !input.contains("/*") {
        return input.to_string();
    }
    let chars: Vec<char> = input.chars().collect();
    let len = chars.len();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    let mut in_string = false;
    let mut quote = '"';
    let mut escaped = false;
    let mut in_line_comment = false;
    let mut in_block_comment = false;

    while i < len {
        let ch = chars[i];
        let next = if i + 1 < len { Some(chars[i + 1]) } else { None };
        if in_line_comment {
            if ch == '\n' || ch == '\r' {
                in_line_comment = false;
                out.push(ch);
            }
            i += 1;
            continue;
        }
        if in_block_comment {
            if ch == '*' && next == Some('/') {
                in_block_comment = false;
                i += 2;
            } else {
                if ch == '\n' || ch == '\r' {
                    out.push(ch);
                }
                i += 1;
            }
            continue;
        }
        if in_string {
            out.push(ch);
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == quote {
                in_string = false;
            }
            i += 1;
            continue;
        }
        if ch == '"' || ch == '\'' {
            in_string = true;
            quote = ch;
            out.push(ch);
            i += 1;
            continue;
        }
        if ch == '/' && next == Some('/') {
            in_line_comment = true;
            i += 2;
            continue;
        }
        if ch == '/' && next == Some('*') {
            in_block_comment = true;
            i += 2;
            continue;
        }
        out.push(ch);
        i += 1;
    }
    out
}

pub(super) fn substitute_path_vars(
    raw_url: &str,
    path_vars: &[KeyValuePairInput],
    vars: &HashMap<String, String>,
) -> String {
    if path_vars.is_empty() {
        return raw_url.to_string();
    }
    let mut result = raw_url.to_string();
    for pv in path_vars {
        if !pv.enabled {
            continue;
        }
        let key = pv.key.trim();
        if key.is_empty() {
            continue;
        }
        let val = interpolate_variables(&pv.value, vars);
        let pattern = format!(":{}", key);
        let mut rebuilt = String::with_capacity(result.len());
        let mut idx = 0;
        while let Some(pos) = result[idx..].find(&pattern) {
            let abs = idx + pos;
            let before_ok = abs == 0 || result.as_bytes()[abs - 1] == b'/';
            let after_idx = abs + pattern.len();
            let after_ok = after_idx >= result.len()
                || matches!(result.as_bytes()[after_idx], b'/' | b'?' | b'#');
            if before_ok && after_ok {
                rebuilt.push_str(&result[idx..abs]);
                rebuilt.push_str(&val);
                idx = after_idx;
            } else {
                rebuilt.push_str(&result[idx..abs + 1]);
                idx = abs + 1;
            }
        }
        rebuilt.push_str(&result[idx..]);
        result = rebuilt;
    }
    result
}

pub(crate) fn get_duration_seconds(profile: &LoadProfileConfigInput) -> u32 {
    let raw = profile.duration_value.max(1);
    if profile.duration_unit == "minutes" {
        (raw.saturating_mul(60)).min(3600)
    } else {
        raw.clamp(5, 3600)
    }
}

pub(crate) fn get_target_vus_at_time(profile: &LoadProfileConfigInput, elapsed_sec: f64) -> u32 {
    let duration_sec = get_duration_seconds(profile) as f64;
    let norm = (elapsed_sec.clamp(0.0, duration_sec)) / duration_sec.max(1.0);
    let peak_u32 = profile.virtual_users.max(1);
    let peak = peak_u32 as f64;
    let base = (profile.base_load as f64).min((peak - 1.0).max(0.0));

    if profile.profile == "staircase" && !profile.staircase_steps.is_empty() {
        const MIN_STEP_SEC: f64 = 5.0;
        const MAX_STEPS: usize = 60;
        let safe_dur = duration_sec.max(MIN_STEP_SEC);
        let max_steps = ((safe_dur / MIN_STEP_SEC).floor() as usize).clamp(1, MAX_STEPS);
        let target_count = profile.staircase_steps.len().clamp(1, max_steps);
        let min_step_gap = (MIN_STEP_SEC / safe_dur).min(1.0);

        let mut normalized: Vec<(f64, u32)> = profile
            .staircase_steps
            .iter()
            .take(target_count)
            .enumerate()
            .map(|(idx, step)| {
                let end = if step.end_norm.is_finite() {
                    step.end_norm
                } else {
                    (idx + 1) as f64 / target_count as f64
                };
                (end, step.virtual_users.min(peak_u32))
            })
            .collect();

        if normalized.len() == 1 {
            return normalized[0].1;
        }
        let len = normalized.len();
        for i in 0..(len - 1) {
            let prev = if i == 0 { 0.0 } else { normalized[i - 1].0 };
            let min_bound = prev + min_step_gap;
            let max_bound = (1.0 - ((len - 1 - i) as f64) * min_step_gap).max(min_bound);
            normalized[i].0 = normalized[i].0.clamp(min_bound, max_bound);
        }
        normalized[len - 1].0 = 1.0;

        for (end_norm, vus) in &normalized {
            if norm <= *end_norm + 1e-9 {
                return *vus;
            }
        }
        return normalized.last().map(|s| s.1).unwrap_or(peak_u32);
    }

    let min_gap = (1.0 / duration_sec.max(1.0)).clamp(0.02, 0.08);
    let default_handles: Vec<f64> = match profile.profile.as_str() {
        "ramp_up" => vec![0.3],
        "spike" => vec![0.45, 0.5, 0.7833],
        "peak" => vec![0.25, 0.35, 0.7, 0.82],
        "staircase" => vec![0.25, 0.5, 0.75],
        _ => vec![],
    };

    let mut handles = match profile.handles.get(&profile.profile) {
        Some(h) if h.len() == default_handles.len() => h.clone(),
        _ => default_handles.clone(),
    };
    for i in 0..handles.len() {
        let min_b = if i == 0 { min_gap } else { handles[i - 1] + min_gap };
        let max_b = 1.0 - ((handles.len() - i) as f64) * min_gap;
        handles[i] = handles[i].clamp(min_b, max_b);
    }

    let pts: Vec<(f64, f64)> = match profile.profile.as_str() {
        "ramp_up" => vec![(0.0, base), (handles[0], peak), (1.0, peak)],
        "spike" => vec![
            (0.0, base),
            (handles[0], base),
            (handles[1], peak),
            (handles[2], base),
            (1.0, base),
        ],
        "peak" => vec![
            (0.0, base),
            (handles[0], base),
            (handles[1], peak),
            (handles[2], peak),
            (handles[3], base),
            (1.0, base),
        ],
        "staircase" => {
            let s1 = (base + (peak - base) * 0.33).round().max(base + 1.0).min(peak);
            let s2 = (base + (peak - base) * 0.66).round().max(s1).min(peak);
            vec![
                (0.0, s1),
                (handles[0], s1),
                (handles[0], s2),
                (handles[1], s2),
                (handles[1], peak),
                (handles[2], peak),
                (handles[2], base),
                (1.0, base),
            ]
        }
        _ => vec![(0.0, peak), (1.0, peak)],
    };

    if norm <= pts[0].0 {
        return pts[0].1.round().max(0.0) as u32;
    }
    for i in 1..pts.len() {
        let (x0, y0) = pts[i - 1];
        let (x1, y1) = pts[i];
        if norm <= x1 {
            let span = x1 - x0;
            if span <= 1e-9 {
                continue;
            }
            let t = (norm - x0) / span;
            return (y0 + (y1 - y0) * t).round().max(0.0) as u32;
        }
    }
    pts.last().map(|p| p.1.round().max(0.0) as u32).unwrap_or(1)
}

#[derive(Clone)]
pub(super) struct DecodedAttachments {
    pub(super) binary: Option<Vec<u8>>,
    pub(super) form_files: HashMap<String, (String, String, Vec<u8>)>,
}

pub(super) fn decode_item_attachments(
    item: &NativeRequestItemInput,
) -> Result<DecodedAttachments, String> {
    let binary = match &item.binary_base64 {
        Some(b64) if !b64.is_empty() => Some(
            base64::engine::general_purpose::STANDARD
                .decode(b64)
                .map_err(|e| format!("Invalid binary attachment for {}: {}", item.name, e))?,
        ),
        _ => None,
    };

    let mut form_files = HashMap::new();
    for (id, payload) in &item.form_attachments {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(&payload.bytes_base64)
            .map_err(|e| format!("Invalid form attachment for {}: {}", item.name, e))?;
        form_files.insert(
            id.clone(),
            (payload.file_name.clone(), payload.mime_type.clone(), bytes),
        );
    }

    Ok(DecodedAttachments { binary, form_files })
}

pub(super) fn normalize_url_and_path(
    raw_url: &str,
    path_vars: &[KeyValuePairInput],
    vars: &HashMap<String, String>,
) -> String {
    let mut url = interpolate_variables(raw_url.trim(), vars);
    url = substitute_path_vars(&url, path_vars, vars);

    let has_scheme = url
        .split_once("://")
        .map(|(s, _)| {
            !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || "+.-".contains(c))
        })
        .unwrap_or(false);
    if !has_scheme {
        let lower = url.to_ascii_lowercase();
        let is_local = lower.starts_with("localhost")
            || lower.starts_with("127.")
            || lower.starts_with("10.")
            || lower.starts_with("192.168.")
            || (lower.starts_with("172.")
                && lower[4..]
                    .split('.')
                    .next()
                    .and_then(|oct| oct.parse::<u8>().ok())
                    .map(|n| (16..=31).contains(&n))
                    .unwrap_or(false));
        url = if is_local {
            format!("http://{}", url)
        } else {
            format!("https://{}", url)
        };
    }
    url
}

fn is_sensitive_param_key(normalized_key: &str) -> bool {
    matches!(
        normalized_key,
        "token"
            | "access_token"
            | "accesstoken"
            | "refresh_token"
            | "refreshtoken"
            | "id_token"
            | "idtoken"
            | "api_key"
            | "apikey"
            | "x-api-key"
            | "key"
            | "secret"
            | "client_secret"
            | "clientsecret"
            | "password"
            | "passwd"
            | "pwd"
            | "pass"
            | "code"
            | "oauth_code"
            | "auth_code"
            | "access_code"
            | "cookie"
            | "auth"
            | "authorization"
            | "sig"
            | "signature"
            | "session"
            | "session_id"
            | "sessionid"
            | "jwt"
            | "bearer"
    ) || normalized_key.ends_with("_pass")
        || normalized_key.ends_with("-pass")
        || normalized_key.contains("token")
        || normalized_key.contains("secret")
        || normalized_key.contains("password")
        || normalized_key.contains("api_key")
        || normalized_key.contains("api-key")
        || normalized_key.contains("apikey")
}

fn redact_query_string_params(query_part: &str) -> String {
    if query_part.is_empty() {
        return String::new();
    }
    query_part
        .split('&')
        .map(|pair| {
            let Some((raw_key, raw_val)) = pair.split_once('=') else {
                return pair.to_string();
            };
            let decoded_key = url::form_urlencoded::parse(raw_key.as_bytes())
                .next()
                .map(|(k, _)| k.into_owned())
                .unwrap_or_else(|| raw_key.to_string());
            let normalized = decoded_key.trim().to_ascii_lowercase();
            let val_trim = raw_val.trim();
            if (val_trim.starts_with("{{") && val_trim.ends_with("}}"))
                || (val_trim.to_ascii_lowercase().starts_with("%7b%7b")
                    && val_trim.to_ascii_lowercase().ends_with("%7d%7d"))
            {
                return pair.to_string();
            }
            if is_sensitive_param_key(&normalized) {
                format!("{raw_key}=[REDACTED]")
            } else {
                pair.to_string()
            }
        })
        .collect::<Vec<_>>()
        .join("&")
}

pub(super) fn sanitize_url_secrets(raw_url: &str) -> String {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let (without_hash, hash_raw) = match trimmed.find('#') {
        Some(idx) => (&trimmed[..idx], &trimmed[idx..]),
        None => (trimmed, ""),
    };
    let (base_part_raw, query_part_raw) = match without_hash.find('?') {
        Some(idx) => (&without_hash[..idx], &without_hash[idx + 1..]),
        None => (without_hash, ""),
    };

    let base_part = if let Some((scheme, rest)) = base_part_raw.split_once("://") {
        let (auth, path_part) = match rest.find('/') {
            Some(idx) => (&rest[..idx], &rest[idx..]),
            None => (rest, ""),
        };
        if let Some(at_idx) = auth.rfind('@') {
            format!("{scheme}://[REDACTED]@{}{path_part}", &auth[at_idx + 1..])
        } else {
            base_part_raw.to_string()
        }
    } else {
        base_part_raw.to_string()
    };

    let sanitized_hash = if hash_raw.len() > 1 && hash_raw.contains('=') {
        let hash_body = &hash_raw[1..];
        if let Some((prefix, q)) = hash_body.split_once('?') {
            format!("#{prefix}?{}", redact_query_string_params(q))
        } else {
            format!("#{}", redact_query_string_params(hash_body))
        }
    } else {
        hash_raw.to_string()
    };

    if query_part_raw.is_empty() {
        format!("{base_part}{sanitized_hash}")
    } else {
        format!(
            "{base_part}?{}{sanitized_hash}",
            redact_query_string_params(query_part_raw)
        )
    }
}

pub(super) fn classify_http_status_outcome(
    status: reqwest::StatusCode,
    follow_redirects: bool,
) -> (bool, bool) {
    let is_warning = !follow_redirects && status.is_redirection();
    let is_error = !status.is_success() && !is_warning;
    (is_error, is_warning)
}

pub(super) fn classify_reqwest_error(err: &reqwest::Error) -> (&'static str, &'static str) {
    if err.is_timeout() {
        ("timeout", "Request Timed Out")
    } else if err.is_connect() {
        let msg = err.to_string().to_ascii_uppercase();
        if msg.contains("DNS") || msg.contains("RESOLVE") || msg.contains("NO SUCH HOST") {
            ("dns", "Network Error (DNS)")
        } else if msg.contains("CERT") || msg.contains("TLS") || msg.contains("SSL") {
            ("ssl", "Network Error (SSL)")
        } else {
            ("connection_refused", "Network Error (Connection)")
        }
    } else {
        ("other", "Network Error")
    }
}

#[cfg(unix)]
pub(super) fn check_and_boost_fd_limit(target_fds: u64) -> (Option<u64>, Option<u64>) {
    unsafe {
        let mut rlim = libc::rlimit {
            rlim_cur: 0,
            rlim_max: 0,
        };
        if libc::getrlimit(libc::RLIMIT_NOFILE, &mut rlim) != 0 {
            return (None, None);
        }
        let hard = rlim.rlim_max as u64;
        let desired = target_fds.min(hard);
        if (rlim.rlim_cur as u64) < desired {
            rlim.rlim_cur = desired as libc::rlim_t;
            let _ = libc::setrlimit(libc::RLIMIT_NOFILE, &rlim);
            let _ = libc::getrlimit(libc::RLIMIT_NOFILE, &mut rlim);
        }
        (Some(rlim.rlim_cur as u64), Some(hard))
    }
}

#[cfg(not(unix))]
pub(super) fn check_and_boost_fd_limit(_target_fds: u64) -> (Option<u64>, Option<u64>) {
    (None, None)
}

pub(super) fn select_data_row_index(
    read_mode: &DataFileReadMode,
    row_count: usize,
    vu_index: usize,
    peak_vus: usize,
    vu_iteration: usize,
    seq_counter: &AtomicUsize,
) -> usize {
    if row_count == 0 {
        return 0;
    }
    match read_mode {
        DataFileReadMode::Random => (pseudo_random_u64() as usize) % row_count,
        DataFileReadMode::PerVu => {
            let safe_peak = peak_vus.max(1);
            let safe_vu = vu_index % safe_peak;
            if row_count >= safe_peak {
                let start = (safe_vu * row_count) / safe_peak;
                let end = ((safe_vu + 1) * row_count) / safe_peak;
                let span = end.saturating_sub(start).max(1);
                start + (vu_iteration % span)
            } else {
                safe_vu % row_count
            }
        }
        DataFileReadMode::Sequential => seq_counter.fetch_add(1, Ordering::Relaxed) % row_count,
    }
}

pub(super) fn merge_vars_with_data_row<'a>(
    base_vars: &'a HashMap<String, String>,
    row_vars: Option<&HashMap<String, String>>,
) -> Cow<'a, HashMap<String, String>> {
    match row_vars {
        Some(row) if !row.is_empty() => {
            let mut merged = base_vars.clone();
            for (k, v) in row {
                merged.insert(k.clone(), v.clone());
            }
            Cow::Owned(merged)
        }
        _ => Cow::Borrowed(base_vars),
    }
}
