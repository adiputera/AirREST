import type { ScriptConsoleEntry, ScriptSubRequestTrace, ScriptTestResult } from './platform';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

export interface KeyValuePair {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
  description?: string;
}

export interface FormDataItem {
  id: string;
  key: string;
  type: 'text' | 'file';
  value: string; // text value or file name display
  /** Optional per-part MIME Content-Type (e.g., application/json). Blank = Auto. */
  contentType?: string;
  file?: File;
  /** Persistence-only attachment metadata. A file handle is never restored after reload. */
  fileName?: string;
  fileSize?: number;
  fileType?: string;
  needsReselection?: boolean;
  enabled: boolean;
}

export interface BinaryFileData {
  name: string;
  size: number;
  type: string;
  file?: File;
  /** True when this entry was restored without its original File handle. */
  needsReselection?: boolean;
}

export type ThemeMode = 'system' | 'light' | 'dark';

export type RawType = 'text' | 'json' | 'xml' | 'html';

export type BodyType = 'none' | 'json' | 'xml' | 'raw' | 'x-www-form-urlencoded' | 'form-data' | 'binary' | 'graphql';

export type OAuth2GrantType =
  | 'authorization_code'
  | 'authorization_code_with_pkce'
  | 'implicit'
  | 'client_credentials'
  | 'password_credentials'
  | 'refresh_token'
  | 'device_code'
  | 'jwt_bearer';

export type OAuth2ClientAuthMethod = 'header' | 'body';
export type OAuth2PkceChallengeMethod = 'S256' | 'plain';
export type OAuth2TokenSource = 'access_token' | 'id_token';
export type OAuth2ExtraParamTarget = 'auth' | 'token' | 'refresh';
export type OAuth2JwtAssertionMode = 'sign' | 'raw';

export interface OAuth2ExtraParam {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
  sendIn?: OAuth2ExtraParamTarget;
}

export interface OAuth2Config {
  grantType?: OAuth2GrantType;
  /** References a locally stored token in oauth2Storage (never synced upstream or exported). */
  selectedTokenId?: string;
  tokenName?: string;
  /** Optional manual token or {{variable}} placeholder. */
  accessToken?: string;
  /** Prefix for Authorization header (defaults to 'Bearer'; empty string omits prefix). */
  headerPrefix?: string;
  addTokenTo?: 'header' | 'query';
  queryParamKey?: string;
  tokenSource?: OAuth2TokenSource;
  authUrl?: string;
  accessTokenUrl?: string;
  /** RFC 8628 Device Authorization Endpoint URL (used by device_code grant). */
  deviceAuthUrl?: string;
  callbackUrl?: string;
  clientId?: string;
  clientSecret?: string;
  scope?: string;
  state?: string;
  username?: string;
  password?: string;
  refreshToken?: string;
  pkceMethod?: OAuth2PkceChallengeMethod;
  codeVerifier?: string;
  clientAuthentication?: OAuth2ClientAuthMethod;
  autoRefresh?: boolean;
  extraParams?: OAuth2ExtraParam[];
  /** RFC 7523 JWT Bearer assertion configuration. */
  jwtAssertionMode?: OAuth2JwtAssertionMode;
  jwtAssertion?: string;
  jwtAssertionAlgorithm?: JwtAlgorithm;
  jwtAssertionSecret?: string;
  jwtAssertionSecretBase64?: boolean;
  jwtAssertionPrivateKey?: string;
  jwtAssertionPrivateKeyPassphrase?: string;
  jwtAssertionPayload?: string;
  jwtAssertionHeaders?: string;
  jwtAssertionExpiresInSeconds?: number;
}

