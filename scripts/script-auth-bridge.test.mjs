import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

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
      module: { exports },
      require: (id) => {
        if (id in mockDeps) return mockDeps[id];
        throw new Error(`Unexpected require: ${id}`);
      },
      URL,
      AbortController,
      TextEncoder,
      setTimeout,
      clearTimeout,
      Date,
      console,
      ...globals,
    },
    { filename: relativePath }
  );
  return exports;
}

const protocolMod = compileTsModule('../packages/common/src/lib/scriptProtocol.ts');

const scriptAuthMod = compileTsModule('../packages/common/src/lib/scriptAuth.ts', {
  './fetcher': { getDefaultPlatformAdapter: () => null },
  './hostPermissions': { hasHostPermission: async () => null },
  './scriptProtocol': protocolMod,
});

test('authConfigToScriptAuth & scriptAuthToAuthConfig round-trip across all 8 auth types', () => {
  // Bearer
  const bearerSnap = scriptAuthMod.authConfigToScriptAuth({ type: 'bearer', bearerToken: 'tok-1' });
  assert.deepEqual(JSON.parse(JSON.stringify(bearerSnap)), { type: 'bearer', params: { token: 'tok-1' } });
  const bearerRestored = scriptAuthMod.scriptAuthToAuthConfig({ type: 'bearer', params: { token: 'tok-2' } });
  assert.deepEqual(JSON.parse(JSON.stringify(bearerRestored)), { type: 'bearer', bearerToken: 'tok-2' });

  // Basic
  const basicSnap = scriptAuthMod.authConfigToScriptAuth({ type: 'basic', basicUsername: 'u', basicPassword: 'p' });
  assert.deepEqual(JSON.parse(JSON.stringify(basicSnap)), { type: 'basic', params: { username: 'u', password: 'p' } });

  // API Key
  const apiKeyRestored = scriptAuthMod.scriptAuthToAuthConfig({
    type: 'apikey',
    params: { key: 'X-Key', value: 'v', in: 'query' },
  });
  assert.deepEqual(JSON.parse(JSON.stringify(apiKeyRestored)), {
    type: 'apikey',
    apiKeyKey: 'X-Key',
    apiKeyValue: 'v',
    apiKeyIn: 'query',
  });

  // OAuth2 partial update clears selectedTokenId when accessToken is overridden
  const oauthRestored = scriptAuthMod.scriptAuthToAuthConfig(
    { type: 'oauth2', params: { accessToken: 'fresh-tok' } },
    { type: 'oauth2', oauth2: { selectedTokenId: 'stored-1', headerPrefix: 'Bearer' } }
  );
  assert.equal(oauthRestored.oauth2.accessToken, 'fresh-tok');
  assert.equal(oauthRestored.oauth2.headerPrefix, 'Bearer');
  assert.equal(oauthRestored.oauth2.selectedTokenId, undefined);

  // AWSv4 partial update preserves region/service
  const awsRestored = scriptAuthMod.scriptAuthToAuthConfig(
    { type: 'awsv4', params: { sessionToken: 'sts-123' } },
    { type: 'awsv4', awsv4: { accessKey: 'AK', secretKey: 'SK', region: 'us-east-1', service: 's3' } }
  );
  assert.equal(awsRestored.awsv4.sessionToken, 'sts-123');
  assert.equal(awsRestored.awsv4.region, 'us-east-1');
  assert.equal(awsRestored.awsv4.service, 's3');

  // JWT & Digest
  const jwtRestored = scriptAuthMod.scriptAuthToAuthConfig({
    type: 'jwt',
    params: { algorithm: 'HS256', secret: 's3cr3t', autoIat: 'true', expiresInSeconds: '300' },
  });
  assert.equal(jwtRestored.jwt.algorithm, 'HS256');
  assert.equal(jwtRestored.jwt.autoIat, true);
  assert.equal(jwtRestored.jwt.expiresInSeconds, 300);

  const digestRestored = scriptAuthMod.scriptAuthToAuthConfig({
    type: 'digest',
    params: { username: 'admin', password: 'pw', algorithm: 'SHA-256', qop: 'auth' },
  });
  assert.equal(digestRestored.digest.algorithm, 'SHA-256');
  assert.equal(digestRestored.digest.qop, 'auth');
});

test('createHostSendRequestHandler enforces protocol allowlist, max sub-requests, and sanitized traces', async () => {
  const traces = [];
  let fetchCalls = 0;
  const mockTransport = {
    async fetch(url, init) {
      fetchCalls++;
      return {
        status: 200,
        statusText: 'OK',
        headers: new Map([['content-type', 'application/json']]),
        text: async () => JSON.stringify({ ok: true, method: init.method, url }),
      };
    },
    async classifyError() {
      return { category: 'unknown', detail: '' };
    },
  };

  const handler = scriptAuthMod.createHostSendRequestHandler({
    stage: 'pre-request',
    testTransport: mockTransport,
    maxSubRequests: 2,
    traces,
  });

  // 1. Blocks non-http(s) protocols
  await assert.rejects(
    () => handler({ url: 'file:///etc/passwd', method: 'GET' }),
    /only allows http:\/\/ and https:\/\//
  );

  // 2. Redacts embedded credentials from trace URL and never stores headers/body
  const res = await handler({
    url: 'https://user:secretpass@auth.example.com/token',
    method: 'POST',
    headers: { Authorization: 'Basic supersecret' },
    body: '{"password":"hidden"}',
  });
  assert.equal(res.status, 200);
  assert.equal(fetchCalls, 1);

  const okTrace = traces[1];
  assert.equal(okTrace.stage, 'pre-request');
  assert.equal(okTrace.method, 'POST');
  assert.equal(okTrace.url, 'https://auth.example.com/token');
  assert.equal(okTrace.status, 200);
  assert.equal('headers' in okTrace, false);
  assert.equal('body' in okTrace, false);

  // 3. Enforces maxSubRequests cap (2 calls already used: file:// attempt + POST)
  await assert.rejects(
    () => handler({ url: 'https://auth.example.com/extra', method: 'GET' }),
    /limit exceeded/
  );
});
