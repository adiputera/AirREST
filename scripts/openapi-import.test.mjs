/**
 * Comprehensive unit and integration test suite for Swagger 2.0 and OpenAPI 3.0/3.1
 * (JSON & YAML) import support and the modular import format handler registry.
 *
 * @author Yusuf F. Adiputera
 */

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
    fileName: absPath,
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
      const base = path.resolve(path.dirname(absPath), specifier);
      const candidates = [
        base,
        `${base}.ts`,
        path.join(base, 'index.ts'),
      ];
      const match = candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile());
      if (match) {
        return loadTsModule(match, mocks, moduleCache);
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

  moduleCache.set(absPath, moduleObj.exports);
  return moduleObj.exports;
}

const openapi = loadTsModule('packages/common/src/lib/openapi/index.ts');
const importHandlers = loadTsModule('packages/common/src/lib/importHandlers/index.ts');
const importBatch = loadTsModule('packages/common/src/lib/importBatch.ts');

test('OpenAPI detection distinguishes Swagger 2.0, OAS 3.0, OAS 3.1 (JSON & YAML) without false positives', () => {
  const swagger2Json = JSON.stringify({
    swagger: '2.0',
    info: { title: 'Legacy API', version: '1.0' },
    host: 'api.example.com',
    basePath: '/v1',
    schemes: ['https'],
    paths: {},
  });
  const oas30Yaml = [
    'openapi: 3.0.3',
    'info:',
    '  title: Sample YAML API',
    '  version: "1.0.0"',
    'paths:',
    '  /ping:',
    '    get:',
    '      summary: Ping',
    '      responses:',
    '        "200":',
    '          description: OK',
  ].join('\n');
  const oas31Json = JSON.stringify({
    openapi: '3.1.0',
    info: { title: 'Modern API', version: '2.0' },
    webhooks: {},
  });
  const postmanJson = JSON.stringify({
    info: {
      name: 'Postman Col',
      _postman_id: 'pm-1',
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    item: [],
  });
  const genericYaml = 'name: app-config\nport: 8080\n';

  assert.equal(openapi.detectOpenApiSpec(swagger2Json, 'swagger.json').version, 'swagger-2.0');
  assert.equal(openapi.detectOpenApiSpec(oas30Yaml, 'openapi.yaml').version, 'openapi-3.0');
  assert.equal(openapi.detectOpenApiSpec(oas31Json, 'oas31.json').version, 'openapi-3.1');
  assert.equal(openapi.detectOpenApiSpec(postmanJson, 'col.json').isOpenApi, false);
  assert.equal(openapi.detectOpenApiSpec(genericYaml, 'config.yml').isOpenApi, false);
  assert.equal(openapi.isStrictOpenApiSpecText(oas30Yaml), true);
  assert.equal(openapi.isStrictOpenApiSpecText(swagger2Json), true);
  assert.equal(openapi.isStrictOpenApiSpecText(postmanJson), false);
  assert.equal(openapi.isStrictOpenApiSpecText('{"foo":"bar"}'), false);
  assert.equal(openapi.isYamlCandidateFile({ name: 'spec.YAML' }), true);
  assert.equal(openapi.isYamlCandidateFile({ name: 'spec.yml' }), true);
  assert.equal(openapi.isYamlCandidateFile({ name: 'spec.json' }), false);
});

test('Swagger 2.0 import handles baseUrl, body/formData, auth, tags, params, and explicit-only examples', () => {
  const swaggerDoc = {
    swagger: '2.0',
    info: { title: 'Pet API', version: '1.0.0', description: 'Legacy service docs' },
    host: 'pets.example.com',
    basePath: '/api/v2',
    schemes: ['http', 'https'],
    consumes: ['application/json'],
    produces: ['application/json'],
    securityDefinitions: {
      apiKeyAuth: { type: 'apiKey', name: 'X-API-Key', in: 'header' },
    },
    security: [{ apiKeyAuth: [] }],
    tags: [{ name: 'Pets', description: 'Pet operations' }],
    paths: {
      '/pets/{pet-id}': {
        parameters: [
          { name: 'pet-id', in: 'path', required: true, type: 'string', default: 'pet_1' },
        ],
        get: {
          tags: ['Pets'],
          summary: 'Get pet',
          deprecated: true,
          parameters: [
            { name: 'expand', in: 'query', required: false, type: 'boolean', default: true },
            { name: 'X-Trace', in: 'header', required: true, type: 'string' },
          ],
          responses: {
            '200': {
              description: 'OK',
              examples: { 'application/json': { id: 'pet_1', name: 'Milo' } },
            },
            '404': {
              description: 'Not found schema only',
              schema: { type: 'object', properties: { message: { type: 'string' } } },
            },
          },
        },
        post: {
          tags: ['Pets'],
          operationId: 'uploadPetPhoto',
          consumes: ['multipart/form-data'],
          security: [],
          parameters: [
            { name: 'label', in: 'formData', required: true, type: 'string', default: 'front' },
            { name: 'file', in: 'formData', required: false, type: 'file' },
          ],
          responses: { '200': { description: 'Uploaded' } },
        },
      },
    },
  };

  let counter = 0;
  const result = openapi.importOpenApiSpec(JSON.stringify(swaggerDoc), {
    filename: 'pet.json',
    idGenerator: () => `id-${++counter}`,
    now: () => 1700000000000,
  });

  assert.equal(result.specVersion, 'swagger-2.0');
  assert.equal(result.requestCount, 2);
  assert.equal(result.environments.length, 0);
  assert.equal(result.collection.name, 'Pet API');
  assert.equal(result.collection.variables[0].key, 'baseUrl');
  assert.equal(result.collection.variables[0].value, 'https://pets.example.com/api/v2');
  assert.equal(result.collection.auth.type, 'apikey');
  assert.equal(result.collection.auth.apiKeyKey, 'X-API-Key');

  const petsFolder = result.collection.items[0];
  assert.equal(petsFolder.type, 'folder');
  assert.equal(petsFolder.name, 'Pets');
  assert.equal(petsFolder.description, 'Pet operations');

  const getPet = petsFolder.items[0];
  assert.equal(getPet.name, 'Get pet');
  assert.match(getPet.request.description, /^\[Deprecated\]/);
  assert.equal(getPet.request.url, '{{baseUrl}}/pets/:pet_id');
  assert.equal(getPet.request.pathVariables[0].key, 'pet_id');
  assert.equal(getPet.request.pathVariables[0].value, 'pet_1');
  assert.equal(getPet.request.params[0].key, 'expand');
  assert.equal(getPet.request.params[0].enabled, false);
  assert.equal(getPet.request.headers[0].key, 'X-Trace');
  assert.equal(getPet.request.headers[0].enabled, true);
  assert.equal(getPet.request.auth.type, 'inherit');
  // Explicit example included; schema-only 404 MUST NOT synthesize a SavedExample.
  assert.equal(getPet.examples.length, 1);
  assert.equal(getPet.examples[0].code, 200);
  assert.match(getPet.examples[0].body, /"Milo"/);

  const uploadPhoto = petsFolder.items[1];
  assert.equal(uploadPhoto.name, 'uploadPetPhoto');
  assert.equal(uploadPhoto.request.auth.type, 'none');
  assert.equal(uploadPhoto.request.bodyType, 'form-data');
  assert.equal(uploadPhoto.request.bodyFormData[0].type, 'text');
  assert.equal(uploadPhoto.request.bodyFormData[0].enabled, true);
  assert.equal(uploadPhoto.request.bodyFormData[1].type, 'file');
  assert.equal(uploadPhoto.request.bodyFormData[1].enabled, false);
  assert.ok(result.warnings.some((w) => w.includes('{pet-id}')));
});

test('OpenAPI 3.0 YAML supports multi-server opt-in envs, $ref cycles, allOf/oneOf, auth, and explicit examples', () => {
  const yamlSpec = `
openapi: 3.0.3
info:
  title: Orders Service
  version: 1.0.0
servers:
  - url: https://{env}.example.com/v1
    description: Production
    variables:
      env:
        default: api
  - url: https://staging.example.com/v1
    description: Staging
components:
  securitySchemes:
    bearerAuth:
      type: http
      scheme: bearer
    oidcAuth:
      type: openIdConnect
      openIdConnectUrl: https://auth.example.com/.well-known/openid-configuration
  schemas:
    Node:
      type: object
      properties:
        name:
          type: string
          example: root
        parent:
          $ref: '#/components/schemas/Node'
    CreateOrder:
      allOf:
        - type: object
          properties:
            customerEmail:
              type: string
              format: email
            meta:
              $ref: '#/components/schemas/Node'
        - type: object
          properties:
            status:
              type: string
              enum: [pending, paid]
    ExternalRef:
      $ref: './external.yaml#/schemas/Other'
  examples:
    CreatedOrder:
      summary: Created Order
      value:
        id: ord_123
        status: pending
security:
  - bearerAuth: []
paths:
  /orders:
    post:
      tags: [Orders]
      summary: Create order
      description: Creates a new order.
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/CreateOrder'
      responses:
        '201':
          description: Created
          content:
            application/json:
              examples:
                created:
                  $ref: '#/components/examples/CreatedOrder'
        '400':
          description: Validation error (schema only)
          content:
            application/json:
              schema:
                type: object
                properties:
                  error:
                    type: string
  /health:
    get:
      security:
        - oidcAuth: []
      responses:
        '200':
          description: Healthy
`;

  const items = importBatch.parseImportBatchFiles(
    [{ filename: 'orders.yaml', content: yamlSpec }],
    {
      existingCollections: [],
      existingEnvironments: [],
      canWriteCollection: true,
      canWriteEnvironment: true,
    }
  );

  // 1 collection (checked) + 2 server environments (unchecked by default)
  assert.equal(items.length, 3);
  assert.equal(items[0].type, 'collection');
  assert.equal(items[0].sourceFormat, 'openapi');
  assert.equal(items[0].checked, true);
  assert.match(items[0].itemCountLabel, /OpenAPI 3\.0/);

  assert.equal(items[1].type, 'environment');
  assert.equal(items[1].sourceFormat, 'openapi');
  assert.equal(items[1].name, 'Orders Service - Production');
  assert.equal(items[1].checked, false);
  assert.equal(items[1].parsedEnvironment.variables[0].value, 'https://api.example.com/v1');

  assert.equal(items[2].type, 'environment');
  assert.equal(items[2].name, 'Orders Service - Staging');
  assert.equal(items[2].checked, false);
  assert.equal(items[2].parsedEnvironment.variables[0].value, 'https://staging.example.com/v1');

  const col = items[0].parsedCollection;
  assert.equal(col.auth.type, 'bearer');
  const ordersFolder = col.items.find((i) => i.type === 'folder' && i.name === 'Orders');
  const createOrder = ordersFolder.items[0];
  assert.equal(createOrder.request.bodyType, 'json');
  const parsedBody = JSON.parse(createOrder.request.bodyContent);
  assert.equal(parsedBody.customerEmail, 'user@example.com');
  assert.equal(parsedBody.status, 'pending');
  assert.equal(parsedBody.meta.name, 'root');
  assert.deepEqual(parsedBody.meta.parent, {}); // Circular ref cleanly terminated

  // Explicit 201 example kept, schema-only 400 omitted
  assert.equal(createOrder.examples.length, 1);
  assert.equal(createOrder.examples[0].name, '201 Created Order');
  assert.equal(createOrder.examples[0].code, 201);

  // Untagged /health sits at root with fallback name and unsupported OIDC warning
  const healthItem = col.items.find((i) => i.type === 'request');
  assert.equal(healthItem.name, 'GET /health');
  assert.equal(healthItem.request.auth.type, 'none');
  assert.ok(items[0].importWarnings.some((w) => w.includes('openIdConnect')));
});

test('OpenAPI 3.1 handles type arrays, const, prefixItems, and JSON Pointer escaping (~1/~0)', () => {
  const oas31 = {
    openapi: '3.1.0',
    info: { title: 'OAS 3.1 API', version: '1.0' },
    servers: [{ url: 'https://v31.example.com' }],
    components: {
      schemas: {
        'my/type~1': {
          type: ['object', 'null'],
          properties: {
            version: { const: 2 },
            tags: { type: 'array', prefixItems: [{ type: 'string', examples: ['alpha'] }] },
            nullableNote: { type: ['string', 'null'] },
          },
        },
      },
    },
    paths: {
      '/items': {
        post: {
          summary: 'Create item',
          requestBody: {
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/my~1type~01' },
              },
            },
          },
          responses: { '200': { description: 'OK' } },
        },
      },
    },
  };

  const result = openapi.importOpenApiSpec(JSON.stringify(oas31));
  assert.equal(result.specVersion, 'openapi-3.1');
  const req = result.collection.items[0].request;
  assert.equal(req.bodyType, 'json');
  const body = JSON.parse(req.bodyContent);
  assert.equal(body.version, 2);
  assert.deepEqual(body.tags, ['alpha']);
  assert.equal(body.nullableNote, 'string');
});

