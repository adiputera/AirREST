import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export const DEFAULT_TAURI_CONFIG_PATH = 'apps/native/src-tauri/tauri.conf.json';

/**
 * Validates that a Tauri updater public key is a non-empty base64-encoded minisign public key.
 */
export function validateUpdaterPublicKey(rawPubkey) {
  if (typeof rawPubkey !== 'string' || !rawPubkey.trim()) {
    throw new Error('TAURI_UPDATER_PUBLIC_KEY is required.');
  }
  const trimmed = rawPubkey.trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed)) {
    throw new Error('TAURI_UPDATER_PUBLIC_KEY must be a valid base64 string.');
  }
  const decoded = Buffer.from(trimmed, 'base64').toString('utf8');
  const lines = decoded.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!decoded.startsWith('untrusted comment: ') || lines.length < 2) {
    throw new Error('TAURI_UPDATER_PUBLIC_KEY must decode to a valid minisign public key.');
  }
  return trimmed;
}

/**
 * Validates a single Tauri updater endpoint URL while preserving template placeholders
 * such as `{{target}}`, `{{arch}}`, and `{{current_version}}`.
 */
export function validateUpdaterEndpoint(rawEndpoint) {
  if (typeof rawEndpoint !== 'string' || !rawEndpoint.trim()) {
    throw new Error('Updater endpoint cannot be empty.');
  }
  const trimmed = rawEndpoint.trim();
  if (/\s/.test(trimmed) || trimmed.includes('#')) {
    throw new Error(`Invalid updater endpoint (whitespace or fragment not allowed): ${trimmed}`);
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid updater endpoint URL: ${trimmed}`);
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hash) {
    throw new Error(`Updater endpoint must use HTTPS without credentials or fragment: ${trimmed}`);
  }
  return trimmed;
}

/**
 * Parses comma-separated Tauri updater endpoints when provided.
 */
export function parseUpdaterEndpoints(rawEndpoints) {
  if (rawEndpoints === undefined || rawEndpoints === null) return undefined;
  const trimmed = String(rawEndpoints).trim();
  if (!trimmed) return undefined;
  const parts = trimmed.split(',').map((item) => item.trim());
  if (parts.some((item) => item.length === 0)) {
    throw new Error('TAURI_UPDATER_ENDPOINT cannot contain empty entries.');
  }
  return parts.map(validateUpdaterEndpoint);
}

/**
 * Updates `tauri.conf.json` in place with updater public key, artifacts flag, and optional endpoints.
 */
export function configureTauriUpdater({
  pubkey,
  endpoints,
  configPath = DEFAULT_TAURI_CONFIG_PATH,
} = {}) {
  const validatedPubkey = validateUpdaterPublicKey(pubkey);
  const parsedEndpoints = typeof endpoints === 'string'
    ? parseUpdaterEndpoints(endpoints)
    : Array.isArray(endpoints)
    ? endpoints.map(validateUpdaterEndpoint)
    : undefined;

  const resolvedPath = path.resolve(configPath);
  const conf = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
  conf.bundle ??= {};
  conf.bundle.createUpdaterArtifacts = true;
  conf.plugins ??= {};
  conf.plugins.updater ??= {};
  conf.plugins.updater.pubkey = validatedPubkey;
  if (parsedEndpoints && parsedEndpoints.length > 0) {
    conf.plugins.updater.endpoints = parsedEndpoints;
  }

  fs.writeFileSync(resolvedPath, `${JSON.stringify(conf, null, 2)}\n`, 'utf8');
  return conf;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    const { values } = parseArgs({
      options: {
        pubkey: { type: 'string' },
        endpoints: { type: 'string' },
        config: { type: 'string', default: DEFAULT_TAURI_CONFIG_PATH },
      },
    });
    const pubkey = values.pubkey ?? process.env.TAURI_UPDATER_PUBLIC_KEY;
    const endpoints = values.endpoints ?? process.env.TAURI_UPDATER_ENDPOINT;
    const updated = configureTauriUpdater({
      pubkey,
      endpoints,
      configPath: values.config,
    });
    console.log(
      `Configured updater in ${values.config} (endpoints: ${updated.plugins.updater.endpoints?.length ?? 0})`,
    );
  } catch (error) {
    console.error(`Failed to configure Tauri updater: ${error.message}`);
    process.exitCode = 1;
  }
}
