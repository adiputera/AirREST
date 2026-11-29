import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('Sidebar component has updated search placeholder and clear button', () => {
  for (const filePath of [
    'packages/common/src/components/Sidebar.tsx',
  ]) {
    const content = fs.readFileSync(new URL(`../${filePath}`, import.meta.url), 'utf8');

    // Verify placeholder supports collections/requests, saved chains, and history
    assert.match(
      content,
      /sidebarTab === 'collections'\s*\?\s*'Search collections or requests\.\.\.'\s*:\s*sidebarTab === 'chains'\s*\?\s*'Search saved chains\.\.\.'\s*:\s*'Filter history\.\.\.'/,
      `${filePath} must have updated placeholder for collections, chains, and history`
    );

    // Verify clear button with X icon is present
    assert.match(
      content,
      /aria-label="Clear search"/,
      `${filePath} must include clear button for search input`
    );

    // Verify multi-token search splitting
    assert.match(
      content,
      /query\.toLowerCase\(\)\.split\(\/\\s\+\/\)\.filter\(Boolean\)/,
      `${filePath} must tokenize search query`
    );

    // Verify request search inspects name, method, url, and example names
    assert.match(
      content,
      /fullText = `\$\{item\.name \|\| ''\} \$\{item\.request\?\.method \|\| ''\} \$\{item\.request\?\.url \|\| ''\}(?: \$\{exampleNames\})?`\.toLowerCase\(\)/,
      `${filePath} must search name, method, url, and example names for requests`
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

