import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../packages/common/src/', import.meta.url));

function loadProductionModules() {
  const cache = new Map();
  const globals = {
    console,
    setTimeout,
    clearTimeout,
    URL,
    URLSearchParams,
    Headers,
    Response,
    Request,
    AbortController,
    AbortSignal,
    TextEncoder,
    TextDecoder,
    Blob,
    CompressionStream,
    performance,
    crypto: { randomUUID },
    fetch,
    Date,
    Math,
  };
  function load(file) {
    if (cache.has(file)) return cache.get(file);
    const exports = {};
    cache.set(file, exports);
    const source = fs.readFileSync(file, 'utf8').replaceAll('import.meta.env', '({})');
    const compiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
      },
    }).outputText;
    const localRequire = (id) => {
      if (!id.startsWith('.')) return require(id);
      const base = path.resolve(path.dirname(file), id);
      const resolved = [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')].find((candidate) => {
        try { return fs.statSync(candidate).isFile(); } catch { return false; }
      });
      if (!resolved) throw new Error(`Cannot resolve ${id} from ${file}`);
      return load(resolved);
    };
    vm.runInNewContext(compiled, { ...globals, exports, require: localRequire }, { filename: file });
    return exports;
  }
  return { load, globals };
}

function makeJwt(claims) {
  const b64u = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  return `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u(claims)}.sig`;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 25));

test('evaluateOfflineSessionLease enforces 2-stage lock/wipe, bootstrap, clock rollback, and backward compatibility', () => {
  const { load } = loadProductionModules();
  const lease = load(path.join(root, 'workspace/sessionLease.ts'));
  const nowMs = 1_700_000_000_000;
  const iatSec = Math.floor((nowMs - 90 * 60_000) / 1000);
  const expSec = Math.floor((nowMs + 3600_000) / 1000);
  const oldToken = makeJwt({ user_id: 'u1', iat: iatSec, exp: expSec });

  // 1. Unsupported backend (no session_policy) remains allow for backward compatibility
  assert.equal(
    lease.evaluateOfflineSessionLease({
      nowMs,
      lastOnlineVerifiedAt: nowMs - 48 * 3_600_000,
      sessionPolicyStatus: 'unsupported',
      verifiedThisBoot: false,
      token: oldToken,
    }).action,
    'allow',
  );

  // 2. Existing user upgrading offline ('unknown' policy) bootstraps from token iat and enforces default 60m soft lock / 24h hard wipe
  const upgradedDecision = lease.evaluateOfflineSessionLease({
    nowMs,
    lastOnlineVerifiedAt: null,
    lastSyncedAt: null,
    sessionPolicyStatus: 'unknown',
    verifiedThisBoot: false,
    token: oldToken,
  });
  assert.equal(upgradedDecision.action, 'soft_lock');
  assert.equal(upgradedDecision.reason, 'offline_grace_expired');

  // 3. Within grace period -> allow
  assert.equal(
    lease.evaluateOfflineSessionLease({
      nowMs,
      lastOnlineVerifiedAt: nowMs - 15 * 60_000,
      lastKnownSessionPolicy: { offline_grace_minutes: 60, offline_hard_wipe_hours: 24, require_online_on_startup: false },
      sessionPolicyStatus: 'loaded',
      verifiedThisBoot: true,
      token: oldToken,
    }).action,
    'allow',
  );

  // 4. Exceeded offline_hard_wipe_hours -> Stage 2 hard_wipe
  const hardWipeDecision = lease.evaluateOfflineSessionLease({
    nowMs,
    lastOnlineVerifiedAt: nowMs - 25 * 3_600_000,
    lastKnownSessionPolicy: { offline_grace_minutes: 60, offline_hard_wipe_hours: 24, require_online_on_startup: false },
    sessionPolicyStatus: 'loaded',
    verifiedThisBoot: false,
    token: oldToken,
  });
  assert.equal(hardWipeDecision.action, 'hard_wipe');
  assert.equal(hardWipeDecision.reason, 'offline_hard_wipe_expired');

  // 5. Strict mode (offline_grace_minutes = 0) locks on network failure or expired access token
  const strictNetworkFail = lease.evaluateOfflineSessionLease({
    nowMs,
    lastOnlineVerifiedAt: nowMs - 5_000,
    lastKnownSessionPolicy: { offline_grace_minutes: 0, offline_hard_wipe_hours: 24, require_online_on_startup: false },
    sessionPolicyStatus: 'loaded',
    verifiedThisBoot: true,
    token: oldToken,
    networkUnavailable: true,
  });
  assert.equal(strictNetworkFail.action, 'soft_lock');
  assert.equal(strictNetworkFail.reason, 'offline_grace_expired');

  // 6. require_online_on_startup locks on failed startup verification
  const startupLock = lease.evaluateOfflineSessionLease({
    nowMs,
    lastOnlineVerifiedAt: nowMs - 1_000,
    lastKnownSessionPolicy: { offline_grace_minutes: 60, offline_hard_wipe_hours: 24, require_online_on_startup: true },
    sessionPolicyStatus: 'loaded',
    verifiedThisBoot: false,
    startupCheckFailed: true,
    token: oldToken,
  });
  assert.equal(startupLock.action, 'soft_lock');
  assert.equal(startupLock.reason, 'startup_verification_required');

  // 7. Clock rollback (> 60s behind maxSeenTimestamp) -> clock_tampered soft_lock
  const clockTampered = lease.evaluateOfflineSessionLease({
    nowMs,
    lastOnlineVerifiedAt: nowMs - 1_000,
    maxSeenTimestamp: nowMs + 120_000,
    lastKnownSessionPolicy: { offline_grace_minutes: 60, offline_hard_wipe_hours: 24, require_online_on_startup: false },
    sessionPolicyStatus: 'loaded',
    verifiedThisBoot: true,
    token: oldToken,
  });
  assert.equal(clockTampered.action, 'soft_lock');
  assert.equal(clockTampered.reason, 'clock_tampered');
});

