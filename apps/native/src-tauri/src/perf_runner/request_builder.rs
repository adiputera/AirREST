//! Request construction, auth signing, body encoding, and safe redirect execution.

use super::helpers::{
    DecodedAttachments, interpolate_variables, normalize_url_and_path, pseudo_uuid_v4,
    strip_json_comments,
};
use super::types::{ApiRequestInput, NativeRequestItemInput, PerfBodyReadError};
use crate::aws_sigv4::{self, MultipartItem, build_deterministic_multipart_body};
use crate::digest_auth::{
    DigestNonceCache, ResolvedDigestConfig, build_digest_authorization_header,
    resolve_digest_config_with_vars,
};
use crate::hawk_edgegrid;
use crate::jwt_hs;
use crate::oauth1_auth;
use base64::Engine as _;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use reqwest::{Client, Method};
use std::collections::{HashMap, HashSet};

pub(super) struct DigestRetryState {
    pub(super) config: ResolvedDigestConfig,
    pub(super) origin: String,
    pub(super) method: Method,
    pub(super) parsed_url: url::Url,
    pub(super) headers: HeaderMap,
    pub(super) body_bytes: Option<Vec<u8>>,
    pub(super) had_manual_nonce: bool,
}

pub(super) struct PreparedReqwest {
    pub(super) builder: reqwest::RequestBuilder,
    pub(super) final_url: String,
    pub(super) custom_auth_header_lower: Option<String>,
    pub(super) digest_retry_state: Option<DigestRetryState>,
}

struct PreparedBody {
    raw_bytes: Option<Vec<u8>>,
    deferred_multipart: Option<reqwest::multipart::Form>,
    deferred_form: Option<Vec<(String, String)>>,
}

fn apply_query_params(
    req: &ApiRequestInput,
    parsed_url: &mut url::Url,
    vars: &HashMap<String, String>,
) {
    if req.params.is_empty() {
        return;
    }
    let mut cleared = HashSet::new();
    let mut existing_pairs: Vec<(String, String)> = parsed_url
        .query_pairs()
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();

    for p in &req.params {
        let p_key = interpolate_variables(p.key.trim(), vars);
        if p_key.is_empty() {
            continue;
        }
        if cleared.insert(p_key.clone()) {
            existing_pairs.retain(|(k, _)| k != &p_key);
        }
        if p.enabled {
            let p_val = interpolate_variables(&p.value, vars);
            existing_pairs.push((p_key, p_val));
        }
    }
    if existing_pairs.is_empty() {
        parsed_url.set_query(None);
    } else {
        let mut pairs_mut = parsed_url.query_pairs_mut();
        pairs_mut.clear();
        for (k, v) in existing_pairs {
            pairs_mut.append_pair(&k, &v);
        }
    }
}

fn resolve_pre_request_auth(
    req: &ApiRequestInput,
    parsed_url: &mut url::Url,
    vars: &HashMap<String, String>,
) -> Result<Option<(String, String)>, String> {
    let mut auth_header: Option<(String, String)> = None;
    match req.auth.auth_type.as_str() {
        "bearer" => {
            if let Some(tok) = &req.auth.bearer_token {
                let resolved = interpolate_variables(tok.trim(), vars);
                if !resolved.is_empty() {
                    auth_header = Some(("Authorization".to_string(), format!("Bearer {}", resolved)));
                }
            }
        }
        "basic" => {
            let u = interpolate_variables(req.auth.basic_username.as_deref().unwrap_or(""), vars);
            let p = interpolate_variables(req.auth.basic_password.as_deref().unwrap_or(""), vars);
            if !u.is_empty() || !p.is_empty() {
                let encoded =
                    base64::engine::general_purpose::STANDARD.encode(format!("{}:{}", u, p));
                auth_header = Some(("Authorization".to_string(), format!("Basic {}", encoded)));
            }
        }
        "apikey" => {
            let key = interpolate_variables(req.auth.api_key_key.as_deref().unwrap_or("").trim(), vars);
            let val = interpolate_variables(req.auth.api_key_value.as_deref().unwrap_or("").trim(), vars);
            if !key.trim().is_empty() && !val.is_empty() {
                if req.auth.api_key_in.as_deref() == Some("query") {
                    let mut pairs: Vec<(String, String)> = parsed_url
                        .query_pairs()
                        .filter(|(k, _)| k != key.trim())
                        .map(|(k, v)| (k.into_owned(), v.into_owned()))
                        .collect();
                    pairs.push((key.trim().to_string(), val));
                    let mut pairs_mut = parsed_url.query_pairs_mut();
                    pairs_mut.clear();
                    for (k, v) in pairs {
                        pairs_mut.append_pair(&k, &v);
                    }
                } else {
                    auth_header = Some((key.trim().to_string(), val));
                }
            }
        }
        "jwt" => {
            jwt_hs::attach_hs_jwt_to_request(
                req.auth.jwt.as_ref(),
                parsed_url,
                &mut auth_header,
                vars,
                interpolate_variables,
                pseudo_uuid_v4,
            )?;
        }
        _ => {}
    }
    Ok(auth_header)
}

