import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { loadTsGraph } from './helpers/loadTsGraph.mjs';

const require = createRequire(import.meta.url);
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const tick = () => new Promise(setImmediate);
const json = (data, status = 200) => new Response(JSON.stringify({ data }), { status });
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

const i18nRoot = path.resolve(new URL('../packages/common/src/i18n', import.meta.url).pathname);
const i18nCache = new Map();

function loadI18nModule(relPath, reactLib) {
  const cacheKey = `${relPath}::${reactLib ? 'custom' : 'default'}`;
  if (i18nCache.has(cacheKey)) return i18nCache.get(cacheKey);
  const absPath = path.resolve(i18nRoot, relPath);
  const source = fs.readFileSync(absPath, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
    },
  }).outputText;
  const moduleObj = { exports: {} };
  i18nCache.set(cacheKey, moduleObj.exports);
  const resolveLocal = (specifier) => {
    const base = path.resolve(path.dirname(absPath), specifier);
    for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return path.relative(i18nRoot, candidate);
      }
    }
    throw new Error(`Unable to resolve i18n module ${specifier} from ${relPath}`);
  };
  vm.runInNewContext(compiled, {
    exports: moduleObj.exports,
    module: moduleObj,
    console,
    require: (id) => {
      if (id === 'react') return reactLib || require('react');
      if (id.startsWith('.')) return loadI18nModule(resolveLocal(id), reactLib);
      return require(id);
    },
  }, { filename: absPath });
  return moduleObj.exports;
}

// Use the same TypeScript/VM approach as security-client.test.mjs. No server or credentials required.
function load(file, overrides = {}, globals = {}) {
  if (file === 'packages/common/src/lib/cloudApi.ts') {
    return loadTsGraph(path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', file), {
      transformSource: (src) => src.replaceAll('import.meta.env', 'VITE_ENV'),
      globals: {
        console, Headers, Response, Request, TextEncoder, TextDecoder, URL, URLSearchParams,
        AbortController, Blob, Error, VITE_ENV: {}, ...globals,
      },
      externalRequire: (id) => (id in overrides ? overrides[id] : require(id)),
    });
  }
  const source = read(file).replaceAll('import.meta.env', 'VITE_ENV');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports, console, Headers, Response, TextEncoder, URL, Error, VITE_ENV: {},
    require: (id) => id in overrides ? overrides[id]
      : (id === '../lib/permissions' || id === './lib/permissions') ? load('apps/hub/src/lib/permissions.ts', {}, globals)
      : (id === '../lib/hubHelpers' || id === './lib/hubHelpers') ? load('apps/hub/src/lib/hubHelpers.ts', {}, globals)
      : (id === '../lib/userDirectory' || id === './lib/userDirectory') ? load('apps/hub/src/lib/userDirectory.ts', {}, globals)
      : (id === '../extensions/hubExtensions' || id === './extensions/hubExtensions') ? load('apps/hub/src/extensions/hubExtensions.ts', {}, globals)
      : (id === '../lib/routes' || id === './lib/routes') ? load('apps/hub/src/lib/routes.ts', {}, globals)
      : id === '@airrest/common/i18n' ? loadI18nModule('index.ts', overrides.react)
        : id === '@airrest/common/i18n/rich' ? loadI18nModule('rich.tsx', overrides.react)
          : id === '@airrest/common/cloud' ? load('packages/common/src/lib/cloudApi.ts', {}, globals)
            : id === '@airrest/common/capabilities' ? load('packages/common/src/lib/serverCapabilities.ts', {}, globals)
            : id === '@airrest/common/jwt' ? load('packages/common/src/lib/jwt.ts', {}, globals)
            : id === '@airrest/common/session-lease' ? load('packages/common/src/workspace/sessionLease.ts', {}, globals)
            : id === '@airrest/common/date' ? load('packages/common/src/lib/dateFormat.ts', {}, globals)
            : (id === '../pages/LandingView' || id === './pages/LandingView') ? { LandingView: () => null }
            : (id === '../pages/DocsView' || id === './pages/DocsView') ? { DocsView: () => null }
            : (id === '../pages/ReleasesView' || id === './pages/ReleasesView') ? { ReleasesView: () => null }
              : id === '@airrest/common/configuration' ? load('packages/common/src/distributionConfig.ts', {
              './productPolicy': load('packages/common/src/productPolicy.ts', {}, globals),
            }, globals)
              : require(id),
    ...globals,
  }, { filename: file });
  return exports;
}

function session(fetch, env = {}, persisted = null, customExtensions = null) {
  const api = load('apps/hub/src/lib/api.ts', {}, { fetch, VITE_ENV: env });
  const permissions = load('apps/hub/src/lib/permissions.ts');
  const extensions = customExtensions ?? load('apps/hub/src/extensions/hubExtensions.ts');
  const { useHubStore: store } = load('apps/hub/src/store/useHubStore.ts', {
    '../lib/api': api,
    '../lib/permissions': permissions,
    '../extensions/hubExtensions': extensions,
  }, {
    VITE_ENV: env,
    localStorage: { getItem: () => persisted, setItem() { }, removeItem() { } },
  });
  return { api, store };
}
const user = { id: 'user', name: 'Tester', email: 'tester@example.com', role: 'superadmin' };
function login(store, id = 'old') {
  store.getState().setAuth({ ...user, id }, `${id}-access`, `${id}-refresh`, '2030-01-01T00:00:00Z');
}
function request(api, store, endpoint = '/api/v1/teams') {
  const { apiUrl, token, refreshToken } = store.getState();
  return api.fetchWithAuth(endpoint, { apiUrl, token, refreshToken });
}

test('changing servers clears credentials, selection, and navigation before the next request', async () => {
  const calls = [];
  const { api, store } = session(async (url, options) => {
    calls.push({ url, options });
    return json([]);
  });
  login(store);
  store.getState().setSelectedTeamId('team');
  store.getState().setSelectedProjectId('project');
  store.getState().setActiveTab('users');
  store.getState().setApiUrl('https://example.com/');
  assert.equal(store.getState().token, null);
  assert.equal(store.getState().refreshToken, null);
  assert.equal(store.getState().user, null);
  assert.equal(store.getState().selectedTeamId, null);
  assert.equal(store.getState().selectedProjectId, null);
  assert.equal(store.getState().activeTab, 'teams');
  await request(api, store);
  assert.equal(calls[0].options.headers.has('Authorization'), false);
  assert.equal(calls.length, 1);
});

test('saving the same normalized server keeps the session', () => {
  const { store } = session(() => assert.fail('unexpected fetch'));
  login(store);
  store.getState().setApiUrl(` ${store.getState().apiUrl}/// `);
  assert.equal(store.getState().token, 'old-access');
});

test('configured server migration clears persisted credentials', () => {
  const persisted = JSON.stringify({ state: { apiUrl: 'http://localhost:8080', token: 'old-access', refreshToken: 'old-refresh', user }, version: 0 });
  const { store } = session(() => assert.fail('unexpected fetch'), { VITE_API_URL: 'https://example.com' }, persisted);
  assert.equal(store.getState().apiUrl, 'https://example.com');
  assert.equal(store.getState().token, null);
});

test('locked Hub URL resets missing or empty persisted apiUrl and clears credentials', () => {
  for (const persistedState of [
    { apiUrl: '', token: 'old-access', refreshToken: 'old-refresh', user },
    { token: 'old-access', refreshToken: 'old-refresh', user },
    { apiUrl: null, token: 'old-access', refreshToken: 'old-refresh', user },
  ]) {
    const persisted = JSON.stringify({ state: persistedState, version: 0 });
    const { store } = session(
      () => assert.fail('unexpected fetch'),
      { VITE_API_URL: 'https://locked.example.com', VITE_ALLOW_CUSTOM_URL: 'false' },
      persisted,
    );
    assert.equal(store.getState().apiUrl, 'https://locked.example.com');
    assert.equal(store.getState().token, null);
    assert.equal(store.getState().refreshToken, null);
    assert.equal(store.getState().user, null);
  }
});

for (const refreshStatus of [200, 401]) {
  test(`late refresh ${refreshStatus} cannot replace or evict a new login`, async () => {
    const refresh = deferred();
    let calls = 0;
    const { api, store } = session(async (url) => {
      calls++;
      return url.endsWith('/auth/refresh') ? refresh.promise : json({}, 401);
    });
    login(store);
    const old = assert.rejects(request(api, store), /Session changed/);
    await tick();
    store.getState().logout();
    login(store, 'new');
    refresh.resolve(json({ token: 'renewed-old', refresh_token: 'renewed-old-refresh' }, refreshStatus));
    await old;
    assert.equal(store.getState().token, 'new-access');
    assert.equal(calls, 2, 'obsolete requests must not retry');
  });
}

test('a late initial 401 cannot refresh after switching servers', async () => {
  const response = deferred();
  let calls = 0;
  const { api, store } = session(() => { calls++; return response.promise; });
  login(store);
  const old = assert.rejects(request(api, store), /Session changed/);
  store.getState().setApiUrl('https://example.com');
  login(store, 'new');
  response.resolve(json({}, 401));
  await old;
  assert.equal(calls, 1);
  assert.equal(store.getState().token, 'new-access');
});

test('a late retry 401 cannot evict a new login', async () => {
  const retry = deferred();
  let calls = 0;
  const { api, store } = session(async () => {
    calls++;
    if (calls === 1) return json({}, 401);
    if (calls === 2) return json({ token: 'renewed', refresh_token: 'renewed-refresh' });
    return retry.promise;
  });
  login(store);
  const old = assert.rejects(request(api, store), /Session changed/);
  await tick();
  login(store, 'new');
  retry.resolve(json({}, 401));
  await old;
  assert.equal(store.getState().token, 'new-access');
});

test('auth eviction callback rejects mismatched tokens and accepts matching tokens', () => {
  let evictionHandler;
  const fakeApi = {
    DEFAULT_API_URL: 'http://localhost:8080',
    registerHubTokenRefresh() { },
    registerHubAuthEvicted(cb) { evictionHandler = cb; },
    invalidateHubSession() { },
  };
  const { useHubStore: store } = load('apps/hub/src/store/useHubStore.ts', { '../lib/api': fakeApi }, {
    localStorage: { getItem: () => null, setItem() { }, removeItem() { } },
  });
  login(store, 'active');
  assert.equal(store.getState().token, 'active-access');

  // Mismatched token or refresh token must not log out
  evictionHandler({ token: 'other-access', refreshToken: 'other-refresh' });
  assert.equal(store.getState().token, 'active-access');

  // Matching token logs out
  evictionHandler({ token: 'active-access', refreshToken: 'active-refresh' });
  assert.equal(store.getState().token, null);
});

test('concurrent requests in the same session share one refresh and retry successfully', async () => {
  const refresh = deferred();
  let refreshes = 0;
  const { api, store } = session(async (url, options) => {
    if (url.endsWith('/auth/refresh')) { refreshes++; return refresh.promise; }
    return json([], options.headers.get('Authorization') === 'Bearer renewed' ? 200 : 401);
  });
  login(store);
  const first = request(api, store);
  const second = request(api, store);
  await tick();
  refresh.resolve(json({ token: 'renewed', refresh_token: 'renewed-refresh' }));
  assert.equal((await first).status, 200);
  assert.equal((await second).status, 200);
  assert.equal(refreshes, 1);
  assert.equal(store.getState().token, 'renewed');
});

test('a new session refresh is independent of an old pending refresh', async () => {
  const oldRefresh = deferred();
  const seen = [];
  const { api, store } = session(async (url, options) => {
    if (url.endsWith('/auth/refresh')) {
      const refreshToken = JSON.parse(options.body).refresh_token;
      seen.push(refreshToken);
      return refreshToken === 'old-refresh' ? oldRefresh.promise : json({ token: 'renewed-new', refresh_token: 'renewed-new-refresh' });
    }
    return json([], options.headers.get('Authorization') === 'Bearer renewed-new' ? 200 : 401);
  });
  login(store);
  const old = assert.rejects(request(api, store), /Session changed/);
  await tick();
  login(store, 'new');
  assert.equal((await request(api, store)).status, 200);
  assert.deepEqual(seen, ['old-refresh', 'new-refresh']);
  oldRefresh.resolve(json({}, 401));
  await old;
  assert.equal(store.getState().token, 'renewed-new');
});

test('logout and ordinary-user login reset and reject users navigation', () => {
  const { store } = session(() => assert.fail('unexpected fetch'));
  login(store);
  store.getState().setActiveTab('users');
  store.getState().logout();
  store.getState().setAuth({ ...user, role: 'user' }, 'access', 'refresh', 'future');
  assert.equal(store.getState().activeTab, 'teams');
  store.getState().setActiveTab('users');
  assert.equal(store.getState().activeTab, 'teams');
});

// Named hook state avoids brittle numeric hook indexes while exercising the actual components.
function component(file, exportName, initialState = {}, api = {}, extraOverrides = {}, globals = {}) {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const names = [];
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isArrayBindingPattern(node.name) && node.initializer && ts.isCallExpression(node.initializer) && node.initializer.expression.getText(source) === 'useState') {
      names.push(node.name.elements[0].getText(source));
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  let index = 0;
  const state = { ...initialState };
  const effects = [];
  const store = {
    apiUrl: 'https://example.com', token: 'access', refreshToken: 'refresh', user, selectedTeamId: 't', selectedProjectId: 'p', activeTab: 'teams',
    featurePolicy: { flags: { 'collection.move': true, 'collection.delete': true, 'collection.export': true }, revision: 1, updated_at: 'now' },
    featurePolicyFetchedAt: Date.now(),
    setFeaturePolicy(policy, fetchedAt = Date.now()) { store.featurePolicy = policy; store.featurePolicyFetchedAt = policy ? fetchedAt : null; },
    setSelectedTeamId(id) { store.selectedTeamId = id; store.selectedProjectId = null; },
    setSelectedProjectId(id) { store.selectedProjectId = id; },
    setActiveTab(tab) { store.activeTab = tab; },
    setApiUrl(url) { store.apiUrl = url; },
    setAuth(user, token, refreshToken, tokenExpiresAt) { store.user = user; store.token = token; store.refreshToken = refreshToken; store.tokenExpiresAt = tokenExpiresAt; },
    applyAuthSession(nextUser, token, refreshToken, tokenExpiresAt) { store.user = nextUser; store.token = token; store.refreshToken = refreshToken; store.tokenExpiresAt = tokenExpiresAt; },
    updateUser(nextUser) { store.user = nextUser; },
    logout() { store.user = null; store.token = null; store.refreshToken = null; store.tokenExpiresAt = null; },
  };
  const useHubStore = Object.assign((selector) => selector(store), { getState: () => store });
  const stub = (name) => ({ [name]: () => React.createElement('span', null, name) });
  const reactOverride = {
    ...React,
    useState(initial) {
      const name = names[index++];
      if (!(name in state)) state[name] = typeof initial === 'function' ? initial() : initial;
      return [state[name], (value) => { state[name] = typeof value === 'function' ? value(state[name]) : value; }];
    },
    useEffect(effect) { effects.push(effect); },
    useMemo(fn) { return fn(); },
    useRef(initial) { return { current: initial }; },
  };
  reactOverride.default = reactOverride;
  const apiWithDefaults = {
    ALLOW_CUSTOM_API_URL: true,
    DEFAULT_API_URL: 'https://example.com',
    validateHubApiUrl: (raw) => String(raw || '').trim(),
    ...api,
  };
  const extensions = load('apps/hub/src/extensions/hubExtensions.ts', {}, globals);
  const routes = load('apps/hub/src/lib/routes.ts', {}, globals);
  const hubModalExports = load('apps/hub/src/components/HubModal.tsx', { react: reactOverride }, globals);
  const auditLib = load('apps/hub/src/lib/audit.ts');
  const auditMetadataBannerExports = load('apps/hub/src/components/AuditMetadataBanner.tsx', {
    react: reactOverride,
    '../lib/audit': auditLib,
  });
  const overrides = {
    react: reactOverride,
    '../store/useHubStore': { useHubStore }, './store/useHubStore': { useHubStore },
    '../lib/api': apiWithDefaults, './lib/api': apiWithDefaults,
    '../lib/trashApi': load('apps/hub/src/lib/trashApi.ts', {
      './api': apiWithDefaults,
      '@airrest/common/cloud': load('packages/common/src/lib/cloudApi.ts'),
    }, globals),
    '../../lib/trashApi': load('apps/hub/src/lib/trashApi.ts', {
      './api': apiWithDefaults,
      '@airrest/common/cloud': load('packages/common/src/lib/cloudApi.ts'),
    }, globals),
    '../lib/permissions': load('apps/hub/src/lib/permissions.ts'),
    './lib/permissions': load('apps/hub/src/lib/permissions.ts'),
    '../lib/hubHelpers': load('apps/hub/src/lib/hubHelpers.ts'),
    './lib/hubHelpers': load('apps/hub/src/lib/hubHelpers.ts'),
    '../lib/environmentVariables': load('apps/hub/src/lib/environmentVariables.ts'),
    '../lib/audit': auditLib,
    '../../lib/audit': auditLib,
    '../extensions/hubExtensions': extensions,
    './extensions/hubExtensions': extensions,
    '../lib/routes': routes,
    './lib/routes': routes,
    '../components/AuditMetadataBanner': auditMetadataBannerExports,
    '../AuditMetadataBanner': auditMetadataBannerExports,
    './AuditMetadataBanner': auditMetadataBannerExports,
    '../components/MemberAuditDetailRow': load('apps/hub/src/components/MemberAuditDetailRow.tsx', {
      react: reactOverride,
      './AuditMetadataBanner': auditMetadataBannerExports,
    }, globals),
    '../components/HubModal': hubModalExports,
    './HubModal': hubModalExports,
    '../HubModal': hubModalExports,
    '../components/users/UserDetailRow': load('apps/hub/src/components/users/UserDetailRow.tsx', {
      react: reactOverride,
      '../AuditMetadataBanner': auditMetadataBannerExports,
      '../../lib/audit': auditLib,
    }, globals),
    '../components/users/UserMembershipsModal': load('apps/hub/src/components/users/UserMembershipsModal.tsx', {
      react: reactOverride,
      '../HubModal': hubModalExports,
      '../AuditMetadataBanner': auditMetadataBannerExports,
    }, globals),
    '../components/users/UserAuditLogsModal': load('apps/hub/src/components/users/UserAuditLogsModal.tsx', {
      react: reactOverride,
      '../HubModal': hubModalExports,
      '../../lib/audit': auditLib,
    }, globals),
    '../components/EditMemberRoleModal': load('apps/hub/src/components/EditMemberRoleModal.tsx', {
      react: reactOverride,
      './HubModal': hubModalExports,
    }, globals),
    '../components/MemberMultiSelectPicker': load('apps/hub/src/components/MemberMultiSelectPicker.tsx', {
      react: reactOverride,
    }, globals),
    '../components/ConfirmModal': { ConfirmModal: () => null },
    './AccountModal': stub('AccountModal'),
    './projects/projectViewHelpers': load('apps/hub/src/pages/projects/projectViewHelpers.ts', {}, globals),
    './projects/ProjectMembersTab': load('apps/hub/src/pages/projects/ProjectMembersTab.tsx', {
      react: reactOverride,
      '../../lib/permissions': load('apps/hub/src/lib/permissions.ts', {}, globals),
      '../../components/MemberAuditDetailRow': load('apps/hub/src/components/MemberAuditDetailRow.tsx', {
        react: reactOverride,
        './AuditMetadataBanner': auditMetadataBannerExports,
      }, globals),
    }, globals),
    './projects/ProjectCollectionsTab': load('apps/hub/src/pages/projects/ProjectCollectionsTab.tsx', {
      react: reactOverride,
      './projectViewHelpers': load('apps/hub/src/pages/projects/projectViewHelpers.ts', {}, globals),
      '../../components/AuditMetadataBanner': auditMetadataBannerExports,
    }, globals),
    './projects/ProjectEnvironmentsTab': load('apps/hub/src/pages/projects/ProjectEnvironmentsTab.tsx', {
      react: reactOverride,
      './projectViewHelpers': load('apps/hub/src/pages/projects/projectViewHelpers.ts', {}, globals),
      '../../components/AuditMetadataBanner': auditMetadataBannerExports,
      '../../lib/environmentVariables': load('apps/hub/src/lib/environmentVariables.ts', {}, globals),
    }, globals),
    './projects/ProjectFormModals': {
      CreateProjectModal: () => null,
      EditProjectModal: () => null,
    },
    './projects/ProjectMemberModals': load('apps/hub/src/pages/projects/ProjectMemberModals.tsx', {
      react: reactOverride,
      '../../lib/permissions': load('apps/hub/src/lib/permissions.ts', {}, globals),
      '../../components/HubModal': hubModalExports,
      '../../components/MemberMultiSelectPicker': load('apps/hub/src/components/MemberMultiSelectPicker.tsx', {
        react: reactOverride,
      }, globals),
    }, globals),
    './projects/CollectionPermissionModal': load('apps/hub/src/pages/projects/CollectionPermissionModal.tsx', {
      react: reactOverride,
      '../../components/HubModal': hubModalExports,
    }, globals),
    './projects/MoveCollectionModal': load('apps/hub/src/pages/projects/MoveCollectionModal.tsx', {
      react: reactOverride,
      '../../components/HubModal': hubModalExports,
    }, globals),
  };
  for (const name of ['Navbar', 'Sidebar']) overrides[`./components/${name}`] = stub(name);
  for (const name of ['LoginView', 'TeamsView', 'ProjectsView', 'UsersView', 'FeaturePolicyView', 'AuditLogsView', 'TrashView']) overrides[`./pages/${name}`] = stub(name);
  Object.assign(overrides, extraOverrides);
  const exports = load(file, overrides, globals);
  return { state, store, effects, render(props) { index = 0; effects.length = 0; return exports[exportName](props); } };
}
const base = { teams: [{ id: 't', name: 'Team' }], projects: [{ id: 'p', name: 'Project' }] };
const projects = (state, api) => component('apps/hub/src/pages/ProjectsView.tsx', 'ProjectsView', { ...base, ...state }, api);

