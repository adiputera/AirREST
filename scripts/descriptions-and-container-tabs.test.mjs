import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function loadTsModule(relPath, moduleCache = new Map()) {
  const fullPath = relPath.startsWith('file://')
    ? new URL(relPath)
    : new URL(relPath, import.meta.url);
  const key = fullPath.pathname;
  if (moduleCache.has(key)) return moduleCache.get(key);

  const source = fs.readFileSync(fullPath, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;

  const exports = {};
  const moduleObj = { exports };
  moduleCache.set(key, exports);

  const dir = path.dirname(fullPath.pathname);
  const customRequire = (specifier) => {
    const resolvedTs = path.resolve(dir, `${specifier}.ts`);
    if (fs.existsSync(resolvedTs)) {
      return loadTsModule(`file://${resolvedTs}`, moduleCache);
    }
    const resolvedIndex = path.resolve(dir, specifier, 'index.ts');
    if (fs.existsSync(resolvedIndex)) {
      return loadTsModule(`file://${resolvedIndex}`, moduleCache);
    }
    throw new Error(`Unexpected require from ${key}: ${specifier}`);
  };

  vm.runInNewContext(compiled, {
    exports,
    module: moduleObj,
    require: customRequire,
    URL,
    URLSearchParams,
    TextEncoder,
    crypto: globalThis.crypto,
    console,
  });

  moduleCache.set(key, moduleObj.exports);
  return moduleObj.exports;
}

const sectionState = loadTsModule('../packages/common/src/components/requestEditorSectionState.ts');
const requestDiff = loadTsModule('../packages/common/src/lib/requestDiff.ts');
const postman = loadTsModule('../packages/common/src/lib/postman.ts');
const duplicate = loadTsModule('../packages/common/src/lib/duplicate.ts');
const cloudSyncTransformer = loadTsModule('../packages/common/src/lib/cloudSyncTransformer.ts');
const examples = loadTsModule('../packages/common/src/lib/examples.ts');
const tabBarClosePlan = loadTsModule('../packages/common/src/components/tabBarClosePlan.ts');
const overviewMetadata = loadTsModule('../packages/common/src/components/overviewMetadata.ts');

test('Request Editor places description leftmost while keeping params as the default active section', () => {
  assert.equal(sectionState.REQUEST_EDITOR_SECTIONS[0], 'description');
  assert.equal(sectionState.REQUEST_EDITOR_SECTIONS[1], 'params');
  assert.equal(sectionState.DEFAULT_REQUEST_EDITOR_SECTION, 'params');
  assert.equal(sectionState.getRequestEditorSection({}, 'req-fresh'), 'params');

  const afterSelect = sectionState.setRequestEditorSection({}, 'req-fresh', 'description');
  assert.equal(sectionState.getRequestEditorSection(afterSelect, 'req-fresh'), 'description');
  assert.equal(sectionState.getRequestEditorSection(afterSelect, 'req-other'), 'params');
});

test('requestDiff tracks description changes, marks described blank tabs dirty, and resolves breadcrumbs', () => {
  const savedReq = {
    id: 'req-1',
    name: 'Get User',
    description: 'Initial docs',
    method: 'GET',
    url: 'https://example.com/users',
    params: [],
    headers: [],
    auth: { type: 'none' },
    bodyType: 'none',
    bodyContent: '',
    createdAt: 1,
    updatedAt: 1,
  };

  const collections = [
    {
      id: 'col-1',
      name: 'Users API',
      description: 'Collection docs',
      createdAt: 1,
      updatedAt: 1,
      items: [
        {
          id: 'fld-1',
          name: 'Auth',
          description: 'Folder docs',
          type: 'folder',
          items: [
            {
              id: 'fld-2',
              name: 'Tokens',
              description: 'Subfolder docs',
              type: 'folder',
              items: [
                {
                  id: 'req-1',
                  name: 'Get User',
                  description: 'Initial docs',
                  type: 'request',
                  request: savedReq,
                },
              ],
            },
          ],
        },
      ],
    },
  ];

  assert.equal(requestDiff.isRequestModified({ ...savedReq }, collections), false);
  assert.equal(requestDiff.isRequestModified({ ...savedReq, description: 'Updated docs' }, collections), true);

  assert.equal(
    requestDiff.isBlankRequest({
      ...savedReq,
      id: 'unsaved',
      name: 'New Request',
      url: '',
      description: '',
    }),
    true,
  );
  assert.equal(
    requestDiff.isBlankRequest({
      ...savedReq,
      id: 'unsaved',
      name: 'New Request',
      url: '',
      description: '# Notes',
    }),
    false,
  );

  const reqBreadcrumb = requestDiff.findItemBreadcrumbPath(collections, 'req-1');
  assert.deepEqual(
    Array.from(reqBreadcrumb, (s) => `${s.kind}:${s.id}:${s.name}`),
    ['collection:col-1:Users API', 'folder:fld-1:Auth', 'folder:fld-2:Tokens'],
  );

  const folderBreadcrumb = requestDiff.findItemBreadcrumbPath(collections, 'fld-2', { includeSelf: false });
  assert.deepEqual(
    Array.from(folderBreadcrumb, (s) => `${s.kind}:${s.id}`),
    ['collection:col-1', 'folder:fld-1'],
  );
});

test('Postman v2.1 import and export round-trip descriptions at collection, folder, and request levels', () => {
  const rawPostman = JSON.stringify({
    info: {
      _postman_id: 'col-pm-1',
      name: 'Docs API',
      description: { content: '# Collection Docs\nTop-level overview.', type: 'text/markdown' },
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    item: [
      {
        name: 'Orders Folder',
        description: { content: '## Orders Folder Docs', type: 'text/markdown' },
        item: [
          {
            name: 'Create Order',
            request: {
              method: 'POST',
              url: 'https://example.com/orders',
              description: { content: 'Creates an order.', type: 'text/markdown' },
            },
          },
          {
            name: 'Legacy Fallback Desc',
            description: 'Fallback item-level description',
            request: {
              method: 'GET',
              url: 'https://example.com/orders/1',
            },
          },
        ],
      },
    ],
  });

  const imported = postman.importPostmanCollection(rawPostman);
  assert.equal(imported.description, '# Collection Docs\nTop-level overview.');
  assert.equal(imported.items[0].type, 'folder');
  assert.equal(imported.items[0].description, '## Orders Folder Docs');
  assert.equal(imported.items[0].items[0].request.description, 'Creates an order.');
  assert.equal(imported.items[0].items[0].description, 'Creates an order.');
  assert.equal(imported.items[0].items[1].request.description, 'Fallback item-level description');

  const exportedJson = postman.exportPostmanCollection(imported);
  const exported = JSON.parse(exportedJson);
  assert.equal(exported.info.description, '# Collection Docs\nTop-level overview.');
  assert.equal(exported.item[0].description, '## Orders Folder Docs');
  assert.equal(exported.item[0].item[0].request.description, 'Creates an order.');
  assert.equal(exported.item[0].item[1].request.description, 'Fallback item-level description');
});

test('duplicate and cloudSyncTransformer preserve descriptions on folders and requests', () => {
  const backendCollection = {
    id: 'col-cloud-1',
    name: 'Cloud API',
    description: 'Cloud collection docs',
    version: 3,
    min_role: 'reader',
    items: [
      {
        id: 'fld-cloud-1',
        parent_id: null,
        type: 'folder',
        name: 'V1',
        description: 'Version 1 endpoints',
        sort_order: 0,
      },
      {
        id: 'req-cloud-1',
        parent_id: 'fld-cloud-1',
        type: 'request',
        name: 'Health',
        description: 'Returns service health.',
        sort_order: 0,
        method: 'GET',
        url: 'https://example.com/health',
      },
    ],
  };

  const transformed = cloudSyncTransformer.buildCollectionFromDetails(backendCollection);
  assert.equal(transformed.description, 'Cloud collection docs');
  assert.equal(transformed.items[0].description, 'Version 1 endpoints');
  assert.equal(transformed.items[0].items[0].description, 'Returns service health.');
  assert.equal(transformed.items[0].items[0].request.description, 'Returns service health.');

  const cloned = duplicate.duplicateCollectionTree(transformed, { sameContainer: true });
  assert.equal(cloned.description, 'Cloud collection docs');
  assert.equal(cloned.items[0].description, 'Version 1 endpoints');
  assert.equal(cloned.items[0].items[0].description, 'Returns service health.');
  assert.equal(cloned.items[0].items[0].request.description, 'Returns service health.');

  const cloudPayload = duplicate.formatImportDuplicateCollectionPayload(cloned);
  assert.equal(cloudPayload.description, 'Cloud collection docs');
  assert.equal(cloudPayload.items[0].description, 'Version 1 endpoints');
  assert.equal(cloudPayload.items[0].items[0].description, 'Returns service health.');
});

test('container visual tab ordering and mixed dirty close plan behave accurately', () => {
  const colTabId = examples.makeCollectionTabId('col-1');
  const fldTabId = examples.makeFolderTabId('col-1', 'fld-1');
  assert.equal(examples.isContainerTabId(colTabId), true);
  assert.equal(examples.isContainerTabId(fldTabId), true);
  assert.equal(examples.isContainerTabId('req-1'), false);

  const visual = examples.buildOrderedVisualTabs(
    [{ id: 'req-1' }],
    [],
    [colTabId, 'req-1', fldTabId],
    [],
    [
      { id: colTabId, kind: 'collection', collectionId: 'col-1' },
      { id: fldTabId, kind: 'folder', collectionId: 'col-1', folderId: 'fld-1' },
    ],
  );
  assert.deepEqual(
    Array.from(visual, (v) => `${v.kind}:${v.id}`),
    [`container:${colTabId}`, 'request:req-1', `container:${fldTabId}`],
  );

  const plan = tabBarClosePlan.buildTabClosePlan(
    visual,
    { type: 'all' },
    (entry) => entry.id === 'req-1' || entry.id === fldTabId,
  );
  assert.deepEqual(Array.from(plan.cleanTabIds), [colTabId]);
  assert.deepEqual(
    Array.from(plan.dirtyTabs, (t) => t.id),
    ['req-1', fldTabId],
  );
});

test('UI contract: RequestEditor description leftmost, Sidebar chevron isolated, ContainerTabView inner tabs', () => {
  const requestEditorSrc = fs.readFileSync(
    new URL('../packages/common/src/components/RequestEditor.tsx', import.meta.url),
    'utf8',
  );
  const descIdx = requestEditorSrc.indexOf("handleTabClick('description')");
  const paramsIdx = requestEditorSrc.indexOf("handleTabClick('params')");
  assert.ok(descIdx > 0 && paramsIdx > descIdx, 'Description tab must be rendered before Params in RequestEditor');

  const sidebarSrc = [
    fs.readFileSync(new URL('../packages/common/src/components/Sidebar.tsx', import.meta.url), 'utf8'),
    fs.readFileSync(new URL('../packages/common/src/components/sidebar/CollectionTreeCard.tsx', import.meta.url), 'utf8'),
  ].join('\n');
  const folderItemSrc = fs.readFileSync(
    new URL('../packages/common/src/components/sidebar/FolderItem.tsx', import.meta.url),
    'utf8',
  );
  assert.match(sidebarSrc, /onOpenCollectionTab\(col\.id\)/);
  assert.match(folderItemSrc, /onOpenFolderTab\?\.\(collectionId, item\.id\)/);
  assert.match(sidebarSrc, /onToggleCollectionCollapse\(col\)/);

  const containerSrc = fs.readFileSync(
    new URL('../packages/common/src/components/ContainerTabView.tsx', import.meta.url),
    'utf8',
  );
  assert.match(containerSrc, /setContainerActiveSection\(containerTab\.id, 'description'\)/);
  assert.match(containerSrc, /setContainerActiveSection\(containerTab\.id, 'requests'\)/);
  const collectionsLocale = fs.readFileSync(
    new URL('../packages/common/src/i18n/locales/en/collections.ts', import.meta.url),
    'utf8',
  );
  const requestLocale = fs.readFileSync(
    new URL('../packages/common/src/i18n/locales/en/request.ts', import.meta.url),
    'utf8',
  );
  assert.match(containerSrc, /\|\| 'description'/);
  assert.match(containerSrc, /<span>\{t\('collections\.container\.tabOverview'\)\}<\/span>/);
  assert.match(collectionsLocale, /'collections\.container\.tabOverview':\s*'Overview'/);
  assert.match(containerSrc, /<OverviewMetadataCard/);
  assert.match(requestEditorSrc, /<span>\{t\('request\.editor\.tabs\.overview'\)\}<\/span>/);
  assert.match(requestLocale, /'request\.editor\.tabs\.overview':\s*'Overview'/);
  assert.match(requestEditorSrc, /<OverviewMetadataCard/);
});

test('Overview metadata resolves active, inactive, legacy NULL, offline, and cloudSyncTransformer folder/request audit fields', () => {
  // 1. Active & inactive actor formatting
  const active = overviewMetadata.resolveOverviewMetadata({
    entityType: 'request',
    isOffline: false,
    scopeType: 'project',
    createdAt: 1700000000000,
    updatedAt: 1700005000000,
    version: 4,
    minRole: 'maintainer',
    actorMeta: {
      createdBy: 'u-1',
      createdByName: 'Alice',
      createdByEmail: 'alice@example.com',
      createdByInactive: false,
      lastModifiedBy: 'u-2',
      lastModifiedByName: 'Bob',
      lastModifiedByEmail: 'bob@example.com',
      lastModifiedByInactive: true,
    },
  });
  assert.equal(active.createdByLabel, 'Alice [alice@example.com]');
  assert.equal(active.createdByInactive, false);
  assert.equal(active.lastModifiedByLabel, 'Bob [bob@example.com] (inactive)');
  assert.equal(active.lastModifiedByInactive, true);
  assert.equal(active.versionLabel, 'v4');
  assert.equal(active.minRoleLabel, 'Maintainer+ (inherited)');
  assert.equal(active.scopeLabel, 'Team Project');
  assert.equal(active.createdAt?.iso, new Date(1700000000000).toISOString());
  const sampleTs = new Date(2026, 11, 1, 14, 0, 21).getTime();
  assert.equal(overviewMetadata.formatOverviewTimestamp(sampleTs)?.display, '1 Dec 2026 14:00:21');
  const octTs = new Date(2026, 9, 21, 9, 5, 3).getTime();
  assert.equal(overviewMetadata.formatOverviewTimestamp(octTs)?.display, '21 Oct 2026 09:05:03');

  const envMeta = overviewMetadata.resolveOverviewMetadata({
    entityType: 'environment',
    isOffline: false,
    scopeType: 'project',
    createdAt: sampleTs,
    updatedAt: octTs,
    version: 2,
    minRole: 'contributor',
    actorMeta: {
      createdBy: 'u-1',
      createdByName: 'Alice',
      createdByEmail: 'alice@example.com',
    },
  });
  assert.equal(envMeta.createdAt?.display, '1 Dec 2026 14:00:21');
  assert.equal(envMeta.updatedAt?.display, '21 Oct 2026 09:05:03');
  assert.equal(envMeta.minRoleLabel, 'Contributor+');

  const envModalSrc = fs.readFileSync(new URL('../packages/common/src/components/EnvironmentModal.tsx', import.meta.url), 'utf8');
  assert.match(envModalSrc, /<OverviewMetadataCard[\s\S]*compact[\s\S]*datesOnly[\s\S]*entityType="environment"/);

  // 2. Legacy NULL createdBy omits actor label while preserving timestamp
  const legacy = overviewMetadata.resolveOverviewMetadata({
    entityType: 'folder',
    isOffline: false,
    scopeType: 'workspace',
    createdAt: 1700000000000,
    updatedAt: 1700005000000,
    version: 2,
    actorMeta: {
      createdBy: null,
      lastModifiedBy: 'u-missing',
    },
  });
  assert.equal(legacy.createdByLabel, null);
  assert.equal(legacy.lastModifiedByLabel, '[deleted user]');
  assert.equal(legacy.minRoleLabel, null);
  assert.equal(legacy.scopeLabel, 'Personal Workspace');

  // 3. Offline mode hides actor, version, and minRole
  const offline = overviewMetadata.resolveOverviewMetadata({
    entityType: 'collection',
    isOffline: true,
    scopeType: 'offline',
    createdAt: 1700000000000,
    updatedAt: 1700005000000,
    version: 3,
    minRole: 'admin',
    actorMeta: {
      createdBy: 'u-1',
      createdByName: 'Alice',
    },
  });
  assert.equal(offline.createdByLabel, null);
  assert.equal(offline.versionLabel, null);
  assert.equal(offline.minRoleLabel, null);
  assert.equal(offline.scopeLabel, 'Local Offline');

  // 4. cloudSyncTransformer maps folder & request timestamps, versions, and audit actors
  const built = cloudSyncTransformer.buildCollectionFromDetails({
    id: 'col-1',
    name: 'Cloud API',
    version: 3,
    min_role: 'contributor',
    created_at: '2026-11-01T10:00:00Z',
    updated_at: '2026-11-02T10:00:00Z',
    created_by: 'u-1',
    created_by_name: 'Alice',
    created_by_email: 'alice@example.com',
    last_modified_by: 'u-2',
    last_modified_by_name: 'Bob',
    last_modified_by_email: 'bob@example.com',
    last_modified_by_inactive: true,
    items: [
      {
        id: 'fld-1',
        parent_id: null,
        type: 'folder',
        name: 'Auth',
        sort_order: 0,
        version: 2,
        created_at: '2026-11-01T10:05:00Z',
        updated_at: '2026-11-02T09:00:00Z',
        created_by: null,
        last_modified_by: 'u-1',
        last_modified_by_name: 'Alice',
        last_modified_by_email: 'alice@example.com',
      },
      {
        id: 'req-1',
        parent_id: 'fld-1',
        type: 'request',
        name: 'Login',
        sort_order: 0,
        method: 'POST',
        url: 'https://example.com/login',
        version: 5,
        created_at: '2026-11-01T10:10:00Z',
        updated_at: '2026-11-02T10:00:00Z',
        created_by: 'u-2',
        created_by_name: 'Bob',
        created_by_email: 'bob@example.com',
        created_by_inactive: true,
        last_modified_by: 'u-1',
        last_modified_by_name: 'Alice',
        last_modified_by_email: 'alice@example.com',
      },
    ],
  });
  assert.equal(built.createdByName, 'Alice');
  assert.equal(built.lastModifiedByInactive, true);
  assert.equal(built.items[0].version, 2);
  assert.equal(built.items[0].createdAt, Date.parse('2026-11-01T10:05:00Z'));
  assert.equal(built.items[0].createdBy, null);
  assert.equal(built.items[0].lastModifiedByName, 'Alice');
  assert.equal(built.items[0].items[0].createdByInactive, true);
  assert.equal(built.items[0].items[0].request.createdByName, 'Bob');
});
