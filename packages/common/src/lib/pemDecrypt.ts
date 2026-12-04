import { md5Hex } from './digestAuth';

/**
 * Pure-TS + Web Crypto decryption helper for password-protected PEM private keys:
 *  - PKCS#8 EncryptedPrivateKeyInfo (`BEGIN ENCRYPTED PRIVATE KEY`, PBES2 + PBKDF2 + AES-128/192/256-CBC)
 *  - Legacy OpenSSL PEM (`Proc-Type: 4,ENCRYPTED` + `DEK-Info: AES-128/192/256-CBC,...`)
 */

const UTF8_ENCODER = new TextEncoder();

interface Asn1Node {
  tag: number;
  headerEnd: number;
  valueStart: number;
  valueEnd: number;
  totalEnd: number;
}

function readAsn1(bytes: Uint8Array, offset: number): Asn1Node {
  if (offset >= bytes.length) {
    throw new Error('Invalid ASN.1 DER structure in encrypted private key.');
  }
  const tag = bytes[offset];
  if (offset + 1 >= bytes.length) {
    throw new Error('Truncated ASN.1 DER length in encrypted private key.');
  }
  const firstLen = bytes[offset + 1];
  let len = 0;
  let lenBytes = 1;
  if ((firstLen & 0x80) === 0) {
    len = firstLen;
  } else {
    const count = firstLen & 0x7f;
    if (count === 0 || count > 4 || offset + 1 + count >= bytes.length) {
      throw new Error('Unsupported ASN.1 DER length in encrypted private key.');
    }
    lenBytes = 1 + count;
    for (let i = 0; i < count; i += 1) {
      len = (len << 8) | bytes[offset + 2 + i];
    }
  }
  const valueStart = offset + 1 + lenBytes;
  const valueEnd = valueStart + len;
  if (valueEnd > bytes.length) {
    throw new Error('Truncated ASN.1 DER value in encrypted private key.');
  }
  return { tag, headerEnd: valueStart, valueStart, valueEnd, totalEnd: valueEnd };
}

function decodeOid(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  const first = bytes[0];
  const parts: number[] = [Math.floor(first / 40), first % 40];
  let val = 0;
  for (let i = 1; i < bytes.length; i += 1) {
    val = (val << 7) | (bytes[i] & 0x7f);
    if ((bytes[i] & 0x80) === 0) {
      parts.push(val);
      val = 0;
    }
  }
  return parts.join('.');
}

function decodeDerInt(bytes: Uint8Array): number {
  let val = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    val = val * 256 + bytes[i];
  }
  return val;
}

