import assert from 'node:assert/strict';
import nodeCrypto from 'node:crypto';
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
      Uint32Array,
      DataView,
      ArrayBuffer,
      BigInt,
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
      JSON,
      Error,
      Number,
      String,
      Boolean,
      btoa,
      atob,
      setTimeout,
      clearTimeout,
      AbortController,
      fetch: (...args) => globalThis.fetch(...args),
      performance,
      crypto: globalThis.crypto,
      console,
      ...globals,
    },
    { filename: fileUrl.pathname }
  );
  return module.exports;
}

const digestAuth = compileTsModule('../packages/common/src/lib/digestAuth.ts');
const ed25519 = compileTsModule('../packages/common/src/lib/ed25519.ts');
const pemDecrypt = compileTsModule('../packages/common/src/lib/pemDecrypt.ts', {
  './digestAuth': digestAuth,
});
const awsSigV4 = compileTsModule('../packages/common/src/lib/awsSigV4.ts');
const jwtSigner = compileTsModule('../packages/common/src/lib/jwtSigner.ts', {
  './ed25519': ed25519,
  './pemDecrypt': pemDecrypt,
});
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
  './digestAuth': digestAuth,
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
  './appVersion': { getAppVersion: () => '1.11.0' },
});
const duplicate = compileTsModule('../packages/common/src/lib/duplicate.ts', {
  './examples': examples,
  './variables': variables,
});
const chainOverrides = compileTsModule('../packages/common/src/lib/chainOverrides.ts', {
  './requestDiff': requestDiff,
  './authHeaders': authHeaders,
});

test('pure MD5 and SHA-512/256 match Node crypto reference vectors', () => {
  for (const input of ['', 'abc', 'message digest', 'Mufasa:http-auth@example.org:Circle of Life']) {
    assert.equal(
      digestAuth.md5Hex(input),
      nodeCrypto.createHash('md5').update(input, 'utf8').digest('hex')
    );
    assert.equal(
      digestAuth.sha512_256Hex(input),
      nodeCrypto.createHash('sha512-256').update(input, 'utf8').digest('hex')
    );
  }
});

test('buildDigestAuthorizationHeader matches RFC 7616 SHA-256, MD5, -sess, auth-int, and legacy RFC 2069', async () => {
  // RFC 7616 Section 3.9.1 SHA-256 example
  const sha256Challenge = digestAuth.parseWwwAuthenticateDigest(
    'Digest realm="http-auth@example.org", qop="auth, auth-int", algorithm=SHA-256, nonce="7ypf/xlj9XXwfDPEoM4URrv/xwf94BcCAzFZH4GiTo0v", opaque="FQhe/qaU925kfnzjCUn0cflq6aS0qN2a"'
  )[0];
  const rfcSha256 = await digestAuth.buildDigestAuthorizationHeader({
    method: 'GET',
    url: 'http://example.org/dir/index.html',
    config: {
      username: 'Mufasa',
      password: 'Circle of Life',
      qop: 'auth',
      clientNonce: 'f2/wE4q74E6zIJEt',
      nonceCount: '00000001',
    },
    challenge: sha256Challenge,
  });
  assert.match(
    rfcSha256.authorizationHeader,
    /response="694dea84e7bfe90435fb5b8a050f4cecdc46ad86da6ce54432325b34d8d2d3e9"/
  );
  assert.match(rfcSha256.authorizationHeader, /algorithm=SHA-256/);
  assert.match(rfcSha256.authorizationHeader, /qop=auth/);
  assert.match(rfcSha256.authorizationHeader, /nc=00000001/);

  // RFC 7616 Section 3.9.1 MD5 example
  const md5Challenge = digestAuth.parseWwwAuthenticateDigest(
    'Digest realm="http-auth@example.org", qop="auth, auth-int", algorithm=MD5, nonce="7ypf/xlj9XXwfDPEoM4URrv/xwf94BcCAzFZH4GiTo0v", opaque="FQhe/qaU925kfnzjCUn0cflq6aS0qN2a"'
  )[0];
  const rfcMd5 = await digestAuth.buildDigestAuthorizationHeader({
    method: 'GET',
    url: 'http://example.org/dir/index.html',
    config: {
      username: 'Mufasa',
      password: 'Circle of Life',
      qop: 'auth',
      clientNonce: 'f2/wE4q74E6zIJEt',
      nonceCount: '00000001',
    },
    challenge: md5Challenge,
  });
  assert.match(rfcMd5.authorizationHeader, /response="94dd9fffd7c537e13f36447a03dae637"/);

  // MD5-sess & SHA-512-256-sess
  const sha512Sess = await digestAuth.buildDigestAuthorizationHeader({
    method: 'POST',
    url: 'https://api.example.com/v1/items?a=1',
    config: {
      username: 'alice',
      password: 'secret',
      realm: 'api',
      nonce: 'server-nonce',
      algorithm: 'SHA-512-256-sess',
      qop: 'auth-int',
      clientNonce: 'deadbeef',
      nonceCount: '2',
    },
    bodyBytes: new TextEncoder().encode('{"hello":"world"}'),
  });
  assert.equal(sha512Sess.algorithm, 'SHA-512-256-sess');
  assert.equal(sha512Sess.qop, 'auth-int');
  assert.equal(sha512Sess.nc, '00000002');
  assert.match(sha512Sess.authorizationHeader, /uri="\/v1\/items\?a=1"/);

  // Legacy RFC 2069 (no qop) + userhash=true
  const legacyChallenge = digestAuth.parseWwwAuthenticateDigest(
    'Digest realm="legacy@example.com", nonce="n99", userhash=true'
  )[0];
  const legacy = await digestAuth.buildDigestAuthorizationHeader({
    method: 'GET',
    url: 'https://example.com/resource',
    config: { username: 'bob', password: 'pw' },
    challenge: legacyChallenge,
  });
  assert.equal(legacy.qop, undefined);
  assert.ok(!legacy.authorizationHeader.includes('qop='));
  assert.match(legacy.authorizationHeader, /userhash=true/);
});

