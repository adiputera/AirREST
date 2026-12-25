import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function loadCloudApi() {
  const source = fs.readFileSync(new URL('../packages/common/src/lib/cloudApi.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    AbortController,
    Blob,
    CompressionStream,
    Headers,
    Map,
    Promise,
    Response,
    Set,
    TextEncoder,
    TextDecoder,
    URL,
    URLSearchParams,
    console,
    fetch,
  }, { filename: 'packages/common/src/lib/cloudApi.ts' });
  return exports;
}

const enabledPolicy = {
  revision: 7,
  flags: {
    'collection.move': true,
    'collection.delete': true,
    'collection.export': true,
  },
};

test('accepts a complete feature policy response', async () => {
  const api = loadCloudApi();
  api.setCloudTransport({
    fetch: async () => new Response(JSON.stringify({ data: enabledPolicy }), { status: 200 }),
  });

  assert.deepEqual(
    await api.fetchFeaturePolicy('https://example.com', 'token'),
    enabledPolicy,
  );
});

test('rejects incomplete feature policy responses', async () => {
  const api = loadCloudApi();
  api.setCloudTransport({
    fetch: async () => new Response(JSON.stringify({ data: { revision: 7, flags: { 'collection.move': true } } }), { status: 200 }),
  });

  await assert.rejects(
    api.fetchFeaturePolicy('https://example.com', 'token'),
    /invalid feature policy/,
  );
});

test('accepts session_policy with refresh_expiration_days and rejects invalid refresh_expiration_days', async () => {
  const api = loadCloudApi();
  const withSessionPolicy = {
    ...enabledPolicy,
    session_policy: {
      offline_grace_minutes: 60,
      offline_hard_wipe_hours: 168,
      require_online_on_startup: false,
      refresh_expiration_days: 3,
      source: 'database',
    },
  };
  api.setCloudTransport({
    fetch: async () => new Response(JSON.stringify({ data: withSessionPolicy }), { status: 200 }),
  });
  assert.deepEqual(
    await api.fetchFeaturePolicy('https://example.com', 'token'),
    withSessionPolicy,
  );

  api.setCloudTransport({
    fetch: async () => new Response(JSON.stringify({
      data: {
        ...enabledPolicy,
        session_policy: {
          offline_grace_minutes: 60,
          offline_hard_wipe_hours: 24,
          require_online_on_startup: false,
          refresh_expiration_days: 0,
        },
      },
    }), { status: 200 }),
  });
  await assert.rejects(
    api.fetchFeaturePolicy('https://example.com', 'token'),
    /invalid feature policy/,
  );
});

for (const [operation, invoke] of [
  ['move', (api) => api.moveScopeCollection('https://example.com', 'token', 'collection', { type: 'workspace', id: 'workspace' })],
  ['delete', (api) => api.deleteScopeCollection('https://example.com', 'token', 'collection')],
]) {
  test(`preserves FEATURE_DISABLED for collection ${operation}`, async () => {
    const api = loadCloudApi();
    api.setCloudTransport({
      fetch: async () => new Response(JSON.stringify({ error: 'This operation is disabled.', code: 'FEATURE_DISABLED' }), { status: 403 }),
    });

    await assert.rejects(invoke(api), (error) => {
      assert.equal(error.name, 'CloudApiError');
      assert.equal(error.status, 403);
      assert.equal(error.code, 'FEATURE_DISABLED');
      return true;
    });
  });
}

function loadServerCapabilities() {
  const source = fs.readFileSync(new URL('../packages/common/src/lib/serverCapabilities.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports }, { filename: 'packages/common/src/lib/serverCapabilities.ts' });
  return exports;
}

test('accepts extensible boolean capabilities map and rejects invalid capabilities payloads', async () => {
  const api = loadCloudApi();
  const withCapabilities = {
    ...enabledPolicy,
    capabilities: { saved_examples: true, share: true, custom_beta: false },
  };
  api.setCloudTransport({
    fetch: async () => new Response(JSON.stringify({ data: withCapabilities }), { status: 200 }),
  });
  assert.deepEqual(
    await api.fetchFeaturePolicy('https://example.com', 'token'),
    withCapabilities,
  );

  for (const invalidCapabilities of [null, [], 'share', { share: 'true' }, { share: 1 }]) {
    api.setCloudTransport({
      fetch: async () => new Response(JSON.stringify({ data: { ...enabledPolicy, capabilities: invalidCapabilities } }), { status: 200 }),
    });
    await assert.rejects(
      api.fetchFeaturePolicy('https://example.com', 'token'),
      /invalid feature policy/,
    );
  }
});

test('server capability helpers fail closed for missing, false, stale, unloaded, or prototype keys', () => {
  const {
    hasServerCapability,
    isServerCapabilityEnabled,
    isValidServerCapabilities,
    createServerCapabilitySource,
  } = loadServerCapabilities();

  assert.equal(isValidServerCapabilities({ saved_examples: true, share: false }), true);
  assert.equal(isValidServerCapabilities({ share: 'yes' }), false);
  assert.equal(isValidServerCapabilities([]), false);
  assert.equal(isValidServerCapabilities(null), false);

  assert.equal(hasServerCapability({ saved_examples: true, share: false }, 'saved_examples'), true);
  assert.equal(hasServerCapability({ saved_examples: true, share: false }, 'share'), false);
  assert.equal(hasServerCapability({ saved_examples: true }, 'share'), false);
  assert.equal(hasServerCapability(undefined, 'share'), false);
  assert.equal(hasServerCapability({ saved_examples: true }, 'toString'), false);
  assert.equal(hasServerCapability({ saved_examples: true }, ''), false);

  const readyState = {
    featurePolicy: { capabilities: { saved_examples: true, share: true } },
    featurePolicyStatus: 'ready',
    featurePolicyFetchedAt: 1_000,
  };
  assert.equal(isServerCapabilityEnabled(readyState, 'share', { ttlMs: 500, now: 1_499 }), true);
  assert.equal(isServerCapabilityEnabled(readyState, 'share', { ttlMs: 500, now: 1_500 }), false);
  assert.equal(isServerCapabilityEnabled(readyState, 'missing', { ttlMs: 500, now: 1_200 }), false);
  assert.equal(isServerCapabilityEnabled({ ...readyState, featurePolicyStatus: 'error' }, 'share', { ttlMs: 500, now: 1_200 }), false);
  assert.equal(isServerCapabilityEnabled({ ...readyState, featurePolicyFetchedAt: null }, 'share', { ttlMs: 500, now: 1_200 }), false);

  const source = createServerCapabilitySource(() => readyState, { ttlMs: 500, now: 1_200 });
  assert.equal(source.hasCapability('share'), true);
  assert.equal(source.hasCapability('future_flag'), false);
});
