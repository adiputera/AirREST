import type { DigestAlgorithm, DigestAuthConfig, DigestQop } from '../types/api';

const UTF8_ENCODER = new TextEncoder();

export const DIGEST_ALGORITHMS: readonly DigestAlgorithm[] = [
  'MD5',
  'MD5-sess',
  'SHA-256',
  'SHA-256-sess',
  'SHA-512-256',
  'SHA-512-256-sess',
] as const;

const DIGEST_ALGORITHM_CANONICAL: Record<string, DigestAlgorithm> = {
  md5: 'MD5',
  'md5-sess': 'MD5-sess',
  'sha-256': 'SHA-256',
  'sha-256-sess': 'SHA-256-sess',
  'sha-512-256': 'SHA-512-256',
  'sha-512-256-sess': 'SHA-512-256-sess',
};

const DIGEST_ALGORITHM_PRIORITY: Record<DigestAlgorithm, number> = {
  'SHA-512-256': 6,
  'SHA-512-256-sess': 5,
  'SHA-256': 4,
  'SHA-256-sess': 3,
  MD5: 2,
  'MD5-sess': 1,
};

export function normalizeDigestAlgorithm(raw?: string): DigestAlgorithm | undefined {
  const key = String(raw ?? '').trim().toLowerCase();
  return DIGEST_ALGORITHM_CANONICAL[key];
}

export function normalizeDigestQop(raw?: string): DigestQop | undefined {
  const key = String(raw ?? '').trim().toLowerCase();
  if (key === 'auth' || key === 'auth-int') return key;
  return undefined;
}

// ---------------------------------------------------------------------------
// Pure RFC 1321 MD5
// ---------------------------------------------------------------------------

const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K = [
  0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee,
  0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
  0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be,
  0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
  0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa,
  0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
  0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed,
  0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
  0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c,
  0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
  0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05,
  0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
  0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039,
  0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
  0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1,
  0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
];

function rotl32(x: number, n: number): number {
  return ((x << n) | (x >>> (32 - n))) >>> 0;
}

function toHexWordLE(w: number): string {
  let out = '';
  for (let i = 0; i < 4; i += 1) {
    out += ((w >>> (i * 8)) & 0xff).toString(16).padStart(2, '0');
  }
  return out;
}

/**
 * Computes lowercase hexadecimal MD5 digest (RFC 1321).
 */
export function md5Hex(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? UTF8_ENCODER.encode(input) : input;
  const bitLen = bytes.length * 8;
  const padLen = ((56 - ((bytes.length + 1) % 64)) + 64) % 64;
  const totalLen = bytes.length + 1 + padLen + 8;
  const buf = new Uint8Array(totalLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;

  const view = new DataView(buf.buffer);
  view.setUint32(totalLen - 8, bitLen >>> 0, true);
  view.setUint32(totalLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  const M = new Uint32Array(16);
  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let j = 0; j < 16; j += 1) {
      M[j] = view.getUint32(offset + j * 4, true);
    }
    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i += 1) {
      let F: number;
      let g: number;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      F = (F + A + MD5_K[i] + M[g]) >>> 0;
      A = D;
      D = C;
      C = B;
      B = (B + rotl32(F, MD5_S[i])) >>> 0;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  return toHexWordLE(a0) + toHexWordLE(b0) + toHexWordLE(c0) + toHexWordLE(d0);
}

// ---------------------------------------------------------------------------
// Pure FIPS 180-4 SHA-512/256 (32-bit hi/lo pairs for universal ES target compatibility)
// ---------------------------------------------------------------------------

const SHA512_K_HI = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  0xca273ece, 0xd186b8c7, 0xeada7dd6, 0xf57d4f7f, 0x06f067aa, 0x0a637dc5, 0x113f9804, 0x1b710b35,
  0x28db77f5, 0x32caab7b, 0x3c9ebe0a, 0x431d67c4, 0x4cc5d4be, 0x597f299c, 0x5fcb6fab, 0x6c44198c,
]);

