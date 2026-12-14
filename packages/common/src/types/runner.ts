import type { ScriptConsoleEntry, ScriptTestResult } from './platform';
import type { AuthConfig } from './auth';
import type { BodyType, HttpMethod, KeyValuePair, RawType, ScriptErrorStage } from './http';

export type RunnerMode = 'functional' | 'chained' | 'performance';

export type PerformanceDataFileFormat = 'csv' | 'json';

export type PerformanceDataFileReadMode = 'sequential' | 'random' | 'per_vu';

export interface PerformanceDataFileMeta {
  filename: string;
  format: PerformanceDataFileFormat;
  fileBytes: number;
  rowCount: number;
  columns: string[];
  previewRows: Array<Record<string, string>>;
  readMode: PerformanceDataFileReadMode;
}

export type FunctionalStopOnErrorMode = 'never' | 'request_or_script_error' | 'failed_test';

export interface PerformanceNetworkOptions {
  requestTimeoutMs: number;
  /** When true (default), auto-syncs timeout to min(60_000 ms, testDurationMs). */
  requestTimeoutAuto?: boolean;
  followRedirects: boolean;
  ignoreSslErrors: boolean;
}

export interface FunctionalRunnerConfig {
  iterations: number;
  delayMs: number;
  persistResponses: boolean;
  keepVariableValues: boolean;
  /** Treat HTTP 4xx/5xx responses as failed steps even without pm.test() failures (default false, Postman behavior). */
  failOnHttpError?: boolean;
  stopOnError: FunctionalStopOnErrorMode;
  requestTimeoutMs: number;
  followRedirects: boolean;
  ignoreSslErrors: boolean;
}

export type FunctionalStepStatus = 'passed' | 'warning' | 'failed' | 'error' | 'skipped';

export interface FunctionalCapturedExchange {
  requestMethod: HttpMethod;
  requestUrl: string;
  requestHeaders: Record<string, string>;
  requestBody?: string;
  requestBodyTruncated?: boolean;
  responseHeaders: Record<string, string>;
  responseBody: string;
  responseBodyTruncated?: boolean;
  dataRow?: Record<string, string>;
  /** Ephemeral in-memory console logs captured during script execution (never persisted or exported). */
  scriptLogs?: ScriptConsoleEntry[];
}

export interface FunctionalStepResult {
  id: string;
  iteration: number;
  stepIndex: number;
  itemId: string;
  name: string;
  method: HttpMethod;
  url: string;
  status: FunctionalStepStatus;
  httpStatus: number;
  statusText: string;
  timeMs: number;
  sizeBytes: number;
  testResults: ScriptTestResult[];
  testsPassed: number;
  testsFailed: number;
  errorMessage?: string;
  warningMessage?: string;
  scriptError?: string;
  scriptErrorStage?: ScriptErrorStage;
  nextRequestTarget?: string | null;
  dataRowIndex?: number;
  hasCapturedExchange?: boolean;
  captureSkippedReason?: 'disabled' | 'step_limit' | 'memory_budget';
  timestamp: number;
}

export type FunctionalRunStatus = 'running' | 'completed' | 'stopped' | 'failed';

export interface FunctionalRunReport {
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
  status: FunctionalRunStatus;
  startedAt: number;
  finishedAt?: number;
  durationMs: number;
  config: FunctionalRunnerConfig;
  dataFile?: Omit<PerformanceDataFileMeta, 'previewRows'>;
  plannedIterations: number;
  completedIterations: number;
  totalRequestsExecuted: number;
  requestsPassed: number;
  requestsWarned?: number;
  requestsFailed: number;
  requestsErrored: number;
  requestsSkipped: number;
  totalTests: number;
  testsPassed: number;
  testsFailed: number;
  avgResponseTimeMs: number;
  steps: FunctionalStepResult[];
  failedItemIds: string[];
  failedIterations?: number[];
  stepsTruncated?: boolean;
  totalStepsRecorded?: number;
  updatedEnvVars?: string[];
  updatedCollectionVars?: string[];
  stopReason?: string;
  captureBudgetExhausted?: boolean;
  cloudReportId?: string;
  syncedAt?: number;
  syncedByUserId?: string;
  syncedByName?: string;
}

