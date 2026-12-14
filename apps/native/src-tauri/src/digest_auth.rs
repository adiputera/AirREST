use crate::crypto_utils::{md5_hex, url_path_and_query};
use serde::Deserialize;
use sha2::{Digest as Sha2Digest, Sha256, Sha512_256};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

static CNONCE_SEQ: AtomicU64 = AtomicU64::new(1);

#[derive(Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DigestConfigInput {
    pub(crate) username: Option<String>,
    pub(crate) password: Option<String>,
    pub(crate) realm: Option<String>,
    pub(crate) nonce: Option<String>,
    pub(crate) algorithm: Option<String>,
    pub(crate) qop: Option<String>,
    pub(crate) nonce_count: Option<String>,
    pub(crate) client_nonce: Option<String>,
    pub(crate) opaque: Option<String>,
    pub(crate) disable_retry_request: Option<bool>,
}

#[derive(Clone, Debug)]
pub(crate) struct ResolvedDigestConfig {
    pub(crate) username: String,
    pub(crate) password: String,
    pub(crate) realm: String,
    pub(crate) nonce: String,
    pub(crate) algorithm: Option<DigestAlgorithm>,
    pub(crate) qop: Option<DigestQop>,
    pub(crate) nonce_count: String,
    pub(crate) client_nonce: String,
    pub(crate) opaque: String,
    pub(crate) disable_retry_request: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum DigestAlgorithm {
    Md5,
    Md5Sess,
    Sha256,
    Sha256Sess,
    Sha512_256,
    Sha512_256Sess,
}

impl DigestAlgorithm {
    pub(crate) fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "md5" => Some(Self::Md5),
            "md5-sess" => Some(Self::Md5Sess),
            "sha-256" => Some(Self::Sha256),
            "sha-256-sess" => Some(Self::Sha256Sess),
            "sha-512-256" => Some(Self::Sha512_256),
            "sha-512-256-sess" => Some(Self::Sha512_256Sess),
            _ => None,
        }
    }

    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Md5 => "MD5",
            Self::Md5Sess => "MD5-sess",
            Self::Sha256 => "SHA-256",
            Self::Sha256Sess => "SHA-256-sess",
            Self::Sha512_256 => "SHA-512-256",
            Self::Sha512_256Sess => "SHA-512-256-sess",
        }
    }

    pub(crate) fn is_sess(self) -> bool {
        matches!(
            self,
            Self::Md5Sess | Self::Sha256Sess | Self::Sha512_256Sess
        )
    }

    fn priority(self) -> u8 {
        match self {
            Self::Sha512_256 => 6,
            Self::Sha512_256Sess => 5,
            Self::Sha256 => 4,
            Self::Sha256Sess => 3,
            Self::Md5 => 2,
            Self::Md5Sess => 1,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum DigestQop {
    Auth,
    AuthInt,
}

impl DigestQop {
    pub(crate) fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "auth" => Some(Self::Auth),
            "auth-int" => Some(Self::AuthInt),
            _ => None,
        }
    }

    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Auth => "auth",
            Self::AuthInt => "auth-int",
        }
    }
}

#[derive(Clone, Debug)]
pub(crate) struct ParsedDigestChallenge {
    pub(crate) realm: Option<String>,
    pub(crate) nonce: Option<String>,
    pub(crate) opaque: Option<String>,
    pub(crate) algorithm: Option<DigestAlgorithm>,
    pub(crate) qop_options: Vec<String>,
    pub(crate) userhash: bool,
}

pub(crate) fn resolve_digest_config_with_vars<F>(
    input: Option<&DigestConfigInput>,
    vars: &HashMap<String, String>,
    interpolate: F,
) -> ResolvedDigestConfig
where
    F: Fn(&str, &HashMap<String, String>) -> String,
{
    let Some(cfg) = input else {
        return ResolvedDigestConfig {
            username: String::new(),
            password: String::new(),
            realm: String::new(),
            nonce: String::new(),
            algorithm: None,
            qop: None,
            nonce_count: String::new(),
            client_nonce: String::new(),
            opaque: String::new(),
            disable_retry_request: false,
        };
    };

    ResolvedDigestConfig {
        username: interpolate(cfg.username.as_deref().unwrap_or(""), vars),
        password: interpolate(cfg.password.as_deref().unwrap_or(""), vars),
        realm: interpolate(cfg.realm.as_deref().unwrap_or(""), vars)
            .trim()
            .to_string(),
        nonce: interpolate(cfg.nonce.as_deref().unwrap_or(""), vars)
            .trim()
            .to_string(),
        algorithm: cfg
            .algorithm
            .as_deref()
            .and_then(|s| DigestAlgorithm::parse(&interpolate(s, vars))),
        qop: cfg
            .qop
            .as_deref()
            .and_then(|s| DigestQop::parse(&interpolate(s, vars))),
        nonce_count: interpolate(cfg.nonce_count.as_deref().unwrap_or(""), vars)
            .trim()
            .to_string(),
        client_nonce: interpolate(cfg.client_nonce.as_deref().unwrap_or(""), vars)
            .trim()
            .to_string(),
        opaque: interpolate(cfg.opaque.as_deref().unwrap_or(""), vars)
            .trim()
            .to_string(),
        disable_retry_request: cfg.disable_retry_request.unwrap_or(false),
    }
}

