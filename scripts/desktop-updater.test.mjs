import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function loadDesktopUpdateModule() {
  const srcPath = new URL('../apps/native/src/components/DesktopUpdateBanner.tsx', import.meta.url);
  const src = fs.readFileSync(srcPath, 'utf8');
  const compiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;

  const exports = {};
  const module = { exports };
  vm.runInNewContext(
    compiled,
    {
      exports,
      module,
      require: (id) => {
        if (id === 'react') {
          return { useEffect: () => {}, useState: (v) => [v, () => {}], useRef: (v) => ({ current: v }) };
        }
        if (id === 'react/jsx-runtime') {
          return { jsx: () => null, jsxs: () => null };
        }
        if (id === '../desktopUpdateState') {
          return {
            readReleaseUrl: (rawJson) => typeof rawJson?.release_url === 'string' ? rawJson.release_url : null,
            readAutoUpdateEnabled: () => true,
            isUpdateVersionSkipped: () => false,
            skipUpdateVersion: () => true,
            clearSkippedUpdateVersion: () => {},
          };
        }
        if (id === '../desktopUpdaterBridge') {
          return {
            publishDesktopUpdaterStatus: () => {},
            registerDesktopUpdateCheckHandler: () => () => {},
            subscribeDesktopAutoUpdateChange: () => () => {},
          };
        }
        return {};
      },
      console,
      setTimeout,
      clearTimeout,
    },
    { filename: 'DesktopUpdateBanner.tsx' },
  );

  return module.exports;
}

const { detectDesktopPlatform, createUpdaterController } = loadDesktopUpdateModule();

function createMockUpdate(version = '0.1.2') {
  const calls = {
    download: 0,
    install: [],
    close: 0,
  };
  return {
    calls,
    update: {
      available: true,
      version,
      rawJson: { release_url: `https://github.com/example/airrest/releases/tag/v${version}` },
      async download(onEvent) {
        calls.download += 1;
        if (onEvent) {
          onEvent({ event: 'Started', data: { contentLength: 1000 } });
          onEvent({ event: 'Progress', data: { chunkLength: 500 } });
          onEvent({ event: 'Progress', data: { chunkLength: 500 } });
          onEvent({ event: 'Finished' });
        }
      },
      async install(options) {
        calls.install.push(options ?? {});
      },
      async close() {
        calls.close += 1;
      },
    },
  };
}

test('T-UPDATER-1: detectDesktopPlatform identifies macOS, Windows, and Linux user agents', () => {
  assert.equal(
    detectDesktopPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15'),
    'macos',
  );
  assert.equal(
    detectDesktopPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'),
    'windows',
  );
  assert.equal(
    detectDesktopPlatform('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36'),
    'linux',
  );
});

test('T-UPDATER-2: macOS flow downloads and silently stages update on disk in background', async () => {
  const { calls, update } = createMockUpdate('0.1.2');
  const states = [];
  const progress = [];
  let relaunched = 0;

  const controller = createUpdaterController({
    platform: 'macos',
    checkUpdate: async () => update,
    relaunchApp: async () => {
      relaunched += 1;
    },
    onStateChange: (s) => states.push(s),
    onVersionChange: () => {},
    onProgressChange: (p) => progress.push(p),
  });

  const ready = await controller.start();
  assert.equal(ready, true);
  assert.equal(calls.download, 1);
  assert.equal(calls.install.length, 1, 'macOS must stage install() on disk during background phase');
  assert.equal(controller.needsCloseHook(), false, 'macOS does not need window close hook once staged');
  assert.deepEqual(states, ['checking', 'downloading', 'ready']);
  assert.deepEqual(progress, [50, 100]);

  // Clicking Restart Now on macOS should relaunch immediately without re-installing
  await controller.applyAndRestart();
  assert.equal(calls.install.length, 1);
  assert.equal(relaunched, 1);
});

