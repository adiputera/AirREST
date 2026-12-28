export type SystemRole = 'superadmin' | 'access_manager' | 'admin' | 'auditor' | 'user';

export type SystemCapability =
  | 'users:read'
  | 'users:read_all'
  | 'users:create'
  | 'users:update'
  | 'users:delete'
  | 'users:manage_all'
  | 'teams:create'
  | 'teams:update'
  | 'teams:delete'
  | 'teams:read_all'
  | 'teams:manage_all'
  | 'projects:create'
  | 'projects:update'
  | 'projects:delete'
  | 'projects:read_all'
  | 'projects:manage_all'
  | 'audit:read'
  | 'trash:read'
  | 'feature_policy:read'
  | 'workspace:bypass'
  | 'system:settings';

export interface AuditActor {
  id?: string | null;
  email: string;
  name?: string | null;
  role: string;
  inactive?: boolean;
}

export interface AuditTarget {
  type: string;
  id?: string | null;
  name?: string | null;
  email?: string | null;
  deleted?: boolean;
}

export interface AuditScopeRef {
  id: string;
  name?: string | null;
  deleted?: boolean;
}

export interface AuditScope {
  team?: AuditScopeRef | null;
  project?: AuditScopeRef | null;
}

export interface SecurityAuditLog {
  id: string;
  occurred_at: string;
  actor: AuditActor;
  action: string;
  target: AuditTarget;
  scope: AuditScope;
  metadata?: Record<string, any>;
}

export interface AuditFilterActorOption {
  id: string;
  email: string;
  name: string;
  role: string;
  inactive?: boolean;
}

export interface AuditFilterTeamOption {
  id: string;
  name: string;
  deleted?: boolean;
}

export interface AuditFilterProjectOption {
  id: string;
  team_id?: string | null;
  name: string;
  deleted?: boolean;
}

export interface AuditLogFilterOptions {
  target_types: string[];
  actions: string[];
  actors: AuditFilterActorOption[];
  teams: AuditFilterTeamOption[];
  projects: AuditFilterProjectOption[];
}

export interface FeatureFlags {
  'collection.move': boolean;
  'collection.delete': boolean;
  'collection.export': boolean;
}

export type SessionPolicySource = 'env' | 'database';

export interface SessionPolicy {
  offline_grace_minutes: number;
  offline_hard_wipe_hours: number;
  require_online_on_startup: boolean;
  refresh_expiration_days?: number;
  source?: SessionPolicySource;
}

export type SessionPolicyStatus = 'unknown' | 'loaded' | 'unsupported';

export interface RetentionPolicy {
  soft_delete_days: number;
  receipt_days: number;
  audit_log_days: number;
  source?: SessionPolicySource;
}

export type ServerCapabilities = Record<string, boolean>;

export interface FeaturePolicy {
  flags: FeatureFlags;
  session_policy?: SessionPolicy;
  retention_policy?: RetentionPolicy;
  revision: number;
  updated_by?: string;
  updated_at: string;
  capabilities?: ServerCapabilities;
}

export type TrashEntity =
  | 'teams'
  | 'projects'
  | 'workspaces'
  | 'collections'
  | 'collection_items'
  | 'environments';

export type TrashStatusFilter = 'all' | 'eligible_policy' | 'eligible_floor' | 'protected';

export type TrashCleanupMode = 'policy' | 'all';

export interface TrashTableCounts {
  teams: number;
  projects: number;
  workspaces: number;
  collections: number;
  collection_items: number;
  environments: number;
}

export interface TrashSummary {
  totals: TrashTableCounts;
  eligible_by_policy: TrashTableCounts;
  eligible_by_floor: TrashTableCounts;
  total_items: number;
  total_eligible_policy: number;
  total_eligible_floor: number;
  total_protected: number;
  retention_policy: RetentionPolicy;
  effective_floor_hours: number;
  policy_cutoff_at: string;
  floor_cutoff_at: string;
}

export interface TrashItem {
  id: string;
  entity: TrashEntity;
  name: string;
  item_type?: string | null;
  method?: string | null;
  parent_id?: string | null;
  parent_type?: string | null;
  parent_name?: string | null;
  parent_deleted: boolean;
  scope_type?: string | null;
  scope_name?: string | null;
  deleted_at: string;
  deleted_by?: string | null;
  deleted_by_name?: string | null;
  deleted_by_email?: string | null;
  deleted_by_inactive?: boolean;
  eligible_by_policy: boolean;
  eligible_by_floor: boolean;
  expires_at: string;
}

