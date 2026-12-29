import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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

function loadUpdater(invoke = async () => {}) {
  const source = fs.readFileSync(new URL('../apps/native/src/androidUpdater.ts', import.meta.url), 'utf8');
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    {
      exports,
      require: (id) => (id === '@airrest/common/i18n' ? commonI18n : { invoke }),
      console,
      URL,
    },
  );
  return exports;
}

const release = {
  tag_name: 'v1.3.4',
  html_url: 'https://github.com/adiputera/AirREST/releases/tag/v1.3.4',
  assets: [
    {
      name: 'airrest-1.3.4-android-arm64.apk',
      size: 1024,
      browser_download_url:
        'https://github.com/adiputera/AirREST/releases/download/v1.3.4/airrest-1.3.4-android-arm64.apk',
    },
  ],
};

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};

test('stable versions compare correctly; malformed/prerelease versions are not installed', () => {
  const { isNewerVersion } = loadUpdater();
  for (const version of ['v1.3.4', 'android-v1.3.4', 'desktop-v1.3.4', '1.3.4']) {
    assert.equal(isNewerVersion(version, '1.3.3'), true);
  }
  for (const version of ['v1.3.3', 'v1.2.9', 'nonsense', 'v1.4.0-beta', '1.4']) {
    assert.equal(isNewerVersion(version, '1.3.3'), false);
  }
});

test('release validation rejects unsafe/missing APK metadata', () => {
  const { parseRelease } = loadUpdater();
  assert.equal(parseRelease(release).assets.length, 1);
  for (const asset of [
    null,
    { ...release.assets[0], size: 0 },
    { ...release.assets[0], digest: 'invalid' },
    { ...release.assets[0], browser_download_url: 'http://example.com/update.apk' },
  ]) {
    assert.equal(parseRelease({ ...release, assets: [asset] }), null);
  }
  assert.equal(parseRelease({ ...release, html_url: 'javascript:alert(1)' }), null);
  assert.equal(parseRelease({ ...release, assets: [] }), null);
});

test('cache restores release metadata across restart and rejects corrupt or wrong-repository cache', () => {
  const { readCachedRelease } = loadUpdater();
  const cached = JSON.stringify({ repo: 'adiputera/AirREST', checkedAt: 123, release });
  assert.equal(readCachedRelease(cached, 'adiputera/AirREST').release.tag_name, 'v1.3.4');
  assert.equal(readCachedRelease(cached, 'example/other'), null);
  assert.equal(readCachedRelease('{broken', 'adiputera/AirREST'), null);
});

test('native bridge delegates direct APK and release-page launches to the external browser plugin', async () => {
  const calls = [];
  const { nativeAndroidUpdater } = loadUpdater(async (command, args) => {
    calls.push({ command, args });
    return { target: command.endsWith('|download') ? 'apk' : 'releasePage', url: release.html_url };
  });
  await nativeAndroidUpdater.download(release);
  await nativeAndroidUpdater.browse(release);
  assert.deepEqual(
    calls.map((call) => call.command),
    ['plugin:android-update|download', 'plugin:android-update|browse'],
  );
  assert.equal(calls[0].args.version, release.tag_name);
  assert.equal(calls[0].args.htmlUrl, release.html_url);
  assert.equal(calls[0].args.assets, release.assets);
  assert.equal(calls[1].args.version, release.tag_name);
  assert.equal(calls[1].args.url, release.html_url);
});

function loadAndroidUpdaterBridge() {
  const source = fs.readFileSync(
    new URL('../apps/native/src/androidUpdaterBridge.ts', import.meta.url),
    'utf8',
  );
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    {
      exports,
      require: (id) => (id === '@airrest/common/i18n' ? commonI18n : {}),
    },
  );
  return exports;
}