test('purgeCloudCacheOwner removes only the target owner archives', () => {
  const { load } = loadProductionModules();
  const archive = load(path.join(root, 'workspace/cloudCacheArchive.ts'));
  const ownerA = JSON.stringify(['https://one.example', 'user-a']);
  const ownerB = JSON.stringify(['https://one.example', 'user-b']);
  const state = {
    version: 1,
    owners: {
      [ownerA]: { scopeCache: { 'workspace:a': { collections: [{ id: 'a' }], environments: [] } } },
      [ownerB]: { scopeCache: { 'workspace:b': { collections: [{ id: 'b' }], environments: [] } } },
    },
    unclaimed: [{ scopeCache: { 'workspace:legacy': { collections: [{ id: 'l' }], environments: [] } } }],
  };
  const purged = archive.purgeCloudCacheOwner(state, ownerA);
  assert.equal(purged.owners[ownerA], undefined);
  assert.ok(purged.owners[ownerB]);
  assert.equal(purged.unclaimed.length, 1);
});

test('runtime 2-stage lock allows switching offline, unlocks on 200 retry, and purges cloud archives on 401 or hard wipe', async (t) => {
  const { load } = loadProductionModules();
  const { createAirrestRuntime } = load(path.join(root, 'runtime.ts'));
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  let mode = 'ok';
  const records = new Map();
  const vault = {
    read: async (scope) => records.get(JSON.stringify(scope)) || null,
    write: async (scope, record) => { records.set(JSON.stringify(scope), record); },
    remove: async (scope) => { records.delete(JSON.stringify(scope)); },
  };
  let savedStorage = null;
  const storage = {
    getItem: async () => savedStorage,
    setItem: async (_k, v) => { savedStorage = v; },
    removeItem: async () => { savedStorage = null; },
  };
  const fetchMock = async (url) => {
    if (mode === 'offline') throw new TypeError('Failed to fetch');
    if (mode === 'revoked') {
      return new Response(JSON.stringify({ error: 'session revoked', code: 'SESSION_REVOKED' }), { status: 401 });
    }
    if (url.endsWith('/api/v1/feature-policy')) {
      return new Response(JSON.stringify({
        data: {
          revision: 3,
          flags: { 'collection.move': true, 'collection.delete': true, 'collection.export': true },
          session_policy: {
            offline_grace_minutes: 30,
            offline_hard_wipe_hours: 12,
            require_online_on_startup: true,
            source: 'database',
          },
          updated_at: new Date().toISOString(),
        },
      }), { status: 200 });
    }
    return new Response(JSON.stringify({ data: {} }), { status: 200 });
  };

  const first = createAirrestRuntime({
    adapter: { credentialStorage: vault, dispose() {}, cloudTransport: { fetch: fetchMock } },
    storage,
  });
  await first.credentialReady;
  await first.store.getState().setCloudSession({
    apiUrl: 'https://internal.example.com',
    user: { id: 'u1', email: 'u1@example.com' },
    token: makeJwt({ user_id: 'u1', iat: nowSec, exp: nowSec + 3600 }),
    refreshToken: makeJwt({ user_id: 'u1', iat: nowSec, exp: nowSec + 7 * 86400 }),
    activeScope: { type: 'workspace', id: 'ws-1', name: 'Workspace', role: 'owner' },
  });
  first.store.getState().setWorkspaceMode('cloud');
  first.store.setState({
    collections: [{ id: 'c1', name: 'Secret APIs', items: [], _origin: 'cloud', _syncStatus: 'pending' }],
  });
  await first.store.getState().refreshFeaturePolicy(true);
  assert.equal(first.store.getState().sessionPolicyStatus, 'loaded');
  await first.store.getState().persistStoreState();
  first.dispose();

  // Restart while offline with require_online_on_startup=true -> Soft Lock immediately
  mode = 'offline';
  const offlineRestart = createAirrestRuntime({
    adapter: { credentialStorage: vault, dispose() {}, cloudTransport: { fetch: fetchMock } },
    storage,
  });
  t.after(() => offlineRestart.dispose());
  await offlineRestart.credentialReady;
  await settle();
  assert.equal(offlineRestart.store.getState().cloudLockState.locked, true);
  assert.equal(offlineRestart.store.getState().cloudLockState.reason, 'startup_verification_required');
  assert.ok(offlineRestart.store.getState().cloudConfig.refreshToken);

  // User can switch to Offline Workspace while Cloud remains locked
  offlineRestart.store.getState().setWorkspaceMode('offline');
  assert.equal(offlineRestart.store.getState().workspaceMode, 'offline');
  offlineRestart.store.getState().setWorkspaceMode('cloud');
  assert.equal(offlineRestart.store.getState().cloudLockState.locked, true);

  // VPN reconnects -> Verify Connection / Retry succeeds and unlocks Cloud Workspace
  mode = 'ok';
  const verifyOk = await offlineRestart.store.getState().verifyCloudSessionOnline();
  assert.equal(verifyOk.verified, true);
  assert.equal(offlineRestart.store.getState().cloudLockState.locked, false);

  // Now simulate user disabled while offline: grace expires -> Soft Lock -> VPN reconnects -> 401 -> Hard Wipe purges archives
  offlineRestart.store.getState().lockCloudWorkspace('offline_grace_expired');
  assert.equal(offlineRestart.store.getState().cloudLockState.locked, true);
  mode = 'revoked';
  const verifyRevoked = await offlineRestart.store.getState().verifyCloudSessionOnline();
  assert.equal(verifyRevoked.verified, false);
  await settle();
  assert.equal(offlineRestart.store.getState().cloudConfig.token, undefined);
  assert.equal(offlineRestart.store.getState().workspaceMode, 'offline');
  const ownerKey = JSON.stringify(['https://internal.example.com', 'u1']);
  assert.equal(offlineRestart.store.getState().cloudCacheArchives.owners[ownerKey], undefined);
  assert.equal(records.size, 0);
});

