import {
  User,
  UserMembershipsSummary,
  Team,
  TeamMember,
  Project,
  ProjectMember,
  Collection,
  Environment,
  ProjectRole,
  FeaturePolicy,
  FeatureFlags,
  SessionPolicy,
  RetentionPolicy,
  SecurityAuditLog,
  AuditLogFilterOptions,
  HubMessageResponse,
} from '../types';
import {
  createCloudClient,
  extractCloudError,
  unwrapCloudData,
  ApiFetchOptions as CloudApiFetchOptions,
} from '@airrest/common/cloud';
import { createApplicationDistributionConfig, normalizeDistributionApiUrl } from '@airrest/common/configuration';

export interface TokenRefreshCallback {
  (tokens: { token: string; refreshToken: string; expiresAt: string; previousRefreshToken: string }): void;
}

export interface AuthEvictedCallback {
  (evictedSession?: { token?: string | null; refreshToken?: string | null; reason?: string }): void;
}

export interface TokenProviderCallback {
  (): { apiUrl: string; token?: string | null; refreshToken?: string | null } | null;
}

export interface OnlineVerifiedCallback {
  (verifiedAtMs: number): void;
}

let onTokenRefreshed: TokenRefreshCallback | null = null;
let onAuthEvicted: AuthEvictedCallback | null = null;
let tokenProvider: TokenProviderCallback | null = null;
let onOnlineVerified: OnlineVerifiedCallback | null = null;

const hubDistributionConfig = createApplicationDistributionConfig({
  backend: {
    apiUrl: import.meta.env.VITE_API_URL ? String(import.meta.env.VITE_API_URL) : 'http://localhost:8080',
    allowCustomUrl: import.meta.env.VITE_ALLOW_CUSTOM_URL !== 'false',
  },
  auth: { providerId: 'password' },
  workspace: { edition: 'full' },
});

export const DEFAULT_API_URL = hubDistributionConfig.backend.apiUrl ?? 'http://localhost:8080';
export const ALLOW_CUSTOM_API_URL = hubDistributionConfig.backend.allowCustomUrl;

export function validateHubApiUrl(rawUrl: string): string {
  if (!ALLOW_CUSTOM_API_URL) return DEFAULT_API_URL;
  const cleaned = String(rawUrl ?? '').trim().replace(/\/+$/, '');
  if (!cleaned) return DEFAULT_API_URL;
  return normalizeDistributionApiUrl(cleaned, 'Server URL');
}

const hubCloudClient = createCloudClient({
  passwordRefresh: true,
  disableGzip: true,
  tokenProvider: () => {
    const live = tokenProvider?.();
    if (!live) return null;
    return {
      apiUrl: live.apiUrl ? live.apiUrl.replace(/\/+$/, '') : DEFAULT_API_URL,
      token: live.token,
      refreshToken: live.refreshToken,
    };
  },
});

hubCloudClient.registerTokenRefreshCallback((tokens) => {
  onTokenRefreshed?.({
    token: tokens.token,
    refreshToken: tokens.refreshToken,
    expiresAt: tokens.expiresAt as string,
    previousRefreshToken: tokens.previousRefreshToken ?? '',
  });
});

hubCloudClient.registerAuthEvictedCallback((reason, failedToken, failedRefreshToken) => {
  onAuthEvicted?.({
    token: failedToken,
    refreshToken: failedRefreshToken,
    reason,
  });
});

hubCloudClient.registerOnlineVerifiedCallback((verifiedAtMs) => {
  onOnlineVerified?.(verifiedAtMs);
});

// A login, logout, or server change invalidates all work from the previous session.
export function invalidateHubSession() {
  hubCloudClient.invalidateSession();
}

export function registerHubTokenRefresh(cb: TokenRefreshCallback | null) {
  onTokenRefreshed = cb;
}

export function registerHubAuthEvicted(cb: AuthEvictedCallback | null) {
  onAuthEvicted = cb;
}

export function registerHubTokenProvider(cb: TokenProviderCallback | null) {
  tokenProvider = cb;
}

