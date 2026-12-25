import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';

const ROOT = path.resolve(import.meta.dirname, '..');
const require = createRequire(import.meta.url);
const RealReact = require('react');

function loadTsFile(relPath, moduleCache = {}, extraGlobals = {}) {
  const absPath = path.resolve(import.meta.dirname, relPath);
  if (moduleCache[absPath]) return moduleCache[absPath];
  const source = fs.readFileSync(absPath, 'utf8').replaceAll('import.meta.env', '({})');
  const compiled = ts.transpileModule(source, {
    fileName: absPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
    },
  }).outputText;
  const exports = {};
  moduleCache[absPath] = exports;
  const resolveMod = (id) => {
    const base = path.basename(id, path.extname(id));
    if (id in moduleCache) return moduleCache[id];
    if (base in moduleCache) return moduleCache[base];
    if (id.startsWith('.')) {
      for (const candidate of [
        path.resolve(path.dirname(absPath), id),
        path.resolve(path.dirname(absPath), `${id}.ts`),
        path.resolve(path.dirname(absPath), `${id}.tsx`),
        path.resolve(path.dirname(absPath), id, 'index.ts'),
        path.resolve(path.dirname(absPath), id, 'index.tsx'),
      ]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return loadTsFile(path.relative(import.meta.dirname, candidate), moduleCache, extraGlobals);
        }
      }
    }
    return require(id);
  };
  vm.runInNewContext(
    compiled,
    {
      exports,
      require: resolveMod,
      console,
      crypto,
      Date,
      JSON,
      Math,
      Promise,
      AbortController,
      AbortSignal,
      Headers,
      Response,
      Request,
      Blob,
      Set,
      Map,
      Array,
      Object,
      RegExp,
      String,
      Number,
      Boolean,
      Error,
      URL,
      URLSearchParams,
      TextEncoder,
      TextDecoder,
      setTimeout,
      clearTimeout,
      ...extraGlobals,
    },
    { filename: absPath },
  );
  return exports;
}

function createStoreHarness({ cloudClientOverrides = {}, storage: customStorageOverride, productPolicy } = {}) {
  const memoryStorage = new Map();
  const storage = customStorageOverride || {
    getItem: async (k) => (memoryStorage.has(k) ? memoryStorage.get(k) : null),
    setItem: async (k, v) => {
      memoryStorage.set(k, v);
    },
    removeItem: async (k) => {
      memoryStorage.delete(k);
    },
  };

  const noop = () => {};
  const modules = {};
  modules.storeContext = loadTsFile('../packages/common/src/store/storeContext.ts', modules);
  modules.storage = {
    appStorage: storage,
    setItemInAllPersistenceCopies: async (k, v) => storage.setItem(k, v),
  };
  modules.nativeCredentials = {
    getNativeCredentialScope: (c) => (c?.apiUrl && c?.user?.id ? { apiUrl: c.apiUrl, userId: c.user.id } : null),
  };
  modules.theme = { applyTheme: noop };
  modules.fetcher = { executeApiRequest: async () => ({ status: 200, statusText: 'OK', data: '{}', timeMs: 1, sizeBytes: 2, headers: {} }) };
  modules.blobManager = { revokeBlobUrl: noop, revokeBlobUrls: noop, releaseRawBody: noop, releaseRawBodies: noop, evictRawBodiesToBudget: () => [] };
  modules.postman = {
    importPostmanCollection: noop,
    importPostmanEnvironment: noop,
    detectPostmanJsonType: noop,
    buildPostmanUrl: (url) => ({ raw: String(url || '') }),
  };
  modules.scriptRunner = {
    executePreRequestScript: async () => ({ success: true, environment: {}, variables: {} }),
    executePostResponseScript: async () => ({ success: true, environment: {}, variables: {} }),
  };
  modules.urlParams = loadTsFile('../packages/common/src/lib/urlParams.ts', modules);
  modules.productPolicy = loadTsFile('../packages/common/src/productPolicy.ts', modules);
  modules.edition = loadTsFile('../packages/common/src/lib/edition.ts', modules);
  modules.jwt = loadTsFile('../packages/common/src/lib/jwt.ts', modules);
  modules.duplicate = loadTsFile('../packages/common/src/lib/duplicate.ts', modules);
  modules.requestDiff = loadTsFile('../packages/common/src/lib/requestDiff.ts', modules);
  modules.treeHelper = loadTsFile('../packages/common/src/lib/treeHelper.ts', modules);
  modules.markdownRenderer = loadTsFile('../packages/common/src/lib/markdownRenderer.ts', modules);
  modules.chainStorage = {
    listSavedChains: async () => [],
    saveSavedChain: async () => {},
    deleteSavedChain: async () => {},
  };
  modules.perfStorage = { buildPerfScopeKey: () => 'offline:ws-default-local' };
  modules.oauth2Storage = {
    listOAuth2Tokens: async () => [],
    getOAuth2Token: async () => null,
    saveOAuth2Token: async (_sk, t) => ({ id: t.id || 'oauth2_1', createdAt: 1, updatedAt: 1, ...t }),
    deleteOAuth2Token: async () => {},
    deleteExpiredOAuth2Tokens: async () => 0,
    isOAuth2TokenExpired: () => false,
  };
  modules.oauth2Client = {
    ensureFreshOAuth2Auth: async ({ auth }) => ({ auth, canRetryOn401: false, refreshAttempted: false }),
  };
  modules.cloudSyncTransformer = loadTsFile('../packages/common/src/lib/cloudSyncTransformer.ts', modules);
  modules.asyncOperationCoordinator = loadTsFile('../packages/common/src/store/asyncOperationCoordinator.ts', modules);
  modules.scopeCache = loadTsFile('../packages/common/src/workspace/scopeCache.ts', modules);
  modules.scopeSnapshot = loadTsFile('../packages/common/src/workspace/scopeSnapshot.ts', modules);
  modules.cloudSession = loadTsFile('../packages/common/src/workspace/cloudSession.ts', modules);
  modules.sessionLease = loadTsFile('../packages/common/src/workspace/sessionLease.ts', modules);
  modules.cloudScopeTransition = loadTsFile('../packages/common/src/workspace/cloudScopeTransition.ts', modules);
  modules.workspaceModeTransition = loadTsFile('../packages/common/src/workspace/workspaceModeTransition.ts', modules);
  modules.cloudDeltaState = loadTsFile('../packages/common/src/workspace/cloudDeltaState.ts', modules);
  modules.persistence = loadTsFile('../packages/common/src/workspace/persistence.ts', modules);
  modules.cloudCacheArchive = loadTsFile('../packages/common/src/workspace/cloudCacheArchive.ts', modules);
  modules.cloudCollectionSync = loadTsFile('../packages/common/src/workspace/cloudCollectionSync.ts', modules);
  modules.cloudWorkspaceSync = loadTsFile('../packages/common/src/workspace/cloudWorkspaceSync.ts', modules);
  modules.cloudCacheRecovery = loadTsFile('../packages/common/src/workspace/cloudCacheRecovery.ts', modules);
  modules.cloudApi = loadTsFile('../packages/common/src/lib/cloudApi.ts', modules);
  modules.serverCapabilities = loadTsFile('../packages/common/src/lib/serverCapabilities.ts', modules);

  const cloudClient = {
    ...modules.cloudApi.createCloudClient({ enabled: true }),
    fetchFeaturePolicy: async () => ({ flags: { 'collection.move': true, 'collection.delete': true, 'collection.export': true }, revision: 1, updated_at: '2026-12-01T00:00:00Z' }),
    ...cloudClientOverrides,
  };

  const storeMod = loadTsFile('../packages/common/src/store/useApiStore.ts', modules);
  const createStore = async () => {
    const store = storeMod.createApiStore({
      storage,
      cloudClient,
      productPolicy: productPolicy || { edition: 'full', workspace: { cloud: true, offline: true } },
    });
    await store.persist.rehydrate();
    return store;
  };

  return { createStore, cloudApiMod: modules.cloudApi, duplicateMod: modules.duplicate };
}