test('T-UPDATER-3: Windows flow downloads in background; Restart sets restartAfterInstall:true, Close sets restartAfterInstall:false', async () => {
  // Case A: User clicks "Restart Now"
  {
    const { calls, update } = createMockUpdate('0.1.2');
    const controller = createUpdaterController({
      platform: 'windows',
      checkUpdate: async () => update,
      relaunchApp: async () => {},
      onStateChange: () => {},
      onVersionChange: () => {},
      onProgressChange: () => {},
    });

    await controller.start();
    assert.equal(calls.download, 1);
    assert.equal(calls.install.length, 0, 'Windows must NOT run install() in background');
    assert.equal(controller.needsCloseHook(), true);

    await controller.applyAndRestart();
    assert.equal(calls.install.length, 1);
    assert.equal(calls.install[0].restartAfterInstall, true);
  }

  // Case B: User ignores banner and closes window (X)
  {
    const { calls, update } = createMockUpdate('0.1.2');
    const controller = createUpdaterController({
      platform: 'windows',
      checkUpdate: async () => update,
      relaunchApp: async () => {},
      onStateChange: () => {},
      onVersionChange: () => {},
      onProgressChange: () => {},
    });

    await controller.start();
    await controller.applyOnWindowClose();
    assert.equal(calls.install.length, 1);
    assert.equal(
      calls.install[0].restartAfterInstall,
      false,
      'Closing window on Windows must install WITHOUT relaunching app',
    );
  }
});

test('T-UPDATER-4: Linux flow defers install() until Restart or Window Close to prevent unexpected pkexec prompts', async () => {
  const { calls, update } = createMockUpdate('0.1.2');
  let relaunched = 0;

  const controller = createUpdaterController({
    platform: 'linux',
    checkUpdate: async () => update,
    relaunchApp: async () => {
      relaunched += 1;
    },
    onStateChange: () => {},
    onVersionChange: () => {},
    onProgressChange: () => {},
  });

  await controller.start();
  assert.equal(calls.download, 1);
  assert.equal(calls.install.length, 0, 'Linux must NOT run install() in background');
  assert.equal(controller.needsCloseHook(), true);

  await controller.applyAndRestart();
  assert.equal(calls.install.length, 1);
  assert.equal(relaunched, 1);
});

test('T-UPDATER-5: Linux retry relaunches a staged update without attempting a second install', async () => {
  const { calls, update } = createMockUpdate('0.1.2');
  let relaunchAttempts = 0;
  const controller = createUpdaterController({
    platform: 'linux',
    checkUpdate: async () => update,
    relaunchApp: async () => {
      relaunchAttempts += 1;
      if (relaunchAttempts === 1) throw new Error('temporary relaunch failure');
    },
    onStateChange: () => {},
    onVersionChange: () => {},
    onProgressChange: () => {},
  });

  await controller.start();
  await controller.applyAndRestart();
  await controller.applyAndRestart();

  assert.equal(calls.install.length, 1, 'retry must reuse the update already installed on disk');
  assert.equal(relaunchAttempts, 2, 'retry must attempt relaunch again');
});

test('T-UPDATER-6: Re-entrancy guard prevents duplicate install() and dispose() releases uninstalled resource', async () => {
  const { calls, update } = createMockUpdate('0.1.2');
  const controller = createUpdaterController({
    platform: 'windows',
    checkUpdate: async () => update,
    relaunchApp: async () => {},
    onStateChange: () => {},
    onVersionChange: () => {},
    onProgressChange: () => {},
  });

  await controller.start();
  await Promise.all([controller.applyAndRestart(), controller.applyOnWindowClose()]);
  assert.equal(calls.install.length, 1, 'Concurrent restart and close must invoke install() only once');

  // Uninstalled resource cleanup on dispose
  const { calls: calls2, update: update2 } = createMockUpdate('0.1.3');
  const controller2 = createUpdaterController({
    platform: 'windows',
    checkUpdate: async () => update2,
    relaunchApp: async () => {},
    onStateChange: () => {},
    onVersionChange: () => {},
    onProgressChange: () => {},
  });
  await controller2.start();
  await controller2.dispose();
  assert.equal(calls2.close, 1, 'Disposing before install must release Rust Update resource');
});

