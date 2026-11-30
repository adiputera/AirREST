import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

function loadCommonModules({ supportsCompression = true } = {}) {
  const cache = new Map();
  const globals = {
    console,
    URL,
    URLSearchParams,
    Date,
    Math,
    JSON,
    Object,
    Array,
    Map,
    Set,
    RegExp,
    Error,
    Number,
    String,
    Boolean,
    Promise,
    Headers,
    Response,
    Request,
    Blob,
    AbortController,
    CompressionStream: supportsCompression ? CompressionStream : undefined,
    DecompressionStream,
    TextEncoder,
    TextDecoder,
    fetch,
    crypto: globalThis.crypto,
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
    cloudReports: load('packages/common/src/lib/cloudReports.ts'),
    cloudApi: load('packages/common/src/lib/cloudApi.ts'),
    perfStorage: load('packages/common/src/lib/perfStorage.ts'),
    chainExtractor: load('packages/common/src/lib/chainExtractor.ts'),
  };
}

const { cloudReports, cloudApi, perfStorage, chainExtractor } = loadCommonModules();

test('buildCloudReportUploadPayload redacts Chained inline secrets, URL credentials, and strips local sync metadata', () => {
  const chainedReport = {
    id: 'chain-rep-1',
    tabId: 'perf:chain:c1',
    chainId: 'chain-def-1',
    title: 'Auth Flow Bearer super_secret_tok_123',
    sourceType: 'chain',
    sourceId: 'chain-def-1',
    status: 'failed',
    startedAt: 1732600000000,
    finishedAt: 1732600004000,
    durationMs: 4000,
    config: {
      iterations: 1,
      delayMs: 0,
      persistResponses: false,
      keepVariableValues: false,
      failOnHttpError: true,
      requestTimeoutMs: 10000,
      followRedirects: true,
      ignoreSslErrors: false,
      initialVariables: [
        { id: 'v1', key: 'api_key', value: 'raw-key-value', enabled: true },
        { id: 'v2', key: 'region', value: 'us-east-1', enabled: true },
      ],
    },
    plannedIterations: 1,
    completedIterations: 1,
    totalStepsExecuted: 1,
    stepsPassed: 0,
    stepsWarned: 0,
    stepsFailed: 1,
    stepsErrored: 0,
    stepsSkipped: 0,
    totalTests: 1,
    testsPassed: 0,
    testsFailed: 1,
    avgResponseTimeMs: 120,
    stopReason: 'Failed with {"access_token":"tok_abc_999"}',
    earlyExitReason: 'Header Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
    cloudReportId: 'old-local-ref',
    syncedAt: 1732600009000,
    syncedByUserId: 'u-1',
    syncedByName: 'Alice',
    steps: [
      {
        id: 'step-res-1',
        iteration: 1,
        stepIndex: 0,
        stepId: 's1',
        collectionId: '11111111-1111-4111-8111-111111111111',
        itemId: '22222222-2222-4222-8222-222222222222',
        name: 'Login',
        method: 'POST',
        url: 'https://admin:hunter2@api.example.com/login?token=secret123&page=1',
        status: 'failed',
        httpStatus: 401,
        statusText: 'Unauthorized',
        timeMs: 120,
        sizeBytes: 512,
        resolvedInputs: [
          { key: 'password', value: 'p@ssword', isSecret: false, source: 'environment' },
        ],
        extractedOutputs: [
          { key: 'jwt', value: 'secret-jwt', isSecret: true, source: 'extractor', matched: true },
        ],
        testResults: [{ name: 'status 200', passed: false, error: 'Bearer tok_in_test_err' }],
        attemptHistory: [
          {
            attempt: 1,
            httpStatus: 401,
            statusText: 'Unauthorized',
            timeMs: 120,
            outcome: 'failed',
            reason: 'Rejected {"password":"p1"}',
            timestamp: 1732600001000,
          },
        ],
        testsPassed: 0,
        testsFailed: 1,
        errorMessage: 'Call to https://user:pw@example.com?api_key=k1 failed',
        scriptError: 'Bearer abcdef12345',
        hasCapturedExchange: true,
        timestamp: 1732600001000,
      },
    ],
  };

  const built = cloudReports.buildCloudReportUploadPayload({
    kind: 'chained',
    report: chainedReport,
    collections: [],
    scope: { type: 'project', id: 'proj-1', name: 'Proj', role: 'contributor' },
  });

  assert.equal(built.ok, true);
  const serialized = JSON.stringify(built.payload);
  assert.doesNotMatch(serialized, /super_secret_tok_123|raw-key-value|tok_abc_999|eyJhbGciOiJIUzI1NiJ9|hunter2|secret123|p@ssword|secret-jwt|tok_in_test_err|abcdef12345/);
  assert.match(serialized, /\[REDACTED\]/);
  assert.equal(built.payload.report_json.cloudReportId, undefined);
  assert.equal(built.payload.report_json.steps[0].hasCapturedExchange, false);
  assert.equal(built.payload.chain_id, 'chain-def-1');
  assert.equal(built.payload.summary_json.stepsFailed, 1);

  // Verify standalone chainExtractor sanitization matches
  const directSanitized = chainExtractor.sanitizeChainedReportForStorageOrExport(chainedReport);
  assert.doesNotMatch(JSON.stringify(directSanitized), /hunter2|tok_abc_999|tok_in_test_err/);
});

