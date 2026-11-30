import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function loadTsModule(relPath, moduleMap = {}) {
  const fullPath = new URL(relPath, import.meta.url);
  const source = fs.readFileSync(fullPath, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  const moduleObj = { exports };
  const dir = path.dirname(fullPath.pathname);
  const customRequire = (specifier) => {
    if (specifier in moduleMap) return moduleMap[specifier];
    const resolvedTs = path.resolve(dir, `${specifier}.ts`);
    if (fs.existsSync(resolvedTs)) {
      return loadTsModule(`file://${resolvedTs}`, moduleMap);
    }
    throw new Error(`Unexpected require: ${specifier}`);
  };
  vm.runInNewContext(compiled, {
    exports,
    module: moduleObj,
    require: customRequire,
    URL,
    TextEncoder,
  });
  return moduleObj.exports;
}

const markdownRenderer = loadTsModule('../packages/common/src/lib/markdownRenderer.ts');
const markdownToolbar = loadTsModule('../packages/common/src/lib/markdownToolbar.ts', {
  './markdownRenderer': markdownRenderer,
});

function walkInlines(nodes, visitor) {
  for (const node of nodes || []) {
    visitor(node);
    if (node.children) walkInlines(node.children, visitor);
  }
}

function walkBlocks(blocks, visitor) {
  for (const block of blocks || []) {
    visitor(block);
    if (block.children && (block.type === 'heading' || block.type === 'paragraph')) {
      walkInlines(block.children, visitor);
    } else if (block.type === 'blockquote') {
      walkBlocks(block.children, visitor);
    } else if (block.type === 'list') {
      for (const item of block.items) {
        walkInlines(item.children, visitor);
        if (item.subBlocks) walkBlocks(item.subBlocks, visitor);
      }
    } else if (block.type === 'table') {
      for (const h of block.headers) walkInlines(h, visitor);
      for (const row of block.rows) {
        for (const cell of row) walkInlines(cell, visitor);
      }
    }
  }
}

test('sanitizeMarkdownUrl allows only http, https, and mailto protocols and blocks XSS/obfuscated schemes', () => {
  const { sanitizeMarkdownUrl } = markdownRenderer;

  assert.equal(sanitizeMarkdownUrl('https://example.com/docs?v=1#intro'), 'https://example.com/docs?v=1#intro');
  assert.equal(sanitizeMarkdownUrl('http://localhost:8080/health'), 'http://localhost:8080/health');
  assert.equal(sanitizeMarkdownUrl('mailto:api-team@example.com'), 'mailto:api-team@example.com');

  const disallowed = [
    '',
    '   ',
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'java\tscript:alert(1)',
    'java\nscript:alert(1)',
    'java\rscript:alert(1)',
    '&#106;avascript:alert(1)',
    '&#x6a;avascript:alert(1)',
    'vbscript:msgbox(1)',
    'data:text/html,<script>alert(1)</script>',
    'data:image/svg+xml,<svg onload=alert(1)>',
    'file:///etc/passwd',
    'blob:https://example.com/123',
    '//evil.example/phish',
    '/relative/path',
  ];

  for (const url of disallowed) {
    assert.equal(sanitizeMarkdownUrl(url), null, `Expected disallowed URL to return null: ${JSON.stringify(url)}`);
  }
});

test('validateDescriptionSafety rejects dangerous HTML/XSS payloads and allows legitimate API docs', () => {
  const { validateDescriptionSafety, MAX_DESCRIPTION_BYTES } = markdownRenderer;

  const safeDocs = [
    '',
    '# Payments API\r\n\r\nReturns `List<Order>` when `amount < 100 && status > 0`.\nEndpoint: `<base_url>/api/v1/orders/<order_id>`.\n\n> Auth required\n\n| Field | Type |\n| --- | --- |\n| id | string |\n\n[Docs](https://example.com/docs)',
    '```json\n{"ok": true, "items": [1, 2, 3]}\n```',
  ];

  for (const doc of safeDocs) {
    const res = validateDescriptionSafety(doc);
    assert.equal(res.valid, true, `Expected valid doc to pass: ${res.error}`);
    assert.equal(res.normalized.includes('\r'), false, 'Expected CRLF/CR normalization to LF');
  }

  const unsafePayloads = [
    '<script>alert(1)</script>',
    '<SCRIPT src="https://evil.example/a.js"></SCRIPT>',
    '</script>',
    '<iframe src="https://evil.example"></iframe>',
    '<img src=x onerror=alert(1)>',
    '<svg/onload=alert(1)>',
    '<object data="evil.swf"></object>',
    '<embed src="evil.swf">',
    '<style>body{display:none}</style>',
    '<form action="https://evil.example"><input name="x"></form>',
    '<base href="https://evil.example/">',
    '<div onclick="alert(1)">hi</div>',
    '<a/onmouseover=alert(1)>hover</a>',
    '<x srcdoc="<p>hi</p>">',
    '[click](javascript:alert(1))',
    '[click](JaVaScRiPt:alert(1))',
    '[click](java\tscript:alert(1))',
    '[click](&#106;avascript:alert(1))',
    '&#x3c;script&#x3e;alert(1)&#x3c;/script&#x3e;',
    '[click](vbscript:msgbox(1))',
    '[click](data:text/html,<p>evil</p>)',
    '[click](data:image/svg+xml;base64,PHN2Zz4=)',
    'hello\u0000world',
    'a'.repeat(MAX_DESCRIPTION_BYTES + 1),
  ];

  for (const payload of unsafePayloads) {
    const res = validateDescriptionSafety(payload);
    assert.equal(res.valid, false, `Expected unsafe payload to be rejected: ${JSON.stringify(payload.slice(0, 60))}`);
    assert.ok(res.error && res.error.length > 0);
  }
});

test('parseMarkdown neutralizes raw HTML, blocks unsafe link protocols, and never emits img nodes', () => {
  const { parseMarkdown } = markdownRenderer;

  const maliciousMarkdown = [
    '# <script>alert(1)</script>',
    '',
    'Paragraph with <img src=x onerror=alert(1)> and [bad](javascript:alert(1)) and [obf](java\tscript:alert(1)) and [data](data:text/html,<b>hi</b>).',
    '',
    'Image syntax: ![tracker](https://example.com/pixel.png) and ![badimg](javascript:alert(1))',
    '',
    '| Col | Val |',
    '| --- | --- |',
    '| <svg onload=alert(1)> | [safe](https://example.com/ok) |',
  ].join('\n');

  const ast = parseMarkdown(maliciousMarkdown);
  const emittedLinks = [];
  const emittedTypes = new Set();

  walkBlocks(ast, (node) => {
    emittedTypes.add(node.type);
    if (node.type === 'link') {
      emittedLinks.push(node.href);
    }
  });

  assert.equal(emittedTypes.has('img'), false, 'AST must never contain an img node type');
  assert.equal(emittedTypes.has('html'), false, 'AST must never contain a raw html node type');

  for (const href of emittedLinks) {
    assert.match(href, /^https?:\/\/|^mailto:/, `Every emitted link href must be strictly allowlisted: ${href}`);
  }
  assert.equal(emittedLinks.includes('https://example.com/ok'), true);
  assert.equal(emittedLinks.includes('https://example.com/pixel.png'), true);
});

test('parseMarkdown renders GFM headings, tables, task lists, blockquotes, fenced code, and bounds deep nesting', () => {
  const { parseMarkdown, extractDescriptionSnippet, MAX_MARKDOWN_BLOCKS } = markdownRenderer;

  const sample = [
    '## Auth Flow',
    '',
    'Use **Bearer** with `access_token` and ~~legacy~~ _optional_ notes.',
    '',
    '- [x] Obtain token',
    '- [ ] Refresh token',
    '',
    '> Quote line',
    '',
    '```json',
    '{"token": "abc"}',
    '```',
    '',
    '| Key | Value |',
    '| :--- | ---: |',
    '| A | 1 |',
    '',
    '---',
  ].join('\n');

  const blocks = parseMarkdown(sample);
  assert.deepEqual(
    Array.from(blocks, (b) => b.type),
    ['heading', 'paragraph', 'list', 'blockquote', 'code', 'table', 'hr'],
  );
  assert.equal(blocks[0].level, 2);
  assert.equal(blocks[2].items[0].checked, true);
  assert.equal(blocks[2].items[1].checked, false);
  assert.equal(blocks[4].language, 'json');
  assert.deepEqual(Array.from(blocks[5].alignments), ['left', 'right']);
  assert.equal(extractDescriptionSnippet(sample), 'Auth Flow');

  // Deep nesting & large block count performance guard
  const deepQuotes = '> '.repeat(40) + 'deep';
  const start = Date.now();
  const deepAst = parseMarkdown(deepQuotes);
  const hugeDoc = Array.from({ length: MAX_MARKDOWN_BLOCKS + 300 }, (_, i) => `Line ${i}\n`).join('\n');
  const hugeAst = parseMarkdown(hugeDoc);
  const elapsed = Date.now() - start;

  assert.ok(deepAst.length > 0);
  assert.equal(hugeAst.length, MAX_MARKDOWN_BLOCKS);
  assert.ok(elapsed < 1000, `Expected linear-time parsing, took ${elapsed}ms`);
});

test('SafeMarkdown.tsx strictly avoids dangerouslySetInnerHTML and enforces rel noopener noreferrer nofollow', () => {
  const source = fs.readFileSync(
    new URL('../packages/common/src/components/SafeMarkdown.tsx', import.meta.url),
    'utf8',
  );
  const codeWithoutComments = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

  assert.equal(/dangerouslySetInnerHTML/.test(codeWithoutComments), false, 'SafeMarkdown must never use dangerouslySetInnerHTML');
  assert.equal(/\.innerHTML\b/.test(codeWithoutComments), false, 'SafeMarkdown must never touch innerHTML');
  assert.equal(/<img\b/.test(codeWithoutComments), false, 'SafeMarkdown must never render raw <img> tags');
  assert.match(codeWithoutComments, /rel="noopener noreferrer nofollow"/);
  assert.match(codeWithoutComments, /target="_blank"/);
});

test('markdownToolbar transforms headings, inline formatting, lists, tables, and safe links accurately', () => {
  const { applyMarkdownToolbarAction, applySafeMarkdownLink } = markdownToolbar;

  const h2 = applyMarkdownToolbarAction('Overview', 0, 8, 'h2');
  assert.equal(h2.nextValue, '## Overview');
  const h2ToggleOff = applyMarkdownToolbarAction(h2.nextValue, 0, h2.nextValue.length, 'h2');
  assert.equal(h2ToggleOff.nextValue, 'Overview');

  const bold = applyMarkdownToolbarAction('hello world', 6, 11, 'bold');
  assert.equal(bold.nextValue, 'hello **world**');
  const unbold = applyMarkdownToolbarAction(bold.nextValue, bold.selectionStart, bold.selectionEnd, 'bold');
  assert.equal(unbold.nextValue, 'hello world');

  const task = applyMarkdownToolbarAction('step 1\nstep 2', 0, 13, 'task');
  assert.equal(task.nextValue, '- [ ] step 1\n- [ ] step 2');

  const table = applyMarkdownToolbarAction('Intro', 5, 5, 'table');
  assert.match(table.nextValue, /\| Field \| Type \| Description \|/);

  const badLink = applySafeMarkdownLink('click', 0, 5, 'javascript:alert(1)');
  assert.equal(badLink.ok, false);

  const goodLink = applySafeMarkdownLink('Read docs', 0, 9, 'https://example.com/api');
  assert.equal(goodLink.ok, true);
  assert.equal(goodLink.result.nextValue, '[Read docs](https://example.com/api)');
});
