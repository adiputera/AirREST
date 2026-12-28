/**
 * Workspace, team, and project discovery endpoints for the AirREST cloud API client.
 *
 * @author Yusuf F. Adiputera
 */

import { CloudProject, CloudTeam, CloudWorkspace } from '../../types/api';
import {
  defaultCloudClientState,
  extractCloudError,
  safeJson,
  unwrapCloudData,
} from './transport';
import { fetchWithAuth } from './authSession';

/**
 * Fetches personal cloud workspaces accessible to the signed-in user.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Array of CloudWorkspace records.
 */
export async function fetchUserWorkspaces(
  apiUrl: string,
  token: string | undefined,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth('/api/v1/workspaces', { apiUrl, token, refreshToken, signal }, client);
  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractCloudError(json, 'Failed to fetch workspaces', res.status));
  }
  const data = unwrapCloudData<unknown>(json);
  return (Array.isArray(data) ? data : []) as CloudWorkspace[];
}

/**
 * Creates a new personal cloud workspace.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param workspace Name and optional description for the new workspace.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Created CloudWorkspace record.
 */
export async function createCloudWorkspace(
  apiUrl: string,
  token: string | undefined,
  workspace: { name: string; description?: string },
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth('/api/v1/workspaces', {
    method: 'POST',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(workspace),
  }, client);
  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractCloudError(json, 'Failed to create workspace', res.status));
  }
  return unwrapCloudData<CloudWorkspace>(json);
}

/**
 * Updates metadata for an existing personal cloud workspace.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param workspaceId Target workspace identifier.
 * @param workspace Updated name and optional description.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Updated CloudWorkspace record.
 */
export async function updateCloudWorkspace(
  apiUrl: string,
  token: string | undefined,
  workspaceId: string,
  workspace: { name: string; description?: string },
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth(`/api/v1/workspaces/${workspaceId}`, {
    method: 'PUT',
    apiUrl,
    token,
    refreshToken,
    signal,
    body: JSON.stringify(workspace),
  }, client);
  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractCloudError(json, 'Failed to update workspace', res.status));
  }
  return unwrapCloudData<CloudWorkspace>(json);
}

/**
 * Deletes a personal cloud workspace by identifier.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param workspaceId Target workspace identifier.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return True when deletion succeeds.
 */
export async function deleteCloudWorkspace(
  apiUrl: string,
  token: string | undefined,
  workspaceId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth(`/api/v1/workspaces/${workspaceId}`, {
    method: 'DELETE',
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);
  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractCloudError(json, 'Failed to delete workspace', res.status));
  }
  return true;
}

/**
 * Fetches teams visible in the workspace scope.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Array of CloudTeam records.
 */
export async function fetchUserTeams(
  apiUrl: string,
  token: string | undefined,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth('/api/v1/teams?scope=workspace', { apiUrl, token, refreshToken, signal }, client);
  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractCloudError(json, 'Failed to fetch teams', res.status));
  }
  const data = unwrapCloudData<unknown>(json);
  return (Array.isArray(data) ? data : []) as CloudTeam[];
}

/**
 * Fetches projects belonging to a specific team in workspace scope.
 *
 * @param apiUrl Cloud API base URL.
 * @param teamId Target team identifier.
 * @param token Access token.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Array of CloudProject records.
 */
export async function fetchTeamProjects(
  apiUrl: string,
  teamId: string,
  token: string | undefined,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
) {
  const res = await fetchWithAuth(`/api/v1/teams/${teamId}/projects?scope=workspace`, { apiUrl, token, refreshToken, signal }, client);
  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractCloudError(json, 'Failed to fetch team projects', res.status));
  }
  const data = unwrapCloudData<unknown>(json);
  return (Array.isArray(data) ? data : []) as CloudProject[];
}