test('App refuses a stale users tab for an ordinary user', () => {
  const h = component('apps/hub/src/App.tsx', 'App');
  h.store.activeTab = 'users';
  h.store.user = { ...user, role: 'user' };
  const html = renderToStaticMarkup(h.render());
  assert.match(html, /TeamsView/);
  assert.doesNotMatch(html, /UsersView/);
});

test('malformed environment variables do not crash rendering or filtering', () => {
  for (const variables of [[null], 'invalid-json', 'null', '{}', {}, [{ key: {} }]]) {
    for (const searchEnvironment of ['', 'missing']) {
      const h = projects({ projectSubTab: 'environments', searchEnvironment, environments: [{ id: 'e', name: 'Env', variables }] });
      assert.doesNotThrow(() => renderToStaticMarkup(h.render()));
    }
  }
});

test('normal and legacy environment variables retain values and disabled state', () => {
  const { normalizeEnvironmentVariables } = load('apps/hub/src/lib/environmentVariables.ts');
  const variables = [{ key: 'host', value: 'https://example.com', enabled: false }, { key: 'retries', value: 3 }];
  for (const input of [variables, JSON.stringify(variables)]) {
    const result = normalizeEnvironmentVariables(input);
    assert.equal(result[0].value, 'https://example.com');
    assert.equal(result[0].enabled, false);
    assert.equal(result[1].value, '3');
    assert.equal(result[1].enabled, true);
  }
});

test('cyclic and excessively deep collection folders render a warning without overflowing', () => {
  const selfCycle = [{ id: 'a', parent_id: 'a', type: 'folder', name: 'A' }];
  const pairCycle = [{ id: 'a', parent_id: 'b', type: 'folder', name: 'A' }, { id: 'b', parent_id: 'a', type: 'folder', name: 'B' }];
  const deep = Array.from({ length: 150 }, (_, i) => ({ id: String(i), parent_id: i ? String(i - 1) : null, type: 'folder', name: String(i) }));
  for (const items of [selfCycle, pairCycle, deep]) {
    const h = projects({ projectSubTab: 'collections', collections: [{ id: 'c', name: 'Collection', items }] });
    assert.match(renderToStaticMarkup(h.render()), /cycle or excessive depth/);
  }
});

test('valid nested collection requests still render', () => {
  const items = [{ id: 'f', type: 'folder', name: 'Folder' }, { id: 'r', parent_id: 'f', type: 'request', name: 'Nested request', method: 'GET' }];
  const h = projects({ projectSubTab: 'collections', collections: [{ id: 'c', name: 'Collection', items }] });
  assert.match(renderToStaticMarkup(h.render()), /Nested request/);
});

for (const view of ['project', 'team']) {
  test(`late ${view} members cannot overwrite the new selection`, async () => {
    const old = deferred(), current = deferred();
    const h = view === 'project'
      ? projects({}, { apiListProjectMembers: (_url, _token, id) => id === 'p' ? old.promise : current.promise })
      : component('apps/hub/src/pages/TeamsView.tsx', 'TeamsView', { teams: base.teams }, { apiListTeamMembers: (_url, _token, id) => id === 't' ? old.promise : current.promise });
    const effect = view === 'project' ? 2 : 1;
    const stateKey = view === 'project' ? 'projectMembers' : 'members';
    h.render();
    const cleanup = h.effects[effect]();
    cleanup();
    h.store[view === 'project' ? 'selectedProjectId' : 'selectedTeamId'] = 'new';
    h.render();
    h.effects[effect]();
    current.resolve([{ user_id: 'new-member' }]);
    await tick();
    old.resolve([{ user_id: 'old-member' }]);
    await tick();
    assert.equal(h.state[stateKey][0].user_id, 'new-member');
  });
}

test('late collection details cannot overwrite newly selected project resources', async () => {
  const old = deferred();
  const h = projects({}, {
    apiListProjectCollections: async (_url, _token, id) => [{ id }],
    apiListProjectEnvironments: async (_url, _token, id) => [{ id, name: id }],
    apiGetCollection: async (_url, _token, id) => id === 'p' ? old.promise : { id, name: id },
  });
  h.render();
  const cleanup = h.effects[3]();
  await tick();
  cleanup();
  h.store.selectedProjectId = 'new';
  h.render();
  h.effects[3]();
  await tick();
  old.resolve({ id: 'p', name: 'Old' });
  await tick();
  assert.equal(h.state.collections[0].id, 'new');
  assert.equal(h.state.environments[0].id, 'new');
});

test('late team project list cannot switch the selection back to the previous team', async () => {
  const old = deferred();
  const h = projects({}, {
    apiListTeamProjects: async (_url, _token, id) => id === 't' ? old.promise : [{ id: 'new-project', name: 'New project' }],
    apiListTeamMembers: async () => [],
  });
  h.render();
  const cleanup = h.effects[1]();
  cleanup();
  h.store.setSelectedTeamId('new-team');
  h.render();
  h.effects[1]();
  await tick();
  old.resolve([{ id: 'old-project', name: 'Old project' }]);
  await tick();
  assert.equal(h.store.selectedProjectId, 'new-project');
  assert.equal(h.state.projects[0].id, 'new-project');
});

test('member assignment finishing after navigation cannot replace the new project members', async () => {
  const members = deferred();
  let addMemberCalled = 0;
  const h = projects({ isAssignMemberOpen: true, selectedUserIdsToAssign: ['invitee'] }, {
    apiAddProjectMember: async () => { addMemberCalled++; },
    apiListProjectMembers: () => members.promise,
  });
  function findForm(node) {
    if (!node || typeof node !== 'object') return null;
    if (node.type === 'form') return node;
    for (const child of React.Children.toArray(node.props?.children)) {
      const found = findForm(child);
      if (found) return found;
    }
    return null;
  }
  const form = findForm(h.render());
  assert.ok(form, 'assignment modal must contain a form');
  const submission = form.props.onSubmit({ preventDefault() { } });
  await tick();
  assert.equal(addMemberCalled, 1, 'apiAddProjectMember must be called for valid assignment');
  h.store.selectedProjectId = 'new-project';
  h.state.projectMembers = [{ user_id: 'new-member' }];
  members.resolve([{ user_id: 'old-member' }]);
  await submission;
  assert.equal(h.state.projectMembers[0].user_id, 'new-member');
});

test('failed resource load clears prior project data and reports the error', async () => {
  const h = projects({ collections: [{ id: 'old', name: 'Old' }], environments: [{ id: 'old', name: 'Old' }] }, {
    apiListProjectCollections: async () => { throw new Error('Unavailable'); },
    apiListProjectEnvironments: async () => [],
  });
  h.render();
  h.effects[3]();
  await tick();
  assert.equal(h.state.collections.length, 0);
  assert.equal(h.state.environments.length, 0);
  assert.equal(h.state.isLoadingCollections, false);
  assert.equal(h.state.errorMsg, 'Unavailable');
});

function findElements(node, predicate, acc = []) {
  if (!node || typeof node !== 'object') return acc;
  if (predicate(node)) acc.push(node);
  const children = Array.isArray(node.props?.children) ? node.props.children : [node.props?.children];
  for (const child of children) {
    findElements(child, predicate, acc);
  }
  return acc;
}

test('UsersView resets provision form state on close, reopen, and submit', async () => {
  let provisionCalls = 0;
  const h = component('apps/hub/src/pages/UsersView.tsx', 'UsersView', {
    isProvisionOpen: true,
    newRole: 'superadmin',
    showNewPassword: true,
    newEmail: 'dirty@example.com',
    newPassword: 'dirtypassword123',
    newName: 'Dirty Name',
  }, {
    apiListAllUsers: async () => [],
    apiProvisionUser: async () => { provisionCalls++; return { id: 'new-user' }; },
  });

  const form = findElements(h.render(), (n) => n.type === 'form')[0];
  assert.ok(form, 'provision modal must contain a form');
  await form.props.onSubmit({ preventDefault() { } });

  assert.equal(provisionCalls, 1);
  assert.equal(h.state.isProvisionOpen, false);
  assert.equal(h.state.newRole, 'user');
  assert.equal(h.state.showNewPassword, false);
  assert.equal(h.state.newEmail, '');
  assert.equal(h.state.newPassword, '');
  assert.equal(h.state.newName, '');

  // Simulate dirty state again and clicking cancel
  h.state.isProvisionOpen = true;
  h.state.newRole = 'superadmin';
  h.state.showNewPassword = true;
  h.state.newEmail = 'cancel@example.com';
  const cancelButton = findElements(h.render(), (n) => n.type === 'button' && n.props?.children === 'Cancel')[0];
  assert.ok(cancelButton, 'must have cancel button');
  cancelButton.props.onClick();

  assert.equal(h.state.isProvisionOpen, false);
  assert.equal(h.state.newRole, 'user');
  assert.equal(h.state.showNewPassword, false);
  assert.equal(h.state.newEmail, '');
});

test('UsersView handles edit user modal and updates user name', async () => {
  let updateCalls = 0;
  let updatedPayload = null;
  const targetUser = { id: 'u-1', name: 'Original Name', email: 'user@example.com', role: 'user' };
  const h = component('apps/hub/src/pages/UsersView.tsx', 'UsersView', {
    users: [targetUser],
    editingUser: targetUser,
    editName: 'Updated Name',
  }, {
    apiListAllUsers: async () => [targetUser],
    apiUpdateUser: async (_url, _token, id, name) => {
      updateCalls++;
      updatedPayload = { id, name };
      return { ...targetUser, name };
    },
  });

  const forms = findElements(h.render(), (n) => n.type === 'form');
  assert.ok(forms.length > 0, 'must have edit form');
  await forms[0].props.onSubmit({ preventDefault() { } });

  assert.equal(updateCalls, 1);
  assert.deepEqual(updatedPayload, { id: 'u-1', name: 'Updated Name' });
  assert.equal(h.state.editingUser, null);
  assert.equal(h.state.editName, '');
});

test('TeamsView resets add member form and role on open, cancel, and success', async () => {
  let addCalls = 0;
  const h = component('apps/hub/src/pages/TeamsView.tsx', 'TeamsView', {
    teams: base.teams,
    isAddMemberOpen: true,
    newMemberRole: 'admin',
    userQuery: 'test query',
    selectedUsersToInvite: [{ id: 'u1', name: 'User 1' }],
  }, {
    apiListTeamMembers: async () => [],
    apiAddTeamMember: async () => { addCalls++; return {}; },
  });

  const form = findElements(h.render(), (n) => n.type === 'form')[0];
  await form.props.onSubmit({ preventDefault() { } });

  assert.equal(addCalls, 1);
  assert.equal(h.state.isAddMemberOpen, false);
  assert.equal(h.state.newMemberRole, 'member');
  assert.equal(h.state.userQuery, '');
  assert.equal(h.state.selectedUsersToInvite.length, 0);

  // Cancel also resets
  h.state.isAddMemberOpen = true;
  h.state.newMemberRole = 'admin';
  h.state.userQuery = 'another query';
  const cancelButton = findElements(h.render(), (n) => n.type === 'button' && n.props?.children === 'Cancel')[0];
  cancelButton.props.onClick();
  assert.equal(h.state.isAddMemberOpen, false);
  assert.equal(h.state.newMemberRole, 'member');
  assert.equal(h.state.userQuery, '');
});

test('ProjectsView resets assign member form and role on open, cancel, and success', async () => {
  let assignCalls = 0;
  const h = projects({
    isAssignMemberOpen: true,
    assignedRole: 'admin',
    memberFilterQuery: 'filter',
    selectedUserIdsToAssign: ['u1'],
  }, {
    apiListProjectMembers: async () => [],
    apiAddProjectMember: async () => { assignCalls++; return {}; },
  });

  const form = findElements(h.render(), (n) => n.type === 'form')[0];
  await form.props.onSubmit({ preventDefault() { } });

  assert.equal(assignCalls, 1);
  assert.equal(h.state.isAssignMemberOpen, false);
  assert.equal(h.state.assignedRole, 'contributor');
  assert.equal(h.state.memberFilterQuery, '');
  assert.equal(h.state.selectedUserIdsToAssign.length, 0);

  // Cancel also resets
  h.state.isAssignMemberOpen = true;
  h.state.assignedRole = 'admin';
  h.state.memberFilterQuery = 'filter 2';
  const cancelButton = findElements(h.render(), (n) => n.type === 'button' && n.props?.children === 'Cancel')[0];
  cancelButton.props.onClick();
  assert.equal(h.state.isAssignMemberOpen, false);
  assert.equal(h.state.assignedRole, 'contributor');
  assert.equal(h.state.memberFilterQuery, '');
});

test('LoginView clears password and resets showPassword on mount and submit', async () => {
  let loginCalls = 0;
  const h = component('apps/hub/src/pages/LoginView.tsx', 'LoginView', {
    password: 'dirtypassword123',
    showPassword: true,
  }, {
    apiLogin: async () => { loginCalls++; return { user: { id: 'u' }, token: 't', refresh_token: 'r', expires_at: '2030' }; },
  });
  h.render();
  h.effects[0]();
  assert.equal(h.state.password, '');
  assert.equal(h.state.showPassword, false);

  h.state.password = 'mysecret';
  h.state.showPassword = true;
  const form = findElements(h.render(), (n) => n.type === 'form')[0];
  await form.props.onSubmit({ preventDefault() { } });
  assert.equal(loginCalls, 1);
  assert.equal(h.state.password, '');
  assert.equal(h.state.showPassword, false);
});

test('LoginView displays server endpoint input by default and allows toggling', () => {
  const h = component('apps/hub/src/pages/LoginView.tsx', 'LoginView');
  const tree = h.render();
  assert.equal(h.state.showServerConfig, true);
  assert.equal(findElements(tree, (n) => n.type === 'input' && n.props?.type === 'url').length, 1);

  const toggleBtn = findElements(tree, (n) => n.type === 'button' && renderToStaticMarkup(n).includes('Hide Server Configuration'))[0];
  assert.ok(toggleBtn, 'toggle button must exist');
  toggleBtn.props.onClick();
  assert.equal(h.state.showServerConfig, false);
  assert.equal(findElements(h.render(), (n) => n.type === 'input' && n.props?.type === 'url').length, 0);
});

test('TeamsView toggles mobileView between list and detail on mobile', () => {
  const h = component('apps/hub/src/pages/TeamsView.tsx', 'TeamsView', {
    teams: [{ id: 'team-1', name: 'Alpha Team' }],
    mobileView: 'list',
  });
  h.store.selectedTeamId = 'team-1';

  // In list view, clicking the team card switches mobileView to 'detail'
  const teamBtn = findElements(h.render(), (n) => n.type === 'button' && n.key === 'team-1')[0];
  assert.ok(teamBtn, 'team card button must exist');
  teamBtn.props.onClick();
  assert.equal(h.state.mobileView, 'detail');

  // In detail view, back button with "Back to Teams" returns to 'list'
  const backBtn = findElements(h.render(), (n) => n.type === 'button' && renderToStaticMarkup(n).includes('Back to Teams'))[0];
  assert.ok(backBtn, 'back button must exist in detail view');
  backBtn.props.onClick();
  assert.equal(h.state.mobileView, 'list');
});

test('ProjectsView toggles mobileView between list and detail on mobile', () => {
  const h = component('apps/hub/src/pages/ProjectsView.tsx', 'ProjectsView', {
    teams: [{ id: 'team-1', name: 'Alpha Team' }],
    projects: [{ id: 'proj-1', name: 'Alpha Project' }],
    mobileView: 'list',
  });
  h.store.selectedTeamId = 'team-1';
  h.store.selectedProjectId = 'proj-1';

  // In list view, clicking the project card switches mobileView to 'detail'
  const projBtn = findElements(h.render(), (n) => n.type === 'button' && n.key === 'proj-1')[0];
  assert.ok(projBtn, 'project card button must exist');
  projBtn.props.onClick();
  assert.equal(h.state.mobileView, 'detail');

  // In detail view, back button with "Back to Projects" returns to 'list'
  const backBtn = findElements(h.render(), (n) => n.type === 'button' && renderToStaticMarkup(n).includes('Back to Projects'))[0];
  assert.ok(backBtn, 'back button must exist in detail view');
  backBtn.props.onClick();
  assert.equal(h.state.mobileView, 'list');
});

test('Sidebar renders mobile drawer overlay and handles close and selection', () => {
  const { Sidebar } = load('apps/hub/src/components/Sidebar.tsx', {
    '../store/useHubStore': {
      useHubStore: (selector) => selector({ activeTab: 'teams', user: { role: 'user' }, setActiveTab: (t) => { selectedTab = t; } }),
    },
  });

  let selectedTab = null;
  let closed = false;

  // Closed state: no backdrop button
  const closedElement = React.createElement(Sidebar, { isOpen: false, onClose: () => { closed = true; } });
  const closedHtml = renderToStaticMarkup(closedElement);
  assert.doesNotMatch(closedHtml, /Close navigation overlay/);

  // Open state: backdrop overlay button exists
  const openElement = React.createElement(Sidebar, { isOpen: true, onClose: () => { closed = true; } });
  const openHtml = renderToStaticMarkup(openElement);
  assert.match(openHtml, /Close navigation overlay/);
  assert.match(openHtml, /translate-x-0/);
  assert.doesNotMatch(openHtml, />Users</);

  // Admin sees Users nav item with Admin badge
  const { Sidebar: AdminSidebar } = load('apps/hub/src/components/Sidebar.tsx', {
    '../store/useHubStore': {
      useHubStore: (selector) => selector({ activeTab: 'teams', user: { role: 'admin' }, setActiveTab: () => { } }),
    },
  });
  const adminHtml = renderToStaticMarkup(React.createElement(AdminSidebar, { isOpen: false, onClose: () => { } }));
  assert.match(adminHtml, />Users</);
  assert.match(adminHtml, />Admin</);

  // Access Manager sees Users nav item with UAM badge
  const { Sidebar: UamSidebar } = load('apps/hub/src/components/Sidebar.tsx', {
    '../store/useHubStore': {
      useHubStore: (selector) => selector({ activeTab: 'teams', user: { role: 'access_manager' }, setActiveTab: () => { } }),
    },
  });
  const uamHtml = renderToStaticMarkup(React.createElement(UamSidebar, { isOpen: false, onClose: () => { } }));
  assert.match(uamHtml, />Users</);
  assert.match(uamHtml, />UAM</);
});

