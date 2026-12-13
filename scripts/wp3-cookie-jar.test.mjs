import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';

const require = createRequire(import.meta.url);

function loadModule(relPath, customModules = {}) {
  const absPath = path.resolve(path.dirname(new URL(import.meta.url).pathname), relPath);
  const src = fs.readFileSync(absPath, 'utf8');
  const compiled = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;

  const exports = {};
  const customRequire = (id) => {
    for (const [k, mod] of Object.entries(customModules)) {
      if (id === k || id.endsWith(`/${k}`) || id.endsWith(k)) return mod;
    }
    try {
      return require(id);
    } catch {
      return {};
    }
  };

  vm.runInNewContext(compiled, {
    exports,
    require: customRequire,
    URL,
    URLSearchParams,
    Headers,
    crypto,
    Date,
    Math,
    console,
    setTimeout,
    clearTimeout,
  }, { filename: absPath });
  return exports;
}

const cookieJar = loadModule('../packages/common/src/lib/cookieJar.ts');
const networkSettings = loadModule('../packages/common/src/lib/networkSettings.ts');

test('WP-3: cookieJar parses RFC 6265 Set-Cookie headers including Expires commas and rejects domain spoofing', () => {
  const now = Date.UTC(2026, 0, 1, 0, 0, 0);
  const sid = cookieJar.parseSetCookieString(
    'session_id=abc123; Path=/api; Expires=Wed, 21 Oct 2026 07:28:00 GMT; HttpOnly; Secure; SameSite=Lax',
    'https://api.example.com/api/v1/login',
    now
  );
  assert.ok(sid);
  assert.equal(sid.name, 'session_id');
  assert.equal(sid.value, 'abc123');
  assert.equal(sid.domain, 'api.example.com');
  assert.equal(sid.hostOnly, true);
  assert.equal(sid.path, '/api');
  assert.equal(sid.httpOnly, true);
  assert.equal(sid.secure, true);
  assert.equal(sid.sameSite, 'Lax');
  assert.equal(sid.expires, Date.parse('Wed, 21 Oct 2026 07:28:00 GMT'));

  // Spoofed foreign domain rejected
  const spoofed = cookieJar.parseSetCookieString(
    'evil=1; Domain=other.com; Path=/',
    'https://api.example.com/v1',
    now
  );
  assert.equal(spoofed, null);

  // TLD / public single-label rejection
  const singleLabel = cookieJar.parseSetCookieString(
    'tld=1; Domain=com; Path=/',
    'https://api.example.com/v1',
    now
  );
  assert.equal(singleLabel, null);

  // Split comma-joined Set-Cookie preserving Expires date comma
  const split = cookieJar.splitSetCookieHeaderValue(
    'a=1; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Path=/, b=2; Path=/v1; Secure'
  );
  assert.equal(split.length, 2);
  assert.match(split[0], /^a=1; Expires=Wed, 21 Oct 2026/);
  assert.equal(split[1], 'b=2; Path=/v1; Secure');
});

test('WP-3: cookieJar matches domain/path/Secure/expiry and merges with manual Cookie headers', () => {
  const now = Date.UTC(2026, 0, 1, 0, 0, 0);
  const jar = [
    {
      id: '1', name: 'sid', value: 'jar-sid', domain: 'example.com', path: '/',
      expires: now + 60_000, httpOnly: true, secure: true, sameSite: 'Lax', hostOnly: false, createdAt: 1, updatedAt: 1,
    },
    {
      id: '2', name: 'token', value: 'root-tok', domain: 'example.com', path: '/',
      expires: null, httpOnly: false, secure: false, sameSite: '', hostOnly: false, createdAt: 2, updatedAt: 2,
    },
    {
      id: '3', name: 'token', value: 'v2-tok', domain: 'api.example.com', path: '/v2',
      expires: null, httpOnly: false, secure: false, sameSite: '', hostOnly: true, createdAt: 3, updatedAt: 3,
    },
    {
      id: '4', name: 'stale', value: 'old', domain: 'example.com', path: '/',
      expires: now - 1000, httpOnly: false, secure: false, sameSite: '', hostOnly: false, createdAt: 4, updatedAt: 4,
    },
  ];

  // HTTPS gets sid (Secure) + v2-tok (/v2 beats /), and manual overrides sid while keeping token
  const headerHttps = cookieJar.buildCookieHeaderForUrl(jar, 'https://api.example.com/v2/orders', 'sid=manual-sid; extra=1', now);
  assert.equal(headerHttps, 'token=v2-tok; sid=manual-sid; extra=1');

  // HTTP must exclude Secure cookie sid
  const headerHttp = cookieJar.buildCookieHeaderForUrl(jar, 'http://api.example.com/v2/orders', undefined, now);
  assert.equal(headerHttp, 'token=v2-tok');
});

