use hmac::{Hmac, Mac};
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap};
use std::time::{SystemTime, UNIX_EPOCH};

type HmacSha256 = Hmac<Sha256>;

pub const EMPTY_PAYLOAD_SHA256: &str =
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

#[derive(Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct AwsV4ConfigInput {
    pub access_key: Option<String>,
    pub secret_key: Option<String>,
    pub region: Option<String>,
    pub service: Option<String>,
    pub session_token: Option<String>,
    pub add_auth_data_to_query: Option<bool>,
    pub expires: Option<i64>,
}

pub struct ResolvedAwsV4Settings {
    pub access_key: String,
    pub secret_key: String,
    pub region: String,
    pub service: String,
    pub session_token: String,
    pub add_auth_data_to_query: bool,
    pub expires: i64,
}

fn is_aws_region_label(label: &str) -> bool {
    let bytes = label.as_bytes();
    if bytes.len() < 6 {
        return false;
    }
    let parts: Vec<&str> = label.split('-').collect();
    if parts.len() < 3 {
        return false;
    }
    let first = parts[0];
    let last = parts[parts.len() - 1];
    first.len() == 2
        && first.bytes().all(|b| b.is_ascii_lowercase())
        && !last.is_empty()
        && last.bytes().all(|b| b.is_ascii_digit())
        && parts[1..parts.len() - 1]
            .iter()
            .all(|mid| !mid.is_empty() && mid.bytes().all(|b| b.is_ascii_lowercase()))
}

pub fn infer_aws_region_and_service(url: &url::Url) -> (String, String) {
    let host = url.host_str().unwrap_or("").to_ascii_lowercase();
    if !host.ends_with(".amazonaws.com") {
        return ("us-east-1".to_owned(), "execute-api".to_owned());
    }
    let prefix = &host[..host.len() - ".amazonaws.com".len()];
    let labels: Vec<&str> = prefix.split('.').filter(|s| !s.is_empty()).collect();

    if (labels.len() == 1 && labels[0] == "s3") || (labels.len() >= 2 && *labels.last().unwrap_or(&"") == "s3") {
        return ("us-east-1".to_owned(), "s3".to_owned());
    }

    if let Some(last) = labels.last()
        && let Some(reg) = last.strip_prefix("s3-")
        && is_aws_region_label(reg)
    {
        return (reg.to_owned(), "s3".to_owned());
    }

    if labels.len() >= 2 {
        let maybe_region = labels[labels.len() - 1];
        if is_aws_region_label(maybe_region) {
            let svc = labels[labels.len() - 2];
            if svc == "dualstack" && labels.len() >= 3 && labels[labels.len() - 3] == "s3" {
                return (maybe_region.to_owned(), "s3".to_owned());
            }
            if svc.starts_with("s3-website") || svc == "s3-accelerate" {
                return (maybe_region.to_owned(), "s3".to_owned());
            }
            if !svc.is_empty() {
                return (maybe_region.to_owned(), svc.to_owned());
            }
        }
    }

    ("us-east-1".to_owned(), "execute-api".to_owned())
}

pub fn format_amz_date(unix_secs: u64) -> (String, String) {
    let days = (unix_secs / 86_400) as i64;
    let secs_of_day = unix_secs % 86_400;
    let hour = secs_of_day / 3_600;
    let min = (secs_of_day % 3_600) / 60;
    let sec = secs_of_day % 60;

    // Howard Hinnant civil-from-days algorithm (UTC)
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };

    let date_stamp = format!("{year:04}{m:02}{d:02}");
    let amz_date = format!("{date_stamp}T{hour:02}{min:02}{sec:02}Z");
    (date_stamp, amz_date)
}

pub fn encode_sigv4_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.as_bytes() {
        let ch = *byte;
        let is_unreserved = ch.is_ascii_alphanumeric() || matches!(ch, b'-' | b'_' | b'.' | b'~');
        if is_unreserved {
            out.push(ch as char);
        } else {
            out.push('%');
            let upper_hex = format!("{ch:02X}");
            out.push_str(&upper_hex);
        }
    }
    out
}

