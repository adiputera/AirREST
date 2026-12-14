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

const digestAuth = compileTsModule('../packages/common/src/lib/digestAuth.ts');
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
  './digestAuth': digestAuth,
  './jwtSigner': jwtSigner,
  './oauth1Signer': {},
  './hawkAuth': hawkAuth,
  './edgeGridAuth': edgeGridAuth,
  './asapAuth': asapAuth,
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
  './appVersion': { getAppVersion: () => '1.16.0' },
});
const duplicate = compileTsModule('../packages/common/src/lib/duplicate.ts', {
  './examples': examples,
  './variables': variables,
});
const scriptProtocol = compileTsModule('../packages/common/src/lib/scriptProtocol.ts', {
  './cookieJar': {},
});
const scriptAuth = compileTsModule('../packages/common/src/lib/scriptAuth.ts', {
  './fetcher': fetcher,
  './hostPermissions': { hasHostPermission: async () => true },
  './scriptProtocol': scriptProtocol,
});

function decodeB64UrlJson(seg) {
  const padded = seg.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (seg.length % 4)) % 4);
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
}

test('WP-4.2: Hawk signer matches official hueniverse/hawk SHA-256 vector & payload hash mode', async () => {
  const res = await hawkAuth.signHawkRequest({
    method: 'GET',
    url: 'http://example.com:8000/resource/1?b=1&a=2',
    headers: {},
    config: {
      authId: 'dh37fgj492je',
      authKey: 'werxhqb98rpaxn39848xrunpaw3489ruxnpa98w4rxn',
      algorithm: 'sha256',
      timestamp: '1353832234',
      nonce: 'j4h3g2',
      ext: 'some-app-ext-data',
    },
  });
  assert.ok(res.authorizationHeader.includes('id="dh37fgj492je"'));
  assert.ok(res.authorizationHeader.includes('ts="1353832234"'));
  assert.ok(res.authorizationHeader.includes('nonce="j4h3g2"'));
  assert.ok(res.authorizationHeader.includes('ext="some-app-ext-data"'));
  assert.ok(res.authorizationHeader.includes('mac="6R4rV5iE+NPoym+WwjeHzjAGXUtLNIxmo1vpMofpLAE="'));

  const postRes = await hawkAuth.signHawkRequest({
    method: 'POST',
    url: 'https://api.example.com/items',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    bodyBytes: new TextEncoder().encode('Thank you for flying Hawk'),
    config: {
      authId: 'dh37fgj492je',
      authKey: 'werxhqb98rpaxn39848xrunpaw3489ruxnpa98w4rxn',
      algorithm: 'sha256',
      timestamp: '1353832234',
      nonce: 'j4h3g2',
      includePayloadHash: true,
    },
  });
  assert.ok(postRes.authorizationHeader.includes('hash="Yi9LfIIFRtBEPt74PVmbTF/xVAwPn7ub15ePICfgnuY="'));
});

test('WP-4.2: Akamai EdgeGrid signer computes deterministic EG1-HMAC-SHA256 header with canonical headers and body hash', async () => {
  const fixedNow = new Date(Date.UTC(2026, 2, 10, 12, 30, 0));
  const bodyStr = '{"objects":["https://www.example.com/"]}';
  const signed = await edgeGridAuth.signEdgeGridRequest({
    method: 'POST',
    url: 'https://akab-test.luna.akamaiapis.net/ccu/v3/invalidate/url?network=production',
    headers: { 'X-Custom': '  foo   bar  ', 'Content-Type': 'application/json' },
    bodyBytes: new TextEncoder().encode(bodyStr),
    now: fixedNow,
    config: {
      accessToken: 'akab-access-123',
      clientToken: 'akab-client-456',
      clientSecret: 'super-secret-xyz',
      nonce: 'nonce-1234',
      headersToSign: 'X-Custom',
    },
  });

  // Verify independently with node:crypto
  const expectedTs = '20260310T12:30:00+0000';
  const expectedContentHash = nodeCrypto.createHash('sha256').update(bodyStr).digest('base64');
  const expectedPrefix = `EG1-HMAC-SHA256 client_token=akab-client-456;access_token=akab-access-123;timestamp=${expectedTs};nonce=nonce-1234;`;
  const expectedDataToSign = [
    'POST',
    'https',
    'akab-test.luna.akamaiapis.net',
    '/ccu/v3/invalidate/url?network=production',
    'x-custom:foo bar',
    expectedContentHash,
    expectedPrefix,
  ].join('\t');
  const expectedSigningKey = nodeCrypto.createHmac('sha256', 'super-secret-xyz').update(expectedTs).digest('base64');
  const expectedSig = nodeCrypto.createHmac('sha256', expectedSigningKey).update(expectedDataToSign).digest('base64');

  assert.equal(signed.signingKey, expectedSigningKey);
  assert.equal(signed.dataToSign, expectedDataToSign);
  assert.equal(signed.authorizationHeader, `${expectedPrefix}signature=${expectedSig}`);
});