test('expired refresh token before offline_hard_wipe_hours wipes cloud archives and vault credentials', async (t) => {
  const { load } = loadProductionModules();
  const { createAirrestRuntime } = load(path.join(root, 'runtime.ts'));
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const records = new Map();
  const vault = {
    read: async (scope) => records.get(JSON.stringify(scope)) || null,
    write: async (scope, record) => { records.set(JSON.stringify(scope), record); },
    remove: async (scope) => { records.delete(JSON.stringify(scope)); },
  };
  let savedStorage = null;
  const storage = {
    getItem: async () => savedStorage,
    setItem: async (_k, v) => { savedStorage = v; },
    removeItem: async () => { savedStorage = null; },
  };
  const fetchMock = async (url) => {
    if (url.endsWith('/api/v1/feature-policy')) {
      return new Response(JSON.stringify({
        data: {
          revision: 1,
          flags: { 'collection.move': true, 'collection.delete': true, 'collection.export': true },
          session_policy: {
            offline_grace_minutes: 60,
            offline_hard_wipe_hours: 168,
            require_online_on_startup: false,
            refresh_expiration_days: 3,
            source: 'database',
          },
          updated_at: new Date().toISOString(),
        },
      }), { status: 200 });
    }
    return new Response(JSON.stringify({ data: {} }), { status: 200 });
  };

  const first = createAirrestRuntime({
    adapter: { credentialStorage: vault, dispose() {}, cloudTransport: { fetch: fetchMock } },
    storage,
  });
  await first.credentialReady;
  await first.store.getState().setCloudSession({
    apiUrl: 'https://internal.example.com',
    user: { id: 'u2', email: 'u2@example.com' },
    token: makeJwt({ user_id: 'u2', iat: nowSec - 7200, exp: nowSec - 60 }),
    refreshToken: makeJwt({ user_id: 'u2', iat: nowSec - 4 * 86400, exp: nowSec - 60 }),
    activeScope: { type: 'workspace', id: 'ws-2', name: 'Workspace', role: 'owner' },
  });
  first.store.getState().setWorkspaceMode('cloud');
  first.store.setState({
    collections: [{ id: 'c2', name: 'Cached Cloud APIs', items: [], _origin: 'cloud', _syncStatus: 'pending' }],
    lastOnlineVerifiedAt: nowMs - 2 * 3_600_000, // well within 168h hard wipe
  });
  await first.store.getState().persistStoreState();
  first.dispose();

  const restarted = createAirrestRuntime({
    adapter: { credentialStorage: vault, dispose() {}, cloudTransport: { fetch: fetchMock } },
    storage,
  });
  t.after(() => restarted.dispose());
  await restarted.credentialReady;
  await settle();

  assert.equal(restarted.store.getState().cloudConfig.token, undefined);
  assert.equal(restarted.store.getState().workspaceMode, 'offline');
  const ownerKey = JSON.stringify(['https://internal.example.com', 'u2']);
  assert.equal(restarted.store.getState().cloudCacheArchives.owners[ownerKey], undefined);
  assert.equal(records.size, 0);
});

