import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

function loadTsModule(relPath, mocks = {}, moduleCache = new Map()) {
  const absPath = path.isAbsolute(relPath) ? relPath : path.resolve(ROOT, relPath);
  if (moduleCache.has(absPath)) return moduleCache.get(absPath);

  const source = fs.readFileSync(absPath, 'utf8').replaceAll('import.meta.env', '({})');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;

  const exports = {};
  const moduleObj = { exports };
  moduleCache.set(absPath, exports);

  const customRequire = (specifier) => {
    if (specifier in mocks) return mocks[specifier];
    if (specifier.startsWith('.')) {
      const candidate = path.resolve(path.dirname(absPath), `${specifier}.ts`);
      if (fs.existsSync(candidate)) {
        return loadTsModule(candidate, mocks, moduleCache);
      }
      const indexCandidate = path.resolve(path.dirname(absPath), specifier, 'index.ts');
      if (fs.existsSync(indexCandidate)) {
        return loadTsModule(indexCandidate, mocks, moduleCache);
      }
    }
    return require(specifier);
  };

  vm.runInNewContext(
    compiled,
    {
      exports,
      module: moduleObj,
      require: customRequire,
      console,
      crypto,
      Date,
      JSON,
      Math,
      RegExp,
      Set,
      Map,
      Array,
      Object,
      Error,
      Promise,
      TextEncoder,
      TextDecoder,
      URL,
      URLSearchParams,
      btoa: (str) => Buffer.from(str, 'utf8').toString('base64'),
      atob: (b64) => Buffer.from(b64, 'base64').toString('utf8'),
      structuredClone: globalThis.structuredClone,
    },
    { filename: absPath }
  );

  return moduleObj.exports;
}

const httpFile = loadTsModule('packages/common/src/lib/httpFile.ts');
const httpEnv = loadTsModule('packages/common/src/lib/httpEnv.ts');
const importBatch = loadTsModule('packages/common/src/lib/importBatch.ts');

test('httpFile detection helpers classify .http/.rest files & text accurately', () => {
  assert.equal(httpFile.isHttpCandidateFile({ name: 'users.http', type: '' }), true);
  assert.equal(httpFile.isHttpCandidateFile({ name: 'API.REST', type: 'text/plain' }), true);
  assert.equal(httpFile.isHttpCandidateFile({ name: 'collection.json', type: 'application/json' }), false);
  assert.equal(httpFile.isHttpCandidateFile({ name: 'notes.txt', type: 'text/plain' }), false);

  const singleReq = `GET https://httpbin.org/get?user=tester HTTP/1.1\nAccept: application/json`;
  assert.equal(httpFile.isStrictHttpFileText(singleReq), true);
  assert.equal(httpFile.isSingleHttpRequestSnippet(singleReq), true);

  const withVars = `@baseUrl = https://httpbin.org\nGET {{baseUrl}}/get`;
  assert.equal(httpFile.isStrictHttpFileText(withVars), true);
  assert.equal(httpFile.isSingleHttpRequestSnippet(withVars), false);

  const multiReq = `GET https://httpbin.org/get\n\n### Second\nPOST https://httpbin.org/post`;
  assert.equal(httpFile.isStrictHttpFileText(multiReq), true);
  assert.equal(httpFile.isSingleHttpRequestSnippet(multiReq), false);

  assert.equal(httpFile.isStrictHttpFileText('curl -X GET https://httpbin.org/get'), false);
  assert.equal(httpFile.isStrictHttpFileText('{"info": {"name": "col"}, "item": []}'), false);
  assert.equal(httpFile.isStrictHttpFileText('GET /not-a-full-http-file maybe prose'), false);
  assert.equal(httpFile.isStrictHttpFileText('GET https://httpbin.org/status/200'), true);
  assert.equal(httpFile.isStrictHttpFileText('Hello world, this is plain markdown prose.'), false);
});