export type ChainExtractorSource = 'body_json' | 'header' | 'status' | 'regex';

export type ChainConditionOperator =
  | 'exists'
  | 'not_exists'
  | 'equals'
  | 'not_equals'
  | 'contains'
  | 'not_contains'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'matches_regex';

export interface ChainConditionRule {
  id: string;
  /** Variable name (supports bare "status" or "{{status}}"). */
  variable: string;
  operator: ChainConditionOperator;
  /** Expected value (supports {{otherVar}} interpolation). */
  expectedValue?: string;
}

export interface ChainStepConditionConfig {
  enabled: boolean;
  mode: 'run_if' | 'skip_if';
  combinator: 'all' | 'any';
  onNotRun: 'skip_continue' | 'stop_cleanly';
  rules: ChainConditionRule[];
}

export type ChainRetryMode = 'on_error' | 'poll_until';
export type ChainRetryBackoffStrategy = 'fixed' | 'exponential';

export interface ChainResponseMatchRule {
  source: ChainExtractorSource;
  expression: string;
  operator: ChainConditionOperator;
  expectedValue?: string;
}

export interface ChainStepRetryConfig {
  enabled: boolean;
  mode: ChainRetryMode;
  maxAttempts: number;
  intervalMs: number;
  backoff: ChainRetryBackoffStrategy;
  maxIntervalMs?: number;
  /** Optional total polling deadline in seconds. */
  maxDurationSec?: number;
  /** Target response condition when mode === 'poll_until'. */
  pollUntil?: ChainResponseMatchRule;
  /** Optional early-fail guard when mode === 'poll_until' (e.g. status == "FAILED"). */
  failIf?: ChainResponseMatchRule & { enabled: boolean };
}

export interface ChainVariableExtractor {
  id: string;
  enabled: boolean;
  source: ChainExtractorSource;
  expression: string;
  targetVar: string;
  required: boolean;
  isSecret: boolean;
  saveToEnvironment?: boolean;
}

export interface ChainStepOverride {
  url?: string;
  params?: KeyValuePair[];
  pathVariables?: KeyValuePair[];
  headers?: KeyValuePair[];
  auth?: AuthConfig;
  bodyType?: BodyType;
  rawType?: RawType;
  bodyContent?: string;
  graphqlQuery?: string;
  graphqlVariables?: string;
  bodyUrlEncoded?: KeyValuePair[];
}

export interface ChainStepDefinition {
  stepId: string;
  enabled: boolean;
  collectionId: string;
  itemId: string;
  /** Snapshot metadata shown if the source request is temporarily unavailable or deleted. */
  fallbackName: string;
  fallbackMethod: HttpMethod;
  fallbackPath: string;
  /** Optional expected HTTP status specification (e.g. "200", "2xx", "200,201", "200-299"). */
  expectedStatus?: string;
  onError: 'stop' | 'continue';
  delayAfterMs?: number;
  extractors: ChainVariableExtractor[];
  override?: ChainStepOverride;
  condition?: ChainStepConditionConfig;
  retry?: ChainStepRetryConfig;
}

export interface ChainedRunnerConfig {
  iterations: number;
  delayMs: number;
  persistResponses: boolean;
  keepVariableValues: boolean;
  /** Treat HTTP 4xx/5xx responses as failed steps when expectedStatus is unset (default true). */
  failOnHttpError: boolean;
  requestTimeoutMs: number;
  followRedirects: boolean;
  ignoreSslErrors: boolean;
  initialVariables: KeyValuePair[];
}

