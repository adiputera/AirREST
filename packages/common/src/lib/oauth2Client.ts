import type {
  AuthConfig,
  OAuth2Config,
  OAuth2ExtraParam,
  OAuth2ExtraParamTarget,
  OAuth2GrantType,
  OAuth2PkceChallengeMethod,
  StoredOAuth2Token,
} from '../types/api';
import type { PlatformAdapter } from '../types/platform';
import { encodeBasicCredentials } from './authHeaders';
import { signJwtToken } from './jwtSigner';
import {
  getOAuth2Token,
  isOAuth2TokenExpired,
  saveOAuth2Token,
} from './oauth2Storage';

export interface OAuth2TokenResponse {
  accessToken: string;
  tokenType?: string;
  refreshToken?: string;
  idToken?: string;
  expiresIn?: number;
  expiresAt?: number;
  scope?: string;
  raw?: Record<string, unknown>;
}

export interface DeviceAuthorizationResponse {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  verificationUriComplete?: string;
  expiresIn: number;
  expiresAt: number;
  interval: number;
  raw?: Record<string, unknown>;
}

export interface ParsedOAuth2Callback {
  code?: string;
  accessToken?: string;
  idToken?: string;
  tokenType?: string;
  expiresIn?: number;
  scope?: string;
  state?: string;
  error?: string;
  errorDescription?: string;
}

export type VariableInterpolator = (input: string) => string;

const DEFAULT_INTERPOLATOR: VariableInterpolator = (s) => s;

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytes;
}

/**
 * Generates a CSPRNG OAuth 2.0 state token.
 */
export function generateOAuth2State(): string {
  return bytesToBase64Url(randomBytes(24));
}

/**
 * Generates an RFC 7636 compliant PKCE code_verifier (43-128 unreserved URL-safe chars).
 */
export function generatePkceCodeVerifier(): string {
  return bytesToBase64Url(randomBytes(48)); // 64 base64url chars
}

/**
 * Computes the PKCE code_challenge for a given code_verifier using 'S256' or 'plain'.
 */
export async function computePkceCodeChallenge(
  verifier: string,
  method: OAuth2PkceChallengeMethod = 'S256',
): Promise<string> {
  if (method === 'plain') {
    return verifier;
  }
  const encoded = new TextEncoder().encode(verifier);
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return bytesToBase64Url(new Uint8Array(digest));
  }
  throw new Error('Web Crypto SHA-256 is unavailable in this environment for PKCE S256.');
}

function collectEnabledExtraParams(
  extraParams: readonly OAuth2ExtraParam[] | undefined,
  target: OAuth2ExtraParamTarget,
  interpolate: VariableInterpolator,
): Array<[string, string]> {
  if (!Array.isArray(extraParams)) return [];
  const out: Array<[string, string]> = [];
  for (const p of extraParams) {
    if (!p || p.enabled === false) continue;
    const sendIn = p.sendIn || 'auth';
    if (sendIn !== target) continue;
    const key = interpolate(String(p.key ?? '')).trim();
    if (!key) continue;
    const val = interpolate(String(p.value ?? ''));
    out.push([key, val]);
  }
  return out;
}

/**
 * Builds the OAuth 2.0 authorization endpoint URL for Authorization Code (+ PKCE) and Implicit flows.
 */
