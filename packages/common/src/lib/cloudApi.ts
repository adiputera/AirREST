
import { CloudTransport } from '../types/platform';

interface TokenSupersedeTarget {
  token: string;
  refreshToken: string;
}

interface CloudClientState {
  enabled: boolean;
  transport: CloudTransport | null;
  useDefaultTransport: boolean;
  tokenRefreshListeners: Set<TokenRefreshCallback>;
  authEvictedListeners: Set<AuthEvictedCallback>;
  onlineVerifiedListeners: Set<OnlineVerifiedCallback>;
  networkErrorListeners: Set<NetworkErrorCallback>;
  refreshRequests: Map<string, Promise<SilentRefreshResult>>;
  supersededTokens: Map<string, TokenSupersedeTarget>;
  authorizeRequest?: CloudRequestAuthorizer;
  tokenProvider?: CloudTokenProvider;
  disableGzip: boolean;
  passwordRefresh: boolean;
  providerSessionActive: boolean;
  sessionGeneration: number;
}

function createCloudClientState(
  transport: CloudTransport | null = null,
  useDefaultTransport = false,
): CloudClientState {
  return {
    enabled: true,
    transport,
    useDefaultTransport,
    tokenRefreshListeners: new Set(),
    authEvictedListeners: new Set(),
    onlineVerifiedListeners: new Set(),
    networkErrorListeners: new Set(),
    refreshRequests: new Map(),
    supersededTokens: new Map(),
    disableGzip: false,
    passwordRefresh: true,
    providerSessionActive: false,
    sessionGeneration: 0,
  };
}

const defaultCloudClientState = createCloudClientState();

export function setCloudTransport(transport: CloudTransport | null) {
  defaultCloudClientState.transport = transport;
}

export function getCloudTransport(): CloudTransport | null {
  return defaultCloudClientState.transport;
}

function getDefaultCloudSignal(): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(300000);
  }
  if (typeof AbortController !== 'undefined') {
    return new AbortController().signal;
  }
  return undefined;
}

async function cloudFetch(
  url: string,
  init: RequestInit,
  client = defaultCloudClientState,
): Promise<Response> {
  if (!client.enabled) throw new Error('Cloud access is disabled for this product.');
  const signal = (init.signal as AbortSignal) || getDefaultCloudSignal();
  let response: Response;
  const transport = client.transport || (client.useDefaultTransport ? defaultCloudClientState.transport : null);
  if (transport) {
    if (init.credentials && !transport.supportsCredentials) {
      throw new Error('This cloud transport does not support credentialed requests.');
    }
    response = await transport.fetch(url, {
      method: init.method || 'GET',
      headers: (init.headers instanceof Headers ? Object.fromEntries(init.headers.entries()) : (init.headers || {})) as Record<string, string>,
      body: init.body,
      signal,
      ...(transport.supportsCredentials && init.credentials ? { credentials: init.credentials } : {}),
    });
  } else {
    response = await fetch(url, {
      ...init,
      signal,
      redirect: 'manual',
    });
  }

  // Reject redirects to prevent leaking sensitive Authorization / session credentials
  if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
    try {
      if (response.body && !response.bodyUsed) {
        await response.body.cancel();
      }
    } catch {
      // ignore stream cancellation errors
    }
    throw new Error(
      `Cloud server returned an unexpected redirect (HTTP ${response.status || 'opaque'}). ` +
      `Redirects are prohibited for cloud synchronization to prevent credential leakage. Please check your Server URL configuration.`
    );
  }

  return response;
}
import {
  ActiveScope,
  AuthConfig,
  BodyType,
  CloudProject,
  CloudReportDetail,
  CloudReportKind,
  CloudReportListItem,
  CloudTeam,
  CloudUser,
  CloudWorkspace,
  Collection,
  CollectionItem,
  DuplicateCollectionWireItem,
  EnvironmentVariable,
  FeaturePolicy,
  FormDataItem,
  HttpMethod,
  KeyValuePair,
  ProjectRole,
  RawType,
  RequestSettings,
  SavedExample,
  SavedExampleSummary,
  SyncCloudReportPayload,
} from '../types/api';

export interface CloudBatchImportResult {
  imported_examples?: number;
  [key: string]: unknown;
}

export interface CloudCollectionItemDto {
  id?: string;
  parent_id?: string | null;
  type?: string;
  name?: string;
  description?: string | null;
  method?: string;
  url?: string;
  params?: unknown;
  path_variables?: unknown;
  headers?: unknown;
  auth?: unknown;
  body_type?: BodyType;
  raw_type?: RawType;
  body_content?: string;
  graphql_query?: string;
  graphql_variables?: string;
  body_form_data?: unknown;
  pre_request_script?: string;
  post_response_script?: string;
  settings?: unknown;
  sort_order?: number;
  version?: number;
  deleted_at?: string | null;
  created_at?: unknown;
  updated_at?: unknown;
  examples?: SavedExample[] | string;
  example_summaries?: SavedExampleSummary[];
  example_count?: number;
  examples_loaded?: boolean;
  example_summaries_truncated?: boolean;
  [key: string]: unknown;
}

export interface CloudCollectionSummaryDto {
  id: string;
  name: string;
  description?: string;
  variables?: EnvironmentVariable[];
  auth?: AuthConfig;
  version?: number;
  min_role?: ProjectRole;
  created_at?: string;
  updated_at?: string;
  deleted_at?: string | null;
  items?: CloudCollectionItemDto[];
  [key: string]: unknown;
}

export interface CloudEnvironmentDto {
  id: string;
  name: string;
  variables?: EnvironmentVariable[];
  min_role?: ProjectRole;
  version?: number;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
  [key: string]: unknown;
}

interface CloudBatchImportItemPayload {
  id: string;
  type: 'folder' | 'request';
  name: string;
  description: string;
  method: HttpMethod;
  url: string;
  params: KeyValuePair[];
  path_variables: KeyValuePair[];
  headers: KeyValuePair[];
  auth: AuthConfig | undefined;
  body_type: BodyType;
  raw_type: RawType;
  body_content: string;
  graphql_query: string;
  graphql_variables: string;
  body_form_data: FormDataItem[] | KeyValuePair[];
  pre_request_script: string;
  post_response_script: string;
  settings?: Record<string, unknown>;
  items: CloudBatchImportItemPayload[];
  examples?: SavedExample[];
}

function sanitizeCollectionVariablesForUpstream(vars: Collection['variables']) {
  return (vars || []).map((v) => ({
    id: v.id,
    key: v.key,
    value: v.initialValue ?? v.value ?? '',
    initialValue: v.initialValue ?? v.value ?? '',
    enabled: v.enabled !== false,
  }));
}

function sanitizeAuthConfigForUpstream<T extends { type?: string; oauth2?: { selectedTokenId?: string } } | undefined | null>(
  auth: T,
): T {
  if (!auth || typeof auth !== 'object' || auth.type !== 'oauth2' || !auth.oauth2) {
    return auth;
  }
  const restOAuth2 = { ...auth.oauth2 };
  delete restOAuth2.selectedTokenId;
  return {
    ...auth,
    oauth2: restOAuth2,
  } as T;
}

export interface TokenRefreshCallback {
  (tokens: { token: string; refreshToken: string; expiresAt?: string; previousRefreshToken?: string }): void;
}

export interface AuthEvictedCallback {
  (reason: string, failedToken?: string, failedRefreshToken?: string): void;
}

export interface CloudTokenProvider {
  (baseApiUrl: string): { apiUrl?: string | null; token?: string | null; refreshToken?: string | null } | null;
}

export interface OnlineVerifiedCallback {
  (verifiedAtMs: number): void;
}

export interface NetworkErrorCallback {
  (error: unknown): void;
}

function registerTokenRefreshListener(
  client: CloudClientState,
  cb: TokenRefreshCallback | null,
): () => void {
  if (!cb) return () => {};
  client.tokenRefreshListeners.add(cb);
  return () => {
    client.tokenRefreshListeners.delete(cb);
  };
}

function registerAuthEvictedListener(
  client: CloudClientState,
  cb: AuthEvictedCallback | null,
): () => void {
  if (!cb) return () => {};
  client.authEvictedListeners.add(cb);
  return () => {
    client.authEvictedListeners.delete(cb);
  };
}

function registerOnlineVerifiedListener(
  client: CloudClientState,
  cb: OnlineVerifiedCallback | null,
): () => void {
  if (!cb) return () => {};
  client.onlineVerifiedListeners.add(cb);
  return () => {
    client.onlineVerifiedListeners.delete(cb);
  };
}

function registerNetworkErrorListener(
  client: CloudClientState,
  cb: NetworkErrorCallback | null,
): () => void {
  if (!cb) return () => {};
  client.networkErrorListeners.add(cb);
  return () => {
    client.networkErrorListeners.delete(cb);
  };
}

export function registerTokenRefreshCallback(cb: TokenRefreshCallback | null): () => void {
  return registerTokenRefreshListener(defaultCloudClientState, cb);
}

export function registerAuthEvictedCallback(cb: AuthEvictedCallback | null): () => void {
  return registerAuthEvictedListener(defaultCloudClientState, cb);
}

export function registerOnlineVerifiedCallback(cb: OnlineVerifiedCallback | null): () => void {
  return registerOnlineVerifiedListener(defaultCloudClientState, cb);
}

export function registerNetworkErrorCallback(cb: NetworkErrorCallback | null): () => void {
  return registerNetworkErrorListener(defaultCloudClientState, cb);
}

function notifyTokenRefreshed(tokens: {
  token: string;
  refreshToken: string;
  expiresAt?: string;
  previousRefreshToken?: string;
}, client = defaultCloudClientState) {
  for (const listener of client.tokenRefreshListeners) {
    try {
      listener(tokens);
    } catch {
      // Ignore listener error to protect notification cycle
    }
  }
}

