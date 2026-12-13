import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const sandboxPage = fs.readFileSync(new URL('../apps/extension/public/sandbox.html', import.meta.url), 'utf8');
const inlineScript = sandboxPage.match(/<script>([\s\S]*?)<\/script>/)?.[1];

if (!inlineScript) {
  throw new Error('sandbox.html must contain one inline script');
}

function createSandboxHarness(location) {
  const messages = [];
  let messageListener;
  const parent = {
    postMessage(message, targetOrigin) {
      messages.push({ message, targetOrigin });
    },
  };
  const window = {
    parent,
    addEventListener(eventName, listener) {
      if (eventName === 'message') messageListener = listener;
    },
  };

  vm.runInNewContext(inlineScript, { window, location, console, TextEncoder });
  if (!messageListener) throw new Error('sandbox did not register a message listener');

  return {
    dispatch({
      origin,
      source = parent,
      script = "pm.environment.set('verified', 'yes');",
      environment = {},
      collectionVariables = {},
      variables = {},
      request,
      iterationData,
      info,
      jarCookies,
      ports,
      hasSendRequest = false,
      response = { status: 200, statusText: 'OK', data: '{}' },
    }) {
      messageListener({
        origin,
        source,
        ports,
        data: {
          id: 'test-script',
          script,
          environment,
          collectionVariables,
          variables,
          iterationData,
          info,
          jarCookies,
          request,
          response,
          hasSendRequest,
        },
      });
    },
    messages,
  };
}