function createIconProxy() {
  return new Proxy(
    {},
    {
      get(_target, prop) {
        return function MockIcon(props) {
          return RealReact.createElement('svg', { ...props, 'data-icon': String(prop) });
        };
      },
    },
  );
}

function createModalHarness() {
  const states = [];
  const effects = [];
  const memos = [];
  const refs = [];
  const callbacks = [];
  const listeners = new Map();
  let stateIdx = 0;
  let effectIdx = 0;
  let memoIdx = 0;
  let refIdx = 0;
  let callbackIdx = 0;
  let dirty = false;

  const mockWindow = {
    matchMedia: () => ({ matches: true }),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchKey(key) {
      let prevented = false;
      for (const fn of listeners.get('keydown') || []) {
        fn({
          key,
          preventDefault() {
            prevented = true;
          },
        });
      }
      return prevented;
    },
  };

  let activeElement = null;
  const mockDocument = {
    get activeElement() {
      return activeElement;
    },
    setActiveElement(el) {
      activeElement = el;
    },
  };

  function depsChanged(prev, next) {
    if (!prev || !next) return true;
    if (prev.length !== next.length) return true;
    for (let i = 0; i < prev.length; i++) {
      if (!Object.is(prev[i], next[i])) return true;
    }
    return false;
  }

  const MockReact = {
    Fragment: RealReact.Fragment,
    createElement: RealReact.createElement,
    useState(initial) {
      const idx = stateIdx++;
      if (!(idx in states)) {
        states[idx] = typeof initial === 'function' ? initial() : initial;
      }
      const setState = (updater) => {
        const nextVal = typeof updater === 'function' ? updater(states[idx]) : updater;
        if (!Object.is(states[idx], nextVal)) {
          states[idx] = nextVal;
          dirty = true;
        }
      };
      return [states[idx], setState];
    },
    useRef(initial) {
      const idx = refIdx++;
      if (!(idx in refs)) {
        refs[idx] = { current: initial };
      }
      return refs[idx];
    },
    useMemo(factory, deps) {
      const idx = memoIdx++;
      if (!memos[idx] || depsChanged(memos[idx].deps, deps)) {
        memos[idx] = { deps, value: factory() };
      }
      return memos[idx].value;
    },
    useCallback(fn, deps) {
      const idx = callbackIdx++;
      if (!callbacks[idx] || depsChanged(callbacks[idx].deps, deps)) {
        callbacks[idx] = { deps, value: fn };
      }
      return callbacks[idx].value;
    },
    useEffect(fn, deps) {
      const idx = effectIdx++;
      const prev = effects[idx];
      if (!prev || depsChanged(prev.deps, deps)) {
        effects[idx] = { deps, fn, cleanup: prev?.cleanup, pending: true };
      }
    },
  };

  let currentProps = {};
  let tree = null;
  let ComponentRef = null;

  const renderOnce = () => {
    stateIdx = 0;
    effectIdx = 0;
    memoIdx = 0;
    refIdx = 0;
    callbackIdx = 0;
    dirty = false;
    tree = ComponentRef(currentProps);
    for (let i = 0; i < effects.length; i++) {
      const eff = effects[i];
      if (eff && eff.pending) {
        eff.pending = false;
        if (typeof eff.cleanup === 'function') eff.cleanup();
        eff.cleanup = eff.fn();
      }
    }
  };

  return {
    MockReact,
    mockWindow,
    mockDocument,
    mount(Component, initialProps) {
      ComponentRef = Component;
      currentProps = initialProps;
      renderOnce();
    },
    rerender(nextProps = currentProps) {
      currentProps = nextProps;
      renderOnce();
    },
    async flush(cycles = 6) {
      for (let i = 0; i < cycles; i++) {
        await new Promise((r) => setTimeout(r, 0));
        if (dirty) renderOnce();
      }
    },
    getTree: () => tree,
  };
}

