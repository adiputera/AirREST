use base64::Engine as _;
use hmac::{Hmac, Mac};
use serde::Deserialize;
use serde_json::{Map, Value};
use sha2::{Sha256, Sha384, Sha512};
use std::collections::HashMap;
use std::time::{SystemTime, UNIX_EPOCH};

type HmacSha256 = Hmac<Sha256>;
type HmacSha384 = Hmac<Sha384>;
type HmacSha512 = Hmac<Sha512>;

#[derive(Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct JwtConfigInput {
    pub algorithm: Option<String>,
    pub secret: Option<String>,
    pub is_secret_base64_encoded: Option<bool>,
    #[allow(dead_code)]
    pub private_key: Option<String>,
    pub payload: Option<String>,
    pub headers: Option<String>,
    pub add_token_to: Option<String>,
    pub header_name: Option<String>,
    pub header_prefix: Option<String>,
    pub query_param_key: Option<String>,
    pub auto_iat: Option<bool>,
    pub auto_jti: Option<bool>,
    pub expires_in_seconds: Option<i64>,
}

fn decode_base64_flexible(raw: &str) -> Result<Vec<u8>, String> {
    let cleaned: String = raw
        .chars()
        .filter(|c| !c.is_whitespace())
        .map(|c| match c {
            '-' => '+',
            '_' => '/',
            other => other,
        })
        .collect();
    if cleaned.is_empty() {
        return Ok(Vec::new());
    }
    let unpadded = cleaned.trim_end_matches('=');
    base64::engine::general_purpose::STANDARD_NO_PAD
        .decode(unpadded)
        .map_err(|_| "JWT secret is not valid Base64.".to_owned())
}

fn parse_json_object(raw: &str, label: &str) -> Result<Map<String, Value>, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(Map::new());
    }
    let val: Value = serde_json::from_str(trimmed)
        .map_err(|e| format!("JWT {} must be valid JSON ({}).", label, e))?;
    match val {
        Value::Object(map) => Ok(map),
        _ => Err(format!("JWT {} must be a JSON object.", label)),
    }
}

fn sign_hmac(alg: &str, key_bytes: &[u8], signing_input: &[u8]) -> Result<Vec<u8>, String> {
    match alg {
        "HS256" => {
            let mut mac = HmacSha256::new_from_slice(key_bytes)
                .map_err(|_| "Invalid HMAC-SHA256 key.".to_owned())?;
            mac.update(signing_input);
            Ok(mac.finalize().into_bytes().to_vec())
        }
        "HS384" => {
            let mut mac = HmacSha384::new_from_slice(key_bytes)
                .map_err(|_| "Invalid HMAC-SHA384 key.".to_owned())?;
            mac.update(signing_input);
            Ok(mac.finalize().into_bytes().to_vec())
        }
        "HS512" => {
            let mut mac = HmacSha512::new_from_slice(key_bytes)
                .map_err(|_| "Invalid HMAC-SHA512 key.".to_owned())?;
            mac.update(signing_input);
            Ok(mac.finalize().into_bytes().to_vec())
        }
        other => Err(format!(
            "Native high-concurrency JWT signing only supports HS256/HS384/HS512 (received {}).",
            other
        )),
    }
}