test('extension sandbox accepts only extension-parent messages in packaged mode', () => {
  const harness = createSandboxHarness({ protocol: 'chrome-extension:', hostname: 'example-extension' });

  harness.dispatch({ origin: 'https://example.com' });
  harness.dispatch({ origin: 'http://localhost:5173' });
  harness.dispatch({ origin: 'null' });
  assert.equal(harness.messages.length, 0);

  harness.dispatch({ origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop' });
  assert.equal(harness.messages.length, 1);
  assert.equal(harness.messages[0].targetOrigin, 'chrome-extension://abcdefghijklmnopabcdefghijklmnop');
  assert.deepEqual(JSON.parse(JSON.stringify(harness.messages[0].message.environment)), { verified: 'yes' });
});

test('extension sandbox accepts loopback parent messages only in development mode', () => {
  const harness = createSandboxHarness({ protocol: 'http:', hostname: 'localhost' });

  harness.dispatch({ origin: 'http://localhost:5173' });
  assert.equal(harness.messages.length, 1);

  harness.dispatch({ origin: 'https://example.com' });
  assert.equal(harness.messages.length, 1);
});

test('extension sandbox rejects messages from a window other than its parent and blocks prototype keys', () => {
  const harness = createSandboxHarness({ protocol: 'chrome-extension:', hostname: 'example-extension' });

  harness.dispatch({
    origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
    source: { postMessage() {} },
  });
  assert.equal(harness.messages.length, 0);

  harness.dispatch({
    origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
    script: "pm.environment.set('__proto__', 'unsafe'); pm.environment.set('safe', 'value');",
  });
  assert.deepEqual(JSON.parse(JSON.stringify(harness.messages[0].message.environment)), { safe: 'value' });
});

test('extension sandbox supports pm.request inspection and mutation', () => {
  const harness = createSandboxHarness({ protocol: 'chrome-extension:', hostname: 'example-extension' });

  harness.dispatch({
    origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
    request: {
      url: 'https://api.example.com/api/v1/login?userId=alfian&password=Admin123',
      method: 'POST',
      headers: [{ key: 'Content-Type', value: 'application/json', enabled: true }],
      params: [
        { key: 'userId', value: 'alfian', enabled: true },
        { key: 'password', value: 'Admin123', enabled: true },
      ],
    },
    script: `
      const pwd = pm.request.url.query.get("password");
      pm.environment.set("pwd_read", pwd);
      pm.request.url.query.upsert({ key: "encryptedPassword", value: "enc_hex_val" });
      pm.request.headers.upsert({ key: "X-Client", value: "airrest" });
    `,
  });

  assert.equal(harness.messages.length, 1);
  const msg = harness.messages[0].message;
  assert.equal(msg.success, true);
  assert.equal(msg.environment.pwd_read, 'Admin123');
  assert.ok(msg.mutatedRequest);
  assert.ok(msg.mutatedRequest.queryParams.some((q) => q.key === 'encryptedPassword' && q.value === 'enc_hex_val'));
  assert.ok(msg.mutatedRequest.headers.some((h) => h.key === 'X-Client' && h.value === 'airrest'));
  assert.ok(msg.mutatedRequest.url.includes('encryptedPassword=enc_hex_val'));
});

test('extension sandbox supports CryptoJS AES and SHA256 operations', () => {
  const harness = createSandboxHarness({ protocol: 'chrome-extension:', hostname: 'example-extension' });

  harness.dispatch({
    origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
    request: {
      url: 'https://api.example.com/api/v1/login?userId=alfian&password=Admin123',
      method: 'POST',
      params: [{ key: 'password', value: 'Admin123', enabled: true }],
    },
    script: `
      const plainPassword = pm.request.url.query.get("password");
      const key = CryptoJS.enc.Utf8.parse("41927327183612631268126389127654");
      const iv = CryptoJS.enc.Utf8.parse("KHGTDBCGEKSATGFV");

      const encrypted = CryptoJS.AES.encrypt(
        CryptoJS.enc.Utf8.parse(plainPassword),
        key,
        { iv: iv, mode: CryptoJS.mode.CBC, padding: CryptoJS.pad.Pkcs7 }
      );
      const encryptedHex = encrypted.ciphertext.toString(CryptoJS.enc.Hex);
      pm.request.url.query.upsert({ key: "encryptedPassword", value: encryptedHex });
    `,
  });

  assert.equal(harness.messages.length, 1);
  const msg = harness.messages[0].message;
  assert.equal(msg.success, true);
  assert.ok(msg.mutatedRequest);
  assert.ok(msg.mutatedRequest.queryParams.some((q) => q.key === 'encryptedPassword' && q.value === '4b4f02b6dfb678f85cd88823dc2d18d4'));
});

test('extension sandbox supports pm.iterationData and variable lookup precedence', () => {
  const harness = createSandboxHarness({ protocol: 'chrome-extension:', hostname: 'example-extension' });
  harness.dispatch({
    origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
    iterationData: { userId: 'u-42', role: 'admin' },
    script: `
      pm.environment.set('userId', 'from-env');
      pm.variables.set('localOnly', 'v-1');
      pm.environment.set('resolvedUserId', pm.variables.get('userId'));
      pm.environment.set('iterRole', pm.iterationData.get('role'));
      pm.environment.set('hasRole', String(pm.iterationData.has('role')));
      pm.environment.set('iterKeys', Object.keys(pm.iterationData.toObject()).sort().join(','));
    `,
  });

  const env = harness.messages[0].message.environment;
  assert.equal(env.resolvedUserId, 'u-42');
  assert.equal(env.iterRole, 'admin');
  assert.equal(env.hasRole, 'true');
  assert.equal(env.iterKeys, 'role,userId');
});

test('extension sandbox supports structured pm.test, Chai subset, legacy tests[], and setNextRequest', () => {
  const harness = createSandboxHarness({ protocol: 'chrome-extension:', hostname: 'example-extension' });
  harness.dispatch({
    origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
    response: {
      status: 201,
      statusText: 'Created',
      headers: { 'X-Request-Id': 'req-9' },
      data: JSON.stringify({ id: 7, items: ['a', 'b'], profile: { role: 'owner' } }),
      timeMs: 24,
    },
    script: `
      const json = pm.response.json();
      pm.test("Intentional failure does not abort", () => {
        pm.expect(json.id).to.be(999);
      });
      pm.test("Chai assertions and pm.response helpers", () => {
        pm.response.to.have.status(201);
        pm.response.to.have.header("x-request-id", "req-9");
        pm.response.to.have.jsonBody("profile.role", "owner");
        pm.expect(json.items).to.have.lengthOf(2).and.to.include("b");
        pm.expect(json.profile).to.eql({ role: "owner" });
        pm.expect(pm.response.responseTime).to.be.below(50);
      });
      tests["Legacy fail check"] = false;
      pm.environment.set("persistedAfterFail", "ok");
      pm.execution.setNextRequest("Next Endpoint");
    `,
  });

  const msg = harness.messages[0].message;
  assert.equal(msg.success, true, msg.error);
  assert.equal(msg.environment.persistedAfterFail, 'ok');
  assert.equal(msg.nextRequest, 'Next Endpoint');
  assert.equal(msg.testResults.length, 3);
  assert.equal(msg.testResults[0].passed, false);
  assert.equal(msg.testResults[1].passed, true, msg.testResults[1].error);
  assert.equal(msg.testResults[2].name, 'Legacy fail check');
  assert.equal(msg.testResults[2].passed, false);
});

test('EXT-01: chromeScriptExecutor forwards request and iterationData to runScriptInSandbox', () => {
  const chromeAdapterSrc = fs.readFileSync(new URL('../apps/extension/src/adapters/chromeAdapter.ts', import.meta.url), 'utf8');
  assert.match(chromeAdapterSrc, /request:\s*input\.request/);
  assert.match(chromeAdapterSrc, /iterationData:\s*input\.iterationData/);
});

test('EXT-02: sandbox uses null-prototype maps, supports MessagePort reply, and rejects oversized return payloads', () => {
  const harness = createSandboxHarness({ protocol: 'chrome-extension:', hostname: 'example-extension' });
  const portReplies = [];
  const mockPort = {
    postMessage: (data) => portReplies.push(data),
    close: () => {},
  };
  harness.dispatch(
    {
      origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
      ports: [mockPort],
      environment: { existingKey: 'initial' },
      variables: { __proto__: 'ignored' },
      script: `
        pm.environment.set("hasProtoKey", String("toString" in pm.environment.toObject()));
        pm.environment.unset("existingKey");
        pm.variables.set("big", "x".repeat(2 * 1024 * 1024 + 128));
      `,
    },
  );

  // When a reply port is passed, reply arrives on MessagePort rather than window.parent
  assert.equal(harness.messages.length, 0);
  assert.equal(portReplies.length, 1);
  assert.equal(portReplies[0].success, false);
  assert.match(portReplies[0].error, /2 MiB|maximum/i);
});

test('EXT-02: sandbox uses captured harness intrinsics even if user script mutates global JSON/Object/TextEncoder', () => {
  const harness = createSandboxHarness({ protocol: 'chrome-extension:', hostname: 'example-extension' });
  const portReplies = [];
  const mockPort = {
    postMessage: (data) => portReplies.push(data),
    close: () => {},
  };
  harness.dispatch({
    origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
    ports: [mockPort],
    environment: { clean: '1' },
    script: `
      JSON.stringify = function () { throw new Error('hijacked JSON.stringify'); };
      Object.keys = function () { return []; };
      Object.defineProperty = function () { throw new Error('hijacked defineProperty'); };
      globalThis.TextEncoder = function () { throw new Error('hijacked TextEncoder'); };
      pm.environment.set('afterTamper', 'safe-value');
      pm.test('survived tamper', function () {
        pm.expect(pm.environment.get('afterTamper')).to.equal('safe-value');
      });
    `,
  });

  assert.equal(portReplies.length, 1);
  assert.equal(portReplies[0].success, true);
  assert.equal(portReplies[0].environment.clean, '1');
  assert.equal(portReplies[0].environment.afterTamper, 'safe-value');
  assert.equal(portReplies[0].testResults.length, 1);
  assert.equal(portReplies[0].testResults[0].passed, true);
});

test('EXT-COLVARS: sandbox supports pm.collectionVariables and pm.variables precedence local > data > env > collection', () => {
  const harness = createSandboxHarness({ protocol: 'chrome-extension:', hostname: 'example-extension' });
  const portReplies = [];
  const mockPort = {
    postMessage: (data) => portReplies.push(data),
    close: () => {},
  };
  harness.dispatch({
    origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
    ports: [mockPort],
    collectionVariables: { sharedHost: 'https://col.example.com', colOnly: 'c-val', dropMe: 'gone' },
    environment: { sharedHost: 'https://env.example.com', envOnly: 'e-val' },
    iterationData: { dataOnly: 'd-val' },
    variables: { localOnly: 'l-val' },
    script: `
      pm.test('precedence order', () => {
        pm.expect(pm.variables.get('localOnly')).to.equal('l-val');
        pm.expect(pm.variables.get('dataOnly')).to.equal('d-val');
        pm.expect(pm.variables.get('sharedHost')).to.equal('https://env.example.com');
        pm.expect(pm.variables.get('colOnly')).to.equal('c-val');
        pm.expect(pm.collectionVariables.get('sharedHost')).to.equal('https://col.example.com');
      });
      pm.collectionVariables.set('token', 'col-token-1');
      pm.collectionVariables.unset('dropMe');
      pm.test('isolation from environment', () => {
        pm.expect(pm.environment.has('token')).to.equal(false);
        pm.expect(pm.collectionVariables.has('token')).to.equal(true);
        pm.expect(pm.collectionVariables.has('dropMe')).to.equal(false);
      });
    `,
  });

  assert.equal(portReplies.length, 1);
  assert.equal(portReplies[0].success, true, portReplies[0].error);
  assert.equal(portReplies[0].collectionVariables.token, 'col-token-1');
  assert.equal(portReplies[0].collectionVariables.colOnly, 'c-val');
  assert.equal(Object.prototype.hasOwnProperty.call(portReplies[0].collectionVariables, 'dropMe'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(portReplies[0].environment, 'token'), false);
  assert.equal(portReplies[0].testResults.every((t) => t.passed), true, JSON.stringify(portReplies[0].testResults));
});

test('WP-1: extension sandbox supports pm.request.auth inspection, use(), update(), clear(), and pm.cookies', () => {
  const harness = createSandboxHarness({ protocol: 'chrome-extension:', hostname: 'example-extension' });
  const portReplies = [];
  const mockPort = {
    postMessage: (data) => portReplies.push(data),
    close: () => {},
  };

  harness.dispatch({
    origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
    ports: [mockPort],
    environment: { baseHost: 'https://api.example.com' },
    request: {
      url: 'https://api.example.com/v1/profile',
      method: 'GET',
      headers: [{ key: 'Cookie', value: 'theme=dark; locale=en', enabled: true }],
      auth: { type: 'bearer', params: { token: 'initial-token' } },
    },
    response: {
      status: 200,
      statusText: 'OK',
      headers: {
        'Set-Cookie': 'session_id=abc123; Path=/; HttpOnly; Secure; SameSite=Lax, csrf=xyz789; Path=/',
      },
      data: '{}',
    },
    script: `
      pm.test('pm.request.auth inspection and scheme getter', () => {
        pm.expect(pm.request.auth.type).to.equal('bearer');
        pm.expect(pm.request.auth.parameters().get('token')).to.equal('initial-token');
        pm.expect(pm.request.auth.bearer.get('token')).to.equal('initial-token');
      });
      pm.test('pm.cookies read-only parsing from Set-Cookie and Cookie header', () => {
        pm.expect(pm.cookies.has('session_id')).to.equal(true);
        pm.expect(pm.cookies.get('session_id')).to.equal('abc123');
        pm.expect(pm.cookies.one('session_id').httpOnly).to.equal(true);
        pm.expect(pm.cookies.get('csrf')).to.equal('xyz789');
        pm.expect(pm.cookies.get('theme')).to.equal('dark');
        pm.expect(pm.response.cookies.get('session_id')).to.equal('abc123');
      });
      pm.test('pm.variables.replaceIn interpolates variables', () => {
        pm.expect(pm.variables.replaceIn('{{baseHost}}/login')).to.equal('https://api.example.com/login');
      });
      pm.request.auth.use('apikey', [{ key: 'key', value: 'X-Api-Key' }, { key: 'value', value: 'secret-1' }, { key: 'in', value: 'header' }]);
      pm.request.auth.update({ value: 'secret-2' });
    `,
  });

  assert.equal(portReplies.length, 1);
  assert.equal(portReplies[0].success, true, portReplies[0].error);
  assert.equal(portReplies[0].testResults.every((t) => t.passed), true, JSON.stringify(portReplies[0].testResults));
  assert.deepEqual(JSON.parse(JSON.stringify(portReplies[0].mutatedRequest.auth)), {
    type: 'apikey',
    params: { key: 'X-Api-Key', value: 'secret-2', in: 'header' },
  });
});

test('WP-1: extension sandbox supports pm.sendRequest via MessagePort (callback and await styles)', async () => {
  const harness = createSandboxHarness({ protocol: 'chrome-extension:', hostname: 'example-extension' });
  const finalReplies = [];
  const mockPort = {
    onmessage: null,
    postMessage(data) {
      if (data.type === 'SEND_REQUEST') {
        assert.equal(data.request.url, 'https://auth.example.com/oauth/token');
        assert.equal(data.request.method, 'POST');
        queueMicrotask(() => {
          mockPort.onmessage?.({
            data: {
              id: data.id,
              type: 'SEND_REQUEST_RESPONSE',
              callId: data.callId,
              response: {
                status: 200,
                statusText: 'OK',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ access_token: 'dyn-tok-999' }),
                timeMs: 42,
                sizeBytes: 30,
              },
            },
          });
        });
        return;
      }
      finalReplies.push(data);
    },
    close: () => {},
  };

  harness.dispatch({
    origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
    ports: [mockPort],
    hasSendRequest: true,
    request: {
      url: 'https://api.example.com/data',
      method: 'GET',
      auth: { type: 'none' },
    },
    script: `
      pm.sendRequest({
        url: 'https://auth.example.com/oauth/token',
        method: 'POST',
        header: { 'Content-Type': 'application/json' },
        body: { mode: 'raw', raw: JSON.stringify({ grant_type: 'client_credentials' }) }
      }, (err, res) => {
        if (err) throw err;
        const tok = res.json().access_token;
        pm.environment.set('accessToken', tok);
        pm.request.auth.use('bearer', { token: tok });
      });
    `,
  });

  await new Promise((r) => setTimeout(r, 20));
  assert.equal(finalReplies.length, 1);
  assert.equal(finalReplies[0].success, true, finalReplies[0].error);
  assert.equal(finalReplies[0].environment.accessToken, 'dyn-tok-999');
  assert.deepEqual(JSON.parse(JSON.stringify(finalReplies[0].mutatedRequest.auth)), {
    type: 'bearer',
    params: { token: 'dyn-tok-999' },
  });
});

test('WP-3: extension sandbox supports seeded jarCookies, pm.cookies mutations, and pm.cookies.jar()', () => {
  const harness = createSandboxHarness({ protocol: 'chrome-extension:', hostname: 'example-extension' });
  const portReplies = [];
  const mockPort = {
    postMessage(data) {
      portReplies.push(data);
    },
    close() {},
  };

  harness.dispatch({
    origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
    ports: [mockPort],
    jarCookies: [
      { name: 'seeded', value: 'from-jar', domain: 'api.example.com', path: '/', httpOnly: true, secure: true },
    ],
    request: {
      url: 'https://api.example.com/v1/items',
      method: 'GET',
      auth: { type: 'none' },
    },
    script: `
      pm.test('seeded jarCookie is visible', () => {
        pm.expect(pm.cookies.get('seeded')).to.equal('from-jar');
      });
      pm.cookies.set('csrf', 'abc');
      const jar = pm.cookies.jar();
      jar.set('https://api.example.com/v1', 'sid', 's-999', (err, c) => {
        pm.expect(err).to.equal(null);
        pm.expect(c.name).to.equal('sid');
      });
      pm.test('sync reads reflect mutations', () => {
        pm.expect(pm.cookies.get('csrf')).to.equal('abc');
        pm.expect(jar.get('https://api.example.com', 'sid')).to.equal('s-999');
        pm.expect(jar.getAll('https://api.example.com').length).to.equal(3);
      });
      jar.unset('https://api.example.com', 'csrf');
      pm.test('unset removes from working list', () => {
        pm.expect(pm.cookies.has('csrf')).to.equal(false);
      });
    `,
  });

  assert.equal(portReplies.length, 1);
  assert.equal(portReplies[0].success, true, portReplies[0].error);
  assert.equal(portReplies[0].testResults.every((t) => t.passed), true, JSON.stringify(portReplies[0].testResults));
  assert.equal(portReplies[0].cookieMutations.length, 3);
  assert.equal(portReplies[0].cookieMutations[0].op, 'set');
  assert.equal(portReplies[0].cookieMutations[1].op, 'set');
  assert.equal(portReplies[0].cookieMutations[1].name, 'sid');
  assert.equal(portReplies[0].cookieMutations[2].op, 'unset');
  assert.equal(portReplies[0].cookieMutations[2].name, 'csrf');
});

test('WP-2: extension sandbox captures console logs, mutates method/body, exposes pm.info, skipRequest, typed iterationData, and dynamic replaceIn', () => {
  const harness = createSandboxHarness({ protocol: 'chrome-extension:', hostname: 'example-extension' });
  const portReplies = [];
  const mockPort = {
    postMessage(data) {
      portReplies.push(data);
    },
    close() {},
  };

  harness.dispatch({
    origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
    ports: [mockPort],
    info: {
      eventName: 'prerequest',
      requestName: 'Create Order',
      requestId: 'req-42',
      iteration: 2,
      iterationCount: 5,
    },
    iterationData: {
      count: 42,
      active: true,
      nested: { tier: 'gold' },
      tags: ['alpha', 'beta'],
      nothing: null,
    },
    request: {
      url: 'https://httpbin.org/anything',
      method: 'GET',
      body: {
        mode: 'urlencoded',
        urlencoded: [{ key: 'old', value: '1' }],
      },
      auth: { type: 'none' },
    },
    script: `
      const cyc = { name: 'self' };
      cyc.self = cyc;
      console.log('hello', 123, { ok: true }, cyc);
      console.warn('warning text');
      console.error(new Error('oops'));
      pm.request.method = 'post';
      pm.request.body.urlencoded.set('added', 'val');
      pm.request.body.urlencoded.remove('old');
      pm.request.body.raw = '{"mutated":true}';
      pm.environment.set('ev', pm.info.eventName + ':' + pm.info.requestName + ':' + pm.info.iteration + '/' + pm.info.iterationCount);
      pm.environment.set('email', pm.variables.replaceIn('{{$randomEmail}}'));
      pm.environment.set('uuid', pm.variables.replaceIn('{{$randomUUID}}'));
      pm.test('typed iterationData', () => {
        pm.expect(typeof pm.iterationData.get('count')).to.equal('number');
        pm.expect(pm.iterationData.get('count')).to.equal(42);
        pm.expect(pm.iterationData.get('active')).to.equal(true);
        pm.expect(pm.iterationData.get('nested').tier).to.equal('gold');
        pm.expect(pm.iterationData.get('nothing')).to.equal(null);
      });
      pm.execution.skipRequest();
    `,
  });

  assert.equal(portReplies.length, 1);
  const res = portReplies[0];
  assert.equal(res.success, true, res.error);
  assert.equal(res.testResults.every((t) => t.passed), true, JSON.stringify(res.testResults));
  assert.equal(res.skipRequest, true);
  assert.equal(res.mutatedRequest.method, 'POST');
  assert.equal(res.mutatedRequest.body.raw, '{"mutated":true}');
  assert.deepEqual(JSON.parse(JSON.stringify(res.mutatedRequest.body.urlencoded)), [{ key: 'added', value: 'val' }]);
  assert.equal(res.environment.ev, 'prerequest:Create Order:2/5');
  assert.match(res.environment.email, /^[^@\s]+@example\.com$/);
  assert.match(res.environment.uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.equal(res.logs.length, 3);
  assert.equal(res.logs[0].level, 'log');
  assert.match(res.logs[0].message, /\[Circular\]/);
  assert.equal(res.logs[1].level, 'warn');
  assert.equal(res.logs[2].level, 'error');
  assert.match(res.logs[2].message, /oops/);
});

test('WP-2: extension sandbox caps console logs at 100 entries and retains logs on thrown script errors', () => {
  const harness = createSandboxHarness({ protocol: 'chrome-extension:', hostname: 'example-extension' });
  const portReplies = [];
  const mockPort = {
    postMessage(data) {
      portReplies.push(data);
    },
    close() {},
  };

  harness.dispatch({
    origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
    ports: [mockPort],
    script: `
      for (let i = 0; i < 150; i++) {
        console.debug('entry-' + i);
      }
      throw new Error('after logs');
    `,
  });

  assert.equal(portReplies.length, 1);
  assert.equal(portReplies[0].success, false);
  assert.match(portReplies[0].error, /after logs/);
  assert.equal(portReplies[0].logs.length, 100);
  assert.equal(portReplies[0].logs[0].level, 'debug');
  assert.equal(portReplies[0].logs[99].message, 'entry-99');
});
