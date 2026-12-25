import { hasServerCapability } from '@airrest/common/capabilities';
import { ServerCapabilities, SystemCapability, SystemRole, Team, User } from '../types';

export const DEFAULT_SYSTEM_PERMISSIONS: Record<SystemRole, SystemCapability[]> = {
  superadmin: [
    'users:read',
    'users:read_all',
    'users:create',
    'users:update',
    'users:delete',
    'users:manage_all',
    'teams:create',
    'teams:update',
    'teams:delete',
    'teams:read_all',
    'teams:manage_all',
    'projects:create',
    'projects:update',
    'projects:delete',
    'projects:read_all',
    'projects:manage_all',
    'audit:read',
    'trash:read',
    'feature_policy:read',
    'workspace:bypass',
    'system:settings',
  ],
  access_manager: [
    'users:read',
    'users:read_all',
    'users:create',
    'users:update',
    'users:delete',
    'users:manage_all',
    'teams:create',
    'teams:update',
    'teams:delete',
    'teams:read_all',
    'teams:manage_all',
    'projects:create',
    'projects:update',
    'projects:delete',
    'projects:read_all',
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
  auditor: [
    'users:read',
    'users:read_all',
    'teams:read_all',
    'projects:read_all',
    'audit:read',
    'trash:read',
    'feature_policy:read',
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
 * Resolves a requested Hub workspace tab against the current user's capabilities,
 * optional extension tabs, and optional server-advertised capabilities.
 * Falls back deterministically to 'teams' when unknown, unauthorized, or unsupported.
 */
export function resolveAuthorizedTab(
  tab: string,
  user: Pick<User, 'role' | 'permissions'> | null | undefined,
  extraTabs: readonly { id: string; requiredCapability?: SystemCapability; requiredServerCapability?: string }[] = [],
  serverCapabilities?: ServerCapabilities | null
): string {
  if (tab === 'teams' || tab === 'projects') return tab;
  if (tab === 'users') return hasSystemCapability(user, 'users:read') ? 'users' : 'teams';
  if (tab === 'feature-policy') return hasSystemCapability(user, 'feature_policy:read') ? 'feature-policy' : 'teams';
  if (tab === 'audit') return hasSystemCapability(user, 'audit:read') ? 'audit' : 'teams';
  if (tab === 'trash') return hasSystemCapability(user, 'trash:read') ? 'trash' : 'teams';
  const extra = extraTabs.find((entry) => entry.id === tab);
  if (!extra) return 'teams';
  if (extra.requiredCapability && !hasSystemCapability(user, extra.requiredCapability)) {
    return 'teams';
  }
  if (extra.requiredServerCapability && !hasServerCapability(serverCapabilities, extra.requiredServerCapability)) {
    return 'teams';
  }
  return extra.id;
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
  if (target.role === 'superadmin' || target.role === 'auditor') {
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
  return team.user_role === 'admin';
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

/**
 * Minimal member shape supported by {@link sortMembersByRoleAndName}.
 */
export interface SortableMember {
  user_id?: string;
  role?: string;
  name?: string;
  email?: string;
  user_role?: string;
  user?: {
    role?: string;
    name?: string;
    email?: string;
  };
}

const MEMBER_ROLE_PRIORITY: Record<string, number> = {
  superadmin: 0,
  admin: 1,
  maintainer: 2,
  contributor: 3,
  reader: 4,
  member: 5,
};

/**
 * Returns the ascending sort rank for a team or project member's effective badge role.
 * Superadmins always sort above team/project admins, followed by maintainer/contributor/reader/member.
 */
export function getMemberSortRank(member: SortableMember): number {
  const systemRole = String(member.user?.role || member.user_role || '').toLowerCase();
  if (systemRole === 'superadmin') {
    return MEMBER_ROLE_PRIORITY.superadmin;
  }
  const role = String(member.role || '').toLowerCase();
  return Object.prototype.hasOwnProperty.call(MEMBER_ROLE_PRIORITY, role)
    ? MEMBER_ROLE_PRIORITY[role]
    : 99;
}

/**
 * Sorts team or project members by role rank (superadmin, admin, then lower roles)
 * and alphabetically by display name (with email and user_id tie-breakers).
 */
export function sortMembersByRoleAndName<T extends SortableMember>(members: readonly T[]): T[] {
  return [...members].sort((a, b) => {
    const rankDiff = getMemberSortRank(a) - getMemberSortRank(b);
    if (rankDiff !== 0) return rankDiff;

    const nameA = (a.user?.name || a.name || a.user?.email || a.email || 'Member').trim();
    const nameB = (b.user?.name || b.name || b.user?.email || b.email || 'Member').trim();
    const nameDiff = nameA.localeCompare(nameB, undefined, { sensitivity: 'base' });
    if (nameDiff !== 0) return nameDiff;

    const emailA = (a.user?.email || a.email || '').trim();
    const emailB = (b.user?.email || b.email || '').trim();
    const emailDiff = emailA.localeCompare(emailB, undefined, { sensitivity: 'base' });
    if (emailDiff !== 0) return emailDiff;

    return String(a.user_id || '').localeCompare(String(b.user_id || ''));
  });
}
