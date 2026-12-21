use crate::crypto_utils::{
    hmac_sha1, hmac_sha256, now_unix_secs, percent_encode_rfc3986, sha1_digest,
};
use base64::Engine as _;
use hmac::{Hmac, KeyInit, Mac};
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use serde::Deserialize;
use sha2::{Digest, Sha256, Sha512};
use std::collections::HashMap;
use url::Url;

type HmacSha512 = Hmac<Sha512>;

#[derive(Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub(crate) struct OAuth1ConfigInput {
    pub(crate) signature_method: Option<String>,
    pub(crate) consumer_key: Option<String>,
    pub(crate) consumer_secret: Option<String>,
    pub(crate) token: Option<String>,
    pub(crate) token_secret: Option<String>,
    #[allow(dead_code)]
    pub(crate) private_key: Option<String>,
    pub(crate) callback: Option<String>,
    pub(crate) verifier: Option<String>,
    pub(crate) timestamp: Option<String>,
    pub(crate) nonce: Option<String>,
    pub(crate) version: Option<String>,
    pub(crate) realm: Option<String>,
    pub(crate) add_params_to_header: Option<bool>,
    pub(crate) add_empty_params_to_sign: Option<bool>,
    pub(crate) include_body_hash: Option<bool>,
    pub(crate) encode_signature: Option<bool>,
}

fn normalized_base_url(parsed: &Url) -> String {
    let scheme = parsed.scheme().to_ascii_lowercase();
    let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
    let port_part = match parsed.port() {
        Some(80) if scheme == "http" => String::new(),
        Some(443) if scheme == "https" => String::new(),
        Some(p) => format!(":{}", p),
        None => String::new(),
    };
    let path = if parsed.path().is_empty() {
        "/"
    } else {
        parsed.path()
    };
    format!("{}://{}{}{}", scheme, host, port_part, path)
}

fn default_timestamp() -> String {
    now_unix_secs().to_string()
}

fn default_nonce(gen_uuid: &dyn Fn() -> String) -> String {
    gen_uuid().replace('-', "")
}

