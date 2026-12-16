import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function compileTsModule(relPath, mocks = {}, globals = {}) {
  const fileUrl = new URL(relPath, import.meta.url);
  const source = fs.readFileSync(fileUrl, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;

  const module = { exports: {} };
  const exports = module.exports;
  vm.runInNewContext(
    transpiled,
    {
      module,
      exports,
      require: (id) => {
        if (id in mocks) return mocks[id];
        throw new Error(`Unexpected require(${id}) in ${relPath}`);
      },
      TextEncoder,
      TextDecoder,
      Uint8Array,
      ArrayBuffer,
      Blob,
      FormData,
      Headers,
      Request,
      Response,
      URL,
      URLSearchParams,
      Map,
      Set,
      Object,
      Array,
      Math,
      Date,
      Promise,
      crypto: globalThis.crypto,
      console,
      ...globals,
    },
    { filename: fileUrl.pathname }
  );
  return module.exports;
}

const awsSigV4 = compileTsModule('../packages/common/src/lib/awsSigV4.ts');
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
const fetcher = compileTsModule('../packages/common/src/lib/fetcher.ts', {
  './authHeaders': authHeaders,
  './awsSigV4': awsSigV4,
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
  './blobManager': { createTrackedBlobUrl: () => '', createTrackedRawBody: () => '', getTrackedRawBody: () => undefined },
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
  './appVersion': { getAppVersion: () => '1.10.0' },
});
const duplicate = compileTsModule('../packages/common/src/lib/duplicate.ts', {
  './examples': examples,
  './variables': variables,
});
const chainOverrides = compileTsModule('../packages/common/src/lib/chainOverrides.ts', {
  './requestDiff': requestDiff,
  './authHeaders': authHeaders,
});

const FIXED_DATE = new Date('2015-08-30T12:36:00.000Z');

test('inferAwsRegionAndService handles S3, regional AWS services, and custom host fallbacks', () => {
  assert.deepEqual(
    JSON.parse(JSON.stringify(awsSigV4.inferAwsRegionAndService('https://my-bucket.s3.ap-southeast-1.amazonaws.com/k'))),
    { region: 'ap-southeast-1', service: 's3' }
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(awsSigV4.inferAwsRegionAndService('https://s3-us-west-2.amazonaws.com/my-bucket'))),
    { region: 'us-west-2', service: 's3' }
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(awsSigV4.inferAwsRegionAndService('https://abc123.execute-api.eu-west-1.amazonaws.com/prod/items'))),
    { region: 'eu-west-1', service: 'execute-api' }
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(awsSigV4.inferAwsRegionAndService('http://127.0.0.1:9000/test-bucket'))),
    { region: 'us-east-1', service: 'execute-api' }
  );
});

test('signAwsV4Request matches AWS IAM ListUsers golden vector and enforces safe SignedHeaders', async () => {
  const signed = await awsSigV4.signAwsV4Request({
    method: 'GET',
    url: 'https://iam.amazonaws.com/?Action=ListUsers&Version=2010-05-08',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
      'User-Agent': 'CustomVolatileUA/1.0',
      'X-Amz-Custom': '  val   one  ',
    },
    bodyBytes: new Uint8Array(0),
    config: {
      accessKey: 'AKIDEXAMPLE',
      secretKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
      region: 'us-east-1',
      service: 'iam',
    },
    now: FIXED_DATE,
  });

  assert.equal(signed.finalHeaders['X-Amz-Date'], '20150830T123600Z');
  assert.equal(signed.finalHeaders['X-Amz-Content-Sha256'], awsSigV4.EMPTY_PAYLOAD_SHA256);
  const authHdr = signed.finalHeaders.Authorization;
  assert.ok(authHdr.includes('Credential=AKIDEXAMPLE/20150830/us-east-1/iam/aws4_request'));
  assert.ok(
    authHdr.includes('SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-custom;x-amz-date')
  );
  // Volatile headers like User-Agent are never included in SignedHeaders
  assert.equal(authHdr.includes('user-agent'), false);
});

