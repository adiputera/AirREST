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

const ed25519 = compileTsModule('../packages/common/src/lib/ed25519.ts');
const pemDecrypt = compileTsModule('../packages/common/src/lib/pemDecrypt.ts', {
  './digestAuth': { md5Hex: () => '' },
});
const jwtSigner = compileTsModule('../packages/common/src/lib/jwtSigner.ts', {
  './ed25519': ed25519,
  './pemDecrypt': pemDecrypt,
});
const oauth1Signer = compileTsModule('../packages/common/src/lib/oauth1Signer.ts', {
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
  './digestAuth': {},
  './jwtSigner': jwtSigner,
  './oauth1Signer': oauth1Signer,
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
  './appVersion': { getAppVersion: () => '1.15.0' },
});
const duplicate = compileTsModule('../packages/common/src/lib/duplicate.ts', {
  './examples': examples,
  './variables': variables,
});

test('RFC 5849 official HMAC-SHA1 vector produces exact base string and signature', async () => {
  const signed = await oauth1Signer.signOAuth1Request({
    method: 'GET',
    url: 'http://photos.example.net/photos?file=vacation.jpg&size=original',
    headers: {},
    config: {
      signatureMethod: 'HMAC-SHA1',
      consumerKey: 'dpf43f3p2l4k3l03',
      consumerSecret: 'kd94hf93k423kf44',
      token: 'nnch734d00sl2jdk',
      tokenSecret: 'pfkkdhi9sl3r4s00',
      timestamp: '1191242096',
      nonce: 'kllo9940pd9333jh',
      version: '1.0',
      addParamsToHeader: true,
      encodeSignature: true,
    },
  });

  assert.equal(
    signed.signatureBaseString,
    'GET&http%3A%2F%2Fphotos.example.net%2Fphotos&file%3Dvacation.jpg%26oauth_consumer_key%3Ddpf43f3p2l4k3l03%26oauth_nonce%3Dkllo9940pd9333jh%26oauth_signature_method%3DHMAC-SHA1%26oauth_timestamp%3D1191242096%26oauth_token%3Dnnch734d00sl2jdk%26oauth_version%3D1.0%26size%3Doriginal'
  );
  assert.equal(signed.signature, 'tR3+Ty81lMeYAr/Fid0kMTYa/WM=');
  assert.equal(
    signed.finalHeaders.Authorization.includes('oauth_signature="tR3%2BTy81lMeYAr%2FFid0kMTYa%2FWM%3D"'),
    true
  );
});

test('signOAuth1Request supports HMAC-SHA256, HMAC-SHA512, PLAINTEXT, RSA-SHA256, and oauth_body_hash', async () => {
  // HMAC-SHA256 & HMAC-SHA512 + realm + oauth_body_hash
  for (const method of ['HMAC-SHA256', 'HMAC-SHA512']) {
    const out = await oauth1Signer.signOAuth1Request({
      method: 'POST',
      url: 'https://api.example.com:443/v1/orders?filter=open',
      headers: { 'Content-Type': 'application/json' },
      bodyText: '{"id":42}',
      config: {
        signatureMethod: method,
        consumerKey: 'ck-1',
        consumerSecret: 'cs-1',
        token: 'tok-1',
        tokenSecret: 'ts-1',
        realm: 'OrdersAPI',
        timestamp: '1700000000',
        nonce: 'n1',
        includeBodyHash: true,
      },
    });
    assert.equal(out.finalHeaders.Authorization.startsWith('OAuth realm="OrdersAPI", '), true);
    assert.equal(out.finalHeaders.Authorization.includes('oauth_body_hash='), true);
    assert.equal(out.signatureBaseString.includes('https%3A%2F%2Fapi.example.com%2Fv1%2Forders'), true);
  }

  // PLAINTEXT
  const pt = await oauth1Signer.signOAuth1Request({
    method: 'GET',
    url: 'https://api.example.com/ping',
    headers: {},
    config: {
      signatureMethod: 'PLAINTEXT',
      consumerKey: 'ck',
      consumerSecret: 'cs&1',
      token: 'tk',
      tokenSecret: 'ts!',
      timestamp: '1700000000',
      nonce: 'n2',
      encodeSignature: false,
    },
  });
  assert.equal(pt.signature, 'cs%261&ts%21');
  assert.equal(pt.finalHeaders.Authorization.includes('oauth_signature="cs%261&ts%21"'), true);

  // RSA-SHA256 verified against Node crypto public key
  const { publicKey, privateKey } = nodeCrypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const rsaOut = await oauth1Signer.signOAuth1Request({
    method: 'GET',
    url: 'https://api.example.com/rsa',
    headers: {},
    config: {
      signatureMethod: 'RSA-SHA256',
      consumerKey: 'rsa-ck',
      privateKey,
      timestamp: '1700000000',
      nonce: 'n3',
    },
  });
  const verifier = nodeCrypto.createVerify('RSA-SHA256');
  verifier.update(rsaOut.signatureBaseString);
  assert.equal(verifier.verify(publicKey, rsaOut.signature, 'base64'), true);
});