export interface TrashListResponse {
  entity: TrashEntity;
  items: TrashItem[];
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
  effective_floor_hours: number;
  policy_cutoff_at: string;
  floor_cutoff_at: string;
}

export interface RetentionCleanupCounts {
  teams: number;
  projects: number;
  workspaces: number;
  collections: number;
  collection_items: number;
  environments: number;
  duplicate_operations: number;
  item_example_operations: number;
  collection_replace_operations: number;
  security_audit_logs: number;
}

export interface TrashCleanupResult {
  mode?: TrashCleanupMode;
  dry_run: boolean;
  retention_days: number;
  receipt_retention_days: number;
  audit_log_retention_days: number;
  effective_floor_hours: number;
  batch_size: number;
  cutoff_at: string;
  receipt_cutoff_at: string;
  audit_log_cutoff_at: string;
  batches_executed: number;
  has_more: boolean;
  duration_ms: number;
  counts: RetentionCleanupCounts;
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: SystemRole;
  permissions?: SystemCapability[] | string[];
  avatar_url?: string;
  created_by?: string | null;
  created_by_name?: string | null;
  created_by_email?: string | null;
  created_by_inactive?: boolean;
  last_modified_by?: string | null;
  last_modified_by_name?: string | null;
  last_modified_by_email?: string | null;
  last_modified_by_inactive?: boolean;
  created_at?: string;
  updated_at?: string;
  deleted_at?: string | null;
  deleted_by?: string | null;
  deleted_by_name?: string | null;
  deleted_by_email?: string | null;
  deleted_by_inactive?: boolean;
  last_login_at?: string | null;
  last_token_refresh_at?: string | null;
}

