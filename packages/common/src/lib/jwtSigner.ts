import { signEd25519Pkcs8PureTs } from './ed25519';
import { decryptEncryptedPemBlock } from './pemDecrypt';
import type { JwtAlgorithm, JwtConfig } from '../types/api';

const UTF8_ENCODER = new TextEncoder();

export const JWT_ALGORITHMS: readonly JwtAlgorithm[] = [
  'HS256',
  'HS384',
  'HS512',
  'RS256',
  'RS384',
  'RS512',
  'ES256',
  'ES384',
  'ES512',
  'PS256',
  'PS384',
  'PS512',
  'EdDSA',
] as const;

const JWT_ALGORITHM_SET = new Set<string>(JWT_ALGORITHMS);

export interface SignedJwtRequestOutput {
  finalUrl: string;
  finalHeaders: Record<string, string>;
  token: string;
  signedAuthMeta: {
    mode: 'header' | 'query';
    headers?: Record<string, string>;
    queryParams?: Array<[string, string]>;
    signedUrl: string;
  };
}

export interface ResolvedJwtSettings {
  algorithm: JwtAlgorithm;
  secret: string;
  isSecretBase64Encoded: boolean;
  privateKey: string;
  privateKeyPassphrase: string;
  payloadRaw: string;
  headersRaw: string;
  addTokenTo: 'header' | 'query';
  headerName: string;
  headerPrefix: string;
  queryParamKey: string;
  autoIat: boolean;
  autoJti: boolean;
  expiresInSeconds?: number;
}

export function isHmacJwtAlgorithm(alg: JwtAlgorithm): boolean {
  return alg.startsWith('HS');
}

export function normalizeJwtAlgorithm(raw?: string): JwtAlgorithm {
  const trimmed = String(raw ?? '').trim();
  const upper = trimmed.toUpperCase();
  if (upper === 'EDDSA') {
    return 'EdDSA';
  }
  if (JWT_ALGORITHM_SET.has(upper)) {
    return upper as JwtAlgorithm;
  }
  return 'HS256';
}

