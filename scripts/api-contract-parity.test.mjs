import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as yaml from 'js-yaml';

const normalizePath = (path) => path
  .replace(/\{\{[^}]+\}\}|\{[^}]+\}/g, '{}')
  .replace(/\/$/, '') || '/';

function collectRequests(items, output = []) {
  for (const item of items) {
    if (item.item) collectRequests(item.item, output);
    if (item.request) output.push(item);
  }
  return output;
}

test('OpenAPI YAML and JSON have no duplicate mapping keys and are deeply identical', () => {
  const yamlText = fs.readFileSync(new URL('../backend/openapi.yaml', import.meta.url), 'utf8');
  const jsonText = fs.readFileSync(new URL('../backend/openapi.json', import.meta.url), 'utf8');
  JSON.parse(jsonText);
  const parsedYaml = yaml.load(yamlText, { json: false });
  const parsedJson = yaml.load(jsonText, { json: false });
  assert.deepEqual(parsedYaml, parsedJson);
});

test('Postman collection contains every documented OpenAPI operation exactly as a method/path pair', () => {
  const openapi = JSON.parse(fs.readFileSync(new URL('../backend/openapi.json', import.meta.url), 'utf8'));
  const collection = JSON.parse(fs.readFileSync(new URL('../backend/airrest_api_collection.json', import.meta.url), 'utf8'));
  const operations = new Set(
    Object.entries(openapi.paths).flatMap(([path, methods]) =>
      Object.keys(methods)
        .filter((method) => /^(get|post|put|patch|delete|options|head)$/.test(method))
        .map((method) => `${method.toUpperCase()} ${normalizePath(path)}`),
    ),
  );
  const requests = collectRequests(collection.item);
  const collectionOperations = new Set(
    requests.map(({ request }) => `${request.method} ${normalizePath(`/${request.url.path.join('/')}`)}`),
  );

  assert.deepEqual([...collectionOperations].filter((operation) => !operations.has(operation)), []);
  assert.deepEqual([...operations].filter((operation) => !collectionOperations.has(operation)), []);
});

test('environment OCC contract and registration test assertion remain synchronized', () => {
  const contract = fs.readFileSync(new URL('../backend/API_CONTRACT.md', import.meta.url), 'utf8');
  const openapi = fs.readFileSync(new URL('../backend/openapi.yaml', import.meta.url), 'utf8');
  const collection = JSON.parse(fs.readFileSync(new URL('../backend/airrest_api_collection.json', import.meta.url), 'utf8'));
  const registration = collectRequests(collection.item).find(({ name }) => name === 'Register New User');
  const testScript = registration.event.find(({ listen }) => listen === 'test').script.exec.join('\n');

  assert.match(contract, /"base_version": int64/);
  assert.match(openapi, /UpdateEnvironmentRequest:[\s\S]*?required:[\s\S]*?- base_version/);
  assert.match(testScript, /res\.success/);
  assert.match(testScript, /REGISTRATION_DISABLED/);
  assert.match(testScript, /res\.error/);
});

