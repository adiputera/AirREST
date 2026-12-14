//! Load-test scheduler loop, virtual-user workers, HTTP execution, and Tauri command handlers.

use super::helpers::{
    DecodedAttachments, check_and_boost_fd_limit, classify_http_status_outcome,
    classify_reqwest_error, decode_item_attachments, get_duration_seconds, get_target_vus_at_time,
    merge_vars_with_data_row, normalize_url_and_path, now_wall_ms, sanitize_url_secrets,
    select_data_row_index,
};
use super::metrics::PerfRunMetrics;
use super::request_builder::{
    DigestRetryState, PreparedReqwest, execute_reqwest_with_safe_redirects, prepare_reqwest,
};
use super::types::{
    ActiveRunControl, CapacityInfo, DataFileReadMode, MAX_DATA_FILE_ROWS, MAX_ERROR_SNIPPET_BYTES,
    MAX_PERF_RESPONSE_BYTES, NativePerfRunInput, NativeRequestItemInput, PerfBodyReadError,
    PerfCompleteEvent, PerfRunnerManager, PerfTickEvent, StartRunResult,
};
use crate::digest_auth::{
    DigestNonceCache, build_digest_authorization_header, parse_www_authenticate_digest,
    select_best_digest_challenge,
};
use crate::tls_proxy::{
    ClientCertificateInput, ProxyConfigInput, apply_cert_rule_to_client_builder,
    apply_proxy_to_client_builder, match_client_cert_for_url,
};
use reqwest::header::{HeaderName, HeaderValue};
use reqwest::{Client, redirect};
use std::collections::HashMap;
use std::sync::atomic::AtomicUsize;
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::watch;

type CertClientList = Arc<Vec<(ClientCertificateInput, Client)>>;

struct VuWorkerContext {
    client: Client,
    cert_clients: CertClientList,
    items: Arc<Vec<(NativeRequestItemInput, DecodedAttachments)>>,
    shared_vars: Arc<RwLock<Arc<HashMap<String, String>>>>,
    data_rows: Option<Arc<Vec<HashMap<String, String>>>>,
    data_mode: DataFileReadMode,
    seq_row_counter: Arc<AtomicUsize>,
    digest_cache: Arc<DigestNonceCache>,
    metrics: Arc<Mutex<PerfRunMetrics>>,
    effective_max_vus_usize: usize,
    follow_redirects: bool,
    think_time_ms: u64,
    run_start: Instant,
    deadline: Instant,
}

pub(super) fn check_performance_capacity_impl() -> CapacityInfo {
    let (soft, hard) = check_and_boost_fd_limit(32_768);
    CapacityInfo {
        soft_fd_limit: soft,
        hard_fd_limit: hard,
    }
}

pub(super) fn stop_performance_run_impl(run_id: &str, manager: &PerfRunnerManager) {
    if let Ok(guard) = manager.active_runs.lock()
        && let Some(ctrl) = guard.get(run_id)
    {
        let _ = ctrl.cancel_tx.send(true);
    }
}

pub(super) fn update_performance_variables_impl(
    run_id: &str,
    variables: HashMap<String, String>,
    manager: &PerfRunnerManager,
) {
    let target_vars = if let Ok(guard) = manager.active_runs.lock() {
        guard.get(run_id).map(|ctrl| ctrl.shared_vars.clone())
    } else {
        None
    };

    if let Some(shared_vars) = target_vars {
        let mut write_guard = shared_vars
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        *write_guard = Arc::new(variables);
    }
}

fn build_perf_http_clients(
    peak_vus: u32,
    timeout_ms: u64,
    ignore_ssl_errors: bool,
    proxy: Option<&ProxyConfigInput>,
    cert_rules: Vec<ClientCertificateInput>,
) -> Result<(Client, CertClientList), String> {
    let build_one = |cert_rule: Option<&ClientCertificateInput>| -> Result<Client, String> {
        let mut cb = Client::builder()
            .pool_max_idle_per_host(peak_vus as usize)
            .pool_idle_timeout(Duration::from_secs(30))
            .tcp_nodelay(true)
            .timeout(Duration::from_millis(timeout_ms))
            .connect_timeout(Duration::from_millis(timeout_ms.min(15_000)))
            // Always manage redirects manually so cross-origin & https->http downgrades strip sensitive headers.
            .redirect(redirect::Policy::none());
        if ignore_ssl_errors {
            cb = cb
                .danger_accept_invalid_certs(true)
                .danger_accept_invalid_hostnames(true);
        }
        cb = apply_proxy_to_client_builder(cb, proxy)?;
        if let Some(rule) = cert_rule {
            cb = apply_cert_rule_to_client_builder(cb, rule)?;
        }
        cb.build()
            .map_err(|e| format!("Failed to initialize HTTP client pool: {}", e))
    };

    let client = build_one(None)?;
    let mut cert_clients = Vec::new();
    for rule in cert_rules {
        if rule.enabled && !rule.cert_path.trim().is_empty() && !rule.key_path.trim().is_empty() {
            let built_cert_client = build_one(Some(&rule))?;
            cert_clients.push((rule, built_cert_client));
        }
    }
    Ok((client, Arc::new(cert_clients)))
}

