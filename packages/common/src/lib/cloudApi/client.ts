/**
 * Factory for creating isolated cloud API client instances with dedicated
 * transport, refresh deduplication, and authentication listener state.
 *
 * @author Yusuf F. Adiputera
 */

import { CloudTransport } from '../../types/platform';
import {
  ActiveScope,
  AuthConfig,
  CloudReportDetail,
  Collection,
  EnvironmentVariable,
  ProjectRole,
  SyncCloudReportPayload,
} from '../../types/api';
import {
  ApiFetchOptions,
  AuthEvictedCallback,
  CloudClientConfig,
  ImportDuplicateCollectionBody,
  ImportDuplicateEnvironmentBody,
  ListCloudReportsOptions,
  NetworkErrorCallback,
  OnlineVerifiedCallback,
  PatchItemExamplesPayload,
  ReorderItemPayload,
  TokenRefreshCallback,
} from './types';
import {
  createCloudClientState,
  registerAuthEvictedListener,
  registerNetworkErrorListener,
  registerOnlineVerifiedListener,
  registerTokenRefreshListener,
} from './transport';
import {
  changeUserPassword,
  fetchFeaturePolicy,
  fetchWithAuth,
  getCurrentUser,
  loginUser,
  updateUserProfile,
} from './authSession';
import {
  createCloudWorkspace,
  deleteCloudWorkspace,
  fetchTeamProjects,
  fetchUserTeams,
  fetchUserWorkspaces,
  updateCloudWorkspace,
} from './workspaces';
import {
  batchImportToScope,
  deleteScopeCollection,
  deleteScopeItem,
  duplicateScopeCollection,
  duplicateScopeItem,
  fetchCollectionById,
  fetchScopeCollectionExamples,
  fetchScopeCollections,
  fetchScopeItem,
  importDuplicateCollection,
  moveScopeCollection,
  moveScopeItem,
  patchScopeItemExamples,
  reorderCollectionItems,
  replaceScopeCollection,
  updateScopeCollection,
  updateScopeCollectionPermission,
} from './collections';
import {
  createScopeEnvironment,
  deleteScopeEnvironment,
  duplicateScopeEnvironment,
  fetchEnvironmentById,
  fetchScopeEnvironments,
  importDuplicateEnvironment,
  updateScopeEnvironment,
} from './environments';
import {
  apiDeleteCloudReport,
  apiGetCloudReport,
  apiListCloudReports,
  apiSyncCloudReport,
} from './reports';

/**
 * Creates an isolated transport, refresh, and auth-notification boundary.
 * Existing named exports continue to target the legacy default client while
 * new runtime composition can opt into an explicit instance.
 *
 * @param config Optional client configuration overrides.
 * @return Frozen cloud client instance bound to its own state.
 */
