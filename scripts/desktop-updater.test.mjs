import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function loadCommonI18n() {
  const i18nDir = path.resolve(new URL('../packages/common/src/i18n', import.meta.url).pathname);
  const cache = new Map();
  function load(absPath) {
    if (cache.has(absPath)) return cache.get(absPath);
    const compiled = ts.transpileModule(fs.readFileSync(absPath, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const module = { exports: {} };
    cache.set(absPath, module.exports);
    vm.runInNewContext(
      compiled,
      {
        exports: module.exports,
        module,
        require: (specifier) => {
          const base = path.resolve(path.dirname(absPath), specifier);
          for (const candidate of [base, `${base}.ts`, path.join(base, 'index.ts')]) {
            if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return load(candidate);
          }
          return {};
        },
        Object,
      },
      { filename: absPath },
    );
    cache.set(absPath, module.exports);
    return module.exports;
  }
  return load(path.join(i18nDir, 'index.ts'));
}

const commonI18n = loadCommonI18n();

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
            registerDesktopUpdateActionHandlers: () => () => {},
            subscribeDesktopAutoUpdateChange: () => () => {},
          };
        }
        if (id === '@airrest/common/i18n') {
          return commonI18n;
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
  assert.ok(workflow.includes('node scripts/configure-tauri-updater.mjs'));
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
  const androidBannerSrc = fs.readFileSync(
    path.join(rootDir, 'apps/native/src/components/AndroidUpdateBanner.tsx'),
    'utf8',
  );
  const nativeMainSrc = fs.readFileSync(
    path.join(rootDir, 'apps/native/src/main.tsx'),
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
  // Desktop update banner must stay above all modals, overlays, and autocomplete portals
  assert.ok(bannerSrc.includes('z-[10050]'));
  assert.ok(!bannerSrc.includes('fixed bottom-4 right-4 z-50'));
  assert.ok(
    nativeMainSrc.indexOf('<App />') < nativeMainSrc.indexOf('<DesktopUpdateBanner />'),
    'DesktopUpdateBanner should render after <App /> so it stays topmost in DOM order',
  );
  // Android update banner stays behind modal overlays
  assert.ok(androidBannerSrc.includes('sticky top-0 z-50'));
  assert.ok(
    nativeMainSrc.indexOf('<AndroidUpdateBanner') < nativeMainSrc.indexOf('<App />'),
    'AndroidUpdateBanner should remain before <App /> so modal overlays cover it',
  );
  assert.ok(bannerSrc.includes("t('updates.desktop.banner.headingUpdated')"));
  assert.ok(bannerSrc.includes("t('updates.desktop.actions.viewChangelog')"));
  assert.equal(commonI18n.t('updates.desktop.banner.headingDefault'), 'AirREST Update');
  assert.equal(commonI18n.t('updates.desktop.banner.headingUpdated'), 'AirREST Updated');
  assert.ok(!bannerSrc.includes('uppercase'), 'Desktop update banner heading should preserve AirREST casing');
  assert.equal(commonI18n.t('updates.desktop.actions.viewChangelog'), 'View changelog');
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

function loadDesktopUpdaterBridge() {
  const srcPath = new URL('../apps/native/src/desktopUpdaterBridge.ts', import.meta.url);
  const src = fs.readFileSync(srcPath, 'utf8');
  const compiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;

  const exports = {};
  const module = { exports };
  let autoUpdateEnabled = true;
  vm.runInNewContext(
    compiled,
    {
      exports,
      module,
      require: (id) => {
        if (id === './desktopUpdateState') {
          return {
            readAutoUpdateEnabled: () => autoUpdateEnabled,
            writeAutoUpdateEnabled: (next) => {
              autoUpdateEnabled = next;
              return true;
            },
          };
        }
        if (id === '@airrest/common/i18n') {
          return commonI18n;
        }
        return {};
      },
      window: { localStorage: null },
    },
    { filename: 'desktopUpdaterBridge.ts' },
  );
  return module.exports;
}

function createSettingsUpdatesTabHarness(initialProps = {}) {
  const slots = [];
  let cursor = 0;
  const react = {
    createElement: (type, props, ...children) => ({
      type,
      props: props || {},
      children: children.flat(),
    }),
    useState(initial) {
      const idx = cursor++;
      if (!(idx in slots)) slots[idx] = initial;
      return [
        slots[idx],
        (next) => {
          slots[idx] = typeof next === 'function' ? next(slots[idx]) : next;
        },
      ];
    },
  };

  const srcPath = new URL(
    '../packages/common/src/components/settings/SettingsUpdatesTab.tsx',
    import.meta.url,
  );
  const compiled = ts.transpileModule(fs.readFileSync(srcPath, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
    },
  }).outputText;

  const exports = {};
  const module = { exports };
  const iconStub = (name) => (props) => ({ type: `icon:${name}`, props: props || {}, children: [] });
  vm.runInNewContext(
    compiled,
    {
      exports,
      module,
      require: (id) => {
        if (id === 'react') return react;
        if (id === '../../i18n') return commonI18n;
        if (id === 'lucide-react') {
          return {
            AlertTriangle: iconStub('AlertTriangle'),
            Check: iconStub('Check'),
            Info: iconStub('Info'),
            RefreshCw: iconStub('RefreshCw'),
          };
        }
        throw new Error(`Unexpected import in SettingsUpdatesTab: ${id}`);
      },
    },
    { filename: 'SettingsUpdatesTab.tsx' },
  );

  let currentProps = { ...initialProps };
  const render = (overrideProps) => {
    if (overrideProps) currentProps = { ...currentProps, ...overrideProps };
    cursor = 0;
    return module.exports.SettingsUpdatesTab(currentProps);
  };
  const settle = async (overrideProps) => {
    await new Promise((resolve) => setImmediate(resolve));
    return render(overrideProps);
  };
  return { render, settle };
}

const vdomText = (node) =>
  typeof node === 'string' || typeof node === 'number'
    ? String(node)
    : Array.isArray(node)
      ? node.map(vdomText).join('')
      : node?.children?.map(vdomText).join('') || '';

function findVdomButton(node, label) {
  if (!node || typeof node !== 'object') return null;
  if (node.type === 'button' && vdomText(node).trim() === label) return node;
  for (const child of node.children || []) {
    const match = findVdomButton(child, label);
    if (match) return match;
  }
  return null;
}

test('T-UPDATER-15: desktopUpdaterBridge forwards inline actions and release metadata to subscribers', async () => {
  const bridge = loadDesktopUpdaterBridge();
  const seenSnapshots = [];
  const unsubscribe = bridge.subscribeStatus
    ? bridge.subscribeStatus((s) => seenSnapshots.push(s))
    : bridge.desktopUpdaterAdapter.subscribeStatus((s) => seenSnapshots.push(s));

  const calls = [];
  const unregister = bridge.registerDesktopUpdateActionHandlers({
    checkForUpdates: async () => {
      calls.push('check');
      return { status: 'available', version: '1.22.0' };
    },
    downloadUpdate: async () => {
      calls.push('download');
    },
    retryDownload: async () => {
      calls.push('retryDownload');
    },
    restartToUpdate: async () => {
      calls.push('restart');
    },
    dismissUpdate: async () => {
      calls.push('dismiss');
    },
    skipVersion: async () => {
      calls.push('skip');
    },
  });

  bridge.publishDesktopUpdaterStatus({
    phase: 'available',
    version: '1.22.0',
    progress: 0,
    releaseUrl: 'https://github.com/adiputera/AirREST/releases/tag/v1.22.0',
    bannerDismissed: false,
  });

  assert.equal(seenSnapshots.length, 1);
  assert.equal(
    bridge.desktopUpdaterAdapter.getStatusSnapshot().releaseUrl,
    'https://github.com/adiputera/AirREST/releases/tag/v1.22.0',
  );

  assert.equal((await bridge.desktopUpdaterAdapter.checkForUpdates()).status, 'available');
  await bridge.desktopUpdaterAdapter.downloadUpdate();
  await bridge.desktopUpdaterAdapter.retryDownload();
  await bridge.desktopUpdaterAdapter.restartToUpdate();
  await bridge.desktopUpdaterAdapter.dismissUpdate();
  await bridge.desktopUpdaterAdapter.skipVersion();
  assert.deepEqual(calls, ['check', 'download', 'retryDownload', 'restart', 'dismiss', 'skip']);

  unregister();
  unsubscribe();

  await assert.rejects(
    () => bridge.desktopUpdaterAdapter.downloadUpdate(),
    /still initializing/,
  );
});

test('T-UPDATER-16: SettingsUpdatesTab renders inline actions for available, downloading, ready, and error states', async () => {
  const calls = [];
  const releaseUrl = 'https://github.com/adiputera/AirREST/releases/tag/v1.22.0';
  const desktopUpdater = {
    getAutoUpdateEnabled: () => false,
    setAutoUpdateEnabled: (v) => calls.push(['setAuto', v]),
    getStatusSnapshot: () => ({ phase: 'idle' }),
    subscribeStatus: () => () => {},
    checkForUpdates: async () => {
      calls.push(['check']);
      return { status: 'up_to_date' };
    },
    downloadUpdate: async () => calls.push(['download']),
    retryDownload: async () => calls.push(['retryDownload']),
    restartToUpdate: async () => calls.push(['restart']),
    dismissUpdate: async () => calls.push(['dismiss']),
    skipVersion: async () => calls.push(['skip']),
  };

  const harness = createSettingsUpdatesTabHarness({
    desktopUpdater,
    appVersionBadge: 'v1.21.2',
    autoUpdateEnabled: false,
    updaterSnapshot: { phase: 'available', version: '1.22.0', releaseUrl, bannerDismissed: false },
    onAutoUpdateChange: () => {},
    onOpenExternalUrl: async (url) => calls.push(['openUrl', url]),
  });

  // Available phase (auto-update off): Download, View changelog, Later, Skip this version
  let tree = harness.render();
  assert.match(vdomText(tree), /Update v1\.22\.0 is available to download\./);
  findVdomButton(tree, 'Download').props.onClick();
  await harness.settle();
  findVdomButton(tree, 'View changelog').props.onClick();
  await harness.settle();
  findVdomButton(tree, 'Later').props.onClick();
  await harness.settle();
  findVdomButton(tree, 'Skip this version').props.onClick();
  await harness.settle();

  // Downloading phase: progress text & no action buttons
  tree = harness.render({
    updaterSnapshot: { phase: 'downloading', version: '1.22.0', progress: 42, releaseUrl },
  });
  assert.match(vdomText(tree), /Downloading update v1\.22\.0\.\.\. \(42%\)/);
  assert.equal(findVdomButton(tree, 'Download'), null);

  // Ready phase: Restart Now, View changelog, Later (hidden once bannerDismissed is true)
  tree = harness.render({
    updaterSnapshot: { phase: 'ready', version: '1.22.0', releaseUrl, bannerDismissed: false },
  });
  assert.ok(findVdomButton(tree, 'Restart Now'));
  assert.ok(findVdomButton(tree, 'View changelog'));
  assert.ok(findVdomButton(tree, 'Later'));
  findVdomButton(tree, 'Restart Now').props.onClick();
  await harness.settle();

  tree = harness.render({
    updaterSnapshot: { phase: 'ready', version: '1.22.0', releaseUrl, bannerDismissed: true },
  });
  assert.ok(findVdomButton(tree, 'Restart Now'));
  assert.equal(findVdomButton(tree, 'Later'), null);

  // Download error phase: Retry download, Open release, Dismiss
  tree = harness.render({
    updaterSnapshot: { phase: 'download_error', version: '1.22.0', releaseUrl },
  });
  findVdomButton(tree, 'Retry download').props.onClick();
  await harness.settle();
  assert.ok(findVdomButton(tree, 'Open release'));
  assert.ok(findVdomButton(tree, 'Dismiss'));

  // Apply error phase: Retry restart, View changelog
  tree = harness.render({
    updaterSnapshot: { phase: 'error', version: '1.22.0', releaseUrl },
  });
  findVdomButton(tree, 'Retry restart').props.onClick();
  await harness.settle();

  // Manual check up-to-date feedback when idle
  tree = harness.render({
    updaterSnapshot: { phase: 'idle' },
  });
  findVdomButton(tree, 'Check for Updates').props.onClick();
  tree = await harness.settle();
  assert.match(vdomText(tree), /You are running the latest version \(v1\.21\.2\)\./);

  assert.deepEqual(calls, [
    ['download'],
    ['openUrl', releaseUrl],
    ['dismiss'],
    ['skip'],
    ['restart'],
    ['retryDownload'],
    ['restart'],
    ['check'],
  ]);
});