fn build_request_headers(
    req: &ApiRequestInput,
    vars: &HashMap<String, String>,
    auth_header: Option<(String, String)>,
    body_managed_ct: bool,
    suppress_auth_header: bool,
) -> (HeaderMap, bool) {
    let auth_key_lower = auth_header.as_ref().map(|(k, _)| k.to_ascii_lowercase());
    let is_awsv4 = req.auth.auth_type == "awsv4";

    let mut headers = HeaderMap::new();
    let mut cookie_parts: Vec<String> = Vec::new();
    let mut has_content_type = false;

    for h in &req.headers {
        if !h.enabled {
            continue;
        }
        let k = interpolate_variables(h.key.trim(), vars);
        let k_trim = k.trim();
        if k_trim.is_empty() {
            continue;
        }
        let k_lower = k_trim.to_ascii_lowercase();
        if auth_key_lower.as_deref() == Some(k_lower.as_str()) {
            continue;
        }
        if suppress_auth_header && k_lower == "authorization" {
            continue;
        }
        if is_awsv4
            && (k_lower == "authorization"
                || k_lower == "x-amz-date"
                || k_lower == "x-amz-security-token")
        {
            continue;
        }
        if body_managed_ct && k_lower == "content-type" && req.body_type == "form-data" {
            continue;
        }
        let v = interpolate_variables(&h.value, vars);
        if k_lower == "cookie" {
            if !v.is_empty() {
                cookie_parts.push(v);
            }
            continue;
        }
        if k_lower == "content-type" {
            has_content_type = true;
        }
        if let (Ok(hn), Ok(hv)) = (
            HeaderName::from_bytes(k_trim.as_bytes()),
            HeaderValue::from_str(&v),
        ) {
            headers.insert(hn, hv);
        }
    }

    if !cookie_parts.is_empty()
        && let Ok(hv) = HeaderValue::from_str(&cookie_parts.join("; "))
    {
        headers.insert(HeaderName::from_static("cookie"), hv);
    }

    if let Some((ak, av)) = auth_header
        && let (Ok(hn), Ok(hv)) = (HeaderName::from_bytes(ak.as_bytes()), HeaderValue::from_str(&av))
    {
        headers.insert(hn, hv);
    }

    (headers, has_content_type)
}

fn ensure_default_content_type(
    headers: &mut HeaderMap,
    has_content_type: bool,
    mime: &'static str,
) {
    if !has_content_type {
        headers.insert(
            HeaderName::from_static("content-type"),
            HeaderValue::from_static(mime),
        );
    }
}

