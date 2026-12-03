import { SystemCapability, SystemRole, Team, User } from '../types';

export const DEFAULT_SYSTEM_PERMISSIONS: Record<SystemRole, SystemCapability[]> = {
  superadmin: [
    'users:read',
    'users:create',
    'users:update',
    'users:delete',
    'users:manage_all',
    'teams:create',
    'teams:update',
    'teams:delete',
    'teams:manage_all',
    'projects:create',
    'projects:update',
    'projects:delete',
    'projects:manage_all',
    'workspace:bypass',
    'system:settings',
  ],
  access_manager: [
    'users:read',
    'users:create',
    'users:update',
    'users:delete',
    'users:manage_all',
    'teams:create',
    'teams:update',
    'teams:delete',
    'teams:manage_all',
    'projects:create',
    'projects:update',
    'projects:delete',
    'projects:manage_all',
  ],
  admin: [
    'users:read',
    'users:create',
    'teams:create',
    'teams:update',
    'teams:delete',
    'projects:create',
    'projects:update',
    'projects:delete',
  ],
  user: [],
};

/**
 * Checks whether a user holds a given system capability.
 * Uses server-supplied permissions array when present, falling back deterministically to role mapping.
 */
export function hasSystemCapability(
  user: Pick<User, 'role' | 'permissions'> | null | undefined,
  capability: SystemCapability
): boolean {
  if (!user) return false;
  if (Array.isArray(user.permissions)) {
    return user.permissions.includes(capability);
  }
  const role = (user.role || 'user') as SystemRole;
  const fallback = DEFAULT_SYSTEM_PERMISSIONS[role] || DEFAULT_SYSTEM_PERMISSIONS.user;
  return fallback.includes(capability);
}

/**
 * Checks whether an actor can perform full user-management operations (edit, reset password,
 * deactivate, reactivate) against a specific target user.
 * Only superadmin may modify superadmin accounts; minimalist admin cannot modify existing users.
 */
export function canManageTargetUser(
  actor: Pick<User, 'role' | 'permissions'> | null | undefined,
  target: Pick<User, 'role'> | null | undefined
): boolean {
  if (!actor || !target) return false;
  if (!hasSystemCapability(actor, 'users:manage_all')) return false;
  if (target.role === 'superadmin') {
    return actor.role === 'superadmin' || hasSystemCapability(actor, 'system:settings');
  }
  return true;
}

/**
 * Checks whether the current user can edit metadata (name/description) of the given team.
 */
export function canEditTeam(
  user: Pick<User, 'role' | 'permissions'> | null | undefined,
  team: Pick<Team, 'user_role'> | null | undefined
): boolean {
  if (!user || !team) return false;
  if (hasSystemCapability(user, 'teams:manage_all')) return true;
  return hasSystemCapability(user, 'teams:update') && team.user_role === 'admin';
}

/**
 * Checks whether the current user can delete the given team.
 */
export function canDeleteTeam(
  user: Pick<User, 'role' | 'permissions'> | null | undefined,
  team: Pick<Team, 'user_role'> | null | undefined
): boolean {
  if (!user || !team) return false;
  if (hasSystemCapability(user, 'teams:manage_all')) return true;
  return hasSystemCapability(user, 'teams:delete') && team.user_role === 'admin';
}
