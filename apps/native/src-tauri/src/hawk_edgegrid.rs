use crate::oauth1_auth::sha1_digest;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use hmac::{Hmac, Mac};
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::time::{SystemTime, UNIX_EPOCH};
use url::Url;

type HmacSha256 = Hmac<Sha256>;

const DEFAULT_EDGEGRID_MAX_BODY: usize = 131_072;

#[derive(Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct HawkConfigInput {
    pub auth_id: Option<String>,
    pub auth_key: Option<String>,
    pub algorithm: Option<String>,
    #[allow(dead_code)]
    pub user: Option<String>,
    pub nonce: Option<String>,
    pub timestamp: Option<String>,
    pub ext: Option<String>,
    pub app: Option<String>,
    pub dlg: Option<String>,
    pub include_payload_hash: Option<bool>,
}

#[derive(Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct EdgeGridConfigInput {
    pub access_token: Option<String>,
    pub client_token: Option<String>,
    pub client_secret: Option<String>,
    pub nonce: Option<String>,
    pub timestamp: Option<String>,
    #[serde(rename = "baseURL")]
    #[allow(dead_code)]
    pub base_url: Option<String>,
    pub headers_to_sign: Option<String>,
    pub max_body: Option<u64>,
}

fn hmac_sha1(key: &[u8], data: &[u8]) -> [u8; 20] {
    let mut k_block = [0u8; 64];
    if key.len() > 64 {
        let hashed = sha1_digest(key);
        k_block[..20].copy_from_slice(&hashed);
    } else {
        k_block[..key.len()].copy_from_slice(key);
    }
    let mut inner = Vec::with_capacity(64 + data.len());
    for b in k_block {
        inner.push(b ^ 0x36);
    }
    inner.extend_from_slice(data);
    let inner_hash = sha1_digest(&inner);

    let mut outer = Vec::with_capacity(64 + 20);
    for b in k_block {
        outer.push(b ^ 0x5c);
    }
    outer.extend_from_slice(&inner_hash);
    sha1_digest(&outer)
}

fn escape_hawk_attr(value: &str) -> String {
    value.replace('\\', "\\\\").replace('"', "\\\"")
}

fn generate_hawk_nonce(uuid_gen: &dyn Fn() -> String) -> String {
    uuid_gen()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(8)
        .collect()
}