test('duplicate API routes, compact receipt schemas, FormDataItem metadata, and RBAC rules stay synchronized', () => {
  const openapi = JSON.parse(fs.readFileSync(new URL('../backend/openapi.json', import.meta.url), 'utf8'));
  const openapiYaml = fs.readFileSync(new URL('../backend/openapi.yaml', import.meta.url), 'utf8');
  const contract = fs.readFileSync(new URL('../backend/API_CONTRACT.md', import.meta.url), 'utf8');
  const collection = JSON.parse(fs.readFileSync(new URL('../backend/airrest_api_collection.json', import.meta.url), 'utf8'));
  const requests = collectRequests(collection.item);

  for (const path of [
    '/api/v1/collections/{id}/duplicate',
    '/api/v1/collections/import-duplicate',
    '/api/v1/items/{id}/duplicate',
    '/api/v1/environments/{id}/duplicate',
    '/api/v1/environments/import-duplicate',
  ]) {
    assert.ok(openapi.paths[path]?.post, `Missing OpenAPI POST operation for ${path}`);
    assert.ok(openapi.paths[path].post.responses['201'], `Missing 201 response for ${path}`);
    assert.ok(openapi.paths[path].post.responses['409'], `Missing 409 response for ${path}`);
    assert.ok(openapi.paths[path].post.responses['413'], `Missing 413 response for ${path}`);
  }

  const formDataProps = openapi.components.schemas.FormDataItem?.properties;
  assert.ok(formDataProps?.fileName && formDataProps?.fileSize && formDataProps?.fileType && formDataProps?.needsReselection);
  assert.ok(openapi.components.schemas.DuplicateCollectionReceipt?.required.includes('operation_id'));
  assert.ok(openapi.components.schemas.DuplicateEnvironmentReceipt?.required.includes('operation_id'));
  assert.ok(openapi.components.schemas.DuplicateEnvironmentReceipt?.required.includes('environment_id'));
  assert.ok(openapi.components.schemas.DuplicateItemReceipt?.required.includes('target_collection_version'));
  assert.match(openapiYaml, /DuplicateCollectionReceipt/);
  assert.match(openapiYaml, /DuplicateEnvironmentReceipt/);
  assert.match(contract, /\/api\/v1\/collections\/import-duplicate/);
  assert.match(contract, /\/api\/v1\/environments\/import-duplicate/);
  assert.match(contract, /\/api\/v1\/items\/\{id\}\/duplicate/);
  assert.match(contract, /clamped to `targetRole`/);

  for (const name of [
    'Duplicate Collection',
    'Import Duplicate Collection (Offline to Cloud)',
    'Duplicate Request or Folder',
    'Duplicate Environment',
    'Import Duplicate Environment (Offline to Cloud)',
  ]) {
    const entry = requests.find((item) => item.name === name);
    assert.ok(entry, `Missing Postman request: ${name}`);
    assert.match(entry.request.body.raw, /operation_id/);
  }
});

test('collection item description schema stays synchronized across OpenAPI and API_CONTRACT', () => {
  const openapi = JSON.parse(fs.readFileSync(new URL('../backend/openapi.json', import.meta.url), 'utf8'));
  const contract = fs.readFileSync(new URL('../backend/API_CONTRACT.md', import.meta.url), 'utf8');

  assert.ok(openapi.components.schemas.CollectionItem?.properties?.description, 'CollectionItem.description missing in OpenAPI');
  assert.ok(openapi.components.schemas.CollectionItemWriteInput?.properties?.description, 'CollectionItemWriteInput.description missing in OpenAPI');
  assert.ok(openapi.components.schemas.ImportItemRequest?.properties?.description, 'ImportItemRequest.description missing in OpenAPI');
  assert.match(contract, /description\?: string \| null;/);
});

test('collection variables schema stays synchronized across OpenAPI and API_CONTRACT', () => {
  const openapi = JSON.parse(fs.readFileSync(new URL('../backend/openapi.json', import.meta.url), 'utf8'));
  const contract = fs.readFileSync(new URL('../backend/API_CONTRACT.md', import.meta.url), 'utf8');

  for (const schemaName of [
    'Collection',
    'CreateCollectionRequest',
    'UpdateCollectionRequest',
    'ImportCollectionRequest',
    'ImportDuplicateCollectionPayload',
  ]) {
    assert.ok(openapi.components.schemas[schemaName]?.properties?.variables, `${schemaName}.variables missing in OpenAPI`);
  }
  assert.match(contract, /variables\?: EnvironmentVariable\[\];/);
});

test('cloud run reports endpoints and schemas stay synchronized across OpenAPI, API_CONTRACT, and Postman', () => {
  const openapi = JSON.parse(fs.readFileSync(new URL('../backend/openapi.json', import.meta.url), 'utf8'));
  const contract = fs.readFileSync(new URL('../backend/API_CONTRACT.md', import.meta.url), 'utf8');
  const collection = JSON.parse(fs.readFileSync(new URL('../backend/airrest_api_collection.json', import.meta.url), 'utf8'));
  const requests = collectRequests(collection.item);

  assert.ok(openapi.paths['/api/v1/reports']?.get, 'Missing GET /api/v1/reports in OpenAPI');
  assert.ok(openapi.paths['/api/v1/reports']?.put, 'Missing PUT /api/v1/reports in OpenAPI');
  assert.ok(openapi.paths['/api/v1/reports/{id}']?.get, 'Missing GET /api/v1/reports/{id} in OpenAPI');
  assert.ok(openapi.paths['/api/v1/reports/{id}']?.delete, 'Missing DELETE /api/v1/reports/{id} in OpenAPI');

  for (const schemaName of ['SyncCloudReportRequest', 'CloudReportMeta', 'CloudReportDetail', 'CloudReportKind', 'CloudReportStatus']) {
    assert.ok(openapi.components.schemas[schemaName], `Missing ${schemaName} in OpenAPI`);
  }

  assert.match(contract, /\/api\/v1\/reports\?/);
  assert.match(contract, /MAX_CLOUD_REPORTS_PER_SCOPE/);
  assert.match(contract, /CloudReportDetail/);

  for (const name of ['List Cloud Reports', 'Sync Cloud Report', 'Get Cloud Report Detail', 'Delete Cloud Report']) {
    assert.ok(requests.find((item) => item.name === name), `Missing Postman request: ${name}`);
  }
});

