/**
 * Barrel re-export for the modularized AirREST cloud API client.
 * Preserves the full public surface of `@airrest/common/cloud`.
 *
 * @author Yusuf F. Adiputera
 */

export type {
  CloudBatchImportResult,
  CloudCollectionItemDto,
  CloudCollectionSummaryDto,
  CloudEnvironmentDto,
  TokenRefreshCallback,
  AuthEvictedCallback,
  CloudTokenProvider,
  OnlineVerifiedCallback,
  NetworkErrorCallback,
  ApiFetchOptions,
  CloudRequestAuthorizer,
  PasswordRefreshResult,
  ReorderItemPayload,
  DuplicateCollectionReceipt,
  DuplicateItemReceipt,
  ImportDuplicateCollectionBody,
  DuplicateEnvironmentReceipt,
  ImportDuplicateEnvironmentBody,
  PatchItemExamplesPayload,
  CollectionExamplesPageItem,
  CollectionExamplesPageResponse,
  ReplaceCollectionReceipt,
  ListCloudReportsOptions,
  CloudClientConfig,
} from './cloudApi/types';

export {
  setCloudTransport,
  getCloudTransport,
  registerTokenRefreshCallback,
  registerAuthEvictedCallback,
  registerOnlineVerifiedCallback,
  registerNetworkErrorCallback,
  normalizeCloudApiUrl,
  unwrapCloudData,
  extractCloudError,
  CloudApiError,
} from './cloudApi/transport';

export {
  ACCESS_TOKEN_REFRESH_BUFFER_MS,
  SESSION_EXPIRED_MESSAGE,
  getJwtExpirationMs,
  isJwtExpired,
  fetchWithAuth,
  requestPasswordRefresh,
  loginUser,
  getCurrentUser,
  fetchFeaturePolicy,
  changeUserPassword,
  updateUserProfile,
} from './cloudApi/authSession';

export {
  fetchUserWorkspaces,
  createCloudWorkspace,
  updateCloudWorkspace,
  deleteCloudWorkspace,
  fetchUserTeams,
  fetchTeamProjects,
} from './cloudApi/workspaces';

export {
  batchImportToScope,
  moveScopeCollection,
  duplicateScopeCollection,
  importDuplicateCollection,
  duplicateScopeItem,
  moveScopeItem,
  reorderCollectionItems,
  patchScopeItemExamples,
  fetchScopeItem,
  fetchScopeCollectionExamples,
  replaceScopeCollection,
  deleteScopeCollection,
  updateScopeCollection,
  updateScopeCollectionPermission,
  deleteScopeItem,
  fetchScopeCollections,
  fetchCollectionById,
} from './cloudApi/collections';

export {
  createScopeEnvironment,
  updateScopeEnvironment,
  deleteScopeEnvironment,
  fetchEnvironmentById,
  duplicateScopeEnvironment,
  importDuplicateEnvironment,
  fetchScopeEnvironments,
} from './cloudApi/environments';

export {
  apiListCloudReports,
  apiGetCloudReport,
  apiSyncCloudReport,
  apiDeleteCloudReport,
} from './cloudApi/reports';

export {
  createCloudClient,
  type CloudClient,
} from './cloudApi/client';
