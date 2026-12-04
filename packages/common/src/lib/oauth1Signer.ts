import type { ApiResponse, OAuth1Config, OAuth1SignatureMethod } from '../types/api';
import { pemToPkcs8Der } from './jwtSigner';

const UTF8_ENCODER = new TextEncoder();

export const OAUTH1_SIGNATURE_METHODS: readonly OAuth1SignatureMethod[] = [
  'HMAC-SHA1',
  'HMAC-SHA256',
  'HMAC-SHA512',
  'RSA-SHA1',
  'RSA-SHA256',
  'RSA-SHA512',
  'PLAINTEXT',
] as const;

const OAUTH1_SIG_METHOD_SET = new Set<string>(OAUTH1_SIGNATURE_METHODS);

export interface ResolvedOAuth1Settings {
  signatureMethod: OAuth1SignatureMethod;
  consumerKey: string;
  consumerSecret: string;
  token: string;
  tokenSecret: string;
  privateKey: string;
  callback: string;
  verifier: string;
  timestamp: string;
  nonce: string;
  version: string;
  realm: string;
  addParamsToHeader: boolean;
  addEmptyParamsToSign: boolean;
  includeBodyHash: boolean;
  encodeSignature: boolean;
}

export interface SignedOAuth1RequestOutput {
  finalUrl: string;
  finalHeaders: Record<string, string>;
  finalBody?: string;
  signatureBaseString: string;
  signature: string;
  signedAuthMeta: NonNullable<ApiResponse['signedAuthMeta']>;
}

/**
 * RFC 5849 §3.6 / RFC 3986 percent-encoding.
 */
export function percentEncodeOAuth1(input: string): string {
  return encodeURIComponent(input).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function getWebCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is unavailable in this environment for OAuth 1.0 signing.');
  }
  return subtle;
}

export function generateOAuth1Timestamp(now?: Date): string {
  return String(Math.floor((now || new Date()).getTime() / 1000));
}

export function generateOAuth1Nonce(): string {
  const bytes = new Uint8Array(12);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

export function normalizeOAuth1SignatureMethod(raw?: string): OAuth1SignatureMethod {
  const upper = String(raw ?? '').trim().toUpperCase();
  if (OAUTH1_SIG_METHOD_SET.has(upper)) {
    return upper as OAuth1SignatureMethod;
  }
  return 'HMAC-SHA1';
}

export function resolveOAuth1Settings(
  config: OAuth1Config | undefined,
  resolveVariable: (input: string) => string = (s) => s,
  now?: Date
): ResolvedOAuth1Settings {
  const cfg = config || {};
  const rawMethod = resolveVariable(String(cfg.signatureMethod ?? 'HMAC-SHA1')).trim().toUpperCase();
  if (rawMethod && !OAUTH1_SIG_METHOD_SET.has(rawMethod)) {
    throw new Error(`Unsupported OAuth 1.0 signature method "${rawMethod}".`);
  }
  const signatureMethod: OAuth1SignatureMethod = (rawMethod as OAuth1SignatureMethod) || 'HMAC-SHA1';
  const consumerKey = resolveVariable(String(cfg.consumerKey ?? '')).trim();
  const consumerSecret = resolveVariable(String(cfg.consumerSecret ?? ''));
  const token = resolveVariable(String(cfg.token ?? '')).trim();
  const tokenSecret = resolveVariable(String(cfg.tokenSecret ?? ''));
  const privateKey = resolveVariable(String(cfg.privateKey ?? ''));
  const callback = resolveVariable(String(cfg.callback ?? '')).trim();
  const verifier = resolveVariable(String(cfg.verifier ?? '')).trim();
  const timestamp = resolveVariable(String(cfg.timestamp ?? '')).trim() || generateOAuth1Timestamp(now);
  const nonce = resolveVariable(String(cfg.nonce ?? '')).trim() || generateOAuth1Nonce();
  const version = cfg.version !== undefined ? resolveVariable(String(cfg.version)).trim() : '1.0';
  const realm = resolveVariable(String(cfg.realm ?? '')).trim();

  return {
    signatureMethod,
    consumerKey,
    consumerSecret,
    token,
    tokenSecret,
    privateKey,
    callback,
    verifier,
    timestamp,
    nonce,
    version,
    realm,
    addParamsToHeader: cfg.addParamsToHeader !== false,
    addEmptyParamsToSign: Boolean(cfg.addEmptyParamsToSign),
    includeBodyHash: Boolean(cfg.includeBodyHash),
    encodeSignature: cfg.encodeSignature !== false,
  };
}

/**
 * Computes the normalized Base String URI per RFC 5849 §3.4.1.2.
 */
export function normalizeOAuth1BaseUrl(rawUrl: string): {
  parsed: URL;
  baseUrl: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('OAuth 1.0 signing requires a valid absolute URL.');
  }
  const scheme = parsed.protocol.toLowerCase();
  const host = parsed.hostname.toLowerCase();
  let port = parsed.port;
  if ((scheme === 'http:' && port === '80') || (scheme === 'https:' && port === '443')) {
    port = '';
  }
  const authority = port ? `${host}:${port}` : host;
  const pathname = parsed.pathname || '/';
  return {
    parsed,
    baseUrl: `${scheme}//${authority}${pathname}`,
  };
}