test('resolveHardWipeDeadlineMs picks earliest deadline and hides for clock_tampered or disabled policy', () => {
  const { load } = loadProductionModules();
  const summary = load(path.join(root, 'workspace/cloudLockSummary.ts'));
  const nowMs = 1_700_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);
  const accessToken = makeJwt({ user_id: 'u1', iat: nowSec, exp: nowSec + 3600 });
  const refreshSoon = makeJwt({ user_id: 'u1', iat: nowSec, exp: nowSec + 10 * 3600 });
  const refreshLater = makeJwt({ user_id: 'u1', iat: nowSec, exp: nowSec + 100 * 3600 });

  // Policy wipe (24h) earlier than refreshToken (100h) -> picks policy wipe
  assert.equal(
    summary.resolveHardWipeDeadlineMs({
      lastOnlineVerifiedAt: nowMs,
      token: accessToken,
      refreshToken: refreshLater,
      lastKnownSessionPolicy: { offline_grace_minutes: 60, offline_hard_wipe_hours: 24, require_online_on_startup: false },
      sessionPolicyStatus: 'loaded',
      cloudLockReason: 'offline_grace_expired',
    }),
    nowMs + 24 * 3_600_000,
  );

  // refreshToken (10h) earlier than policy wipe (168h) -> picks refreshToken.exp
  assert.equal(
    summary.resolveHardWipeDeadlineMs({
      lastOnlineVerifiedAt: nowMs,
      token: accessToken,
      refreshToken: refreshSoon,
      lastKnownSessionPolicy: { offline_grace_minutes: 60, offline_hard_wipe_hours: 168, require_online_on_startup: false },
      sessionPolicyStatus: 'loaded',
      cloudLockReason: 'offline_grace_expired',
    }),
    (nowSec + 10 * 3600) * 1000,
  );

  // Provider session ignores refreshToken, uses policy wipe
  assert.equal(
    summary.resolveHardWipeDeadlineMs({
      lastOnlineVerifiedAt: nowMs,
      sessionKind: 'provider',
      refreshToken: refreshSoon,
      lastKnownSessionPolicy: { offline_grace_minutes: 60, offline_hard_wipe_hours: 24, require_online_on_startup: false },
      sessionPolicyStatus: 'loaded',
      cloudLockReason: 'offline_grace_expired',
    }),
    nowMs + 24 * 3_600_000,
  );

  // Disabled hard wipe with password refreshToken -> falls back to refreshToken.exp
  assert.equal(
    summary.resolveHardWipeDeadlineMs({
      lastOnlineVerifiedAt: nowMs,
      token: accessToken,
      refreshToken: refreshSoon,
      lastKnownSessionPolicy: { offline_grace_minutes: 60, offline_hard_wipe_hours: 0, require_online_on_startup: false },
      sessionPolicyStatus: 'loaded',
      cloudLockReason: 'offline_grace_expired',
    }),
    (nowSec + 10 * 3600) * 1000,
  );

  // Disabled hard wipe without refreshToken -> null
  assert.equal(
    summary.resolveHardWipeDeadlineMs({
      lastOnlineVerifiedAt: nowMs,
      sessionKind: 'provider',
      lastKnownSessionPolicy: { offline_grace_minutes: 60, offline_hard_wipe_hours: 0, require_online_on_startup: false },
      sessionPolicyStatus: 'loaded',
      cloudLockReason: 'offline_grace_expired',
    }),
    null,
  );

  // clock_tampered always hides countdown
  assert.equal(
    summary.resolveHardWipeDeadlineMs({
      lastOnlineVerifiedAt: nowMs,
      token: accessToken,
      refreshToken: refreshSoon,
      lastKnownSessionPolicy: { offline_grace_minutes: 60, offline_hard_wipe_hours: 24, require_online_on_startup: false },
      sessionPolicyStatus: 'loaded',
      cloudLockReason: 'clock_tampered',
    }),
    null,
  );
});