test('WP-3: networkSettings validates proxy, bypass globs, and mTLS host/port rules without accepting PFX or SOCKS5', () => {
  assert.equal(
    networkSettings.validateProxySettings({
      enabled: true, protocol: 'socks5', host: '127.0.0.1', port: 1080, authEnabled: false, username: '', bypassList: [],
    }).valid,
    false
  );
  assert.equal(
    networkSettings.validateProxySettings({
      enabled: true, protocol: 'http', host: 'proxy.local', port: 8888, authEnabled: true, username: 'u', bypassList: ['*.internal', 'localhost:8080'],
    }).valid,
    true
  );

  assert.equal(networkSettings.matchesProxyBypass('https://svc.internal/api', ['*.internal', 'localhost:8080']), true);
  assert.equal(networkSettings.matchesProxyBypass('http://localhost:8080/health', ['*.internal', 'localhost:8080']), true);
  assert.equal(networkSettings.matchesProxyBypass('http://localhost:9090/health', ['*.internal', 'localhost:8080']), false);
  assert.equal(networkSettings.matchesProxyBypass('https://api.public.org/v1', ['*.internal', 'localhost:8080']), false);

  assert.equal(networkSettings.validateCertificatePathFormat('/tmp/client.pfx').valid, false);
  assert.equal(networkSettings.validateCertificatePathFormat('/tmp/client.pem').valid, true);

  const rules = [
    { id: 'c1', host: '*.mtls.example.com', port: 8443, enabled: true, certPath: '/c.pem', keyPath: '/k.pem', updatedAt: 1 },
    { id: 'c2', host: 'disabled.local', enabled: false, certPath: '/c.pem', keyPath: '/k.pem', updatedAt: 1 },
  ];
  assert.equal(networkSettings.findMatchingClientCertificate(rules, 'https://a.mtls.example.com:8443/v1')?.id, 'c1');
  assert.equal(networkSettings.findMatchingClientCertificate(rules, 'https://a.mtls.example.com/v1'), null);
  assert.equal(networkSettings.findMatchingClientCertificate(rules, 'https://disabled.local/v1'), null);
});