pub fn sign_hawk_in_place(
    method: &str,
    parsed_url: &Url,
    headers: &mut HeaderMap,
    body_bytes: Option<&[u8]>,
    config: Option<&HawkConfigInput>,
    vars: &HashMap<String, String>,
    interpolate: fn(&str, &HashMap<String, String>) -> String,
    uuid_gen: &dyn Fn() -> String,
    timestamp_override: Option<&str>,
    nonce_override: Option<&str>,
) -> Result<(), String> {
    let cfg = config.ok_or_else(|| "Hawk authentication requires Auth ID and Auth Key.".to_string())?;
    let auth_id = interpolate(cfg.auth_id.as_deref().unwrap_or(""), vars).trim().to_string();
    let auth_key = interpolate(cfg.auth_key.as_deref().unwrap_or(""), vars);
    if auth_id.is_empty() || auth_key.is_empty() {
        return Err("Hawk authentication requires Auth ID and Auth Key.".to_string());
    }

    let alg_raw = interpolate(cfg.algorithm.as_deref().unwrap_or("sha256"), vars)
        .trim()
        .to_ascii_lowercase();
    let is_sha1 = alg_raw == "sha1";

    let ts = timestamp_override
        .map(|s| s.to_string())
        .unwrap_or_else(|| {
            let v = interpolate(cfg.timestamp.as_deref().unwrap_or(""), vars).trim().to_string();
            if v.is_empty() {
                SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_secs()
                    .to_string()
            } else {
                v
            }
        });
    let nonce = nonce_override
        .map(|s| s.to_string())
        .unwrap_or_else(|| {
            let v = interpolate(cfg.nonce.as_deref().unwrap_or(""), vars).trim().to_string();
            if v.is_empty() {
                generate_hawk_nonce(uuid_gen)
            } else {
                v
            }
        });
    let ext = interpolate(cfg.ext.as_deref().unwrap_or(""), vars);
    let app = interpolate(cfg.app.as_deref().unwrap_or(""), vars).trim().to_string();
    let dlg = interpolate(cfg.dlg.as_deref().unwrap_or(""), vars).trim().to_string();

    let method_upper = method.trim().to_ascii_uppercase();
    let resource = match parsed_url.query() {
        Some(q) => format!("{}?{}", parsed_url.path(), q),
        None => parsed_url.path().to_string(),
    };
    let host = parsed_url.host_str().unwrap_or("").to_ascii_lowercase();
    let port = parsed_url
        .port()
        .unwrap_or_else(|| if parsed_url.scheme() == "https" { 443 } else { 80 });

    let payload_hash = if cfg.include_payload_hash == Some(true) {
        let ct = headers
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .split(';')
            .next()
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        let mut p_data = format!("hawk.1.payload\n{ct}\n").into_bytes();
        if let Some(b) = body_bytes {
            p_data.extend_from_slice(b);
        }
        p_data.push(b'\n');
        if is_sha1 {
            BASE64.encode(sha1_digest(&p_data))
        } else {
            let mut hasher = Sha256::new();
            hasher.update(&p_data);
            BASE64.encode(hasher.finalize())
        }
    } else {
        String::new()
    };

    let mut normalized = format!(
        "hawk.1.header\n{ts}\n{nonce}\n{method_upper}\n{resource}\n{host}\n{port}\n{payload_hash}\n{ext}\n"
    );
    if !app.is_empty() {
        normalized.push_str(&format!("{app}\n{dlg}\n"));
    }

    let mac_b64 = if is_sha1 {
        BASE64.encode(hmac_sha1(auth_key.as_bytes(), normalized.as_bytes()))
    } else {
        let mut mac = HmacSha256::new_from_slice(auth_key.as_bytes())
            .map_err(|_| "Invalid Hawk Auth Key.".to_string())?;
        mac.update(normalized.as_bytes());
        BASE64.encode(mac.finalize().into_bytes())
    };

    let mut parts = vec![
        format!("id=\"{}\"", escape_hawk_attr(&auth_id)),
        format!("ts=\"{}\"", escape_hawk_attr(&ts)),
        format!("nonce=\"{}\"", escape_hawk_attr(&nonce)),
    ];
    if !payload_hash.is_empty() {
        parts.push(format!("hash=\"{}\"", escape_hawk_attr(&payload_hash)));
    }
    if !ext.is_empty() {
        parts.push(format!("ext=\"{}\"", escape_hawk_attr(&ext)));
    }
    parts.push(format!("mac=\"{}\"", escape_hawk_attr(&mac_b64)));
    if !app.is_empty() {
        parts.push(format!("app=\"{}\"", escape_hawk_attr(&app)));
        if !dlg.is_empty() {
            parts.push(format!("dlg=\"{}\"", escape_hawk_attr(&dlg)));
        }
    }

    let header_val = format!("Hawk {}", parts.join(", "));
    let hv = HeaderValue::from_str(&header_val).map_err(|e| format!("Invalid Hawk header: {e}"))?;
    headers.insert(HeaderName::from_static("authorization"), hv);
    Ok(())
}

fn format_edgegrid_utc_timestamp_now() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64;
    // Civil date conversion (Howard Hinnant's algorithm)
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let hh = rem / 3600;
    let mm = (rem % 3600) / 60;
    let ss = rem % 60;

    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };

    format!("{year:04}{m:02}{d:02}T{hh:02}:{mm:02}:{ss:02}+0000")
}