fn build_form_data_body(
    req: &ApiRequestInput,
    attachments: &DecodedAttachments,
    vars: &HashMap<String, String>,
    headers: &mut HeaderMap,
    need_deterministic_bytes: bool,
) -> (Option<Vec<u8>>, Option<reqwest::multipart::Form>) {
    if need_deterministic_bytes {
        let mut text_storage: Vec<(String, String, Option<String>)> = Vec::new();
        let mut file_indices: Vec<(String, String, String, &Vec<u8>)> = Vec::new();
        for f in &req.body_form_data {
            if !f.enabled || f.key.trim().is_empty() {
                continue;
            }
            let k = interpolate_variables(f.key.trim(), vars);
            let custom_ct = f
                .content_type
                .as_deref()
                .map(|raw| {
                    interpolate_variables(raw, vars)
                        .replace(['\r', '\n', '\0'], "")
                        .trim()
                        .to_owned()
                })
                .filter(|s| !s.is_empty());
            if f.item_type == "file" {
                if let Some((fname, mime, bytes)) = attachments.form_files.get(&f.id) {
                    let resolved_mime = custom_ct.unwrap_or_else(|| mime.clone());
                    file_indices.push((k, fname.clone(), resolved_mime, bytes));
                }
            } else {
                text_storage.push((k, interpolate_variables(&f.value, vars), custom_ct));
            }
        }
        let mut mp_items: Vec<MultipartItem<'_>> = Vec::new();
        for (k, v, ct) in &text_storage {
            mp_items.push(MultipartItem::Text {
                key: k,
                value: v,
                content_type: ct.as_deref(),
            });
        }
        for (k, fname, mime, bytes) in &file_indices {
            mp_items.push(MultipartItem::File {
                key: k,
                file_name: fname,
                mime_type: mime,
                bytes: bytes.as_slice(),
            });
        }
        let (mp_bytes, mp_ct) = build_deterministic_multipart_body(&mp_items, None);
        if let Ok(hv) = HeaderValue::from_str(&mp_ct) {
            headers.insert(HeaderName::from_static("content-type"), hv);
        }
        return (Some(mp_bytes), None);
    }

    let mut form = reqwest::multipart::Form::new();
    for f in &req.body_form_data {
        if !f.enabled || f.key.trim().is_empty() {
            continue;
        }
        let k = interpolate_variables(f.key.trim(), vars);
        let custom_ct = f
            .content_type
            .as_deref()
            .map(|raw| {
                interpolate_variables(raw, vars)
                    .replace(['\r', '\n', '\0'], "")
                    .trim()
                    .to_owned()
            })
            .filter(|s| !s.is_empty());
        if f.item_type == "file" {
            if let Some((fname, mime, bytes)) = attachments.form_files.get(&f.id) {
                let resolved_mime = custom_ct.as_deref().unwrap_or(mime.as_str());
                let part = reqwest::multipart::Part::bytes(bytes.clone())
                    .file_name(fname.clone())
                    .mime_str(resolved_mime)
                    .unwrap_or_else(|_| reqwest::multipart::Part::bytes(bytes.clone()));
                form = form.part(k, part);
            }
        } else {
            let val = interpolate_variables(&f.value, vars);
            if let Some(ct) = custom_ct
                && let Ok(part) = reqwest::multipart::Part::text(val.clone()).mime_str(&ct)
            {
                form = form.part(k, part);
            } else {
                form = form.text(k, val);
            }
        }
    }
    (None, Some(form))
}

#[allow(clippy::too_many_arguments)]
fn build_request_body(
    req: &ApiRequestInput,
    method: &Method,
    attachments: &DecodedAttachments,
    vars: &HashMap<String, String>,
    headers: &mut HeaderMap,
    has_content_type: bool,
    need_raw_body_bytes: bool,
    follow_redirects: bool,
) -> PreparedBody {
    let mut out = PreparedBody {
        raw_bytes: None,
        deferred_multipart: None,
        deferred_form: None,
    };
    if *method == Method::GET || *method == Method::HEAD {
        return out;
    }

    let body_type = req.body_type.as_str();
    let raw_type = req.raw_type.as_deref().unwrap_or("text");
    if body_type == "json" || (body_type == "raw" && raw_type == "json") {
        ensure_default_content_type(headers, has_content_type, "application/json");
        let payload = strip_json_comments(&interpolate_variables(&req.body_content, vars));
        out.raw_bytes = Some(payload.into_bytes());
    } else if body_type == "graphql" {
        ensure_default_content_type(headers, has_content_type, "application/json");
        let q = interpolate_variables(
            req.graphql_query.as_deref().unwrap_or(&req.body_content),
            vars,
        );
        let raw_v = strip_json_comments(&interpolate_variables(
            req.graphql_variables.as_deref().unwrap_or(""),
            vars,
        ));
        let mut obj = serde_json::Map::new();
        obj.insert("query".to_string(), serde_json::Value::String(q));
        if let Ok(parsed_v) = serde_json::from_str::<serde_json::Value>(raw_v.trim()) {
            obj.insert("variables".to_string(), parsed_v);
        }
        out.raw_bytes = Some(serde_json::Value::Object(obj).to_string().into_bytes());
    } else if body_type == "xml" || (body_type == "raw" && raw_type == "xml") {
        ensure_default_content_type(headers, has_content_type, "application/xml");
        out.raw_bytes = Some(interpolate_variables(&req.body_content, vars).into_bytes());
    } else if body_type == "raw" && raw_type == "html" {
        ensure_default_content_type(headers, has_content_type, "text/html");
        out.raw_bytes = Some(interpolate_variables(&req.body_content, vars).into_bytes());
    } else if body_type == "raw" {
        ensure_default_content_type(headers, has_content_type, "text/plain");
        out.raw_bytes = Some(interpolate_variables(&req.body_content, vars).into_bytes());
    } else if body_type == "x-www-form-urlencoded" {
        ensure_default_content_type(headers, has_content_type, "application/x-www-form-urlencoded");
        let active: Vec<(String, String)> = req
            .body_url_encoded
            .iter()
            .filter(|it| it.enabled && !it.key.trim().is_empty())
            .map(|it| {
                (
                    interpolate_variables(it.key.trim(), vars),
                    interpolate_variables(&it.value, vars),
                )
            })
            .collect();
        if !active.is_empty() {
            if need_raw_body_bytes {
                let mut ser = url::form_urlencoded::Serializer::new(String::new());
                for (k, v) in &active {
                    ser.append_pair(k, v);
                }
                out.raw_bytes = Some(ser.finish().into_bytes());
            } else {
                out.deferred_form = Some(active);
            }
        } else {
            out.raw_bytes = Some(interpolate_variables(&req.body_content, vars).into_bytes());
        }
    } else if body_type == "form-data" {
        let (bytes, form) = build_form_data_body(
            req,
            attachments,
            vars,
            headers,
            need_raw_body_bytes || follow_redirects,
        );
        out.raw_bytes = bytes;
        out.deferred_multipart = form;
    } else if body_type == "binary"
        && let Some(bytes) = &attachments.binary
    {
        ensure_default_content_type(headers, has_content_type, "application/octet-stream");
        out.raw_bytes = Some(bytes.clone());
    }
    out
}

