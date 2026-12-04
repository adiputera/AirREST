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
  | 'feature_policy:read'
  | 'workspace:bypass'
  | 'system:settings';

export interface SecurityAuditLog {
  id: string;
  occurred_at: string;
  actor_id?: string;
  actor_email: string;
  actor_role: string;
  action: string;
  target_type: string;
  target_id?: string;
  scope_team_id?: string;
  scope_project_id?: string;
  metadata?: Record<string, any>;
}

export interface FeatureFlags {
  'collection.move': boolean;
  'collection.delete': boolean;
  'collection.export': boolean;
}

export interface FeaturePolicy {
  flags: FeatureFlags;
  revision: number;
  updated_by?: string;
  updated_at: string;
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: SystemRole;
  permissions?: SystemCapability[] | string[];
  avatar_url?: string;
  created_at?: string;
  updated_at?: string;
  deleted_at?: string | null;
  deleted_by?: string | null;
  deleted_by_name?: string | null;
  deleted_by_email?: string | null;
  last_login_at?: string | null;
  last_token_refresh_at?: string | null;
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

export interface TeamMember {
  id?: string;
  user_id: string;
  email?: string;
  name?: string;
  role: 'admin' | 'member';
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
  url?: string | null;
  version?: number;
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