function bannerHarness({ cached = true, downloadResult, invokeHandler, props = {}, fetchImpl } = {}) {
  const slots = [];
  const effects = [];
  const cleanups = [];
  const calls = [];
  let cursor = 0;
  const storage = new Map(
    cached
      ? [['airrest_android_release_cache', JSON.stringify({ repo: 'adiputera/AirREST', checkedAt: Date.now(), release })]]
      : [],
  );
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat() }),
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      return [
        slots[index],
        (next) => {
          slots[index] = typeof next === 'function' ? next(slots[index]) : next;
        },
      ];
    },
    useRef(initial) {
      const index = cursor++;
      return (slots[index] ||= { current: initial });
    },
    useEffect(effect, deps) {
      const index = cursor++;
      if (!slots[index] || deps.some((dep, i) => dep !== slots[index][i])) effects.push(effect);
      slots[index] = deps;
    },
  };
  const logic = loadUpdater(async (command, args) => {
    calls.push({ command, args });
    if (invokeHandler) return invokeHandler(command, args);
    if (command.endsWith('|download')) {
      return (
        downloadResult ?? {
          target: 'apk',
          url: release.assets[0].browser_download_url,
        }
      );
    }
    return { target: 'releasePage', url: release.html_url };
  });
  const bridge = loadAndroidUpdaterBridge();
  const exports = {};
  const source = fs.readFileSync(
    new URL('../apps/native/src/components/AndroidUpdateBanner.tsx', import.meta.url),
    'utf8',
  );
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
      },
    }).outputText,
    {
      exports,
      require: (name) => {
        if (name === 'react') return react;
        if (name === '../androidUpdater') return logic;
        if (name === '../androidUpdaterBridge') return bridge;
        if (name === '@airrest/common/i18n') return commonI18n;
        throw new Error(`Unexpected import: ${name}`);
      },
      localStorage: {
        getItem: (key) => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value),
        removeItem: (key) => storage.delete(key),
      },
      fetch: fetchImpl ?? (async () => ({ ok: false })),
      AbortController,
      console,
      setTimeout: () => 1,
      clearTimeout() {},
    },
  );
  const render = () => {
    cursor = 0;
    return exports.AndroidUpdateBanner({ repo: 'adiputera/AirREST', currentVersion: '1.3.3', ...props });
  };
  const settle = async () => {
    await new Promise((resolve) => setImmediate(resolve));
    return render();
  };
  return {
    bridge,
    calls,
    storage,
    render,
    settle,
    async mount() {
      render();
      effects.splice(0).forEach((effect) => cleanups.push(effect()));
      return settle();
    },
    unmount() {
      cleanups.forEach((cleanup) => cleanup?.());
    },
  };
}

const textOf = (tree) =>
  typeof tree === 'string' || typeof tree === 'number'
    ? String(tree)
    : tree?.children?.map(textOf).join('') || '';

function findButton(tree, label) {
  if (tree?.type === 'button' && textOf(tree) === label) return tree;
  for (const child of tree?.children || []) {
    const found = findButton(child, label);
    if (found) return found;
  }
  return null;
}

test('Download APK opens direct APK in external browser and shows Downloads guidance', async () => {
  const app = bannerHarness();
  let tree = await app.mount();
  const button = findButton(tree, 'Download APK');
  assert.ok(button);
  assert.ok(findButton(tree, 'Release page'));
  button.props.onClick();
  tree = await app.settle();
  assert.deepEqual(
    app.calls.map((c) => c.command),
    ['plugin:android-update|download'],
  );
  assert.match(textOf(tree), /Opened the APK download in your browser/);
  assert.match(textOf(tree), /open the file from Downloads to install/);
  app.unmount();
});

test('ABI fallback opens release page in external browser with fallback message', async () => {
  const app = bannerHarness({
    downloadResult: { target: 'releasePage', url: release.html_url },
  });
  let tree = await app.mount();
  findButton(tree, 'Download APK').props.onClick();
  tree = await app.settle();
  assert.match(textOf(tree), /no direct APK matched this device/);
  app.unmount();
});

test('Release page button opens GitHub release page in external browser', async () => {
  const app = bannerHarness();
  let tree = await app.mount();
  findButton(tree, 'Release page').props.onClick();
  tree = await app.settle();
  assert.deepEqual(
    app.calls.map((c) => c.command),
    ['plugin:android-update|browse'],
  );
  assert.match(textOf(tree), /Opened the release page in your browser/);
  app.unmount();
});