export interface SavedChain {
  id: string;
  name: string;
  description?: string;
  /** Monotonic version for future cloud sync compatibility. */
  version: number;
  steps: ChainStepDefinition[];
  config: ChainedRunnerConfig;
  createdAt: number;
  updatedAt: number;
}

export type ChainedVariableSource =
  | 'override'
  | 'extractor'
  | 'script_var'
  | 'script_env'
  | 'data_row'
  | 'chain_initial'
  | 'environment'
  | 'collection';

export interface ChainedResolvedInputTrace {
  key: string;
  value: string;
  isSecret: boolean;
  source: ChainedVariableSource;
  unresolved?: boolean;
}

export interface ChainedExtractedOutputTrace {
  key: string;
  value: string;
  isSecret: boolean;
  source: 'extractor' | 'script_var' | 'script_env';
  extractorId?: string;
  extractorSource?: ChainExtractorSource;
  expression?: string;
  matched: boolean;
  required?: boolean;
  error?: string;
}

export interface ChainedStepAttemptSummary {
  attempt: number;
  httpStatus: number;
  statusText: string;
  timeMs: number;
  outcome: 'passed' | 'retrying' | 'failed' | 'error' | 'early_failed' | 'timeout_budget';
  reason?: string;
  delayBeforeNextMs?: number;
  timestamp: number;
}

export interface ChainedStepResult {
  id: string;
  iteration: number;
  stepIndex: number;
  stepId: string;
  collectionId: string;
  itemId: string;
  name: string;
  method: HttpMethod;
  url: string;
  status: FunctionalStepStatus;
  httpStatus: number;
  statusText: string;
  timeMs: number;
  sizeBytes: number;
  expectedStatus?: string;
  attempts?: number;
  attemptHistory?: ChainedStepAttemptSummary[];
  totalAttemptDurationMs?: number;
  skippedReason?: string;
  earlyExitTriggered?: boolean;
  resolvedInputs: ChainedResolvedInputTrace[];
  extractedOutputs: ChainedExtractedOutputTrace[];
  testResults: ScriptTestResult[];
  testsPassed: number;
  testsFailed: number;
  errorMessage?: string;
  warningMessage?: string;
  scriptError?: string;
  scriptErrorStage?: ScriptErrorStage;
  dataRowIndex?: number;
  hasCapturedExchange?: boolean;
  captureSkippedReason?: 'disabled' | 'step_limit' | 'memory_budget';
  timestamp: number;
}

export type ChainedRunScopeMode = 'all' | 'up_to' | 'from';

export interface ChainedRunReport {
  id: string;
  tabId: string;
  chainId?: string;
  title: string;
  sourceType: 'collection' | 'folder' | 'request' | 'chain';
  sourceId: string;
  sourceCollectionId?: string;
  sourceCollectionName?: string;
  sourceName?: string;
  status: FunctionalRunStatus;
  runScope?: {
    mode: ChainedRunScopeMode;
    anchorStepId?: string;
  };
  startedAt: number;
  finishedAt?: number;
  durationMs: number;
  config: ChainedRunnerConfig;
  dataFile?: Omit<PerformanceDataFileMeta, 'previewRows'>;
  plannedIterations: number;
  completedIterations: number;
  totalStepsExecuted: number;
  stepsPassed: number;
  stepsWarned: number;
  stepsFailed: number;
  stepsErrored: number;
  stepsSkipped: number;
  totalTests: number;
  testsPassed: number;
  testsFailed: number;
  avgResponseTimeMs: number;
  steps: ChainedStepResult[];
  stepsTruncated?: boolean;
  totalStepsRecorded?: number;
  updatedEnvVars?: string[];
  updatedCollectionVars?: string[];
  stopReason?: string;
  earlyExitReason?: string;
  captureBudgetExhausted?: boolean;
  imported?: boolean;
  importedAt?: number;
  importedFilename?: string;
  cloudReportId?: string;
  syncedAt?: number;
  syncedByUserId?: string;
  syncedByName?: string;
}