fn apply_post_body_auth(
    req: &ApiRequestInput,
    method: &Method,
    parsed_url: &mut url::Url,
    headers: &mut HeaderMap,
    raw_body_bytes: &mut Option<Vec<u8>>,
    vars: &HashMap<String, String>,
    digest_cache: &DigestNonceCache,
) -> Result<(String, Option<DigestRetryState>), String> {
    let mut final_url = parsed_url.to_string();
    match req.auth.auth_type.as_str() {
        "awsv4" => {
            let settings = aws_sigv4::resolve_settings_with_vars(
                req.auth.awsv4.as_ref(),
                parsed_url,
                vars,
                interpolate_variables,
            );
            let body_slice = raw_body_bytes.as_deref().unwrap_or(&[]);
            aws_sigv4::sign_request_in_place(
                &req.method,
                parsed_url,
                headers,
                body_slice,
                &settings,
                None,
            )?;
            final_url = parsed_url.to_string();
            Ok((final_url, None))
        }
        "oauth1" => {
            oauth1_auth::sign_request_in_place(
                &req.method,
                parsed_url,
                headers,
                raw_body_bytes.as_mut(),
                req.body_type == "x-www-form-urlencoded",
                req.auth.oauth1.as_ref(),
                vars,
                interpolate_variables,
                &pseudo_uuid_v4,
            )?;
            final_url = parsed_url.to_string();
            Ok((final_url, None))
        }
        "hawk" => {
            hawk_edgegrid::sign_hawk_in_place(
                &req.method,
                parsed_url,
                headers,
                raw_body_bytes.as_deref(),
                req.auth.hawk.as_ref(),
                vars,
                interpolate_variables,
                &pseudo_uuid_v4,
                None,
                None,
            )?;
            Ok((final_url, None))
        }
        "edgegrid" => {
            hawk_edgegrid::sign_edgegrid_in_place(
                &req.method,
                parsed_url,
                headers,
                raw_body_bytes.as_deref(),
                req.auth.edgegrid.as_ref(),
                vars,
                interpolate_variables,
                &pseudo_uuid_v4,
                None,
                None,
            )?;
            Ok((final_url, None))
        }
        "digest" => {
            let resolved_digest = resolve_digest_config_with_vars(
                req.auth.digest.as_ref(),
                vars,
                interpolate_variables,
            );
            let origin = DigestNonceCache::url_origin(parsed_url);
            let had_manual_nonce = !resolved_digest.nonce.is_empty();
            let cached = if !had_manual_nonce {
                digest_cache.get_and_increment(
                    &origin,
                    &resolved_digest.username,
                    &resolved_digest.realm,
                )
            } else {
                None
            };

            let body_slice = raw_body_bytes.as_deref().unwrap_or(&[]);
            if had_manual_nonce {
                let (auth_val, _) = build_digest_authorization_header(
                    &req.method,
                    parsed_url,
                    &resolved_digest,
                    None,
                    body_slice,
                    None,
                )?;
                if let Ok(hv) = HeaderValue::from_str(&auth_val) {
                    headers.insert(HeaderName::from_static("authorization"), hv);
                }
            } else if let Some((ch, nc)) = cached {
                let (auth_val, _) = build_digest_authorization_header(
                    &req.method,
                    parsed_url,
                    &resolved_digest,
                    Some(&ch),
                    body_slice,
                    Some(nc),
                )?;
                if let Ok(hv) = HeaderValue::from_str(&auth_val) {
                    headers.insert(HeaderName::from_static("authorization"), hv);
                }
            }

            let digest_retry_state = if !resolved_digest.disable_retry_request {
                Some(DigestRetryState {
                    config: resolved_digest,
                    origin,
                    method: method.clone(),
                    parsed_url: parsed_url.clone(),
                    headers: headers.clone(),
                    body_bytes: raw_body_bytes.clone(),
                    had_manual_nonce,
                })
            } else {
                None
            };
            Ok((final_url, digest_retry_state))
        }
        _ => Ok((final_url, None)),
    }
}