async fn maybe_retry_digest_unauthorized(
    resp: reqwest::Response,
    digest_state: Option<DigestRetryState>,
    active_client: &Client,
    digest_cache: &DigestNonceCache,
    final_url: &str,
    follow_redirects: bool,
    custom_auth_key_lower: Option<&str>,
) -> Result<reqwest::Response, PerfBodyReadError> {
    if resp.status() != reqwest::StatusCode::UNAUTHORIZED {
        return Ok(resp);
    }
    let Some(mut d_state) = digest_state else {
        return Ok(resp);
    };

    let www_auth = resp
        .headers()
        .get(reqwest::header::WWW_AUTHENTICATE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let challenges = parse_www_authenticate_digest(&www_auth);
    let Some(best) = select_best_digest_challenge(&challenges, d_state.config.algorithm) else {
        return Ok(resp);
    };

    digest_cache.evict(
        &d_state.origin,
        &d_state.config.username,
        &d_state.config.realm,
    );
    if !d_state.had_manual_nonce {
        digest_cache.store(
            &d_state.origin,
            &d_state.config.username,
            best.clone(),
        );
    }
    let mut retry_cfg = d_state.config.clone();
    retry_cfg.nonce = best.nonce.clone().unwrap_or_default();
    if retry_cfg.realm.is_empty() {
        retry_cfg.realm = best.realm.clone().unwrap_or_default();
    }
    if retry_cfg.opaque.is_empty() {
        retry_cfg.opaque = best.opaque.clone().unwrap_or_default();
    }
    let body_slice = d_state.body_bytes.as_deref().unwrap_or(&[]);
    let Ok((auth_val, used_realm)) = build_digest_authorization_header(
        d_state.method.as_str(),
        &d_state.parsed_url,
        &retry_cfg,
        Some(&best),
        body_slice,
        Some(1),
    ) else {
        return Ok(resp);
    };

    if let Ok(hv) = HeaderValue::from_str(&auth_val) {
        d_state
            .headers
            .insert(HeaderName::from_static("authorization"), hv);
    }
    let mut retry_builder = active_client.request(d_state.method.clone(), final_url);
    if let Some(bytes) = d_state.body_bytes.clone() {
        retry_builder = retry_builder.body(bytes);
    }
    retry_builder = retry_builder.headers(d_state.headers);
    let retried = execute_reqwest_with_safe_redirects(
        active_client,
        retry_builder,
        final_url,
        follow_redirects,
        custom_auth_key_lower,
    )
    .await?;
    if retried.status() == reqwest::StatusCode::UNAUTHORIZED {
        digest_cache.evict(&d_state.origin, &d_state.config.username, &used_realm);
    }
    Ok(retried)
}

async fn read_limited_response_and_snippet(
    mut resp: reqwest::Response,
    follow_redirects: bool,
) -> Result<(reqwest::StatusCode, u64, Option<String>), PerfBodyReadError> {
    let status = resp.status();
    let (is_err, _) = classify_http_status_outcome(status, follow_redirects);
    if let Some(declared_len) = resp.content_length()
        && declared_len > MAX_PERF_RESPONSE_BYTES
    {
        return Err(PerfBodyReadError::SizeLimit(declared_len));
    }

    let mut bytes_received: u64 = 0;
    let mut snippet_buf: Vec<u8> = Vec::new();
    while let Some(chunk) = resp.chunk().await.map_err(PerfBodyReadError::Reqwest)? {
        bytes_received = bytes_received.saturating_add(chunk.len() as u64);
        if bytes_received > MAX_PERF_RESPONSE_BYTES {
            return Err(PerfBodyReadError::SizeLimit(bytes_received));
        }
        if is_err && snippet_buf.len() < MAX_ERROR_SNIPPET_BYTES {
            let rem = MAX_ERROR_SNIPPET_BYTES - snippet_buf.len();
            let take = chunk.len().min(rem);
            snippet_buf.extend_from_slice(&chunk[..take]);
        }
    }

    Ok((
        status,
        bytes_received,
        if is_err && !snippet_buf.is_empty() {
            Some(String::from_utf8_lossy(&snippet_buf).into_owned())
        } else {
            None
        },
    ))
}

fn record_request_outcome(
    metrics: &Mutex<PerfRunMetrics>,
    sec: u32,
    t_ms: u64,
    item: &NativeRequestItemInput,
    final_url: &str,
    follow_redirects: bool,
    res: Result<(reqwest::StatusCode, u64, Option<String>), PerfBodyReadError>,
) {
    let safe_url = sanitize_url_secrets(final_url);
    let Ok(mut guard) = metrics.lock() else {
        return;
    };
    match res {
        Ok((status, bytes_received, snippet)) => {
            let code = status.as_u16();
            let reason = status.canonical_reason().unwrap_or("");
            let (is_err, is_warn) = classify_http_status_outcome(status, follow_redirects);
            let cat = if is_err {
                format!("http_{}xx", code / 100)
            } else {
                String::new()
            };
            let msg = if is_err {
                format!("HTTP {} {}", code, reason).trim().to_string()
            } else {
                String::new()
            };
            guard.record(
                sec,
                &item.id,
                &item.name,
                &item.request.method,
                &safe_url,
                t_ms,
                bytes_received,
                code,
                reason,
                is_err,
                is_warn,
                &cat,
                &msg,
                snippet,
            );
        }
        Err(PerfBodyReadError::SizeLimit(limit_bytes)) => {
            let msg = format!(
                "Response exceeded the {} MiB limit ({} bytes).",
                MAX_PERF_RESPONSE_BYTES / (1024 * 1024),
                limit_bytes
            );
            guard.record(
                sec,
                &item.id,
                &item.name,
                &item.request.method,
                &safe_url,
                t_ms,
                limit_bytes,
                0,
                "Response Too Large",
                true,
                false,
                "response_too_large",
                &msg,
                None,
            );
        }
        Err(PerfBodyReadError::Reqwest(err)) => {
            let (cat, st_text) = classify_reqwest_error(&err);
            guard.record(
                sec,
                &item.id,
                &item.name,
                &item.request.method,
                &safe_url,
                t_ms,
                0,
                0,
                st_text,
                true,
                false,
                cat,
                &err.to_string(),
                None,
            );
        }
    }
}

async fn execute_item_in_vu(
    ctx: &VuWorkerContext,
    item: &NativeRequestItemInput,
    att: &DecodedAttachments,
    iter_vars: &HashMap<String, String>,
    vu_rx: &mut watch::Receiver<bool>,
) -> bool {
    let req_start = Instant::now();
    let approx_url = normalize_url_and_path(&item.request.url, &item.request.path_variables, iter_vars);
    let matched_cert_rules: Vec<ClientCertificateInput> =
        ctx.cert_clients.iter().map(|(r, _)| r.clone()).collect();
    let active_client: &Client = match_client_cert_for_url(&matched_cert_rules, &approx_url)
        .and_then(|matched| ctx.cert_clients.iter().find(|(r, _)| r.id == matched.id))
        .map(|(_, cl)| cl)
        .unwrap_or(&ctx.client);

    let prepared = match prepare_reqwest(
        active_client,
        item,
        att,
        iter_vars,
        ctx.digest_cache.as_ref(),
        ctx.follow_redirects,
    ) {
        Ok(p) => p,
        Err(err_msg) => {
            let t_ms = req_start.elapsed().as_millis() as u64;
            let sec = ctx.run_start.elapsed().as_secs() as u32;
            let safe_url = sanitize_url_secrets(&approx_url);
            if let Ok(mut guard) = ctx.metrics.lock() {
                guard.record(
                    sec,
                    &item.id,
                    &item.name,
                    &item.request.method,
                    &safe_url,
                    t_ms,
                    0,
                    0,
                    "Invalid URL",
                    true,
                    false,
                    "invalid_url",
                    &err_msg,
                    None,
                );
            }
            return true;
        }
    };

    let PreparedReqwest {
        builder,
        final_url,
        custom_auth_header_lower,
        digest_retry_state,
    } = prepared;

    let send_fut = async {
        let resp = execute_reqwest_with_safe_redirects(
            active_client,
            builder,
            &final_url,
            ctx.follow_redirects,
            custom_auth_header_lower.as_deref(),
        )
        .await?;
        let resp = maybe_retry_digest_unauthorized(
            resp,
            digest_retry_state,
            active_client,
            ctx.digest_cache.as_ref(),
            &final_url,
            ctx.follow_redirects,
            custom_auth_header_lower.as_deref(),
        )
        .await?;
        read_limited_response_and_snippet(resp, ctx.follow_redirects).await
    };

    tokio::select! {
        res = send_fut => {
            let t_ms = req_start.elapsed().as_millis() as u64;
            let sec = ctx.run_start.elapsed().as_secs() as u32;
            record_request_outcome(
                ctx.metrics.as_ref(),
                sec,
                t_ms,
                item,
                &final_url,
                ctx.follow_redirects,
                res,
            );
            true
        }
        _ = vu_rx.changed() => false,
    }
}

fn spawn_vu_worker(
    ctx: Arc<VuWorkerContext>,
    vu_idx: usize,
    mut vu_rx: watch::Receiver<bool>,
) -> tauri::async_runtime::JoinHandle<()> {
    tauri::async_runtime::spawn(async move {
        let mut vu_iteration: usize = 0;
        loop {
            if *vu_rx.borrow() || Instant::now() >= ctx.deadline {
                break;
            }
            let base_snapshot = {
                let guard = ctx
                    .shared_vars
                    .read()
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                Arc::clone(&*guard)
            };
            let row_opt = ctx.data_rows.as_ref().and_then(|rows| {
                if rows.is_empty() {
                    None
                } else {
                    let row_idx = select_data_row_index(
                        &ctx.data_mode,
                        rows.len(),
                        vu_idx,
                        ctx.effective_max_vus_usize,
                        vu_iteration,
                        &ctx.seq_row_counter,
                    );
                    rows.get(row_idx)
                }
            });
            vu_iteration = vu_iteration.wrapping_add(1);
            let iter_vars = merge_vars_with_data_row(&base_snapshot, row_opt);

            for (item, att) in ctx.items.iter() {
                if *vu_rx.borrow() || Instant::now() >= ctx.deadline {
                    break;
                }
                if !execute_item_in_vu(&ctx, item, att, iter_vars.as_ref(), &mut vu_rx).await {
                    break;
                }
            }

            if ctx.think_time_ms > 0 && !*vu_rx.borrow() && Instant::now() < ctx.deadline {
                let rem = ctx.deadline.saturating_duration_since(Instant::now());
                let sleep_dur = Duration::from_millis(ctx.think_time_ms).min(rem);
                tokio::select! {
                    _ = tokio::time::sleep(sleep_dur) => {}
                    _ = vu_rx.changed() => { break; }
                }
            }
        }
    })
}

pub(super) async fn start_performance_run_impl(
    app: AppHandle,
    input: NativePerfRunInput,
    manager: &PerfRunnerManager,
) -> Result<StartRunResult, String> {
    if input.items.is_empty() {
        return Err("No requests selected for performance run.".to_string());
    }
    if let Some(df) = &input.data_file
        && df.rows.len() > MAX_DATA_FILE_ROWS
    {
        return Err(format!(
            "Data file row count ({}) exceeds the native maximum limit of {} rows.",
            df.rows.len(),
            MAX_DATA_FILE_ROWS
        ));
    }

    let peak_vus = input.load_profile.virtual_users.clamp(1, 10_000);
    let (soft_fd, _hard_fd) = check_and_boost_fd_limit(((peak_vus as u64) * 2).max(4096));
    let mut warnings: Vec<String> = Vec::new();
    let mut effective_max_vus = peak_vus;

    if let Some(soft) = soft_fd
        && (peak_vus as u64) * 2 > soft
    {
        let safe_cap = (soft / 2).max(1) as u32;
        warnings.push(format!(
            "OS file descriptor soft limit ({}) may constrain {} VUs (recommended headroom ~{} VUs). Consider raising `ulimit -n` if sockets exhaust.",
            soft, peak_vus, safe_cap
        ));
        effective_max_vus = safe_cap.min(peak_vus);
    }

    let decoded_items: Vec<(NativeRequestItemInput, DecodedAttachments)> = input
        .items
        .iter()
        .map(|it| decode_item_attachments(it).map(|att| (it.clone(), att)))
        .collect::<Result<Vec<_>, _>>()?;

    let duration_sec = get_duration_seconds(&input.load_profile);
    let max_allowed_timeout_ms = (u64::from(duration_sec).saturating_mul(1000)).clamp(500, 300_000);
    let requested_timeout = if input.network.request_timeout_ms > 0 {
        input.network.request_timeout_ms
    } else {
        max_allowed_timeout_ms.min(60_000)
    };
    let timeout_ms = requested_timeout.clamp(500, max_allowed_timeout_ms);

    let (client, cert_clients_arc) = build_perf_http_clients(
        peak_vus,
        timeout_ms,
        input.network.ignore_ssl_errors,
        input.proxy.as_ref(),
        input.client_certificates.clone().unwrap_or_default(),
    )?;

    let (cancel_tx, cancel_rx) = watch::channel(false);
    let shared_vars: Arc<RwLock<Arc<HashMap<String, String>>>> =
        Arc::new(RwLock::new(Arc::new(input.initial_variables.clone())));
    {
        let mut guard = manager
            .active_runs
            .lock()
            .map_err(|_| "Performance runner lock poisoned.".to_string())?;
        for (_, prev) in guard.drain() {
            let _ = prev.cancel_tx.send(true);
        }
        guard.insert(
            input.run_id.clone(),
            ActiveRunControl {
                cancel_tx,
                shared_vars: shared_vars.clone(),
            },
        );
    }

    let run_id = input.run_id.clone();
    let run_start_wall_ms = now_wall_ms();
    let metrics = Arc::new(Mutex::new(PerfRunMetrics::new(
        &input.items,
        duration_sec,
        run_start_wall_ms,
    )));
    let items_arc = Arc::new(decoded_items);
    let data_mode = input
        .data_file
        .as_ref()
        .map(|d| d.read_mode.clone())
        .unwrap_or(DataFileReadMode::Sequential);
    let data_rows_arc: Option<Arc<Vec<HashMap<String, String>>>> = input.data_file.and_then(|d| {
        if d.rows.is_empty() {
            None
        } else {
            Some(Arc::new(d.rows))
        }
    });
    let seq_row_counter = Arc::new(AtomicUsize::new(0));
    let digest_cache = Arc::new(DigestNonceCache::new());
    let effective_max_vus_usize = (effective_max_vus as usize).max(1);
    let profile = input.load_profile.clone();
    let mut run_warnings = warnings.clone();

    tauri::async_runtime::spawn(async move {
        let run_start = Instant::now();
        let deadline = run_start + Duration::from_secs(duration_sec as u64);
        let worker_ctx = Arc::new(VuWorkerContext {
            client,
            cert_clients: cert_clients_arc,
            items: items_arc,
            shared_vars,
            data_rows: data_rows_arc,
            data_mode,
            seq_row_counter,
            digest_cache,
            metrics: metrics.clone(),
            effective_max_vus_usize,
            follow_redirects: input.network.follow_redirects,
            think_time_ms: profile.think_time_ms,
            run_start,
            deadline,
        });

        let mut active_vu_txs: Vec<watch::Sender<bool>> = Vec::new();
        let mut vu_handles = Vec::new();
        let mut last_tick_sec: i64 = -1;
        let mut next_vu_index: usize = 0;
        let mut scheduler_interval = tokio::time::interval(Duration::from_millis(250));
        let mut cancel_watch = cancel_rx.clone();

        loop {
            tokio::select! {
                _ = scheduler_interval.tick() => {}
                _ = cancel_watch.changed() => {
                    if *cancel_watch.borrow() {
                        break;
                    }
                }
            }

            if *cancel_rx.borrow() || Instant::now() >= deadline {
                break;
            }

            let elapsed = run_start.elapsed();
            let elapsed_sec = elapsed.as_secs_f64();
            let target_vus = get_target_vus_at_time(&profile, elapsed_sec).min(effective_max_vus);

            while (active_vu_txs.len() as u32) < target_vus {
                let (vu_tx, vu_rx) = watch::channel(false);
                active_vu_txs.push(vu_tx);
                let vu_idx = next_vu_index;
                next_vu_index += 1;
                vu_handles.push(spawn_vu_worker(worker_ctx.clone(), vu_idx, vu_rx));
            }

            while (active_vu_txs.len() as u32) > target_vus {
                if let Some(tx) = active_vu_txs.pop() {
                    let _ = tx.send(true);
                }
            }

            let cur_sec_u32 = (elapsed.as_secs() as u32).min(duration_sec.saturating_sub(1));
            if let Ok(mut guard) = metrics.lock() {
                guard.note_active_vus(cur_sec_u32, active_vu_txs.len() as u32);
            }

            let cur_sec = elapsed.as_secs() as i64;
            if cur_sec > last_tick_sec {
                last_tick_sec = cur_sec;
                if let Ok(guard) = metrics.lock() {
                    let bucket = if cur_sec > 0 {
                        let emit_sec = (cur_sec - 1) as u32;
                        guard.buckets.get(&emit_sec).map(PerfRunMetrics::export_bucket)
                    } else {
                        None
                    };
                    let tick = PerfTickEvent {
                        run_id: run_id.clone(),
                        elapsed_ms: elapsed.as_millis() as u64,
                        active_vus: active_vu_txs.len() as u32,
                        unauthorized_count: guard.unauthorized_count,
                        summary: guard.snapshot_summary(elapsed_sec),
                        bucket,
                        endpoints: guard.export_endpoints(elapsed_sec),
                        error_groups: guard.export_error_groups(),
                        error_samples: guard.error_samples.clone(),
                    };
                    let _ = app.emit("airrest:perf-tick", tick);
                }
            }
        }

        for tx in active_vu_txs.drain(..) {
            let _ = tx.send(true);
        }
        for h in vu_handles {
            let _ = h.await;
        }

        let stopped = *cancel_rx.borrow();
        let total_elapsed_ms = (run_start.elapsed().as_millis() as u64)
            .min((duration_sec as u64) * 1000)
            .max(1);
        let total_elapsed_sec = (total_elapsed_ms as f64) / 1000.0;

        if let Some(state) = app.try_state::<PerfRunnerManager>()
            && let Ok(mut guard) = state.active_runs.lock()
        {
            guard.remove(&run_id);
        }

        if let Ok(guard) = metrics.lock() {
            if guard.warning_count > 0 {
                run_warnings.push(format!(
                    "Received {} HTTP 3xx redirect response(s) while \"Follow HTTP redirects\" was disabled (counted as warnings, not errors).",
                    guard.warning_count
                ));
            }
            let complete = PerfCompleteEvent {
                run_id: run_id.clone(),
                status: if stopped { "stopped" } else { "completed" }.to_string(),
                duration_ms: total_elapsed_ms,
                failure_reason: None,
                summary: guard.snapshot_summary(total_elapsed_sec),
                time_series: guard.buckets.values().map(PerfRunMetrics::export_bucket).collect(),
                endpoints: guard.export_endpoints(total_elapsed_sec),
                error_groups: guard.export_error_groups(),
                error_samples: guard.error_samples.clone(),
                warnings: run_warnings,
            };
            let _ = app.emit("airrest:perf-complete", complete);
        }
    });

    Ok(StartRunResult {
        run_id: input.run_id,
        soft_fd_limit: soft_fd,
        effective_max_vus,
        warnings,
    })
}

#[cfg(test)]
mod tests {
    use super::super::helpers::{
        classify_http_status_outcome, get_duration_seconds, get_target_vus_at_time,
        interpolate_variables, merge_vars_with_data_row, normalize_url_and_path,
        sanitize_url_secrets, select_data_row_index, strip_json_comments,
    };
    use super::super::request_builder::{
        is_cross_origin_or_downgrade, strip_sensitive_headers_for_redirect,
    };
    use super::super::types::{
        ActiveRunControl, DataFileReadMode, KeyValuePairInput, LoadProfileConfigInput,
        PerfRunnerManager, StaircaseStepInput,
    };
    use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
    use std::collections::HashMap;
    use std::sync::atomic::AtomicUsize;
    use std::sync::{Arc, RwLock};
    use tokio::sync::watch;

    #[test]
    fn interpolates_variables_and_builtin_tokens() {
        let mut vars = HashMap::new();
        vars.insert("token".to_string(), "abc123".to_string());
        let out = interpolate_variables("Bearer {{token}} id={{$guid}} n={{$randomInt}}", &vars);
        assert!(out.starts_with("Bearer abc123 id="));
        assert!(!out.contains("{{$guid}}"));
        assert!(!out.contains("{{$randomInt}}"));
    }

    #[test]
    fn computes_load_curve_targets_across_profiles() {
        let mut handles = HashMap::new();
        handles.insert("spike".to_string(), vec![0.4, 0.5, 0.8]);
        let cfg = LoadProfileConfigInput {
            profile: "spike".to_string(),
            virtual_users: 100,
            base_load: 10,
            duration_value: 100,
            duration_unit: "seconds".to_string(),
            handles,
            staircase_steps: vec![],
            think_time_ms: 0,
        };
        assert_eq!(get_target_vus_at_time(&cfg, 10.0), 10);
        assert_eq!(get_target_vus_at_time(&cfg, 50.0), 100);
        assert_eq!(get_target_vus_at_time(&cfg, 90.0), 10);
    }

    #[test]
    fn computes_2d_staircase_targets_with_min_step_clamping() {
        let cfg = LoadProfileConfigInput {
            profile: "staircase".to_string(),
            virtual_users: 50,
            base_load: 5,
            duration_value: 20,
            duration_unit: "seconds".to_string(),
            handles: HashMap::new(),
            staircase_steps: vec![
                StaircaseStepInput {
                    end_norm: 0.05, // 1s -> clamped up to 5s (0.25)
                    virtual_users: 10,
                },
                StaircaseStepInput {
                    end_norm: 0.6,
                    virtual_users: 50,
                },
                StaircaseStepInput {
                    end_norm: 1.0,
                    virtual_users: 15,
                },
            ],
            think_time_ms: 0,
        };
        assert_eq!(get_target_vus_at_time(&cfg, 4.0), 10);
        assert_eq!(get_target_vus_at_time(&cfg, 6.0), 50);
        assert_eq!(get_target_vus_at_time(&cfg, 16.0), 15);
    }

    #[test]
    fn computes_high_step_count_stress_staircase_up_to_60_steps() {
        let steps: Vec<StaircaseStepInput> = (1..=20)
            .map(|idx| StaircaseStepInput {
                end_norm: (idx as f64) / 20.0,
                virtual_users: idx * 50,
            })
            .collect();
        let cfg = LoadProfileConfigInput {
            profile: "staircase".to_string(),
            virtual_users: 1000,
            base_load: 50,
            duration_value: 100,
            duration_unit: "seconds".to_string(),
            handles: HashMap::new(),
            staircase_steps: steps,
            think_time_ms: 0,
        };
        assert_eq!(get_target_vus_at_time(&cfg, 2.0), 50);
        assert_eq!(get_target_vus_at_time(&cfg, 52.0), 550);
        assert_eq!(get_target_vus_at_time(&cfg, 97.0), 1000);
    }

    #[test]
    fn strips_json_comments_without_touching_urls_in_strings() {
        let input =
            "{\n  // line comment\n  \"url\": \"https://example.com//keep\",\n  \"ok\": true /* inline */\n}";
        let cleaned = strip_json_comments(input);
        let parsed: serde_json::Value = serde_json::from_str(&cleaned).expect("valid json");
        assert_eq!(parsed["url"], "https://example.com//keep");
        assert_eq!(parsed["ok"], true);
    }

    #[test]
    fn selects_data_rows_for_sequential_and_per_vu_modes() {
        let seq = AtomicUsize::new(0);
        assert_eq!(
            select_data_row_index(&DataFileReadMode::Sequential, 3, 0, 2, 0, &seq),
            0
        );
        assert_eq!(
            select_data_row_index(&DataFileReadMode::Sequential, 3, 0, 2, 1, &seq),
            1
        );
        assert_eq!(
            select_data_row_index(&DataFileReadMode::Sequential, 3, 0, 2, 2, &seq),
            2
        );
        assert_eq!(
            select_data_row_index(&DataFileReadMode::Sequential, 3, 0, 2, 3, &seq),
            0
        );

        // Per-VU partitioned: 5 rows across 2 VUs => VU 0 gets [0,1], VU 1 gets [2,3,4]
        assert_eq!(
            select_data_row_index(&DataFileReadMode::PerVu, 5, 0, 2, 0, &seq),
            0
        );
        assert_eq!(
            select_data_row_index(&DataFileReadMode::PerVu, 5, 0, 2, 2, &seq),
            0
        );
        assert_eq!(
            select_data_row_index(&DataFileReadMode::PerVu, 5, 1, 2, 0, &seq),
            2
        );
        assert_eq!(
            select_data_row_index(&DataFileReadMode::PerVu, 5, 1, 2, 2, &seq),
            4
        );
        // Fewer rows than peak VUs falls back cleanly modulo row count
        assert_eq!(
            select_data_row_index(&DataFileReadMode::PerVu, 2, 3, 5, 0, &seq),
            1
        );
    }

    #[test]
    fn merges_iteration_data_row_over_base_variables() {
        let mut base = HashMap::new();
        base.insert("host".to_string(), "https://api.example.com".to_string());
        base.insert("userId".to_string(), "default-user".to_string());

        let mut row = HashMap::new();
        row.insert("userId".to_string(), "csv-user-42".to_string());

        let merged = merge_vars_with_data_row(&base, Some(&row));
        assert_eq!(
            interpolate_variables("{{host}}/users/{{userId}}", merged.as_ref()),
            "https://api.example.com/users/csv-user-42"
        );
    }

    #[test]
    fn clamps_request_timeout_to_test_duration_and_defaults_to_one_minute() {
        let short_cfg = LoadProfileConfigInput {
            profile: "fixed".to_string(),
            virtual_users: 5,
            base_load: 0,
            duration_value: 10,
            duration_unit: "seconds".to_string(),
            handles: HashMap::new(),
            staircase_steps: vec![],
            think_time_ms: 0,
        };
        let short_duration_ms =
            (u64::from(get_duration_seconds(&short_cfg)).saturating_mul(1000)).clamp(500, 300_000);
        assert_eq!(short_duration_ms, 10_000);
        assert_eq!(60_000u64.clamp(500, short_duration_ms), 10_000);

        let long_cfg = LoadProfileConfigInput {
            duration_value: 5,
            duration_unit: "minutes".to_string(),
            ..short_cfg
        };
        let long_duration_ms =
            (u64::from(get_duration_seconds(&long_cfg)).saturating_mul(1000)).clamp(500, 300_000);
        assert_eq!(long_duration_ms, 300_000);
        assert_eq!(
            long_duration_ms.min(60_000).clamp(500, long_duration_ms),
            60_000
        );
    }

    #[test]
    fn classifies_3xx_as_warning_when_follow_redirects_disabled() {
        assert_eq!(
            classify_http_status_outcome(reqwest::StatusCode::FOUND, false),
            (false, true)
        );
        assert_eq!(
            classify_http_status_outcome(reqwest::StatusCode::MOVED_PERMANENTLY, false),
            (false, true)
        );
        assert_eq!(
            classify_http_status_outcome(reqwest::StatusCode::FOUND, true),
            (true, false)
        );
        assert_eq!(
            classify_http_status_outcome(reqwest::StatusCode::INTERNAL_SERVER_ERROR, false),
            (true, false)
        );
        assert_eq!(
            classify_http_status_outcome(reqwest::StatusCode::OK, false),
            (false, false)
        );
    }

    #[test]
    fn stop_all_signals_and_drains_active_runs() {
        let mgr = PerfRunnerManager::default();
        let (tx1, rx1) = watch::channel(false);
        let (tx2, rx2) = watch::channel(false);
        {
            let mut guard = mgr.active_runs.lock().unwrap();
            guard.insert(
                "run-1".to_string(),
                ActiveRunControl {
                    cancel_tx: tx1,
                    shared_vars: Arc::new(RwLock::new(Arc::new(HashMap::new()))),
                },
            );
            guard.insert(
                "run-2".to_string(),
                ActiveRunControl {
                    cancel_tx: tx2,
                    shared_vars: Arc::new(RwLock::new(Arc::new(HashMap::new()))),
                },
            );
        }
        mgr.stop_all();
        assert!(*rx1.borrow());
        assert!(*rx2.borrow());
        assert!(mgr.active_runs.lock().unwrap().is_empty());
    }

    #[test]
    fn redirect_strips_auth_and_api_keys_on_cross_origin_and_https_downgrade() {
        let https_origin = url::Url::parse("https://api.example.com:8443/v1/login").unwrap();
        let same_origin = url::Url::parse("https://api.example.com:8443/v2/profile").unwrap();
        let downgrade_same_host_port =
            url::Url::parse("http://api.example.com:8443/v2/profile").unwrap();
        let cross_origin = url::Url::parse("https://cdn.other.example/asset").unwrap();

        assert!(!is_cross_origin_or_downgrade(&https_origin, &same_origin));
        assert!(is_cross_origin_or_downgrade(
            &https_origin,
            &downgrade_same_host_port
        ));
        assert!(is_cross_origin_or_downgrade(&https_origin, &cross_origin));

        let mut headers = HeaderMap::new();
        headers.insert(
            HeaderName::from_static("authorization"),
            HeaderValue::from_static("Bearer secret"),
        );
        headers.insert(
            HeaderName::from_static("cookie"),
            HeaderValue::from_static("sid=123"),
        );
        headers.insert(
            HeaderName::from_static("x-api-key"),
            HeaderValue::from_static("k1"),
        );
        headers.insert(
            HeaderName::from_static("x-custom-secret-hdr"),
            HeaderValue::from_static("k2"),
        );
        headers.insert(
            HeaderName::from_static("x-trace-id"),
            HeaderValue::from_static("keep-me"),
        );

        strip_sensitive_headers_for_redirect(&mut headers, Some("x-custom-secret-hdr"));
        assert!(!headers.contains_key("authorization"));
        assert!(!headers.contains_key("cookie"));
        assert!(!headers.contains_key("x-api-key"));
        assert!(!headers.contains_key("x-custom-secret-hdr"));
        assert_eq!(headers.get("x-trace-id").unwrap(), "keep-me");
    }

    #[test]
    fn normalizes_schemeless_url_and_path_vars_before_cert_match() {
        let mut vars = HashMap::new();
        vars.insert("host".to_string(), "mtls.internal.example".to_string());
        vars.insert("id".to_string(), "42".to_string());
        let pvs = vec![KeyValuePairInput {
            id: "pv1".to_string(),
            key: "id".to_string(),
            value: "{{id}}".to_string(),
            enabled: true,
        }];
        let normalized = normalize_url_and_path("{{host}}/orders/:id", &pvs, &vars);
        assert_eq!(normalized, "https://mtls.internal.example/orders/42");
    }

    #[test]
    fn sanitizes_sensitive_url_secrets_while_keeping_templates() {
        let out = sanitize_url_secrets(
            "https://alice:s3cr3t@api.example.com/v1/items?token=abc123&page=2&tpl={{apiToken}}",
        );
        assert_eq!(
            out,
            "https://[REDACTED]@api.example.com/v1/items?token=[REDACTED]&page=2&tpl={{apiToken}}"
        );
    }

    #[test]
    fn interpolates_all_expanded_dynamic_variables() {
        let tokens = [
            "$guid",
            "$randomUUID",
            "$timestamp",
            "$isoTimestamp",
            "$randomInt",
            "$randomBoolean",
            "$randomAlphaNumeric",
            "$randomHexColor",
            "$randomIP",
            "$randomFirstName",
            "$randomLastName",
            "$randomFullName",
            "$randomUserName",
            "$randomEmail",
            "$randomPhoneNumber",
            "$randomWord",
            "$randomCity",
            "$randomCountry",
            "$randomUrl",
            "$randomDatePast",
            "$randomDateFuture",
            "$randomPrice",
        ];
        let vars = HashMap::new();
        for tok in tokens {
            let tmpl = format!("{{{{{}}}}}", tok);
            let res = interpolate_variables(&tmpl, &vars);
            assert_ne!(res, tmpl, "token {} was not interpolated", tok);
            assert!(!res.is_empty(), "token {} resolved to empty string", tok);
        }
        assert!(interpolate_variables("{{$randomEmail}}", &vars).ends_with("@example.com"));
        assert!(interpolate_variables("{{$randomUrl}}", &vars).starts_with("https://example.com/"));
        assert!(interpolate_variables("{{$randomHexColor}}", &vars).starts_with('#'));
    }
}
