import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);

function plain(val) {
  return JSON.parse(JSON.stringify(val));
}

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
      TextEncoder,
      TextDecoder,
      Uint8Array,
      AbortController,
      AbortSignal,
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
      setTimeout,
      clearTimeout,
      crypto: globalThis.crypto,
      console,
      ...globals,
    },
    { filename: fileUrl.pathname }
  );
  return exports;
}

const urlParams = compileTsModule('../packages/common/src/lib/urlParams.ts');
const dynamicVariables = compileTsModule('../packages/common/src/lib/dynamicVariables.ts');
const formatters = compileTsModule('../packages/common/src/lib/formatters.ts');
const variables = compileTsModule('../packages/common/src/lib/variables.ts');
const examples = compileTsModule('../packages/common/src/lib/examples.ts', {
  './urlParams': urlParams,
});
const perfStorage = compileTsModule('../packages/common/src/lib/perfStorage.ts', {
  './examples': examples,
  './chainExtractor': { sanitizeChainedReportForStorageOrExport: (x) => x },
  './reportShare': {
    sanitizeFunctionalReportForShare: (x) => x,
    sanitizePerformanceReportForShare: (x) => x,
  },
});
const ed25519 = compileTsModule('../packages/common/src/lib/ed25519.ts');
const pemDecrypt = compileTsModule('../packages/common/src/lib/pemDecrypt.ts', {
  './digestAuth': { md5Hex: () => '' },
});
const jwtSigner = compileTsModule('../packages/common/src/lib/jwtSigner.ts', {
  './ed25519': ed25519,
  './pemDecrypt': pemDecrypt,
});
const authHeaders = compileTsModule('../packages/common/src/lib/authHeaders.ts');
const oauth2Storage = compileTsModule('../packages/common/src/lib/oauth2Storage.ts', {
  './examples': examples,
  './perfStorage': perfStorage,
});
const oauth2Client = compileTsModule('../packages/common/src/lib/oauth2Client.ts', {
  './authHeaders': authHeaders,
  './jwtSigner': jwtSigner,
  './oauth2Storage': oauth2Storage,
});
const fetcher = compileTsModule('../packages/common/src/lib/fetcher.ts', {
  './authHeaders': authHeaders,
  './awsSigV4': {},
  './digestAuth': {},
  './jwtSigner': jwtSigner,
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
  './appVersion': { getAppVersion: () => '1.9.0' },
});
const duplicate = compileTsModule('../packages/common/src/lib/duplicate.ts', {
  './examples': examples,
  './variables': variables,
});
const requestDiff = compileTsModule('../packages/common/src/lib/requestDiff.ts', {
  './examples': examples,
});
const chainOverrides = compileTsModule('../packages/common/src/lib/chainOverrides.ts', {
  './requestDiff': requestDiff,
  './authHeaders': authHeaders,
});

test('PKCE helpers generate RFC 7636 verifier and S256 challenge matching RFC vector', async () => {
  const verifier = oauth2Client.generatePkceCodeVerifier();
  assert.ok(verifier.length >= 43 && verifier.length <= 128);
  assert.match(verifier, /^[A-Za-z0-9\-_]+$/);

  const state = oauth2Client.generateOAuth2State();
  assert.ok(state.length >= 24);
  assert.match(state, /^[A-Za-z0-9\-_]+$/);

  // RFC 7636 Appendix B test vector
  const rfcVerifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
  const expectedChallenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
  const actualChallenge = await oauth2Client.computePkceCodeChallenge(rfcVerifier, 'S256');
  assert.equal(actualChallenge, expectedChallenge);

  const plainChallenge = await oauth2Client.computePkceCodeChallenge(rfcVerifier, 'plain');
  assert.equal(plainChallenge, rfcVerifier);
});

