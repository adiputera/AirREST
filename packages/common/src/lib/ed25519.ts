/**
 * Minimal zero-dependency RFC 8032 Ed25519 signer used as a universal fallback
 * on runtimes whose Web Crypto API does not yet support Ed25519 (e.g. Linux WebKitGTK).
 */

const B0 = BigInt(0);
const B1 = BigInt(1);
const B2 = BigInt(2);
const B8 = BigInt(8);
const BFF = BigInt(0xff);

const ED25519_P = (B1 << BigInt(255)) - BigInt(19);
const ED25519_L = (B1 << BigInt(252)) + BigInt('27742317777372353535851937790883648493');
const ED25519_D = BigInt('37095705934669439343138083508754565189542113879843219016388785533085940283555');
const ED25519_2D = (B2 * ED25519_D) % ED25519_P;
const ED25519_BX = BigInt('15112221349535400772501151409588531511454012693041857206046113283949847762202');
const ED25519_BY = BigInt('46316835694926478169428394003475163141307993866256225615783033603165251855960');

// ASN.1 DER OID 1.3.101.112 (id-Ed25519)
const OID_ED25519 = new Uint8Array([0x2b, 0x65, 0x70]);

interface ExtPoint {
  x: bigint;
  y: bigint;
  z: bigint;
  t: bigint;
}

const NEUTRAL_POINT: ExtPoint = { x: B0, y: B1, z: B1, t: B0 };
const BASE_POINT: ExtPoint = {
  x: ED25519_BX,
  y: ED25519_BY,
  z: B1,
  t: (ED25519_BX * ED25519_BY) % ED25519_P,
};

function mod(a: bigint, m: bigint): bigint {
  const res = a % m;
  return res >= B0 ? res : res + m;
}

function modPow(base: bigint, exp: bigint, m: bigint): bigint {
  let result = B1;
  let b = mod(base, m);
  let e = exp;
  while (e > B0) {
    if ((e & B1) === B1) {
      result = (result * b) % m;
    }
    b = (b * b) % m;
    e >>= B1;
  }
  return result;
}

function addPoints(p: ExtPoint, q: ExtPoint): ExtPoint {
  const a = mod((p.y - p.x) * (q.y - q.x), ED25519_P);
  const b = mod((p.y + p.x) * (q.y + q.x), ED25519_P);
  const c = mod(p.t * ED25519_2D * q.t, ED25519_P);
  const d = mod(B2 * p.z * q.z, ED25519_P);
  const e = mod(b - a, ED25519_P);
  const f = mod(d - c, ED25519_P);
  const g = mod(d + c, ED25519_P);
  const h = mod(b + a, ED25519_P);
  return {
    x: mod(e * f, ED25519_P),
    y: mod(g * h, ED25519_P),
    z: mod(f * g, ED25519_P),
    t: mod(e * h, ED25519_P),
  };
}

function scalarMultBase(scalar: bigint): ExtPoint {
  let acc = NEUTRAL_POINT;
  let addend = BASE_POINT;
  let k = mod(scalar, ED25519_L);
  while (k > B0) {
    if ((k & B1) === B1) {
      acc = addPoints(acc, addend);
    }
    addend = addPoints(addend, addend);
    k >>= B1;
  }
  return acc;
}

function bytesToBigIntLE(bytes: Uint8Array): bigint {
  let out = B0;
  for (let i = bytes.length - 1; i >= 0; i -= 1) {
    out = (out << B8) | BigInt(bytes[i]);
  }
  return out;
}

function bigIntToBytesLE(val: bigint, len: number): Uint8Array {
  const out = new Uint8Array(len);
  let rem = val;
  for (let i = 0; i < len; i += 1) {
    out[i] = Number(rem & BFF);
    rem >>= B8;
  }
  return out;
}

function encodePoint(pt: ExtPoint): Uint8Array {
  const zInv = modPow(pt.z, ED25519_P - B2, ED25519_P);
  const x = mod(pt.x * zInv, ED25519_P);
  const y = mod(pt.y * zInv, ED25519_P);
  const encoded = bigIntToBytesLE(y, 32);
  if ((x & B1) === B1) {
    encoded[31] |= 0x80;
  }
  return encoded;
}

async function sha512Bytes(chunks: Uint8Array[]): Promise<Uint8Array> {
  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto SHA-512 is required for Ed25519 signing.');
  }
  const digest = await subtle.digest('SHA-512', merged as unknown as BufferSource);
  return new Uint8Array(digest);
}