test('formatHardWipeCountdown and getHardWipeTimerDelayMs enforce adaptive tiers, rounding, and boundary caps', () => {
  const { load } = loadProductionModules();
  const summary = load(path.join(root, 'workspace/cloudLockSummary.ts'));
  const s = 1_000;
  const m = 60 * s;
  const h = 60 * m;

  // > 24h: rounded up to 1h, 30m refresh, capped at 24h boundary
  assert.deepEqual({ ...summary.formatHardWipeCountdown(25 * h + 10 * m) }, { key: 'dh', days: 1, hours: 2, urgency: 'normal' });
  assert.deepEqual({ ...summary.formatHardWipeCountdown(24 * h + 5 * m) }, { key: 'dh', days: 1, hours: 1, urgency: 'normal' });
  assert.equal(summary.getHardWipeTimerDelayMs(30 * h), 30 * m);
  assert.equal(summary.getHardWipeTimerDelayMs(24 * h + 5 * m), 5 * m + 50);

  // 1-24h: rounded up to 15m, 15m refresh, capped at 1h boundary
  assert.deepEqual({ ...summary.formatHardWipeCountdown(5 * h + 50 * m) }, { key: 'h', hours: 6, urgency: 'warning' });
  assert.deepEqual({ ...summary.formatHardWipeCountdown(5 * h + 40 * m) }, { key: 'hm', hours: 5, minutes: 45, urgency: 'warning' });
  assert.deepEqual({ ...summary.formatHardWipeCountdown(5 * h + 2 * m) }, { key: 'hm', hours: 5, minutes: 15, urgency: 'warning' });
  assert.deepEqual({ ...summary.formatHardWipeCountdown(5 * h) }, { key: 'h', hours: 5, urgency: 'warning' });
  assert.deepEqual({ ...summary.formatHardWipeCountdown(23 * h + 50 * m) }, { key: 'h', hours: 24, urgency: 'warning' });
  assert.equal(summary.getHardWipeTimerDelayMs(5 * h), 15 * m);
  assert.equal(summary.getHardWipeTimerDelayMs(1 * h + 3 * m), 3 * m + 50);

  // 2-60m: 1m refresh, capped at 2m boundary
  assert.deepEqual({ ...summary.formatHardWipeCountdown(42 * m) }, { key: 'm', minutes: 42, urgency: 'critical' });
  assert.deepEqual({ ...summary.formatHardWipeCountdown(59 * m + 10 * s) }, { key: 'm', minutes: 60, urgency: 'critical' });
  assert.equal(summary.getHardWipeTimerDelayMs(42 * m), m);
  assert.equal(summary.getHardWipeTimerDelayMs(2 * m + 15 * s), 15 * s + 50);

  // 1-2m: 5s refresh, capped at 1m boundary
  assert.deepEqual({ ...summary.formatHardWipeCountdown(1 * m + 25 * s) }, { key: 'ms', minutes: 1, seconds: 25, urgency: 'critical' });
  assert.deepEqual({ ...summary.formatHardWipeCountdown(2 * m) }, { key: 'm', minutes: 2, urgency: 'critical' });
  assert.equal(summary.getHardWipeTimerDelayMs(1 * m + 25 * s), 5 * s);
  assert.equal(summary.getHardWipeTimerDelayMs(1 * m + 2 * s), 2 * s + 50);

  // < 1m: 1s refresh, capped at 0
  assert.deepEqual({ ...summary.formatHardWipeCountdown(45 * s) }, { key: 's', seconds: 45, urgency: 'critical' });
  assert.deepEqual({ ...summary.formatHardWipeCountdown(200) }, { key: 's', seconds: 1, urgency: 'critical' });
  assert.equal(summary.getHardWipeTimerDelayMs(45 * s), s);
  assert.equal(summary.getHardWipeTimerDelayMs(400), 450);

  // <= 0
  assert.equal(summary.formatHardWipeCountdown(0), null);
  assert.equal(summary.getHardWipeTimerDelayMs(0), 0);
});