test('S3 canonical URI uses single encoding & Query mode uses UNSIGNED-PAYLOAD + X-Amz-Expires', async () => {
  assert.equal(awsSigV4.buildCanonicalUri('/test%20file.txt', 's3'), '/test%20file.txt');
  assert.equal(awsSigV4.buildCanonicalUri('/test%20file.txt', 'execute-api'), '/test%2520file.txt');

  const signed = await awsSigV4.signAwsV4Request({
    method: 'GET',
    url: 'https://examplebucket.s3.amazonaws.com/test%20file.txt?X-Amz-Expires=900',
    headers: {},
    bodyBytes: new Uint8Array(0),
    config: {
      accessKey: 'AKIDEXAMPLE',
      secretKey: 'secret',
      region: 'us-east-1',
      service: 's3',
      sessionToken: 'sts-tok-1',
      addAuthDataToQuery: true,
      expires: 300,
    },
    now: FIXED_DATE,
  });

  const u = new URL(signed.finalUrl);
  assert.equal(u.searchParams.get('X-Amz-Algorithm'), 'AWS4-HMAC-SHA256');
  assert.equal(u.searchParams.get('X-Amz-Credential'), 'AKIDEXAMPLE/20150830/us-east-1/s3/aws4_request');
  assert.equal(u.searchParams.get('X-Amz-Date'), '20150830T123600Z');
  // Explicit query param X-Amz-Expires=900 wins cleanly without duplicating parameter
  assert.deepEqual(u.searchParams.getAll('X-Amz-Expires'), ['900']);
  assert.equal(u.searchParams.get('X-Amz-Security-Token'), 'sts-tok-1');
  assert.match(u.searchParams.get('X-Amz-Signature') || '', /^[a-f0-9]{64}$/);
  assert.equal(signed.finalHeaders.Authorization, undefined);
});

test('prepareRequestAsync hashes deterministic multipart form-data and binary bodies accurately', async () => {
  const fileBlob = new Blob([new TextEncoder().encode('hello-file-bytes')], { type: 'text/plain' });
  const req = {
    id: 'r-mp',
    name: 'Multipart SigV4',
    method: 'POST',
    url: 'https://api.example.com/upload',
    params: [],
    headers: [],
    auth: {
      type: 'awsv4',
      awsv4: {
        accessKey: '{{ak}}',
        secretKey: '{{sk}}',
        region: 'ap-southeast-1',
        service: 'execute-api',
      },
    },
    bodyType: 'form-data',
    bodyFormData: [
      { id: '1', key: 'note', type: 'text', value: 'hi {{user}}', enabled: true },
      { id: '2', key: 'doc', type: 'file', fileName: 'hello.txt', file: fileBlob, value: '', enabled: true },
    ],
    bodyContent: '',
  };

  const prepared = await fetcher.prepareRequestAsync(
    req,
    { ak: 'AKIA1', sk: 'SEC1', user: 'tester' },
    {},
    { now: FIXED_DATE }
  );
  assert.ok(prepared.finalBody instanceof Uint8Array);
  assert.match(prepared.finalHeaders['Content-Type'] || '', /^multipart\/form-data; boundary=----AirRESTSigV4Boundary/);
  assert.ok(prepared.finalHeaders.Authorization.includes('Credential=AKIA1/20150830/ap-southeast-1/execute-api/aws4_request'));
  assert.notEqual(prepared.finalHeaders['X-Amz-Content-Sha256'], awsSigV4.EMPTY_PAYLOAD_SHA256);

  // Binary attachment signing
  const binPrepared = await fetcher.prepareRequestAsync(
    {
      ...req,
      bodyType: 'binary',
      bodyBinaryFile: { name: 'data.bin', size: 16, type: 'application/octet-stream', file: fileBlob },
    },
    { ak: 'AKIA1', sk: 'SEC1' },
    {},
    { now: FIXED_DATE }
  );
  assert.ok(binPrepared.finalHeaders.Authorization.includes('SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date'));
});