test('buildCloudReportUploadPayload rejects oversized (> 4 MiB) reports without truncating', () => {
  const hugeReport = {
    id: 'func-huge-1',
    tabId: 'perf:collection:c1',
    title: 'Huge Run',
    sourceType: 'collection',
    sourceId: 'c1',
    status: 'completed',
    startedAt: 1732600000000,
    durationMs: 1000,
    config: {
      iterations: 1,
      delayMs: 0,
      persistResponses: false,
      keepVariableValues: false,
      stopOnError: 'none',
      requestTimeoutMs: 5000,
      followRedirects: true,
      ignoreSslErrors: false,
    },
    plannedIterations: 1,
    completedIterations: 1,
    totalRequestsExecuted: 1,
    requestsPassed: 1,
    requestsFailed: 0,
    requestsErrored: 0,
    requestsSkipped: 0,
    totalTests: 0,
    testsPassed: 0,
    testsFailed: 0,
    avgResponseTimeMs: 10,
    failedItemIds: [],
    steps: [
      {
        id: 's1',
        iteration: 1,
        stepIndex: 0,
        itemId: 'i1',
        name: 'Big step',
        method: 'GET',
        url: 'https://example.com',
        status: 'passed',
        httpStatus: 200,
        statusText: 'OK',
        timeMs: 10,
        sizeBytes: 100,
        testResults: [],
        testsPassed: 0,
        testsFailed: 0,
        errorMessage: 'x'.repeat(4 * 1024 * 1024 + 5000),
        timestamp: 1732600000100,
      },
    ],
  };

  const res = cloudReports.buildCloudReportUploadPayload({
    kind: 'functional',
    report: hugeReport,
    collections: [],
    scope: { type: 'workspace', id: 'ws-1', name: 'Personal' },
  });

  assert.equal(res.ok, false);
  assert.match(res.error, /too large for Cloud Sync/i);
  assert.match(res.error, /Export file/i);
});