test('user soft-delete/reactivate routes and audit actor metadata stay synchronized across OpenAPI, API_CONTRACT, and Postman', () => {
  const openapi = JSON.parse(fs.readFileSync(new URL('../backend/openapi.json', import.meta.url), 'utf8'));
  const contract = fs.readFileSync(new URL('../backend/API_CONTRACT.md', import.meta.url), 'utf8');

  assert.ok(openapi.paths['/api/v1/admin/users/{userId}/reactivate']?.post, 'Missing POST reactivate in OpenAPI');
  assert.ok(openapi.components.schemas.User?.properties?.deleted_at, 'User.deleted_at missing in OpenAPI');
  assert.ok(openapi.components.schemas.User?.properties?.deleted_by, 'User.deleted_by missing in OpenAPI');

  for (const schemaName of ['Team', 'Project', 'Collection', 'CollectionItem', 'Environment']) {
    const props = openapi.components.schemas[schemaName]?.properties;
    assert.ok(props?.created_by, `${schemaName}.created_by missing in OpenAPI`);
    assert.ok(props?.created_by_name, `${schemaName}.created_by_name missing in OpenAPI`);
    assert.ok(props?.created_by_inactive, `${schemaName}.created_by_inactive missing in OpenAPI`);
    assert.ok(props?.last_modified_by, `${schemaName}.last_modified_by missing in OpenAPI`);
    assert.ok(props?.last_modified_by_name, `${schemaName}.last_modified_by_name missing in OpenAPI`);
    assert.ok(props?.deleted_at, `${schemaName}.deleted_at missing in OpenAPI`);
    assert.ok(props?.deleted_by, `${schemaName}.deleted_by missing in OpenAPI`);
  }

  assert.ok(openapi.components.schemas.Workspace?.properties?.last_modified_by, 'Workspace.last_modified_by missing in OpenAPI');
  assert.ok(openapi.components.schemas.Workspace?.properties?.deleted_at, 'Workspace.deleted_at missing in OpenAPI');
  assert.ok(openapi.components.schemas.Workspace?.properties?.deleted_by, 'Workspace.deleted_by missing in OpenAPI');

  assert.match(contract, /\/api\/v1\/admin\/users\/\{userId\}\/reactivate/);
  assert.match(contract, /created_by_inactive\?: boolean/);
  assert.match(contract, /Soft delete workspace/);
  assert.match(contract, /Soft delete team/);
  assert.match(contract, /Soft delete project/);
});

test('retention cleanup route, CronSecretAuth, and schemas stay synchronized across OpenAPI, API_CONTRACT, and Postman', () => {
  const openapi = JSON.parse(fs.readFileSync(new URL('../backend/openapi.json', import.meta.url), 'utf8'));
  const contract = fs.readFileSync(new URL('../backend/API_CONTRACT.md', import.meta.url), 'utf8');
  const collection = JSON.parse(fs.readFileSync(new URL('../backend/airrest_api_collection.json', import.meta.url), 'utf8'));
  const requests = collectRequests(collection.item);

  assert.ok(openapi.paths['/api/v1/admin/retention/cleanup']?.post, 'Missing POST /api/v1/admin/retention/cleanup in OpenAPI');
  assert.ok(openapi.components.securitySchemes?.CronSecretAuth, 'Missing CronSecretAuth security scheme in OpenAPI');
  for (const schemaName of ['RetentionCleanupRequest', 'RetentionCounts', 'RetentionCleanupResult', 'RetentionCleanupResponseEnvelope']) {
    assert.ok(openapi.components.schemas[schemaName], `Missing ${schemaName} in OpenAPI`);
  }
  assert.match(contract, /\/api\/v1\/admin\/retention\/cleanup/);
  assert.match(contract, /X-Cron-Secret/);
  assert.ok(requests.find((item) => item.name === 'Retention Cleanup'), 'Missing Postman request: Retention Cleanup');
});

