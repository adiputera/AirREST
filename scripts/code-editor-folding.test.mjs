import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('CodeEditor component contract and CodeMirror 6 extensions', () => {
  const codeEditorPath = path.resolve(__dirname, '../packages/common/src/components/editor/CodeEditor.tsx');
  assert.ok(fs.existsSync(codeEditorPath), `File exists: ${codeEditorPath}`);
  const content = fs.readFileSync(codeEditorPath, 'utf-8');

  // 1. Must import CodeMirror 6 core extensions
  assert.ok(content.includes("lineNumbers"), 'CodeEditor imports lineNumbers');
  assert.ok(content.includes("foldGutter"), 'CodeEditor imports foldGutter');
  assert.ok(content.includes("foldAll"), 'CodeEditor imports foldAll');
  assert.ok(content.includes("unfoldAll"), 'CodeEditor imports unfoldAll');
  assert.ok(content.includes("json"), 'CodeEditor imports json language');
  assert.ok(content.includes("xml"), 'CodeEditor imports xml language');

  // 2. Must expose imperative handle with foldAll and unfoldAll
  assert.ok(content.includes("export interface CodeEditorHandle"), 'CodeEditor defines CodeEditorHandle');
  assert.ok(content.includes("foldAll: () =>"), 'CodeEditorHandle has foldAll');
  assert.ok(content.includes("unfoldAll: () =>"), 'CodeEditorHandle has unfoldAll');

  // 3. Must use fold marker with minus (-) and plus (+) characters
  assert.ok(content.includes("span.textContent = open ? '−' : '+'"), 'CodeEditor uses minus and plus fold markers');

  // 4. Must define darkHighlightStyle with high-contrast yellow strings (#facc15)
  assert.ok(content.includes("darkHighlightStyle"), 'CodeEditor defines darkHighlightStyle');
  assert.ok(content.includes("#facc15"), 'CodeEditor uses yellow (#facc15) for high-contrast dark strings');
});

test('PayloadBuilder integrates CodeEditor with line numbers and folding', () => {
  const builderPath = path.resolve(__dirname, '../packages/common/src/components/payload/PayloadBuilder.tsx');
  assert.ok(fs.existsSync(builderPath), `File exists: ${builderPath}`);
  const content = fs.readFileSync(builderPath, 'utf-8');

  // 1. Must import CodeEditor and CodeEditorHandle
  assert.ok(content.includes("import { CodeEditor, CodeEditorHandle } from '../editor/CodeEditor'"), 'PayloadBuilder imports CodeEditor');

  // 2. Must render CodeEditor in renderRawView
  assert.ok(content.includes("<CodeEditor"), 'PayloadBuilder renders CodeEditor');
  assert.ok(content.includes("language={format}"), 'PayloadBuilder passes language format to CodeEditor');
  assert.ok(content.includes('historyMode="external"'), 'PayloadBuilder delegates body undo history to the request store');
  assert.ok(content.includes('onUndo={onUndo}'), 'PayloadBuilder forwards undo to CodeEditor');
  assert.ok(content.includes('onRedo={onRedo}'), 'PayloadBuilder forwards redo to CodeEditor');

  // 3. Must render Collapse All and Expand All toolbar buttons
  const requestLocale = fs.readFileSync(
    path.resolve(__dirname, '../packages/common/src/i18n/locales/en/request.ts'),
    'utf-8'
  );
  assert.ok(content.includes("t('request.payload.builder.collapseAll')"), 'PayloadBuilder uses collapseAll locale key');
  assert.ok(content.includes("t('request.payload.builder.expandAll')"), 'PayloadBuilder uses expandAll locale key');
  assert.ok(requestLocale.includes("'request.payload.builder.collapseAll': 'Collapse All'"), 'Request locale defines Collapse All');
  assert.ok(requestLocale.includes("'request.payload.builder.expandAll': 'Expand All'"), 'Request locale defines Expand All');
  assert.ok(content.includes("foldAll()"), 'PayloadBuilder calls foldAll');
  assert.ok(content.includes("unfoldAll()"), 'PayloadBuilder calls unfoldAll');
});

test('CodeEditor supports JSON comments and external undo ownership', () => {
  const codeEditorPath = path.resolve(__dirname, '../packages/common/src/components/editor/CodeEditor.tsx');
  const content = fs.readFileSync(codeEditorPath, 'utf-8');

  assert.ok(content.includes('jsonLanguage.data.of'), 'CodeEditor adds JSON language data');
  assert.ok(content.includes("line: '//'"), 'CodeEditor declares line comment syntax');
  assert.ok(content.includes("open: '/*', close: '*/'"), 'CodeEditor declares block comment syntax');
  assert.ok(content.includes("historyMode?: 'editor' | 'external'"), 'CodeEditor exposes explicit history ownership');
  assert.ok(content.includes('externalValueSync'), 'CodeEditor marks external value synchronization');
  assert.ok(content.includes('stopPropagation: true'), 'External undo shortcut does not reach global handlers');
  assert.ok(content.includes('toggleComment(view)'), 'JSON comments use CodeMirror command support');
  assert.ok(content.includes('isDiscreteChangeRef'), 'Comment toggles are stored as discrete request history entries');
  assert.ok(content.includes('jsonCommentHighlighterPlugin'), 'CodeEditor highlights JSONC comments across full lines/blocks');
  assert.ok(content.includes('.cm-jsonc-comment'), 'CodeEditor styles JSONC comments in both dark and light themes');
});

test('ResponseViewer integrates CodeEditor for body response inspection with folding', () => {
  const viewerPath = path.resolve(__dirname, '../packages/common/src/components/ResponseViewer.tsx');
  assert.ok(fs.existsSync(viewerPath), `File exists: ${viewerPath}`);
  const content = fs.readFileSync(viewerPath, 'utf-8');

  // 1. Must import CodeEditor and CodeEditorHandle
  assert.ok(content.includes("import { CodeEditor, CodeEditorHandle } from './editor/CodeEditor'"), 'ResponseViewer imports CodeEditor');

  // 2. Must render CodeEditor for response body
  assert.ok(content.includes("<CodeEditor"), 'ResponseViewer renders CodeEditor');
  assert.ok(content.includes("readOnly={true}"), 'ResponseViewer renders CodeEditor as readOnly');

  // 3. Must render Collapse All and Expand All buttons
  const responseLocale = fs.readFileSync(
    path.resolve(__dirname, '../packages/common/src/i18n/locales/en/response.ts'),
    'utf-8'
  );
  assert.ok(content.includes("t('response.fold.collapseAll')"), 'ResponseViewer uses collapseAll locale key');
  assert.ok(content.includes("t('response.fold.expandAll')"), 'ResponseViewer uses expandAll locale key');
  assert.ok(responseLocale.includes("'response.fold.collapseAll': 'Collapse All'"), 'Response locale defines Collapse All');
  assert.ok(responseLocale.includes("'response.fold.expandAll': 'Expand All'"), 'Response locale defines Expand All');
  assert.ok(content.includes("responseEditorRef.current?.foldAll()"), 'ResponseViewer triggers foldAll on editor ref');
  assert.ok(content.includes("responseEditorRef.current?.unfoldAll()"), 'ResponseViewer triggers unfoldAll on editor ref');
});
