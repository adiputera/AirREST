import type { ScriptConsoleEntry, ScriptSubRequestTrace, ScriptTestResult } from './platform';
import type { AuthConfig } from './auth';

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