pub(crate) fn sign_request_in_place<F>(
    method: &str,
    parsed_url: &mut Url,
    headers: &mut HeaderMap,
    raw_body_bytes: Option<&mut Vec<u8>>,
    is_form_urlencoded: bool,
    config: Option<&OAuth1ConfigInput>,
    vars: &HashMap<String, String>,
    interpolate: F,
    gen_uuid: &dyn Fn() -> String,
) -> Result<(), String>
where
    F: Fn(&str, &HashMap<String, String>) -> String,
{
    let cfg = config.ok_or_else(|| "OAuth 1.0 configuration is missing.".to_owned())?;
    let sig_method = interpolate(
        cfg.signature_method.as_deref().unwrap_or("HMAC-SHA1"),
        vars,
    )
    .trim()
    .to_ascii_uppercase();

    if sig_method.starts_with("RSA-") {
        return Err(format!(
            "OAuth 1.0 {} is not supported in Pure Rust fast-path; use the JS runner.",
            sig_method
        ));
    }

    let consumer_key = interpolate(cfg.consumer_key.as_deref().unwrap_or(""), vars)
        .trim()
        .to_string();
    let consumer_secret = interpolate(cfg.consumer_secret.as_deref().unwrap_or(""), vars);
    let token = interpolate(cfg.token.as_deref().unwrap_or(""), vars)
        .trim()
        .to_string();
    let token_secret = interpolate(cfg.token_secret.as_deref().unwrap_or(""), vars);
    let callback = interpolate(cfg.callback.as_deref().unwrap_or(""), vars)
        .trim()
        .to_string();
    let verifier = interpolate(cfg.verifier.as_deref().unwrap_or(""), vars)
        .trim()
        .to_string();
    let timestamp_raw = interpolate(cfg.timestamp.as_deref().unwrap_or(""), vars)
        .trim()
        .to_string();
    let timestamp = if timestamp_raw.is_empty() {
        default_timestamp()
    } else {
        timestamp_raw
    };
    let nonce_raw = interpolate(cfg.nonce.as_deref().unwrap_or(""), vars)
        .trim()
        .to_string();
    let nonce = if nonce_raw.is_empty() {
        default_nonce(gen_uuid)
    } else {
        nonce_raw
    };
    let version = match cfg.version.as_deref() {
        Some(v) => interpolate(v, vars).trim().to_string(),
        None => "1.0".to_string(),
    };
    let realm = interpolate(cfg.realm.as_deref().unwrap_or(""), vars)
        .trim()
        .to_string();
    let add_params_to_header = cfg.add_params_to_header.unwrap_or(true);
    let add_empty_params = cfg.add_empty_params_to_sign.unwrap_or(false);
    let include_body_hash = cfg.include_body_hash.unwrap_or(false);
    let encode_signature = cfg.encode_signature.unwrap_or(true);

    let http_method = method.to_ascii_uppercase();
    let base_url = normalized_base_url(parsed_url);

    let mut oauth_pairs: Vec<(String, String)> = Vec::with_capacity(9);
    let push_opt = |pairs: &mut Vec<(String, String)>, k: &str, v: String, always: bool| {
        if always || !v.is_empty() || add_empty_params {
            pairs.push((k.to_string(), v));
        }
    };
    push_opt(&mut oauth_pairs, "oauth_consumer_key", consumer_key, true);
    push_opt(&mut oauth_pairs, "oauth_token", token, false);
    push_opt(
        &mut oauth_pairs,
        "oauth_signature_method",
        sig_method.clone(),
        true,
    );
    push_opt(&mut oauth_pairs, "oauth_timestamp", timestamp, true);
    push_opt(&mut oauth_pairs, "oauth_nonce", nonce, true);
    push_opt(&mut oauth_pairs, "oauth_version", version, false);
    push_opt(&mut oauth_pairs, "oauth_callback", callback, false);
    push_opt(&mut oauth_pairs, "oauth_verifier", verifier, false);

    let body_slice: &[u8] = raw_body_bytes
        .as_deref()
        .map(|b| b.as_slice())
        .unwrap_or(&[]);

    if include_body_hash
        && !is_form_urlencoded
        && http_method != "GET"
        && http_method != "HEAD"
    {
        let digest_b64 = if sig_method.ends_with("SHA512") {
            let mut h = Sha512::new();
            h.update(body_slice);
            base64::engine::general_purpose::STANDARD.encode(h.finalize())
        } else if sig_method.ends_with("SHA256") {
            let mut h = Sha256::new();
            h.update(body_slice);
            base64::engine::general_purpose::STANDARD.encode(h.finalize())
        } else {
            let h = sha1_digest(body_slice);
            base64::engine::general_purpose::STANDARD.encode(h)
        };
        oauth_pairs.push(("oauth_body_hash".to_string(), digest_b64));
    }

    let mut sign_params: Vec<(String, String)> = Vec::new();
    for (k, v) in parsed_url.query_pairs() {
        if k != "oauth_signature" {
            sign_params.push((k.into_owned(), v.into_owned()));
        }
    }
    if is_form_urlencoded && !body_slice.is_empty() {
        for (k, v) in url::form_urlencoded::parse(body_slice) {
            if k != "oauth_signature" {
                sign_params.push((k.into_owned(), v.into_owned()));
            }
        }
    }
    for (k, v) in &oauth_pairs {
        sign_params.push((k.clone(), v.clone()));
    }

    let mut encoded_sorted: Vec<(String, String)> = sign_params
        .into_iter()
        .map(|(k, v)| (percent_encode_rfc3986(&k), percent_encode_rfc3986(&v)))
        .collect();
    encoded_sorted.sort();

    let normalized_params = encoded_sorted
        .into_iter()
        .map(|(k, v)| format!("{}={}", k, v))
        .collect::<Vec<_>>()
        .join("&");

    let base_string = format!(
        "{}&{}&{}",
        http_method,
        percent_encode_rfc3986(&base_url),
        percent_encode_rfc3986(&normalized_params)
    );

    let signing_key = format!(
        "{}&{}",
        percent_encode_rfc3986(&consumer_secret),
        percent_encode_rfc3986(&token_secret)
    );

    let signature = match sig_method.as_str() {
        "PLAINTEXT" => signing_key,
        "HMAC-SHA1" => {
            let mac = hmac_sha1(signing_key.as_bytes(), base_string.as_bytes());
            base64::engine::general_purpose::STANDARD.encode(mac)
        }
        "HMAC-SHA256" => {
            let mac = hmac_sha256(signing_key.as_bytes(), base_string.as_bytes());
            base64::engine::general_purpose::STANDARD.encode(mac)
        }
        "HMAC-SHA512" => {
            let mut mac = HmacSha512::new_from_slice(signing_key.as_bytes())
                .map_err(|_| "Invalid HMAC-SHA512 key.".to_owned())?;
            mac.update(base_string.as_bytes());
            base64::engine::general_purpose::STANDARD.encode(mac.finalize().into_bytes())
        }
        other => {
            return Err(format!(
                "Unsupported OAuth 1.0 signature method '{}' in native runner.",
                other
            ));
        }
    };

    if add_params_to_header {
        let mut parts: Vec<String> = Vec::with_capacity(oauth_pairs.len() + 2);
        if !realm.is_empty() {
            parts.push(format!("realm=\"{}\"", percent_encode_rfc3986(&realm)));
        }
        for (k, v) in oauth_pairs {
            parts.push(format!(
                "{}=\"{}\"",
                percent_encode_rfc3986(&k),
                percent_encode_rfc3986(&v)
            ));
        }
        let sig_val = if encode_signature {
            percent_encode_rfc3986(&signature)
        } else {
            signature
        };
        parts.push(format!("oauth_signature=\"{}\"", sig_val));

        let auth_val = format!("OAuth {}", parts.join(", "));
        if let Ok(hv) = HeaderValue::from_str(&auth_val) {
            headers.insert(HeaderName::from_static("authorization"), hv);
        }
        return Ok(());
    }

    let mut all_params = oauth_pairs;
    all_params.push(("oauth_signature".to_string(), signature));

    if is_form_urlencoded && http_method != "GET" && http_method != "HEAD" {
        if let Some(body_vec) = raw_body_bytes {
            let mut pairs: Vec<(String, String)> = url::form_urlencoded::parse(body_vec.as_slice())
                .map(|(k, v)| (k.into_owned(), v.into_owned()))
                .collect();
            pairs.extend(all_params);
            let mut ser = url::form_urlencoded::Serializer::new(String::new());
            for (k, v) in pairs {
                ser.append_pair(&k, &v);
            }
            *body_vec = ser.finish().into_bytes();
            return Ok(());
        }
    }

    let mut pairs_mut = parsed_url.query_pairs_mut();
    for (k, v) in all_params {
        pairs_mut.append_pair(&k, &v);
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn passthrough_interp(tmpl: &str, _vars: &HashMap<String, String>) -> String {
        tmpl.to_string()
    }

    fn fixed_uuid() -> String {
        "fixednonce1234".to_string()
    }

    #[test]
    fn rfc5849_hmac_sha1_test_vector() {
        // RFC 5849 §1.2 / §3.4 test vector
        let mut url = Url::parse("http://photos.example.net/photos?file=vacation.jpg&size=original").unwrap();
        let mut headers = HeaderMap::new();
        let cfg = OAuth1ConfigInput {
            signature_method: Some("HMAC-SHA1".to_string()),
            consumer_key: Some("dpf43f3p2l4k3l03".to_string()),
            consumer_secret: Some("kd94hf93k423kf44".to_string()),
            token: Some("nnch734d00sl2jdk".to_string()),
            token_secret: Some("pfkkdhi9sl3r4s00".to_string()),
            timestamp: Some("1191242096".to_string()),
            nonce: Some("kllo9940pd9333jh".to_string()),
            version: Some("1.0".to_string()),
            add_params_to_header: Some(true),
            encode_signature: Some(true),
            ..Default::default()
        };

        sign_request_in_place(
            "GET",
            &mut url,
            &mut headers,
            None,
            false,
            Some(&cfg),
            &HashMap::new(),
            passthrough_interp,
            &fixed_uuid,
        )
        .unwrap();

        let auth = headers.get("authorization").unwrap().to_str().unwrap();
        assert!(auth.contains("oauth_signature=\"tR3%2BTy81lMeYAr%2FFid0kMTYa%2FWM%3D\""));
    }

    #[test]
    fn plaintext_and_query_placement() {
        let mut url = Url::parse("https://api.example.com/resource").unwrap();
        let mut headers = HeaderMap::new();
        let cfg = OAuth1ConfigInput {
            signature_method: Some("PLAINTEXT".to_string()),
            consumer_key: Some("ck".to_string()),
            consumer_secret: Some("cs&".to_string()),
            token: Some("tk".to_string()),
            token_secret: Some("ts".to_string()),
            timestamp: Some("1700000000".to_string()),
            nonce: Some("nonce1".to_string()),
            add_params_to_header: Some(false),
            ..Default::default()
        };

        sign_request_in_place(
            "POST",
            &mut url,
            &mut headers,
            None,
            false,
            Some(&cfg),
            &HashMap::new(),
            passthrough_interp,
            &fixed_uuid,
        )
        .unwrap();

        assert!(headers.get("authorization").is_none());
        let query_str = url.query().unwrap();
        assert!(query_str.contains("oauth_consumer_key=ck"));
        assert!(query_str.contains("oauth_signature_method=PLAINTEXT"));
        assert!(query_str.contains("oauth_signature=cs%2526%26ts"));
    }
}
