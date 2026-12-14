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
      AbortController,
      URL,
      URLSearchParams,
      Map,
      Set,
      Object,
      Array,
      Math,
      Date,
      Promise,
      JSON,
      Error,
      btoa,
      atob,
      crypto: globalThis.crypto,
      console,
      ...globals,
    },
    { filename: fileUrl.pathname }
  );
  return module.exports;
}

const jwt = compileTsModule('../packages/common/src/lib/jwt.ts');
const authHeaders = compileTsModule('../packages/common/src/lib/authHeaders.ts');
const digestAuth = compileTsModule('../packages/common/src/lib/digestAuth.ts');
const urlParams = compileTsModule('../packages/common/src/lib/urlParams.ts');
const dynamicVariables = compileTsModule('../packages/common/src/lib/dynamicVariables.ts');
const formatters = compileTsModule('../packages/common/src/lib/formatters.ts');
const examples = compileTsModule('../packages/common/src/lib/examples.ts', {
  './urlParams': urlParams,
});
const awsSigV4 = compileTsModule('../packages/common/src/lib/awsSigV4.ts');
const ed25519 = compileTsModule('../packages/common/src/lib/ed25519.ts');
const pemDecrypt = compileTsModule('../packages/common/src/lib/pemDecrypt.ts', {
  './digestAuth': digestAuth,
});
const jwtSigner = compileTsModule('../packages/common/src/lib/jwtSigner.ts', {
  './ed25519': ed25519,
  './pemDecrypt': pemDecrypt,
});
const hawkAuth = compileTsModule('../packages/common/src/lib/hawkAuth.ts');
const edgeGridAuth = compileTsModule('../packages/common/src/lib/edgeGridAuth.ts');
const asapAuth = compileTsModule('../packages/common/src/lib/asapAuth.ts', {
  './jwtSigner': jwtSigner,
});
const oauth1Signer = compileTsModule('../packages/common/src/lib/oauth1Signer.ts', {
  './jwtSigner': jwtSigner,
});

const fetcher = compileTsModule('../packages/common/src/lib/fetcher.ts', {
  './authHeaders': authHeaders,
  './awsSigV4': awsSigV4,
  './digestAuth': digestAuth,
  './jwtSigner': jwtSigner,
  './oauth1Signer': oauth1Signer,
  './hawkAuth': hawkAuth,
  './edgeGridAuth': edgeGridAuth,
  './asapAuth': asapAuth,
  './oauth2Storage': {},
  './cookieJar': {},
  './urlParams': urlParams,
  './dynamicVariables': dynamicVariables,
  './formatters': formatters,
  './blobManager': {
    createTrackedBlobUrl: () => '',
    createTrackedRawBody: () => '',
    getTrackedRawBody: () => undefined,
  },
});

const secretRedaction = compileTsModule('../packages/common/src/lib/secretRedaction.ts');

const oidcDiscovery = compileTsModule('../packages/common/src/lib/oidcDiscovery.ts');

const authHealth = compileTsModule('../packages/common/src/lib/authHealth.ts', {
  './authHeaders': authHeaders,
  './fetcher': fetcher,
  './jwt': jwt,
});

const wwwAuthenticate = compileTsModule('../packages/common/src/lib/wwwAuthenticate.ts', {
  './digestAuth': digestAuth,
});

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

const httpEnv = compileTsModule('../packages/common/src/lib/httpEnv.ts', {
  './secretRedaction': secretRedaction,
});

const postmanAuth = compileTsModule('../packages/common/src/lib/postmanAuth.ts', {});
const postman = compileTsModule('../packages/common/src/lib/postman.ts', {
  './postmanAuth': postmanAuth,
  './urlParams': urlParams,
  './examples': examples,
  './secretRedaction': secretRedaction,
});

