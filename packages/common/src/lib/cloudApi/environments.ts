/**
 * Environment CRUD, detail fetch, and duplication endpoints for the AirREST cloud API client.
 *
 * @author Yusuf F. Adiputera
 */

import { ActiveScope, EnvironmentVariable } from '../../types/api';
import {
  CloudEnvironmentDto,
  DuplicateEnvironmentReceipt,
  ImportDuplicateEnvironmentBody,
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
  unwrapCloudData,
} from './transport';
import { fetchWithAuth } from './authSession';

/**
 * Creates a new environment inside a workspace or project scope.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param scope Target workspace or project scope.
 * @param env Environment name, variables, and optional min_role.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Created CloudEnvironmentDto.
 */
export async function createScopeEnvironment(
  apiUrl: string,
  token: string | undefined,
  scope: ActiveScope,
  env: { name: string; variables: Array<Partial<EnvironmentVariable> & { key: string }>; min_role?: string },
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const payload: Record<string, unknown> = {
    name: env.name,
    variables: env.variables,
    min_role: env.min_role || 'reader',
  };

  if (scope.type === 'workspace') {
    payload.workspace_id = scope.id;
  } else {
    payload.project_id = scope.id;
  }

  const res = await fetchWithAuth('/api/v1/environments', {
    method: 'POST',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(payload),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractCloudError(json, 'Failed to create environment', res.status));
  }
  return unwrapCloudData<CloudEnvironmentDto>(json);
}

/**
 * Updates an existing environment with optional optimistic concurrency base_version.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param envId Target environment identifier.
 * @param updates Fields to update.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Updated CloudEnvironmentDto.
 */
export async function updateScopeEnvironment(
  apiUrl: string,
  token: string | undefined,
  envId: string,
  updates: { name?: string; variables?: Array<Partial<EnvironmentVariable> & { key: string }>; min_role?: string; base_version?: number },
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const payload: Record<string, unknown> = {
    name: updates.name,
    variables: updates.variables,
    min_role: updates.min_role,
  };
  if (typeof updates.base_version === 'number' && updates.base_version > 0) {
    payload.base_version = updates.base_version;
  }

  const res = await fetchWithAuth(`/api/v1/environments/${envId}`, {
    method: 'PUT',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(payload),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    const errorMsg = extractCloudError(json, 'Failed to update environment', res.status);
    throw Object.assign(new Error(errorMsg), {
      status: res.status,
      data: extractErrorData(json),
    });
  }
  return unwrapCloudData<CloudEnvironmentDto>(json);
}

/**
 * Deletes an environment by identifier.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param envId Target environment identifier.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Response message payload.
 */
export async function deleteScopeEnvironment(
  apiUrl: string,
  token: string | undefined,
  envId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth(`/api/v1/environments/${envId}`, {
    method: 'DELETE',
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractCloudError(json, 'Failed to delete environment', res.status));
  }
  return unwrapCloudData<{ message?: string }>(json);
}

/**
 * Fetches a single environment detail record by identifier.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param envId Environment identifier.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return CloudEnvironmentDto record.
 */
export async function fetchEnvironmentById(
  apiUrl: string,
  token: string | undefined,
  envId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<CloudEnvironmentDto> {
  const res = await fetchWithAuth(`/api/v1/environments/${envId}`, {
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = res.ok ? await readSuccessfulJson(res) : await safeJson(res);
  if (!res.ok) {
    throw new Error(extractCloudError(json, 'Failed to fetch environment', res.status));
  }
  const data = unwrapCloudData<unknown>(json);
  if (!isRecord(data) || typeof data.id !== 'string') {
    throw new Error('Cloud response contains an invalid environment detail.');
  }
  return data as CloudEnvironmentDto;
}

/**
 * Duplicates an environment into the target scope using an idempotent operation ID.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param envId Source environment identifier.
 * @param targetScope Destination workspace or project scope.
 * @param operationId Idempotency operation ID.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Duplicate environment receipt.
 */
export async function duplicateScopeEnvironment(
  apiUrl: string,
  token: string | undefined,
  envId: string,
  targetScope: ActiveScope,
  operationId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<DuplicateEnvironmentReceipt> {
  const payload: Record<string, string> = { operation_id: operationId };
  if (targetScope.type === 'workspace') {
    payload.target_workspace_id = targetScope.id;
  } else {
    payload.target_project_id = targetScope.id;
  }

  const res = await fetchWithAuth(`/api/v1/environments/${envId}/duplicate`, {
    method: 'POST',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(payload),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(extractCloudError(json, 'Failed to duplicate environment', res.status), res.status, extractErrorCode(json));
  }
  return unwrapCloudData<DuplicateEnvironmentReceipt>(json);
}

/**
 * Uploads a duplicated environment payload into the target scope.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param targetScope Destination workspace or project scope.
 * @param environment Duplicated environment body.
 * @param operationId Idempotency operation ID.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Duplicate environment receipt.
 */
export async function importDuplicateEnvironment(
  apiUrl: string,
  token: string | undefined,
  targetScope: ActiveScope,
  environment: ImportDuplicateEnvironmentBody,
  operationId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<DuplicateEnvironmentReceipt> {
  const payload: Record<string, unknown> = {
    operation_id: operationId,
    environment,
  };
  if (targetScope.type === 'workspace') {
    payload.target_workspace_id = targetScope.id;
  } else {
    payload.target_project_id = targetScope.id;
  }

  const res = await fetchWithAuth('/api/v1/environments/import-duplicate', {
    method: 'POST',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(payload),
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new CloudApiError(extractCloudError(json, 'Failed to upload duplicated environment', res.status), res.status, extractErrorCode(json));
  }
  return unwrapCloudData<DuplicateEnvironmentReceipt>(json);
}

/**
 * Fetches environments belonging to a specific workspace or project scope.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param scope Target workspace or project scope.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Array of CloudEnvironmentDto records.
 */
export async function fetchScopeEnvironments(
  apiUrl: string,
  token: string | undefined,
  scope: ActiveScope,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<CloudEnvironmentDto[]> {
  const query = new URLSearchParams();
  if (scope.type === 'workspace') {
    query.set('workspace_id', scope.id);
  } else {
    query.set('project_id', scope.id);
  }

  const res = await fetchWithAuth(`/api/v1/environments?${query.toString()}`, {
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractCloudError(json, 'Failed to fetch environments', res.status));
  }
  const data = unwrapCloudData<unknown>(json);
  return (Array.isArray(data) ? data : []) as CloudEnvironmentDto[];
}
