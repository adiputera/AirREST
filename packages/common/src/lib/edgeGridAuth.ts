import type { EdgeGridConfig } from '../types/api';

const UTF8_ENCODER = new TextEncoder();
const DEFAULT_MAX_BODY_BYTES = 131072; // 128 KiB Akamai EdgeGrid default

export interface SignedEdgeGridOutput {
  finalHeaders: Record<string, string>;
  authorizationHeader: string;
  signingKey: string;
  dataToSign: string;
  signedAuthMeta: {
    mode: 'header';
    headers: Record<string, string>;
    signedUrl: string;
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Formats a UTC Date as Akamai EdgeGrid timestamp `YYYYMMDDTHH:mm:ss+0000`.
 */
export function formatEdgeGridTimestamp(date: Date = new Date()): string {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const min = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}${mm}${dd}T${hh}:${min}:${ss}+0000`;
}

function generateEdgeGridNonce(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function hmacSha256Base64(keyStr: string, messageStr: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is required for Akamai EdgeGrid signing.');
  }
  const key = await subtle.importKey(
    'raw',
    UTF8_ENCODER.encode(keyStr) as unknown as BufferSource,
    { name: 'HMAC', hash: { name: 'SHA-256' } },
    false,
    ['sign']
  );
  const sig = await subtle.sign('HMAC', key, UTF8_ENCODER.encode(messageStr) as unknown as BufferSource);
  return bytesToBase64(new Uint8Array(sig));
}

async function computeEdgeGridContentHash(
  methodUpper: string,
  bodyBytes: Uint8Array | undefined,
  maxBodyBytes: number
): Promise<string> {
  if (methodUpper !== 'POST' && methodUpper !== 'PUT' && methodUpper !== 'PATCH') {
    return '';
  }
  if (!bodyBytes || bodyBytes.length === 0) {
    return '';
  }
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is required for Akamai EdgeGrid signing.');
  }
  const slice = bodyBytes.length > maxBodyBytes ? bodyBytes.subarray(0, maxBodyBytes) : bodyBytes;
  const digest = await subtle.digest('SHA-256', slice as unknown as BufferSource);
  return bytesToBase64(new Uint8Array(digest));
}

function buildCanonicalEdgeGridHeaders(
  headers: Record<string, string>,
  headersToSignRaw: string
): string {
  const headerNames = headersToSignRaw
    .split(/[\s,]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (headerNames.length === 0) {
    return '';
  }

  const lowerLookup = new Map<string, string>();
  for (const [k, v] of Object.entries(headers)) {
    const trimmedKey = k.trim().toLowerCase();
    if (!trimmedKey || trimmedKey === 'authorization') continue;
    lowerLookup.set(trimmedKey, v);
  }

  const parts: string[] = [];
  for (const name of headerNames) {
    const val = lowerLookup.get(name);
    if (val !== undefined) {
      const normalized = val.trim().replace(/\s+/g, ' ');
      parts.push(`${name}:${normalized}`);
    }
  }
  return parts.join('\t');
}

/**
 * Signs an HTTP request using Akamai `{OPEN}` EdgeGrid (`EG1-HMAC-SHA256`).
 */
export async function signEdgeGridRequest(params: {
  method: string;
  url: string;
  headers: Record<string, string>;
  bodyBytes?: Uint8Array;
  config?: EdgeGridConfig;
  resolveVariable?: (input: string) => string;
  now?: Date;
}): Promise<SignedEdgeGridOutput> {
  const resolveVar = params.resolveVariable ?? ((s: string) => s);
  const cfg = params.config || {};

  const accessToken = resolveVar(String(cfg.accessToken ?? '')).trim();
  const clientToken = resolveVar(String(cfg.clientToken ?? '')).trim();
  const clientSecret = resolveVar(String(cfg.clientSecret ?? '')).trim();
  if (!accessToken || !clientToken || !clientSecret) {
    throw new Error('Akamai EdgeGrid requires Access Token, Client Token, and Client Secret.');
  }

  const baseURL = resolveVar(String(cfg.baseURL ?? '')).trim();
  let resolvedUrlStr = params.url.trim();
  if (resolvedUrlStr.startsWith('/') && baseURL) {
    const normalizedBase = /^https?:\/\//i.test(baseURL) ? baseURL : `https://${baseURL}`;
    resolvedUrlStr = `${normalizedBase.replace(/\/+$/g, '')}${resolvedUrlStr}`;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(resolvedUrlStr);
  } catch {
    throw new Error(`Invalid request URL for EdgeGrid signing: "${params.url}"`);
  }

  const timestamp = resolveVar(String(cfg.timestamp ?? '')).trim() || formatEdgeGridTimestamp(params.now);
  const nonce = resolveVar(String(cfg.nonce ?? '')).trim() || generateEdgeGridNonce();
  const methodUpper = String(params.method || 'GET').trim().toUpperCase();
  const schemeLower = parsedUrl.protocol.replace(':', '').toLowerCase();
  const hostLower = parsedUrl.host.toLowerCase();
  const pathWithQuery = `${parsedUrl.pathname || '/'}${parsedUrl.search}`;

  const maxBody =
    typeof cfg.maxBody === 'number' && Number.isFinite(cfg.maxBody) && cfg.maxBody > 0
      ? Math.trunc(cfg.maxBody)
      : DEFAULT_MAX_BODY_BYTES;

  const headersToSign = resolveVar(String(cfg.headersToSign ?? ''));
  const canonicalHeaders = buildCanonicalEdgeGridHeaders(params.headers, headersToSign);
  const contentHash = await computeEdgeGridContentHash(methodUpper, params.bodyBytes, maxBody);

  const authHeaderPrefix = `EG1-HMAC-SHA256 client_token=${clientToken};access_token=${accessToken};timestamp=${timestamp};nonce=${nonce};`;
  const dataToSign = [
    methodUpper,
    schemeLower,
    hostLower,
    pathWithQuery,
    canonicalHeaders,
    contentHash,
    authHeaderPrefix,
  ].join('\t');

  const signingKey = await hmacSha256Base64(clientSecret, timestamp);
  const signature = await hmacSha256Base64(signingKey, dataToSign);
  const authorizationHeader = `${authHeaderPrefix}signature=${signature}`;

  const nextHeaders: Record<string, string> = { ...params.headers };
  for (const existingKey of Object.keys(nextHeaders)) {
    if (existingKey.toLowerCase() === 'authorization') {
      delete nextHeaders[existingKey];
    }
  }
  nextHeaders['Authorization'] = authorizationHeader;

  return {
    finalHeaders: nextHeaders,
    authorizationHeader,
    signingKey,
    dataToSign,
    signedAuthMeta: {
      mode: 'header',
      headers: { Authorization: authorizationHeader },
      signedUrl: parsedUrl.toString(),
    },
  };
}