function readDerElement(bytes: Uint8Array, offset: number): { tag: number; start: number; end: number } {
  if (offset + 1 >= bytes.length) {
    throw new Error('Truncated ASN.1 DER element in Ed25519 private key.');
  }
  const tag = bytes[offset];
  const lenByte = bytes[offset + 1];
  let len = 0;
  let hdrLen = 2;
  if ((lenByte & 0x80) === 0) {
    len = lenByte;
  } else {
    const count = lenByte & 0x7f;
    if (count === 0 || count > 4 || offset + 2 + count > bytes.length) {
      throw new Error('Invalid ASN.1 DER length in Ed25519 private key.');
    }
    hdrLen = 2 + count;
    for (let i = 0; i < count; i += 1) {
      len = (len << 8) | bytes[offset + 2 + i];
    }
  }
  const start = offset + hdrLen;
  const end = start + len;
  if (end > bytes.length) {
    throw new Error('ASN.1 DER value out of bounds in Ed25519 private key.');
  }
  return { tag, start, end };
}

/**
 * Validates a PKCS#8 PrivateKeyInfo DER buffer as Ed25519 (OID 1.3.101.112)
 * and extracts its 32-byte private seed.
 */
export function extractEd25519SeedFromPkcs8Der(pkcs8Der: Uint8Array): Uint8Array {
  const root = readDerElement(pkcs8Der, 0);
  if (root.tag !== 0x30) {
    throw new Error('Ed25519 private key must be a valid PKCS#8 PrivateKeyInfo DER sequence.');
  }

  // Child 0: version INTEGER
  const version = readDerElement(pkcs8Der, root.start);
  if (version.tag !== 0x02) {
    throw new Error('Invalid PKCS#8 version field in Ed25519 private key.');
  }

  // Child 1: AlgorithmIdentifier SEQUENCE { algorithm OID 1.3.101.112 }
  const algSeq = readDerElement(pkcs8Der, version.end);
  if (algSeq.tag !== 0x30) {
    throw new Error('Invalid PKCS#8 AlgorithmIdentifier in Ed25519 private key.');
  }
  const algOid = readDerElement(pkcs8Der, algSeq.start);
  if (algOid.tag !== 0x06) {
    throw new Error('Missing algorithm OID in PKCS#8 Ed25519 private key.');
  }
  const oidBytes = pkcs8Der.slice(algOid.start, algOid.end);
  const matchesEd25519 =
    oidBytes.length === OID_ED25519.length &&
    oidBytes.every((b, idx) => b === OID_ED25519[idx]);
  if (!matchesEd25519) {
    throw new Error('Provided PKCS#8 private key is not an Ed25519 (OID 1.3.101.112) key.');
  }

  // Child 2: privateKey OCTET STRING wrapping CurvePrivateKey OCTET STRING (32 bytes)
  const privOctet = readDerElement(pkcs8Der, algSeq.end);
  if (privOctet.tag !== 0x04) {
    throw new Error('Missing PKCS#8 privateKey octet string in Ed25519 private key.');
  }
  const innerSlice = pkcs8Der.slice(privOctet.start, privOctet.end);
  if (innerSlice.length === 32) {
    return innerSlice;
  }
  const innerCurveKey = readDerElement(innerSlice, 0);
  if (innerCurveKey.tag !== 0x04 || innerCurveKey.end - innerCurveKey.start !== 32) {
    throw new Error('Invalid Ed25519 private key length (expected 32-byte RFC 8032 seed).');
  }
  return innerSlice.slice(innerCurveKey.start, innerCurveKey.end);
}

/**
 * Signs `message` with a 32-byte Ed25519 seed per RFC 8032 Section 5.1.6.
 */
export async function signEd25519WithSeed(
  seed: Uint8Array,
  message: Uint8Array
): Promise<Uint8Array> {
  if (seed.length !== 32) {
    throw new Error('Ed25519 private seed must be exactly 32 bytes.');
  }

  const h = await sha512Bytes([seed]);
  const sBytes = h.slice(0, 32);
  sBytes[0] &= 248;
  sBytes[31] &= 127;
  sBytes[31] |= 64;

  const s = bytesToBigIntLE(sBytes);
  const prefix = h.slice(32, 64);
  const publicKey = encodePoint(scalarMultBase(s));

  const rDigest = await sha512Bytes([prefix, message]);
  const r = mod(bytesToBigIntLE(rDigest), ED25519_L);
  const bigR = encodePoint(scalarMultBase(r));

  const kDigest = await sha512Bytes([bigR, publicKey, message]);
  const k = mod(bytesToBigIntLE(kDigest), ED25519_L);

  const bigS = mod(r + k * s, ED25519_L);
  const sig = new Uint8Array(64);
  sig.set(bigR, 0);
  sig.set(bigIntToBytesLE(bigS, 32), 32);
  return sig;
}

/**
 * Signs `message` using an Ed25519 PKCS#8 DER private key in pure TypeScript.
 */
export async function signEd25519Pkcs8PureTs(
  pkcs8Der: Uint8Array,
  message: Uint8Array
): Promise<Uint8Array> {
  const seed = extractEd25519SeedFromPkcs8Der(pkcs8Der);
  return signEd25519WithSeed(seed, message);
}