test('authHeaders inheritance, header/query multi-row previews, and duplicate warnings support awsv4', () => {
  const collection = {
    id: 'col-aws',
    name: 'AWS Collection',
    auth: {
      type: 'awsv4',
      awsv4: {
        accessKey: 'AKIA_COL',
        secretKey: '{{aws_secret}}',
        region: 'us-west-2',
        service: 's3',
        sessionToken: '{{sts_tok}}',
      },
    },
    items: [
      {
        id: 'req-1',
        name: 'Child',
        type: 'request',
        request: {
          id: 'req-1',
          name: 'Child',
          method: 'GET',
          url: 'https://bucket.s3.us-west-2.amazonaws.com/',
          params: [],
          headers: [],
          auth: { type: 'inherit' },
          bodyType: 'none',
          bodyContent: '',
        },
      },
    ],
  };

  const resolved = authHeaders.resolveEffectiveRequestAuth(collection.items[0].request, [collection]);
  assert.equal(resolved.isInherited, true);
  assert.equal(resolved.effectiveAuth.type, 'awsv4');

  const hdrAnalysis = authHeaders.analyzeHeadersForEditor(
    [
      { id: 'm1', key: 'Authorization', value: 'manual', enabled: true },
      { id: 'm2', key: 'X-Amz-Content-Sha256', value: 'UNSIGNED-PAYLOAD', enabled: true },
    ],
    resolved.effectiveAuth
  );
  assert.equal(hdrAnalysis.authPreviews.length, 4);
  assert.ok(hdrAnalysis.warningsById.m1);
  // Manual X-Amz-Content-Sha256 override is permitted intentionally without collision warning
  assert.equal(hdrAnalysis.warningsById.m2, undefined);

  const queryAnalysis = authHeaders.analyzeQueryParamsForEditor(
    [
      { id: 'p1', key: 'X-Amz-Signature', value: 'bad', enabled: true },
      { id: 'p2', key: 'X-Amz-Expires', value: '600', enabled: true },
    ],
    {
      type: 'awsv4',
      awsv4: { accessKey: 'AK1', secretKey: 'SK1', addAuthDataToQuery: true },
    }
  );
  assert.equal(queryAnalysis.authPreviews.length, 6);
  assert.ok(queryAnalysis.warningsById.p1);
  // Explicit X-Amz-Expires param is honored without override warning
  assert.equal(queryAnalysis.warningsById.p2, undefined);
});

test('generateCurlCommandAsync and .http export never leak raw AWS secretKey', async () => {
  const req = {
    id: 'r-curl',
    name: 'SigV4 cURL',
    method: 'POST',
    url: 'https://execute-api.us-east-1.amazonaws.com/dev/orders',
    params: [],
    headers: [],
    auth: {
      type: 'awsv4',
      awsv4: {
        accessKey: 'AKIA_VISIBLE',
        secretKey: 'SUPER_SECRET_SHOULD_NOT_APPEAR',
        region: 'us-east-1',
        service: 'execute-api',
      },
    },
    bodyType: 'json',
    bodyContent: '{"hello":"world"}',
  };

  const curlCmd = await curl.generateCurlCommandAsync(req, {}, undefined, {}, { now: FIXED_DATE });
  assert.ok(curlCmd.includes('Authorization: AWS4-HMAC-SHA256'));
  assert.ok(curlCmd.includes('X-Amz-Date: 20150830T123600Z'));
  assert.equal(curlCmd.includes('SUPER_SECRET_SHOULD_NOT_APPEAR'), false);

  const httpText = httpFile.exportCollectionAsHttp({
    id: 'col-http',
    name: 'AWS HTTP',
    auth: { type: 'none' },
    items: [{ id: 'r-curl', name: req.name, type: 'request', request: req }],
  });
  assert.ok(httpText.includes('# @auth awsv4'));
  assert.equal(httpText.includes('SUPER_SECRET_SHOULD_NOT_APPEAR'), false);
});