fn hash_digest_value(alg: DigestAlgorithm, data: &[u8]) -> String {
    match alg {
        DigestAlgorithm::Md5 | DigestAlgorithm::Md5Sess => md5_hex(data),
        DigestAlgorithm::Sha256 | DigestAlgorithm::Sha256Sess => hex::encode(Sha256::digest(data)),
        DigestAlgorithm::Sha512_256 | DigestAlgorithm::Sha512_256Sess => {
            hex::encode(Sha512_256::digest(data))
        }
    }
}

// ---------------------------------------------------------------------------
// WWW-Authenticate Parser & Selector
// ---------------------------------------------------------------------------

fn skip_ws_and_commas(bytes: &[u8], mut i: usize) -> usize {
    while i < bytes.len() && (bytes[i] == b' ' || bytes[i] == b'\t' || bytes[i] == b',') {
        i += 1;
    }
    i
}

fn read_token(bytes: &[u8], start: usize) -> (&str, usize) {
    let mut i = start;
    while i < bytes.len()
        && bytes[i] != b' '
        && bytes[i] != b'\t'
        && bytes[i] != b'='
        && bytes[i] != b','
    {
        i += 1;
    }
    let s = std::str::from_utf8(&bytes[start..i]).unwrap_or("");
    (s, i)
}

fn read_param_value(raw: &str, start: usize) -> (String, usize) {
    let bytes = raw.as_bytes();
    let mut i = start;
    while i < bytes.len() && (bytes[i] == b' ' || bytes[i] == b'\t') {
        i += 1;
    }
    if i >= bytes.len() {
        return (String::new(), i);
    }
    if bytes[i] == b'"' {
        i += 1;
        let mut out = String::new();
        while i < raw.len() {
            let ch = raw[i..].chars().next().unwrap();
            let ch_len = ch.len_utf8();
            if ch == '\\' && i + ch_len < raw.len() {
                let next_ch = raw[i + ch_len..].chars().next().unwrap();
                out.push(next_ch);
                i += ch_len + next_ch.len_utf8();
                continue;
            }
            if ch == '"' {
                i += 1;
                break;
            }
            out.push(ch);
            i += ch_len;
        }
        return (out, i);
    }

    let mut end = i;
    while end < bytes.len() && bytes[end] != b',' {
        end += 1;
    }
    (raw[i..end].trim().to_string(), end)
}

pub(crate) fn parse_www_authenticate_digest(header_value: &str) -> Vec<ParsedDigestChallenge> {
    let raw = header_value.trim();
    if raw.is_empty() {
        return Vec::new();
    }
    let bytes = raw.as_bytes();
    let mut challenges: Vec<ParsedDigestChallenge> = Vec::new();
    let mut current: Option<HashMap<String, String>> = None;
    let mut current_scheme = String::new();

    let flush = |cur: Option<HashMap<String, String>>,
                 scheme: &str,
                 out: &mut Vec<ParsedDigestChallenge>| {
        let Some(map) = cur else { return };
        if scheme != "digest" {
            return;
        }
        let algorithm = match map.get("algorithm") {
            Some(a) => DigestAlgorithm::parse(a),
            None => Some(DigestAlgorithm::Md5),
        };
        let qop_options = map
            .get("qop")
            .map(|q| {
                q.split(',')
                    .map(|part| part.trim().to_ascii_lowercase())
                    .filter(|part| !part.is_empty())
                    .collect()
            })
            .unwrap_or_default();
        let userhash = map
            .get("userhash")
            .map(|v| v.trim().eq_ignore_ascii_case("true"))
            .unwrap_or(false);
        out.push(ParsedDigestChallenge {
            realm: map.get("realm").cloned(),
            nonce: map.get("nonce").cloned(),
            opaque: map.get("opaque").cloned(),
            algorithm,
            qop_options,
            userhash,
        });
    };

    let mut i = skip_ws_and_commas(bytes, 0);
    while i < bytes.len() {
        let (token, next) = read_token(bytes, i);
        if token.is_empty() {
            i += 1;
            continue;
        }
        let mut j = next;
        while j < bytes.len() && (bytes[j] == b' ' || bytes[j] == b'\t') {
            j += 1;
        }
        if j < bytes.len() && bytes[j] == b'=' {
            let (val, after_val) = read_param_value(raw, j + 1);
            if let Some(ref mut map) = current {
                map.insert(token.to_ascii_lowercase(), val);
            }
            i = skip_ws_and_commas(bytes, after_val);
            continue;
        }
        flush(current.take(), &current_scheme, &mut challenges);
        current_scheme = token.to_ascii_lowercase();
        current = Some(HashMap::new());
        i = skip_ws_and_commas(bytes, j);
    }
    flush(current.take(), &current_scheme, &mut challenges);
    challenges
}

