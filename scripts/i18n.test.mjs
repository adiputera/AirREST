import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const i18nDir = path.resolve(new URL('../packages/common/src/i18n', import.meta.url).pathname);

function createI18nLoader() {
  const cache = new Map();
  const reactStub = {
    Fragment: Symbol.for('react.fragment'),
    createElement(type, props, ...children) {
      return {
        type,
        props: props || {},
        children: children.flat(),
      };
    },
  };

  function loadModule(absPath) {
    if (cache.has(absPath)) return cache.get(absPath);
    const source = fs.readFileSync(absPath, 'utf8');
    const compiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
      },
    }).outputText;

    const module = { exports: {} };
    cache.set(absPath, module.exports);

    const resolveLocal = (specifier) => {
      const base = path.resolve(path.dirname(absPath), specifier);
      for (const candidate of [
        base,
        `${base}.ts`,
        `${base}.tsx`,
        path.join(base, 'index.ts'),
        path.join(base, 'index.tsx'),
      ]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return candidate;
        }
      }
      throw new Error(`Unable to resolve ${specifier} from ${absPath}`);
    };

    vm.runInNewContext(
      compiled,
      {
        exports: module.exports,
        module,
        require: (specifier) => {
          if (specifier === 'react') return reactStub;
          if (specifier.startsWith('.')) return loadModule(resolveLocal(specifier));
          throw new Error(`Unexpected external import in i18n module: ${specifier}`);
        },
        Object,
        Set,
        Array,
        RegExp,
        String,
      },
      { filename: absPath },
    );

    cache.set(absPath, module.exports);
    return module.exports;
  }

  return {
    i18n: loadModule(path.join(i18nDir, 'index.ts')),
    rich: loadModule(path.join(i18nDir, 'rich.tsx')),
  };
}

const { i18n, rich } = createI18nLoader();

test('T-I18N-1: English message catalog keys are non-empty, dot-delimited, and cleanly formatted', () => {
  const entries = Object.entries(i18n.enMessages);
  assert.ok(entries.length >= 350, 'Expected catalog entries across common, workspace, request, runner, settings, updates, response, account, and auth');

  for (const [key, value] of entries) {
    assert.match(key, /^[a-z][a-zA-Z0-9]*(?:\.[a-z][a-zA-Z0-9]*)+$/, `Invalid key format: ${key}`);
    assert.equal(typeof value, 'string');
    assert.ok(value.trim().length > 0, `Empty message for key: ${key}`);
  }
});

test('T-I18N-2: t() interpolates parameters and leaves unmatched placeholders safely untouched', () => {
  assert.equal(i18n.t('response.loading.dispatching'), 'Dispatching request...');
  assert.equal(
    i18n.t('updates.common.upToDateWithVersion', { version: 'v1.22.0' }),
    'You are running the latest version (v1.22.0).',
  );
  assert.equal(
    i18n.formatMessage('Hello {name}, unknown {missing}', { name: 'AirREST' }),
    'Hello AirREST, unknown {missing}',
  );
  assert.equal(
    i18n.formatMessage('Use {{token}} with {env}', { env: 'Staging', token: 'ignored' }),
    'Use {{token}} with Staging',
  );
});

test('T-I18N-3: tRich() renders allowlisted tags & custom slots as React elements while escaping unsafe HTML', () => {
  const nodes = rich.tRich('settings.certs.browserNotice');
  assert.equal(nodes.length, 3);
  assert.equal(nodes[1].type, 'strong');
  assert.deepEqual(nodes[1].children, ['AirREST Desktop']);

  const accented = rich.tRich('response.empty.subtitle', undefined, {
    accent: (content) => ({ type: 'span', props: { className: 'accent' }, children: [content] }),
  });
  assert.equal(accented[1].children[0].type, 'span');
  assert.deepEqual(accented[1].children[0].children, ['Send']);

  // Dynamic parameters containing HTML/script tags must stay plain string text
  const untrusted = rich.renderRichTemplate('Host <code>{host}</code> failed: <script>alert(1)</script>', {
    host: '<img src=x onerror=alert(1)>',
  });
  assert.equal(untrusted[1].type, 'code');
  assert.deepEqual(untrusted[1].children, ['<img src=x onerror=alert(1)>']);
  assert.equal(untrusted[2], ' failed: <script>alert(1)</script>');
});
