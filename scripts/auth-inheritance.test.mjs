import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);

function compileTsModule(relativePath, mockDeps = {}, globals = {}) {
  const fileUrl = new URL(relativePath, import.meta.url);
  const source = fs.readFileSync(fileUrl, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const exports = {};
  vm.runInNewContext(
    compiled,
    {
      exports,
      require: (id) => {
        if (id in mockDeps) return mockDeps[id];
        for (const [key, mod] of Object.entries(mockDeps)) {
          if (id.endsWith(key)) return mod;
        }
        return require(id);
      },
      btoa,
      atob,
      TextDecoder,
      Uint8Array,
      encodeURIComponent,
      unescape,
      URL,
      URLSearchParams,
      Map,
      Set,
      Object,
      Array,
      Math,
      Date,
      crypto: globalThis.crypto,
      ...globals,
    },
    { filename: fileUrl.pathname }
  );
  return exports;
}

const authHeaders = compileTsModule('../packages/common/src/lib/authHeaders.ts');
const urlParams = compileTsModule('../packages/common/src/lib/urlParams.ts');
const dynamicVariables = compileTsModule('../packages/common/src/lib/dynamicVariables.ts');
const formatters = compileTsModule('../packages/common/src/lib/formatters.ts');
const variables = compileTsModule('../packages/common/src/lib/variables.ts');
const examples = compileTsModule('../packages/common/src/lib/examples.ts', {
  './urlParams': urlParams,
});
const requestDiff = compileTsModule('../packages/common/src/lib/requestDiff.ts', {
  './examples': examples,
});
const duplicate = compileTsModule('../packages/common/src/lib/duplicate.ts', {
  './examples': examples,
  './variables': variables,
});
const fetcher = compileTsModule('../packages/common/src/lib/fetcher.ts', {
  './authHeaders': authHeaders,
  './awsSigV4': {},
  './digestAuth': {},
  './jwtSigner': {},
  './oauth1Signer': {},
  './hawkAuth': {},
  './edgeGridAuth': {},
  './asapAuth': {},
  './cookieJar': {},
  './urlParams': urlParams,
  './dynamicVariables': dynamicVariables,
  './formatters': formatters,
  './blobManager': { createTrackedBlobUrl: () => '' },
});
const secretRedaction = compileTsModule('../packages/common/src/lib/secretRedaction.ts');
const curl = compileTsModule('../packages/common/src/lib/curl.ts', {
  './authHeaders': authHeaders,
  './fetcher': fetcher,
  './formatters': formatters,
  './secretRedaction': secretRedaction,
  './urlParams': urlParams,
});
const httpFile = compileTsModule('../packages/common/src/lib/httpFile.ts', {
  './authHeaders': authHeaders,
  './secretRedaction': secretRedaction,
  './urlParams': urlParams,
});
const postmanAuth = compileTsModule('../packages/common/src/lib/postmanAuth.ts', {});
const postman = compileTsModule('../packages/common/src/lib/postman.ts', {
  './postmanAuth': postmanAuth,
  './urlParams': urlParams,
  './examples': examples,
  './secretRedaction': secretRedaction,
  './appVersion': { getAppVersion: () => '1.9.0' },
});
const cloudSyncTransformer = compileTsModule('../packages/common/src/lib/cloudSyncTransformer.ts', {
  './examples': examples,
  './urlParams': urlParams,
  './variables': variables,
  './authHeaders': authHeaders,
});
const chainOverrides = compileTsModule('../packages/common/src/lib/chainOverrides.ts', {
  './requestDiff': requestDiff,
  './authHeaders': authHeaders,
});
const perfLaunch = compileTsModule('../packages/common/src/lib/perfLaunch.ts', {
  './chainOverrides': chainOverrides,
  './requestDiff': requestDiff,
  './authHeaders': authHeaders,
  './loadProfileMath': {
    createDefaultLoadProfileConfig: () => ({ mode: 'fixed', virtualUsers: 1, durationSec: 10, stages: [] }),
    getDurationSeconds: () => 10,
    getPlatformPerformanceLimits: () => ({ maxVUs: 50, maxDurationSec: 300 }),
    computeDefaultPerformanceTimeoutMs: () => 30000,
  },
  './stressTestMath': {
    createDefaultStressTestConfig: () => ({}),
  },
});

const plain = (v) => JSON.parse(JSON.stringify(v));

function makeReq(id, name, auth, extra = {}) {
  return {
    id,
    name,
    method: 'GET',
    url: 'https://httpbin.org/get',
    params: [],
    headers: [],
    auth,
    bodyType: 'none',
    bodyContent: '',
    createdAt: 1,
    updatedAt: 1,
    ...extra,
  };
}

function makeSampleCollection() {
  const reqInheritRoot = makeReq('req-root-inherit', 'Root Inherit', { type: 'inherit' });
  const reqNestedInherit = makeReq('req-nested-inherit', 'Nested Inherit', { type: 'inherit' });
  const reqFolderOverride = makeReq('req-folder-override', 'Folder Override Inherit', { type: 'inherit' });
  const reqFolderBlocked = makeReq('req-folder-blocked', 'Folder Blocked Inherit', { type: 'inherit' });
  const reqExplicitNone = makeReq('req-explicit-none', 'Explicit None', { type: 'none' });

  return {
    id: 'col-1',
    name: 'Auth Suite',
    auth: { type: 'bearer', bearerToken: '{{colToken}}' },
    items: [
      { id: 'req-root-inherit', name: 'Root Inherit', type: 'request', request: reqInheritRoot },
      {
        id: 'folder-legacy',
        name: 'Legacy Folder',
        type: 'folder',
        // auth omitted (legacy folder behaves as inherit)
        items: [
          {
            id: 'folder-sub-inherit',
            name: 'Sub Inherit',
            type: 'folder',
            auth: { type: 'inherit' },
            items: [
              { id: 'req-nested-inherit', name: 'Nested Inherit', type: 'request', request: reqNestedInherit },
            ],
          },
        ],
      },
      {
        id: 'folder-apikey',
        name: 'API Key Folder',
        type: 'folder',
        auth: { type: 'apikey', apiKeyKey: 'api_key', apiKeyValue: '{{folderKey}}', apiKeyIn: 'query' },
        items: [
          { id: 'req-folder-override', name: 'Folder Override Inherit', type: 'request', request: reqFolderOverride },
          { id: 'req-explicit-none', name: 'Explicit None', type: 'request', request: reqExplicitNone },
        ],
      },
      {
        id: 'folder-noauth',
        name: 'Public Folder',
        type: 'folder',
        auth: { type: 'none' },
        items: [
          { id: 'req-folder-blocked', name: 'Folder Blocked Inherit', type: 'request', request: reqFolderBlocked },
        ],
      },
    ],
    createdAt: 1,
    updatedAt: 1,
  };
}

test('resolveEffectiveRequestAuth walks nested folders to collection and honors explicit overrides/blocks', () => {
  const col = makeSampleCollection();
  const cols = [col];

  // 1. Direct child inherits from collection
  const rootRes = authHeaders.resolveEffectiveRequestAuth(col.items[0].request, cols);
  assert.equal(rootRes.isInherited, true);
  assert.equal(rootRes.effectiveAuth.type, 'bearer');
  assert.equal(rootRes.effectiveAuth.bearerToken, '{{colToken}}');
  assert.deepEqual(plain(rootRes.source), { kind: 'collection', collectionId: 'col-1', name: 'Auth Suite' });

  // 2. Deeply nested request passes through legacy folder + inherit subfolder to collection
  const nestedReq = col.items[1].items[0].items[0].request;
  const nestedRes = authHeaders.resolveEffectiveRequestAuth(nestedReq, cols);
  assert.equal(nestedRes.isInherited, true);
  assert.equal(nestedRes.effectiveAuth.type, 'bearer');
  assert.equal(nestedRes.source.kind, 'collection');
  assert.equal(nestedRes.source.collectionId, 'col-1');

  // 3. Request inside folder with API Key inherits from that folder (not collection)
  const folderOverrideReq = col.items[2].items[0].request;
  const folderOverrideRes = authHeaders.resolveEffectiveRequestAuth(folderOverrideReq, cols);
  assert.equal(folderOverrideRes.isInherited, true);
  assert.equal(folderOverrideRes.effectiveAuth.type, 'apikey');
  assert.equal(folderOverrideRes.effectiveAuth.apiKeyIn, 'query');
  assert.deepEqual(plain(folderOverrideRes.source), {
    kind: 'folder',
    collectionId: 'col-1',
    folderId: 'folder-apikey',
    name: 'API Key Folder',
  });

  // 4. Request with explicit 'none' blocks folder & collection auth
  const explicitNoneReq = col.items[2].items[1].request;
  const explicitNoneRes = authHeaders.resolveEffectiveRequestAuth(explicitNoneReq, cols);
  assert.equal(explicitNoneRes.isInherited, false);
  assert.equal(explicitNoneRes.effectiveAuth.type, 'none');
  assert.equal(explicitNoneRes.source.kind, 'none');

  // 5. Folder with explicit 'none' blocks collection auth for inheriting children
  const blockedReq = col.items[3].items[0].request;
  const blockedRes = authHeaders.resolveEffectiveRequestAuth(blockedReq, cols);
  assert.equal(blockedRes.isInherited, true);
  assert.equal(blockedRes.effectiveAuth.type, 'none');
  assert.equal(blockedRes.source.kind, 'folder');
  assert.equal(blockedRes.source.folderId, 'folder-noauth');

  // 6. Detached/scratch request with 'inherit' resolves safely to none
  const detachedRes = authHeaders.resolveEffectiveRequestAuth(
    makeReq('scratch-1', 'Scratch', { type: 'inherit' }),
    cols
  );
  assert.equal(detachedRes.isInherited, true);
  assert.equal(detachedRes.effectiveAuth.type, 'none');
  assert.equal(detachedRes.source.kind, 'none');

  // 7. normalizeCollectionAuth coerces 'inherit' to 'none'
  assert.deepEqual(plain(authHeaders.normalizeCollectionAuth({ type: 'inherit' })), { type: 'none' });
});

test('analyzeQueryParamsForEditor derives readonly API Key query preview and duplicate override warnings', () => {
  const vars = { keyName: 'api_key', secret: 'abc123' };
  const resolveVar = (s) => authHeaders.interpolateStaticVariables(s, vars);

  const auth = {
    type: 'apikey',
    apiKeyKey: '{{keyName}}',
    apiKeyValue: '{{secret}}',
    apiKeyIn: 'query',
  };
  const params = [
    { id: 'p1', key: 'api_key', value: 'manual-val', enabled: true },
    { id: 'p2', key: 'page', value: '2', enabled: true },
    { id: 'p3', key: 'api_key', value: 'disabled-val', enabled: false },
  ];

  const analysis = authHeaders.analyzeQueryParamsForEditor(params, auth, resolveVar);
  assert.ok(analysis.authPreview);
  assert.equal(analysis.authPreview.key, '{{keyName}}');
  assert.equal(analysis.authPreview.resolvedKey, 'api_key');
  assert.equal(analysis.authPreview.value, '{{secret}}');
  assert.equal(analysis.authPreview.valueType, 'password');
  assert.equal(analysis.overriddenIds.has('p1'), true);
  assert.equal(analysis.overriddenIds.has('p2'), false);
  assert.equal(analysis.overriddenIds.has('p3'), false);
  assert.match(analysis.warningsById.p1, /overridden by the api_key API Key/i);
  // 1 non-overridden active manual param ('page') + 1 auth preview ('api_key') = 2
  assert.equal(analysis.effectiveCount, 2);

  // Header API Key must not produce a query preview
  const headerOnly = authHeaders.analyzeQueryParamsForEditor(
    params,
    { type: 'apikey', apiKeyKey: 'X-API-Key', apiKeyValue: 'secret', apiKeyIn: 'header' },
    resolveVar
  );
  assert.equal(headerOnly.authPreview, null);
  assert.equal(headerOnly.effectiveCount, 2);
});

test('Postman v2.1 import/export preserves auth inheritance and reports unsupported auth types', () => {
  const rawPostman = JSON.stringify({
    info: {
      name: 'Postman Inherit Test',
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    auth: {
      type: 'bearer',
      bearer: [{ key: 'token', value: '{{rootJwt}}', type: 'string' }],
    },
    item: [
      {
        name: 'Inheriting Root Req',
        request: { method: 'GET', url: 'https://httpbin.org/get' },
      },
      {
        name: 'Explicit NoAuth Req',
        request: {
          method: 'GET',
          url: 'https://httpbin.org/get',
          auth: { type: 'noauth' },
        },
      },
      {
        name: 'Unsupported Kerberos Req',
        request: {
          method: 'GET',
          url: 'https://httpbin.org/get',
          auth: { type: 'kerberos', kerberos: [{ key: 'username', value: 'u1' }] },
        },
      },
      {
        name: 'Custom Auth Folder',
        auth: {
          type: 'apikey',
          apikey: [
            { key: 'key', value: 'X-Folder-Key', type: 'string' },
            { key: 'value', value: 'f-secret', type: 'string' },
            { key: 'in', value: 'header', type: 'string' },
          ],
        },
        item: [
          {
            name: 'Child Inherits Folder',
            request: { method: 'POST', url: 'https://httpbin.org/post' },
          },
        ],
      },
      {
        name: 'Default Inherit Folder',
        item: [
          {
            name: 'SPNEGO Unsupported Req',
            request: {
              method: 'GET',
              url: 'https://httpbin.org/spnego',
              auth: { type: 'spnego' },
            },
          },
        ],
      },
    ],
  });

  const { collection, authImportSummary } = postman.importPostmanCollectionWithSummary(rawPostman);

  // Collection auth preserved (not flattened)
  assert.deepEqual(plain(collection.auth), { type: 'bearer', bearerToken: '{{rootJwt}}' });
  // Root child without explicit auth -> inherit
  assert.deepEqual(plain(collection.items[0].request.auth), { type: 'inherit' });
  // Explicit noauth -> none
  assert.deepEqual(plain(collection.items[1].request.auth), { type: 'none' });
  // Unsupported ntlm -> safe none (does NOT inherit parent bearer)
  assert.deepEqual(plain(collection.items[2].request.auth), { type: 'none' });
  // Folder with explicit apikey preserves auth; child inherits
  assert.deepEqual(plain(collection.items[3].auth), {
    type: 'apikey',
    apiKeyKey: 'X-Folder-Key',
    apiKeyValue: 'f-secret',
    apiKeyIn: 'header',
  });
  assert.deepEqual(plain(collection.items[3].items[0].request.auth), { type: 'inherit' });
  // Folder without explicit auth -> inherit; nested oauth1 unsupported -> none
  assert.deepEqual(plain(collection.items[4].auth), { type: 'inherit' });
  assert.deepEqual(plain(collection.items[4].items[0].request.auth), { type: 'none' });

  // Unsupported auth summary populated
  assert.equal(authImportSummary.unsupportedCount, 2);
  assert.deepEqual(plain(authImportSummary.unsupportedTypes), ['kerberos', 'spnego']);

  // Export back to Postman v2.1: preserve root auth, folder auth, omit inherit, emit noauth for none
  const exported = JSON.parse(postman.exportPostmanCollection(collection));
  assert.equal(exported.auth.type, 'bearer');
  assert.equal(exported.auth.bearer[0].value, '{{rootJwt}}');
  assert.equal(exported.item[0].request.auth, undefined);
  assert.deepEqual(plain(exported.item[1].request.auth), { type: 'noauth' });
  assert.equal(exported.item[3].auth.type, 'apikey');
  assert.equal(exported.item[3].item[0].request.auth, undefined);
  assert.equal(exported.item[4].auth, undefined);
});

test('cURL and .http exports resolve inherited collection and folder auth', () => {
  const col = makeSampleCollection();
  const rootReq = col.items[0].request;
  const folderApiKeyReq = col.items[2].items[0].request;

  const rootResolved = authHeaders.resolveEffectiveRequestAuth(rootReq, [col]);
  const rootCurl = curl.generateCurlCommand(rootReq, { colToken: 'tok-999' }, rootResolved.effectiveAuth);
  assert.match(rootCurl, /Authorization: Bearer tok-999/);

  const folderResolved = authHeaders.resolveEffectiveRequestAuth(folderApiKeyReq, [col]);
  const folderCurl = curl.generateCurlCommand(folderApiKeyReq, { folderKey: 'k-123' }, folderResolved.effectiveAuth);
  assert.match(folderCurl, /api_key=k-123/);

  const httpCollectionText = httpFile.exportCollectionAsHttp(col);
  assert.match(httpCollectionText, /Authorization: Bearer \{\{colToken\}\}/);
  assert.match(httpCollectionText, /api_key=\{\{folderKey\}\}/);

  const singleHttp = httpFile.exportRequestAsHttp(rootReq, {
    includeSeparator: false,
    inheritedAuth: rootResolved.effectiveAuth,
  });
  assert.match(singleHttp, /Authorization: Bearer \{\{colToken\}\}/);
});

test('requestDiff, duplicate, and cloudSyncTransformer preserve collection/folder auth and inherit state', () => {
  const col = makeSampleCollection();

  // requestDiff differentiates 'inherit' vs 'none'
  const normInherit = requestDiff.normalizeRequestForDiff(makeReq('r1', 'R', { type: 'inherit' }));
  const normNone = requestDiff.normalizeRequestForDiff(makeReq('r1', 'R', { type: 'none' }));
  assert.notEqual(normInherit.auth.type, normNone.auth.type);
  assert.equal(normInherit.auth.type, 'inherit');

  // cloneCollectionWithNewIds & duplicateCollectionTree preserve collection & folder auth
  const cloned = requestDiff.cloneCollectionWithNewIds(col, 'Cloned');
  assert.deepEqual(plain(cloned.auth), plain(col.auth));
  assert.deepEqual(plain(cloned.items[2].auth), plain(col.items[2].auth));

  const dup = duplicate.duplicateCollectionTree(col, { sameContainer: true });
  assert.deepEqual(plain(dup.auth), plain(col.auth));
  assert.deepEqual(plain(dup.items[2].auth), plain(col.items[2].auth));

  const dupPayload = duplicate.formatImportDuplicateCollectionPayload(col);
  assert.deepEqual(plain(dupPayload.auth), plain(col.auth));
  assert.deepEqual(plain(dupPayload.items[2].auth), plain(col.items[2].auth));

  // cloudSyncTransformer preserves collection.auth and folder.auth
  const built = cloudSyncTransformer.buildCollectionFromDetails({
    id: 'c-cloud',
    name: 'Cloud Col',
    auth: { type: 'bearer', bearerToken: 'cloud-tok' },
    items: [
      {
        id: 'f-1',
        type: 'folder',
        name: 'Cloud Folder',
        auth: { type: 'inherit' },
      },
      {
        id: 'r-1',
        parent_id: 'f-1',
        type: 'request',
        name: 'Cloud Req',
        method: 'GET',
        url: 'https://httpbin.org/get',
        auth: { type: 'inherit' },
      },
    ],
  });
  assert.deepEqual(plain(built.auth), { type: 'bearer', bearerToken: 'cloud-tok' });
  assert.deepEqual(plain(built.items[0].auth), { type: 'inherit' });
  assert.deepEqual(plain(built.items[0].items[0].request.auth), { type: 'inherit' });
});

test('Performance, Functional, and Chained runners resolve inherited auth before dispatch', () => {
  const col = makeSampleCollection();

  // Performance/Functional launch config resolves effective auth for every descriptor
  const launchCfg = perfLaunch.buildCollectionPerformanceLaunchConfig(col, 'extension', 'performance');
  const byId = new Map(launchCfg.items.map((it) => [it.id, plain(it.request.auth)]));
  assert.deepEqual(byId.get('req-root-inherit'), { type: 'bearer', bearerToken: '{{colToken}}' });
  assert.deepEqual(byId.get('req-nested-inherit'), { type: 'bearer', bearerToken: '{{colToken}}' });
  assert.deepEqual(byId.get('req-folder-override'), {
    type: 'apikey',
    apiKeyKey: 'api_key',
    apiKeyValue: '{{folderKey}}',
    apiKeyIn: 'query',
  });
  assert.deepEqual(byId.get('req-explicit-none'), { type: 'none' });
  assert.deepEqual(byId.get('req-folder-blocked'), { type: 'none' });

  // Chained runner resolveLiveChainStepRequest resolves inherited auth before step overrides
  const liveStep = chainOverrides.resolveLiveChainStepRequest(
    {
      stepId: 's1',
      collectionId: 'col-1',
      itemId: 'req-folder-override',
      fallbackName: 'Folder Override',
      fallbackPath: 'API Key Folder / Folder Override Inherit',
      enabled: true,
    },
    [col]
  );
  assert.equal(liveStep.found, true);
  assert.deepEqual(plain(liveStep.request.auth), {
    type: 'apikey',
    apiKeyKey: 'api_key',
    apiKeyValue: '{{folderKey}}',
    apiKeyIn: 'query',
  });
});