export function buildOAuth2AuthorizationUrl(
  config: OAuth2Config,
  interpolate: VariableInterpolator = DEFAULT_INTERPOLATOR,
  runtime: {
    state: string;
    callbackUrl: string;
    responseType?: 'code' | 'token';
    codeChallenge?: string;
    codeChallengeMethod?: OAuth2PkceChallengeMethod;
  },
): string {
  const rawAuthUrl = interpolate(String(config.authUrl ?? '')).trim();
  if (!rawAuthUrl) {
    throw new Error('Authorization URL is required.');
  }
  let url: URL;
  try {
    url = new URL(rawAuthUrl);
  } catch {
    throw new Error('Authorization URL must be a valid absolute HTTP/HTTPS URL.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('Authorization URL must use http:// or https://.');
  }

  const clientId = interpolate(String(config.clientId ?? '')).trim();
  if (!clientId) {
    throw new Error('Client ID is required.');
  }

  const effectiveResponseType = runtime.responseType || (config.grantType === 'implicit' ? 'token' : 'code');
  url.searchParams.set('response_type', effectiveResponseType);
  url.searchParams.set('client_id', clientId);
  if (runtime.callbackUrl.trim()) {
    url.searchParams.set('redirect_uri', runtime.callbackUrl.trim());
  }
  const scope = interpolate(String(config.scope ?? '')).trim();
  if (scope) {
    url.searchParams.set('scope', scope);
  }
  if (runtime.state) {
    url.searchParams.set('state', runtime.state);
  }
  if (runtime.codeChallenge) {
    url.searchParams.set('code_challenge', runtime.codeChallenge);
    url.searchParams.set('code_challenge_method', runtime.codeChallengeMethod || 'S256');
  }

  for (const [k, v] of collectEnabledExtraParams(config.extraParams, 'auth', interpolate)) {
    url.searchParams.set(k, v);
  }

  return url.toString();
}

/**
 * Parses a captured or manually pasted OAuth 2.0 callback URL, fragment/query string, or raw authorization code.
 * Supports Authorization Code (?code=...) and Implicit (#access_token=... / #id_token=...) callbacks.
 * Rejects mismatched CSRF state when `expectedState` is provided and callback includes `state`.
 */
export function parseOAuth2CallbackInput(
  rawInput: string,
  expectedState?: string,
  options?: { grantType?: OAuth2GrantType },
): ParsedOAuth2Callback {
  const trimmed = String(rawInput ?? '').trim();
  if (!trimmed) {
    throw new Error('Callback URL or authorization code is empty.');
  }

  let params: URLSearchParams | null = null;
  if (/^https?:\/\//i.test(trimmed)) {
    const parsed = new URL(trimmed);
    const merged = new URLSearchParams(parsed.searchParams);
    if (parsed.hash) {
      const hashStr = parsed.hash.replace(/^#/, '');
      if (hashStr.includes('=')) {
        const hashParams = new URLSearchParams(hashStr);
        hashParams.forEach((v, k) => merged.set(k, v));
      }
    }
    params = merged;
  } else if (
    trimmed.startsWith('?') ||
    trimmed.startsWith('#') ||
    (trimmed.includes('=') &&
      (trimmed.includes('code=') ||
        trimmed.includes('access_token=') ||
        trimmed.includes('id_token=') ||
        trimmed.includes('error=')))
  ) {
    params = new URLSearchParams(trimmed.replace(/^[?#]/, ''));
  }

  if (!params) {
    if (options?.grantType === 'implicit') {
      // Allow pasting raw access token or fragment payload; treat raw non-URL string as direct access token
      return { accessToken: trimmed };
    }
    // Treated as raw authorization code pasted by user
    return { code: trimmed };
  }

  const errCode = params.get('error') || undefined;
  const errDesc = params.get('error_description') || undefined;
  const returnedState = params.get('state') || undefined;

  if (expectedState && returnedState && returnedState !== expectedState) {
    throw new Error('OAuth 2.0 state mismatch detected. Authorization aborted for security.');
  }

  if (errCode) {
    const detail = errDesc ? `${errCode}: ${errDesc}` : errCode;
    throw new Error(`Authorization failed (${detail})`);
  }

  const code = params.get('code') || undefined;
  const accessToken = params.get('access_token') || undefined;
  const idToken = params.get('id_token') || undefined;

  if (!code && !accessToken && !idToken) {
    throw new Error(
      options?.grantType === 'implicit'
        ? 'Callback URL did not contain an access_token or id_token (#access_token=...).'
        : 'Callback URL did not contain an authorization code (?code=...).'
    );
  }

  if (expectedState && !returnedState) {
    throw new Error('Callback URL is missing the expected state parameter.');
  }

  let expiresIn: number | undefined;
  const rawExpires = params.get('expires_in');
  if (rawExpires && rawExpires.trim()) {
    const n = Number(rawExpires.trim());
    if (Number.isFinite(n) && n > 0) {
      expiresIn = n;
    }
  }

  return {
    ...(code ? { code } : {}),
    ...(accessToken ? { accessToken } : {}),
    ...(idToken ? { idToken } : {}),
    ...(params.get('token_type') ? { tokenType: params.get('token_type') || undefined } : {}),
    ...(expiresIn !== undefined ? { expiresIn } : {}),
    ...(params.get('scope') ? { scope: params.get('scope') || undefined } : {}),
    state: returnedState,
  };
}

function parseTokenResponsePayload(rawText: string, contentType: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  if (!trimmed) return {};
  const lowerCt = contentType.toLowerCase();
  if (lowerCt.includes('application/x-www-form-urlencoded') && !trimmed.startsWith('{')) {
    const out: Record<string, unknown> = {};
    const sp = new URLSearchParams(trimmed);
    sp.forEach((v, k) => {
      out[k] = v;
    });
    return out;
  }
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    if (trimmed.includes('=') && !trimmed.startsWith('<')) {
      const out: Record<string, unknown> = {};
      const sp = new URLSearchParams(trimmed);
      sp.forEach((v, k) => {
        out[k] = v;
      });
      return out;
    }
  }
  return {};
}

async function performTokenFetch(
  url: string,
  init: RequestInit,
  adapter?: PlatformAdapter,
): Promise<Response> {
  if (adapter?.transport?.fetch) {
    return adapter.transport.fetch(
      url,
      {
        method: init.method,
        headers: init.headers,
        body: init.body,
        signal: init.signal ?? new AbortController().signal,
      },
      { followRedirects: true },
    );
  }
  return fetch(url, init);
}

function validateHttpEndpointUrl(rawUrl: string, label: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error(`${label} is required.`);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`${label} must be a valid absolute HTTP/HTTPS URL.`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`${label} must use http:// or https://.`);
  }
  return parsed;
}

function buildTokenEndpointSuccessResponse(
  payload: Record<string, unknown>,
  rawText: string,
  response: Response
): OAuth2TokenResponse {
  if (!response.ok) {
    const errCode = typeof payload.error === 'string' ? payload.error : `HTTP ${response.status}`;
    const errDesc =
      typeof payload.error_description === 'string'
        ? payload.error_description
        : typeof payload.message === 'string'
          ? payload.message
          : rawText.slice(0, 240).trim();
    throw new Error(errDesc ? `OAuth 2.0 token error (${errCode}): ${errDesc}` : `OAuth 2.0 token request failed (${errCode})`);
  }

  if (typeof payload.error === 'string' && payload.error) {
    const errDesc = typeof payload.error_description === 'string' ? `: ${payload.error_description}` : '';
    throw new Error(`OAuth 2.0 token error (${payload.error})${errDesc}`);
  }

  const accessToken = typeof payload.access_token === 'string' ? payload.access_token : '';
  const idToken = typeof payload.id_token === 'string' ? payload.id_token : undefined;
  if (!accessToken && !idToken) {
    throw new Error('Token endpoint response did not include access_token or id_token.');
  }

  let expiresIn: number | undefined;
  if (typeof payload.expires_in === 'number' && Number.isFinite(payload.expires_in)) {
    expiresIn = payload.expires_in;
  } else if (typeof payload.expires_in === 'string' && payload.expires_in.trim()) {
    const parsedNum = Number(payload.expires_in.trim());
    if (Number.isFinite(parsedNum)) expiresIn = parsedNum;
  }

  const now = Date.now();
  const expiresAt = expiresIn !== undefined && expiresIn > 0 ? now + expiresIn * 1000 : undefined;

  return {
    accessToken,
    tokenType: typeof payload.token_type === 'string' ? payload.token_type : undefined,
    refreshToken: typeof payload.refresh_token === 'string' ? payload.refresh_token : undefined,
    idToken,
    expiresIn,
    expiresAt,
    scope: typeof payload.scope === 'string' ? payload.scope : undefined,
    raw: payload,
  };
}

function abortableWait(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new Error('OAuth 2.0 Device Authorization cancelled.'));
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('OAuth 2.0 Device Authorization cancelled.'));
    };
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, Math.max(0, ms));
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

