import type { AwsV4Config, FormDataItem } from '../types/api';

const UTF8_ENCODER = new TextEncoder();

export const EMPTY_PAYLOAD_SHA256 =
  'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

export interface SignedAwsV4Output {
  finalUrl: string;
  finalHeaders: Record<string, string>;
  signedAuthMeta: {
    mode: 'header' | 'query';
    headers?: Record<string, string>;
    queryParams?: Array<[string, string]>;
    signedUrl: string;
  };
}

export interface DeterministicMultipartPayload {
  bytes: Uint8Array;
  contentType: string;
}

const AWS_REGION_PATTERN = /^[a-z]{2}(?:-[a-z]+)+-\d+$/;

/**
 * Best-effort region and service inference from standard `*.amazonaws.com` hostnames.
 * Falls back to Postman defaults (`us-east-1`, `execute-api`) when absent.
 */
export function inferAwsRegionAndService(rawUrl: string): { region: string; service: string } {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (!host.endsWith('.amazonaws.com')) {
      return { region: 'us-east-1', service: 'execute-api' };
    }

    const prefix = host.slice(0, -'.amazonaws.com'.length);
    const labels = prefix.split('.').filter(Boolean);

    // Legacy global S3 endpoints (`s3.amazonaws.com`, `<bucket>.s3.amazonaws.com`)
    if (labels.length === 1 && labels[0] === 's3') {
      return { region: 'us-east-1', service: 's3' };
    }
    if (labels.length >= 2 && labels[labels.length - 1] === 's3') {
      return { region: 'us-east-1', service: 's3' };
    }

    // Legacy dashed S3 (`s3-us-west-2.amazonaws.com`, `<bucket>.s3-ap-southeast-1.amazonaws.com`)
    const lastLabel = labels[labels.length - 1] || '';
    if (lastLabel.startsWith('s3-') && AWS_REGION_PATTERN.test(lastLabel.slice(3))) {
      return { region: 's3-' === lastLabel.slice(0, 3) ? lastLabel.slice(3) : 'us-east-1', service: 's3' };
    }

    // Standard regional (`<service>.<region>.amazonaws.com` or `<id>.<service>.<region>.amazonaws.com`)
    if (labels.length >= 2) {
      const maybeRegion = labels[labels.length - 1];
      if (AWS_REGION_PATTERN.test(maybeRegion)) {
        const svcCandidate = labels[labels.length - 2];
        // Handle S3 dualstack / website patterns (`s3.dualstack.<region>` / `s3-website.<region>`)
        if (svcCandidate === 'dualstack' && labels[labels.length - 3] === 's3') {
          return { region: maybeRegion, service: 's3' };
        }
        if (svcCandidate.startsWith('s3-website') || svcCandidate === 's3-accelerate') {
          return { region: maybeRegion, service: 's3' };
        }
        return { region: maybeRegion, service: svcCandidate || 'execute-api' };
      }
    }
  } catch {
    // fallback below
  }
  return { region: 'us-east-1', service: 'execute-api' };
}

export function resolveAwsV4Settings(
  config: AwsV4Config | undefined,
  rawUrl: string,
  resolveVar: (input: string) => string = (s) => s,
): {
  accessKey: string;
  secretKey: string;
  region: string;
  service: string;
  sessionToken: string;
  addAuthDataToQuery: boolean;
  expires: number;
} {
  const inferred = inferAwsRegionAndService(rawUrl);
  const accessKey = resolveVar(String(config?.accessKey ?? '')).trim();
  const secretKey = resolveVar(String(config?.secretKey ?? ''));
  const explicitRegion = resolveVar(String(config?.region ?? '')).trim();
  const explicitService = resolveVar(String(config?.service ?? '')).trim();
  const sessionToken = resolveVar(String(config?.sessionToken ?? '')).trim();
  const rawExpires = typeof config?.expires === 'number' && Number.isFinite(config.expires)
    ? Math.trunc(config.expires)
    : 300;
  const expires = Math.max(1, Math.min(604800, rawExpires));

  return {
    accessKey,
    secretKey,
    region: explicitRegion || inferred.region,
    service: (explicitService || inferred.service).toLowerCase(),
    sessionToken,
    addAuthDataToQuery: config?.addAuthDataToQuery === true,
    expires,
  };
}

/**
 * Strict RFC 3986 URI component encoding matching AWS Signature v4 specification.
 */