test('parseHttpFile parses @var variables, folders, query/path params, bodies, scripts & warnings', () => {
  const sampleHttp = `
# Collection intro comment
@baseUrl = https://api.example.com
@token = demo-token-123
@token = demo-token-456

### Get User Details
# @name Get User Details
# @folder Users/Read
# Fetch user by path id
GET {{baseUrl}}/users/:userId?expand=profile HTTP/1.1
Authorization: Bearer {{token}}
Accept: application/json

< {%
  request.variables.set("ts", "1");
%}

> {%
  client.test("ok", function() { client.assert(response.status === 200); });
%}

### Create Post
# @folder Posts
POST {{baseUrl}}/posts
Content-Type: application/json

{
  "title": "Hello",
  "count": 2
}

### GraphQL Query
POST {{baseUrl}}/graphql
X-REQUEST-TYPE: GraphQL

query GetUsers($id: ID!) {
  user(id: $id) { id name }
}

{
  "id": "42"
}

### Upload File
POST {{baseUrl}}/upload
Content-Type: multipart/form-data; boundary=WebKitFormBoundary123

--WebKitFormBoundary123
Content-Disposition: form-data; name="meta"

{"kind":"avatar"}
--WebKitFormBoundary123
Content-Disposition: form-data; name="file"; filename="avatar.png"
Content-Type: image/png

< ./avatar.png
--WebKitFormBoundary123--

### External Body & External Response Handler
POST {{baseUrl}}/raw-file
Content-Type: application/json

< ./payload.json

> ./verify.js
`;

  const result = httpFile.parseHttpFile(sampleHttp, { filename: 'Demo Suite.http' });
  assert.equal(result.collection.name, 'Demo Suite');
  assert.equal(result.requestCount, 5);
  assert.equal(result.variableCount, 2);

  // @token duplicate uses last-write-wins semantics
  const tokenVar = result.collection.variables.find((v) => v.key === 'token');
  assert.equal(tokenVar?.initialValue, 'demo-token-456');
  assert.equal(tokenVar?.currentValue, 'demo-token-456');

  // External file references MUST produce warnings + reselection stubs, never touch disk
  assert.ok(result.warnings.some((w) => /multipart file field.*"file"/i.test(w)));
  assert.ok(result.warnings.some((w) => w.includes('payload.json')));
  assert.ok(result.warnings.some((w) => w.includes('verify.js')));

  // Folders nested cleanly: Users -> Read -> Get User Details
  const usersFolder = result.collection.items.find((i) => i.type === 'folder' && i.name === 'Users');
  assert.ok(usersFolder);
  const readFolder = usersFolder.items.find((i) => i.type === 'folder' && i.name === 'Read');
  assert.ok(readFolder);
  const getUser = readFolder.items[0].request;
  assert.equal(getUser.method, 'GET');
  assert.equal(getUser.url, '{{baseUrl}}/users/:userId?expand=profile');
  assert.deepEqual(
    JSON.parse(JSON.stringify(getUser.params.filter((p) => p.enabled && p.key).map((p) => [p.key, p.value]))),
    [['expand', 'profile']]
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(getUser.pathVariables.map((pv) => pv.key))),
    ['userId']
  );
  assert.match(getUser.preRequestScript || '', /request\.variables\.set/);
  assert.match(getUser.postResponseScript || '', /client\.test/);

  // Create Post JSON body
  const postsFolder = result.collection.items.find((i) => i.type === 'folder' && i.name === 'Posts');
  const createPost = postsFolder.items[0].request;
  assert.equal(createPost.method, 'POST');
  assert.equal(createPost.bodyType, 'json');
  assert.match(createPost.bodyContent, /"title": "Hello"/);

  // GraphQL request parsed cleanly
  const gqlItem = result.collection.items.find((i) => i.type === 'request' && i.request?.bodyType === 'graphql');
  assert.ok(gqlItem);
  assert.match(gqlItem.request.graphqlQuery || '', /query GetUsers/);
  assert.match(gqlItem.request.graphqlVariables || '', /"id": "42"/);

  // Multipart form-data file stub with needsReselection
  const uploadItem = result.collection.items.find((i) => i.type === 'request' && i.request?.url.endsWith('/upload'));
  assert.ok(uploadItem);
  assert.equal(uploadItem.request.bodyType, 'form-data');
  const filePart = uploadItem.request.bodyFormData.find((f) => f.type === 'file');
  assert.ok(filePart);
  assert.equal(filePart.fileName, 'avatar.png');
  assert.equal(filePart.needsReselection, true);

  // External binary/json body stub with needsReselection
  const rawFileItem = result.collection.items.find((i) => i.type === 'request' && i.request?.url.endsWith('/raw-file'));
  assert.ok(rawFileItem);
  assert.equal(rawFileItem.request.bodyBinaryFile?.needsReselection, true);
});

