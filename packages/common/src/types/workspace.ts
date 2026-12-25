import type { AuthConfig } from './auth';
import type {
  BodyType,
  EnvironmentVariable,
  FormDataItem,
  HttpMethod,
  KeyValuePair,
  ProjectRole,
  RawType,
  RequestSettings,
  SavedExample,
} from './http';

export type WorkspaceMode = 'offline' | 'cloud';

export interface OfflineWorkspace {
  id: string;
  name: string;
  description?: string;
  createdAt: number;
  updatedAt: number;
}

export interface CloudUser {
  id: string;
  email: string;
  name: string;
  role: 'superadmin' | 'access_manager' | 'admin' | 'user' | string;
  permissions?: string[];
  avatar_url?: string;
}

export interface CloudWorkspace {
  id: string;
  name: string;
  description?: string;
  is_default?: boolean;
}

export interface CloudTeam {
  id: string;
  name: string;
  description?: string;
  role?: string; // 'admin' | 'member'
}

export interface CloudProject {
  id: string;
  team_id: string;
  team_name?: string;
  name: string;
  description?: string;
  user_role?: ProjectRole;
  permissions?: string[];
}

export interface ActiveScope {
  type: 'workspace' | 'project' | 'offline_workspace';
  id: string;
  name: string;
  teamId?: string;
  teamName?: string;
  role?: 'admin' | 'maintainer' | 'contributor' | 'reader' | 'owner';
  permissions?: string[];
}

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error' | 'offline';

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

export type CloudLockReason =
  | 'offline_grace_expired'
  | 'startup_verification_required'
  | 'clock_tampered';

export interface CloudLockState {
  locked: boolean;
  reason: CloudLockReason | null;
  lockedAt: number | null;
}

export type ServerCapabilities = Record<string, boolean>;

export interface FeaturePolicy {
  flags: FeatureFlags;
  session_policy?: SessionPolicy;
  revision: number;
  updated_by?: string;
  updated_at: string;
  capabilities?: ServerCapabilities;
}

export type FeaturePolicyStatus = 'idle' | 'loading' | 'ready' | 'stale' | 'error';

export interface CloudConfig {
  apiUrl: string;
  hubUrl?: string;
  /** In-memory provider session; never restored as authenticated from storage. */
  sessionKind?: 'provider';
  token?: string;
  refreshToken?: string;
  tokenExpiresAt?: string;
  user?: CloudUser;
  activeScope?: ActiveScope;
}

export interface ScopesCacheData {
  workspaces: CloudWorkspace[];
  teams?: CloudTeam[];
  teamProjects?: Record<string, CloudProject[]>;
  teamsWithProjects: { team: CloudTeam; projects: CloudProject[] }[];
  lastFetchedAt: number;
}

export interface DuplicateCollectionWireItem {
  id: string;
  type: 'folder' | 'request';
  name: string;
  description?: string;
  method?: HttpMethod;
  url?: string;
  params?: KeyValuePair[];
  path_variables?: KeyValuePair[];
  headers?: KeyValuePair[];
  auth?: AuthConfig;
  body_type?: BodyType;
  raw_type?: RawType;
  body_content?: string;
  graphql_query?: string;
  graphql_variables?: string;
  body_form_data?: FormDataItem[] | KeyValuePair[];
  pre_request_script?: string;
  post_response_script?: string;
  settings?: RequestSettings;
  sort_order: number;
  items: DuplicateCollectionWireItem[];
}

export interface DuplicateCollectionWirePayload {
  name: string;
  description?: string;
  variables?: EnvironmentVariable[];
  auth?: AuthConfig;
  items: DuplicateCollectionWireItem[];
}

export interface DuplicateEnvironmentWirePayload {
  name: string;
  variables: EnvironmentVariable[];
}

export interface PendingDuplicateIntent {
  operationId: string;
  ownerKey: string | null;
  kind: 'collection' | 'import_duplicate' | 'item' | 'environment' | 'import_duplicate_env';
  sourceCollectionId: string;
  sourceEnvironmentId?: string;
  sourceItemId?: string;
  sourceName?: string;
  sourceItemType?: 'folder' | 'request';
  sourceScope?: ActiveScope;
  sourceOfflineWorkspaceId?: string;
  targetScope?: ActiveScope;
  targetCollectionId?: string;
  targetCollectionName?: string;
  targetParentId?: string | null;
  sanitizedPayload?: DuplicateCollectionWirePayload;
  sanitizedEnvPayload?: DuplicateEnvironmentWirePayload;
  createdAt: number;
  status: 'pending' | 'reconcile_required';
  lastError?: string;
}

export interface PendingExampleIntent {
  operationId: string;
  ownerKey: string | null;
  op: 'add' | 'rename' | 'delete';
  collectionId: string;
  itemId: string;
  exampleId: string;
  baseVersion?: number;
  baseExampleRevision?: number;
  example?: SavedExample;
  name?: string;
  targetScope?: ActiveScope;
  createdAt: number;
  status: 'pending' | 'reconcile_required';
  lastError?: string;
}

export interface DuplicateActionResult {
  success: boolean;
  error?: string;
  operationId?: string;
  createdCollectionId?: string;
  createdEnvironmentId?: string;
  createdItemId?: string;
  targetCollectionId?: string;
  targetParentId?: string | null;
  targetScope?: ActiveScope;
  name?: string;
  minRole?: ProjectRole;
  reconcilePending?: boolean;
  deletedOnServer?: boolean;
  detailsUnavailable?: boolean;
  detailsError?: string;
  revealPathIds?: string[];
}
