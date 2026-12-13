import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function loadUpdateStateModule() {
  const sourcePath = new URL('../apps/native/src/desktopUpdateState.ts', import.meta.url);
  const compiled = ts.transpileModule(fs.readFileSync(sourcePath, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(compiled, { module, exports: module.exports, URL, JSON }, {
    filename: 'desktopUpdateState.ts',
  });
  return module.exports;
}

class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, value); }
  removeItem(key) { this.values.delete(key); }
}

const state = loadUpdateStateModule();
const releaseUrl = 'https://github.com/example/airrest/releases/tag/desktop-v1.4.0';

test('derives only exact GitHub release pages from updater metadata', () => {
  assert.equal(state.readReleaseUrl({ release_url: releaseUrl }), releaseUrl);
  assert.equal(
    state.readReleaseUrl({ platforms: { 'windows-x86_64': {
      url: 'https://github.com/example/airrest/releases/download/desktop-v1.4.0/AirREST_1.4.0_x64-setup.exe',
    } } }),
    releaseUrl,
  );
  assert.equal(state.readReleaseUrl({ release_url: 'https://github.com/example/airrest/releases/latest' }), null);
  assert.equal(state.readReleaseUrl({ release_url: 'https://evil.example/releases/tag/v1.4.0' }), null);
});

test('promotes a pending update only when the installed version is running', () => {
  const storage = new MemoryStorage();
  state.rememberPendingUpdate({ version: '1.4.0', releaseUrl }, storage);

  assert.equal(state.reconcileInstalledUpdate('1.3.9', storage), null);
  assert.equal(JSON.stringify(state.reconcileInstalledUpdate('v1.4.0', storage)), JSON.stringify({ version: '1.4.0', releaseUrl }));
  assert.equal(JSON.stringify(state.readInstalledUpdate('1.4.0', storage)), JSON.stringify({ version: '1.4.0', releaseUrl }));
});

test('keeps the post-update message dismissed per installed version and tolerates damaged storage', () => {
  const storage = new MemoryStorage();
  state.rememberPendingUpdate({ version: '1.4.0', releaseUrl }, storage);
  state.reconcileInstalledUpdate('1.4.0', storage);
  state.dismissInstalledUpdate('1.4.0', storage);
  assert.equal(state.readInstalledUpdate('1.4.0', storage), null);

  storage.setItem(state.PENDING_UPDATE_KEY, '{invalid');
  assert.equal(state.reconcileInstalledUpdate('1.4.1', storage), null);
});

test('accepts allowlisted self-hosted release URLs with query params while rejecting untrusted or unsafe URLs', () => {
  const allowed = ['https://hub.example.com', 'https://api.example.com:8443'];
  const selfHostedReleaseUrl = 'https://hub.example.com/?release=v1.8.0';

  // Omitted allowlist preserves strict GitHub-only default
  assert.equal(state.readReleaseUrl({ release_url: selfHostedReleaseUrl }), null);

  // Allowlisted origins accept HTTPS + query string
  assert.equal(state.readReleaseUrl({ release_url: selfHostedReleaseUrl }, allowed), selfHostedReleaseUrl);
  assert.equal(
    state.readReleaseUrl({ release_url: 'https://api.example.com:8443/releases?version=1.8.0' }, allowed),
    'https://api.example.com:8443/releases?version=1.8.0',
  );

  // Untrusted origin, HTTP, credentials, and fragments remain rejected
  for (const bad of [
    'https://evil.example.com/?release=v1.8.0',
    'http://hub.example.com/?release=v1.8.0',
    'https://user:pass@hub.example.com/?release=v1.8.0',
    'https://hub.example.com/?release=v1.8.0#frag',
  ]) {
    assert.equal(state.readReleaseUrl({ release_url: bad }, allowed), null);
  }

  const storage = new MemoryStorage();
  assert.equal(state.rememberPendingUpdate({ version: '1.8.0', releaseUrl: selfHostedReleaseUrl }, storage, allowed), true);
  assert.equal(
    JSON.stringify(state.reconcileInstalledUpdate('1.8.0', storage, allowed)),
    JSON.stringify({ version: '1.8.0', releaseUrl: selfHostedReleaseUrl }),
  );
  assert.equal(
    JSON.stringify(state.readInstalledUpdate('1.8.0', storage, allowed)),
    JSON.stringify({ version: '1.8.0', releaseUrl: selfHostedReleaseUrl }),
  );
  // Without allowlist, reading a self-hosted stored release rejects cleanly
  assert.equal(state.readInstalledUpdate('1.8.0', storage), null);
});

test('auto-update preference defaults to true and persists explicit true/false', () => {
  const storage = new MemoryStorage();
  assert.equal(state.readAutoUpdateEnabled(storage), true);
  assert.equal(state.readAutoUpdateEnabled(null), true);

  assert.equal(state.writeAutoUpdateEnabled(false, storage), true);
  assert.equal(state.readAutoUpdateEnabled(storage), false);

  storage.setItem(state.AUTO_UPDATE_ENABLED_KEY, 'unexpected');
  assert.equal(state.readAutoUpdateEnabled(storage), true);

  assert.equal(state.writeAutoUpdateEnabled(true, storage), true);
  assert.equal(state.readAutoUpdateEnabled(storage), true);
  assert.equal(state.writeAutoUpdateEnabled(false, null), false);
});

test('skipped update versions normalize and clear cleanly', () => {
  const storage = new MemoryStorage();
  assert.equal(state.readSkippedUpdateVersion(storage), null);
  assert.equal(state.isUpdateVersionSkipped('1.21.0', storage), false);

  assert.equal(state.skipUpdateVersion('v1.21.0', storage), true);
  assert.equal(state.readSkippedUpdateVersion(storage), '1.21.0');
  assert.equal(state.isUpdateVersionSkipped('1.21.0', storage), true);
  assert.equal(state.isUpdateVersionSkipped('v1.21.0', storage), true);
  assert.equal(state.isUpdateVersionSkipped('1.21.1', storage), false);

  assert.equal(state.skipUpdateVersion('invalid-version', storage), false);
  state.clearSkippedUpdateVersion(storage);
  assert.equal(state.readSkippedUpdateVersion(storage), null);
  assert.equal(state.isUpdateVersionSkipped('1.21.0', storage), false);
});