const SHA512_K_LO = new Uint32Array([
  0xd728ae22, 0x23ef65cd, 0xec4d3b2f, 0x8189dbbc, 0xf348b538, 0xb605d019, 0xaf194f9b, 0xda6d8118,
  0xa3030242, 0x45706fbe, 0x4ee4b28c, 0xd5ffb4e2, 0xf27b896f, 0x3b1696b1, 0x25c71235, 0xcf692694,
  0x9ef14ad2, 0x384f25e3, 0x8b8cd5b5, 0x77ac9c65, 0x592b0275, 0x6ea6e483, 0xbd41fbd4, 0x831153b5,
  0xee66dfab, 0x2db43210, 0x98fb213f, 0xbeef0ee4, 0x3da88fc2, 0x930aa725, 0xe003826f, 0x0a0e6e70,
  0x46d22ffc, 0x5c26c926, 0x5ac42aed, 0x9d95b3df, 0x8baf63de, 0x3c77b2a8, 0x47edaee6, 0x1482353b,
  0x4cf10364, 0xbc423001, 0xd0f89791, 0x0654be30, 0xd6ef5218, 0x5565a910, 0x5771202a, 0x32bbd1b8,
  0xb8d2d0c8, 0x5141ab53, 0xdf8eeb99, 0xe19b48a8, 0xc5c95a63, 0xe3418acb, 0x7763e373, 0xd6b2b8a3,
  0x5defb2fc, 0x43172f60, 0xa1f0ab72, 0x1a6439ec, 0x23631e28, 0xde82bde9, 0xb2c67915, 0xe372532b,
  0xea26619c, 0x21c0c207, 0xcde0eb1e, 0xee6ed178, 0x72176fba, 0xa2c898a6, 0xbef90dae, 0x131c471b,
  0x23047d84, 0x40c72493, 0x15c9bebc, 0x9c100d4c, 0xcb3e42b6, 0xfc657e2a, 0x3ad6faec, 0x4a475817,
]);

const SHA512_256_IV_HI = new Uint32Array([
  0x22312194, 0x9f555fa3, 0x2393b86b, 0x96387719,
  0x96283ee2, 0xbe5e1e25, 0x2b0199fc, 0x0eb72ddc,
]);

const SHA512_256_IV_LO = new Uint32Array([
  0xfc2bf72c, 0xc84c64c2, 0x6f53b151, 0x5940eabd,
  0xa88effe3, 0x53863992, 0x2c85b8aa, 0x81c52ca2,
]);

function hex32BE(n: number): string {
  return (n >>> 0).toString(16).padStart(8, '0');
}

/**
 * Computes lowercase hexadecimal SHA-512/256 digest (FIPS 180-4 Section 5.3.6.2).
 */