function notifyAuthEvicted(
  reason: string,
  failedToken?: string,
  client = defaultCloudClientState,
  failedRefreshToken?: string,
) {
  for (const listener of client.authEvictedListeners) {
    try {
      listener(reason, failedToken, failedRefreshToken);
    } catch {
      // Ignore listener error to protect notification cycle
    }
  }
}

function notifyOnlineVerified(client = defaultCloudClientState, verifiedAtMs = Date.now()) {
  for (const listener of client.onlineVerifiedListeners) {
    try {
      listener(verifiedAtMs);
    } catch {
      // Ignore listener error to protect notification cycle
    }
  }
}

function notifyNetworkError(error: unknown, client = defaultCloudClientState) {
  for (const listener of client.networkErrorListeners) {
    try {
      listener(error);
    } catch {
      // Ignore listener error to protect notification cycle
    }
  }
}

/**
 * Normalizes a cloud API URL.
 * Preserves explicitly provided http:// or https:// schemes.
 * For scheme-less inputs, loopback hosts default to http:// while remote hosts default to https://.
 */
export function normalizeCloudApiUrl(rawUrl?: string): string {
  const trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return 'http://localhost:8080';

  const hasExplicitScheme = /^https?:\/\//i.test(trimmed);
  const candidate = hasExplicitScheme ? trimmed : `http://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    const hostname = parsed.hostname.toLowerCase();
    const isLoopback =
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '[::1]' ||
      hostname === '::1';

    if (!hasExplicitScheme) {
      parsed.protocol = isLoopback ? 'http:' : 'https:';
    }

    const pathname = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.protocol}//${parsed.host}${pathname}`;
  } catch {
    return trimmed;
  }
}

export interface ApiFetchOptions extends RequestInit {
  apiUrl: string;
  token?: string | null;
  refreshToken?: string | null;
  tokenExpiresAt?: string;
}

export const ACCESS_TOKEN_REFRESH_BUFFER_MS = 2 * 60 * 1000;
export const SESSION_EXPIRED_MESSAGE =
  'Your cloud session expired without renewal. Please sign in again.';
const AUTH_EVICTED_MESSAGE = 'Your session has expired or been revoked. Please sign in again.';

function decodeBase64Url(segment: string): string | null {
  if (!segment) return null;
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) return null;
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let buffer = 0;
  let bits = 0;
  const bytes: number[] = [];
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (ch === '=') break;
    const value = alphabet.indexOf(ch);
    if (value === -1) return null;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  let percentEncoded = '';
  for (let i = 0; i < bytes.length; i++) {
    percentEncoded += '%' + bytes[i].toString(16).padStart(2, '0');
  }
  try {
    return decodeURIComponent(percentEncoded);
  } catch {
    return null;
  }
}

/**
 * Extracts the Unix expiration timestamp in milliseconds from a compact JWT.
 * Returns null for missing, malformed, or non-JWT opaque tokens.
 */
export function getJwtExpirationMs(token?: string | null): number | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const payloadText = decodeBase64Url(parts[1]);
  if (!payloadText) return null;
  try {
    const payload = JSON.parse(payloadText) as { exp?: unknown };
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) return null;
    return payload.exp * 1000;
  } catch {
    return null;
  }
}

/**
 * Checks whether a JWT is expired (or within bufferMs of expiring).
 * Non-JWT/opaque tokens return false so local checks never falsely evict them.
 */
export function isJwtExpired(
  token?: string | null,
  bufferMs = 0,
  nowMs = Date.now(),
): boolean {
  const expiresAtMs = getJwtExpirationMs(token);
  if (expiresAtMs === null) return false;
  return nowMs + Math.max(0, bufferMs) >= expiresAtMs;
}

function shouldProactivelyRefreshAccessToken(
  token: string | undefined,
  rawToken: string | undefined,
  tokenExpiresAt?: string,
  nowMs = Date.now(),
): boolean {
  const jwtExpMs = getJwtExpirationMs(token);
  if (jwtExpMs !== null) {
    return nowMs + ACCESS_TOKEN_REFRESH_BUFFER_MS >= jwtExpMs;
  }
  if (token && token === rawToken && tokenExpiresAt) {
    const parsed = Date.parse(tokenExpiresAt);
    if (Number.isFinite(parsed)) {
      return nowMs + ACCESS_TOKEN_REFRESH_BUFFER_MS >= parsed;
    }
  }
  return false;
}