test('collection auth and item auth inheritance schemas stay synchronized across OpenAPI, API_CONTRACT, and Postman', () => {
  const openapi = JSON.parse(fs.readFileSync(new URL('../backend/openapi.json', import.meta.url), 'utf8'));
  const contract = fs.readFileSync(new URL('../backend/API_CONTRACT.md', import.meta.url), 'utf8');
  const collection = JSON.parse(fs.readFileSync(new URL('../backend/airrest_api_collection.json', import.meta.url), 'utf8'));
  const requests = collectRequests(collection.item);

  const colAuthEnum = openapi.components.schemas.CollectionAuthConfig?.properties?.type?.enum;
  const itemAuthEnum = openapi.components.schemas.AuthConfig?.properties?.type?.enum;
  assert.deepEqual(colAuthEnum, ['none', 'bearer', 'basic', 'apikey', 'oauth2', 'oauth1', 'awsv4', 'jwt', 'digest', 'hawk', 'edgegrid', 'asap', 'ntlm']);
  assert.deepEqual(itemAuthEnum, ['inherit', 'none', 'bearer', 'basic', 'apikey', 'oauth2', 'oauth1', 'awsv4', 'jwt', 'digest', 'hawk', 'edgegrid', 'asap', 'ntlm']);
  assert.ok(openapi.components.schemas.OAuth2Config?.properties?.grantType, 'OAuth2Config.grantType missing in OpenAPI');
  assert.ok(openapi.components.schemas.OAuth2ExtraParam?.properties?.sendIn, 'OAuth2ExtraParam.sendIn missing in OpenAPI');
  assert.ok(openapi.components.schemas.OAuth1Config?.properties?.signatureMethod, 'OAuth1Config.signatureMethod missing in OpenAPI');
  assert.ok(openapi.components.schemas.AwsV4Config?.properties?.accessKey, 'AwsV4Config.accessKey missing in OpenAPI');
  assert.ok(openapi.components.schemas.JwtConfig?.properties?.algorithm, 'JwtConfig.algorithm missing in OpenAPI');
  assert.ok(openapi.components.schemas.JwtConfig?.properties?.algorithm?.enum?.includes('EdDSA'), 'JwtConfig.algorithm must include EdDSA');
  assert.ok(openapi.components.schemas.JwtConfig?.properties?.privateKeyPassphrase, 'JwtConfig.privateKeyPassphrase missing in OpenAPI');
  assert.ok(openapi.components.schemas.DigestAuthConfig?.properties?.algorithm, 'DigestAuthConfig.algorithm missing in OpenAPI');
  assert.ok(openapi.components.schemas.HawkConfig?.properties?.authId, 'HawkConfig.authId missing in OpenAPI');
  assert.ok(openapi.components.schemas.EdgeGridConfig?.properties?.clientToken, 'EdgeGridConfig.clientToken missing in OpenAPI');
  assert.ok(openapi.components.schemas.AsapConfig?.properties?.issuer, 'AsapConfig.issuer missing in OpenAPI');
  assert.ok(openapi.components.schemas.NtlmConfig?.properties?.username, 'NtlmConfig.username missing in OpenAPI');
  assert.ok(openapi.components.schemas.CollectionAuthConfig?.properties?.oauth2, 'CollectionAuthConfig.oauth2 missing in OpenAPI');
  assert.ok(openapi.components.schemas.AuthConfig?.properties?.oauth2, 'AuthConfig.oauth2 missing in OpenAPI');
  assert.ok(openapi.components.schemas.CollectionAuthConfig?.properties?.oauth1, 'CollectionAuthConfig.oauth1 missing in OpenAPI');
  assert.ok(openapi.components.schemas.AuthConfig?.properties?.oauth1, 'AuthConfig.oauth1 missing in OpenAPI');
  assert.ok(openapi.components.schemas.CollectionAuthConfig?.properties?.awsv4, 'CollectionAuthConfig.awsv4 missing in OpenAPI');
  assert.ok(openapi.components.schemas.AuthConfig?.properties?.awsv4, 'AuthConfig.awsv4 missing in OpenAPI');
  assert.ok(openapi.components.schemas.CollectionAuthConfig?.properties?.jwt, 'CollectionAuthConfig.jwt missing in OpenAPI');
  assert.ok(openapi.components.schemas.AuthConfig?.properties?.jwt, 'AuthConfig.jwt missing in OpenAPI');
  assert.ok(openapi.components.schemas.CollectionAuthConfig?.properties?.digest, 'CollectionAuthConfig.digest missing in OpenAPI');
  assert.ok(openapi.components.schemas.AuthConfig?.properties?.digest, 'AuthConfig.digest missing in OpenAPI');
  assert.ok(openapi.components.schemas.CollectionAuthConfig?.properties?.hawk, 'CollectionAuthConfig.hawk missing in OpenAPI');
  assert.ok(openapi.components.schemas.AuthConfig?.properties?.hawk, 'AuthConfig.hawk missing in OpenAPI');
  assert.ok(openapi.components.schemas.CollectionAuthConfig?.properties?.edgegrid, 'CollectionAuthConfig.edgegrid missing in OpenAPI');
  assert.ok(openapi.components.schemas.AuthConfig?.properties?.edgegrid, 'AuthConfig.edgegrid missing in OpenAPI');
  assert.ok(openapi.components.schemas.CollectionAuthConfig?.properties?.asap, 'CollectionAuthConfig.asap missing in OpenAPI');
  assert.ok(openapi.components.schemas.AuthConfig?.properties?.asap, 'AuthConfig.asap missing in OpenAPI');
  assert.ok(openapi.components.schemas.CollectionAuthConfig?.properties?.ntlm, 'CollectionAuthConfig.ntlm missing in OpenAPI');
  assert.ok(openapi.components.schemas.AuthConfig?.properties?.ntlm, 'AuthConfig.ntlm missing in OpenAPI');

  for (const schemaName of [
    'Collection',
    'CreateCollectionRequest',
    'UpdateCollectionRequest',
    'ImportCollectionRequest',
    'ImportDuplicateCollectionPayload',
  ]) {
    assert.ok(openapi.components.schemas[schemaName]?.properties?.auth, `${schemaName}.auth missing in OpenAPI`);
  }

  assert.match(contract, /'inherit' \| 'none' \| 'bearer' \| 'basic' \| 'apikey' \| 'oauth2' \| 'oauth1' \| 'awsv4' \| 'jwt' \| 'digest' \| 'hawk' \| 'edgegrid' \| 'asap' \| 'ntlm'/);
  const createColReq = requests.find((item) => item.name === 'Create Collection');
  const updateColReq = requests.find((item) => item.name === 'Update Collection (OCC)');
  assert.match(createColReq?.request?.body?.raw || '', /"auth"/);
  assert.match(updateColReq?.request?.body?.raw || '', /"auth"/);
});