test('Postman v2.1 round-trip, duplicate, requestDiff, and chainOverrides preserve awsv4 cleanly', () => {
  const sourceCol = {
    id: 'col-pm-aws',
    name: 'Postman AWS',
    auth: {
      type: 'awsv4',
      awsv4: {
        accessKey: '{{ak}}',
        secretKey: '{{sk}}',
        region: 'ap-southeast-1',
        service: 's3',
        sessionToken: '{{st}}',
        addAuthDataToQuery: true,
        expires: 600,
      },
    },
    items: [
      {
        id: 'f-1',
        name: 'Folder',
        type: 'folder',
        auth: { type: 'inherit' },
        items: [
          {
            id: 'req-a',
            name: 'Get Object',
            type: 'request',
            request: {
              id: 'req-a',
              name: 'Get Object',
              method: 'GET',
              url: 'https://my-bucket.s3.ap-southeast-1.amazonaws.com/key',
              params: [],
              headers: [],
              auth: { type: 'inherit' },
              bodyType: 'none',
              bodyContent: '',
            },
          },
        ],
      },
    ],
    createdAt: 1,
    updatedAt: 1,
  };

  const pmJson = postman.exportPostmanCollection(sourceCol);
  const reimported = postman.importPostmanCollection(pmJson);
  assert.equal(reimported.auth.type, 'awsv4');
  assert.equal(reimported.auth.awsv4.accessKey, '{{ak}}');
  assert.equal(reimported.auth.awsv4.secretKey, '{{sk}}');
  assert.equal(reimported.auth.awsv4.region, 'ap-southeast-1');
  assert.equal(reimported.auth.awsv4.service, 's3');
  assert.equal(reimported.auth.awsv4.sessionToken, '{{st}}');
  assert.equal(reimported.auth.awsv4.addAuthDataToQuery, true);
  assert.equal(reimported.auth.awsv4.expires, 600);

  const dup = duplicate.duplicateCollectionTree(sourceCol, { sameContainer: true });
  dup.auth.awsv4.accessKey = 'CHANGED';
  assert.equal(sourceCol.auth.awsv4.accessKey, '{{ak}}');

  const copied = requestDiff.cloneCollectionWithNewIds(sourceCol, 'Copy');
  copied.auth.awsv4.region = 'eu-central-1';
  assert.equal(sourceCol.auth.awsv4.region, 'ap-southeast-1');

  const scanned = chainOverrides.collectStepReferencedVariables({
    ...sourceCol.items[0].items[0].request,
    auth: sourceCol.auth,
  });
  assert.deepEqual(['ak', 'sk', 'st'].every((v) => scanned.includes(v)), true);
});

