use crate::aws_sigv4::{
    self, AwsV4ConfigInput, MultipartItem, build_deterministic_multipart_body,
};
use crate::digest_auth::{
    build_digest_authorization_header, parse_www_authenticate_digest,
    resolve_digest_config_with_vars, select_best_digest_challenge, DigestConfigInput,
    DigestNonceCache, ResolvedDigestConfig,
};
use crate::hawk_edgegrid::{self, EdgeGridConfigInput, HawkConfigInput};
use crate::jwt_hs::{self, JwtConfigInput};
use crate::oauth1_auth::{self, OAuth1ConfigInput};
use crate::perf_histogram::PerfHistogram;
use crate::tls_proxy::{
    apply_cert_rule_to_client_builder, apply_proxy_to_client_builder, match_client_cert_for_url,
    ClientCertificateInput, ProxyConfigInput,
};
use base64::Engine as _;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use reqwest::{Client, Method, redirect};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::watch;

const MAX_ERROR_SAMPLES: usize = 50;
const MAX_ERROR_SNIPPET_BYTES: usize = 4096;
const MAX_DATA_FILE_ROWS: usize = 50_000;
const MAX_PERF_RESPONSE_BYTES: u64 = 10 * 1024 * 1024;

static GLOBAL_COUNTER: AtomicU64 = AtomicU64::new(1);

struct ActiveRunControl {
    cancel_tx: watch::Sender<bool>,
    shared_vars: Arc<RwLock<Arc<HashMap<String, String>>>>,
}

#[derive(Default)]
pub struct PerfRunnerManager {
    active_runs: Mutex<HashMap<String, ActiveRunControl>>,
}

impl PerfRunnerManager {
    /// Cancels and removes every currently active performance run.
    pub fn stop_all(&self) {
        if let Ok(mut guard) = self.active_runs.lock() {
            for (_, ctrl) in guard.drain() {
                let _ = ctrl.cancel_tx.send(true);
            }
        }
    }
}

enum PerfBodyReadError {
    Reqwest(reqwest::Error),
    SizeLimit(u64),
}