test('OpenAPI YAML containing GET URL inside description routes to openapi instead of httpFile', () => {
  const yamlWithHttpLine = [
    'openapi: 3.0.1',
    'info:',
    '  title: Docs API',
    '  description: |',
    '    Example call:',
    '    GET https://api.example.com/status',
    '  version: "1.0"',
    'paths:',
    '  /status:',
    '    get:',
    '      summary: Status',
    '      responses:',
    '        "200":',
    '          description: OK',
  ].join('\n');

  const handler = importHandlers.resolveImportFormatHandler({
    filename: 'pasted',
    content: yamlWithHttpLine,
  });
  assert.equal(handler?.id, 'openapi');
});

test('importBatch supports custom ImportFormatHandler override via registry', () => {
  const customHandler = {
    id: 'postman',
    canHandle: (input) => input.filename.endsWith('.custom'),
    parseToBatchItems: (input, ctx) => [
      {
        id: ctx.generateId(),
        filename: input.filename,
        name: 'Custom Override',
        type: 'collection',
        sourceFormat: 'postman',
        checked: true,
        disabled: false,
        hasConflict: false,
        parsedCollection: {
          id: 'c-1',
          name: 'Custom Override',
          items: [],
          createdAt: 1,
          updatedAt: 1,
        },
      },
    ],
  };

  const items = importBatch.parseImportBatchFiles(
    [{ filename: 'demo.custom', content: 'custom-body' }],
    {
      existingCollections: [],
      existingEnvironments: [],
      canWriteCollection: true,
      canWriteEnvironment: true,
      handlers: [customHandler],
    }
  );

  assert.equal(items.length, 1);
  assert.equal(items[0].name, 'Custom Override');
});

