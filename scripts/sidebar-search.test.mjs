import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('Sidebar component has updated search placeholder and clear button', () => {
  const sidebarContent = [
    fs.readFileSync(new URL('../packages/common/src/components/Sidebar.tsx', import.meta.url), 'utf8'),
    fs.readFileSync(new URL('../packages/common/src/components/sidebar/useSidebarCollectionActions.ts', import.meta.url), 'utf8'),
  ].join('\n');
  const utilsContent = fs.readFileSync(
    new URL('../packages/common/src/components/sidebar/sidebarUtils.ts', import.meta.url),
    'utf8'
  );

  const workspaceLocale = fs.readFileSync(
    new URL('../packages/common/src/i18n/locales/en/workspace.ts', import.meta.url),
    'utf8'
  );

  for (const [filePath, content] of [
    ['packages/common/src/components/Sidebar.tsx', sidebarContent],
  ]) {
    // Verify placeholder supports collections/requests, saved chains, and history
    assert.match(
      content,
      /sidebarTab === 'collections'\s*\?\s*t\('sidebar\.search\.collectionsPlaceholder'\)\s*:\s*sidebarTab === 'chains'\s*\?\s*t\('sidebar\.search\.chainsPlaceholder'\)\s*:\s*t\('sidebar\.search\.historyPlaceholder'\)/,
      `${filePath} must have updated placeholder for collections, chains, and history`
    );
    assert.match(workspaceLocale, /'sidebar\.search\.collectionsPlaceholder':\s*'Search collections or requests\.\.\.'/);
    assert.match(workspaceLocale, /'sidebar\.search\.chainsPlaceholder':\s*'Search saved chains\.\.\.'/);
    assert.match(workspaceLocale, /'sidebar\.search\.historyPlaceholder':\s*'Filter history\.\.\.'/);

    // Verify clear button with X icon is present
    assert.match(
      content,
      /aria-label=\{t\('sidebar\.search\.clear'\)\}/,
      `${filePath} must include clear button for search input`
    );
    assert.match(workspaceLocale, /'sidebar\.search\.clear':\s*'Clear search'/);

    // Verify multi-token search splitting
    assert.match(
      utilsContent,
      /query\.toLowerCase\(\)\.split\(\/\\s\+\/\)\.filter\(Boolean\)/,
      'sidebarUtils.ts must tokenize search query'
    );

    // Verify request search inspects name, method, url, and example names
    assert.match(
      utilsContent,
      /fullText = `\$\{item\.name \|\| ''\} \$\{item\.request\?\.method \|\| ''\} \$\{item\.request\?\.url \|\| ''\}(?: \$\{exampleNames\})?`\.toLowerCase\(\)/,
      'sidebarUtils.ts must search name, method, url, and example names for requests'
    );

    // Verify collection item matching priority: matched items > col.items
    assert.match(
      content,
      /items: matchedItems\.length > 0 \? matchedItems : col\.items/,
      `${filePath} must prioritize matched items when requests match inside collection`
    );

    // C3: Export Collection & Duplicate resolve unpruned collections/items and hydrate partial collections
    assert.match(
      content,
      /const resolveUnprunedCollection = \(colId: string, fallback: Collection\): Collection =>/,
      `${filePath} must resolve unpruned collections from full store state`
    );
    assert.match(
      content,
      /let exportTarget = resolveUnprunedCollection\(col\.id, col\);[\s\S]*if \(exportTarget\.isPartial\)[\s\S]*loadCollectionDetails\(exportTarget\.id\)/,
      `${filePath} handleExportCollection must resolve unpruned collection and hydrate partial collections`
    );
  }
});

