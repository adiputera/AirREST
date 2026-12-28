/**
 * Transport state, redirect enforcement, listener registries, URL normalization,
 * gzip payload preparation, JSON parsing, and error utilities for cloud API calls.
 *
 * @author Yusuf F. Adiputera
 */

import { CloudTransport } from '../../types/platform';
import { Collection } from '../../types/api';
import {
  AuthEvictedCallback,
  CloudClientState,
  NetworkErrorCallback,
  OnlineVerifiedCallback,
  TokenRefreshCallback,
} from './types';

/**
 * Creates a fresh isolated cloud client state container.
 *
 * @param transport Optional platform-specific HTTP transport override.
 * @param useDefaultTransport Whether to fall back to the legacy default transport.
 * @return Initialized mutable client state object.
 */
export function createCloudClientState(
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

/**
 * Legacy shared default client state used by top-level named cloud API exports.
 */
export const defaultCloudClientState = createCloudClientState();

/**
 * Sets the legacy default cloud transport used when no isolated client is supplied.
 *
 * @param transport Transport implementation or null to clear.
 */
export function setCloudTransport(transport: CloudTransport | null): void {
  defaultCloudClientState.transport = transport;
}

/**
 * Returns the currently registered legacy default cloud transport.
 *
 * @return Active transport instance or null.
 */
export function getCloudTransport(): CloudTransport | null {
  return defaultCloudClientState.transport;
}

/**
 * Builds a default timeout AbortSignal when the caller does not provide one.
 *
 * @return Timeout signal or undefined in environments lacking AbortController.
 */
function getDefaultCloudSignal(): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(300000);
  }
  if (typeof AbortController !== 'undefined') {
    return new AbortController().signal;
  }
  return undefined;
}

/**
 * Dispatches an HTTP request via the client transport or fetch while blocking redirects.
 *
 * @param url Fully qualified request URL.
 * @param init Fetch request initialization options.
 * @param client Target cloud client state container.
 * @return HTTP Response object.
 * @throws Error if cloud access is disabled, credentials are unsupported, or a redirect is returned.
 */
export async function cloudFetch(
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
      `Redirects are prohibited for cloud synchronization to prevent credential leakage. Please check your Server URL configuration.`,
    );
  }

  return response;
}

/**
 * Strips local-only current values from collection variables before uploading.
 *
 * @param vars Collection variable array.
 * @return Sanitized variable entries containing only initial/shared values.
 */
export function sanitizeCollectionVariablesForUpstream(vars: Collection['variables']) {
  return (vars || []).map((v) => ({
    id: v.id,
    key: v.key,
    value: v.initialValue ?? v.value ?? '',
    initialValue: v.initialValue ?? v.value ?? '',
    enabled: v.enabled !== false,
  }));
}

/**
 * Removes local-only OAuth2 token selection references before sending auth config upstream.
 *
 * @param auth Auth configuration object.
 * @return Shallowly sanitized auth configuration.
 */