pub fn sign_hs_jwt_token<F, J>(
    config: Option<&JwtConfigInput>,
    vars: &HashMap<String, String>,
    interpolate: F,
    gen_jti: J,
    now_secs_override: Option<i64>,
) -> Result<(String, String, String, String, String, String), String>
where
    F: Fn(&str, &HashMap<String, String>) -> String,
    J: Fn() -> String,
{
    let cfg = config.ok_or_else(|| "JWT configuration is missing.".to_owned())?;
    let raw_alg = interpolate(cfg.algorithm.as_deref().unwrap_or("HS256"), vars);
    let alg = raw_alg.trim().to_ascii_uppercase();
    if alg != "HS256" && alg != "HS384" && alg != "HS512" {
        return Err(format!(
            "Native high-concurrency JWT signing only supports HS256/HS384/HS512 (received {}).",
            alg
        ));
    }

    let secret_raw = interpolate(cfg.secret.as_deref().unwrap_or(""), vars);
    if secret_raw.is_empty() {
        return Err(format!("JWT algorithm {} requires a signing secret.", alg));
    }
    let key_bytes = if cfg.is_secret_base64_encoded.unwrap_or(false) {
        decode_base64_flexible(&secret_raw)?
    } else {
        secret_raw.into_bytes()
    };
    if key_bytes.is_empty() {
        return Err(format!(
            "JWT algorithm {} requires a non-empty signing secret.",
            alg
        ));
    }

    let headers_raw = interpolate(cfg.headers.as_deref().unwrap_or(""), vars);
    let payload_raw = interpolate(cfg.payload.as_deref().unwrap_or(""), vars);
    let custom_headers = parse_json_object(&headers_raw, "header")?;
    let mut payload_obj = parse_json_object(&payload_raw, "payload")?;

    let now_secs = now_secs_override.unwrap_or_else(|| {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0)
    });

    if cfg.auto_iat.unwrap_or(false) && !payload_obj.contains_key("iat") {
        payload_obj.insert("iat".to_owned(), Value::from(now_secs));
    }
    if let Some(exp_secs) = cfg.expires_in_seconds {
        if exp_secs > 0 && !payload_obj.contains_key("exp") {
            let base_iat = payload_obj
                .get("iat")
                .and_then(|v| v.as_i64())
                .unwrap_or(now_secs);
            payload_obj.insert("exp".to_owned(), Value::from(base_iat + exp_secs));
        }
    }
    if cfg.auto_jti.unwrap_or(false) && !payload_obj.contains_key("jti") {
        payload_obj.insert("jti".to_owned(), Value::from(gen_jti()));
    }

    let mut header_obj = Map::new();
    header_obj.insert("typ".to_owned(), Value::from("JWT"));
    for (k, v) in custom_headers {
        header_obj.insert(k, v);
    }
    header_obj.insert("alg".to_owned(), Value::from(alg.clone()));

    let header_json = serde_json::to_string(&Value::Object(header_obj))
        .map_err(|e| format!("Failed to serialize JWT header: {}", e))?;
    let payload_json = serde_json::to_string(&Value::Object(payload_obj))
        .map_err(|e| format!("Failed to serialize JWT payload: {}", e))?;

    let b64_url = base64::engine::general_purpose::URL_SAFE_NO_PAD;
    let encoded_header = b64_url.encode(header_json.as_bytes());
    let encoded_payload = b64_url.encode(payload_json.as_bytes());
    let signing_input = format!("{}.{}", encoded_header, encoded_payload);
    let sig_bytes = sign_hmac(&alg, &key_bytes, signing_input.as_bytes())?;
    let encoded_sig = b64_url.encode(sig_bytes);
    let token = format!("{}.{}", signing_input, encoded_sig);

    let add_to = if cfg.add_token_to.as_deref() == Some("query") {
        "query".to_owned()
    } else {
        "header".to_owned()
    };
    let header_name = {
        let resolved = interpolate(cfg.header_name.as_deref().unwrap_or(""), vars);
        let trimmed = resolved.trim();
        if trimmed.is_empty() {
            "Authorization".to_owned()
        } else {
            trimmed.to_owned()
        }
    };
    let header_prefix = match &cfg.header_prefix {
        Some(raw) => interpolate(raw, vars).trim().to_owned(),
        None => "Bearer".to_owned(),
    };
    let query_param_key = {
        let resolved = interpolate(cfg.query_param_key.as_deref().unwrap_or(""), vars);
        let trimmed = resolved.trim();
        if trimmed.is_empty() {
            "token".to_owned()
        } else {
            trimmed.to_owned()
        }
    };

    Ok((
        token,
        add_to,
        header_name,
        header_prefix,
        query_param_key,
        alg,
    ))
}