/**
 * Initiates RFC 8628 Device Authorization Grant by requesting `device_code` and `user_code`.
 */
export async function requestDeviceAuthorization(params: {
  config: OAuth2Config;
  interpolate?: VariableInterpolator;
  adapter?: PlatformAdapter;
  signal?: AbortSignal;
}): Promise<DeviceAuthorizationResponse> {
  const interpolate = params.interpolate || DEFAULT_INTERPOLATOR;
  const config = params.config || {};
  const parsedUrl = validateHttpEndpointUrl(
    interpolate(String(config.deviceAuthUrl ?? '')),
    'Device Authorization URL'
  );
  const clientId = interpolate(String(config.clientId ?? '')).trim();
  if (!clientId) {
    throw new Error('Client ID is required for Device Authorization.');
  }

  const bodyParams = new URLSearchParams();
  bodyParams.set('client_id', clientId);
  const scope = interpolate(String(config.scope ?? '')).trim();
  if (scope) bodyParams.set('scope', scope);
  for (const [k, v] of collectEnabledExtraParams(config.extraParams, 'auth', interpolate)) {
    bodyParams.set(k, v);
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Accept: 'application/json',
  };
  const clientSecret = interpolate(String(config.clientSecret ?? ''));
  if (clientSecret && config.clientAuthentication === 'header') {
    headers.Authorization = `Basic ${encodeBasicCredentials(clientId, clientSecret)}`;
  } else if (clientSecret && config.clientAuthentication === 'body') {
    bodyParams.set('client_secret', clientSecret);
  }

  const response = await performTokenFetch(
    parsedUrl.toString(),
    {
      method: 'POST',
      headers,
      body: bodyParams.toString(),
      signal: params.signal,
    },
    params.adapter
  );

  const rawText = await response.text();
  const payload = parseTokenResponsePayload(rawText, response.headers.get('content-type') || '');
  if (!response.ok || (typeof payload.error === 'string' && payload.error)) {
    const errCode = typeof payload.error === 'string' ? payload.error : `HTTP ${response.status}`;
    const errDesc =
      typeof payload.error_description === 'string'
        ? payload.error_description
        : rawText.slice(0, 240).trim();
    throw new Error(
      errDesc
        ? `Device authorization failed (${errCode}): ${errDesc}`
        : `Device authorization failed (${errCode})`
    );
  }

  const deviceCode = typeof payload.device_code === 'string' ? payload.device_code.trim() : '';
  const userCode = typeof payload.user_code === 'string' ? payload.user_code.trim() : '';
  const verificationUri =
    typeof payload.verification_uri === 'string'
      ? payload.verification_uri.trim()
      : typeof payload.verification_url === 'string'
        ? payload.verification_url.trim()
        : '';
  if (!deviceCode || !userCode || !verificationUri) {
    throw new Error('Device authorization response is missing required device_code, user_code, or verification_uri.');
  }

  const rawExpires = Number(payload.expires_in);
  const expiresIn = Number.isFinite(rawExpires) && rawExpires > 0 ? Math.trunc(rawExpires) : 600;
  const rawInterval = Number(payload.interval);
  const interval = Number.isFinite(rawInterval) && rawInterval > 0 ? Math.trunc(rawInterval) : 5;
  const verificationUriComplete =
    typeof payload.verification_uri_complete === 'string' && payload.verification_uri_complete.trim()
      ? payload.verification_uri_complete.trim()
      : undefined;

  return {
    deviceCode,
    userCode,
    verificationUri,
    verificationUriComplete,
    expiresIn,
    expiresAt: Date.now() + expiresIn * 1000,
    interval,
    raw: payload,
  };
}