function hashAlgorithmForOAuth1(method: OAuth1SignatureMethod): 'SHA-1' | 'SHA-256' | 'SHA-512' {
  if (method.endsWith('SHA512')) return 'SHA-512';
  if (method.endsWith('SHA256')) return 'SHA-256';
  return 'SHA-1';
}

function parseFormUrlEncodedPairs(raw: string): Array<[string, string]> {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const params = new URLSearchParams(trimmed);
  const pairs: Array<[string, string]> = [];
  params.forEach((value, key) => {
    pairs.push([key, value]);
  });
  return pairs;
}

function stripAuthorizationHeader(headers: Record<string, string>): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (k.trim().toLowerCase() !== 'authorization') {
      next[k] = v;
    }
  }
  return next;
}

function findHeaderCaseInsensitive(headers: Record<string, string>, targetLower: string): string | undefined {
  for (const [k, v] of Object.entries(headers)) {
    if (k.trim().toLowerCase() === targetLower) {
      return v;
    }
  }
  return undefined;
}

/**
 * Signs an HTTP request using OAuth 1.0 (RFC 5849) and attaches the signed parameters
 * either in the `Authorization: OAuth ...` header or in URL query / form-urlencoded body.
 */
export async function signOAuth1Request(params: {
  method: string;
  url: string;
  headers: Record<string, string>;
  bodyBytes?: Uint8Array;
  bodyText?: string;
  isFormUrlEncoded?: boolean;
  config?: OAuth1Config;
  resolveVariable?: (input: string) => string;
  now?: Date;
}): Promise<SignedOAuth1RequestOutput> {
  const settings = resolveOAuth1Settings(params.config, params.resolveVariable, params.now);
  const httpMethod = String(params.method || 'GET').toUpperCase();
  const { parsed, baseUrl } = normalizeOAuth1BaseUrl(params.url);

  const contentType = findHeaderCaseInsensitive(params.headers, 'content-type') || '';
  const isFormUrlEncoded =
    params.isFormUrlEncoded ?? contentType.toLowerCase().includes('application/x-www-form-urlencoded');

  // Build OAuth protocol parameters (excluding oauth_signature and realm)
  const oauthPairs: Array<[string, string]> = [];
  const pushOAuthParam = (key: string, val: string, alwaysInclude = false) => {
    if (alwaysInclude || val !== '' || settings.addEmptyParamsToSign) {
      oauthPairs.push([key, val]);
    }
  };

  pushOAuthParam('oauth_consumer_key', settings.consumerKey, true);
  pushOAuthParam('oauth_token', settings.token);
  pushOAuthParam('oauth_signature_method', settings.signatureMethod, true);
  pushOAuthParam('oauth_timestamp', settings.timestamp, true);
  pushOAuthParam('oauth_nonce', settings.nonce, true);
  pushOAuthParam('oauth_version', settings.version);
  pushOAuthParam('oauth_callback', settings.callback);
  pushOAuthParam('oauth_verifier', settings.verifier);

  // OAuth Request Body Hash (only for non-form-urlencoded payloads when enabled)
  if (settings.includeBodyHash && !isFormUrlEncoded && httpMethod !== 'GET' && httpMethod !== 'HEAD') {
    const subtle = getWebCrypto();
    const rawBody =
      params.bodyBytes ??
      (params.bodyText !== undefined ? UTF8_ENCODER.encode(params.bodyText) : new Uint8Array(0));
    const hashAlg = hashAlgorithmForOAuth1(settings.signatureMethod);
    const digestBuf = await subtle.digest(hashAlg, rawBody as unknown as BufferSource);
    const bodyHashB64 = bytesToBase64(new Uint8Array(digestBuf));
    oauthPairs.push(['oauth_body_hash', bodyHashB64]);
  }

  // Collect all parameters for Signature Base String (RFC 5849 §3.4.1.3.1)
  const signParams: Array<[string, string]> = [];
  parsed.searchParams.forEach((value, key) => {
    if (key !== 'oauth_signature') {
      signParams.push([key, value]);
    }
  });
  if (isFormUrlEncoded && params.bodyText) {
    for (const [k, v] of parseFormUrlEncodedPairs(params.bodyText)) {
      if (k !== 'oauth_signature') {
        signParams.push([k, v]);
      }
    }
  }
  for (const [k, v] of oauthPairs) {
    signParams.push([k, v]);
  }

  // Percent-encode and sort lexicographically by encoded key, then encoded value
  const encodedSorted = signParams
    .map(([k, v]) => [percentEncodeOAuth1(k), percentEncodeOAuth1(v)] as [string, string])
    .sort((a, b) => {
      if (a[0] < b[0]) return -1;
      if (a[0] > b[0]) return 1;
      if (a[1] < b[1]) return -1;
      if (a[1] > b[1]) return 1;
      return 0;
    });

  const normalizedParamStr = encodedSorted.map(([k, v]) => `${k}=${v}`).join('&');
  const signatureBaseString = `${httpMethod}&${percentEncodeOAuth1(baseUrl)}&${percentEncodeOAuth1(normalizedParamStr)}`;

  // Compute signature
  let signature: string;
  if (settings.signatureMethod === 'PLAINTEXT') {
    signature = `${percentEncodeOAuth1(settings.consumerSecret)}&${percentEncodeOAuth1(settings.tokenSecret)}`;
  } else if (settings.signatureMethod.startsWith('HMAC-')) {
    const subtle = getWebCrypto();
    const hashAlg = hashAlgorithmForOAuth1(settings.signatureMethod);
    const signingKey = `${percentEncodeOAuth1(settings.consumerSecret)}&${percentEncodeOAuth1(settings.tokenSecret)}`;
    const cryptoKey = await subtle.importKey(
      'raw',
      UTF8_ENCODER.encode(signingKey) as unknown as BufferSource,
      { name: 'HMAC', hash: { name: hashAlg } },
      false,
      ['sign']
    );
    const sigBuf = await subtle.sign(
      'HMAC',
      cryptoKey,
      UTF8_ENCODER.encode(signatureBaseString) as unknown as BufferSource
    );
    signature = bytesToBase64(new Uint8Array(sigBuf));
  } else {
    const subtle = getWebCrypto();
    const hashAlg = hashAlgorithmForOAuth1(settings.signatureMethod);
    if (!settings.privateKey.trim()) {
      throw new Error(`OAuth 1.0 ${settings.signatureMethod} requires an RSA private key (PEM).`);
    }
    const pkcs8Der = pemToPkcs8Der(settings.privateKey, 'RS256');
    const cryptoKey = await subtle.importKey(
      'pkcs8',
      pkcs8Der as unknown as BufferSource,
      { name: 'RSASSA-PKCS1-v1_5', hash: { name: hashAlg } },
      false,
      ['sign']
    );
    const sigBuf = await subtle.sign(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      UTF8_ENCODER.encode(signatureBaseString) as unknown as BufferSource
    );
    signature = bytesToBase64(new Uint8Array(sigBuf));
  }

  const nextHeaders = stripAuthorizationHeader(params.headers);

  if (settings.addParamsToHeader) {
    const headerParts: string[] = [];
    if (settings.realm) {
      headerParts.push(`realm="${percentEncodeOAuth1(settings.realm)}"`);
    }
    for (const [k, v] of oauthPairs) {
      headerParts.push(`${percentEncodeOAuth1(k)}="${percentEncodeOAuth1(v)}"`);
    }
    const encodedSig = settings.encodeSignature ? percentEncodeOAuth1(signature) : signature;
    headerParts.push(`oauth_signature="${encodedSig}"`);

    const authHeaderValue = `OAuth ${headerParts.join(', ')}`;
    nextHeaders['Authorization'] = authHeaderValue;
    return {
      finalUrl: parsed.toString(),
      finalHeaders: nextHeaders,
      ...(params.bodyText !== undefined ? { finalBody: params.bodyText } : {}),
      signatureBaseString,
      signature,
      signedAuthMeta: {
        mode: 'header',
        headers: { Authorization: authHeaderValue },
        signedUrl: parsed.toString(),
      },
    };
  }

  const allOAuthParams: Array<[string, string]> = [...oauthPairs, ['oauth_signature', signature]];

  if (isFormUrlEncoded && httpMethod !== 'GET' && httpMethod !== 'HEAD') {
    const bodyParams = new URLSearchParams(params.bodyText || '');
    for (const [k, v] of allOAuthParams) {
      bodyParams.set(k, v);
    }
    const finalBody = bodyParams.toString();
    return {
      finalUrl: parsed.toString(),
      finalHeaders: nextHeaders,
      finalBody,
      signatureBaseString,
      signature,
      signedAuthMeta: {
        mode: 'body',
        bodyParams: allOAuthParams,
        signedUrl: parsed.toString(),
      },
    };
  }

  // Query string placement
  const signedUrlObj = new URL(parsed.toString());
  for (const [k, v] of allOAuthParams) {
    signedUrlObj.searchParams.set(k, v);
  }
  const finalUrl = signedUrlObj.toString();

  return {
    finalUrl,
    finalHeaders: nextHeaders,
    ...(params.bodyText !== undefined ? { finalBody: params.bodyText } : {}),
    signatureBaseString,
    signature,
    signedAuthMeta: {
      mode: 'query',
      queryParams: allOAuthParams,
      signedUrl: finalUrl,
    },
  };
}
