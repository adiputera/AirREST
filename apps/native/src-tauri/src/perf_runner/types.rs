//! Shared DTOs, constants, and state types for the native performance runner.

use crate::aws_sigv4::AwsV4ConfigInput;
use crate::digest_auth::DigestConfigInput;
use crate::hawk_edgegrid::{EdgeGridConfigInput, HawkConfigInput};
use crate::jwt_hs::JwtConfigInput;
use crate::oauth1_auth::OAuth1ConfigInput;
use crate::tls_proxy::{ClientCertificateInput, ProxyConfigInput};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex, RwLock};
use tokio::sync::watch;

pub(super) const MAX_ERROR_SAMPLES: usize = 50;
pub(super) const MAX_ERROR_SNIPPET_BYTES: usize = 4096;
pub(super) const MAX_DATA_FILE_ROWS: usize = 50_000;
pub(super) const MAX_PERF_RESPONSE_BYTES: u64 = 10 * 1024 * 1024;

pub(super) struct ActiveRunControl {
    pub(super) cancel_tx: watch::Sender<bool>,
    pub(super) shared_vars: Arc<RwLock<Arc<HashMap<String, String>>>>,
}

/// Manages active high-concurrency performance runs and variable hot-updates.
#[derive(Default)]
pub struct PerfRunnerManager {
    pub(super) active_runs: Mutex<HashMap<String, ActiveRunControl>>,
}

impl PerfRunnerManager {
    /// Cancels and removes every currently active performance run.
    pub(crate) fn stop_all(&self) {
        if let Ok(mut guard) = self.active_runs.lock() {
            for (_, ctrl) in guard.drain() {
                let _ = ctrl.cancel_tx.send(true);
            }
        }
    }
}

pub(super) enum PerfBodyReadError {
    Reqwest(reqwest::Error),
    SizeLimit(u64),
}