test('ProjectsView disables Move and Delete buttons when featurePolicy flags are false or policy snapshot is stale', () => {
  const col = { id: 'col-1', name: 'Alpha Collection', min_role: 'reader', version: 1, items: [] };
  const h = projects({
    projectSubTab: 'collections',
    collections: [col],
    projects: [{ id: 'p', name: 'Project', user_role: 'admin' }],
  });
  h.store.selectedProjectId = 'p';

  // 1. Fresh policy with move=false, delete=false
  h.store.featurePolicy = { flags: { 'collection.move': false, 'collection.delete': false, 'collection.export': true }, revision: 1, updated_at: 'now' };
  h.store.featurePolicyFetchedAt = Date.now();
  let html = renderToStaticMarkup(h.render());
  assert.doesNotMatch(html, />Move</);
  assert.doesNotMatch(html, />Delete</);

  // 2. Fresh policy with move=true, delete=true
  h.store.featurePolicy = { flags: { 'collection.move': true, 'collection.delete': true, 'collection.export': true }, revision: 1, updated_at: 'now' };
  h.store.featurePolicyFetchedAt = Date.now();
  html = renderToStaticMarkup(h.render());
  assert.match(html, />Move</);
  assert.match(html, />Delete</);

  // 3. Stale policy (>30 minutes): fail-closed
  h.store.featurePolicyFetchedAt = Date.now() - 31 * 60 * 1000;
  html = renderToStaticMarkup(h.render());
  assert.doesNotMatch(html, />Move</);
  assert.doesNotMatch(html, />Delete</);
});

test('Move collection modal preselects single destination project and includes placeholder', () => {
  const h = projects({
    moveColItem: { id: 'col-1', name: 'Col 1' },
    targetMoveProjectId: 'p2',
    projects: [
      { id: 'p', name: 'Project 1', user_role: 'admin' },
      { id: 'p2', name: 'Project 2', user_role: 'admin' },
    ],
  });
  h.store.selectedProjectId = 'p';

  const html = renderToStaticMarkup(h.render());
  assert.match(html, /Select a destination project\.\.\./);
  assert.match(html, /value="p2"/);

  const moveButton = findElements(h.render(), (n) => n.type === 'button' && renderToStaticMarkup(n).includes('Move Collection'))[0];
  assert.ok(moveButton, 'Move Collection button must exist');
  assert.equal(moveButton.props.disabled, false);
});

test('handleSavePermission recovers from 409 Conflict by updating version and passing collection name', async () => {
  let passedName = null;
  const h = projects({
    permModalItem: { type: 'collection', id: 'col-1', name: 'Secure Collection', currentRole: 'reader', version: 1 },
    selectedPermRole: 'maintainer',
    collections: [{ id: 'col-1', name: 'Secure Collection', min_role: 'reader', version: 1 }],
  }, {
    apiUpdateCollectionPermission: async (apiUrl, token, colId, name, role, baseVer) => {
      passedName = name;
      const err = new Error('conflict: collection modified by another user');
      err.status = 409;
      err.data = { version: 5 };
      throw err;
    },
  });

  const form = findElements(h.render(), (n) => n.type === 'form' && renderToStaticMarkup(n).includes('Save Permission'))[0];
  assert.ok(form, 'Permission form must exist');
  await form.props.onSubmit({ preventDefault() { } });

  assert.equal(passedName, 'Secure Collection', 'apiUpdateCollectionPermission must receive collection name');
  assert.equal(h.state.permModalItem.version, 5, 'permModalItem version must update to remote conflicting version');
  assert.equal(h.state.collections[0].version, 5, 'collections state must update to remote conflicting version');
  assert.match(h.state.errorMsg, /Conflict: Modified by another user\. Version updated to 5/);
});

test('UsersView renders Access Denied for user, gates Role tab by capability, and consolidates Edit actions cleanly', () => {
  const h = component('apps/hub/src/pages/UsersView.tsx', 'UsersView');
  h.store.user = { id: 'u', name: 'Regular User', email: 'u@example.com', role: 'user' };
  const userHtml = renderToStaticMarkup(h.render());
  assert.match(userHtml, /Access Denied: Administrator privileges required/);

  // Minimalist admin sees scoped Users console (read/create user only), without mutations
  h.store.user = { id: 'adm-1', name: 'Admin A', email: 'admina@example.com', role: 'admin' };
  h.state.users = [
    { id: 'u-1', name: 'Standard User', email: 'std@example.com', role: 'user' },
    { id: 'adm-2', name: 'Admin B', email: 'adminb@example.com', role: 'admin' },
    { id: 'aud-1', name: 'Compliance Auditor', email: 'auditor@example.com', role: 'auditor' },
    { id: 'uam-1', name: 'UAM Manager', email: 'uam@example.com', role: 'access_manager' },
    { id: 'sa-1', name: 'Root Super', email: 'root@example.com', role: 'superadmin' },
  ];
  const adminHtml = renderToStaticMarkup(h.render());
  assert.match(adminHtml, /User Administration Console/);
  assert.doesNotMatch(adminHtml, />User ID</);
  assert.doesNotMatch(adminHtml, /Change Password/);
  assert.doesNotMatch(adminHtml, /Change Role/);
  assert.match(adminHtml, /whitespace-nowrap[^>]*>access manager<\/span>/);
  assert.match(adminHtml, /Access Manager or Superadmin required to modify user accounts/);

  // Admin has no Edit Profile / Password / Role controls
  h.state.editingUser = { id: 'u-1', name: 'Standard User', email: 'std@example.com', role: 'user' };
  h.state.editModalTab = 'profile';
  const adminModalHtml = renderToStaticMarkup(h.render());
  assert.doesNotMatch(adminModalHtml, />Profile</);
  assert.doesNotMatch(adminModalHtml, />Password</);
  assert.doesNotMatch(adminModalHtml, />Role</);

  // Access Manager sees Full UAM console with Role tab (without superadmin/auditor options), and superadmin + auditor rows locked
  h.store.user = { id: 'uam-1', name: 'UAM Manager', email: 'uam@example.com', role: 'access_manager' };
  h.state.editModalTab = 'role';
  const uamHtml = renderToStaticMarkup(h.render());
  assert.match(uamHtml, /User &amp; Access Management Console/);
  assert.match(uamHtml, />Role</);
  assert.doesNotMatch(uamHtml, /<option value="superadmin"/);
  assert.doesNotMatch(uamHtml, /<option value="auditor"/);
  assert.match(uamHtml, /Only Superadmin can modify Superadmin accounts/);
  assert.match(uamHtml, /Only Superadmin can modify Auditor accounts/);

  // Auditor sees Compliance User Directory without Provision or Edit actions
  h.store.user = { id: 'aud-1', name: 'Compliance Auditor', email: 'auditor@example.com', role: 'auditor' };
  const auditorHtml = renderToStaticMarkup(h.render());
  assert.match(auditorHtml, /Compliance User Directory/);
  assert.doesNotMatch(auditorHtml, /Provision New User/);

  // Superadmin sees Superadmin System Console and Role tab including superadmin + auditor options
  h.store.user = { id: 'sa-1', name: 'Root Super', email: 'root@example.com', role: 'superadmin' };
  const superHtml = renderToStaticMarkup(h.render());
  assert.match(superHtml, /Superadmin System Console/);
  assert.match(superHtml, />Role</);
  assert.match(superHtml, /<option value="superadmin"/);
  assert.match(superHtml, /<option value="auditor"/);
});

test('FeaturePolicyView and Sidebar enforce feature_policy:read and system:settings RBAC parity', () => {
  const fp = component('apps/hub/src/pages/FeaturePolicyView.tsx', 'FeaturePolicyView', {
    featurePolicy: { revision: 3, updated_at: '2026-12-04T00:00:00Z', flags: { 'collection.move': true, 'collection.delete': false, 'collection.export': true } },
    featureFlags: { 'collection.move': true, 'collection.delete': false, 'collection.export': true },
  });

  // Ordinary user, admin, and access_manager are denied
  for (const role of ['user', 'admin', 'access_manager']) {
    fp.store.user = { id: `u-${role}`, name: role, email: `${role}@example.com`, role };
    assert.match(renderToStaticMarkup(fp.render()), /Access Denied/);
  }

  // Auditor sees Read-Only Global Feature Controls without Save controls
  fp.store.user = { id: 'aud-1', name: 'Compliance Auditor', email: 'auditor@example.com', role: 'auditor' };
  const auditorFpHtml = renderToStaticMarkup(fp.render());
  assert.match(auditorFpHtml, /Global Feature Controls/);
  assert.match(auditorFpHtml, /Read-Only/);
  assert.doesNotMatch(auditorFpHtml, /Save controls/);

  // Superadmin sees writable Global Feature Controls with Save controls
  fp.store.user = { id: 'sa-1', name: 'Root Super', email: 'root@example.com', role: 'superadmin' };
  const superFpHtml = renderToStaticMarkup(fp.render());
  assert.match(superFpHtml, /Global Feature Controls/);
  assert.match(superFpHtml, /Save controls/);
  assert.doesNotMatch(superFpHtml, /Read-Only/);

  // Sidebar exposes Feature Policy only to auditor and superadmin
  const sidebar = component('apps/hub/src/components/Sidebar.tsx', 'Sidebar', {});
  sidebar.store.user = { id: 'adm-1', name: 'Admin', email: 'admin@example.com', role: 'admin' };
  assert.doesNotMatch(renderToStaticMarkup(sidebar.render({})), />Feature Policy</);
  sidebar.store.user = { id: 'uam-1', name: 'UAM', email: 'uam@example.com', role: 'access_manager' };
  assert.doesNotMatch(renderToStaticMarkup(sidebar.render({})), />Feature Policy</);
  sidebar.store.user = { id: 'aud-1', name: 'Auditor', email: 'auditor@example.com', role: 'auditor' };
  assert.match(renderToStaticMarkup(sidebar.render({})), />Feature Policy</);
  sidebar.store.user = { id: 'sa-1', name: 'Root', email: 'root@example.com', role: 'superadmin' };
  assert.match(renderToStaticMarkup(sidebar.render({})), />Feature Policy</);

  // App denies stale feature-policy tab for access_manager and allows auditor
  const app = component('apps/hub/src/App.tsx', 'App');
  app.store.activeTab = 'feature-policy';
  app.store.user = { id: 'uam-1', name: 'UAM', email: 'uam@example.com', role: 'access_manager' };
  const deniedHtml = renderToStaticMarkup(app.render());
  assert.match(deniedHtml, /TeamsView/);
  assert.doesNotMatch(deniedHtml, /FeaturePolicyView/);

  app.store.user = { id: 'aud-1', name: 'Auditor', email: 'auditor@example.com', role: 'auditor' };
  assert.match(renderToStaticMarkup(app.render()), /FeaturePolicyView/);
});

test('Sidebar and AuditLogsView expose Security Audit Logs navigation for superadmin and auditor (audit:read)', () => {
  const sidebar = component('apps/hub/src/components/Sidebar.tsx', 'Sidebar', {});
  sidebar.store.user = { id: 'adm-1', name: 'Admin', email: 'admin@example.com', role: 'admin' };
  assert.doesNotMatch(renderToStaticMarkup(sidebar.render({})), />Audit Logs</);

  sidebar.store.user = { id: 'uam-1', name: 'UAM', email: 'uam@example.com', role: 'access_manager' };
  assert.doesNotMatch(renderToStaticMarkup(sidebar.render({})), />Audit Logs</);

  sidebar.store.user = { id: 'aud-1', name: 'Auditor', email: 'auditor@example.com', role: 'auditor' };
  const auditorSidebarHtml = renderToStaticMarkup(sidebar.render({}));
  assert.match(auditorSidebarHtml, />Audit Logs</);
  assert.match(auditorSidebarHtml, />Users</);
  assert.match(auditorSidebarHtml, />Audit</);

  sidebar.store.user = { id: 'sa-1', name: 'Root', email: 'root@example.com', role: 'superadmin' };
  assert.match(renderToStaticMarkup(sidebar.render({})), />Audit Logs</);

  // App refuses stale audit tab for non-audit:read (e.g. access_manager), allows auditor
  const app = component('apps/hub/src/App.tsx', 'App');
  app.store.activeTab = 'audit';
  app.store.user = { id: 'uam-1', name: 'UAM', email: 'uam@example.com', role: 'access_manager' };
  const appHtml = renderToStaticMarkup(app.render());
  assert.match(appHtml, /TeamsView/);
  assert.doesNotMatch(appHtml, /AuditLogsView/);

  app.store.user = { id: 'aud-1', name: 'Auditor', email: 'auditor@example.com', role: 'auditor' };
  assert.match(renderToStaticMarkup(app.render()), /AuditLogsView/);

  // Store blocks non-audit:read navigation to audit tab, allows auditor
  const { store } = session(() => assert.fail('unexpected fetch'));
  store.getState().setAuth({ id: 'uam-1', name: 'UAM', email: 'uam@example.com', role: 'access_manager' }, 'tok', 'ref', '2030-01-01T00:00:00Z');
  store.getState().setActiveTab('audit');
  assert.equal(store.getState().activeTab, 'teams');

  store.getState().setAuth({ id: 'aud-1', name: 'Auditor', email: 'auditor@example.com', role: 'auditor' }, 'tok', 'ref', '2030-01-01T00:00:00Z');
  store.getState().setActiveTab('audit');
  assert.equal(store.getState().activeTab, 'audit');

  // AuditLogsView denies access_manager and renders resolved table/filters for auditor & superadmin
  const auditView = component('apps/hub/src/pages/AuditLogsView.tsx', 'AuditLogsView', {
    filterOptions: {
      target_types: ['feature_policy', 'project_member'],
      actions: ['project.member_add', 'system.feature_policy_update'],
      actors: [
        { id: 'sa-1', email: 'root@example.com', name: 'Root', role: 'superadmin', inactive: false },
        { id: 'u-inactive', email: 'old@example.com', name: 'Old User', role: 'user', inactive: true },
      ],
      teams: [
        { id: 't-1', name: 'Platform Team', deleted: false },
        { id: 't-del', name: 'Legacy Team', deleted: true },
      ],
      projects: [
        { id: 'p-1', team_id: 't-1', name: 'Billing API', deleted: false },
        { id: 'p-del', team_id: 't-del', name: 'Old Gateway', deleted: true },
      ],
    },
    auditLogs: [
      {
        id: 'audit-1',
        occurred_at: '2026-12-03T09:00:00Z',
        actor: { id: 'sa-1', email: 'root@example.com', name: 'Root', role: 'superadmin' },
        action: 'system.feature_policy_update',
        target: { type: 'feature_policy' },
        scope: {},
        metadata: { revision: 2 },
      },
      {
        id: 'audit-2',
        occurred_at: '2026-12-03T10:00:00Z',
        actor: { id: 'sa-1', email: 'root@example.com', name: 'Root', role: 'superadmin' },
        action: 'project.member_add',
        target: { type: 'project_member', id: 'u-inactive', name: 'Old User', email: 'old@example.com', deleted: true },
        scope: {
          team: { id: 't-del', name: 'Legacy Team', deleted: true },
          project: { id: 'p-del', name: 'Old Gateway', deleted: true },
        },
        metadata: { role: 'reader', target_email: 'old@example.com' },
      },
    ],
  });
  auditView.store.user = { id: 'uam-1', name: 'UAM', email: 'uam@example.com', role: 'access_manager' };
  assert.match(renderToStaticMarkup(auditView.render()), /Access Denied: Auditor or Superadmin privileges required/);

  for (const allowedUser of [
    { id: 'aud-1', name: 'Auditor', email: 'auditor@example.com', role: 'auditor' },
    { id: 'sa-1', name: 'Root', email: 'root@example.com', role: 'superadmin' },
  ]) {
    auditView.store.user = allowedUser;
    const auditHtml = renderToStaticMarkup(auditView.render());
    assert.match(auditHtml, /Security Audit Logs/);
    assert.match(auditHtml, /Filter by target type/);
    assert.match(auditHtml, /Filter by actor/);
    assert.match(auditHtml, /Filter by team/);
    assert.match(auditHtml, /Filter by project/);
    assert.match(auditHtml, /Old User \(old@example\.com\) \(inactive\)/);
    assert.match(auditHtml, /Legacy Team \(deleted\)/);
    assert.match(auditHtml, /Old Gateway/);
    assert.match(auditHtml, /system\.feature_policy_update/);
    assert.match(auditHtml, /feature_policy/);
    assert.match(auditHtml, /revision:/);
    assert.match(auditHtml, /old@example\.com/);
  }
});

test('ProjectsView renders clean Access Management Only notice for restricted access_manager workspace sub-tabs', () => {
  const h = projects({
    projectSubTab: 'collections',
    workspaceAccessRestricted: true,
    projects: [{ id: 'p', team_id: 't', name: 'Core API', user_role: 'admin' }],
  });
  h.store.user = { id: 'uam-1', name: 'UAM Manager', email: 'uam@example.com', role: 'access_manager' };
  const colHtml = renderToStaticMarkup(h.render());
  assert.match(colHtml, /Access Manager \(UAM\)/);
  assert.match(colHtml, /Access Management Only/);
  assert.match(colHtml, /Edit Project/);

  h.state.projectSubTab = 'environments';
  const envHtml = renderToStaticMarkup(h.render());
  assert.match(envHtml, /Access Management Only/);

  // Explicit reader access_manager sees collections read-only without Permission/Move/Delete controls
  h.state.workspaceAccessRestricted = false;
  h.state.projectSubTab = 'collections';
  h.state.projects = [{ id: 'p', team_id: 't', name: 'Core API', user_role: 'reader' }];
  h.state.collections = [{ id: 'c1', name: 'Public API', min_role: 'reader', items_count: 1 }];
  const readerUamHtml = renderToStaticMarkup(h.render());
  assert.doesNotMatch(readerUamHtml, /Access Management Only/);
  assert.doesNotMatch(readerUamHtml, /title="Permissions"/);
  assert.doesNotMatch(readerUamHtml, /title="Move Collection"/);
  assert.doesNotMatch(readerUamHtml, /title="Delete Collection"/);
});

test('TeamsView gates team create/edit/delete cleanly for admin vs member', () => {
  const h = component('apps/hub/src/pages/TeamsView.tsx', 'TeamsView', {
    teams: [
      { id: 't', name: 'Team A', user_role: 'admin' },
    ],
  });
  h.store.user = { id: 'adm-1', name: 'Admin A', email: 'admina@example.com', role: 'admin' };
  const adminOwnerHtml = renderToStaticMarkup(h.render());
  assert.match(adminOwnerHtml, /New Team/);
  assert.match(adminOwnerHtml, /Edit Team/);
  assert.match(adminOwnerHtml, /Delete Team/);

  // Admin invited to another team as regular 'member' cannot edit or delete that team
  h.state.teams = [{ id: 't', name: 'Team B', user_role: 'member' }];
  const adminMemberHtml = renderToStaticMarkup(h.render());
  assert.match(adminMemberHtml, /New Team/);
  assert.doesNotMatch(adminMemberHtml, /Edit Team/);
  assert.doesNotMatch(adminMemberHtml, /Delete Team/);

  // WP-2: Standard user promoted to Team Admin can Edit Team, cannot Create or Delete Team
  h.store.user = { id: 'std-1', name: 'Std User', email: 'std@example.com', role: 'user' };
  h.state.teams = [{ id: 't', name: 'Team C', user_role: 'admin' }];
  const stdTeamAdminHtml = renderToStaticMarkup(h.render());
  assert.doesNotMatch(stdTeamAdminHtml, /New Team/);
  assert.match(stdTeamAdminHtml, /Edit Team/);
  assert.doesNotMatch(stdTeamAdminHtml, /Delete Team/);

  // WP-3: Auditor sees teams read-only with Read-Only Compliance badge and zero mutations
  h.store.user = { id: 'aud-1', name: 'Auditor', email: 'auditor@example.com', role: 'auditor' };
  h.state.teams = [{ id: 't', name: 'Team D' }];
  const auditorTeamHtml = renderToStaticMarkup(h.render());
  assert.match(auditorTeamHtml, /Read-Only Compliance/);
  assert.doesNotMatch(auditorTeamHtml, /New Team/);
  assert.doesNotMatch(auditorTeamHtml, /Edit Team/);
  assert.doesNotMatch(auditorTeamHtml, /Delete Team/);
  assert.doesNotMatch(auditorTeamHtml, /Add Members/);
});