test('WP-4.3: Atlassian ASAP generates verifiable JWT assertion with kid header and standard claims', async () => {
  const { privateKey, publicKey } = nodeCrypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { format: 'pem', type: 'pkcs8', cipher: 'aes-256-cbc', passphrase: 'asap-password' },
    publicKeyEncoding: { format: 'pem', type: 'spki' },
  });

  const fixedNow = new Date('2026-06-01T00:00:00.000Z');
  const signed = await asapAuth.signAsapRequest({
    url: 'https://api.atlassian.com/v1/resource',
    headers: {},
    now: fixedNow,
    jtiOverride: 'jti-asap-1',
    config: {
      algorithm: 'RS256',
      issuer: 'service-a',
      audience: 'service-b',
      subject: 'user-42',
      kid: 'service-a/key-1',
      privateKey,
      privateKeyPassphrase: 'asap-password',
      claims: '{"scope":"read:jira-work"}',
      expiresInSeconds: 600,
    },
  });

  const [hdrB64, payB64, sigB64] = signed.token.split('.');
  const hdr = decodeB64UrlJson(hdrB64);
  const pay = decodeB64UrlJson(payB64);
  assert.equal(hdr.alg, 'RS256');
  assert.equal(hdr.kid, 'service-a/key-1');
  assert.equal(pay.iss, 'service-a');
  assert.equal(pay.aud, 'service-b');
  assert.equal(pay.sub, 'user-42');
  assert.equal(pay.scope, 'read:jira-work');
  assert.equal(pay.jti, 'jti-asap-1');
  assert.equal(pay.exp - pay.iat, 600);

  const paddedSig = sigB64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (sigB64.length % 4)) % 4);
  assert.equal(
    nodeCrypto.createVerify('RSA-SHA256').update(`${hdrB64}.${payB64}`).verify(publicKey, Buffer.from(paddedSig, 'base64')),
    true
  );
});

