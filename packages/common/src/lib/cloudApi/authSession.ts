/**
 * JWT expiration utilities, authenticated fetch wrapper with silent refresh,
 * and cloud authentication / feature-policy endpoints.
 *
 * @author Yusuf F. Adiputera
 */

import { CloudUser, FeaturePolicy } from '../../types/api';
import {
  ApiFetchOptions,
  CloudClientState,
  PasswordRefreshResult,
  SilentRefreshResult,
  TokenSupersedeTarget,
} from './types';
import {
  CloudApiError,
  cloudFetch,
  defaultCloudClientState,
  extractCloudError,
  extractErrorCode,
  isRecord,
  normalizeCloudApiUrl,
  notifyAuthEvicted,
  notifyNetworkError,
  notifyOnlineVerified,
  notifyTokenRefreshed,
  prepareRequestBody,
  safeJson,
  unwrapCloudData,
} from './transport';

export const ACCESS_TOKEN_REFRESH_BUFFER_MS = 2 * 60 * 1000;
export const SESSION_EXPIRED_MESSAGE =
  'Your cloud session expired without renewal. Please sign in again.';
const AUTH_EVICTED_MESSAGE = 'Your session has expired or been revoked. Please sign in again.';

/**
 * Decodes a base64url JWT segment without relying on browser-only globals.
 *
 * @param segment Base64url-encoded string segment.
 * @return Decoded UTF-8 string or null if malformed.
 */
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
 *
 * @param token JWT string.
 * @return Expiration timestamp in milliseconds or null.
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
 *
 * @param token JWT string.
 * @param bufferMs Optional safety window in milliseconds before actual expiry.
 * @param nowMs Current epoch timestamp in milliseconds.
 * @return True if expired within the buffer window.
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

/**
 * Determines whether the current access token should be refreshed proactively.
 *
 * @param token Active access token candidate.
 * @param rawToken Caller-supplied access token.
 * @param tokenExpiresAt Optional ISO expiration timestamp fallback for opaque tokens.
 * @param nowMs Current epoch timestamp in milliseconds.
 * @return True if a proactive silent refresh should be attempted.
 */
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

/**
 * Synthesizes a local 401 JSON Response when a session is known to be expired.
 *
 * @param message Error message included in the JSON body.
 * @return Synthetic 401 Response object.
 */
function createSyntheticUnauthorizedResponse(message: string): Response {
  return new Response(JSON.stringify({ success: false, error: message }), {
    status: 401,
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * Follows superseded token chains to obtain the latest rotated token pair.
 *
 * @param base Normalized cloud base URL.
 * @param token Starting access token.
 * @param refreshToken Starting refresh token.
 * @param client Target client state.
 * @return Most recent token pair known to the client.
 */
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

/**
 * Records a mapping from rotated old tokens to their replacements with bounded eviction.
 *
 * @param base Normalized cloud base URL.
 * @param oldToken Superseded access token.
 * @param oldRefreshToken Superseded refresh token.
 * @param nextToken Replacement access token.
 * @param nextRefreshToken Replacement refresh token.
 * @param client Target client state.
 */
function recordSupersededTokens(
  base: string,
  oldToken: string | undefined,
  oldRefreshToken: string,
  nextToken: string,
  nextRefreshToken: string,
  client: CloudClientState,
): void {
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

/**
 * Resolves live tokens from the optional tokenProvider before checking supersede maps.
 *
 * @param base Normalized cloud base URL.
 * @param token Caller-provided access token.
 * @param refreshToken Caller-provided refresh token.
 * @param client Target client state.
 * @return Effective token pair to attach to the request.
 */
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
 *
 * @param endpoint Relative API endpoint path.
 * @param options Fetch options including apiUrl and optional tokens.
 * @param client Target cloud client state container.
 * @return HTTP Response object.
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

/**
 * Shared wire protocol; session ownership and refresh deduplication stay with each client.
 *
 * @param apiUrl Normalized cloud API URL.
 * @param refreshToken Current refresh token string.
 * @param send Transport send function.
 * @param readJson Response JSON reader function.
 * @param signal Optional abort signal.
 * @return Refresh outcome containing rotated tokens or eviction flag.
 */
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
  const data = unwrapCloudData<{ token?: string; refresh_token?: string; expires_at?: string }>(await readJson(res));
  if (!data?.token || !data.refresh_token) return { token: null, refreshToken: null, evicted: false };
  return { token: data.token, refreshToken: data.refresh_token, expiresAt: data.expires_at, evicted: false };
}

/**
 * Deduplicates and executes silent token refreshes per base URL and refresh token.
 *
 * @param apiUrl Cloud base URL.
 * @param refreshTokenStr Refresh token to exchange.
 * @param client Target client state.
 * @param expiredToken Optional expired access token superseded on success.
 * @return Refresh outcome.
 */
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
        base,
        refreshTokenStr,
        (url, init) => cloudFetch(url, init, client),
        safeJson,
        refreshSignal,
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

/**
 * Authenticates a user with email and password against the cloud API.
 *
 * @param apiUrl Cloud API base URL.
 * @param email Account email address.
 * @param password Account password.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return User object and issued session tokens.
 */
export async function loginUser(
  apiUrl: string,
  email: string,
  password: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const base = normalizeCloudApiUrl(apiUrl);
  const res = await cloudFetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
    signal,
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractCloudError(json, 'Login failed', res.status));
  }
  notifyOnlineVerified(client);
  return unwrapCloudData<{
    user: CloudUser;
    token: string;
    refresh_token: string;
    expires_at: string;
  }>(json);
}

/**
 * Fetches the currently authenticated cloud user profile.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Current CloudUser object.
 */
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
    throw new Error(extractCloudError(json, 'Failed to fetch current user', res.status));
  }
  return unwrapCloudData<CloudUser>(json);
}

/**
 * Fetches and validates the server feature policy and session rules.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Validated FeaturePolicy document.
 */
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
    throw new CloudApiError(extractCloudError(json, 'Failed to fetch feature policy', res.status), res.status, extractErrorCode(json));
  }
  const policy = unwrapCloudData<unknown>(json);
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

/**
 * Changes the signed-in user's password and returns rotated session tokens.
 *
 * @param apiUrl Cloud API base URL.
 * @param currentPassword Current password for verification.
 * @param newPassword Replacement password.
 * @param token Optional access token.
 * @param refreshToken Optional refresh token.
 * @param client Target client state.
 * @return Updated user object and rotated session tokens.
 */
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
    throw new Error(extractCloudError(json, 'Failed to update password', res.status));
  }
  return unwrapCloudData<{
    user: CloudUser;
    token: string;
    refresh_token: string;
    expires_at: string;
  }>(json);
}

/**
 * Updates the signed-in user's display name and optional avatar URL.
 *
 * @param apiUrl Cloud API base URL.
 * @param name Updated display name.
 * @param token Optional access token.
 * @param refreshToken Optional refresh token.
 * @param avatarUrl Optional avatar URL.
 * @param client Target client state.
 * @return Updated CloudUser record.
 */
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
    throw new Error(extractCloudError(json, 'Failed to update profile', res.status));
  }
  return unwrapCloudData<CloudUser>(json);
}