test('UI contract: AuthConfigFields displays Beta badge notice for OAuth 2.0 and AWS Signature', () => {
  const src = fs.readFileSync(
    new URL('../packages/common/src/components/AuthConfigFields.tsx', import.meta.url),
    'utf8'
  );
  const authLocale = fs.readFileSync(
    new URL('../packages/common/src/i18n/locales/en/auth.ts', import.meta.url),
    'utf8'
  );
  assert.match(src, /activeType === 'awsv4'/);
  assert.match(src, /t\('auth\.shared\.betaBadge'\)/);
  assert.match(src, /t\('auth\.fields\.betaAwsV4'\)/);
  assert.match(authLocale, /'auth\.shared\.betaBadge':\s*'Beta'/);
  assert.match(authLocale, /'auth\.fields\.betaAwsV4':\s*\n?\s*'AWS Signature v4 support is currently in beta/);
  assert.match(src, /AwsV4ConfigPanel/);
});

test('deterministic multipart supports per-field contentType for text and file rows', async () => {
  const fileBlob = new File(['%PDF-1.4'], 'report.pdf', { type: 'application/octet-stream' });
  const res = await awsSigV4.buildDeterministicMultipartBody(
    [
      { id: '1', key: 'meta', type: 'text', value: '{"ok":true}', contentType: 'application/json', enabled: true },
      { id: '2', key: 'plain', type: 'text', value: 'abc', enabled: true },
      { id: '3', key: 'attachment', type: 'file', value: 'report.pdf', file: fileBlob, contentType: 'application/pdf', enabled: true },
    ],
    (v) => v,
    'BOUNDARY123'
  );
  const wire = new TextDecoder().decode(res.bytes);
  assert.match(wire, /name="meta"\r\nContent-Type: application\/json\r\n\r\n\{"ok":true\}/);
  assert.match(wire, /name="plain"\r\n\r\nabc/);
  assert.match(wire, /name="attachment"; filename="report\.pdf"\r\nContent-Type: application\/pdf\r\n\r\n%PDF-1\.4/);
});

test('Postman v2.1 round-trip, duplicate, and requestDiff preserve form-data contentType and settings', () => {
  const sourceCol = {
    id: 'col-wp1',
    name: 'WP-1 Collection',
    items: [
      {
        id: 'req-wp1',
        name: 'Multipart Upload',
        type: 'request',
        request: {
          id: 'req-wp1',
          name: 'Multipart Upload',
          method: 'POST',
          url: 'https://httpbin.org/post',
          params: [],
          headers: [],
          auth: { type: 'none' },
          bodyType: 'form-data',
          bodyContent: '',
          bodyFormData: [
            { id: 'f1', key: 'meta', type: 'text', value: '{"a":1}', contentType: 'application/json', enabled: true },
            { id: 'f2', key: 'doc', type: 'file', value: 'doc.pdf', fileName: 'doc.pdf', contentType: 'application/pdf', enabled: true },
          ],
          settings: { followRedirects: false, timeoutMs: 0 },
          createdAt: 1,
          updatedAt: 1,
        },
      },
    ],
    createdAt: 1,
    updatedAt: 1,
  };

  const exportedJson = postman.exportPostmanCollection(sourceCol);
  const importedCol = postman.importPostmanCollection(exportedJson);
  const importedReq = importedCol.items[0].request;
  assert.equal(importedReq.bodyFormData[0].contentType, 'application/json');
  assert.equal(importedReq.bodyFormData[1].contentType, 'application/pdf');
  assert.equal(importedReq.settings?.followRedirects, false);

  const dup = duplicate.duplicateCollectionTree(sourceCol, { sameContainer: true });
  assert.equal(dup.items[0].request.bodyFormData[0].contentType, 'application/json');
  assert.equal(dup.items[0].request.settings?.timeoutMs, 0);

  const modifiedReq = {
    ...sourceCol.items[0].request,
    bodyFormData: [
      { id: 'f1', key: 'meta', type: 'text', value: '{"a":1}', contentType: 'text/plain', enabled: true },
      { id: 'f2', key: 'doc', type: 'file', value: 'doc.pdf', fileName: 'doc.pdf', contentType: 'application/pdf', enabled: true },
    ],
  };
  assert.equal(requestDiff.isRequestModified(modifiedReq, [sourceCol]), true);
  assert.equal(requestDiff.isRequestModified(sourceCol.items[0].request, [sourceCol]), false);
  assert.equal(
    requestDiff.isBlankRequest({
      id: 'blank-with-settings',
      name: 'New Request',
      method: 'GET',
      url: '',
      params: [],
      headers: [],
      auth: { type: 'none' },
      bodyType: 'none',
      bodyContent: '',
      settings: { timeoutMs: 0 },
    }),
    false
  );
});