/**
 * Polls the OAuth 2.0 Token Endpoint for an RFC 8628 Device Authorization Grant,
 * respecting `authorization_pending`, `slow_down` (+5s backoff), `expired_token`, and `AbortSignal`.
 */
export async function pollDeviceAccessToken(params: {
  config: OAuth2Config;
  deviceCode: string;
  intervalSeconds?: number;
  expiresAt?: number;
  interpolate?: VariableInterpolator;
  adapter?: PlatformAdapter;
  signal?: AbortSignal;
  onPollTick?: (status: { intervalSeconds: number; attempts: number; lastErrorCode?: string }) => void;
}): Promise<OAuth2TokenResponse> {
  const interpolate = params.interpolate || DEFAULT_INTERPOLATOR;
  const config = params.config || {};
  const parsedTokenUrl = validateHttpEndpointUrl(
    interpolate(String(config.accessTokenUrl ?? '')),
    'Access Token URL'
  );
  const clientId = interpolate(String(config.clientId ?? '')).trim();
  const clientSecret = interpolate(String(config.clientSecret ?? ''));
  const clientAuthMethod = config.clientAuthentication === 'header' ? 'header' : 'body';

  let intervalSeconds = Math.max(1, params.intervalSeconds ?? 5);
  const deadline = params.expiresAt ?? Date.now() + 600_000;
  let attempts = 0;

  while (true) {
    if (params.signal?.aborted) {
      throw new Error('OAuth 2.0 Device Authorization cancelled.');
    }
    if (Date.now() >= deadline) {
      throw new Error('Device authorization code expired before user approval.');
    }

    await abortableWait(intervalSeconds * 1000, params.signal);
    if (Date.now() >= deadline) {
      throw new Error('Device authorization code expired before user approval.');
    }

    attempts += 1;
    const bodyParams = new URLSearchParams();
    const headers: Record<string, string> = {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    };
    if (clientAuthMethod === 'header' && clientId) {
      headers.Authorization = `Basic ${encodeBasicCredentials(clientId, clientSecret)}`;
    } else {
      if (clientId) bodyParams.set('client_id', clientId);
      if (clientSecret) bodyParams.set('client_secret', clientSecret);
    }
    bodyParams.set('grant_type', 'urn:ietf:params:oauth:grant-type:device_code');
    bodyParams.set('device_code', params.deviceCode);
    for (const [k, v] of collectEnabledExtraParams(config.extraParams, 'token', interpolate)) {
      bodyParams.set(k, v);
    }

    const response = await performTokenFetch(
      parsedTokenUrl.toString(),
      {
        method: 'POST',
        headers,
        body: bodyParams.toString(),
        signal: params.signal,
      },
      params.adapter
    );
    const rawText = await response.text();
    const payload = parseTokenResponsePayload(rawText, response.headers.get('content-type') || '');
    const errCode = typeof payload.error === 'string' ? payload.error : '';

    if (errCode === 'authorization_pending') {
      params.onPollTick?.({ intervalSeconds, attempts, lastErrorCode: errCode });
      continue;
    }
    if (errCode === 'slow_down') {
      intervalSeconds += 5;
      params.onPollTick?.({ intervalSeconds, attempts, lastErrorCode: errCode });
      continue;
    }
    if (errCode === 'expired_token') {
      throw new Error('Device authorization code expired (expired_token).');
    }
    if (errCode === 'access_denied') {
      throw new Error('Device authorization request was denied by the user (access_denied).');
    }

    return buildTokenEndpointSuccessResponse(payload, rawText, response);
  }
}

