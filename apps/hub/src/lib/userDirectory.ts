import { SystemRole, User } from '../types';

export type UserFilterField = 'role' | 'name' | 'email';
export type UserRoleOperator = 'eq' | 'neq';
export type UserTextOperator = 'contains' | 'eq' | 'starts_with';

export type UserFilterRule =
  | {
      id: string;
      field: 'role';
      operator: UserRoleOperator;
      value: SystemRole;
    }
  | {
      id: string;
      field: 'name' | 'email';
      operator: UserTextOperator;
      value: string;
    };

export type UserSortField =
  | 'created_at'
  | 'name'
  | 'email'
  | 'role'
  | 'deleted_at'
  | 'last_login_at'
  | 'last_token_refresh_at';
export type SortDirection = 'asc' | 'desc';

export const USER_PAGE_SIZE_OPTIONS = [10, 20, 30, 40, 50] as const;

const SYSTEM_ROLE_RANK: Record<string, number> = {
  user: 1,
  admin: 2,
  auditor: 3,
  access_manager: 4,
  superadmin: 5,
};

/**
 * Reports whether a filter rule has an active criterion worth evaluating.
 */
export function isActiveFilterRule(rule: UserFilterRule): boolean {
  if (rule.field === 'role') {
    return Boolean(rule.value);
  }
  return rule.value.trim().length > 0;
}

/**
 * Evaluates a single advanced filter rule against a user record.
 */
export function matchesUserFilterRule(user: User, rule: UserFilterRule): boolean {
  if (rule.field === 'role') {
    const userRole = String(user.role || '').toLowerCase();
    const targetRole = String(rule.value || '').toLowerCase();
    return rule.operator === 'neq' ? userRole !== targetRole : userRole === targetRole;
  }

  const query = rule.value.trim().toLowerCase();
  if (!query) return true;

  const fieldValue = String(rule.field === 'name' ? user.name || '' : user.email || '').toLowerCase();
  switch (rule.operator) {
    case 'eq':
      return fieldValue === query;
    case 'starts_with':
      return fieldValue.startsWith(query);
    case 'contains':
    default:
      return fieldValue.includes(query);
  }
}

/**
 * Filters users by quick search (name, email, or user ID) and all active advanced filter rules (AND).
 */
export function filterUsers(users: User[], quickSearch: string, rules: UserFilterRule[]): User[] {
  const normalizedSearch = quickSearch.trim().toLowerCase();
  const activeRules = rules.filter(isActiveFilterRule);

  return users.filter((user) => {
    if (normalizedSearch) {
      const nameMatch = (user.name || '').toLowerCase().includes(normalizedSearch);
      const emailMatch = (user.email || '').toLowerCase().includes(normalizedSearch);
      const idMatch = (user.id || '').toLowerCase().includes(normalizedSearch);
      if (!nameMatch && !emailMatch && !idMatch) return false;
    }

    for (const rule of activeRules) {
      if (!matchesUserFilterRule(user, rule)) return false;
    }

    return true;
  });
}

function parseTimestamp(value?: string | null): number {
  if (!value) return 0;
  const ts = Date.parse(value);
  return Number.isFinite(ts) ? ts : 0;
}

/**
 * Returns a new sorted copy of the user list according to the requested field and direction.
 */
export function sortUsers(users: User[], sortField: UserSortField, sortDir: SortDirection): User[] {
  const factor = sortDir === 'asc' ? 1 : -1;
  return [...users].sort((a, b) => {
    let cmp: number;
    switch (sortField) {
      case 'name':
        cmp = (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' });
        break;
      case 'email':
        cmp = (a.email || '').localeCompare(b.email || '', undefined, { sensitivity: 'base' });
        break;
      case 'role': {
        const rankA = SYSTEM_ROLE_RANK[String(a.role || '').toLowerCase()] || 0;
        const rankB = SYSTEM_ROLE_RANK[String(b.role || '').toLowerCase()] || 0;
        cmp = rankA - rankB;
        break;
      }
      case 'deleted_at':
        cmp = parseTimestamp(a.deleted_at) - parseTimestamp(b.deleted_at);
        break;
      case 'last_login_at':
        cmp = parseTimestamp(a.last_login_at) - parseTimestamp(b.last_login_at);
        break;
      case 'last_token_refresh_at':
        cmp = parseTimestamp(a.last_token_refresh_at) - parseTimestamp(b.last_token_refresh_at);
        break;
      case 'created_at':
      default:
        cmp = parseTimestamp(a.created_at) - parseTimestamp(b.created_at);
        break;
    }

    if (cmp !== 0) return cmp * factor;
    const emailFallback = (a.email || '').localeCompare(b.email || '', undefined, { sensitivity: 'base' });
    if (emailFallback !== 0) return emailFallback;
    return (a.id || '').localeCompare(b.id || '');
  });
}

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
}

/**
 * Slices an ordered list into a clamped page window with 1-based display bounds.
 */
export function paginateUsers<T>(items: T[], requestedPage: number, pageSize: number): PaginatedResult<T> {
  const safePageSize = pageSize > 0 ? pageSize : 10;
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize));
  const page = Math.min(Math.max(1, Math.floor(requestedPage || 1)), totalPages);
  const offset = (page - 1) * safePageSize;
  const sliced = items.slice(offset, offset + safePageSize);
  const startIndex = totalItems === 0 ? 0 : offset + 1;
  const endIndex = totalItems === 0 ? 0 : offset + sliced.length;

  return {
    items: sliced,
    page,
    pageSize: safePageSize,
    totalItems,
    totalPages,
    startIndex,
    endIndex,
  };
}