export function createCloudClient(config: CloudClientConfig = {}) {
  const state = createCloudClientState(config.transport ?? null, config.useDefaultTransport);
  state.enabled = config.enabled ?? true;
  state.authorizeRequest = config.authorizeRequest;
  state.tokenProvider = config.tokenProvider;
  state.disableGzip = config.disableGzip ?? false;
  state.passwordRefresh = config.passwordRefresh ?? true;

  return Object.freeze({
    loginUser: (apiUrl: string, email: string, password: string, signal?: AbortSignal) =>
      loginUser(apiUrl, email, password, signal, state),
    getCurrentUser: (apiUrl: string, token: string | undefined, refreshToken?: string, signal?: AbortSignal) =>
      getCurrentUser(apiUrl, token, refreshToken, signal, state),
    changeUserPassword: (apiUrl: string, currentPassword: string, newPassword: string, token?: string, refreshToken?: string) =>
      changeUserPassword(apiUrl, currentPassword, newPassword, token, refreshToken, state),
    updateUserProfile: (apiUrl: string, name: string, token?: string, refreshToken?: string, avatarUrl?: string) =>
      updateUserProfile(apiUrl, name, token, refreshToken, avatarUrl, state),
    fetchWithAuth: (endpoint: string, options: ApiFetchOptions) => fetchWithAuth(endpoint, options, state),
    fetchFeaturePolicy: (apiUrl: string, token: string | undefined, refreshToken?: string, signal?: AbortSignal) =>
      fetchFeaturePolicy(apiUrl, token, refreshToken, signal, state),
    fetchUserWorkspaces: (apiUrl: string, token: string | undefined, refreshToken?: string, signal?: AbortSignal) =>
      fetchUserWorkspaces(apiUrl, token, refreshToken, signal, state),
    fetchUserTeams: (apiUrl: string, token: string | undefined, refreshToken?: string, signal?: AbortSignal) =>
      fetchUserTeams(apiUrl, token, refreshToken, signal, state),
    createCloudWorkspace: (apiUrl: string, token: string | undefined, workspace: { name: string; description?: string }, refreshToken?: string, signal?: AbortSignal) =>
      createCloudWorkspace(apiUrl, token, workspace, refreshToken, signal, state),
    updateCloudWorkspace: (apiUrl: string, token: string | undefined, workspaceId: string, workspace: { name: string; description?: string }, refreshToken?: string, signal?: AbortSignal) =>
      updateCloudWorkspace(apiUrl, token, workspaceId, workspace, refreshToken, signal, state),
    deleteCloudWorkspace: (apiUrl: string, token: string | undefined, workspaceId: string, refreshToken?: string, signal?: AbortSignal) =>
      deleteCloudWorkspace(apiUrl, token, workspaceId, refreshToken, signal, state),
    fetchTeamProjects: (apiUrl: string, teamId: string, token: string | undefined, refreshToken?: string, signal?: AbortSignal) =>
      fetchTeamProjects(apiUrl, teamId, token, refreshToken, signal, state),
    fetchScopeCollections: (apiUrl: string, token: string | undefined, scope: ActiveScope, refreshToken?: string, signal?: AbortSignal) =>
      fetchScopeCollections(apiUrl, token, scope, refreshToken, signal, state),
    fetchCollectionById: (apiUrl: string, token: string | undefined, collectionId: string, refreshToken?: string, signal?: AbortSignal) =>
      fetchCollectionById(apiUrl, token, collectionId, refreshToken, signal, state),
    fetchScopeEnvironments: (apiUrl: string, token: string | undefined, scope: ActiveScope, refreshToken?: string, signal?: AbortSignal) =>
      fetchScopeEnvironments(apiUrl, token, scope, refreshToken, signal, state),
    fetchEnvironmentById: (apiUrl: string, token: string | undefined, envId: string, refreshToken?: string, signal?: AbortSignal) =>
      fetchEnvironmentById(apiUrl, token, envId, refreshToken, signal, state),
    duplicateScopeEnvironment: (apiUrl: string, token: string | undefined, envId: string, targetScope: ActiveScope, operationId: string, refreshToken?: string, signal?: AbortSignal) =>
      duplicateScopeEnvironment(apiUrl, token, envId, targetScope, operationId, refreshToken, signal, state),
    importDuplicateEnvironment: (apiUrl: string, token: string | undefined, targetScope: ActiveScope, environment: ImportDuplicateEnvironmentBody, operationId: string, refreshToken?: string, signal?: AbortSignal) =>
      importDuplicateEnvironment(apiUrl, token, targetScope, environment, operationId, refreshToken, signal, state),
    batchImportToScope: (apiUrl: string, token: string | undefined, scope: ActiveScope | { id: string; type: 'workspace' | 'project' } | string, collections: Collection[], refreshToken?: string, signal?: AbortSignal, options?: { includeExamples?: boolean }) =>
      batchImportToScope(apiUrl, token, scope, collections, refreshToken, signal, state, options),
    replaceScopeCollection: (apiUrl: string, token: string | undefined, collectionId: string, collection: Collection, baseVersion: number, operationId: string, refreshToken?: string, signal?: AbortSignal) =>
      replaceScopeCollection(apiUrl, token, collectionId, collection, baseVersion, operationId, refreshToken, signal, state),
    patchScopeItemExamples: (apiUrl: string, token: string | undefined, itemId: string, payload: PatchItemExamplesPayload, refreshToken?: string, signal?: AbortSignal) =>
      patchScopeItemExamples(apiUrl, token, itemId, payload, refreshToken, signal, state),
    fetchScopeItem: (apiUrl: string, token: string | undefined, itemId: string, refreshToken?: string, signal?: AbortSignal) =>
      fetchScopeItem(apiUrl, token, itemId, refreshToken, signal, state),
    fetchScopeCollectionExamples: (apiUrl: string, token: string | undefined, collectionId: string, options?: { cursor?: string; limit?: number; includeBody?: boolean }, refreshToken?: string, signal?: AbortSignal) =>
      fetchScopeCollectionExamples(apiUrl, token, collectionId, options, refreshToken, signal, state),
    moveScopeCollection: (apiUrl: string, token: string | undefined, collectionId: string, targetScope: ActiveScope, refreshToken?: string, signal?: AbortSignal) =>
      moveScopeCollection(apiUrl, token, collectionId, targetScope, refreshToken, signal, state),
    duplicateScopeCollection: (apiUrl: string, token: string | undefined, collectionId: string, targetScope: ActiveScope, operationId: string, refreshToken?: string, signal?: AbortSignal) =>
      duplicateScopeCollection(apiUrl, token, collectionId, targetScope, operationId, refreshToken, signal, state),
    importDuplicateCollection: (apiUrl: string, token: string | undefined, targetScope: ActiveScope, collection: ImportDuplicateCollectionBody, operationId: string, refreshToken?: string, signal?: AbortSignal) =>
      importDuplicateCollection(apiUrl, token, targetScope, collection, operationId, refreshToken, signal, state),
    moveScopeItem: (apiUrl: string, token: string | undefined, itemId: string, sourceCollectionId: string, targetCollectionId: string, targetParentId: string | null, refreshToken?: string, signal?: AbortSignal) =>
      moveScopeItem(apiUrl, token, itemId, sourceCollectionId, targetCollectionId, targetParentId, refreshToken, signal, state),
    duplicateScopeItem: (apiUrl: string, token: string | undefined, itemId: string, sourceCollectionId: string, targetCollectionId: string, targetParentId: string | null, operationId: string, refreshToken?: string, signal?: AbortSignal) =>
      duplicateScopeItem(apiUrl, token, itemId, sourceCollectionId, targetCollectionId, targetParentId, operationId, refreshToken, signal, state),
    reorderCollectionItems: (apiUrl: string, token: string | undefined, collectionId: string, items: ReorderItemPayload[], refreshToken?: string, signal?: AbortSignal) =>
      reorderCollectionItems(apiUrl, token, collectionId, items, refreshToken, signal, state),
    createScopeEnvironment: (apiUrl: string, token: string | undefined, scope: ActiveScope, env: { name: string; variables: Array<Partial<EnvironmentVariable> & { key: string }>; min_role?: string }, refreshToken?: string, signal?: AbortSignal) =>
      createScopeEnvironment(apiUrl, token, scope, env, refreshToken, signal, state),
    updateScopeEnvironment: (apiUrl: string, token: string | undefined, envId: string, updates: { name?: string; variables?: Array<Partial<EnvironmentVariable> & { key: string }>; min_role?: string; base_version?: number }, refreshToken?: string, signal?: AbortSignal) =>
      updateScopeEnvironment(apiUrl, token, envId, updates, refreshToken, signal, state),
    deleteScopeEnvironment: (apiUrl: string, token: string | undefined, envId: string, refreshToken?: string, signal?: AbortSignal) =>
      deleteScopeEnvironment(apiUrl, token, envId, refreshToken, signal, state),
    deleteScopeCollection: (apiUrl: string, token: string | undefined, collectionId: string, refreshToken?: string, signal?: AbortSignal) =>
      deleteScopeCollection(apiUrl, token, collectionId, refreshToken, signal, state),
    updateScopeCollection: (
      apiUrl: string,
      token: string | undefined,
      collectionId: string,
      updates: { name?: string; description?: string; variables?: Array<Partial<EnvironmentVariable> & { key: string }>; auth?: AuthConfig; min_role?: ProjectRole; base_version: number },
      refreshToken?: string,
      signal?: AbortSignal,
    ) => updateScopeCollection(apiUrl, token, collectionId, updates, refreshToken, signal, state),
    updateScopeCollectionPermission: (apiUrl: string, token: string | undefined, collectionId: string, minRole: ProjectRole, baseVersion: number, refreshToken?: string, signal?: AbortSignal) =>
      updateScopeCollectionPermission(apiUrl, token, collectionId, minRole, baseVersion, refreshToken, signal, state),
    deleteScopeItem: (apiUrl: string, token: string | undefined, itemId: string, refreshToken?: string, signal?: AbortSignal) =>
      deleteScopeItem(apiUrl, token, itemId, refreshToken, signal, state),
    listCloudReports: (apiUrl: string, token: string | undefined, options: ListCloudReportsOptions, refreshToken?: string, signal?: AbortSignal) =>
      apiListCloudReports(apiUrl, token, options, refreshToken, signal, state),
    getCloudReport: <T = CloudReportDetail['report_json']>(apiUrl: string, token: string | undefined, reportId: string, refreshToken?: string, signal?: AbortSignal) =>
      apiGetCloudReport<T>(apiUrl, token, reportId, refreshToken, signal, state),
    syncCloudReport: (apiUrl: string, token: string | undefined, payload: SyncCloudReportPayload, refreshToken?: string, signal?: AbortSignal) =>
      apiSyncCloudReport(apiUrl, token, payload, refreshToken, signal, state),
    deleteCloudReport: (apiUrl: string, token: string | undefined, reportId: string, refreshToken?: string, signal?: AbortSignal) =>
      apiDeleteCloudReport(apiUrl, token, reportId, refreshToken, signal, state),
    setTransport: (transport: CloudTransport | null) => {
      state.transport = transport;
    },
    getTransport: () => state.transport,
    invalidateSession: () => {
      state.sessionGeneration += 1;
      state.refreshRequests.clear();
      state.supersededTokens.clear();
    },
    setProviderSessionActive: (active: boolean) => { state.providerSessionActive = active; },
    registerTokenRefreshCallback: (callback: TokenRefreshCallback | null) =>
      registerTokenRefreshListener(state, callback),
    registerAuthEvictedCallback: (callback: AuthEvictedCallback | null) =>
      registerAuthEvictedListener(state, callback),
    registerOnlineVerifiedCallback: (callback: OnlineVerifiedCallback | null) =>
      registerOnlineVerifiedListener(state, callback),
    registerNetworkErrorCallback: (callback: NetworkErrorCallback | null) =>
      registerNetworkErrorListener(state, callback),
    dispose: () => {
      state.sessionGeneration += 1;
      state.providerSessionActive = false;
      state.transport = null;
      state.useDefaultTransport = false;
      state.tokenRefreshListeners.clear();
      state.authEvictedListeners.clear();
      state.onlineVerifiedListeners.clear();
      state.networkErrorListeners.clear();
      state.refreshRequests.clear();
      state.supersededTokens.clear();
    },
  });
}

/**
 * Type describing an isolated cloud client instance returned by createCloudClient.
 */
export type CloudClient = ReturnType<typeof createCloudClient>;