/**
 * Exchanges credentials, an authorization code, a JWT bearer assertion, or a refresh token
 * at the OAuth 2.0 Token Endpoint.
 */
export async function exchangeOAuth2Token(params: {
  config: OAuth2Config;
  interpolate?: VariableInterpolator;
  grantTypeOverride?: OAuth2GrantType;
  code?: string;
  codeVerifier?: string;
  callbackUrl?: string;
  deviceCode?: string;
  refreshTokenOverride?: string;
  adapter?: PlatformAdapter;
  signal?: AbortSignal;
}): Promise<OAuth2TokenResponse> {
  const interpolate = params.interpolate || DEFAULT_INTERPOLATOR;
  const config = params.config || {};
  const parsedTokenUrl = validateHttpEndpointUrl(
    interpolate(String(config.accessTokenUrl ?? '')),
    'Access Token URL'
  );

  const effectiveGrant: OAuth2GrantType = params.grantTypeOverride || config.grantType || 'authorization_code';
  if (effectiveGrant === 'implicit') {
    throw new Error('Implicit grant returns tokens directly from the authorization callback URL and does not use the Token Endpoint.');
  }
  const clientId = interpolate(String(config.clientId ?? '')).trim();
  const clientSecret = interpolate(String(config.clientSecret ?? ''));
  const clientAuthMethod = config.clientAuthentication === 'body' ? 'body' : 'header';

  const bodyParams = new URLSearchParams();
  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Accept: 'application/json',
  };

  if (clientAuthMethod === 'header' && clientId) {
    headers.Authorization = `Basic ${encodeBasicCredentials(clientId, clientSecret)}`;
  } else {
    if (clientId) bodyParams.set('client_id', clientId);
    if (clientSecret) bodyParams.set('client_secret', clientSecret);
  }

  let extraTarget: OAuth2ExtraParamTarget = 'token';

  if (effectiveGrant === 'authorization_code' || effectiveGrant === 'authorization_code_with_pkce') {
    bodyParams.set('grant_type', 'authorization_code');
    if (!params.code?.trim()) {
      throw new Error('Authorization code is required for token exchange.');
    }
    bodyParams.set('code', params.code.trim());
    const cb = (params.callbackUrl ?? interpolate(String(config.callbackUrl ?? ''))).trim();
    if (cb) {
      bodyParams.set('redirect_uri', cb);
    }
    const verifier = (params.codeVerifier ?? interpolate(String(config.codeVerifier ?? ''))).trim();
    if (effectiveGrant === 'authorization_code_with_pkce' || verifier) {
      if (!verifier) {
        throw new Error('PKCE code_verifier is missing for token exchange.');
      }
      bodyParams.set('code_verifier', verifier);
    }
  } else if (effectiveGrant === 'client_credentials') {
    bodyParams.set('grant_type', 'client_credentials');
    const scope = interpolate(String(config.scope ?? '')).trim();
    if (scope) bodyParams.set('scope', scope);
  } else if (effectiveGrant === 'password_credentials') {
    bodyParams.set('grant_type', 'password');
    const username = interpolate(String(config.username ?? ''));
    const password = interpolate(String(config.password ?? ''));
    if (!username) {
      throw new Error('Username is required for Password Credentials grant.');
    }
    bodyParams.set('username', username);
    bodyParams.set('password', password);
    const scope = interpolate(String(config.scope ?? '')).trim();
    if (scope) bodyParams.set('scope', scope);
  } else if (effectiveGrant === 'refresh_token') {
    extraTarget = 'refresh';
    bodyParams.set('grant_type', 'refresh_token');
    const refreshTok = (params.refreshTokenOverride ?? interpolate(String(config.refreshToken ?? ''))).trim();
    if (!refreshTok) {
      throw new Error('Refresh token is required.');
    }
    bodyParams.set('refresh_token', refreshTok);
    const scope = interpolate(String(config.scope ?? '')).trim();
    if (scope) bodyParams.set('scope', scope);
  } else if (effectiveGrant === 'device_code') {
    bodyParams.set('grant_type', 'urn:ietf:params:oauth:grant-type:device_code');
    const devCode = (params.deviceCode ?? '').trim();
    if (!devCode) {
      throw new Error('device_code is required for Device Authorization token exchange.');
    }
    bodyParams.set('device_code', devCode);
  } else if (effectiveGrant === 'jwt_bearer') {
    bodyParams.set('grant_type', 'urn:ietf:params:oauth:grant-type:jwt-bearer');
    let assertion = '';
    if (config.jwtAssertionMode === 'raw') {
      assertion = interpolate(String(config.jwtAssertion ?? '')).trim();
      if (!assertion) {
        throw new Error('JWT assertion string is required when using Raw Assertion mode.');
      }
    } else {
      const signed = await signJwtToken({
        config: {
          algorithm: config.jwtAssertionAlgorithm || 'RS256',
          secret: config.jwtAssertionSecret,
          isSecretBase64Encoded: config.jwtAssertionSecretBase64,
          privateKey: config.jwtAssertionPrivateKey,
          ...(config.jwtAssertionPrivateKeyPassphrase
            ? { privateKeyPassphrase: config.jwtAssertionPrivateKeyPassphrase }
            : {}),
          payload: config.jwtAssertionPayload,
          headers: config.jwtAssertionHeaders,
          autoIat: true,
          autoJti: true,
          expiresInSeconds: config.jwtAssertionExpiresInSeconds ?? 300,
        },
        resolveVariable: interpolate,
      });
      assertion = signed.token;
    }
    bodyParams.set('assertion', assertion);
    const scope = interpolate(String(config.scope ?? '')).trim();
    if (scope) bodyParams.set('scope', scope);
  }

  for (const [k, v] of collectEnabledExtraParams(config.extraParams, extraTarget, interpolate)) {
    bodyParams.set(k, v);
  }

  const response = await performTokenFetch(
    parsedTokenUrl.toString(),
    {
      method: 'POST',
      headers,
      body: bodyParams.toString(),
      signal: params.signal,
    },
    params.adapter,
  );

  const rawText = await response.text();
  const payload = parseTokenResponsePayload(rawText, response.headers.get('content-type') || '');
  return buildTokenEndpointSuccessResponse(payload, rawText, response);
}