test('T-UPDATER-7: Tauri config, capabilities, and GitHub workflow contracts are synchronized', () => {
  const rootDir = path.resolve(new URL('..', import.meta.url).pathname);
  const tauriConf = JSON.parse(
    fs.readFileSync(path.join(rootDir, 'apps/native/src-tauri/tauri.conf.json'), 'utf8'),
  );
  const capabilities = JSON.parse(
    fs.readFileSync(path.join(rootDir, 'apps/native/src-tauri/capabilities/desktop.json'), 'utf8'),
  );
  const sharedCapabilities = JSON.parse(
    fs.readFileSync(path.join(rootDir, 'apps/native/src-tauri/capabilities/default.json'), 'utf8'),
  );
  const workflow = fs.readFileSync(
    path.join(rootDir, '.github/workflows/desktop-release.yml'),
    'utf8',
  );
  const libRs = fs.readFileSync(
    path.join(rootDir, 'apps/native/src-tauri/src/lib.rs'),
    'utf8',
  );

  assert.equal(tauriConf.bundle.createUpdaterArtifacts, false);
  assert.equal(tauriConf.bundle.macOS.signingIdentity, '-');
  assert.equal(tauriConf.plugins?.updater?.pubkey, '');
  assert.ok(libRs.includes('option_env!("TAURI_UPDATER_PUBLIC_KEY")'));
  assert.ok(workflow.includes('conf.bundle.createUpdaterArtifacts = true'));
  assert.deepEqual(tauriConf.plugins?.updater?.endpoints, [
    'https://github.com/adiputera/AirREST/releases/latest/download/latest.json',
  ]);

  assert.ok(capabilities.permissions.includes('updater:default'));
  assert.ok(capabilities.permissions.includes('process:allow-restart'));
  assert.ok(capabilities.permissions.includes('core:window:allow-destroy'));
  assert.ok(capabilities.permissions.includes('allow-start-performance-run'));
  assert.ok(capabilities.permissions.includes('allow-stop-performance-run'));
  assert.ok(capabilities.permissions.includes('allow-update-performance-variables'));
  assert.ok(capabilities.permissions.includes('allow-check-performance-capacity'));
  assert.deepEqual(capabilities.platforms, ['linux', 'macOS', 'windows']);
  assert.ok(!sharedCapabilities.permissions.includes('updater:default'));
  assert.ok(!sharedCapabilities.permissions.includes('process:allow-restart'));
  assert.ok(!sharedCapabilities.permissions.includes('core:default'));
  assert.ok(sharedCapabilities.permissions.includes('core:app:default'));
  assert.ok(sharedCapabilities.permissions.includes('core:event:default'));
  assert.ok(sharedCapabilities.permissions.includes('core:window:default'));

  assert.ok(workflow.includes('TAURI_SIGNING_PRIVATE_KEY'));
  assert.ok(workflow.includes('TAURI_UPDATER_PUBLIC_KEY'));
  assert.ok(workflow.includes('includeUpdaterJson: false'));
  assert.ok(!workflow.includes('includeUpdaterJson: true'));
  assert.ok(workflow.includes('node scripts/generate-updater-manifest.mjs'));
  assert.ok(workflow.includes('node scripts/fix-linux-deb.mjs'));
  assert.ok(workflow.includes('signer sign --app-version "$RELEASE_VERSION" "$deb"'));
  assert.ok(workflow.includes('gh release upload "$RELEASE_TAG" "$deb" "${deb}.sig" --clobber'));
});