export interface StoredOAuth2Token {
  id: string;
  name: string;
  accessToken: string;
  tokenType?: string;
  refreshToken?: string;
  idToken?: string;
  scope?: string;
  expiresIn?: number;
  expiresAt?: number;
  grantType: OAuth2GrantType;
  accessTokenUrl?: string;
  /** Optional fingerprint of the config that generated this token for matching/debugging. */
  clientId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface AwsV4Config {
  accessKey?: string;
  secretKey?: string;
  region?: string;
  service?: string;
  sessionToken?: string;
  /** When true, appends SigV4 parameters to URL query string instead of HTTP headers. */
  addAuthDataToQuery?: boolean;
  /** Optional X-Amz-Expires duration in seconds for Query mode (1..604800, defaults to 300). */
  expires?: number;
}

export type JwtAlgorithm =
  | 'HS256'
  | 'HS384'
  | 'HS512'
  | 'RS256'
  | 'RS384'
  | 'RS512'
  | 'ES256'
  | 'ES384'
  | 'ES512'
  | 'PS256'
  | 'PS384'
  | 'PS512'
  | 'EdDSA';

export interface JwtConfig {
  algorithm?: JwtAlgorithm;
  secret?: string;
  isSecretBase64Encoded?: boolean;
  privateKey?: string;
  privateKeyPassphrase?: string;
  /** JSON string for JWT claims payload (supports {{variables}}). */
  payload?: string;
  /** Optional JSON string for extra JWT JOSE header fields (e.g. kid, typ). */
  headers?: string;
  addTokenTo?: 'header' | 'query';
  /** HTTP header name when addTokenTo === 'header' (defaults to 'Authorization'). */
  headerName?: string;
  /** Prefix before token in header value (defaults to 'Bearer'; '' omits prefix). */
  headerPrefix?: string;
  /** Query parameter name when addTokenTo === 'query' (defaults to 'token'). */
  queryParamKey?: string;
  /** Optional auto-claims applied at sign time only when absent from payload JSON. */
  autoIat?: boolean;
  autoJti?: boolean;
  expiresInSeconds?: number;
}

export type DigestAlgorithm =
  | 'MD5'
  | 'MD5-sess'
  | 'SHA-256'
  | 'SHA-256-sess'
  | 'SHA-512-256'
  | 'SHA-512-256-sess';

export type DigestQop = 'auth' | 'auth-int';

export interface DigestAuthConfig {
  username?: string;
  password?: string;
  realm?: string;
  nonce?: string;
  algorithm?: DigestAlgorithm;
  qop?: DigestQop;
  nonceCount?: string;
  clientNonce?: string;
  opaque?: string;
  disableRetryRequest?: boolean;
}

export type OAuth1SignatureMethod =
  | 'HMAC-SHA1'
  | 'HMAC-SHA256'
  | 'HMAC-SHA512'
  | 'RSA-SHA1'
  | 'RSA-SHA256'
  | 'RSA-SHA512'
  | 'PLAINTEXT';

export interface OAuth1Config {
  signatureMethod?: OAuth1SignatureMethod;
  consumerKey?: string;
  consumerSecret?: string;
  token?: string;
  tokenSecret?: string;
  /** Unencrypted PKCS#8 or PKCS#1 PEM private key used for RSA-SHA* signature methods. */
  privateKey?: string;
  callback?: string;
  verifier?: string;
  timestamp?: string;
  nonce?: string;
  version?: string;
  realm?: string;
  /** When true (default), emits Authorization: OAuth header; when false, appends params to query or form body. */
  addParamsToHeader?: boolean;
  addEmptyParamsToSign?: boolean;
  includeBodyHash?: boolean;
  encodeSignature?: boolean;
}

export type HawkAlgorithm = 'sha256' | 'sha1';

export interface HawkConfig {
  authId?: string;
  authKey?: string;
  algorithm?: HawkAlgorithm;
  user?: string;
  nonce?: string;
  timestamp?: string;
  ext?: string;
  app?: string;
  dlg?: string;
  includePayloadHash?: boolean;
}

export interface EdgeGridConfig {
  accessToken?: string;
  clientToken?: string;
  clientSecret?: string;
  nonce?: string;
  timestamp?: string;
  baseURL?: string;
  headersToSign?: string;
  maxBody?: number;
}

export type AsapAlgorithm =
  | 'RS256'
  | 'RS384'
  | 'RS512'
  | 'ES256'
  | 'ES384'
  | 'ES512'
  | 'PS256'
  | 'PS384'
  | 'PS512'
  | 'EdDSA';

export interface AsapConfig {
  algorithm?: AsapAlgorithm;
  issuer?: string;
  audience?: string;
  subject?: string;
  kid?: string;
  privateKey?: string;
  privateKeyPassphrase?: string;
  /** Optional JSON object string of extra custom ASAP claims (supports {{variables}}). */
  claims?: string;
  /** Expiration lifetime in seconds (default 300, max 3600). */
  expiresInSeconds?: number;
}

export interface NtlmConfig {
  username?: string;
  password?: string;
  domain?: string;
  workstation?: string;
}

export type CollectionAuthType =
  | 'none'
  | 'bearer'
  | 'basic'
  | 'apikey'
  | 'oauth2'
  | 'oauth1'
  | 'awsv4'
  | 'jwt'
  | 'digest'
  | 'hawk'
  | 'edgegrid'
  | 'asap'
  | 'ntlm';
export type ItemAuthType = 'inherit' | CollectionAuthType;

export interface AuthConfig {
  type: ItemAuthType;
  bearerToken?: string;
  basicUsername?: string;
  basicPassword?: string;
  apiKeyKey?: string;
  apiKeyValue?: string;
  apiKeyIn?: 'header' | 'query';
  oauth2?: OAuth2Config;
  oauth1?: OAuth1Config;
  awsv4?: AwsV4Config;
  jwt?: JwtConfig;
  digest?: DigestAuthConfig;
  hawk?: HawkConfig;
  edgegrid?: EdgeGridConfig;
  asap?: AsapConfig;
  ntlm?: NtlmConfig;
}

export interface AuditActorMetadata {
  createdBy?: string | null;
  createdByName?: string | null;
  createdByEmail?: string | null;
  createdByInactive?: boolean;
  lastModifiedBy?: string | null;
  lastModifiedByName?: string | null;
  lastModifiedByEmail?: string | null;
  lastModifiedByInactive?: boolean;
}

export interface RequestSettings {
  /** Whether Single Request mode follows HTTP 3xx redirects on Desktop (default true). */
  followRedirects?: boolean;
  /** Per-request timeout in ms: 0 = infinite (no timeout), 1..600000 = custom ms, undefined = default 300000 ms. */
  timeoutMs?: number;
}

export interface ApiRequest extends AuditActorMetadata {
  id: string;
  name: string;
  description?: string;
  method: HttpMethod;
  url: string;
  params: KeyValuePair[];
  pathVariables?: KeyValuePair[];
  headers: KeyValuePair[];
  auth: AuthConfig;
  bodyType: BodyType;
  rawType?: RawType;
  bodyContent: string;
  graphqlQuery?: string;
  graphqlVariables?: string;
  bodyFormData?: FormDataItem[];
  bodyBinaryFile?: BinaryFileData;
  bodyUrlEncoded?: KeyValuePair[];
  preRequestScript?: string;
  postResponseScript?: string;
  /** Synced Single-Request network settings (ignoreSslErrors is strictly local-only and never stored here). */
  settings?: RequestSettings;
  createdAt: number;
  updatedAt: number;
}

export type NetworkErrorCategory = 'ssl' | 'connection_refused' | 'dns' | 'timeout' | 'other';

/** Local editor state; deletion metadata is never saved into collections. */
export interface RequestTab extends ApiRequest {
  deletedFromCollection?: string;
}
export type ScriptErrorStage = 'pre-request' | 'post-response';
export type RequestFailureKind = 'cancelled' | 'timeout' | 'response_too_large' | 'host_permission' | 'transport';

export interface ApiResponse {
  status: number;
  statusText: string;
  timeMs: number;
  sizeBytes: number;
  headers: Record<string, string>;
  data: string;
  isError?: boolean;
  errorDetail?: string;
  scriptError?: string;
  scriptErrorStage?: ScriptErrorStage;
  updatedEnvVars?: string[];
  updatedCollectionVars?: string[];
  timestamp: number;
  contentType?: string;
  /** Raw Content-Type response header including charset/parameters or comma-joined values. */
  rawContentType?: string;
  /** True when strict charset decoding of the raw response bytes failed. */
  hasDecodingError?: boolean;
  /** Snapshot of the request definition captured when this response was executed (pre-script). */
  capturedRequest?: ApiRequest;
  /** Transient runtime metadata captured when dynamic request signing (e.g., OAuth 1.0, AWS SigV4, JWT, Digest) ran. */
  signedAuthMeta?: {
    mode: 'header' | 'query' | 'body';
    headers?: Record<string, string>;
    queryParams?: Array<[string, string]>;
    bodyParams?: Array<[string, string]>;
    signedUrl?: string;
    digest?: {
      realm?: string;
      algorithm: string;
      qop?: string;
      nc?: string;
      retriedOn401: boolean;
      stale?: boolean;
      corsChallengeBlocked?: boolean;
    };
    ntlm?: {
      domain?: string;
      workstation?: string;
      nativeHandled: boolean;
      browserUnsupported?: boolean;
    };
  };
  isBinary?: boolean;
  isImage?: boolean;
  blobUrl?: string;
  /** Opaque in-memory handle for retained raw response bytes (never persisted across reloads). */
  rawBodyId?: string;
  requestUrl?: string;
  netErrorCode?: string;
  netErrorCategory?: NetworkErrorCategory;
  failureKind?: RequestFailureKind;
  testResults?: ScriptTestResult[];
  /** Sanitized summary of pm.sendRequest sub-requests invoked by pre-request/post-response scripts. */
  scriptSubRequests?: ScriptSubRequestTrace[];
  /** True when the pre-request script overrode pm.request.auth for this execution. */
  scriptAuthOverridden?: boolean;
  /** Individual raw Set-Cookie response headers preserved before comma-joining (transient). */
  setCookieHeaders?: string[];
  /** Ephemeral in-memory console output captured from pre-request and post-response scripts (never persisted). */
  scriptLogs?: ScriptConsoleEntry[];
  /** True when the pre-request script called pm.execution.skipRequest(). */
  skippedByScript?: boolean;
}

export interface SavedExampleHeader {
  key: string;
  value: string;
  disabled?: boolean;
  description?: string;
}

export interface SavedExample {
  id: string;
  revision: number;
  name: string;
  originalRequest?: Record<string, unknown>;
  status: string;
  code: number;
  header: SavedExampleHeader[];
  cookie?: Array<Record<string, unknown>>;
  body: string;
  _postman_previewlanguage?: string | null;
  [key: string]: unknown;
}

export interface SavedExampleSummary {
  id: string;
  revision: number;
  name: string;
  code: number;
  status: string;
  _postman_previewlanguage?: string | null;
  body_size_bytes: number;
}

export interface OpenExampleTab {
  id: string;
  collectionId: string;
  itemId: string;
  exampleId: string;
}

export interface OpenContainerTab {
  id: string;
  kind: 'collection' | 'folder';
  collectionId: string;
  folderId?: string;
}

export interface CollectionItem extends AuditActorMetadata {
  id: string;
  name: string;
  description?: string;
  type: 'folder' | 'request';
  /** Folder-level authorization configuration (when type === 'folder'). */
  auth?: AuthConfig;
  request?: ApiRequest;
  items?: CollectionItem[];
  version?: number;
  createdAt?: number;
  updatedAt?: number;
  examples?: SavedExample[];
  exampleSummaries?: SavedExampleSummary[];
  exampleCount?: number;
  exampleSummariesTruncated?: boolean;
  /** True when full example bodies are loaded; false when only summaries or truncated metadata are cached. */
  examplesLoaded?: boolean;
}

export type ProjectRole = 'admin' | 'maintainer' | 'contributor' | 'reader';

export interface Collection extends AuditActorMetadata {
  id: string;
  name: string;
  description?: string;
  variables?: EnvironmentVariable[];
  /** Collection-level authorization configuration (root container; never 'inherit'). */
  auth?: AuthConfig;
  items: CollectionItem[];
  version?: number;
  minRole?: ProjectRole;
  /** Local cache state; never included in cloud or Postman payloads. */
  isPartial?: boolean;
  /** Persisted until server details resolve an interrupted cloud move; never upload this snapshot. */
  _needsMoveReconciliation?: boolean;
  _syncStatus?: 'synced' | 'pending' | 'error';
  createdAt: number;
  updatedAt: number;
  _origin?: 'offline' | 'cloud';
}

export interface HistoryItem {
  id: string;
  request: ApiRequest;
  response?: ApiResponse;
  timestamp: number;
}

export interface EnvironmentVariable {
  id: string;
  key: string;
  value?: string;
  initialValue: string;
  currentValue: string;
  enabled: boolean;
}

export interface Environment extends AuditActorMetadata {
  id: string;
  name: string;
  variables: EnvironmentVariable[];
  minRole?: 'admin' | 'maintainer' | 'contributor' | 'reader';
  version?: number;
  _syncStatus?: 'synced' | 'pending' | 'error';
  /** True only while a locally created cloud environment has never succeeded createScopeEnvironment. */
  _pendingCreate?: boolean;
  createdAt: number;
  updatedAt: number;
}

export type WorkspaceMode = 'offline' | 'cloud';

export interface OfflineWorkspace {
  id: string;
  name: string;
  description?: string;
  createdAt: number;
  updatedAt: number;
}

export interface CloudUser {
  id: string;
  email: string;
  name: string;
  role: 'superadmin' | 'access_manager' | 'admin' | 'user' | string;
  permissions?: string[];
  avatar_url?: string;
}

export interface CloudWorkspace {
  id: string;
  name: string;
  description?: string;
  is_default?: boolean;
}

export interface CloudTeam {
  id: string;
  name: string;
  description?: string;
  role?: string; // 'admin' | 'member'
}

export type ScopePermission =
  | 'collection:read'
  | 'collection:write'
  | 'collection:delete'
  | 'collection:move'
  | 'env:read'
  | 'env:write'
  | 'env:delete'
  | '*';

export interface CloudProject {
  id: string;
  team_id: string;
  team_name?: string;
  name: string;
  description?: string;
  user_role?: 'admin' | 'maintainer' | 'contributor' | 'reader';
  permissions?: string[];
}

export interface ActiveScope {
  type: 'workspace' | 'project' | 'offline_workspace';
  id: string;
  name: string;
  teamId?: string;
  teamName?: string;
  role?: 'admin' | 'maintainer' | 'contributor' | 'reader' | 'owner';
  permissions?: string[];
}

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error' | 'offline';

export interface FeatureFlags {
  'collection.move': boolean;
  'collection.delete': boolean;
  'collection.export': boolean;
}

export type SessionPolicySource = 'env' | 'database';

export interface SessionPolicy {
  offline_grace_minutes: number;
  offline_hard_wipe_hours: number;
  require_online_on_startup: boolean;
  refresh_expiration_days?: number;
  source?: SessionPolicySource;
}

export type SessionPolicyStatus = 'unknown' | 'loaded' | 'unsupported';

export type CloudLockReason =
  | 'offline_grace_expired'
  | 'startup_verification_required'
  | 'clock_tampered';

export interface CloudLockState {
  locked: boolean;
  reason: CloudLockReason | null;
  lockedAt: number | null;
}

export interface FeaturePolicy {
  flags: FeatureFlags;
  session_policy?: SessionPolicy;
  revision: number;
  updated_by?: string;
  updated_at: string;
  capabilities?: {
    saved_examples?: boolean;
  };
}

export type FeaturePolicyStatus = 'idle' | 'loading' | 'ready' | 'stale' | 'error';

export interface CloudConfig {
  apiUrl: string;
  hubUrl?: string;
  /** In-memory provider session; never restored as authenticated from storage. */
  sessionKind?: 'provider';
  token?: string;
  refreshToken?: string;
  tokenExpiresAt?: string;
  user?: CloudUser;
  activeScope?: ActiveScope;
}

export interface ScopesCacheData {
  workspaces: CloudWorkspace[];
  teams?: CloudTeam[];
  teamProjects?: Record<string, CloudProject[]>;
  teamsWithProjects: { team: CloudTeam; projects: CloudProject[] }[];
  lastFetchedAt: number;
}

export interface PendingDuplicateIntent {
  operationId: string;
  ownerKey: string | null;
  kind: 'collection' | 'import_duplicate' | 'item' | 'environment' | 'import_duplicate_env';
  sourceCollectionId: string;
  sourceEnvironmentId?: string;
  sourceItemId?: string;
  sourceName?: string;
  sourceItemType?: 'folder' | 'request';
  sourceScope?: ActiveScope;
  sourceOfflineWorkspaceId?: string;
  targetScope?: ActiveScope;
  targetCollectionId?: string;
  targetCollectionName?: string;
  targetParentId?: string | null;
  sanitizedPayload?: { name: string; description?: string; variables?: any[]; items: any[] };
  sanitizedEnvPayload?: { name: string; variables: any[] };
  createdAt: number;
  status: 'pending' | 'reconcile_required';
  lastError?: string;
}

export interface PendingExampleIntent {
  operationId: string;
  ownerKey: string | null;
  op: 'add' | 'rename' | 'delete';
  collectionId: string;
  itemId: string;
  exampleId: string;
  baseVersion?: number;
  baseExampleRevision?: number;
  example?: SavedExample;
  name?: string;
  targetScope?: ActiveScope;
  createdAt: number;
  status: 'pending' | 'reconcile_required';
  lastError?: string;
}

export interface DuplicateActionResult {
  success: boolean;
  error?: string;
  operationId?: string;
  createdCollectionId?: string;
  createdEnvironmentId?: string;
  createdItemId?: string;
  targetCollectionId?: string;
  targetParentId?: string | null;
  targetScope?: ActiveScope;
  name?: string;
  minRole?: ProjectRole;
  reconcilePending?: boolean;
  deletedOnServer?: boolean;
  detailsUnavailable?: boolean;
  detailsError?: string;
  revealPathIds?: string[];
}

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

export type RunnerMode = 'functional' | 'chained' | 'performance';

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
  platformId: 'desktop' | 'extension' | 'android' | 'web';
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

export interface CloudReportSyncMeta {
  cloudReportId?: string;
  syncedAt?: number;
  syncedByUserId?: string;
  syncedByName?: string;
}

export type CloudReportKind = 'performance' | 'functional' | 'chained';

export type CloudReportSourceType = 'collection' | 'folder' | 'request' | 'chain';

export type CloudReportStatus = 'completed' | 'stopped' | 'failed';

export interface CloudReportListItem {
  id: string;
  client_report_id: string;
  workspace_id?: string | null;
  project_id?: string | null;
  report_kind: CloudReportKind;
  source_type: CloudReportSourceType;
  source_id: string;
  source_collection_id?: string | null;
  chain_id?: string | null;
  title: string;
  status: CloudReportStatus;
  imported: boolean;
  min_role: ProjectRole;
  started_at: string;
  duration_ms: number;
  payload_bytes: number;
  summary_json: Record<string, number | string | boolean | null | undefined>;
  created_by: string;
  created_by_name: string;
  created_at: string;
}

export interface CloudReportDetail<T = PerformanceRunReport | FunctionalRunReport | ChainedRunReport>
  extends CloudReportListItem {
  report_json: T;
}

export interface SyncCloudReportPayload {
  workspace_id?: string;
  project_id?: string;
  client_report_id: string;
  report_kind: CloudReportKind;
  source_type: CloudReportSourceType;
  source_id: string;
  source_collection_id?: string;
  chain_id?: string;
  title: string;
  status: CloudReportStatus;
  imported: boolean;
  started_at: string;
  duration_ms: number;
  summary_json: Record<string, number | string | boolean | null | undefined>;
  report_json: PerformanceRunReport | FunctionalRunReport | ChainedRunReport;
}

export type MergedReportOrigin = 'local' | 'synced' | 'cloud';

export interface MergedReportHistoryItem<T extends { id: string; startedAt: number; title: string }> {
  key: string;
  clientReportId: string;
  cloudReportId?: string;
  origin: MergedReportOrigin;
  startedAt: number;
  title: string;
  status: string;
  imported: boolean;
  createdByUserId?: string;
  createdByName?: string;
  syncedAt?: number;
  localReport?: T;
  cloudMeta?: CloudReportListItem;
}