export function base64UrlEncodeBytes(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlEncodeUtf8(text: string): string {
  return base64UrlEncodeBytes(UTF8_ENCODER.encode(text));
}

export function decodeBase64FlexibleToBytes(raw: string): Uint8Array {
  const trimmed = raw.replace(/\s+/g, '');
  if (!trimmed) return new Uint8Array(0);
  const normalized = trimmed.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    throw new Error('JWT secret is not valid Base64.');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function derEncodeLength(len: number): Uint8Array {
  if (len < 0x80) return new Uint8Array([len]);
  const octets: number[] = [];
  let rem = len;
  while (rem > 0) {
    octets.unshift(rem & 0xff);
    rem >>= 8;
  }
  return new Uint8Array([0x80 | octets.length, ...octets]);
}

function derWrap(tag: number, value: Uint8Array): Uint8Array {
  return concatBytes(new Uint8Array([tag]), derEncodeLength(value.length), value);
}

interface DerTlv {
  tag: number;
  valueStart: number;
  valueEnd: number;
  totalEnd: number;
}

function readDerTlv(bytes: Uint8Array, offset: number): DerTlv {
  if (offset >= bytes.length) {
    throw new Error('Invalid ASN.1 DER structure in private key.');
  }
  const tag = bytes[offset];
  if (offset + 1 >= bytes.length) {
    throw new Error('Truncated ASN.1 DER length in private key.');
  }
  const firstLen = bytes[offset + 1];
  let len = 0;
  let lenBytes = 1;
  if ((firstLen & 0x80) === 0) {
    len = firstLen;
  } else {
    const count = firstLen & 0x7f;
    if (count === 0 || count > 4 || offset + 1 + count >= bytes.length) {
      throw new Error('Unsupported ASN.1 DER length in private key.');
    }
    lenBytes = 1 + count;
    for (let i = 0; i < count; i += 1) {
      len = (len << 8) | bytes[offset + 2 + i];
    }
  }
  const valueStart = offset + 1 + lenBytes;
  const valueEnd = valueStart + len;
  if (valueEnd > bytes.length) {
    throw new Error('Truncated ASN.1 DER value in private key.');
  }
  return { tag, valueStart, valueEnd, totalEnd: valueEnd };
}

const PKCS8_VERSION_0 = new Uint8Array([0x02, 0x01, 0x00]);
const RSA_ENCRYPTION_ALG_ID = new Uint8Array([
  0x30, 0x0d,
  0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01,
  0x05, 0x00,
]);
const EC_PUBLIC_KEY_OID = new Uint8Array([0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01]);
const EC_CURVE_OID_P256 = new Uint8Array([0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07]);
const EC_CURVE_OID_P384 = new Uint8Array([0x06, 0x05, 0x2b, 0x81, 0x04, 0x00, 0x22]);
const EC_CURVE_OID_P521 = new Uint8Array([0x06, 0x05, 0x2b, 0x81, 0x04, 0x00, 0x23]);

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function ecCurveOidForAlgorithm(alg: JwtAlgorithm): Uint8Array {
  if (alg === 'ES256') return EC_CURVE_OID_P256;
  if (alg === 'ES384') return EC_CURVE_OID_P384;
  if (alg === 'ES512') return EC_CURVE_OID_P521;
  throw new Error(`Unsupported ECDSA JWT algorithm: ${alg}`);
}

function wrapPkcs1RsaToPkcs8(pkcs1Der: Uint8Array): Uint8Array {
  const top = readDerTlv(pkcs1Der, 0);
  if (top.tag !== 0x30) {
    throw new Error('Invalid PKCS#1 RSA private key DER.');
  }
  return derWrap(0x30, concatBytes(PKCS8_VERSION_0, RSA_ENCRYPTION_ALG_ID, derWrap(0x04, pkcs1Der)));
}

function wrapSec1EcToPkcs8(sec1Der: Uint8Array, alg: JwtAlgorithm): Uint8Array {
  const seq = readDerTlv(sec1Der, 0);
  if (seq.tag !== 0x30) {
    throw new Error('Invalid SEC1 EC private key DER.');
  }

  let cursor = seq.valueStart;
  let embeddedCurveOid: Uint8Array | null = null;
  const keptInnerChildren: Uint8Array[] = [];

  while (cursor < seq.valueEnd) {
    const child = readDerTlv(sec1Der, cursor);
    if (child.tag === 0xa0) {
      // Explicit [0] ECParameters: extract namedCurve OID and omit from wrapped ECPrivateKey
      const inner = readDerTlv(sec1Der, child.valueStart);
      if (inner.tag === 0x06) {
        embeddedCurveOid = sec1Der.slice(child.valueStart, inner.totalEnd);
      }
    } else {
      keptInnerChildren.push(sec1Der.slice(cursor, child.totalEnd));
    }
    cursor = child.totalEnd;
  }

  const expectedOid = ecCurveOidForAlgorithm(alg);
  if (embeddedCurveOid && !bytesEqual(embeddedCurveOid, expectedOid)) {
    throw new Error(`EC private key curve does not match JWT algorithm ${alg}.`);
  }

  const curveOid = embeddedCurveOid || expectedOid;
  const ecAlgId = derWrap(0x30, concatBytes(EC_PUBLIC_KEY_OID, curveOid));
  const cleanSec1 = derWrap(0x30, concatBytes(...keptInnerChildren));
  return derWrap(0x30, concatBytes(PKCS8_VERSION_0, ecAlgId, derWrap(0x04, cleanSec1)));
}

/**
 * Wraps an already-decoded raw PKCS#8, PKCS#1 RSA, or SEC1 EC DER private key buffer into PKCS#8 DER.
 */
function normalizeDecodedDerToPkcs8(kind: 'pkcs8' | 'rsa' | 'ec', der: Uint8Array, alg: JwtAlgorithm): Uint8Array {
  if (der.length === 0) {
    throw new Error('Private key DER buffer is empty.');
  }
  if (kind === 'pkcs8') {
    return der;
  }
  if (kind === 'rsa') {
    if (!alg.startsWith('RS') && !alg.startsWith('PS')) {
      throw new Error(`RSA private key (PKCS#1) cannot be used with ${alg}.`);
    }
    return wrapPkcs1RsaToPkcs8(der);
  }
  if (!alg.startsWith('ES')) {
    throw new Error(`EC private key (SEC1) cannot be used with ${alg}.`);
  }
  return wrapSec1EcToPkcs8(der, alg);
}

/**
 * Extracts PKCS#8 DER bytes from an unencrypted PKCS#8, PKCS#1 RSA, or SEC1 EC PEM private key.
 */
export function pemToPkcs8Der(pemInput: string, alg: JwtAlgorithm): Uint8Array {
  const pem = pemInput.replace(/\\n/g, '\n').trim();
  if (!pem) {
    throw new Error(`JWT algorithm ${alg} requires a PEM private key.`);
  }
  if (/BEGIN ENCRYPTED PRIVATE KEY/i.test(pem) || /Proc-Type:\s*4,\s*ENCRYPTED/i.test(pem)) {
    throw new Error('Encrypted PEM private keys require a passphrase via async signing (pemToPkcs8DerAsync).');
  }

  const pkcs8Match = pem.match(/-----BEGIN PRIVATE KEY-----([\s\S]*?)-----END PRIVATE KEY-----/i);
  if (pkcs8Match) {
    const der = decodeBase64FlexibleToBytes(pkcs8Match[1]);
    if (der.length === 0) throw new Error('PKCS#8 private key PEM is empty.');
    return normalizeDecodedDerToPkcs8('pkcs8', der, alg);
  }

  const pkcs1Match = pem.match(/-----BEGIN RSA PRIVATE KEY-----([\s\S]*?)-----END RSA PRIVATE KEY-----/i);
  if (pkcs1Match) {
    const der = decodeBase64FlexibleToBytes(pkcs1Match[1]);
    if (der.length === 0) throw new Error('PKCS#1 RSA private key PEM is empty.');
    return normalizeDecodedDerToPkcs8('rsa', der, alg);
  }

  const sec1Match = pem.match(/-----BEGIN EC PRIVATE KEY-----([\s\S]*?)-----END EC PRIVATE KEY-----/i);
  if (sec1Match) {
    const der = decodeBase64FlexibleToBytes(sec1Match[1]);
    if (der.length === 0) throw new Error('SEC1 EC private key PEM is empty.');
    return normalizeDecodedDerToPkcs8('ec', der, alg);
  }

  throw new Error('Invalid private key PEM. Expected -----BEGIN PRIVATE KEY-----, -----BEGIN RSA PRIVATE KEY-----, or -----BEGIN EC PRIVATE KEY-----.');
}

/**
 * Asynchronous counterpart to `pemToPkcs8Der` that also decrypts password-protected
 * PKCS#8 (`BEGIN ENCRYPTED PRIVATE KEY`) and legacy (`Proc-Type: 4,ENCRYPTED`) PEM private keys.
 */
export async function pemToPkcs8DerAsync(
  pemInput: string,
  alg: JwtAlgorithm,
  passphrase?: string
): Promise<Uint8Array> {
  const pem = pemInput.replace(/\\n/g, '\n').trim();
  if (!pem) {
    throw new Error(`JWT algorithm ${alg} requires a PEM private key.`);
  }
  if (/BEGIN ENCRYPTED PRIVATE KEY/i.test(pem) || /Proc-Type:\s*4,\s*ENCRYPTED/i.test(pem)) {
    const decrypted = await decryptEncryptedPemBlock(pem, passphrase);
    return normalizeDecodedDerToPkcs8(decrypted.kind, decrypted.der, alg);
  }
  return pemToPkcs8Der(pem, alg);
}

function parseJsonObject(raw: string, label: string): Record<string, unknown> {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Invalid JSON';
    throw new Error(`JWT ${label} must be valid JSON (${detail}).`, { cause: err });
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`JWT ${label} must be a JSON object.`);
  }
  return { ...(parsed as Record<string, unknown>) };
}