export function sha512_256Hex(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? UTF8_ENCODER.encode(input) : input;
  const bitLen = bytes.length * 8;
  const rem = (bytes.length + 1) % 128;
  const padLen = rem <= 112 ? 112 - rem : 240 - rem;
  const totalLen = bytes.length + 1 + padLen + 16;
  const buf = new Uint8Array(totalLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;

  const view = new DataView(buf.buffer);
  view.setUint32(totalLen - 8, Math.floor(bitLen / 0x100000000) >>> 0, false);
  view.setUint32(totalLen - 4, bitLen >>> 0, false);

  const H_hi = new Uint32Array(SHA512_256_IV_HI);
  const H_lo = new Uint32Array(SHA512_256_IV_LO);
  const W_hi = new Uint32Array(80);
  const W_lo = new Uint32Array(80);

  for (let offset = 0; offset < totalLen; offset += 128) {
    for (let t = 0; t < 16; t += 1) {
      W_hi[t] = view.getUint32(offset + t * 8, false);
      W_lo[t] = view.getUint32(offset + t * 8 + 4, false);
    }
    for (let t = 16; t < 80; t += 1) {
      const w15h = W_hi[t - 15];
      const w15l = W_lo[t - 15];
      // s0 = rotr(1) ^ rotr(8) ^ (>> 7)
      const s0h = ((w15h >>> 1) | (w15l << 31)) ^ ((w15h >>> 8) | (w15l << 24)) ^ (w15h >>> 7);
      const s0l = ((w15l >>> 1) | (w15h << 31)) ^ ((w15l >>> 8) | (w15h << 24)) ^ ((w15l >>> 7) | (w15h << 25));

      const w2h = W_hi[t - 2];
      const w2l = W_lo[t - 2];
      // s1 = rotr(19) ^ rotr(61) ^ (>> 6)  [rotr(61) == rotl(3)]
      const s1h = ((w2h >>> 19) | (w2l << 13)) ^ ((w2h << 3) | (w2l >>> 29)) ^ (w2h >>> 6);
      const s1l = ((w2l >>> 19) | (w2h << 13)) ^ ((w2l << 3) | (w2h >>> 29)) ^ ((w2l >>> 6) | (w2h << 26));

      const lo1 = ((W_lo[t - 16] >>> 0) + (s0l >>> 0)) >>> 0;
      const c1 = lo1 < (W_lo[t - 16] >>> 0) ? 1 : 0;
      const lo2 = (lo1 + (W_lo[t - 7] >>> 0)) >>> 0;
      const c2 = lo2 < lo1 ? 1 : 0;
      const lo3 = (lo2 + (s1l >>> 0)) >>> 0;
      const c3 = lo3 < lo2 ? 1 : 0;
      W_lo[t] = lo3;
      W_hi[t] = ((W_hi[t - 16] >>> 0) + (s0h >>> 0) + (W_hi[t - 7] >>> 0) + (s1h >>> 0) + c1 + c2 + c3) >>> 0;
    }

    let ah = H_hi[0], al = H_lo[0];
    let bh = H_hi[1], bl = H_lo[1];
    let ch = H_hi[2], cl = H_lo[2];
    let dh = H_hi[3], dl = H_lo[3];
    let eh = H_hi[4], el = H_lo[4];
    let fh = H_hi[5], fl = H_lo[5];
    let gh = H_hi[6], gl = H_lo[6];
    let hh = H_hi[7], hl = H_lo[7];

    for (let t = 0; t < 80; t += 1) {
      // S1 = rotr(14) ^ rotr(18) ^ rotr(41) [rotr(41) = rotr(9) on swapped]
      const S1h = (((eh >>> 14) | (el << 18)) ^ ((eh >>> 18) | (el << 14)) ^ ((el >>> 9) | (eh << 23))) >>> 0;
      const S1l = (((el >>> 14) | (eh << 18)) ^ ((el >>> 18) | (eh << 14)) ^ ((eh >>> 9) | (el << 23))) >>> 0;
      const chh = ((eh & fh) ^ (~eh & gh)) >>> 0;
      const chl = ((el & fl) ^ (~el & gl)) >>> 0;

      let t1l = ((hl >>> 0) + S1l) >>> 0;
      let carry = t1l < (hl >>> 0) ? 1 : 0;
      let t1h = ((hh >>> 0) + S1h + carry) >>> 0;
      const nl2 = (t1l + chl) >>> 0;
      carry = nl2 < t1l ? 1 : 0;
      t1l = nl2;
      t1h = (t1h + chh + carry) >>> 0;
      const nl3 = (t1l + SHA512_K_LO[t]) >>> 0;
      carry = nl3 < t1l ? 1 : 0;
      t1l = nl3;
      t1h = (t1h + SHA512_K_HI[t] + carry) >>> 0;
      const nl4 = (t1l + W_lo[t]) >>> 0;
      carry = nl4 < t1l ? 1 : 0;
      t1l = nl4;
      t1h = (t1h + W_hi[t] + carry) >>> 0;

      // S0 = rotr(28) ^ rotr(34) ^ rotr(39)
      const S0h = (((ah >>> 28) | (al << 4)) ^ ((al >>> 2) | (ah << 30)) ^ ((al >>> 7) | (ah << 25))) >>> 0;
      const S0l = (((al >>> 28) | (ah << 4)) ^ ((ah >>> 2) | (al << 30)) ^ ((ah >>> 7) | (al << 25))) >>> 0;
      const majh = ((ah & bh) ^ (ah & ch) ^ (bh & ch)) >>> 0;
      const majl = ((al & bl) ^ (al & cl) ^ (bl & cl)) >>> 0;
      const t2l = (S0l + majl) >>> 0;
      const t2h = (S0h + majh + (t2l < S0l ? 1 : 0)) >>> 0;

      hh = gh; hl = gl;
      gh = fh; gl = fl;
      fh = eh; fl = el;
      el = ((dl >>> 0) + t1l) >>> 0;
      eh = ((dh >>> 0) + t1h + (el < (dl >>> 0) ? 1 : 0)) >>> 0;
      dh = ch; dl = cl;
      ch = bh; cl = bl;
      bh = ah; bl = al;
      al = (t1l + t2l) >>> 0;
      ah = (t1h + t2h + (al < t1l ? 1 : 0)) >>> 0;
    }

    const addOut = (idx: number, xh: number, xl: number) => {
      const nl = (H_lo[idx] + xl) >>> 0;
      H_hi[idx] = (H_hi[idx] + xh + (nl < H_lo[idx] ? 1 : 0)) >>> 0;
      H_lo[idx] = nl;
    };
    addOut(0, ah, al);
    addOut(1, bh, bl);
    addOut(2, ch, cl);
    addOut(3, dh, dl);
    addOut(4, eh, el);
    addOut(5, fh, fl);
    addOut(6, gh, gl);
    addOut(7, hh, hl);
  }

  return (
    hex32BE(H_hi[0]) + hex32BE(H_lo[0]) +
    hex32BE(H_hi[1]) + hex32BE(H_lo[1]) +
    hex32BE(H_hi[2]) + hex32BE(H_lo[2]) +
    hex32BE(H_hi[3]) + hex32BE(H_lo[3])
  );
}

// ---------------------------------------------------------------------------
// SHA-256 via Web Crypto
// ---------------------------------------------------------------------------

export async function sha256Hex(input: Uint8Array | string): Promise<string> {
  const bytes = typeof input === 'string' ? UTF8_ENCODER.encode(input) : input;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  const out = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < out.length; i += 1) {
    hex += out[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function hashDigestValue(
  algorithm: DigestAlgorithm,
  input: Uint8Array | string
): Promise<string> {
  const base = algorithm.toUpperCase().replace(/-SESS$/, '');
  if (base === 'SHA-512-256') {
    return sha512_256Hex(input);
  }
  if (base === 'SHA-256') {
    return sha256Hex(input);
  }
  return md5Hex(input);
}

// ---------------------------------------------------------------------------
// WWW-Authenticate Digest Challenge Parser & Selector
// ---------------------------------------------------------------------------

export interface ParsedDigestChallenge {
  scheme: 'Digest';
  realm?: string;
  nonce?: string;
  opaque?: string;
  algorithmRaw?: string;
  algorithm?: DigestAlgorithm;
  qopOptions: string[];
  stale: boolean;
  userhash: boolean;
  charset?: string;
  domain?: string;
}

function skipWsAndCommas(input: string, idx: number): number {
  let i = idx;
  while (i < input.length && (input[i] === ' ' || input[i] === '\t' || input[i] === ',')) {
    i += 1;
  }
  return i;
}

function readToken(input: string, idx: number): { token: string; next: number } {
  let i = idx;
  while (
    i < input.length &&
    input[i] !== ' ' &&
    input[i] !== '\t' &&
    input[i] !== '=' &&
    input[i] !== ','
  ) {
    i += 1;
  }
  return { token: input.slice(idx, i), next: i };
}

function readParamValue(input: string, idx: number): { value: string; next: number } {
  let i = idx;
  while (i < input.length && (input[i] === ' ' || input[i] === '\t')) {
    i += 1;
  }
  if (i >= input.length) return { value: '', next: i };

  if (input[i] === '"') {
    i += 1;
    let out = '';
    while (i < input.length) {
      const ch = input[i];
      if (ch === '\\' && i + 1 < input.length) {
        out += input[i + 1];
        i += 2;
        continue;
      }
      if (ch === '"') {
        i += 1;
        break;
      }
      out += ch;
      i += 1;
    }
    return { value: out, next: i };
  }

  let end = i;
  while (end < input.length && input[end] !== ',') {
    end += 1;
  }
  return { value: input.slice(i, end).trim(), next: end };
}

/**
 * Parses one or more Digest challenges from a `WWW-Authenticate` header string
 * (handles multi-scheme headers like `Basic realm="...", Digest realm="...", Digest ...`).
 */
export function parseWwwAuthenticateDigest(headerValue: string | null | undefined): ParsedDigestChallenge[] {
  const raw = String(headerValue ?? '').trim();
  if (!raw) return [];

  const challenges: ParsedDigestChallenge[] = [];
  let current: Record<string, string> | null = null;
  let currentScheme = '';

  const flushCurrent = () => {
    if (!current || currentScheme !== 'digest') return;
    const rawAlg = current.algorithm;
    const normalizedAlg = rawAlg ? normalizeDigestAlgorithm(rawAlg) : 'MD5';
    const qopRaw = current.qop ?? '';
    const qopOptions = qopRaw
      .split(',')
      .map((q) => q.trim().toLowerCase())
      .filter(Boolean);
    challenges.push({
      scheme: 'Digest',
      ...(current.realm !== undefined ? { realm: current.realm } : {}),
      ...(current.nonce !== undefined ? { nonce: current.nonce } : {}),
      ...(current.opaque !== undefined ? { opaque: current.opaque } : {}),
      ...(rawAlg !== undefined ? { algorithmRaw: rawAlg } : {}),
      ...(normalizedAlg ? { algorithm: normalizedAlg } : {}),
      qopOptions,
      stale: String(current.stale ?? '').trim().toLowerCase() === 'true',
      userhash: String(current.userhash ?? '').trim().toLowerCase() === 'true',
      ...(current.charset !== undefined ? { charset: current.charset } : {}),
      ...(current.domain !== undefined ? { domain: current.domain } : {}),
    });
  };

  let i = skipWsAndCommas(raw, 0);
  while (i < raw.length) {
    const { token, next } = readToken(raw, i);
    if (!token) {
      i += 1;
      continue;
    }

    let j = next;
    while (j < raw.length && (raw[j] === ' ' || raw[j] === '\t')) {
      j += 1;
    }

    if (raw[j] === '=') {
      const { value, next: afterVal } = readParamValue(raw, j + 1);
      if (current) {
        current[token.toLowerCase()] = value;
      }
      i = skipWsAndCommas(raw, afterVal);
      continue;
    }

    // No '=' after token -> new auth scheme (e.g. Digest, Basic, Bearer)
    flushCurrent();
    currentScheme = token.toLowerCase();
    current = {};
    i = skipWsAndCommas(raw, j);
  }

  flushCurrent();
  return challenges;
}

/**
 * Selects the best matching Digest challenge from parsed server challenges.
 * Respects explicit `preferredAlgorithm` when set; otherwise picks the strongest
 * supported RFC 7616 algorithm (`SHA-512-256` > `SHA-256` > `MD5`).
 */
export function selectBestDigestChallenge(
  challenges: ParsedDigestChallenge[],
  preferredAlgorithm?: DigestAlgorithm
): ParsedDigestChallenge | null {
  const supported = challenges.filter((c) => Boolean(c.algorithm) && Boolean(c.nonce));
  if (supported.length === 0) return null;

  if (preferredAlgorithm) {
    const exact = supported.find((c) => c.algorithm === preferredAlgorithm);
    if (exact) return exact;
  }

  return [...supported].sort((a, b) => {
    const pa = a.algorithm ? DIGEST_ALGORITHM_PRIORITY[a.algorithm] ?? 0 : 0;
    const pb = b.algorithm ? DIGEST_ALGORITHM_PRIORITY[b.algorithm] ?? 0 : 0;
    return pb - pa;
  })[0];
}

// ---------------------------------------------------------------------------
// Header Construction & In-Memory Session Nonce Cache
// ---------------------------------------------------------------------------

export function generateDigestCnonce(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function formatNonceCount(ncInput: number | string | undefined): string {
  if (typeof ncInput === 'number' && Number.isFinite(ncInput) && ncInput >= 1) {
    return Math.trunc(ncInput).toString(16).padStart(8, '0');
  }
  const trimmed = String(ncInput ?? '').trim();
  if (!trimmed) return '00000001';
  if (/^[0-9a-fA-F]{1,8}$/.test(trimmed)) {
    return trimmed.toLowerCase().padStart(8, '0');
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (Number.isFinite(parsed) && parsed >= 1) {
    return parsed.toString(16).padStart(8, '0');
  }
  return '00000001';
}

function quoteDigestParam(val: string): string {
  return `"${val.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export interface BuildDigestAuthorizationInput {
  method: string;
  url: string;
  config: DigestAuthConfig;
  challenge?: ParsedDigestChallenge | null;
  bodyBytes?: Uint8Array;
  ncOverride?: number;
}

export interface BuiltDigestAuthorization {
  authorizationHeader: string;
  digestUri: string;
  realm: string;
  nonce: string;
  algorithm: DigestAlgorithm;
  qop?: DigestQop;
  nc?: string;
  cnonce?: string;
  opaque?: string;
}

export async function buildDigestAuthorizationHeader(
  input: BuildDigestAuthorizationInput
): Promise<BuiltDigestAuthorization> {
  const cfg = input.config || {};
  const ch = input.challenge;

  const username = String(cfg.username ?? '');
  const password = String(cfg.password ?? '');
  const realm = String(cfg.realm ?? '').trim() || String(ch?.realm ?? '');
  const nonce = String(cfg.nonce ?? '').trim() || String(ch?.nonce ?? '');
  if (!nonce) {
    throw new Error('Digest Auth nonce is missing.');
  }

  const algorithm: DigestAlgorithm =
    normalizeDigestAlgorithm(cfg.algorithm) ||
    ch?.algorithm ||
    'MD5';

  const explicitQop = normalizeDigestQop(cfg.qop);
  let qop: DigestQop | undefined = explicitQop;
  if (!qop && ch && ch.qopOptions.length > 0) {
    if (ch.qopOptions.includes('auth')) qop = 'auth';
    else if (ch.qopOptions.includes('auth-int')) qop = 'auth-int';
  }

  const opaque = String(cfg.opaque ?? '').trim() || ch?.opaque || undefined;
  const parsedUrl = new URL(input.url);
  const digestUri = `${parsedUrl.pathname || '/'}${parsedUrl.search || ''}`;
  const methodUpper = String(input.method || 'GET').toUpperCase();

  const isSess = algorithm.endsWith('-sess');
  const needCnonce = Boolean(qop) || isSess;
  const cnonce = needCnonce
    ? String(cfg.clientNonce ?? '').trim() || generateDigestCnonce()
    : undefined;
  const nc = qop
    ? input.ncOverride !== undefined
      ? formatNonceCount(input.ncOverride)
      : formatNonceCount(cfg.nonceCount)
    : undefined;

  let ha1 = await hashDigestValue(algorithm, `${username}:${realm}:${password}`);
  if (isSess) {
    ha1 = await hashDigestValue(algorithm, `${ha1}:${nonce}:${cnonce || ''}`);
  }

  let ha2: string;
  if (qop === 'auth-int') {
    const bodyHash = await hashDigestValue(algorithm, input.bodyBytes ?? new Uint8Array(0));
    ha2 = await hashDigestValue(algorithm, `${methodUpper}:${digestUri}:${bodyHash}`);
  } else {
    ha2 = await hashDigestValue(algorithm, `${methodUpper}:${digestUri}`);
  }

  const response = qop
    ? await hashDigestValue(algorithm, `${ha1}:${nonce}:${nc}:${cnonce}:${qop}:${ha2}`)
    : await hashDigestValue(algorithm, `${ha1}:${nonce}:${ha2}`);

  let emittedUsername = username;
  let userhashEmitted = false;
  if (ch?.userhash) {
    emittedUsername = await hashDigestValue(algorithm, `${username}:${realm}`);
    userhashEmitted = true;
  }

  const parts: string[] = [
    `username=${quoteDigestParam(emittedUsername)}`,
    `realm=${quoteDigestParam(realm)}`,
    `nonce=${quoteDigestParam(nonce)}`,
    `uri=${quoteDigestParam(digestUri)}`,
    `algorithm=${algorithm}`,
    `response=${quoteDigestParam(response)}`,
  ];

  if (qop) {
    parts.push(`qop=${qop}`);
    if (nc) parts.push(`nc=${nc}`);
    if (cnonce) parts.push(`cnonce=${quoteDigestParam(cnonce)}`);
  }
  if (opaque) {
    parts.push(`opaque=${quoteDigestParam(opaque)}`);
  }
  if (userhashEmitted) {
    parts.push('userhash=true');
  }

  return {
    authorizationHeader: `Digest ${parts.join(', ')}`,
    digestUri,
    realm,
    nonce,
    algorithm,
    ...(qop ? { qop } : {}),
    ...(nc ? { nc } : {}),
    ...(cnonce ? { cnonce } : {}),
    ...(opaque ? { opaque } : {}),
  };
}

// ---------------------------------------------------------------------------
// Bounded In-Memory Session Nonce Cache
// ---------------------------------------------------------------------------

export interface CachedDigestSession {
  key: string;
  origin: string;
  username: string;
  realm: string;
  challenge: ParsedDigestChallenge;
  nc: number;
  updatedAt: number;
}

const MAX_DIGEST_CACHE_ENTRIES = 256;
const DIGEST_CACHE_TTL_MS = 30 * 60 * 1000;
const digestSessionCache = new Map<string, CachedDigestSession>();

function makeDigestCacheKey(origin: string, username: string, realm: string): string {
  return `${origin}|${username}|${realm}`;
}

function evictExpiredEntries(now: number): void {
  for (const [k, entry] of digestSessionCache.entries()) {
    if (now - entry.updatedAt > DIGEST_CACHE_TTL_MS) {
      digestSessionCache.delete(k);
    }
  }
}

export function getCachedDigestChallenge(params: {
  origin: string;
  username: string;
  realm?: string;
  now?: number;
}): { session: CachedDigestSession; nextNc: number } | null {
  const now = params.now ?? Date.now();
  evictExpiredEntries(now);

  const realm = String(params.realm ?? '').trim();
  if (realm) {
    const exactKey = makeDigestCacheKey(params.origin, params.username, realm);
    const exact = digestSessionCache.get(exactKey);
    if (exact) {
      exact.nc += 1;
      exact.updatedAt = now;
      return { session: exact, nextNc: exact.nc };
    }
    return null;
  }

  // When config realm is blank, pick most recently updated session for (origin, username)
  let best: CachedDigestSession | null = null;
  for (const entry of digestSessionCache.values()) {
    if (entry.origin === params.origin && entry.username === params.username) {
      if (!best || entry.updatedAt > best.updatedAt) {
        best = entry;
      }
    }
  }
  if (!best) return null;
  best.nc += 1;
  best.updatedAt = now;
  return { session: best, nextNc: best.nc };
}

export function storeDigestChallenge(params: {
  origin: string;
  username: string;
  challenge: ParsedDigestChallenge;
  initialNc?: number;
  now?: number;
}): CachedDigestSession {
  const now = params.now ?? Date.now();
  evictExpiredEntries(now);

  const realm = String(params.challenge.realm ?? '');
  const key = makeDigestCacheKey(params.origin, params.username, realm);

  if (!digestSessionCache.has(key) && digestSessionCache.size >= MAX_DIGEST_CACHE_ENTRIES) {
    const oldestKey = digestSessionCache.keys().next().value;
    if (oldestKey !== undefined) {
      digestSessionCache.delete(oldestKey);
    }
  }

  const session: CachedDigestSession = {
    key,
    origin: params.origin,
    username: params.username,
    realm,
    challenge: params.challenge,
    nc: params.initialNc ?? 1,
    updatedAt: now,
  };
  digestSessionCache.set(key, session);
  return session;
}

export function evictDigestChallenge(params: {
  origin: string;
  username: string;
  realm?: string;
}): void {
  const realm = String(params.realm ?? '').trim();
  if (realm) {
    digestSessionCache.delete(makeDigestCacheKey(params.origin, params.username, realm));
    return;
  }
  for (const [k, entry] of digestSessionCache.entries()) {
    if (entry.origin === params.origin && entry.username === params.username) {
      digestSessionCache.delete(k);
    }
  }
}

export function clearDigestChallengeCache(): void {
  digestSessionCache.clear();
}