export function encodeSigV4Component(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function safeDecodeURIComponent(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function normalizeDotSegments(segments: string[], hadTrailingSlash: boolean): { segments: string[]; trailingSlash: boolean } {
  const stack: string[] = [];
  let endsWithDot = false;
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (seg === '' || seg === '.') {
      if (i === segments.length - 1 && seg === '.') endsWithDot = true;
      continue;
    }
    if (seg === '..') {
      stack.pop();
      if (i === segments.length - 1) endsWithDot = true;
      continue;
    }
    endsWithDot = false;
    stack.push(seg);
  }
  return {
    segments: stack,
    trailingSlash: hadTrailingSlash || endsWithDot || stack.length === 0,
  };
}

export function buildCanonicalUri(rawPathname: string, service: string): string {
  const cleanPath = rawPathname && rawPathname.startsWith('/') ? rawPathname : `/${rawPathname || ''}`;
  if (cleanPath === '/') return '/';

  const isS3 = service.toLowerCase() === 's3';
  const hadTrailingSlash = cleanPath.endsWith('/');
  const rawSegments = cleanPath.slice(1).split('/');
  if (hadTrailingSlash && rawSegments[rawSegments.length - 1] === '') {
    rawSegments.pop();
  }

  if (isS3) {
    // S3 never normalizes dot-segments and single-encodes URI segments
    const encoded = rawSegments.map((seg) => encodeSigV4Component(safeDecodeURIComponent(seg)));
    return `/${encoded.join('/')}${hadTrailingSlash ? '/' : ''}`;
  }

  const normalized = normalizeDotSegments(rawSegments, hadTrailingSlash);
  if (normalized.segments.length === 0) return '/';
  // Non-S3 AWS services double-encode URI path segments per SigV4 specification
  const encoded = normalized.segments.map((seg) =>
    encodeSigV4Component(encodeSigV4Component(safeDecodeURIComponent(seg))),
  );
  return `/${encoded.join('/')}${normalized.trailingSlash ? '/' : ''}`;
}

export function buildCanonicalQueryString(entries: Array<[string, string]>): string {
  if (entries.length === 0) return '';
  const encoded = entries.map(([k, v]): [string, string] => [
    encodeSigV4Component(k),
    encodeSigV4Component(v),
  ]);
  encoded.sort((a, b) => {
    if (a[0] < b[0]) return -1;
    if (a[0] > b[0]) return 1;
    if (a[1] < b[1]) return -1;
    if (a[1] > b[1]) return 1;
    return 0;
  });
  return encoded.map(([k, v]) => `${k}=${v}`).join('&');
}

export function formatAmzDate(now: Date): { amzDate: string; dateStamp: string } {
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const year = now.getUTCFullYear();
  const month = pad2(now.getUTCMonth() + 1);
  const day = pad2(now.getUTCDate());
  const hour = pad2(now.getUTCHours());
  const min = pad2(now.getUTCMinutes());
  const sec = pad2(now.getUTCSeconds());
  const dateStamp = `${year}${month}${day}`;
  return {
    dateStamp,
    amzDate: `${dateStamp}T${hour}${min}${sec}Z`,
  };
}

function normalizeHeaderValue(raw: string): string {
  return String(raw ?? '').trim().replace(/\s+/g, ' ');
}

function isSafeSignableHeader(lowerName: string): boolean {
  return (
    lowerName === 'host' ||
    lowerName === 'content-type' ||
    lowerName === 'x-amz-date' ||
    lowerName === 'x-amz-security-token' ||
    lowerName === 'x-amz-content-sha256' ||
    lowerName.startsWith('x-amz-')
  );
}

function getWebCryptoSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto SubtleCrypto API is unavailable for AWS Signature v4 signing.');
  }
  return subtle;
}

function bytesToHex(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let out = '';
  for (let i = 0; i < view.length; i += 1) {
    out += view[i].toString(16).padStart(2, '0');
  }
  return out;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  if (bytes.byteLength === 0) return EMPTY_PAYLOAD_SHA256;
  const subtle = getWebCryptoSubtle();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await subtle.digest('SHA-256', copy.buffer);
  return bytesToHex(digest);
}