test('TeamsView Add Members performs 1-step project assignment in Per Project and Same Role modes', async () => {
  const teamMemberCalls = [];
  const projectMemberCalls = [];
  const h = component(
    'apps/hub/src/pages/TeamsView.tsx',
    'TeamsView',
    {
      teams: [{ id: 'team-1', name: 'Team A', user_role: 'admin' }],
      teamProjects: [
        { id: 'proj-1', name: 'API Core' },
        { id: 'proj-2', name: 'Billing' },
      ],
      isAddMemberOpen: true,
      selectedUsersToInvite: [
        { id: 'u-1', name: 'Alice', email: 'alice@example.com' },
        { id: 'u-2', name: 'Bob', email: 'bob@example.com' },
      ],
      newMemberRole: 'member',
      addMemberProjectMode: 'individual',
      addMemberSharedProjectRole: 'maintainer',
      addMemberProjectRoles: { 'proj-1': 'reader', 'proj-2': 'admin' },
    },
    {
      apiAddTeamMember: async (_url, _tok, teamId, userId, role) => {
        teamMemberCalls.push({ teamId, userId, role });
        return { user_id: userId, role };
      },
      apiAddProjectMember: async (_url, _tok, projectId, userId, role) => {
        projectMemberCalls.push({ projectId, userId, role });
        return { user_id: userId, role };
      },
      apiListTeamMembers: async () => [],
    }
  );
  h.store.token = 'tok';
  h.store.apiUrl = 'https://api.example.com';
  h.store.selectedTeamId = 'team-1';
  h.store.user = { id: 'adm-1', name: 'Admin', email: 'adm@example.com', role: 'admin' };

  const modalTree = h.render();
  const modalHtml = renderToStaticMarkup(modalTree);
  assert.match(modalHtml, /Also Assign to Projects/);
  assert.match(modalHtml, /Per Project/);
  assert.match(modalHtml, /Same Role/);
  assert.match(modalHtml, /API Core/);
  assert.match(modalHtml, /Billing/);
  assert.match(modalHtml, /2 projects selected/);

  const forms = findElements(modalTree, (el) => el.type === 'form' && typeof el.props?.onSubmit === 'function');
  assert.equal(forms.length, 1);
  await forms[0].props.onSubmit({ preventDefault() {} });

  assert.deepEqual(teamMemberCalls, [
    { teamId: 'team-1', userId: 'u-1', role: 'member' },
    { teamId: 'team-1', userId: 'u-2', role: 'member' },
  ]);
  assert.deepEqual(projectMemberCalls, [
    { projectId: 'proj-1', userId: 'u-1', role: 'reader' },
    { projectId: 'proj-2', userId: 'u-1', role: 'admin' },
    { projectId: 'proj-1', userId: 'u-2', role: 'reader' },
    { projectId: 'proj-2', userId: 'u-2', role: 'admin' },
  ]);
  assert.equal(h.state.isAddMemberOpen, false);
  assert.equal(h.state.addMemberProjectMode, 'individual');
  assert.deepEqual({ ...h.state.addMemberProjectRoles }, {});

  // Same Role mode applies addMemberSharedProjectRole across all checked projects
  projectMemberCalls.length = 0;
  h.state.isAddMemberOpen = true;
  h.state.selectedUsersToInvite = [{ id: 'u-3', name: 'Carol', email: 'carol@example.com' }];
  h.state.newMemberRole = 'member';
  h.state.addMemberProjectMode = 'same';
  h.state.addMemberSharedProjectRole = 'maintainer';
  h.state.addMemberProjectRoles = { 'proj-1': 'reader', 'proj-2': 'contributor' };

  const sameRoleTree = h.render();
  const sameRoleHtml = renderToStaticMarkup(sameRoleTree);
  assert.match(sameRoleHtml, /Shared Project Role/);
  const sameRoleForms = findElements(sameRoleTree, (el) => el.type === 'form' && typeof el.props?.onSubmit === 'function');
  await sameRoleForms[0].props.onSubmit({ preventDefault() {} });
  assert.deepEqual(projectMemberCalls, [
    { projectId: 'proj-1', userId: 'u-3', role: 'maintainer' },
    { projectId: 'proj-2', userId: 'u-3', role: 'maintainer' },
  ]);

  // Team Role = admin hides project checklist and shows automatic Admin notice
  h.state.isAddMemberOpen = true;
  h.state.newMemberRole = 'admin';
  const adminRoleHtml = renderToStaticMarkup(h.render());
  assert.match(adminRoleHtml, /Team Admins automatically receive/);
  assert.doesNotMatch(adminRoleHtml, /Also Assign to Projects/);
});

test('TeamsView Assign Projects enforces UAM guards, toggles Same Role vs Per Project, and saves diffs', async () => {
  const upsertCalls = [];
  const removeCalls = [];
  const h = component(
    'apps/hub/src/pages/TeamsView.tsx',
    'TeamsView',
    {
      teams: [{ id: 'team-1', name: 'Team A', user_role: 'member' }],
      members: [
        { user_id: 'uam-1', role: 'member', user: { id: 'uam-1', name: 'UAM Self', email: 'uam@example.com', role: 'access_manager' } },
        { user_id: 'uam-2', role: 'member', user: { id: 'uam-2', name: 'Peer UAM', email: 'peer@example.com', role: 'access_manager' } },
        { user_id: 'usr-1', role: 'member', user: { id: 'usr-1', name: 'Dev User', email: 'dev@example.com', role: 'user' } },
        { user_id: 'adm-2', role: 'admin', user: { id: 'adm-2', name: 'TeamAdm', email: 'tadm@example.com', role: 'user' } },
        { user_id: 'sup-1', role: 'admin', user: { id: 'sup-1', name: 'Super', email: 'sup@example.com', role: 'superadmin' } },
      ],
    },
    {
      apiListTeamProjects: async () => [
        { id: 'p1', name: 'Alpha' },
        { id: 'p2', name: 'Beta' },
        { id: 'p3', name: 'Gamma' },
      ],
      apiListProjectMembers: async (_url, _tok, projectId) => {
        if (projectId === 'p1') return [{ user_id: 'usr-1', role: 'reader' }];
        if (projectId === 'p2') return [{ user_id: 'usr-1', role: 'contributor' }];
        return [];
      },
      apiAddProjectMember: async (_url, _tok, projectId, userId, role) => {
        upsertCalls.push({ projectId, userId, role });
        return { user_id: userId, role };
      },
      apiRemoveProjectMember: async (_url, _tok, projectId, userId) => {
        removeCalls.push({ projectId, userId });
      },
    }
  );
  h.store.token = 'tok';
  h.store.apiUrl = 'https://api.example.com';
  h.store.selectedTeamId = 'team-1';
  h.store.user = { id: 'uam-1', name: 'UAM Self', email: 'uam@example.com', role: 'access_manager' };

  const tree = h.render();
  const html = renderToStaticMarkup(tree);
  assert.match(html, /All Projects/);
  assert.match(html, /Permanent/);

  const assignButtons = findElements(
    tree,
    (el) => el.type === 'button' && renderToStaticMarkup(el).includes('Assign Projects')
  );
  assert.equal(assignButtons.length, 3);
  // Sorted by role then name: Dev User (enabled), Peer UAM (disabled), UAM Self (disabled)
  assert.equal(assignButtons[0].props.disabled, false);
  assert.equal(assignButtons[1].props.disabled, true);
  assert.equal(assignButtons[2].props.disabled, true);

  const devAssignButton = assignButtons[0];
  devAssignButton.props.onClick();
  await tick();
  await tick();
  assert.equal(h.state.assignProjectsMember.user_id, 'usr-1');
  assert.deepEqual({ ...h.state.initialMemberProjectRoles }, { p1: 'reader', p2: 'contributor' });
  assert.deepEqual({ ...h.state.memberProjectRoles }, { p1: 'reader', p2: 'contributor' });

  // Edit diff: remove p1, keep p2 unchanged, add p3 as maintainer
  h.state.memberProjectRoles = { p2: 'contributor', p3: 'maintainer' };
  const modalTree = h.render();
  const forms = findElements(modalTree, (el) => el.type === 'form' && typeof el.props?.onSubmit === 'function');
  assert.equal(forms.length, 1);
  await forms[0].props.onSubmit({ preventDefault() {} });

  assert.deepEqual(upsertCalls, [{ projectId: 'p3', userId: 'usr-1', role: 'maintainer' }]);
  assert.deepEqual(removeCalls, [{ projectId: 'p1', userId: 'usr-1' }]);
  assert.equal(h.state.assignProjectsMember, null);

  // Same Role diff: overrides every selected project with shared role on save
  upsertCalls.length = 0;
  removeCalls.length = 0;
  devAssignButton.props.onClick();
  await tick();
  await tick();
  h.state.assignProjectsMode = 'same';
  h.state.assignProjectsSharedRole = 'admin';
  h.state.memberProjectRoles = { p1: 'reader', p3: 'contributor' };
  const sameModalTree = h.render();
  const sameForms = findElements(sameModalTree, (el) => el.type === 'form' && typeof el.props?.onSubmit === 'function');
  await sameForms[0].props.onSubmit({ preventDefault() {} });

  assert.deepEqual(upsertCalls, [
    { projectId: 'p1', userId: 'usr-1', role: 'admin' },
    { projectId: 'p3', userId: 'usr-1', role: 'admin' },
  ]);
  assert.deepEqual(removeCalls, [{ projectId: 'p2', userId: 'usr-1' }]);
});

test('TeamsView and ProjectsView sort member lists by role (superadmin, admin, lower roles) then name', () => {
  const { sortMembersByRoleAndName } = load('apps/hub/src/lib/permissions.ts');

  const input = [
    { user_id: 'u1', role: 'member', user: { name: 'Charlie Member', email: 'c@example.com', role: 'user' } },
    { user_id: 'u2', role: 'admin', user: { name: 'Bob Admin', email: 'b@example.com', role: 'user' } },
    { user_id: 'u3', role: 'member', user: { name: 'Zed Super', email: 'z@example.com', role: 'superadmin' } },
    { user_id: 'u4', role: 'admin', user: { name: 'Alice Admin', email: 'a@example.com', role: 'user' } },
    { user_id: 'u5', role: 'member', user: { name: 'Aaron Member', email: 'aa@example.com', role: 'user' } },
  ];
  const sorted = sortMembersByRoleAndName(input);
  assert.deepEqual(
    [...sorted.map((m) => m.user.name)],
    ['Zed Super', 'Alice Admin', 'Bob Admin', 'Aaron Member', 'Charlie Member']
  );
  // Original array is not mutated
  assert.equal(input[0].user.name, 'Charlie Member');

  const tv = component('apps/hub/src/pages/TeamsView.tsx', 'TeamsView', {
    teams: [{ id: 't', name: 'Team A', user_role: 'admin' }],
    members: input,
  });
  tv.store.user = { id: 'adm-0', name: 'Viewer', email: 'v@example.com', role: 'admin' };
  const teamHtml = renderToStaticMarkup(tv.render());
  const teamNames = ['Zed Super', 'Alice Admin', 'Bob Admin', 'Aaron Member', 'Charlie Member'];
  let prevIdx = -1;
  for (const name of teamNames) {
    const idx = teamHtml.indexOf(`>${name}<`);
    assert.ok(idx > prevIdx, `Expected ${name} after index ${prevIdx} in TeamsView HTML`);
    prevIdx = idx;
  }

  const pv = projects({
    projectMembers: [
      { user_id: 'p1', role: 'reader', user: { name: 'Carl Reader', email: 'carl@example.com', role: 'user' } },
      { user_id: 'p2', role: 'contributor', user: { name: 'Amy Contrib', email: 'amy@example.com', role: 'user' } },
      { user_id: 'p3', role: 'maintainer', user: { name: 'Dan Maint', email: 'dan@example.com', role: 'user' } },
      { user_id: 'p4', role: 'admin', user: { name: 'Beth Admin', email: 'beth@example.com', role: 'user' } },
      { user_id: 'p5', role: 'reader', user: { name: 'Zack Super', email: 'zack@example.com', role: 'superadmin' } },
    ],
  });
  pv.store.user = { id: 'adm-0', name: 'Viewer', email: 'v@example.com', role: 'admin' };
  const projHtml = renderToStaticMarkup(pv.render());
  const projNames = ['Zack Super', 'Beth Admin', 'Dan Maint', 'Amy Contrib', 'Carl Reader'];
  let prevProjIdx = -1;
  for (const name of projNames) {
    const idx = projHtml.indexOf(`>${name}<`);
    assert.ok(idx > prevProjIdx, `Expected ${name} after index ${prevProjIdx} in ProjectsView HTML`);
    prevProjIdx = idx;
  }
});

test('HUB-01: Hub validates Server URLs, rejects redirects, and enforces CSP security headers', async () => {
  const api = load('apps/hub/src/lib/api.ts', {
    '@airrest/common/configuration': load('packages/common/src/public/configuration.ts', {
      '../distributionConfig': load('packages/common/src/distributionConfig.ts', {
        './productPolicy': load('packages/common/src/productPolicy.ts'),
      }),
    }),
  });

  assert.equal(api.validateHubApiUrl('https://hub.example.com/v1/'), 'https://hub.example.com/v1');
  assert.throws(() => api.validateHubApiUrl('javascript:alert(1)'));
  assert.throws(() => api.validateHubApiUrl('https://user:pass@hub.example.com'));
  assert.throws(() => api.validateHubApiUrl('http://hub.example.com'));
  assert.throws(() => api.validateHubApiUrl('https://hub.example.com?token=leak'));

  const vercel = JSON.parse(read('apps/hub/vercel.json'));
  const headerMap = Object.fromEntries((vercel.headers?.[0]?.headers || []).map((h) => [h.key, h.value]));
  assert.match(headerMap['Content-Security-Policy'] || '', /default-src 'self'/);
  assert.equal(headerMap['X-Frame-Options'], 'DENY');
  assert.equal(headerMap['X-Content-Type-Options'], 'nosniff');
  assert.equal(headerMap['Referrer-Policy'], 'no-referrer');

  const { api: redirectApi, store: redirectStore } = session(async () => ({
    status: 302,
    type: 'basic',
    body: null,
  }));
  login(redirectStore);
  await assert.rejects(request(redirectApi, redirectStore), /redirect/i);
});

test('HUB-02 & HUB-03: live token provider prevents stale-token 401 loops, and ProjectsView enforces role rank and filters deleted items', async () => {
  const activeAccess = 'access-2';
  const activeRefresh = 'refresh-1';
  const authHeadersSeen = [];
  const apiMod = load(
    'apps/hub/src/lib/api.ts',
    {
      '@airrest/common/configuration': load('packages/common/src/public/configuration.ts', {
        '../distributionConfig': load('packages/common/src/distributionConfig.ts', {
          './productPolicy': load('packages/common/src/productPolicy.ts'),
        }),
      }),
    },
    {
      fetch: async (url, init = {}) => {
        const auth = new Headers(init.headers).get('Authorization');
        authHeadersSeen.push(auth);
        if (String(url).endsWith('/api/v1/teams') && auth === 'Bearer access-2') {
          return json({ data: [] }, 200);
        }
        return json({ success: false, error: 'expired' }, 401);
      },
    },
  );
  apiMod.registerHubTokenProvider(() => ({
    apiUrl: 'https://hub.example.com',
    token: activeAccess,
    refreshToken: activeRefresh,
  }));

  // Passing an older token while store rotated to access-2 must transparently use live token
  await apiMod.apiListTeams('https://hub.example.com', 'access-1');
  assert.deepEqual(authHeadersSeen, ['Bearer access-2']);

  const projectsSrc = [
    read('apps/hub/src/pages/ProjectsView.tsx'),
    read('apps/hub/src/pages/projects/ProjectCollectionsTab.tsx'),
  ].join('\n');
  assert.match(projectsSrc, /deleted_at/);
  assert.match(projectsSrc, /sort_order/);
  assert.match(projectsSrc, /ROLE_RANK/);
  assert.doesNotMatch(projectsSrc, /err\?\.status === 403 && err\?\.code === 'FEATURE_DISABLED' && err\?\.message !== ''/);
});

test('Superadmin user directory supports status filtering, deactivation copy, and reactivation API', async () => {
  const requestsSeen = [];
  const apiMod = load(
    'apps/hub/src/lib/api.ts',
    {
      '@airrest/common/configuration': load('packages/common/src/public/configuration.ts', {
        '../distributionConfig': load('packages/common/src/distributionConfig.ts', {
          './productPolicy': load('packages/common/src/productPolicy.ts'),
        }),
      }),
    },
    {
      fetch: async (url, init = {}) => {
        requestsSeen.push({ url: String(url), method: init.method || 'GET' });
        if (String(url).includes('/reactivate')) {
          return new Response(JSON.stringify({ success: false, error: 'user with this email already exists' }), { status: 409 });
        }
        return json([]);
      },
    },
  );

  await apiMod.apiListAllUsers('https://hub.example.com', 'tok-1', undefined, 'all');
  assert.equal(requestsSeen[0].url, 'https://hub.example.com/api/v1/admin/users?status=all');

  await assert.rejects(
    apiMod.apiReactivateUser('https://hub.example.com', 'tok-1', 'u-1'),
    (err) => err?.status === 409 && /already exists/i.test(err?.message || ''),
  );
  assert.equal(requestsSeen[1].method, 'POST');
  assert.equal(requestsSeen[1].url, 'https://hub.example.com/api/v1/admin/users/u-1/reactivate');

  const usersViewSrc = read('apps/hub/src/pages/UsersView.tsx');
  const hubI18nSrc = read('packages/common/src/i18n/locales/en/hub.ts');
  assert.match(usersViewSrc, /hub\.users\.tabActive/);
  assert.match(usersViewSrc, /hub\.users\.tabInactive/);
  assert.match(usersViewSrc, /hub\.users\.reactivateButton/);
  assert.match(usersViewSrc, /hub\.users\.deactivateConfirmButton/);
  assert.match(hubI18nSrc, /Active Users/);
  assert.match(hubI18nSrc, /Inactive Users/);
  assert.match(hubI18nSrc, /Reactivate/);
  assert.match(hubI18nSrc, /Deactivate User/);
});

test('TeamsView and ProjectsView render Created and Last modified audit banner metadata with inactive badge', () => {
  const { formatDateTimeDisplay } = load('packages/common/src/lib/dateFormat.ts');
  const expectedLocalDate = new Date(2026, 11, 1, 14, 0, 21);
  const expectedOctDate = new Date(2026, 9, 21, 9, 5, 3);
  assert.equal(formatDateTimeDisplay(expectedLocalDate), '1 Dec 2026 14:00:21');
  assert.equal(formatDateTimeDisplay(expectedOctDate), '21 Oct 2026 09:05:03');

  const teamsHarness = component('apps/hub/src/pages/TeamsView.tsx', 'TeamsView', {
    teams: [
      {
        id: 't',
        name: 'Platform Team',
        created_at: expectedLocalDate.toISOString(),
        updated_at: '2026-12-01T02:00:00Z',
        created_by_name: 'Alice Creator',
        created_by_email: 'alice.long.name@example.com',
        created_by_inactive: true,
        last_modified_by_name: 'Bob Editor',
        last_modified_by_email: 'bob@example.com',
        last_modified_by_inactive: false,
      },
    ],
  });
  const teamHtml = renderToStaticMarkup(teamsHarness.render());
  assert.match(teamHtml, /1 Dec 2026 14:00:21/);
  assert.match(teamHtml, /Created/);
  assert.match(teamHtml, /Last modified/);
  assert.match(teamHtml, /Alice Creator/);
  assert.match(teamHtml, /\[alice\.long\.name@example\.com\]/);
  assert.match(teamHtml, /\(inactive\)/);
  assert.match(teamHtml, /Bob Editor/);
  assert.match(teamHtml, /\[bob@example\.com\]/);

  const projHarness = projects({
    projects: [
      {
        id: 'p',
        team_id: 't',
        name: 'Payments API',
        user_role: 'admin',
        created_at: '2026-12-01T03:00:00Z',
        updated_at: '2026-12-01T04:00:00Z',
        created_by_name: 'Carol Lead',
        created_by_email: 'carol@example.com',
        last_modified_by_name: 'Former Admin',
        last_modified_by_email: 'former@example.com',
        last_modified_by_inactive: true,
      },
    ],
  });
  const projHtml = renderToStaticMarkup(projHarness.render());
  assert.match(projHtml, /Created/);
  assert.match(projHtml, /Last modified/);
  assert.match(projHtml, /Carol Lead/);
  assert.match(projHtml, /\[carol@example\.com\]/);
  assert.match(projHtml, /Former Admin/);
  assert.match(projHtml, /\(inactive\)/);

  const projColsHarness = projects({
    projectSubTab: 'collections',
    collections: [
      {
        id: 'c-1',
        name: 'Auth Collection',
        min_role: 'reader',
        version: 2,
        created_at: expectedLocalDate.toISOString(),
        updated_at: expectedOctDate.toISOString(),
        created_by_name: 'Collection Owner',
        created_by_email: 'owner@example.com',
        last_modified_by_name: 'Collection Editor',
        last_modified_by_email: 'editor@example.com',
        last_modified_by_inactive: true,
        items: [],
      },
    ],
  });
  const colHtml = renderToStaticMarkup(projColsHarness.render());
  assert.match(colHtml, /Auth Collection/);
  assert.match(colHtml, /1 Dec 2026 14:00:21/);
  assert.match(colHtml, /21 Oct 2026 09:05:03/);
  assert.match(colHtml, /Collection Owner/);
  assert.match(colHtml, /Collection Editor/);
  assert.match(colHtml, /\(inactive\)/);

  const projEnvsHarness = projects({
    projectSubTab: 'environments',
    environments: [
      {
        id: 'e-1',
        name: 'Staging Env',
        min_role: 'contributor',
        version: 4,
        variables: [],
        created_at: expectedLocalDate.toISOString(),
        updated_at: expectedOctDate.toISOString(),
        created_by_name: 'Env Creator',
        created_by_email: 'envcreator@example.com',
        last_modified_by_name: 'Env Editor',
        last_modified_by_email: 'enveditor@example.com',
      },
    ],
  });
  const envHtml = renderToStaticMarkup(projEnvsHarness.render());
  assert.match(envHtml, /Staging Env/);
  assert.match(envHtml, /1 Dec 2026 14:00:21/);
  assert.match(envHtml, /21 Oct 2026 09:05:03/);
  assert.match(envHtml, /Env Creator/);
  assert.match(envHtml, /Env Editor/);
});