test('UI & adapter integration contracts include OpenAPI YAML/JSON support and modular handlers', () => {
  const importModalSrc = fs.readFileSync(path.join(ROOT, 'packages/common/src/components/ImportModal.tsx'), 'utf8');
  const ingestionSrc = fs.readFileSync(path.join(ROOT, 'packages/common/src/components/import/useImportFileIngestion.ts'), 'utf8');
  const checklistSrc = fs.readFileSync(path.join(ROOT, 'packages/common/src/components/import/BatchImportChecklistStep.tsx'), 'utf8');
  const appSrc = fs.readFileSync(path.join(ROOT, 'packages/common/src/App.tsx'), 'utf8');
  const tauriAdapterSrc = fs.readFileSync(path.join(ROOT, 'apps/native/src/adapters/tauriAdapter.ts'), 'utf8');

  assert.match(importModalSrc, /\.yaml,\.yml/);
  assert.match(importModalSrc, /usePasteImport/);
  assert.match(ingestionSrc, /'yaml', 'yml'/);
  assert.match(checklistSrc, /sourceFormat === 'openapi'/);
  assert.match(appSrc, /isStrictOpenApiSpecText/);
  assert.match(appSrc, /'yaml', 'yml'/);
  assert.match(tauriAdapterSrc, /lower === 'yaml' \|\| lower === 'yml'/);
});
