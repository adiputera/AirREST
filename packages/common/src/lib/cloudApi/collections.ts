/**
 * Collection, folder, request item, saved-example, move, reorder, duplicate,
 * batch import, and replace endpoints for the AirREST cloud API client.
 *
 * @author Yusuf F. Adiputera
 */

import {
  ActiveScope,
  AuthConfig,
  Collection,
  CollectionItem,
  EnvironmentVariable,
  ProjectRole,
  RequestSettings,
} from '../../types/api';
import {
  CloudBatchImportItemPayload,
  CloudBatchImportResult,
  CloudCollectionItemDto,
  CloudCollectionSummaryDto,
  CollectionExamplesPageResponse,
  DuplicateCollectionReceipt,
  DuplicateItemReceipt,
  ImportDuplicateCollectionBody,
  PatchItemExamplesPayload,
  ReorderItemPayload,
  ReplaceCollectionReceipt,
} from './types';
import {
  CloudApiError,
  defaultCloudClientState,
  extractCloudError,
  extractErrorCode,
  extractErrorData,
  isRecord,
  readSuccessfulJson,
  safeJson,
  sanitizeAuthConfigForUpstream,
  sanitizeCollectionVariablesForUpstream,
  unwrapCloudData,
} from './transport';
import { fetchWithAuth } from './authSession';

/**
 * Sanitizes per-request settings before uploading to cloud storage.
 *
 * @param settings Optional request settings object.
 * @return Sanitized plain record containing supported fields only.
 */
function sanitizeRequestSettingsForCloud(settings?: RequestSettings | null): Record<string, unknown> {
  if (!settings || typeof settings !== 'object') return {};
  const out: Record<string, unknown> = {};
  if (typeof settings.followRedirects === 'boolean') {
    out.followRedirects = settings.followRedirects;
  }
  if (typeof settings.timeoutMs === 'number' && Number.isFinite(settings.timeoutMs)) {
    const truncated = Math.trunc(settings.timeoutMs);
    out.timeoutMs = truncated <= 0 ? 0 : Math.min(600_000, truncated);
  }
  return out;
}

/**
 * Recursively formats a CollectionItem tree into the cloud batch/replace wire shape.
 *
 * @param item Source collection item.
 * @param includeExamples Whether loaded saved examples should be included.
 * @return Formatted wire payload object.
 */
function formatImportItem(item: CollectionItem, includeExamples = true): CloudBatchImportItemPayload {
  const itemType = item.type || 'request';
  const resolvedDescription =
    itemType === 'request'
      ? (item.request?.description ?? item.description ?? '')
      : (item.description ?? '');
  const sanitizedSettings = itemType === 'request'
    ? sanitizeRequestSettingsForCloud(item.request?.settings)
    : {};
  const formatted: CloudBatchImportItemPayload = {
    id: item.id,
    type: itemType,
    name: item.name,
    description: typeof resolvedDescription === 'string' ? resolvedDescription : '',
    method: item.request?.method || 'GET',
    url: item.request?.url || '',
    params: item.request?.params || [],
    path_variables: item.request?.pathVariables || [],
    headers: item.request?.headers || [],
    auth: sanitizeAuthConfigForUpstream(itemType === 'folder' ? (item.auth || { type: 'inherit' }) : (item.request?.auth || { type: 'none' })),
    body_type: item.request?.bodyType || 'none',
    raw_type: item.request?.rawType || 'text',
    body_content: item.request?.bodyContent || '',
    graphql_query: item.request?.graphqlQuery || '',
    graphql_variables: item.request?.graphqlVariables || '',
    body_form_data: item.request?.bodyType === 'x-www-form-urlencoded'
      ? item.request?.bodyUrlEncoded || []
      : item.request?.bodyFormData || [],
    pre_request_script: item.request?.preRequestScript || '',
    post_response_script: item.request?.postResponseScript || '',
    ...(Object.keys(sanitizedSettings).length > 0 ? { settings: sanitizedSettings } : {}),
    items: (item.items || []).map((child) => formatImportItem(child, includeExamples)),
  };
  if (
    includeExamples &&
    formatted.type === 'request' &&
    Array.isArray(item.examples) &&
    item.examplesLoaded !== false
  ) {
    formatted.examples = item.examples;
  }
  return formatted;
}