test('duplicate taps while opening are ignored and failures release busy state', async () => {
  const pending = deferred();
  let count = 0;
  const app = bannerHarness({
    invokeHandler: () => {
      if (++count === 1) return pending.promise;
      return Promise.resolve({ target: 'apk', url: release.assets[0].browser_download_url });
    },
  });
  let tree = await app.mount();
  findButton(tree, 'Download APK').props.onClick();
  findButton(app.render(), 'Opening…').props.onClick();
  assert.equal(app.calls.length, 1);
  pending.reject(new Error('No external browser was found'));
  tree = await app.settle();
  assert.match(textOf(tree), /No external browser was found/);
  const retryButton = findButton(tree, 'Download APK');
  assert.ok(retryButton);
  assert.equal(retryButton.props.disabled, false);
  retryButton.props.onClick();
  tree = await app.settle();
  assert.equal(app.calls.length, 2);
  assert.match(textOf(tree), /Opened the APK download in your browser/);
  app.unmount();
});

test('dismiss hides the banner and persists dismissed tag', async () => {
  const app = bannerHarness();
  let tree = await app.mount();
  const closeButton = findButton(tree, '✕');
  assert.ok(closeButton);
  closeButton.props.onClick();
  tree = app.render();
  assert.equal(tree, null);
  assert.equal(app.storage.get('airrest_android_dismissed_version'), 'v1.3.4');
  app.unmount();
});

test('Android manifest and plugin remove REQUEST_INSTALL_PACKAGES and in-app installer/browser patterns', () => {
  const manifest = fs.readFileSync(
    new URL('../apps/native/src-tauri/gen/android/app/src/main/AndroidManifest.xml', import.meta.url),
    'utf8',
  );
  const filePaths = fs.readFileSync(
    new URL('../apps/native/src-tauri/gen/android/app/src/main/res/xml/file_paths.xml', import.meta.url),
    'utf8',
  );
  const plugin = fs.readFileSync(
    new URL(
      '../apps/native/src-tauri/gen/android/app/src/main/java/id/adiputera/airrest/AndroidUpdatePlugin.kt',
      import.meta.url,
    ),
    'utf8',
  );
  const banner = fs.readFileSync(
    new URL('../apps/native/src/components/AndroidUpdateBanner.tsx', import.meta.url),
    'utf8',
  );

  assert.doesNotMatch(manifest, /REQUEST_INSTALL_PACKAGES/);
  assert.match(manifest, /androidx\.core\.content\.FileProvider/);
  assert.doesNotMatch(filePaths, /apk_updates/);

  assert.match(plugin, /Intent\.ACTION_VIEW/);
  assert.match(plugin, /Intent\.FLAG_ACTIVITY_NEW_TASK/);
  assert.match(plugin, /selector\s*=\s*browserSelector/);
  assert.doesNotMatch(plugin, /DownloadManager|CustomTabsIntent|FileProvider|ACTION_MANAGE_UNKNOWN_APP_SOURCES/);

  assert.doesNotMatch(banner, /@tauri-apps\/plugin-opener/);
});