async function hmacSha256(keyBytes: Uint8Array, message: string): Promise<Uint8Array> {
  const subtle = getWebCryptoSubtle();
  const keyCopy = new Uint8Array(keyBytes.byteLength);
  keyCopy.set(keyBytes);
  const msgBytes = UTF8_ENCODER.encode(message);
  const msgCopy = new Uint8Array(msgBytes.byteLength);
  msgCopy.set(msgBytes);
  const cryptoKey = await subtle.importKey(
    'raw',
    keyCopy.buffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await subtle.sign('HMAC', cryptoKey, msgCopy.buffer);
  return new Uint8Array(sig);
}

async function deriveSigningKey(
  secretKey: string,
  dateStamp: string,
  region: string,
  service: string,
): Promise<Uint8Array> {
  const kDate = await hmacSha256(UTF8_ENCODER.encode(`AWS4${secretKey}`), dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  return hmacSha256(kService, 'aws4_request');
}

function concatUint8Arrays(chunks: readonly Uint8Array[]): Uint8Array {
  const totalLen = chunks.reduce((acc, c) => acc + c.byteLength, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function sanitizeMultipartQuotedText(input: string): string {
  return String(input ?? '').replace(/[\r\n"]/g, '_');
}

/**
 * Serializes `form-data` rows into wire-exact multipart/form-data bytes with a deterministic
 * boundary so AWS SigV4 computes the exact payload SHA-256 hash before transmission.
 */
export async function buildDeterministicMultipartBody(
  items: readonly FormDataItem[],
  resolveVar: (input: string) => string,
  boundaryOverride?: string,
): Promise<DeterministicMultipartPayload> {
  const activeItems = (items || []).filter(
    (item) => item && item.enabled && String(item.key ?? '').trim() !== '',
  );
  let randHex = '';
  if (!boundaryOverride) {
    const rand = new Uint8Array(8);
    if (globalThis.crypto?.getRandomValues) {
      globalThis.crypto.getRandomValues(rand);
    } else {
      for (let i = 0; i < rand.length; i += 1) rand[i] = Math.floor(Math.random() * 256);
    }
    randHex = bytesToHex(rand);
  }
  const boundary = boundaryOverride || `----AirRESTSigV4Boundary${randHex}`;
  const chunks: Uint8Array[] = [];

  for (const item of activeItems) {
    const itemKey = sanitizeMultipartQuotedText(resolveVar(String(item.key).trim()));
    const explicitContentType = item.contentType
      ? sanitizeMultipartQuotedText(resolveVar(item.contentType)).trim()
      : '';
    if (item.type === 'file') {
      if (!(item.file instanceof Blob)) {
        throw new Error(`Attachment for “${item.key || item.fileName || 'unnamed field'}” must be selected again.`);
      }
      const fileName = sanitizeMultipartQuotedText(item.file.name || item.fileName || 'file.bin');
      const mimeType = explicitContentType || item.file.type || 'application/octet-stream';
      const header = `--${boundary}\r\nContent-Disposition: form-data; name="${itemKey}"; filename="${fileName}"\r\nContent-Type: ${mimeType}\r\n\r\n`;
      chunks.push(UTF8_ENCODER.encode(header));
      chunks.push(new Uint8Array(await item.file.arrayBuffer()));
      chunks.push(UTF8_ENCODER.encode('\r\n'));
    } else {
      const value = resolveVar(String(item.value ?? ''));
      const contentTypeLine = explicitContentType ? `Content-Type: ${explicitContentType}\r\n` : '';
      const header = `--${boundary}\r\nContent-Disposition: form-data; name="${itemKey}"\r\n${contentTypeLine}\r\n`;
      chunks.push(UTF8_ENCODER.encode(header));
      chunks.push(UTF8_ENCODER.encode(value));
      chunks.push(UTF8_ENCODER.encode('\r\n'));
    }
  }

  chunks.push(UTF8_ENCODER.encode(`--${boundary}--\r\n`));
  return {
    bytes: concatUint8Arrays(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

export async function bodyPayloadToUint8Array(payload: unknown): Promise<Uint8Array> {
  if (payload === undefined || payload === null) {
    return new Uint8Array(0);
  }
  if (typeof payload === 'string') {
    return UTF8_ENCODER.encode(payload);
  }
  if (payload instanceof Uint8Array) {
    return payload;
  }
  if (payload instanceof ArrayBuffer) {
    return new Uint8Array(payload);
  }
  if (typeof Blob !== 'undefined' && payload instanceof Blob) {
    return new Uint8Array(await payload.arrayBuffer());
  }
  return UTF8_ENCODER.encode(String(payload));
}

function findHeaderKeyCaseInsensitive(headers: Record<string, string>, lowerTarget: string): string | undefined {
  return Object.keys(headers).find((k) => k.toLowerCase() === lowerTarget);
}

/**
 * Signs an outgoing HTTP request using AWS Signature Version 4.
 * Supports Header mode (`Authorization: AWS4-HMAC-SHA256 ...`) and URL Query mode (`X-Amz-Signature=...`).
 */
export async function signAwsV4Request(params: {
  method: string;
  url: string;
  headers: Record<string, string>;
  bodyBytes?: Uint8Array;
  config?: AwsV4Config;
  resolveVariable?: (input: string) => string;
  now?: Date;
}): Promise<SignedAwsV4Output> {
  const resolveVar = params.resolveVariable || ((s) => s);
  const settings = resolveAwsV4Settings(params.config, params.url, resolveVar);
  if (!settings.accessKey || !settings.secretKey) {
    throw new Error('AWS Signature v4 requires both Access Key and Secret Key.');
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(params.url);
  } catch {
    throw new Error(`Invalid request URL for AWS Signature v4 signing: "${params.url}"`);
  }

  const method = String(params.method || 'GET').toUpperCase();
  const { amzDate, dateStamp } = formatAmzDate(params.now || new Date());
  const credentialScope = `${dateStamp}/${settings.region}/${settings.service}/aws4_request`;
  const nextHeaders: Record<string, string> = { ...params.headers };

  // Strip conflicting case-insensitive Auth headers before re-signing
  for (const existingKey of Object.keys(nextHeaders)) {
    const lower = existingKey.toLowerCase();
    if (lower === 'authorization' || lower === 'x-amz-date' || lower === 'x-amz-security-token') {
      delete nextHeaders[existingKey];
    }
  }

  const hostValue = parsedUrl.host.toLowerCase();
  const isS3 = settings.service === 's3';
  const bodyBytes = params.bodyBytes || new Uint8Array(0);
  const explicitContentShaKey = findHeaderKeyCaseInsensitive(nextHeaders, 'x-amz-content-sha256');
  const computedPayloadHash = await sha256Hex(bodyBytes);

  if (!settings.addAuthDataToQuery) {
    const contentSha256 = explicitContentShaKey
      ? normalizeHeaderValue(nextHeaders[explicitContentShaKey]) || computedPayloadHash
      : computedPayloadHash;

    if (!explicitContentShaKey) {
      nextHeaders['X-Amz-Content-Sha256'] = contentSha256;
    }
    nextHeaders['X-Amz-Date'] = amzDate;
    if (settings.sessionToken) {
      nextHeaders['X-Amz-Security-Token'] = settings.sessionToken;
    }

    const signMap = new Map<string, string[]>();
    const addSignHeader = (name: string, value: string) => {
      const lower = name.toLowerCase();
      if (!isSafeSignableHeader(lower)) return;
      const list = signMap.get(lower) || [];
      list.push(normalizeHeaderValue(value));
      signMap.set(lower, list);
    };
    addSignHeader('host', hostValue);
    for (const [k, v] of Object.entries(nextHeaders)) {
      addSignHeader(k, v);
    }

    const sortedHeaderNames = Array.from(signMap.keys()).sort();
    const canonicalHeaders = sortedHeaderNames
      .map((name) => `${name}:${(signMap.get(name) || []).join(',')}\n`)
      .join('');
    const signedHeadersStr = sortedHeaderNames.join(';');

    const queryEntries: Array<[string, string]> = [];
    parsedUrl.searchParams.forEach((v, k) => queryEntries.push([k, v]));

    const canonicalRequest = [
      method,
      buildCanonicalUri(parsedUrl.pathname, settings.service),
      buildCanonicalQueryString(queryEntries),
      canonicalHeaders,
      signedHeadersStr,
      contentSha256,
    ].join('\n');

    const canonicalReqHash = await sha256Hex(UTF8_ENCODER.encode(canonicalRequest));
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      canonicalReqHash,
    ].join('\n');

    const signingKey = await deriveSigningKey(settings.secretKey, dateStamp, settings.region, settings.service);
    const signature = bytesToHex(await hmacSha256(signingKey, stringToSign));

    const authHeaderValue =
      `AWS4-HMAC-SHA256 Credential=${settings.accessKey}/${credentialScope}, ` +
      `SignedHeaders=${signedHeadersStr}, Signature=${signature}`;
    nextHeaders.Authorization = authHeaderValue;

    const signedHeadersOnly: Record<string, string> = {
      Authorization: authHeaderValue,
      'X-Amz-Date': amzDate,
      [explicitContentShaKey || 'X-Amz-Content-Sha256']: contentSha256,
      ...(settings.sessionToken ? { 'X-Amz-Security-Token': settings.sessionToken } : {}),
    };

    return {
      finalUrl: parsedUrl.toString(),
      finalHeaders: nextHeaders,
      signedAuthMeta: {
        mode: 'header',
        headers: signedHeadersOnly,
        signedUrl: parsedUrl.toString(),
      },
    };
  }

  // URL Query mode (Presigned URL)
  // Resolve X-Amz-Expires preferring user's explicit query param if valid
  let expires = settings.expires;
  const userExpiresRaw = parsedUrl.searchParams.get('X-Amz-Expires') ?? parsedUrl.searchParams.get('x-amz-expires');
  if (userExpiresRaw && /^\d+$/.test(userExpiresRaw.trim())) {
    const parsedNum = Number(userExpiresRaw.trim());
    if (Number.isFinite(parsedNum) && parsedNum >= 1 && parsedNum <= 604800) {
      expires = parsedNum;
    }
  }

  const signMap = new Map<string, string[]>();
  signMap.set('host', [hostValue]);
  for (const [k, v] of Object.entries(nextHeaders)) {
    const lower = k.toLowerCase();
    if (lower !== 'host' && isSafeSignableHeader(lower)) {
      const list = signMap.get(lower) || [];
      list.push(normalizeHeaderValue(v));
      signMap.set(lower, list);
    }
  }

  const sortedHeaderNames = Array.from(signMap.keys()).sort();
  const canonicalHeaders = sortedHeaderNames
    .map((name) => `${name}:${(signMap.get(name) || []).join(',')}\n`)
    .join('');
  const signedHeadersStr = sortedHeaderNames.join(';');

  const sigQueryKeys = new Set([
    'x-amz-algorithm',
    'x-amz-credential',
    'x-amz-date',
    'x-amz-expires',
    'x-amz-signedheaders',
    'x-amz-security-token',
    'x-amz-signature',
  ]);
  const baseQueryEntries: Array<[string, string]> = [];
  parsedUrl.searchParams.forEach((v, k) => {
    if (!sigQueryKeys.has(k.toLowerCase())) {
      baseQueryEntries.push([k, v]);
    }
  });

  const authQueryParams: Array<[string, string]> = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${settings.accessKey}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expires)],
    ['X-Amz-SignedHeaders', signedHeadersStr],
  ];
  if (settings.sessionToken) {
    authQueryParams.push(['X-Amz-Security-Token', settings.sessionToken]);
  }

  const canonicalQuery = buildCanonicalQueryString([...baseQueryEntries, ...authQueryParams]);
  const payloadHash = isS3
    ? (explicitContentShaKey ? normalizeHeaderValue(nextHeaders[explicitContentShaKey]) || 'UNSIGNED-PAYLOAD' : 'UNSIGNED-PAYLOAD')
    : computedPayloadHash;

  const canonicalRequest = [
    method,
    buildCanonicalUri(parsedUrl.pathname, settings.service),
    canonicalQuery,
    canonicalHeaders,
    signedHeadersStr,
    payloadHash,
  ].join('\n');

  const canonicalReqHash = await sha256Hex(UTF8_ENCODER.encode(canonicalRequest));
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    canonicalReqHash,
  ].join('\n');

  const signingKey = await deriveSigningKey(settings.secretKey, dateStamp, settings.region, settings.service);
  const signature = bytesToHex(await hmacSha256(signingKey, stringToSign));

  const finalQueryParams: Array<[string, string]> = [
    ...authQueryParams,
    ['X-Amz-Signature', signature],
  ];

  // Rewrite search cleanly preserving non-auth params + signed SigV4 params
  const preservedNonAuthKeys = new Set(baseQueryEntries.map(([k]) => k));
  for (const key of Array.from(parsedUrl.searchParams.keys())) {
    if (!preservedNonAuthKeys.has(key) || sigQueryKeys.has(key.toLowerCase())) {
      parsedUrl.searchParams.delete(key);
    }
  }
  for (const [k, v] of finalQueryParams) {
    parsedUrl.searchParams.append(k, v);
  }

  return {
    finalUrl: parsedUrl.toString(),
    finalHeaders: nextHeaders,
    signedAuthMeta: {
      mode: 'query',
      queryParams: finalQueryParams,
      signedUrl: parsedUrl.toString(),
    },
  };
}