test('exportCollectionAsHttp never leaks currentValue secrets and supports round-trip import', () => {
  const secretCurrent = 'TOP_SECRET_LOCAL_TOKEN_DO_NOT_LEAK';
  const collection = {
    id: 'col-sec',
    name: 'Auth API',
    variables: [
      {
        id: 'v1',
        key: 'baseUrl',
        initialValue: 'https://api.example.com',
        currentValue: 'https://local.override.example.com',
        value: 'https://api.example.com',
        enabled: true,
      },
      {
        id: 'v2',
        key: 'apiSecret',
        initialValue: '',
        currentValue: secretCurrent,
        value: '',
        enabled: true,
      },
    ],
    items: [
      {
        id: 'f1',
        name: 'Auth',
        type: 'folder',
        items: [
          {
            id: 'r1',
            name: 'Login',
            type: 'request',
            request: {
              id: 'r1',
              name: 'Login',
              description: 'Authenticate demo account',
              method: 'POST',
              url: '{{baseUrl}}/login',
              params: [],
              headers: [{ id: 'h1', key: 'X-App', value: 'airrest', enabled: true }],
              auth: { type: 'bearer', bearerToken: '{{token}}' },
              bodyType: 'json',
              bodyContent: '{"email":"tester@example.com"}',
            },
          },
        ],
      },
    ],
    createdAt: 1,
    updatedAt: 1,
  };

  const exported = httpFile.exportCollectionAsHttp(collection, {
    includeVariables: true,
    includeFolders: true,
    includeDescriptions: true,
  });

  // Strict security invariant: NEVER leak currentValue
  assert.equal(exported.includes(secretCurrent), false);
  assert.equal(exported.includes('local.override.example.com'), false);
  assert.match(exported, /@baseUrl = https:\/\/api\.example\.com/);
  assert.match(exported, /# @folder Auth/);
  assert.match(exported, /# Authenticate demo account/);
  assert.match(exported, /POST \{\{baseUrl\}\}\/login/);
  assert.match(exported, /Authorization: Bearer \{\{token\}\}/);
  assert.match(exported, /X-App: airrest/);
  assert.match(exported, /Content-Type: application\/json/);

  // Round-trip re-import
  const reparsed = httpFile.parseHttpFile(exported, { filename: 'Auth API.http' });
  assert.equal(reparsed.requestCount, 1);
  const authFolder = reparsed.collection.items.find((i) => i.type === 'folder' && i.name === 'Auth');
  assert.ok(authFolder);
  const loginReq = authFolder.items[0].request;
  assert.equal(loginReq.method, 'POST');
  assert.equal(loginReq.url, '{{baseUrl}}/login');
  assert.equal(loginReq.bodyType, 'json');
  assert.match(loginReq.bodyContent, /tester@example\.com/);
});

test('httpEnv handles public vs private http-client.env.json security boundaries', () => {
  const publicJson = JSON.stringify({
    $shared: { appName: 'AirREST' },
    dev: {
      baseUrl: 'https://dev.example.com',
      retries: 3,
      enabled: true,
    },
    prod: {
      baseUrl: 'https://prod.example.com',
    },
  });

  assert.equal(httpEnv.isHttpClientEnvJson(publicJson, 'http-client.env.json'), true);
  assert.equal(httpEnv.isPrivateHttpEnvFilename('http-client.private.env.json'), true);
  assert.equal(httpEnv.isPrivateHttpEnvFilename('custom.PRIVATE.env.json'), true);
  assert.equal(httpEnv.isPrivateHttpEnvFilename('http-client.env.json'), false);

  const publicEnvs = httpEnv.importHttpClientEnvironments(publicJson, { filename: 'http-client.env.json' });
  assert.equal(publicEnvs.length, 2);
  assert.equal(publicEnvs.some((e) => e.name === '$shared'), false);
  const devEnv = publicEnvs.find((e) => e.name === 'dev');
  assert.ok(devEnv);
  const devBase = devEnv.variables.find((v) => v.key === 'baseUrl');
  assert.equal(devBase?.initialValue, 'https://dev.example.com');
  assert.equal(devBase?.currentValue, 'https://dev.example.com');
  const sharedVar = devEnv.variables.find((v) => v.key === 'appName');
  assert.equal(sharedVar?.initialValue, 'AirREST');

  // Private file: initialValue MUST stay '', secret goes strictly into currentValue!
  const privateJson = JSON.stringify({
    prod: {
      apiKey: 'PRIVATE_PROD_KEY_XYZ',
    },
  });
  const privateEnvs = httpEnv.importHttpClientEnvironments(privateJson, {
    filename: 'http-client.private.env.json',
  });
  assert.equal(privateEnvs.length, 1);
  const privKeyVar = privateEnvs[0].variables.find((v) => v.key === 'apiKey');
  assert.equal(privKeyVar?.initialValue, '');
  assert.equal(privKeyVar?.value, '');
  assert.equal(privKeyVar?.currentValue, 'PRIVATE_PROD_KEY_XYZ');

  // Exporting http-client.env.json MUST NEVER leak currentValue
  const exportedEnvStr = httpEnv.exportHttpClientEnvironments([
    {
      id: 'e1',
      name: 'prod',
      variables: [
        {
          id: '1',
          key: 'baseUrl',
          initialValue: 'https://prod.example.com',
          currentValue: 'https://secret-internal-prod.invalid',
          value: 'https://prod.example.com',
          enabled: true,
        },
        {
          id: '2',
          key: 'apiSecret',
          initialValue: '',
          currentValue: 'SUPER_SECRET_NEVER_EXPORT',
          value: '',
          enabled: true,
        },
      ],
      createdAt: 1,
      updatedAt: 1,
    },
  ]);

  assert.equal(exportedEnvStr.includes('SUPER_SECRET_NEVER_EXPORT'), false);
  assert.equal(exportedEnvStr.includes('secret-internal-prod.invalid'), false);
  const parsedOut = JSON.parse(exportedEnvStr);
  assert.equal(parsedOut.prod.baseUrl, 'https://prod.example.com');
  assert.equal(parsedOut.prod.apiSecret, '');
});

test('importBatch multi-file parsing handles .http/.rest & http-client.env.json', () => {
  const items = importBatch.parseImportBatchFiles(
    [
      {
        filename: 'smoke.rest',
        content: 'GET https://httpbin.org/get\n\n### Post\nPOST https://httpbin.org/post\nContent-Type: application/json\n\n{"ok":true}',
      },
      {
        filename: 'http-client.env.json',
        content: JSON.stringify({ dev: { host: 'localhost' }, staging: { host: 'staging.example.com' } }),
      },
    ],
    {
      existingCollections: [],
      existingEnvironments: [{ id: 'e1', name: 'STAGING', variables: [], createdAt: 1, updatedAt: 1 }],
      canWriteCollection: true,
      canWriteEnvironment: true,
    }
  );

  // 1 collection (.rest) + 2 expanded environments from http-client.env.json
  assert.equal(items.length, 3);
  assert.equal(items[0].type, 'collection');
  assert.equal(items[0].sourceFormat, 'http');
  assert.equal(items[1].type, 'environment');
  assert.equal(items[1].sourceFormat, 'http-env');
  assert.equal(items[1].name, 'dev');
  assert.equal(items[1].hasConflict, false);
  assert.equal(items[2].type, 'environment');
  assert.equal(items[2].sourceFormat, 'http-env');
  assert.equal(items[2].name, 'staging');
  assert.equal(items[2].hasConflict, true);
});

test('UI & adapter integration contracts for .http/.rest import & ExportModal', () => {
  const exportModalSrc = fs.readFileSync(path.join(ROOT, 'packages/common/src/components/ExportModal.tsx'), 'utf8');
  const indexSrc = fs.readFileSync(path.join(ROOT, 'packages/common/src/index.ts'), 'utf8');
  const importModalSrc = [
    fs.readFileSync(path.join(ROOT, 'packages/common/src/components/ImportModal.tsx'), 'utf8'),
    fs.readFileSync(path.join(ROOT, 'packages/common/src/components/import/BatchImportChecklistStep.tsx'), 'utf8'),
  ].join('\n');
  const appSrc = fs.readFileSync(path.join(ROOT, 'packages/common/src/App.tsx'), 'utf8');
  const envModalSrc = fs.readFileSync(path.join(ROOT, 'packages/common/src/components/EnvironmentModal.tsx'), 'utf8');
  const sidebarSrc = [
    fs.readFileSync(path.join(ROOT, 'packages/common/src/components/Sidebar.tsx'), 'utf8'),
    fs.readFileSync(path.join(ROOT, 'packages/common/src/components/sidebar/SidebarModals.tsx'), 'utf8'),
  ].join('\n');
  const folderItemSrc = fs.readFileSync(path.join(ROOT, 'packages/common/src/components/sidebar/FolderItem.tsx'), 'utf8');
  const reqEditorSrc = fs.readFileSync(path.join(ROOT, 'packages/common/src/components/RequestEditor.tsx'), 'utf8');
  const tauriAdapterSrc = fs.readFileSync(path.join(ROOT, 'apps/native/src/adapters/tauriAdapter.ts'), 'utf8');
  const chromeAdapterSrc = fs.readFileSync(path.join(ROOT, 'apps/extension/src/adapters/chromeAdapter.ts'), 'utf8');

  assert.match(indexSrc, /export \* from '\.\/lib\/httpFile'/);
  assert.match(indexSrc, /export \* from '\.\/lib\/httpEnv'/);
  assert.match(indexSrc, /export \* from '\.\/components\/ExportModal'/);

  assert.match(exportModalSrc, /exportCollectionAsHttp/);
  assert.match(exportModalSrc, /exportFolderAsHttp/);
  assert.match(exportModalSrc, /exportRequestAsHttp/);
  assert.match(exportModalSrc, /exportHttpClientEnvironments/);

  assert.match(appSrc, /isSingleHttpRequestSnippet/);
  assert.match(appSrc, /isStrictHttpFileText/);
  assert.match(appSrc, /isHttpClientEnvJson/);
  assert.match(appSrc, /Opened \.http as New Request/);

  assert.match(importModalSrc, /\.json,\.http,\.rest/);
  assert.match(importModalSrc, /sourceFormat === 'http'/);
  assert.match(importModalSrc, /sourceFormat === 'http-env'/);

  assert.match(envModalSrc, /importHttpClientEnvironments/);
  assert.match(envModalSrc, /<ExportModal/);

  const workspaceLocaleSrc = fs.readFileSync(
    path.join(ROOT, 'packages/common/src/i18n/locales/en/workspace.ts'),
    'utf8',
  );
  assert.match(folderItemSrc, /t\('sidebar\.menu\.exportFolder'\)/);
  assert.match(folderItemSrc, /t\('sidebar\.menu\.exportRequest'\)/);
  assert.match(workspaceLocaleSrc, /'sidebar\.menu\.exportFolder':\s*'Export Folder'/);
  assert.match(workspaceLocaleSrc, /'sidebar\.menu\.exportRequest':\s*'Export Request'/);
  assert.match(sidebarSrc, /<ExportModal/);

  assert.match(reqEditorSrc, /handleCopyHttp/);
  assert.match(reqEditorSrc, /exportRequestAsHttp/);

  assert.match(tauriAdapterSrc, /'\.http': 'text\/plain'/);
  assert.match(tauriAdapterSrc, /'\.rest': 'text\/plain'/);
  assert.match(chromeAdapterSrc, /allowedExtensions/);
});