pub(crate) fn select_best_digest_challenge(
    challenges: &[ParsedDigestChallenge],
    preferred_alg: Option<DigestAlgorithm>,
) -> Option<ParsedDigestChallenge> {
    let supported: Vec<&ParsedDigestChallenge> = challenges
        .iter()
        .filter(|c| c.algorithm.is_some() && c.nonce.as_deref().is_some_and(|n| !n.is_empty()))
        .collect();
    if supported.is_empty() {
        return None;
    }
    if let Some(pref) = preferred_alg {
        if let Some(found) = supported.iter().find(|c| c.algorithm == Some(pref)) {
            return Some((*found).clone());
        }
    }
    supported
        .into_iter()
        .max_by_key(|c| c.algorithm.map(|a| a.priority()).unwrap_or(0))
        .cloned()
}

// ---------------------------------------------------------------------------
// Authorization Header Builder
// ---------------------------------------------------------------------------

fn generate_cnonce() -> String {
    let seq = CNONCE_SEQ.fetch_add(1, Ordering::Relaxed);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let seed = format!("{}:{}", nanos, seq);
    let digest = Sha256::digest(seed.as_bytes());
    hex::encode(&digest[..8])
}

fn format_nonce_count(nc_override: Option<u32>, raw: &str) -> String {
    if let Some(n) = nc_override {
        return format!("{:08x}", n.max(1));
    }
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return "00000001".to_string();
    }
    if trimmed.len() <= 8 && trimmed.chars().all(|c| c.is_ascii_hexdigit()) {
        if let Ok(val) = u32::from_str_radix(trimmed, 16) {
            return format!("{:08x}", val.max(1));
        }
    }
    if let Ok(val) = trimmed.parse::<u32>() {
        return format!("{:08x}", val.max(1));
    }
    "00000001".to_string()
}

fn quote_param(val: &str) -> String {
    let escaped = val.replace('\\', "\\\\").replace('"', "\\\"");
    format!("\"{}\"", escaped)
}

