import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import {
  configureTauriUpdater,
  parseUpdaterEndpoints,
  validateUpdaterEndpoint,
  validateUpdaterPublicKey,
} from './configure-tauri-updater.mjs';

const validPubkey = Buffer.from(
  'untrusted comment: minisign public key 1234567890ABCDEF\nRWT1234567890abcdef1234567890abcdef1234567890abcdef1234',
  'utf8',
).toString('base64');

function createTempConfig(initial) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'airrest-tauri-updater-'));
  const filePath = path.join(dir, 'tauri.conf.json');
  fs.writeFileSync(filePath, JSON.stringify(initial, null, 2));
  return {
    dir,
    filePath,
    cleanup() {
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

test('validateUpdaterPublicKey accepts base64 minisign key and rejects malformed keys', () => {
  assert.equal(validateUpdaterPublicKey(`  ${validPubkey}  `), validPubkey);

  for (const bad of ['', '   ', 'not-base64!', Buffer.from('missing header\nRWkey').toString('base64'), Buffer.from('untrusted comment: only-one-line').toString('base64')]) {
    assert.throws(() => validateUpdaterPublicKey(bad));
  }
});

test('validateUpdaterEndpoint enforces HTTPS and preserves Tauri placeholder tokens verbatim', () => {
  const templated = 'https://hub.example.com/api/v1/releases/desktop/latest.json?target={{target}}&arch={{arch}}&v={{current_version}}';
  assert.equal(validateUpdaterEndpoint(` ${templated} `), templated);
  assert.deepEqual(
    parseUpdaterEndpoints(`${templated}, https://mirror.example.com/{{target}}/latest.json`),
    [templated, 'https://mirror.example.com/{{target}}/latest.json'],
  );
  assert.equal(parseUpdaterEndpoints(''), undefined);

  for (const bad of [
    'http://hub.example.com/latest.json',
    'https://user:pass@hub.example.com/latest.json',
    'https://hub.example.com/latest.json#frag',
    'https://hub.example.com/latest json',
    'not-a-url',
  ]) {
    assert.throws(() => validateUpdaterEndpoint(bad));
  }
  assert.throws(() => parseUpdaterEndpoints('https://hub.example.com/latest.json, '));
});

test('configureTauriUpdater updates temp config via CLI and preserves default endpoints when omitted', () => {
  const originalEndpoints = ['https://github.com/adiputera/AirREST/releases/latest/download/latest.json'];
  const temp = createTempConfig({
    bundle: { active: true, createUpdaterArtifacts: false },
    plugins: { updater: { pubkey: '', endpoints: originalEndpoints } },
  });

  try {
    // 1. Without endpoints override: keeps existing endpoints intact
    configureTauriUpdater({ pubkey: validPubkey, configPath: temp.filePath });
    let saved = JSON.parse(fs.readFileSync(temp.filePath, 'utf8'));
    assert.equal(saved.bundle.createUpdaterArtifacts, true);
    assert.equal(saved.plugins.updater.pubkey, validPubkey);
    assert.deepEqual(saved.plugins.updater.endpoints, originalEndpoints);

    // 2. With CLI flags + templated self-hosted endpoints: preserves {{target}}/{{arch}} unencoded
    const endpoint = 'https://hub.example.com/api/v1/releases/desktop/{{target}}/{{arch}}/latest.json';
    execFileSync(
      process.execPath,
      [
        'scripts/configure-tauri-updater.mjs',
        '--pubkey',
        validPubkey,
        '--endpoints',
        endpoint,
        '--config',
        temp.filePath,
      ],
      { stdio: 'pipe' },
    );
    saved = JSON.parse(fs.readFileSync(temp.filePath, 'utf8'));
    assert.equal(saved.bundle.createUpdaterArtifacts, true);
    assert.equal(saved.plugins.updater.pubkey, validPubkey);
    assert.deepEqual(saved.plugins.updater.endpoints, [endpoint]);
  } finally {
    temp.cleanup();
  }
});