export function resolveJwtSettings(
  config: JwtConfig | undefined,
  resolveVariable: (input: string) => string = (s) => s
): ResolvedJwtSettings {
  const cfg = config || {};
  const rawAlgInput = resolveVariable(String(cfg.algorithm ?? 'HS256')).trim();
  const upperAlg = rawAlgInput.toUpperCase();
  const normalizedAlgKey = upperAlg === 'EDDSA' ? 'EdDSA' : upperAlg;
  if (!JWT_ALGORITHM_SET.has(normalizedAlgKey)) {
    throw new Error(`Unsupported JWT algorithm "${rawAlgInput || cfg.algorithm}".`);
  }
  const algorithm = normalizedAlgKey as JwtAlgorithm;

  const addTokenTo = cfg.addTokenTo === 'query' ? 'query' : 'header';
  const headerName = resolveVariable(String(cfg.headerName ?? '')).trim() || 'Authorization';
  const headerPrefix =
    cfg.headerPrefix !== undefined ? resolveVariable(String(cfg.headerPrefix)).trim() : 'Bearer';
  const queryParamKey = resolveVariable(String(cfg.queryParamKey ?? '')).trim() || 'token';

  const expiresRaw = cfg.expiresInSeconds;
  const expiresInSeconds =
    typeof expiresRaw === 'number' && Number.isFinite(expiresRaw) && expiresRaw > 0
      ? Math.trunc(expiresRaw)
      : undefined;

  return {
    algorithm,
    secret: resolveVariable(String(cfg.secret ?? '')),
    isSecretBase64Encoded: Boolean(cfg.isSecretBase64Encoded),
    privateKey: resolveVariable(String(cfg.privateKey ?? '')),
    privateKeyPassphrase: resolveVariable(String(cfg.privateKeyPassphrase ?? '')),
    payloadRaw: resolveVariable(String(cfg.payload ?? '')),
    headersRaw: resolveVariable(String(cfg.headers ?? '')),
    addTokenTo,
    headerName,
    headerPrefix,
    queryParamKey,
    autoIat: Boolean(cfg.autoIat),
    autoJti: Boolean(cfg.autoJti),
    expiresInSeconds,
  };
}

function getWebCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is unavailable in this environment.');
  }
  return subtle;
}

function generateJtiUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function hashNameForAlg(alg: JwtAlgorithm): 'SHA-256' | 'SHA-384' | 'SHA-512' {
  if (alg.endsWith('384')) return 'SHA-384';
  if (alg.endsWith('512')) return 'SHA-512';
  return 'SHA-256';
}

function saltLengthForPss(alg: JwtAlgorithm): number {
  if (alg === 'PS384') return 48;
  if (alg === 'PS512') return 64;
  return 32;
}

function ecNamedCurveForAlg(alg: JwtAlgorithm): 'P-256' | 'P-384' | 'P-521' {
  if (alg === 'ES384') return 'P-384';
  if (alg === 'ES512') return 'P-521';
  return 'P-256';
}

/**
 * Signs a compact JWS JWT string from the provided JwtConfig.
 */
export async function signJwtToken(params: {
  config?: JwtConfig;
  resolveVariable?: (input: string) => string;
  now?: Date;
  jtiOverride?: string;
}): Promise<{ token: string; settings: ResolvedJwtSettings }> {
  const settings = resolveJwtSettings(params.config, params.resolveVariable);
  const subtle = getWebCrypto();

  const customHeaders = parseJsonObject(settings.headersRaw, 'header');
  const payloadObj = parseJsonObject(settings.payloadRaw, 'payload');

  const nowSeconds = Math.floor((params.now || new Date()).getTime() / 1000);
  if (settings.autoIat && !Object.prototype.hasOwnProperty.call(payloadObj, 'iat')) {
    payloadObj.iat = nowSeconds;
  }
  if (
    settings.expiresInSeconds &&
    !Object.prototype.hasOwnProperty.call(payloadObj, 'exp')
  ) {
    const baseIat =
      typeof payloadObj.iat === 'number' && Number.isFinite(payloadObj.iat)
        ? Math.trunc(payloadObj.iat)
        : nowSeconds;
    payloadObj.exp = baseIat + settings.expiresInSeconds;
  }
  if (settings.autoJti && !Object.prototype.hasOwnProperty.call(payloadObj, 'jti')) {
    payloadObj.jti = params.jtiOverride || generateJtiUuid();
  }

  const headerObj: Record<string, unknown> = {
    typ: 'JWT',
    ...customHeaders,
    alg: settings.algorithm,
  };

  const encodedHeader = base64UrlEncodeUtf8(JSON.stringify(headerObj));
  const encodedPayload = base64UrlEncodeUtf8(JSON.stringify(payloadObj));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signingBytes = UTF8_ENCODER.encode(signingInput);
  const hashName = hashNameForAlg(settings.algorithm);

  let signatureBytes: ArrayBuffer;

  if (isHmacJwtAlgorithm(settings.algorithm)) {
    if (!settings.secret) {
      throw new Error(`JWT algorithm ${settings.algorithm} requires a signing secret.`);
    }
    const keyBytes = settings.isSecretBase64Encoded
      ? decodeBase64FlexibleToBytes(settings.secret)
      : UTF8_ENCODER.encode(settings.secret);
    if (keyBytes.length === 0) {
      throw new Error(`JWT algorithm ${settings.algorithm} requires a non-empty signing secret.`);
    }
    const cryptoKey = await subtle.importKey(
      'raw',
      keyBytes as unknown as BufferSource,
      { name: 'HMAC', hash: { name: hashName } },
      false,
      ['sign']
    );
    signatureBytes = await subtle.sign('HMAC', cryptoKey, signingBytes as unknown as BufferSource);
  } else {
    const pkcs8Der = await pemToPkcs8DerAsync(
      settings.privateKey,
      settings.algorithm,
      settings.privateKeyPassphrase
    );
    if (settings.algorithm === 'EdDSA') {
      try {
        const cryptoKey = await subtle.importKey(
          'pkcs8',
          pkcs8Der as unknown as BufferSource,
          { name: 'Ed25519' },
          false,
          ['sign']
        );
        signatureBytes = await subtle.sign('Ed25519', cryptoKey, signingBytes as unknown as BufferSource);
      } catch (webCryptoErr) {
        // Fallback to pure-TS RFC 8032 Ed25519 when Web Crypto rejects Ed25519 (e.g. WebKitGTK);
        // invalid key structure errors still propagate deterministically from pure-TS parser.
        if (webCryptoErr instanceof Error && /not valid|bad|invalid pkcs#8/i.test(webCryptoErr.message)) {
          throw webCryptoErr;
        }
        const rawSig = await signEd25519Pkcs8PureTs(pkcs8Der, signingBytes);
        signatureBytes = rawSig.buffer.slice(rawSig.byteOffset, rawSig.byteOffset + rawSig.byteLength) as ArrayBuffer;
      }
    } else if (settings.algorithm.startsWith('RS')) {
      const cryptoKey = await subtle.importKey(
        'pkcs8',
        pkcs8Der as unknown as BufferSource,
        { name: 'RSASSA-PKCS1-v1_5', hash: { name: hashName } },
        false,
        ['sign']
      );
      signatureBytes = await subtle.sign(
        'RSASSA-PKCS1-v1_5',
        cryptoKey,
        signingBytes as unknown as BufferSource
      );
    } else if (settings.algorithm.startsWith('PS')) {
      const cryptoKey = await subtle.importKey(
        'pkcs8',
        pkcs8Der as unknown as BufferSource,
        { name: 'RSA-PSS', hash: { name: hashName } },
        false,
        ['sign']
      );
      signatureBytes = await subtle.sign(
        { name: 'RSA-PSS', saltLength: saltLengthForPss(settings.algorithm) },
        cryptoKey,
        signingBytes as unknown as BufferSource
      );
    } else {
      const namedCurve = ecNamedCurveForAlg(settings.algorithm);
      const cryptoKey = await subtle.importKey(
        'pkcs8',
        pkcs8Der as unknown as BufferSource,
        { name: 'ECDSA', namedCurve },
        false,
        ['sign']
      );
      signatureBytes = await subtle.sign(
        { name: 'ECDSA', hash: { name: hashName } },
        cryptoKey,
        signingBytes as unknown as BufferSource
      );
    }
  }

  const encodedSig = base64UrlEncodeBytes(new Uint8Array(signatureBytes));
  return {
    token: `${signingInput}.${encodedSig}`,
    settings,
  };
}