#[allow(dead_code)]
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct KeyValuePairInput {
    pub id: String,
    pub key: String,
    pub value: String,
    pub enabled: bool,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FormDataItemInput {
    pub id: String,
    pub key: String,
    #[serde(rename = "type")]
    pub item_type: String,
    pub value: String,
    pub content_type: Option<String>,
    pub enabled: bool,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AuthConfigInput {
    #[serde(rename = "type")]
    pub auth_type: String,
    pub bearer_token: Option<String>,
    pub basic_username: Option<String>,
    pub basic_password: Option<String>,
    pub api_key_key: Option<String>,
    pub api_key_value: Option<String>,
    pub api_key_in: Option<String>,
    pub awsv4: Option<AwsV4ConfigInput>,
    pub oauth1: Option<OAuth1ConfigInput>,
    pub jwt: Option<JwtConfigInput>,
    pub digest: Option<DigestConfigInput>,
    pub hawk: Option<HawkConfigInput>,
    pub edgegrid: Option<EdgeGridConfigInput>,
}

#[allow(dead_code)]
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ApiRequestInput {
    pub id: String,
    pub name: String,
    pub method: String,
    pub url: String,
    #[serde(default)]
    pub params: Vec<KeyValuePairInput>,
    #[serde(default)]
    pub path_variables: Vec<KeyValuePairInput>,
    #[serde(default)]
    pub headers: Vec<KeyValuePairInput>,
    pub auth: AuthConfigInput,
    pub body_type: String,
    pub raw_type: Option<String>,
    #[serde(default)]
    pub body_content: String,
    pub graphql_query: Option<String>,
    pub graphql_variables: Option<String>,
    #[serde(default)]
    pub body_form_data: Vec<FormDataItemInput>,
    #[serde(default)]
    pub body_url_encoded: Vec<KeyValuePairInput>,
}

#[allow(dead_code)]
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentPayloadInput {
    pub field_key: Option<String>,
    pub file_name: String,
    pub mime_type: String,
    pub bytes_base64: String,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NativeRequestItemInput {
    pub id: String,
    pub name: String,
    pub path: String,
    pub request: ApiRequestInput,
    pub binary_base64: Option<String>,
    #[serde(default)]
    pub form_attachments: HashMap<String, AttachmentPayloadInput>,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct StaircaseStepInput {
    pub end_norm: f64,
    pub virtual_users: u32,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LoadProfileConfigInput {
    pub profile: String,
    pub virtual_users: u32,
    pub base_load: u32,
    pub duration_value: u32,
    pub duration_unit: String,
    #[serde(default)]
    pub handles: HashMap<String, Vec<f64>>,
    #[serde(default)]
    pub staircase_steps: Vec<StaircaseStepInput>,
    #[serde(default)]
    pub think_time_ms: u64,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NetworkOptionsInput {
    pub request_timeout_ms: u64,
    pub follow_redirects: bool,
    pub ignore_ssl_errors: bool,
}

#[derive(Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DataFileReadMode {
    Sequential,
    Random,
    PerVu,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NativeDataFileInput {
    pub read_mode: DataFileReadMode,
    #[serde(default)]
    pub rows: Vec<HashMap<String, String>>,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NativePerfRunInput {
    pub run_id: String,
    pub items: Vec<NativeRequestItemInput>,
    #[serde(default)]
    pub initial_variables: HashMap<String, String>,
    pub load_profile: LoadProfileConfigInput,
    pub network: NetworkOptionsInput,
    #[serde(default)]
    pub data_file: Option<NativeDataFileInput>,
    #[serde(default)]
    pub proxy: Option<ProxyConfigInput>,
    #[serde(default)]
    pub client_certificates: Option<Vec<ClientCertificateInput>>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CapacityInfo {
    pub soft_fd_limit: Option<u64>,
    pub hard_fd_limit: Option<u64>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct StartRunResult {
    pub run_id: String,
    pub soft_fd_limit: Option<u64>,
    pub effective_max_vus: u32,
    pub warnings: Vec<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MetricSnapshotOut {
    pub total_requests: u64,
    pub error_count: u64,
    pub warning_count: u64,
    pub error_rate_pct: f64,
    pub requests_per_sec: f64,
    pub max_requests_per_sec: u64,
    pub avg_ms: u64,
    pub min_ms: u64,
    pub max_ms: u64,
    pub p90_ms: u64,
    pub p95_ms: u64,
    pub p99_ms: u64,
    pub bytes_received: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RequestBucketMetricsOut {
    pub total_requests: u64,
    pub error_count: u64,
    pub error_rate_pct: f64,
    pub requests_per_sec: u64,
    pub avg_ms: u64,
    pub min_ms: u64,
    pub max_ms: u64,
    pub p90_ms: u64,
    pub p95_ms: u64,
    pub p99_ms: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TimeBucketOut {
    pub second: u32,
    pub timestamp_ms: u64,
    pub virtual_users: u32,
    pub total_requests: u64,
    pub error_count: u64,
    pub error_rate_pct: f64,
    pub requests_per_sec: u64,
    pub avg_ms: u64,
    pub min_ms: u64,
    pub max_ms: u64,
    pub p90_ms: u64,
    pub p95_ms: u64,
    pub p99_ms: u64,
    pub by_request: HashMap<String, RequestBucketMetricsOut>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct EndpointBreakdownOut {
    pub request_id: String,
    pub name: String,
    pub method: String,
    pub path: String,
    pub total_requests: u64,
    pub error_count: u64,
    pub warning_count: u64,
    pub error_rate_pct: f64,
    pub requests_per_sec: f64,
    pub max_requests_per_sec: u64,
    pub avg_ms: u64,
    pub min_ms: u64,
    pub max_ms: u64,
    pub p90_ms: u64,
    pub p95_ms: u64,
    pub p99_ms: u64,
    pub bytes_received: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ErrorGroupOut {
    pub key: String,
    pub status: u16,
    pub category: String,
    pub label: String,
    pub count: u64,
    pub request_ids: Vec<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ErrorSampleOut {
    pub id: String,
    pub timestamp_ms: u64,
    pub request_id: String,
    pub request_name: String,
    pub method: String,
    pub url: String,
    pub status: u16,
    pub status_text: String,
    pub category: String,
    pub message: String,
    pub response_snippet: Option<String>,
    pub time_ms: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PerfTickEvent {
    pub run_id: String,
    pub elapsed_ms: u64,
    pub active_vus: u32,
    pub unauthorized_count: u64,
    pub summary: MetricSnapshotOut,
    pub bucket: Option<TimeBucketOut>,
    pub endpoints: Vec<EndpointBreakdownOut>,
    pub error_groups: Vec<ErrorGroupOut>,
    pub error_samples: Vec<ErrorSampleOut>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PerfCompleteEvent {
    pub run_id: String,
    pub status: String,
    pub duration_ms: u64,
    pub failure_reason: Option<String>,
    pub summary: MetricSnapshotOut,
    pub time_series: Vec<TimeBucketOut>,
    pub endpoints: Vec<EndpointBreakdownOut>,
    pub error_groups: Vec<ErrorGroupOut>,
    pub error_samples: Vec<ErrorSampleOut>,
    pub warnings: Vec<String>,
}

struct EndpointAcc {
    id: String,
    name: String,
    method: String,
    path: String,
    hist: PerfHistogram,
    total_requests: u64,
    error_count: u64,
    warning_count: u64,
    bytes_received: u64,
}

struct ReqBucketAcc {
    hist: PerfHistogram,
    total_requests: u64,
    error_count: u64,
}

struct SecondBucketAcc {
    second: u32,
    timestamp_ms: u64,
    virtual_users: u32,
    hist: PerfHistogram,
    total_requests: u64,
    error_count: u64,
    by_request: HashMap<String, ReqBucketAcc>,
}

struct ErrorGroupAcc {
    status: u16,
    category: String,
    label: String,
    count: u64,
    request_ids: HashSet<String>,
}

struct PerfRunMetrics {
    run_start_wall_ms: u64,
    duration_sec: u32,
    total_hist: PerfHistogram,
    total_requests: u64,
    error_count: u64,
    warning_count: u64,
    unauthorized_count: u64,
    bytes_received: u64,
    endpoints: Vec<EndpointAcc>,
    endpoint_index: HashMap<String, usize>,
    buckets: BTreeMap<u32, SecondBucketAcc>,
    error_groups: HashMap<String, ErrorGroupAcc>,
    error_samples: Vec<ErrorSampleOut>,
}

impl PerfRunMetrics {
    fn new(items: &[NativeRequestItemInput], duration_sec: u32, run_start_wall_ms: u64) -> Self {
        let mut endpoints = Vec::with_capacity(items.len());
        let mut endpoint_index = HashMap::new();
        for (i, it) in items.iter().enumerate() {
            endpoint_index.insert(it.id.clone(), i);
            endpoints.push(EndpointAcc {
                id: it.id.clone(),
                name: it.name.clone(),
                method: it.request.method.to_uppercase(),
                path: it.path.clone(),
                hist: PerfHistogram::new(),
                total_requests: 0,
                error_count: 0,
                warning_count: 0,
                bytes_received: 0,
            });
        }
        Self {
            run_start_wall_ms,
            duration_sec,
            total_hist: PerfHistogram::new(),
            total_requests: 0,
            error_count: 0,
            warning_count: 0,
            unauthorized_count: 0,
            bytes_received: 0,
            endpoints,
            endpoint_index,
            buckets: BTreeMap::new(),
            error_groups: HashMap::new(),
            error_samples: Vec::new(),
        }
    }

    fn bucket_mut(&mut self, sec: u32) -> &mut SecondBucketAcc {
        let wall = self.run_start_wall_ms + (sec as u64) * 1000;
        self.buckets.entry(sec).or_insert_with(|| SecondBucketAcc {
            second: sec,
            timestamp_ms: wall,
            virtual_users: 0,
            hist: PerfHistogram::new(),
            total_requests: 0,
            error_count: 0,
            by_request: HashMap::new(),
        })
    }

    fn note_active_vus(&mut self, sec: u32, active_vus: u32) {
        let b = self.bucket_mut(sec);
        if active_vus > b.virtual_users {
            b.virtual_users = active_vus;
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn record(
        &mut self,
        sec: u32,
        request_id: &str,
        request_name: &str,
        method: &str,
        url: &str,
        time_ms: u64,
        bytes: u64,
        status: u16,
        status_text: &str,
        is_error: bool,
        is_warning: bool,
        err_category: &str,
        err_msg: &str,
        err_snippet: Option<String>,
    ) {
        let clamped_sec = sec.min(self.duration_sec.saturating_sub(1));
        self.total_requests += 1;
        if is_error {
            self.error_count += 1;
        }
        if is_warning {
            self.warning_count += 1;
        }
        if status == 401 {
            self.unauthorized_count += 1;
        }
        self.bytes_received += bytes;
        self.total_hist.record(time_ms);

        if let Some(&idx) = self.endpoint_index.get(request_id) {
            let ep = &mut self.endpoints[idx];
            ep.total_requests += 1;
            if is_error {
                ep.error_count += 1;
            }
            if is_warning {
                ep.warning_count += 1;
            }
            ep.bytes_received += bytes;
            ep.hist.record(time_ms);
        }

        {
            let b = self.bucket_mut(clamped_sec);
            b.total_requests += 1;
            if is_error {
                b.error_count += 1;
            }
            b.hist.record(time_ms);
            let rb = b
                .by_request
                .entry(request_id.to_string())
                .or_insert_with(|| ReqBucketAcc {
                    hist: PerfHistogram::new(),
                    total_requests: 0,
                    error_count: 0,
                });
            rb.total_requests += 1;
            if is_error {
                rb.error_count += 1;
            }
            rb.hist.record(time_ms);
        }

        if is_error {
            let key = format!("{}:{}", status, err_category);
            let grp = self.error_groups.entry(key).or_insert_with(|| ErrorGroupAcc {
                status,
                category: err_category.to_string(),
                label: if status > 0 {
                    format!("HTTP {} {}", status, status_text).trim().to_string()
                } else {
                    status_text.to_string()
                },
                count: 0,
                request_ids: HashSet::new(),
            });
            grp.count += 1;
            grp.request_ids.insert(request_id.to_string());

            if self.error_samples.len() < MAX_ERROR_SAMPLES {
                let sample_id = format!(
                    "err_{}_{}",
                    self.error_samples.len() + 1,
                    GLOBAL_COUNTER.fetch_add(1, Ordering::Relaxed)
                );
                self.error_samples.push(ErrorSampleOut {
                    id: sample_id,
                    timestamp_ms: now_wall_ms(),
                    request_id: request_id.to_string(),
                    request_name: request_name.to_string(),
                    method: method.to_string(),
                    url: url.to_string(),
                    status,
                    status_text: status_text.to_string(),
                    category: err_category.to_string(),
                    message: err_msg.to_string(),
                    response_snippet: err_snippet,
                    time_ms,
                });
            }
        }
    }

    fn snapshot_summary(&self, elapsed_sec: f64) -> MetricSnapshotOut {
        let safe_sec = elapsed_sec.max(0.001);
        let h = self.total_hist.summary();
        let err_pct = if self.total_requests > 0 {
            ((self.error_count as f64 / self.total_requests as f64) * 10000.0).round() / 100.0
        } else {
            0.0
        };
        let rps = ((self.total_requests as f64 / safe_sec) * 100.0).round() / 100.0;
        let max_rps = self
            .buckets
            .values()
            .map(|b| b.total_requests)
            .max()
            .unwrap_or(0);
        MetricSnapshotOut {
            total_requests: self.total_requests,
            error_count: self.error_count,
            warning_count: self.warning_count,
            error_rate_pct: err_pct,
            requests_per_sec: rps,
            max_requests_per_sec: max_rps,
            avg_ms: h.avg_ms,
            min_ms: h.min_ms,
            max_ms: h.max_ms,
            p90_ms: h.p90_ms,
            p95_ms: h.p95_ms,
            p99_ms: h.p99_ms,
            bytes_received: self.bytes_received,
        }
    }

    fn export_bucket(b: &SecondBucketAcc) -> TimeBucketOut {
        let h = b.hist.summary();
        let mut by_req = HashMap::with_capacity(b.by_request.len());
        for (req_id, rb) in &b.by_request {
            let rh = rb.hist.summary();
            let err_pct = if rb.total_requests > 0 {
                ((rb.error_count as f64 / rb.total_requests as f64) * 10000.0).round() / 100.0
            } else {
                0.0
            };
            by_req.insert(
                req_id.clone(),
                RequestBucketMetricsOut {
                    total_requests: rb.total_requests,
                    error_count: rb.error_count,
                    error_rate_pct: err_pct,
                    requests_per_sec: rb.total_requests,
                    avg_ms: rh.avg_ms,
                    min_ms: rh.min_ms,
                    max_ms: rh.max_ms,
                    p90_ms: rh.p90_ms,
                    p95_ms: rh.p95_ms,
                    p99_ms: rh.p99_ms,
                },
            );
        }
        let err_pct = if b.total_requests > 0 {
            ((b.error_count as f64 / b.total_requests as f64) * 10000.0).round() / 100.0
        } else {
            0.0
        };
        TimeBucketOut {
            second: b.second,
            timestamp_ms: b.timestamp_ms,
            virtual_users: b.virtual_users,
            total_requests: b.total_requests,
            error_count: b.error_count,
            error_rate_pct: err_pct,
            requests_per_sec: b.total_requests,
            avg_ms: h.avg_ms,
            min_ms: h.min_ms,
            max_ms: h.max_ms,
            p90_ms: h.p90_ms,
            p95_ms: h.p95_ms,
            p99_ms: h.p99_ms,
            by_request: by_req,
        }
    }

    fn export_endpoints(&self, elapsed_sec: f64) -> Vec<EndpointBreakdownOut> {
        let safe_sec = elapsed_sec.max(0.001);
        self.endpoints
            .iter()
            .map(|ep| {
                let h = ep.hist.summary();
                let err_pct = if ep.total_requests > 0 {
                    ((ep.error_count as f64 / ep.total_requests as f64) * 10000.0).round() / 100.0
                } else {
                    0.0
                };
                let rps = ((ep.total_requests as f64 / safe_sec) * 100.0).round() / 100.0;
                let max_rps = self
                    .buckets
                    .values()
                    .map(|b| b.by_request.get(&ep.id).map(|rb| rb.total_requests).unwrap_or(0))
                    .max()
                    .unwrap_or(0);
                EndpointBreakdownOut {
                    request_id: ep.id.clone(),
                    name: ep.name.clone(),
                    method: ep.method.clone(),
                    path: ep.path.clone(),
                    total_requests: ep.total_requests,
                    error_count: ep.error_count,
                    warning_count: ep.warning_count,
                    error_rate_pct: err_pct,
                    requests_per_sec: rps,
                    max_requests_per_sec: max_rps,
                    avg_ms: h.avg_ms,
                    min_ms: h.min_ms,
                    max_ms: h.max_ms,
                    p90_ms: h.p90_ms,
                    p95_ms: h.p95_ms,
                    p99_ms: h.p99_ms,
                    bytes_received: ep.bytes_received,
                }
            })
            .collect()
    }

    fn export_error_groups(&self) -> Vec<ErrorGroupOut> {
        let mut out: Vec<ErrorGroupOut> = self
            .error_groups
            .iter()
            .map(|(k, g)| ErrorGroupOut {
                key: k.clone(),
                status: g.status,
                category: g.category.clone(),
                label: g.label.clone(),
                count: g.count,
                request_ids: g.request_ids.iter().cloned().collect(),
            })
            .collect();
        out.sort_by(|a, b| b.count.cmp(&a.count));
        out
    }
}

fn now_wall_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn pseudo_random_u64() -> u64 {
    let mut x = now_wall_ms()
        ^ GLOBAL_COUNTER
            .fetch_add(1, Ordering::Relaxed)
            .wrapping_mul(0x9E37_79B9_7F4A_7C15);
    x ^= x >> 12;
    x ^= x << 25;
    x ^= x >> 27;
    x.wrapping_mul(0x2545_F491_4F6C_DD1D)
}

fn pseudo_uuid_v4() -> String {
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

fn iso_timestamp_from_secs(secs: u64) -> String {
    // Civil date conversion from Unix epoch seconds (Howard Hinnant algorithm)
    let z = (secs / 86400) as i64 + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let yr = y + if m <= 2 { 1 } else { 0 };
    let rem = secs % 86400;
    let hr = rem / 3600;
    let min = (rem % 3600) / 60;
    let sec = rem % 60;
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.000Z",
        yr, m, d, hr, min, sec
    )
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn resolve_dynamic_variable_rust(key: &str) -> Option<String> {
    const FIRST_NAMES: &[&str] = &[
        "Alex", "Jordan", "Taylor", "Morgan", "Casey", "Riley",
        "Quinn", "Avery", "Sam", "Jamie", "Drew", "Parker",
    ];
    const LAST_NAMES: &[&str] = &[
        "Smith", "Johnson", "Brown", "Lee", "Garcia", "Miller",
        "Davis", "Wilson", "Martinez", "Anderson", "Thomas", "Moore",
    ];
    const WORDS: &[&str] = &[
        "alpha", "beacon", "cobalt", "delta", "ember", "falcon",
        "glacier", "horizon", "nimbus", "orbit", "prism", "quartz",
    ];
    const CITIES: &[&str] = &[
        "Austin", "Seattle", "Denver", "Toronto", "London",
        "Berlin", "Tokyo", "Sydney", "Dublin", "Singapore",
    ];
    const COUNTRIES: &[&str] = &[
        "United States", "Canada", "United Kingdom", "Germany",
        "Japan", "Australia", "Singapore", "Netherlands",
    ];

    match key {
        "$guid" | "$randomUUID" => Some(pseudo_uuid_v4()),
        "$timestamp" => Some(now_unix_secs().to_string()),
        "$isoTimestamp" => Some(iso_timestamp_from_secs(now_unix_secs())),
        "$randomInt" => Some(((pseudo_random_u64() % 1000) + 1).to_string()),
        "$randomBoolean" => Some(if pseudo_random_u64() % 2 == 0 { "true" } else { "false" }.to_string()),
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

pub fn interpolate_variables(input: &str, vars: &HashMap<String, String>) -> String {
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
            if key.starts_with('$') {
                if let Some(dyn_val) = resolve_dynamic_variable_rust(key) {
                    out.push_str(&dyn_val);
                    rest = &after_open[end + 2..];
                    continue;
                }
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

fn strip_json_comments(input: &str) -> String {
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

fn substitute_path_vars(raw_url: &str, path_vars: &[KeyValuePairInput], vars: &HashMap<String, String>) -> String {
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

pub fn get_duration_seconds(profile: &LoadProfileConfigInput) -> u32 {
    let raw = profile.duration_value.max(1);
    if profile.duration_unit == "minutes" {
        (raw.saturating_mul(60)).min(3600)
    } else {
        raw.clamp(5, 3600)
    }
}

pub fn get_target_vus_at_time(profile: &LoadProfileConfigInput, elapsed_sec: f64) -> u32 {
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
struct DecodedAttachments {
    binary: Option<Vec<u8>>,
    form_files: HashMap<String, (String, String, Vec<u8>)>,
}

fn decode_item_attachments(item: &NativeRequestItemInput) -> Result<DecodedAttachments, String> {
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

struct DigestRetryState {
    config: ResolvedDigestConfig,
    origin: String,
    method: Method,
    parsed_url: url::Url,
    headers: HeaderMap,
    body_bytes: Option<Vec<u8>>,
    had_manual_nonce: bool,
}

fn normalize_url_and_path(
    raw_url: &str,
    path_vars: &[KeyValuePairInput],
    vars: &HashMap<String, String>,
) -> String {
    let mut url = interpolate_variables(raw_url.trim(), vars);
    url = substitute_path_vars(&url, path_vars, vars);

    let has_scheme = url
        .split_once("://")
        .map(|(s, _)| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || "+.-".contains(c)))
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

fn sanitize_url_secrets(raw_url: &str) -> String {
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

fn prepare_reqwest(
    client: &Client,
    item: &NativeRequestItemInput,
    attachments: &DecodedAttachments,
    vars: &HashMap<String, String>,
    digest_cache: &DigestNonceCache,
    follow_redirects: bool,
) -> Result<(reqwest::RequestBuilder, String, Option<String>, Option<DigestRetryState>), String> {
    let req = &item.request;
    let raw_url = normalize_url_and_path(&req.url, &req.path_variables, vars);

    let mut parsed_url = url::Url::parse(&raw_url).map_err(|e| format!("Invalid URL \"{}\": {}", raw_url, e))?;
    if parsed_url.scheme() != "http" && parsed_url.scheme() != "https" {
        return Err(format!("Unsupported protocol: {}", parsed_url.scheme()));
    }

    // Apply query params (clearing existing param keys managed by params array)
    if !req.params.is_empty() {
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

    // Resolve Auth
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
                let encoded = base64::engine::general_purpose::STANDARD.encode(format!("{}:{}", u, p));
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
                &mut parsed_url,
                &mut auth_header,
                vars,
                interpolate_variables,
                pseudo_uuid_v4,
            )?;
        }
        _ => {}
    }

    let mut final_url = parsed_url.to_string();
    let method = Method::from_bytes(req.method.to_uppercase().as_bytes())
        .map_err(|_| format!("Invalid HTTP method: {}", req.method))?;

    let body_managed_ct = req.method.to_uppercase() != "GET"
        && req.method.to_uppercase() != "HEAD"
        && req.body_type != "none";
    let is_awsv4 = req.auth.auth_type == "awsv4";
    let is_digest = req.auth.auth_type == "digest";
    let is_oauth1 = req.auth.auth_type == "oauth1";
    let is_hawk = req.auth.auth_type == "hawk";
    let is_edgegrid = req.auth.auth_type == "edgegrid";
    let is_hawk_with_body = is_hawk
        && req
            .auth
            .hawk
            .as_ref()
            .and_then(|h| h.include_payload_hash)
            .unwrap_or(false);
    let need_raw_body_bytes = is_awsv4 || is_digest || is_edgegrid || is_hawk_with_body;
    let oauth1_header_mode = is_oauth1
        && req
            .auth
            .oauth1
            .as_ref()
            .and_then(|o| o.add_params_to_header)
            .unwrap_or(true);
    let auth_key_lower = auth_header.as_ref().map(|(k, _)| k.to_ascii_lowercase());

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
        if (is_digest || is_hawk || is_edgegrid) && k_lower == "authorization" {
            continue;
        }
        if oauth1_header_mode && k_lower == "authorization" {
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

    if !cookie_parts.is_empty() {
        if let Ok(hv) = HeaderValue::from_str(&cookie_parts.join("; ")) {
            headers.insert(HeaderName::from_static("cookie"), hv);
        }
    }

    if let Some((ak, av)) = auth_header {
        if let (Ok(hn), Ok(hv)) = (
            HeaderName::from_bytes(ak.as_bytes()),
            HeaderValue::from_str(&av),
        ) {
            headers.insert(hn, hv);
        }
    }

    let mut raw_body_bytes: Option<Vec<u8>> = None;
    let mut deferred_multipart: Option<reqwest::multipart::Form> = None;
    let mut deferred_form: Option<Vec<(String, String)>> = None;

    if method != Method::GET && method != Method::HEAD {
        let body_type = req.body_type.as_str();
        let raw_type = req.raw_type.as_deref().unwrap_or("text");
        if body_type == "json" || (body_type == "raw" && raw_type == "json") {
            if !has_content_type {
                headers.insert(
                    HeaderName::from_static("content-type"),
                    HeaderValue::from_static("application/json"),
                );
            }
            let payload = strip_json_comments(&interpolate_variables(&req.body_content, vars));
            raw_body_bytes = Some(payload.into_bytes());
        } else if body_type == "graphql" {
            if !has_content_type {
                headers.insert(
                    HeaderName::from_static("content-type"),
                    HeaderValue::from_static("application/json"),
                );
            }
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
            raw_body_bytes = Some(serde_json::Value::Object(obj).to_string().into_bytes());
        } else if body_type == "xml" || (body_type == "raw" && raw_type == "xml") {
            if !has_content_type {
                headers.insert(
                    HeaderName::from_static("content-type"),
                    HeaderValue::from_static("application/xml"),
                );
            }
            raw_body_bytes = Some(interpolate_variables(&req.body_content, vars).into_bytes());
        } else if body_type == "raw" && raw_type == "html" {
            if !has_content_type {
                headers.insert(
                    HeaderName::from_static("content-type"),
                    HeaderValue::from_static("text/html"),
                );
            }
            raw_body_bytes = Some(interpolate_variables(&req.body_content, vars).into_bytes());
        } else if body_type == "raw" {
            if !has_content_type {
                headers.insert(
                    HeaderName::from_static("content-type"),
                    HeaderValue::from_static("text/plain"),
                );
            }
            raw_body_bytes = Some(interpolate_variables(&req.body_content, vars).into_bytes());
        } else if body_type == "x-www-form-urlencoded" {
            if !has_content_type {
                headers.insert(
                    HeaderName::from_static("content-type"),
                    HeaderValue::from_static("application/x-www-form-urlencoded"),
                );
            }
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
                    raw_body_bytes = Some(ser.finish().into_bytes());
                } else {
                    deferred_form = Some(active);
                }
            } else {
                raw_body_bytes = Some(interpolate_variables(&req.body_content, vars).into_bytes());
            }
        } else if body_type == "form-data" {
            if need_raw_body_bytes || follow_redirects {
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
                        .map(|raw| interpolate_variables(raw, vars).replace(['\r', '\n', '\0'], "").trim().to_owned())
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
                raw_body_bytes = Some(mp_bytes);
            } else {
                let mut form = reqwest::multipart::Form::new();
                for f in &req.body_form_data {
                    if !f.enabled || f.key.trim().is_empty() {
                        continue;
                    }
                    let k = interpolate_variables(f.key.trim(), vars);
                    let custom_ct = f
                        .content_type
                        .as_deref()
                        .map(|raw| interpolate_variables(raw, vars).replace(['\r', '\n', '\0'], "").trim().to_owned())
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
                        if let Some(ct) = custom_ct {
                            if let Ok(part) = reqwest::multipart::Part::text(val.clone()).mime_str(&ct) {
                                form = form.part(k, part);
                            } else {
                                form = form.text(k, val);
                            }
                        } else {
                            form = form.text(k, val);
                        }
                    }
                }
                deferred_multipart = Some(form);
            }
        } else if body_type == "binary" {
            if let Some(bytes) = &attachments.binary {
                if !has_content_type {
                    headers.insert(
                        HeaderName::from_static("content-type"),
                        HeaderValue::from_static("application/octet-stream"),
                    );
                }
                raw_body_bytes = Some(bytes.clone());
            }
        }
    }

    if is_awsv4 {
        let settings = aws_sigv4::resolve_settings_with_vars(
            req.auth.awsv4.as_ref(),
            &parsed_url,
            vars,
            interpolate_variables,
        );
        let body_slice = raw_body_bytes.as_deref().unwrap_or(&[]);
        aws_sigv4::sign_request_in_place(
            &req.method,
            &mut parsed_url,
            &mut headers,
            body_slice,
            &settings,
            None,
        )?;
        final_url = parsed_url.to_string();
    }

    if is_oauth1 {
        let is_form_urlencoded = req.body_type == "x-www-form-urlencoded";
        oauth1_auth::sign_request_in_place(
            &req.method,
            &mut parsed_url,
            &mut headers,
            raw_body_bytes.as_mut(),
            is_form_urlencoded,
            req.auth.oauth1.as_ref(),
            vars,
            interpolate_variables,
            &pseudo_uuid_v4,
        )?;
        final_url = parsed_url.to_string();
    }

    if is_hawk {
        hawk_edgegrid::sign_hawk_in_place(
            &req.method,
            &parsed_url,
            &mut headers,
            raw_body_bytes.as_deref(),
            req.auth.hawk.as_ref(),
            vars,
            interpolate_variables,
            &pseudo_uuid_v4,
            None,
            None,
        )?;
    }

    if is_edgegrid {
        hawk_edgegrid::sign_edgegrid_in_place(
            &req.method,
            &parsed_url,
            &mut headers,
            raw_body_bytes.as_deref(),
            req.auth.edgegrid.as_ref(),
            vars,
            interpolate_variables,
            &pseudo_uuid_v4,
            None,
            None,
        )?;
    }

    let mut digest_retry_state: Option<DigestRetryState> = None;
    if is_digest {
        let resolved_digest = resolve_digest_config_with_vars(
            req.auth.digest.as_ref(),
            vars,
            interpolate_variables,
        );
        let origin = DigestNonceCache::url_origin(&parsed_url);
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
                &parsed_url,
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
                &parsed_url,
                &resolved_digest,
                Some(&ch),
                body_slice,
                Some(nc),
            )?;
            if let Ok(hv) = HeaderValue::from_str(&auth_val) {
                headers.insert(HeaderName::from_static("authorization"), hv);
            }
        }

        if !resolved_digest.disable_retry_request {
            digest_retry_state = Some(DigestRetryState {
                config: resolved_digest,
                origin,
                method: method.clone(),
                parsed_url: parsed_url.clone(),
                headers: headers.clone(),
                body_bytes: raw_body_bytes.clone(),
                had_manual_nonce,
            });
        }
    }

    let mut builder = client.request(method, &final_url);
    if let Some(bytes) = raw_body_bytes {
        builder = builder.body(bytes);
    } else if let Some(form) = deferred_multipart {
        builder = builder.multipart(form);
    } else if let Some(active) = deferred_form {
        builder = builder.form(&active);
    }

    let auth_header_lower = auth_key_lower.clone();
    Ok((
        builder.headers(headers),
        final_url,
        auth_header_lower,
        digest_retry_state,
    ))
}

fn is_cross_origin_or_downgrade(prev_url: &url::Url, next_url: &url::Url) -> bool {
    if prev_url.scheme().eq_ignore_ascii_case("https")
        && next_url.scheme().eq_ignore_ascii_case("http")
    {
        return true;
    }
    prev_url.scheme().to_ascii_lowercase() != next_url.scheme().to_ascii_lowercase()
        || prev_url.host_str().map(|h| h.to_ascii_lowercase())
            != next_url.host_str().map(|h| h.to_ascii_lowercase())
        || prev_url.port_or_known_default() != next_url.port_or_known_default()
}

fn strip_sensitive_headers_for_redirect(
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

async fn execute_reqwest_with_safe_redirects(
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

    let mut current_url = url::Url::parse(initial_url)
        .unwrap_or_else(|_| initial_req.url().clone());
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

fn classify_http_status_outcome(status: reqwest::StatusCode, follow_redirects: bool) -> (bool, bool) {
    let is_warning = !follow_redirects && status.is_redirection();
    let is_error = !status.is_success() && !is_warning;
    (is_error, is_warning)
}

fn classify_reqwest_error(err: &reqwest::Error) -> (&'static str, &'static str) {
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
fn check_and_boost_fd_limit(target_fds: u64) -> (Option<u64>, Option<u64>) {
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
fn check_and_boost_fd_limit(_target_fds: u64) -> (Option<u64>, Option<u64>) {
    (None, None)
}

#[tauri::command]
pub fn check_performance_capacity() -> CapacityInfo {
    let (soft, hard) = check_and_boost_fd_limit(32_768);
    CapacityInfo {
        soft_fd_limit: soft,
        hard_fd_limit: hard,
    }
}

#[tauri::command]
pub async fn stop_performance_run(
    run_id: String,
    manager: State<'_, PerfRunnerManager>,
) -> Result<(), String> {
    if let Ok(guard) = manager.active_runs.lock() {
        if let Some(ctrl) = guard.get(&run_id) {
            let _ = ctrl.cancel_tx.send(true);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn update_performance_variables(
    run_id: String,
    variables: HashMap<String, String>,
    manager: State<'_, PerfRunnerManager>,
) -> Result<(), String> {
    let target_vars = if let Ok(guard) = manager.active_runs.lock() {
        guard.get(&run_id).map(|ctrl| ctrl.shared_vars.clone())
    } else {
        None
    };

    if let Some(shared_vars) = target_vars {
        let mut write_guard = shared_vars
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        *write_guard = Arc::new(variables);
    }
    Ok(())
}

fn select_data_row_index(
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

fn merge_vars_with_data_row<'a>(
    base_vars: &'a HashMap<String, String>,
    row_vars: Option<&HashMap<String, String>>,
) -> std::borrow::Cow<'a, HashMap<String, String>> {
    match row_vars {
        Some(row) if !row.is_empty() => {
            let mut merged = base_vars.clone();
            for (k, v) in row {
                merged.insert(k.clone(), v.clone());
            }
            std::borrow::Cow::Owned(merged)
        }
        _ => std::borrow::Cow::Borrowed(base_vars),
    }
}

#[tauri::command]
pub async fn start_performance_run(
    app: AppHandle,
    input: NativePerfRunInput,
    manager: State<'_, PerfRunnerManager>,
) -> Result<StartRunResult, String> {
    if input.items.is_empty() {
        return Err("No requests selected for performance run.".to_string());
    }
    if let Some(df) = &input.data_file {
        if df.rows.len() > MAX_DATA_FILE_ROWS {
            return Err(format!(
                "Data file row count ({}) exceeds the native maximum limit of {} rows.",
                df.rows.len(),
                MAX_DATA_FILE_ROWS
            ));
        }
    }

    let peak_vus = input.load_profile.virtual_users.clamp(1, 10_000);
    let (soft_fd, _hard_fd) = check_and_boost_fd_limit(((peak_vus as u64) * 2).max(4096));
    let mut warnings: Vec<String> = Vec::new();
    let mut effective_max_vus = peak_vus;

    if let Some(soft) = soft_fd {
        if (peak_vus as u64) * 2 > soft {
            let safe_cap = (soft / 2).max(1) as u32;
            warnings.push(format!(
                "OS file descriptor soft limit ({}) may constrain {} VUs (recommended headroom ~{} VUs). Consider raising `ulimit -n` if sockets exhaust.",
                soft, peak_vus, safe_cap
            ));
            effective_max_vus = safe_cap.min(peak_vus);
        }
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
    let build_client = |cert_rule: Option<&ClientCertificateInput>| -> Result<Client, String> {
        let mut cb = Client::builder()
            .pool_max_idle_per_host(peak_vus as usize)
            .pool_idle_timeout(Duration::from_secs(30))
            .tcp_nodelay(true)
            .timeout(Duration::from_millis(timeout_ms))
            .connect_timeout(Duration::from_millis(timeout_ms.min(15_000)))
            // Always manage redirects manually so cross-origin & https->http downgrades strip sensitive headers.
            .redirect(redirect::Policy::none());
        if input.network.ignore_ssl_errors {
            cb = cb
                .danger_accept_invalid_certs(true)
                .danger_accept_invalid_hostnames(true);
        }
        cb = apply_proxy_to_client_builder(cb, input.proxy.as_ref())?;
        if let Some(rule) = cert_rule {
            cb = apply_cert_rule_to_client_builder(cb, rule)?;
        }
        cb.build()
            .map_err(|e| format!("Failed to initialize HTTP client pool: {}", e))
    };

    let client = build_client(None)?;
    let cert_rules_input = input.client_certificates.clone().unwrap_or_default();
    let mut cert_clients_vec: Vec<(ClientCertificateInput, Client)> = Vec::new();
    for rule in cert_rules_input {
        if rule.enabled && !rule.cert_path.trim().is_empty() && !rule.key_path.trim().is_empty() {
            let built_cert_client = build_client(Some(&rule))?;
            cert_clients_vec.push((rule, built_cert_client));
        }
    }
    let cert_clients_arc = Arc::new(cert_clients_vec);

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
    let follow_redirects = input.network.follow_redirects;
    let profile = input.load_profile.clone();
    let mut run_warnings = warnings.clone();
    let app_clone = app.clone();

    tauri::async_runtime::spawn(async move {
        let run_start = Instant::now();
        let deadline = run_start + Duration::from_secs(duration_sec as u64);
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
                let (vu_tx, mut vu_rx) = watch::channel(false);
                active_vu_txs.push(vu_tx);

                let c = client.clone();
                let cert_clients_local = cert_clients_arc.clone();
                let its = items_arc.clone();
                let sv = shared_vars.clone();
                let d_rows = data_rows_arc.clone();
                let d_mode = data_mode.clone();
                let d_seq = seq_row_counter.clone();
                let d_cache = digest_cache.clone();
                let vu_idx = next_vu_index;
                next_vu_index += 1;
                let m = metrics.clone();
                let think_ms = profile.think_time_ms;

                let handle = tauri::async_runtime::spawn(async move {
                    let mut vu_iteration: usize = 0;
                    loop {
                        if *vu_rx.borrow() || Instant::now() >= deadline {
                            break;
                        }
                        let base_snapshot = {
                            let guard = sv
                                .read()
                                .unwrap_or_else(|poisoned| poisoned.into_inner());
                            Arc::clone(&*guard)
                        };
                        let row_opt = d_rows.as_ref().and_then(|rows| {
                            if rows.is_empty() {
                                None
                            } else {
                                let row_idx = select_data_row_index(
                                    &d_mode,
                                    rows.len(),
                                    vu_idx,
                                    effective_max_vus_usize,
                                    vu_iteration,
                                    &d_seq,
                                );
                                rows.get(row_idx)
                            }
                        });
                        vu_iteration = vu_iteration.wrapping_add(1);
                        let iter_vars = merge_vars_with_data_row(&base_snapshot, row_opt);

                        for (item, att) in its.iter() {
                            if *vu_rx.borrow() || Instant::now() >= deadline {
                                break;
                            }
                            let req_start = Instant::now();
                            let approx_url = normalize_url_and_path(
                                &item.request.url,
                                &item.request.path_variables,
                                iter_vars.as_ref(),
                            );
                            let matched_cert_rules: Vec<ClientCertificateInput> = cert_clients_local
                                .iter()
                                .map(|(r, _)| r.clone())
                                .collect();
                            let active_client: &Client = match_client_cert_for_url(&matched_cert_rules, &approx_url)
                                .and_then(|matched| cert_clients_local.iter().find(|(r, _)| r.id == matched.id))
                                .map(|(_, cl)| cl)
                                .unwrap_or(&c);
                            let built = prepare_reqwest(
                                active_client,
                                item,
                                att,
                                iter_vars.as_ref(),
                                d_cache.as_ref(),
                                follow_redirects,
                            );
                            match built {
                                Err(err_msg) => {
                                    let t_ms = req_start.elapsed().as_millis() as u64;
                                    let sec = run_start.elapsed().as_secs() as u32;
                                    let safe_url = sanitize_url_secrets(&approx_url);
                                    if let Ok(mut guard) = m.lock() {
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
                                }
                                Ok((req_builder, final_url, custom_auth_key_lower, digest_state)) => {
                                    let send_fut = async {
                                        let mut resp = execute_reqwest_with_safe_redirects(
                                            active_client,
                                            req_builder,
                                            &final_url,
                                            follow_redirects,
                                            custom_auth_key_lower.as_deref(),
                                        )
                                        .await?;
                                        if resp.status() == reqwest::StatusCode::UNAUTHORIZED {
                                            if let Some(mut d_state) = digest_state {
                                                let www_auth = resp
                                                    .headers()
                                                    .get(reqwest::header::WWW_AUTHENTICATE)
                                                    .and_then(|v| v.to_str().ok())
                                                    .unwrap_or("")
                                                    .to_string();
                                                let challenges = parse_www_authenticate_digest(&www_auth);
                                                if let Some(best) = select_best_digest_challenge(
                                                    &challenges,
                                                    d_state.config.algorithm,
                                                ) {
                                                    d_cache.evict(
                                                        &d_state.origin,
                                                        &d_state.config.username,
                                                        &d_state.config.realm,
                                                    );
                                                    if !d_state.had_manual_nonce {
                                                        d_cache.store(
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
                                                    if let Ok((auth_val, used_realm)) = build_digest_authorization_header(
                                                        d_state.method.as_str(),
                                                        &d_state.parsed_url,
                                                        &retry_cfg,
                                                        Some(&best),
                                                        body_slice,
                                                        Some(1),
                                                    ) {
                                                        if let Ok(hv) = HeaderValue::from_str(&auth_val) {
                                                            d_state.headers.insert(HeaderName::from_static("authorization"), hv);
                                                        }
                                                        let mut retry_builder = active_client.request(d_state.method.clone(), &final_url);
                                                        if let Some(bytes) = d_state.body_bytes.clone() {
                                                            retry_builder = retry_builder.body(bytes);
                                                        }
                                                        retry_builder = retry_builder.headers(d_state.headers);
                                                        let retried = execute_reqwest_with_safe_redirects(
                                                            active_client,
                                                            retry_builder,
                                                            &final_url,
                                                            follow_redirects,
                                                            custom_auth_key_lower.as_deref(),
                                                        )
                                                        .await?;
                                                        if retried.status() == reqwest::StatusCode::UNAUTHORIZED {
                                                            d_cache.evict(
                                                                &d_state.origin,
                                                                &d_state.config.username,
                                                                &used_realm,
                                                            );
                                                        }
                                                        resp = retried;
                                                    }
                                                }
                                            }
                                        }
                                        let status = resp.status();
                                        let (is_err, _is_warn) = classify_http_status_outcome(status, follow_redirects);
                                        if let Some(declared_len) = resp.content_length() {
                                            if declared_len > MAX_PERF_RESPONSE_BYTES {
                                                return Err(PerfBodyReadError::SizeLimit(declared_len));
                                            }
                                        }
                                        let mut bytes_received: u64 = 0;
                                        let mut snippet_buf: Vec<u8> = Vec::new();
                                        while let Some(chunk) = resp
                                            .chunk()
                                            .await
                                            .map_err(PerfBodyReadError::Reqwest)?
                                        {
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
                                        Ok::<(reqwest::StatusCode, u64, Option<String>), PerfBodyReadError>((
                                            status,
                                            bytes_received,
                                            if is_err && !snippet_buf.is_empty() {
                                                Some(String::from_utf8_lossy(&snippet_buf).into_owned())
                                            } else {
                                                None
                                            },
                                        ))
                                    };

                                    tokio::select! {
                                        res = send_fut => {
                                            let t_ms = req_start.elapsed().as_millis() as u64;
                                            let sec = run_start.elapsed().as_secs() as u32;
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
                                                    let safe_url = sanitize_url_secrets(&final_url);
                                                    if let Ok(mut guard) = m.lock() {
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
                                                }
                                                Err(PerfBodyReadError::SizeLimit(limit_bytes)) => {
                                                    let msg = format!(
                                                        "Response exceeded the {} MiB limit ({} bytes).",
                                                        MAX_PERF_RESPONSE_BYTES / (1024 * 1024),
                                                        limit_bytes
                                                    );
                                                    let safe_url = sanitize_url_secrets(&final_url);
                                                    if let Ok(mut guard) = m.lock() {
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
                                                }
                                                Err(PerfBodyReadError::Reqwest(err)) => {
                                                    let (cat, st_text) = classify_reqwest_error(&err);
                                                    let safe_url = sanitize_url_secrets(&final_url);
                                                    if let Ok(mut guard) = m.lock() {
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
                                        }
                                        _ = vu_rx.changed() => {
                                            break;
                                        }
                                    }
                                }
                            }
                        }

                        if think_ms > 0 && !*vu_rx.borrow() && Instant::now() < deadline {
                            let rem = deadline.saturating_duration_since(Instant::now());
                            let sleep_dur = Duration::from_millis(think_ms).min(rem);
                            tokio::select! {
                                _ = tokio::time::sleep(sleep_dur) => {}
                                _ = vu_rx.changed() => { break; }
                            }
                        }
                    }
                });
                vu_handles.push(handle);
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
                    let _ = app_clone.emit("airrest:perf-tick", tick);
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

        if let Some(state) = app_clone.try_state::<PerfRunnerManager>() {
            if let Ok(mut guard) = state.active_runs.lock() {
                guard.remove(&run_id);
            }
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
            let _ = app_clone.emit("airrest:perf-complete", complete);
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
    use super::*;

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
        let input = "{\n  // line comment\n  \"url\": \"https://example.com//keep\",\n  \"ok\": true /* inline */\n}";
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
        let short_duration_ms = (u64::from(get_duration_seconds(&short_cfg)).saturating_mul(1000)).clamp(500, 300_000);
        assert_eq!(short_duration_ms, 10_000);
        assert_eq!(60_000u64.clamp(500, short_duration_ms), 10_000);

        let long_cfg = LoadProfileConfigInput {
            duration_value: 5,
            duration_unit: "minutes".to_string(),
            ..short_cfg
        };
        let long_duration_ms = (u64::from(get_duration_seconds(&long_cfg)).saturating_mul(1000)).clamp(500, 300_000);
        assert_eq!(long_duration_ms, 300_000);
        assert_eq!(long_duration_ms.min(60_000).clamp(500, long_duration_ms), 60_000);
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
        let downgrade_same_host_port = url::Url::parse("http://api.example.com:8443/v2/profile").unwrap();
        let cross_origin = url::Url::parse("https://cdn.other.example/asset").unwrap();

        assert!(!is_cross_origin_or_downgrade(&https_origin, &same_origin));
        assert!(is_cross_origin_or_downgrade(&https_origin, &downgrade_same_host_port));
        assert!(is_cross_origin_or_downgrade(&https_origin, &cross_origin));

        let mut headers = HeaderMap::new();
        headers.insert(HeaderName::from_static("authorization"), HeaderValue::from_static("Bearer secret"));
        headers.insert(HeaderName::from_static("cookie"), HeaderValue::from_static("sid=123"));
        headers.insert(HeaderName::from_static("x-api-key"), HeaderValue::from_static("k1"));
        headers.insert(HeaderName::from_static("x-custom-secret-hdr"), HeaderValue::from_static("k2"));
        headers.insert(HeaderName::from_static("x-trace-id"), HeaderValue::from_static("keep-me"));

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
        let out = sanitize_url_secrets("https://alice:s3cr3t@api.example.com/v1/items?token=abc123&page=2&tpl={{apiToken}}");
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