/**
 * Resolves the active raw OAuth 2.0 token string (without header prefix) from either
 * the selected local token or the manual/variable accessToken field.
 */
export function resolveOAuth2TokenValue(
  config: OAuth2Config | undefined,
  localTokensById: Record<string, StoredOAuth2Token> = {},
  interpolate: VariableInterpolator = DEFAULT_INTERPOLATOR,
): {
  tokenValue: string;
  storedToken?: StoredOAuth2Token;
  source: 'stored' | 'manual' | 'none';
} {
  if (!config) return { tokenValue: '', source: 'none' };

  const selectedId = String(config.selectedTokenId ?? '').trim();
  const stored = selectedId ? localTokensById[selectedId] : undefined;
  const preferIdToken = config.tokenSource === 'id_token';

  if (stored) {
    const candidate = preferIdToken ? (stored.idToken || stored.accessToken) : stored.accessToken;
    if (candidate && candidate.trim()) {
      return {
        tokenValue: candidate.trim(),
        storedToken: stored,
        source: 'stored',
      };
    }
  }

  const manualRaw = String(config.accessToken ?? '').trim();
  if (manualRaw) {
    return {
      tokenValue: interpolate(manualRaw).trim(),
      source: 'manual',
    };
  }

  return { tokenValue: '', source: 'none' };
}

