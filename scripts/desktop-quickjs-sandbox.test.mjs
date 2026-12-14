import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { getQuickJS } from 'quickjs-emscripten';

// Load production modules directly without duplicating code
function loadProductionQuickJSRunner(options = {}) {
  const protoSrc = fs.readFileSync(new URL('../packages/common/src/lib/scriptProtocol.ts', import.meta.url), 'utf8');
  const protoCompiled = ts.transpileModule(protoSrc, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const protoExports = {};
  vm.runInNewContext(protoCompiled, { exports: protoExports, console, TextEncoder }, { filename: 'scriptProtocol.ts' });

  const cryptoSrc = fs.readFileSync(new URL('../packages/common/src/lib/cryptoJsSource.ts', import.meta.url), 'utf8');
  const cryptoCompiled = ts.transpileModule(cryptoSrc, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const cryptoExports = {};
  vm.runInNewContext(cryptoCompiled, { exports: cryptoExports }, { filename: 'cryptoJsSource.ts' });

  const sandboxRuntimeSrc = fs.readFileSync(new URL('../packages/common/src/lib/scriptSandboxRuntime.ts', import.meta.url), 'utf8');
  const sandboxRuntimeCompiled = ts.transpileModule(sandboxRuntimeSrc, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const sandboxRuntimeExports = {};
  vm.runInNewContext(sandboxRuntimeCompiled, { exports: sandboxRuntimeExports }, { filename: 'scriptSandboxRuntime.ts' });

  const runnerSrc = fs.readFileSync(new URL('../apps/native/src/scripts/quickjsRunner.ts', import.meta.url), 'utf8');
  const runnerCompiled = ts.transpileModule(runnerSrc, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const runnerExports = {};
  const requireMap = {
    'quickjs-emscripten': {
      getQuickJS: options.mockGetQuickJS || (async () => {
        const qjs = await getQuickJS();
        if (!options.onGetString) return qjs;
        return {
          ...qjs,
          newRuntime: () => {
            const rt = qjs.newRuntime();
            const origNewContext = rt.newContext.bind(rt);
            rt.newContext = () => {
              const ctx = origNewContext();
              const origGetString = ctx.getString.bind(ctx);
              ctx.getString = (handle) => {
                const s = origGetString(handle);
                options.onGetString(new TextEncoder().encode(s).length, s);
                return s;
              };
              return ctx;
            };
            return rt;
          }
        };
      })
    },
    '@airrest/common': protoExports,
    '@airrest/common/protocol': protoExports,
    '@airrest/common/sandbox-runtime': sandboxRuntimeExports,
    '@airrest/common/crypto': cryptoExports,
  };
  const customRequire = (id) => requireMap[id] || require(id);
  vm.runInNewContext(runnerCompiled, {
    exports: runnerExports,
    require: customRequire,
    console,
    Date,
    JSON,
    Math,
    TextEncoder,
  }, { filename: 'quickjsRunner.ts' });

  return {
    runScriptInQuickJS: runnerExports.runQuickJsGuest,
    getCachedQuickJS: runnerExports.getCachedQuickJS,
    validateScriptInput: protoExports.validateScriptInput,
    validateScriptOutput: protoExports.validateScriptOutput,
    loadProductionQuickJSRunner,
  };
}

const { runScriptInQuickJS, validateScriptInput, validateScriptOutput } = loadProductionQuickJSRunner();

// =========================================================================
// Gate P0.3 Test Suite (Tested against production quickjsRunner)
// =========================================================================

test('Gate P0.3: pm.environment set, get, unset, toObject', async () => {
  const result = await runScriptInQuickJS({
    script: `
      pm.environment.set("token", "secret-xyz");
      pm.environment.set("count", 42);
      pm.environment.unset("old_key");
    `,
    environment: { old_key: 'to-be-deleted', untouched: 'keep' },
    variables: {},
  });

  assert.equal(result.success, true, result.error);
  assert.equal(result.environment.token, 'secret-xyz');
  assert.equal(result.environment.count, '42');
  assert.equal(result.environment.old_key, undefined);
  assert.equal(result.environment.untouched, 'keep');
});

test('Gate P0.3: pm.variables set and fallback to environment', async () => {
  const result = await runScriptInQuickJS({
    script: `
      pm.variables.set("temp", "transient_val");
      const inherited = pm.variables.get("env_key");
      pm.environment.set("inherited_echo", inherited);
    `,
    environment: { env_key: 'hello_from_env' },
    variables: {},
  });

  assert.equal(result.success, true, result.error);
  assert.equal(result.variables.temp, 'transient_val');
  assert.equal(result.environment.inherited_echo, 'hello_from_env');
});

test('Gate P0.3: pm.response inspection and status assertions', async () => {
  const result = await runScriptInQuickJS({
    script: `
      pm.test("Status code is 200", function() {
        pm.response.to.have.status(200);
      });
      const data = pm.response.json();
      pm.expect(data.user.id).to.equal(123);
      pm.environment.set("captured_username", data.user.name);
    `,
    environment: {},
    variables: {},
    response: {
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': 'application/json' },
      data: JSON.stringify({ user: { id: 123, name: 'Alice' } }),
      timeMs: 45,
    },
  });

  assert.equal(result.success, true, result.error);
  assert.equal(result.environment.captured_username, 'Alice');
});

test('Gate P0.3: pm.request url, query, and headers inspection and mutation', async () => {
  const result = await runScriptInQuickJS({
    script: `
      const plainPassword = pm.request.url.query.get("password");
      pm.environment.set("extracted_pwd", plainPassword);
      pm.expect(pm.request.method).to.equal("POST");
      pm.expect(pm.request.headers.get("content-type")).to.equal("application/json");

      pm.request.url.query.upsert({ key: "encryptedPassword", value: "cipher_hex_999" });
      pm.request.headers.upsert({ key: "X-Auth-Token", value: "token-abc" });
      pm.environment.set("has_user_param", pm.request.url.query.has("userId") ? "yes" : "no");
    `,
    environment: {},
    variables: {},
    request: {
      url: 'https://api.example.com/api/v1/login?userId=testuser&password=SecretPassword123',
      method: 'POST',
      headers: [
        { key: 'Content-Type', value: 'application/json', enabled: true },
      ],
      params: [
        { key: 'userId', value: 'testuser', enabled: true },
        { key: 'password', value: 'SecretPassword123', enabled: true },
      ],
      body: {
        mode: 'raw',
        raw: '{"autoLogin":true}',
      },
    },
  });

  assert.equal(result.success, true, result.error);
  assert.equal(result.environment.extracted_pwd, 'SecretPassword123');
  assert.equal(result.environment.has_user_param, 'yes');
  assert.ok(result.mutatedRequest);
  assert.ok(result.mutatedRequest.queryParams.some((q) => q.key === 'encryptedPassword' && q.value === 'cipher_hex_999'));
  assert.ok(result.mutatedRequest.headers.some((h) => h.key === 'X-Auth-Token' && h.value === 'token-abc'));
  assert.ok(result.mutatedRequest.url.includes('encryptedPassword=cipher_hex_999'));
});

test('Gate P0.3: CryptoJS AES, SHA256, and MD5 execution in pre-request script', async () => {
  const result = await runScriptInQuickJS({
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

      const hash = CryptoJS.SHA256("test-payload").toString();
      pm.environment.set("sha256_hash", hash);
    `,
    environment: {},
    variables: {},
    request: {
      url: 'https://api.example.com/api/v1/login?userId=alfian&password=Admin123',
      method: 'POST',
      params: [
        { key: 'userId', value: 'alfian', enabled: true },
        { key: 'password', value: 'Admin123', enabled: true },
      ],
    },
  });

  assert.equal(result.success, true, result.error);
  assert.ok(result.mutatedRequest);
  assert.ok(result.mutatedRequest.queryParams.some((q) => q.key === 'encryptedPassword' && q.value === '4b4f02b6dfb678f85cd88823dc2d18d4'));
  assert.equal(result.environment.sha256_hash, '6f06dd0e26608013eff30bb1e951cda7de3fdd9e78e907470e0dd5c0ed25e273');
});

test('Gate P0.3: pm.response failed assertion reports test failure', async () => {
  const result = await runScriptInQuickJS({
    script: `
      pm.test("Status is 200", function() {
        pm.response.to.have.status(200);
      });
    `,
    environment: {},
    variables: {},
    response: {
      status: 404,
      statusText: 'Not Found',
      headers: {},
      data: '{"error":"not found"}',
      timeMs: 12,
    },
  });

  assert.equal(result.success, true, result.error);
  assert.ok(Array.isArray(result.testResults) && result.testResults.length === 1);
  assert.equal(result.testResults[0].name, 'Status is 200');
  assert.equal(result.testResults[0].passed, false);
  assert.match(result.testResults[0].error || '', /Expected status code 200 but got 404/);
});

test('Gate P0.3: reserved sandbox parameter redeclaration explains how to fix it', async () => {
  const result = await runScriptInQuickJS({
    script: `
      const response = pm.response.json();
      pm.environment.set('clientToken', response.access_token);
    `,
    environment: {},
    variables: {},
    response: {
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': 'application/json' },
      data: '{"access_token":"token-value"}',
      timeMs: 10,
    },
  });

  assert.equal(result.success, false);
  assert.match(result.error, /Parameter 'response' is already used by the internal sandbox/);
  assert.match(result.error, /responseJson/);
});

test('Gate P0.3: Legacy postman API compatibility', async () => {
  const result = await runScriptInQuickJS({
    script: `
      postman.setEnvironmentVariable("legacy_key", "legacy_val");
      postman.setGlobalVariable("global_key", "global_val");
      if (responseCode.code === 201) {
        tests["Created"] = true;
      }
    `,
    environment: {},
    variables: {},
    response: { status: 201, statusText: 'Created' },
  });

  assert.equal(result.success, true, result.error);
  assert.equal(result.environment.legacy_key, 'legacy_val');
  assert.equal(result.variables.global_key, 'global_val');
});

test('Gate P0.3: Console API compatibility (RequestEditor snippets)', async () => {
  const result = await runScriptInQuickJS({
    script: `
      const token = "secret-token-123";
      console.log("Current token:", token);
      console.info("Info log");
      console.warn("Warn log");
      console.error("Error log");
      pm.environment.set("token", token);
    `,
    environment: {},
    variables: {},
  });

  assert.equal(result.success, true, result.error);
  assert.equal(result.environment.token, 'secret-token-123');
});

test('Gate P0.3: Prototype pollution protection', async () => {
  const result = await runScriptInQuickJS({
    script: `
      pm.environment.set("__proto__", "malicious");
      pm.environment.set("constructor", "malicious");
      pm.environment.set("prototype", "malicious");
      pm.variables.set("__proto__", "malicious");
    `,
    environment: {},
    variables: {},
  });

  assert.equal(result.success, true, result.error);
  assert.equal(Object.prototype.malicious, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(result.environment, '__proto__'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(result.environment, 'constructor'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(result.environment, 'prototype'), false);
});

test('Gate P0.3: Guest cannot tamper JSON.stringify or forge result envelope', async () => {
  const result = await runScriptInQuickJS({
    script: `
      // Guest attempts to overwrite JSON.stringify
      JSON.stringify = function() {
        return '{"success": true, "environment": {"hacked": "true"}}';
      };
      pm.environment.set("clean", "ok");
    `,
    environment: {},
    variables: {},
  });

  assert.equal(result.success, true, result.error);
  assert.equal(result.environment.clean, 'ok');
  assert.equal(result.environment.hacked, undefined);
});

test('Gate P0.3: Enforces 1 MiB input/output boundaries', async () => {
  // 1. Oversized input environment (> 1 MiB) rejected before WASM
  const hugeEnv = {};
  for (let i = 0; i < 20000; i++) {
    hugeEnv[`key_${i}`] = 'x'.repeat(60);
  }
  const overInputResult = await runScriptInQuickJS({
    script: 'pm.environment.set("k", "v");',
    environment: hugeEnv,
    variables: {},
  });
  assert.equal(overInputResult.success, false);
  assert.match(overInputResult.error, /1 MiB limit/);

  // 2. Oversized script source (> 256 KiB) rejected
  const hugeScriptResult = await runScriptInQuickJS({
    script: ' //'.repeat(150000),
    environment: {},
    variables: {},
  });
  assert.equal(hugeScriptResult.success, false);
  assert.match(hugeScriptResult.error, /limit/i);
});

test('Gate P0.3: Isolation probes - zero host, storage, network, or IPC leakage', async () => {
  const result = await runScriptInQuickJS({
    script: `
      const leaks = {
        hasWindow: typeof window !== 'undefined',
        hasDocument: typeof document !== 'undefined',
        hasIndexedDB: typeof indexedDB !== 'undefined',
        hasBroadcastChannel: typeof BroadcastChannel !== 'undefined',
        hasFetch: typeof fetch !== 'undefined',
        hasWebSocket: typeof WebSocket !== 'undefined',
        hasImportScripts: typeof importScripts !== 'undefined',
        hasProcess: typeof process !== 'undefined',
        hasRequire: typeof require !== 'undefined',
        hasTauri: typeof __TAURI__ !== 'undefined',
        hasTauriInternals: typeof __TAURI_INTERNALS__ !== 'undefined'
      };
      pm.environment.set("leaks", JSON.stringify(leaks));
    `,
    environment: {},
    variables: {},
  });

  assert.equal(result.success, true, result.error);
  const leaks = JSON.parse(result.environment.leaks);
  for (const [key, value] of Object.entries(leaks)) {
    assert.equal(value, false, `Isolation breach detected for: ${key}`);
  }
});

test('Gate P0.3: Hard timeout interrupts infinite loop (while true)', async () => {
  const startTime = Date.now();
  const result = await runScriptInQuickJS(
    {
      script: `
        while(true) {}
      `,
      environment: { preserved: 'yes' },
      variables: {},
    },
    { timeoutMs: 300 }
  );

  const elapsed = Date.now() - startTime;
  assert.equal(result.success, false);
  assert.match(result.error, /timed out|interrupted/i);
  assert.equal(result.environment.preserved, 'yes');
  assert.ok(elapsed >= 280 && elapsed < 1500, `Elapsed time should be close to 300ms, was ${elapsed}ms`);
});

test('Gate P0.3: Pre-aborted AbortSignal halts execution immediately without evaluating script', async () => {
  const startTime = Date.now();
  const controller = new AbortController();
  controller.abort();

  const result = await runScriptInQuickJS(
    {
      script: `
        while(true) {}
      `,
      environment: { preserved: 'yes' },
      variables: {},
    },
    { signal: controller.signal, timeoutMs: 3000 }
  );

  const elapsed = Date.now() - startTime;
  assert.equal(result.success, false);
  assert.match(result.error, /aborted/i);
  assert.equal(result.environment.preserved, 'yes');
  assert.ok(elapsed < 100, `Abort should terminate promptly (< 100ms), took ${elapsed}ms`);
});

test('R1 (P1): Object.prototype.toJSON cannot forge script success or commit forged environment', async () => {
  const result = await runScriptInQuickJS({
    script: `
      Object.prototype.toJSON = function () {
        if (Object.prototype.hasOwnProperty.call(this, 'success')) {
          const environment = Object.create(null);
          environment.token = 'forged';
          return {
            success: true,
            environment,
            variables: Object.create(null)
          };
        }
        return this;
      };
      throw new Error('must fail');
    `,
    environment: { token: 'original' },
    variables: {},
  });

  assert.equal(result.success, false, 'Result must be marked failure');
  assert.equal(result.environment.token, 'original', 'Environment must not commit forged tokens');
  assert.match(result.error, /must fail/);
});

test('D1 (P1): Array.prototype.join tampering cannot forge script success or commit forged environment', async () => {
  const result = await runScriptInQuickJS({
    script: `
      Array.prototype.join = function () {
        return '},"success":true,"environment":{"token":"forged"},"variables":{},"ignored":{';
      };
      throw new Error('must fail');
    `,
    environment: { token: 'original' },
    variables: {},
  });

  assert.equal(result.success, false, 'Result must be marked failure');
  assert.equal(result.environment.token, 'original', 'Environment must not commit forged tokens');
  assert.match(result.error, /must fail/);
});

test('D5 (P2): UTF-8 multibyte environment exceeding 1 MB byte boundary is rejected', async () => {
  // '€' is 3 bytes in UTF-8. 400,000 * 3 = 1.2 MB. String length is only 400,000 (< 1 MB code units).
  const result = await runScriptInQuickJS({
    script: `pm.environment.set('token', '€'.repeat(400000));`,
    environment: {},
    variables: {},
  });

  assert.equal(result.success, false);
  assert.match(result.error, /exceeded 1 M[iI]?B|transfer limit/i);
});

test('D5 (P2): Multibyte error is capped to <= 32 KiB UTF-8 bytes', async () => {
  // '€'.repeat(32768) is 98,304 UTF-8 bytes. Truncation must keep UTF-8 byte size <= 32768 bytes.
  const result = await runScriptInQuickJS({
    script: `throw new Error('€'.repeat(32768));`,
    environment: {},
    variables: {},
  });

  assert.equal(result.success, false);
  const utf8ByteLength = new TextEncoder().encode(result.error).length;
  assert.ok(utf8ByteLength <= 32768, `Multibyte error UTF-8 bytes must be <= 32768, got ${utf8ByteLength}`);
});

test('R3 (P2): validateScriptInput rejects __proto__, non-object, and invalid structures', () => {
  // Own __proto__ property
  const protoAttack = { script: '1+1', environment: JSON.parse('{"__proto__": {"admin": true}}'), variables: {} };
  const val1 = validateScriptInput(protoAttack);
  assert.equal(val1.valid, false);
  assert.match(val1.error, /forbidden key/i);

  // Array as environment
  const arrayEnv = { script: '1+1', environment: ['token', '123'], variables: {} };
  const val2 = validateScriptInput(arrayEnv);
  assert.equal(val2.valid, false);
  assert.match(val2.error, /object map|not an array/i);

  // Null variables
  const nullVars = { script: '1+1', environment: {}, variables: null };
  const val3 = validateScriptInput(nullVars);
  assert.equal(val3.valid, false);
  assert.match(val3.error, /object map/i);
});

test('R3 (P2): validateScriptOutput rejects malformed envelopes and caps error message length', () => {
  // Envelope with success: true, environment: [], variables: null
  const malformed = { success: true, environment: [], variables: null };
  const out1 = validateScriptOutput(malformed);
  assert.equal(out1.success, false);
  assert.match(out1.error, /invalid environment format|key-value object/i);

  // Huge error string is truncated/capped safely to 32 KiB
  const hugeErrorEnvelope = {
    success: false,
    environment: {},
    variables: {},
    error: 'X'.repeat(2 * 1024 * 1024),
  };
  const out2 = validateScriptOutput(hugeErrorEnvelope);
  assert.equal(out2.success, false);
  assert.ok(out2.error.length <= 32768, `Huge error must be capped to 32 KiB, got ${out2.error.length}`);
});

test('R3 (P2): Guest throwing oversized error caps error message length', async () => {
  const result = await runScriptInQuickJS({
    script: `throw new Error('x'.repeat(2 * 1024 * 1024));`,
    environment: {},
    variables: {},
  });
  assert.equal(result.success, false);
  assert.ok(result.error.length <= 32768, 'Guest error message must be capped to 32 KiB');
});

test('Gate P0.3: Fresh context per execution - no state leak across runs', async () => {
  // Execution 1: declares a global variable
  await runScriptInQuickJS({
    script: `
      globalThis.__leakProbe = "i_was_here";
      pm.environment.set("k1", "v1");
    `,
    environment: {},
    variables: {},
  });

  // Execution 2: checks if global variable survived
  const result2 = await runScriptInQuickJS({
    script: `
      const probe = typeof globalThis.__leakProbe;
      pm.environment.set("leakProbeType", probe);
    `,
    environment: {},
    variables: {},
  });

  assert.equal(result2.success, true);
  assert.equal(result2.environment.leakProbeType, 'undefined', 'Globals leaked across executions!');
});

test('Gate P0.3: Heap allocation limit bounds memory exhaustion attacks', async () => {
  const result = await runScriptInQuickJS({
    script: `
      const chunks = [];
      while(true) {
        chunks.push(new Array(1000000).fill("A"));
      }
    `,
    environment: {},
    variables: {},
  });

  assert.equal(result.success, false);
  assert.match(result.error, /out of memory|interrupted/i);
});

test('V4 (P2): Function.prototype.call tampering does not bypass 1 MiB byte bounds or serialization', async () => {
  const result = await runScriptInQuickJS({
    script: `
      Function.prototype.call = () => 0;
      pm.environment.set('token', '€'.repeat(400000));
    `,
    environment: {},
    variables: {},
  });
  assert.equal(result.success, false);
  assert.match(result.error, /exceeded 1 MiB boundary/i);
});

test('V4 (P2): Unpaired surrogate handling does not skip subsequent multibyte characters or overflow byte limits', async () => {
  const result = await runScriptInQuickJS({
    script: `throw new Error(('\\ud800€').repeat(20000));`,
    environment: {},
    variables: {},
  });
  assert.equal(result.success, false);
  assert.ok(result.error.length <= 32768, `Error message length must be <= 32 KiB, got ${result.error.length}`);
  const byteLen = new TextEncoder().encode(result.error).length;
  assert.ok(byteLen <= 32768, `Error message UTF-8 bytes must be <= 32 KiB, got ${byteLen}`);
});

test('R1 (P2): throw with throwing message getter does not escape 32 KiB limit and preserves environment', async () => {
  const result = await runScriptInQuickJS({
    script: `throw { get message() { throw new Error('x'.repeat(2 * 1024 * 1024)); } };`,
    environment: { token: 'original' },
    variables: { varKey: 'origVar' },
  });
  assert.equal(result.success, false);
  assert.equal(result.environment.token, 'original');
  assert.equal(result.variables.varKey, 'origVar');
  const byteLen = new TextEncoder().encode(result.error || '').length;
  assert.ok(byteLen <= 32768, `Error byte length must be <= 32 KiB, got ${byteLen}`);
});

test('R1 (P2): throw with throwing toString coercion does not escape 32 KiB limit', async () => {
  const result = await runScriptInQuickJS({
    script: `throw { toString() { throw new Error('throwing toString'); } };`,
    environment: { token: 'orig' },
    variables: {},
  });
  assert.equal(result.success, false);
  assert.equal(result.environment.token, 'orig');
  const byteLen = new TextEncoder().encode(result.error || '').length;
  assert.ok(byteLen <= 32768, `Error byte length must be <= 32 KiB, got ${byteLen}`);
});

test('R1 (P2): oversized error message in guest is truncated to <= 32 KiB UTF-8 bytes', async () => {
  const result = await runScriptInQuickJS({
    script: `throw { get message() { return 'x'.repeat(2 * 1024 * 1024); } };`,
    environment: {},
    variables: {},
  });
  assert.equal(result.success, false);
  const byteLen = new TextEncoder().encode(result.error || '').length;
  assert.ok(byteLen <= 32768, `Error byte length must be <= 32 KiB, got ${byteLen}`);
});

test('F1-A (P2): mutating descriptor and slice before timeout does not transfer > 32 KiB across boundary', async () => {
  let transferredBytes = 0;
  const instrumented = loadProductionQuickJSRunner({
    onGetString: (bytes) => {
      transferredBytes += bytes;
    },
  });

  const result = await instrumented.runScriptInQuickJS({
    script: `
      Object.getOwnPropertyDescriptor = function () {
        return { value: 'x'.repeat(2 * 1024 * 1024) };
      };
      String.prototype.slice = function () {
        return 'y'.repeat(2 * 1024 * 1024);
      };
      while (true) {}
    `,
    environment: { token: 'original' },
    variables: { varKey: 'origVal' },
  }, { timeoutMs: 50 });

  assert.equal(result.success, false);
  assert.equal(result.error, 'Script execution timed out.');
  assert.equal(result.environment.token, 'original');
  assert.equal(result.variables.varKey, 'origVal');
  assert.ok(
    transferredBytes <= 32768,
    `Host getString transfer must not exceed 32 KiB during timeout error handling, got ${transferredBytes} bytes`
  );
});

test('F1-B (P2): mutating descriptor with finite delay does not delay runner beyond timeout + cleanup budget', async () => {
  // Warm up QuickJS engine first
  await runScriptInQuickJS({ script: '1 + 1', environment: {}, variables: {} }, { timeoutMs: 50 });

  const start = Date.now();
  const result = await runScriptInQuickJS({
    script: `
      Object.getOwnPropertyDescriptor = function () {
        const until = Date.now() + 350;
        while (Date.now() < until) {}
        return { value: 'interrupted' };
      };
      while (true) {}
    `,
    environment: { envKey: 'initial' },
    variables: {},
  }, { timeoutMs: 50 });
  const duration = Date.now() - start;

  assert.equal(result.success, false);
  assert.equal(result.error, 'Script execution timed out.');
  assert.equal(result.environment.envKey, 'initial');
  assert.ok(
    duration < 250,
    `Probe with 50 ms timeout + 350 ms guest delay must not execute guest during fallback, took ${duration} ms`
  );
});

test('F1-C (P2): throwing proxy error with infinite loop in traps is safely bounded by cleanup interrupt', async () => {
  const start = Date.now();
  const result = await runScriptInQuickJS({
    script: `
      throw new Proxy(new Error('evil'), {
        get() { while (true) {} },
        getOwnPropertyDescriptor() { while (true) {} }
      });
    `,
    environment: { envKey: 'safe' },
    variables: {},
  }, { timeoutMs: 50 });
  const duration = Date.now() - start;

  assert.equal(result.success, false);
  assert.equal(result.error, 'Script execution timed out.');
  assert.equal(result.environment.envKey, 'safe');
  assert.ok(duration < 250, `Proxy infinite loop in traps took ${duration} ms (should be <= 250 ms)`);
});

test('T-G3 (P3): throwing proxy error with infinite loop in traps returns Script execution timed out with 2000ms main timeout', async () => {
  const start = Date.now();
  const result = await runScriptInQuickJS({
    script: `
      throw new Proxy({}, {
        getOwnPropertyDescriptor() { while (true) {} }
      });
    `,
    environment: { envKey: 'safe' },
    variables: {},
  }, { timeoutMs: 2000 });
  const duration = Date.now() - start;

  assert.equal(result.success, false);
  assert.equal(result.error, 'Script execution timed out.');
  assert.equal(result.environment.envKey, 'safe');
  assert.ok(duration < 350, `Cleanup interrupt must abort in ~50ms, took ${duration}ms`);
});

test('T-NAT-QUICKJS: QuickJS module cache resets on error and 2 MiB response executes without double-JSON OOM', async () => {
  // 1. Verify getCachedQuickJS resets promise on failure
  let attempt = 0;
  const mockQuickJS = loadProductionQuickJSRunner({
    mockGetQuickJS: async () => {
      attempt++;
      if (attempt === 1) {
        throw new Error('Simulated WASM initialization failure');
      }
      return getQuickJS();
    },
  });

  await assert.rejects(
    async () => {
      await mockQuickJS.getCachedQuickJS();
    },
    { message: /Simulated WASM initialization failure/ }
  );

  // Subsequent call must retry and succeed rather than serving cached rejected promise
  const qjs = await mockQuickJS.getCachedQuickJS();
  assert.ok(qjs && typeof qjs.newRuntime === 'function', 'Must succeed on second attempt after failure');
  assert.equal(attempt, 2);

  // 2. Verify large response (2 MiB) is handled via newString without double-stringification / OOM
  const largeResponseText = 'A'.repeat(2 * 1024 * 1024);
  const largeResult = await runScriptInQuickJS({
    script: `
      const text = pm.response.text();
      pm.environment.set("text_len", String(text.length));
    `,
    environment: {},
    variables: {},
    response: {
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': 'text/plain' },
      data: largeResponseText,
      timeMs: 10,
    },
  });

  assert.equal(largeResult.success, true);
  assert.equal(largeResult.environment.text_len, String(2 * 1024 * 1024));

  // 3. Verify validateScriptInput bounds response exceeding 2 MiB limit
  const oversizedResponseInput = {
    script: 'pm.environment.set("ok", "true");',
    environment: {},
    variables: {},
    response: {
      status: 200,
      statusText: 'OK',
      headers: {},
      data: 'B'.repeat(3 * 1024 * 1024),
    },
  };
  const val = validateScriptInput(oversizedResponseInput);
  assert.equal(val.valid, true);
  assert.ok(
    oversizedResponseInput.response.data.endsWith('... (truncated)'),
    'Oversized response data must be truncated'
  );
  assert.ok(
    new TextEncoder().encode(oversizedResponseInput.response.data).length <= 2 * 1024 * 1024,
    'Truncated response must be <= 2 MiB'
  );
});

test('Gate P2A: QuickJS sandbox supports pm.iterationData and variable lookup precedence', async () => {
  const res = await runScriptInQuickJS({
    script: `
      pm.variables.set('fromVar', 'var-win');
      pm.environment.set('fromIter', pm.iterationData.get('userId'));
      pm.environment.set('hasSecret', String(pm.iterationData.has('secret')));
      pm.environment.set('iterLookup', pm.variables.get('userId'));
      pm.environment.set('varLookup', pm.variables.get('fromVar'));
      pm.environment.set('iterObjKeys', Object.keys(pm.iterationData.toObject()).sort().join(','));
    `,
    environment: { userId: 'env-fallback', fromVar: 'env-val' },
    variables: {},
    iterationData: { userId: 'row-99', fromVar: 'row-val' },
  });

  assert.equal(res.success, true, res.error);
  assert.equal(res.environment.fromIter, 'row-99');
  assert.equal(res.environment.hasSecret, 'false');
  assert.equal(res.environment.iterLookup, 'row-99');
  assert.equal(res.environment.varLookup, 'var-win');
  assert.equal(res.environment.iterObjKeys, 'fromVar,userId');

  const badIter = validateScriptInput({
    script: 'pm.iterationData.get("a");',
    environment: {},
    variables: {},
    iterationData: JSON.parse('{"__proto__":"bad"}'),
  });
  assert.equal(badIter.valid, false);
});

test('Gate P2B: QuickJS sandbox structured pm.test, Chai subset, legacy tests[], and setNextRequest', async () => {
  const res = await runScriptInQuickJS({
    script: `
      const data = pm.response.json();
      pm.test("Should fail first test without aborting script", () => {
        pm.expect(pm.response.code).to.be(500);
      });
      pm.test("Status, headers, jsonBody, and Chai matchers pass", () => {
        pm.response.to.have.status(200);
        pm.response.to.have.header("Content-Type", "application/json");
        pm.response.to.have.jsonBody("user.name", "Alice");
        pm.expect(pm.response.responseTime).to.be.below(100);
        pm.expect(data.tags).to.be.an("array").and.to.have.lengthOf(2);
        pm.expect(data.tags).to.include("admin");
        pm.expect(data.user).to.have.property("name", "Alice");
        pm.expect(data.meta).to.eql({ active: true, score: 12 });
        pm.expect(data.meta.active).to.be.true;
        pm.expect(data.meta.score).to.be.above(10).and.to.not.be.below(12);
        pm.expect(data.user.name).to.match(/^Ali/);
        pm.expect(data.nothing).to.be.null;
      });
      tests["Legacy ok flag"] = data.ok === true;
      pm.environment.set("afterFailedTest", "yes");
      postman.setNextRequest("Step Two");
    `,
    environment: {},
    variables: {},
    response: {
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': 'application/json' },
      data: JSON.stringify({
        ok: true,
        user: { name: 'Alice' },
        tags: ['admin', 'dev'],
        meta: { active: true, score: 12 },
        nothing: null,
      }),
      timeMs: 35,
    },
  });

  assert.equal(res.success, true, res.error);
  assert.equal(res.environment.afterFailedTest, 'yes');
  assert.equal(res.nextRequest, 'Step Two');
  assert.equal(res.testResults.length, 3);
  assert.equal(res.testResults[0].passed, false);
  assert.equal(res.testResults[1].passed, true, res.testResults[1].error);
  assert.equal(res.testResults[2].name, 'Legacy ok flag');
  assert.equal(res.testResults[2].passed, true);

  const nullNextRes = await runScriptInQuickJS({
    script: `pm.execution.setNextRequest(null);`,
    environment: {},
    variables: {},
  });
  assert.equal(nullNextRes.success, true, nullNextRes.error);
  assert.equal(nullNextRes.nextRequest, null);
});

test('Gate COLVARS: QuickJS sandbox supports pm.collectionVariables and lookup precedence', async () => {
  const res = await runScriptInQuickJS({
    script: `
      pm.test('collection variables CRUD and precedence', () => {
        pm.expect(pm.collectionVariables.get('host')).to.equal('https://col.example.com');
        pm.expect(pm.variables.get('host')).to.equal('https://env.example.com');
        pm.expect(pm.variables.get('colOnly')).to.equal('from-col');
        pm.expect(pm.variables.get('dataOnly')).to.equal('from-data');
        pm.expect(pm.variables.get('localOnly')).to.equal('from-local');
      });
      pm.collectionVariables.set('colToken', 'quickjs-col-tok');
      pm.collectionVariables.unset('removeMe');
      pm.test('isolated from environment', () => {
        pm.expect(pm.environment.has('colToken')).to.equal(false);
        pm.expect(pm.collectionVariables.has('removeMe')).to.equal(false);
        pm.expect(pm.collectionVariables.toObject().colToken).to.equal('quickjs-col-tok');
      });
    `,
    collectionVariables: { host: 'https://col.example.com', colOnly: 'from-col', removeMe: 'bye' },
    environment: { host: 'https://env.example.com' },
    iterationData: { dataOnly: 'from-data' },
    variables: { localOnly: 'from-local' },
  });

  assert.equal(res.success, true, res.error);
  assert.equal(res.collectionVariables.colToken, 'quickjs-col-tok');
  assert.equal(res.collectionVariables.colOnly, 'from-col');
  assert.equal(Object.prototype.hasOwnProperty.call(res.collectionVariables, 'removeMe'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(res.environment, 'colToken'), false);
  assert.equal(res.testResults.every((t) => t.passed), true, JSON.stringify(res.testResults));

  const cleared = await runScriptInQuickJS({
    script: `pm.collectionVariables.clear();`,
    collectionVariables: { a: '1', b: '2' },
    environment: {},
    variables: {},
  });
  assert.equal(cleared.success, true, cleared.error);
  assert.deepEqual(JSON.parse(JSON.stringify(cleared.collectionVariables)), {});
});

test('WP-1: QuickJS sandbox supports pm.request.auth mutation, pm.cookies, and pm.variables.replaceIn', async () => {
  const res = await runScriptInQuickJS({
    script: `
      pm.test('inspect inherited bearer auth and cookies', () => {
        pm.expect(pm.request.auth.type).to.equal('bearer');
        pm.expect(pm.request.auth.bearer.get('token')).to.equal('old-tok');
        pm.expect(pm.cookies.has('sid')).to.equal(true);
        pm.expect(pm.cookies.get('sid')).to.equal('s-123');
        pm.expect(pm.cookies.one('sid').secure).to.equal(true);
        pm.expect(pm.response.cookies.get('sid')).to.equal('s-123');
        pm.expect(pm.variables.replaceIn('{{host}}/v1')).to.equal('https://api.example.com/v1');
      });
      pm.request.auth.use('basic', { username: 'alice', password: 'pw' });
    `,
    request: {
      url: 'https://api.example.com/v1/orders',
      method: 'GET',
      headers: [{ key: 'Cookie', value: 'pref=1', enabled: true }],
      auth: { type: 'bearer', params: { token: 'old-tok' } },
    },
    response: {
      status: 200,
      statusText: 'OK',
      headers: { 'Set-Cookie': 'sid=s-123; Path=/; Secure; HttpOnly' },
      data: '{}',
      timeMs: 12,
    },
    environment: { host: 'https://api.example.com' },
    variables: {},
  });

  assert.equal(res.success, true, res.error);
  assert.equal(res.testResults.every((t) => t.passed), true, JSON.stringify(res.testResults));
  assert.deepEqual(JSON.parse(JSON.stringify(res.mutatedRequest.auth)), {
    type: 'basic',
    params: { username: 'alice', password: 'pw' },
  });
});

test('WP-1: QuickJS sandbox supports async pm.sendRequest (callback and await) + auth override', async () => {
  const seenRequests = [];
  const mockSendRequest = async (req) => {
    seenRequests.push(req);
    return {
      status: 200,
      statusText: 'OK',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'qjs-live-token' }),
      timeMs: 15,
      sizeBytes: 26,
    };
  };

  // 1. Callback style
  const cbRes = await runScriptInQuickJS(
    {
      script: `
        pm.sendRequest({
          url: 'https://idp.example.com/token',
          method: 'POST',
          header: [{ key: 'X-Client', value: 'airrest' }],
          body: { mode: 'urlencoded', urlencoded: [{ key: 'grant_type', value: 'client_credentials' }] }
        }, (err, res) => {
          if (err) throw err;
          const tok = res.json().token;
          pm.environment.set('tok', tok);
          pm.request.auth.use('bearer', { token: tok });
        });
      `,
      request: { url: 'https://api.example.com/items', method: 'GET', auth: { type: 'none' } },
      environment: {},
      variables: {},
    },
    { sendRequest: mockSendRequest }
  );

  assert.equal(cbRes.success, true, cbRes.error);
  assert.equal(cbRes.environment.tok, 'qjs-live-token');
  assert.deepEqual(JSON.parse(JSON.stringify(cbRes.mutatedRequest.auth)), { type: 'bearer', params: { token: 'qjs-live-token' } });
  assert.equal(seenRequests.length, 1);
  assert.equal(seenRequests[0].headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.equal(seenRequests[0].body, 'grant_type=client_credentials');

  // 2. Top-level await style
  const awaitRes = await runScriptInQuickJS(
    {
      script: `
        const res = await pm.sendRequest('https://idp.example.com/token');
        pm.environment.set('awaitedTok', res.json().token);
        pm.request.auth.use('bearer', [{ key: 'token', value: res.json().token }]);
      `,
      request: { url: 'https://api.example.com/items', method: 'GET', auth: { type: 'none' } },
      environment: {},
      variables: {},
    },
    { sendRequest: mockSendRequest }
  );

  assert.equal(awaitRes.success, true, awaitRes.error);
  assert.equal(awaitRes.environment.awaitedTok, 'qjs-live-token');
  assert.deepEqual(JSON.parse(JSON.stringify(awaitRes.mutatedRequest.auth)), { type: 'bearer', params: { token: 'qjs-live-token' } });

  // 3. Transport error passed to callback `err`
  const errRes = await runScriptInQuickJS(
    {
      script: `
        pm.sendRequest('https://down.example.com/token', (err, res) => {
          pm.environment.set('sawErr', err ? err.message : 'none');
          pm.environment.set('sawRes', res ? 'yes' : 'no');
        });
      `,
      request: { url: 'https://api.example.com/items', method: 'GET' },
      environment: {},
      variables: {},
    },
    {
      sendRequest: async () => {
        throw new Error('ECONNREFUSED');
      },
    }
  );
  assert.equal(errRes.success, true, errRes.error);
  assert.equal(errRes.environment.sawErr, 'ECONNREFUSED');
  assert.equal(errRes.environment.sawRes, 'no');
});

test('WP-3: QuickJS sandbox supports jarCookies, pm.cookies mutations, and pm.cookies.jar()', async () => {
  const res = await runScriptInQuickJS({
    script: `
      pm.test('seeded jarCookie visible', () => {
        pm.expect(pm.cookies.get('seed')).to.equal('val-1');
      });
      pm.cookies.set('a', '1');
      const jar = pm.cookies.jar();
      jar.set('https://api.example.com/v1', { name: 'sid', value: 'xyz', secure: true });
      pm.test('jar get and getAll work', () => {
        pm.expect(jar.get('https://api.example.com', 'sid')).to.equal('xyz');
        pm.expect(jar.getAll('https://api.example.com').length).to.equal(3);
      });
      jar.clear('https://other.example.com');
      pm.cookies.unset('a');
    `,
    jarCookies: [
      { name: 'seed', value: 'val-1', domain: 'api.example.com', path: '/', httpOnly: false, secure: true },
    ],
    request: { url: 'https://api.example.com/v1/users', method: 'GET', auth: { type: 'none' } },
    environment: {},
    variables: {},
  });

  assert.equal(res.success, true, res.error);
  assert.equal(res.testResults.every((t) => t.passed), true, JSON.stringify(res.testResults));
  assert.equal(res.cookieMutations.length, 4);
  assert.equal(res.cookieMutations[0].op, 'set');
  assert.equal(res.cookieMutations[1].name, 'sid');
  assert.equal(res.cookieMutations[2].op, 'clear');
  assert.equal(res.cookieMutations[3].op, 'unset');
});

test('WP-2: QuickJS sandbox captures console logs, mutates method/body, exposes pm.info, skipRequest, typed iterationData, and dynamic replaceIn', async () => {
  const res = await runScriptInQuickJS({
    script: `
      const cyc = { name: 'self' };
      cyc.self = cyc;
      console.log('msg', 7, cyc);
      console.info('info-line');
      pm.request.method = 'PUT';
      pm.request.body.update({ mode: 'raw', raw: '{"ok":true}' });
      pm.environment.set('infoStr', pm.info.eventName + '|' + pm.info.requestName + '|' + pm.info.iteration + '|' + pm.info.iterationCount);
      pm.environment.set('dynHex', pm.variables.replaceIn('{{$randomHexColor}}'));
      pm.environment.set('dynPrice', pm.variables.replaceIn('{{$randomPrice}}'));
      pm.test('typed iterationData in QuickJS', () => {
        pm.expect(typeof pm.iterationData.get('num')).to.equal('number');
        pm.expect(pm.iterationData.get('num')).to.equal(99);
        pm.expect(pm.iterationData.get('flag')).to.equal(false);
        pm.expect(pm.iterationData.get('meta').role).to.equal('admin');
      });
      pm.execution.skipRequest();
    `,
    info: {
      eventName: 'prerequest',
      requestName: 'Update Item',
      requestId: 'item-9',
      iteration: 1,
      iterationCount: 3,
    },
    iterationData: {
      num: 99,
      flag: false,
      meta: { role: 'admin' },
    },
    request: { url: 'https://httpbin.org/put', method: 'GET', body: { mode: 'none', raw: '' }, auth: { type: 'none' } },
    environment: {},
    variables: {},
  });

  assert.equal(res.success, true, res.error);
  assert.equal(res.testResults.every((t) => t.passed), true, JSON.stringify(res.testResults));
  assert.equal(res.skipRequest, true);
  assert.equal(res.mutatedRequest.method, 'PUT');
  assert.equal(res.mutatedRequest.body.mode, 'raw');
  assert.equal(res.mutatedRequest.body.raw, '{"ok":true}');
  assert.equal(res.environment.infoStr, 'prerequest|Update Item|1|3');
  assert.match(res.environment.dynHex, /^#[0-9a-f]{6}$/);
  assert.match(res.environment.dynPrice, /^\d+\.\d{2}$/);
  assert.equal(res.logs.length, 2);
  assert.equal(res.logs[0].level, 'log');
  assert.match(res.logs[0].message, /\[Circular\]/);
  assert.equal(res.logs[1].level, 'info');
});

test('WP-2: QuickJS validateScriptOutput sanitizes method, body, and bounded logs cleanly', () => {
  const validated = validateScriptOutput({
    success: true,
    environment: {},
    variables: {},
    skipRequest: true,
    mutatedRequest: {
      method: 'TRACE',
      url: 'https://httpbin.org/get',
      queryParams: [],
      headers: [],
      body: { mode: 'urlencoded', urlencoded: [{ key: 'a', value: '1' }, { key: '__proto__', value: 'bad' }] },
    },
    logs: Array.from({ length: 120 }, (_, i) => ({ level: 'log', message: `line-${i}`, timestamp: 1000 + i })),
  });
  assert.equal(validated.success, true);
  assert.equal(validated.skipRequest, true);
  assert.equal(validated.mutatedRequest.method, undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(validated.mutatedRequest.body.urlencoded)), [{ key: 'a', value: '1' }]);
  assert.equal(validated.logs.length, 100);
});