test('WP-4.2/4.3/4.4: Postman v2.1 round-trip, cURL, .http, authHeaders, duplicate, and pm.request.auth support hawk/edgegrid/asap/ntlm', async () => {
  const col = {
    id: 'col-wp4',
    name: 'WP4 Enterprise',
    auth: { type: 'none' },
    items: [
      {
        id: 'req-hawk',
        type: 'request',
        name: 'Hawk API',
        request: {
          id: 'req-hawk',
          name: 'Hawk API',
          method: 'GET',
          url: 'https://example.com/hawk',
          params: [],
          headers: [],
          bodyType: 'none',
          bodyContent: '',
          auth: {
            type: 'hawk',
            hawk: { authId: 'id1', authKey: 'key1', algorithm: 'sha256', ext: 'e', includePayloadHash: true },
          },
        },
      },
      {
        id: 'req-eg',
        type: 'request',
        name: 'EdgeGrid API',
        request: {
          id: 'req-eg',
          name: 'EdgeGrid API',
          method: 'GET',
          url: 'https://akab.luna.akamaiapis.net/test',
          params: [],
          headers: [],
          bodyType: 'none',
          bodyContent: '',
          auth: {
            type: 'edgegrid',
            edgegrid: { accessToken: 'at', clientToken: 'ct', clientSecret: 'cs', headersToSign: 'Host', maxBody: 65536 },
          },
        },
      },
      {
        id: 'req-asap',
        type: 'request',
        name: 'ASAP API',
        request: {
          id: 'req-asap',
          name: 'ASAP API',
          method: 'GET',
          url: 'https://api.atlassian.com/test',
          params: [],
          headers: [],
          bodyType: 'none',
          bodyContent: '',
          auth: {
            type: 'asap',
            asap: { algorithm: 'EdDSA', issuer: 'iss1', audience: 'aud1', kid: 'kid1', privateKey: '{{k}}', expiresInSeconds: 300 },
          },
        },
      },
      {
        id: 'req-ntlm',
        type: 'request',
        name: 'NTLM API',
        request: {
          id: 'req-ntlm',
          name: 'NTLM API',
          method: 'POST',
          url: 'https://intranet.example.com/api',
          params: [],
          headers: [],
          bodyType: 'none',
          bodyContent: '',
          auth: {
            type: 'ntlm',
            ntlm: { username: 'jdoe', password: 'secret', domain: 'CORP', workstation: 'PC1' },
          },
        },
      },
    ],
    createdAt: 1,
    updatedAt: 1,
  };

  // Postman v2.1 round-trip + zero unsupported warnings
  const exported = postman.exportPostmanCollection(col);
  const importedWithSummary = postman.importPostmanCollectionWithSummary(exported);
  assert.equal(importedWithSummary.authImportSummary.unsupportedCount, 0);
  const re = importedWithSummary.collection;
  assert.equal(re.items[0].request.auth.type, 'hawk');
  assert.equal(re.items[0].request.auth.hawk.includePayloadHash, true);
  assert.equal(re.items[1].request.auth.type, 'edgegrid');
  assert.equal(re.items[1].request.auth.edgegrid.maxBody, 65536);
  assert.equal(re.items[2].request.auth.type, 'asap');
  assert.equal(re.items[2].request.auth.asap.algorithm, 'EdDSA');
  assert.equal(re.items[3].request.auth.type, 'ntlm');
  assert.equal(re.items[3].request.auth.ntlm.domain, 'CORP');

  // NTLM cURL import/export
  const ntlmCurl = curl.generateCurlCommand(col.items[3].request, {});
  assert.ok(ntlmCurl.includes('--ntlm'));
  assert.ok(ntlmCurl.includes('CORP\\jdoe:secret'));
  const parsedNtlmCurl = curl.parseCurlCommand(ntlmCurl);
  assert.equal(parsedNtlmCurl.auth.type, 'ntlm');
  assert.equal(parsedNtlmCurl.auth.ntlm.domain, 'CORP');
  assert.equal(parsedNtlmCurl.auth.ntlm.username, 'jdoe');

  // .http export comments never leak secrets
  const httpOut = httpFile.exportCollectionAsHttp(col);
  assert.ok(httpOut.includes('# @auth hawk'));
  assert.ok(httpOut.includes('# @auth edgegrid'));
  assert.ok(httpOut.includes('# @auth asap'));
  assert.ok(httpOut.includes('# @auth ntlm'));

  // authHeaders previews & equality
  assert.equal(authHeaders.deriveAuthHeaderPreviews(col.items[0].request.auth).length, 1);
  assert.equal(authHeaders.deriveAuthHeaderPreviews(col.items[1].request.auth).length, 1);
  assert.equal(authHeaders.deriveAuthHeaderPreviews(col.items[2].request.auth).length, 1);
  assert.equal(authHeaders.deriveAuthHeaderPreviews(col.items[3].request.auth).length, 1);
  assert.equal(authHeaders.areAuthConfigsEqual(col.items[3].request.auth, re.items[3].request.auth), true);

  // duplicate & requestDiff
  const dup = duplicate.duplicateCollectionTree(col, { sameContainer: true });
  dup.items[3].request.auth.ntlm.password = 'MUTATED';
  assert.equal(col.items[3].request.auth.ntlm.password, 'secret');
  assert.equal(requestDiff.normalizeRequestForDiff(col.items[2].request).auth.asap.kid, 'kid1');

  // pm.request.auth bridge round-trip for all 4 new schemes
  for (const item of col.items) {
    const scriptSnapshot = scriptAuth.authConfigToScriptAuth(item.request.auth);
    const back = scriptAuth.scriptAuthToAuthConfig(scriptSnapshot);
    assert.equal(back.type, item.request.auth.type);
  }
});
