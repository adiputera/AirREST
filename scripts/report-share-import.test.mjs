import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

function loadModules() {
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
    TextEncoder,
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
    reportShare: load('packages/common/src/lib/reportShare.ts'),
    importBatch: load('packages/common/src/lib/importBatch.ts'),
  };
}

const { reportShare, importBatch } = loadModules();

function makePerfReport(overrides = {}) {
  return {
    id: 'perf-run-1',
    tabId: 'perf:collection:col-1',
    title: 'Orders API — Performance',
    sourceType: 'collection',
    sourceId: 'col-1',
    status: 'completed',
    startedAt: 1732600000000,
    finishedAt: 1732600030000,
    durationMs: 30000,
    engine: 'desktop_native',
    configSnapshot: {
      loadProfile: {
        profile: 'fixed',
        virtualUsers: 20,
        durationSeconds: 30,
        baseLoad: 1,
        thinkTimeMs: 0,
      },
      executionMode: 'sequential',
      setupItemCount: 0,
      runInLoopScripts: false,
      network: {
        requestTimeoutMs: 30000,
        requestTimeoutAuto: true,
        followRedirects: true,
        ignoreSslErrors: false,
      },
    },
    summary: {
      totalRequests: 120,
      totalErrors: 1,
      errorRatePct: 0.83,
      requestsPerSec: 4.0,
      peakRequestsPerSec: 8,
      peakRequestsAtMs: 1732600010000,
      avgMs: 42,
      minMs: 10,
      p90Ms: 80,
      p95Ms: 95,
      p99Ms: 110,
      maxMs: 140,
      bytesReceived: 24576,
    },
    setupResults: [
      {
        requestId: 'setup-1',
        name: 'Auth Login',
        method: 'POST',
        url: 'https://user:supersecret@api.example.com/auth?api_key=abc123&token={{apiToken}}',
        status: 200,
        timeMs: 12,
        success: true,
        updatedVariables: ['apiToken'],
      },
    ],
    endpoints: [
      {
        requestId: 'req-1',
        name: 'List Orders',
        method: 'GET',
        path: 'Orders / List Orders',
        totalRequests: 120,
        errorCount: 1,
        errorRatePct: 0.83,
        requestsPerSec: 4.0,
        maxRequestsPerSec: 8,
        avgMs: 42,
        minMs: 10,
        p90Ms: 80,
        p95Ms: 95,
        p99Ms: 110,
        maxMs: 140,
        bytesReceived: 24576,
      },
    ],
    timeSeries: [
      {
        second: 1,
        timestampMs: 1732600001000,
        virtualUsers: 20,
        requests: 4,
        errors: 0,
        requestsPerSec: 4,
        errorRatePct: 0,
        avgMs: 42,
        p90Ms: 80,
        p95Ms: 95,
        p99Ms: 110,
        minMs: 10,
        maxMs: 140,
      },
    ],
    errorSamples: [
      {
        id: 'err-sample-1',
        timestampMs: 1732600015000,
        requestId: 'req-1',
        requestName: 'List Orders',
        method: 'GET',
        url: 'https://api.example.com/orders?secret=topsecret&limit=10',
        status: 500,
        statusText: 'Internal Server Error',
        category: 'http_5xx',
        message: 'Internal Server Error',
        responseSnippet: 'Authorization: Bearer supersecrettoken123',
        timeMs: 120,
      },
    ],
    ...overrides,
  };
}

function makeFuncReport(overrides = {}) {
  return {
    id: 'func-run-1',
    title: 'Orders API — Runner',
    sourceType: 'folder',
    sourceId: 'fld-1',
    status: 'completed',
    startedAt: 1732600000000,
    finishedAt: 1732600005000,
    durationMs: 5000,
    plannedIterations: 1,
    completedIterations: 1,
    totalRequestsExecuted: 1,
    requestsPassed: 1,
    requestsFailed: 0,
    requestsErrored: 0,
    requestsSkipped: 0,
    totalTests: 2,
    testsPassed: 2,
    testsFailed: 0,
    avgResponseTimeMs: 55,
    totalBytes: 512,
    failedItemIds: [],
    config: {
      iterations: 1,
      delayMs: 0,
      persistResponses: true,
      keepVariableValues: false,
      stopOnError: 'never',
      requestTimeoutMs: 60000,
      followRedirects: true,
      ignoreSslErrors: false,
    },
    steps: [
      {
        stepId: 'step-1',
        iteration: 1,
        itemId: 'req-1',
        name: 'Create Order',
        method: 'POST',
        url: 'https://api.example.com/orders?access_token=secret-jwt-value&dryRun=true',
        status: 'passed',
        httpStatus: 201,
        durationMs: 55,
        responseSizeBytes: 512,
        testResults: [{ name: 'Status is 201', passed: true }],
        hasCapturedExchange: true,
      },
    ],
    ...overrides,
  };
}

