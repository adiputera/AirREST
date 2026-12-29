import type { ApiRequest, HttpMethod } from './http';
import type {
  ChainedRunnerConfig,
  ChainStepDefinition,
  FunctionalRunnerConfig,
  PerformanceDataFileMeta,
  PerformanceNetworkOptions,
  RunnerMode,
} from './runner';

export type LoadProfileType = 'fixed' | 'ramp_up' | 'spike' | 'peak' | 'staircase';

export type PerformanceExecutionMode = 'sequential' | 'pre_run_setup';

export type PerformanceDurationUnit = 'seconds' | 'minutes';

export type PerformanceEngineMode = 'rust_native' | 'hybrid_pool' | 'js_bounded';

export type PerformanceLatencyMetric = 'avg' | 'p90' | 'p95' | 'p99' | 'min' | 'max';

export interface StaircaseStep {
  /** Normalized end position in (0, 1]; final step ends at 1. */
  endNorm: number;
  /** Target virtual users for this step plateau. */
  virtualUsers: number;
}

export interface LoadProfileConfig {
  profile: LoadProfileType;
  virtualUsers: number;
  baseLoad: number;
  durationValue: number;
  durationUnit: PerformanceDurationUnit;
  /** Normalized handle positions in (0, 1) keyed by profile type. */
  handles: Record<LoadProfileType, number[]>;
  /** Editable 2D steps for the staircase profile (duration boundaries + per-step VU). */
  staircaseSteps?: StaircaseStep[];
  thinkTimeMs: number;
}

export type PerformanceSubMode = 'load' | 'stress';

export interface StressTestConfig {
  startVus: number;
  stepVus: number;
  holdSec: number;
  maxVus: number;
  thinkTimeMs: number;
  includeRecoveryPhase: boolean;
  recoverySec: number;
  stopOnErrorEnabled: boolean;
  errorThresholdPct: number;
  stopOnLatencyEnabled: boolean;
  p95ThresholdMs: number;
  sustainedWindowSec: number;
}

export type PerformanceThresholdMetric =
  | 'avgMs'
  | 'p90Ms'
  | 'p95Ms'
  | 'p99Ms'
  | 'errorRatePct'
  | 'requestsPerSec'
  | 'maxRequestsPerSec';

export type PerformanceThresholdOperator = 'lt' | 'lte' | 'gt' | 'gte';

export interface PerformanceThresholdRule {
  id: string;
  enabled: boolean;
  /** 'overall' or a loop requestId */
  targetRequestId: string;
  metric: PerformanceThresholdMetric;
  operator: PerformanceThresholdOperator;
  value: number;
  abortOnFail?: boolean;
}

export interface PerformanceThresholdConfig {
  rules: PerformanceThresholdRule[];
  abortGracePeriodSec: number;
  abortConsecutiveBreaches: number;
}

export interface PerformanceThresholdEvaluation {
  ruleId: string;
  targetRequestId: string;
  targetLabel: string;
  metric: PerformanceThresholdMetric;
  operator: PerformanceThresholdOperator;
  expected: number;
  actual: number;
  passed: boolean;
  notEvaluated?: boolean;
  notEvaluatedReason?: string;
  abortOnFail: boolean;
  triggeredAbort?: boolean;
}

export interface PerformanceSlaSummary {
  status: 'passed' | 'failed';
  passedCount: number;
  failedCount: number;
  inconclusiveCount?: number;
  totalCount: number;
  autoAborted: boolean;
  autoAbortedReason?: string;
  results: PerformanceThresholdEvaluation[];
}

export interface PerformanceSetupRefreshConfig {
  enabled: boolean;
  intervalValue: number;
  intervalUnit: PerformanceDurationUnit;
  refreshOn401: boolean;
  cooldownSec: number;
}

export interface PerformanceSetupRefreshStats {
  attempts: number;
  successes: number;
  failures: number;
  lastRefreshedAt?: number;
  lastError?: string;
}

export interface PerformanceRequestDescriptor {
  id: string;
  itemId: string;
  name: string;
  method: HttpMethod;
  path: string;
  request: ApiRequest;
  selected: boolean;
}

