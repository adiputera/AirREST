import type { HawkAlgorithm, HawkConfig } from '../types/api';

const UTF8_ENCODER = new TextEncoder();

export interface SignedHawkOutput {
  finalHeaders: Record<string, string>;
  authorizationHeader: string;
  normalizedString: string;
  signedAuthMeta: {
    mode: 'header';
    headers: Record<string, string>;
    signedUrl: string;
  };
}

function normalizeHawkAlgorithm(raw?: string): HawkAlgorithm {
  const lower = String(raw ?? '').trim().toLowerCase();
  return lower === 'sha1' ? 'sha1' : 'sha256';
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function escapeHawkAttribute(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function generateHawkNonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const randomBytes = new Uint8Array(8);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(randomBytes);
  } else {
    for (let i = 0; i < randomBytes.length; i += 1) {
      randomBytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < randomBytes.length; i += 1) {
    out += chars[randomBytes[i] % chars.length];
  }
  return out;
}

function getHeaderCaseInsensitive(headers: Record<string, string>, name: string): string | undefined {
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return v;
    }
  }
  return undefined;
}

function normalizeContentType(raw?: string): string {
  if (!raw) return '';
  return raw.split(';')[0].trim().toLowerCase();
}

async function digestHawkPayloadHash(
  algorithm: HawkAlgorithm,
  contentType: string,
  payloadBytes: Uint8Array
): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is required for Hawk signing.');
  }
  const prefix = UTF8_ENCODER.encode(`hawk.1.payload\n${contentType}\n`);
  const suffix = UTF8_ENCODER.encode('\n');
  const data = new Uint8Array(prefix.length + payloadBytes.length + suffix.length);
  data.set(prefix, 0);
  data.set(payloadBytes, prefix.length);
  data.set(suffix, prefix.length + payloadBytes.length);

  const webHash = algorithm === 'sha1' ? 'SHA-1' : 'SHA-256';
  const digest = await subtle.digest(webHash, data as unknown as BufferSource);
  return bytesToBase64(new Uint8Array(digest));
}

async function signHawkHmac(
  algorithm: HawkAlgorithm,
  secretKey: string,
  normalizedString: string
): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is required for Hawk signing.');
  }
  const webHash = algorithm === 'sha1' ? 'SHA-1' : 'SHA-256';
  const cryptoKey = await subtle.importKey(
    'raw',
    UTF8_ENCODER.encode(secretKey) as unknown as BufferSource,
    { name: 'HMAC', hash: { name: webHash } },
    false,
    ['sign']
  );
  const sig = await subtle.sign(
    'HMAC',
    cryptoKey,
    UTF8_ENCODER.encode(normalizedString) as unknown as BufferSource
  );
  return bytesToBase64(new Uint8Array(sig));
}

/**
 * Signs an HTTP request using Hawk MAC Authentication and sets `Authorization: Hawk ...`.
 */
export async function signHawkRequest(params: {
  method: string;
  url: string;
  headers: Record<string, string>;
  bodyBytes?: Uint8Array;
  config?: HawkConfig;
  resolveVariable?: (input: string) => string;
  now?: Date;
}): Promise<SignedHawkOutput> {
  const resolveVar = params.resolveVariable ?? ((s: string) => s);
  const cfg = params.config || {};

  const authId = resolveVar(String(cfg.authId ?? '')).trim();
  const authKey = resolveVar(String(cfg.authKey ?? ''));
  if (!authId || !authKey) {
    throw new Error('Hawk authentication requires Auth ID and Auth Key.');
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(params.url);
  } catch {
    throw new Error(`Invalid request URL for Hawk signing: "${params.url}"`);
  }

  const algorithm = normalizeHawkAlgorithm(resolveVar(String(cfg.algorithm ?? 'sha256')));
  const timestamp =
    resolveVar(String(cfg.timestamp ?? '')).trim() ||
    String(Math.floor((params.now || new Date()).getTime() / 1000));
  const nonce = resolveVar(String(cfg.nonce ?? '')).trim() || generateHawkNonce();
  const ext = resolveVar(String(cfg.ext ?? ''));
  const app = resolveVar(String(cfg.app ?? '')).trim();
  const dlg = resolveVar(String(cfg.dlg ?? '')).trim();
  const methodUpper = String(params.method || 'GET').trim().toUpperCase();
  const resource = `${parsedUrl.pathname || '/'}${parsedUrl.search}`;
  const host = parsedUrl.hostname.toLowerCase();
  const port = parsedUrl.port || (parsedUrl.protocol === 'https:' ? '443' : '80');

  let payloadHash = '';
  if (cfg.includePayloadHash) {
    const contentType = normalizeContentType(getHeaderCaseInsensitive(params.headers, 'content-type'));
    payloadHash = await digestHawkPayloadHash(algorithm, contentType, params.bodyBytes ?? new Uint8Array(0));
  }

  let normalized =
    `hawk.1.header\n` +
    `${timestamp}\n` +
    `${nonce}\n` +
    `${methodUpper}\n` +
    `${resource}\n` +
    `${host}\n` +
    `${port}\n` +
    `${payloadHash}\n` +
    `${ext}\n`;
  if (app) {
    normalized += `${app}\n${dlg}\n`;
  }

  const mac = await signHawkHmac(algorithm, authKey, normalized);

  const attrs: string[] = [
    `id="${escapeHawkAttribute(authId)}"`,
    `ts="${escapeHawkAttribute(timestamp)}"`,
    `nonce="${escapeHawkAttribute(nonce)}"`,
  ];
  if (payloadHash) attrs.push(`hash="${escapeHawkAttribute(payloadHash)}"`);
  if (ext) attrs.push(`ext="${escapeHawkAttribute(ext)}"`);
  attrs.push(`mac="${escapeHawkAttribute(mac)}"`);
  if (app) {
    attrs.push(`app="${escapeHawkAttribute(app)}"`);
    if (dlg) attrs.push(`dlg="${escapeHawkAttribute(dlg)}"`);
  }

  const authorizationHeader = `Hawk ${attrs.join(', ')}`;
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
    normalizedString: normalized,
    signedAuthMeta: {
      mode: 'header',
      headers: { Authorization: authorizationHeader },
      signedUrl: parsedUrl.toString(),
    },
  };
}