const SAMPLE_COLLECTIONS = [
  {
    id: 'col-1',
    name: 'Orders API',
    items: [
      {
        id: 'fld-1',
        type: 'folder',
        name: 'Checkout',
        items: [
          {
            id: 'req-1',
            type: 'request',
            name: 'List Orders',
            request: { id: 'req-1', name: 'List Orders', method: 'GET', url: 'https://api.example.com/orders' },
          },
        ],
      },
    ],
  },
];

test('sanitizeUrlSecrets redacts sensitive credentials and query params while keeping template vars', () => {
  const cleaned = reportShare.sanitizeUrlSecrets(
    'https://admin:hunter2@api.example.com/v1/items?api_key=rawkey&token={{authToken}}&page=2&signature=sig123'
  );
  assert.ok(!cleaned.includes('hunter2'));
  assert.ok(!cleaned.includes('rawkey'));
  assert.ok(!cleaned.includes('sig123'));
  assert.match(cleaned, /page=2/);
  assert.match(cleaned, /\{\{authToken\}\}/);
  assert.match(cleaned, /api_key=%5BREDACTED%5D|api_key=\[REDACTED\]/);
});

test('export & parse shareable bundles preserve provenance metadata and redact secrets', () => {
  const perf = makePerfReport();
  const perfMeta = reportShare.buildSourceMetaFromContext(perf, SAMPLE_COLLECTIONS);
  assert.equal(perfMeta.sourceType, 'collection');
  assert.equal(perfMeta.sourceId, 'col-1');
  assert.equal(perfMeta.sourceCollectionName, 'Orders API');

  const perfJson = reportShare.exportShareablePerformanceReport(perf, perfMeta);
  assert.equal(reportShare.isStrictAirrestReportJson(perfJson), true);
  const parsedPerf = reportShare.parseShareableReportJson(perfJson);
  assert.equal(parsedPerf.error, undefined);
  assert.equal(parsedPerf.kind, 'performance');
  assert.equal(parsedPerf.perfReport.id, 'perf-run-1');
  assert.ok(!parsedPerf.perfReport.setupResults[0].url.includes('supersecret'));
  assert.ok(!parsedPerf.perfReport.setupResults[0].url.includes('abc123'));
  assert.ok(parsedPerf.perfReport.setupResults[0].url.includes('{{apiToken}}'));
  assert.ok(!parsedPerf.perfReport.errorSamples[0].url.includes('topsecret'));
  assert.ok(!parsedPerf.perfReport.errorSamples[0].responseSnippet.includes('supersecrettoken123'));

  const func = makeFuncReport();
  const funcMeta = reportShare.buildSourceMetaFromContext(func, SAMPLE_COLLECTIONS);
  assert.equal(funcMeta.sourceType, 'folder');
  assert.equal(funcMeta.sourceId, 'fld-1');
  assert.equal(funcMeta.sourceCollectionId, 'col-1');
  assert.equal(funcMeta.sourceCollectionName, 'Orders API');
  assert.equal(funcMeta.sourceName, 'Checkout');

  const funcJson = reportShare.exportShareableFunctionalReport(func, funcMeta);
  assert.equal(reportShare.isStrictAirrestReportJson(funcJson), true);
  const parsedFunc = reportShare.parseShareableReportJson(funcJson);
  assert.equal(parsedFunc.error, undefined);
  assert.equal(parsedFunc.kind, 'functional');
  assert.ok(!parsedFunc.funcReport.steps[0].url.includes('secret-jwt-value'));
  assert.equal(parsedFunc.funcReport.steps[0].hasCapturedExchange, false);
});