pub fn sign_edgegrid_in_place(
    method: &str,
    parsed_url: &Url,
    headers: &mut HeaderMap,
    body_bytes: Option<&[u8]>,
    config: Option<&EdgeGridConfigInput>,
    vars: &HashMap<String, String>,
    interpolate: fn(&str, &HashMap<String, String>) -> String,
    uuid_gen: &dyn Fn() -> String,
    timestamp_override: Option<&str>,
    nonce_override: Option<&str>,
) -> Result<(), String> {
    let cfg = config.ok_or_else(|| {
        "Akamai EdgeGrid requires Access Token, Client Token, and Client Secret.".to_string()
    })?;
    let access_token = interpolate(cfg.access_token.as_deref().unwrap_or(""), vars).trim().to_string();
    let client_token = interpolate(cfg.client_token.as_deref().unwrap_or(""), vars).trim().to_string();
    let client_secret = interpolate(cfg.client_secret.as_deref().unwrap_or(""), vars).trim().to_string();
    if access_token.is_empty() || client_token.is_empty() || client_secret.is_empty() {
        return Err("Akamai EdgeGrid requires Access Token, Client Token, and Client Secret.".to_string());
    }

    let timestamp = timestamp_override
        .map(|s| s.to_string())
        .unwrap_or_else(|| {
            let v = interpolate(cfg.timestamp.as_deref().unwrap_or(""), vars).trim().to_string();
            if v.is_empty() {
                format_edgegrid_utc_timestamp_now()
            } else {
                v
            }
        });
    let nonce = nonce_override
        .map(|s| s.to_string())
        .unwrap_or_else(|| {
            let v = interpolate(cfg.nonce.as_deref().unwrap_or(""), vars).trim().to_string();
            if v.is_empty() {
                uuid_gen()
            } else {
                v
            }
        });

    let method_upper = method.trim().to_ascii_uppercase();
    let scheme_lower = parsed_url.scheme().to_ascii_lowercase();
    let host_port = match (parsed_url.host_str(), parsed_url.port()) {
        (Some(h), Some(p)) => format!("{h}:{p}").to_ascii_lowercase(),
        (Some(h), None) => h.to_ascii_lowercase(),
        _ => String::new(),
    };
    let path_query = match parsed_url.query() {
        Some(q) => format!("{}?{}", parsed_url.path(), q),
        None => parsed_url.path().to_string(),
    };

    let headers_to_sign = interpolate(cfg.headers_to_sign.as_deref().unwrap_or(""), vars);
    let mut canonical_parts: Vec<String> = Vec::new();
    for raw_name in headers_to_sign.split(|c: char| c == ',' || c.is_whitespace()) {
        let lower = raw_name.trim().to_ascii_lowercase();
        if lower.is_empty() || lower == "authorization" {
            continue;
        }
        if let Some(hv) = headers.get(lower.as_str())
            && let Ok(val_str) = hv.to_str()
        {
            let collapsed = val_str.split_whitespace().collect::<Vec<_>>().join(" ");
            canonical_parts.push(format!("{lower}:{collapsed}"));
        }
    }
    let canonical_headers = canonical_parts.join("\t");

    let max_body = cfg
        .max_body
        .filter(|&v| v > 0)
        .map(|v| v as usize)
        .unwrap_or(DEFAULT_EDGEGRID_MAX_BODY);
    let content_hash = if matches!(method_upper.as_str(), "POST" | "PUT" | "PATCH")
        && let Some(bytes) = body_bytes
        && !bytes.is_empty()
    {
        let slice = &bytes[..bytes.len().min(max_body)];
        let mut hasher = Sha256::new();
        hasher.update(slice);
        BASE64.encode(hasher.finalize())
    } else {
        String::new()
    };

    let auth_prefix = format!(
        "EG1-HMAC-SHA256 client_token={client_token};access_token={access_token};timestamp={timestamp};nonce={nonce};"
    );
    let data_to_sign = [
        method_upper,
        scheme_lower,
        host_port,
        path_query,
        canonical_headers,
        content_hash,
        auth_prefix.clone(),
    ]
    .join("\t");

    let mut key_mac = HmacSha256::new_from_slice(client_secret.as_bytes())
        .map_err(|_| "Invalid EdgeGrid clientSecret.".to_string())?;
    key_mac.update(timestamp.as_bytes());
    let signing_key = BASE64.encode(key_mac.finalize().into_bytes());

    let mut sig_mac = HmacSha256::new_from_slice(signing_key.as_bytes())
        .map_err(|_| "Failed to initialize EdgeGrid signing HMAC.".to_string())?;
    sig_mac.update(data_to_sign.as_bytes());
    let signature = BASE64.encode(sig_mac.finalize().into_bytes());

    let full_header = format!("{auth_prefix}signature={signature}");
    let hv = HeaderValue::from_str(&full_header).map_err(|e| format!("Invalid EdgeGrid header: {e}"))?;
    headers.insert(HeaderName::from_static("authorization"), hv);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn id_interp(raw: &str, _: &HashMap<String, String>) -> String {
        raw.to_string()
    }

    fn fixed_uuid() -> String {
        "fixed-uuid".to_string()
    }

    #[test]
    fn hawk_matches_golden_sha256_mac_vector() {
        let cfg = HawkConfigInput {
            auth_id: Some("dh37fgj492je".to_string()),
            auth_key: Some("werxhqb98rpaxn39848xrunpaw3489ruxnpa98w4rxn".to_string()),
            algorithm: Some("sha256".to_string()),
            ext: Some("some-app-ext-data".to_string()),
            ..Default::default()
        };
        let url = Url::parse("http://example.com:8000/resource/1?b=1&a=2").unwrap();
        let mut headers = HeaderMap::new();
        sign_hawk_in_place(
            "GET",
            &url,
            &mut headers,
            None,
            Some(&cfg),
            &HashMap::new(),
            id_interp,
            &fixed_uuid,
            Some("1353832234"),
            Some("j4h3g2"),
        )
        .expect("hawk sign");

        let auth = headers.get("authorization").unwrap().to_str().unwrap();
        // Official hueniverse/hawk README vector:
        assert!(auth.contains("mac=\"6R4rV5iE+NPoym+WwjeHzjAGXUtLNIxmo1vpMofpLAE=\""));
    }

    #[test]
    fn edgegrid_timestamp_format_is_utc_compact() {
        let ts = format_edgegrid_utc_timestamp_now();
        assert_eq!(ts.len(), 22);
        assert!(ts.ends_with("+0000"));
        assert_eq!(&ts[8..9], "T");
    }
}