function collectNodes(node, predicate, out = []) {
  if (!node) return out;
  if (Array.isArray(node)) {
    for (const child of node) collectNodes(child, predicate, out);
    return out;
  }
  if (typeof node === 'object') {
    if (predicate(node)) out.push(node);
    if (node.props?.children !== undefined) collectNodes(node.props.children, predicate, out);
  }
  return out;
}

function getText(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(getText).join('');
  if (typeof node === 'object' && node.props?.children !== undefined) return getText(node.props.children);
  return '';
}

test('pure duplicate environment helpers enforce 100-rune limit, fresh IDs, and reset currentValue to initialValue', () => {
  const duplicateMod = loadTsFile('../packages/common/src/lib/duplicate.ts', {});

  assert.equal(duplicateMod.resolveDuplicateEnvironmentName('Staging', true), 'Staging copy');
  assert.equal(duplicateMod.resolveDuplicateEnvironmentName('Staging', false), 'Staging');

  // 96 chars + " copy" (5 chars) = 101 -> throws NAME_TOO_LONG
  assert.throws(
    () => duplicateMod.resolveDuplicateEnvironmentName('a'.repeat(96), true),
    (err) => err instanceof duplicateMod.DuplicateValidationError && err.code === 'NAME_TOO_LONG',
  );
  // 95 chars + " copy" = 100 -> allowed
  assert.equal(duplicateMod.resolveDuplicateEnvironmentName('a'.repeat(95), true).length, 100);

  let idCounter = 0;
  const sourceEnv = {
    id: 'env-src',
    name: 'Dev',
    minRole: 'maintainer',
    variables: [
      { id: 'v1', key: 'baseUrl', value: 'https://example.com', initialValue: 'https://example.com', currentValue: 'http://localhost:3000', enabled: true },
      { id: 'v2', key: 'apiKey', value: 'placeholder', initialValue: 'placeholder', currentValue: 'secret-local-token', enabled: false },
    ],
    createdAt: 100,
    updatedAt: 200,
  };

  const clonedSame = duplicateMod.duplicateEnvironmentData(sourceEnv, {
    sameContainer: true,
    deps: { generateId: () => `gen-${++idCounter}`, now: () => 5000 },
  });
  assert.notEqual(clonedSame.id, 'env-src');
  assert.equal(clonedSame.name, 'Dev copy');
  assert.equal(clonedSame.minRole, 'maintainer');
  assert.notEqual(clonedSame.variables[0].id, 'v1');
  assert.equal(clonedSame.variables[0].initialValue, 'https://example.com');
  assert.equal(clonedSame.variables[0].currentValue, 'https://example.com');
  assert.notEqual(clonedSame.variables[1].id, 'v2');
  assert.equal(clonedSame.variables[1].initialValue, 'placeholder');
  assert.equal(clonedSame.variables[1].currentValue, 'placeholder');
  assert.equal(clonedSame.variables[1].enabled, false);
  assert.equal(new Set([clonedSame.id, clonedSame.variables[0].id, clonedSame.variables[1].id]).size, 3);

  const sanitizedCloud = duplicateMod.duplicateEnvironmentData(sourceEnv, {
    sameContainer: false,
    sanitizeForCloud: true,
    deps: { generateId: () => `cloud-${++idCounter}`, now: () => 6000 },
  });
  assert.equal(sanitizedCloud.name, 'Dev');
  assert.equal(sanitizedCloud.minRole, 'reader');
  const upstream = duplicateMod.formatImportDuplicateEnvironmentPayload(sanitizedCloud);
  assert.equal(upstream.name, 'Dev');
  assert.equal(upstream.variables[0].currentValue, undefined);
  assert.equal(upstream.variables[0].initialValue, 'https://example.com');

  assert.equal(
    duplicateMod.isPendingDuplicateIntentVisibleInWorkspace(
      { kind: 'import_duplicate_env', sourceOfflineWorkspaceId: 'default', targetScope: { id: 'ws-1', type: 'workspace', name: 'Personal' } },
      { workspaceMode: 'offline', activeOfflineWorkspaceId: 'default' },
    ),
    true,
  );
  assert.equal(
    duplicateMod.isPendingDuplicateIntentVisibleInWorkspace(
      { kind: 'import_duplicate_env', sourceOfflineWorkspaceId: 'ws-other', targetScope: { id: 'ws-1', type: 'workspace', name: 'Personal' } },
      { workspaceMode: 'offline', activeOfflineWorkspaceId: 'default' },
    ),
    false,
  );
});