pub(crate) fn build_digest_authorization_header(
    method: &str,
    parsed_url: &url::Url,
    config: &ResolvedDigestConfig,
    challenge: Option<&ParsedDigestChallenge>,
    body_bytes: &[u8],
    nc_override: Option<u32>,
) -> Result<(String, String), String> {
    let realm = if !config.realm.is_empty() {
        config.realm.clone()
    } else {
        challenge
            .and_then(|c| c.realm.clone())
            .unwrap_or_default()
    };
    let nonce = if !config.nonce.is_empty() {
        config.nonce.clone()
    } else {
        challenge
            .and_then(|c| c.nonce.clone())
            .unwrap_or_default()
    };
    if nonce.is_empty() {
        return Err("Digest Auth nonce is missing.".to_string());
    }

    let algorithm = config
        .algorithm
        .or_else(|| challenge.and_then(|c| c.algorithm))
        .unwrap_or(DigestAlgorithm::Md5);

    let qop = config.qop.or_else(|| {
        let ch = challenge?;
        if ch.qop_options.iter().any(|q| q == "auth") {
            Some(DigestQop::Auth)
        } else if ch.qop_options.iter().any(|q| q == "auth-int") {
            Some(DigestQop::AuthInt)
        } else {
            None
        }
    });

    let opaque = if !config.opaque.is_empty() {
        Some(config.opaque.clone())
    } else {
        challenge
            .and_then(|c| c.opaque.clone())
            .filter(|o| !o.is_empty())
    };

    let digest_uri = url_path_and_query(parsed_url);
    let method_upper = method.to_ascii_uppercase();

    let cnonce = if qop.is_some() || algorithm.is_sess() {
        Some(if !config.client_nonce.is_empty() {
            config.client_nonce.clone()
        } else {
            generate_cnonce()
        })
    } else {
        None
    };

    let nc = qop.map(|_| format_nonce_count(nc_override, &config.nonce_count));

    let mut ha1 = hash_digest_value(
        algorithm,
        format!("{}:{}:{}", config.username, realm, config.password).as_bytes(),
    );
    if algorithm.is_sess() {
        ha1 = hash_digest_value(
            algorithm,
            format!("{}:{}:{}", ha1, nonce, cnonce.as_deref().unwrap_or("")).as_bytes(),
        );
    }

    let ha2 = if qop == Some(DigestQop::AuthInt) {
        let body_hash = hash_digest_value(algorithm, body_bytes);
        hash_digest_value(
            algorithm,
            format!("{}:{}:{}", method_upper, digest_uri, body_hash).as_bytes(),
        )
    } else {
        hash_digest_value(
            algorithm,
            format!("{}:{}", method_upper, digest_uri).as_bytes(),
        )
    };

    let response = if let Some(q) = qop {
        hash_digest_value(
            algorithm,
            format!(
                "{}:{}:{}:{}:{}:{}",
                ha1,
                nonce,
                nc.as_deref().unwrap_or("00000001"),
                cnonce.as_deref().unwrap_or(""),
                q.as_str(),
                ha2
            )
            .as_bytes(),
        )
    } else {
        hash_digest_value(algorithm, format!("{}:{}:{}", ha1, nonce, ha2).as_bytes())
    };

    let userhash = challenge.is_some_and(|c| c.userhash);
    let emitted_username = if userhash {
        hash_digest_value(
            algorithm,
            format!("{}:{}", config.username, realm).as_bytes(),
        )
    } else {
        config.username.clone()
    };

    let mut parts = vec![
        format!("username={}", quote_param(&emitted_username)),
        format!("realm={}", quote_param(&realm)),
        format!("nonce={}", quote_param(&nonce)),
        format!("uri={}", quote_param(&digest_uri)),
        format!("algorithm={}", algorithm.as_str()),
        format!("response={}", quote_param(&response)),
    ];

    if let Some(q) = qop {
        parts.push(format!("qop={}", q.as_str()));
        if let Some(ref nc_val) = nc {
            parts.push(format!("nc={}", nc_val));
        }
        if let Some(ref cn_val) = cnonce {
            parts.push(format!("cnonce={}", quote_param(cn_val)));
        }
    }
    if let Some(ref op) = opaque {
        parts.push(format!("opaque={}", quote_param(op)));
    }
    if userhash {
        parts.push("userhash=true".to_string());
    }

    Ok((format!("Digest {}", parts.join(", ")), realm))
}

// ---------------------------------------------------------------------------
// Thread-Safe In-Memory Nonce Cache (per Perf Run)
// ---------------------------------------------------------------------------

#[derive(Clone, Debug)]
struct CachedEntry {
    origin: String,
    username: String,
    challenge: ParsedDigestChallenge,
    nc: Arc<AtomicU32>,
    updated_at: Instant,
}

#[derive(Default)]
pub(crate) struct DigestNonceCache {
    entries: Mutex<HashMap<String, CachedEntry>>,
}

impl DigestNonceCache {
    pub(crate) fn new() -> Self {
        Self::default()
    }

    pub(crate) fn url_origin(parsed_url: &url::Url) -> String {
        let host = parsed_url.host_str().unwrap_or("");
        match parsed_url.port() {
            Some(port) => format!("{}://{}:{}", parsed_url.scheme(), host, port),
            None => format!("{}://{}", parsed_url.scheme(), host),
        }
    }

    pub(crate) fn get_and_increment(
        &self,
        origin: &str,
        username: &str,
        realm: &str,
    ) -> Option<(ParsedDigestChallenge, u32)> {
        let mut guard = self.entries.lock().ok()?;
        let realm_trim = realm.trim();
        if !realm_trim.is_empty() {
            let key = format!("{}|{}|{}", origin, username, realm_trim);
            if let Some(entry) = guard.get_mut(&key) {
                entry.updated_at = Instant::now();
                let nc = entry.nc.fetch_add(1, Ordering::Relaxed) + 1;
                return Some((entry.challenge.clone(), nc));
            }
            return None;
        }

        let best_key = guard
            .iter()
            .filter(|(_, e)| e.origin == origin && e.username == username)
            .max_by_key(|(_, e)| e.updated_at)
            .map(|(k, _)| k.clone())?;
        let entry = guard.get_mut(&best_key)?;
        entry.updated_at = Instant::now();
        let nc = entry.nc.fetch_add(1, Ordering::Relaxed) + 1;
        Some((entry.challenge.clone(), nc))
    }