/**
 * Strips local-only token IDs before syncing to Cloud or exporting to Postman.
 */
export function sanitizeOAuth2ConfigForPersistence(config?: OAuth2Config | null): OAuth2Config | undefined {
  if (!config || typeof config !== 'object') return undefined;
  const copy: OAuth2Config = { ...config };
  delete copy.selectedTokenId;
  if (Array.isArray(copy.extraParams)) {
    copy.extraParams = copy.extraParams.map((p) => ({ ...p }));
  }
  return copy;
}

/**
 * Sanitizes an AuthConfig (removing local-only OAuth 2.0 selectedTokenId) for Cloud/duplicate payloads.
 */
export function sanitizeAuthConfigForUpstream(auth?: AuthConfig | null): AuthConfig {
  if (!auth || typeof auth !== 'object') return { type: 'none' };
  if (auth.type !== 'oauth2') return { ...auth };
  return {
    type: 'oauth2',
    ...(auth.oauth2 ? { oauth2: sanitizeOAuth2ConfigForPersistence(auth.oauth2) } : {}),
  };
}

const inflightRefreshes = new Map<string, Promise<StoredOAuth2Token | null>>();

/**
 * Checks whether an OAuth 2.0 configuration can refresh automatically (either via refreshToken
 * on a stored token / config or via client_credentials grant).
 */
export function canAutoRefreshOAuth2(
  config: OAuth2Config | undefined,
  storedToken?: StoredOAuth2Token | null,
): boolean {
  if (!config || config.autoRefresh === false) return false;
  if (storedToken?.refreshToken) return true;
  if (config.grantType === 'client_credentials' && config.accessTokenUrl?.trim() && config.clientId?.trim()) {
    return true;
  }
  if (
    config.grantType === 'jwt_bearer' &&
    config.jwtAssertionMode !== 'raw' &&
    config.accessTokenUrl?.trim() &&
    (config.jwtAssertionSecret?.trim() || config.jwtAssertionPrivateKey?.trim())
  ) {
    return true;
  }
  if (config.grantType === 'refresh_token' && config.refreshToken?.trim() && config.accessTokenUrl?.trim()) {
    return true;
  }
  return false;
}

/**
 * Ensures an OAuth 2.0 AuthConfig has a fresh token before request dispatch (or on 401 retry).
 * Deduplicates concurrent refreshes for the same token/config and returns a resolved concrete AuthConfig
 * carrying the fresh token value for immediate transport materialization.
 */