function makeFakeJwt(headerObj, payloadObj) {
  const b64 = (obj) =>
    Buffer.from(JSON.stringify(obj), 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
  return `${b64(headerObj)}.${b64(payloadObj)}.sig123456`;
}

// ===========================================================================
// 5.1 OIDC Discovery Auto-Fill
// ===========================================================================

test('5.1 buildOidcDiscoveryUrl normalizes base issuer and preserves full well-known URLs', () => {
  assert.equal(
    oidcDiscovery.buildOidcDiscoveryUrl('https://auth.example.com/realms/demo/'),
    'https://auth.example.com/realms/demo/.well-known/openid-configuration'
  );
  assert.equal(
    oidcDiscovery.buildOidcDiscoveryUrl('https://auth.example.com/.well-known/openid-configuration'),
    'https://auth.example.com/.well-known/openid-configuration'
  );
  assert.throws(() => oidcDiscovery.buildOidcDiscoveryUrl('ftp://invalid.example.com'), /http:\/\/ or https:\/\//);
});

test('5.1 fetchOidcDiscoveryDocument + computeOidcAutoFillPatch fills empty fields and reports conflicts', async () => {
  const mockDoc = {
    issuer: 'https://auth.example.com',
    authorization_endpoint: 'https://auth.example.com/authorize',
    token_endpoint: 'https://auth.example.com/oauth/token',
    device_authorization_endpoint: 'https://auth.example.com/oauth/device',
    scopes_supported: ['openid', 'profile', 'email', 'offline_access', 'admin'],
    code_challenge_methods_supported: ['S256', 'plain'],
  };
  const mockAdapter = {
    platformId: 'desktop',
    transport: {
      fetch: async (url) => {
        assert.equal(url, 'https://auth.example.com/.well-known/openid-configuration');
        return new Response(JSON.stringify(mockDoc), { status: 200 });
      },
    },
  };

  const { document } = await oidcDiscovery.fetchOidcDiscoveryDocument('https://auth.example.com', {
    adapter: mockAdapter,
  });
  assert.equal(document.authorizationEndpoint, 'https://auth.example.com/authorize');
  assert.equal(document.deviceAuthorizationEndpoint, 'https://auth.example.com/oauth/device');

  // Empty config -> fills all discovered fields
  const emptyRes = oidcDiscovery.computeOidcAutoFillPatch(document, {});
  assert.equal(emptyRes.conflicts.length, 0);
  assert.equal(emptyRes.patch.authUrl, 'https://auth.example.com/authorize');
  assert.equal(emptyRes.patch.accessTokenUrl, 'https://auth.example.com/oauth/token');
  assert.equal(emptyRes.patch.deviceAuthUrl, 'https://auth.example.com/oauth/device');
  assert.equal(emptyRes.patch.pkceMethod, 'S256');
  assert.equal(emptyRes.patch.scope, 'openid profile email');

  // Existing conflicting authUrl -> preserved by default, overwritten when requested
  const conflictRes = oidcDiscovery.computeOidcAutoFillPatch(
    document,
    { authUrl: 'https://old.example.com/auth' },
    { overwriteExisting: false }
  );
  assert.equal(conflictRes.conflicts.length, 1);
  assert.equal(conflictRes.conflicts[0].field, 'authUrl');
  assert.equal(conflictRes.patch.authUrl, undefined);
  assert.equal(conflictRes.patch.accessTokenUrl, 'https://auth.example.com/oauth/token');

  const overwriteRes = oidcDiscovery.computeOidcAutoFillPatch(
    document,
    { authUrl: 'https://old.example.com/auth' },
    { overwriteExisting: true }
  );
  assert.equal(overwriteRes.patch.authUrl, 'https://auth.example.com/authorize');
});

// ===========================================================================
// 5.2 Pre-Flight Auth Health & JWT Decoder
// ===========================================================================

test('5.2 evaluateAuthHealth detects missing variables, header overrides, and JWT exp/nbf status', () => {
  const nowMs = 1_700_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);
  const expiredJwt = makeFakeJwt(
    { alg: 'RS256', typ: 'JWT', kid: 'k1' },
    { iss: 'https://issuer.example.com', sub: 'user-1', aud: 'api', exp: nowSec - 120 }
  );

  const report = authHealth.evaluateAuthHealth({
    effectiveAuth: { type: 'bearer', bearerToken: expiredJwt },
    effectiveVariables: {},
    requestHeaders: [{ id: 'h1', key: 'Authorization', value: 'Bearer override', enabled: true }],
    nowMs,
  });

  assert.equal(report.hasAttention, true);
  assert.ok(report.issues.some((i) => i.category === 'header-override'));
  assert.ok(report.issues.some((i) => i.category === 'token-expired'));
  assert.equal(report.jwtInspections.length, 1);
  assert.equal(report.jwtInspections[0].alg, 'RS256');
  assert.equal(report.jwtInspections[0].status, 'expired');
  assert.match(report.jwtInspections[0].ttlLabel, /expired 2m/);

  const missingVarReport = authHealth.evaluateAuthHealth({
    effectiveAuth: { type: 'basic', basicUsername: '{{user}}', basicPassword: '{{$guid}}' },
    effectiveVariables: {},
    nowMs,
  });
  assert.equal(missingVarReport.issues.length, 1);
  assert.equal(missingVarReport.issues[0].category, 'missing-variable');
  assert.match(missingVarReport.issues[0].detail, /\{\{user\}\}/);
  assert.doesNotMatch(missingVarReport.issues[0].detail, /\$guid/);
});

// ===========================================================================
// 5.3 1-Click Configure Auth from 401 WWW-Authenticate
// ===========================================================================

test('5.3 parseWwwAuthenticateChallenges & buildAuthConfigFromChallenge handle multi-scheme 401', () => {
  const header = 'Bearer realm="api", scope="read:users", Digest realm="admin", qop="auth,auth-int", algorithm=SHA-256, nonce="abc123", opaque="opq"';
  const suggestions = wwwAuthenticate.select401AuthSuggestions(401, { 'WWW-Authenticate': header }, 'none');
  assert.equal(suggestions.length, 2);
  assert.equal(suggestions[0].scheme, 'Digest');
  assert.equal(suggestions[1].scheme, 'Bearer');

  const digestPatch = wwwAuthenticate.buildAuthConfigFromChallenge(suggestions[0]);
  assert.equal(digestPatch.type, 'digest');
  assert.equal(digestPatch.digest.realm, 'admin');
  assert.equal(digestPatch.digest.algorithm, 'SHA-256');
  assert.equal(digestPatch.digest.qop, 'auth');
  assert.equal(digestPatch.digest.nonce, 'abc123');
  assert.equal(digestPatch.digest.opaque, 'opq');

  // Suppressed when matching auth type is already configured
  const suppressed = wwwAuthenticate.select401AuthSuggestions(401, { 'www-authenticate': header }, 'bearer');
  assert.equal(suppressed.length, 0);
});

// ===========================================================================
// 5.4 Secret Leak Guard & Redact Secrets Export / Copy
// ===========================================================================

test('5.4 secret leak guard detects raw secrets while ignoring {{variable}} templates', () => {
  const rawJwt = makeFakeJwt({ alg: 'HS256' }, { sub: '123' });
  assert.equal(secretRedaction.detectInlineSecretPatterns(rawJwt), 'JWT token');
  assert.equal(secretRedaction.detectInlineSecretPatterns('AKIAIOSFODNN7EXAMPLE'), 'AWS Access Key ID');
  assert.equal(secretRedaction.detectInlineSecretPatterns('{{api_token}}'), null);

  const leaks = secretRedaction.scanAuthForSecretLeaks({
    type: 'bearer',
    bearerToken: rawJwt,
  });
  assert.equal(leaks.length, 1);

  const noLeaks = secretRedaction.scanAuthForSecretLeaks({
    type: 'bearer',
    bearerToken: '{{bearer_token}}',
  });
  assert.equal(noLeaks.length, 0);
});

test('5.4 redactSecrets replaces credentials across cURL, .http, Postman, and Environment exports', async () => {
  const sampleReq = {
    id: 'req1',
    name: 'Get Profile',
    method: 'GET',
    url: 'https://user:pass@api.example.com/v1/me?access_token=secret123&page=1',
    params: [{ id: 'p1', key: 'api_key', value: 'literal_key', enabled: true }],
    headers: [{ id: 'h1', key: 'X-Custom-Token', value: 'raw-custom-secret', enabled: true }],
    pathVariables: [],
    auth: { type: 'bearer', bearerToken: 'super-secret-bearer' },
    bodyType: 'none',
    bodyContent: '',
  };

  // cURL with redactSecrets: true
  const redactedCurl = await curl.generateCurlCommandAsync(sampleReq, {}, undefined, {}, { redactSecrets: true });
  assert.doesNotMatch(redactedCurl, /super-secret-bearer/);
  assert.doesNotMatch(redactedCurl, /secret123/);
  assert.doesNotMatch(redactedCurl, /literal_key/);
  assert.doesNotMatch(redactedCurl, /:pass@/);
  assert.match(redactedCurl, /<REDACTED>/);

  // cURL with redactSecrets: false (default)
  const normalCurl = await curl.generateCurlCommandAsync(sampleReq, {}, undefined, {});
  assert.match(normalCurl, /super-secret-bearer/);

  // .http export with redactSecrets: true
  const redactedHttp = httpFile.exportRequestAsHttp(sampleReq, { redactSecrets: true });
  assert.doesNotMatch(redactedHttp, /super-secret-bearer/);
  assert.doesNotMatch(redactedHttp, /secret123/);
  assert.match(redactedHttp, /Authorization: Bearer <REDACTED>/);

  // Postman collection & environment export with redactSecrets: true
  const collection = {
    id: 'col1',
    name: 'Demo',
    auth: { type: 'none' },
    variables: [
      { id: 'v1', key: 'api_secret', value: 's3cr3t', initialValue: 's3cr3t', currentValue: 'local', enabled: true },
      { id: 'v2', key: 'base_url', value: 'https://api.example.com', initialValue: 'https://api.example.com', currentValue: '', enabled: true },
    ],
    items: [{ id: 'req1', type: 'request', name: 'Get Profile', request: sampleReq }],
    createdAt: 1,
    updatedAt: 1,
  };
  const postmanJson = JSON.parse(postman.exportPostmanCollection(collection, { redactSecrets: true }));
  assert.equal(postmanJson.variable[0].value, '<REDACTED>');
  assert.equal(postmanJson.variable[1].value, 'https://api.example.com');
  assert.equal(postmanJson.item[0].request.auth.bearer[0].value, '<REDACTED>');

  const env = {
    id: 'env1',
    name: 'Prod',
    variables: [
      { id: 'e1', key: 'auth_token', value: 'tok-live', initialValue: 'tok-live', currentValue: 'tok-cur', enabled: true },
      { id: 'e2', key: 'region', value: 'us-east-1', initialValue: 'us-east-1', currentValue: 'us-east-1', enabled: true },
    ],
    createdAt: 1,
    updatedAt: 1,
  };
  const postmanEnv = JSON.parse(postman.exportPostmanEnvironment(env, { redactSecrets: true }));
  assert.equal(postmanEnv.values[0].value, '<REDACTED>');
  assert.equal(postmanEnv.values[1].value, 'us-east-1');

  const httpEnvJson = JSON.parse(httpEnv.exportHttpClientEnvironments([env], { redactSecrets: true }));
  assert.equal(httpEnvJson.Prod.auth_token, '<REDACTED>');
  assert.equal(httpEnvJson.Prod.region, 'us-east-1');
});