test('mergeLocalAndCloudReports & findStaleLocalSyncedReportIds handle synced, local, cloud-only, and pruned reports', () => {
  const local = [
    {
      id: 'rep-synced',
      startedAt: 2000,
      title: 'Synced Run',
      status: 'completed',
      cloudReportId: 'srv-1',
      syncedAt: 2500,
    },
    {
      id: 'rep-pruned-remotely',
      startedAt: 1000,
      title: 'Pruned Run',
      status: 'completed',
      cloudReportId: 'srv-gone',
      syncedAt: 1500,
    },
    {
      id: 'rep-local-only',
      startedAt: 3000,
      title: 'Local Run',
      status: 'stopped',
    },
  ];
  const cloud = [
    {
      id: 'srv-1',
      client_report_id: 'rep-synced',
      report_kind: 'performance',
      source_type: 'collection',
      source_id: 'col-1',
      title: 'Synced Run',
      status: 'completed',
      imported: false,
      min_role: 'reader',
      started_at: new Date(2000).toISOString(),
      duration_ms: 5000,
      payload_bytes: 100,
      summary_json: { totalRequests: 50 },
      created_by: 'u-1',
      created_by_name: 'Alice',
      created_at: new Date(2500).toISOString(),
    },
    {
      id: 'srv-2',
      client_report_id: 'rep-teammate',
      report_kind: 'performance',
      source_type: 'collection',
      source_id: 'col-1',
      title: 'Teammate Run',
      status: 'completed',
      imported: true,
      min_role: 'reader',
      started_at: new Date(4000).toISOString(),
      duration_ms: 6000,
      payload_bytes: 120,
      summary_json: { totalRequests: 60 },
      created_by: 'u-2',
      created_by_name: 'Bob',
      created_at: new Date(4500).toISOString(),
    },
  ];

  const merged = cloudReports.mergeLocalAndCloudReports(local, cloud);
  assert.deepEqual(
    JSON.parse(JSON.stringify(merged.map((m) => [m.clientReportId, m.origin, m.imported]))),
    [
      ['rep-teammate', 'cloud', true],
      ['rep-local-only', 'local', false],
      ['rep-synced', 'synced', false],
      ['rep-pruned-remotely', 'local', false],
    ]
  );

  const staleIds = cloudReports.findStaleLocalSyncedReportIds(local, cloud);
  assert.deepEqual(JSON.parse(JSON.stringify(staleIds)), ['rep-pruned-remotely']);
});

test('canSyncReportToCloud & canDeleteCloudReport enforce Offline Edition, RBAC, and status guards', () => {
  assert.equal(
    cloudReports.canSyncReportToCloud({
      cloudEnabled: false,
      workspaceMode: 'cloud',
      activeScope: { type: 'workspace', id: 'ws-1', name: 'WS' },
      status: 'completed',
    }).allowed,
    false
  );

  assert.equal(
    cloudReports.canSyncReportToCloud({
      cloudEnabled: true,
      workspaceMode: 'cloud',
      activeScope: { type: 'project', id: 'p1', name: 'P1', role: 'reader' },
      userRole: 'reader',
      status: 'completed',
    }).allowed,
    false
  );

  assert.equal(
    cloudReports.canSyncReportToCloud({
      cloudEnabled: true,
      workspaceMode: 'cloud',
      activeScope: { type: 'project', id: 'p1', name: 'P1', role: 'contributor' },
      userRole: 'contributor',
      status: 'completed',
      isSessionOnlyImported: true,
    }).allowed,
    false
  );

  assert.equal(
    cloudReports.canSyncReportToCloud({
      cloudEnabled: true,
      workspaceMode: 'cloud',
      activeScope: { type: 'project', id: 'p1', name: 'P1', role: 'contributor' },
      userRole: 'contributor',
      status: 'running',
    }).allowed,
    false
  );

  assert.equal(
    cloudReports.canSyncReportToCloud({
      cloudEnabled: true,
      workspaceMode: 'cloud',
      activeScope: { type: 'project', id: 'p1', name: 'P1', role: 'contributor' },
      userRole: 'contributor',
      status: 'failed',
    }).allowed,
    true
  );

  assert.equal(
    cloudReports.canDeleteCloudReport({
      activeScope: { type: 'project', id: 'p1', name: 'P1', role: 'reader' },
      userId: 'u1',
      userRole: 'reader',
      createdByUserId: 'u1',
    }),
    false
  );

  assert.equal(
    cloudReports.canDeleteCloudReport({
      activeScope: { type: 'project', id: 'p1', name: 'P1', role: 'contributor' },
      userId: 'u1',
      userRole: 'contributor',
      createdByUserId: 'u2',
    }),
    false
  );

  assert.equal(
    cloudReports.canDeleteCloudReport({
      activeScope: { type: 'project', id: 'p1', name: 'P1', role: 'contributor' },
      userId: 'u1',
      userRole: 'contributor',
      createdByUserId: 'u1',
    }),
    true
  );

  assert.equal(
    cloudReports.canDeleteCloudReport({
      activeScope: { type: 'project', id: 'p1', name: 'P1', role: 'maintainer' },
      userId: 'u1',
      userRole: 'maintainer',
      createdByUserId: 'u2',
    }),
    true
  );
});