pub fn attach_hs_jwt_to_request<F, J>(
    config: Option<&JwtConfigInput>,
    parsed_url: &mut url::Url,
    auth_header: &mut Option<(String, String)>,
    vars: &HashMap<String, String>,
    interpolate: F,
    gen_jti: J,
) -> Result<(), String>
where
    F: Fn(&str, &HashMap<String, String>) -> String,
    J: Fn() -> String,
{
    let (token, add_to, header_name, header_prefix, query_param_key, _alg) =
        sign_hs_jwt_token(config, vars, interpolate, gen_jti, None)?;

    if add_to == "query" {
        let target_lower = query_param_key.to_ascii_lowercase();
        let mut pairs: Vec<(String, String)> = parsed_url
            .query_pairs()
            .filter(|(k, _)| k.to_ascii_lowercase() != target_lower)
            .map(|(k, v)| (k.into_owned(), v.into_owned()))
            .collect();
        pairs.push((query_param_key, token));
        let mut pairs_mut = parsed_url.query_pairs_mut();
        pairs_mut.clear();
        for (k, v) in pairs {
            pairs_mut.append_pair(&k, &v);
        }
    } else {
        let header_value = if header_prefix.is_empty() {
            token
        } else {
            format!("{} {}", header_prefix, token)
        };
        *auth_header = Some((header_name, header_value));
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn passthrough(input: &str, _vars: &HashMap<String, String>) -> String {
        input.to_owned()
    }

    #[test]
    fn signs_hs256_jwt_with_auto_claims_and_header() {
        let cfg = JwtConfigInput {
            algorithm: Some("HS256".to_owned()),
            secret: Some("my-super-secret".to_owned()),
            payload: Some(r#"{"sub":"user-1"}"#.to_owned()),
            headers: Some(r#"{"kid":"k1"}"#.to_owned()),
            auto_iat: Some(true),
            auto_jti: Some(true),
            expires_in_seconds: Some(3600),
            ..Default::default()
        };
        let vars = HashMap::new();
        let (token, add_to, header_name, header_prefix, _, alg) = sign_hs_jwt_token(
            Some(&cfg),
            &vars,
            passthrough,
            || "test-jti-uuid".to_owned(),
            Some(1_700_000_000),
        )
        .expect("should sign HS256 JWT");

        assert_eq!(alg, "HS256");
        assert_eq!(add_to, "header");
        assert_eq!(header_name, "Authorization");
        assert_eq!(header_prefix, "Bearer");

        let parts: Vec<&str> = token.split('.').collect();
        assert_eq!(parts.len(), 3);
        let decoded_payload = base64::engine::general_purpose::URL_SAFE_NO_PAD
            .decode(parts[1])
            .expect("payload b64");
        let payload_json: Value = serde_json::from_slice(&decoded_payload).expect("payload json");
        assert_eq!(payload_json["sub"], "user-1");
        assert_eq!(payload_json["iat"], 1_700_000_000);
        assert_eq!(payload_json["exp"], 1_700_003_600);
        assert_eq!(payload_json["jti"], "test-jti-uuid");
    }

    #[test]
    fn supports_base64_secret_and_query_attachment() {
        let secret_b64 = base64::engine::general_purpose::STANDARD.encode(b"raw-secret-bytes");
        let cfg = JwtConfigInput {
            algorithm: Some("HS512".to_owned()),
            secret: Some(secret_b64),
            is_secret_base64_encoded: Some(true),
            payload: Some(r#"{"role":"admin"}"#.to_owned()),
            add_token_to: Some("query".to_owned()),
            query_param_key: Some("jwt".to_owned()),
            ..Default::default()
        };
        let vars = HashMap::new();
        let mut url = url::Url::parse("https://example.com/items?jwt=old&keep=1").unwrap();
        let mut auth_header = None;
        attach_hs_jwt_to_request(
            Some(&cfg),
            &mut url,
            &mut auth_header,
            &vars,
            passthrough,
            || "id".to_owned(),
        )
        .expect("should attach to query");
        assert!(auth_header.is_none());
        let qp: Vec<(String, String)> = url
            .query_pairs()
            .map(|(k, v)| (k.into_owned(), v.into_owned()))
            .collect();
        assert_eq!(qp.len(), 2);
        assert_eq!(qp[0], ("keep".to_owned(), "1".to_owned()));
        assert_eq!(qp[1].0, "jwt");
        assert_eq!(qp[1].1.split('.').count(), 3);
    }
}