test('offline duplicateEnvironment supports same/different offline workspaces, keeps activeEnvironmentId unchanged, and rolls back on persistence error', async () => {
  const { createStore } = createStoreHarness();
  const store = await createStore();
  const defaultWsId = store.getState().activeOfflineWorkspaceId;
  const ws2Id = store.getState().createOfflineWorkspace('Workspace B');
  store.getState().switchOfflineWorkspace(defaultWsId);

  const sourceEnv = {
    id: 'env-1',
    name: 'Dev',
    minRole: 'reader',
    variables: [
      { id: 'v1', key: 'token', value: 'init-val', initialValue: 'init-val', currentValue: 'local-secret', enabled: true },
    ],
    createdAt: 1000,
    updatedAt: 1000,
  };
  store.setState({
    workspaceMode: 'offline',
    environments: [sourceEnv],
    activeEnvironmentId: 'env-1',
  });

  // Same offline workspace -> "Dev copy", currentValue reset, activeEnvironmentId stays 'env-1'
  const sameRes = await store.getState().duplicateEnvironment('env-1', {
    id: defaultWsId,
    name: 'Default Workspace',
    type: 'offline_workspace',
  });
  assert.equal(sameRes.success, true);
  assert.equal(sameRes.name, 'Dev copy');
  assert.equal(store.getState().activeEnvironmentId, 'env-1');
  const copiedSame = store.getState().environments.find((e) => e.id === sameRes.createdEnvironmentId);
  assert.ok(copiedSame);
  assert.equal(copiedSame.variables[0].initialValue, 'init-val');
  assert.equal(copiedSame.variables[0].currentValue, 'init-val');

  // Other offline workspace -> "Dev", stored in offlineScopeCache[ws2Id]
  const crossRes = await store.getState().duplicateEnvironment('env-1', {
    id: ws2Id,
    name: 'Workspace B',
    type: 'offline_workspace',
  });
  assert.equal(crossRes.success, true);
  assert.equal(crossRes.name, 'Dev');
  const ws2Cache = store.getState().offlineScopeCache[ws2Id];
  assert.equal(ws2Cache.environments.length, 1);
  assert.equal(ws2Cache.environments[0].variables[0].currentValue, 'init-val');

  // Persistence failure rolls back in-memory addition
  let failPersist = false;
  const memory = new Map();
  const flakyStorage = {
    getItem: async (k) => memory.get(k) ?? null,
    setItem: async (k, v) => {
      if (failPersist) throw new Error('disk full');
      memory.set(k, v);
    },
    removeItem: async (k) => { memory.delete(k); },
  };
  const flakyHarness = createStoreHarness({ storage: flakyStorage });
  const flakyStore = await flakyHarness.createStore();
  const flakyDefaultWsId = flakyStore.getState().activeOfflineWorkspaceId;
  flakyStore.setState({ workspaceMode: 'offline', environments: [sourceEnv], activeEnvironmentId: 'env-1' });
  failPersist = true;
  const failRes = await flakyStore.getState().duplicateEnvironment('env-1', {
    id: flakyDefaultWsId,
    name: 'Default Workspace',
    type: 'offline_workspace',
  });
  assert.equal(failRes.success, false);
  assert.equal(flakyStore.getState().environments.length, 1);
});