test('WP-3: store persists proxySettings, clientCertificates, and localCookies locally without leaking into cloud snapshots', async () => {
  const storageMap = new Map();
  const mockStorage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => { storageMap.set(k, v); },
    removeItem: (k) => { storageMap.delete(k); },
  };
  let savedSecret = null;

  const storeHelpers = loadModule('../packages/common/src/store/storeHelpers.ts', {
    '../lib/variables': loadModule('../packages/common/src/lib/variables.ts'),
  });
  const sliceMod = loadModule('../packages/common/src/store/slices/networkCookieSlice.ts', {
    '../storeHelpers': storeHelpers,
    '../../lib/cookieJar': cookieJar,
    '../../lib/networkSettings': networkSettings,
  });

  let state = {};
  const ctx = {
    set: (fnOrObj) => {
      const patch = typeof fnOrObj === 'function' ? fnOrObj(state) : fnOrObj;
      state = { ...state, ...patch };
    },
    get: () => state,
    customStorage: mockStorage,
    boundAdapter: {
      resolveProxyPassword: async () => savedSecret,
      saveProxyPassword: async (pw) => { savedSecret = pw; },
      clearProxyPassword: async () => { savedSecret = null; },
    },
    refs: { isStoreDisposed: false },
  };
  Object.assign(state, sliceMod.createNetworkCookieSlice(ctx));

  const resProxy = await state.updateProxySettings(
    { enabled: true, protocol: 'http', host: '127.0.0.1', port: 8888, authEnabled: true, username: 'alice' },
    { password: 'proxy-secret-value' }
  );
  assert.equal(resProxy.success, true);
  assert.equal(savedSecret, 'proxy-secret-value');
  assert.equal(state.hasProxyPassword, true);

  await state.addClientCertificate({
    host: 'mtls.local',
    enabled: true,
    certPath: '/tmp/client.pem',
    keyPath: '/tmp/key.pem',
  });
  await state.upsertCookie({ name: 'sid', value: 'cookie-1', domain: 'mtls.local', path: '/' });

  const persistedSettings = storageMap.get(networkSettings.NETWORK_SETTINGS_STORAGE_KEY);
  const persistedCookies = storageMap.get(networkSettings.LOCAL_COOKIE_JAR_STORAGE_KEY);
  assert.ok(persistedSettings);
  assert.ok(persistedCookies);
  // Password must NEVER appear in JSON storage
  assert.equal(persistedSettings.includes('proxy-secret-value'), false);
  // Runtime settings cache synced cleanly
  assert.equal(networkSettings.getRuntimeNetworkSettings().proxyPassword, 'proxy-secret-value');
  assert.equal(networkSettings.getRuntimeNetworkSettings().clientCertificates.length, 1);

  // Mutation batch applies cleanly
  await state.applyCookieMutations([
    { op: 'set', url: 'https://api.example.com/v1', cookie: { name: 'csrf', value: 'tok-9' } },
    { op: 'unset', domain: 'mtls.local', name: 'sid' },
  ]);
  const cookiesForApi = await state.getCookiesForRequestUrl('https://api.example.com/v1');
  assert.equal(cookiesForApi.length, 1);
  assert.equal(cookiesForApi[0].name, 'csrf');
  const cookiesForMtls = await state.getCookiesForRequestUrl('https://mtls.local/');
  assert.equal(cookiesForMtls.length, 0);

  // Global Request Defaults persist locally and clamp timeoutMs (0..600000)
  await state.updateRequestDefaults({
    timeoutMs: 900_000,
    followRedirects: false,
    ignoreSslErrors: true,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(state.requestDefaults)), {
    timeoutMs: 600_000,
    followRedirects: false,
    ignoreSslErrors: true,
  });
  assert.equal(networkSettings.getRuntimeNetworkSettings().requestDefaults.timeoutMs, 600_000);
  assert.equal(networkSettings.getRuntimeNetworkSettings().requestDefaults.followRedirects, false);
  assert.equal(networkSettings.getRuntimeNetworkSettings().requestDefaults.ignoreSslErrors, true);

  // Resetting timeoutMs to undefined restores built-in default while keeping other flags
  await state.updateRequestDefaults({ timeoutMs: undefined, ignoreSslErrors: false });
  assert.equal(state.requestDefaults.timeoutMs, undefined);
  assert.equal(state.requestDefaults.followRedirects, false);
  assert.equal(state.requestDefaults.ignoreSslErrors, false);

  const persistedAfterDefaults = JSON.parse(storageMap.get(networkSettings.NETWORK_SETTINGS_STORAGE_KEY));
  assert.equal(persistedAfterDefaults.requestDefaults.followRedirects, false);
  assert.equal(persistedAfterDefaults.requestDefaults.ignoreSslErrors, false);
  assert.equal(persistedAfterDefaults.requestDefaults.timeoutMs, undefined);
});