#[allow(dead_code)]
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct KeyValuePairInput {
    pub(super) id: String,
    pub(super) key: String,
    pub(super) value: String,
    pub(super) enabled: bool,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FormDataItemInput {
    pub(super) id: String,
    pub(super) key: String,
    #[serde(rename = "type")]
    pub(super) item_type: String,
    pub(super) value: String,
    pub(super) content_type: Option<String>,
    pub(super) enabled: bool,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AuthConfigInput {
    #[serde(rename = "type")]
    pub(super) auth_type: String,
    pub(super) bearer_token: Option<String>,
    pub(super) basic_username: Option<String>,
    pub(super) basic_password: Option<String>,
    pub(super) api_key_key: Option<String>,
    pub(super) api_key_value: Option<String>,
    pub(super) api_key_in: Option<String>,
    pub(super) awsv4: Option<AwsV4ConfigInput>,
    pub(super) oauth1: Option<OAuth1ConfigInput>,
    pub(super) jwt: Option<JwtConfigInput>,
    pub(super) digest: Option<DigestConfigInput>,
    pub(super) hawk: Option<HawkConfigInput>,
    pub(super) edgegrid: Option<EdgeGridConfigInput>,
}

#[allow(dead_code)]
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ApiRequestInput {
    pub(super) id: String,
    pub(super) name: String,
    pub(super) method: String,
    pub(super) url: String,
    #[serde(default)]
    pub(super) params: Vec<KeyValuePairInput>,
    #[serde(default)]
    pub(super) path_variables: Vec<KeyValuePairInput>,
    #[serde(default)]
    pub(super) headers: Vec<KeyValuePairInput>,
    pub(super) auth: AuthConfigInput,
    pub(super) body_type: String,
    pub(super) raw_type: Option<String>,
    #[serde(default)]
    pub(super) body_content: String,
    pub(super) graphql_query: Option<String>,
    pub(super) graphql_variables: Option<String>,
    #[serde(default)]
    pub(super) body_form_data: Vec<FormDataItemInput>,
    #[serde(default)]
    pub(super) body_url_encoded: Vec<KeyValuePairInput>,
}

#[allow(dead_code)]
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentPayloadInput {
    pub(super) field_key: Option<String>,
    pub(super) file_name: String,
    pub(super) mime_type: String,
    pub(super) bytes_base64: String,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NativeRequestItemInput {
    pub(super) id: String,
    pub(super) name: String,
    pub(super) path: String,
    pub(super) request: ApiRequestInput,
    pub(super) binary_base64: Option<String>,
    #[serde(default)]
    pub(super) form_attachments: HashMap<String, AttachmentPayloadInput>,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct StaircaseStepInput {
    pub(super) end_norm: f64,
    pub(super) virtual_users: u32,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LoadProfileConfigInput {
    pub(super) profile: String,
    pub(super) virtual_users: u32,
    pub(super) base_load: u32,
    pub(super) duration_value: u32,
    pub(super) duration_unit: String,
    #[serde(default)]
    pub(super) handles: HashMap<String, Vec<f64>>,
    #[serde(default)]
    pub(super) staircase_steps: Vec<StaircaseStepInput>,
    #[serde(default)]
    pub(super) think_time_ms: u64,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NetworkOptionsInput {
    pub(super) request_timeout_ms: u64,
    pub(super) follow_redirects: bool,
    pub(super) ignore_ssl_errors: bool,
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
    pub(super) read_mode: DataFileReadMode,
    #[serde(default)]
    pub(super) rows: Vec<HashMap<String, String>>,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NativePerfRunInput {
    pub(super) run_id: String,
    pub(super) items: Vec<NativeRequestItemInput>,
    #[serde(default)]
    pub(super) initial_variables: HashMap<String, String>,
    pub(super) load_profile: LoadProfileConfigInput,
    pub(super) network: NetworkOptionsInput,
    #[serde(default)]
    pub(super) data_file: Option<NativeDataFileInput>,
    #[serde(default)]
    pub(super) proxy: Option<ProxyConfigInput>,
    #[serde(default)]
    pub(super) client_certificates: Option<Vec<ClientCertificateInput>>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CapacityInfo {
    pub(super) soft_fd_limit: Option<u64>,
    pub(super) hard_fd_limit: Option<u64>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct StartRunResult {
    pub(super) run_id: String,
    pub(super) soft_fd_limit: Option<u64>,
    pub(super) effective_max_vus: u32,
    pub(super) warnings: Vec<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(super) struct MetricSnapshotOut {
    pub(super) total_requests: u64,
    pub(super) error_count: u64,
    pub(super) warning_count: u64,
    pub(super) error_rate_pct: f64,
    pub(super) requests_per_sec: f64,
    pub(super) max_requests_per_sec: u64,
    pub(super) avg_ms: u64,
    pub(super) min_ms: u64,
    pub(super) max_ms: u64,
    pub(super) p90_ms: u64,
    pub(super) p95_ms: u64,
    pub(super) p99_ms: u64,
    pub(super) bytes_received: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(super) struct RequestBucketMetricsOut {
    pub(super) total_requests: u64,
    pub(super) error_count: u64,
    pub(super) error_rate_pct: f64,
    pub(super) requests_per_sec: u64,
    pub(super) avg_ms: u64,
    pub(super) min_ms: u64,
    pub(super) max_ms: u64,
    pub(super) p90_ms: u64,
    pub(super) p95_ms: u64,
    pub(super) p99_ms: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(super) struct TimeBucketOut {
    pub(super) second: u32,
    pub(super) timestamp_ms: u64,
    pub(super) virtual_users: u32,
    pub(super) total_requests: u64,
    pub(super) error_count: u64,
    pub(super) error_rate_pct: f64,
    pub(super) requests_per_sec: u64,
    pub(super) avg_ms: u64,
    pub(super) min_ms: u64,
    pub(super) max_ms: u64,
    pub(super) p90_ms: u64,
    pub(super) p95_ms: u64,
    pub(super) p99_ms: u64,
    pub(super) by_request: HashMap<String, RequestBucketMetricsOut>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(super) struct EndpointBreakdownOut {
    pub(super) request_id: String,
    pub(super) name: String,
    pub(super) method: String,
    pub(super) path: String,
    pub(super) total_requests: u64,
    pub(super) error_count: u64,
    pub(super) warning_count: u64,
    pub(super) error_rate_pct: f64,
    pub(super) requests_per_sec: f64,
    pub(super) max_requests_per_sec: u64,
    pub(super) avg_ms: u64,
    pub(super) min_ms: u64,
    pub(super) max_ms: u64,
    pub(super) p90_ms: u64,
    pub(super) p95_ms: u64,
    pub(super) p99_ms: u64,
    pub(super) bytes_received: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(super) struct ErrorGroupOut {
    pub(super) key: String,
    pub(super) status: u16,
    pub(super) category: String,
    pub(super) label: String,
    pub(super) count: u64,
    pub(super) request_ids: Vec<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(super) struct ErrorSampleOut {
    pub(super) id: String,
    pub(super) timestamp_ms: u64,
    pub(super) request_id: String,
    pub(super) request_name: String,
    pub(super) method: String,
    pub(super) url: String,
    pub(super) status: u16,
    pub(super) status_text: String,
    pub(super) category: String,
    pub(super) message: String,
    pub(super) response_snippet: Option<String>,
    pub(super) time_ms: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(super) struct PerfTickEvent {
    pub(super) run_id: String,
    pub(super) elapsed_ms: u64,
    pub(super) active_vus: u32,
    pub(super) unauthorized_count: u64,
    pub(super) summary: MetricSnapshotOut,
    pub(super) bucket: Option<TimeBucketOut>,
    pub(super) endpoints: Vec<EndpointBreakdownOut>,
    pub(super) error_groups: Vec<ErrorGroupOut>,
    pub(super) error_samples: Vec<ErrorSampleOut>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(super) struct PerfCompleteEvent {
    pub(super) run_id: String,
    pub(super) status: String,
    pub(super) duration_ms: u64,
    pub(super) failure_reason: Option<String>,
    pub(super) summary: MetricSnapshotOut,
    pub(super) time_series: Vec<TimeBucketOut>,
    pub(super) endpoints: Vec<EndpointBreakdownOut>,
    pub(super) error_groups: Vec<ErrorGroupOut>,
    pub(super) error_samples: Vec<ErrorSampleOut>,
    pub(super) warnings: Vec<String>,
}