/**
 * Signs a JWT and attaches it to the request's configured header or query parameter.
 */
export async function signJwtRequest(params: {
  url: string;
  headers: Record<string, string>;
  config?: JwtConfig;
  resolveVariable?: (input: string) => string;
  now?: Date;
  jtiOverride?: string;
}): Promise<SignedJwtRequestOutput> {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(params.url);
  } catch {
    throw new Error(`Invalid request URL for JWT signing: "${params.url}"`);
  }

  const { token, settings } = await signJwtToken({
    config: params.config,
    resolveVariable: params.resolveVariable,
    now: params.now,
    jtiOverride: params.jtiOverride,
  });

  const nextHeaders: Record<string, string> = { ...params.headers };

  if (settings.addTokenTo === 'query') {
    const targetLower = settings.queryParamKey.toLowerCase();
    for (const existingKey of Array.from(parsedUrl.searchParams.keys())) {
      if (existingKey.toLowerCase() === targetLower) {
        parsedUrl.searchParams.delete(existingKey);
      }
    }
    parsedUrl.searchParams.append(settings.queryParamKey, token);
    const finalUrl = parsedUrl.toString();
    return {
      finalUrl,
      finalHeaders: nextHeaders,
      token,
      signedAuthMeta: {
        mode: 'query',
        queryParams: [[settings.queryParamKey, token]],
        signedUrl: finalUrl,
      },
    };
  }

  const targetHeaderLower = settings.headerName.toLowerCase();
  for (const existingKey of Object.keys(nextHeaders)) {
    if (existingKey.toLowerCase() === targetHeaderLower) {
      delete nextHeaders[existingKey];
    }
  }
  const headerValue = settings.headerPrefix ? `${settings.headerPrefix} ${token}` : token;
  nextHeaders[settings.headerName] = headerValue;

  const finalUrl = parsedUrl.toString();
  return {
    finalUrl,
    finalHeaders: nextHeaders,
    token,
    signedAuthMeta: {
      mode: 'header',
      headers: { [settings.headerName]: headerValue },
      signedUrl: finalUrl,
    },
  };
}