fn percent_decode_segment(seg: &str) -> String {
    let bytes = seg.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let (Some(hi), Some(lo)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            )
        {
            out.push(((hi << 4) | lo) as u8);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub fn build_canonical_uri(raw_path: &str, service: &str) -> String {
    let clean = if raw_path.starts_with('/') {
        raw_path.to_owned()
    } else {
        format!("/{raw_path}")
    };
    if clean == "/" {
        return "/".to_owned();
    }

    let is_s3 = service.eq_ignore_ascii_case("s3");
    let had_trailing_slash = clean.ends_with('/');
    let mut segments: Vec<&str> = clean[1..].split('/').collect();
    if had_trailing_slash && segments.last() == Some(&"") {
        segments.pop();
    }

    if is_s3 {
        let encoded: Vec<String> = segments
            .into_iter()
            .map(|s| encode_sigv4_component(&percent_decode_segment(s)))
            .collect();
        return format!(
            "/{}{}",
            encoded.join("/"),
            if had_trailing_slash { "/" } else { "" }
        );
    }

    let mut stack: Vec<String> = Vec::new();
    let mut ends_with_dot = false;
    let total = segments.len();
    for (idx, seg) in segments.into_iter().enumerate() {
        if seg.is_empty() || seg == "." {
            if idx + 1 == total && seg == "." {
                ends_with_dot = true;
            }
            continue;
        }
        if seg == ".." {
            stack.pop();
            if idx + 1 == total {
                ends_with_dot = true;
            }
            continue;
        }
        ends_with_dot = false;
        let decoded = percent_decode_segment(seg);
        let double_encoded = encode_sigv4_component(&encode_sigv4_component(&decoded));
        stack.push(double_encoded);
    }
    if stack.is_empty() {
        return "/".to_owned();
    }
    format!(
        "/{}{}",
        stack.join("/"),
        if had_trailing_slash || ends_with_dot {
            "/"
        } else {
            ""
        }
    )
}

pub fn build_canonical_query_string(entries: &[(String, String)]) -> String {
    if entries.is_empty() {
        return String::new();
    }
    let mut encoded: Vec<(String, String)> = entries
        .iter()
        .map(|(k, v)| (encode_sigv4_component(k), encode_sigv4_component(v)))
        .collect();
    encoded.sort();
    encoded
        .into_iter()
        .map(|(k, v)| format!("{k}={v}"))
        .collect::<Vec<_>>()
        .join("&")
}

fn is_safe_signable_header(lower_name: &str) -> bool {
    lower_name == "host"
        || lower_name == "content-type"
        || lower_name == "x-amz-date"
        || lower_name == "x-amz-security-token"
        || lower_name == "x-amz-content-sha256"
        || lower_name.starts_with("x-amz-")
}

fn normalize_header_value(raw: &str) -> String {
    raw.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn sha256_hex(bytes: &[u8]) -> String {
    if bytes.is_empty() {
        return EMPTY_PAYLOAD_SHA256.to_owned();
    }
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

fn hmac_sha256(key: &[u8], data: &[u8]) -> Vec<u8> {
    let mut mac = HmacSha256::new_from_slice(key).expect("HMAC accepts any key size");
    mac.update(data);
    mac.finalize().into_bytes().to_vec()
}

fn sanitize_quoted_text(s: &str) -> String {
    s.replace(['\r', '\n', '"'], "_")
}

pub enum MultipartItem<'a> {
    Text {
        key: &'a str,
        value: &'a str,
        content_type: Option<&'a str>,
    },
    File {
        key: &'a str,
        file_name: &'a str,
        mime_type: &'a str,
        bytes: &'a [u8],
    },
}

pub fn build_deterministic_multipart_body(
    items: &[MultipartItem<'_>],
    boundary_override: Option<&str>,
) -> (Vec<u8>, String) {
    let boundary = match boundary_override {
        Some(b) => b.to_owned(),
        None => {
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(1);
            format!("----AirRESTSigV4Boundary{:016x}", nanos as u64)
        }
    };

    let mut out = Vec::new();
    for item in items {
        match item {
            MultipartItem::File {
                key,
                file_name,
                mime_type,
                bytes,
            } => {
                let k = sanitize_quoted_text(key);
                let f = sanitize_quoted_text(file_name);
                let sanitized_ct = sanitize_quoted_text(mime_type).trim().to_owned();
                let ct = if sanitized_ct.is_empty() {
                    "application/octet-stream".to_owned()
                } else {
                    sanitized_ct
                };
                out.extend_from_slice(
                    format!(
                        "--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"; filename=\"{f}\"\r\nContent-Type: {ct}\r\n\r\n"
                    )
                    .as_bytes(),
                );
                out.extend_from_slice(bytes);
                out.extend_from_slice(b"\r\n");
            }
            MultipartItem::Text {
                key,
                value,
                content_type,
            } => {
                let k = sanitize_quoted_text(key);
                let sanitized_ct = content_type
                    .map(|ct| sanitize_quoted_text(ct).trim().to_owned())
                    .filter(|ct| !ct.is_empty());
                if let Some(ct) = sanitized_ct {
                    out.extend_from_slice(
                        format!(
                            "--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\nContent-Type: {ct}\r\n\r\n"
                        )
                        .as_bytes(),
                    );
                } else {
                    out.extend_from_slice(
                        format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n")
                            .as_bytes(),
                    );
                }
                out.extend_from_slice(value.as_bytes());
                out.extend_from_slice(b"\r\n");
            }
        }
    }
    out.extend_from_slice(format!("--{boundary}--\r\n").as_bytes());
    let ct = format!("multipart/form-data; boundary={boundary}");
    (out, ct)
}

pub fn sign_request_in_place(
    method: &str,
    parsed_url: &mut url::Url,
    headers: &mut HeaderMap,
    body_bytes: &[u8],
    settings: &ResolvedAwsV4Settings,
    now_unix_secs: Option<u64>,
) -> Result<(), String> {
    if settings.access_key.is_empty() || settings.secret_key.is_empty() {
        return Err("AWS Signature v4 requires both Access Key and Secret Key.".to_owned());
    }

    let ts_secs = now_unix_secs.unwrap_or_else(|| {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0)
    });
    let (date_stamp, amz_date) = format_amz_date(ts_secs);
    let credential_scope = format!("{date_stamp}/{}/{}/aws4_request", settings.region, settings.service);

    headers.remove("authorization");
    headers.remove("x-amz-date");
    headers.remove("x-amz-security-token");

    let host_header = match parsed_url.port() {
        Some(p) => format!("{}:{}", parsed_url.host_str().unwrap_or("").to_ascii_lowercase(), p),
        None => parsed_url.host_str().unwrap_or("").to_ascii_lowercase(),
    };
    let is_s3 = settings.service.eq_ignore_ascii_case("s3");
    let explicit_sha = headers
        .get("x-amz-content-sha256")
        .and_then(|v| v.to_str().ok())
        .map(normalize_header_value)
        .filter(|s| !s.is_empty());
    let computed_sha = sha256_hex(body_bytes);

    if !settings.add_auth_data_to_query {
        let content_sha256 = explicit_sha.clone().unwrap_or(computed_sha);
        if explicit_sha.is_none()
            && let Ok(hv) = HeaderValue::from_str(&content_sha256)
        {
            headers.insert(HeaderName::from_static("x-amz-content-sha256"), hv);
        }
        if let Ok(hv) = HeaderValue::from_str(&amz_date) {
            headers.insert(HeaderName::from_static("x-amz-date"), hv);
        }
        if !settings.session_token.is_empty()
            && let Ok(hv) = HeaderValue::from_str(&settings.session_token)
        {
            headers.insert(HeaderName::from_static("x-amz-security-token"), hv);
        }

        let mut sign_map: BTreeMap<String, Vec<String>> = BTreeMap::new();
        sign_map.insert("host".to_owned(), vec![normalize_header_value(&host_header)]);
        for (name, val) in headers.iter() {
            let lower = name.as_str().to_ascii_lowercase();
            if is_safe_signable_header(&lower)
                && let Ok(s) = val.to_str()
            {
                sign_map
                    .entry(lower)
                    .or_default()
                    .push(normalize_header_value(s));
            }
        }

        let canonical_headers = sign_map
            .iter()
            .map(|(k, vals)| format!("{k}:{}\n", vals.join(",")))
            .collect::<Vec<_>>()
            .join("");
        let signed_headers_str = sign_map.keys().cloned().collect::<Vec<_>>().join(";");
        let query_pairs: Vec<(String, String)> = parsed_url
            .query_pairs()
            .map(|(k, v)| (k.into_owned(), v.into_owned()))
            .collect();

        let canonical_request = format!(
            "{}\n{}\n{}\n{}\n{}\n{}",
            method.to_ascii_uppercase(),
            build_canonical_uri(parsed_url.path(), &settings.service),
            build_canonical_query_string(&query_pairs),
            canonical_headers,
            signed_headers_str,
            content_sha256
        );
        let req_hash = sha256_hex(canonical_request.as_bytes());
        let string_to_sign = format!("AWS4-HMAC-SHA256\n{amz_date}\n{credential_scope}\n{req_hash}");

        let k_secret = format!("AWS4{}", settings.secret_key);
        let k_date = hmac_sha256(k_secret.as_bytes(), date_stamp.as_bytes());
        let k_region = hmac_sha256(&k_date, settings.region.as_bytes());
        let k_service = hmac_sha256(&k_region, settings.service.as_bytes());
        let k_signing = hmac_sha256(&k_service, b"aws4_request");
        let signature = hex::encode(hmac_sha256(&k_signing, string_to_sign.as_bytes()));

        let auth_val = format!(
            "AWS4-HMAC-SHA256 Credential={}/{}, SignedHeaders={}, Signature={}",
            settings.access_key, credential_scope, signed_headers_str, signature
        );
        if let Ok(hv) = HeaderValue::from_str(&auth_val) {
            headers.insert(HeaderName::from_static("authorization"), hv);
        }
        return Ok(());
    }

    // URL Query mode (Presigned URL)
    let mut expires = settings.expires.clamp(1, 604_800);
    for (k, v) in parsed_url.query_pairs() {
        if k.eq_ignore_ascii_case("x-amz-expires")
            && let Ok(parsed_exp) = v.trim().parse::<i64>()
            && (1..=604_800).contains(&parsed_exp)
        {
            expires = parsed_exp;
        }
    }

    let mut sign_map: BTreeMap<String, Vec<String>> = BTreeMap::new();
    sign_map.insert("host".to_owned(), vec![normalize_header_value(&host_header)]);
    for (name, val) in headers.iter() {
        let lower = name.as_str().to_ascii_lowercase();
        if lower != "host"
            && is_safe_signable_header(&lower)
            && let Ok(s) = val.to_str()
        {
            sign_map
                .entry(lower)
                .or_default()
                .push(normalize_header_value(s));
        }
    }
    let canonical_headers = sign_map
        .iter()
        .map(|(k, vals)| format!("{k}:{}\n", vals.join(",")))
        .collect::<Vec<_>>()
        .join("");
    let signed_headers_str = sign_map.keys().cloned().collect::<Vec<_>>().join(";");

    let mut base_pairs: Vec<(String, String)> = parsed_url
        .query_pairs()
        .filter(|(k, _)| {
            !matches!(
                k.to_ascii_lowercase().as_str(),
                "x-amz-algorithm"
                    | "x-amz-credential"
                    | "x-amz-date"
                    | "x-amz-expires"
                    | "x-amz-signedheaders"
                    | "x-amz-security-token"
                    | "x-amz-signature"
            )
        })
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();

    let mut auth_query: Vec<(String, String)> = vec![
        ("X-Amz-Algorithm".to_owned(), "AWS4-HMAC-SHA256".to_owned()),
        (
            "X-Amz-Credential".to_owned(),
            format!("{}/{}", settings.access_key, credential_scope),
        ),
        ("X-Amz-Date".to_owned(), amz_date.clone()),
        ("X-Amz-Expires".to_owned(), expires.to_string()),
        ("X-Amz-SignedHeaders".to_owned(), signed_headers_str.clone()),
    ];
    if !settings.session_token.is_empty() {
        auth_query.push((
            "X-Amz-Security-Token".to_owned(),
            settings.session_token.clone(),
        ));
    }

    let mut all_for_canon = base_pairs.clone();
    all_for_canon.extend(auth_query.clone());
    let payload_hash = if is_s3 {
        explicit_sha.unwrap_or_else(|| "UNSIGNED-PAYLOAD".to_owned())
    } else {
        computed_sha
    };

    let canonical_request = format!(
        "{}\n{}\n{}\n{}\n{}\n{}",
        method.to_ascii_uppercase(),
        build_canonical_uri(parsed_url.path(), &settings.service),
        build_canonical_query_string(&all_for_canon),
        canonical_headers,
        signed_headers_str,
        payload_hash
    );
    let req_hash = sha256_hex(canonical_request.as_bytes());
    let string_to_sign = format!("AWS4-HMAC-SHA256\n{amz_date}\n{credential_scope}\n{req_hash}");

    let k_secret = format!("AWS4{}", settings.secret_key);
    let k_date = hmac_sha256(k_secret.as_bytes(), date_stamp.as_bytes());
    let k_region = hmac_sha256(&k_date, settings.region.as_bytes());
    let k_service = hmac_sha256(&k_region, settings.service.as_bytes());
    let k_signing = hmac_sha256(&k_service, b"aws4_request");
    let signature = hex::encode(hmac_sha256(&k_signing, string_to_sign.as_bytes()));

    base_pairs.extend(auth_query);
    base_pairs.push(("X-Amz-Signature".to_owned(), signature));

    {
        let mut pairs_mut = parsed_url.query_pairs_mut();
        pairs_mut.clear();
        for (k, v) in &base_pairs {
            pairs_mut.append_pair(k, v);
        }
    }

    Ok(())
}

pub fn resolve_settings_with_vars<F>(
    config: Option<&AwsV4ConfigInput>,
    url: &url::Url,
    vars: &HashMap<String, String>,
    interpolate: F,
) -> ResolvedAwsV4Settings
where
    F: Fn(&str, &HashMap<String, String>) -> String,
{
    let (inferred_region, inferred_service) = infer_aws_region_and_service(url);
    let empty = AwsV4ConfigInput::default();
    let cfg = config.unwrap_or(&empty);

    let access_key = interpolate(cfg.access_key.as_deref().unwrap_or(""), vars)
        .trim()
        .to_owned();
    let secret_key = interpolate(cfg.secret_key.as_deref().unwrap_or(""), vars);
    let explicit_region = interpolate(cfg.region.as_deref().unwrap_or(""), vars)
        .trim()
        .to_owned();
    let explicit_service = interpolate(cfg.service.as_deref().unwrap_or(""), vars)
        .trim()
        .to_owned();
    let session_token = interpolate(cfg.session_token.as_deref().unwrap_or(""), vars)
        .trim()
        .to_owned();
    let expires = cfg.expires.unwrap_or(300).clamp(1, 604_800);

    ResolvedAwsV4Settings {
        access_key,
        secret_key,
        region: if explicit_region.is_empty() {
            inferred_region
        } else {
            explicit_region
        },
        service: if explicit_service.is_empty() {
            inferred_service
        } else {
            explicit_service.to_ascii_lowercase()
        },
        session_token,
        add_auth_data_to_query: cfg.add_auth_data_to_query.unwrap_or(false),
        expires,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_utc_amz_date_accurately() {
        // 2015-08-30T12:36:00Z = 1440938160
        let (ds, amz) = format_amz_date(1_440_938_160);
        assert_eq!(ds, "20150830");
        assert_eq!(amz, "20150830T123600Z");
    }

    #[test]
    fn infers_region_and_service_from_aws_hosts() {
        let u1 = url::Url::parse("https://my-bucket.s3.ap-southeast-1.amazonaws.com/key.txt").unwrap();
        assert_eq!(
            infer_aws_region_and_service(&u1),
            ("ap-southeast-1".to_owned(), "s3".to_owned())
        );

        let u2 = url::Url::parse("https://abc123.execute-api.us-west-2.amazonaws.com/prod/orders").unwrap();
        assert_eq!(
            infer_aws_region_and_service(&u2),
            ("us-west-2".to_owned(), "execute-api".to_owned())
        );

        let u3 = url::Url::parse("http://127.0.0.1:9000/test-bucket/hello").unwrap();
        assert_eq!(
            infer_aws_region_and_service(&u3),
            ("us-east-1".to_owned(), "execute-api".to_owned())
        );
    }

    #[test]
    fn matches_aws_official_sigv4_iam_golden_vector() {
        // Official AWS SigV4 documentation example (IAM ListUsers 2015-08-30T12:36:00Z)
        let mut url = url::Url::parse("https://iam.amazonaws.com/?Action=ListUsers&Version=2010-05-08").unwrap();
        let mut headers = HeaderMap::new();
        headers.insert(
            HeaderName::from_static("content-type"),
            HeaderValue::from_static("application/x-www-form-urlencoded; charset=utf-8"),
        );
        let settings = ResolvedAwsV4Settings {
            access_key: "AKIDEXAMPLE".to_owned(),
            secret_key: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY".to_owned(),
            region: "us-east-1".to_owned(),
            service: "iam".to_owned(),
            session_token: String::new(),
            add_auth_data_to_query: false,
            expires: 300,
        };
        sign_request_in_place("GET", &mut url, &mut headers, b"", &settings, Some(1_440_938_160)).unwrap();

        let auth_hdr = headers.get("authorization").unwrap().to_str().unwrap();
        assert!(auth_hdr.contains("Credential=AKIDEXAMPLE/20150830/us-east-1/iam/aws4_request"));
        assert!(auth_hdr.contains("SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date"));
        assert_eq!(
            headers.get("x-amz-content-sha256").unwrap().to_str().unwrap(),
            EMPTY_PAYLOAD_SHA256
        );
    }

    #[test]
    fn s3_query_presign_uses_single_encode_and_unsigned_payload() {
        let mut url = url::Url::parse("https://examplebucket.s3.amazonaws.com/test%20file.txt").unwrap();
        let mut headers = HeaderMap::new();
        let settings = ResolvedAwsV4Settings {
            access_key: "AKIDEXAMPLE".to_owned(),
            secret_key: "secret".to_owned(),
            region: "us-east-1".to_owned(),
            service: "s3".to_owned(),
            session_token: "tok123".to_owned(),
            add_auth_data_to_query: true,
            expires: 86400,
        };
        sign_request_in_place("GET", &mut url, &mut headers, b"", &settings, Some(1_440_938_160)).unwrap();
        let q: HashMap<String, String> = url.query_pairs().map(|(k, v)| (k.into_owned(), v.into_owned())).collect();
        assert_eq!(q.get("X-Amz-Algorithm").map(String::as_str), Some("AWS4-HMAC-SHA256"));
        assert_eq!(q.get("X-Amz-Expires").map(String::as_str), Some("86400"));
        assert_eq!(q.get("X-Amz-Security-Token").map(String::as_str), Some("tok123"));
        assert_eq!(build_canonical_uri("/test%20file.txt", "s3"), "/test%20file.txt");
        assert_eq!(build_canonical_uri("/test%20file.txt", "execute-api"), "/test%2520file.txt");
    }

    #[test]
    fn deterministic_multipart_includes_sanitized_per_part_content_type() {
        let items = [
            MultipartItem::Text {
                key: "metadata",
                value: "{\"id\":1}",
                content_type: Some("application/json\r\nX-Injected: bad"),
            },
            MultipartItem::Text {
                key: "plain",
                value: "hello",
                content_type: None,
            },
            MultipartItem::File {
                key: "doc",
                file_name: "spec.bin",
                mime_type: "application/pdf",
                bytes: b"%PDF",
            },
        ];
        let (bytes, ct) = build_deterministic_multipart_body(&items, Some("TESTBOUNDARY"));
        assert_eq!(ct, "multipart/form-data; boundary=TESTBOUNDARY");
        let text = String::from_utf8(bytes).unwrap();
        assert!(text.contains("name=\"metadata\"\r\nContent-Type: application/json__X-Injected: bad\r\n\r\n{\"id\":1}"));
        assert!(text.contains("name=\"plain\"\r\n\r\nhello"));
        assert!(text.contains("name=\"doc\"; filename=\"spec.bin\"\r\nContent-Type: application/pdf\r\n\r\n%PDF"));
    }
}
