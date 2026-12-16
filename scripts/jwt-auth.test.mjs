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

function decodeB64UrlJson(segment) {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (segment.length % 4)) % 4);
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
}

function b64UrlToBuffer(segment) {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (segment.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

const FIXED_DATE = new Date('2026-01-15T10:00:00.000Z');
const FIXED_UNIX = Math.floor(FIXED_DATE.getTime() / 1000);

test('signJwtToken signs and verifies HS256, HS384, HS512 (plain and Base64 secrets) with auto-claims', async () => {
  for (const [alg, nodeHash] of [
    ['HS256', 'sha256'],
    ['HS384', 'sha384'],
    ['HS512', 'sha512'],
  ]) {
    const secret = 'super-secret-signing-key-123456';
    const { token } = await jwtSigner.signJwtToken({
      config: {
        algorithm: alg,
        secret,
        payload: '{"sub":"user-42","iat":1700000000}',
        headers: '{"kid":"key-main","typ":"at+jwt"}',
        autoIat: true,
        autoJti: true,
        expiresInSeconds: 600,
      },
      now: FIXED_DATE,
      jtiOverride: 'fixed-jti-uuid',
    });

    const [hSeg, pSeg, sSeg] = token.split('.');
    const header = decodeB64UrlJson(hSeg);
    const payload = decodeB64UrlJson(pSeg);
    assert.equal(header.alg, alg);
    assert.equal(header.typ, 'at+jwt');
    assert.equal(header.kid, 'key-main');
    // Manual iat preserved, exp computed from payload.iat + 600, jti filled
    assert.equal(payload.iat, 1700000000);
    assert.equal(payload.exp, 1700000600);
    assert.equal(payload.jti, 'fixed-jti-uuid');

    const expectedSig = nodeCrypto.createHmac(nodeHash, secret).update(`${hSeg}.${pSeg}`).digest();
    assert.equal(Buffer.compare(b64UrlToBuffer(sSeg), expectedSig), 0);
  }

  // Base64-encoded secret
  const rawSecret = Buffer.from('binary-\x00-\xff-secret', 'latin1');
  const { token: b64Tok } = await jwtSigner.signJwtToken({
    config: {
      algorithm: 'HS256',
      secret: rawSecret.toString('base64'),
      isSecretBase64Encoded: true,
      payload: '{"scope":"read"}',
      autoIat: true,
    },
    now: FIXED_DATE,
  });
  const [bh, bp, bs] = b64Tok.split('.');
  const decodedPayload = decodeB64UrlJson(bp);
  assert.equal(decodedPayload.iat, FIXED_UNIX);
  const expectedB64Sig = nodeCrypto.createHmac('sha256', rawSecret).update(`${bh}.${bp}`).digest();
  assert.equal(Buffer.compare(b64UrlToBuffer(bs), expectedB64Sig), 0);
});

test('signJwtToken signs and verifies RS256/384/512, PS256/384/512, and PKCS#1 RSA PEMs', async () => {
  const { privateKey: pkcs8Pem, publicKey } = nodeCrypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const pkcs1KeyObj = nodeCrypto.createPrivateKey(pkcs8Pem);
  const pkcs1Pem = pkcs1KeyObj.export({ type: 'pkcs1', format: 'pem' });

  for (const [alg, nodeHash, pem] of [
    ['RS256', 'RSA-SHA256', pkcs8Pem],
    ['RS384', 'RSA-SHA384', pkcs1Pem],
    ['RS512', 'RSA-SHA512', pkcs8Pem],
  ]) {
    const { token } = await jwtSigner.signJwtToken({
      config: { algorithm: alg, privateKey: pem, payload: '{"aud":"api"}' },
      now: FIXED_DATE,
    });
    const [hSeg, pSeg, sSeg] = token.split('.');
    const verifier = nodeCrypto.createVerify(nodeHash);
    verifier.update(`${hSeg}.${pSeg}`);
    assert.equal(verifier.verify(publicKey, b64UrlToBuffer(sSeg)), true, `${alg} signature should verify`);
  }

  for (const [alg, nodeHash, saltLength] of [
    ['PS256', 'sha256', 32],
    ['PS384', 'sha384', 48],
    ['PS512', 'sha512', 64],
  ]) {
    const { token } = await jwtSigner.signJwtToken({
      config: { algorithm: alg, privateKey: pkcs1Pem, payload: '{"pss":true}' },
      now: FIXED_DATE,
    });
    const [hSeg, pSeg, sSeg] = token.split('.');
    const ok = nodeCrypto.verify(
      nodeHash,
      Buffer.from(`${hSeg}.${pSeg}`),
      { key: publicKey, padding: nodeCrypto.constants.RSA_PKCS1_PSS_PADDING, saltLength },
      b64UrlToBuffer(sSeg)
    );
    assert.equal(ok, true, `${alg} signature should verify`);
  }
});

test('signJwtToken signs and verifies ES256/384/512 with PKCS#8 and SEC1 EC PEMs', async () => {
  for (const [alg, namedCurve, nodeHash] of [
    ['ES256', 'prime256v1', 'sha256'],
    ['ES384', 'secp384r1', 'sha384'],
    ['ES512', 'secp521r1', 'sha512'],
  ]) {
    const { privateKey: pkcs8Pem, publicKey } = nodeCrypto.generateKeyPairSync('ec', {
      namedCurve,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const sec1Pem = nodeCrypto.createPrivateKey(pkcs8Pem).export({ type: 'sec1', format: 'pem' });

    for (const pem of [pkcs8Pem, sec1Pem]) {
      const { token } = await jwtSigner.signJwtToken({
        config: { algorithm: alg, privateKey: pem, payload: '{"ec":1}' },
        now: FIXED_DATE,
      });
      const [hSeg, pSeg, sSeg] = token.split('.');
      const ok = nodeCrypto.verify(
        nodeHash,
        Buffer.from(`${hSeg}.${pSeg}`),
        { key: publicKey, dsaEncoding: 'ieee-p1363' },
        b64UrlToBuffer(sSeg)
      );
      assert.equal(ok, true, `${alg} signature should verify for PEM`);
    }
  }
});

test('signJwtToken fails fast on missing credentials, invalid JSON, or encrypted PEM', async () => {
  await assert.rejects(
    () => jwtSigner.signJwtToken({ config: { algorithm: 'HS256', secret: '' } }),
    /requires a signing secret/
  );
  await assert.rejects(
    () => jwtSigner.signJwtToken({ config: { algorithm: 'HS256', secret: 'abc', payload: '{bad-json}' } }),
    /must be valid JSON/
  );
  await assert.rejects(
    () =>
      jwtSigner.signJwtToken({
        config: {
          algorithm: 'RS256',
          privateKey: '-----BEGIN ENCRYPTED PRIVATE KEY-----\nAAAA\n-----END ENCRYPTED PRIVATE KEY-----',
        },
      }),
    /Encrypted PEM private key requires a Private Key Passphrase/
  );
});

test('prepareRequestAsync attaches JWT to custom header or query param with variable interpolation and signedAuthMeta', async () => {
  const reqHeader = {
    id: 'r-jwt-h',
    name: 'JWT Custom Header',
    method: 'GET',
    url: 'https://api.example.com/profile',
    params: [],
    headers: [{ id: 'h1', key: 'x-jwt-assertion', value: 'stale', enabled: true }],
    auth: {
      type: 'jwt',
      jwt: {
        algorithm: 'HS256',
        secret: '{{jwt_sec}}',
        payload: '{"sub":"{{user_id}}"}',
        addTokenTo: 'header',
        headerName: 'X-JWT-Assertion',
        headerPrefix: 'JWT',
      },
    },
    bodyType: 'none',
    bodyContent: '',
  };

  const preparedHeader = await fetcher.prepareRequestAsync(
    reqHeader,
    { jwt_sec: 'secret-1', user_id: 'alice' },
    {},
    { now: FIXED_DATE }
  );
  assert.equal(preparedHeader.finalHeaders['x-jwt-assertion'], undefined);
  assert.match(preparedHeader.finalHeaders['X-JWT-Assertion'] || '', /^JWT [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  assert.equal(preparedHeader.signedAuthMeta?.mode, 'header');

  const reqQuery = {
    ...reqHeader,
    auth: {
      type: 'jwt',
      jwt: {
        algorithm: 'HS256',
        secret: '{{jwt_sec}}',
        payload: '{"sub":"{{user_id}}"}',
        addTokenTo: 'query',
        queryParamKey: 'access_jwt',
      },
    },
  };
  const preparedQuery = await fetcher.prepareRequestAsync(
    { ...reqQuery, url: 'https://api.example.com/profile?access_jwt=old&keep=1' },
    { jwt_sec: 'secret-1', user_id: 'alice' },
    {},
    { now: FIXED_DATE }
  );
  const parsedUrl = new URL(preparedQuery.finalUrl);
  assert.equal(parsedUrl.searchParams.get('keep'), '1');
  assert.equal(parsedUrl.searchParams.getAll('access_jwt').length, 1);
  assert.equal(preparedQuery.signedAuthMeta?.mode, 'query');
});

test('authHeaders previews, inheritance, cURL async, .http redaction, Postman round-trip, diff, duplicate, and chainOverrides support jwt', async () => {
  const collection = {
    id: 'col-jwt',
    name: 'JWT Collection',
    auth: {
      type: 'jwt',
      jwt: {
        algorithm: 'HS256',
        secret: '{{jwt_secret}}',
        isSecretBase64Encoded: true,
        payload: '{"sub":"{{sub}}"}',
        headers: '{"kid":"k1"}',
        addTokenTo: 'header',
        headerName: 'X-Custom-Auth',
        headerPrefix: '',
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
          url: 'https://api.example.com/data',
          params: [],
          headers: [{ id: 'h-dup', key: 'x-custom-auth', value: 'manual', enabled: true }],
          auth: { type: 'inherit' },
          bodyType: 'none',
          bodyContent: '',
        },
      },
    ],
  };

  const resolved = authHeaders.resolveEffectiveRequestAuth(collection.items[0].request, [collection], 'col-jwt');
  assert.equal(resolved.effectiveAuth.type, 'jwt');
  assert.equal(authHeaders.formatAuthTypeLabel('jwt'), 'JWT Bearer');

  const headerAnalysis = authHeaders.analyzeHeadersForEditor(
    collection.items[0].request.headers,
    resolved.effectiveAuth
  );
  assert.equal(headerAnalysis.authPreviews.length, 1);
  assert.equal(headerAnalysis.authPreviews[0].displayKey, 'X-Custom-Auth');
  assert.ok(headerAnalysis.overriddenIds.has('h-dup'));

  const curlCmd = await curl.generateCurlCommandAsync(
    collection.items[0].request,
    { jwt_secret: Buffer.from('abc').toString('base64'), sub: 'u99' },
    resolved.effectiveAuth,
    {},
    { now: FIXED_DATE }
  );
  assert.match(curlCmd, /-H "X-Custom-Auth: [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+"/);

  const httpText = httpFile.exportCollectionAsHttp({
    ...collection,
    items: [{ ...collection.items[0], request: { ...collection.items[0].request, auth: collection.auth } }],
  });
  assert.ok(httpText.includes('# @auth jwt (alg=HS256, in=header) - token signed at runtime'));
  assert.ok(!httpText.includes('{{jwt_secret}}'));

  // Postman v2.1 round-trip
  const exportedJson = postman.exportPostmanCollection(collection);
  const reimported = postman.importPostmanCollection(exportedJson);
  assert.equal(reimported.auth.type, 'jwt');
  assert.equal(reimported.auth.jwt.algorithm, 'HS256');
  assert.equal(reimported.auth.jwt.secret, '{{jwt_secret}}');
  assert.equal(reimported.auth.jwt.isSecretBase64Encoded, true);
  assert.equal(reimported.auth.jwt.headerName, 'X-Custom-Auth');
  assert.equal(reimported.auth.jwt.headerPrefix, '');

  // Legacy Postman type: "bearer" with key "jwt" must remain bearer
  const legacyBearer = postman.parsePostmanAuth({
    type: 'bearer',
    bearer: [{ key: 'jwt', value: 'static.jwt.token', type: 'string' }],
  });
  assert.equal(legacyBearer.type, 'bearer');
  assert.equal(legacyBearer.bearerToken, 'static.jwt.token');

  // Duplicate, requestDiff, chainOverrides
  const dup = duplicate.duplicateCollectionTree(collection, { sameContainer: true });
  dup.auth.jwt.secret = 'CHANGED';
  assert.equal(collection.auth.jwt.secret, '{{jwt_secret}}');

  const copied = requestDiff.cloneCollectionWithNewIds(collection, 'Copy');
  copied.auth.jwt.headerName = 'X-Other';
  assert.equal(collection.auth.jwt.headerName, 'X-Custom-Auth');

  const diffNorm = requestDiff.normalizeRequestForDiff({
    ...collection.items[0].request,
    auth: collection.auth,
  });
  assert.equal(diffNorm.auth.type, 'jwt');

  const scanned = chainOverrides.collectStepReferencedVariables({
    ...collection.items[0].request,
    auth: collection.auth,
  });
  assert.equal(['jwt_secret', 'sub'].every((v) => scanned.includes(v)), true);
});

test('UI contract: AuthConfigFields displays Beta badge notice for JWT Bearer alongside OAuth 2.0 and AWS Signature', () => {
  const src = fs.readFileSync(
    new URL('../packages/common/src/components/AuthConfigFields.tsx', import.meta.url),
    'utf8'
  );
  const authLocale = fs.readFileSync(
    new URL('../packages/common/src/i18n/locales/en/auth.ts', import.meta.url),
    'utf8'
  );
  assert.match(src, /activeType === 'jwt'/);
  assert.match(src, /t\('auth\.fields\.betaJwt'\)/);
  assert.match(authLocale, /'auth\.fields\.betaJwt':\s*\n?\s*'JWT Bearer signing is currently in beta/);
  assert.match(src, /JwtConfigPanel/);
});

test('WP-4.1: signs EdDSA (Ed25519) via Web Crypto and pure-TS RFC 8032 fallback and verifies with public key', async () => {
  const { privateKey, publicKey } = nodeCrypto.generateKeyPairSync('ed25519', {
    privateKeyEncoding: { format: 'pem', type: 'pkcs8' },
    publicKeyEncoding: { format: 'pem', type: 'spki' },
  });

  // 1. Standard signJwtToken path
  const { token } = await jwtSigner.signJwtToken({
    config: {
      algorithm: 'EdDSA',
      privateKey,
      payload: JSON.stringify({ sub: 'ed-user' }),
    },
  });
  const [hdrB64, payB64, sigB64] = token.split('.');
  assert.equal(decodeB64UrlJson(hdrB64).alg, 'EdDSA');
  assert.equal(decodeB64UrlJson(payB64).sub, 'ed-user');
  const verified1 = nodeCrypto.verify(
    null,
    Buffer.from(`${hdrB64}.${payB64}`),
    publicKey,
    b64UrlToBuffer(sigB64)
  );
  assert.equal(verified1, true);

  // 2. Direct pure-TS RFC 8032 fallback path (used on WebKitGTK / WebViews without WebCrypto Ed25519)
  const der = jwtSigner.pemToPkcs8Der(privateKey, 'EdDSA');
  const pureSig = await ed25519.signEd25519Pkcs8PureTs(der, Buffer.from(`${hdrB64}.${payB64}`));
  const verifiedPure = nodeCrypto.verify(
    null,
    Buffer.from(`${hdrB64}.${payB64}`),
    publicKey,
    Buffer.from(pureSig)
  );
  assert.equal(verifiedPure, true);
});

test('WP-4.1: decrypts PKCS#8 encrypted PEM and legacy OpenSSL encrypted PEM with passphrase and rejects wrong passphrase', async () => {
  const rsaEncPkcs8 = nodeCrypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: {
      format: 'pem',
      type: 'pkcs8',
      cipher: 'aes-256-cbc',
      passphrase: 'correct-horse-battery',
    },
    publicKeyEncoding: { format: 'pem', type: 'spki' },
  });

  const { token } = await jwtSigner.signJwtToken({
    config: {
      algorithm: 'RS256',
      privateKey: rsaEncPkcs8.privateKey,
      privateKeyPassphrase: 'correct-horse-battery',
      payload: JSON.stringify({ sub: 'enc-pkcs8' }),
    },
  });
  const [h1, p1, s1] = token.split('.');
  assert.equal(
    nodeCrypto.createVerify('RSA-SHA256').update(`${h1}.${p1}`).verify(rsaEncPkcs8.publicKey, b64UrlToBuffer(s1)),
    true
  );

  // Legacy PKCS#1 AES-128-CBC Proc-Type: 4,ENCRYPTED
  const rsaEncPkcs1 = nodeCrypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: {
      format: 'pem',
      type: 'pkcs1',
      cipher: 'aes-128-cbc',
      passphrase: 'legacy-passphrase',
    },
    publicKeyEncoding: { format: 'pem', type: 'spki' },
  });
  const { token: legacyTok } = await jwtSigner.signJwtToken({
    config: {
      algorithm: 'RS256',
      privateKey: rsaEncPkcs1.privateKey,
      privateKeyPassphrase: 'legacy-passphrase',
      payload: JSON.stringify({ sub: 'enc-pkcs1' }),
    },
  });
  const [h2, p2, s2] = legacyTok.split('.');
  assert.equal(
    nodeCrypto.createVerify('RSA-SHA256').update(`${h2}.${p2}`).verify(rsaEncPkcs1.publicKey, b64UrlToBuffer(s2)),
    true
  );

  // Missing or wrong passphrase rejects cleanly
  await assert.rejects(
    () =>
      jwtSigner.signJwtToken({
        config: { algorithm: 'RS256', privateKey: rsaEncPkcs8.privateKey, payload: '{}' },
      }),
    /Passphrase/i
  );
  await assert.rejects(
    () =>
      jwtSigner.signJwtToken({
        config: {
          algorithm: 'RS256',
          privateKey: rsaEncPkcs8.privateKey,
          privateKeyPassphrase: 'wrong-passphrase',
          payload: '{}',
        },
      }),
    /Incorrect PEM passphrase/i
  );
});

test('WP-4.1: Postman v2.1 round-trip preserves EdDSA, privateKeyPassphrase, autoIat, autoJti, and expiresInSeconds', () => {
  const col = {
    id: 'col-jwt-parity',
    name: 'JWT Parity',
    auth: {
      type: 'jwt',
      jwt: {
        algorithm: 'EdDSA',
        privateKey: '{{ed_key}}',
        privateKeyPassphrase: '{{ed_pass}}',
        payload: '{"sub":"alice"}',
        addTokenTo: 'header',
        autoIat: true,
        autoJti: true,
        expiresInSeconds: 1800,
      },
    },
    items: [],
    createdAt: 1,
    updatedAt: 1,
  };
  const exported = postman.exportPostmanCollection(col);
  const reimported = postman.importPostmanCollection(exported);
  assert.equal(reimported.auth.type, 'jwt');
  assert.equal(reimported.auth.jwt.algorithm, 'EdDSA');
  assert.equal(reimported.auth.jwt.privateKeyPassphrase, '{{ed_pass}}');
  assert.equal(reimported.auth.jwt.autoIat, true);
  assert.equal(reimported.auth.jwt.autoJti, true);
  assert.equal(reimported.auth.jwt.expiresInSeconds, 1800);
});