pub(super) fn prepare_reqwest(
    client: &Client,
    item: &NativeRequestItemInput,
    attachments: &DecodedAttachments,
    vars: &HashMap<String, String>,
    digest_cache: &DigestNonceCache,
    follow_redirects: bool,
) -> Result<PreparedReqwest, String> {
    let req = &item.request;
    let raw_url = normalize_url_and_path(&req.url, &req.path_variables, vars);

    let mut parsed_url =
        url::Url::parse(&raw_url).map_err(|e| format!("Invalid URL \"{}\": {}", raw_url, e))?;
    if parsed_url.scheme() != "http" && parsed_url.scheme() != "https" {
        return Err(format!("Unsupported protocol: {}", parsed_url.scheme()));
    }

    apply_query_params(req, &mut parsed_url, vars);
    let auth_header = resolve_pre_request_auth(req, &mut parsed_url, vars)?;
    let custom_auth_header_lower = auth_header.as_ref().map(|(k, _)| k.to_ascii_lowercase());

    let method = Method::from_bytes(req.method.to_uppercase().as_bytes())
        .map_err(|_| format!("Invalid HTTP method: {}", req.method))?;

    let body_managed_ct = method != Method::GET && method != Method::HEAD && req.body_type != "none";
    let auth_type = req.auth.auth_type.as_str();
    let is_hawk_with_body = auth_type == "hawk"
        && req
            .auth
            .hawk
            .as_ref()
            .and_then(|h| h.include_payload_hash)
            .unwrap_or(false);
    let need_raw_body_bytes =
        matches!(auth_type, "awsv4" | "digest" | "edgegrid") || is_hawk_with_body;
    let oauth1_header_mode = auth_type == "oauth1"
        && req
            .auth
            .oauth1
            .as_ref()
            .and_then(|o| o.add_params_to_header)
            .unwrap_or(true);
    let suppress_auth_header =
        matches!(auth_type, "digest" | "hawk" | "edgegrid") || oauth1_header_mode;

    let (mut headers, has_content_type) = build_request_headers(
        req,
        vars,
        auth_header,
        body_managed_ct,
        suppress_auth_header,
    );
    let mut body = build_request_body(
        req,
        &method,
        attachments,
        vars,
        &mut headers,
        has_content_type,
        need_raw_body_bytes,
        follow_redirects,
    );

    let (final_url, digest_retry_state) = apply_post_body_auth(
        req,
        &method,
        &mut parsed_url,
        &mut headers,
        &mut body.raw_bytes,
        vars,
        digest_cache,
    )?;

    let mut builder = client.request(method, &final_url);
    if let Some(bytes) = body.raw_bytes {
        builder = builder.body(bytes);
    } else if let Some(form) = body.deferred_multipart {
        builder = builder.multipart(form);
    } else if let Some(active) = body.deferred_form {
        builder = builder.form(&active);
    }

    Ok(PreparedReqwest {
        builder: builder.headers(headers),
        final_url,
        custom_auth_header_lower,
        digest_retry_state,
    })
}