test('strict report validation rejects Postman collections, environments, and arbitrary JSON', () => {
  const postmanCol = JSON.stringify({
    info: { name: 'Demo', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    item: [],
  });
  const postmanEnv = JSON.stringify({
    name: 'Staging',
    values: [{ key: 'host', value: 'https://api.example.com', enabled: true }],
    _postman_variable_scope: 'environment',
  });

  assert.equal(reportShare.isStrictAirrestReportJson(postmanCol), false);
  assert.equal(reportShare.isStrictAirrestReportJson(postmanEnv), false);
  assert.equal(reportShare.isStrictAirrestReportJson('{"hello":"world"}'), false);
  assert.equal(reportShare.isStrictAirrestReportJson('[1,2,3]'), false);

  assert.ok(reportShare.parseShareableReportJson(postmanCol).error);
  assert.ok(reportShare.parseShareableReportJson(postmanEnv).error);
  assert.ok(reportShare.parseShareableReportJson('{bad json').error);
});

test('3-tier source resolution: exact_id, name_match, unmatched, plus partial cloud hydration candidate', () => {
  // Tier 1: exact folder match
  const exactRes = reportShare.resolveReportSourceTarget(
    {
      sourceType: 'folder',
      sourceId: 'fld-1',
      sourceCollectionId: 'col-1',
      sourceCollectionName: 'Orders API',
      sourceName: 'Checkout',
    },
    SAMPLE_COLLECTIONS
  );
  assert.equal(exactRes.tier, 'exact_id');
  assert.equal(exactRes.targetType, 'folder');
  assert.equal(exactRes.targetId, 'fld-1');

  // Tier 2: name match fallback when UUID changed after Postman Import as Copy
  const copiedCollections = [
    {
      id: 'col-copy-99',
      name: 'Orders API',
      items: [
        {
          id: 'fld-copy-99',
          type: 'folder',
          name: 'Checkout',
          items: [],
        },
      ],
    },
  ];
  const nameRes = reportShare.resolveReportSourceTarget(
    {
      sourceType: 'folder',
      sourceId: 'fld-original-gone',
      sourceCollectionId: 'col-original-gone',
      sourceCollectionName: 'Orders API',
      sourceName: 'Checkout',
    },
    copiedCollections
  );
  assert.equal(nameRes.tier, 'name_match');
  assert.equal(nameRes.targetType, 'folder');
  assert.equal(nameRes.targetId, 'fld-copy-99');

  // Tier 3: missing workspace collection -> unmatched session-only
  const missingRes = reportShare.resolveReportSourceTarget(
    {
      sourceType: 'collection',
      sourceId: 'col-unknown',
      sourceCollectionName: 'Billing Service',
      sourceName: 'Billing Service',
    },
    SAMPLE_COLLECTIONS
  );
  assert.equal(missingRes.tier, 'unmatched');
  assert.match(missingRes.reason, /Billing Service/);

  // Partial collection hydration check
  const partialCols = [{ id: 'col-1', name: 'Orders API', isPartial: true, items: [] }];
  const candidate = reportShare.findPartialCollectionCandidate(
    {
      sourceType: 'folder',
      sourceId: 'fld-1',
      sourceCollectionId: 'col-1',
      sourceCollectionName: 'Orders API',
      sourceName: 'Checkout',
    },
    partialCols
  );
  assert.equal(candidate?.id, 'col-1');
  assert.equal(
    reportShare.findPartialCollectionCandidate(
      { sourceType: 'folder', sourceId: 'fld-1', sourceName: 'Checkout' },
      SAMPLE_COLLECTIONS
    ),
    null
  );
});

test('bindImportedPerformanceReport and bindImportedFunctionalReport support attached copies and session-only mode', () => {
  const attachedPerf = reportShare.bindImportedPerformanceReport(
    makePerfReport(),
    {
      mode: 'attached',
      targetType: 'collection',
      targetId: 'col-99',
      targetCollection: { id: 'col-99', name: 'Orders Copy', items: [] },
      targetName: 'Orders Copy',
    },
    { filename: 'orders.airrest-report.json', forceNewId: true }
  );
  assert.notEqual(attachedPerf.id, 'perf-run-1');
  assert.equal(attachedPerf.tabId, 'perf:collection:col-99');
  assert.equal(attachedPerf.imported, true);
  assert.equal(attachedPerf.importedFilename, 'orders.airrest-report.json');

  const sessionPerf = reportShare.bindImportedPerformanceReport(
    makePerfReport(),
    { mode: 'session_only' },
    { filename: 'shared.airrest-report.json' }
  );
  assert.match(sessionPerf.tabId, /^perf:imported:/);
  assert.equal(sessionPerf.imported, true);

  const attachedFunc = reportShare.bindImportedFunctionalReport(
    makeFuncReport(),
    {
      mode: 'attached',
      targetType: 'collection',
      targetId: 'col-99',
      targetCollection: { id: 'col-99', name: 'Orders Copy', items: [] },
      targetName: 'Orders Copy',
    },
    { forceNewId: true }
  );
  assert.notEqual(attachedFunc.id, 'func-run-1');
  assert.equal(attachedFunc.sourceId, 'col-99');
  assert.equal(attachedFunc.steps[0].hasCapturedExchange, false);
});

test('parseImportBatchFiles handles mixed Postman + report files cleanly regardless of write permissions', () => {
  const perfJson = reportShare.exportShareablePerformanceReport(
    makePerfReport(),
    reportShare.buildSourceMetaFromContext(makePerfReport(), SAMPLE_COLLECTIONS)
  );
  const funcJson = reportShare.exportShareableFunctionalReport(
    makeFuncReport(),
    reportShare.buildSourceMetaFromContext(makeFuncReport(), SAMPLE_COLLECTIONS)
  );
  const postmanCol = JSON.stringify({
    info: { name: 'New API', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    item: [],
  });

  const items = importBatch.parseImportBatchFiles(
    [
      { filename: 'api.postman_collection.json', content: postmanCol },
      { filename: 'orders.airrest-report.json', content: perfJson },
      { filename: 'functional.airrest-report.json', content: funcJson },
    ],
    {
      existingCollections: [],
      existingEnvironments: [],
      canWriteCollection: false,
      canWriteEnvironment: false,
    }
  );

  assert.equal(items.length, 3);
  assert.equal(items[0].type, 'collection');
  assert.equal(items[0].disabled, true);
  assert.equal(items[1].type, 'performance_report');
  assert.equal(items[1].disabled, false);
  assert.equal(items[1].checked, true);
  assert.equal(items[2].type, 'functional_report');
  assert.equal(items[2].disabled, false);
  assert.equal(items[2].checked, true);

  assert.equal(
    importBatch.formatBatchImportSummary({
      collectionsImported: 1,
      environmentsImported: 1,
      reportsImported: 2,
      skipped: 0,
      failed: [],
    }),
    'Imported 1 collection, 1 environment, and 2 reports.'
  );
});

test('UI & store contracts for report share, import modal ordering, session banner, and tab cleanup', () => {
  const storeSrc = fs.readFileSync(path.join(ROOT, 'packages/common/src/store/slices/performanceTabsSlice.ts'), 'utf8');
  const appSrc = fs.readFileSync(path.join(ROOT, 'packages/common/src/App.tsx'), 'utf8');
  const importModalSrc = fs.readFileSync(path.join(ROOT, 'packages/common/src/components/ImportModal.tsx'), 'utf8');
  const tabViewSrc = fs.readFileSync(
    path.join(ROOT, 'packages/common/src/components/performance/PerformanceTabView.tsx'),
    'utf8'
  );
  const toolbarMenusSrc = fs.readFileSync(
    path.join(ROOT, 'packages/common/src/components/performance/ReportToolbarMenus.tsx'),
    'utf8'
  );
  const runnerReportsLocaleSrc = fs.readFileSync(
    path.join(ROOT, 'packages/common/src/i18n/locales/en/runnerReports.ts'),
    'utf8'
  );
  const perfViewSrc = fs.readFileSync(
    path.join(ROOT, 'packages/common/src/components/performance/PerformanceReportView.tsx'),
    'utf8'
  );
  const funcViewSrc = fs.readFileSync(
    path.join(ROOT, 'packages/common/src/components/performance/FunctionalReportView.tsx'),
    'utf8'
  );
  const tabBarSrc = fs.readFileSync(path.join(ROOT, 'packages/common/src/components/TabBar.tsx'), 'utf8');

  assert.match(storeSrc, /!remainingTabsAfterClose\.some\(\(p\) => p\.viewingReportId === closingTab\.viewingReportId\)/);
  assert.match(appSrc, /isStrictAirrestReportJson/);
  assert.match(importModalSrc, /ReportImportResolveModal/);
  assert.match(importModalSrc, /Always process collections and environments before reports/);
  assert.match(tabViewSrc, /downloadShareBundle/);
  assert.match(tabViewSrc, /attachSessionReportToCollection/);
  assert.match(toolbarMenusSrc, /runner\.reports\.menus\.shareBundle/);
  assert.match(toolbarMenusSrc, /runner\.reports\.menus\.importLabelDefault/);
  assert.match(runnerReportsLocaleSrc, /Share \(\.airrest-report\.json\)/);
  assert.match(runnerReportsLocaleSrc, /Import Report \(\.airrest-report\.json\)/);
  assert.match(perfViewSrc, /ReportExportMenu/);
  assert.match(perfViewSrc, /ReportHistoryMenu/);
  assert.match(perfViewSrc, /SessionOnlyReportBanner/);
  assert.match(funcViewSrc, /ReportExportMenu/);
  assert.match(funcViewSrc, /ReportHistoryMenu/);
  assert.match(funcViewSrc, /SessionOnlyReportBanner/);
  assert.match(tabBarSrc, /perfTab\.isSessionOnlyImported/);
});

test('RUN-01/RUN-02/RUN-04: redacts authority/fragment/JSON secrets and sanitizes exported HTML with CSP', () => {
  const { perfReportExporter, functionalReportExporter } = (() => {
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
      TextEncoder,
      TextDecoder,
      crypto: globalThis.crypto,
    };
    const load = (relPath) => {
      const absPath = path.resolve(ROOT, relPath);
      if (cache.has(absPath)) return cache.get(absPath);
      const exports = {};
      cache.set(absPath, exports);
      const source = fs.readFileSync(absPath, 'utf8');
      const compiled = ts.transpileModule(source, {
        fileName: absPath,
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
      }).outputText;
      vm.runInNewContext(compiled, {
        ...globals,
        exports,
        module: { exports },
        require: (id) => (id.startsWith('.') ? load(path.relative(ROOT, path.resolve(path.dirname(absPath), `${id}.ts`))) : {}),
      });
      return exports;
    };
    return {
      perfReportExporter: load('packages/common/src/lib/perfReportExporter.ts'),
      functionalReportExporter: load('packages/common/src/lib/functionalReportExporter.ts'),
    };
  })();

  assert.equal(
    reportShare.sanitizeUrlSecrets('https://alice:p@ss@api.example.com/cb#access_token=fragTok&ok=1'),
    'https://[REDACTED]@api.example.com/cb#access_token=[REDACTED]&ok=1'
  );
  assert.equal(
    reportShare.sanitizeUrlSecrets('https://api.example.com/v1?client_token=secret123&templated={{api_token}}'),
    'https://api.example.com/v1?client_token=[REDACTED]&templated={{api_token}}'
  );

  const leakyPerf = {
    ...makePerfReport(),
    errorSamples: [
      {
        id: 'err-1',
        timestampMs: 1700000001000,
        requestId: 'req-1',
        requestName: 'Checkout <img src=x onerror=alert(1)>',
        method: 'POST',
        url: 'https://user:pass@api.example.com/pay?api_key=supersecret',
        status: 500,
        statusText: 'Err',
        category: 'http_5xx',
        message: 'Failed with Basic dXNlcjpwYXNz at https://api.example.com/cb?token=abc',
        responseSnippet: '{"access_token":"secret_tok","error":"<script>evil()</script>"}',
        timeMs: 15,
      },
    ],
  };

  const jsonExport = perfReportExporter.exportPerformanceReportJson(leakyPerf);
  assert.doesNotMatch(jsonExport, /supersecret|dXNlcjpwYXNz|secret_tok|=abc/);

  const htmlExport = perfReportExporter.exportPerformanceReportHtml(leakyPerf);
  assert.match(htmlExport, /http-equiv="Content-Security-Policy"/);
  assert.doesNotMatch(htmlExport, /supersecret|dXNlcjpwYXNz|secret_tok/);
  assert.match(htmlExport, /function esc\(v\)/);

  const funcHtml = functionalReportExporter.exportFunctionalReportHtml({
    ...makeFuncReport(),
    steps: [
      {
        ...makeFuncReport().steps[0],
        url: 'https://api.example.com/auth#id_token=jwt123',
        scriptError: 'Bearer secret_jwt_token',
      },
    ],
  });
  assert.match(funcHtml, /http-equiv="Content-Security-Policy"/);
  assert.doesNotMatch(funcHtml, /jwt123|secret_jwt_token/);

  // RUN-13: CSV formula injection prevention on string cells (while preserving numeric metrics)
  const formulaCsv = perfReportExporter.exportPerformanceEndpointsCsv({
    ...makePerfReport(),
    endpoints: [
      {
        requestId: 'req-formula',
        name: '=HYPERLINK("https://evil.example","Click")',
        method: '+GET',
        path: '-/v1/@test',
        totalRequests: 10,
        requestsPerSec: 5,
        errorRatePct: 0,
        errorCount: 0,
        avgMs: 12,
        minMs: 5,
        maxMs: 25,
        p90Ms: 20,
        p95Ms: 22,
        p99Ms: 24,
        bytesReceived: 100,
      },
    ],
  });
  assert.match(formulaCsv, /"'=HYPERLINK/);
  assert.match(formulaCsv, /,\+GET|,'\+GET/);
  assert.match(formulaCsv, /,'-\/v1\/@test/);

  // RUN-14: bindImportedFunctionalReport sets tabId, ImportModal accepts Export->JSON via parseShareableReportJson, and importBatch avoids rawReportContent
  const attachedFunc = reportShare.bindImportedFunctionalReport(
    makeFuncReport(),
    {
      mode: 'attached',
      targetType: 'collection',
      targetId: 'col-1',
      targetCollection: { id: 'col-1', name: 'Auth API', items: [] },
      targetName: 'Auth API',
    }
  );
  assert.equal(attachedFunc.tabId, 'perf:collection:col-1');
  const sessionFunc = reportShare.bindImportedFunctionalReport(
    makeFuncReport(),
    { mode: 'session_only' },
    { forceNewId: true }
  );
  assert.equal(sessionFunc.tabId, `perf:imported:${sessionFunc.id}`);

  const importModalSrc = [
    fs.readFileSync(path.resolve(ROOT, 'packages/common/src/components/ImportModal.tsx'), 'utf8'),
    fs.readFileSync(path.resolve(ROOT, 'packages/common/src/components/import/usePasteImport.ts'), 'utf8'),
    fs.readFileSync(path.resolve(ROOT, 'packages/common/src/lib/importHandlers/reportHandler.ts'), 'utf8'),
  ].join('\n');
  const importBatchSrc = fs.readFileSync(path.resolve(ROOT, 'packages/common/src/lib/importBatch.ts'), 'utf8');
  assert.match(importModalSrc, /parseShareableReportJson\(jsonText\)/);
  assert.doesNotMatch(importModalSrc, /isStrictAirrestReportJson/);
  assert.doesNotMatch(importBatchSrc, /rawReportContent/);

  // RUN-02 & RUN-04: code/cookie/pass query params are redacted while status_code stays intact; failedItemIds & failedIterations normalized
  const funcInput = {
    ...makeFuncReport(),
    failedItemIds: ['req-1', 123, null],
    failedIterations: [2, -1, Number.NaN, 'bad', 3.9],
    steps: [
      {
        ...makeFuncReport().steps[0],
        url: 'https://api.example.com/cb?code=oauth_code&cookie=sess&pass=pw&status_code=200',
      },
    ],
  };
  const funcBundle = reportShare.exportShareableFunctionalReport(
    funcInput,
    reportShare.buildSourceMetaFromContext(funcInput, SAMPLE_COLLECTIONS),
  );
  assert.doesNotMatch(funcBundle, /oauth_code|sess|pw/);
  assert.match(funcBundle, /status_code=200/);

  const parsedFunc = reportShare.parseShareableReportJson(funcBundle);
  assert.equal(parsedFunc.kind, 'functional');
  assert.deepEqual(Array.from(parsedFunc.funcReport.failedItemIds), ['req-1']);
  assert.deepEqual(Array.from(parsedFunc.funcReport.failedIterations), [2, 3]);

  // FUNC-03: fallbackReportSourceMeta strips "— Functional" and "— Chain" suffixes
  const funcMeta = reportShare.fallbackReportSourceMeta({
    sourceType: 'collection',
    sourceId: 'unknown-col',
    title: 'Orders API — Functional',
  });
  assert.equal(funcMeta.sourceName, 'Orders API');
  const chainMeta = reportShare.fallbackReportSourceMeta({
    sourceType: 'collection',
    sourceId: 'unknown-col',
    title: 'Checkout Flow — Chain',
  });
  assert.equal(chainMeta.sourceName, 'Checkout Flow');
});

test('Chained report sharing, 3-tier Saved Chain matching, Markdown summaries, and @media print CSS', () => {
  const { perfReportExporter, functionalReportExporter, chainReportExporter } = (() => {
    const cache = new Map();
    const load = (relPath) => {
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
        return load(path.relative(ROOT, resolved));
      };
      vm.runInNewContext(
        compiled,
        {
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
          TextEncoder,
          crypto: globalThis.crypto,
          exports,
          require: localRequire,
        },
        { filename: absPath }
      );
      return exports;
    };
    return {
      perfReportExporter: load('packages/common/src/lib/perfReportExporter.ts'),
      functionalReportExporter: load('packages/common/src/lib/functionalReportExporter.ts'),
      chainReportExporter: load('packages/common/src/lib/chainReportExporter.ts'),
    };
  })();

  const sampleChain = {
    id: 'chain-auth-flow',
    name: 'Auth Checkout Flow',
    steps: [],
    createdAt: 1,
    updatedAt: 1,
  };
  const makeChainedReport = () => ({
    id: 'chain-run-1',
    tabId: 'perf:chain:chain-auth-flow',
    chainId: 'chain-auth-flow',
    title: 'Auth Checkout Flow — Chain',
    sourceType: 'chain',
    sourceId: 'chain-auth-flow',
    status: 'failed',
    startedAt: 1732600000000,
    finishedAt: 1732600005000,
    durationMs: 5000,
    config: {
      iterations: 1,
      delayMs: 0,
      persistResponses: false,
      keepVariableValues: false,
      failOnHttpError: true,
      requestTimeoutMs: 10000,
      followRedirects: true,
      ignoreSslErrors: false,
    },
    plannedIterations: 1,
    completedIterations: 1,
    totalStepsExecuted: 2,
    stepsPassed: 1,
    stepsWarned: 0,
    stepsFailed: 1,
    stepsErrored: 0,
    stepsSkipped: 0,
    totalTests: 2,
    testsPassed: 1,
    testsFailed: 1,
    avgResponseTimeMs: 44,
    steps: [
      {
        id: 'cs-1',
        stepId: 's1',
        collectionId: 'col-1',
        itemId: 'req-1',
        iteration: 1,
        stepIndex: 0,
        name: 'Login',
        method: 'POST',
        url: 'https://api.example.com/login?api_key=raw-secret-key',
        status: 'passed',
        httpStatus: 200,
        statusText: 'OK',
        timeMs: 32,
        sizeBytes: 120,
        resolvedInputs: [{ key: 'apiToken', value: 'raw-secret-tok', source: 'initial' }],
        extractedOutputs: [{ key: 'token', value: 'jwt-value', source: 'body_json', path: '$.token', matched: true }],
        testResults: [{ name: 'status 200', passed: true, durationMs: 1 }],
        testsPassed: 1,
        testsFailed: 0,
        hasCapturedExchange: true,
        timestamp: 1732600000100,
      },
      {
        id: 'cs-2',
        stepId: 's2',
        collectionId: 'col-1',
        itemId: 'req-2',
        iteration: 1,
        stepIndex: 1,
        name: 'Checkout',
        method: 'POST',
        url: 'https://api.example.com/checkout?token=tok_123',
        status: 'failed',
        httpStatus: 500,
        statusText: 'Server Error',
        timeMs: 56,
        sizeBytes: 64,
        resolvedInputs: [],
        extractedOutputs: [{ key: 'orderId', value: '', source: 'body_json', path: '$.id', matched: false, error: 'Missing $.id' }],
        testResults: [{ name: 'status < 500', passed: false, error: 'got 500' }],
        testsPassed: 0,
        testsFailed: 1,
        errorMessage: 'HTTP 500 at https://api.example.com/checkout?secret=leak123',
        hasCapturedExchange: false,
        timestamp: 1732600000200,
      },
    ],
  });

  // 1. Export & parse shareable Chained bundle + raw export round-trip with redaction
  const sourceMeta = reportShare.buildSourceMetaFromContext(makeChainedReport(), SAMPLE_COLLECTIONS, [sampleChain]);
  assert.equal(sourceMeta.sourceType, 'chain');
  assert.equal(sourceMeta.sourceName, 'Auth Checkout Flow');

  const chainedBundleJson = reportShare.exportShareableChainedReport(makeChainedReport(), sourceMeta);
  assert.doesNotMatch(chainedBundleJson, /raw-secret-key|tok_123|leak123/);

  const parsedChained = reportShare.parseShareableReportJson(chainedBundleJson);
  assert.equal(parsedChained.kind, 'chained');
  assert.equal(parsedChained.chainedReport.steps[0].hasCapturedExchange, false);
  assert.equal(parsedChained.chainedReport.steps[1].errorMessage?.includes('leak123'), false);

  const rawExport = chainReportExporter.exportChainedReportJson(makeChainedReport());
  const parsedRawChained = reportShare.parseShareableReportJson(rawExport);
  assert.equal(parsedRawChained.kind, 'chained');

  // 2. 3-tier SavedChain source resolution + binding
  const exactRes = reportShare.resolveReportSourceTarget(parsedChained.sourceMeta, [], [sampleChain]);
  assert.equal(exactRes.tier, 'exact_id');
  assert.equal(exactRes.targetType, 'chain');
  assert.equal(exactRes.targetChain.id, 'chain-auth-flow');

  const nameRes = reportShare.resolveReportSourceTarget(
    { ...parsedChained.sourceMeta, sourceId: 'foreign-id' },
    [],
    [{ ...sampleChain, id: 'local-cloned-chain' }]
  );
  assert.equal(nameRes.tier, 'name_match');
  assert.equal(nameRes.targetChain.id, 'local-cloned-chain');

  const unmatchedRes = reportShare.resolveReportSourceTarget(parsedChained.sourceMeta, [], []);
  assert.equal(unmatchedRes.tier, 'unmatched');

  const attachedChain = reportShare.bindImportedChainedReport(
    parsedChained.chainedReport,
    {
      mode: 'attached',
      targetType: 'chain',
      targetId: 'local-cloned-chain',
      targetChain: { ...sampleChain, id: 'local-cloned-chain' },
      targetName: 'Auth Checkout Flow',
    },
    { forceNewId: true }
  );
  assert.equal(attachedChain.tabId, 'perf:chain:local-cloned-chain');
  assert.equal(attachedChain.imported, true);

  // 3. Batch parser classifies chained_report cleanly
  const batchRes = importBatch.parseImportBatchFiles(
    [{ filename: 'auth.airrest-report.json', content: chainedBundleJson }],
    { existingCollections: [], existingEnvironments: [], canWriteCollection: false, canWriteEnvironment: false }
  );
  assert.equal(batchRes.length, 1);
  assert.equal(batchRes[0].type, 'chained_report');

  // 4. @media print CSS exists in all 3 HTML exporters
  const perfHtml = perfReportExporter.exportPerformanceReportHtml(makePerfReport());
  const funcHtml = functionalReportExporter.exportFunctionalReportHtml(makeFuncReport());
  const chainHtml = chainReportExporter.exportChainedReportHtml(makeChainedReport());
  for (const html of [perfHtml, funcHtml, chainHtml]) {
    assert.match(html, /@media print/);
    assert.match(html, /#ffffff/);
    assert.match(html, /break-inside:\s*avoid/);
  }
  assert.match(chainHtml, /http-equiv="Content-Security-Policy"/);

  // 5. Markdown summaries include KPI metrics, baseline delta (Perf), and truncate > 20 failure rows cleanly
  const perfMd = perfReportExporter.exportPerformanceReportMarkdown(makePerfReport(), {
    ...makePerfReport(),
    id: 'perf-base',
    summary: { ...makePerfReport().summary, p95Ms: 120, errorRatePct: 2.5 },
  });
  assert.match(perfMd, /Baseline Delta/);
  assert.match(perfMd, /P90 \/ P95 \/ P99/);

  const manyFuncSteps = Array.from({ length: 24 }, (_, idx) => ({
    ...makeFuncReport().steps[0],
    id: `fs-${idx}`,
    name: `Fail Step ${idx + 1}`,
    status: 'failed',
    httpStatus: 500,
    errorMessage: 'HTTP 500',
  }));
  const funcMd = functionalReportExporter.exportFunctionalReportMarkdown({
    ...makeFuncReport(),
    requestsFailed: 24,
    steps: manyFuncSteps,
  });
  assert.match(funcMd, /## AirREST Functional Report/);
  assert.match(funcMd, /\.\.\.and 4 more failed\/errored steps/);

  const chainMd = chainReportExporter.exportChainedReportMarkdown(makeChainedReport());
  assert.match(chainMd, /## AirREST Chained Run Report/);
  assert.match(chainMd, /Extractors: orderId: Missing \$\.id|HTTP 500/);
});