test('userDirectory helpers filter (AND rules), sort, and paginate users deterministically', () => {
  const {
    USER_PAGE_SIZE_OPTIONS,
    filterUsers,
    sortUsers,
    paginateUsers,
  } = load('apps/hub/src/lib/userDirectory.ts');

  assert.deepEqual([...USER_PAGE_SIZE_OPTIONS], [10, 20, 30, 40, 50]);

  const sampleUsers = [
    {
      id: 'u-1',
      name: 'Alice Anderson',
      email: 'alice@example.com',
      role: 'admin',
      created_at: '2026-01-01T10:00:00Z',
      last_login_at: '2026-01-10T12:00:00Z',
      last_token_refresh_at: '2026-01-12T12:00:00Z',
    },
    {
      id: 'u-2',
      name: 'Bob Brown',
      email: 'bob@example.com',
      role: 'user',
      created_at: '2026-01-03T10:00:00Z',
      last_login_at: '2026-01-15T12:00:00Z',
      last_token_refresh_at: null,
    },
    {
      id: 'u-3',
      name: 'Charlie Admin',
      email: 'charlie@testing.org',
      role: 'admin',
      created_at: '2026-01-02T10:00:00Z',
      last_login_at: null,
      last_token_refresh_at: '2026-01-20T12:00:00Z',
    },
    {
      id: 'u-4',
      name: 'Dana UAM',
      email: 'dana@example.com',
      role: 'access_manager',
      created_at: '2026-01-04T10:00:00Z',
      deleted_at: '2026-02-01T08:00:00Z',
    },
  ];

  // role eq / neq
  assert.deepEqual(
    Array.from(filterUsers(sampleUsers, '', [{ id: 'r1', field: 'role', operator: 'eq', value: 'admin' }]).map((u) => u.id)),
    ['u-1', 'u-3'],
  );
  assert.deepEqual(
    Array.from(filterUsers(sampleUsers, '', [{ id: 'r1', field: 'role', operator: 'neq', value: 'admin' }]).map((u) => u.id)),
    ['u-2', 'u-4'],
  );

  // name contains / eq / starts_with
  assert.deepEqual(
    Array.from(filterUsers(sampleUsers, '', [{ id: 'r1', field: 'name', operator: 'contains', value: 'admin' }]).map((u) => u.id)),
    ['u-3'],
  );
  assert.deepEqual(
    Array.from(filterUsers(sampleUsers, '', [{ id: 'r1', field: 'name', operator: 'eq', value: 'bob brown' }]).map((u) => u.id)),
    ['u-2'],
  );
  assert.deepEqual(
    Array.from(filterUsers(sampleUsers, '', [{ id: 'r1', field: 'name', operator: 'starts_with', value: 'ali' }]).map((u) => u.id)),
    ['u-1'],
  );

  // email contains / eq / starts_with
  assert.deepEqual(
    Array.from(filterUsers(sampleUsers, '', [{ id: 'r1', field: 'email', operator: 'contains', value: 'testing.org' }]).map((u) => u.id)),
    ['u-3'],
  );
  assert.deepEqual(
    Array.from(filterUsers(sampleUsers, '', [{ id: 'r1', field: 'email', operator: 'eq', value: 'DANA@EXAMPLE.COM' }]).map((u) => u.id)),
    ['u-4'],
  );
  assert.deepEqual(
    Array.from(filterUsers(sampleUsers, '', [{ id: 'r1', field: 'email', operator: 'starts_with', value: 'bob@' }]).map((u) => u.id)),
    ['u-2'],
  );

  // Combined AND rules + quickSearch
  assert.deepEqual(
    Array.from(filterUsers(sampleUsers, 'example.com', [
      { id: 'r1', field: 'role', operator: 'eq', value: 'admin' },
      { id: 'r2', field: 'name', operator: 'starts_with', value: 'al' },
    ]).map((u) => u.id)),
    ['u-1'],
  );

  // Quick search matches user ID (case-insensitive substring)
  assert.deepEqual(
    Array.from(filterUsers(sampleUsers, 'U-3', []).map((u) => u.id)),
    ['u-3'],
  );

  // Sorting across fields
  assert.deepEqual(Array.from(sortUsers(sampleUsers, 'name', 'desc').map((u) => u.id)), ['u-4', 'u-3', 'u-2', 'u-1']);
  assert.deepEqual(Array.from(sortUsers(sampleUsers, 'email', 'asc').map((u) => u.id)), ['u-1', 'u-2', 'u-3', 'u-4']);
  assert.deepEqual(Array.from(sortUsers(sampleUsers, 'role', 'desc').map((u) => u.id)), ['u-4', 'u-1', 'u-3', 'u-2']);
  assert.deepEqual(Array.from(sortUsers(sampleUsers, 'created_at', 'desc').map((u) => u.id)), ['u-4', 'u-2', 'u-3', 'u-1']);
  assert.equal(sortUsers(sampleUsers, 'deleted_at', 'desc')[0].id, 'u-4');
  assert.deepEqual(Array.from(sortUsers(sampleUsers, 'last_login_at', 'desc').map((u) => u.id)), ['u-2', 'u-1', 'u-3', 'u-4']);
  assert.deepEqual(Array.from(sortUsers(sampleUsers, 'last_token_refresh_at', 'desc').map((u) => u.id)), ['u-3', 'u-1', 'u-2', 'u-4']);

  // Pagination & bounds clamping
  const fifteen = Array.from({ length: 15 }, (_, idx) => ({ id: `u-${idx + 1}` }));
  const page1 = paginateUsers(fifteen, 1, 10);
  assert.equal(page1.totalItems, 15);
  assert.equal(page1.totalPages, 2);
  assert.equal(page1.page, 1);
  assert.equal(page1.startIndex, 1);
  assert.equal(page1.endIndex, 10);
  assert.equal(page1.items.length, 10);

  const clampedPage = paginateUsers(fifteen, 99, 10);
  assert.equal(clampedPage.page, 2);
  assert.equal(clampedPage.startIndex, 11);
  assert.equal(clampedPage.endIndex, 15);
  assert.equal(clampedPage.items.length, 5);

  const emptyPage = paginateUsers([], 3, 20);
  assert.equal(emptyPage.page, 1);
  assert.equal(emptyPage.totalPages, 1);
  assert.equal(emptyPage.startIndex, 0);
  assert.equal(emptyPage.endIndex, 0);
  assert.equal(emptyPage.items.length, 0);
});

test('UsersView renders client-side pagination (10-50), sort controls, and collapsible advanced filter builder', () => {
  const users = Array.from({ length: 15 }, (_, idx) => ({
    id: `u-${idx + 1}`,
    name: `Member ${String(idx + 1).padStart(2, '0')}`,
    email: `member${idx + 1}@example.com`,
    role: idx === 0 ? 'admin' : 'user',
    created_at: `2026-01-${String(idx + 1).padStart(2, '0')}T10:00:00Z`,
  }));

  const h = component('apps/hub/src/pages/UsersView.tsx', 'UsersView', {
    users,
    pageSize: 10,
    currentPage: 1,
    sortField: 'name',
    sortDir: 'asc',
  });
  h.store.user = { id: 'sa-1', name: 'Root Super', email: 'root@example.com', role: 'superadmin' };

  const page1Html = renderToStaticMarkup(h.render());
  assert.match(page1Html, /Last Login/);
  assert.match(page1Html, /Last Token Refresh/);
  assert.match(page1Html, /value="last_login_at:desc"/);
  assert.match(page1Html, /value="last_token_refresh_at:desc"/);
  assert.match(page1Html, /Rows per page:/);
  assert.match(page1Html, /value="10"[^>]*>10<\/option>/);
  assert.match(page1Html, /value="20"[^>]*>20<\/option>/);
  assert.match(page1Html, /value="30"[^>]*>30<\/option>/);
  assert.match(page1Html, /value="40"[^>]*>40<\/option>/);
  assert.match(page1Html, /value="50"[^>]*>50<\/option>/);
  assert.match(page1Html, /Member 01/);
  assert.match(page1Html, /Member 10/);
  assert.doesNotMatch(page1Html, /Member 11/);
  assert.match(page1Html, /Filters/);
  assert.match(page1Html, /Showing/);
  assert.match(page1Html, /1[^0-9]+10 of 15/);

  // Page 2 renders remaining 5 users
  h.state.currentPage = 2;
  const page2Html = renderToStaticMarkup(h.render());
  assert.doesNotMatch(page2Html, /Member 01/);
  assert.match(page2Html, /Member 11/);
  assert.match(page2Html, /Member 15/);
  assert.match(page2Html, /11[^0-9]+15 of 15/);

  // Open Advanced Filters panel and apply role=admin filter
  h.state.currentPage = 1;
  h.state.isFilterPanelOpen = true;
  h.state.filterRules = [{ id: 'f-1', field: 'role', operator: 'eq', value: 'admin' }];
  const filteredHtml = renderToStaticMarkup(h.render());
  assert.match(filteredHtml, /Advanced Filters/);
  assert.match(filteredHtml, /Add rule/);
  assert.match(filteredHtml, /Equals/);
  assert.match(filteredHtml, /Not equals/);
  assert.match(filteredHtml, /Member 01/);
  assert.doesNotMatch(filteredHtml, /Member 02/);
  assert.match(filteredHtml, /1[^0-9]+1 of 1/);
});

test('UsersView multi-expand accordion displays complete metadata, disables memberships for inactive users, and gates audit logs modal', () => {
  const activeUser = {
    id: 'u-active-1',
    name: 'Alice Active',
    email: 'alice@example.com',
    role: 'user',
    created_at: '2026-01-10T08:00:00Z',
    created_by_name: 'Root Creator',
    created_by_email: 'root@example.com',
    created_by_inactive: false,
    updated_at: '2026-02-11T09:00:00Z',
    last_modified_by_name: 'Old Editor',
    last_modified_by_email: 'old@example.com',
    last_modified_by_inactive: true,
    last_login_at: '2026-03-01T10:00:00Z',
    last_token_refresh_at: '2026-03-02T11:00:00Z',
  };
  const activeUserTwo = {
    id: 'u-active-2',
    name: 'Bob Second',
    email: 'bob@example.com',
    role: 'admin',
    created_at: '2026-01-12T08:00:00Z',
  };
  const inactiveUser = {
    id: 'u-inactive-1',
    name: 'Charlie Inactive',
    email: 'charlie@example.com',
    role: 'user',
    created_at: '2026-01-05T08:00:00Z',
    deleted_at: '2026-04-01T12:00:00Z',
    deleted_by_name: 'Admin Deleter',
    deleted_by_email: 'deleter@example.com',
    deleted_by_inactive: true,
  };

  // Multi-expand as superadmin shows both expanded detail rows + View Audit Logs
  const superHarness = component('apps/hub/src/pages/UsersView.tsx', 'UsersView', {
    users: [activeUser, activeUserTwo, inactiveUser],
    expandedUserIds: ['u-active-1', 'u-active-2'],
    copiedUserId: 'u-active-1',
  });
  superHarness.store.user = { id: 'sa-1', name: 'Root Super', email: 'root@example.com', role: 'superadmin' };
  const superHtml = renderToStaticMarkup(superHarness.render());
  assert.match(superHtml, /u-active-1/);
  assert.match(superHtml, /u-active-2/);
  assert.match(superHtml, /Copied/);
  assert.match(superHtml, /Root Creator/);
  assert.match(superHtml, /Old Editor/);
  assert.match(superHtml, /Inactive/);
  assert.match(superHtml, /View Teams &amp; Projects/);
  assert.match(superHtml, /View Audit Logs/);

  // As scoped admin, View Audit Logs must be hidden
  const adminHarness = component('apps/hub/src/pages/UsersView.tsx', 'UsersView', {
    users: [activeUser],
    expandedUserIds: ['u-active-1'],
  });
  adminHarness.store.user = { id: 'ad-1', name: 'Scoped Admin', email: 'admin@example.com', role: 'admin' };
  const adminHtml = renderToStaticMarkup(adminHarness.render());
  assert.match(adminHtml, /View Teams &amp; Projects/);
  assert.doesNotMatch(adminHtml, /View Audit Logs/);

  // Inactive tab disables View Teams & Projects with tooltip and shows deactivation metadata
  const inactiveHarness = component('apps/hub/src/pages/UsersView.tsx', 'UsersView', {
    users: [inactiveUser],
    userDirectoryTab: 'inactive',
    expandedUserIds: ['u-inactive-1'],
  });
  inactiveHarness.store.user = { id: 'sa-1', name: 'Root Super', email: 'root@example.com', role: 'superadmin' };
  const inactiveHtml = renderToStaticMarkup(inactiveHarness.render());
  assert.match(inactiveHtml, /Admin Deleter/);
  assert.match(inactiveHtml, /disabled=""[^>]*title="Team and project memberships are revoked when a user is deactivated\."/);
});

test('UsersView memberships and audit modals render backend hidden counts and support 2-tab actor/target audit queries', async () => {
  const targetUser = {
    id: 'u-1',
    name: 'Alice Target',
    email: 'alice@example.com',
    role: 'user',
  };

  const membershipsHarness = component('apps/hub/src/pages/UsersView.tsx', 'UsersView', {
    users: [targetUser],
    membershipsModalUser: targetUser,
    membershipsData: {
      user_id: 'u-1',
      teams: [
        {
          team_id: 't-1',
          team_name: 'Platform Team',
          role: 'member',
          projects: [
            { project_id: 'p-1', project_name: 'Core API', role: 'contributor' },
          ],
          hidden_projects_count: 1,
        },
      ],
      hidden_teams_count: 2,
      hidden_teams_projects_count: 3,
      hidden_projects_count: 4,
    },
  });
  membershipsHarness.store.user = { id: 'ad-1', name: 'Scoped Admin', email: 'admin@example.com', role: 'admin' };
  const memHtml = renderToStaticMarkup(membershipsHarness.render());
  assert.match(memHtml, /Platform Team/);
  assert.match(memHtml, /Core API/);
  assert.match(memHtml, /\+1 project hidden because you do not have permission\./);
  assert.match(memHtml, /2 other teams \(3 projects\) are hidden because you do not have permission\./);

  const auditCalls = [];
  const auditHarness = component(
    'apps/hub/src/pages/UsersView.tsx',
    'UsersView',
    {
      users: [targetUser],
      auditModalUser: targetUser,
      auditModalTab: 'actor',
      userAuditLogs: [
        {
          id: 'ev-1',
          occurred_at: '2026-03-01T12:00:00Z',
          actor: { id: 'u-1', name: 'Alice Target', email: 'alice@example.com', role: 'user' },
          action: 'team.create',
          target: { type: 'team', id: 't-1', name: 'Platform Team' },
          scope: { team: { id: 't-1', name: 'Platform Team' } },
          metadata: { source: 'hub' },
        },
      ],
      userAuditHasMore: true,
    },
    {
      apiListSecurityAuditLogs: async (_url, _token, params) => {
        auditCalls.push(params);
        return [];
      },
    }
  );
  auditHarness.store.user = { id: 'sa-1', name: 'Root Super', email: 'root@example.com', role: 'superadmin' };
  const auditHtml = renderToStaticMarkup(auditHarness.render());
  assert.match(auditHtml, /As Actor/);
  assert.match(auditHtml, /As Target/);
  assert.match(auditHtml, /team\.create/);
  assert.match(auditHtml, /Platform Team/);
  assert.match(auditHtml, /Load more/);

  // Click As Target tab to verify target_id filter query is issued
  const findButtonByText = (node, label) => {
    if (!node || typeof node !== 'object') return null;
    if (node.type === 'button') {
      const text = React.Children.toArray(node.props?.children)
        .map((c) => (typeof c === 'string' ? c : ''))
        .join('');
      if (text.trim() === label) return node;
    }
    for (const child of React.Children.toArray(node.props?.children)) {
      const found = findButtonByText(child, label);
      if (found) return found;
    }
    return null;
  };
  const targetTabBtn = findButtonByText(auditHarness.render(), 'As Target');
  assert.ok(targetTabBtn, 'Expected As Target tab button');
  targetTabBtn.props.onClick();
  await tick();
  assert.equal(auditCalls.length, 1);
  assert.equal(auditCalls[0].target_id, 'u-1');
  assert.equal(auditCalls[0].actor_id, undefined);
});

test('TeamsView, ProjectsView, and UserMembershipsModal render expandable Added/Last Modified member audit details with dynamic colSpan', () => {
  const sampleMember = {
    id: 'm-1',
    user_id: 'u-mem-1',
    role: 'member',
    created_at: '2026-01-10T08:00:00Z',
    created_by_name: 'Creator Alice',
    created_by_email: 'alice@example.com',
    created_by_inactive: true,
    updated_at: '2026-02-15T09:30:00Z',
    last_modified_by_name: 'Updater Bob',
    last_modified_by_email: 'bob@example.com',
    last_modified_by_inactive: false,
    user: { id: 'u-mem-1', name: 'Member One', email: 'member1@example.com', role: 'user' },
  };

  // TeamsView read-only (auditor) uses colSpan=3 and renders Added/Last Modified + Inactive badge
  const teamsHarness = component('apps/hub/src/pages/TeamsView.tsx', 'TeamsView', {
    teams: [{ id: 't', name: 'Core Team', user_role: null }],
    members: [sampleMember],
    expandedMemberIds: ['u-mem-1'],
  });
  teamsHarness.store.user = { id: 'aud-1', name: 'Auditor', email: 'aud@example.com', role: 'auditor' };
  const teamsHtml = renderToStaticMarkup(teamsHarness.render());
  assert.match(teamsHtml, /colSpan="3"/i);
  assert.match(teamsHtml, /Added/);
  assert.match(teamsHtml, /Last Modified/);
  assert.match(teamsHtml, /Creator Alice/);
  assert.match(teamsHtml, /Updater Bob/);
  assert.match(teamsHtml, /\(inactive\)/i);

  // ProjectsView admin uses colSpan=4 and renders Added/Last Modified
  const projectsHarness = component('apps/hub/src/pages/ProjectsView.tsx', 'ProjectsView', {
    teams: [{ id: 't', name: 'Core Team', user_role: 'admin' }],
    projects: [{ id: 'p', team_id: 't', name: 'API Project', user_role: 'admin' }],
    projectMembers: [{ ...sampleMember, role: 'contributor' }],
    expandedMemberIds: ['u-mem-1'],
  });
  const projectsHtml = renderToStaticMarkup(projectsHarness.render());
  assert.match(projectsHtml, /colSpan="4"/i);
  assert.match(projectsHtml, /Added/);
  assert.match(projectsHtml, /Creator Alice/);
  assert.match(projectsHtml, /Updater Bob/);

  // UserMembershipsModal expands both team and project items independently
  const targetUser = { id: 'u-1', name: 'Alice Target', email: 'alice@example.com', role: 'user' };
  const memHarness = component('apps/hub/src/pages/UsersView.tsx', 'UsersView', {
    users: [targetUser],
    membershipsModalUser: targetUser,
    expandedMembershipKeys: ['team:t-1', 'project:p-1'],
    membershipsData: {
      user_id: 'u-1',
      teams: [
        {
          team_id: 't-1',
          team_name: 'Platform Team',
          role: 'member',
          created_at: '2026-01-10T08:00:00Z',
          created_by_name: 'Team Adder',
          created_by_email: 'teamadder@example.com',
          created_by_inactive: false,
          updated_at: '2026-01-12T08:00:00Z',
          last_modified_by_name: 'Team Mod',
          last_modified_by_email: 'teammod@example.com',
          last_modified_by_inactive: true,
          hidden_projects_count: 0,
          projects: [
            {
              project_id: 'p-1',
              project_name: 'Core API',
              role: 'contributor',
              created_at: '2026-02-01T08:00:00Z',
              created_by_name: 'Proj Adder',
              created_by_email: 'projadder@example.com',
              created_by_inactive: false,
              updated_at: '2026-02-02T08:00:00Z',
              last_modified_by_name: 'Proj Mod',
              last_modified_by_email: 'projmod@example.com',
              last_modified_by_inactive: false,
            },
          ],
        },
      ],
      hidden_teams_count: 0,
      hidden_teams_projects_count: 0,
      hidden_projects_count: 0,
    },
  });
  memHarness.store.user = { id: 'sa-1', name: 'Root Super', email: 'root@example.com', role: 'superadmin' };
  const memHtml = renderToStaticMarkup(memHarness.render());
  assert.match(memHtml, /Team Adder/);
  assert.match(memHtml, /Team Mod/);
  assert.match(memHtml, /Proj Adder/);
  assert.match(memHtml, /Proj Mod/);
  assert.match(memHtml, /\(inactive\)/i);
});