test('self-hosted Android endpoint parser normalizes sha256, accepts SAS query URLs, and handles release: null', async () => {
  const { parseSelfHostedRelease, readCachedRelease } = loadUpdater();
  const hex = 'b'.repeat(64);
  const endpoint = 'https://hub.example.com/api/v1/releases/latest';
  const payload = {
    data: {
      release: {
        version: '1.8.0',
        release_url: 'https://hub.example.com/?release=v1.8.0',
        assets: [
          {
            os_family: 'android',
            platform: 'ANDROID-ARM64',
            installer_type: 'apk',
            file_name: 'custom-client-1.8.0-arm64.apk',
            download_url: 'https://storage.example.com/releases/v1.8.0/custom-client-1.8.0-arm64.apk?sv=2024&sig=xyz',
            size_bytes: 12345678,
            sha256: hex,
          },
          {
            os_family: 'windows',
            installer_type: 'exe',
            file_name: 'AirREST_1.8.0_x64-setup.exe',
            download_url: 'https://storage.example.com/releases/v1.8.0/AirREST_1.8.0_x64-setup.exe',
            size_bytes: 99999999,
            sha256: hex,
          },
        ],
      },
    },
  };

  const parsed = parseSelfHostedRelease(payload);
  assert.equal(parsed.kind, 'release');
  assert.equal(parsed.release.tag_name, 'v1.8.0');
  assert.equal(parsed.release.html_url, 'https://hub.example.com/?release=v1.8.0');
  assert.equal(parsed.release.assets.length, 1);
  assert.equal(parsed.release.assets[0].name, 'custom-client-1.8.0-arm64.apk');
  assert.equal(parsed.release.assets[0].platform, 'android-arm64');
  assert.equal(parsed.release.assets[0].digest, `sha256:${hex}`);

  assert.equal(parseSelfHostedRelease({ data: { release: null } })?.kind, 'empty');
  assert.equal(
    parseSelfHostedRelease({
      data: {
        release: {
          version: '1.8.0',
          release_url: 'http://hub.example.com/?release=v1.8.0',
          assets: payload.data.release.assets,
        },
      },
    }),
    null,
  );
  assert.equal(
    parseSelfHostedRelease({
      data: {
        release: {
          version: '1.8.0',
          release_url: 'https://hub.example.com/?release=v1.8.0',
          assets: [
            {
              os_family: 'android',
              installer_type: 'apk',
              file_name: 'airrest-1.8.0-android-arm64.apk',
              download_url: 'https://storage.example.com/releases/../airrest-1.8.0-android-arm64.apk',
              size_bytes: 12345,
              sha256: hex,
            },
          ],
        },
      },
    }),
    null,
  );

  // Cache isolation between GitHub repo and self-hosted endpoint
  const endpointCache = JSON.stringify({ sourceKey: endpoint, checkedAt: 1000, release: parsed.release });
  const cachedEndpointRelease = readCachedRelease(endpointCache, endpoint, 'endpoint').release;
  assert.equal(cachedEndpointRelease.tag_name, 'v1.8.0');
  assert.equal(cachedEndpointRelease.assets[0].platform, 'android-arm64');
  assert.equal(readCachedRelease(endpointCache, 'adiputera/AirREST', 'github'), null);

  // Explicit release: null clears stale cache and hides banner
  const seenRequests = [];
  const app = bannerHarness({
    cached: false,
    props: { repo: undefined, endpoint, currentVersion: '1.7.0' },
    fetchImpl: async (url, init) => {
      seenRequests.push({ url, init });
      return {
        ok: true,
        json: async () => payload,
      };
    },
  });
  let tree = await app.mount();
  assert.equal(seenRequests[0].url, endpoint);
  assert.equal(seenRequests[0].init.headers.Accept, 'application/json');
  assert.match(textOf(tree), /AirREST v1\.8\.0/);
  assert.ok(app.storage.has('airrest_android_release_cache'));
  app.unmount();

  const emptyApp = bannerHarness({
    cached: false,
    props: { repo: undefined, endpoint, currentVersion: '1.7.0' },
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ data: { release: null } }),
    }),
  });
  emptyApp.storage.set('airrest_android_release_cache', endpointCache);
  // Make cached entry expired so network fetch runs
  emptyApp.storage.set(
    'airrest_android_release_cache',
    JSON.stringify({ sourceKey: endpoint, checkedAt: 0, release: parsed.release }),
  );
  tree = await emptyApp.mount();
  assert.equal(tree, null);
  assert.equal(emptyApp.storage.has('airrest_android_release_cache'), false);
  emptyApp.unmount();
});

function createSettingsAndroidUpdatesTabHarness(initialProps = {}) {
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
  const iconStub = (name) => (props) => ({ type: `icon:${name}`, props: props || {}, children: [] });
  const exports = {};
  const source = fs.readFileSync(
    new URL('../packages/common/src/components/settings/SettingsAndroidUpdatesTab.tsx', import.meta.url),
    'utf8',
  );
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
      },
    }).outputText,
    {
      exports,
      require: (name) => {
        if (name === 'react') return react;
        if (name === '../../i18n') return commonI18n;
        if (name === 'lucide-react') {
          return {
            AlertTriangle: iconStub('AlertTriangle'),
            Check: iconStub('Check'),
            Info: iconStub('Info'),
            RefreshCw: iconStub('RefreshCw'),
          };
        }
        throw new Error(`Unexpected import: ${name}`);
      },
    },
  );
  let currentProps = { ...initialProps };
  const render = (overrideProps) => {
    if (overrideProps) currentProps = { ...currentProps, ...overrideProps };
    cursor = 0;
    return exports.SettingsAndroidUpdatesTab(currentProps);
  };
  const settle = async (overrideProps) => {
    await new Promise((resolve) => setImmediate(resolve));
    return render(overrideProps);
  };
  return { render, settle };
}