export function registerHubOnlineVerified(cb: OnlineVerifiedCallback | null) {
  onOnlineVerified = cb;
}

export interface ApiFetchOptions extends RequestInit {
  apiUrl: string;
  token?: string | null;
  refreshToken?: string | null;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: unknown;

  constructor(message: string, status: number, code?: string, data?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export async function fetchWithAuth(endpoint: string, options: ApiFetchOptions): Promise<Response> {
  const apiUrl = options.apiUrl ? options.apiUrl.replace(/\/+$/, '') : DEFAULT_API_URL;
  return hubCloudClient.fetchWithAuth(endpoint, {
    ...options,
    apiUrl,
  } as CloudApiFetchOptions);
}

interface HubRequestParams {
  apiUrl: string;
  token?: string | null;
  refreshToken?: string | null;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  fallbackError: string;
  structuredError?: boolean;
}

export async function sendHubJson<T>(endpoint: string, params: HubRequestParams): Promise<T> {
  const res = await fetchWithAuth(endpoint, {
    apiUrl: params.apiUrl,
    token: params.token,
    refreshToken: params.refreshToken,
    method: params.method,
    body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = extractCloudError(json, params.fallbackError);
    if (params.structuredError) {
      throw new ApiError(message, res.status, json?.code, json?.data);
    }
    throw new Error(message);
  }
  return unwrapCloudData<T>(json);
}

async function sendHubArray<T>(endpoint: string, params: HubRequestParams): Promise<T[]> {
  const data = await sendHubJson<unknown>(endpoint, params);
  return (Array.isArray(data) ? data : []) as T[];
}

export async function sendHubVoid(endpoint: string, params: HubRequestParams): Promise<void> {
  const res = await fetchWithAuth(endpoint, {
    apiUrl: params.apiUrl,
    token: params.token,
    refreshToken: params.refreshToken,
    method: params.method,
    body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    const message = extractCloudError(json, params.fallbackError);
    if (params.structuredError) {
      throw new ApiError(message, res.status, json?.code, json?.data);
    }
    throw new Error(message);
  }
}

// ----------------- Auth -----------------

export async function apiLogin(apiUrl: string, email: string, password: string) {
  const safeUrl = validateHubApiUrl(apiUrl);
  const res = await fetch(`${safeUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
    redirect: 'manual',
  });
  if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
    throw new Error('Server redirected unexpectedly. Please verify the API base URL.');
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(extractCloudError(json, 'Login failed'));
  return unwrapCloudData<{ user: User; token: string; refresh_token: string; expires_at: string }>(json);
}

export async function apiGetMe(apiUrl: string, token: string, refreshToken?: string) {
  return sendHubJson<User>('/api/v1/auth/me', {
    apiUrl,
    token,
    refreshToken,
    fallbackError: 'Failed to fetch current user',
  });
}

export async function apiUpdateProfile(
  apiUrl: string,
  token: string,
  name: string,
  avatarUrl?: string | null,
  refreshToken?: string,
) {
  return sendHubJson<User>('/api/v1/auth/profile', {
    apiUrl,
    token,
    refreshToken,
    method: 'PUT',
    body: { name, avatar_url: avatarUrl ?? null },
    fallbackError: 'Failed to update profile',
    structuredError: true,
  });
}

export async function apiChangePassword(
  apiUrl: string,
  token: string,
  currentPassword: string,
  newPassword: string,
  refreshToken?: string,
) {
  return sendHubJson<{ user: User; token: string; refresh_token: string; expires_at: string }>('/api/v1/auth/password', {
    apiUrl,
    token,
    refreshToken,
    method: 'PUT',
    body: { current_password: currentPassword, new_password: newPassword },
    fallbackError: 'Failed to update password',
    structuredError: true,
  });
}

// ----------------- Teams -----------------

export async function apiListTeams(apiUrl: string, token: string, refreshToken?: string) {
  return sendHubArray<Team>('/api/v1/teams', {
    apiUrl,
    token,
    refreshToken,
    fallbackError: 'Failed to list teams',
  });
}

export async function apiCreateTeam(apiUrl: string, token: string, name: string, description: string, refreshToken?: string) {
  return sendHubJson<Team>('/api/v1/teams', {
    apiUrl,
    token,
    refreshToken,
    method: 'POST',
    body: { name, description },
    fallbackError: 'Failed to create team',
  });
}

export async function apiUpdateTeam(
  apiUrl: string,
  token: string,
  teamId: string,
  name: string,
  description: string,
  refreshToken?: string,
) {
  return sendHubJson<Team>(`/api/v1/teams/${teamId}`, {
    apiUrl,
    token,
    refreshToken,
    method: 'PUT',
    body: { name, description },
    fallbackError: 'Failed to update team',
  });
}

export async function apiDeleteTeam(apiUrl: string, token: string, teamId: string, refreshToken?: string) {
  return sendHubVoid(`/api/v1/teams/${teamId}`, {
    apiUrl,
    token,
    refreshToken,
    method: 'DELETE',
    fallbackError: 'Failed to delete team',
  });
}

export async function apiListTeamMembers(apiUrl: string, token: string, teamId: string, refreshToken?: string) {
  return sendHubArray<TeamMember>(`/api/v1/teams/${teamId}/members`, {
    apiUrl,
    token,
    refreshToken,
    fallbackError: 'Failed to list team members',
  });
}

export async function apiAddTeamMember(
  apiUrl: string,
  token: string,
  teamId: string,
  userId: string,
  role: 'admin' | 'member',
  refreshToken?: string,
) {
  return sendHubJson<TeamMember | HubMessageResponse>(`/api/v1/teams/${teamId}/members`, {
    apiUrl,
    token,
    refreshToken,
    method: 'POST',
    body: { user_id: userId, role },
    fallbackError: 'Failed to add team member',
  });
}

export async function apiRemoveTeamMember(apiUrl: string, token: string, teamId: string, userId: string, refreshToken?: string) {
  return sendHubVoid(`/api/v1/teams/${teamId}/members/${userId}`, {
    apiUrl,
    token,
    refreshToken,
    method: 'DELETE',
    fallbackError: 'Failed to remove team member',
  });
}

// ----------------- Projects -----------------

export async function apiListTeamProjects(apiUrl: string, token: string, teamId: string, refreshToken?: string) {
  return sendHubArray<Project>(`/api/v1/teams/${teamId}/projects`, {
    apiUrl,
    token,
    refreshToken,
    fallbackError: 'Failed to list projects',
  });
}

export async function apiCreateProject(
  apiUrl: string,
  token: string,
  teamId: string,
  name: string,
  description: string,
  refreshToken?: string,
) {
  return sendHubJson<Project>(`/api/v1/teams/${teamId}/projects`, {
    apiUrl,
    token,
    refreshToken,
    method: 'POST',
    body: { name, description },
    fallbackError: 'Failed to create project',
  });
}

export async function apiUpdateProject(
  apiUrl: string,
  token: string,
  projectId: string,
  name: string,
  description: string,
  refreshToken?: string,
) {
  return sendHubJson<Project>(`/api/v1/projects/${projectId}`, {
    apiUrl,
    token,
    refreshToken,
    method: 'PUT',
    body: { name, description },
    fallbackError: 'Failed to update project',
  });
}

export async function apiDeleteProject(apiUrl: string, token: string, projectId: string, refreshToken?: string) {
  return sendHubVoid(`/api/v1/projects/${projectId}`, {
    apiUrl,
    token,
    refreshToken,
    method: 'DELETE',
    fallbackError: 'Failed to delete project',
  });
}

export async function apiListProjectMembers(apiUrl: string, token: string, projectId: string, refreshToken?: string) {
  return sendHubArray<ProjectMember>(`/api/v1/projects/${projectId}/members`, {
    apiUrl,
    token,
    refreshToken,
    fallbackError: 'Failed to list project members',
  });
}

export async function apiAddProjectMember(
  apiUrl: string,
  token: string,
  projectId: string,
  userId: string,
  role: 'admin' | 'maintainer' | 'contributor' | 'reader',
  refreshToken?: string,
) {
  return sendHubJson<ProjectMember | HubMessageResponse>(`/api/v1/projects/${projectId}/members`, {
    apiUrl,
    token,
    refreshToken,
    method: 'POST',
    body: { user_id: userId, role },
    fallbackError: 'Failed to assign project member',
  });
}

export async function apiRemoveProjectMember(apiUrl: string, token: string, projectId: string, userId: string, refreshToken?: string) {
  return sendHubVoid(`/api/v1/projects/${projectId}/members/${userId}`, {
    apiUrl,
    token,
    refreshToken,
    method: 'DELETE',
    fallbackError: 'Failed to remove project member',
  });
}

// ----------------- User Search & Superadmin -----------------

export async function apiSearchUsers(apiUrl: string, token: string, query: string, refreshToken?: string) {
  return sendHubArray<User>(`/api/v1/users/search?email=${encodeURIComponent(query)}`, {
    apiUrl,
    token,
    refreshToken,
    fallbackError: 'Search failed',
  });
}

export async function apiListAllUsers(
  apiUrl: string,
  token: string,
  refreshToken?: string,
  status: 'active' | 'inactive' | 'all' = 'active',
) {
  const query = status === 'active' ? '' : `?status=${encodeURIComponent(status)}`;
  return sendHubArray<User>(`/api/v1/admin/users${query}`, {
    apiUrl,
    token,
    refreshToken,
    fallbackError: 'Failed to list users',
  });
}

/**
 * Fetches active team and project memberships for a target user scoped to the caller,
 * including server-computed counts of memberships hidden by permissions.
 */
export async function apiGetUserMemberships(
  apiUrl: string,
  token: string,
  userId: string,
  refreshToken?: string,
): Promise<UserMembershipsSummary> {
  return sendHubJson<UserMembershipsSummary>(`/api/v1/admin/users/${encodeURIComponent(userId)}/memberships`, {
    apiUrl,
    token,
    refreshToken,
    fallbackError: 'Failed to load user memberships',
    structuredError: true,
  });
}

export async function apiGetFeaturePolicy(apiUrl: string, token: string, refreshToken?: string): Promise<FeaturePolicy> {
  return sendHubJson<FeaturePolicy>('/api/v1/admin/feature-policy', {
    apiUrl,
    token,
    refreshToken,
    fallbackError: 'Failed to load feature controls',
    structuredError: true,
  });
}

export async function apiGetClientFeaturePolicy(apiUrl: string, token: string, refreshToken?: string): Promise<FeaturePolicy> {
  return sendHubJson<FeaturePolicy>('/api/v1/feature-policy', {
    apiUrl,
    token,
    refreshToken,
    fallbackError: 'Failed to load feature policy',
    structuredError: true,
  });
}

export async function apiUpdateFeaturePolicy(
  apiUrl: string,
  token: string,
  baseRevision: number,
  flags: FeatureFlags,
  refreshToken?: string,
  sessionPolicy?: SessionPolicy,
  retentionPolicy?: RetentionPolicy,
): Promise<FeaturePolicy> {
  const payload: {
    base_revision: number;
    flags: FeatureFlags;
    session_policy?: {
      offline_grace_minutes: number;
      offline_hard_wipe_hours: number;
      require_online_on_startup: boolean;
    };
    retention_policy?: {
      soft_delete_days: number;
      receipt_days: number;
      audit_log_days: number;
    };
  } = { base_revision: baseRevision, flags };
  if (sessionPolicy) {
    payload.session_policy = {
      offline_grace_minutes: sessionPolicy.offline_grace_minutes,
      offline_hard_wipe_hours: sessionPolicy.offline_hard_wipe_hours,
      require_online_on_startup: sessionPolicy.require_online_on_startup,
    };
  }
  if (retentionPolicy) {
    payload.retention_policy = {
      soft_delete_days: retentionPolicy.soft_delete_days,
      receipt_days: retentionPolicy.receipt_days,
      audit_log_days: retentionPolicy.audit_log_days,
    };
  }
  return sendHubJson<FeaturePolicy>('/api/v1/admin/feature-policy', {
    apiUrl,
    token,
    refreshToken,
    method: 'PUT',
    body: payload,
    fallbackError: 'Failed to save feature controls',
    structuredError: true,
  });
}

export async function apiProvisionUser(
  apiUrl: string,
  token: string,
  email: string,
  password: string,
  name: string,
  role: string,
  refreshToken?: string,
) {
  return sendHubJson<User>('/api/v1/admin/users', {
    apiUrl,
    token,
    refreshToken,
    method: 'POST',
    body: { email, password, name, role },
    fallbackError: 'Failed to provision user',
  });
}

export async function apiResetUserPassword(
  apiUrl: string,
  token: string,
  userId: string,
  newPassword: string,
  refreshToken?: string,
) {
  return sendHubJson<HubMessageResponse>(`/api/v1/admin/users/${userId}/password`, {
    apiUrl,
    token,
    refreshToken,
    method: 'PUT',
    body: { password: newPassword },
    fallbackError: 'Failed to reset user password',
  });
}

export async function apiUpdateUser(
  apiUrl: string,
  token: string,
  userId: string,
  name: string,
  refreshToken?: string,
) {
  return sendHubJson<User>(`/api/v1/admin/users/${userId}`, {
    apiUrl,
    token,
    refreshToken,
    method: 'PUT',
    body: { name },
    fallbackError: 'Failed to update user',
  });
}

export async function apiUpdateUserRole(
  apiUrl: string,
  token: string,
  userId: string,
  role: 'superadmin' | 'access_manager' | 'admin' | 'auditor' | 'user',
  refreshToken?: string,
) {
  return sendHubJson<User>(`/api/v1/admin/users/${userId}/role`, {
    apiUrl,
    token,
    refreshToken,
    method: 'PUT',
    body: { role },
    fallbackError: 'Failed to update user role',
  });
}

export async function apiDeleteUser(
  apiUrl: string,
  token: string,
  userId: string,
  refreshToken?: string,
) {
  return sendHubJson<HubMessageResponse>(`/api/v1/admin/users/${userId}`, {
    apiUrl,
    token,
    refreshToken,
    method: 'DELETE',
    fallbackError: 'Failed to deactivate user',
  });
}

export async function apiReactivateUser(
  apiUrl: string,
  token: string,
  userId: string,
  refreshToken?: string,
) {
  return sendHubJson<User>(`/api/v1/admin/users/${userId}/reactivate`, {
    apiUrl,
    token,
    refreshToken,
    method: 'POST',
    fallbackError: 'Failed to reactivate user',
    structuredError: true,
  });
}

export async function apiListSecurityAuditLogs(
  apiUrl: string,
  token: string,
  params?: {
    action?: string;
    target_type?: string;
    actor_id?: string;
    target_id?: string;
    team_id?: string;
    project_id?: string;
    before?: string;
    limit?: number;
  },
  refreshToken?: string,
): Promise<SecurityAuditLog[]> {
  const query = new URLSearchParams();
  if (params?.action) query.set('action', params.action);
  if (params?.target_type) query.set('target_type', params.target_type);
  if (params?.actor_id) query.set('actor_id', params.actor_id);
  if (params?.target_id) query.set('target_id', params.target_id);
  if (params?.team_id) query.set('team_id', params.team_id);
  if (params?.project_id) query.set('project_id', params.project_id);
  if (params?.before) query.set('before', params.before);
  if (params?.limit) query.set('limit', String(params.limit));
  const qs = query.toString();
  return sendHubJson<SecurityAuditLog[]>(`/api/v1/admin/audit-logs${qs ? `?${qs}` : ''}`, {
    apiUrl,
    token,
    refreshToken,
    fallbackError: 'Failed to fetch security audit logs',
  });
}

export async function apiGetSecurityAuditLogFilters(
  apiUrl: string,
  token: string,
  refreshToken?: string,
): Promise<AuditLogFilterOptions> {
  return sendHubJson<AuditLogFilterOptions>('/api/v1/admin/audit-logs/filters', {
    apiUrl,
    token,
    refreshToken,
    fallbackError: 'Failed to fetch security audit log filters',
  });
}

// ----------------- Project Collections & Environments Endpoints -----------------

export async function apiListProjectCollections(
  apiUrl: string,
  token: string,
  projectId: string,
  refreshToken?: string,
): Promise<Collection[]> {
  return sendHubArray<Collection>(`/api/v1/collections?project_id=${encodeURIComponent(projectId)}`, {
    apiUrl,
    token,
    refreshToken,
    fallbackError: 'Failed to list collections',
    structuredError: true,
  });
}

export async function apiGetCollection(
  apiUrl: string,
  token: string,
  collectionId: string,
  refreshToken?: string,
): Promise<Collection> {
  const col = await sendHubJson<Collection>(`/api/v1/collections/${collectionId}`, {
    apiUrl,
    token,
    refreshToken,
    fallbackError: 'Failed to fetch collection',
    structuredError: true,
  });
  if (col && typeof col === 'object') {
    col.items = Array.isArray(col.items) ? col.items : [];
  }
  return col;
}

export async function apiUpdateCollectionPermission(
  apiUrl: string,
  token: string,
  collectionId: string,
  name: string,
  minRole: ProjectRole,
  baseVersion: number,
  refreshToken?: string,
): Promise<Collection> {
  return sendHubJson<Collection>(`/api/v1/collections/${collectionId}`, {
    apiUrl,
    token,
    refreshToken,
    method: 'PUT',
    body: { name, min_role: minRole, base_version: baseVersion },
    fallbackError: 'Failed to update collection permission',
    structuredError: true,
  });
}

export async function apiMoveCollection(
  apiUrl: string,
  token: string,
  collectionId: string,
  targetProjectId?: string,
  targetWorkspaceId?: string,
  refreshToken?: string,
): Promise<void> {
  const payload: Record<string, string> = {};
  if (targetProjectId) payload.target_project_id = targetProjectId;
  if (targetWorkspaceId) payload.target_workspace_id = targetWorkspaceId;
  return sendHubVoid(`/api/v1/collections/${collectionId}/move`, {
    apiUrl,
    token,
    refreshToken,
    method: 'POST',
    body: payload,
    fallbackError: 'Failed to move collection',
    structuredError: true,
  });
}

export async function apiListProjectEnvironments(
  apiUrl: string,
  token: string,
  projectId: string,
  refreshToken?: string,
): Promise<Environment[]> {
  return sendHubArray<Environment>(`/api/v1/environments?project_id=${encodeURIComponent(projectId)}`, {
    apiUrl,
    token,
    refreshToken,
    fallbackError: 'Failed to list environments',
    structuredError: true,
  });
}

export async function apiUpdateEnvironmentPermission(
  apiUrl: string,
  token: string,
  envId: string,
  minRole: ProjectRole,
  baseVersion: number,
  refreshToken?: string,
): Promise<Environment> {
  return sendHubJson<Environment>(`/api/v1/environments/${envId}`, {
    apiUrl,
    token,
    refreshToken,
    method: 'PUT',
    body: { min_role: minRole, base_version: baseVersion },
    fallbackError: 'Failed to update environment permission',
    structuredError: true,
  });
}

export async function apiDeleteCollection(
  apiUrl: string,
  token: string,
  collectionId: string,
  refreshToken?: string,
): Promise<{ message: string }> {
  return sendHubJson<{ message: string }>(`/api/v1/collections/${collectionId}`, {
    apiUrl,
    token,
    refreshToken,
    method: 'DELETE',
    fallbackError: 'Failed to delete collection',
    structuredError: true,
  });
}

export async function apiDeleteEnvironment(
  apiUrl: string,
  token: string,
  envId: string,
  refreshToken?: string,
): Promise<{ message: string }> {
  return sendHubJson<{ message: string }>(`/api/v1/environments/${envId}`, {
    apiUrl,
    token,
    refreshToken,
    method: 'DELETE',
    fallbackError: 'Failed to delete environment',
    structuredError: true,
  });
}