test('cloud & offline->cloud duplicateEnvironment handles permissions, 1.2s debounce flush, idempotent retry, and project->personal block', async () => {
  let importCalls = 0;
  let dupCalls = 0;
  let updateCalls = 0;
  let shouldFailOnce = true;

  const { createStore, cloudApiMod } = createStoreHarness({
    cloudClientOverrides: {
      updateScopeEnvironment: async (_api, _tok, envId, updates) => {
        updateCalls++;
        return { id: envId, name: updates.name, variables: updates.variables, version: 2, min_role: updates.min_role || 'reader', updated_at: '2026-12-01T00:00:00Z' };
      },
      importDuplicateEnvironment: async (_api, _tok, scope, env, opId) => {
        importCalls++;
        if (shouldFailOnce) {
          shouldFailOnce = false;
          throw new cloudApiMod.CloudApiError('Network hiccup', 503);
        }
        return {
          operation_id: opId,
          status: 'committed',
          environment_id: 'cloud-env-new',
          workspace_id: scope.type === 'workspace' ? scope.id : null,
          project_id: scope.type === 'project' ? scope.id : null,
          name: env.name,
          min_role: 'reader',
          version: 1,
          updated_at: '2026-12-01T00:00:00Z',
          variable_count: env.variables.length,
        };
      },
      duplicateScopeEnvironment: async (_api, _tok, _envId, scope, opId) => {
        dupCalls++;
        return {
          operation_id: opId,
          status: 'committed',
          environment_id: 'cloud-env-dup-2',
          workspace_id: scope.type === 'workspace' ? scope.id : null,
          project_id: scope.type === 'project' ? scope.id : null,
          name: 'Prod copy',
          min_role: 'contributor',
          version: 1,
          updated_at: '2026-12-01T00:00:00Z',
          variable_count: 1,
        };
      },
      fetchEnvironmentById: async (_api, _tok, envId) => ({
        id: envId,
        project_id: 'proj-1',
        name: 'Prod copy',
        min_role: 'contributor',
        version: 1,
        variables: [{ id: 'cv-1', key: 'host', value: 'https://example.com', initialValue: 'https://example.com', enabled: true }],
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      }),
    },
  });

  const store = await createStore();
  const offlineEnv = {
    id: 'off-env-1',
    name: 'Local Staging',
    variables: [{ id: 'ov-1', key: 'apiUrl', value: 'https://example.com', initialValue: 'https://example.com', currentValue: 'local-override', enabled: true }],
    createdAt: 1,
    updatedAt: 1,
  };

  store.setState({
    workspaceMode: 'offline',
    environments: [offlineEnv],
    cloudConfig: {
      apiUrl: 'https://api.example.com',
      token: 'jwt-tok',
      user: { id: 'u1', email: 'u1@example.com', role: 'user' },
      activeScope: { id: 'ws-1', name: 'Personal', type: 'workspace' },
    },
  });

  // 1. Offline -> Cloud fails transiently -> intent retained -> retryPendingDuplicateIntent succeeds
  const firstAttempt = await store.getState().duplicateEnvironment('off-env-1', {
    id: 'ws-1',
    name: 'Personal',
    type: 'workspace',
  });
  assert.equal(firstAttempt.success, false);
  assert.equal(firstAttempt.reconcilePending, true);
  assert.ok(firstAttempt.operationId);
  assert.equal(store.getState().pendingDuplicateIntents[firstAttempt.operationId].kind, 'import_duplicate_env');

  const retryAttempt = await store.getState().retryPendingDuplicateIntent(firstAttempt.operationId);
  assert.equal(retryAttempt.success, true);
  assert.equal(retryAttempt.createdEnvironmentId, 'cloud-env-new');
  assert.equal(importCalls, 2);
  assert.equal(store.getState().pendingDuplicateIntents[firstAttempt.operationId], undefined);

  // 2. Cloud Project -> Personal is blocked; Cloud Project same-scope flushes debounced update and adds hydrated copy without switching activeEnvironmentId
  const projEnv = {
    id: 'proj-env-1',
    name: 'Prod',
    minRole: 'contributor',
    version: 1,
    variables: [{ id: 'pv-1', key: 'host', value: 'https://example.com', initialValue: 'https://example.com', currentValue: 'https://example.com', enabled: true }],
    createdAt: 1,
    updatedAt: 1,
    _syncStatus: 'synced',
  };
  store.setState({
    workspaceMode: 'cloud',
    environments: [projEnv],
    activeEnvironmentId: 'proj-env-1',
    cloudConfig: {
      apiUrl: 'https://api.example.com',
      token: 'jwt-tok',
      user: { id: 'u1', email: 'u1@example.com', role: 'user' },
      activeScope: { id: 'proj-1', name: 'Project Alpha', type: 'project', role: 'contributor' },
    },
  });

  const blockedPersonal = await store.getState().duplicateEnvironment('proj-env-1', {
    id: 'ws-1',
    name: 'Personal',
    type: 'workspace',
  });
  assert.equal(blockedPersonal.success, false);
  assert.match(blockedPersonal.error, /personal workspaces/i);

  // Trigger a debounced variable edit (within 1200ms) and immediately duplicate -> flushEnvironmentCloudSync runs updateScopeEnvironment first!
  store.getState().updateEnvironmentVariable('proj-env-1', 'pv-1', { initialValue: 'https://api.example.com' });
  const cloudDupRes = await store.getState().duplicateEnvironment('proj-env-1', {
    id: 'proj-1',
    name: 'Project Alpha',
    type: 'project',
    role: 'contributor',
  });
  assert.equal(cloudDupRes.success, true);
  assert.equal(updateCalls, 1);
  assert.equal(dupCalls, 1);
  assert.equal(cloudDupRes.createdEnvironmentId, 'cloud-env-dup-2');
  assert.equal(store.getState().activeEnvironmentId, 'proj-env-1');
  const hydratedCopy = store.getState().environments.find((e) => e.id === 'cloud-env-dup-2');
  assert.ok(hydratedCopy);
  assert.equal(hydratedCopy.name, 'Prod copy');
  assert.equal(hydratedCopy.variables[0].currentValue, 'https://example.com');
});