export interface UserProjectMembership {
  project_id: string;
  project_name: string;
  role: ProjectRole;
  created_by?: string | null;
  created_by_name?: string | null;
  created_by_email?: string | null;
  created_by_inactive?: boolean;
  last_modified_by?: string | null;
  last_modified_by_name?: string | null;
  last_modified_by_email?: string | null;
  last_modified_by_inactive?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface UserTeamMembership {
  team_id: string;
  team_name: string;
  role: 'admin' | 'member';
  created_by?: string | null;
  created_by_name?: string | null;
  created_by_email?: string | null;
  created_by_inactive?: boolean;
  last_modified_by?: string | null;
  last_modified_by_name?: string | null;
  last_modified_by_email?: string | null;
  last_modified_by_inactive?: boolean;
  created_at?: string;
  updated_at?: string;
  projects: UserProjectMembership[];
  hidden_projects_count: number;
}

export interface UserMembershipsSummary {
  user_id: string;
  teams: UserTeamMembership[];
  hidden_teams_count: number;
  hidden_teams_projects_count: number;
  hidden_projects_count: number;
}

export interface Team {
  id: string;
  name: string;
  description?: string;
  created_by?: string;
  created_by_name?: string | null;
  created_by_email?: string | null;
  created_by_inactive?: boolean;
  last_modified_by?: string | null;
  last_modified_by_name?: string | null;
  last_modified_by_email?: string | null;
  last_modified_by_inactive?: boolean;
  created_at?: string;
  updated_at?: string;
  user_role?: 'admin' | 'member';
}

export interface HubMessageResponse {
  message?: string;
}

export interface TeamMember {
  id?: string;
  user_id: string;
  email?: string;
  name?: string;
  role: 'admin' | 'member';
  user_role?: SystemRole;
  created_by?: string | null;
  created_by_name?: string | null;
  created_by_email?: string | null;
  created_by_inactive?: boolean;
  last_modified_by?: string | null;
  last_modified_by_name?: string | null;
  last_modified_by_email?: string | null;
  last_modified_by_inactive?: boolean;
  created_at?: string;
  updated_at?: string;
  joined_at?: string;
  user?: {
    id: string;
    email: string;
    name: string;
    role?: SystemRole;
  };
}

export type ProjectRole = 'admin' | 'maintainer' | 'contributor' | 'reader';

export interface Project {
  id: string;
  team_id: string;
  name: string;
  description?: string;
  created_by?: string;
  created_by_name?: string | null;
  created_by_email?: string | null;
  created_by_inactive?: boolean;
  last_modified_by?: string | null;
  last_modified_by_name?: string | null;
  last_modified_by_email?: string | null;
  last_modified_by_inactive?: boolean;
  created_at?: string;
  updated_at?: string;
  user_role?: ProjectRole;
  permissions?: string[];
}

export interface ProjectMember {
  id?: string;
  user_id: string;
  email?: string;
  name?: string;
  role: ProjectRole;
  permissions?: string[];
  created_by?: string | null;
  created_by_name?: string | null;
  created_by_email?: string | null;
  created_by_inactive?: boolean;
  last_modified_by?: string | null;
  last_modified_by_name?: string | null;
  last_modified_by_email?: string | null;
  last_modified_by_inactive?: boolean;
  created_at?: string;
  updated_at?: string;
  assigned_at?: string;
  user?: {
    id: string;
    email: string;
    name: string;
    role?: SystemRole;
  };
}

export interface Workspace {
  id: string;
  owner_id: string;
  name: string;
  description?: string;
  is_default: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface CollectionItem {
  id: string;
  collection_id: string;
  parent_id?: string | null;
  type: 'folder' | 'request';
  name: string;
  sort_order: number;
  method?: string | null;
  url?: string | { raw?: string } | null;
  version?: number;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
  items?: CollectionItem[];
}

export interface Collection {
  id: string;
  workspace_id?: string | null;
  project_id?: string | null;
  name: string;
  description?: string | null;
  min_role?: ProjectRole;
  version: number;
  detailsLoadFailed?: boolean;
  created_by?: string;
  created_by_name?: string | null;
  created_by_email?: string | null;
  created_by_inactive?: boolean;
  last_modified_by?: string | null;
  last_modified_by_name?: string | null;
  last_modified_by_email?: string | null;
  last_modified_by_inactive?: boolean;
  created_at?: string;
  updated_at?: string;
  items?: CollectionItem[];
}

export interface EnvironmentVariable {
  id?: string;
  key: string;
  value: string;
  enabled: boolean;
}

export interface Environment {
  id: string;
  workspace_id?: string | null;
  project_id?: string | null;
  name: string;
  variables: EnvironmentVariable[];
  min_role?: ProjectRole;
  version: number;
  created_by?: string | null;
  created_by_name?: string | null;
  created_by_email?: string | null;
  created_by_inactive?: boolean;
  last_modified_by?: string | null;
  last_modified_by_name?: string | null;
  last_modified_by_email?: string | null;
  last_modified_by_inactive?: boolean;
  created_at?: string;
  updated_at?: string;
}

export type ReleaseOSFamily = 'windows' | 'macos' | 'linux' | 'android';

export type ReleaseInstallerType = 'nsis' | 'msi' | 'app' | 'dmg' | 'appimage' | 'deb' | 'rpm' | 'apk';

export type ReleaseVerificationStatus = 'pending' | 'verified' | 'mismatch' | 'error';

export interface PublicReleaseAsset {
  os_family: ReleaseOSFamily;
  platform: string;
  installer_type: ReleaseInstallerType;
  arch_label: string;
  file_name: string;
  download_url: string;
  size_bytes: number;
  sha256: string;
}

export interface PublicRelease {
  version: string;
  notes: string;
  pub_date: string;
  release_url?: string;
  assets: PublicReleaseAsset[];
}

export interface AppReleaseAsset {
  id: string;
  release_id: string;
  os_family: ReleaseOSFamily;
  platform: string;
  installer_type: ReleaseInstallerType;
  arch_label: string;
  file_name: string;
  storage_path: string;
  download_url?: string;
  signature?: string | null;
  size_bytes: number;
  sha256: string;
  is_updater_artifact: boolean;
  is_download_visible: boolean;
  download_count?: number;
  verified_etag?: string | null;
  verification_status?: ReleaseVerificationStatus;
  verified_at?: string | null;
  verification_error?: string | null;
  last_checked_at?: string | null;
  created_at: string;
}

export interface AppRelease {
  id: string;
  version: string;
  notes: string;
  pub_date: string;
  is_active: boolean;
  published_by: string;
  total_download_count?: number;
  created_at: string;
  updated_at: string;
  assets: AppReleaseAsset[];
}