pub(super) fn is_cross_origin_or_downgrade(prev_url: &url::Url, next_url: &url::Url) -> bool {
    if prev_url.scheme().eq_ignore_ascii_case("https")
        && next_url.scheme().eq_ignore_ascii_case("http")
    {
        return true;
    }
    !prev_url.scheme().eq_ignore_ascii_case(next_url.scheme())
        || prev_url.host_str().map(|h| h.to_ascii_lowercase())
            != next_url.host_str().map(|h| h.to_ascii_lowercase())
        || prev_url.port_or_known_default() != next_url.port_or_known_default()
}

pub(super) fn strip_sensitive_headers_for_redirect(
    headers: &mut HeaderMap,
    custom_auth_header_lower: Option<&str>,
) {
    const SENSITIVE_NAMES: &[&str] = &[
        "authorization",
        "proxy-authorization",
        "cookie",
        "cookie2",
        "x-api-key",
        "x-auth-token",
        "x-access-token",
        "x-api-token",
        "api-key",
        "x-amz-security-token",
        "x-amz-date",
        "x-amz-content-sha256",
    ];
    let to_remove: Vec<HeaderName> = headers
        .keys()
        .filter(|name| {
            let lower = name.as_str().to_ascii_lowercase();
            SENSITIVE_NAMES.contains(&lower.as_str())
                || custom_auth_header_lower == Some(lower.as_str())
                || lower.contains("api-key")
                || lower.contains("apikey")
                || lower.contains("auth-token")
                || lower.contains("access-token")
        })
        .cloned()
        .collect();
    for key in to_remove {
        headers.remove(key);
    }
}

pub(super) async fn execute_reqwest_with_safe_redirects(
    client: &Client,
    req_builder: reqwest::RequestBuilder,
    initial_url: &str,
    follow_redirects: bool,
    custom_auth_header_lower: Option<&str>,
) -> Result<reqwest::Response, PerfBodyReadError> {
    let initial_req = req_builder.build().map_err(PerfBodyReadError::Reqwest)?;
    if !follow_redirects {
        return client
            .execute(initial_req)
            .await
            .map_err(PerfBodyReadError::Reqwest);
    }

    let mut current_url =
        url::Url::parse(initial_url).unwrap_or_else(|_| initial_req.url().clone());
    let mut current_method = initial_req.method().clone();
    let mut current_headers = initial_req.headers().clone();
    let mut current_body_bytes: Option<Vec<u8>> = initial_req
        .body()
        .and_then(|b| b.as_bytes())
        .map(|slice| slice.to_vec());

    let mut first_request = Some(initial_req);
    const MAX_REDIRECT_HOPS: usize = 10;

    for hop in 0..=MAX_REDIRECT_HOPS {
        let req_to_send = if let Some(req) = first_request.take() {
            req
        } else {
            let mut b = client
                .request(current_method.clone(), current_url.as_str())
                .headers(current_headers.clone());
            if let Some(ref body_bytes) = current_body_bytes {
                b = b.body(body_bytes.clone());
            }
            b.build().map_err(PerfBodyReadError::Reqwest)?
        };

        let resp = client
            .execute(req_to_send)
            .await
            .map_err(PerfBodyReadError::Reqwest)?;

        let status = resp.status();
        if !status.is_redirection() || hop == MAX_REDIRECT_HOPS {
            return Ok(resp);
        }

        let Some(loc_header) = resp.headers().get(reqwest::header::LOCATION) else {
            return Ok(resp);
        };
        let Ok(loc_str) = loc_header.to_str() else {
            return Ok(resp);
        };
        let Ok(next_url) = current_url.join(loc_str) else {
            return Ok(resp);
        };
        let scheme = next_url.scheme().to_ascii_lowercase();
        if scheme != "http" && scheme != "https" {
            return Ok(resp);
        }

        let mut next_headers = current_headers.clone();
        if is_cross_origin_or_downgrade(&current_url, &next_url) {
            strip_sensitive_headers_for_redirect(&mut next_headers, custom_auth_header_lower);
        }

        if status == reqwest::StatusCode::SEE_OTHER
            || ((status == reqwest::StatusCode::MOVED_PERMANENTLY
                || status == reqwest::StatusCode::FOUND)
                && current_method == Method::POST)
        {
            current_method = Method::GET;
            current_body_bytes = None;
            next_headers.remove(reqwest::header::CONTENT_TYPE);
            next_headers.remove(reqwest::header::CONTENT_LENGTH);
        }

        current_url = next_url;
        current_headers = next_headers;
    }

    unreachable!("redirect loop exits at hop == MAX_REDIRECT_HOPS")
}