test('DuplicateEnvironmentModal & EnvironmentModal handle pre-selected scope, unsaved drafts, and same-scope selection', async () => {
  const harness = createModalHarness();
  const dupMod = loadTsFile('../packages/common/src/lib/duplicate.ts', {});
  const jwtMod = loadTsFile('../packages/common/src/lib/jwt.ts', {});
  const requestDiffMod = loadTsFile('../packages/common/src/lib/requestDiff.ts', {});

  const duplicateCalls = [];
  const updateEnvCalls = [];
  const storeState = {
    workspaceMode: 'offline',
    offlineWorkspaces: [
      { id: 'default', name: 'Default Offline' },
      { id: 'ws-2', name: 'Secondary Offline' },
    ],
    activeOfflineWorkspaceId: 'default',
    environments: [
      {
        id: 'env-1',
        name: 'Staging',
        minRole: 'reader',
        variables: [{ id: 'v1', key: 'baseUrl', value: 'https://example.com', initialValue: 'https://example.com', currentValue: 'secret', enabled: true }],
        createdAt: 1,
        updatedAt: 1,
      },
    ],
    activeEnvironmentId: 'env-1',
    cloudConfig: { apiUrl: 'https://api.example.com', token: '', activeScope: null },
    pendingDuplicateIntents: {},
    activeDuplicateOperationIds: {},
    setActiveEnvironmentId: () => {},
    createEnvironment: () => 'new-id',
    deleteEnvironment: () => {},
    updateEnvironment: (id, updates) => { updateEnvCalls.push({ id, updates }); },
    addEnvironmentVariable: () => {},
    updateEnvironmentVariable: () => {},
    removeEnvironmentVariable: () => {},
    resetEnvironmentCurrentValues: () => {},
    persistEnvironmentCurrentValues: () => {},
    addEnvironment: async () => 'added-id',
    replaceEnvironment: async () => {},
    duplicateEnvironment: async (envId, targetScope, opts) => {
      duplicateCalls.push({ envId, targetScope, opts });
      const created = {
        id: 'env-copy-1',
        name: 'Staging copy',
        minRole: 'reader',
        variables: [{ id: 'v2', key: 'baseUrl', value: 'https://example.com', initialValue: 'https://example.com', currentValue: 'https://example.com', enabled: true }],
        createdAt: 2,
        updatedAt: 2,
      };
      storeState.environments = [...storeState.environments, created];
      return {
        success: true,
        createdEnvironmentId: 'env-copy-1',
        targetScope,
        name: 'Staging copy',
        minRole: 'reader',
      };
    },
    retryPendingDuplicateIntent: async () => ({ success: false }),
    clearPendingDuplicateIntent: () => {},
  };

  const makeStubs = (reactImpl) => ({
    react: reactImpl,
    'lucide-react': createIconProxy(),
    useApiStore: { useApiStore: (selector) => selector(storeState) },
    cloudSession: { isCloudSessionActive: () => false },
    cloudApi: {
      fetchUserWorkspaces: async () => [],
      fetchUserTeams: async () => [],
      fetchTeamProjects: async () => [],
    },
    jwt: jwtMod,
    duplicate: dupMod,
    requestDiff: requestDiffMod,
    postman: { importPostmanEnvironment: () => ({}) },
    httpEnv: { isHttpClientEnvJson: () => false, importHttpClientEnvironments: () => [] },
    editorHelper: { handleCodeEditorKeyDown: () => {} },
    context: {
      useCloudClient: () => null,
      useProductPolicy: () => ({ edition: 'full', workspace: { cloud: true, offline: true } }),
      usePlatformAdapter: () => null,
    },
    backNavigation: { useBackHandler: () => {} },
    ConfirmModal: { ConfirmModal: () => null },
    EnvironmentConflictModal: { EnvironmentConflictModal: () => null },
    EnvironmentPermissionModal: { EnvironmentPermissionModal: () => null },
    ExportModal: { ExportModal: () => null },
    OverviewMetadataCard: { OverviewMetadataCard: () => null },
  });

  const envStubs = makeStubs(harness.MockReact);
  const dupModalMod = loadTsFile('../packages/common/src/components/DuplicateEnvironmentModal.tsx', makeStubs(harness.MockReact), {
    window: harness.mockWindow,
    document: harness.mockDocument,
  });
  envStubs.DuplicateEnvironmentModal = dupModalMod;

  const envModalMod = loadTsFile('../packages/common/src/components/EnvironmentModal.tsx', envStubs, {
    window: harness.mockWindow,
    document: harness.mockDocument,
  });

  harness.mount(envModalMod.EnvironmentModal, { isOpen: true, onClose: () => {} });
  await harness.flush();

  // Edit a variable key draft without saving, then click Duplicate header button
  const keyInput = collectNodes(harness.getTree(), (n) => n.type === 'input' && n.props?.placeholder === 'e.g. baseUrl')[0];
  assert.ok(keyInput);
  keyInput.props.onChange({ target: { value: 'apiHost' } });
  harness.rerender();

  const dupBtn = collectNodes(harness.getTree(), (n) => n.type === 'button' && getText(n).includes('Duplicate') && n.props?.title === 'Duplicate Environment')[0];
  assert.ok(dupBtn);
  dupBtn.props.onClick();
  harness.rerender();

  // Unsaved Variable Changes prompt appears before opening DuplicateEnvironmentModal
  assert.ok(getText(harness.getTree()).includes('Unsaved Variable Changes'));
  const saveChangesBtn = collectNodes(harness.getTree(), (n) => n.type === 'button' && getText(n).includes('Save Changes'))[0];
  assert.ok(saveChangesBtn);
  saveChangesBtn.props.onClick();
  harness.rerender();
  await harness.flush();

  assert.equal(updateEnvCalls.length, 1);
  assert.equal(updateEnvCalls[0].updates.variables[0].key, 'apiHost');

  // Now DuplicateEnvironmentModal element is opened with saved variable key 'apiHost'
  const dupModalNode = collectNodes(harness.getTree(), (n) => n.type === dupModalMod.DuplicateEnvironmentModal)[0];
  assert.ok(dupModalNode);
  assert.equal(dupModalNode.props.isOpen, true);
  assert.equal(dupModalNode.props.environment.variables[0].key, 'apiHost');

  // Mount DuplicateEnvironmentModal directly with those props to verify pre-selected scope, preview, and submit flow
  const dupHarness = createModalHarness();
  const dupModalDirect = loadTsFile('../packages/common/src/components/DuplicateEnvironmentModal.tsx', makeStubs(dupHarness.MockReact), {
    window: dupHarness.mockWindow,
    document: dupHarness.mockDocument,
  });
  dupHarness.mount(dupModalDirect.DuplicateEnvironmentModal, dupModalNode.props);
  await dupHarness.flush();

  const treeText = getText(dupHarness.getTree());
  assert.ok(treeText.includes('Duplicate Environment'));
  assert.ok(treeText.includes('Staging copy'));
  assert.ok(treeText.includes('Current values will be reset to Initial values'));

  const confirmDupBtn = collectNodes(dupHarness.getTree(), (n) => n.type === 'button' && getText(n).includes('Duplicate Environment'))[0];
  assert.ok(confirmDupBtn);
  await confirmDupBtn.props.onClick();
  await dupHarness.flush();

  assert.equal(duplicateCalls.length, 1);
  assert.equal(duplicateCalls[0].targetScope.id, 'default');
  assert.equal(storeState.activeEnvironmentId, 'env-1');

  // EnvironmentModal now displays the newly created "Staging copy" selected in the editor
  harness.rerender();
  await harness.flush();
  const nameInputs = collectNodes(harness.getTree(), (n) => n.type === 'input' && n.props?.value === 'Staging copy');
  assert.equal(nameInputs.length, 1);

  // Single-environment project scope as superadmin still renders an enabled Delete Environment button
  const singleHarness = createModalHarness();
  const singleState = {
    ...storeState,
    workspaceMode: 'cloud',
    environments: [
      {
        id: 'cloud-env-only',
        name: 'Staging',
        minRole: 'admin',
        variables: [],
        createdAt: 1,
        updatedAt: 1,
      },
    ],
    activeEnvironmentId: null,
    cloudConfig: {
      apiUrl: 'https://api.example.com',
      token: '',
      user: { id: 'sa-1', email: 'sa@example.com', role: 'superadmin' },
      activeScope: { id: 'proj-1', name: 'Project Alpha', type: 'project', role: 'reader' },
    },
  };
  const singleStubs = {
    ...makeStubs(singleHarness.MockReact),
    useApiStore: { useApiStore: (selector) => selector(singleState) },
  };
  const singleEnvModalMod = loadTsFile('../packages/common/src/components/EnvironmentModal.tsx', singleStubs, {
    window: singleHarness.mockWindow,
    document: singleHarness.mockDocument,
  });
  singleHarness.mount(singleEnvModalMod.EnvironmentModal, { isOpen: true, onClose: () => {} });
  await singleHarness.flush();
  const deleteBtn = collectNodes(
    singleHarness.getTree(),
    (n) => n.type === 'button' && n.props?.title === 'Delete Environment',
  )[0];
  assert.ok(deleteBtn, 'Delete Environment button must be shown even when only 1 environment exists');
  assert.equal(deleteBtn.props.disabled, false, 'Superadmin must be able to delete the single environment in a project');
});