test('T-UPDATER-8: Desktop update banner preserves compact floating toast layout without viewport height stretch', () => {
  const rootDir = path.resolve(new URL('..', import.meta.url).pathname);
  const bannerSrc = fs.readFileSync(
    path.join(rootDir, 'apps/native/src/components/DesktopUpdateBanner.tsx'),
    'utf8',
  );
  const indexCss = fs.readFileSync(
    path.join(rootDir, 'apps/native/src/index.css'),
    'utf8',
  );

  // Must use <aside role="status" aria-live="polite"> and prevent height expansion
  assert.ok(bannerSrc.includes('<aside'));
  assert.ok(bannerSrc.includes('role="status"'));
  assert.ok(bannerSrc.includes('!h-auto'));
  assert.ok(bannerSrc.includes('!flex-none'));
  assert.ok(bannerSrc.includes('AirREST Updated'));
  assert.ok(bannerSrc.includes('View changelog'));
  assert.ok(bannerSrc.includes('openUrl'));
  // Root CSS selector must never stretch fixed overlays or toasts
  assert.ok(indexCss.includes('#root > div:not(.fixed)'));
  assert.ok(!indexCss.includes('#root > div {'));
});

test('T-UPDATER-9: release metadata is exposed and saved once before an install can replace the app', async () => {
  const { update } = createMockUpdate('1.4.0');
  const releases = [];
  const installs = [];
  const controller = createUpdaterController({
    platform: 'macos',
    checkUpdate: async () => update,
    relaunchApp: async () => {},
    onStateChange: () => {},
    onVersionChange: () => {},
    onProgressChange: () => {},
    onReleaseChange: release => releases.push(release),
    onInstallStarting: release => installs.push(release),
  });

  await controller.start();
  await controller.applyAndRestart();

  const expected = [{ version: '1.4.0', releaseUrl: 'https://github.com/example/airrest/releases/tag/v1.4.0' }];
  assert.equal(JSON.stringify(releases), JSON.stringify(expected));
  assert.equal(JSON.stringify(installs), JSON.stringify(expected));
});

test('T-UPDATER-10: download or signature verification errors surface download_error and close the resource, while check errors stay silent', async () => {
  const originalWarn = console.warn;
  const originalError = console.error;
  console.warn = () => {};
  console.error = () => {};
  try {
    // Case A: checkUpdate() network failure stays silent (idle)
    {
      const states = [];
      const controller = createUpdaterController({
        platform: 'linux',
        checkUpdate: async () => {
          throw new Error('network offline');
        },
        relaunchApp: async () => {},
        onStateChange: (s) => states.push(s),
        onVersionChange: () => {},
        onProgressChange: () => {},
      });

      const ready = await controller.start();
      assert.equal(ready, false);
      assert.deepEqual(states, ['checking', 'idle']);
    }

    // Case B: download()/verify() failure surfaces download_error, closes handle, and supports retry
    {
      const { calls, update } = createMockUpdate('1.18.0');
      let attempts = 0;
      const states = [];
      const controller = createUpdaterController({
        platform: 'linux',
        checkUpdate: async () => ({
          ...update,
          async download(onEvent) {
            attempts += 1;
            await update.download(onEvent);
            if (attempts === 1) {
              throw new Error('signature verification failed');
            }
          },
        }),
        relaunchApp: async () => {},
        onStateChange: (s) => states.push(s),
        onVersionChange: () => {},
        onProgressChange: () => {},
      });

      const firstAttempt = await controller.start();
      assert.equal(firstAttempt, false);
      assert.equal(calls.close, 1, 'Failed download must close the Update resource');
      assert.deepEqual(states, ['checking', 'downloading', 'download_error']);

      const retryAttempt = await controller.start();
      assert.equal(retryAttempt, true);
      assert.deepEqual(states, ['checking', 'downloading', 'download_error', 'checking', 'downloading', 'ready']);
    }
  } finally {
    console.warn = originalWarn;
    console.error = originalError;
  }
});

