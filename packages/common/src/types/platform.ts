import type {
  ApiRequest,
  ApiResponse,
  LoadProfileConfig,
  NetworkErrorCategory,
  PerformanceDataFileReadMode,
  PerformanceEndpointBreakdown,
  PerformanceErrorGroup,
  PerformanceErrorSample,
  PerformanceMetricSnapshot,
  PerformanceNetworkOptions,
  PerformanceTimeBucket,
} from './api';
import type { NativeCredentialStorage } from './credentials';

export type TransportInit = Pick<RequestInit, 'method' | 'headers' | 'body'> & {
  signal: AbortSignal;
};

export type ProxyProtocol = 'http' | 'https';

export interface ProxySettings {
  enabled: boolean;
  protocol: ProxyProtocol;
  host: string;
  port: number;
  authEnabled: boolean;
  username: string;
  bypassList: string[];
}

export interface ResolvedProxyConfig extends ProxySettings {
  /** Resolved lazily from OS keyring at runtime on Desktop; never persisted in JSON storage. */
  password?: string;
}

export interface ClientCertificateRule {
  id: string;
  host: string;
  port?: number;
  enabled: boolean;
  certPath: string;
  keyPath: string;
  caCertPath?: string;
  label?: string;
  updatedAt: number;
}

export interface CookieEntry {
  id: string;
  name: string;
  value: string;
  domain: string;
  path: string;
  /** Epoch milliseconds when the cookie expires; null/undefined means session cookie. */
  expires?: number | null;
  maxAge?: number | null;
  httpOnly: boolean;
  secure: boolean;
  sameSite?: 'Strict' | 'Lax' | 'None' | '';
  hostOnly?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface CookieSettings {
  sendCookies: boolean;
  saveCookies: boolean;
}

export interface RequestDefaultsSettings {
  /** Default Single-Request timeout in ms: 0 = infinite, 1..600000 = custom ms, undefined = built-in 300000 ms. */
  timeoutMs?: number;
  /** Default followRedirects for Single Requests on Desktop (default true). */
  followRedirects: boolean;
  /** Global TLS verification bypass for Single Requests on Desktop (default false, strictly local-only). */
  ignoreSslErrors: boolean;
}

export interface CookieMutation {
  op: 'set' | 'unset' | 'clear';
  url?: string;
  domain?: string;
  name?: string;
  cookie?: Partial<CookieEntry>;
}

export interface CookieJarAdapter {
  list(urlOrDomain?: string): Promise<CookieEntry[]>;
  upsert(cookie: Partial<CookieEntry> & { name: string; value: string }, requestUrl?: string): Promise<CookieEntry | null>;
  remove(selector: { name: string; domain?: string; path?: string; url?: string }): Promise<boolean>;
  clear(domain?: string): Promise<number>;
}

export interface RunnerCookieJarBridge {
  sendCookies: boolean;
  saveCookies: boolean;
  getCookiesForUrl(url: string): Promise<CookieEntry[]>;
  applyMutations(mutations?: CookieMutation[]): Promise<void>;
  captureSetCookies(url: string, headers: Headers | Record<string, string> | string[] | undefined | null): Promise<void>;
}

export interface ResolvedNtlmConfig {
  username: string;
  password: string;
  domain?: string;
  workstation?: string;
}

export interface TestRequestOptions {
  ignoreSslErrors?: boolean; // Default false
  followRedirects?: boolean; // Default true
  timeoutMs?: number; // 0 = no timeout, 1..600000 = custom ms, undefined = default
  sendCookies?: boolean; // Default true
  saveCookies?: boolean; // Default true
  ntlmAuth?: ResolvedNtlmConfig;
}

export interface TestTransport {
  // Resolve at headers; do not consume or clone the response body.
  fetch(url: string, init: TransportInit, options?: TestRequestOptions): Promise<Response>;
  classifyError(error: unknown, url: string): Promise<{
    category: NetworkErrorCategory;
    code?: string;
    detail: string;
  }>;
}

export interface CloudTransport {
  /** Explicit opt-in: the adapter forwards Fetch credentials to its own cookie jar. */
  readonly supportsCredentials?: boolean;
  // Construct approved transport options explicitly; no test-request options.
  fetch(url: string, init: TransportInit & Pick<RequestInit, 'credentials'>): Promise<Response>;
}

export interface PlatformCapabilities {
  supportsCustomForbiddenHeaders: boolean;
  supportsIgnoreSslErrors: boolean;
  supportsNativeFileSystem: boolean;
  supportsManualRedirectResponse: boolean;
  supportsClientCertificates?: boolean;
  supportsCustomProxy?: boolean;
  supportsRawCookies?: boolean;
  supportsNtlm?: boolean;
  supportsAutoUpdate?: boolean;
}

export type ScriptResponse = Pick<ApiResponse,
  'status' | 'statusText' | 'headers' | 'data' | 'timeMs'>;

export type ScriptAuthType =
  | 'none'
  | 'noauth'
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

export interface ScriptAuth {
  type: ScriptAuthType;
  params?: Record<string, string>;
}

export interface ScriptSendRequestPayload {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface ScriptSendRequestResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  timeMs: number;
  sizeBytes: number;
}

export type ScriptSendRequestHandler = (
  request: ScriptSendRequestPayload,
  options?: { signal?: AbortSignal; timeoutMs?: number }
) => Promise<ScriptSendRequestResponse>;

export interface ScriptSubRequestTrace {
  stage: 'pre-request' | 'post-response';
  method: string;
  url: string;
  status: number;
  statusText: string;
  timeMs: number;
  error?: string;
}

export interface ScriptRequest {
  url: string;
  method?: string;
  headers?: Record<string, string> | Array<{ key: string; value: string; enabled?: boolean }>;
  params?: Array<{ key: string; value: string; enabled?: boolean }>;
  auth?: ScriptAuth;
  body?: {
    mode?: string;
    raw?: string;
    urlencoded?: Array<{ key: string; value: string; enabled?: boolean }>;
    formdata?: Array<{ key: string; value: string; enabled?: boolean }>;
  };
}

export type ScriptConsoleLevel = 'log' | 'info' | 'warn' | 'error' | 'debug';

export interface ScriptConsoleEntry {
  level: ScriptConsoleLevel;
  message: string;
  timestamp: number;
  stage?: 'pre-request' | 'post-response';
}

export interface ScriptExecutionInfo {
  eventName: 'prerequest' | 'test';
  requestName: string;
  requestId?: string;
  iteration: number;
  iterationCount: number;
}

export interface ScriptMutatedRequestBody {
  mode?: string;
  raw?: string;
  urlencoded?: Array<{ key: string; value: string }>;
}

export interface ScriptMutatedRequest {
  method?: string;
  url?: string;
  queryParams?: Array<{ key: string; value: string }>;
  headers?: Array<{ key: string; value: string }>;
  body?: ScriptMutatedRequestBody;
  auth?: ScriptAuth;
}

export interface ScriptTestResult {
  name: string;
  passed: boolean;
  error?: string;
  durationMs?: number;
}

export interface ScriptInput {
  script: string;
  request?: ScriptRequest;
  response?: ScriptResponse;
  environment: Record<string, string>;
  collectionVariables?: Record<string, string>;
  variables: Record<string, string>;
  iterationData?: Record<string, unknown>;
  /** Execution metadata surfaced via read-only pm.info. */
  info?: ScriptExecutionInfo;
  /** Local jar cookies matching the active request domain/URL before script execution. */
  jarCookies?: CookieEntry[];
}

export interface ScriptResult {
  success: boolean;
  environment: Record<string, string>;
  collectionVariables?: Record<string, string>;
  variables: Record<string, string>;
  error?: string;
  mutatedRequest?: ScriptMutatedRequest;
  testResults?: ScriptTestResult[];
  /** Ephemeral script console output (never persisted). */
  logs?: ScriptConsoleEntry[];
  /** When true, pre-request script called pm.execution.skipRequest(). */
  skipRequest?: boolean;
  /** undefined = normal sequential flow; null = stop iteration; string = target request name or ID. */
  nextRequest?: string | null;
  /** Sanitized summary of pm.sendRequest calls executed during this script run (never includes secret headers/bodies). */
  subRequests?: ScriptSubRequestTrace[];
  /** Cookie mutations requested via pm.cookies / pm.cookies.jar(). */
  cookieMutations?: CookieMutation[];
}

export interface ScriptExecutor {
  execute(
    input: ScriptInput,
    options?: {
      signal?: AbortSignal;
      timeoutMs?: number;
      asyncTimeoutMs?: number;
      sendRequest?: ScriptSendRequestHandler;
    }
  ): Promise<ScriptResult>;
  dispose(): void;
}

export interface FileOptions {
  filters?: Array<{ name: string; extensions: string[] }>;
}

export interface OpenedFileResult {
  filename: string;
  content: string;
  error?: string;
}

export interface NativePerformanceAttachmentPayload {
  fieldKey?: string;
  fileName: string;
  mimeType: string;
  bytesBase64: string;
}

export interface NativePerformanceRequestItem {
  id: string;
  name: string;
  path: string;
  request: ApiRequest;
  binaryBase64?: string;
  formAttachments?: Record<string, NativePerformanceAttachmentPayload>;
}

export interface NativePerformanceDataFileInput {
  readMode: PerformanceDataFileReadMode;
  rows: Array<Record<string, string>>;
}

export interface NativePerformanceRunInput {
  runId: string;
  items: NativePerformanceRequestItem[];
  initialVariables: Record<string, string>;
  loadProfile: LoadProfileConfig;
  network: PerformanceNetworkOptions;
  dataFile?: NativePerformanceDataFileInput;
  proxy?: ResolvedProxyConfig;
  clientCertificates?: ClientCertificateRule[];
}

export interface NativePerformanceTickPayload {
  runId: string;
  elapsedMs: number;
  activeVus: number;
  unauthorizedCount?: number;
  summary: PerformanceMetricSnapshot;
  bucket?: PerformanceTimeBucket;
  endpoints: PerformanceEndpointBreakdown[];
  errorGroups: PerformanceErrorGroup[];
  errorSamples: PerformanceErrorSample[];
}

export interface NativePerformanceCompletePayload {
  runId: string;
  status: 'completed' | 'stopped' | 'failed';
  durationMs: number;
  failureReason?: string;
  summary: PerformanceMetricSnapshot;
  timeSeries: PerformanceTimeBucket[];
  endpoints: PerformanceEndpointBreakdown[];
  errorGroups: PerformanceErrorGroup[];
  errorSamples: PerformanceErrorSample[];
  warnings?: string[];
}

export interface NativePerformanceCallbacks {
  onTick: (tick: NativePerformanceTickPayload) => void;
  onComplete: (result: NativePerformanceCompletePayload) => void;
}

export interface NativePerformanceRunHandle {
  runId: string;
  softFdLimit?: number;
  effectiveMaxVus?: number;
  warnings?: string[];
}

export interface NativePerformanceRunner {
  maxVirtualUsers: number;
  startRun(
    input: NativePerformanceRunInput,
    callbacks: NativePerformanceCallbacks
  ): Promise<NativePerformanceRunHandle>;
  stopRun(runId: string): Promise<void>;
  updateVariables?(runId: string, variables: Record<string, string>): Promise<void>;
  checkCapacity?(): Promise<{ softFdLimit?: number; hardFdLimit?: number }>;
}

export interface OAuthBrowserFlowRequest {
  flowId: string;
  authorizationUrl: string;
  callbackUrl: string;
  responseType?: 'code' | 'token';
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface OAuthBrowserFlowResult {
  status: 'captured' | 'cancelled' | 'manual_required';
  callbackUrl?: string;
  error?: string;
}

export type DesktopUpdaterStatusPhase =
  | 'idle'
  | 'checking'
  | 'up_to_date'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'installing'
  | 'dismissed'
  | 'download_error'
  | 'error';

export interface DesktopUpdaterStatusSnapshot {
  phase: DesktopUpdaterStatusPhase;
  version?: string;
  progress?: number;
  releaseUrl?: string | null;
  bannerDismissed?: boolean;
  message?: string | null;
}

export interface DesktopManualUpdateCheckResult {
  status: 'up_to_date' | 'available' | 'downloading' | 'ready' | 'error';
  version?: string;
  message?: string;
}

export interface DesktopUpdaterAdapter {
  getAutoUpdateEnabled(): boolean;
  setAutoUpdateEnabled(enabled: boolean): void;
  getStatusSnapshot(): DesktopUpdaterStatusSnapshot;
  subscribeStatus(listener: (snapshot: DesktopUpdaterStatusSnapshot) => void): () => void;
  checkForUpdates(): Promise<DesktopManualUpdateCheckResult>;
  downloadUpdate?(): Promise<void>;
  retryDownload?(): Promise<void>;
  restartToUpdate?(): Promise<void>;
  dismissUpdate?(): Promise<void>;
  skipVersion?(): Promise<void>;
}

export type AndroidUpdaterStatusPhase = 'idle' | 'checking' | 'up_to_date' | 'available' | 'error';

export interface AndroidUpdaterStatusSnapshot {
  phase: AndroidUpdaterStatusPhase;
  version?: string;
  releaseUrl?: string | null;
  message?: string | null;
}

export interface AndroidManualUpdateCheckResult {
  status: 'up_to_date' | 'available' | 'error';
  version?: string;
  message?: string;
}

export interface AndroidUpdateActionResult {
  message: string;
}

export interface AndroidUpdaterAdapter {
  getStatusSnapshot(): AndroidUpdaterStatusSnapshot;
  subscribeStatus(listener: (snapshot: AndroidUpdaterStatusSnapshot) => void): () => void;
  checkForUpdates(): Promise<AndroidManualUpdateCheckResult>;
  downloadUpdate(): Promise<AndroidUpdateActionResult>;
  openReleasePage(): Promise<AndroidUpdateActionResult>;
}

export interface PlatformAdapter {
  platformId: 'extension' | 'desktop' | 'android' | 'ios' | 'web';
  capabilities: PlatformCapabilities;
  desktopUpdater?: DesktopUpdaterAdapter;
  androidUpdater?: AndroidUpdaterAdapter;
  transport: TestTransport;
  cloudTransport: CloudTransport;
  /** Undefined on platforms that deliberately retain browser-managed credential storage. */
  credentialStorage?: NativeCredentialStorage;
  scriptExecutor: ScriptExecutor;
  perfScriptExecutor?: ScriptExecutor;
  performanceRunner?: NativePerformanceRunner;
  prepareOAuthLoopbackCallback?(options: {
    flowId: string;
    port?: number;
    path?: string;
    captureFragment?: boolean;
  }): Promise<{ actualCallbackUrl: string } | null>;
  launchOAuthBrowserFlow?(request: OAuthBrowserFlowRequest): Promise<OAuthBrowserFlowResult>;
  openExternalUrl?(url: string): Promise<void>;
  saveFile(
    filename: string,
    content: string | Uint8Array,
    options?: FileOptions & { mimeType?: string }
  ): Promise<boolean>;
  openFile(options?: FileOptions): Promise<{ filename: string; content: string } | null>;
  openFiles?(options?: FileOptions): Promise<OpenedFileResult[]>;
  pickFilePath?(options?: FileOptions): Promise<string | null>;
  validateClientCertificate?(paths: { certPath: string; keyPath: string; caCertPath?: string }): Promise<void>;
  resolveProxyPassword?(): Promise<string | null>;
  saveProxyPassword?(password: string): Promise<void>;
  clearProxyPassword?(): Promise<void>;
  cookieJar?: CookieJarAdapter;
  hasHostPermission(url: string): Promise<boolean | null>;
  requestHostPermission(url: string): Promise<boolean>;
  dispose(): void;
}