test('EnvironmentModal always selects the active environment whenever reopened', async () => {
  const harness = createModalHarness();
  const jwtMod = loadTsFile('../packages/common/src/lib/jwt.ts', {});
  const requestDiffMod = loadTsFile('../packages/common/src/lib/requestDiff.ts', {});

  const envs = [
    { id: 'env-a', name: 'Env A', minRole: 'reader', variables: [], createdAt: 1, updatedAt: 1 },
    { id: 'env-b', name: 'Env B', minRole: 'reader', variables: [], createdAt: 2, updatedAt: 2 },
    { id: 'env-c', name: 'Env C', minRole: 'reader', variables: [], createdAt: 3, updatedAt: 3 },
  ];

  const storeState = {
    workspaceMode: 'offline',
    offlineWorkspaces: [{ id: 'default', name: 'Default Offline' }],
    activeOfflineWorkspaceId: 'default',
    environments: envs,
    activeEnvironmentId: 'env-b',
    cloudConfig: { apiUrl: 'https://api.example.com', token: '', activeScope: null },
    setActiveEnvironmentId: (id) => { storeState.activeEnvironmentId = id; },
    createEnvironment: () => 'new-id',
    deleteEnvironment: () => {},
    updateEnvironment: () => {},
    addEnvironmentVariable: () => {},
    updateEnvironmentVariable: () => {},
    removeEnvironmentVariable: () => {},
    resetEnvironmentCurrentValues: () => {},
    persistEnvironmentCurrentValues: () => {},
    addEnvironment: async () => 'added-id',
    replaceEnvironment: async () => {},
  };

  const envModalMod = loadTsFile('../packages/common/src/components/EnvironmentModal.tsx', {
    react: harness.MockReact,
    'lucide-react': createIconProxy(),
    useApiStore: { useApiStore: (selector) => selector(storeState) },
    jwt: jwtMod,
    requestDiff: requestDiffMod,
    postman: { importPostmanEnvironment: () => ({}) },
    httpEnv: { isHttpClientEnvJson: () => false, importHttpClientEnvironments: () => [] },
    editorHelper: { handleCodeEditorKeyDown: () => {} },
    context: { usePlatformAdapter: () => null },
    backNavigation: { useBackHandler: () => {} },
    ConfirmModal: { ConfirmModal: () => null },
    DuplicateEnvironmentModal: { DuplicateEnvironmentModal: () => null },
    EnvironmentConflictModal: { EnvironmentConflictModal: () => null },
    EnvironmentPermissionModal: { EnvironmentPermissionModal: () => null },
    ExportModal: { ExportModal: () => null },
    OverviewMetadataCard: { OverviewMetadataCard: () => null },
  }, {
    window: harness.mockWindow,
    document: harness.mockDocument,
  });

  const getSelectedEnvName = () => {
    const nameInput = collectNodes(
      harness.getTree(),
      (n) => n.type === 'input' && n.props?.type === 'text' && ['Env A', 'Env B', 'Env C'].includes(n.props?.value),
    )[0];
    return nameInput?.props?.value ?? null;
  };

  // Mount closed while Env A is active (simulating initial app mount before switching)
  storeState.activeEnvironmentId = 'env-a';
  harness.mount(envModalMod.EnvironmentModal, { isOpen: false, onClose: () => {} });
  await harness.flush();

  // Switch active environment to Env B, then open Manage Environments
  storeState.activeEnvironmentId = 'env-b';
  harness.rerender({ isOpen: true, onClose: () => {} });
  await harness.flush();
  assert.equal(getSelectedEnvName(), 'Env B');

  // User browses Env A inside the modal, closes, then reopens while Env B is still active
  const envARow = collectNodes(
    harness.getTree(),
    (n) => n.type === 'div' && typeof n.props?.onClick === 'function' && getText(n).includes('Env A') && !getText(n).includes('Env B'),
  )[0];
  assert.ok(envARow, 'Env A sidebar row should be clickable');
  envARow.props.onClick();
  harness.rerender({ isOpen: true, onClose: () => {} });
  assert.equal(getSelectedEnvName(), 'Env A');

  harness.rerender({ isOpen: false, onClose: () => {} });
  await harness.flush();
  harness.rerender({ isOpen: true, onClose: () => {} });
  await harness.flush();
  assert.equal(getSelectedEnvName(), 'Env B');

  // Close, switch active environment to Env C, reopen -> shows Env C
  harness.rerender({ isOpen: false, onClose: () => {} });
  await harness.flush();
  storeState.activeEnvironmentId = 'env-c';
  harness.rerender({ isOpen: true, onClose: () => {} });
  await harness.flush();
  assert.equal(getSelectedEnvName(), 'Env C');

  // Close, deactivate environment (null), reopen -> falls back to first environment (Env A)
  harness.rerender({ isOpen: false, onClose: () => {} });
  await harness.flush();
  storeState.activeEnvironmentId = null;
  harness.rerender({ isOpen: true, onClose: () => {} });
  await harness.flush();
  assert.equal(getSelectedEnvName(), 'Env A');

  // Close, set stale/unknown active environment ID, reopen -> falls back to first environment (Env A)
  harness.rerender({ isOpen: false, onClose: () => {} });
  await harness.flush();
  storeState.activeEnvironmentId = 'env-missing';
  harness.rerender({ isOpen: true, onClose: () => {} });
  await harness.flush();
  assert.equal(getSelectedEnvName(), 'Env A');
});