test('TeamsView and ProjectsView exclude self from invite search/picker and show inline errors instead of browser alert()', async () => {
  const findForm = (node) => {
    if (!node || typeof node !== 'object') return null;
    if (node.type === 'form') return node;
    for (const child of React.Children.toArray(node.props?.children)) {
      const found = findForm(child);
      if (found) return found;
    }
    return null;
  };
  const findSearchInput = (node) => {
    if (!node || typeof node !== 'object') return null;
    if (node.type === 'input' && node.props?.placeholder === 'Search user by email or name...') return node;
    for (const child of React.Children.toArray(node.props?.children)) {
      const found = findSearchInput(child);
      if (found) return found;
    }
    return null;
  };

  // 1. TeamsView: self is excluded from search results and add errors render inside the modal without alert()
  const teamView = component(
    'apps/hub/src/pages/TeamsView.tsx',
    'TeamsView',
    {
      teams: [{ id: 't', name: 'Core Team', user_role: 'admin' }],
      isAddMemberOpen: true,
      userQuery: 'comsec',
      searchResults: [
        { id: 'uam-self', name: 'comsec', email: 'comsec@example.com' },
        { id: 'u-other', name: 'Teammate', email: 'comsec-teammate@example.com' },
      ],
      selectedUsersToInvite: [{ id: 'u-other', name: 'Teammate', email: 'comsec-teammate@example.com' }],
    },
    {
      apiSearchUsers: async () => [
        { id: 'uam-self', name: 'comsec', email: 'comsec@example.com' },
        { id: 'u-other', name: 'Teammate', email: 'comsec-teammate@example.com' },
      ],
      apiAddTeamMember: async () => {
        throw new Error('forbidden: access managers cannot self-assign to teams');
      },
      apiListTeamMembers: async () => [],
    }
  );
  teamView.store.user = { id: 'uam-self', name: 'comsec', email: 'comsec@example.com', role: 'access_manager' };

  const searchInput = findSearchInput(teamView.render());
  assert.ok(searchInput, 'Add Team Members modal must render search input');
  await searchInput.props.onChange({ target: { value: 'comsec' } });
  assert.equal(teamView.state.searchResults.length, 1);
  assert.equal(teamView.state.searchResults[0].id, 'u-other');

  const teamModalHtml = renderToStaticMarkup(teamView.render());
  assert.doesNotMatch(teamModalHtml, /comsec@example\.com/);
  assert.match(teamModalHtml, /comsec-teammate@example\.com/);

  const teamForm = findForm(teamView.render());
  await teamForm.props.onSubmit({ preventDefault() {} });
  const teamErrorHtml = renderToStaticMarkup(teamView.render());
  assert.match(teamErrorHtml, /Failed to add 1 member\(s\)/);
  assert.match(teamErrorHtml, /forbidden: access managers cannot self-assign to teams/);

  // 2. ProjectsView: self is excluded from member filter picker and assign errors render inline without alert()
  const projectView = projects(
    {
      isAssignMemberOpen: true,
      memberFilterQuery: 'comsec',
      teamMembers: [
        { user_id: 'uam-self', role: 'admin', user: { id: 'uam-self', name: 'comsec', email: 'comsec@example.com', role: 'access_manager' } },
        { user_id: 'u-other', role: 'member', user: { id: 'u-other', name: 'Comsec Peer', email: 'peer@example.com', role: 'user' } },
      ],
      selectedUserIdsToAssign: ['u-other'],
    },
    {
      apiAddProjectMember: async () => {
        throw new Error('forbidden: parent team membership required');
      },
      apiListProjectMembers: async () => [],
    }
  );
  projectView.store.user = { id: 'uam-self', name: 'comsec', email: 'comsec@example.com', role: 'access_manager' };

  const projectModalHtml = renderToStaticMarkup(projectView.render());
  assert.doesNotMatch(projectModalHtml, /comsec@example\.com/);
  assert.match(projectModalHtml, /Comsec Peer/);

  const projectForm = findForm(projectView.render());
  await projectForm.props.onSubmit({ preventDefault() {} });
  const projectErrorHtml = renderToStaticMarkup(projectView.render());
  assert.match(projectErrorHtml, /Failed to assign 1 member\(s\)/);
  assert.match(projectErrorHtml, /forbidden: parent team membership required/);

  // 3. No native browser alert/confirm/prompt calls remain in Hub page modules
  assert.doesNotMatch(read('apps/hub/src/pages/TeamsView.tsx'), /\balert\s*\(/);
  assert.doesNotMatch(read('apps/hub/src/pages/ProjectsView.tsx'), /\balert\s*\(/);
});

test('Navbar renders top-right user dropdown with Edit Profile, Change Password, and Sign Out', () => {
  const h = component('apps/hub/src/components/Navbar.tsx', 'Navbar');
  const initialTree = h.render({});
  const triggerBtn = findElements(initialTree, (n) => n.type === 'button' && n.props?.['aria-label'] === 'User Menu')[0];
  assert.ok(triggerBtn, 'User Menu trigger button must exist');
  assert.equal(findElements(initialTree, (n) => n.props?.role === 'menu').length, 0);

  triggerBtn.props.onClick();
  const openTree = h.render({});
  const menuItems = findElements(openTree, (n) => n.type === 'button' && n.props?.role === 'menuitem');
  assert.equal(menuItems.length, 3);

  const editProfileBtn = menuItems.find((b) => renderToStaticMarkup(b).includes('Edit Profile'));
  const changePasswordBtn = menuItems.find((b) => renderToStaticMarkup(b).includes('Change Password'));
  const signOutBtn = menuItems.find((b) => renderToStaticMarkup(b).includes('Sign Out'));
  assert.ok(editProfileBtn && changePasswordBtn && signOutBtn);

  editProfileBtn.props.onClick();
  assert.equal(h.state.isUserMenuOpen, false);
  assert.equal(h.state.isAccountModalOpen, true);
  assert.equal(h.state.accountModalTab, 'profile');

  changePasswordBtn.props.onClick();
  assert.equal(h.state.isUserMenuOpen, false);
  assert.equal(h.state.isAccountModalOpen, true);
  assert.equal(h.state.accountModalTab, 'password');

  signOutBtn.props.onClick();
  assert.equal(h.state.isUserMenuOpen, false);
  assert.equal(h.store.token, null);
  assert.equal(h.store.user, null);
});

test('AccountModal updates display name, validates and changes password, and updates session tokens', async () => {
  let profileCalls = 0;
  let passwordCalls = 0;
  let closedCount = 0;
  const h = component(
    'apps/hub/src/components/AccountModal.tsx',
    'AccountModal',
    {},
    {
      apiUpdateProfile: async (_apiUrl, _token, name, avatarUrl) => {
        profileCalls++;
        return { ...user, name, avatar_url: avatarUrl };
      },
      apiChangePassword: async (_apiUrl, _token, currentPassword, newPassword) => {
        passwordCalls++;
        if (currentPassword === 'wrong-pass') {
          const err = new Error('incorrect current password');
          err.code = 'INVALID_CURRENT_PASSWORD';
          throw err;
        }
        return {
          user: { ...user, updated_at: '2026-12-03T16:00:00Z' },
          token: `new-tok-${newPassword.length}`,
          refresh_token: 'new-refresh',
          expires_at: '2030-01-01T00:00:00Z',
        };
      },
    }
  );
  const modalProps = { isOpen: true, initialTab: 'profile', onClose: () => { closedCount++; } };

  // 1. Profile tab updates display name and closes modal
  h.state.name = '  Updated Name  ';
  const profileForm = findElements(h.render(modalProps), (n) => n.type === 'form')[0];
  await profileForm.props.onSubmit({ preventDefault() {} });
  assert.equal(profileCalls, 1);
  assert.equal(h.store.user.name, 'Updated Name');
  assert.equal(closedCount, 1);

  // 2. Switch to Password tab and verify client validation
  h.state.activeTab = 'password';
  h.state.currentPassword = 'oldpassword123';
  h.state.newPassword = 'newpassword123';
  h.state.confirmPassword = 'mismatch123';
  let passwordForm = findElements(h.render(modalProps), (n) => n.type === 'form')[0];
  await passwordForm.props.onSubmit({ preventDefault() {} });
  assert.equal(passwordCalls, 0);
  assert.match(h.state.passwordError, /do not match/);

  // 3. Incorrect current password maps cleanly
  h.state.currentPassword = 'wrong-pass';
  h.state.confirmPassword = 'newpassword123';
  passwordForm = findElements(h.render(modalProps), (n) => n.type === 'form')[0];
  await passwordForm.props.onSubmit({ preventDefault() {} });
  assert.equal(passwordCalls, 1);
  assert.match(h.state.passwordError, /current password you entered is incorrect/i);

  // 4. Valid password change updates session tokens, clears inputs/visibility, and shows confirmation
  h.state.currentPassword = 'oldpassword123';
  h.state.showCurrentPassword = true;
  h.state.showNewPassword = true;
  h.state.showConfirmPassword = true;
  passwordForm = findElements(h.render(modalProps), (n) => n.type === 'form')[0];
  await passwordForm.props.onSubmit({ preventDefault() {} });
  assert.equal(passwordCalls, 2);
  assert.equal(h.store.token, 'new-tok-14');
  assert.equal(h.store.refreshToken, 'new-refresh');
  assert.equal(h.state.currentPassword, '');
  assert.equal(h.state.newPassword, '');
  assert.equal(h.state.confirmPassword, '');
  assert.equal(h.state.showCurrentPassword, false);
  assert.equal(h.state.showNewPassword, false);
  assert.equal(h.state.showConfirmPassword, false);
  assert.match(h.state.passwordSuccess, /Password updated/);
});

test('applyAuthSession replaces tokens and invalidates in-flight session without resetting navigation', async () => {
  const response = deferred();
  const { api, store } = session(() => response.promise);
  login(store);
  store.getState().setSelectedTeamId('team-1');
  store.getState().setSelectedProjectId('proj-1');
  store.getState().setActiveTab('users');

  const oldRequest = assert.rejects(request(api, store), /Session changed/);
  store.getState().applyAuthSession({ ...user, name: 'Renamed' }, 'rotated-access', 'rotated-refresh', '2030-01-01T00:00:00Z');
  response.resolve(json({}, 401));
  await oldRequest;

  assert.equal(store.getState().token, 'rotated-access');
  assert.equal(store.getState().refreshToken, 'rotated-refresh');
  assert.equal(store.getState().user.name, 'Renamed');
  assert.equal(store.getState().selectedTeamId, 'team-1');
  assert.equal(store.getState().selectedProjectId, 'proj-1');
  assert.equal(store.getState().activeTab, 'users');
});

function makeHubJwt(expSeconds) {
  const b64u = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  return `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ user_id: 'u1', exp: expSeconds })}.sig`;
}

test('persisted Hub session with expired refresh JWT logs out on hydration with authNotice, while valid refresh JWT stays signed in', () => {
  const nowSec = Math.floor(Date.now() / 1000);
  const expiredPersisted = JSON.stringify({
    state: {
      apiUrl: 'http://localhost:8080',
      token: makeHubJwt(nowSec - 3600),
      refreshToken: makeHubJwt(nowSec - 30),
      user,
    },
    version: 0,
  });
  const expiredSession = session(() => assert.fail('unexpected fetch'), {}, expiredPersisted);
  assert.equal(expiredSession.store.getState().token, null);
  assert.equal(expiredSession.store.getState().refreshToken, null);
  assert.match(expiredSession.store.getState().authNotice || '', /expired/i);

  const validPersisted = JSON.stringify({
    state: {
      apiUrl: 'http://localhost:8080',
      token: makeHubJwt(nowSec - 30),
      refreshToken: makeHubJwt(nowSec + 7 * 86400),
      user,
    },
    version: 0,
  });
  const validSession = session(() => assert.fail('unexpected fetch'), {}, validPersisted);
  assert.ok(validSession.store.getState().token);
  assert.equal(validSession.store.getState().authNotice, null);
});

test('LoginView displays authNotice session expiry banner and clears it on submit', async () => {
  const h = component(
    'apps/hub/src/pages/LoginView.tsx',
    'LoginView',
    {},
    {
      apiLogin: async () => ({ user, token: 't', refresh_token: 'r', expires_at: '2030-01-01T00:00:00Z' }),
      DEFAULT_API_URL: 'http://localhost:8080',
      validateHubApiUrl: (u) => u,
    },
  );
  h.store.authNotice = 'Your cloud session expired after 7 days without renewal. Please sign in again.';
  let cleared = false;
  h.store.setAuthNotice = (val) => { h.store.authNotice = val; if (val === null) cleared = true; };

  const html = renderToStaticMarkup(h.render());
  assert.match(html, /expired after 7 days/i);

  const form = findElements(h.render(), (n) => n.type === 'form')[0];
  await form.props.onSubmit({ preventDefault() {} });
  assert.equal(cleared, true);
});

test('ProjectsView clears stale featurePolicy and locks Move/Delete on policy fetch failure', async () => {
  const col = { id: 'col-1', name: 'Alpha Collection', min_role: 'reader', version: 1, items: [] };
  const h = projects(
    {
      projectSubTab: 'collections',
      collections: [col],
      projects: [{ id: 'p', name: 'Project', user_role: 'admin' }],
    },
    {
      apiListTeams: async () => [{ id: 't', name: 'Team', user_role: 'admin' }],
      apiListTeamProjects: async () => [{ id: 'p', name: 'Project', user_role: 'admin' }],
      apiListProjectCollections: async () => [col],
      apiGetClientFeaturePolicy: async () => {
        throw new TypeError('Failed to fetch');
      },
    },
  );
  h.store.selectedProjectId = 'p';
  h.store.featurePolicy = { flags: { 'collection.move': true, 'collection.delete': true, 'collection.export': true }, revision: 1, updated_at: 'now' };
  h.store.featurePolicyFetchedAt = Date.now() - 31 * 60 * 1000;

  // Trigger mount effect that refreshes stale feature policy
  h.render();
  await h.effects.at(-1)();
  await tick();

  assert.equal(h.store.featurePolicy, null);
  assert.equal(h.store.featurePolicyFetchedAt, null);
  assert.equal(h.state.isPolicyFetchError, true);

  const html = renderToStaticMarkup(h.render());
  assert.doesNotMatch(html, />Move</);
  assert.doesNotMatch(html, />Delete</);
  assert.match(html, /Unable to verify feature policy with the server/i);
});

test('Hub routes helper handles per-menu paths, subpath /hub ingress, and query/hash preservation', () => {
  function createMockWindow(initialUrl) {
    const u = new URL(initialUrl, 'https://hub.example.com');
    const listeners = new Map();
    const historyCalls = [];
    const win = {
      location: { pathname: u.pathname, search: u.search, hash: u.hash },
      history: {
        pushState(_s, _t, next) {
          historyCalls.push({ method: 'push', next });
          const nextUrl = new URL(next, 'https://hub.example.com');
          win.location.pathname = nextUrl.pathname;
          win.location.search = nextUrl.search;
          win.location.hash = nextUrl.hash;
        },
        replaceState(_s, _t, next) {
          historyCalls.push({ method: 'replace', next });
          const nextUrl = new URL(next, 'https://hub.example.com');
          win.location.pathname = nextUrl.pathname;
          win.location.search = nextUrl.search;
          win.location.hash = nextUrl.hash;
        },
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(ev) {
        for (const fn of listeners.get(ev.type) ?? []) fn(ev);
      },
    };
    return { win, historyCalls };
  }

  const { win, historyCalls } = createMockWindow('/hub/teams?tab=1#top');
  const routes = load('apps/hub/src/lib/routes.ts', {}, { window: win, CustomEvent: class { constructor(type) { this.type = type; } } });
  assert.equal(routes.getCurrentLogicalPath(), '/teams');
  assert.equal(routes.pathToTab('/users'), 'users');
  assert.equal(routes.pathToTab('/feature-policy'), 'feature-policy');
  assert.equal(routes.tabToPath('users'), '/users');

  let notified = 0;
  const unsub = routes.subscribeLocation(() => { notified++; });
  routes.navigateTo('/feature-policy');
  assert.equal(win.location.pathname, '/hub/feature-policy');
  assert.equal(win.location.search, '');
  assert.equal(notified, 1);

  win.location.search = '?release=v1.8.0';
  win.location.hash = '#notes';
  routes.navigateTo('/login', { replace: true, preserveSearch: true, preserveHash: true });
  assert.equal(win.location.pathname, '/hub/login');
  assert.equal(win.location.search, '?release=v1.8.0');
  assert.equal(win.location.hash, '#notes');
  assert.equal(historyCalls.at(-1).method, 'replace');
  unsub();
});

test('Hub extension slot supports LandingView, custom LoginView, extraTabs with RBAC, and extraRoutes', () => {
  const customExtensions = {
    hubExtensions: {
      LandingView: ({ isAuthenticated }) => React.createElement('div', null, `CustomLanding:${isAuthenticated}`),
      LoginView: ({ onBackToLanding }) => React.createElement('div', null, `CustomSSO:${Boolean(onBackToLanding)}`),
      extraTabs: [
        {
          id: 'releases',
          path: '/releases',
          label: 'Releases',
          icon: () => null,
          requiredCapability: 'system:settings',
          Component: () => React.createElement('div', null, 'ReleasesPanel'),
        },
      ],
      extraRoutes: [
        {
          path: '/auth/callback',
          Component: () => React.createElement('div', null, 'SSOCallbackView'),
        },
      ],
    },
  };

  // 1. Store enforces requiredCapability on extraTabs
  const { store } = session(() => assert.fail('unexpected fetch'), {}, null, customExtensions);
  store.getState().setAuth({ id: 'adm-1', name: 'Admin', email: 'a@example.com', role: 'admin' }, 'tok', 'ref', '2030-01-01T00:00:00Z');
  store.getState().setActiveTab('releases');
  assert.equal(store.getState().activeTab, 'teams');
  store.getState().setAuth({ id: 'sa-1', name: 'Root', email: 'r@example.com', role: 'superadmin' }, 'tok', 'ref', '2030-01-01T00:00:00Z');
  store.getState().setActiveTab('releases');
  assert.equal(store.getState().activeTab, 'releases');

  // 2. App renders LandingView at '/', custom LoginView at '/login', extraRoute at '/auth/callback', and authorized extraTab at '/releases'
  const mkWin = (pathname) => ({ location: { pathname, search: '', hash: '' }, history: { pushState() {}, replaceState() {} }, addEventListener() {}, removeEventListener() {} });

  const landingApp = component('apps/hub/src/App.tsx', 'App', {}, {}, { '../extensions/hubExtensions': customExtensions, './extensions/hubExtensions': customExtensions }, { window: mkWin('/') });
  landingApp.store.token = null;
  assert.match(renderToStaticMarkup(landingApp.render()), /CustomLanding:false/);

  const loginApp = component('apps/hub/src/App.tsx', 'App', {}, {}, { '../extensions/hubExtensions': customExtensions, './extensions/hubExtensions': customExtensions }, { window: mkWin('/login') });
  loginApp.store.token = null;
  assert.match(renderToStaticMarkup(loginApp.render()), /CustomSSO:true/);

  const callbackApp = component('apps/hub/src/App.tsx', 'App', {}, {}, { '../extensions/hubExtensions': customExtensions, './extensions/hubExtensions': customExtensions }, { window: mkWin('/auth/callback') });
  callbackApp.store.token = null;
  assert.match(renderToStaticMarkup(callbackApp.render()), /SSOCallbackView/);

  const releasesApp = component('apps/hub/src/App.tsx', 'App', {}, {}, { '../extensions/hubExtensions': customExtensions, './extensions/hubExtensions': customExtensions }, { window: mkWin('/releases') });
  releasesApp.store.user = { id: 'sa-1', name: 'Root', email: 'r@example.com', role: 'superadmin' };
  assert.match(renderToStaticMarkup(releasesApp.render()), /ReleasesPanel/);
  releasesApp.store.user = { id: 'adm-1', name: 'Admin', email: 'a@example.com', role: 'admin' };
  const unauthorizedReleasesHtml = renderToStaticMarkup(releasesApp.render());
  assert.match(unauthorizedReleasesHtml, /TeamsView/);
  assert.doesNotMatch(unauthorizedReleasesHtml, /ReleasesPanel/);

  // 3. Sidebar renders authorized extraTabs only
  const sidebar = component('apps/hub/src/components/Sidebar.tsx', 'Sidebar', {}, {}, { '../extensions/hubExtensions': customExtensions, './extensions/hubExtensions': customExtensions });
  sidebar.store.user = { id: 'adm-1', name: 'Admin', email: 'a@example.com', role: 'admin' };
  assert.doesNotMatch(renderToStaticMarkup(sidebar.render({})), />Releases</);
  sidebar.store.user = { id: 'sa-1', name: 'Root', email: 'r@example.com', role: 'superadmin' };
  assert.match(renderToStaticMarkup(sidebar.render({})), />Releases</);
});

test('Hub locks backend URL in api, store, LoginView, and Navbar when VITE_ALLOW_CUSTOM_URL is false', () => {
  const env = { VITE_API_URL: 'https://locked.example.com', VITE_ALLOW_CUSTOM_URL: 'false' };
  const stalePersisted = JSON.stringify({
    state: { apiUrl: 'https://other.example.com', token: 'old-tok', refreshToken: 'old-ref', user },
    version: 0,
  });
  const { api, store } = session(() => assert.fail('unexpected fetch'), env, stalePersisted);
  assert.equal(api.ALLOW_CUSTOM_API_URL, false);
  assert.equal(api.DEFAULT_API_URL, 'https://locked.example.com');
  assert.equal(api.validateHubApiUrl('https://evil.example.com'), 'https://locked.example.com');
  assert.equal(store.getState().apiUrl, 'https://locked.example.com');
  assert.equal(store.getState().token, null);

  login(store);
  store.getState().setApiUrl('https://evil.example.com');
  assert.equal(store.getState().apiUrl, 'https://locked.example.com');
  assert.equal(store.getState().token, 'old-access');

  const lockedApi = { ALLOW_CUSTOM_API_URL: false, DEFAULT_API_URL: 'https://locked.example.com' };
  const loginView = component('apps/hub/src/pages/LoginView.tsx', 'LoginView', {}, lockedApi);
  const loginHtml = renderToStaticMarkup(loginView.render());
  assert.match(loginHtml, /https:\/\/locked\.example\.com/);
  assert.doesNotMatch(loginHtml, /Hide Server Configuration/);
  assert.doesNotMatch(loginHtml, /Server Endpoint/);

  const navbar = component('apps/hub/src/components/Navbar.tsx', 'Navbar', {}, lockedApi);
  const navbarHtml = renderToStaticMarkup(navbar.render({}));
  assert.match(navbarHtml, /https:\/\/locked\.example\.com/);
  assert.doesNotMatch(navbarHtml, /Configure Server Endpoint/);
});

test('Hub sends and persists session_policy and enforces offline lease logout', async () => {
  const requests = [];
  const { api, store } = session(async (url, options) => {
    requests.push({ url, options });
    return json({
      revision: 2,
      flags: { 'collection.move': true, 'collection.delete': true, 'collection.export': true },
      session_policy: {
        offline_grace_minutes: 30,
        offline_hard_wipe_hours: 12,
        require_online_on_startup: true,
        source: 'database',
      },
      updated_at: '2026-12-09T00:00:00Z',
    });
  });

  login(store);
  assert.ok(store.getState().lastOnlineVerifiedAt > 0);
  assert.equal(store.getState().verifiedThisBoot, true);

  const updated = await api.apiUpdateFeaturePolicy(
    store.getState().apiUrl,
    store.getState().token,
    1,
    { 'collection.move': true, 'collection.delete': true, 'collection.export': true },
    store.getState().refreshToken,
    { offline_grace_minutes: 30, offline_hard_wipe_hours: 12, require_online_on_startup: true },
  );
  assert.equal(updated.session_policy.source, 'database');
  const sentBody = JSON.parse(requests[0].options.body);
  assert.deepEqual(sentBody.session_policy, {
    offline_grace_minutes: 30,
    offline_hard_wipe_hours: 12,
    require_online_on_startup: true,
  });

  store.getState().setFeaturePolicy(updated);
  assert.equal(store.getState().sessionPolicyStatus, 'loaded');
  assert.equal(store.getState().lastKnownSessionPolicy.offline_grace_minutes, 30);

  // FeaturePolicyView renders Offline Session Security controls and source badge
  const fpView = component('apps/hub/src/pages/FeaturePolicyView.tsx', 'FeaturePolicyView', {
    featurePolicy: updated,
    featureFlags: updated.flags,
    sessionPolicy: updated.session_policy,
  });
  const html = renderToStaticMarkup(fpView.render());
  assert.match(html, /Offline Session Security/);
  assert.match(html, /Database Override/);
  assert.match(html, /Offline Grace Period/);
  assert.match(html, /Offline Hard Wipe After/);
  assert.match(html, /Require Online on Startup/);
  assert.doesNotMatch(html, /exceeds the server refresh token lifetime/);

  // FeaturePolicyView shows non-blocking amber warning (Save stays enabled) when hard wipe > refresh TTL
  const warnPolicy = {
    ...updated,
    session_policy: {
      offline_grace_minutes: 60,
      offline_hard_wipe_hours: 168,
      require_online_on_startup: false,
      refresh_expiration_days: 3,
      source: 'database',
    },
  };
  const warnView = component('apps/hub/src/pages/FeaturePolicyView.tsx', 'FeaturePolicyView', {
    featurePolicy: warnPolicy,
    featureFlags: warnPolicy.flags,
    sessionPolicy: warnPolicy.session_policy,
  });
  const warnTree = warnView.render();
  const warnHtml = renderToStaticMarkup(warnTree);
  assert.match(warnHtml, /Warning: Offline hard wipe \(168h\) exceeds the server refresh token lifetime \(3d \/ 72h\)/);
  assert.match(warnHtml, /Server refresh token lifetime: 3d \(72h\)\./);
  assert.doesNotMatch(warnHtml, /disabled=""[^>]*>.*Save controls/);
});

test('Hub fetchWithAuth skips /auth/refresh and logs out with SESSION_EXPIRED_MESSAGE when refresh JWT is expired', async () => {
  const b64u = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const makeJwt = (expSec) => `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ user_id: 'user', exp: expSec })}.sig`;
  const nowSec = Math.floor(Date.now() / 1000);
  const requests = [];
  const { api, store } = session(async (url) => {
    requests.push(url);
    return json({}, 401);
  });
  const { SESSION_EXPIRED_MESSAGE } = load('packages/common/src/lib/cloudApi.ts');

  const expiredRefresh = makeJwt(nowSec - 10);
  store.getState().setAuth(user, makeJwt(nowSec - 60), expiredRefresh, '2020-01-01T00:00:00Z');
  const proactiveRes = await request(api, store);
  assert.equal(proactiveRes.status, 401);
  assert.equal(requests.length, 0);
  assert.equal(store.getState().token, null);
  assert.equal(store.getState().authNotice, SESSION_EXPIRED_MESSAGE);

  store.getState().setAuth(user, makeJwt(nowSec + 3600), expiredRefresh, '2030-01-01T00:00:00Z');
  const reactiveRes = await request(api, store);
  assert.equal(reactiveRes.status, 401);
  assert.deepEqual(requests, ['http://localhost:8080/api/v1/teams']);
  assert.equal(store.getState().token, null);
  assert.equal(store.getState().authNotice, SESSION_EXPIRED_MESSAGE);
});

test('Sidebar and App expose Trash navigation for superadmin and auditor (trash:read) with read-only Auditor view', () => {
  const sidebar = component('apps/hub/src/components/Sidebar.tsx', 'Sidebar', {});
  for (const role of ['admin', 'access_manager', 'user']) {
    sidebar.store.user = { id: `${role}-1`, name: role, email: `${role}@example.com`, role };
    assert.doesNotMatch(renderToStaticMarkup(sidebar.render({})), />Trash</);
  }
  sidebar.store.user = { id: 'aud-1', name: 'Auditor', email: 'auditor@example.com', role: 'auditor' };
  assert.match(renderToStaticMarkup(sidebar.render({})), />Trash</);
  sidebar.store.user = { id: 'sa-1', name: 'Root', email: 'root@example.com', role: 'superadmin' };
  assert.match(renderToStaticMarkup(sidebar.render({})), />Trash</);

  const app = component('apps/hub/src/App.tsx', 'App');
  app.store.activeTab = 'trash';
  app.store.user = { id: 'uam-1', name: 'UAM', email: 'uam@example.com', role: 'access_manager' };
  const deniedHtml = renderToStaticMarkup(app.render());
  assert.match(deniedHtml, /TeamsView/);
  assert.doesNotMatch(deniedHtml, /TrashView/);

  app.store.user = { id: 'aud-1', name: 'Auditor', email: 'auditor@example.com', role: 'auditor' };
  assert.match(renderToStaticMarkup(app.render()), /TrashView/);

  const { store } = session(() => assert.fail('unexpected fetch'));
  store.getState().setAuth({ id: 'adm-1', name: 'Admin', email: 'admin@example.com', role: 'admin' }, 'tok', 'ref', '2030-01-01T00:00:00Z');
  store.getState().setActiveTab('trash');
  assert.equal(store.getState().activeTab, 'teams');
  store.getState().setAuth({ id: 'aud-1', name: 'Auditor', email: 'auditor@example.com', role: 'auditor' }, 'tok', 'ref', '2030-01-01T00:00:00Z');
  store.getState().setActiveTab('trash');
  assert.equal(store.getState().activeTab, 'trash');
});

test('FeaturePolicyView blocks saving retention soft_delete_days below effective offline safety floor', () => {
  const basePolicy = {
    flags: { 'collection.move': true, 'collection.delete': true, 'collection.export': true },
    session_policy: {
      offline_grace_minutes: 60,
      offline_hard_wipe_hours: 72,
      require_online_on_startup: false,
      refresh_expiration_days: 7,
      source: 'database',
    },
    retention_policy: {
      soft_delete_days: 2,
      receipt_days: 30,
      audit_log_days: 365,
      source: 'database',
    },
    revision: 2,
    updated_at: '2026-12-25T00:00:00Z',
  };
  const blockedView = component('apps/hub/src/pages/FeaturePolicyView.tsx', 'FeaturePolicyView', {
    featurePolicy: basePolicy,
    featureFlags: basePolicy.flags,
    sessionPolicy: basePolicy.session_policy,
    retentionPolicy: basePolicy.retention_policy,
  });
  const blockedHtml = renderToStaticMarkup(blockedView.render());
  assert.match(blockedHtml, /Data Retention Policy/);
  assert.match(blockedHtml, /must be at least 72h \(3d\)/);
  assert.match(blockedHtml, /disabled=""[^>]*>.*Save controls/);

  // Fallback to refresh_expiration_days when offline_hard_wipe_hours === 0
  const fallbackPolicy = {
    ...basePolicy,
    session_policy: { ...basePolicy.session_policy, offline_hard_wipe_hours: 0, refresh_expiration_days: 7 },
    retention_policy: { ...basePolicy.retention_policy, soft_delete_days: 5 },
  };
  const fallbackView = component('apps/hub/src/pages/FeaturePolicyView.tsx', 'FeaturePolicyView', {
    featurePolicy: fallbackPolicy,
    featureFlags: fallbackPolicy.flags,
    sessionPolicy: fallbackPolicy.session_policy,
    retentionPolicy: fallbackPolicy.retention_policy,
  });
  const fallbackHtml = renderToStaticMarkup(fallbackView.render());
  assert.match(fallbackHtml, /must be at least 168h \(7d\)/);
});

test('TrashSummaryBanner renders dynamic floor label and hides cleanup buttons for Auditor', () => {
  const summary = {
    totals: { teams: 1, projects: 2, workspaces: 1, collections: 3, collection_items: 5, environments: 1 },
    eligible_by_policy: { teams: 1, projects: 0, workspaces: 0, collections: 1, collection_items: 0, environments: 0 },
    eligible_by_floor: { teams: 1, projects: 1, workspaces: 1, collections: 2, collection_items: 2, environments: 1 },
    total_items: 13,
    total_eligible_policy: 2,
    total_eligible_floor: 8,
    total_protected: 5,
    retention_policy: { soft_delete_days: 90, receipt_days: 30, audit_log_days: 365, source: 'database' },
    effective_floor_hours: 168,
    policy_cutoff_at: '2026-09-26T00:00:00Z',
    floor_cutoff_at: '2026-12-18T00:00:00Z',
  };
  const banner = component('apps/hub/src/components/trash/TrashSummaryBanner.tsx', 'TrashSummaryBanner', {});
  const saHtml = renderToStaticMarkup(banner.render({
    summary,
    isLoading: false,
    canManageCleanup: true,
    canConfigurePolicy: true,
    onRefresh: () => {},
    onConfigurePolicy: () => {},
    onOpenCleanup: () => {},
  }));
  assert.match(saHtml, /Clean by Policy/);
  assert.match(saHtml, /Clean All \(&gt; 7d\)/);
  assert.match(saHtml, /5 protected by offline window/);

  const audHtml = renderToStaticMarkup(banner.render({
    summary,
    isLoading: false,
    canManageCleanup: false,
    canConfigurePolicy: true,
    onRefresh: () => {},
    onConfigurePolicy: () => {},
    onOpenCleanup: () => {},
  }));
  assert.match(audHtml, /Read-Only/);
  assert.doesNotMatch(audHtml, /Clean by Policy/);
  assert.doesNotMatch(audHtml, /Clean All/);
});

test('TeamsView and ProjectsView render Access Management Only badge and block peer access_manager member actions when unassigned', () => {
  const uamUser = { id: 'uam-self', name: 'UAM', email: 'uam@example.com', role: 'access_manager' };
  const teamView = component('apps/hub/src/pages/TeamsView.tsx', 'TeamsView', {
    teams: [{ id: 't', name: 'Core Team', user_role: null }],
    selectedTeamId: 't',
    members: [
      { user_id: 'uam-peer', role: 'member', user: { id: 'uam-peer', name: 'Peer UAM', email: 'peer-uam@example.com', role: 'access_manager' } },
      { user_id: 'u-regular', role: 'member', user: { id: 'u-regular', name: 'Regular User', email: 'reg@example.com', role: 'user' } },
    ],
  });
  teamView.store.user = uamUser;
  const teamHtml = renderToStaticMarkup(teamView.render());
  assert.match(teamHtml, /Access Management Only/);
  assert.match(teamHtml, /Access Managers cannot modify self or peer Access Manager memberships without explicit Team Admin access/);
  assert.match(teamHtml, /Access Managers cannot remove peer Access Managers without explicit Team Admin access/);

  const projectView = projects({
    teams: [{ id: 't', name: 'Core Team', user_role: null }],
    projects: [{ id: 'p', team_id: 't', name: 'Core Project', user_role: null, permissions: [] }],
    selectedTeamId: 't',
    selectedProjectId: 'p',
    projectSubTab: 'members',
    projectMembers: [
      { user_id: 'uam-peer', role: 'reader', user: { id: 'uam-peer', name: 'Peer UAM', email: 'peer-uam@example.com', role: 'access_manager' } },
      { user_id: 'u-regular', role: 'reader', user: { id: 'u-regular', name: 'Regular User', email: 'reg@example.com', role: 'user' } },
    ],
  });
  projectView.store.user = uamUser;
  const projectHtml = renderToStaticMarkup(projectView.render());
  assert.match(projectHtml, /Access Managers cannot modify self or peer Access Manager memberships without explicit Project Admin access/);
  assert.match(projectHtml, /Access Managers cannot unassign peer Access Managers without explicit Project Admin access/);
});

test('Hub extra tabs fail closed when requiredServerCapability is missing or false', () => {
  const { resolveAuthorizedTab } = load('apps/hub/src/lib/permissions.ts');
  const user = { id: 'u-1', name: 'Admin', email: 'admin@example.com', role: 'superadmin' };
  const extraTabs = [
    { id: 'share', path: '/share', label: 'Share Links', icon: () => null, requiredServerCapability: 'share', Component: () => null },
  ];

  assert.equal(resolveAuthorizedTab('share', user, extraTabs), 'teams');
  assert.equal(resolveAuthorizedTab('share', user, extraTabs, { saved_examples: true }), 'teams');
  assert.equal(resolveAuthorizedTab('share', user, extraTabs, { share: false }), 'teams');
  assert.equal(resolveAuthorizedTab('share', user, extraTabs, { share: true }), 'share');

  const customExtensions = {
    hubExtensions: { LandingView: null, LoginView: null, extraTabs, extraRoutes: [] },
  };
  const sidebar = component(
    'apps/hub/src/components/Sidebar.tsx',
    'Sidebar',
    {},
    {},
    { '../extensions/hubExtensions': customExtensions, './extensions/hubExtensions': customExtensions },
  );
  sidebar.store.user = user;
  sidebar.store.featurePolicy = {
    revision: 1,
    flags: { 'collection.move': true, 'collection.delete': true, 'collection.export': true },
    capabilities: { saved_examples: true },
    updated_at: '',
  };
  assert.doesNotMatch(renderToStaticMarkup(sidebar.render({})), /Share Links/);

  sidebar.store.featurePolicy = {
    revision: 1,
    flags: { 'collection.move': true, 'collection.delete': true, 'collection.export': true },
    capabilities: { saved_examples: true, share: true },
    updated_at: '',
  };
  assert.match(renderToStaticMarkup(sidebar.render({})), /Share Links/);
});

test('Landing downloader keeps detected OS active when unavailable instead of falling back to Windows', () => {
  const releasesMod = load('apps/hub/src/lib/releases.ts');
  const { resolveInitialTabOS, groupAssetsByOS } = releasesMod;

  assert.equal(resolveInitialTabOS('linux', ['windows']), 'linux');
  assert.equal(resolveInitialTabOS('macos', ['windows', 'android']), 'macos');
  assert.equal(resolveInitialTabOS('android', []), 'android');
  assert.equal(resolveInitialTabOS('windows', ['windows']), 'windows');
  assert.equal(resolveInitialTabOS('unknown', ['macos', 'linux']), 'macos');
  assert.equal(resolveInitialTabOS('unknown', []), 'windows');

  const release = {
    version: '1.28.0',
    notes: '### Added\n- Initial self-hosted release',
    pub_date: '2026-12-28T04:00:00Z',
    assets: [
      {
        os_family: 'windows',
        platform: 'windows-x86_64',
        installer_type: 'nsis',
        arch_label: 'x64',
        file_name: 'AirREST_1.28.0_x64-setup.exe',
        download_url: 'https://example.com/AirREST_1.28.0_x64-setup.exe',
        size_bytes: 12345678,
        sha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      },
    ],
  };
  const groupedAssets = groupAssetsByOS(release.assets);
  const availableOS = releasesMod.OS_ORDER.filter((os) => groupedAssets[os].length > 0);
  const card = component(
    'apps/hub/src/components/landing/LandingDownloaderCard.tsx',
    'LandingDownloaderCard',
    {},
    {},
    { '../../lib/releases': releasesMod },
  );

  // Detected Linux with only Windows asset -> explicit unavailable notice, never "Download for Windows"
  const linuxHtml = renderToStaticMarkup(
    card.render({
      release,
      groupedAssets,
      availableOS,
      detectedOS: 'linux',
      selectedTabOS: 'linux',
      isLoading: false,
      errorMsg: null,
      copiedSha: null,
      onSelectTab: () => {},
      onRetry: () => {},
      onCopySha: () => {},
    }),
  );
  assert.match(linuxHtml, /role="tablist"/);
  assert.match(linuxHtml, /id="landing-os-tab-linux"[^>]*aria-selected="true"/);
  assert.match(linuxHtml, /Not available for Linux in v1\.28\.0/);
  assert.match(linuxHtml, /Available downloads:/);
  assert.doesNotMatch(linuxHtml, /Download for Windows/);
  assert.doesNotMatch(linuxHtml, /Download Installer \(\.exe\)/);

  // Switching to Windows tab shows the installer and hint
  const winHtml = renderToStaticMarkup(
    card.render({
      release,
      groupedAssets,
      availableOS,
      detectedOS: 'linux',
      selectedTabOS: 'windows',
      isLoading: false,
      errorMsg: null,
      copiedSha: null,
      onSelectTab: () => {},
      onRetry: () => {},
      onCopySha: () => {},
    }),
  );
  assert.match(winHtml, /Download for Windows/);
  assert.match(winHtml, /Download Installer \(\.exe\)/);
  assert.match(winHtml, /AirREST_1\.28\.0_x64-setup\.exe/);

  // Features section renders rich app overview using plain language without internal jargon
  const features = component('apps/hub/src/components/landing/LandingFeaturesSection.tsx', 'LandingFeaturesSection');
  const featuresHtml = renderToStaticMarkup(features.render({}));
  assert.match(featuresHtml, /Request Builder &amp; Multi-Tab Studio/);
  assert.match(featuresHtml, /Functional, Load &amp; Stress Runner/);
  assert.match(featuresHtml, /Desktop only/);
  assert.match(featuresHtml, /Native app only/);
  assert.match(featuresHtml, /iOS App/);
  assert.match(featuresHtml, /Self-build only/);
  assert.match(featuresHtml, /Browser runtimes/);
  assert.doesNotMatch(
    featuresHtml,
    /Hybrid Engine|Native Rust Engine|JS Worker Pool|fast-path|bounded JS sandbox|rustls-tls|IndexedDB|fetch\(\)/i,
  );
});

test('ReleasesView confirms Shown/Hidden download visibility toggle before calling API', async () => {
  const releasesMod = load('apps/hub/src/lib/releases.ts');
  const calls = [];
  const sampleAsset = {
    id: 'asset-1',
    release_id: 'rel-1',
    os_family: 'macos',
    platform: 'darwin-aarch64',
    installer_type: 'app',
    arch_label: 'Apple Silicon',
    file_name: 'AirREST_aarch64.app.tar.gz',
    storage_path: 'releases/v1.28.0/AirREST_aarch64.app.tar.gz',
    download_url: 'https://example.com/AirREST_aarch64.app.tar.gz',
    size_bytes: 12345678,
    sha256: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    is_updater_artifact: true,
    is_download_visible: true,
    download_count: 5,
    verification_status: 'verified',
    created_at: '2026-12-28T04:00:00Z',
  };
  const sampleRelease = {
    id: 'rel-1',
    version: '1.28.0',
    notes: '',
    pub_date: '2026-12-28T04:00:00Z',
    is_active: true,
    published_by: 'ci',
    total_download_count: 5,
    created_at: '2026-12-28T04:00:00Z',
    updated_at: '2026-12-28T04:00:00Z',
    assets: [sampleAsset],
  };

  const view = component(
    'apps/hub/src/pages/ReleasesView.tsx',
    'ReleasesView',
    { releases: [sampleRelease], expandedId: 'rel-1' },
    {},
    {
      '../lib/releases': releasesMod,
      '../components/ConfirmModal': {
        ConfirmModal: ({ isOpen, title, message, confirmText, onConfirm, onClose }) =>
          isOpen
            ? React.createElement(
                'div',
                { 'data-testid': 'confirm-modal' },
                React.createElement('h3', null, title),
                React.createElement('div', null, message),
                React.createElement('button', { type: 'button', onClick: onClose }, 'Cancel'),
                React.createElement('button', { type: 'button', onClick: onConfirm }, confirmText),
              )
            : null,
      },
      '../lib/releasesApi': {
        apiListAdminReleases: async () => [sampleRelease],
        apiActivateRelease: async () => sampleRelease,
        apiVerifyRelease: async () => sampleRelease,
        apiUpdateReleaseNotes: async () => sampleRelease,
        apiUpdateReleaseAssetVisibility: async (_url, _token, releaseId, assetId, visible) => {
          calls.push({ releaseId, assetId, visible });
          return {
            ...sampleRelease,
            assets: [{ ...sampleAsset, is_download_visible: visible }],
          };
        },
        apiDeleteRelease: async () => {},
      },
    },
  );

  const tree = view.render({});
  const html = renderToStaticMarkup(tree);
  assert.match(html, /Download Page/);
  assert.match(html, /Shown/);
  assert.match(html, /aria-pressed="true"/);

  // Clicking the row toggle must open the confirmation modal without mutating immediately
  const toggleBtn = findElements(
    tree,
    (el) => el.type === 'button' && el.props?.['aria-pressed'] === true,
  )[0];
  assert.ok(toggleBtn, 'expected Shown visibility toggle button');
  toggleBtn.props.onClick();
  assert.equal(calls.length, 0);

  const confirmTree = view.render({});
  const confirmHtml = renderToStaticMarkup(confirmTree);
  assert.match(confirmHtml, /Hide AirREST_aarch64\.app\.tar\.gz\?/);
  assert.match(confirmHtml, /latest\.json/);

  // Confirming inside the modal invokes the API and updates the row state
  const confirmModalEl = findElements(
    confirmTree,
    (el) => el.props?.title === 'Hide AirREST_aarch64.app.tar.gz?',
  )[0];
  assert.ok(confirmModalEl, 'expected visibility ConfirmModal element');
  confirmModalEl.props.onConfirm();
  await tick();

  assert.equal(calls.length, 1);
  assert.deepEqual(calls, [{ releaseId: 'rel-1', assetId: 'asset-1', visible: false }]);
  const updatedHtml = renderToStaticMarkup(view.render({}));
  assert.match(updatedHtml, /Hidden/);
  assert.match(updatedHtml, /aria-pressed="false"/);
});

test('getInstallHintKeys adapts install hints strictly to visible artifacts per OS', () => {
  const { getInstallHintKeys } = load('apps/hub/src/lib/releases.ts');
  const hintKeys = (os, list) => Array.from(getInstallHintKeys(os, list));
  const asset = (os_family, platform, installer_type) => ({
    os_family,
    platform,
    installer_type,
    arch_label: '',
    file_name: `${platform}.${installer_type}`,
    download_url: 'https://example.com/file',
    size_bytes: 100,
    sha256: 'a'.repeat(64),
  });

  // Windows
  assert.deepEqual(hintKeys('windows', [asset('windows', 'windows-x86_64', 'nsis')]), [
    'hub.landing.installHint.windowsExeOnly',
  ]);
  assert.deepEqual(hintKeys('windows', [asset('windows', 'windows-x86_64', 'msi')]), [
    'hub.landing.installHint.windowsMsiOnly',
  ]);
  assert.deepEqual(
    hintKeys('windows', [
      asset('windows', 'windows-x86_64', 'nsis'),
      asset('windows', 'windows-x86_64', 'msi'),
    ]),
    ['hub.landing.installHint.windows'],
  );

  // macOS
  assert.deepEqual(
    hintKeys('macos', [
      asset('macos', 'darwin-aarch64', 'dmg'),
      asset('macos', 'darwin-x86_64', 'dmg'),
    ]),
    ['hub.landing.installHint.macos'],
  );
  assert.deepEqual(hintKeys('macos', [asset('macos', 'darwin-aarch64', 'dmg')]), [
    'hub.landing.installHint.macos',
  ]);
  assert.deepEqual(hintKeys('macos', [asset('macos', 'darwin-x86_64', 'dmg')]), [
    'hub.landing.installHint.macos',
  ]);
  assert.deepEqual(hintKeys('macos', [asset('macos', 'darwin-aarch64', 'app')]), [
    'hub.landing.installHint.macosAppOnly',
  ]);
  assert.deepEqual(
    hintKeys('macos', [
      asset('macos', 'darwin-aarch64', 'dmg'),
      asset('macos', 'darwin-aarch64', 'app'),
    ]),
    ['hub.landing.installHint.macos', 'hub.landing.installHint.macosApp'],
  );

  // Linux
  assert.deepEqual(hintKeys('linux', [asset('linux', 'linux-x86_64', 'appimage')]), [
    'hub.landing.installHint.linuxAppImage',
  ]);
  assert.deepEqual(hintKeys('linux', [asset('linux', 'linux-x86_64', 'deb')]), [
    'hub.landing.installHint.linuxDebOnly',
  ]);
  assert.deepEqual(hintKeys('linux', [asset('linux', 'linux-x86_64', 'rpm')]), [
    'hub.landing.installHint.linuxRpmOnly',
  ]);
  assert.deepEqual(
    hintKeys('linux', [
      asset('linux', 'linux-x86_64', 'appimage'),
      asset('linux', 'linux-x86_64', 'deb'),
    ]),
    ['hub.landing.installHint.linuxAppImage', 'hub.landing.installHint.linuxDeb'],
  );
  assert.deepEqual(
    hintKeys('linux', [
      asset('linux', 'linux-x86_64', 'appimage'),
      asset('linux', 'linux-x86_64', 'rpm'),
    ]),
    ['hub.landing.installHint.linuxAppImage', 'hub.landing.installHint.linuxRpm'],
  );
  assert.deepEqual(
    hintKeys('linux', [
      asset('linux', 'linux-x86_64', 'deb'),
      asset('linux', 'linux-x86_64', 'rpm'),
    ]),
    ['hub.landing.installHint.linuxDebRpmOnly'],
  );
  assert.deepEqual(
    hintKeys('linux', [
      asset('linux', 'linux-x86_64', 'appimage'),
      asset('linux', 'linux-x86_64', 'deb'),
      asset('linux', 'linux-x86_64', 'rpm'),
    ]),
    ['hub.landing.installHint.linuxAppImage', 'hub.landing.installHint.linuxDebRpm'],
  );

  // Android
  assert.deepEqual(hintKeys('android', [asset('android', 'android-arm64', 'apk')]), [
    'hub.landing.installHint.android',
  ]);
});

test('Docs catalog exposes unique plain-language entries with descriptions and how-to steps', () => {
  const docsTypes = load('apps/hub/src/types/docs.ts');
  const coreDocs = load('apps/hub/src/data/appDocsCore.ts');
  const organizingDocs = load('apps/hub/src/data/appDocsOrganizing.ts');
  const autoDocs = load('apps/hub/src/data/appDocsAutomation.ts');
  const hubDocs = load('apps/hub/src/data/appDocsHub.ts');
  const appDocs = load('apps/hub/src/data/appDocs.ts', {
    './appDocsCore': coreDocs,
    './appDocsOrganizing': organizingDocs,
    './appDocsAutomation': autoDocs,
    './appDocsHub': hubDocs,
    '../types/docs': docsTypes,
  });

  const sections = appDocs.defaultAirrestDocsProvider.getSections();
  assert.ok(sections.length >= 6);

  const items = docsTypes.flattenDocItems(sections);
  assert.ok(items.length >= 28);

  const ids = new Set(items.map((item) => item.id));
  for (const requiredId of [
    'overview',
    'workspaces-sync',
    'request-builder',
    'body-payload',
    'curl-import',
    'overview-docs',
    'collections',
    'move-reorder',
    'duplicate-items',
    'delete-recovery',
    'history',
    'saved-examples',
    'import-export',
    'environments-variables',
    'authentication',
    'cookies-network',
    'scripting',
    'response-inspector',
    'functional-runner',
    'chained-runner',
    'performance-runner',
    'reports-sharing',
    'settings-updates',
    'keyboard-shortcuts',
    'roles-permissions',
    'hub-admin',
    'hub-feature-policy',
    'hub-trash-audit-releases',
  ]) {
    assert.ok(ids.has(requiredId), `missing expected doc topic: ${requiredId}`);
  }

  const rolesDoc = items.find((item) => item.id === 'roles-permissions');
  const rolesText = JSON.stringify(rolesDoc);
  for (const expectedRole of ['Maintainer', 'Contributor', 'Reader', 'Team Admin', 'Superadmin', 'Access Manager', 'Auditor']) {
    assert.ok(rolesText.includes(expectedRole), `roles-permissions doc missing ${expectedRole}`);
  }

  const networkDoc = items.find((item) => item.id === 'cookies-network');
  assert.match(networkDoc.platformNote, /Native app only/);
  assert.match(networkDoc.platformNote, /Desktop only/);

  const seenIds = new Set();
  for (const item of items) {
    assert.ok(item.id && !seenIds.has(item.id), `duplicate or empty doc id: ${item.id}`);
    seenIds.add(item.id);
    assert.ok(item.title.trim().length > 0);
    assert.ok(item.summary.trim().length > 0);
    assert.ok(item.description.length > 0);
    assert.ok(item.howToUse.length > 0);

    const detailStrings = [];
    for (const group of item.details ?? []) {
      assert.ok(group.title.trim().length > 0);
      assert.ok(group.items.length > 0);
      detailStrings.push(group.title);
      for (const row of group.items) {
        assert.ok(row.label.trim().length > 0);
        assert.ok(row.detail.trim().length > 0);
        detailStrings.push(row.label, row.detail);
      }
    }

    const combined = [
      item.title,
      item.platformNote ?? '',
      item.summary,
      ...item.description,
      ...detailStrings,
      ...item.howToUse,
      ...(item.tips ?? []),
    ].join(' ');
    assert.doesNotMatch(
      combined,
      /Hybrid Engine|Native Rust Engine|JS Worker Pool|fast-path|bounded JS sandbox|rustls-tls|IndexedDB|fetch\(\)/i,
      `doc item ${item.id} leaked internal jargon`,
    );
    assert.doesNotMatch(
      combined,
      /(?:^|[\s(`])\/(?:Users|home)\/|file:\/\//,
      `doc item ${item.id} leaked absolute machine path`,
    );
  }

  const fallbackSelection = docsTypes.resolveDocSelection(sections, 'non-existent-topic');
  assert.equal(fallbackSelection.activeItem.id, items[0].id);
  assert.equal(fallbackSelection.previousItem, null);
  assert.equal(fallbackSelection.nextItem.id, items[1].id);
});

test('DocsView renders sidebar, feature explanation, how-to steps, and supports custom provider overrides', () => {
  const docsTypes = load('apps/hub/src/types/docs.ts');
  const coreDocs = load('apps/hub/src/data/appDocsCore.ts');
  const organizingDocs = load('apps/hub/src/data/appDocsOrganizing.ts');
  const autoDocs = load('apps/hub/src/data/appDocsAutomation.ts');
  const hubDocs = load('apps/hub/src/data/appDocsHub.ts');
  const appDocs = load('apps/hub/src/data/appDocs.ts', {
    './appDocsCore': coreDocs,
    './appDocsOrganizing': organizingDocs,
    './appDocsAutomation': autoDocs,
    './appDocsHub': hubDocs,
    '../types/docs': docsTypes,
  });
  const sidebarMod = load('apps/hub/src/components/documentation/DocsSidebar.tsx', {
    '../../types/docs': docsTypes,
    react: React,
  });
  const articleMod = load('apps/hub/src/components/documentation/DocsArticle.tsx', {
    '../../types/docs': docsTypes,
    react: React,
  });

  const docsView = component(
    'apps/hub/src/pages/DocsView.tsx',
    'DocsView',
    {},
    {},
    {
      '../components/documentation/DocsSidebar': sidebarMod,
      '../components/documentation/DocsArticle': articleMod,
      '../data/appDocs': appDocs,
      '../types/docs': docsTypes,
    },
  );
  docsView.store.token = null;

  const defaultHtml = renderToStaticMarkup(docsView.render({
    onNavigate() {},
    initialDocId: 'request-builder',
  }));
  assert.match(defaultHtml, /Request Builder &amp; Tabs/);
  assert.match(defaultHtml, /aria-current="page"/);
  assert.match(defaultHtml, /How to use/);
  assert.match(defaultHtml, /<ol[^>]*>/);
  assert.match(defaultHtml, /Previous/);
  assert.match(defaultHtml, /Next/);
  assert.match(defaultHtml, /Sign in/);

  const importDocsView = component(
    'apps/hub/src/pages/DocsView.tsx',
    'DocsView',
    {},
    {},
    {
      '../components/documentation/DocsSidebar': sidebarMod,
      '../components/documentation/DocsArticle': articleMod,
      '../data/appDocs': appDocs,
      '../types/docs': docsTypes,
    },
  );
  const importExportHtml = renderToStaticMarkup(importDocsView.render({
    onNavigate() {},
    initialDocId: 'import-export',
  }));
  assert.match(importExportHtml, /Supported import file types &amp; formats/);
  assert.match(importExportHtml, /\.json, \.yaml, \.yml, \.http, and \.rest/);
  assert.match(importExportHtml, /Supported export formats by target/);
  assert.match(importExportHtml, /\.airrest-report\.json/);

  const customProvider = {
    getSections: () => [
      {
        id: 'custom',
        title: 'Custom Group',
        items: [
          {
            id: 'custom-topic',
            title: 'Custom Feature',
            summary: 'Custom summary text.',
            description: ['Custom explanation paragraph.'],
            howToUse: ['Open the custom feature.', 'Click run.'],
          },
        ],
      },
    ],
  };

  docsView.store.token = 'tok';
  const customHtml = renderToStaticMarkup(docsView.render({
    onNavigate() {},
    provider: customProvider,
  }));
  assert.match(customHtml, /Custom Group/);
  assert.match(customHtml, /Custom Feature/);
  assert.match(customHtml, /Custom explanation paragraph\./);
  assert.match(customHtml, /Open the custom feature\./);
  assert.match(customHtml, /Open Hub/);
});

test('LandingView shows Docs navigation when onNavigateDocs is provided and default extensions register /docs', () => {
  const defaultExtensions = load('apps/hub/src/extensions/hubExtensions.ts');
  assert.ok(
    defaultExtensions.hubExtensions.extraRoutes.some((route) => route.path === '/docs'),
    'expected /docs to be registered in default hubExtensions.extraRoutes',
  );

  const releasesMod = load('apps/hub/src/lib/releases.ts');
  const releasesApiMod = { apiGetLatestRelease: async () => null };
  const downloaderMod = { LandingDownloaderCard: () => null };
  const featuresMod = { LandingFeaturesSection: () => null };

  const landing = component(
    'apps/hub/src/pages/LandingView.tsx',
    'LandingView',
    {},
    {},
    {
      '../lib/releases': releasesMod,
      '../lib/releasesApi': releasesApiMod,
      '../components/landing/LandingDownloaderCard': downloaderMod,
      '../components/landing/LandingFeaturesSection': featuresMod,
    },
  );

  const htmlWithDocs = renderToStaticMarkup(landing.render({
    isAuthenticated: false,
    onNavigateLogin() {},
    onNavigateApp() {},
    onNavigateDocs() {},
  }));
  assert.match(htmlWithDocs, />Docs</);
  assert.match(htmlWithDocs, />Documentation</);

  const htmlWithoutDocs = renderToStaticMarkup(landing.render({
    isAuthenticated: false,
    onNavigateLogin() {},
    onNavigateApp() {},
  }));
  assert.doesNotMatch(htmlWithoutDocs, />Docs</);
  assert.doesNotMatch(htmlWithoutDocs, />Documentation</);

  const loginComp = component('apps/hub/src/pages/LoginView.tsx', 'LoginView');
  const loginWithDocs = renderToStaticMarkup(loginComp.render({ onNavigateDocs() {} }));
  assert.match(loginWithDocs, />Documentation</);
  const loginWithoutDocs = renderToStaticMarkup(loginComp.render({}));
  assert.doesNotMatch(loginWithoutDocs, />Documentation</);

  const navbarComp = component('apps/hub/src/components/Navbar.tsx', 'Navbar');
  const navWithDocs = renderToStaticMarkup(navbarComp.render({ onNavigateDocs() {} }));
  assert.match(navWithDocs, />Docs</);
  const navWithoutDocs = renderToStaticMarkup(navbarComp.render({}));
  assert.doesNotMatch(navWithoutDocs, />Docs</);
});