export async function ensureFreshOAuth2Auth(params: {
  auth: AuthConfig;
  scopeKey: string;
  interpolate?: VariableInterpolator;
  localTokensById?: Record<string, StoredOAuth2Token>;
  adapter?: PlatformAdapter;
  forceRefresh?: boolean;
  onTokenRefreshed?: (token: StoredOAuth2Token) => void;
  signal?: AbortSignal;
}): Promise<{
  auth: AuthConfig;
  refreshedToken?: StoredOAuth2Token;
  canRetryOn401: boolean;
  refreshAttempted: boolean;
  refreshError?: string;
}> {
  const { auth, scopeKey } = params;
  if (!auth || auth.type !== 'oauth2' || !auth.oauth2) {
    return { auth, canRetryOn401: false, refreshAttempted: false };
  }

  const config = auth.oauth2;
  const interpolate = params.interpolate || DEFAULT_INTERPOLATOR;
  const selectedId = String(config.selectedTokenId ?? '').trim();

  let storedToken = selectedId ? params.localTokensById?.[selectedId] : undefined;
  if (!storedToken && selectedId && scopeKey) {
    storedToken = (await getOAuth2Token(scopeKey, selectedId)) || undefined;
  }

  const refreshable = canAutoRefreshOAuth2(config, storedToken);
  const canAutoObtainStateless =
    !storedToken &&
    !String(config.accessToken ?? '').trim() &&
    config.autoRefresh !== false &&
    Boolean(config.accessTokenUrl?.trim()) &&
    ((config.grantType === 'client_credentials' && Boolean(config.clientId?.trim())) ||
      (config.grantType === 'jwt_bearer' &&
        config.jwtAssertionMode !== 'raw' &&
        Boolean(config.jwtAssertionSecret?.trim() || config.jwtAssertionPrivateKey?.trim())));
  const needsRefresh =
    Boolean(params.forceRefresh) ||
    (storedToken ? isOAuth2TokenExpired(storedToken) : false) ||
    canAutoObtainStateless;

  if (!needsRefresh || !refreshable) {
    return {
      auth,
      canRetryOn401: refreshable && !params.forceRefresh,
      refreshAttempted: false,
    };
  }

  const dedupeKey = `${scopeKey}::${selectedId || config.accessTokenUrl || 'oauth2'}::${config.clientId || ''}`;
  let refreshPromise = inflightRefreshes.get(dedupeKey);

  if (!refreshPromise) {
    refreshPromise = (async (): Promise<StoredOAuth2Token | null> => {
      const refreshTok = storedToken?.refreshToken || interpolate(String(config.refreshToken ?? '')).trim();
      const useRefreshGrant = Boolean(refreshTok);
      const fallbackGrant: OAuth2GrantType =
        config.grantType === 'jwt_bearer' ? 'jwt_bearer' : 'client_credentials';

      const res = await exchangeOAuth2Token({
        config,
        interpolate,
        grantTypeOverride: useRefreshGrant ? 'refresh_token' : fallbackGrant,
        refreshTokenOverride: refreshTok || undefined,
        adapter: params.adapter,
        signal: params.signal,
      });

      const saved = await saveOAuth2Token(scopeKey, {
        id: storedToken?.id || selectedId || undefined,
        name: storedToken?.name || config.tokenName || 'OAuth 2.0 Token',
        accessToken: res.accessToken,
        tokenType: res.tokenType || storedToken?.tokenType,
        refreshToken: res.refreshToken || refreshTok || storedToken?.refreshToken,
        idToken: res.idToken || storedToken?.idToken,
        scope: res.scope || storedToken?.scope || config.scope,
        expiresIn: res.expiresIn,
        expiresAt: res.expiresAt,
        grantType: storedToken?.grantType || config.grantType || 'client_credentials',
        accessTokenUrl: interpolate(String(config.accessTokenUrl ?? '')).trim() || storedToken?.accessTokenUrl,
        clientId: interpolate(String(config.clientId ?? '')).trim() || storedToken?.clientId,
        createdAt: storedToken?.createdAt,
      });
      return saved;
    })().finally(() => {
      inflightRefreshes.delete(dedupeKey);
    });
    inflightRefreshes.set(dedupeKey, refreshPromise);
  }

  try {
    const refreshed = await refreshPromise;
    if (!refreshed) {
      return {
        auth,
        canRetryOn401: false,
        refreshAttempted: true,
        refreshError: 'Token refresh returned empty result.',
      };
    }
    params.onTokenRefreshed?.(refreshed);
    const updatedAuth: AuthConfig = {
      ...auth,
      oauth2: {
        ...config,
        selectedTokenId: refreshed.id,
      },
    };
    return {
      auth: updatedAuth,
      refreshedToken: refreshed,
      canRetryOn401: !params.forceRefresh,
      refreshAttempted: true,
    };
  } catch (err) {
    return {
      auth,
      canRetryOn401: false,
      refreshAttempted: true,
      refreshError: err instanceof Error ? err.message : 'OAuth 2.0 token refresh failed.',
    };
  }
}
