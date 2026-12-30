/**
 * Generic self-hosted release payload builder and publisher CLI.
 * Uploads are handled by the caller's chosen storage provider; this script hashes artifacts,
 * validates Tauri updater signatures, and registers metadata with POST /api/v1/internal/releases.
 *
 * @author Yusuf F. Adiputera
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { extractReleaseNotes } from './extract-release-notes.mjs';

function walkFiles(rootDir) {
  const out = [];
  if (!fs.existsSync(rootDir)) return out;
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    const fullPath = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(fullPath));
    } else if (entry.isFile()) {
      out.push(fullPath);
    }
  }
  return out;
}

export function validateTauriSignatureText(signatureText, fileName = 'artifact') {
  const trimmed = String(signatureText ?? '').trim();
  const decoded = trimmed && Buffer.from(trimmed, 'base64').toString('utf8');
  if (
    !trimmed ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed) ||
    !decoded.startsWith('untrusted comment: ') ||
    (!decoded.includes('\ntrusted comment: ') && !decoded.includes('\r\ntrusted comment: '))
  ) {
    throw new Error(`Invalid Tauri updater signature for ${fileName}`);
  }
  return trimmed;
}

function classifyReleaseFile(fileName) {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.sig')) return null;

  if (lower.endsWith('-setup.exe') || lower.endsWith('.exe')) {
    return {
      os_family: 'windows',
      platform: 'windows-x86_64',
      installer_type: 'nsis',
      arch_label: 'x64',
      supportsUpdater: true,
      visibleDefault: true,
    };
  }
  if (lower.endsWith('.msi')) {
    return {
      os_family: 'windows',
      platform: 'windows-x86_64',
      installer_type: 'msi',
      arch_label: 'x64',
      supportsUpdater: true,
      visibleDefault: true,
    };
  }
  if (lower.endsWith('.app.tar.gz')) {
    const isArm = lower.includes('aarch64') || lower.includes('arm64');
    return {
      os_family: 'macos',
      platform: isArm ? 'darwin-aarch64' : 'darwin-x86_64',
      installer_type: 'app',
      arch_label: isArm ? 'Apple Silicon' : 'Intel x64',
      supportsUpdater: true,
      visibleDefault: true,
    };
  }
  if (lower.endsWith('.dmg')) {
    const isArm = lower.includes('aarch64') || lower.includes('arm64');
    return {
      os_family: 'macos',
      platform: isArm ? 'darwin-aarch64' : 'darwin-x86_64',
      installer_type: 'dmg',
      arch_label: isArm ? 'Apple Silicon' : 'Intel x64',
      supportsUpdater: false,
      visibleDefault: true,
    };
  }
  if (lower.endsWith('.appimage')) {
    return {
      os_family: 'linux',
      platform: 'linux-x86_64',
      installer_type: 'appimage',
      arch_label: 'x64',
      supportsUpdater: true,
      visibleDefault: true,
    };
  }
  if (lower.endsWith('.deb')) {
    return {
      os_family: 'linux',
      platform: 'linux-x86_64',
      installer_type: 'deb',
      arch_label: 'x64',
      supportsUpdater: true,
      visibleDefault: true,
    };
  }
  if (lower.endsWith('.rpm')) {
    return {
      os_family: 'linux',
      platform: 'linux-x86_64',
      installer_type: 'rpm',
      arch_label: 'x64',
      supportsUpdater: true,
      visibleDefault: true,
    };
  }
  const androidMatch = /(?:^|[-_.])(arm64-v8a|arm64|armeabi-v7a|x86_64)\.apk$/i.exec(fileName);
  if (androidMatch) {
    const rawArch = androidMatch[1].toLowerCase();
    const arch = rawArch === 'arm64-v8a' ? 'arm64' : rawArch;
    return {
      os_family: 'android',
      platform: `android-${arch}`,
      installer_type: 'apk',
      arch_label: arch === 'arm64' ? 'ARM64' : arch,
      supportsUpdater: false,
      visibleDefault: true,
    };
  }
  return null;
}

const VALID_RELEASE_PUBLISH_MODES = new Set(['upsert', 'replace']);

/**
 * Validates and normalizes the release publish reconciliation mode.
 */
export function normalizeReleasePublishMode(mode = 'upsert') {
  const normalized = String(mode ?? '').trim().toLowerCase() || 'upsert';
  if (!VALID_RELEASE_PUBLISH_MODES.has(normalized)) {
    throw new Error(`Invalid release publish mode "${mode}" (expected upsert or replace).`);
  }
  return normalized;
}