export function sanitizeAuthConfigForUpstream<T extends { type?: string; oauth2?: { selectedTokenId?: string } } | undefined | null>(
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

/**
 * Registers a token refresh listener on a specific client state container.
 *
 * @param client Target client state.
 * @param cb Callback to register, or null for a no-op unsubscribe.
 * @return Unsubscribe function removing the listener.
 */
export function registerTokenRefreshListener(
  client: CloudClientState,
  cb: TokenRefreshCallback | null,
): () => void {
  if (!cb) return () => {};
  client.tokenRefreshListeners.add(cb);
  return () => {
    client.tokenRefreshListeners.delete(cb);
  };
}

/**
 * Registers an auth eviction listener on a specific client state container.
 *
 * @param client Target client state.
 * @param cb Callback to register, or null for a no-op unsubscribe.
 * @return Unsubscribe function removing the listener.
 */
export function registerAuthEvictedListener(
  client: CloudClientState,
  cb: AuthEvictedCallback | null,
): () => void {
  if (!cb) return () => {};
  client.authEvictedListeners.add(cb);
  return () => {
    client.authEvictedListeners.delete(cb);
  };
}

/**
 * Registers an online verification listener on a specific client state container.
 *
 * @param client Target client state.
 * @param cb Callback to register, or null for a no-op unsubscribe.
 * @return Unsubscribe function removing the listener.
 */
export function registerOnlineVerifiedListener(
  client: CloudClientState,
  cb: OnlineVerifiedCallback | null,
): () => void {
  if (!cb) return () => {};
  client.onlineVerifiedListeners.add(cb);
  return () => {
    client.onlineVerifiedListeners.delete(cb);
  };
}

/**
 * Registers a network error listener on a specific client state container.
 *
 * @param client Target client state.
 * @param cb Callback to register, or null for a no-op unsubscribe.
 * @return Unsubscribe function removing the listener.
 */
export function registerNetworkErrorListener(
  client: CloudClientState,
  cb: NetworkErrorCallback | null,
): () => void {
  if (!cb) return () => {};
  client.networkErrorListeners.add(cb);
  return () => {
    client.networkErrorListeners.delete(cb);
  };
}

/**
 * Registers a token refresh callback on the legacy default cloud client.
 *
 * @param cb Callback to register.
 * @return Unsubscribe function.
 */
export function registerTokenRefreshCallback(cb: TokenRefreshCallback | null): () => void {
  return registerTokenRefreshListener(defaultCloudClientState, cb);
}

/**
 * Registers an auth eviction callback on the legacy default cloud client.
 *
 * @param cb Callback to register.
 * @return Unsubscribe function.
 */
export function registerAuthEvictedCallback(cb: AuthEvictedCallback | null): () => void {
  return registerAuthEvictedListener(defaultCloudClientState, cb);
}

/**
 * Registers an online verification callback on the legacy default cloud client.
 *
 * @param cb Callback to register.
 * @return Unsubscribe function.
 */
export function registerOnlineVerifiedCallback(cb: OnlineVerifiedCallback | null): () => void {
  return registerOnlineVerifiedListener(defaultCloudClientState, cb);
}

/**
 * Registers a network error callback on the legacy default cloud client.
 *
 * @param cb Callback to register.
 * @return Unsubscribe function.
 */
export function registerNetworkErrorCallback(cb: NetworkErrorCallback | null): () => void {
  return registerNetworkErrorListener(defaultCloudClientState, cb);
}

/**
 * Broadcasts refreshed token credentials to all listeners on the client state.
 *
 * @param tokens Refreshed token payload.
 * @param client Target client state.
 */
export function notifyTokenRefreshed(
  tokens: {
    token: string;
    refreshToken: string;
    expiresAt?: string;
    previousRefreshToken?: string;
  },
  client = defaultCloudClientState,
): void {
  for (const listener of client.tokenRefreshListeners) {
    try {
      listener(tokens);
    } catch {
      // Ignore listener error to protect notification cycle
    }
  }
}

/**
 * Broadcasts session eviction notifications to all listeners on the client state.
 *
 * @param reason User-facing eviction message.
 * @param failedToken Access token associated with the failed request.
 * @param client Target client state.
 * @param failedRefreshToken Refresh token associated with the failed request.
 */
export function notifyAuthEvicted(
  reason: string,
  failedToken?: string,
  client = defaultCloudClientState,
  failedRefreshToken?: string,
): void {
  for (const listener of client.authEvictedListeners) {
    try {
      listener(reason, failedToken, failedRefreshToken);
    } catch {
      // Ignore listener error to protect notification cycle
    }
  }
}

/**
 * Broadcasts online verification timestamps to all listeners on the client state.
 *
 * @param client Target client state.
 * @param verifiedAtMs Epoch timestamp in milliseconds.
 */
export function notifyOnlineVerified(client = defaultCloudClientState, verifiedAtMs = Date.now()): void {
  for (const listener of client.onlineVerifiedListeners) {
    try {
      listener(verifiedAtMs);
    } catch {
      // Ignore listener error to protect notification cycle
    }
  }
}

/**
 * Broadcasts network/transport errors to all listeners on the client state.
 *
 * @param error Caught error instance.
 * @param client Target client state.
 */
export function notifyNetworkError(error: unknown, client = defaultCloudClientState): void {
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
 *
 * @param rawUrl Raw URL input string.
 * @return Normalized base URL without trailing slashes.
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

const IDENTITY_REQUEST_LIMIT = 4 * 1024 * 1024;
const GZIP_REQUEST_LIMIT = 3_000_000;
const REPORT_GZIP_REQUEST_LIMIT = 2 * 1024 * 1024;
const GZIP_DECODED_REQUEST_LIMIT = 16 * 1024 * 1024;
const GZIP_DECODED_RESPONSE_LIMIT = 16 * 1024 * 1024;
const GZIP_THRESHOLD = 64 * 1024;

/**
 * Returns whether an endpoint accepts gzip-compressed request payloads.
 *
 * @param endpoint Relative API path with optional query string.
 * @return True if gzip encoding is supported by the endpoint.
 */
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

/**
 * Compresses a string payload using gzip while enforcing a byte limit and abort signal.
 *
 * @param body Raw JSON string payload.
 * @param signal Optional abort signal cancelling compression.
 * @param maxCompressedBytes Maximum permitted compressed payload size.
 * @return Compressed ArrayBuffer, or null when exceeding maxCompressedBytes.
 */
async function gzipRequestBody(
  body: string,
  signal?: AbortSignal,
  maxCompressedBytes = GZIP_REQUEST_LIMIT,
): Promise<ArrayBuffer | null> {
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

/**
 * Validates size limits and optionally gzip-compresses string request bodies.
 *
 * @param endpoint Target API endpoint.
 * @param body Raw fetch request body.
 * @param signal Optional abort signal.
 * @param disableGzip Forces uncompressed transmission when true.
 * @return Prepared body and flag indicating whether gzip encoding was applied.
 */
export async function prepareRequestBody(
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
        : 'This request exceeds the 16 MiB decoded transfer limit.',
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
        : 'This request exceeds the 3 MB gzip transfer limit.',
    );
  }
  if (compressed.byteLength >= decodedSize && decodedSize <= IDENTITY_REQUEST_LIMIT) {
    return { body, gzip: false };
  }
  return { body: compressed, gzip: true };
}

/**
 * Type guard checking whether a value is a non-null, non-array plain record.
 *
 * @param value Unknown value to inspect.
 * @return True if value is a record object.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Unwraps the standard `{ data: T }` envelope returned by cloud endpoints.
 *
 * @param json Parsed response payload.
 * @return Inner data payload or the original value when unwrapped.
 */
export function unwrapCloudData<T>(json: unknown): T {
  if (isRecord(json) && 'data' in json && json.data !== undefined) {
    return json.data as T;
  }
  return json as T;
}

/**
 * Extracts a human-readable error message from a cloud API error envelope.
 *
 * @param json Parsed error payload.
 * @param fallback Fallback error message.
 * @param status Optional HTTP status code appended when no message is present.
 * @return Resolved error message string.
 */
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

/**
 * Extracts the optional machine-readable error code from a cloud API error payload.
 *
 * @param json Parsed error payload.
 * @return Error code string or undefined.
 */
export function extractErrorCode(json: unknown): string | undefined {
  if (isRecord(json) && typeof json.code === 'string') {
    return json.code;
  }
  return undefined;
}

/**
 * Extracts optional structured error data from a cloud API error payload.
 *
 * @param json Parsed error payload.
 * @return Nested `data` value or undefined.
 */
export function extractErrorData(json: unknown): unknown {
  return isRecord(json) ? json.data : undefined;
}

/**
 * Error class carrying HTTP status, machine-readable code, and optional structured data.
 */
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

/**
 * Safely parses a JSON response body, returning an empty object on parse failures.
 *
 * @param res HTTP Response object.
 * @return Parsed JSON value or `{}`.
 */
export async function safeJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

/**
 * Internal error raised when a decoded cloud response exceeds the transfer size cap.
 */
class CloudResponseTooLargeError extends Error {
  constructor() {
    super('The cloud response exceeds the 16 MiB decoded transfer limit.');
    this.name = 'CloudResponseTooLargeError';
  }
}

/**
 * Streams and parses a successful JSON response while enforcing the 16 MiB decoded cap.
 *
 * @param res HTTP Response object.
 * @return Parsed JSON value.
 * @throws CloudResponseTooLargeError when exceeding 16 MiB, or Error on invalid JSON.
 */
export async function readSuccessfulJson(res: Response): Promise<unknown> {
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