    pub(crate) fn store(&self, origin: &str, username: &str, challenge: ParsedDigestChallenge) {
        if let Ok(mut guard) = self.entries.lock() {
            let realm = challenge.realm.clone().unwrap_or_default();
            let key = format!("{}|{}|{}", origin, username, realm);
            if guard.len() >= 256 && !guard.contains_key(&key) {
                if let Some(oldest) = guard
                    .iter()
                    .min_by_key(|(_, e)| e.updated_at)
                    .map(|(k, _)| k.clone())
                {
                    guard.remove(&oldest);
                }
            }
            guard.insert(
                key,
                CachedEntry {
                    origin: origin.to_string(),
                    username: username.to_string(),
                    challenge,
                    nc: Arc::new(AtomicU32::new(1)),
                    updated_at: Instant::now(),
                },
            );
        }
    }

    pub(crate) fn evict(&self, origin: &str, username: &str, realm: &str) {
        if let Ok(mut guard) = self.entries.lock() {
            let realm_trim = realm.trim();
            if !realm_trim.is_empty() {
                guard.remove(&format!("{}|{}|{}", origin, username, realm_trim));
            } else {
                guard.retain(|_, e| !(e.origin == origin && e.username == username));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn md5_rfc1321_vectors() {
        assert_eq!(md5_hex(b""), "d41d8cd98f00b204e9800998ecf8427e");
        assert_eq!(md5_hex(b"abc"), "900150983cd24fb0d6963f7d28e17f72");
        assert_eq!(
            md5_hex(b"message digest"),
            "f96b697d7cb7938d525a2f31aaf161d0"
        );
    }

    #[test]
    fn rfc7616_sha256_and_md5_vectors() {
        let hdr = r#"Digest realm="http-auth@example.org", qop="auth, auth-int", algorithm=SHA-256, nonce="7ypf/xlj9XXwfDPEoM4URrv/xwf94BcCAzFZH4GiTo0v", opaque="FQhe/qaU925kfnzjCUn0cflq6aS0qN2a""#;
        let parsed = parse_www_authenticate_digest(hdr);
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].algorithm, Some(DigestAlgorithm::Sha256));

        let url = url::Url::parse("http://example.org/dir/index.html").unwrap();
        let cfg = ResolvedDigestConfig {
            username: "Mufasa".to_string(),
            password: "Circle of Life".to_string(),
            realm: String::new(),
            nonce: String::new(),
            algorithm: None,
            qop: Some(DigestQop::Auth),
            nonce_count: "00000001".to_string(),
            client_nonce: "f2/wE4q74E6zIJEt".to_string(),
            opaque: String::new(),
            disable_retry_request: false,
        };
        let (auth_hdr, realm) =
            build_digest_authorization_header("GET", &url, &cfg, Some(&parsed[0]), b"", Some(1))
                .unwrap();
        assert_eq!(realm, "http-auth@example.org");
        assert!(auth_hdr.contains(
            r#"response="694dea84e7bfe90435fb5b8a050f4cecdc46ad86da6ce54432325b34d8d2d3e9""#
        ));
    }

    #[test]
    fn multi_challenge_picks_strongest_and_cache_increments_nc() {
        let hdr = r#"Basic realm="fallback", Digest realm="api", nonce="n1", algorithm=MD5, qop="auth", Digest realm="api", nonce="n2", algorithm=SHA-512-256, qop="auth,auth-int""#;
        let parsed = parse_www_authenticate_digest(hdr);
        assert_eq!(parsed.len(), 2);
        let best = select_best_digest_challenge(&parsed, None).unwrap();
        assert_eq!(best.algorithm, Some(DigestAlgorithm::Sha512_256));
        assert_eq!(best.nonce.as_deref(), Some("n2"));

        let cache = DigestNonceCache::new();
        cache.store("https://example.org", "alice", best);
        let (_, nc2) = cache
            .get_and_increment("https://example.org", "alice", "")
            .unwrap();
        let (_, nc3) = cache
            .get_and_increment("https://example.org", "alice", "api")
            .unwrap();
        assert_eq!(nc2, 2);
        assert_eq!(nc3, 3);
    }
}