/**
 * Discovers staged installer binaries and `.sig` files and constructs the backend publish payload.
 */
export function buildReleasePayload({
  dir,
  version,
  notes,
  activate = true,
  mode = 'upsert',
  publishedBy = 'ci',
  storagePrefix,
}) {
  const resolvedMode = normalizeReleasePublishMode(mode);
  const cleanVersion = String(version ?? '').trim().replace(/^(desktop-|android-)?v/, '');
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(cleanVersion)) {
    throw new Error(`Invalid semantic version: ${version}`);
  }
  const prefix = (storagePrefix ?? `releases/v${cleanVersion}`).replace(/^\/+|\/+$/g, '');
  const allFiles = walkFiles(path.resolve(dir)).sort((a, b) => a.localeCompare(b));

  const sigByBase = new Map();
  for (const filePath of allFiles) {
    if (filePath.toLowerCase().endsWith('.sig')) {
      sigByBase.set(filePath.slice(0, -4), filePath);
    }
  }

  const candidates = [];
  for (const filePath of allFiles) {
    const fileName = path.basename(filePath);
    const meta = classifyReleaseFile(fileName);
    if (!meta) continue;
    candidates.push({ filePath, fileName, meta });
  }

  if (candidates.length === 0) {
    throw new Error(`No recognized installer artifacts found under ${dir}`);
  }

  const seen = new Set();
  const assets = [];
  for (const { filePath, fileName, meta } of candidates) {
    const key = `${meta.platform}::${meta.installer_type}`;
    if (seen.has(key)) {
      throw new Error(`Duplicate artifact for ${meta.platform} (${meta.installer_type}): ${fileName}`);
    }
    seen.add(key);

    const bytes = fs.readFileSync(filePath);
    if (bytes.length <= 0) {
      throw new Error(`Empty installer artifact: ${fileName}`);
    }
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');

    const sigPath = sigByBase.get(filePath);
    let signature = null;
    if (sigPath && meta.supportsUpdater) {
      signature = validateTauriSignatureText(fs.readFileSync(sigPath, 'utf8'), fileName);
    }

    const isUpdaterArtifact = Boolean(signature && meta.supportsUpdater);
    const isDownloadVisible = meta.visibleDefault;

    assets.push({
      os_family: meta.os_family,
      platform: meta.platform,
      installer_type: meta.installer_type,
      arch_label: meta.arch_label,
      file_name: fileName,
      storage_path: `${prefix}/${fileName}`,
      ...(signature ? { signature } : {}),
      size_bytes: bytes.length,
      sha256,
      is_updater_artifact: isUpdaterArtifact,
      is_download_visible: isDownloadVisible,
    });
  }

  const resolvedNotes =
    typeof notes === 'string' && notes.trim()
      ? notes.trim()
      : extractReleaseNotes(cleanVersion);

  return {
    version: cleanVersion,
    notes: resolvedNotes,
    pub_date: new Date().toISOString(),
    published_by: publishedBy,
    activate: Boolean(activate),
    mode: resolvedMode,
    assets,
  };
}

const DEFAULT_RELEASE_JWT_ISSUER = 'airrest-release-ci';
const DEFAULT_RELEASE_JWT_AUDIENCE = 'airrest-release-publisher';
const DEFAULT_RELEASE_JWT_TTL_SECONDS = 300;
const MIN_RELEASE_JWT_TTL_SECONDS = 60;
const MAX_RELEASE_JWT_TTL_SECONDS = 900;

function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function normalizeReleaseJWTAlg(raw) {
  const lower = String(raw ?? '').trim().toLowerCase();
  if (lower === 'hs256') return 'HS256';
  if (lower === 'eddsa') return 'EdDSA';
  return String(raw ?? '').trim();
}

function normalizePEMInput(raw) {
  return String(raw ?? '').trim().replace(/\\n/g, '\n');
}

/**
 * Signs a short-lived release publisher JWT (HS256 or EdDSA/Ed25519) using Node's built-in crypto.
 */