/**
 * Batch-imports collections into a workspace or project scope.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param scope Target workspace/project scope or workspace ID string.
 * @param collections Collections to upload.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @param options Optional import flags such as includeExamples.
 * @return Batch import result summary.
 */
export async function batchImportToScope(
  apiUrl: string,
  token: string | undefined,
  scope: ActiveScope | { id: string; type: 'workspace' | 'project' } | string,
  collections: Collection[],
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
  options?: { includeExamples?: boolean },
) {
  if (collections.some((collection) => collection._needsMoveReconciliation)) {
    throw new Error('Refresh collections to confirm the previous move before uploading changes.');
  }
  if (collections.length > 100) throw new Error('Select at most 100 collections per import.');
  let itemCount = 0;
  const checkItems = (items: Collection['items'] | undefined, depth: number): void => {
    if (!items?.length) return;
    itemCount += items.length;
    if (depth > 32 || itemCount > 5000) throw new Error('Imports support up to 5,000 items and 32 folder levels. Split or flatten this import.');
    for (const item of items) checkItems(item.items, depth + 1);
  };
  for (const collection of collections) checkItems(collection.items, 1);
  const includeExamples = options?.includeExamples !== false;
  const formattedCollections = collections.map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description || '',
    variables: sanitizeCollectionVariablesForUpstream(c.variables),
    auth: sanitizeAuthConfigForUpstream(c.auth && c.auth.type !== 'inherit' ? c.auth : ({ type: 'none' } as AuthConfig)),
    items: (c.items || []).map((item) => formatImportItem(item, includeExamples)),
  }));

  const payload: {
    collections: Array<{
      id: string;
      name: string;
      description: string;
      variables: ReturnType<typeof sanitizeCollectionVariablesForUpstream>;
      auth: AuthConfig | undefined;
      items: CloudBatchImportItemPayload[];
    }>;
    workspace_id?: string;
    project_id?: string;
  } = {
    collections: formattedCollections,
  };

  if (typeof scope === 'string') {
    payload.workspace_id = scope;
  } else if (scope.type === 'workspace') {
    payload.workspace_id = scope.id;
  } else {
    payload.project_id = scope.id;
  }

  const res = await fetchWithAuth('/api/v1/sync/import-batch', {
    method: 'POST',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(payload),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(
      extractCloudError(json, 'Batch import failed', res.status),
      res.status,
      extractErrorCode(json),
      extractErrorData(json),
    );
  }
  return unwrapCloudData<CloudBatchImportResult>(json);
}

/**
 * Moves a collection to another workspace or project scope.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param collectionId Collection identifier.
 * @param targetScope Destination workspace or project scope.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Server response payload.
 */