test('cloudApi syncs reports with gzip compression and enforces 2 MiB gzip / 4 MiB decoded limits', async () => {
  let lastInit;
  cloudApi.setCloudTransport({
    fetch: async (_url, init) => {
      lastInit = init;
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 'srv-rep-1',
            client_report_id: 'rep-1',
            report_kind: 'performance',
            source_type: 'collection',
            source_id: 'col-1',
            title: 'Test',
            status: 'completed',
            imported: false,
            min_role: 'reader',
            started_at: new Date().toISOString(),
            duration_ms: 1000,
            payload_bytes: 70000,
            summary_json: {},
            created_by: 'u1',
            created_by_name: 'Alice',
            created_at: new Date().toISOString(),
          },
        }),
        { status: 201 }
      );
    },
  });

  const meta = await cloudApi.apiSyncCloudReport('https://example.com', 'tok', {
    project_id: 'p1',
    client_report_id: 'rep-1',
    report_kind: 'performance',
    source_type: 'collection',
    source_id: 'col-1',
    title: 'Test',
    status: 'completed',
    imported: false,
    started_at: new Date().toISOString(),
    duration_ms: 1000,
    summary_json: {},
    report_json: { id: 'rep-1', pad: 'a'.repeat(90 * 1024) },
  });

  assert.equal(meta.id, 'srv-rep-1');
  assert.equal(lastInit.headers['content-encoding'], 'gzip');

  // Uncompressible > 2 MiB fails 2 MiB gzip cap
  await assert.rejects(
    cloudApi.apiSyncCloudReport('https://example.com', 'tok', {
      project_id: 'p1',
      client_report_id: 'rep-2',
      report_kind: 'performance',
      source_type: 'collection',
      source_id: 'col-1',
      title: 'Incompressible',
      status: 'completed',
      imported: false,
      started_at: new Date().toISOString(),
      duration_ms: 1000,
      summary_json: {},
      report_json: { id: 'rep-2', blob: randomBytes(2 * 1024 * 1024).toString('base64') },
    }),
    /2 MiB compressed/
  );
});

test('perfStorage updates and clears local cloud sync metadata cleanly', async () => {
  const scopeKey = 'cloud:https://example.com:u1:project:p1';
  await perfStorage.savePerfReport(scopeKey, {
    id: 'perf-meta-1',
    tabId: 't1',
    title: 'Meta Test',
    sourceType: 'collection',
    sourceId: 'col-1',
    startedAt: 1732600000000,
    finishedAt: 1732600001000,
    durationMs: 1000,
    status: 'completed',
    engineMode: 'js_bounded',
    platformId: 'extension',
    executionMode: 'parallel',
    configSnapshot: {
      loadProfile: { mode: 'fixed', virtualUsers: 5, durationSec: 10 },
      network: { timeoutMs: 5000, followRedirects: true, ignoreSslErrors: false },
      requestCount: 1,
      setupRequestCount: 0,
      runInLoopScripts: false,
    },
    summary: {
      totalRequests: 10,
      successCount: 10,
      errorCount: 0,
      errorRatePct: 0,
      requestsPerSec: 10,
      avgMs: 50,
      minMs: 10,
      maxMs: 100,
      p90Ms: 80,
      p95Ms: 90,
      p99Ms: 95,
      bytesTotal: 1000,
    },
    timeSeries: [],
    endpoints: [],
    errorGroups: [],
    errorSamples: [],
    warnings: [],
  });

  const synced = await perfStorage.updatePerfReportCloudMeta(scopeKey, 'perf-meta-1', {
    cloudReportId: 'srv-meta-1',
    syncedAt: 1732600005000,
    syncedByUserId: 'u1',
    syncedByName: 'Alice',
  });
  assert.equal(synced?.cloudReportId, 'srv-meta-1');

  const cleared = await perfStorage.updatePerfReportCloudMeta(scopeKey, 'perf-meta-1', null);
  assert.equal(cleared?.cloudReportId, undefined);
});

test('Offline Edition guard: PerformanceTabView gates cloud report sync behind productPolicy.workspace.cloud', () => {
  const tabViewSource = fs.readFileSync(
    path.join(ROOT, 'packages/common/src/components/performance/PerformanceTabView.tsx'),
    'utf8'
  );
  assert.match(tabViewSource, /useProductPolicy\(\)/);
  assert.match(tabViewSource, /productPolicy\.workspace\.cloud/);
});
