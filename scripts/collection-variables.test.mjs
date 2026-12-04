import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

function loadTsModule(relPath, mocks = {}, moduleCache = new Map()) {
  const absPath = path.isAbsolute(relPath) ? relPath : path.resolve(rootDir, relPath);
  if (moduleCache.has(absPath)) return moduleCache.get(absPath);

  const source = fs.readFileSync(absPath, 'utf8').replaceAll('import.meta.env', '({})');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;

  const exports = {};
  const moduleObj = { exports };
  moduleCache.set(absPath, exports);

  const customRequire = (specifier) => {
    if (specifier in mocks) return mocks[specifier];
    const clean = specifier.split('/').at(-1);
    if (clean && clean in mocks) return mocks[clean];
    if (specifier.startsWith('.')) {
      const candidate = path.resolve(path.dirname(absPath), `${specifier}.ts`);
      if (fs.existsSync(candidate)) {
        return loadTsModule(candidate, mocks, moduleCache);
      }
      const indexCandidate = path.resolve(path.dirname(absPath), specifier, 'index.ts');
      if (fs.existsSync(indexCandidate)) {
        return loadTsModule(indexCandidate, mocks, moduleCache);
      }
    }
    if (specifier === 'zustand' || specifier === 'zustand/middleware' || specifier === 'react') {
      return require(specifier);
    }
    return {};
  };

  vm.runInNewContext(
    compiled,
    {
      exports,
      module: moduleObj,
      require: customRequire,
      console,
      crypto,
      Date,
      JSON,
      Math,
      performance,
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
      String,
      Number,
      Boolean,
      Error,
      RegExp,
      URL,
      URLSearchParams,
      TextEncoder,
      TextDecoder,
      setTimeout,
      clearTimeout,
    },
    { filename: absPath }
  );

  if (moduleObj.exports && moduleObj.exports !== exports) {
    moduleCache.set(absPath, moduleObj.exports);
    return moduleObj.exports;
  }
  return exports;
}

const toPlain = (v) => JSON.parse(JSON.stringify(v));

test('variables.ts helpers: precedence, dual values, sanitization, pull preservation, and mutations', () => {
  const varsMod = loadTsModule('packages/common/src/lib/variables.ts');

  assert.equal(
    varsMod.getEffectiveVariableValue({ value: 'init', initialValue: 'init', currentValue: 'curr' }),
    'curr'
  );
  assert.equal(
    varsMod.getEffectiveVariableValue({ value: 'init', initialValue: 'init', currentValue: '' }),
    'init'
  );

  const colMap = varsMod.buildVariableMap([
    { id: 'v1', key: 'baseUrl', value: 'https://col.example.com', initialValue: 'https://col.example.com', currentValue: '', enabled: true },
    { id: 'v2', key: 'disabledVar', value: 'x', initialValue: 'x', currentValue: 'x', enabled: false },
    { id: 'v3', key: 'colOnly', value: 'init', initialValue: 'init', currentValue: 'override-curr', enabled: true },
  ]);
  assert.deepEqual(toPlain(colMap), { baseUrl: 'https://col.example.com', colOnly: 'override-curr' });

  const resolved = varsMod.resolveEffectiveVariables({
    collectionVariables: { a: 'col', b: 'col', c: 'col', d: 'col' },
    environmentVariables: { b: 'env', c: 'env', d: 'env' },
    iterationData: { c: 'data', d: 'data' },
    localVariables: { d: 'local' },
  });
  assert.deepEqual(toPlain(resolved), { a: 'col', b: 'env', c: 'data', d: 'local' });

  const collections = [
    {
      id: 'col-1',
      name: 'Users API',
      items: [
        {
          id: 'fld-1',
          type: 'folder',
          name: 'Auth',
          items: [{ id: 'req-login', type: 'request', name: 'Login' }],
        },
      ],
    },
  ];
  assert.equal(varsMod.findCollectionContainingItem(collections, 'req-login')?.id, 'col-1');
  assert.equal(varsMod.findCollectionContainingItem(collections, 'fld-1')?.id, 'col-1');
  assert.equal(varsMod.findCollectionContainingItem(collections, 'missing'), null);

  const sanitized = varsMod.sanitizeVariablesForUpstreamList([
    { id: 'v1', key: 'apiKey', value: 'shared', initialValue: 'shared', currentValue: 'secret-local', enabled: true },
  ]);
  assert.deepEqual(toPlain(sanitized), [
    { id: 'v1', key: 'apiKey', value: 'shared', initialValue: 'shared', enabled: true },
  ]);
  assert.equal(Object.prototype.hasOwnProperty.call(sanitized[0], 'currentValue'), false);

  const merged = varsMod.mergeVariablesPreservingCurrentValues(
    [{ id: 'v1', key: 'apiKey', value: 'new-shared', initialValue: 'new-shared', currentValue: 'new-shared', enabled: true }],
    [{ id: 'v1', key: 'apiKey', value: 'old', initialValue: 'old', currentValue: 'my-local-session', enabled: true }]
  );
  assert.equal(merged[0].initialValue, 'new-shared');
  assert.equal(merged[0].currentValue, 'my-local-session');

  const diff = varsMod.diffVariableMapChanges({ a: '1', b: '2', c: '3' }, { a: '1', b: '22', d: '4' });
  assert.deepEqual(toPlain(diff), { updates: { b: '22', d: '4' }, unsetKeys: ['c'] });

  const mutated = varsMod.applyVariableUpdatesToCurrentValues(
    [
      { id: 'v1', key: 'b', value: 'init-b', initialValue: 'init-b', currentValue: '2', enabled: true },
      { id: 'v2', key: 'c', value: '3', initialValue: '3', currentValue: '3', enabled: true },
    ],
    diff.updates,
    diff.unsetKeys,
    () => 'gen-id'
  );
  assert.equal(mutated.variables.length, 2);
  assert.equal(mutated.variables[0].initialValue, 'init-b');
  assert.equal(mutated.variables[0].currentValue, '22');
  assert.equal(mutated.variables[1].key, 'd');
  assert.equal(mutated.variables[1].initialValue, '');
  assert.equal(mutated.variables[1].currentValue, '4');
});