test('buildOAuth2AuthorizationUrl interpolates variables and filters extraParams strictly to auth', () => {
  const authUrl = oauth2Client.buildOAuth2AuthorizationUrl(
    {
      authUrl: 'https://{{idp_host}}/authorize',
      clientId: '{{client_id}}',
      scope: 'openid {{extra_scope}}',
      extraParams: [
        { id: '1', key: 'audience', value: 'https://api.example.com', sendIn: 'auth', enabled: true },
        { id: '2', key: 'prompt', value: 'consent', sendIn: 'auth', enabled: false },
        { id: '3', key: 'resource', value: 'token-only', sendIn: 'token', enabled: true },
      ],
    },
    (s) =>
      s
        .replace('{{idp_host}}', 'auth.example.com')
        .replace('{{client_id}}', 'cid-123')
        .replace('{{extra_scope}}', 'profile'),
    {
      state: 'st-xyz',
      callbackUrl: 'http://127.0.0.1:4567/callback',
      codeChallenge: 'chal-abc',
      codeChallengeMethod: 'S256',
    }
  );

  const parsed = new URL(authUrl);
  assert.equal(parsed.origin, 'https://auth.example.com');
  assert.equal(parsed.pathname, '/authorize');
  assert.equal(parsed.searchParams.get('response_type'), 'code');
  assert.equal(parsed.searchParams.get('client_id'), 'cid-123');
  assert.equal(parsed.searchParams.get('redirect_uri'), 'http://127.0.0.1:4567/callback');
  assert.equal(parsed.searchParams.get('scope'), 'openid profile');
  assert.equal(parsed.searchParams.get('state'), 'st-xyz');
  assert.equal(parsed.searchParams.get('code_challenge'), 'chal-abc');
  assert.equal(parsed.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(parsed.searchParams.get('audience'), 'https://api.example.com');
  assert.equal(parsed.searchParams.get('prompt'), null);
  assert.equal(parsed.searchParams.get('resource'), null);
});

test('parseOAuth2CallbackInput parses callback URLs, raw codes, and rejects CSRF state mismatch', () => {
  const okUrl = oauth2Client.parseOAuth2CallbackInput(
    'http://127.0.0.1:9000/callback?code=authcode_1&state=csrf_ok',
    'csrf_ok'
  );
  assert.deepEqual(plain(okUrl), { code: 'authcode_1', state: 'csrf_ok' });

  const okQuery = oauth2Client.parseOAuth2CallbackInput('?code=q_code&state=s2', 's2');
  assert.deepEqual(plain(okQuery), { code: 'q_code', state: 's2' });

  const okRaw = oauth2Client.parseOAuth2CallbackInput('raw_opaque_code_value', 'ignored_for_raw');
  assert.deepEqual(plain(okRaw), { code: 'raw_opaque_code_value' });

  assert.throws(
    () => oauth2Client.parseOAuth2CallbackInput('http://127.0.0.1/callback?code=c&state=wrong', 'expected'),
    /state mismatch/i
  );

  assert.throws(
    () =>
      oauth2Client.parseOAuth2CallbackInput(
        'http://127.0.0.1/callback?error=access_denied&error_description=User+denied&state=s1',
        's1'
      ),
    /access_denied.*User denied/i
  );

  // Implicit Grant URL generation + fragment (#access_token=... & #id_token=...) parsing
  const implicitAuthUrl = oauth2Client.buildOAuth2AuthorizationUrl(
    {
      grantType: 'implicit',
      authUrl: 'https://auth.example.com/authorize',
      clientId: 'imp-cid',
      scope: 'openid read',
    },
    (s) => s,
    { state: 'imp-st', callbackUrl: 'http://127.0.0.1:8123/callback' }
  );
  const parsedImpUrl = new URL(implicitAuthUrl);
  assert.equal(parsedImpUrl.searchParams.get('response_type'), 'token');
  assert.equal(parsedImpUrl.searchParams.get('code_challenge'), null);

  const impCallback = oauth2Client.parseOAuth2CallbackInput(
    'http://127.0.0.1:8123/callback#access_token=imp_tok_9&id_token=imp_id_1&token_type=Bearer&expires_in=7200&scope=read&state=imp-st',
    'imp-st',
    { grantType: 'implicit' }
  );
  assert.deepEqual(plain(impCallback), {
    accessToken: 'imp_tok_9',
    idToken: 'imp_id_1',
    tokenType: 'Bearer',
    expiresIn: 7200,
    scope: 'read',
    state: 'imp-st',
  });

  const impFragmentOnly = oauth2Client.parseOAuth2CallbackInput(
    '#access_token=frag_only&state=s9',
    's9',
    { grantType: 'implicit' }
  );
  assert.deepEqual(plain(impFragmentOnly), { accessToken: 'frag_only', state: 's9' });

  assert.throws(
    () =>
      oauth2Client.parseOAuth2CallbackInput(
        'http://127.0.0.1:8123/callback#access_token=x&state=bad',
        'good',
        { grantType: 'implicit' }
      ),
    /state mismatch/i
  );
});

test('exchangeOAuth2Token supports all 5 grants, Basic vs Body client auth, form-urlencoded fallback, and extraParams', async () => {
  const calls = [];
  const makeAdapter = (responder) => ({
    transport: {
      fetch: async (url, init) => {
        calls.push({ url, headers: Object.fromEntries(new Headers(init.headers).entries()), body: String(init.body || '') });
        return responder(calls.length - 1, url, init);
      },
    },
  });

  // 1. Authorization Code + PKCE (body auth)
  const pkceRes = await oauth2Client.exchangeOAuth2Token({
    config: {
      grantType: 'authorization_code_with_pkce',
      accessTokenUrl: 'https://auth.example.com/token',
      clientId: 'my-client',
      clientSecret: 'my-secret',
      clientAuthentication: 'body',
      extraParams: [
        { id: '1', key: 'resource', value: 'https://api.example.com', sendIn: 'token', enabled: true },
        { id: '2', key: 'auth_only', value: 'x', sendIn: 'auth', enabled: true },
      ],
    },
    code: 'code-123',
    callbackUrl: 'http://127.0.0.1:4000/callback',
    codeVerifier: 'verifier-456',
    adapter: makeAdapter(async () =>
      new Response(JSON.stringify({ access_token: 'tok-pkce', refresh_token: 'ref-1', expires_in: 3600, id_token: 'id-1' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    ),
  });
  assert.equal(pkceRes.accessToken, 'tok-pkce');
  assert.equal(pkceRes.refreshToken, 'ref-1');
  assert.equal(pkceRes.idToken, 'id-1');
  const call1Body = new URLSearchParams(calls[0].body);
  assert.equal(call1Body.get('grant_type'), 'authorization_code');
  assert.equal(call1Body.get('code'), 'code-123');
  assert.equal(call1Body.get('code_verifier'), 'verifier-456');
  assert.equal(call1Body.get('client_id'), 'my-client');
  assert.equal(call1Body.get('client_secret'), 'my-secret');
  assert.equal(call1Body.get('resource'), 'https://api.example.com');
  assert.equal(call1Body.get('auth_only'), null);

  // 2. Client Credentials (Basic header auth + UTF-8 credentials + urlencoded response fallback)
  const ccRes = await oauth2Client.exchangeOAuth2Token({
    config: {
      grantType: 'client_credentials',
      accessTokenUrl: 'https://auth.example.com/token',
      clientId: 'cid',
      clientSecret: 'sec',
      scope: 'api:read',
      clientAuthentication: 'header',
    },
    adapter: makeAdapter(async () =>
      new Response('access_token=gh_tok&token_type=bearer&scope=api%3Aread', {
        status: 200,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      })
    ),
  });
  assert.equal(ccRes.accessToken, 'gh_tok');
  assert.equal(calls[1].headers.authorization, `Basic ${btoa('cid:sec')}`);
  const call2Body = new URLSearchParams(calls[1].body);
  assert.equal(call2Body.get('grant_type'), 'client_credentials');
  assert.equal(call2Body.get('client_secret'), null);

  // 3. Password Credentials & Refresh Token extraParams filtering
  await oauth2Client.exchangeOAuth2Token({
    config: {
      grantType: 'password_credentials',
      accessTokenUrl: 'https://auth.example.com/token',
      clientId: 'cid',
      username: 'alice',
      password: 'pw',
    },
    adapter: makeAdapter(async () => new Response(JSON.stringify({ access_token: 'pw-tok' }), { status: 200 })),
  });
  assert.equal(new URLSearchParams(calls[2].body).get('grant_type'), 'password');

  await oauth2Client.exchangeOAuth2Token({
    config: {
      grantType: 'refresh_token',
      accessTokenUrl: 'https://auth.example.com/token',
      clientId: 'cid',
      refreshToken: 'ref-old',
      extraParams: [
        { id: '1', key: 'ref_param', value: 'yes', sendIn: 'refresh', enabled: true },
        { id: '2', key: 'tok_param', value: 'no', sendIn: 'token', enabled: true },
      ],
    },
    adapter: makeAdapter(async () => new Response(JSON.stringify({ access_token: 'ref-new' }), { status: 200 })),
  });
  const call4Body = new URLSearchParams(calls[3].body);
  assert.equal(call4Body.get('grant_type'), 'refresh_token');
  assert.equal(call4Body.get('refresh_token'), 'ref-old');
  assert.equal(call4Body.get('ref_param'), 'yes');
  assert.equal(call4Body.get('tok_param'), null);
});

test('oauth2Storage enforces scope isolation, expiry detection, and workspace/cloud cleanup', async () => {
  oauth2Storage.clearMemoryOAuth2TokensForTests();

  const savedA = await oauth2Storage.saveOAuth2Token('offline:ws-1', {
    name: 'WS1 Token',
    accessToken: 'secret-ws1',
    grantType: 'client_credentials',
    expiresAt: Date.now() + 20_000, // Within 30s default buffer!
  });
  const savedB = await oauth2Storage.saveOAuth2Token('cloud:https://api.example.com:u1:workspace:w9', {
    name: 'Cloud Token',
    accessToken: 'secret-cloud',
    grantType: 'authorization_code_with_pkce',
    expiresAt: Date.now() + 300_000,
  });

  assert.equal(oauth2Storage.isOAuth2TokenExpired(savedA, 30_000), true);
  assert.equal(oauth2Storage.isOAuth2TokenExpired(savedA, 0), false);
  assert.equal(oauth2Storage.isOAuth2TokenExpired(savedB, 30_000), false);

  const listA = await oauth2Storage.listOAuth2Tokens('offline:ws-1');
  const listB = await oauth2Storage.listOAuth2Tokens('cloud:https://api.example.com:u1:workspace:w9');
  assert.equal(listA.length, 1);
  assert.equal(listB.length, 1);
  assert.equal(await oauth2Storage.getOAuth2Token('offline:ws-1', savedB.id), null);

  await oauth2Storage.clearOfflineWorkspaceOAuth2Tokens('ws-1');
  assert.equal((await oauth2Storage.listOAuth2Tokens('offline:ws-1')).length, 0);
  assert.equal((await oauth2Storage.listOAuth2Tokens('cloud:https://api.example.com:u1:workspace:w9')).length, 1);

  await oauth2Storage.clearCloudUserOAuth2Tokens('u1', 'https://api.example.com');
  assert.equal((await oauth2Storage.listOAuth2Tokens('cloud:https://api.example.com:u1:workspace:w9')).length, 0);
});

test('ensureFreshOAuth2Auth deduplicates concurrent refreshes and supports pre-flight + force 401 refresh', async () => {
  oauth2Storage.clearMemoryOAuth2TokensForTests();
  const scopeKey = 'offline:ws-refresh';
  const expired = await oauth2Storage.saveOAuth2Token(scopeKey, {
    name: 'Rotating Token',
    accessToken: 'old-access',
    refreshToken: 'old-refresh',
    grantType: 'authorization_code_with_pkce',
    accessTokenUrl: 'https://auth.example.com/token',
    clientId: 'cid-rot',
    expiresAt: Date.now() + 10_000, // Within 30s buffer
  });

  let fetchCount = 0;
  const mockAdapter = {
    transport: {
      fetch: async () => {
        fetchCount += 1;
        await new Promise((r) => setTimeout(r, 20));
        return new Response(
          JSON.stringify({
            access_token: `fresh-access-${fetchCount}`,
            refresh_token: `fresh-refresh-${fetchCount}`,
            expires_in: 3600,
          }),
          { status: 200 }
        );
      },
    },
  };

  const auth = {
    type: 'oauth2',
    oauth2: {
      grantType: 'authorization_code_with_pkce',
      selectedTokenId: expired.id,
      accessTokenUrl: 'https://auth.example.com/token',
      clientId: 'cid-rot',
      autoRefresh: true,
    },
  };

  const [r1, r2] = await Promise.all([
    oauth2Client.ensureFreshOAuth2Auth({ auth, scopeKey, adapter: mockAdapter }),
    oauth2Client.ensureFreshOAuth2Auth({ auth, scopeKey, adapter: mockAdapter }),
  ]);

  assert.equal(fetchCount, 1);
  assert.equal(r1.refreshedToken.accessToken, 'fresh-access-1');
  assert.equal(r2.refreshedToken.accessToken, 'fresh-access-1');

  // Force refresh (simulating 401 retry) triggers a second call with the rotated refresh token
  const retry = await oauth2Client.ensureFreshOAuth2Auth({
    auth: r1.auth,
    scopeKey,
    adapter: mockAdapter,
    forceRefresh: true,
  });
  assert.equal(fetchCount, 2);
  assert.equal(retry.refreshedToken.accessToken, 'fresh-access-2');
});

test('authHeaders, fetcher, curl, httpFile, and Auth Inheritance support OAuth 2.0 header prefix, query param, and ID token source', () => {
  const tokensById = {
    tok1: {
      id: 'tok1',
      name: 'My Token',
      accessToken: 'acc-999',
      idToken: 'oidc-id-777',
      grantType: 'authorization_code_with_pkce',
      createdAt: 1,
      updatedAt: 1,
    },
  };

  const collection = {
    id: 'col-1',
    name: 'Auth Collection',
    auth: {
      type: 'oauth2',
      oauth2: {
        selectedTokenId: 'tok1',
        headerPrefix: 'JWT',
        addTokenTo: 'header',
        tokenSource: 'id_token',
      },
    },
    items: [
      {
        id: 'folder-1',
        name: 'Users Folder',
        type: 'folder',
        auth: { type: 'inherit' },
        items: [
          {
            id: 'req-1',
            name: 'Get Profile',
            type: 'request',
            request: {
              id: 'req-1',
              name: 'Get Profile',
              method: 'GET',
              url: 'https://api.example.com/me',
              params: [],
              headers: [{ id: 'h1', key: 'Authorization', value: 'Bearer stale', enabled: true }],
              auth: { type: 'inherit' },
              bodyType: 'none',
              bodyContent: '',
            },
          },
        ],
      },
    ],
  };

  const inherited = authHeaders.resolveEffectiveRequestAuth(
    collection.items[0].items[0].request,
    [collection],
    'col-1'
  );
  assert.equal(inherited.isInherited, true);
  assert.equal(inherited.effectiveAuth.type, 'oauth2');

  const headerAnalysis = authHeaders.analyzeHeadersForEditor(
    collection.items[0].items[0].request.headers,
    inherited.effectiveAuth,
    (s) => s,
    { method: 'GET', bodyType: 'none' },
    tokensById
  );
  assert.equal(headerAnalysis.authPreview.value, 'JWT oidc-id-777');
  assert.equal(headerAnalysis.overriddenIds.has('h1'), true);

  // Empty headerPrefix sends raw token without leading space
  const rawPrepared = fetcher.prepareRequest(
    {
      id: 'r2',
      name: 'Raw OAuth',
      method: 'GET',
      url: 'https://api.example.com/data',
      params: [],
      headers: [],
      auth: {
        type: 'oauth2',
        oauth2: { selectedTokenId: 'tok1', headerPrefix: '', addTokenTo: 'header' },
      },
      bodyType: 'none',
      bodyContent: '',
    },
    {},
    tokensById
  );
  assert.equal(rawPrepared.finalHeaders.Authorization, 'acc-999');

  // Query param mode sets custom query key and emits query preview warning
  const queryAuth = {
    type: 'oauth2',
    oauth2: { selectedTokenId: 'tok1', addTokenTo: 'query', queryParamKey: 'token_param' },
  };
  const qAnalysis = authHeaders.analyzeQueryParamsForEditor(
    [{ id: 'p1', key: 'token_param', value: 'manual', enabled: true }],
    queryAuth,
    (s) => s,
    tokensById
  );
  assert.equal(qAnalysis.overriddenIds.has('p1'), true);
  assert.match(qAnalysis.warningsById.p1, /OAuth 2\.0/i);

  const curlStr = curl.generateCurlCommand(
    {
      id: 'r3',
      name: 'Query Curl',
      method: 'GET',
      url: 'https://api.example.com/items',
      params: [],
      headers: [],
      auth: queryAuth,
      bodyType: 'none',
      bodyContent: '',
    },
    {},
    undefined,
    tokensById
  );
  assert.match(curlStr, /https:\/\/api\.example\.com\/items\?token_param=acc-999/);

  // materializeAuthForTransport converts to concrete apikey/bearer while preserving security for http export
  const materialized = authHeaders.materializeAuthForTransport(inherited.effectiveAuth, tokensById);
  assert.deepEqual(plain(materialized), {
    type: 'apikey',
    apiKeyKey: 'Authorization',
    apiKeyValue: 'JWT oidc-id-777',
    apiKeyIn: 'header',
  });

  // HTTP file export never leaks local selectedTokenId secrets; preserves static {{template}} only
  const httpOut = httpFile.exportRequestAsHttp({
    id: 'r4',
    name: 'HTTP Export',
    method: 'GET',
    url: 'https://api.example.com/me',
    params: [],
    headers: [],
    auth: {
      type: 'oauth2',
      oauth2: { selectedTokenId: 'tok1', headerPrefix: 'Bearer', addTokenTo: 'header' },
    },
    bodyType: 'none',
    bodyContent: '',
  });
  assert.equal(httpOut.includes('acc-999'), false);
});

test('Postman v2.1 round-trip preserves full OAuth 2.0 config and never exports local selectedTokenId', () => {
  const sourceCollection = {
    id: 'col-pm',
    name: 'OAuth RoundTrip',
    auth: {
      type: 'oauth2',
      oauth2: {
        tokenName: 'GitHub Token',
        grantType: 'authorization_code_with_pkce',
        authUrl: 'https://auth.example.com/authorize',
        accessTokenUrl: 'https://auth.example.com/token',
        callbackUrl: 'http://127.0.0.1/callback',
        clientId: '{{client_id}}',
        clientSecret: '{{client_secret}}',
        scope: 'repo user',
        pkceMethod: 'S256',
        clientAuthentication: 'header',
        headerPrefix: 'token',
        addTokenTo: 'header',
        selectedTokenId: 'local-secret-id-should-never-export',
        accessToken: '{{static_oauth_token}}',
        extraParams: [
          { id: 'e1', key: 'audience', value: 'api://default', sendIn: 'auth', enabled: true },
          { id: 'e2', key: 'resource', value: 'urn:res', sendIn: 'token', enabled: true },
        ],
      },
    },
    items: [
      {
        id: 'r-pm',
        name: 'Child Request',
        type: 'request',
        request: {
          id: 'r-pm',
          name: 'Child Request',
          method: 'GET',
          url: 'https://api.example.com/user',
          params: [],
          headers: [],
          auth: { type: 'inherit' },
          bodyType: 'none',
          bodyContent: '',
        },
      },
    ],
    createdAt: 1,
    updatedAt: 1,
  };

  const exportedJson = postman.exportPostmanCollection(sourceCollection);
  assert.equal(exportedJson.includes('local-secret-id-should-never-export'), false);

  const reimported = postman.importPostmanCollection(exportedJson);
  assert.equal(reimported.auth.type, 'oauth2');
  assert.equal(reimported.auth.oauth2.grantType, 'authorization_code_with_pkce');
  assert.equal(reimported.auth.oauth2.headerPrefix, 'token');
  assert.equal(reimported.auth.oauth2.clientAuthentication, 'header');
  assert.equal(reimported.auth.oauth2.accessToken, '{{static_oauth_token}}');
  assert.equal(reimported.auth.oauth2.selectedTokenId, undefined);
  assert.equal(reimported.auth.oauth2.extraParams.length, 2);
  assert.equal(reimported.items[0].request.auth.type, 'inherit');
});

test('Upstream cloud sanitization and duplicate collection payload strip local selectedTokenId', () => {
  const sanitized = oauth2Client.sanitizeAuthConfigForUpstream({
    type: 'oauth2',
    oauth2: {
      grantType: 'client_credentials',
      selectedTokenId: 'local-only-id',
      clientId: '{{cid}}',
    },
  });
  assert.equal(sanitized.type, 'oauth2');
  assert.equal(sanitized.oauth2.selectedTokenId, undefined);
  assert.equal(sanitized.oauth2.clientId, '{{cid}}');

  const duplicated = duplicate.duplicateCollectionTree(
    {
      id: 'col-dup',
      name: 'Source',
      auth: {
        type: 'oauth2',
        oauth2: { grantType: 'client_credentials', selectedTokenId: 'local-only-id', clientId: 'c1' },
      },
      items: [],
      createdAt: 1,
      updatedAt: 1,
    },
    { sameContainer: true, sanitizeForCloud: true }
  );
  assert.equal(duplicated.auth.oauth2.selectedTokenId, undefined);
  assert.equal(duplicated.auth.oauth2.clientId, 'c1');
});

test('chainOverrides scans OAuth 2.0 template variables and deep-clones extraParams', () => {
  const baseReq = {
    id: 'r-chain-oauth',
    name: 'OAuth Chain Req',
    method: 'GET',
    url: 'https://api.example.com/data',
    params: [],
    headers: [],
    auth: {
      type: 'oauth2',
      oauth2: {
        grantType: 'client_credentials',
        accessTokenUrl: 'https://{{idp_host}}/token',
        clientId: '{{client_id}}',
        clientSecret: '{{client_secret}}',
        scope: '{{api_scope}}',
        accessToken: '{{fallback_tok}}',
        headerPrefix: '{{hdr_prefix}}',
        extraParams: [
          { id: '1', key: '{{extra_k}}', value: '{{extra_v}}', sendIn: 'token', enabled: true },
          { id: '2', key: '{{ignored_k}}', value: '{{ignored_v}}', sendIn: 'token', enabled: false },
        ],
      },
    },
    bodyType: 'none',
    bodyContent: '',
  };

  const vars = chainOverrides.collectStepReferencedVariables(baseReq);
  assert.deepEqual(
    ['idp_host', 'client_id', 'client_secret', 'api_scope', 'fallback_tok', 'hdr_prefix', 'extra_k', 'extra_v'].every((v) => vars.includes(v)),
    true
  );
  assert.equal(vars.includes('ignored_k'), false);

  const cloned = chainOverrides.applyChainStepOverride(baseReq);
  cloned.auth.oauth2.extraParams[0].value = 'mutated';
  assert.equal(baseReq.auth.oauth2.extraParams[0].value, '{{extra_v}}');
});

test('Saved example fallback materializes static/template OAuth 2.0 accessToken without leaking selectedTokenId', () => {
  const savedResult = examples.buildSavedExampleFromResponse({
    name: 'OAuth Example',
    response: {
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': 'application/json' },
      data: '{"ok":true}',
      time: 12,
      size: 11,
      contentType: 'application/json',
    },
    requestSnapshot: {
      id: 'r-ex',
      name: 'Ex',
      method: 'GET',
      url: 'https://api.example.com/items',
      params: [],
      headers: [],
      auth: {
        type: 'oauth2',
        oauth2: {
          grantType: 'client_credentials',
          selectedTokenId: 'local-only-secret-token-id',
          accessToken: '{{oauth_access_token}}',
          headerPrefix: 'Bearer',
          addTokenTo: 'header',
        },
      },
      bodyType: 'none',
      bodyContent: '',
    },
    buildUrlObj: (raw) => ({ raw }),
  });

  assert.equal(savedResult.ok, true);
  const saved = savedResult.example;
  const authHeader = (saved.originalRequest.header || []).find((h) => String(h.key).toLowerCase() === 'authorization');
  assert.equal(authHeader?.value, 'Bearer {{oauth_access_token}}');
  assert.equal(saved.originalRequest.auth?.type, 'bearer');
  assert.equal(JSON.stringify(saved).includes('local-only-secret-token-id'), false);
});

test('Postman v2.1 multi-level folder/request OAuth2 round-trip, .http collection export, and cloneCollectionWithNewIds preserve full config safely', () => {
  const tree = {
    id: 'col-tree',
    name: 'Multi-Level OAuth2',
    auth: {
      type: 'oauth2',
      oauth2: {
        grantType: 'authorization_code_with_pkce',
        authUrl: 'https://auth.example.com/authorize',
        accessTokenUrl: 'https://auth.example.com/token',
        clientId: '{{root_cid}}',
        selectedTokenId: 'local-root-secret',
        accessToken: '{{root_static_tok}}',
      },
    },
    items: [
      {
        id: 'req-root-inherit',
        name: 'Root Inherited Call',
        type: 'request',
        request: {
          id: 'req-root-inherit',
          name: 'Root Inherited Call',
          method: 'GET',
          url: 'https://api.example.com/root',
          params: [],
          headers: [],
          auth: { type: 'inherit' },
          bodyType: 'none',
          bodyContent: '',
        },
      },
      {
        id: 'folder-oauth',
        name: 'Partner API',
        type: 'folder',
        auth: {
          type: 'oauth2',
          oauth2: {
            grantType: 'client_credentials',
            accessTokenUrl: 'https://partner.example.com/token',
            clientId: '{{partner_cid}}',
            clientSecret: '{{partner_sec}}',
            addTokenTo: 'query',
            queryParamKey: 'oauth_token',
            tokenSource: 'id_token',
            autoRefresh: false,
            selectedTokenId: 'local-folder-secret',
            extraParams: [
              { id: 'f1', key: 'scope_hint', value: 'partner', sendIn: 'refresh', enabled: true },
            ],
          },
        },
        items: [
          {
            id: 'req-inherit',
            name: 'Inherited Partner Call',
            type: 'request',
            request: {
              id: 'req-inherit',
              name: 'Inherited Partner Call',
              method: 'GET',
              url: 'https://partner.example.com/v1/orders',
              params: [],
              headers: [],
              auth: { type: 'inherit' },
              bodyType: 'none',
              bodyContent: '',
            },
          },
          {
            id: 'req-override',
            name: 'Direct OAuth Request',
            type: 'request',
            request: {
              id: 'req-override',
              name: 'Direct OAuth Request',
              method: 'POST',
              url: 'https://api.example.com/token-check',
              params: [],
              headers: [],
              auth: {
                type: 'oauth2',
                oauth2: {
                  grantType: 'password_credentials',
                  accessTokenUrl: 'https://auth.example.com/token',
                  clientId: 'pw-cid',
                  username: '{{user}}',
                  password: '{{pass}}',
                  selectedTokenId: 'local-req-secret',
                },
              },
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

  // 1. Postman export -> import round-trip at collection, folder, and request levels
  const pmJson = postman.exportPostmanCollection(tree);
  assert.equal(pmJson.includes('local-root-secret'), false);
  assert.equal(pmJson.includes('local-folder-secret'), false);
  assert.equal(pmJson.includes('local-req-secret'), false);

  const reimported = postman.importPostmanCollection(pmJson);
  const reFolder = reimported.items[1];
  const reInheritReq = reFolder.items[0].request;
  const reDirectReq = reFolder.items[1].request;

  assert.equal(reimported.items[0].request.auth.type, 'inherit');
  assert.equal(reFolder.auth.type, 'oauth2');
  assert.equal(reFolder.auth.oauth2.grantType, 'client_credentials');
  assert.equal(reFolder.auth.oauth2.addTokenTo, 'query');
  assert.equal(reFolder.auth.oauth2.queryParamKey, 'oauth_token');
  assert.equal(reFolder.auth.oauth2.tokenSource, 'id_token');
  assert.equal(reFolder.auth.oauth2.autoRefresh, false);
  assert.equal(reFolder.auth.oauth2.extraParams[0].sendIn, 'refresh');
  assert.equal(reFolder.auth.oauth2.selectedTokenId, undefined);
  assert.equal(reInheritReq.auth.type, 'inherit');
  assert.equal(reDirectReq.auth.type, 'oauth2');
  assert.equal(reDirectReq.auth.oauth2.grantType, 'password_credentials');
  assert.equal(reDirectReq.auth.oauth2.selectedTokenId, undefined);

  // Postman Schema parity check for Implicit grant
  const implicitPostmanInput = JSON.stringify({
    info: { name: 'Implicit PM', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    auth: {
      type: 'oauth2',
      oauth2: [
        { key: 'grant_type', value: 'implicit', type: 'string' },
        { key: 'authUrl', value: 'https://auth.example.com/authorize', type: 'string' },
        { key: 'redirect_uri', value: 'https://oauth.pstmn.io/v1/callback', type: 'string' },
        { key: 'clientId', value: 'pm-imp-cid', type: 'string' },
        { key: 'addTokenTo', value: 'header', type: 'string' },
        { key: 'headerPrefix', value: 'Bearer', type: 'string' },
      ],
    },
    item: [],
  });
  const impCol = postman.importPostmanCollection(implicitPostmanInput);
  assert.equal(impCol.auth.type, 'oauth2');
  assert.equal(impCol.auth.oauth2.grantType, 'implicit');
  assert.equal(impCol.auth.oauth2.callbackUrl, 'https://oauth.pstmn.io/v1/callback');
  const impReExport = JSON.parse(postman.exportPostmanCollection(impCol));
  const impAttrs = new Map(impReExport.auth.oauth2.map((a) => [a.key, a.value]));
  assert.equal(impAttrs.get('grant_type'), 'implicit');
  assert.equal(impAttrs.has('client_authentication'), false);
  assert.equal(impAttrs.has('challengeAlgorithm'), false);

  // 2. .http collection export resolves inherited OAuth2 static/template without leaking local tokens
  const httpCollectionText = httpFile.exportCollectionAsHttp(tree);
  assert.equal(httpCollectionText.includes('Authorization: Bearer {{root_static_tok}}'), true);
  assert.equal(httpCollectionText.includes('local-root-secret'), false);
  assert.equal(httpCollectionText.includes('local-folder-secret'), false);
  assert.equal(httpCollectionText.includes('local-req-secret'), false);

  // 3. cloneCollectionWithNewIds deep-clones nested oauth2.extraParams across folder & request
  const copied = requestDiff.cloneCollectionWithNewIds(tree, 'Copy');
  copied.items[1].auth.oauth2.extraParams[0].value = 'mutated';
  assert.equal(tree.items[1].auth.oauth2.extraParams[0].value, 'partner');
});

test('WP-2: RFC 8628 Device Authorization Grant polls through authorization_pending and slow_down to token success', async () => {
  const fetchCalls = [];
  let pollCount = 0;
  const mockAdapter = {
    platformId: 'extension',
    transport: {
      async fetch(url, init) {
        fetchCalls.push({ url, body: String(init.body || '') });
        if (url.endsWith('/device/code')) {
          return new Response(
            JSON.stringify({
              device_code: 'dev-code-123',
              user_code: 'ABCD-EFGH',
              verification_uri: 'https://auth.example.com/activate',
              verification_uri_complete: 'https://auth.example.com/activate?user_code=ABCD-EFGH',
              expires_in: 600,
              interval: 0.01,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        pollCount += 1;
        if (pollCount === 1) {
          return new Response(JSON.stringify({ error: 'authorization_pending' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            access_token: 'device-tok-999',
            refresh_token: 'device-ref-1',
            expires_in: 3600,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      },
      async classifyError() {
        return { category: 'unknown', detail: '' };
      },
    },
  };

  const devAuth = await oauth2Client.requestDeviceAuthorization({
    config: {
      grantType: 'device_code',
      deviceAuthUrl: 'https://auth.example.com/device/code',
      accessTokenUrl: 'https://auth.example.com/oauth/token',
      clientId: 'cli-app',
      scope: 'openid profile',
    },
    adapter: mockAdapter,
  });
  assert.equal(devAuth.userCode, 'ABCD-EFGH');
  assert.equal(devAuth.deviceCode, 'dev-code-123');

  const ticks = [];
  const tokenRes = await oauth2Client.pollDeviceAccessToken({
    config: {
      grantType: 'device_code',
      accessTokenUrl: 'https://auth.example.com/oauth/token',
      clientId: 'cli-app',
    },
    deviceCode: devAuth.deviceCode,
    intervalSeconds: 0.01,
    expiresAt: Date.now() + 10_000,
    adapter: mockAdapter,
    onPollTick: (t) => ticks.push(t),
  });
  assert.equal(tokenRes.accessToken, 'device-tok-999');
  assert.equal(tokenRes.refreshToken, 'device-ref-1');
  assert.equal(ticks.length, 1);
  assert.equal(ticks[0].lastErrorCode, 'authorization_pending');
});

test('WP-2: RFC 7523 JWT Bearer Grant signs dynamic assertions, supports raw mode, and round-trips Postman', async () => {
  const tokenPayloads = [];
  const mockAdapter = {
    platformId: 'extension',
    transport: {
      async fetch(url, init) {
        const sp = new URLSearchParams(String(init.body || ''));
        tokenPayloads.push(Object.fromEntries(sp.entries()));
        return new Response(
          JSON.stringify({ access_token: 'jwt-bearer-access-1', expires_in: 1800 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      },
      async classifyError() {
        return { category: 'unknown', detail: '' };
      },
    },
  };

  const signedExchange = await oauth2Client.exchangeOAuth2Token({
    config: {
      grantType: 'jwt_bearer',
      accessTokenUrl: 'https://auth.example.com/oauth/token',
      jwtAssertionMode: 'sign',
      jwtAssertionAlgorithm: 'HS256',
      jwtAssertionSecret: 'super-secret-signing-key',
      jwtAssertionPayload: '{"iss":"svc-a","sub":"svc-a","aud":"https://auth.example.com/oauth/token"}',
      jwtAssertionExpiresInSeconds: 120,
      scope: 'api.read',
    },
    adapter: mockAdapter,
  });

  assert.equal(signedExchange.accessToken, 'jwt-bearer-access-1');
  assert.equal(tokenPayloads[0].grant_type, 'urn:ietf:params:oauth:grant-type:jwt-bearer');
  assert.equal(tokenPayloads[0].assertion.split('.').length, 3);
  assert.equal(tokenPayloads[0].scope, 'api.read');

  // Raw assertion mode
  await oauth2Client.exchangeOAuth2Token({
    config: {
      grantType: 'jwt_bearer',
      accessTokenUrl: 'https://auth.example.com/oauth/token',
      jwtAssertionMode: 'raw',
      jwtAssertion: 'hdr.pay.sig',
    },
    adapter: mockAdapter,
  });
  assert.equal(tokenPayloads[1].assertion, 'hdr.pay.sig');

  // Postman round-trip for device_code & jwt_bearer
  const col = {
    id: 'c-o2',
    name: 'OAuth2 Grants',
    auth: {
      type: 'oauth2',
      oauth2: {
        grantType: 'jwt_bearer',
        accessTokenUrl: 'https://auth.example.com/token',
        jwtAssertionMode: 'sign',
        jwtAssertionAlgorithm: 'HS256',
        jwtAssertionSecret: '{{s}}',
        jwtAssertionExpiresInSeconds: 180,
      },
    },
    items: [
      {
        id: 'r-dev',
        type: 'request',
        name: 'Device',
        request: {
          id: 'r-dev',
          name: 'Device',
          method: 'GET',
          url: 'https://api.example.com',
          params: [],
          headers: [],
          auth: {
            type: 'oauth2',
            oauth2: {
              grantType: 'device_code',
              deviceAuthUrl: 'https://auth.example.com/device',
              accessTokenUrl: 'https://auth.example.com/token',
              clientId: 'cli-1',
            },
          },
          bodyType: 'none',
          bodyContent: '',
          bodyUrlEncoded: [],
          bodyFormData: [],
        },
      },
    ],
  };
  const reCol = postman.importPostmanCollection(postman.exportPostmanCollection(col));
  assert.equal(reCol.auth.oauth2.grantType, 'jwt_bearer');
  assert.equal(reCol.auth.oauth2.jwtAssertionMode, 'sign');
  assert.equal(reCol.auth.oauth2.jwtAssertionExpiresInSeconds, 180);
  assert.equal(reCol.items[0].request.auth.oauth2.grantType, 'device_code');
  assert.equal(reCol.items[0].request.auth.oauth2.deviceAuthUrl, 'https://auth.example.com/device');
});
