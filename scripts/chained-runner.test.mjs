import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

function loadChainedModules() {
  const cache = new Map();
  const globals = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    URL,
    URLSearchParams,
    Headers,
    Response,
    Request,
    AbortController,
    AbortSignal,
    TextEncoder,
    TextDecoder,
    performance,
    Blob,
    FormData: globalThis.FormData,
    fetch: globalThis.fetch,
    atob,
    btoa,
    crypto: globalThis.crypto,
    Date,
    Math,
    JSON,
    Object,
    Array,
    Uint8Array,
    Uint32Array,
    Map,
    Set,
    RegExp,
    Error,
    Promise,
    Number,
    String,
    Boolean,
  };

  function load(relPath) {
    const absPath = path.resolve(ROOT, relPath);
    if (cache.has(absPath)) return cache.get(absPath);
    const exports = {};
    cache.set(absPath, exports);
    const source = fs.readFileSync(absPath, 'utf8');
    const compiled = ts.transpileModule(source, {
      fileName: absPath,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText;

    const localRequire = (id) => {
      if (!id.startsWith('.')) return require(id);
      const base = path.resolve(path.dirname(absPath), id);
      const resolved = [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')].find((c) => {
        try {
          return fs.statSync(c).isFile();
        } catch {
          return false;
        }
      });
      if (!resolved) throw new Error(`Cannot resolve ${id} from ${relPath}`);
      return load(path.relative(ROOT, resolved));
    };

    vm.runInNewContext(compiled, { ...globals, exports, require: localRequire }, { filename: absPath });
    return exports;
  }

  return {
    chainControlFlow: load('packages/common/src/lib/chainControlFlow.ts'),
    chainExtractor: load('packages/common/src/lib/chainExtractor.ts'),
    chainOverrides: load('packages/common/src/lib/chainOverrides.ts'),
    chainSessionStore: load('packages/common/src/lib/chainSessionStore.ts'),
    chainedRunner: load('packages/common/src/lib/chainedRunner.ts'),
    chainStorage: load('packages/common/src/lib/chainStorage.ts'),
    chainReportExporter: load('packages/common/src/lib/chainReportExporter.ts'),
    perfStorage: load('packages/common/src/lib/perfStorage.ts'),
    perfLaunch: load('packages/common/src/lib/perfLaunch.ts'),
    functionalRunner: load('packages/common/src/lib/functionalRunner.ts'),
    examples: load('packages/common/src/lib/examples.ts'),
  };
}

function makeReq(overrides) {
  return {
    id: overrides.id || 'req_1',
    name: overrides.name || 'Request',
    method: overrides.method || 'GET',
    url: overrides.url || 'https://api.example.com/test',
    params: overrides.params || [],
    headers: overrides.headers || [],
    auth: overrides.auth || { type: 'none' },
    bodyType: overrides.bodyType || 'none',
    bodyContent: overrides.bodyContent || '',
    preRequestScript: overrides.preRequestScript || '',
    postResponseScript: overrides.postResponseScript || '',
    createdAt: 1,
    updatedAt: 1,
  };
}

function runMockScriptExecutor(input) {
  const env = { ...(input.environment || {}) };
  const vars = { ...(input.variables || {}) };
  const testResults = [];
  const pm = {
    environment: {
      get: (k) => env[k],
      set: (k, v) => {
        env[k] = String(v);
      },
      unset: (k) => {
        delete env[k];
      },
    },
    variables: {
      get: (k) => (k in vars ? vars[k] : env[k]),
      set: (k, v) => {
        vars[k] = String(v);
      },
    },
    response: input.response
      ? {
          code: input.response.status,
          json: () => JSON.parse(input.response.data || '{}'),
          text: () => input.response.data || '',
        }
      : undefined,
    test: (name, fn) => {
      try {
        fn();
        testResults.push({ name, passed: true, durationMs: 1 });
      } catch (err) {
        testResults.push({ name, passed: false, error: err.message, durationMs: 1 });
      }
    },
  };
  try {
    const fn = new Function('pm', input.script);
    fn(pm);
    return Promise.resolve({ success: true, environment: env, variables: vars, testResults });
  } catch (err) {
    return Promise.resolve({
      success: false,
      error: err.message,
      environment: env,
      variables: vars,
      testResults,
    });
  }
}

