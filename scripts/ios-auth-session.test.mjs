import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const ROOT = path.resolve(import.meta.dirname, '..');

function loadIosAuthSessionModule() {
  const source = fs.readFileSync(
    path.join(ROOT, 'apps/native/src/adapters/iosAuthSession.ts'),
    'utf8',
  );
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    require: (id) => {
      if (id === '@tauri-apps/api/core') {
        return {
          invoke: async () => {
            throw new Error('default invoke should be overridden in unit test');
          },
        };
      }
      throw new Error(`Unexpected require: ${id}`);
    },
    URL,
  });
  return exports;
}

test('extractCustomCallbackScheme accepts custom RFC 3986 schemes and rejects reserved ones', () => {
  const { extractCustomCallbackScheme } = loadIosAuthSessionModule();

  assert.equal(extractCustomCallbackScheme('airrest://oauth/callback'), 'airrest');
  assert.equal(
    extractCustomCallbackScheme('Com.Example.App+Auth-1://callback?code=1'),
    'com.example.app+auth-1',
  );
  assert.equal(extractCustomCallbackScheme('https://example.com/callback'), null);
  assert.equal(extractCustomCallbackScheme('http://127.0.0.1:8080/callback'), null);
  assert.equal(extractCustomCallbackScheme('javascript:alert(1)'), null);
  assert.equal(extractCustomCallbackScheme('data:text/html,hi'), null);
  assert.equal(extractCustomCallbackScheme('file:///etc/passwd'), null);
  assert.equal(extractCustomCallbackScheme('not a url'), null);
});

test('createTauriIosAuthSessionClient forwards authenticate and cancel payloads via injected invoke', async () => {
  const { createTauriIosAuthSessionClient } = loadIosAuthSessionModule();
  const calls = [];
  const client = createTauriIosAuthSessionClient(async (cmd, args) => {
    calls.push({ cmd, args });
    if (cmd === 'plugin:ios-auth|authenticate') {
      return { status: 'captured', callbackUrl: 'exampleapp://cb?code=xyz' };
    }
    return undefined;
  });

  const authRes = await client.authenticate({
    flowId: 'flow-123',
    url: 'https://example.com/authorize',
    callbackScheme: 'exampleapp',
    prefersEphemeral: true,
    timeoutMs: 60000,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(authRes)), {
    status: 'captured',
    callbackUrl: 'exampleapp://cb?code=xyz',
  });

  await client.cancel('flow-123');
  await client.cancel();

  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    {
      cmd: 'plugin:ios-auth|authenticate',
      args: {
        payload: {
          flowId: 'flow-123',
          url: 'https://example.com/authorize',
          callbackScheme: 'exampleapp',
          prefersEphemeral: true,
          timeoutMs: 60000,
        },
      },
    },
    {
      cmd: 'plugin:ios-auth|cancel',
      args: { payload: { flowId: 'flow-123' } },
    },
    {
      cmd: 'plugin:ios-auth|cancel',
      args: { payload: null },
    },
  ]);
});

test('iOS build.rs gating, capability, and nativeExtensions wiring stay aligned', () => {
  const buildRs = fs.readFileSync(path.join(ROOT, 'apps/native/src-tauri/build.rs'), 'utf8');
  const libRs = fs.readFileSync(path.join(ROOT, 'apps/native/src-tauri/src/lib.rs'), 'utf8');
  const iosCap = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'apps/native/src-tauri/capabilities/ios.json'), 'utf8'),
  );
  const nativeExtensions = fs.readFileSync(
    path.join(ROOT, 'apps/native/src/extensions/nativeExtensions.ts'),
    'utf8',
  );
  const mainTsx = fs.readFileSync(path.join(ROOT, 'apps/native/src/main.tsx'), 'utf8');

  // Desktop-only app commands must be gated off android/ios in build.rs
  assert.match(buildRs, /target_os\s*==\s*"android"\s*\|\|\s*target_os\s*==\s*"ios"/);
  assert.match(buildRs, /if\s*!is_mobile\s*\{[\s\S]*app_manifest\(/);
  for (const cmd of [
    'start_performance_run',
    'stop_performance_run',
    'update_performance_variables',
    'check_performance_capacity',
    'prepare_oauth_loopback',
    'wait_oauth_loopback',
    'cancel_oauth_loopback',
  ]) {
    assert.ok(buildRs.includes(`"${cmd}"`), `build.rs missing desktop command "${cmd}"`);
  }

  // ios-auth plugin registered in build.rs and gated to iOS in lib.rs
  assert.match(buildRs, /\.plugin\(\s*"ios-auth"/);
  assert.match(libRs, /#\[cfg\(target_os\s*=\s*"ios"\)\][\s\S]*Builder::<tauri::Wry>::new\("ios-auth"\)/);

  // capabilities/ios.json targets iOS main window with ios-auth permissions
  assert.deepEqual(iosCap.platforms, ['iOS']);
  assert.deepEqual(iosCap.windows, ['main']);
  assert.ok(iosCap.permissions.includes('ios-auth:allow-authenticate'));
  assert.ok(iosCap.permissions.includes('ios-auth:allow-cancel'));

  // nativeExtensions and main.tsx preserve generic isIos forwarding
  assert.match(nativeExtensions, /isIos\?:\s*boolean/);
  assert.match(mainTsx, /isIos:\s*__AIRREST_IOS__/);
});