test('detectCloudPendingAndUnsavedChanges scans active scope, scopeCache, and container drafts', () => {
  const { load } = loadProductionModules();
  const summary = load(path.join(root, 'workspace/cloudLockSummary.ts'));

  const baseReq = {
    id: 'req-1',
    name: 'Get Users',
    method: 'GET',
    url: 'https://api.example.com/users',
    headers: [],
    params: [],
    body: { mode: 'none' },
    auth: { type: 'none' },
  };
  const savedCollection = {
    id: 'col-1',
    name: 'Users',
    description: 'Saved description',
    auth: { type: 'none' },
    _syncStatus: 'synced',
    items: [
      { id: 'folder-1', name: 'Admin', type: 'folder', description: 'Folder desc', auth: { type: 'inherit' }, items: [] },
      { id: 'req-1', name: 'Get Users', type: 'request', request: { ...baseReq } },
    ],
  };

  // Clean workspace
  assert.deepEqual(
    { ...summary.detectCloudPendingAndUnsavedChanges({
      workspaceMode: 'cloud',
      collections: [savedCollection],
      environments: [{ id: 'env-1', name: 'Dev', variables: [], _syncStatus: 'synced' }],
      tabs: [{ ...baseReq, sourceCollectionId: 'col-1', sourceItemId: 'req-1' }],
      openContainerTabs: [{ id: 'col:col-1', kind: 'collection', collectionId: 'col-1' }],
      containerDescriptionDrafts: {},
      containerAuthDrafts: {},
      scopeCache: {},
    }) },
    { hasPendingSync: false, hasUnsavedChanges: false },
  );

  // Pending collection in non-active scopeCache
  assert.deepEqual(
    { ...summary.detectCloudPendingAndUnsavedChanges({
      workspaceMode: 'cloud',
      collections: [savedCollection],
      environments: [],
      tabs: [],
      scopeCache: {
        'project:p2': {
          collections: [{ id: 'col-2', name: 'Other', items: [], _syncStatus: 'pending' }],
          environments: [],
        },
      },
    }) },
    { hasPendingSync: true, hasUnsavedChanges: false },
  );

  // Move reconciliation marker counts as pending sync
  assert.deepEqual(
    { ...summary.detectCloudPendingAndUnsavedChanges({
      workspaceMode: 'cloud',
      collections: [{ ...savedCollection, _needsMoveReconciliation: true }],
      environments: [],
      tabs: [],
    }) },
    { hasPendingSync: true, hasUnsavedChanges: false },
  );

  // Unsaved request tab inside cached scope
  assert.deepEqual(
    { ...summary.detectCloudPendingAndUnsavedChanges({
      workspaceMode: 'cloud',
      collections: [savedCollection],
      environments: [],
      tabs: [],
      scopeCache: {
        'workspace:w2': {
          collections: [savedCollection],
          environments: [],
          tabs: [{ ...baseReq, url: 'https://api.example.com/users?edited=1', sourceCollectionId: 'col-1', sourceItemId: 'req-1' }],
        },
      },
    }) },
    { hasPendingSync: false, hasUnsavedChanges: true },
  );

  // Dirty container description draft in active scope
  assert.deepEqual(
    { ...summary.detectCloudPendingAndUnsavedChanges({
      workspaceMode: 'cloud',
      collections: [savedCollection],
      environments: [],
      tabs: [],
      openContainerTabs: [{ id: 'col:col-1', kind: 'collection', collectionId: 'col-1' }],
      containerDescriptionDrafts: { 'col:col-1': 'Updated description' },
    }) },
    { hasPendingSync: false, hasUnsavedChanges: true },
  );

  // Dirty container auth draft on folder in active scope
  assert.deepEqual(
    { ...summary.detectCloudPendingAndUnsavedChanges({
      workspaceMode: 'cloud',
      collections: [savedCollection],
      environments: [],
      tabs: [],
      openContainerTabs: [{ id: 'folder:col-1:folder-1', kind: 'folder', collectionId: 'col-1', folderId: 'folder-1' }],
      containerAuthDrafts: { 'folder:col-1:folder-1': { type: 'bearer', bearerToken: 'abc' } },
    }) },
    { hasPendingSync: false, hasUnsavedChanges: true },
  );
});