test('AdminUser directory schema exposes auth activity timestamps while self-service User schema omits them', () => {
  const openapi = JSON.parse(fs.readFileSync(new URL('../backend/openapi.json', import.meta.url), 'utf8'));
  const contract = fs.readFileSync(new URL('../backend/API_CONTRACT.md', import.meta.url), 'utf8');

  assert.equal(openapi.components.schemas.User?.properties?.last_login_at, undefined);
  assert.equal(openapi.components.schemas.User?.properties?.last_token_refresh_at, undefined);
  assert.equal(openapi.components.schemas.UserListEnvelope?.properties?.data?.items?.$ref, '#/components/schemas/AdminUser');

  const adminUserAllOf = openapi.components.schemas.AdminUser?.allOf || [];
  const adminProps = adminUserAllOf[1]?.properties || {};
  assert.ok(adminProps.last_login_at, 'AdminUser.last_login_at missing in OpenAPI');
  assert.ok(adminProps.last_token_refresh_at, 'AdminUser.last_token_refresh_at missing in OpenAPI');

  assert.match(contract, /interface AdminUser extends User/);
  assert.match(contract, /last_login_at\?: string \| null/);
  assert.match(contract, /last_token_refresh_at\?: string \| null/);
});

test('FeaturePolicy session_policy schema stays synchronized across OpenAPI, API_CONTRACT, and Postman', () => {
  const openapi = JSON.parse(fs.readFileSync(new URL('../backend/openapi.json', import.meta.url), 'utf8'));
  const contract = fs.readFileSync(new URL('../backend/API_CONTRACT.md', import.meta.url), 'utf8');
  const collection = JSON.parse(fs.readFileSync(new URL('../backend/airrest_api_collection.json', import.meta.url), 'utf8'));
  const requests = collectRequests(collection.item);

  assert.ok(openapi.components.schemas.SessionPolicy?.properties?.offline_grace_minutes);
  assert.ok(openapi.components.schemas.SessionPolicy?.properties?.offline_hard_wipe_hours);
  assert.ok(openapi.components.schemas.SessionPolicy?.properties?.require_online_on_startup);
  assert.ok(openapi.components.schemas.SessionPolicy?.properties?.refresh_expiration_days);
  assert.ok(openapi.components.schemas.SessionPolicy?.properties?.source);
  assert.ok(openapi.components.schemas.FeaturePolicy?.properties?.session_policy);
  assert.ok(openapi.components.schemas.UpdateFeaturePolicyRequest?.properties?.session_policy);

  assert.match(contract, /SESSION_OFFLINE_GRACE_MINUTES/);
  assert.match(contract, /SESSION_OFFLINE_HARD_WIPE_HOURS/);
  assert.match(contract, /SESSION_REQUIRE_ONLINE_ON_STARTUP/);

  const updatePolicyReq = requests.find((item) => item.name === 'Update feature policy (superadmin)');
  assert.match(updatePolicyReq?.request?.body?.raw || '', /"session_policy"/);
});