export interface OpenPerformanceTab {
  id: string;
  title: string;
  runnerMode: RunnerMode;
  sourceType: 'collection' | 'folder' | 'request' | 'imported' | 'chain';
  sourceId: string;
  collectionId?: string;
  chainId?: string;
  chainDirty?: boolean;
  items: PerformanceRequestDescriptor[];
  chainSteps?: ChainStepDefinition[];
  executionMode: PerformanceExecutionMode;
  setupItemIds: string[];
  setupRefresh?: PerformanceSetupRefreshConfig;
  runInLoopScripts: boolean;
  loadProfile: LoadProfileConfig;
  performanceSubMode?: PerformanceSubMode;
  stressConfig?: StressTestConfig;
  network: PerformanceNetworkOptions;
  functionalConfig: FunctionalRunnerConfig;
  chainedConfig?: ChainedRunnerConfig;
  dataFile?: PerformanceDataFileMeta;
  thresholds?: PerformanceThresholdConfig;
  viewMode: 'setup' | 'running' | 'report';
  activeRunId?: string | null;
  viewingReportId?: string | null;
  activeFunctionalRunId?: string | null;
  viewingFunctionalReportId?: string | null;
  activeChainedRunId?: string | null;
  viewingChainedReportId?: string | null;
  isSessionOnlyImported?: boolean;
  sessionOnlyReason?: string;
  createdAt: number;
}

export interface PerformanceMetricSnapshot {
  totalRequests: number;
  errorCount: number;
  warningCount?: number;
  errorRatePct: number;
  requestsPerSec: number;
  maxRequestsPerSec?: number;
  avgMs: number;
  minMs: number;
  maxMs: number;
  p90Ms: number;
  p95Ms: number;
  p99Ms: number;
  bytesReceived: number;
}

export interface PerformanceRequestBucketMetrics {
  totalRequests: number;
  errorCount: number;
  errorRatePct: number;
  requestsPerSec: number;
  avgMs: number;
  minMs: number;
  maxMs: number;
  p90Ms: number;
  p95Ms: number;
  p99Ms: number;
}

export interface PerformanceTimeBucket {
  second: number;
  timestampMs: number;
  virtualUsers: number;
  totalRequests: number;
  errorCount: number;
  errorRatePct: number;
  requestsPerSec: number;
  avgMs: number;
  minMs: number;
  maxMs: number;
  p90Ms: number;
  p95Ms: number;
  p99Ms: number;
  byRequest?: Record<string, PerformanceRequestBucketMetrics>;
}

export interface PerformanceEndpointBreakdown {
  requestId: string;
  name: string;
  method: HttpMethod;
  path: string;
  totalRequests: number;
  errorCount: number;
  warningCount?: number;
  errorRatePct: number;
  requestsPerSec: number;
  maxRequestsPerSec?: number;
  avgMs: number;
  minMs: number;
  maxMs: number;
  p90Ms: number;
  p95Ms: number;
  p99Ms: number;
  bytesReceived: number;
}

export interface PerformanceErrorGroup {
  key: string;
  status: number;
  category: string;
  label: string;
  count: number;
  requestIds: string[];
}

export interface PerformanceErrorSample {
  id: string;
  timestampMs: number;
  requestId: string;
  requestName: string;
  method: HttpMethod;
  url: string;
  status: number;
  statusText: string;
  category: string;
  message: string;
  responseSnippet?: string;
  timeMs: number;
}

export interface PerformanceSetupStepResult {
  requestId: string;
  name: string;
  method: HttpMethod;
  url: string;
  status: number;
  timeMs: number;
  success: boolean;
  error?: string;
  updatedVariables: string[];
}

export interface PerformanceRunReport {
  id: string;
  tabId: string;
  title: string;
  sourceType: 'collection' | 'folder' | 'request';
  sourceId: string;
  sourceCollectionId?: string;
  sourceCollectionName?: string;
  sourceName?: string;
  imported?: boolean;
  importedAt?: number;
  importedFilename?: string;
  startedAt: number;
  finishedAt: number;
  durationMs: number;
  status: 'running' | 'completed' | 'stopped' | 'failed';
  engineMode: PerformanceEngineMode;
  platformId: 'desktop' | 'extension' | 'android' | 'ios' | 'web';
  executionMode: PerformanceExecutionMode;
  setupResults?: PerformanceSetupStepResult[];
  setupRefreshStats?: PerformanceSetupRefreshStats;
  failureReason?: string;
  autoAborted?: boolean;
  slaResult?: PerformanceSlaSummary;
  configSnapshot: {
    loadProfile: LoadProfileConfig;
    performanceSubMode?: PerformanceSubMode;
    stressConfig?: StressTestConfig;
    network: PerformanceNetworkOptions;
    requestCount: number;
    setupRequestCount: number;
    runInLoopScripts: boolean;
    dataFile?: Omit<PerformanceDataFileMeta, 'previewRows'>;
    thresholds?: PerformanceThresholdConfig;
    setupRefresh?: PerformanceSetupRefreshConfig;
  };
  summary: PerformanceMetricSnapshot;
  timeSeries: PerformanceTimeBucket[];
  endpoints: PerformanceEndpointBreakdown[];
  errorGroups: PerformanceErrorGroup[];
  errorSamples: PerformanceErrorSample[];
  warnings: string[];
  cloudReportId?: string;
  syncedAt?: number;
  syncedByUserId?: string;
  syncedByName?: string;
}
