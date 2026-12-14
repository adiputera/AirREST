//! Histogram-backed metrics accumulation and event snapshot serialization for perf runs.

use super::helpers::{next_counter_id, now_wall_ms};
use super::types::{
    EndpointBreakdownOut, ErrorGroupOut, ErrorSampleOut, MAX_ERROR_SAMPLES, MetricSnapshotOut,
    NativeRequestItemInput, RequestBucketMetricsOut, TimeBucketOut,
};
use crate::perf_histogram::PerfHistogram;
use std::collections::{BTreeMap, HashMap, HashSet};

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

pub(super) struct SecondBucketAcc {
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

pub(super) struct PerfRunMetrics {
    run_start_wall_ms: u64,
    duration_sec: u32,
    total_hist: PerfHistogram,
    total_requests: u64,
    error_count: u64,
    pub(super) warning_count: u64,
    pub(super) unauthorized_count: u64,
    bytes_received: u64,
    endpoints: Vec<EndpointAcc>,
    endpoint_index: HashMap<String, usize>,
    pub(super) buckets: BTreeMap<u32, SecondBucketAcc>,
    error_groups: HashMap<String, ErrorGroupAcc>,
    pub(super) error_samples: Vec<ErrorSampleOut>,
}

fn error_rate_pct(error_count: u64, total_requests: u64) -> f64 {
    if total_requests > 0 {
        ((error_count as f64 / total_requests as f64) * 10_000.0).round() / 100.0
    } else {
        0.0
    }
}

impl PerfRunMetrics {
    pub(super) fn new(
        items: &[NativeRequestItemInput],
        duration_sec: u32,
        run_start_wall_ms: u64,
    ) -> Self {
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
        let wall = self.run_start_wall_ms + (sec as u64) * 1_000;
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

    pub(super) fn note_active_vus(&mut self, sec: u32, active_vus: u32) {
        let b = self.bucket_mut(sec);
        if active_vus > b.virtual_users {
            b.virtual_users = active_vus;
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub(super) fn record(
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
                    next_counter_id()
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

    pub(super) fn snapshot_summary(&self, elapsed_sec: f64) -> MetricSnapshotOut {
        let safe_sec = elapsed_sec.max(0.001);
        let h = self.total_hist.summary();
        let err_pct = error_rate_pct(self.error_count, self.total_requests);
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

    pub(super) fn export_bucket(b: &SecondBucketAcc) -> TimeBucketOut {
        let h = b.hist.summary();
        let mut by_req = HashMap::with_capacity(b.by_request.len());
        for (req_id, rb) in &b.by_request {
            let rh = rb.hist.summary();
            by_req.insert(
                req_id.clone(),
                RequestBucketMetricsOut {
                    total_requests: rb.total_requests,
                    error_count: rb.error_count,
                    error_rate_pct: error_rate_pct(rb.error_count, rb.total_requests),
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
        TimeBucketOut {
            second: b.second,
            timestamp_ms: b.timestamp_ms,
            virtual_users: b.virtual_users,
            total_requests: b.total_requests,
            error_count: b.error_count,
            error_rate_pct: error_rate_pct(b.error_count, b.total_requests),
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

    pub(super) fn export_endpoints(&self, elapsed_sec: f64) -> Vec<EndpointBreakdownOut> {
        let safe_sec = elapsed_sec.max(0.001);
        self.endpoints
            .iter()
            .map(|ep| {
                let h = ep.hist.summary();
                let err_pct = error_rate_pct(ep.error_count, ep.total_requests);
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

    pub(super) fn export_error_groups(&self) -> Vec<ErrorGroupOut> {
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