function createMockApiAdapter() {
  let orderCounter = 0;
  const orders = new Map();
  const seenRequests = [];

  const getHeader = (headers, name) => {
    const lower = name.toLowerCase();
    for (const [k, v] of Object.entries(headers || {})) {
      if (k.toLowerCase() === lower) return v;
    }
    return '';
  };

  const transportFetch = async (rawUrl, init) => {
    const urlObj = new URL(rawUrl);
    const method = (init?.method || 'GET').toUpperCase();
    const rawBody = typeof init?.body === 'string' ? init.body : '';
    const authHeader = getHeader(init?.headers, 'authorization');
    seenRequests.push({ method, url: rawUrl, authHeader, rawBody });

    if (method === 'POST' && urlObj.pathname === '/auth/token') {
      return new Response(
        JSON.stringify({
          data: {
            access_token: 'tok_secret_abc123',
            user: { id: 'usr_42', roles: ['admin', 'tester'] },
          },
        }),
        {
          status: 200,
          statusText: 'OK',
          headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req-auth-999' },
        }
      );
    }

    if (method === 'POST' && urlObj.pathname === '/orders') {
      if (authHeader !== 'Bearer tok_secret_abc123') {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          statusText: 'Unauthorized',
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const parsed = rawBody ? JSON.parse(rawBody) : {};
      orderCounter += 1;
      const id = `ord_${orderCounter}`;
      orders.set(id, { id, item: parsed.item || 'default', userId: parsed.userId || null, status: 'CREATED' });
      return new Response(JSON.stringify({ order: orders.get(id) }), {
        status: 201,
        statusText: 'Created',
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (method === 'GET' && urlObj.pathname.startsWith('/orders/')) {
      if (authHeader !== 'Bearer tok_secret_abc123') {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          statusText: 'Unauthorized',
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const id = urlObj.pathname.slice('/orders/'.length);
      const found = orders.get(id);
      if (!found) {
        return new Response(JSON.stringify({ error: 'Not found' }), {
          status: 404,
          statusText: 'Not Found',
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({ order: found, queryNote: urlObj.searchParams.get('note') || '' }),
        {
          status: 200,
          statusText: 'OK',
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    if (urlObj.pathname === '/fail-500') {
      return new Response(JSON.stringify({ error: 'Server boom' }), {
        status: 500,
        statusText: 'Internal Server Error',
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: 'Unknown route' }), {
      status: 404,
      statusText: 'Not Found',
      headers: { 'Content-Type': 'application/json' },
    });
  };

  return {
    seenRequests,
    adapter: {
      platformId: 'web',
      hasHostPermission: async () => true,
      requestHostPermission: async () => true,
      transport: {
        fetch: transportFetch,
        classifyError: async (err) => ({ category: 'other', detail: String(err) }),
      },
      scriptExecutor: { execute: runMockScriptExecutor },
    },
  };
}

test('chainExtractor: JSON path, header, status, regex, expectedStatus, and prototype-pollution guards', () => {
  const { chainExtractor } = loadChainedModules();

  const sample = {
    data: {
      access_token: 'secret-1',
      'x-custom.key': 'quoted-val',
      items: [{ id: 101 }, { id: 202 }],
    },
  };

  const p1 = chainExtractor.evaluateJsonPath(sample, '$.data.access_token');
  assert.equal(p1.found, true);
  assert.equal(p1.value, 'secret-1');

  const p2 = chainExtractor.evaluateJsonPath(sample, 'data.items[1].id');
  assert.equal(p2.found, true);
  assert.equal(p2.value, 202);

  const p3 = chainExtractor.evaluateJsonPath(sample, 'data["x-custom.key"]');
  assert.equal(p3.found, true);
  assert.equal(p3.value, 'quoted-val');

  assert.equal(chainExtractor.evaluateJsonPath(sample, 'data.__proto__.polluted').found, false);
  assert.equal(chainExtractor.evaluateJsonPath(sample, 'data.constructor').found, false);

  const res = chainExtractor.runChainExtractors(
    [
      {
        id: 'e1',
        enabled: true,
        source: 'body_json',
        expression: 'data.access_token',
        targetVar: 'access_token',
        required: true,
        isSecret: false, // auto-detected via key name
      },
      {
        id: 'e2',
        enabled: true,
        source: 'header',
        expression: 'X-Request-ID',
        targetVar: 'reqId',
        required: true,
        isSecret: false,
      },
      {
        id: 'e3',
        enabled: true,
        source: 'status',
        expression: '',
        targetVar: 'lastStatus',
        required: true,
        isSecret: false,
      },
      {
        id: 'e4',
        enabled: true,
        source: 'regex',
        expression: '"id":(\\d+)',
        targetVar: 'firstId',
        required: true,
        isSecret: false,
      },
    ],
    {
      status: 201,
      headers: { 'x-request-id': 'hdr-55' },
      data: JSON.stringify(sample),
    }
  );

  assert.equal(res.missingRequiredErrors.length, 0);
  assert.equal(res.extractedVars.access_token, 'secret-1');
  assert.equal(res.extractedVars.reqId, 'hdr-55');
  assert.equal(res.extractedVars.lastStatus, '201');
  assert.equal(res.extractedVars.firstId, '101');
  assert.equal(res.secretKeys.has('access_token'), true);
  assert.equal(res.traces[0].value, chainExtractor.REDACTED_SECRET_LABEL);

  assert.equal(chainExtractor.matchesExpectedStatus(201, '200, 201'), true);
  assert.equal(chainExtractor.matchesExpectedStatus(204, '2xx'), true);
  assert.equal(chainExtractor.matchesExpectedStatus(404, '200-299'), false);
  assert.equal(chainExtractor.matchesExpectedStatus(500, ''), null);

  assert.equal(chainExtractor.formatJsonPathSegments(['data', 'items', 0, 'x-key']), 'data.items[0]["x-key"]');
  assert.equal(chainExtractor.suggestVarNameFromJsonPath('data.items[0].orderId'), 'orderId');
});

test('chainOverrides: cross-collection lookup, non-mutating overrides, and variable scanning', () => {
  const { chainOverrides } = loadChainedModules();

  const sourceReq = makeReq({
    id: 'req_order',
    name: 'Get Order',
    method: 'GET',
    url: 'https://example.com/orders/{{orderId}}',
    headers: [{ id: 'h1', key: 'Authorization', value: 'Bearer {{oldToken}}', enabled: true }],
    params: [{ id: 'p1', key: 'verbose', value: 'false', enabled: true }],
  });

  const collections = [
    {
      id: 'col_b',
      name: 'Orders',
      items: [{ id: 'req_order', name: 'Get Order', type: 'request', request: sourceReq }],
    },
  ];

  const step = {
    stepId: 'step_dup_2',
    enabled: true,
    collectionId: 'col_b',
    itemId: 'req_order',
    fallbackName: 'Get Order',
    fallbackMethod: 'GET',
    fallbackPath: 'Orders / Get Order',
    onError: 'stop',
    extractors: [],
    override: {
      headers: [{ id: 'oh1', key: 'authorization', value: 'Bearer {{token}}', enabled: true }],
      params: [{ id: 'op1', key: 'note', value: '{{note}}', enabled: true }],
    },
  };

  const resolved = chainOverrides.resolveLiveChainStepRequest(step, collections);
  assert.equal(resolved.found, true);

  const merged = chainOverrides.applyChainStepOverride(resolved.request, step.override);
  // Original request must never be mutated
  assert.equal(sourceReq.headers[0].value, 'Bearer {{oldToken}}');
  assert.equal(merged.headers.length, 1);
  assert.equal(merged.headers[0].value, 'Bearer {{token}}');
  assert.equal(merged.params.length, 2);

  const refs = chainOverrides.collectStepReferencedVariables(merged);
  assert.deepEqual([...refs].sort(), ['note', 'orderId', 'token']);
});

test('chainedRunner: end-to-end 3-step chain (Get Token -> Create Order -> Get Order), partial runs, and secret redaction', async () => {
  const { chainedRunner, chainSessionStore, chainReportExporter, perfStorage, perfLaunch } = loadChainedModules();
  const mock = createMockApiAdapter();
  const baseUrl = 'https://api.example.com';

  const authReq = makeReq({
    id: 'req_auth',
    name: 'Get Token',
    method: 'POST',
    url: `${baseUrl}/auth/token`,
  });
  const createReq = makeReq({
    id: 'req_create',
    name: 'Create Order',
    method: 'POST',
    url: `${baseUrl}/orders`,
    auth: { type: 'bearer', bearerToken: '{{token}}' },
    bodyType: 'json',
    bodyContent: JSON.stringify({ item: 'laptop', userId: '{{userId}}' }),
    postResponseScript: `pm.test('Created 201', () => { if (pm.response.code !== 201) throw new Error('expected 201'); });`,
  });
  const getOrderReq = makeReq({
    id: 'req_get',
    name: 'Get Order',
    method: 'GET',
    url: `${baseUrl}/orders/{{orderId}}`,
    auth: { type: 'bearer', bearerToken: '{{token}}' },
  });

  const collections = [
    {
      id: 'col_auth',
      name: 'Auth Collection',
      items: [{ id: 'req_auth', name: 'Get Token', type: 'request', request: authReq }],
    },
    {
      id: 'col_orders',
      name: 'Orders Collection',
      items: [
        { id: 'req_create', name: 'Create Order', type: 'request', request: createReq },
        { id: 'req_get', name: 'Get Order', type: 'request', request: getOrderReq },
      ],
    },
  ];

  const steps = [
    {
      stepId: 'step_1',
      enabled: true,
      collectionId: 'col_auth',
      itemId: 'req_auth',
      fallbackName: 'Get Token',
      fallbackMethod: 'POST',
      fallbackPath: 'Auth / Get Token',
      expectedStatus: '200',
      onError: 'stop',
      extractors: [
        {
          id: 'ext_tok',
          enabled: true,
          source: 'body_json',
          expression: 'data.access_token',
          targetVar: 'token',
          required: true,
          isSecret: true,
          saveToEnvironment: true,
        },
        {
          id: 'ext_uid',
          enabled: true,
          source: 'body_json',
          expression: 'data.user.id',
          targetVar: 'userId',
          required: true,
          isSecret: false,
        },
      ],
    },
    {
      stepId: 'step_2',
      enabled: true,
      collectionId: 'col_orders',
      itemId: 'req_create',
      fallbackName: 'Create Order',
      fallbackMethod: 'POST',
      fallbackPath: 'Orders / Create Order',
      expectedStatus: '201',
      onError: 'stop',
      extractors: [
        {
          id: 'ext_oid',
          enabled: true,
          source: 'body_json',
          expression: 'order.id',
          targetVar: 'orderId',
          required: true,
          isSecret: false,
        },
      ],
    },
    {
      stepId: 'step_3',
      enabled: true,
      collectionId: 'col_orders',
      itemId: 'req_get',
      fallbackName: 'Get Order',
      fallbackMethod: 'GET',
      fallbackPath: 'Orders / Get Order',
      expectedStatus: '200',
      onError: 'stop',
      extractors: [],
      override: {
        params: [{ id: 'p_note', key: 'note', value: 'verified-chain', enabled: true }],
      },
    },
  ];

  // 1. Run up to step_2 (Partial Run: up_to)
  const upToReport = await new Promise((resolve, reject) => {
    chainedRunner
      .startChainedRun({
        tabId: 'tab_chain_1',
        chainId: 'chain_e2e',
        title: 'Checkout E2E',
        sourceType: 'chain',
        sourceId: 'chain_e2e',
        steps,
        collections,
        runMode: 'up_to',
        anchorStepId: 'step_2',
        config: perfLaunch.createDefaultChainedRunnerConfig(),
        initialEnvironmentVariables: {},
        adapter: mock.adapter,
        onUpdate: () => {},
        onFinish: resolve,
      })
      .then((res) => {
        if (!res.started) reject(new Error(res.error));
      })
      .catch(reject);
  });

  assert.equal(upToReport.status, 'completed');
  assert.equal(upToReport.totalStepsExecuted, 2);
  assert.equal(upToReport.steps[1].stepId, 'step_2');

  // 2. Run from step_3 reusing snapshot captured by upToReport!
  const resumedReport = await new Promise((resolve, reject) => {
    chainedRunner
      .startChainedRun({
        tabId: 'tab_chain_1',
        chainId: 'chain_e2e',
        title: 'Checkout E2E',
        sourceType: 'chain',
        sourceId: 'chain_e2e',
        steps,
        collections,
        runMode: 'from',
        anchorStepId: 'step_3',
        sourceReportId: upToReport.id,
        config: perfLaunch.createDefaultChainedRunnerConfig(),
        initialEnvironmentVariables: {},
        adapter: mock.adapter,
        onUpdate: () => {},
        onFinish: resolve,
      })
      .then((res) => {
        if (!res.started) reject(new Error(res.error));
      })
      .catch(reject);
  });

  assert.equal(resumedReport.status, 'completed');
  assert.equal(resumedReport.totalStepsExecuted, 1);
  assert.equal(resumedReport.steps[0].stepId, 'step_3');
  assert.equal(resumedReport.steps[0].httpStatus, 200);
  const step3Ex = chainSessionStore.getChainedCapturedExchange(resumedReport.id, resumedReport.steps[0].id);
  assert.equal(JSON.parse(step3Ex.responseBody).queryNote, 'verified-chain');

  // 3. Full 3-step run + secret redaction + opt-in env commit
  const committedEnv = {};
  const fullReport = await new Promise((resolve, reject) => {
    chainedRunner
      .startChainedRun({
        tabId: 'tab_chain_1',
        chainId: 'chain_e2e',
        title: 'Checkout E2E',
        sourceType: 'chain',
        sourceId: 'chain_e2e',
        steps,
        collections,
        config: perfLaunch.createDefaultChainedRunnerConfig(),
        initialEnvironmentVariables: {},
        adapter: mock.adapter,
        onCommitEnvironmentUpdates: (updates) => {
          Object.assign(committedEnv, updates);
          return Object.keys(updates);
        },
        onUpdate: () => {},
        onFinish: resolve,
      })
      .then((res) => {
        if (!res.started) reject(new Error(res.error));
      })
      .catch(reject);
  });

  assert.equal(fullReport.status, 'completed');
  assert.equal(fullReport.stepsPassed, 3);
  assert.equal(fullReport.testsPassed, 1);
  assert.equal(committedEnv.token, 'tok_secret_abc123');
  assert.equal(committedEnv.userId, undefined);

  const tokenTrace = fullReport.steps[0].extractedOutputs.find((o) => o.key === 'token');
  assert.equal(tokenTrace.value, '[REDACTED]');
  assert.equal(
    chainSessionStore.getChainedSessionSecret(fullReport.id, fullReport.steps[0].id, 'token'),
    'tok_secret_abc123'
  );

  const exportedJson = chainReportExporter.exportChainedReportJson(fullReport);
  const exportedHtml = chainReportExporter.exportChainedReportHtml(fullReport);
  assert.equal(exportedJson.includes('tok_secret_abc123'), false);
  assert.equal(exportedHtml.includes('tok_secret_abc123'), false);

  await perfStorage.saveChainedReport('offline:ws_chain_test', fullReport);
  const stored = await perfStorage.listChainedReports('offline:ws_chain_test');
  assert.equal(stored.length, 1);
  assert.equal(JSON.stringify(stored[0]).includes('tok_secret_abc123'), false);
  assert.equal(stored[0].steps[0].hasCapturedExchange, false);
});

test('chainedRunner: fail-fast stops on missing required extractor and onError=continue proceeds', async () => {
  const { chainedRunner, perfLaunch } = loadChainedModules();
  const mock = createMockApiAdapter();
  const baseUrl = 'https://api.example.com';

  const req1 = makeReq({ id: 'r1', name: 'Auth', method: 'POST', url: `${baseUrl}/auth/token` });
  const reqFail = makeReq({ id: 'rf', name: 'Fail500', method: 'GET', url: `${baseUrl}/fail-500` });
  const collections = [
    {
      id: 'c1',
      name: 'API',
      items: [
        { id: 'r1', name: 'Auth', type: 'request', request: req1 },
        { id: 'rf', name: 'Fail500', type: 'request', request: reqFail },
      ],
    },
  ];

  // Fail-fast on missing required extractor
  const ffReport = await new Promise((resolve, reject) => {
    chainedRunner
      .startChainedRun({
        tabId: 'tab_ff',
        title: 'Fail Fast Test',
        sourceType: 'chain',
        sourceId: 'chain_ff',
        steps: [
          {
            stepId: 's1',
            enabled: true,
            collectionId: 'c1',
            itemId: 'r1',
            fallbackName: 'Auth',
            fallbackMethod: 'POST',
            fallbackPath: 'API / Auth',
            onError: 'stop',
            extractors: [
              {
                id: 'e_missing',
                enabled: true,
                source: 'body_json',
                expression: 'data.nonexistent_field',
                targetVar: 'missingVar',
                required: true,
                isSecret: false,
              },
            ],
          },
          {
            stepId: 's2',
            enabled: true,
            collectionId: 'c1',
            itemId: 'r1',
            fallbackName: 'Auth 2',
            fallbackMethod: 'POST',
            fallbackPath: 'API / Auth',
            onError: 'stop',
            extractors: [],
          },
        ],
        collections,
        config: perfLaunch.createDefaultChainedRunnerConfig(),
        initialEnvironmentVariables: {},
        adapter: mock.adapter,
        onUpdate: () => {},
        onFinish: resolve,
      })
      .then((res) => {
        if (!res.started) reject(new Error(res.error));
      })
      .catch(reject);
  });

  assert.equal(ffReport.status, 'failed');
  assert.equal(ffReport.stepsFailed, 1);
  assert.equal(ffReport.stepsSkipped, 1);
  assert.equal(ffReport.steps[1].status, 'skipped');

  // Continue on error: step 1 gets HTTP 500 with onError='continue', step 2 still executes and passes
  const contReport = await new Promise((resolve, reject) => {
    chainedRunner
      .startChainedRun({
        tabId: 'tab_cont',
        title: 'Continue Test',
        sourceType: 'chain',
        sourceId: 'chain_cont',
        steps: [
          {
            stepId: 's_fail',
            enabled: true,
            collectionId: 'c1',
            itemId: 'rf',
            fallbackName: 'Fail500',
            fallbackMethod: 'GET',
            fallbackPath: 'API / Fail500',
            onError: 'continue',
            extractors: [],
          },
          {
            stepId: 's_ok',
            enabled: true,
            collectionId: 'c1',
            itemId: 'r1',
            fallbackName: 'Auth',
            fallbackMethod: 'POST',
            fallbackPath: 'API / Auth',
            onError: 'stop',
            extractors: [],
          },
        ],
        collections,
        config: perfLaunch.createDefaultChainedRunnerConfig(),
        initialEnvironmentVariables: {},
        adapter: mock.adapter,
        onUpdate: () => {},
        onFinish: resolve,
      })
      .then((res) => {
        if (!res.started) reject(new Error(res.error));
      })
      .catch(reject);
  });

  assert.equal(contReport.stepsFailed, 1);
  assert.equal(contReport.stepsPassed, 1);
  assert.equal(contReport.stepsSkipped, 0);
});

test('chainStorage: scoped CRUD, JSON export/import round-trip, and offline cleanup isolation', async () => {
  const { chainStorage, perfLaunch, examples } = loadChainedModules();

  const chain = {
    id: 'chain_demo_1',
    name: 'Auth & Order Flow',
    version: 1,
    steps: [
      {
        stepId: 'step_a',
        enabled: true,
        collectionId: 'col_1',
        itemId: 'req_1',
        fallbackName: 'Login',
        fallbackMethod: 'POST',
        fallbackPath: 'Auth / Login',
        onError: 'stop',
        extractors: [
          {
            id: 'ext_1',
            enabled: true,
            source: 'body_json',
            expression: 'data.token',
            targetVar: 'token',
            required: true,
            isSecret: true,
          },
        ],
      },
    ],
    config: {
      ...perfLaunch.createDefaultChainedRunnerConfig(),
      initialVariables: [
        { id: 'iv1', key: 'api_secret', value: 'super-secret-value', enabled: true },
        { id: 'iv2', key: 'region', value: 'ap-southeast-1', enabled: true },
      ],
    },
    createdAt: 1000,
    updatedAt: 1000,
  };

  await chainStorage.saveSavedChain('offline:ws_alpha', chain);
  await chainStorage.saveSavedChain('cloud:https://api.example.com:usr1:workspace:ws1', {
    ...chain,
    id: 'chain_cloud_1',
    name: 'Cloud Scoped Chain',
  });

  const alphaList = await chainStorage.listSavedChains('offline:ws_alpha');
  assert.equal(alphaList.length, 1);
  assert.equal(alphaList[0].name, 'Auth & Order Flow');

  // Export strips sensitive initial variable values by default
  const exported = chainStorage.exportSavedChainJson(alphaList[0]);
  assert.equal(exported.includes('super-secret-value'), false);
  assert.equal(exported.includes('ap-southeast-1'), true);

  const imported = chainStorage.parseImportedChainJson(exported);
  assert.equal(imported.ok, true);
  assert.notEqual(imported.chain.id, alphaList[0].id);
  assert.equal(imported.chain.steps.length, 1);
  assert.equal(imported.chain.steps[0].extractors[0].targetVar, 'token');

  // Offline workspace deletion clears offline chains, preserving cloud-scoped chains
  examples.triggerOfflinePerfCleanup('ws_alpha');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await chainStorage.listSavedChains('offline:ws_alpha')).length, 0);
  assert.equal(
    (await chainStorage.listSavedChains('cloud:https://api.example.com:usr1:workspace:ws1')).length,
    1
  );
});

test('chainControlFlow: operators, ALL/ANY, run_if/skip_if, secret masking, and backoff math', () => {
  const { chainControlFlow } = loadChainedModules();

  const vars = {
    role: 'admin',
    amount: '250',
    minAmount: '100',
    access_token: 'tok_super_secret',
    code: 'INV-2026-99',
  };
  const secretKeys = new Set(['access_token']);

  // run_if ALL passes
  const r1 = chainControlFlow.evaluateStepCondition(
    {
      enabled: true,
      mode: 'run_if',
      combinator: 'all',
      onNotRun: 'skip_continue',
      rules: [
        { id: 'c1', variable: '{{role}}', operator: 'equals', expectedValue: 'admin' },
        { id: 'c2', variable: 'amount', operator: 'gt', expectedValue: '{{minAmount}}' },
        { id: 'c3', variable: 'code', operator: 'matches_regex', expectedValue: '^INV-\\d{4}-\\d+$' },
      ],
    },
    vars,
    secretKeys
  );
  assert.equal(r1.shouldRun, true);

  // skip_if ANY triggers Early Exit and redacts secret values in diagnostic reason
  const r2 = chainControlFlow.evaluateStepCondition(
    {
      enabled: true,
      mode: 'skip_if',
      combinator: 'any',
      onNotRun: 'stop_cleanly',
      rules: [
        { id: 'c4', variable: 'access_token', operator: 'exists' },
      ],
    },
    vars,
    secretKeys
  );
  assert.equal(r2.shouldRun, false);
  assert.equal(r2.action, 'stop_cleanly');
  assert.equal(r2.reason.includes('tok_super_secret'), false);
  assert.equal(r2.reason.includes('[REDACTED]'), true);

  // Fixed vs exponential backoff math
  assert.equal(
    chainControlFlow.computeRetryDelayMs({ enabled: true, mode: 'on_error', maxAttempts: 5, intervalMs: 500, backoff: 'fixed' }, 3),
    500
  );
  assert.equal(
    chainControlFlow.computeRetryDelayMs(
      { enabled: true, mode: 'on_error', maxAttempts: 5, intervalMs: 500, backoff: 'exponential', maxIntervalMs: 1500 },
      1
    ),
    500
  );
  assert.equal(
    chainControlFlow.computeRetryDelayMs(
      { enabled: true, mode: 'on_error', maxAttempts: 5, intervalMs: 500, backoff: 'exponential', maxIntervalMs: 1500 },
      2
    ),
    1000
  );
  assert.equal(
    chainControlFlow.computeRetryDelayMs(
      { enabled: true, mode: 'on_error', maxAttempts: 5, intervalMs: 500, backoff: 'exponential', maxIntervalMs: 1500 },
      3
    ),
    1500
  );
});

test('chainedRunner Phase 2: Conditional skip_continue & stop_cleanly (Early Exit)', async () => {
  const { chainedRunner, perfLaunch } = loadChainedModules();
  const mock = createMockApiAdapter();
  const baseUrl = 'https://api.example.com';

  const authReq = makeReq({ id: 'r_auth', name: 'Auth', method: 'POST', url: `${baseUrl}/auth/token` });
  const collections = [
    {
      id: 'col_c',
      name: 'Flow',
      items: [{ id: 'r_auth', name: 'Auth', type: 'request', request: authReq }],
    },
  ];

  // Scenario A: Step 2 skipped via skip_continue, Step 3 still executes, chain completes
  const skipContinueReport = await new Promise((resolve, reject) => {
    chainedRunner
      .startChainedRun({
        tabId: 'tab_cond_1',
        title: 'Skip Continue',
        sourceType: 'chain',
        sourceId: 'chain_cond_1',
        steps: [
          {
            stepId: 'st1',
            enabled: true,
            collectionId: 'col_c',
            itemId: 'r_auth',
            fallbackName: 'Step 1',
            fallbackMethod: 'POST',
            fallbackPath: 'Flow / Auth',
            onError: 'stop',
            extractors: [
              { id: 'e1', enabled: true, source: 'body_json', expression: 'data.user.id', targetVar: 'uid', required: true, isSecret: false },
            ],
          },
          {
            stepId: 'st2',
            enabled: true,
            collectionId: 'col_c',
            itemId: 'r_auth',
            fallbackName: 'Step 2 (Conditional)',
            fallbackMethod: 'POST',
            fallbackPath: 'Flow / Auth',
            onError: 'stop',
            extractors: [],
            condition: {
              enabled: true,
              mode: 'run_if',
              combinator: 'all',
              onNotRun: 'skip_continue',
              rules: [{ id: 'cr1', variable: 'uid', operator: 'equals', expectedValue: 'usr_other' }],
            },
          },
          {
            stepId: 'st3',
            enabled: true,
            collectionId: 'col_c',
            itemId: 'r_auth',
            fallbackName: 'Step 3',
            fallbackMethod: 'POST',
            fallbackPath: 'Flow / Auth',
            onError: 'stop',
            extractors: [],
          },
        ],
        collections,
        config: perfLaunch.createDefaultChainedRunnerConfig(),
        initialEnvironmentVariables: {},
        adapter: mock.adapter,
        onUpdate: () => {},
        onFinish: resolve,
      })
      .then((r) => {
        if (!r.started) reject(new Error(r.error));
      })
      .catch(reject);
  });

  assert.equal(skipContinueReport.status, 'completed');
  assert.equal(skipContinueReport.stepsPassed, 2);
  assert.equal(skipContinueReport.stepsSkipped, 1);
  assert.equal(skipContinueReport.steps[1].status, 'skipped');
  assert.match(skipContinueReport.steps[1].skippedReason, /Run If not met/);

  // Scenario B: Step 2 triggers Early Exit (stop_cleanly) -> Step 3 skipped, report status is still COMPLETED
  const earlyExitReport = await new Promise((resolve, reject) => {
    chainedRunner
      .startChainedRun({
        tabId: 'tab_cond_2',
        title: 'Early Exit',
        sourceType: 'chain',
        sourceId: 'chain_cond_2',
        steps: [
          {
            stepId: 'e_st1',
            enabled: true,
            collectionId: 'col_c',
            itemId: 'r_auth',
            fallbackName: 'Step 1',
            fallbackMethod: 'POST',
            fallbackPath: 'Flow / Auth',
            onError: 'stop',
            extractors: [
              { id: 'e2', enabled: true, source: 'body_json', expression: 'data.user.id', targetVar: 'uid', required: true, isSecret: false },
            ],
          },
          {
            stepId: 'e_st2',
            enabled: true,
            collectionId: 'col_c',
            itemId: 'r_auth',
            fallbackName: 'Step 2 (Early Exit)',
            fallbackMethod: 'POST',
            fallbackPath: 'Flow / Auth',
            onError: 'stop',
            extractors: [],
            condition: {
              enabled: true,
              mode: 'skip_if',
              combinator: 'all',
              onNotRun: 'stop_cleanly',
              rules: [{ id: 'cr2', variable: 'uid', operator: 'equals', expectedValue: 'usr_42' }],
            },
          },
          {
            stepId: 'e_st3',
            enabled: true,
            collectionId: 'col_c',
            itemId: 'r_auth',
            fallbackName: 'Step 3 (Should Skip)',
            fallbackMethod: 'POST',
            fallbackPath: 'Flow / Auth',
            onError: 'stop',
            extractors: [],
          },
        ],
        collections,
        config: perfLaunch.createDefaultChainedRunnerConfig(),
        initialEnvironmentVariables: {},
        adapter: mock.adapter,
        onUpdate: () => {},
        onFinish: resolve,
      })
      .then((r) => {
        if (!r.started) reject(new Error(r.error));
      })
      .catch(reject);
  });

  assert.equal(earlyExitReport.status, 'completed');
  assert.equal(earlyExitReport.stepsPassed, 1);
  assert.equal(earlyExitReport.stepsSkipped, 2);
  assert.equal(earlyExitReport.steps[1].earlyExitTriggered, true);
  assert.ok(earlyExitReport.earlyExitReason);
});

test('chainedRunner Phase 2: Retry on_error, Poll Until match, Poll Early Fail, and storage/HTML export', async () => {
  const { chainedRunner, chainStorage, chainReportExporter, perfLaunch } = loadChainedModules();

  let flakyCalls = 0;
  let pollCalls = 0;
  let earlyFailPollCalls = 0;
  let preScriptCalls = 0;
  let postScriptCalls = 0;

  const customAdapter = {
    platformId: 'web',
    hasHostPermission: async () => true,
    requestHostPermission: async () => true,
    transport: {
      fetch: async (rawUrl) => {
        const p = new URL(rawUrl).pathname;
        if (p === '/flaky') {
          flakyCalls += 1;
          if (flakyCalls < 3) {
            return new Response(JSON.stringify({ err: 'busy' }), {
              status: 503,
              statusText: 'Service Unavailable',
              headers: { 'Content-Type': 'application/json' },
            });
          }
          return new Response(JSON.stringify({ ok: true, jobId: 'job_77' }), {
            status: 200,
            statusText: 'OK',
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (p === '/job/job_77') {
          pollCalls += 1;
          const status = pollCalls === 1 ? 'PENDING' : pollCalls === 2 ? 'PROCESSING' : 'COMPLETED';
          return new Response(JSON.stringify({ data: { status, resultCode: 'OK-99' } }), {
            status: 200,
            statusText: 'OK',
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (p === '/job/fail-fast') {
          earlyFailPollCalls += 1;
          const status = earlyFailPollCalls === 1 ? 'PENDING' : 'FAILED';
          return new Response(JSON.stringify({ data: { status } }), {
            status: 200,
            statusText: 'OK',
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response('{}', { status: 404 });
      },
      classifyError: async (e) => ({ category: 'other', detail: String(e) }),
    },
    scriptExecutor: {
      execute: async (input) => {
        if (input.script === 'PRE_FLAKY') preScriptCalls += 1;
        if (input.script === 'POST_FLAKY') postScriptCalls += 1;
        return runMockScriptExecutor({
          ...input,
          script: input.script === 'POST_FLAKY' ? `pm.test('final ok', () => { if (pm.response.code !== 200) throw new Error('fail'); });` : '',
        });
      },
    },
  };

  const flakyReq = makeReq({
    id: 'r_flaky',
    name: 'Flaky Job Start',
    method: 'POST',
    url: 'https://api.example.com/flaky',
    preRequestScript: 'PRE_FLAKY',
    postResponseScript: 'POST_FLAKY',
  });
  const pollReq = makeReq({
    id: 'r_poll',
    name: 'Poll Job Status',
    method: 'GET',
    url: 'https://api.example.com/job/{{jobId}}',
  });
  const earlyFailReq = makeReq({
    id: 'r_ef',
    name: 'Poll Early Fail',
    method: 'GET',
    url: 'https://api.example.com/job/fail-fast',
  });

  const collections = [
    {
      id: 'col_jobs',
      name: 'Jobs',
      items: [
        { id: 'r_flaky', name: 'Flaky Job Start', type: 'request', request: flakyReq },
        { id: 'r_poll', name: 'Poll Job Status', type: 'request', request: pollReq },
        { id: 'r_ef', name: 'Poll Early Fail', type: 'request', request: earlyFailReq },
      ],
    },
  ];

  const steps = [
    {
      stepId: 's_flaky',
      enabled: true,
      collectionId: 'col_jobs',
      itemId: 'r_flaky',
      fallbackName: 'Flaky Job Start',
      fallbackMethod: 'POST',
      fallbackPath: 'Jobs / Flaky',
      onError: 'stop',
      extractors: [
        { id: 'ex_j', enabled: true, source: 'body_json', expression: 'jobId', targetVar: 'jobId', required: true, isSecret: false },
      ],
      retry: {
        enabled: true,
        mode: 'on_error',
        maxAttempts: 4,
        intervalMs: 10,
        backoff: 'exponential',
        maxIntervalMs: 50,
      },
    },
    {
      stepId: 's_poll',
      enabled: true,
      collectionId: 'col_jobs',
      itemId: 'r_poll',
      fallbackName: 'Poll Job Status',
      fallbackMethod: 'GET',
      fallbackPath: 'Jobs / Poll',
      onError: 'stop',
      extractors: [
        { id: 'ex_rc', enabled: true, source: 'body_json', expression: 'data.resultCode', targetVar: 'resultCode', required: true, isSecret: false },
      ],
      retry: {
        enabled: true,
        mode: 'poll_until',
        maxAttempts: 5,
        intervalMs: 10,
        backoff: 'fixed',
        pollUntil: { source: 'body_json', expression: 'data.status', operator: 'equals', expectedValue: 'COMPLETED' },
        failIf: { enabled: true, source: 'body_json', expression: 'data.status', operator: 'equals', expectedValue: 'FAILED' },
      },
    },
  ];

  const report = await new Promise((resolve, reject) => {
    chainedRunner
      .startChainedRun({
        tabId: 'tab_retry_1',
        title: 'Retry & Poll Flow',
        sourceType: 'chain',
        sourceId: 'chain_retry_1',
        steps,
        collections,
        config: perfLaunch.createDefaultChainedRunnerConfig(),
        initialEnvironmentVariables: {},
        adapter: customAdapter,
        onUpdate: () => {},
        onFinish: resolve,
      })
      .then((r) => {
        if (!r.started) reject(new Error(r.error));
      })
      .catch(reject);
  });

  assert.equal(report.status, 'completed');
  assert.equal(report.stepsPassed, 2);
  // Step 1 retried 2x and passed on attempt 3; pre-script ran 3x, post-script ran ONCE
  assert.equal(report.steps[0].attempts, 3);
  assert.equal(report.steps[0].attemptHistory.length, 3);
  assert.equal(preScriptCalls, 3);
  assert.equal(postScriptCalls, 1);
  assert.equal(report.testsPassed, 1);

  // Step 2 polled 3x until COMPLETED and extracted final resultCode
  assert.equal(report.steps[1].attempts, 3);
  assert.equal(report.steps[1].attemptHistory.length, 3);
  assert.equal(report.steps[1].extractedOutputs.find((o) => o.key === 'resultCode').value, 'OK-99');

  // HTML export contains Attempt History
  const html = chainReportExporter.exportChainedReportHtml(report);
  assert.match(html, /Attempt History/);
  assert.match(html, /3 attempts/);

  // Poll Early Fail stops on attempt 2 (instead of running all 6 attempts)
  const earlyFailReport = await new Promise((resolve, reject) => {
    chainedRunner
      .startChainedRun({
        tabId: 'tab_retry_2',
        title: 'Early Fail Poll',
        sourceType: 'chain',
        sourceId: 'chain_retry_2',
        steps: [
          {
            stepId: 's_ef',
            enabled: true,
            collectionId: 'col_jobs',
            itemId: 'r_ef',
            fallbackName: 'Poll Early Fail',
            fallbackMethod: 'GET',
            fallbackPath: 'Jobs / Fail',
            onError: 'stop',
            extractors: [],
            retry: {
              enabled: true,
              mode: 'poll_until',
              maxAttempts: 6,
              intervalMs: 10,
              backoff: 'fixed',
              pollUntil: { source: 'body_json', expression: 'data.status', operator: 'equals', expectedValue: 'COMPLETED' },
              failIf: { enabled: true, source: 'body_json', expression: 'data.status', operator: 'equals', expectedValue: 'FAILED' },
            },
          },
        ],
        collections,
        config: perfLaunch.createDefaultChainedRunnerConfig(),
        initialEnvironmentVariables: {},
        adapter: customAdapter,
        onUpdate: () => {},
        onFinish: resolve,
      })
      .then((r) => {
        if (!r.started) reject(new Error(r.error));
      })
      .catch(reject);
  });

  assert.equal(earlyFailReport.status, 'failed');
  assert.equal(earlyFailPollCalls, 2);
  assert.equal(earlyFailReport.steps[0].attempts, 2);
  assert.equal(earlyFailReport.steps[0].attemptHistory[1].outcome, 'early_failed');

  // Storage round-trip preserves condition & retry definitions cleanly
  const exported = chainStorage.exportSavedChainJson({
    id: 'ch_p2',
    name: 'Phase 2 Chain',
    version: 1,
    steps,
    config: perfLaunch.createDefaultChainedRunnerConfig(),
    createdAt: 1,
    updatedAt: 1,
  });
  const imported = chainStorage.parseImportedChainJson(exported);
  assert.equal(imported.ok, true);
  assert.equal(imported.chain.steps[0].retry.backoff, 'exponential');
  assert.equal(imported.chain.steps[1].retry.pollUntil.expectedValue, 'COMPLETED');
  assert.equal(imported.chain.steps[1].retry.failIf.enabled, true);
});