test('postman.ts, requestDiff.ts, duplicate.ts, and autocomplete.ts integrate collection variables', () => {
  const postman = loadTsModule('packages/common/src/lib/postman.ts');
  const requestDiff = loadTsModule('packages/common/src/lib/requestDiff.ts');
  const duplicate = loadTsModule('packages/common/src/lib/duplicate.ts');
  const autocomplete = loadTsModule('packages/common/src/lib/autocomplete.ts');

  const imported = postman.importPostmanCollectionWithSummary(
    JSON.stringify({
      info: { name: 'Shop API', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
      variable: [
        { id: 'cv-1', key: 'baseUrl', value: 'https://shop.example.com', type: 'string' },
        { id: 'cv-2', key: 'oldFlag', value: 'legacy', disabled: true },
      ],
      item: [{ name: 'List Items', request: { method: 'GET', url: '{{baseUrl}}/items' } }],
    })
  );
  assert.equal(imported.collection.variables?.length, 2);
  assert.equal(imported.collection.variables[0].initialValue, 'https://shop.example.com');
  assert.equal(imported.collection.variables[0].currentValue, 'https://shop.example.com');
  assert.equal(imported.collection.variables[0].enabled, true);
  assert.equal(imported.collection.variables[1].enabled, false);

  // Mutate currentValue locally and confirm Postman export NEVER leaks currentValue
  imported.collection.variables[0].currentValue = 'http://localhost:9999/secret-local';
  const exportedJson = JSON.parse(postman.exportPostmanCollection(imported.collection));
  assert.equal(exportedJson.variable.length, 2);
  assert.equal(exportedJson.variable[0].value, 'https://shop.example.com');
  assert.equal(exportedJson.variable[1].disabled, true);

  // requestDiff & cloneCollectionWithNewIds
  const copy = requestDiff.cloneCollectionWithNewIds(imported.collection, 'Shop API (Copy)');
  assert.equal(copy.variables.length, 2);
  assert.notEqual(copy.variables[0].id, imported.collection.variables[0].id);

  const modifiedIncoming = {
    ...copy,
    variables: [
      { ...copy.variables[0], initialValue: 'https://staging.example.com', value: 'https://staging.example.com' },
      { id: 'cv-new', key: 'apiVersion', value: 'v2', initialValue: 'v2', currentValue: 'v2', enabled: true },
    ],
  };
  const colDiff = requestDiff.compareCollections(imported.collection, modifiedIncoming);
  assert.equal(colDiff.hasDifferences, true);
  assert.equal(colDiff.variableDiff.modified.length, 1);
  assert.equal(colDiff.variableDiff.added.length, 1);
  assert.equal(colDiff.variableDiff.removed.length, 1);

  // duplicate.ts strips currentValue upstream while preserving local copy
  const dupCol = duplicate.duplicateCollectionTree(
    imported.collection,
    {
      newName: 'Shop API (Dup)',
      targetMinRole: 'viewer',
      deps: { generateId: () => `dup-${Math.random().toString(36).slice(2, 8)}`, now: () => 1000 },
    }
  );
  assert.equal(dupCol.variables[0].currentValue, 'http://localhost:9999/secret-local');
  const upstreamDup = duplicate.formatImportDuplicateCollectionPayload(dupCol);
  assert.equal(upstreamDup.variables[0].initialValue, 'https://shop.example.com');
  assert.equal(Object.prototype.hasOwnProperty.call(upstreamDup.variables[0], 'currentValue'), false);

  // autocomplete.ts includes collectionVariables ranked after Active Environment and before Inactive Environment
  const suggestions = autocomplete.getVariableSuggestions(
    '',
    [
      {
        id: 'env-1',
        name: 'Active',
        variables: [{ id: 'e1', key: 'sharedVar', value: 'from-env', initialValue: 'from-env', currentValue: 'from-env', enabled: true }],
      },
      {
        id: 'env-2',
        name: 'Other',
        variables: [{ id: 'e2', key: 'inactiveOnly', value: 'from-inactive', enabled: true }],
      },
    ],
    'env-1',
    {
      collectionName: 'Shop API',
      collectionVariables: [
        { id: 'c1', key: 'sharedVar', initialValue: 'from-col', currentValue: 'from-col', enabled: true },
        { id: 'c2', key: 'colOnly', initialValue: 'c-val', currentValue: 'c-curr', enabled: true },
      ],
    }
  );
  const sharedSuggestion = suggestions.find((s) => s.varName === 'sharedVar');
  const colSuggestion = suggestions.find((s) => s.varName === 'colOnly');
  assert.equal(sharedSuggestion.scopeKind, 'environment');
  assert.equal(sharedSuggestion.resolvedValue, 'from-env');
  assert.equal(colSuggestion.scopeKind, 'collection');
  assert.equal(colSuggestion.resolvedValue, 'c-curr');
  assert.equal(colSuggestion.scope, 'Collection: Shop API');
  const envIdx = suggestions.findIndex((s) => s.varName === 'sharedVar');
  const colIdx = suggestions.findIndex((s) => s.varName === 'colOnly');
  const inactiveIdx = suggestions.findIndex((s) => s.varName === 'inactiveOnly');
  assert.ok(envIdx < colIdx && colIdx < inactiveIdx, 'Ranking should order Active Env < Collection < Inactive Env');
});

test('Store CRUD, RBAC, upstream sanitization, currentValue preservation, and sendRequest collectionVariables execution', async () => {
  const memoryStorage = new Map();
  const storage = {
    getItem: async (k) => memoryStorage.get(k) ?? null,
    setItem: async (k, v) => { memoryStorage.set(k, v); },
    removeItem: async (k) => { memoryStorage.delete(k); },
  };

  const upstreamUpdates = [];
  const fetchedRequests = [];

  const cloudClientMod = loadTsModule('packages/common/src/lib/cloudApi.ts');
  const mockCloudClient = {
    ...cloudClientMod.createCloudClient({ enabled: true }),
    updateScopeCollection: async (apiUrl, _token, colId, updates) => {
      upstreamUpdates.push({ apiUrl, colId, payload: updates });
      return {
        id: colId,
        name: updates?.name || 'Orders API',
        version: 4,
        variables: updates?.variables || [],
      };
    },
    fetchCollectionById: async (_apiUrl, _token, colId) => ({
      id: colId,
      name: 'Orders API',
      version: 3,
      min_role: 'reader',
      variables: [
        { id: 'cv-1', key: 'baseUrl', value: 'https://server-updated.example.com', initialValue: 'https://server-updated.example.com', enabled: true },
      ],
      items: [
        {
          id: 'req-1',
          type: 'request',
          name: 'Get Order',
          version: 1,
          method: 'GET',
          url: '{{baseUrl}}/orders?tok={{colToken}}',
          pre_request_script: '// SET_PRE',
          post_response_script: '// SET_POST',
        },
      ],
    }),
  };

  const scriptRunnerMock = {
    executePreRequestScript: async (script, env, vars, opts) => {
      if (script.includes('SET_PRE')) {
        return {
          success: true,
          environment: { ...env },
          collectionVariables: { ...(opts?.collectionVariables || {}), preKey: 'pre-val' },
          variables: { ...vars, localVar: 'from-local' },
        };
      }
      return {
        success: true,
        environment: { ...env },
        collectionVariables: { ...(opts?.collectionVariables || {}) },
        variables: { ...vars },
      };
    },
    executePostResponseScript: async (_script, _resp, env, vars, opts) => ({
      success: true,
      environment: { ...env },
      collectionVariables: { ...(opts?.collectionVariables || {}), postToken: 'tok-999' },
      variables: { ...vars },
      testResults: [],
    }),
  };

  const fetcherMock = {
    executeApiRequest: async (req, vars) => {
      fetchedRequests.push({ req, vars });
      return {
        status: 200,
        statusText: 'OK',
        data: '{"ok":true}',
        timeMs: 12,
        sizeBytes: 11,
        headers: {},
      };
    },
    interpolateVariables: (input, variables = {}) =>
      !input
        ? input
        : String(input).replace(/\{\{([^{}]+)\}\}/g, (match, varName) => {
            const trimmed = varName.trim();
            return Object.prototype.hasOwnProperty.call(variables, trimmed) ? variables[trimmed] : match;
          }),
  };

  const storeMod = loadTsModule('packages/common/src/store/useApiStore.ts', {
    scriptRunner: scriptRunnerMock,
    fetcher: fetcherMock,
    cloudApi: {
      ...cloudClientMod,
      createCloudClient: () => mockCloudClient,
    },
  });

  const store = storeMod.createApiStore({
    storage,
    cloudClient: mockCloudClient,
    productPolicy: { edition: 'full', workspace: { cloud: true, offline: true } },
  });
  await store.persist.rehydrate();

  store.setState({
    workspaceMode: 'cloud',
    cloudConfig: {
      apiUrl: 'http://localhost:8080',
      token: 'tok',
      refreshToken: 'ref',
      user: { id: 'u1', email: 'u@example.com', name: 'Owner', role: 'admin' },
      activeScope: { type: 'project', id: 'proj-1', role: 'maintainer' },
    },
    collections: [
      {
        id: 'col-1',
        name: 'Orders API',
        minRole: 'reader',
        version: 1,
        _origin: 'cloud',
        _syncStatus: 'synced',
        variables: [
          { id: 'cv-1', key: 'baseUrl', value: 'https://initial.example.com', initialValue: 'https://initial.example.com', currentValue: 'https://local-override.example.com', enabled: true },
        ],
        items: [
          {
            id: 'req-1',
            type: 'request',
            name: 'Get Order',
            request: {
              id: 'req-1',
              name: 'Get Order',
              method: 'GET',
              url: '{{baseUrl}}/orders',
              params: [],
              headers: [],
              auth: { type: 'none' },
              bodyType: 'none',
              bodyContent: '',
              preRequestScript: '// SET_PRE',
              postResponseScript: '// SET_POST',
              createdAt: 1,
              updatedAt: 1,
            },
          },
        ],
        createdAt: 1,
        updatedAt: 1,
      },
    ],
    environments: [
      {
        id: 'env-1',
        name: 'Dev',
        variables: [{ id: 'ev-1', key: 'envOnly', value: 'e', initialValue: 'e', currentValue: 'e', enabled: true }],
        createdAt: 1,
        updatedAt: 1,
      },
    ],
    activeEnvironmentId: 'env-1',
  });

  // 1. Editing ONLY currentValue must NOT trigger upstream sync
  store.getState().updateCollectionVariable('col-1', 'cv-1', { currentValue: 'https://session-only.example.com' });
  await new Promise((r) => setTimeout(r, 950));
  assert.equal(upstreamUpdates.length, 0);

  // 2. loadCollectionDetails must preserve local currentValue override
  const loadRes = await store.getState().loadCollectionDetails('col-1');
  assert.equal(loadRes.success, true, loadRes.error);
  const loadedCol = store.getState().collections.find((c) => c.id === 'col-1');
  assert.equal(loadedCol.variables[0].initialValue, 'https://server-updated.example.com');
  assert.equal(loadedCol.variables[0].currentValue, 'https://session-only.example.com');

  // 3. Single-request sendRequest passes Collection Variables, commits post-response updates to currentValue, and populates updatedCollectionVars
  const reqObj = loadedCol.items[0].request;
  store.setState({
    tabs: [reqObj],
    activeTabId: 'req-1',
  });
  await store.getState().sendRequest();
  assert.equal(fetchedRequests.length, 1, `activeResponse=${JSON.stringify(store.getState().activeResponse)}`);
  assert.equal(fetchedRequests[0].vars.baseUrl, 'https://session-only.example.com');
  assert.equal(fetchedRequests[0].vars.preKey, 'pre-val');
  assert.equal(fetchedRequests[0].vars.localVar, 'from-local');
  const afterSendCol = store.getState().collections.find((c) => c.id === 'col-1');
  assert.equal(afterSendCol.variables.find((v) => v.key === 'postToken')?.currentValue, 'tok-999');
  assert.equal(afterSendCol.variables.find((v) => v.key === 'postToken')?.initialValue, '');
  assert.deepEqual(toPlain(store.getState().activeResponse?.updatedCollectionVars), ['postToken']);
  // Script mutations must NOT trigger upstream sync
  await new Promise((r) => setTimeout(r, 950));
  assert.equal(upstreamUpdates.length, 0);

  // 4. Persist Current Value -> Initial Value triggers debounced sanitized upstream sync
  store.getState().persistCollectionCurrentValues('col-1');
  await new Promise((r) => setTimeout(r, 950));
  assert.equal(upstreamUpdates.length, 1);
  const syncedVars = upstreamUpdates[0].payload.variables;
  assert.equal(syncedVars.find((v) => v.key === 'baseUrl')?.initialValue, 'https://session-only.example.com');
  assert.equal(Object.prototype.hasOwnProperty.call(syncedVars[0], 'currentValue'), false);

  // 5. Reader role can edit currentValue & resetCollectionCurrentValues, but cannot mutate initialValue/key/add/remove
  store.setState({
    cloudConfig: {
      ...store.getState().cloudConfig,
      user: { id: 'u2', email: 'reader@example.com', name: 'Reader', role: 'member' },
      activeScope: { type: 'project', id: 'proj-1', role: 'reader' },
    },
  });
  const countBeforeReader = store.getState().collections[0].variables.length;
  store.getState().addCollectionVariable('col-1');
  assert.equal(store.getState().collections[0].variables.length, countBeforeReader);
  store.getState().updateCollectionVariable('col-1', 'cv-1', { initialValue: 'hacked' });
  assert.equal(store.getState().collections[0].variables[0].initialValue, 'https://session-only.example.com');
  store.getState().updateCollectionVariable('col-1', 'cv-1', { currentValue: 'reader-session' });
  const readerCol = store.getState().collections[0];
  assert.equal(readerCol.variables[0].initialValue, 'https://session-only.example.com');
  assert.equal(readerCol.variables[0].currentValue, 'reader-session');
  store.getState().resetCollectionCurrentValues('col-1');
  assert.equal(store.getState().collections[0].variables[0].currentValue, 'https://session-only.example.com');
});

test('functionalRunner & chainedRunner interpolate Collection < Environment < Data < Local and commit updates', async () => {
  const functionalRunner = loadTsModule('packages/common/src/lib/functionalRunner.ts');
  const chainedRunner = loadTsModule('packages/common/src/lib/chainedRunner.ts');

  const seenFuncUrls = [];
  const committedColCalls = [];
  const mockAdapter = {
    platformId: 'extension',
    capabilities: { supportsCustomForbiddenHeaders: false, supportsIgnoreSslErrors: false, supportsNativeFileSystem: false, supportsManualRedirectResponse: false },
    transport: {
      fetch: async (url) => {
        seenFuncUrls.push(String(url));
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
      },
      classifyError: async (e) => ({ category: 'other', detail: String(e) }),
    },
    scriptExecutor: {
      execute: async (input) => ({
        success: true,
        environment: { ...input.environment },
        collectionVariables: { ...(input.collectionVariables || {}), sessionCol: 'committed-val' },
        variables: { ...input.variables },
        testResults: [],
      }),
      dispose: () => {},
    },
  };

  const funcReport = await new Promise((resolve) => {
    void functionalRunner.startFunctionalRun({
      tabId: 'func-colvars',
      title: 'Func ColVars',
      sourceType: 'collection',
      sourceId: 'col-1',
      items: [
        {
          id: 'item-1',
          itemId: 'item-1',
          name: 'Check Precedence',
          method: 'GET',
          path: 'Check Precedence',
          selected: true,
          request: {
            id: 'item-1',
            name: 'Check Precedence',
            method: 'GET',
            url: 'http://127.0.0.1/{{shared}}/{{colOnly}}',
            params: [],
            headers: [],
            auth: { type: 'none' },
            bodyType: 'none',
            bodyContent: '',
            postResponseScript: 'pm.collectionVariables.set("sessionCol", "committed-val");',
            createdAt: 1,
            updatedAt: 1,
          },
        },
      ],
      config: {
        iterations: 1,
        delayMs: 0,
        persistResponses: false,
        keepVariableValues: true,
        failOnHttpError: false,
        stopOnError: 'never',
        requestTimeoutMs: 5000,
        followRedirects: true,
        ignoreSslErrors: false,
      },
      initialCollectionVariables: { shared: 'col-val', colOnly: 'c1' },
      initialVariables: { shared: 'env-val' },
      adapter: mockAdapter,
      onCommitCollectionVariableUpdates: (updates, unsetKeys) => {
        committedColCalls.push({ updates, unsetKeys });
        return Object.keys(updates);
      },
      onUpdate: () => {},
      onFinish: resolve,
    });
  });

  assert.equal(funcReport.status, 'completed', funcReport.stopReason || funcReport.steps[0]?.errorMessage);
  assert.equal(seenFuncUrls[0], 'http://127.0.0.1/env-val/c1');
  assert.deepEqual(toPlain(committedColCalls), [{ updates: { sessionCol: 'committed-val' }, unsetKeys: [] }]);
  assert.deepEqual(toPlain(funcReport.updatedCollectionVars), ['sessionCol']);

  const seenChainUrls = [];
  const chainColCommits = [];
  const chainReport = await new Promise((resolve) => {
    void chainedRunner.startChainedRun({
      tabId: 'chain-colvars',
      title: 'Chain ColVars',
      sourceType: 'collection',
      sourceId: 'col-1',
      collections: [
        {
          id: 'col-1',
          name: 'C1',
          variables: [
            { id: 'v1', key: 'colHost', initialValue: 'col.example.com', currentValue: 'col.example.com', enabled: true },
          ],
          items: [
            {
              id: 'r1',
              type: 'request',
              name: 'Step 1',
              request: {
                id: 'r1',
                name: 'Step 1',
                method: 'GET',
                url: 'https://{{colHost}}/ping',
                params: [],
                headers: [],
                auth: { type: 'none' },
                bodyType: 'none',
                bodyContent: '',
                postResponseScript: 'pm.collectionVariables.set("chainTok", "t1");',
              },
            },
          ],
        },
      ],
      steps: [
        {
          stepId: 's1',
          enabled: true,
          collectionId: 'col-1',
          itemId: 'r1',
          fallbackName: 'Step 1',
          fallbackMethod: 'GET',
          fallbackPath: 'Step 1',
          onError: 'stop',
          extractors: [],
        },
      ],
      config: { iterations: 1, delayMs: 0, keepVariableValues: true, persistResponses: false, requestTimeoutMs: 5000, followRedirects: true, ignoreSslErrors: false },
      initialEnvironmentVariables: {},
      initialCollectionVariables: { colHost: 'col.example.com' },
      adapter: {
        ...mockAdapter,
        transport: {
          ...mockAdapter.transport,
          fetch: async (url) => {
            seenChainUrls.push(String(url));
            return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
          },
        },
        scriptExecutor: {
          execute: async (input) => ({
            success: true,
            environment: { ...input.environment },
            collectionVariables: { ...(input.collectionVariables || {}), chainTok: 't1' },
            variables: { ...input.variables },
            testResults: [],
          }),
          dispose: () => {},
        },
      },
      onCommitCollectionVariableUpdates: (updates) => {
        chainColCommits.push(updates);
        return Object.keys(updates);
      },
      onUpdate: () => {},
      onFinish: resolve,
    });
  });

  assert.equal(chainReport.status, 'completed', chainReport.stopReason || chainReport.steps[0]?.errorMessage);
  assert.equal(seenChainUrls[0], 'https://col.example.com/ping');
  assert.deepEqual(toPlain(chainColCommits), [{ chainTok: 't1' }]);
  assert.deepEqual(toPlain(chainReport.updatedCollectionVars), ['chainTok']);
});

test('ContainerTabView renders Collection Variables tab contract cleanly', () => {
  const containerSrc = fs.readFileSync(
    path.resolve(rootDir, 'packages/common/src/components/ContainerTabView.tsx'),
    'utf8'
  );
  assert.match(containerSrc, /setContainerActiveSection\(containerTab\.id,\s*'variables'\)/);
  assert.match(containerSrc, /addCollectionVariable/);
  assert.match(containerSrc, /resetCollectionCurrentValues/);
  assert.match(containerSrc, /persistCollectionCurrentValues/);
});