export async function moveScopeCollection(
  apiUrl: string,
  token: string | undefined,
  collectionId: string,
  targetScope: ActiveScope,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const payload: { target_workspace_id?: string; target_project_id?: string } = {};
  if (targetScope.type === 'workspace') {
    payload.target_workspace_id = targetScope.id;
  } else {
    payload.target_project_id = targetScope.id;
  }

  const res = await fetchWithAuth(`/api/v1/collections/${collectionId}/move`, {
    method: 'POST',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(payload),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(extractCloudError(json, 'Failed to move collection', res.status), res.status, extractErrorCode(json));
  }
  return unwrapCloudData<Record<string, unknown>>(json);
}

/**
 * Duplicates a collection into the target scope using an idempotent operation ID.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param collectionId Source collection identifier.
 * @param targetScope Destination workspace or project scope.
 * @param operationId Idempotency operation ID.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Duplicate collection receipt.
 */
export async function duplicateScopeCollection(
  apiUrl: string,
  token: string | undefined,
  collectionId: string,
  targetScope: ActiveScope,
  operationId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<DuplicateCollectionReceipt> {
  const payload: Record<string, string> = { operation_id: operationId };
  if (targetScope.type === 'workspace') {
    payload.target_workspace_id = targetScope.id;
  } else {
    payload.target_project_id = targetScope.id;
  }

  const res = await fetchWithAuth(`/api/v1/collections/${collectionId}/duplicate`, {
    method: 'POST',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(payload),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(extractCloudError(json, 'Failed to duplicate collection', res.status), res.status, extractErrorCode(json));
  }
  return unwrapCloudData<DuplicateCollectionReceipt>(json);
}

/**
 * Uploads a duplicated collection payload into the target scope.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param targetScope Destination workspace or project scope.
 * @param collection Wire body for the duplicated collection.
 * @param operationId Idempotency operation ID.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Duplicate collection receipt.
 */
export async function importDuplicateCollection(
  apiUrl: string,
  token: string | undefined,
  targetScope: ActiveScope,
  collection: ImportDuplicateCollectionBody,
  operationId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<DuplicateCollectionReceipt> {
  const payload: Record<string, unknown> = {
    operation_id: operationId,
    collection,
  };
  if (targetScope.type === 'workspace') {
    payload.target_workspace_id = targetScope.id;
  } else {
    payload.target_project_id = targetScope.id;
  }

  const res = await fetchWithAuth('/api/v1/collections/import-duplicate', {
    method: 'POST',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(payload),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(extractCloudError(json, 'Failed to upload duplicated collection', res.status), res.status, extractErrorCode(json));
  }
  return unwrapCloudData<DuplicateCollectionReceipt>(json);
}

/**
 * Duplicates a folder or request item into the target collection and parent.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param itemId Source item identifier.
 * @param sourceCollectionId Source collection identifier.
 * @param targetCollectionId Destination collection identifier.
 * @param targetParentId Destination parent folder ID or null for root.
 * @param operationId Idempotency operation ID.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Duplicate item receipt.
 */
export async function duplicateScopeItem(
  apiUrl: string,
  token: string | undefined,
  itemId: string,
  sourceCollectionId: string,
  targetCollectionId: string,
  targetParentId: string | null,
  operationId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<DuplicateItemReceipt> {
  const res = await fetchWithAuth(`/api/v1/items/${itemId}/duplicate`, {
    method: 'POST',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify({
      operation_id: operationId,
      source_collection_id: sourceCollectionId,
      target_collection_id: targetCollectionId,
      target_parent_id: targetParentId,
    }),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(extractCloudError(json, 'Failed to duplicate item', res.status), res.status, extractErrorCode(json));
  }
  return unwrapCloudData<DuplicateItemReceipt>(json);
}

/**
 * Moves a folder or request item between collections or parent folders.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param itemId Item identifier to move.
 * @param sourceCollectionId Current collection identifier.
 * @param targetCollectionId Destination collection identifier.
 * @param targetParentId Destination parent folder ID or null for root.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Response message payload.
 */
export async function moveScopeItem(
  apiUrl: string,
  token: string | undefined,
  itemId: string,
  sourceCollectionId: string,
  targetCollectionId: string,
  targetParentId: string | null,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth(`/api/v1/items/${itemId}/move`, {
    method: 'POST',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify({
      source_collection_id: sourceCollectionId,
      target_collection_id: targetCollectionId,
      target_parent_id: targetParentId,
    }),
  }, client);
  const json = await safeJson(res);
  if (!res.ok) throw new CloudApiError(extractCloudError(json, 'Failed to move item', res.status), res.status, extractErrorCode(json));
  return unwrapCloudData<{ message: string }>(json);
}

/**
 * Persists new sort order and parent relationships for items inside a collection.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param collectionId Collection identifier.
 * @param items Updated ordering entries.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Server response payload.
 */
export async function reorderCollectionItems(
  apiUrl: string,
  token: string | undefined,
  collectionId: string,
  items: ReorderItemPayload[],
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth(`/api/v1/collections/${collectionId}/reorder`, {
    method: 'PUT',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify({ items }),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractCloudError(json, 'Failed to reorder collection items', res.status));
  }
  return unwrapCloudData<{ message?: string; [key: string]: unknown }>(json);
}

/**
 * Applies an add/rename/delete patch to a request item's saved examples.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param itemId Target request item identifier.
 * @param payload Example patch operation payload.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Updated CloudCollectionItemDto.
 */
export async function patchScopeItemExamples(
  apiUrl: string,
  token: string | undefined,
  itemId: string,
  payload: PatchItemExamplesPayload,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<CloudCollectionItemDto> {
  const res = await fetchWithAuth(`/api/v1/items/${itemId}/examples`, {
    method: 'PATCH',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(payload),
  }, client);

  const json = res.ok ? await readSuccessfulJson(res) : await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(
      extractCloudError(json, 'Failed to update saved examples', res.status),
      res.status,
      extractErrorCode(json),
      extractErrorData(json),
    );
  }
  return unwrapCloudData<CloudCollectionItemDto>(json);
}

/**
 * Fetches a single collection item detail by identifier.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param itemId Item identifier.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return CloudCollectionItemDto record.
 */
export async function fetchScopeItem(
  apiUrl: string,
  token: string | undefined,
  itemId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<CloudCollectionItemDto> {
  const res = await fetchWithAuth(`/api/v1/items/${itemId}`, {
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = res.ok ? await readSuccessfulJson(res) : await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(
      extractCloudError(json, 'Failed to fetch item', res.status),
      res.status,
      extractErrorCode(json),
      extractErrorData(json),
    );
  }
  return unwrapCloudData<CloudCollectionItemDto>(json);
}

/**
 * Fetches a paginated page of saved examples for a collection.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param collectionId Collection identifier.
 * @param options Pagination and body-inclusion flags.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Paginated examples payload.
 */
export async function fetchScopeCollectionExamples(
  apiUrl: string,
  token: string | undefined,
  collectionId: string,
  options: { cursor?: string; limit?: number; includeBody?: boolean } = {},
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<CollectionExamplesPageResponse> {
  const query = new URLSearchParams();
  if (options.cursor) query.set('cursor', options.cursor);
  if (typeof options.limit === 'number' && options.limit > 0) query.set('limit', String(options.limit));
  query.set('include_body', options.includeBody ? 'true' : 'false');

  const res = await fetchWithAuth(`/api/v1/collections/${collectionId}/examples?${query.toString()}`, {
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = res.ok ? await readSuccessfulJson(res) : await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(
      extractCloudError(json, 'Failed to fetch collection examples', res.status),
      res.status,
      extractErrorCode(json),
      extractErrorData(json),
    );
  }
  return unwrapCloudData<CollectionExamplesPageResponse>(json);
}

/**
 * Atomically replaces a collection and its items using optimistic concurrency control.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param collectionId Collection identifier.
 * @param collection Replacement collection object.
 * @param baseVersion Expected current collection version.
 * @param operationId Idempotency operation ID.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Replace receipt payload.
 */
export async function replaceScopeCollection(
  apiUrl: string,
  token: string | undefined,
  collectionId: string,
  collection: Collection,
  baseVersion: number,
  operationId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<ReplaceCollectionReceipt> {
  const payload = {
    operation_id: operationId,
    base_version: baseVersion,
    collection: {
      name: collection.name,
      description: collection.description || '',
      variables: sanitizeCollectionVariablesForUpstream(collection.variables),
      auth: sanitizeAuthConfigForUpstream(collection.auth && collection.auth.type !== 'inherit' ? collection.auth : { type: 'none' }),
      ...(collection.minRole ? { min_role: collection.minRole } : {}),
      items: (collection.items || []).map((item) => formatImportItem(item, true)),
    },
  };

  const res = await fetchWithAuth(`/api/v1/collections/${collectionId}/replace`, {
    method: 'POST',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(payload),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(
      extractCloudError(json, 'Failed to replace collection', res.status),
      res.status,
      extractErrorCode(json),
      extractErrorData(json),
    );
  }
  return unwrapCloudData<ReplaceCollectionReceipt>(json);
}

/**
 * Deletes a collection by identifier.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param collectionId Collection identifier.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Response message payload.
 */
export async function deleteScopeCollection(
  apiUrl: string,
  token: string | undefined,
  collectionId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth(`/api/v1/collections/${collectionId}`, {
    method: 'DELETE',
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CloudApiError(extractCloudError(json, 'Failed to delete collection', res.status), res.status, extractErrorCode(json));
  }
  return unwrapCloudData<{ message?: string }>(json);
}

/**
 * Updates collection metadata, variables, auth, or minimum role using OCC.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param collectionId Collection identifier.
 * @param updates Fields to patch along with base_version.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Updated CloudCollectionSummaryDto.
 */
export async function updateScopeCollection(
  apiUrl: string,
  token: string | undefined,
  collectionId: string,
  updates: {
    name?: string;
    description?: string;
    variables?: Array<Partial<EnvironmentVariable> & { key: string }>;
    auth?: AuthConfig;
    min_role?: ProjectRole;
    base_version: number;
  },
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const sanitizedUpdates = updates.auth !== undefined
    ? { ...updates, auth: sanitizeAuthConfigForUpstream(updates.auth) }
    : updates;
  const res = await fetchWithAuth(`/api/v1/collections/${collectionId}`, {
    method: 'PUT',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(sanitizedUpdates),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(
      extractCloudError(json, 'Failed to update collection', res.status),
      res.status,
      extractErrorCode(json),
      extractErrorData(json),
    );
  }
  return unwrapCloudData<CloudCollectionSummaryDto>(json);
}

/**
 * Updates a collection's minimum required project role using OCC.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param collectionId Collection identifier.
 * @param minRole New minimum ProjectRole value.
 * @param baseVersion Expected collection version.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Updated CloudCollectionSummaryDto.
 */
export async function updateScopeCollectionPermission(
  apiUrl: string,
  token: string | undefined,
  collectionId: string,
  minRole: ProjectRole,
  baseVersion: number,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth(`/api/v1/collections/${collectionId}`, {
    method: 'PUT',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify({ min_role: minRole, base_version: baseVersion }),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(extractCloudError(json, 'Failed to update collection permission', res.status), res.status, extractErrorCode(json));
  }
  return unwrapCloudData<CloudCollectionSummaryDto>(json);
}

/**
 * Deletes a single collection item (folder or request) by identifier.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param itemId Item identifier.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Response message payload.
 */
export async function deleteScopeItem(
  apiUrl: string,
  token: string | undefined,
  itemId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth(`/api/v1/items/${itemId}`, {
    method: 'DELETE',
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(extractCloudError(json, 'Failed to delete item'));
  }
  return unwrapCloudData<{ message?: string }>(json);
}

/**
 * Fetches lightweight collection list (id, name, description, min_role, version, etc.)
 * without heavy items payload to prevent serverless response size limits.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param scope Target workspace or project scope.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Array of collection summary DTOs.
 */
export async function fetchScopeCollections(
  apiUrl: string,
  token: string | undefined,
  scope: ActiveScope,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<CloudCollectionSummaryDto[]> {
  const query = new URLSearchParams();
  if (scope.type === 'workspace') {
    query.set('workspace_id', scope.id);
  } else {
    query.set('project_id', scope.id);
  }

  const res = await fetchWithAuth(`/api/v1/collections?${query.toString()}`, {
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = res.ok ? await readSuccessfulJson(res) : await safeJson(res);
  if (!res.ok) {
    throw new Error(extractCloudError(json, 'Failed to fetch collections', res.status));
  }
  const data = unwrapCloudData<unknown>(json);
  return (Array.isArray(data) ? data : []) as CloudCollectionSummaryDto[];
}

/**
 * Fetches a single collection by ID including all its items.
 * Allows pulling large project collections 1-by-1 without overflowing serverless limits.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param collectionId Collection identifier.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Collection detail DTO including items.
 */
export async function fetchCollectionById(
  apiUrl: string,
  token: string | undefined,
  collectionId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<CloudCollectionSummaryDto> {
  const res = await fetchWithAuth(`/api/v1/collections/${collectionId}`, {
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = res.ok ? await readSuccessfulJson(res) : await safeJson(res);
  if (!res.ok) {
    throw new Error(extractCloudError(json, 'Failed to fetch collection', res.status));
  }
  const data = unwrapCloudData<unknown>(json);
  if (!isRecord(data) || typeof data.id !== 'string') {
    throw new Error('Cloud response contains an invalid collection detail.');
  }
  return data as CloudCollectionSummaryDto;
}