test('T-UPDATER-11: autoDownload:false prompts available state without downloading until downloadAvailable() is called', async () => {
  const { calls, update } = createMockUpdate('1.21.0');
  const states = [];
  const controller = createUpdaterController({
    platform: 'windows',
    checkUpdate: async () => update,
    relaunchApp: async () => {},
    onStateChange: (s) => states.push(s),
    onVersionChange: () => {},
    onProgressChange: () => {},
  });

  const checkResult = await controller.checkForUpdate({ autoDownload: false });
  assert.equal(checkResult.status, 'available');
  assert.equal(checkResult.version, '1.21.0');
  assert.deepEqual(states, ['checking', 'available']);
  assert.equal(calls.download, 0, 'Must not auto-download when autoDownload is false');
  assert.equal(calls.install.length, 0);
  assert.equal(controller.needsCloseHook(), false);

  const downloadedReady = await controller.downloadAvailable();
  assert.equal(downloadedReady, true);
  assert.equal(calls.download, 1);
  assert.equal(controller.needsCloseHook(), true);
  assert.deepEqual(states, ['checking', 'available', 'downloading', 'ready']);
});

test('T-UPDATER-12: skipped versions are suppressed on startup check, released cleanly on dismissPrompt(), and surfaced when bypassSkip omits filter', async () => {
  const { calls, update } = createMockUpdate('1.21.0');
  const states = [];
  const controller = createUpdaterController({
    platform: 'linux',
    checkUpdate: async () => update,
    relaunchApp: async () => {},
    onStateChange: (s) => states.push(s),
    onVersionChange: () => {},
    onProgressChange: () => {},
  });

  const skippedResult = await controller.checkForUpdate({
    autoDownload: false,
    shouldSkipVersion: (version) => version === '1.21.0',
  });
  assert.equal(skippedResult.status, 'skipped');
  assert.equal(calls.close, 1, 'Skipped check must close the Update resource');
  assert.deepEqual(states, ['checking', 'idle']);

  // Manual check (no shouldSkipVersion) surfaces the update and dismissPrompt() frees it
  const manualResult = await controller.checkForUpdate({
    autoDownload: false,
    surfaceCheckError: true,
  });
  assert.equal(manualResult.status, 'available');
  await controller.dismissPrompt();
  assert.equal(calls.close, 2, 'dismissPrompt() must close the un-downloaded Update resource');
  assert.deepEqual(states, ['checking', 'idle', 'checking', 'available', 'dismissed']);
});

test('T-UPDATER-13: manual check surfaces structured error message while keeping banner state idle', async () => {
  const originalWarn = console.warn;
  console.warn = () => {};
  try {
    const states = [];
    const controller = createUpdaterController({
      platform: 'macos',
      checkUpdate: async () => {
        throw new Error('Request timed out');
      },
      relaunchApp: async () => {},
      onStateChange: (s) => states.push(s),
      onVersionChange: () => {},
      onProgressChange: () => {},
    });

    const result = await controller.checkForUpdate({
      autoDownload: false,
      surfaceCheckError: true,
    });
    assert.equal(result.status, 'error');
    assert.equal(result.message, 'Request timed out');
    assert.deepEqual(states, ['checking', 'idle']);
  } finally {
    console.warn = originalWarn;
  }
});

test('T-UPDATER-14: dismissing a ready update keeps it staged for restart/window-close without closing the Update handle', async () => {
  const { calls, update } = createMockUpdate('1.21.0');
  const states = [];
  const controller = createUpdaterController({
    platform: 'windows',
    checkUpdate: async () => update,
    relaunchApp: async () => {},
    onStateChange: (s) => states.push(s),
    onVersionChange: () => {},
    onProgressChange: () => {},
  });

  const ready = await controller.start();
  assert.equal(ready, true);
  assert.equal(controller.hasReadyUpdate(), true);

  await controller.dismissPrompt();
  assert.equal(calls.close, 0, 'Dismissing a ready update with Later must keep the Update handle alive');
  assert.equal(controller.hasReadyUpdate(), true);
  assert.equal(controller.needsCloseHook(), true);
  assert.deepEqual(states, ['checking', 'downloading', 'ready', 'dismissed']);

  await controller.applyOnWindowClose();
  assert.equal(calls.install.length, 1);
  assert.equal(calls.install[0].restartAfterInstall, false);
});