test('SecurityAuditLog nested schema and audit-logs filter route stay synchronized across OpenAPI, API_CONTRACT, and Postman', () => {
  const openapi = JSON.parse(fs.readFileSync(new URL('../backend/openapi.json', import.meta.url), 'utf8'));
  const contract = fs.readFileSync(new URL('../backend/API_CONTRACT.md', import.meta.url), 'utf8');
  const collection = JSON.parse(fs.readFileSync(new URL('../backend/airrest_api_collection.json', import.meta.url), 'utf8'));
  const requests = collectRequests(collection.item);

  assert.ok(openapi.paths['/api/v1/admin/audit-logs/filters']?.get, 'Missing GET /api/v1/admin/audit-logs/filters in OpenAPI');
  for (const schemaName of ['AuditActor', 'AuditTarget', 'AuditScopeRef', 'AuditScope', 'SecurityAuditLog', 'AuditLogFilterOptions', 'AuditLogFilterOptionsEnvelope']) {
    assert.ok(openapi.components.schemas[schemaName], `Missing ${schemaName} in OpenAPI`);
  }
  const filterProps = openapi.components.schemas.AuditLogFilterOptions?.properties || {};
  assert.ok(filterProps.target_types, 'AuditLogFilterOptions.target_types missing in OpenAPI');
  assert.ok(filterProps.actions, 'AuditLogFilterOptions.actions missing in OpenAPI');
  assert.ok(filterProps.actors, 'AuditLogFilterOptions.actors missing in OpenAPI');
  assert.ok(filterProps.teams, 'AuditLogFilterOptions.teams missing in OpenAPI');
  assert.ok(filterProps.projects, 'AuditLogFilterOptions.projects missing in OpenAPI');
  const auditProps = openapi.components.schemas.SecurityAuditLog?.properties || {};
  assert.equal(auditProps.actor?.$ref, '#/components/schemas/AuditActor');
  assert.equal(auditProps.target?.$ref, '#/components/schemas/AuditTarget');
  assert.equal(auditProps.scope?.$ref, '#/components/schemas/AuditScope');
  assert.equal(auditProps.target_type, undefined);
  assert.equal(auditProps.target_id, undefined);
  assert.equal(auditProps.scope_team_id, undefined);
  assert.equal(auditProps.scope_project_id, undefined);

  assert.match(contract, /\/api\/v1\/admin\/audit-logs\/filters/);
  assert.match(contract, /resolved nested `actor`/);
  assert.ok(requests.find((item) => item.name === 'List Security Audit Log Filters'), 'Missing Postman request: List Security Audit Log Filters');
});