test('runtime airrest:check-session-lease immediately wipes matching expired store and cleans up on dispose', async () => {
  const { load, globals } = loadProductionModules();
  const listeners = new Map();
  globals.window = {
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent: (event) => {
      for (const fn of listeners.get(event.type) || []) fn(event);
      return true;
    },
  };
  globals.CustomEvent = class CustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  };

  const { createAirrestRuntime } = load(path.join(root, 'runtime.ts'));
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  let savedStorage = null;
  const storage = {
    getItem: async () => savedStorage,
    setItem: async (_k, v) => { savedStorage = v; },
    removeItem: async () => { savedStorage = null; },
  };
  const fetchMock = async () => {
    throw new TypeError('Failed to fetch');
  };
  const runtime = createAirrestRuntime({
    adapter: { dispose() {}, cloudTransport: { fetch: fetchMock } },
    storage,
  });
  await runtime.credentialReady;
  await runtime.store.getState().setCloudSession({
    apiUrl: 'https://internal.example.com',
    user: { id: 'u3', email: 'u3@example.com' },
    token: makeJwt({ user_id: 'u3', iat: nowSec - 3600, exp: nowSec + 3600 }),
    refreshToken: makeJwt({ user_id: 'u3', iat: nowSec - 3600, exp: nowSec + 86400 }),
    activeScope: { type: 'workspace', id: 'ws-3', name: 'Workspace', role: 'owner' },
  });
  runtime.store.getState().setWorkspaceMode('cloud');
  await settle();
  runtime.store.setState({
    lastOnlineVerifiedAt: nowMs - 25 * 3_600_000,
    lastKnownSessionPolicy: { offline_grace_minutes: 60, offline_hard_wipe_hours: 24, require_online_on_startup: false },
    sessionPolicyStatus: 'loaded',
  });
  // Ensure token is still active before testing the event
  assert.ok(runtime.store.getState().cloudConfig.token);

  // Event targeting a different store is ignored
  globals.window.dispatchEvent(new globals.CustomEvent('airrest:check-session-lease', { detail: { store: {} } }));
  assert.ok(runtime.store.getState().cloudConfig.token);

  // Event targeting this store immediately triggers hard wipe
  globals.window.dispatchEvent(new globals.CustomEvent('airrest:check-session-lease', { detail: { store: runtime.store } }));
  assert.equal(runtime.store.getState().cloudConfig.token, undefined);
  assert.equal(runtime.store.getState().workspaceMode, 'offline');

  assert.equal(listeners.get('airrest:check-session-lease')?.size, 1);
  runtime.dispose();
  assert.equal(listeners.get('airrest:check-session-lease')?.size, 0);
});