function decodeHexBytes(hex: string): Uint8Array {
  const clean = hex.trim().replace(/\s+/g, '');
  if (!/^[0-9a-fA-F]+$/.test(clean) || clean.length % 2 !== 0) {
    throw new Error('Invalid hex IV in encrypted PEM header.');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function md5RawBytes(input: Uint8Array): Uint8Array {
  return decodeHexBytes(md5Hex(input));
}

function decodeBase64Block(raw: string): Uint8Array {
  const cleaned = raw.replace(/\s+/g, '');
  if (!cleaned) return new Uint8Array(0);
  let binary: string;
  try {
    binary = atob(cleaned);
  } catch {
    throw new Error('Encrypted private key PEM contains invalid Base64.');
  }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function stripPkcs7Padding(decrypted: Uint8Array, blockSize = 16): Uint8Array {
  if (decrypted.length === 0 || decrypted.length % blockSize !== 0) {
    throw new Error('Incorrect PEM passphrase or corrupted encrypted key block.');
  }
  const pad = decrypted[decrypted.length - 1];
  if (pad < 1 || pad > blockSize) {
    throw new Error('Incorrect PEM passphrase or invalid key padding.');
  }
  for (let i = decrypted.length - pad; i < decrypted.length; i += 1) {
    if (decrypted[i] !== pad) {
      throw new Error('Incorrect PEM passphrase or invalid key padding.');
    }
  }
  return decrypted.subarray(0, decrypted.length - pad);
}

// ---------------------------------------------------------------------------
// Minimal Pure-TS AES-128 / AES-192 / AES-256 CBC Decryption Fallback
// (Web Crypto supports 128 and 256, but not 192-bit AES keys in Chromium)
// ---------------------------------------------------------------------------

const AES_SBOX = new Uint8Array([
  0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,
  0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,
  0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,
  0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,
  0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,
  0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,
  0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,
  0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,
  0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,
  0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,
  0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,
  0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,
  0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,
  0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,
  0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,
  0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16,
]);

const AES_INV_SBOX = (() => {
  const inv = new Uint8Array(256);
  for (let i = 0; i < 256; i += 1) inv[AES_SBOX[i]] = i;
  return inv;
})();

const AES_RCON = [0x00, 0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36];

function gfMul(a: number, b: number): number {
  let x = a;
  let y = b;
  let res = 0;
  for (let i = 0; i < 8; i += 1) {
    if ((y & 1) !== 0) res ^= x;
    const hi = x & 0x80;
    x = (x << 1) & 0xff;
    if (hi !== 0) x ^= 0x1b;
    y >>= 1;
  }
  return res;
}

function aesExpandKey(key: Uint8Array): { rounds: number; roundKeys: Uint8Array } {
  const nk = key.length / 4;
  const nr = nk + 6;
  const totalWords = 4 * (nr + 1);
  const w = new Uint8Array(totalWords * 4);
  w.set(key);

  const tmp = new Uint8Array(4);
  for (let i = nk; i < totalWords; i += 1) {
    tmp[0] = w[(i - 1) * 4];
    tmp[1] = w[(i - 1) * 4 + 1];
    tmp[2] = w[(i - 1) * 4 + 2];
    tmp[3] = w[(i - 1) * 4 + 3];
    if (i % nk === 0) {
      const t0 = AES_SBOX[tmp[1]] ^ AES_RCON[i / nk];
      const t1 = AES_SBOX[tmp[2]];
      const t2 = AES_SBOX[tmp[3]];
      const t3 = AES_SBOX[tmp[0]];
      tmp[0] = t0; tmp[1] = t1; tmp[2] = t2; tmp[3] = t3;
    } else if (nk > 6 && i % nk === 4) {
      tmp[0] = AES_SBOX[tmp[0]];
      tmp[1] = AES_SBOX[tmp[1]];
      tmp[2] = AES_SBOX[tmp[2]];
      tmp[3] = AES_SBOX[tmp[3]];
    }
    for (let j = 0; j < 4; j += 1) {
      w[i * 4 + j] = w[(i - nk) * 4 + j] ^ tmp[j];
    }
  }
  return { rounds: nr, roundKeys: w };
}

function aesDecryptBlock(block: Uint8Array, rounds: number, rk: Uint8Array): Uint8Array {
  const s = new Uint8Array(block);
  const addRoundKey = (round: number) => {
    const base = round * 16;
    for (let i = 0; i < 16; i += 1) s[i] ^= rk[base + i];
  };
  const invShiftRows = () => {
    const t1 = s[13]; s[13] = s[9]; s[9] = s[5]; s[5] = s[1]; s[1] = t1;
    const t2a = s[2]; const t2b = s[6]; s[2] = s[10]; s[6] = s[14]; s[10] = t2a; s[14] = t2b;
    const t3 = s[3]; s[3] = s[7]; s[7] = s[11]; s[11] = s[15]; s[15] = t3;
  };
  const invSubBytes = () => {
    for (let i = 0; i < 16; i += 1) s[i] = AES_INV_SBOX[s[i]];
  };
  const invMixColumns = () => {
    for (let c = 0; c < 4; c += 1) {
      const i = c * 4;
      const a0 = s[i], a1 = s[i + 1], a2 = s[i + 2], a3 = s[i + 3];
      s[i]     = gfMul(a0, 14) ^ gfMul(a1, 11) ^ gfMul(a2, 13) ^ gfMul(a3, 9);
      s[i + 1] = gfMul(a0, 9)  ^ gfMul(a1, 14) ^ gfMul(a2, 11) ^ gfMul(a3, 13);
      s[i + 2] = gfMul(a0, 13) ^ gfMul(a1, 9)  ^ gfMul(a2, 14) ^ gfMul(a3, 11);
      s[i + 3] = gfMul(a0, 11) ^ gfMul(a1, 13) ^ gfMul(a2, 9)  ^ gfMul(a3, 14);
    }
  };

  addRoundKey(rounds);
  for (let round = rounds - 1; round >= 1; round -= 1) {
    invShiftRows();
    invSubBytes();
    addRoundKey(round);
    invMixColumns();
  }
  invShiftRows();
  invSubBytes();
  addRoundKey(0);
  return s;
}

async function decryptAesCbc(
  keyBytes: Uint8Array,
  iv: Uint8Array,
  ciphertext: Uint8Array
): Promise<Uint8Array> {
  if (iv.length !== 16 || ciphertext.length === 0 || ciphertext.length % 16 !== 0) {
    throw new Error('Invalid AES-CBC IV or ciphertext block size in encrypted PEM.');
  }

  // Prefer native Web Crypto for 128/256-bit keys; fall back to pure-TS (also handles 192-bit)
  const subtle = globalThis.crypto?.subtle;
  if (subtle && (keyBytes.length === 16 || keyBytes.length === 32)) {
    try {
      const key = await subtle.importKey(
        'raw',
        keyBytes as unknown as BufferSource,
        { name: 'AES-CBC' },
        false,
        ['decrypt']
      );
      const plain = await subtle.decrypt(
        { name: 'AES-CBC', iv: iv as unknown as BufferSource },
        key,
        ciphertext as unknown as BufferSource
      );
      return new Uint8Array(plain);
    } catch {
      // Incorrect passphrase often triggers DOMException on padding check in Web Crypto
      throw new Error('Incorrect PEM passphrase or corrupted encrypted private key.');
    }
  }

  const { rounds, roundKeys } = aesExpandKey(keyBytes);
  const out = new Uint8Array(ciphertext.length);
  let prev = iv;
  for (let offset = 0; offset < ciphertext.length; offset += 16) {
    const block = ciphertext.subarray(offset, offset + 16);
    const decrypted = aesDecryptBlock(block, rounds, roundKeys);
    for (let i = 0; i < 16; i += 1) {
      out[offset + i] = decrypted[i] ^ prev[i];
    }
    prev = block;
  }
  return stripPkcs7Padding(out, 16);
}

// ---------------------------------------------------------------------------
// PKCS#8 EncryptedPrivateKeyInfo (PBES2) Decryption
// ---------------------------------------------------------------------------

const OID_PBES2 = '1.2.840.113549.1.5.13';
const OID_PBKDF2 = '1.2.840.113549.1.5.12';
const PBKDF2_HASH_BY_OID: Record<string, 'SHA-1' | 'SHA-256' | 'SHA-384' | 'SHA-512'> = {
  '1.2.840.113549.2.7': 'SHA-1',
  '1.2.840.113549.2.9': 'SHA-256',
  '1.2.840.113549.2.10': 'SHA-384',
  '1.2.840.113549.2.11': 'SHA-512',
};
const AES_CBC_KEYLEN_BY_OID: Record<string, number> = {
  '2.16.840.1.101.3.4.1.2': 16, // aes128-CBC
  '2.16.840.1.101.3.4.1.22': 24, // aes192-CBC
  '2.16.840.1.101.3.4.1.42': 32, // aes256-CBC
};

/**
 * Decrypts a PKCS#8 `BEGIN ENCRYPTED PRIVATE KEY` DER block into unencrypted PKCS#8 DER bytes.
 */
export async function decryptEncryptedPkcs8Der(
  encryptedDer: Uint8Array,
  passphrase: string
): Promise<Uint8Array> {
  if (!passphrase) {
    throw new Error('Encrypted PEM private key requires a Private Key Passphrase.');
  }
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API is required to decrypt PKCS#8 encrypted PEM keys.');
  }

  const root = readAsn1(encryptedDer, 0);
  if (root.tag !== 0x30) {
    throw new Error('Invalid PKCS#8 EncryptedPrivateKeyInfo structure.');
  }

  // Child 0: encryptionAlgorithm AlgorithmIdentifier
  const encAlg = readAsn1(encryptedDer, root.valueStart);
  if (encAlg.tag !== 0x30) {
    throw new Error('Invalid encryptionAlgorithm in EncryptedPrivateKeyInfo.');
  }
  const encOidNode = readAsn1(encryptedDer, encAlg.valueStart);
  const encOid = decodeOid(encryptedDer.subarray(encOidNode.valueStart, encOidNode.valueEnd));
  if (encOid !== OID_PBES2) {
    throw new Error(
      `Unsupported encrypted PKCS#8 scheme (OID ${encOid}). Re-encrypt with PBES2/AES using openssl pkcs8.`
    );
  }

  // PBES2-params SEQUENCE { keyDerivationFunc, encryptionScheme }
  const pbes2Seq = readAsn1(encryptedDer, encOidNode.totalEnd);
  if (pbes2Seq.tag !== 0x30) {
    throw new Error('Invalid PBES2 parameters in EncryptedPrivateKeyInfo.');
  }
  const kdfAlg = readAsn1(encryptedDer, pbes2Seq.valueStart);
  const kdfOidNode = readAsn1(encryptedDer, kdfAlg.valueStart);
  const kdfOid = decodeOid(encryptedDer.subarray(kdfOidNode.valueStart, kdfOidNode.valueEnd));
  if (kdfOid !== OID_PBKDF2) {
    throw new Error(`Unsupported PBES2 key derivation function (OID ${kdfOid}). Expected PBKDF2.`);
  }

  // PBKDF2-params SEQUENCE { salt OCTET STRING, iterationCount INTEGER, [keyLength], [prf] }
  const pbkdf2Seq = readAsn1(encryptedDer, kdfOidNode.totalEnd);
  const saltNode = readAsn1(encryptedDer, pbkdf2Seq.valueStart);
  if (saltNode.tag !== 0x04) {
    throw new Error('Invalid PBKDF2 salt in encrypted private key.');
  }
  const salt = encryptedDer.subarray(saltNode.valueStart, saltNode.valueEnd);

  const iterNode = readAsn1(encryptedDer, saltNode.totalEnd);
  if (iterNode.tag !== 0x02) {
    throw new Error('Invalid PBKDF2 iteration count in encrypted private key.');
  }
  const iterations = decodeDerInt(encryptedDer.subarray(iterNode.valueStart, iterNode.valueEnd));

  let explicitKeyLen: number | undefined;
  let prfHash: 'SHA-1' | 'SHA-256' | 'SHA-384' | 'SHA-512' = 'SHA-1';
  let cursor = iterNode.totalEnd;
  while (cursor < pbkdf2Seq.valueEnd) {
    const opt = readAsn1(encryptedDer, cursor);
    if (opt.tag === 0x02) {
      explicitKeyLen = decodeDerInt(encryptedDer.subarray(opt.valueStart, opt.valueEnd));
    } else if (opt.tag === 0x30) {
      const prfOidNode = readAsn1(encryptedDer, opt.valueStart);
      const prfOid = decodeOid(encryptedDer.subarray(prfOidNode.valueStart, prfOidNode.valueEnd));
      prfHash = PBKDF2_HASH_BY_OID[prfOid] || 'SHA-1';
    }
    cursor = opt.totalEnd;
  }

  // encryptionScheme SEQUENCE { algorithm OID, iv OCTET STRING }
  const cipherAlg = readAsn1(encryptedDer, kdfAlg.totalEnd);
  const cipherOidNode = readAsn1(encryptedDer, cipherAlg.valueStart);
  const cipherOid = decodeOid(encryptedDer.subarray(cipherOidNode.valueStart, cipherOidNode.valueEnd));
  const keyLen = AES_CBC_KEYLEN_BY_OID[cipherOid] ?? explicitKeyLen;
  if (!keyLen) {
    throw new Error(
      `Unsupported PBES2 cipher OID ${cipherOid}. Export encrypted key using AES-128-CBC or AES-256-CBC.`
    );
  }
  const ivNode = readAsn1(encryptedDer, cipherOidNode.totalEnd);
  if (ivNode.tag !== 0x04) {
    throw new Error('Missing AES-CBC IV in PBES2 encryptionScheme.');
  }
  const iv = encryptedDer.subarray(ivNode.valueStart, ivNode.valueEnd);

  // Child 1: encryptedData OCTET STRING
  const encDataNode = readAsn1(encryptedDer, encAlg.totalEnd);
  if (encDataNode.tag !== 0x04) {
    throw new Error('Missing encryptedData in EncryptedPrivateKeyInfo.');
  }
  const ciphertext = encryptedDer.subarray(encDataNode.valueStart, encDataNode.valueEnd);

  const baseKey = await subtle.importKey(
    'raw',
    UTF8_ENCODER.encode(passphrase) as unknown as BufferSource,
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations: Math.max(1, iterations),
      hash: prfHash,
    },
    baseKey,
    keyLen * 8
  );
  const plainDer = await decryptAesCbc(new Uint8Array(derivedBits), iv, ciphertext);
  if (plainDer.length === 0 || plainDer[0] !== 0x30) {
    throw new Error('Incorrect PEM passphrase or unsupported decrypted key format.');
  }
  return plainDer;
}

// ---------------------------------------------------------------------------
// Legacy OpenSSL Encrypted PEM (Proc-Type: 4,ENCRYPTED + DEK-Info)
// ---------------------------------------------------------------------------

function evpBytesToKeyMd5(passphrase: string, salt8: Uint8Array, keyLen: number): Uint8Array {
  const passBytes = UTF8_ENCODER.encode(passphrase);
  const derived = new Uint8Array(keyLen);
  let filled = 0;
  let prevDigest: Uint8Array<ArrayBufferLike> = new Uint8Array(0);
  while (filled < keyLen) {
    const input = new Uint8Array(prevDigest.length + passBytes.length + salt8.length);
    input.set(prevDigest, 0);
    input.set(passBytes, prevDigest.length);
    input.set(salt8, prevDigest.length + passBytes.length);
    prevDigest = md5RawBytes(input);
    const take = Math.min(prevDigest.length, keyLen - filled);
    derived.set(prevDigest.subarray(0, take), filled);
    filled += take;
  }
  return derived;
}

export interface DecryptedPemBlock {
  kind: 'pkcs8' | 'rsa' | 'ec';
  der: Uint8Array;
}

/**
 * Parses and decrypts an encrypted PEM block (either `BEGIN ENCRYPTED PRIVATE KEY`
 * or traditional `Proc-Type: 4,ENCRYPTED` RSA/EC PEM).
 */
export async function decryptEncryptedPemBlock(
  pemInput: string,
  passphrase?: string
): Promise<DecryptedPemBlock> {
  const pem = pemInput.replace(/\\n/g, '\n').trim();
  const pass = String(passphrase ?? '');

  const pkcs8EncMatch = pem.match(
    /-----BEGIN ENCRYPTED PRIVATE KEY-----([\s\S]*?)-----END ENCRYPTED PRIVATE KEY-----/i
  );
  if (pkcs8EncMatch) {
    const encDer = decodeBase64Block(pkcs8EncMatch[1]);
    const plainDer = await decryptEncryptedPkcs8Der(encDer, pass);
    return { kind: 'pkcs8', der: plainDer };
  }

  const legacyMatch = pem.match(
    /-----BEGIN (RSA|EC) PRIVATE KEY-----([\s\S]*?)-----END \1 PRIVATE KEY-----/i
  );
  if (legacyMatch && /Proc-Type:\s*4,\s*ENCRYPTED/i.test(legacyMatch[2])) {
    if (!pass) {
      throw new Error('Encrypted PEM private key requires a Private Key Passphrase.');
    }
    const dekMatch = legacyMatch[2].match(/DEK-Info:\s*([A-Z0-9-]+)\s*,\s*([0-9a-fA-F]+)/i);
    if (!dekMatch) {
      throw new Error('Unsupported legacy encrypted PEM header (missing DEK-Info).');
    }
    const cipherName = dekMatch[1].toUpperCase();
    const iv = decodeHexBytes(dekMatch[2]);
    const keyLen =
      cipherName === 'AES-128-CBC'
        ? 16
        : cipherName === 'AES-192-CBC'
          ? 24
          : cipherName === 'AES-256-CBC'
            ? 32
            : 0;
    if (!keyLen) {
      throw new Error(
        `Unsupported legacy PEM cipher "${cipherName}". Convert key with: openssl pkcs8 -topk8`
      );
    }

    const base64Body = legacyMatch[2]
      .replace(/Proc-Type:[^\r\n]*/gi, '')
      .replace(/DEK-Info:[^\r\n]*/gi, '')
      .trim();
    const ciphertext = decodeBase64Block(base64Body);
    const key = evpBytesToKeyMd5(pass, iv.subarray(0, 8), keyLen);
    const plainDer = await decryptAesCbc(key, iv, ciphertext);
    if (plainDer.length === 0 || plainDer[0] !== 0x30) {
      throw new Error('Incorrect PEM passphrase or corrupted encrypted private key.');
    }
    return {
      kind: legacyMatch[1].toUpperCase() === 'EC' ? 'ec' : 'rsa',
      der: plainDer,
    };
  }

  throw new Error('Input PEM is not an encrypted private key.');
}