test('parseWwwAuthenticateDigest and selectBestDigestChallenge handle multi-scheme headers', () => {
  const header =
    'Basic realm="fallback", Digest realm="api", nonce="n1", algorithm=MD5, qop="auth", Digest realm="api", nonce="n2", algorithm=SHA-256, qop="auth,auth-int", Digest realm="api", nonce="n3", algorithm=SHA-512-256, qop="auth"';
  const parsed = digestAuth.parseWwwAuthenticateDigest(header);
  assert.equal(parsed.length, 3);
  const bestAuto = digestAuth.selectBestDigestChallenge(parsed);
  assert.equal(bestAuto.algorithm, 'SHA-512-256');
  assert.equal(bestAuto.nonce, 'n3');

  const preferredMd5 = digestAuth.selectBestDigestChallenge(parsed, 'MD5');
  assert.equal(preferredMd5.algorithm, 'MD5');
  assert.equal(preferredMd5.nonce, 'n1');
});

test('executeApiRequest performs 401 challenge-response, caches nonce with nc++, handles stale=true, and respects disableRetryRequest', async () => {
  digestAuth.clearDigestChallengeCache();
  const seenRequests = [];
  let serverNonce = 'nonce-v1';

  const makeAdapter = (mode = 'normal') => ({
    hasHostPermission: async () => true,
    transport: {
      fetch: async (url, init) => {
        const authHdr = init.headers?.Authorization || init.headers?.authorization || null;
        seenRequests.push({ url, authHdr });

        if (mode === 'cors_hidden') {
          return new Response('Unauthorized', { status: 401 });
        }

        if (!authHdr) {
          return new Response('Unauthorized', {
            status: 401,
            headers: {
              'WWW-Authenticate': `Digest realm="test-realm", qop="auth", algorithm=SHA-256, nonce="${serverNonce}", opaque="op123"`,
            },
          });
        }

        if (mode === 'stale_once' && authHdr.includes('nonce="nonce-v1"')) {
          serverNonce = 'nonce-v2';
          return new Response('Stale nonce', {
            status: 401,
            headers: {
              'WWW-Authenticate': `Digest realm="test-realm", qop="auth", algorithm=SHA-256, nonce="${serverNonce}", stale=true`,
            },
          });
        }

        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
      classifyError: async () => ({ category: 'other', code: '', detail: '' }),
    },
  });

  const baseReq = {
    id: 'req-digest-1',
    name: 'Digest Test',
    method: 'POST',
    url: 'https://digest.example.com/protected?x={{val}}',
    params: [],
    headers: [{ id: 'h1', key: 'Authorization', value: 'Bearer stale-manual', enabled: true }],
    auth: {
      type: 'digest',
      digest: {
        username: '{{u}}',
        password: '{{p}}',
      },
    },
    bodyType: 'json',
    bodyContent: '{"msg":"hi"}',
    createdAt: 1,
    updatedAt: 1,
  };
  const vars = { val: '1', u: 'alice', p: 'wonderland' };

  // 1st call: probe (no Authorization, manual Authorization stripped) -> 401 -> retry with nc=00000001
  const res1 = await fetcher.executeApiRequest(baseReq, vars, undefined, makeAdapter('normal'));
  assert.equal(res1.status, 200);
  assert.equal(seenRequests.length, 2);
  assert.equal(seenRequests[0].authHdr, null);
  assert.match(seenRequests[1].authHdr, /nc=00000001/);
  assert.equal(res1.signedAuthMeta?.digest?.retriedOn401, true);
  assert.equal(res1.signedAuthMeta?.digest?.nc, '00000001');
  assert.equal(res1.signedAuthMeta?.digest?.algorithm, 'SHA-256');

  // 2nd call: uses cached nonce with nc=00000002 (zero 401 probe)
  seenRequests.length = 0;
  const res2 = await fetcher.executeApiRequest(baseReq, vars, undefined, makeAdapter('normal'));
  assert.equal(res2.status, 200);
  assert.equal(seenRequests.length, 1);
  assert.match(seenRequests[0].authHdr, /nc=00000002/);
  assert.equal(res2.signedAuthMeta?.digest?.retriedOn401, false);
  assert.equal(res2.signedAuthMeta?.digest?.nc, '00000002');

  // 3rd call: server returns 401 stale=true -> evicts & retries with nonce-v2, nc=00000001
  seenRequests.length = 0;
  const res3 = await fetcher.executeApiRequest(baseReq, vars, undefined, makeAdapter('stale_once'));
  assert.equal(res3.status, 200);
  assert.equal(seenRequests.length, 2);
  assert.match(seenRequests[1].authHdr, /nonce="nonce-v2"/);
  assert.match(seenRequests[1].authHdr, /nc=00000001/);
  assert.equal(res3.signedAuthMeta?.digest?.retriedOn401, true);
  assert.equal(res3.signedAuthMeta?.digest?.stale, true);

  // 4th call: disableRetryRequest stops at 401
  digestAuth.clearDigestChallengeCache();
  seenRequests.length = 0;
  const noRetryReq = {
    ...baseReq,
    auth: { type: 'digest', digest: { ...baseReq.auth.digest, disableRetryRequest: true } },
  };
  const res4 = await fetcher.executeApiRequest(noRetryReq, vars, undefined, makeAdapter('normal'));
  assert.equal(res4.status, 401);
  assert.equal(seenRequests.length, 1);

  // 5th call: Web mode (no adapter) with missing WWW-Authenticate sets corsChallengeBlocked
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('Unauthorized', { status: 401 });
  try {
    const res5 = await fetcher.executeApiRequest(baseReq, vars);
    assert.equal(res5.status, 401);
    assert.equal(res5.signedAuthMeta?.digest?.corsChallengeBlocked, true);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Postman v2.1 round-trip, cURL --digest export/import, .http annotation, and helpers work for digest auth', () => {
  const digestAuthCfg = {
    type: 'digest',
    digest: {
      username: '{{d_user}}',
      password: '{{d_pass}}',
      realm: 'api@example.com',
      nonce: 'n123',
      algorithm: 'SHA-256-sess',
      qop: 'auth-int',
      nonceCount: '00000003',
      clientNonce: 'cn99',
      opaque: 'op1',
      disableRetryRequest: true,
    },
  };

  // authHeaders normalization, equality, and header preview
  const normalized = authHeaders.normalizeItemAuth(digestAuthCfg);
  assert.equal(authHeaders.areAuthConfigsEqual(digestAuthCfg, normalized), true);
  assert.equal(authHeaders.formatAuthTypeLabel('digest'), 'Digest Auth');
  const previews = authHeaders.deriveAuthHeaderPreviews(digestAuthCfg, (s) => s.replace('{{d_user}}', 'alice'));
  assert.equal(previews.length, 1);
  assert.equal(previews[0].normalizedKey, 'authorization');
  assert.match(previews[0].value, /Digest username="alice", algorithm=SHA-256-sess/);

  // Postman v2.1 round-trip
  const reqObj = {
    id: 'r1',
    name: 'Digest Endpoint',
    method: 'GET',
    url: 'https://httpbin.org/digest-auth/auth/user/passwd',
    params: [],
    headers: [],
    auth: digestAuthCfg,
    bodyType: 'none',
    bodyContent: '',
    createdAt: 1,
    updatedAt: 1,
  };
  const col = {
    id: 'c1',
    name: 'Digest Collection',
    auth: { type: 'none' },
    items: [{ id: 'item1', type: 'request', name: 'Digest Endpoint', request: reqObj }],
    createdAt: 1,
    updatedAt: 1,
  };
  const exportedJson = postman.exportPostmanCollection(col);
  const { collection: reimported, authImportSummary } = postman.importPostmanCollectionWithSummary(exportedJson);
  assert.equal(authImportSummary.unsupportedCount, 0);
  assert.deepEqual(
    JSON.parse(JSON.stringify(reimported.items[0].request.auth)),
    JSON.parse(JSON.stringify(digestAuthCfg))
  );

  // cURL export & import
  const curlStr = curl.generateCurlCommand(reqObj, { d_user: 'alice', d_pass: 's3cr3t' });
  assert.match(curlStr, /--digest/);
  assert.match(curlStr, /-u "alice:s3cr3t"/);
  const parsedCurl = curl.parseCurlCommand(curlStr);
  assert.equal(parsedCurl.auth?.type, 'digest');
  assert.equal(parsedCurl.auth?.digest?.username, 'alice');
  assert.equal(parsedCurl.auth?.digest?.password, 's3cr3t');

  // Order-independent cURL import (-u before --digest)
  const parsedCurlRev = curl.parseCurlCommand("curl -u 'bob:pw:with:colon' --digest https://example.com/d");
  assert.equal(parsedCurlRev.auth?.type, 'digest');
  assert.equal(parsedCurlRev.auth?.digest?.username, 'bob');
  assert.equal(parsedCurlRev.auth?.digest?.password, 'pw:with:colon');

  // .http export does not leak password
  const httpText = httpFile.exportRequestAsHttp(reqObj);
  assert.match(httpText, /# @auth digest \(alg=SHA-256-sess, qop=auth-int\)/);
  assert.ok(!httpText.includes('{{d_pass}}'));

  // duplicate, requestDiff, and chainOverrides
  const dup = duplicate.duplicateCollectionTree(col, { sameContainer: true });
  dup.items[0].request.auth.digest.password = 'CHANGED';
  assert.equal(col.items[0].request.auth.digest.password, '{{d_pass}}');

  const copied = requestDiff.cloneCollectionWithNewIds(col, 'Copy');
  copied.items[0].request.auth.digest.username = 'other';
  assert.equal(col.items[0].request.auth.digest.username, '{{d_user}}');

  const diffNorm = requestDiff.normalizeRequestForDiff(reqObj);
  assert.equal(diffNorm.auth.type, 'digest');
  assert.equal(diffNorm.auth.digest.username, '{{d_user}}');

  const varsFound = chainOverrides.collectStepReferencedVariables(reqObj);
  assert.ok(varsFound.includes('d_user'));
  assert.ok(varsFound.includes('d_pass'));
});

test('UI contract: AuthConfigFields displays Beta badge notice for Digest Auth and ResponseViewer renders Digest metadata', () => {
  const authFieldsSrc = fs.readFileSync(
    new URL('../packages/common/src/components/AuthConfigFields.tsx', import.meta.url),
    'utf8'
  );
  const authLocale = fs.readFileSync(
    new URL('../packages/common/src/i18n/locales/en/auth.ts', import.meta.url),
    'utf8'
  );
  assert.match(authFieldsSrc, /activeType === 'digest'/);
  assert.match(authFieldsSrc, /t\('auth\.fields\.betaDigest'\)/);
  assert.match(authLocale, /'auth\.fields\.betaDigest':\s*\n?\s*'Digest Auth is currently in beta/);
  assert.match(authFieldsSrc, /DigestConfigPanel/);

  const respViewerSrc = fs.readFileSync(
    new URL('../packages/common/src/components/ResponseViewer.tsx', import.meta.url),
    'utf8'
  );
  assert.match(respViewerSrc, /signedAuthMeta\?\.digest/);
  assert.match(respViewerSrc, /corsChallengeBlocked/);
});