test('WP-1: RequestSettings and FormDataItem.contentType stay synchronized across OpenAPI, API_CONTRACT, and Postman', () => {
  const openapi = JSON.parse(fs.readFileSync(new URL('../backend/openapi.json', import.meta.url), 'utf8'));
  const contract = fs.readFileSync(new URL('../backend/API_CONTRACT.md', import.meta.url), 'utf8');
  const collection = JSON.parse(fs.readFileSync(new URL('../backend/airrest_api_collection.json', import.meta.url), 'utf8'));
  const requests = collectRequests(collection.item);

  assert.ok(openapi.components.schemas.FormDataItem?.properties?.contentType, 'FormDataItem.contentType missing in OpenAPI');
  const reqSettings = openapi.components.schemas.RequestSettings;
  assert.ok(reqSettings?.properties?.followRedirects, 'RequestSettings.followRedirects missing in OpenAPI');
  assert.ok(reqSettings?.properties?.timeoutMs, 'RequestSettings.timeoutMs missing in OpenAPI');
  assert.equal(reqSettings?.properties?.ignoreSslErrors, undefined, 'ignoreSslErrors must never be in OpenAPI RequestSettings');
  assert.equal(openapi.components.schemas.CollectionItem?.properties?.settings?.$ref, '#/components/schemas/RequestSettings');

  assert.match(contract, /contentType\?: string/);
  assert.match(contract, /followRedirects\?: boolean/);
  assert.match(contract, /timeoutMs\?: number/);

  const updateItemReq = requests.find((item) => item.name === 'Update Item (OCC)');
  assert.match(updateItemReq?.request?.body?.raw || '', /"settings"/);
});

test('Trash endpoints, trash:read capability, and retention_policy stay synchronized across OpenAPI, API_CONTRACT, and Postman', () => {
  const openapi = JSON.parse(fs.readFileSync(new URL('../backend/openapi.json', import.meta.url), 'utf8'));
  const contract = fs.readFileSync(new URL('../backend/API_CONTRACT.md', import.meta.url), 'utf8');
  const collection = JSON.parse(fs.readFileSync(new URL('../backend/airrest_api_collection.json', import.meta.url), 'utf8'));
  const requests = collectRequests(collection.item);

  assert.ok(openapi.paths['/api/v1/admin/trash/summary']?.get, 'Missing GET /api/v1/admin/trash/summary in OpenAPI');
  assert.ok(openapi.paths['/api/v1/admin/trash/{entity}']?.get, 'Missing GET /api/v1/admin/trash/{entity} in OpenAPI');
  assert.ok(openapi.paths['/api/v1/admin/trash/cleanup']?.post, 'Missing POST /api/v1/admin/trash/cleanup in OpenAPI');
  assert.ok(openapi.components.schemas.FeaturePolicy?.properties?.retention_policy, 'Missing retention_policy in FeaturePolicy schema');
  assert.deepEqual(
    openapi.components.schemas.FeaturePolicy?.properties?.capabilities?.additionalProperties,
    { type: 'boolean' },
    'FeaturePolicy.capabilities must allow extensible boolean capability flags',
  );
  assert.ok(openapi.components.schemas.UpdateFeaturePolicyRequest?.properties?.retention_policy, 'Missing retention_policy in UpdateFeaturePolicyRequest schema');
  assert.ok(openapi.components.schemas.TrashSummary, 'Missing TrashSummary schema');
  assert.ok(openapi.components.schemas.TrashListResult, 'Missing TrashListResult schema');
  assert.ok(openapi.components.schemas.TrashCleanupRequest, 'Missing TrashCleanupRequest schema');

  assert.match(contract, /trash:read/);
  assert.match(contract, /\/api\/v1\/admin\/trash\/summary/);
  assert.match(contract, /\/api\/v1\/admin\/trash\/cleanup/);

  const updatePolicyReq = requests.find((item) => item.name === 'Update feature policy (superadmin)');
  assert.match(updatePolicyReq?.request?.body?.raw || '', /"retention_policy"/);
  assert.ok(requests.find((item) => item.name === 'Get trash summary (superadmin/auditor)'));
  assert.ok(requests.find((item) => item.name === 'List trash items by entity (superadmin/auditor)'));
  assert.ok(requests.find((item) => item.name === 'Run trash cleanup (superadmin)'));
});