test('signOAuth1Request places params in query string or form-urlencoded body when addParamsToHeader=false', async () => {
  // Query mode
  const qRes = await oauth1Signer.signOAuth1Request({
    method: 'GET',
    url: 'https://api.example.com/items?page=2',
    headers: {},
    config: {
      signatureMethod: 'HMAC-SHA1',
      consumerKey: 'ck',
      consumerSecret: 'cs',
      timestamp: '1700000000',
      nonce: 'nq',
      addParamsToHeader: false,
    },
  });
  assert.equal(qRes.finalHeaders.Authorization, undefined);
  assert.equal(qRes.signedAuthMeta.mode, 'query');
  const qUrl = new URL(qRes.finalUrl);
  assert.equal(qUrl.searchParams.get('page'), '2');
  assert.equal(qUrl.searchParams.get('oauth_consumer_key'), 'ck');
  assert.equal(Boolean(qUrl.searchParams.get('oauth_signature')), true);

  // Form-urlencoded body mode
  const bRes = await oauth1Signer.signOAuth1Request({
    method: 'POST',
    url: 'https://api.example.com/submit',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    bodyText: 'alpha=1&beta=two',
    isFormUrlEncoded: true,
    config: {
      signatureMethod: 'HMAC-SHA256',
      consumerKey: 'ck',
      consumerSecret: 'cs',
      timestamp: '1700000000',
      nonce: 'nb',
      addParamsToHeader: false,
    },
  });
  assert.equal(bRes.signedAuthMeta.mode, 'body');
  const bodySp = new URLSearchParams(bRes.finalBody);
  assert.equal(bodySp.get('alpha'), '1');
  assert.equal(bodySp.get('oauth_consumer_key'), 'ck');
  assert.equal(Boolean(bodySp.get('oauth_signature')), true);
});

test('prepareRequestAsync, authHeaders, cURL, .http, duplicate, requestDiff, and Postman round-trip OAuth 1.0 safely', async () => {
  const req = {
    id: 'req-o1',
    name: 'OAuth1 Endpoint',
    method: 'GET',
    url: 'https://api.example.com/v1/me',
    params: [],
    headers: [{ id: 'h1', key: 'Authorization', value: 'Bearer stale', enabled: true }],
    auth: {
      type: 'oauth1',
      oauth1: {
        signatureMethod: 'HMAC-SHA256',
        consumerKey: '{{ck}}',
        consumerSecret: '{{cs}}',
        token: '{{tok}}',
        tokenSecret: '{{ts}}',
        realm: 'ExampleRealm',
        addParamsToHeader: true,
        includeBodyHash: true,
      },
    },
    bodyType: 'none',
    bodyContent: '',
    bodyUrlEncoded: [],
    bodyFormData: [],
  };

  const analysis = authHeaders.analyzeHeadersForEditor(req.headers, req.auth, (s) => s);
  assert.equal(analysis.authPreviews.length, 1);
  assert.equal(analysis.authPreviews[0].authType, 'oauth1');
  assert.equal(analysis.overriddenIds.has('h1'), true);

  const prepared = await fetcher.prepareRequestAsync(req, {
    ck: 'key-1',
    cs: 'sec-1',
    tok: 'tok-1',
    ts: 'tsec-1',
  });
  assert.equal(prepared.finalHeaders.Authorization.startsWith('OAuth realm="ExampleRealm", '), true);
  assert.equal(prepared.finalHeaders.Authorization.includes('sec-1'), false);

  const curlCmd = await curl.generateCurlCommandAsync(req, {
    ck: 'key-1',
    cs: 'sec-1',
    tok: 'tok-1',
    ts: 'tsec-1',
  });
  assert.equal(curlCmd.includes('Authorization: OAuth'), true);
  assert.equal(curlCmd.includes('sec-1'), false);

  const httpOut = httpFile.exportRequestAsHttp(req);
  assert.equal(httpOut.includes('# @auth oauth1 (method=HMAC-SHA256, in=header)'), true);
  assert.equal(httpOut.includes('{{cs}}'), false);

  const col = {
    id: 'col-1',
    name: 'OAuth1 Col',
    auth: { type: 'none' },
    items: [{ id: 'it-1', type: 'request', name: req.name, request: req }],
  };
  const exportedPm = postman.exportPostmanCollection(col);
  const reimported = postman.importPostmanCollection(exportedPm);
  const reReq = reimported.items[0].request;
  assert.equal(reReq.auth.type, 'oauth1');
  assert.equal(reReq.auth.oauth1.signatureMethod, 'HMAC-SHA256');
  assert.equal(reReq.auth.oauth1.realm, 'ExampleRealm');
  assert.equal(reReq.auth.oauth1.includeBodyHash, true);

  const duplicatedItem = duplicate.duplicateItemSubtree(col.items[0], { sameCollection: true });
  assert.deepEqual(JSON.parse(JSON.stringify(duplicatedItem.request.auth)), req.auth);
  const diffNorm = requestDiff.normalizeRequestForDiff(req);
  assert.equal(diffNorm.auth.oauth1.consumerKey, '{{ck}}');
  const modifiedCol = {
    ...col,
    items: [{
      ...col.items[0],
      request: {
        ...req,
        auth: { type: 'oauth1', oauth1: { ...req.auth.oauth1, realm: 'ModifiedRealm' } },
      },
    }],
  };
  const colDiff = requestDiff.compareCollections(col, modifiedCol);
  assert.equal(colDiff.modified.length, 1);
});