export function signReleasePublisherJWT({
  alg,
  secret,
  privateKey,
  issuer = DEFAULT_RELEASE_JWT_ISSUER,
  audience = DEFAULT_RELEASE_JWT_AUDIENCE,
  subject,
  ttlSeconds = DEFAULT_RELEASE_JWT_TTL_SECONDS,
  nowSeconds = Math.floor(Date.now() / 1000),
}) {
  const normalizedAlg = normalizeReleaseJWTAlg(alg);
  if (normalizedAlg !== 'HS256' && normalizedAlg !== 'EdDSA') {
    throw new Error(`Unsupported RELEASE_PUBLISHER_JWT_ALG "${alg}" (expected HS256 or EdDSA).`);
  }
  const ttl = Number(ttlSeconds);
  if (!Number.isInteger(ttl) || ttl < MIN_RELEASE_JWT_TTL_SECONDS || ttl > MAX_RELEASE_JWT_TTL_SECONDS) {
    throw new Error(`RELEASE_PUBLISHER_JWT_TTL_SECONDS must be an integer between ${MIN_RELEASE_JWT_TTL_SECONDS} and ${MAX_RELEASE_JWT_TTL_SECONDS}.`);
  }
  const iss = String(issuer ?? '').trim() || DEFAULT_RELEASE_JWT_ISSUER;
  const aud = String(audience ?? '').trim() || DEFAULT_RELEASE_JWT_AUDIENCE;
  const iat = Math.floor(Number(nowSeconds));
  const exp = iat + ttl;
  const sub = subject != null ? String(subject).trim() : '';

  const header = { alg: normalizedAlg, typ: 'JWT' };
  const payload = {
    iss,
    aud,
    iat,
    exp,
    ...(sub ? { sub } : {}),
  };

  const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(payload))}`;
  let signature;
  if (normalizedAlg === 'HS256') {
    const key = String(secret ?? '');
    if (!key.trim()) {
      throw new Error('RELEASE_PUBLISHER_JWT_SECRET is required when RELEASE_PUBLISHER_JWT_ALG=HS256.');
    }
    signature = crypto.createHmac('sha256', key).update(signingInput).digest();
  } else {
    const pem = normalizePEMInput(privateKey);
    if (!pem) {
      throw new Error('RELEASE_PUBLISHER_JWT_PRIVATE_KEY is required when RELEASE_PUBLISHER_JWT_ALG=EdDSA.');
    }
    const keyObj = crypto.createPrivateKey({ key: pem, format: 'pem' });
    if (keyObj.asymmetricKeyType !== 'ed25519') {
      throw new Error('RELEASE_PUBLISHER_JWT_PRIVATE_KEY must be an Ed25519 private key.');
    }
    signature = crypto.sign(null, Buffer.from(signingInput), keyObj);
  }
  return `${signingInput}.${base64UrlEncode(signature)}`;
}

/**
 * Resolves a per-attempt token provider matching backend RELEASE_PUBLISHER_AUTH_MODE semantics.
 * In `auto` mode, JWT configuration takes precedence over a static token.
 */
export function createReleaseTokenProvider({
  mode = 'auto',
  staticToken,
  jwtAlg,
  jwtSecret,
  jwtPrivateKey,
  jwtIssuer = DEFAULT_RELEASE_JWT_ISSUER,
  jwtAudience = DEFAULT_RELEASE_JWT_AUDIENCE,
  jwtSubject,
  jwtTtlSeconds = DEFAULT_RELEASE_JWT_TTL_SECONDS,
  nowFn = () => Math.floor(Date.now() / 1000),
} = {}) {
  const normalizedMode = String(mode ?? 'auto').trim().toLowerCase() || 'auto';
  const cleanStatic = String(staticToken ?? '').trim();
  const hasJWT = Boolean(
    String(jwtAlg ?? '').trim() ||
    String(jwtSecret ?? '').trim() ||
    String(jwtPrivateKey ?? '').trim(),
  );

  let effectiveMode = normalizedMode;
  if (normalizedMode === 'auto') {
    if (hasJWT) {
      effectiveMode = 'jwt';
      if (cleanStatic) {
        console.warn('Both release publisher JWT settings and RELEASE_PUBLISHER_TOKEN are set; prioritizing JWT.');
      }
    } else if (cleanStatic) {
      effectiveMode = 'static';
    } else {
      throw new Error('Release publisher credentials are required (JWT settings or RELEASE_PUBLISHER_TOKEN).');
    }
  }

  if (effectiveMode === 'static') {
    if (!cleanStatic) {
      throw new Error('RELEASE_PUBLISHER_TOKEN is required.');
    }
    return () => cleanStatic;
  }

  if (effectiveMode === 'jwt') {
    // Validate configuration eagerly so misconfiguration fails before the first request.
    signReleasePublisherJWT({
      alg: jwtAlg,
      secret: jwtSecret,
      privateKey: jwtPrivateKey,
      issuer: jwtIssuer,
      audience: jwtAudience,
      subject: jwtSubject,
      ttlSeconds: jwtTtlSeconds,
      nowSeconds: nowFn(),
    });
    return () => signReleasePublisherJWT({
      alg: jwtAlg,
      secret: jwtSecret,
      privateKey: jwtPrivateKey,
      issuer: jwtIssuer,
      audience: jwtAudience,
      subject: jwtSubject,
      ttlSeconds: jwtTtlSeconds,
      nowSeconds: nowFn(),
    });
  }

  throw new Error(`Unsupported RELEASE_PUBLISHER_AUTH_MODE "${mode}" (expected auto, static, or jwt).`);
}

export async function publishReleasePayload({
  apiBaseUrl,
  releaseToken,
  getReleaseToken,
  auth,
  payload,
  fetchImpl = fetch,
}) {
  const base = String(apiBaseUrl ?? '').trim().replace(/\/+$/, '');
  if (!base) throw new Error('API_BASE_URL is required.');

  const resolveToken = typeof getReleaseToken === 'function'
    ? getReleaseToken
    : auth
      ? createReleaseTokenProvider(auth)
      : (() => {
        if (!releaseToken || !String(releaseToken).trim()) {
          throw new Error('RELEASE_PUBLISHER_TOKEN is required.');
        }
        const trimmed = String(releaseToken).trim();
        return () => trimmed;
      })();

  const endpoint = `${base}/api/v1/internal/releases`;
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const token = String(resolveToken() ?? '').trim();
      if (!token) throw new Error('Release token provider returned an empty token.');
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Release-Token': token,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(30_000),
      });
      const text = await response.text();
      if (response.ok) {
        return text ? JSON.parse(text) : {};
      }
      if (response.status >= 500 && attempt < 3) {
        lastError = new Error(`Backend returned ${response.status}: ${text}`);
        continue;
      }
      throw new Error(`Release registration failed (${response.status}): ${text}`);
    } catch (err) {
      lastError = err;
      if (attempt === 3) throw err;
    }
  }
  throw lastError;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    const { values } = parseArgs({
      options: {
        dir: { type: 'string' },
        version: { type: 'string' },
        'api-url': { type: 'string' },
        'published-by': { type: 'string', default: 'ci' },
        'storage-prefix': { type: 'string' },
        mode: { type: 'string', default: 'upsert' },
        draft: { type: 'boolean', default: false },
        'dry-run': { type: 'boolean', default: false },
      },
    });
    if (!values.dir) throw new Error('--dir is required.');
    const version = values.version ?? JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
    const payload = buildReleasePayload({
      dir: values.dir,
      version,
      activate: !values.draft,
      mode: values.mode,
      publishedBy: values['published-by'],
      storagePrefix: values['storage-prefix'],
    });

    if (values['dry-run']) {
      console.log(JSON.stringify(payload, null, 2));
    } else {
      const getReleaseToken = createReleaseTokenProvider({
        mode: process.env.RELEASE_PUBLISHER_AUTH_MODE ?? 'auto',
        staticToken: process.env.RELEASE_PUBLISHER_TOKEN,
        jwtAlg: process.env.RELEASE_PUBLISHER_JWT_ALG,
        jwtSecret: process.env.RELEASE_PUBLISHER_JWT_SECRET,
        jwtPrivateKey: process.env.RELEASE_PUBLISHER_JWT_PRIVATE_KEY,
        jwtIssuer: process.env.RELEASE_PUBLISHER_JWT_ISSUER,
        jwtAudience: process.env.RELEASE_PUBLISHER_JWT_AUDIENCE,
        jwtSubject: process.env.RELEASE_PUBLISHER_JWT_SUB ?? values['published-by'],
        jwtTtlSeconds: process.env.RELEASE_PUBLISHER_JWT_TTL_SECONDS
          ? Number(process.env.RELEASE_PUBLISHER_JWT_TTL_SECONDS)
          : DEFAULT_RELEASE_JWT_TTL_SECONDS,
      });
      const result = await publishReleasePayload({
        apiBaseUrl: values['api-url'] ?? process.env.API_BASE_URL,
        getReleaseToken,
        payload,
      });
      console.log(`Registered release v${payload.version} (${payload.assets.length} assets): ${JSON.stringify(result?.data?.id ?? 'ok')}`);
    }
  } catch (error) {
    console.error(`Release publish failed: ${error.message}`);
    process.exitCode = 1;
  }
}