test('Android updater bridge exposes manual checks, download, and release page actions from Settings', async () => {
  let remoteOk = true;
  let remoteRelease = release;
  const app = bannerHarness({
    cached: false,
    props: { currentVersion: '1.3.3' },
    fetchImpl: async () =>
      remoteOk
        ? { ok: true, json: async () => remoteRelease }
        : { ok: false, status: 503 },
  });
  await app.mount();

  assert.equal(app.bridge.androidUpdaterAdapter.getStatusSnapshot().phase, 'available');
  assert.equal(app.bridge.androidUpdaterAdapter.getStatusSnapshot().version, 'v1.3.4');

  const downloadRes = await app.bridge.androidUpdaterAdapter.downloadUpdate();
  assert.match(downloadRes.message, /Opened the APK download in your browser/);
  const browseRes = await app.bridge.androidUpdaterAdapter.openReleasePage();
  assert.match(browseRes.message, /Opened the release page in your browser/);
  assert.deepEqual(
    app.calls.map((c) => c.command),
    ['plugin:android-update|download', 'plugin:android-update|browse'],
  );

  // Manual check returns HTTP error without crashing
  remoteOk = false;
  const errCheck = await app.bridge.androidUpdaterAdapter.checkForUpdates();
  assert.equal(errCheck.status, 'error');
  assert.match(errCheck.message, /HTTP 503/);

  // Manual check returns up_to_date when remote matches current version
  remoteOk = true;
  remoteRelease = { ...release, tag_name: 'v1.3.3' };
  const upToDateCheck = await app.bridge.androidUpdaterAdapter.checkForUpdates();
  assert.equal(upToDateCheck.status, 'up_to_date');
  assert.equal(app.bridge.androidUpdaterAdapter.getStatusSnapshot().phase, 'up_to_date');

  app.unmount();
});

test('SettingsAndroidUpdatesTab renders Check for Updates, Download APK, and Release page controls', async () => {
  const calls = [];
  const androidUpdater = {
    getStatusSnapshot: () => ({ phase: 'idle' }),
    subscribeStatus: () => () => {},
    checkForUpdates: async () => {
      calls.push('check');
      return { status: 'up_to_date' };
    },
    downloadUpdate: async () => {
      calls.push('download');
      return { message: 'Opened the APK download in your browser.' };
    },
    openReleasePage: async () => {
      calls.push('releasePage');
      return { message: 'Opened the release page in your browser.' };
    },
  };

  const tab = createSettingsAndroidUpdatesTabHarness({
    androidUpdater,
    appVersionBadge: 'v1.22.0',
    updaterSnapshot: { phase: 'idle' },
  });

  // Idle state: Check for Updates shows up_to_date feedback, no Download/Release page buttons
  let tree = tab.render();
  assert.equal(findButton(tree, 'Download APK'), null);
  assert.equal(findButton(tree, 'Release page'), null);
  findButton(tree, 'Check for Updates').props.onClick();
  tree = await tab.settle();
  assert.match(textOf(tree), /You are running the latest version \(v1\.22\.0\)\./);

  // Available state: Download APK & Release page buttons invoke bridge actions
  tree = tab.render({
    updaterSnapshot: {
      phase: 'available',
      version: 'v1.23.0',
      releaseUrl: 'https://github.com/adiputera/AirREST/releases/tag/v1.23.0',
    },
  });
  assert.match(textOf(tree), /AirREST v1\.23\.0 is available to download\./);
  findButton(tree, 'Download APK').props.onClick();
  tree = await tab.settle();
  assert.match(textOf(tree), /Opened the APK download in your browser\./);

  findButton(tree, 'Release page').props.onClick();
  tree = await tab.settle();
  assert.match(textOf(tree), /Opened the release page in your browser\./);

  assert.deepEqual(calls, ['check', 'download', 'releasePage']);
});