function createSyntheticUnauthorizedResponse(message: string): Response {
  return new Response(JSON.stringify({ success: false, error: message }), {
    status: 401,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Provider-controlled authorization; send retains the runtime transport and redirect policy. */
export type CloudRequestAuthorizer = (
  request: { endpoint: string; apiUrl: string; token?: string; refreshToken?: string; init: RequestInit },
  send: (init: RequestInit) => Promise<Response>,
) => Promise<Response>;

const IDENTITY_REQUEST_LIMIT = 4 * 1024 * 1024;
const GZIP_REQUEST_LIMIT = 3_000_000;
const REPORT_GZIP_REQUEST_LIMIT = 2 * 1024 * 1024;
const GZIP_DECODED_REQUEST_LIMIT = 16 * 1024 * 1024;
const GZIP_DECODED_RESPONSE_LIMIT = 16 * 1024 * 1024;
const GZIP_THRESHOLD = 64 * 1024;

function supportsGzipRequest(endpoint: string): boolean {
  const path = endpoint.split('?', 1)[0];
  return (
    path === '/api/v1/sync/push' ||
    path === '/api/v1/sync/import-batch' ||
    path === '/api/v1/collections/import-duplicate' ||
    path === '/api/v1/reports' ||
    /^\/api\/v1\/collections\/[^/]+\/replace$/.test(path)
  );
}

async function gzipRequestBody(body: string, signal?: AbortSignal, maxCompressedBytes = GZIP_REQUEST_LIMIT): Promise<ArrayBuffer | null> {
  if (signal?.aborted) {
    throw new Error('The request was aborted before compression completed.');
  }
  const source = new Blob([body]).stream();
  const reader = source.pipeThrough(new CompressionStream('gzip')).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  const cancelCompression = () => {
    void reader.cancel();
  };
  signal?.addEventListener('abort', cancelCompression, { once: true });

  try {
    while (true) {
      if (signal?.aborted) {
        throw new Error('The request was aborted before compression completed.');
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      if (total + value.byteLength > maxCompressedBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    signal?.removeEventListener('abort', cancelCompression);
    reader.releaseLock();
  }

  const compressed = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    compressed.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Response(compressed).arrayBuffer();
}

async function prepareRequestBody(
  endpoint: string,
  body: BodyInit | null | undefined,
  signal?: AbortSignal,
  disableGzip = false,
): Promise<{ body: BodyInit | null | undefined; gzip: boolean }> {
  if (typeof body !== 'string') return { body, gzip: false };
  const path = endpoint.split('?', 1)[0];
  const isReportUpload = path === '/api/v1/reports';
  const decodedLimit = isReportUpload ? IDENTITY_REQUEST_LIMIT : GZIP_DECODED_REQUEST_LIMIT;
  const gzipLimit = isReportUpload ? REPORT_GZIP_REQUEST_LIMIT : GZIP_REQUEST_LIMIT;
  const decodedSize = new TextEncoder().encode(body).byteLength;
  if (decodedSize > decodedLimit) {
    throw new Error(
      isReportUpload
        ? 'Report exceeds the 4 MiB Cloud Sync limit. Use Export file instead.'
        : 'This request exceeds the 16 MiB decoded transfer limit.'
    );
  }
  if (decodedSize < GZIP_THRESHOLD || disableGzip || !supportsGzipRequest(endpoint)) {
    if (decodedSize > IDENTITY_REQUEST_LIMIT) {
      throw new Error('This request exceeds the 4 MiB limit. Reduce its size or import fewer collections.');
    }
    return { body, gzip: false };
  }
  if (typeof CompressionStream === 'undefined') {
    if (decodedSize <= IDENTITY_REQUEST_LIMIT) return { body, gzip: false };
    throw new Error('This request is too large for this client because gzip compression is unavailable.');
  }
  const compressed = await gzipRequestBody(body, signal, gzipLimit);
  if (compressed === null) {
    if (decodedSize <= IDENTITY_REQUEST_LIMIT && !isReportUpload) return { body, gzip: false };
    throw new Error(
      isReportUpload
        ? 'Report exceeds the 2 MiB compressed Cloud Sync limit. Use Export file instead.'
        : 'This request exceeds the 3 MB gzip transfer limit.'
    );
  }
  if (compressed.byteLength >= decodedSize && decodedSize <= IDENTITY_REQUEST_LIMIT) {
    return { body, gzip: false };
  }
  return { body: compressed, gzip: true };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function unwrapCloudData<T>(json: unknown): T {
  if (isRecord(json) && 'data' in json && json.data !== undefined) {
    return json.data as T;
  }
  return json as T;
}

const unwrapData = unwrapCloudData;

export function extractCloudError(json: unknown, fallback: string, status?: number): string {
  if (isRecord(json)) {
    if (typeof json.error === 'string') return json.error;
    if (isRecord(json.error) && typeof json.error.message === 'string' && json.error.message) {
      return json.error.message;
    }
    if (typeof json.message === 'string' && json.message) return json.message;
  }
  if (status) return `${fallback} (HTTP ${status})`;
  return fallback;
}

const extractError = extractCloudError;

function extractErrorCode(json: unknown): string | undefined {
  if (isRecord(json) && typeof json.code === 'string') {
    return json.code;
  }
  return undefined;
}

function extractErrorData(json: unknown): unknown {
  return isRecord(json) ? json.data : undefined;
}

export class CloudApiError extends Error {
  readonly code?: string;
  readonly status: number;
  readonly data?: unknown;

  constructor(message: string, status: number, code?: string, data?: unknown) {
    super(message);
    this.name = 'CloudApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

async function safeJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

class CloudResponseTooLargeError extends Error {
  constructor() {
    super('The cloud response exceeds the 16 MiB decoded transfer limit.');
    this.name = 'CloudResponseTooLargeError';
  }
}

async function readSuccessfulJson(res: Response): Promise<unknown> {
  if (!res.body) {
    throw new Error('Cloud response contains invalid JSON.');
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      if (total + value.byteLength > GZIP_DECODED_RESPONSE_LIMIT) {
        await reader.cancel();
        throw new CloudResponseTooLargeError();
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error('Cloud response contains invalid JSON.');
  }
}

function resolveActiveSessionTokens(
  base: string,
  token: string | undefined,
  refreshToken: string | undefined,
  client: CloudClientState,
): { token: string | undefined; refreshToken: string | undefined } {
  let currentToken = token;
  let currentRefresh = refreshToken;
  const visited = new Set<string>();
  while (true) {
    const byAccess = currentToken ? client.supersededTokens.get(`${base}:::${currentToken}`) : undefined;
    const byRefresh = currentRefresh ? client.supersededTokens.get(`${base}:::${currentRefresh}`) : undefined;
    const next = byRefresh || byAccess;
    if (!next) break;
    const stepKey = `${next.token}:::${next.refreshToken}`;
    if (visited.has(stepKey)) break;
    visited.add(stepKey);
    currentToken = next.token;
    currentRefresh = next.refreshToken;
  }
  return { token: currentToken, refreshToken: currentRefresh };
}

function recordSupersededTokens(
  base: string,
  oldToken: string | undefined,
  oldRefreshToken: string,
  nextToken: string,
  nextRefreshToken: string,
  client: CloudClientState,
) {
  const target: TokenSupersedeTarget = { token: nextToken, refreshToken: nextRefreshToken };
  if (client.supersededTokens.size > 100) {
    const firstKey = client.supersededTokens.keys().next().value;
    if (firstKey) client.supersededTokens.delete(firstKey);
  }
  if (oldToken) {
    client.supersededTokens.set(`${base}:::${oldToken}`, target);
  }
  if (oldRefreshToken) {
    client.supersededTokens.set(`${base}:::${oldRefreshToken}`, target);
  }
}

function resolveProviderSessionTokens(
  base: string,
  token: string | null | undefined,
  refreshToken: string | null | undefined,
  client: CloudClientState,
): { token: string | undefined; refreshToken: string | undefined } {
  const live = client.tokenProvider?.(base);
  const liveBase = live?.apiUrl ? normalizeCloudApiUrl(live.apiUrl) : base;
  if (live && liveBase === base && live.token) {
    return resolveActiveSessionTokens(
      base,
      live.token,
      (live.refreshToken || refreshToken) ?? undefined,
      client,
    );
  }
  return resolveActiveSessionTokens(base, token ?? undefined, refreshToken ?? undefined, client);
}

/**
 * Robust fetch wrapper that automatically handles Bearer authorization and
 * silent token refresh upon encountering 401 Unauthorized / TOKEN_EXPIRED.
 */
export async function fetchWithAuth(
  endpoint: string,
  options: ApiFetchOptions,
  client = defaultCloudClientState,
): Promise<Response> {
  if (!client.enabled) throw new Error('Cloud access is disabled for this product.');
  const generation = client.sessionGeneration;
  const ensureCurrentSession = () => {
    if (generation !== client.sessionGeneration) throw new Error('Session changed. Please try again.');
  };
  const { apiUrl, token: rawToken, refreshToken: rawRefreshToken, tokenExpiresAt, ...fetchInit } = options;
  const requestBody = typeof fetchInit.body === 'string'
    ? await prepareRequestBody(
        endpoint,
        fetchInit.body,
        fetchInit.signal as AbortSignal | undefined,
        client.disableGzip,
      )
    : { body: fetchInit.body, gzip: false };
  ensureCurrentSession();
  const base = normalizeCloudApiUrl(apiUrl);
  let { token, refreshToken } = resolveProviderSessionTokens(base, rawToken, rawRefreshToken, client);
  const url = `${base}${endpoint.startsWith('/') ? endpoint : '/' + endpoint}`;

  const headers = new Headers(fetchInit.headers || {});
  headers.set('Content-Type', 'application/json');
  headers.delete('Content-Encoding');
  if (requestBody.gzip) headers.set('Content-Encoding', 'gzip');
  if (client.authorizeRequest) {
    const init = { ...fetchInit, body: requestBody.body, headers };
    let response: Response;
    try {
      response = await client.authorizeRequest(
        { endpoint, apiUrl: base, token, refreshToken, init },
        (authorizedInit) => {
          ensureCurrentSession();
          return cloudFetch(url, authorizedInit, client);
        },
      );
    } catch (error) {
      ensureCurrentSession();
      notifyNetworkError(error, client);
      throw error;
    }
    ensureCurrentSession();
    // The provider has already had the opportunity to retry or refresh. A
    // final 401 invalidates only the bearer session associated with this call.
    if (response.status === 401 && (token || client.providerSessionActive)) {
      notifyAuthEvicted(AUTH_EVICTED_MESSAGE, token, client, refreshToken);
      ensureCurrentSession();
    } else if (response.ok) {
      notifyOnlineVerified(client);
    }
    return response;
  }

  if (refreshToken && client.passwordRefresh && shouldProactivelyRefreshAccessToken(token, rawToken ?? undefined, tokenExpiresAt)) {
    if (isJwtExpired(refreshToken)) {
      ensureCurrentSession();
      notifyAuthEvicted(SESSION_EXPIRED_MESSAGE, token, client, refreshToken);
      return createSyntheticUnauthorizedResponse(SESSION_EXPIRED_MESSAGE);
    }
    const refreshResult = await handleSilentRefresh(base, refreshToken, client, token);
    ensureCurrentSession();
    if (refreshResult.token) {
      const resolved = resolveActiveSessionTokens(base, refreshResult.token, refreshToken, client);
      token = resolved.token || refreshResult.token;
      refreshToken = resolved.refreshToken || refreshToken;
    } else if (isJwtExpired(refreshToken)) {
      ensureCurrentSession();
      notifyAuthEvicted(SESSION_EXPIRED_MESSAGE, token, client, refreshToken);
      return createSyntheticUnauthorizedResponse(SESSION_EXPIRED_MESSAGE);
    } else if (refreshResult.evicted) {
      ensureCurrentSession();
      notifyAuthEvicted(AUTH_EVICTED_MESSAGE, token, client, refreshToken);
      return createSyntheticUnauthorizedResponse(AUTH_EVICTED_MESSAGE);
    } else if (refreshResult.networkError) {
      notifyNetworkError(refreshResult.networkError, client);
      if (isJwtExpired(token, 0)) {
        throw refreshResult.networkError;
      }
    }
  }

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const requestInit = { ...fetchInit, body: requestBody.body, headers };
  let response: Response;
  try {
    response = await cloudFetch(url, requestInit, client);
  } catch (error) {
    ensureCurrentSession();
    if (refreshToken && client.passwordRefresh && isJwtExpired(refreshToken)) {
      notifyAuthEvicted(SESSION_EXPIRED_MESSAGE, token, client, refreshToken);
      ensureCurrentSession();
    } else {
      notifyNetworkError(error, client);
    }
    throw error;
  }
  ensureCurrentSession();

  if (response.status === 401 && client.tokenProvider) {
    const afterAttemptAuth = resolveProviderSessionTokens(base, token, refreshToken, client);
    if (afterAttemptAuth.token && afterAttemptAuth.token !== token) {
      token = afterAttemptAuth.token;
      refreshToken = afterAttemptAuth.refreshToken || refreshToken;
      headers.set('Authorization', `Bearer ${token}`);
      try {
        response = await cloudFetch(url, requestInit, client);
      } catch (error) {
        ensureCurrentSession();
        if (refreshToken && client.passwordRefresh && isJwtExpired(refreshToken)) {
          notifyAuthEvicted(SESSION_EXPIRED_MESSAGE, token, client, refreshToken);
          ensureCurrentSession();
        } else {
          notifyNetworkError(error, client);
        }
        throw error;
      }
      ensureCurrentSession();
    }
  }

  // If 401 Unauthorized, attempt background refresh if refreshToken is available
  if (response.status === 401 && refreshToken && client.passwordRefresh) {
    if (isJwtExpired(refreshToken)) {
      try {
        if (response.body && !response.bodyUsed) {
          await response.body.cancel();
        }
      } catch {
        // ignore stream cancel error
      }
      ensureCurrentSession();
      notifyAuthEvicted(SESSION_EXPIRED_MESSAGE, token, client, refreshToken);
      return createSyntheticUnauthorizedResponse(SESSION_EXPIRED_MESSAGE);
    }
    try {
      const result = await handleSilentRefresh(base, refreshToken, client, token);
      ensureCurrentSession();
      if (result.token) {
        try {
          if (response.body && !response.bodyUsed) {
            await response.body.cancel();
          }
        } catch {
          // ignore stream cancel error
        }
        headers.set('Authorization', `Bearer ${result.token}`);
        // Retry the original request
        try {
          response = await cloudFetch(url, requestInit, client);
        } catch (error) {
          ensureCurrentSession();
          if (isJwtExpired(refreshToken)) {
            notifyAuthEvicted(SESSION_EXPIRED_MESSAGE, result.token, client, refreshToken);
            ensureCurrentSession();
          } else {
            notifyNetworkError(error, client);
          }
          throw error;
        }
        ensureCurrentSession();
        if (response.status === 401) notifyAuthEvicted(AUTH_EVICTED_MESSAGE, result.token, client, refreshToken);
        else if (response.ok) notifyOnlineVerified(client);
      } else if (isJwtExpired(refreshToken)) {
        notifyAuthEvicted(SESSION_EXPIRED_MESSAGE, token, client, refreshToken);
      } else if (result.evicted) {
        notifyAuthEvicted(AUTH_EVICTED_MESSAGE, token, client, refreshToken);
      } else if (result.networkError) {
        notifyNetworkError(result.networkError, client);
      }
    } catch (error) {
      if (isJwtExpired(refreshToken)) {
        notifyAuthEvicted(SESSION_EXPIRED_MESSAGE, token, client, refreshToken);
      } else {
        notifyNetworkError(error, client);
      }
      // Network or transient error during refresh attempt while refresh token is still valid - do not evict session
    }
  } else if (response.status === 401) {
    notifyAuthEvicted(AUTH_EVICTED_MESSAGE, token, client, refreshToken);
  } else if (response.ok && token) {
    notifyOnlineVerified(client);
  }

  ensureCurrentSession();
  return response;
}

interface SilentRefreshResult {
  token: string | null;
  evicted: boolean;
  networkError?: unknown;
}

export interface PasswordRefreshResult {
  token: string | null;
  refreshToken: string | null;
  expiresAt?: string;
  evicted: boolean;
}

/** Shared wire protocol; session ownership and refresh deduplication stay with each client. */
export async function requestPasswordRefresh(
  apiUrl: string,
  refreshToken: string,
  send: (url: string, init: RequestInit) => Promise<Response>,
  readJson: (response: Response) => Promise<unknown>,
  signal?: AbortSignal,
): Promise<PasswordRefreshResult> {
  const res = await send(`${apiUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: refreshToken }),
    signal,
  });
  if (!res.ok) {
    try {
      if (res.body && !res.bodyUsed) await res.body.cancel();
    } catch {
      // Ignore stream cancellation failures.
    }
    return { token: null, refreshToken: null, evicted: res.status === 401 || res.status === 403 };
  }
  const data = unwrapData<{ token?: string; refresh_token?: string; expires_at?: string }>(await readJson(res));
  if (!data?.token || !data.refresh_token) return { token: null, refreshToken: null, evicted: false };
  return { token: data.token, refreshToken: data.refresh_token, expiresAt: data.expires_at, evicted: false };
}

async function handleSilentRefresh(
  apiUrl: string,
  refreshTokenStr: string,
  client = defaultCloudClientState,
  expiredToken?: string,
): Promise<SilentRefreshResult> {
  const base = normalizeCloudApiUrl(apiUrl);
  const generation = client.sessionGeneration;
  const key = `${base}:::${refreshTokenStr}`;
  const pending = client.refreshRequests.get(key);
  if (pending) return pending;

  const refreshPromise = (async (): Promise<SilentRefreshResult> => {
    try {
      const refreshSignal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(15000)
        : (typeof AbortController !== 'undefined' ? new AbortController().signal : undefined);
      const result = await requestPasswordRefresh(
        base, refreshTokenStr, (url, init) => cloudFetch(url, init, client), safeJson, refreshSignal,
      );
      if (generation !== client.sessionGeneration) return { token: null, evicted: false };
      if (result.token && result.refreshToken) {
        recordSupersededTokens(base, expiredToken, refreshTokenStr, result.token, result.refreshToken, client);
        notifyTokenRefreshed({
          token: result.token,
          refreshToken: result.refreshToken,
          expiresAt: result.expiresAt,
          previousRefreshToken: refreshTokenStr,
        }, client);
        notifyOnlineVerified(client);
        return { token: result.token, evicted: false };
      }
      return { token: null, evicted: result.evicted };
    } catch (error) {
      return { token: null, evicted: false, networkError: error };
    } finally {
      if (generation === client.sessionGeneration) client.refreshRequests.delete(key);
    }
  })();

  client.refreshRequests.set(key, refreshPromise);
  return refreshPromise;
}

// ----------------- Auth Endpoints -----------------

export async function loginUser(apiUrl: string, email: string, password: string, signal?: AbortSignal, client = defaultCloudClientState) {
  const base = normalizeCloudApiUrl(apiUrl);
  const res = await cloudFetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
    signal,
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractError(json, 'Login failed', res.status));
  }
  notifyOnlineVerified(client);
  return unwrapData<{
    user: CloudUser;
    token: string;
    refresh_token: string;
    expires_at: string;
  }>(json);
}

export async function getCurrentUser(
  apiUrl: string,
  token: string | undefined,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth('/api/v1/auth/me', { apiUrl, token, refreshToken, signal }, client);
  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractError(json, 'Failed to fetch current user', res.status));
  }
  return unwrapData<CloudUser>(json);
}

export async function fetchFeaturePolicy(
  apiUrl: string,
  token: string | undefined,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<FeaturePolicy> {
  const res = await fetchWithAuth('/api/v1/feature-policy', {
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);
  const json = await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(extractError(json, 'Failed to fetch feature policy', res.status), res.status, extractErrorCode(json));
  }
  const policy = unwrapData<unknown>(json);
  if (
    !policy ||
    typeof policy !== 'object' ||
    !('revision' in policy) ||
    !('flags' in policy) ||
    typeof (policy as { revision: unknown }).revision !== 'number' ||
    !(policy as { flags: unknown }).flags ||
    typeof (policy as { flags: unknown }).flags !== 'object'
  ) {
    throw new Error('Cloud server returned an invalid feature policy.');
  }
  const flags = (policy as { flags: Record<string, unknown> }).flags;
  if (
    typeof flags['collection.move'] !== 'boolean' ||
    typeof flags['collection.delete'] !== 'boolean' ||
    typeof flags['collection.export'] !== 'boolean'
  ) {
    throw new Error('Cloud server returned an invalid feature policy.');
  }
  const sessionPolicy = (policy as { session_policy?: unknown }).session_policy;
  if (sessionPolicy !== undefined) {
    if (!isRecord(sessionPolicy) ||
      typeof sessionPolicy.offline_grace_minutes !== 'number' ||
      !Number.isInteger(sessionPolicy.offline_grace_minutes) ||
      sessionPolicy.offline_grace_minutes < 0 ||
      typeof sessionPolicy.offline_hard_wipe_hours !== 'number' ||
      !Number.isInteger(sessionPolicy.offline_hard_wipe_hours) ||
      sessionPolicy.offline_hard_wipe_hours < 0 ||
      typeof sessionPolicy.require_online_on_startup !== 'boolean' ||
      (sessionPolicy.refresh_expiration_days !== undefined &&
        (typeof sessionPolicy.refresh_expiration_days !== 'number' ||
          !Number.isInteger(sessionPolicy.refresh_expiration_days) ||
          sessionPolicy.refresh_expiration_days < 1))
    ) {
      throw new Error('Cloud server returned an invalid feature policy.');
    }
  }
  const capabilities = (policy as { capabilities?: unknown }).capabilities;
  if (capabilities !== undefined) {
    if (!isRecord(capabilities)) {
      throw new Error('Cloud server returned an invalid feature policy.');
    }
    for (const value of Object.values(capabilities)) {
      if (typeof value !== 'boolean') {
        throw new Error('Cloud server returned an invalid feature policy.');
      }
    }
  }
  return policy as FeaturePolicy;
}

export async function changeUserPassword(
  apiUrl: string,
  currentPassword: string,
  newPassword: string,
  token?: string,
  refreshToken?: string,
  client = defaultCloudClientState,
): Promise<{
  user: CloudUser;
  token: string;
  refresh_token: string;
  expires_at: string;
}> {
  const res = await fetchWithAuth('/api/v1/auth/password', {
    method: 'PUT',
    apiUrl,
    token,
    refreshToken,
    body: JSON.stringify({
      current_password: currentPassword,
      new_password: newPassword,
    }),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractError(json, 'Failed to update password', res.status));
  }
  return unwrapData<{
    user: CloudUser;
    token: string;
    refresh_token: string;
    expires_at: string;
  }>(json);
}

export async function updateUserProfile(
  apiUrl: string,
  name: string,
  token?: string,
  refreshToken?: string,
  avatarUrl?: string,
  client = defaultCloudClientState,
): Promise<CloudUser> {
  const res = await fetchWithAuth('/api/v1/auth/profile', {
    method: 'PUT',
    apiUrl,
    token,
    refreshToken,
    body: JSON.stringify({
      name,
      avatar_url: avatarUrl,
    }),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractError(json, 'Failed to update profile', res.status));
  }
  return unwrapData<CloudUser>(json);
}

// ----------------- Workspaces & Teams -----------------

export async function fetchUserWorkspaces(
  apiUrl: string,
  token: string | undefined,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth('/api/v1/workspaces', { apiUrl, token, refreshToken, signal }, client);
  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractError(json, 'Failed to fetch workspaces', res.status));
  }
  const data = unwrapData<unknown>(json);
  return (Array.isArray(data) ? data : []) as CloudWorkspace[];
}

export async function createCloudWorkspace(
  apiUrl: string,
  token: string | undefined,
  workspace: { name: string; description?: string },
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth('/api/v1/workspaces', {
    method: 'POST',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(workspace),
  }, client);
  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractError(json, 'Failed to create workspace', res.status));
  }
  return unwrapData<CloudWorkspace>(json);
}

export async function updateCloudWorkspace(
  apiUrl: string,
  token: string | undefined,
  workspaceId: string,
  workspace: { name: string; description?: string },
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth(`/api/v1/workspaces/${workspaceId}`, {
    method: 'PUT',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(workspace),
  }, client);
  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractError(json, 'Failed to update workspace', res.status));
  }
  return unwrapData<CloudWorkspace>(json);
}

export async function deleteCloudWorkspace(
  apiUrl: string,
  token: string | undefined,
  workspaceId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth(`/api/v1/workspaces/${workspaceId}`, {
    method: 'DELETE',
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);
  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractError(json, 'Failed to delete workspace', res.status));
  }
  return true;
}

export async function fetchUserTeams(
  apiUrl: string,
  token: string | undefined,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth('/api/v1/teams?scope=workspace', { apiUrl, token, refreshToken, signal }, client);
  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractError(json, 'Failed to fetch teams', res.status));
  }
  const data = unwrapData<unknown>(json);
  return (Array.isArray(data) ? data : []) as CloudTeam[];
}

export async function fetchTeamProjects(
  apiUrl: string,
  teamId: string,
  token: string | undefined,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth(`/api/v1/teams/${teamId}/projects?scope=workspace`, { apiUrl, token, refreshToken, signal }, client);
  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractError(json, 'Failed to fetch team projects', res.status));
  }
  const data = unwrapData<unknown>(json);
  return (Array.isArray(data) ? data : []) as CloudProject[];
}

// ----------------- Batch Import -----------------

export async function batchImportToScope(
  apiUrl: string,
  token: string | undefined,
  scope: ActiveScope | { id: string; type: 'workspace' | 'project' } | string,
  collections: Collection[],
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
  options?: { includeExamples?: boolean },
) {
  if (collections.some((collection) => collection._needsMoveReconciliation)) {
    throw new Error('Refresh collections to confirm the previous move before uploading changes.');
  }
  if (collections.length > 100) throw new Error('Select at most 100 collections per import.');
  let itemCount = 0;
  const checkItems = (items: Collection['items'] | undefined, depth: number): void => {
    if (!items?.length) return;
    itemCount += items.length;
    if (depth > 32 || itemCount > 5000) throw new Error('Imports support up to 5,000 items and 32 folder levels. Split or flatten this import.');
    for (const item of items) checkItems(item.items, depth + 1);
  };
  for (const collection of collections) checkItems(collection.items, 1);
  const includeExamples = options?.includeExamples !== false;
  const formattedCollections = collections.map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description || '',
    variables: sanitizeCollectionVariablesForUpstream(c.variables),
    auth: sanitizeAuthConfigForUpstream(c.auth && c.auth.type !== 'inherit' ? c.auth : ({ type: 'none' } as AuthConfig)),
    items: (c.items || []).map((item) => formatImportItem(item, includeExamples)),
  }));

  const payload: {
    collections: Array<{
      id: string;
      name: string;
      description: string;
      variables: ReturnType<typeof sanitizeCollectionVariablesForUpstream>;
      auth: AuthConfig | undefined;
      items: CloudBatchImportItemPayload[];
    }>;
    workspace_id?: string;
    project_id?: string;
  } = {
    collections: formattedCollections,
  };

  if (typeof scope === 'string') {
    payload.workspace_id = scope;
  } else if (scope.type === 'workspace') {
    payload.workspace_id = scope.id;
  } else {
    payload.project_id = scope.id;
  }

  const res = await fetchWithAuth('/api/v1/sync/import-batch', {
    method: 'POST',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(payload),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(
      extractError(json, 'Batch import failed', res.status),
      res.status,
      extractErrorCode(json),
      extractErrorData(json),
    );
  }
  return unwrapData<CloudBatchImportResult>(json);
}

export async function moveScopeCollection(
  apiUrl: string,
  token: string | undefined,
  collectionId: string,
  targetScope: ActiveScope,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const payload: { target_workspace_id?: string; target_project_id?: string } = {};
  if (targetScope.type === 'workspace') {
    payload.target_workspace_id = targetScope.id;
  } else {
    payload.target_project_id = targetScope.id;
  }

  const res = await fetchWithAuth(`/api/v1/collections/${collectionId}/move`, {
    method: 'POST',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(payload),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(extractError(json, 'Failed to move collection', res.status), res.status, extractErrorCode(json));
  }
  return unwrapData<Record<string, unknown>>(json);
}

export interface ReorderItemPayload {
  id: string;
  parent_id: string | null;
  sort_order: number;
}

export interface DuplicateCollectionReceipt {
  operation_id: string;
  status: 'committed' | 'committed_deleted' | 'expired_committed';
  collection_id: string;
  workspace_id?: string | null;
  project_id?: string | null;
  name: string;
  min_role: ProjectRole;
  version: number;
  updated_at: string;
  item_count: number;
}

export interface DuplicateItemReceipt {
  operation_id: string;
  status: 'committed' | 'committed_deleted' | 'expired_committed';
  root_item_id: string;
  target_collection_id: string;
  target_parent_id?: string | null;
  target_collection_version: number;
  name: string;
  item_count: number;
}

export interface ImportDuplicateCollectionBody {
  name: string;
  description?: string;
  variables?: EnvironmentVariable[];
  auth?: AuthConfig;
  items: DuplicateCollectionWireItem[];
}

export interface DuplicateEnvironmentReceipt {
  operation_id: string;
  status: 'committed' | 'committed_deleted' | 'expired_committed';
  environment_id: string;
  workspace_id?: string | null;
  project_id?: string | null;
  name: string;
  min_role: ProjectRole;
  version: number;
  updated_at: string;
  variable_count: number;
}

export interface ImportDuplicateEnvironmentBody {
  name: string;
  variables: EnvironmentVariable[];
}

export async function duplicateScopeCollection(
  apiUrl: string,
  token: string | undefined,
  collectionId: string,
  targetScope: ActiveScope,
  operationId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<DuplicateCollectionReceipt> {
  const payload: Record<string, string> = { operation_id: operationId };
  if (targetScope.type === 'workspace') {
    payload.target_workspace_id = targetScope.id;
  } else {
    payload.target_project_id = targetScope.id;
  }

  const res = await fetchWithAuth(`/api/v1/collections/${collectionId}/duplicate`, {
    method: 'POST',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(payload),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(extractError(json, 'Failed to duplicate collection', res.status), res.status, extractErrorCode(json));
  }
  return unwrapData<DuplicateCollectionReceipt>(json);
}

export async function importDuplicateCollection(
  apiUrl: string,
  token: string | undefined,
  targetScope: ActiveScope,
  collection: ImportDuplicateCollectionBody,
  operationId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<DuplicateCollectionReceipt> {
  const payload: Record<string, unknown> = {
    operation_id: operationId,
    collection,
  };
  if (targetScope.type === 'workspace') {
    payload.target_workspace_id = targetScope.id;
  } else {
    payload.target_project_id = targetScope.id;
  }

  const res = await fetchWithAuth('/api/v1/collections/import-duplicate', {
    method: 'POST',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(payload),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(extractError(json, 'Failed to upload duplicated collection', res.status), res.status, extractErrorCode(json));
  }
  return unwrapData<DuplicateCollectionReceipt>(json);
}

export async function duplicateScopeItem(
  apiUrl: string,
  token: string | undefined,
  itemId: string,
  sourceCollectionId: string,
  targetCollectionId: string,
  targetParentId: string | null,
  operationId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<DuplicateItemReceipt> {
  const res = await fetchWithAuth(`/api/v1/items/${itemId}/duplicate`, {
    method: 'POST',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify({
      operation_id: operationId,
      source_collection_id: sourceCollectionId,
      target_collection_id: targetCollectionId,
      target_parent_id: targetParentId,
    }),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(extractError(json, 'Failed to duplicate item', res.status), res.status, extractErrorCode(json));
  }
  return unwrapData<DuplicateItemReceipt>(json);
}

export async function moveScopeItem(
  apiUrl: string,
  token: string | undefined,
  itemId: string,
  sourceCollectionId: string,
  targetCollectionId: string,
  targetParentId: string | null,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth(`/api/v1/items/${itemId}/move`, {
    method: 'POST', apiUrl, token, refreshToken, signal,
    body: JSON.stringify({ source_collection_id: sourceCollectionId, target_collection_id: targetCollectionId, target_parent_id: targetParentId }),
  }, client);
  const json = await safeJson(res);
  if (!res.ok) throw new CloudApiError(extractError(json, 'Failed to move item', res.status), res.status, extractErrorCode(json));
  return unwrapData<{ message: string }>(json);
}

export async function reorderCollectionItems(
  apiUrl: string,
  token: string | undefined,
  collectionId: string,
  items: ReorderItemPayload[],
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth(`/api/v1/collections/${collectionId}/reorder`, {
    method: 'PUT',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify({ items }),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractError(json, 'Failed to reorder collection items', res.status));
  }
  return unwrapData<{ message?: string; [key: string]: unknown }>(json);
}

function sanitizeRequestSettingsForCloud(settings?: RequestSettings | null): Record<string, unknown> {
  if (!settings || typeof settings !== 'object') return {};
  const out: Record<string, unknown> = {};
  if (typeof settings.followRedirects === 'boolean') {
    out.followRedirects = settings.followRedirects;
  }
  if (typeof settings.timeoutMs === 'number' && Number.isFinite(settings.timeoutMs)) {
    const truncated = Math.trunc(settings.timeoutMs);
    out.timeoutMs = truncated <= 0 ? 0 : Math.min(600_000, truncated);
  }
  return out;
}

function formatImportItem(item: CollectionItem, includeExamples = true): CloudBatchImportItemPayload {
  const itemType = item.type || 'request';
  const resolvedDescription =
    itemType === 'request'
      ? (item.request?.description ?? item.description ?? '')
      : (item.description ?? '');
  const sanitizedSettings = itemType === 'request'
    ? sanitizeRequestSettingsForCloud(item.request?.settings)
    : {};
  const formatted: CloudBatchImportItemPayload = {
    id: item.id,
    type: itemType,
    name: item.name,
    description: typeof resolvedDescription === 'string' ? resolvedDescription : '',
    method: item.request?.method || 'GET',
    url: item.request?.url || '',
    params: item.request?.params || [],
    path_variables: item.request?.pathVariables || [],
    headers: item.request?.headers || [],
    auth: sanitizeAuthConfigForUpstream(itemType === 'folder' ? (item.auth || { type: 'inherit' }) : (item.request?.auth || { type: 'none' })),
    body_type: item.request?.bodyType || 'none',
    raw_type: item.request?.rawType || 'text',
    body_content: item.request?.bodyContent || '',
    graphql_query: item.request?.graphqlQuery || '',
    graphql_variables: item.request?.graphqlVariables || '',
    body_form_data: item.request?.bodyType === 'x-www-form-urlencoded'
      ? item.request?.bodyUrlEncoded || []
      : item.request?.bodyFormData || [],
    pre_request_script: item.request?.preRequestScript || '',
    post_response_script: item.request?.postResponseScript || '',
    ...(Object.keys(sanitizedSettings).length > 0 ? { settings: sanitizedSettings } : {}),
    items: (item.items || []).map((child) => formatImportItem(child, includeExamples)),
  };
  if (
    includeExamples &&
    formatted.type === 'request' &&
    Array.isArray(item.examples) &&
    item.examplesLoaded !== false
  ) {
    formatted.examples = item.examples;
  }
  return formatted;
}

export interface PatchItemExamplesPayload {
  operation_id: string;
  op: 'add' | 'rename' | 'delete';
  base_version: number;
  example?: SavedExample;
  example_id?: string;
  base_example_revision?: number;
  name?: string;
}

export async function patchScopeItemExamples(
  apiUrl: string,
  token: string | undefined,
  itemId: string,
  payload: PatchItemExamplesPayload,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<CloudCollectionItemDto> {
  const res = await fetchWithAuth(`/api/v1/items/${itemId}/examples`, {
    method: 'PATCH',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(payload),
  }, client);

  const json = res.ok ? await readSuccessfulJson(res) : await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(
      extractError(json, 'Failed to update saved examples', res.status),
      res.status,
      extractErrorCode(json),
      extractErrorData(json),
    );
  }
  return unwrapData<CloudCollectionItemDto>(json);
}

export async function fetchScopeItem(
  apiUrl: string,
  token: string | undefined,
  itemId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<CloudCollectionItemDto> {
  const res = await fetchWithAuth(`/api/v1/items/${itemId}`, {
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = res.ok ? await readSuccessfulJson(res) : await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(
      extractError(json, 'Failed to fetch item', res.status),
      res.status,
      extractErrorCode(json),
      extractErrorData(json),
    );
  }
  return unwrapData<CloudCollectionItemDto>(json);
}

export interface CollectionExamplesPageItem {
  item_id: string;
  item_version: number;
  example_count: number;
  examples_loaded: boolean;
  example_summaries?: SavedExampleSummary[];
  examples?: SavedExample[];
}

export interface CollectionExamplesPageResponse {
  collection_id: string;
  collection_version: number;
  items: CollectionExamplesPageItem[];
  next_cursor?: string;
  has_more: boolean;
}

export async function fetchScopeCollectionExamples(
  apiUrl: string,
  token: string | undefined,
  collectionId: string,
  options: { cursor?: string; limit?: number; includeBody?: boolean } = {},
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<CollectionExamplesPageResponse> {
  const query = new URLSearchParams();
  if (options.cursor) query.set('cursor', options.cursor);
  if (typeof options.limit === 'number' && options.limit > 0) query.set('limit', String(options.limit));
  query.set('include_body', options.includeBody ? 'true' : 'false');

  const res = await fetchWithAuth(`/api/v1/collections/${collectionId}/examples?${query.toString()}`, {
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = res.ok ? await readSuccessfulJson(res) : await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(
      extractError(json, 'Failed to fetch collection examples', res.status),
      res.status,
      extractErrorCode(json),
      extractErrorData(json),
    );
  }
  return unwrapData<CollectionExamplesPageResponse>(json);
}

export interface ReplaceCollectionReceipt {
  operation_id: string;
  status: 'committed';
  collection_id: string;
  version: number;
  item_count: number;
}

export async function replaceScopeCollection(
  apiUrl: string,
  token: string | undefined,
  collectionId: string,
  collection: Collection,
  baseVersion: number,
  operationId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<ReplaceCollectionReceipt> {
  const payload = {
    operation_id: operationId,
    base_version: baseVersion,
    collection: {
      name: collection.name,
      description: collection.description || '',
      variables: sanitizeCollectionVariablesForUpstream(collection.variables),
      auth: sanitizeAuthConfigForUpstream(collection.auth && collection.auth.type !== 'inherit' ? collection.auth : { type: 'none' }),
      ...(collection.minRole ? { min_role: collection.minRole } : {}),
      items: (collection.items || []).map((item) => formatImportItem(item, true)),
    },
  };

  const res = await fetchWithAuth(`/api/v1/collections/${collectionId}/replace`, {
    method: 'POST',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(payload),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(
      extractError(json, 'Failed to replace collection', res.status),
      res.status,
      extractErrorCode(json),
      extractErrorData(json),
    );
  }
  return unwrapData<ReplaceCollectionReceipt>(json);
}

// ----------------- Environment Endpoints -----------------

export async function createScopeEnvironment(
  apiUrl: string,
  token: string | undefined,
  scope: ActiveScope,
  env: { name: string; variables: Array<Partial<EnvironmentVariable> & { key: string }>; min_role?: string },
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const payload: Record<string, unknown> = {
    name: env.name,
    variables: env.variables,
    min_role: env.min_role || 'reader',
  };

  if (scope.type === 'workspace') {
    payload.workspace_id = scope.id;
  } else {
    payload.project_id = scope.id;
  }

  const res = await fetchWithAuth('/api/v1/environments', {
    method: 'POST',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(payload),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractError(json, 'Failed to create environment', res.status));
  }
  return unwrapData<CloudEnvironmentDto>(json);
}

export async function updateScopeEnvironment(
  apiUrl: string,
  token: string | undefined,
  envId: string,
  updates: { name?: string; variables?: Array<Partial<EnvironmentVariable> & { key: string }>; min_role?: string; base_version?: number },
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const payload: Record<string, unknown> = {
    name: updates.name,
    variables: updates.variables,
    min_role: updates.min_role,
  };
  if (typeof updates.base_version === 'number' && updates.base_version > 0) {
    payload.base_version = updates.base_version;
  }

  const res = await fetchWithAuth(`/api/v1/environments/${envId}`, {
    method: 'PUT',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(payload),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    const errorMsg = extractError(json, 'Failed to update environment', res.status);
    throw Object.assign(new Error(errorMsg), {
      status: res.status,
      data: extractErrorData(json),
    });
  }
  return unwrapData<CloudEnvironmentDto>(json);
}

export async function deleteScopeEnvironment(
  apiUrl: string,
  token: string | undefined,
  envId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth(`/api/v1/environments/${envId}`, {
    method: 'DELETE',
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractError(json, 'Failed to delete environment', res.status));
  }
  return unwrapData<{ message?: string }>(json);
}

export async function fetchEnvironmentById(
  apiUrl: string,
  token: string | undefined,
  envId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<CloudEnvironmentDto> {
  const res = await fetchWithAuth(`/api/v1/environments/${envId}`, {
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = res.ok ? await readSuccessfulJson(res) : await safeJson(res);
  if (!res.ok) {
    throw new Error(extractError(json, 'Failed to fetch environment', res.status));
  }
  const data = unwrapData<unknown>(json);
  if (!isRecord(data) || typeof data.id !== 'string') {
    throw new Error('Cloud response contains an invalid environment detail.');
  }
  return data as CloudEnvironmentDto;
}

export async function duplicateScopeEnvironment(
  apiUrl: string,
  token: string | undefined,
  envId: string,
  targetScope: ActiveScope,
  operationId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<DuplicateEnvironmentReceipt> {
  const payload: Record<string, string> = { operation_id: operationId };
  if (targetScope.type === 'workspace') {
    payload.target_workspace_id = targetScope.id;
  } else {
    payload.target_project_id = targetScope.id;
  }

  const res = await fetchWithAuth(`/api/v1/environments/${envId}/duplicate`, {
    method: 'POST',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(payload),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(extractError(json, 'Failed to duplicate environment', res.status), res.status, extractErrorCode(json));
  }
  return unwrapData<DuplicateEnvironmentReceipt>(json);
}

export async function importDuplicateEnvironment(
  apiUrl: string,
  token: string | undefined,
  targetScope: ActiveScope,
  environment: ImportDuplicateEnvironmentBody,
  operationId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<DuplicateEnvironmentReceipt> {
  const payload: Record<string, unknown> = {
    operation_id: operationId,
    environment,
  };
  if (targetScope.type === 'workspace') {
    payload.target_workspace_id = targetScope.id;
  } else {
    payload.target_project_id = targetScope.id;
  }

  const res = await fetchWithAuth('/api/v1/environments/import-duplicate', {
    method: 'POST',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(payload),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(extractError(json, 'Failed to upload duplicated environment', res.status), res.status, extractErrorCode(json));
  }
  return unwrapData<DuplicateEnvironmentReceipt>(json);
}

export async function deleteScopeCollection(
  apiUrl: string,
  token: string | undefined,
  collectionId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth(`/api/v1/collections/${collectionId}`, {
    method: 'DELETE',
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CloudApiError(extractError(json, 'Failed to delete collection', res.status), res.status, extractErrorCode(json));
  }
  return unwrapData<{ message?: string }>(json);
}

export async function updateScopeCollection(
  apiUrl: string,
  token: string | undefined,
  collectionId: string,
  updates: {
    name?: string;
    description?: string;
    variables?: Array<Partial<EnvironmentVariable> & { key: string }>;
    auth?: AuthConfig;
    min_role?: ProjectRole;
    base_version: number;
  },
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const sanitizedUpdates = updates.auth !== undefined
    ? { ...updates, auth: sanitizeAuthConfigForUpstream(updates.auth) }
    : updates;
  const res = await fetchWithAuth(`/api/v1/collections/${collectionId}`, {
    method: 'PUT',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(sanitizedUpdates),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(
      extractError(json, 'Failed to update collection', res.status),
      res.status,
      extractErrorCode(json),
      extractErrorData(json),
    );
  }
  return unwrapData<CloudCollectionSummaryDto>(json);
}

export async function updateScopeCollectionPermission(
  apiUrl: string,
  token: string | undefined,
  collectionId: string,
  minRole: ProjectRole,
  baseVersion: number,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth(`/api/v1/collections/${collectionId}`, {
    method: 'PUT',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify({ min_role: minRole, base_version: baseVersion }),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(extractError(json, 'Failed to update collection permission', res.status), res.status, extractErrorCode(json));
  }
  return unwrapData<CloudCollectionSummaryDto>(json);
}

export async function deleteScopeItem(
  apiUrl: string,
  token: string | undefined,
  itemId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth(`/api/v1/items/${itemId}`, {
    method: 'DELETE',
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(extractError(json, 'Failed to delete item'));
  }
  return unwrapData<{ message?: string }>(json);
}

/**
 * Fetches lightweight collection list (id, name, description, min_role, version, etc.)
 * without heavy items payload to prevent Vercel FUNCTION_RESPONSE_PAYLOAD_TOO_LARGE.
 */
export async function fetchScopeCollections(
  apiUrl: string,
  token: string | undefined,
  scope: ActiveScope,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<CloudCollectionSummaryDto[]> {
  const query = new URLSearchParams();
  if (scope.type === 'workspace') {
    query.set('workspace_id', scope.id);
  } else {
    query.set('project_id', scope.id);
  }

  const res = await fetchWithAuth(`/api/v1/collections?${query.toString()}`, {
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = res.ok ? await readSuccessfulJson(res) : await safeJson(res);
  if (!res.ok) {
    throw new Error(extractError(json, 'Failed to fetch collections', res.status));
  }
  const data = unwrapData<unknown>(json);
  return (Array.isArray(data) ? data : []) as CloudCollectionSummaryDto[];
}

/**
 * Fetches a single collection by ID including all its items.
 * Allows pulling large project collections 1-by-1 without overflowing serverless limits.
 */
export async function fetchCollectionById(
  apiUrl: string,
  token: string | undefined,
  collectionId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<CloudCollectionSummaryDto> {
  const res = await fetchWithAuth(`/api/v1/collections/${collectionId}`, {
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = res.ok ? await readSuccessfulJson(res) : await safeJson(res);
  if (!res.ok) {
    throw new Error(extractError(json, 'Failed to fetch collection', res.status));
  }
  const data = unwrapData<unknown>(json);
  if (!isRecord(data) || typeof data.id !== 'string') {
    throw new Error('Cloud response contains an invalid collection detail.');
  }
  return data as CloudCollectionSummaryDto;
}

/**
 * Fetches environments belonging to a specific workspace or project scope.
 */
export async function fetchScopeEnvironments(
  apiUrl: string,
  token: string | undefined,
  scope: ActiveScope,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<CloudEnvironmentDto[]> {
  const query = new URLSearchParams();
  if (scope.type === 'workspace') {
    query.set('workspace_id', scope.id);
  } else {
    query.set('project_id', scope.id);
  }

  const res = await fetchWithAuth(`/api/v1/environments?${query.toString()}`, {
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractError(json, 'Failed to fetch environments', res.status));
  }
  const data = unwrapData<unknown>(json);
  return (Array.isArray(data) ? data : []) as CloudEnvironmentDto[];
}

export interface ListCloudReportsOptions {
  scope: ActiveScope;
  kind: CloudReportKind;
  sourceId?: string;
  chainId?: string;
  includeAll?: boolean;
}

export async function apiListCloudReports(
  apiUrl: string,
  token: string | undefined,
  options: ListCloudReportsOptions,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<CloudReportListItem[]> {
  const query = new URLSearchParams();
  if (options.scope.type === 'workspace') {
    query.set('workspace_id', options.scope.id);
  } else {
    query.set('project_id', options.scope.id);
  }
  query.set('kind', options.kind);
  if (options.sourceId) query.set('source_id', options.sourceId);
  if (options.chainId) query.set('chain_id', options.chainId);
  if (options.includeAll) query.set('include_all', 'true');

  const res = await fetchWithAuth(`/api/v1/reports?${query.toString()}`, {
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = res.ok ? await readSuccessfulJson(res) : await safeJson(res);
  if (!res.ok) {
    throw new Error(extractError(json, 'Failed to list cloud reports', res.status));
  }
  const data = unwrapData<unknown>(json);
  return Array.isArray(data) ? (data as CloudReportListItem[]) : [];
}

export async function apiGetCloudReport<T = CloudReportDetail['report_json']>(
  apiUrl: string,
  token: string | undefined,
  reportId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<CloudReportDetail<T>> {
  const res = await fetchWithAuth(`/api/v1/reports/${encodeURIComponent(reportId)}`, {
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = res.ok ? await readSuccessfulJson(res) : await safeJson(res);
  if (!res.ok) {
    throw new Error(extractError(json, 'Failed to load cloud report', res.status));
  }
  const data = unwrapData<unknown>(json);
  if (!isRecord(data) || typeof data.id !== 'string' || !isRecord(data.report_json)) {
    throw new Error('Cloud response contains an invalid report payload.');
  }
  return data as unknown as CloudReportDetail<T>;
}

export async function apiSyncCloudReport(
  apiUrl: string,
  token: string | undefined,
  payload: SyncCloudReportPayload,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<CloudReportListItem> {
  const res = await fetchWithAuth('/api/v1/reports', {
    method: 'PUT',
    apiUrl,
    token,
    refreshToken,
    body: JSON.stringify(payload),
    signal,
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractError(json, 'Failed to sync report to cloud', res.status));
  }
  const data = unwrapData<unknown>(json);
  if (!isRecord(data) || typeof data.id !== 'string') {
    throw new Error('Cloud response contains an invalid synced report metadata.');
  }
  return data as unknown as CloudReportListItem;
}

export async function apiDeleteCloudReport(
  apiUrl: string,
  token: string | undefined,
  reportId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<void> {
  const res = await fetchWithAuth(`/api/v1/reports/${encodeURIComponent(reportId)}`, {
    method: 'DELETE',
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  if (res.status === 404) {
    // Already removed on server (e.g., pruned or deleted by admin); safe for caller to finish local cleanup.
    return;
  }
  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractError(json, 'Failed to delete cloud report', res.status));
  }
}

export interface CloudClientConfig {
  enabled?: boolean;
  transport?: CloudTransport | null;
  /** Compatibility bridge for hosts that have not yet supplied a platform transport. */
  useDefaultTransport?: boolean;
  authorizeRequest?: CloudRequestAuthorizer;
  tokenProvider?: CloudTokenProvider;
  disableGzip?: boolean;
  passwordRefresh?: boolean;
}

/**
 * Creates an isolated transport, refresh, and auth-notification boundary.
 * Existing named exports continue to target the legacy default client while
 * new runtime composition can opt into an explicit instance.
 */
export function createCloudClient(config: CloudClientConfig = {}) {
  const state = createCloudClientState(config.transport ?? null, config.useDefaultTransport);
  state.enabled = config.enabled ?? true;
  state.authorizeRequest = config.authorizeRequest;
  state.tokenProvider = config.tokenProvider;
  state.disableGzip = config.disableGzip ?? false;
  state.passwordRefresh = config.passwordRefresh ?? true;

  return Object.freeze({
    loginUser: (apiUrl: string, email: string, password: string, signal?: AbortSignal) =>
      loginUser(apiUrl, email, password, signal, state),
    getCurrentUser: (apiUrl: string, token: string | undefined, refreshToken?: string, signal?: AbortSignal) =>
      getCurrentUser(apiUrl, token, refreshToken, signal, state),
    changeUserPassword: (apiUrl: string, currentPassword: string, newPassword: string, token?: string, refreshToken?: string) =>
      changeUserPassword(apiUrl, currentPassword, newPassword, token, refreshToken, state),
    updateUserProfile: (apiUrl: string, name: string, token?: string, refreshToken?: string, avatarUrl?: string) =>
      updateUserProfile(apiUrl, name, token, refreshToken, avatarUrl, state),
    fetchWithAuth: (endpoint: string, options: ApiFetchOptions) => fetchWithAuth(endpoint, options, state),
    fetchFeaturePolicy: (apiUrl: string, token: string | undefined, refreshToken?: string, signal?: AbortSignal) =>
      fetchFeaturePolicy(apiUrl, token, refreshToken, signal, state),
    fetchUserWorkspaces: (apiUrl: string, token: string | undefined, refreshToken?: string, signal?: AbortSignal) =>
      fetchUserWorkspaces(apiUrl, token, refreshToken, signal, state),
    fetchUserTeams: (apiUrl: string, token: string | undefined, refreshToken?: string, signal?: AbortSignal) =>
      fetchUserTeams(apiUrl, token, refreshToken, signal, state),
    createCloudWorkspace: (apiUrl: string, token: string | undefined, workspace: { name: string; description?: string }, refreshToken?: string, signal?: AbortSignal) =>
      createCloudWorkspace(apiUrl, token, workspace, refreshToken, signal, state),
    updateCloudWorkspace: (apiUrl: string, token: string | undefined, workspaceId: string, workspace: { name: string; description?: string }, refreshToken?: string, signal?: AbortSignal) =>
      updateCloudWorkspace(apiUrl, token, workspaceId, workspace, refreshToken, signal, state),
    deleteCloudWorkspace: (apiUrl: string, token: string | undefined, workspaceId: string, refreshToken?: string, signal?: AbortSignal) =>
      deleteCloudWorkspace(apiUrl, token, workspaceId, refreshToken, signal, state),
    fetchTeamProjects: (apiUrl: string, teamId: string, token: string | undefined, refreshToken?: string, signal?: AbortSignal) =>
      fetchTeamProjects(apiUrl, teamId, token, refreshToken, signal, state),
    fetchScopeCollections: (apiUrl: string, token: string | undefined, scope: ActiveScope, refreshToken?: string, signal?: AbortSignal) =>
      fetchScopeCollections(apiUrl, token, scope, refreshToken, signal, state),
    fetchCollectionById: (apiUrl: string, token: string | undefined, collectionId: string, refreshToken?: string, signal?: AbortSignal) =>
      fetchCollectionById(apiUrl, token, collectionId, refreshToken, signal, state),
    fetchScopeEnvironments: (apiUrl: string, token: string | undefined, scope: ActiveScope, refreshToken?: string, signal?: AbortSignal) =>
      fetchScopeEnvironments(apiUrl, token, scope, refreshToken, signal, state),
    fetchEnvironmentById: (apiUrl: string, token: string | undefined, envId: string, refreshToken?: string, signal?: AbortSignal) =>
      fetchEnvironmentById(apiUrl, token, envId, refreshToken, signal, state),
    duplicateScopeEnvironment: (apiUrl: string, token: string | undefined, envId: string, targetScope: ActiveScope, operationId: string, refreshToken?: string, signal?: AbortSignal) =>
      duplicateScopeEnvironment(apiUrl, token, envId, targetScope, operationId, refreshToken, signal, state),
    importDuplicateEnvironment: (apiUrl: string, token: string | undefined, targetScope: ActiveScope, environment: ImportDuplicateEnvironmentBody, operationId: string, refreshToken?: string, signal?: AbortSignal) =>
      importDuplicateEnvironment(apiUrl, token, targetScope, environment, operationId, refreshToken, signal, state),
    batchImportToScope: (apiUrl: string, token: string | undefined, scope: ActiveScope | { id: string; type: 'workspace' | 'project' } | string, collections: Collection[], refreshToken?: string, signal?: AbortSignal, options?: { includeExamples?: boolean }) =>
      batchImportToScope(apiUrl, token, scope, collections, refreshToken, signal, state, options),
    replaceScopeCollection: (apiUrl: string, token: string | undefined, collectionId: string, collection: Collection, baseVersion: number, operationId: string, refreshToken?: string, signal?: AbortSignal) =>
      replaceScopeCollection(apiUrl, token, collectionId, collection, baseVersion, operationId, refreshToken, signal, state),
    patchScopeItemExamples: (apiUrl: string, token: string | undefined, itemId: string, payload: PatchItemExamplesPayload, refreshToken?: string, signal?: AbortSignal) =>
      patchScopeItemExamples(apiUrl, token, itemId, payload, refreshToken, signal, state),
    fetchScopeItem: (apiUrl: string, token: string | undefined, itemId: string, refreshToken?: string, signal?: AbortSignal) =>
      fetchScopeItem(apiUrl, token, itemId, refreshToken, signal, state),
    fetchScopeCollectionExamples: (apiUrl: string, token: string | undefined, collectionId: string, options?: { cursor?: string; limit?: number; includeBody?: boolean }, refreshToken?: string, signal?: AbortSignal) =>
      fetchScopeCollectionExamples(apiUrl, token, collectionId, options, refreshToken, signal, state),
    moveScopeCollection: (apiUrl: string, token: string | undefined, collectionId: string, targetScope: ActiveScope, refreshToken?: string, signal?: AbortSignal) =>
      moveScopeCollection(apiUrl, token, collectionId, targetScope, refreshToken, signal, state),
    duplicateScopeCollection: (apiUrl: string, token: string | undefined, collectionId: string, targetScope: ActiveScope, operationId: string, refreshToken?: string, signal?: AbortSignal) =>
      duplicateScopeCollection(apiUrl, token, collectionId, targetScope, operationId, refreshToken, signal, state),
    importDuplicateCollection: (apiUrl: string, token: string | undefined, targetScope: ActiveScope, collection: ImportDuplicateCollectionBody, operationId: string, refreshToken?: string, signal?: AbortSignal) =>
      importDuplicateCollection(apiUrl, token, targetScope, collection, operationId, refreshToken, signal, state),
    moveScopeItem: (apiUrl: string, token: string | undefined, itemId: string, sourceCollectionId: string, targetCollectionId: string, targetParentId: string | null, refreshToken?: string, signal?: AbortSignal) =>
      moveScopeItem(apiUrl, token, itemId, sourceCollectionId, targetCollectionId, targetParentId, refreshToken, signal, state),
    duplicateScopeItem: (apiUrl: string, token: string | undefined, itemId: string, sourceCollectionId: string, targetCollectionId: string, targetParentId: string | null, operationId: string, refreshToken?: string, signal?: AbortSignal) =>
      duplicateScopeItem(apiUrl, token, itemId, sourceCollectionId, targetCollectionId, targetParentId, operationId, refreshToken, signal, state),
    reorderCollectionItems: (apiUrl: string, token: string | undefined, collectionId: string, items: ReorderItemPayload[], refreshToken?: string, signal?: AbortSignal) =>
      reorderCollectionItems(apiUrl, token, collectionId, items, refreshToken, signal, state),
    createScopeEnvironment: (apiUrl: string, token: string | undefined, scope: ActiveScope, env: { name: string; variables: Array<Partial<EnvironmentVariable> & { key: string }>; min_role?: string }, refreshToken?: string, signal?: AbortSignal) =>
      createScopeEnvironment(apiUrl, token, scope, env, refreshToken, signal, state),
    updateScopeEnvironment: (apiUrl: string, token: string | undefined, envId: string, updates: { name?: string; variables?: Array<Partial<EnvironmentVariable> & { key: string }>; min_role?: string; base_version?: number }, refreshToken?: string, signal?: AbortSignal) =>
      updateScopeEnvironment(apiUrl, token, envId, updates, refreshToken, signal, state),
    deleteScopeEnvironment: (apiUrl: string, token: string | undefined, envId: string, refreshToken?: string, signal?: AbortSignal) =>
      deleteScopeEnvironment(apiUrl, token, envId, refreshToken, signal, state),
    deleteScopeCollection: (apiUrl: string, token: string | undefined, collectionId: string, refreshToken?: string, signal?: AbortSignal) =>
      deleteScopeCollection(apiUrl, token, collectionId, refreshToken, signal, state),
    updateScopeCollection: (
      apiUrl: string,
      token: string | undefined,
      collectionId: string,
      updates: { name?: string; description?: string; variables?: Array<Partial<EnvironmentVariable> & { key: string }>; auth?: AuthConfig; min_role?: ProjectRole; base_version: number },
      refreshToken?: string,
      signal?: AbortSignal,
    ) => updateScopeCollection(apiUrl, token, collectionId, updates, refreshToken, signal, state),
    updateScopeCollectionPermission: (apiUrl: string, token: string | undefined, collectionId: string, minRole: ProjectRole, baseVersion: number, refreshToken?: string, signal?: AbortSignal) =>
      updateScopeCollectionPermission(apiUrl, token, collectionId, minRole, baseVersion, refreshToken, signal, state),
    deleteScopeItem: (apiUrl: string, token: string | undefined, itemId: string, refreshToken?: string, signal?: AbortSignal) =>
      deleteScopeItem(apiUrl, token, itemId, refreshToken, signal, state),
    listCloudReports: (apiUrl: string, token: string | undefined, options: ListCloudReportsOptions, refreshToken?: string, signal?: AbortSignal) =>
      apiListCloudReports(apiUrl, token, options, refreshToken, signal, state),
    getCloudReport: <T = CloudReportDetail['report_json']>(apiUrl: string, token: string | undefined, reportId: string, refreshToken?: string, signal?: AbortSignal) =>
      apiGetCloudReport<T>(apiUrl, token, reportId, refreshToken, signal, state),
    syncCloudReport: (apiUrl: string, token: string | undefined, payload: SyncCloudReportPayload, refreshToken?: string, signal?: AbortSignal) =>
      apiSyncCloudReport(apiUrl, token, payload, refreshToken, signal, state),
    deleteCloudReport: (apiUrl: string, token: string | undefined, reportId: string, refreshToken?: string, signal?: AbortSignal) =>
      apiDeleteCloudReport(apiUrl, token, reportId, refreshToken, signal, state),
    setTransport: (transport: CloudTransport | null) => {
      state.transport = transport;
    },
    getTransport: () => state.transport,
    invalidateSession: () => {
      state.sessionGeneration += 1;
      state.refreshRequests.clear();
      state.supersededTokens.clear();
    },
    setProviderSessionActive: (active: boolean) => { state.providerSessionActive = active; },
    registerTokenRefreshCallback: (callback: TokenRefreshCallback | null) =>
      registerTokenRefreshListener(state, callback),
    registerAuthEvictedCallback: (callback: AuthEvictedCallback | null) =>
      registerAuthEvictedListener(state, callback),
    registerOnlineVerifiedCallback: (callback: OnlineVerifiedCallback | null) =>
      registerOnlineVerifiedListener(state, callback),
    registerNetworkErrorCallback: (callback: NetworkErrorCallback | null) =>
      registerNetworkErrorListener(state, callback),
    dispose: () => {
      state.sessionGeneration += 1;
      state.providerSessionActive = false;
      state.transport = null;
      state.useDefaultTransport = false;
      state.tokenRefreshListeners.clear();
      state.authEvictedListeners.clear();
      state.onlineVerifiedListeners.clear();
      state.networkErrorListeners.clear();
      state.refreshRequests.clear();
      state.supersededTokens.clear();
    },
  });
}

export type CloudClient = ReturnType<typeof createCloudClient>;