test('CloudLockOverlay hides server row when allowCustomUrl is false and shows it when true', () => {
  const source = fs.readFileSync(path.join(root, 'components/CloudLockOverlay.tsx'), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
    },
  }).outputText;

  const createElement = (type, props, ...children) => ({ type, props: props || {}, children });
  const react = {
    __esModule: true,
    default: { createElement, Fragment: 'fragment' },
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useMemo: (factory) => factory(),
    useRef: (initial) => ({ current: initial }),
    useEffect: () => {},
  };
  const i18nLabels = {
    'account.cloudLock.serverLabel': 'Server:',
    'account.cloudLock.accountLabel': 'Account:',
    'account.cloudLock.lastVerifiedLabel': 'Last verified:',
  };
  const state = {
    cloudConfig: { apiUrl: 'https://locked.example.com', user: { email: 'u@example.com' } },
    cloudLockState: { locked: true, reason: 'offline_grace_expired', lockedAt: Date.now() },
    lastOnlineVerifiedAt: null,
    lastSyncedAt: null,
    lastKnownSessionPolicy: null,
    sessionPolicyStatus: 'unknown',
    workspaceMode: 'cloud',
    collections: [],
    environments: [],
    tabs: [],
    openContainerTabs: [],
    containerDescriptionDrafts: {},
    containerAuthDrafts: {},
    scopeCache: {},
    verifyCloudSessionOnline: async () => ({ verified: false }),
    setWorkspaceMode: () => {},
    signOutCloud: async () => ({ success: true }),
  };
  const store = (selector) => selector(state);
  const renderWithBackendConfig = (backendConfig) => {
    const modules = {
      react,
      '../i18n': { t: (key) => i18nLabels[key] || key },
      'lucide-react': {},
      '../context': {
        useAuthProvider: () => ({}),
        useBackendConfig: () => backendConfig,
        useProductPolicy: () => ({ workspace: { offline: true, cloud: true } }),
      },
      '../store/storeContext': { useStoreContext: () => store },
      '../store/useApiStore': { useApiStore: store },
      '../workspace/sessionLease': { getCloudLockMessage: () => 'Locked' },
      '../workspace/cloudLockSummary': {
        CHECK_SESSION_LEASE_EVENT: 'airrest:check-session-lease',
        detectCloudPendingAndUnsavedChanges: () => ({ hasPendingSync: false, hasUnsavedChanges: false }),
        formatHardWipeCountdown: () => null,
        getHardWipeTimerDelayMs: () => 0,
        resolveHardWipeDeadlineMs: () => null,
      },
      '../lib/dateFormat': { formatDateTimeOrFallback: () => 'Unknown' },
      './ConfirmModal': { ConfirmModal: () => null },
    };
    const exports = {};
    vm.runInNewContext(compiled, { exports, require: (id) => modules[id], Date }, { filename: 'CloudLockOverlay.tsx' });
    return exports.CloudLockOverlay({});
  };

  const lockedTree = JSON.stringify(renderWithBackendConfig({ apiUrl: 'https://locked.example.com', allowCustomUrl: false }));
  assert.ok(!lockedTree.includes('account.cloudLock.serverLabel') && !lockedTree.includes('Server:'));
  assert.ok(!lockedTree.includes('https://locked.example.com'));
  assert.ok(lockedTree.includes('u@example.com'));

  const customTree = JSON.stringify(renderWithBackendConfig({ allowCustomUrl: true }));
  assert.ok(customTree.includes('Server:'));
  assert.ok(customTree.includes('https://locked.example.com'));
});
