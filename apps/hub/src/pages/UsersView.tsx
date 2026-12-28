import React, { useState, useEffect, useRef } from 'react';
import {
  ShieldAlert,
  Plus,
  Search,
  Loader2,
  UserCheck,
  X,
  Eye,
  EyeOff,
  KeyRound,
  AlertCircle,
  UserX,
  RotateCcw,
  AlertTriangle,
  Pencil,
  Shield,
  Filter,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
} from 'lucide-react';
import { useHubStore } from '../store/useHubStore';
import {
  apiListAllUsers,
  apiProvisionUser,
  apiUpdateUser,
  apiUpdateUserRole,
  apiResetUserPassword,
  apiDeleteUser,
  apiReactivateUser,
  apiGetUserMemberships,
  apiListSecurityAuditLogs,
} from '../lib/api';
import { SecurityAuditLog, SystemRole, User, UserMembershipsSummary } from '../types';
import { hasSystemCapability, canManageTargetUser } from '../lib/permissions';
import {
  USER_PAGE_SIZE_OPTIONS,
  SortDirection,
  UserFilterField,
  UserFilterRule,
  UserRoleOperator,
  UserSortField,
  UserTextOperator,
  filterUsers,
  isActiveFilterRule,
  paginateUsers,
  sortUsers,
} from '../lib/userDirectory';
import { formatDateTimeOrFallback } from '@airrest/common/date';
import { t } from '@airrest/common/i18n';
import { tRich } from '@airrest/common/i18n/rich';
import { renderHubModal } from '../components/HubModal';
import { toErrorMessage } from '../lib/hubHelpers';
import { renderUserDetailRow } from '../components/users/UserDetailRow';
import { renderUserMembershipsModal } from '../components/users/UserMembershipsModal';
import { UserAuditModalTab, renderUserAuditLogsModal } from '../components/users/UserAuditLogsModal';

const USER_AUDIT_MODAL_PAGE_SIZE = 25;

export const UsersView: React.FC = () => {
  const apiUrl = useHubStore((state) => state.apiUrl);
  const token = useHubStore((state) => state.token);
  const refreshToken = useHubStore((state) => state.refreshToken);
  const currentUser = useHubStore((state) => state.user);

  const [users, setUsers] = useState<User[]>([]);
  const [userDirectoryTab, setUserDirectoryTab] = useState<'active' | 'inactive'>('active');
  const [isLoading, setIsLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(false);
  const [filterRules, setFilterRules] = useState<UserFilterRule[]>([]);
  const [sortField, setSortField] = useState<UserSortField>('created_at');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [reactivatingUserId, setReactivatingUserId] = useState<string | null>(null);
  const [reactivateErrorMsg, setReactivateErrorMsg] = useState<string | null>(null);

  // Provision Modal
  const [isProvisionOpen, setIsProvisionOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<SystemRole>('user');
  const [isProvisioning, setIsProvisioning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Edit User Modal (Tabbed: Profile, Password, Role)
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [editModalTab, setEditModalTab] = useState<'profile' | 'password' | 'role'>('profile');
  const [editName, setEditName] = useState('');
  const [isUpdatingUser, setIsUpdatingUser] = useState(false);
  const [editErrorMsg, setEditErrorMsg] = useState<string | null>(null);

  const [resetPassword, setResetPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [resetSuccessMsg, setResetSuccessMsg] = useState<string | null>(null);
  const [resetErrorMsg, setResetErrorMsg] = useState<string | null>(null);

  const [targetRole, setTargetRole] = useState<SystemRole>('user');
  const [isUpdatingRole, setIsUpdatingRole] = useState(false);
  const [roleErrorMsg, setRoleErrorMsg] = useState<string | null>(null);

  // Delete User Modal
  const [userToDelete, setUserToDelete] = useState<User | null>(null);
  const [isDeletingUser, setIsDeletingUser] = useState(false);
  const [deleteErrorMsg, setDeleteErrorMsg] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Accordion & Inspection Modals
  const [expandedUserIds, setExpandedUserIds] = useState<string[]>([]);
  const [copiedUserId, setCopiedUserId] = useState<string | null>(null);

  const [membershipsModalUser, setMembershipsModalUser] = useState<User | null>(null);
  const [membershipsData, setMembershipsData] = useState<UserMembershipsSummary | null>(null);
  const [isLoadingMemberships, setIsLoadingMemberships] = useState(false);
  const [membershipsError, setMembershipsError] = useState<string | null>(null);
  const [expandedMembershipKeys, setExpandedMembershipKeys] = useState<string[]>([]);

  const [auditModalUser, setAuditModalUser] = useState<User | null>(null);
  const [auditModalTab, setAuditModalTab] = useState<UserAuditModalTab>('actor');
  const [userAuditLogs, setUserAuditLogs] = useState<SecurityAuditLog[]>([]);
  const [isLoadingUserAudit, setIsLoadingUserAudit] = useState(false);
  const [userAuditError, setUserAuditError] = useState<string | null>(null);
  const [userAuditHasMore, setUserAuditHasMore] = useState(false);

  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const membershipsSeqRef = useRef(0);
  const userAuditSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        clearTimeout(resetTimerRef.current);
      }
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const isAuthenticated = Boolean(token);
  const canReadUsers = hasSystemCapability(currentUser, 'users:read');
  const canCreateUsers = hasSystemCapability(currentUser, 'users:create');
  const canManageAllUsers = hasSystemCapability(currentUser, 'users:manage_all');
  const canManageSystemSettings = hasSystemCapability(currentUser, 'system:settings');
  const canManageSuperadminAccounts = currentUser?.role === 'superadmin' || canManageSystemSettings;
  const canViewAuditLogs = hasSystemCapability(currentUser, 'audit:read');
  const isAuditorReadOnly = !canCreateUsers && !canManageAllUsers && hasSystemCapability(currentUser, 'users:read_all');
  const usersLoadSeqRef = useRef(0);

  const loadUsers = async () => {
    const seq = ++usersLoadSeqRef.current;
    const live = useHubStore.getState();
    if (!live.token || !hasSystemCapability(live.user, 'users:read')) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const data = await apiListAllUsers(apiUrl, live.token, live.refreshToken || undefined, 'all');
      if (seq !== usersLoadSeqRef.current) return;
      setUsers(data);
    } catch (err: unknown) {
      if (seq !== usersLoadSeqRef.current) return;
      setLoadError(toErrorMessage(err, t('hub.users.loadFailed')));
    } finally {
      if (seq === usersLoadSeqRef.current) {
        setIsLoading(false);
      }
    }
  };

  useEffect(() => {
    if (isAuthenticated && canReadUsers) {
      loadUsers();
    }
  }, [apiUrl, isAuthenticated, currentUser?.id, currentUser?.role, canReadUsers]);

  const resetProvisionForm = () => {
    setNewEmail('');
    setNewPassword('');
    setShowNewPassword(false);
    setNewName('');
    setNewRole('user');
    setErrorMsg(null);
  };

  const handleOpenProvision = () => {
    resetProvisionForm();
    setIsProvisionOpen(true);
  };

  const handleCloseProvision = () => {
    setIsProvisionOpen(false);
    resetProvisionForm();
  };

  const handleProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setIsProvisioning(true);
    setErrorMsg(null);
    try {
      await apiProvisionUser(
        apiUrl,
        token,
        newEmail,
        newPassword,
        newName,
        newRole,
        refreshToken || undefined
      );
      handleCloseProvision();
      loadUsers();
    } catch (err: unknown) {
      setErrorMsg(toErrorMessage(err, t('hub.users.provisionFailed')));
    } finally {
      setIsProvisioning(false);
    }
  };

  const handleOpenEditUser = (u: User, initialTab: 'profile' | 'password' | 'role' = 'profile') => {
    if (resetTimerRef.current !== null) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
    setEditingUser(u);
    setEditModalTab(initialTab);
    setEditName(u.name || '');
    setEditErrorMsg(null);
    setResetPassword('');
    setShowResetPassword(false);
    setResetSuccessMsg(null);
    setResetErrorMsg(null);
    setTargetRole(u.role);
    setRoleErrorMsg(null);
  };

  const handleCloseEditUser = () => {
    if (resetTimerRef.current !== null) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
    setEditingUser(null);
    setEditModalTab('profile');
    setEditName('');
    setEditErrorMsg(null);
    setResetPassword('');
    setShowResetPassword(false);
    setResetSuccessMsg(null);
    setResetErrorMsg(null);
    setRoleErrorMsg(null);
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !editingUser) return;
    const trimmed = editName.trim();
    if (!trimmed) {
      setEditErrorMsg(t('hub.users.displayNameRequired'));
      return;
    }
    setIsUpdatingUser(true);
    setEditErrorMsg(null);
    try {
      const updated = await apiUpdateUser(apiUrl, token, editingUser.id, trimmed, refreshToken || undefined);
      setUsers((prev) => prev.map((u) => (u.id === editingUser.id ? { ...u, name: updated.name } : u)));
      if (editingUser.id === currentUser?.id) {
        useHubStore.getState().updateUser({ ...currentUser, name: updated.name });
      }
      handleCloseEditUser();
    } catch (err: unknown) {
      setEditErrorMsg(toErrorMessage(err, t('hub.users.updateFailed')));
    } finally {
      setIsUpdatingUser(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !editingUser) return;
    setIsResetting(true);
    setResetErrorMsg(null);
    setResetSuccessMsg(null);
    try {
      await apiResetUserPassword(apiUrl, token, editingUser.id, resetPassword, refreshToken || undefined);
      if (editingUser.id === currentUser?.id) {
        useHubStore.getState().logout();
        return;
      }
      setResetSuccessMsg(t('hub.users.resetPasswordSuccess', { email: editingUser.email }));
      setResetPassword('');
      if (resetTimerRef.current !== null) {
        clearTimeout(resetTimerRef.current);
      }
      resetTimerRef.current = setTimeout(() => {
        handleCloseEditUser();
      }, 1500);
    } catch (err: unknown) {
      setResetErrorMsg(toErrorMessage(err, t('hub.users.resetPasswordFailed')));
    } finally {
      setIsResetting(false);
    }
  };

  const handleUpdateUserRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !editingUser) return;
    setIsUpdatingRole(true);
    setRoleErrorMsg(null);
    try {
      const updated = await apiUpdateUserRole(apiUrl, token, editingUser.id, targetRole, refreshToken || undefined);
      setUsers((prev) => prev.map((u) => (u.id === editingUser.id ? { ...u, ...updated } : u)));
      handleCloseEditUser();
    } catch (err: unknown) {
      setRoleErrorMsg(toErrorMessage(err, t('hub.users.updateRoleFailed')));
    } finally {
      setIsUpdatingRole(false);
    }
  };

  const handleOpenDeleteUser = (u: User) => {
    setUserToDelete(u);
    setDeleteErrorMsg(null);
  };

  const handleCloseDeleteUser = () => {
    setUserToDelete(null);
    setDeleteErrorMsg(null);
  };

  const handleConfirmDelete = async () => {
    if (!token || !userToDelete) return;
    setIsDeletingUser(true);
    setDeleteErrorMsg(null);
    try {
      await apiDeleteUser(apiUrl, token, userToDelete.id, refreshToken || undefined);
      handleCloseDeleteUser();
      loadUsers();
    } catch (err: unknown) {
      setDeleteErrorMsg(toErrorMessage(err, t('hub.users.deactivateFailed')));
    } finally {
      setIsDeletingUser(false);
    }
  };

  const handleReactivateUser = async (target: User) => {
    if (!token || reactivatingUserId) return;
    setReactivatingUserId(target.id);
    setReactivateErrorMsg(null);
    try {
      await apiReactivateUser(apiUrl, token, target.id, refreshToken || undefined);
      loadUsers();
    } catch (err: unknown) {
      setReactivateErrorMsg(toErrorMessage(err, t('hub.users.reactivateFailed')));
    } finally {
      setReactivatingUserId(null);
    }
  };

  const handleToggleExpandUser = (userId: string) => {
    setExpandedUserIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const handleRowClick = (userId: string) => {
    if (typeof window !== 'undefined' && typeof window.getSelection === 'function') {
      const selectedText = window.getSelection()?.toString() ?? '';
      if (selectedText.trim().length > 0) return;
    }
    handleToggleExpandUser(userId);
  };

  const handleCopyUserId = (userId: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      void navigator.clipboard.writeText(userId).catch(() => {
        // Ignore clipboard denial in restricted contexts.
      });
    }
    setCopiedUserId(userId);
    if (copyTimerRef.current !== null) {
      clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = setTimeout(() => {
      setCopiedUserId((curr) => (curr === userId ? null : curr));
    }, 1500);
  };

  const loadUserMemberships = async (targetUser: User) => {
    const seq = ++membershipsSeqRef.current;
    const live = useHubStore.getState();
    if (!live.token) return;
    setIsLoadingMemberships(true);
    setMembershipsError(null);
    try {
      const summary = await apiGetUserMemberships(apiUrl, live.token, targetUser.id, live.refreshToken || undefined);
      if (seq !== membershipsSeqRef.current) return;
      setMembershipsData(summary);
    } catch (err: unknown) {
      if (seq !== membershipsSeqRef.current) return;
      setMembershipsError(toErrorMessage(err, t('hub.users.membershipsLoadFailed')));
    } finally {
      if (seq === membershipsSeqRef.current) {
        setIsLoadingMemberships(false);
      }
    }
  };

  const handleOpenMembershipsModal = (targetUser: User) => {
    setMembershipsModalUser(targetUser);
    setMembershipsData(null);
    setMembershipsError(null);
    setExpandedMembershipKeys([]);
    void loadUserMemberships(targetUser);
  };

  const handleToggleMembershipExpandKey = (key: string) => {
    setExpandedMembershipKeys((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const handleCloseMembershipsModal = () => {
    membershipsSeqRef.current += 1;
    setMembershipsModalUser(null);
    setMembershipsData(null);
    setMembershipsError(null);
    setExpandedMembershipKeys([]);
    setIsLoadingMemberships(false);
  };

  const loadUserAuditLogs = async (targetUser: User, tab: UserAuditModalTab, append = false) => {
    const seq = ++userAuditSeqRef.current;
    const live = useHubStore.getState();
    if (!live.token || !hasSystemCapability(live.user, 'audit:read')) return;
    setIsLoadingUserAudit(true);
    setUserAuditError(null);
    try {
      const before = append && userAuditLogs.length > 0 ? userAuditLogs[userAuditLogs.length - 1].occurred_at : undefined;
      const params =
        tab === 'actor'
          ? { actor_id: targetUser.id, before, limit: USER_AUDIT_MODAL_PAGE_SIZE }
          : { target_id: targetUser.id, before, limit: USER_AUDIT_MODAL_PAGE_SIZE };
      const data = await apiListSecurityAuditLogs(apiUrl, live.token, params, live.refreshToken || undefined);
      if (seq !== userAuditSeqRef.current) return;
      const safeData = Array.isArray(data) ? data : [];
      setUserAuditLogs((prev) => (append ? [...prev, ...safeData] : safeData));
      setUserAuditHasMore(safeData.length >= USER_AUDIT_MODAL_PAGE_SIZE);
    } catch (err: unknown) {
      if (seq !== userAuditSeqRef.current) return;
      setUserAuditError(toErrorMessage(err, t('hub.users.auditLoadFailed')));
    } finally {
      if (seq === userAuditSeqRef.current) {
        setIsLoadingUserAudit(false);
      }
    }
  };

  const handleOpenAuditModal = (targetUser: User) => {
    if (!canViewAuditLogs) return;
    setAuditModalUser(targetUser);
    setAuditModalTab('actor');
    setUserAuditLogs([]);
    setUserAuditError(null);
    setUserAuditHasMore(false);
    void loadUserAuditLogs(targetUser, 'actor', false);
  };

  const handleAuditModalTabChange = (tab: UserAuditModalTab) => {
    if (!auditModalUser || tab === auditModalTab) return;
    setAuditModalTab(tab);
    setUserAuditLogs([]);
    setUserAuditError(null);
    setUserAuditHasMore(false);
    void loadUserAuditLogs(auditModalUser, tab, false);
  };

  const handleCloseAuditModal = () => {
    userAuditSeqRef.current += 1;
    setAuditModalUser(null);
    setAuditModalTab('actor');
    setUserAuditLogs([]);
    setUserAuditError(null);
    setUserAuditHasMore(false);
    setIsLoadingUserAudit(false);
  };

  const activeUsers = users.filter((u) => !u.deleted_at);
  const inactiveUsers = users.filter((u) => Boolean(u.deleted_at));
  const scopedUsers = userDirectoryTab === 'active' ? activeUsers : inactiveUsers;
  const activeFilterCount = filterRules.filter(isActiveFilterRule).length;
  const filtered = filterUsers(scopedUsers, search, filterRules);
  const sorted = sortUsers(filtered, sortField, sortDir);
  const paginated = paginateUsers(sorted, currentPage, pageSize);

  const createEmptyTextRule = (): UserFilterRule => ({
    id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    field: 'name',
    operator: 'contains',
    value: '',
  });

  const handleToggleFilterPanel = () => {
    setIsFilterPanelOpen((prev) => {
      const next = !prev;
      if (next && filterRules.length === 0) {
        setFilterRules([createEmptyTextRule()]);
      }
      return next;
    });
  };

  const handleAddFilterRule = () => {
    setFilterRules((prev) => [...prev, createEmptyTextRule()]);
  };

  const handleFilterFieldChange = (ruleId: string, nextField: UserFilterField) => {
    setFilterRules((prev) =>
      prev.map((rule) => {
        if (rule.id !== ruleId) return rule;
        if (nextField === 'role') {
          return { id: rule.id, field: 'role', operator: 'eq', value: 'admin' };
        }
        return {
          id: rule.id,
          field: nextField,
          operator: rule.field === 'role' ? 'contains' : rule.operator,
          value: rule.field === 'role' ? '' : rule.value,
        };
      })
    );
    setCurrentPage(1);
  };

  const handleFilterOperatorChange = (ruleId: string, nextOp: UserRoleOperator | UserTextOperator) => {
    setFilterRules((prev) =>
      prev.map((rule) => {
        if (rule.id !== ruleId) return rule;
        if (rule.field === 'role') {
          return { ...rule, operator: nextOp as UserRoleOperator };
        }
        return { ...rule, operator: nextOp as UserTextOperator };
      })
    );
    setCurrentPage(1);
  };

  const handleFilterValueChange = (ruleId: string, nextValue: string) => {
    setFilterRules((prev) =>
      prev.map((rule) => {
        if (rule.id !== ruleId) return rule;
        if (rule.field === 'role') {
          return { ...rule, value: nextValue as SystemRole };
        }
        return { ...rule, value: nextValue };
      })
    );
    setCurrentPage(1);
  };

  const handleRemoveFilterRule = (ruleId: string) => {
    setFilterRules((prev) => prev.filter((r) => r.id !== ruleId));
    setCurrentPage(1);
  };

  const handleClearAllFilters = () => {
    setSearch('');
    setFilterRules([]);
    setCurrentPage(1);
  };

  const handleToggleColumnSort = (field: UserSortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(
        field === 'created_at' ||
          field === 'deleted_at' ||
          field === 'role' ||
          field === 'last_login_at' ||
          field === 'last_token_refresh_at'
          ? 'desc'
          : 'asc',
      );
    }
    setCurrentPage(1);
  };

  const handleSortSelectChange = (encoded: string) => {
    const [field, dir] = encoded.split(':') as [UserSortField, SortDirection];
    if (field && (dir === 'asc' || dir === 'desc')) {
      setSortField(field);
      setSortDir(dir);
      setCurrentPage(1);
    }
  };

  const renderSortIcon = (field: UserSortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="h-3 w-3 text-zinc-600" />;
    }
    return sortDir === 'asc'
      ? <ArrowUp className="h-3 w-3 text-amber-400" />
      : <ArrowDown className="h-3 w-3 text-amber-400" />;
  };

  const buildPageNumbers = (page: number, totalPages: number): Array<number | 'ellipsis'> => {
    if (totalPages <= 5) {
      return Array.from({ length: totalPages }, (_, idx) => idx + 1);
    }
    const pages: Array<number | 'ellipsis'> = [1];
    const start = Math.max(2, page - 1);
    const end = Math.min(totalPages - 1, page + 1);
    if (start > 2) pages.push('ellipsis');
    for (let p = start; p <= end; p++) pages.push(p);
    if (end < totalPages - 1) pages.push('ellipsis');
    pages.push(totalPages);
    return pages;
  };

  if (!canReadUsers) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-zinc-400">
        {t('hub.users.accessDenied')}
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8 bg-zinc-950">
      <div className="max-w-5xl mx-auto space-y-6 animate-in fade-in duration-150">
        {/* Banner */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 sm:p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20 shrink-0">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-zinc-100">
                {canManageSystemSettings
                  ? t('hub.users.titleSuperadmin')
                  : canManageAllUsers
                  ? t('hub.users.titleUam')
                  : isAuditorReadOnly
                  ? t('hub.users.titleAuditor')
                  : t('hub.users.titleAdmin')}
              </h1>
              <p className="text-xs text-zinc-400 mt-0.5">
                {canManageSystemSettings
                  ? t('hub.users.subtitleSuperadmin')
                  : canManageAllUsers
                  ? t('hub.users.subtitleUam')
                  : isAuditorReadOnly
                  ? t('hub.users.subtitleAuditor')
                  : t('hub.users.subtitleAdmin')}
              </p>
            </div>
          </div>

          {canCreateUsers && (
            <button
              onClick={handleOpenProvision}
              className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400 transition shadow-md shadow-amber-500/20 shrink-0 self-start sm:self-auto"
            >
              <Plus className="h-4 w-4" />
              <span>{t('hub.users.provisionButton')}</span>
            </button>
          )}
        </div>

        {/* Directory Tabs & Controls */}
        <div className="flex items-center justify-between border-b border-zinc-800">
            <div className="flex items-center gap-5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setUserDirectoryTab('active');
                  setReactivateErrorMsg(null);
                  setCurrentPage(1);
                  if (sortField === 'deleted_at') {
                    setSortField('created_at');
                    setSortDir('desc');
                  }
                }}
                className={`flex items-center gap-2 border-b-2 pb-2.5 transition ${
                  userDirectoryTab === 'active'
                    ? 'border-amber-500 text-zinc-100'
                    : 'border-transparent text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <span>{t('hub.users.tabActive')}</span>
                <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-300">
                  {activeUsers.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setUserDirectoryTab('inactive');
                  setReactivateErrorMsg(null);
                  setCurrentPage(1);
                  if (sortField === 'last_login_at' || sortField === 'last_token_refresh_at') {
                    setSortField('created_at');
                    setSortDir('desc');
                  }
                }}
                className={`flex items-center gap-2 border-b-2 pb-2.5 transition ${
                  userDirectoryTab === 'inactive'
                    ? 'border-amber-500 text-zinc-100'
                    : 'border-transparent text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <span>{t('hub.users.tabInactive')}</span>
                <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-400">
                  {inactiveUsers.length}
                </span>
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-3">

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
              <div className="relative w-full sm:w-72">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                <input
                  type="text"
                  placeholder={
                    userDirectoryTab === 'active'
                      ? t('hub.users.searchActivePlaceholder')
                      : t('hub.users.searchInactivePlaceholder')
                  }
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 pl-9 pr-3 py-2 text-xs text-zinc-200 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={handleToggleFilterPanel}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  isFilterPanelOpen || activeFilterCount > 0
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                    : 'border-zinc-800 bg-zinc-900/90 text-zinc-300 hover:bg-zinc-800 hover:text-white'
                }`}
              >
                <Filter className="h-3.5 w-3.5" />
                <span>{t('hub.users.filtersButton')}</span>
                {activeFilterCount > 0 && (
                  <span className="rounded-full bg-amber-500 px-1.5 py-0.2 text-[10px] font-bold text-zinc-950">
                    {activeFilterCount}
                  </span>
                )}
              </button>

              <div className="flex items-center gap-2">
                <label htmlFor="user-directory-sort" className="text-[11px] font-medium text-zinc-400 whitespace-nowrap">
                  {t('hub.users.sortLabel')}
                </label>
                <select
                  id="user-directory-sort"
                  value={`${sortField}:${sortDir}`}
                  onChange={(e) => handleSortSelectChange(e.target.value)}
                  className="rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none"
                >
                  <option value="created_at:desc">{t('hub.users.sortNewest')}</option>
                  <option value="created_at:asc">{t('hub.users.sortOldest')}</option>
                  <option value="name:asc">{t('hub.users.sortNameAsc')}</option>
                  <option value="name:desc">{t('hub.users.sortNameDesc')}</option>
                  <option value="email:asc">{t('hub.users.sortEmailAsc')}</option>
                  <option value="email:desc">{t('hub.users.sortEmailDesc')}</option>
                  <option value="role:desc">{t('hub.users.sortRoleDesc')}</option>
                  <option value="role:asc">{t('hub.users.sortRoleAsc')}</option>
                  {userDirectoryTab === 'active' ? (
                    <>
                      <option value="last_login_at:desc">{t('hub.users.sortLastLoginDesc')}</option>
                      <option value="last_login_at:asc">{t('hub.users.sortLastLoginAsc')}</option>
                      <option value="last_token_refresh_at:desc">{t('hub.users.sortLastRefreshDesc')}</option>
                      <option value="last_token_refresh_at:asc">{t('hub.users.sortLastRefreshAsc')}</option>
                    </>
                  ) : (
                    <>
                      <option value="deleted_at:desc">{t('hub.users.sortDeactivatedDesc')}</option>
                      <option value="deleted_at:asc">{t('hub.users.sortDeactivatedAsc')}</option>
                    </>
                  )}
                </select>
              </div>
            </div>

            <div className="text-xs text-zinc-400 whitespace-nowrap">
              {activeFilterCount > 0 || search.trim()
                ? tRich(
                    'hub.users.matchingCount',
                    { matched: filtered.length, total: scopedUsers.length },
                    { count: (content) => <strong className="text-zinc-200">{content}</strong> }
                  )
                : tRich(
                    userDirectoryTab === 'active' ? 'hub.users.activeCount' : 'hub.users.inactiveCount',
                    { total: scopedUsers.length },
                    { count: (content) => <strong className="text-zinc-200">{content}</strong> }
                  )}
            </div>
          </div>

          {isFilterPanelOpen && (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3.5 sm:p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-zinc-200 flex items-center gap-2">
                  <Filter className="h-3.5 w-3.5 text-amber-400" />
                  <span>{t('hub.users.advancedFilters')}</span>
                  <span className="text-[11px] font-normal text-zinc-400">{t('hub.users.matchAllHint')}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAddFilterRule}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] font-semibold text-zinc-200 hover:bg-zinc-700 transition"
                  >
                    <Plus className="h-3 w-3" />
                    <span>{t('hub.users.addRule')}</span>
                  </button>
                  {(filterRules.length > 0 || search.trim() !== '') && (
                    <button
                      type="button"
                      onClick={handleClearAllFilters}
                      className="rounded-lg px-2 py-1 text-[11px] font-semibold text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition"
                    >
                      {t('hub.memberPicker.clearAll')}
                    </button>
                  )}
                </div>
              </div>

              {filterRules.length === 0 ? (
                <p className="text-[11px] text-zinc-500">
                  {t('hub.users.noRulesHint')}
                </p>
              ) : (
                <div className="space-y-2">
                  {filterRules.map((rule) => (
                    <div key={rule.id} className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <select
                        aria-label={t('hub.users.filterFieldAria')}
                        value={rule.field}
                        onChange={(e) => handleFilterFieldChange(rule.id, e.target.value as UserFilterField)}
                        className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none sm:w-32"
                      >
                        <option value="role">{t('hub.users.fieldRole')}</option>
                        <option value="name">{t('hub.users.fieldName')}</option>
                        <option value="email">{t('hub.users.fieldEmail')}</option>
                      </select>

                      <select
                        aria-label={t('hub.users.filterOperatorAria')}
                        value={rule.operator}
                        onChange={(e) => handleFilterOperatorChange(rule.id, e.target.value as UserRoleOperator | UserTextOperator)}
                        className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none sm:w-36"
                      >
                        {rule.field === 'role' ? (
                          <>
                            <option value="eq">{t('hub.users.opEquals')}</option>
                            <option value="neq">{t('hub.users.opNotEquals')}</option>
                          </>
                        ) : (
                          <>
                            <option value="contains">{t('hub.users.opContains')}</option>
                            <option value="eq">{t('hub.users.opEquals')}</option>
                            <option value="starts_with">{t('hub.users.opStartsWith')}</option>
                          </>
                        )}
                      </select>

                      {rule.field === 'role' ? (
                        <select
                          aria-label={t('hub.users.filterRoleAria')}
                          value={rule.value}
                          onChange={(e) => handleFilterValueChange(rule.id, e.target.value)}
                          className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none"
                        >
                          <option value="user">{t('hub.roles.user')}</option>
                          <option value="admin">{t('hub.roles.admin')}</option>
                          <option value="auditor">{t('hub.roles.auditor')}</option>
                          <option value="access_manager">{t('hub.roles.accessManager')}</option>
                          <option value="superadmin">{t('hub.roles.superadmin')}</option>
                        </select>
                      ) : (
                        <input
                          type="text"
                          aria-label={t('hub.users.filterTextAria')}
                          placeholder={
                            rule.field === 'email'
                              ? t('hub.users.emailFilterPlaceholder')
                              : t('hub.users.nameFilterPlaceholder')
                          }
                          value={rule.value}
                          onChange={(e) => handleFilterValueChange(rule.id, e.target.value)}
                          className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
                        />
                      )}

                      <button
                        type="button"
                        onClick={() => handleRemoveFilterRule(rule.id)}
                        aria-label={t('hub.users.removeRuleAria')}
                        className="self-end sm:self-auto rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-rose-400 transition"
                        title={t('hub.users.removeRuleTitle')}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {reactivateErrorMsg && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
              {reactivateErrorMsg}
            </div>
          )}
        </div>

        {/* Users Table */}
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] sm:min-w-full text-left text-xs">
              <thead className="border-b border-zinc-800 bg-zinc-950/80 text-zinc-400 uppercase text-[10px] font-semibold">
                <tr>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => handleToggleColumnSort('name')}
                      className="inline-flex items-center gap-1 uppercase hover:text-zinc-200 transition"
                    >
                      <span>{t('hub.users.colUser')}</span>
                      {renderSortIcon('name')}
                    </button>
                  </th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => handleToggleColumnSort('email')}
                      className="inline-flex items-center gap-1 uppercase hover:text-zinc-200 transition"
                    >
                      <span>{t('hub.users.colEmail')}</span>
                      {renderSortIcon('email')}
                    </button>
                  </th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => handleToggleColumnSort('role')}
                      className="inline-flex items-center gap-1 uppercase hover:text-zinc-200 transition"
                    >
                      <span>{userDirectoryTab === 'active' ? t('hub.users.colSystemRole') : t('hub.users.colLastRole')}</span>
                      {renderSortIcon('role')}
                    </button>
                  </th>
                  {userDirectoryTab === 'active' ? (
                    <>
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => handleToggleColumnSort('last_login_at')}
                          className="inline-flex items-center gap-1 uppercase hover:text-zinc-200 transition"
                        >
                          <span>{t('hub.users.colLastLogin')}</span>
                          {renderSortIcon('last_login_at')}
                        </button>
                      </th>
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => handleToggleColumnSort('last_token_refresh_at')}
                          className="inline-flex items-center gap-1 uppercase hover:text-zinc-200 transition"
                        >
                          <span>{t('hub.users.colLastRefresh')}</span>
                          {renderSortIcon('last_token_refresh_at')}
                        </button>
                      </th>
                    </>
                  ) : (
                    <>
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => handleToggleColumnSort('deleted_at')}
                          className="inline-flex items-center gap-1 uppercase hover:text-zinc-200 transition"
                        >
                          <span>{t('hub.users.colDeactivatedAt')}</span>
                          {renderSortIcon('deleted_at')}
                        </button>
                      </th>
                      <th className="px-4 py-3">{t('hub.users.colDeactivatedBy')}</th>
                    </>
                  )}
                  <th className="px-4 py-3 text-right">{t('hub.users.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60 text-zinc-200">
                {isLoading ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-zinc-500">
                      <Loader2 className="h-4 w-4 animate-spin inline mr-2 text-amber-400" />
                      {t('hub.users.loading')}
                    </td>
                  </tr>
                ) : loadError ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-rose-400">
                      <div className="flex items-center justify-center gap-2">
                        <AlertCircle className="h-4 w-4 text-rose-400" />
                        <span>{loadError}</span>
                      </div>
                    </td>
                  </tr>
                ) : paginated.items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-zinc-500">
                      {userDirectoryTab === 'active'
                        ? t('hub.users.emptyActive')
                        : t('hub.users.emptyInactive')}
                    </td>
                  </tr>
                ) : (
                  paginated.items.map((u) => {
                    const canManageRow = canManageTargetUser(currentUser, u);
                    const isSelf = u.id === currentUser?.id;
                    const isExpanded = expandedUserIds.includes(u.id);
                    return (
                    <React.Fragment key={u.id}>
                    <tr
                      onClick={() => handleRowClick(u.id)}
                      className={`cursor-pointer transition ${
                        isExpanded ? 'bg-zinc-800/35' : 'hover:bg-zinc-800/30'
                      }`}
                    >
                      <td className="px-4 py-3 font-medium flex items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleExpandUser(u.id);
                          }}
                          aria-expanded={isExpanded}
                          aria-label={
                            isExpanded
                              ? t('hub.users.collapseRowAria', { name: u.name || u.email })
                              : t('hub.users.expandRowAria', { name: u.name || u.email })
                          }
                          className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 transition shrink-0"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5 text-amber-400" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <div className="h-7 w-7 rounded-full bg-zinc-800 flex items-center justify-center font-bold text-[11px] text-zinc-300 border border-zinc-700/50 shrink-0">
                          {u.name ? u.name[0].toUpperCase() : 'U'}
                        </div>
                        <span>{u.name}</span>
                      </td>
                      <td className="px-4 py-3 text-zinc-400">{u.email}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center whitespace-nowrap rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                            u.role === 'superadmin'
                              ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                              : u.role === 'access_manager'
                              ? 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/20'
                              : u.role === 'auditor'
                              ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                              : u.role === 'admin'
                              ? 'bg-sky-500/10 text-sky-400 border border-sky-500/20'
                              : 'bg-zinc-800 text-zinc-300'
                          }`}
                        >
                          {u.role === 'access_manager' ? t('hub.users.roleAccessManagerLower') : u.role}
                        </span>
                      </td>
                      {userDirectoryTab === 'active' ? (
                        <>
                          <td className="px-4 py-3 text-zinc-400 text-[11px] whitespace-nowrap">
                            {u.last_login_at ? formatDateTimeOrFallback(u.last_login_at) : '—'}
                          </td>
                          <td className="px-4 py-3 text-zinc-400 text-[11px] whitespace-nowrap">
                            {u.last_token_refresh_at ? formatDateTimeOrFallback(u.last_token_refresh_at) : '—'}
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="px-4 py-3 text-zinc-400 text-[11px]">
                            {u.deleted_at ? formatDateTimeOrFallback(u.deleted_at) : '—'}
                          </td>
                          <td className="px-4 py-3 text-zinc-400 text-[11px]">
                            {u.deleted_by_name
                              ? u.deleted_by_email
                                ? `${u.deleted_by_name} [${u.deleted_by_email}]`
                                : u.deleted_by_name
                              : u.deleted_by || '—'}
                          </td>
                        </>
                      )}
                      <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        {userDirectoryTab === 'active' ? (
                          <div className="flex items-center justify-end gap-2">
                            <button
                              onClick={() => handleOpenEditUser(u)}
                              disabled={!canManageRow}
                              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 hover:text-white hover:border-sky-500/40 transition disabled:opacity-40 disabled:cursor-not-allowed"
                              title={
                                canManageRow
                                  ? t('hub.users.editTitleAllowed')
                                  : u.role === 'superadmin'
                                  ? t('hub.users.editTitleSuperadminOnly')
                                  : u.role === 'auditor'
                                  ? t('hub.users.editTitleAuditorOnly')
                                  : t('hub.users.editTitleManagerRequired')
                              }
                            >
                              <Pencil className="h-3.5 w-3.5 text-sky-400" />
                              <span>{t('hub.users.editButton')}</span>
                            </button>

                            {isSelf || !canManageRow ? (
                              <button
                                disabled
                                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-800/40 bg-zinc-900/30 px-2.5 py-1 text-xs font-semibold text-zinc-600 cursor-not-allowed"
                                title={
                                  isSelf
                                    ? t('hub.users.deactivateTitleSelf')
                                    : u.role === 'superadmin'
                                    ? t('hub.users.deactivateTitleSuperadminOnly')
                                    : u.role === 'auditor'
                                    ? t('hub.users.deactivateTitleAuditorOnly')
                                    : t('hub.users.deactivateTitleManagerRequired')
                                }
                              >
                                <UserX className="h-3.5 w-3.5" />
                                <span>{t('hub.users.deactivateButton')}</span>
                              </button>
                            ) : (
                              <button
                                onClick={() => handleOpenDeleteUser(u)}
                                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs font-semibold text-rose-400 hover:bg-rose-500/10 hover:border-rose-500/40 hover:text-rose-300 transition"
                                title={t('hub.users.deactivateTitleAllowed')}
                              >
                                <UserX className="h-3.5 w-3.5" />
                                <span>{t('hub.users.deactivateButton')}</span>
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center justify-end">
                            <button
                              type="button"
                              disabled={reactivatingUserId === u.id || !canManageRow}
                              onClick={() => void handleReactivateUser(u)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs font-semibold text-emerald-400 hover:bg-emerald-500/10 hover:border-emerald-500/40 hover:text-emerald-300 transition disabled:opacity-40 disabled:cursor-not-allowed"
                              title={
                                canManageRow
                                  ? t('hub.users.reactivateTitleAllowed')
                                  : u.role === 'superadmin'
                                  ? t('hub.users.reactivateTitleSuperadminOnly')
                                  : u.role === 'auditor'
                                  ? t('hub.users.reactivateTitleAuditorOnly')
                                  : t('hub.users.reactivateTitleManagerRequired')
                              }
                            >
                              {reactivatingUserId === u.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <RotateCcw className="h-3.5 w-3.5" />
                              )}
                              <span>{t('hub.users.reactivateButton')}</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                    {isExpanded &&
                      renderUserDetailRow({
                        user: u,
                        colSpan: 6,
                        copiedUserId,
                        canViewAuditLogs,
                        onCopyUserId: handleCopyUserId,
                        onOpenMemberships: handleOpenMembershipsModal,
                        onOpenAuditLogs: handleOpenAuditModal,
                      })}
                    </React.Fragment>
                  );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          {!isLoading && !loadError && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-zinc-800/80 bg-zinc-950/60 px-4 py-3 text-xs text-zinc-400">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <label htmlFor="user-directory-page-size" className="text-[11px] text-zinc-400">
                    {t('hub.users.rowsPerPage')}
                  </label>
                  <select
                    id="user-directory-page-size"
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setCurrentPage(1);
                    }}
                    className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none"
                  >
                    {USER_PAGE_SIZE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <span className="text-[11px] text-zinc-400">
                  {paginated.totalItems === 0
                    ? t('hub.users.showingZero')
                    : t('hub.users.showingRange', {
                        start: paginated.startIndex,
                        end: paginated.endIndex,
                        total: paginated.totalItems,
                      })}
                </span>
              </div>

              <div className="flex items-center gap-1 self-end sm:self-auto">
                <button
                  type="button"
                  disabled={paginated.page <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  aria-label={t('hub.users.prevAria')}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 hover:text-white transition disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>{t('hub.users.prevButton')}</span>
                </button>

                {buildPageNumbers(paginated.page, paginated.totalPages).map((entry, idx) =>
                  entry === 'ellipsis' ? (
                    <span key={`ellipsis-${idx}`} className="px-1.5 text-zinc-500">
                      …
                    </span>
                  ) : (
                    <button
                      key={entry}
                      type="button"
                      onClick={() => setCurrentPage(entry)}
                      className={`min-w-[28px] rounded-lg border px-2 py-1 text-xs font-semibold transition ${
                        entry === paginated.page
                          ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                      }`}
                    >
                      {entry}
                    </button>
                  )
                )}

                <button
                  type="button"
                  disabled={paginated.page >= paginated.totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(paginated.totalPages, p + 1))}
                  aria-label={t('hub.users.nextAria')}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 hover:text-white transition disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <span>{t('hub.users.nextButton')}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
            </div>
      </div>

      {/* Provision User Modal */}
      {renderHubModal({
        isOpen: isProvisionOpen,
        onClose: handleCloseProvision,
        disableBackdropClose: isProvisioning,
        title: t('hub.users.provisionModalTitle'),
        icon: <UserCheck className="h-5 w-5 text-amber-400" />,
        children: (
          <>
            {errorMsg && (
              <div className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleProvision} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  {t('account.editProfile.displayNameLabel')}
                </label>
                <input
                  type="text"
                  required
                  placeholder={t('hub.users.provisionNamePlaceholder')}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  {t('account.cloudAuth.emailLabel')}
                </label>
                <input
                  type="email"
                  required
                  placeholder={t('account.cloudAuth.emailPlaceholder')}
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  {t('account.cloudAuth.passwordLabel')}
                </label>
                <div className="relative">
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    placeholder={t('account.cloudAuth.passwordPlaceholder')}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-3 pr-10 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    className="absolute right-3 top-2.5 text-zinc-500 hover:text-zinc-300 transition"
                    title={showNewPassword ? t('account.cloudAuth.hidePassword') : t('account.cloudAuth.showPassword')}
                    aria-label={showNewPassword ? t('account.cloudAuth.hidePassword') : t('account.cloudAuth.showPassword')}
                  >
                    {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  {t('hub.users.colSystemRole')}
                </label>
                <select
                  value={canManageAllUsers ? newRole : 'user'}
                  disabled={!canManageAllUsers}
                  onChange={(e) => setNewRole(e.target.value as SystemRole)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <option value="user">{t('hub.users.roleOptionUser')}</option>
                  {canManageAllUsers && (
                    <>
                      <option value="admin">{t('hub.users.roleOptionAdmin')}</option>
                      <option value="access_manager">{t('hub.users.roleOptionAccessManager')}</option>
                      {canManageSuperadminAccounts && (
                        <>
                          <option value="auditor">{t('hub.users.roleOptionAuditor')}</option>
                          <option value="superadmin">{t('hub.users.roleOptionSuperadmin')}</option>
                        </>
                      )}
                    </>
                  )}
                </select>
                {!canManageAllUsers && (
                  <p className="mt-1 text-[11px] text-zinc-500">
                    {t('hub.users.adminProvisionHint')}
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleCloseProvision}
                  className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900"
                >
                  {t('common.actions.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isProvisioning}
                  className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 transition shadow-md disabled:opacity-50"
                >
                  {isProvisioning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t('hub.users.provisionSubmit')}
                </button>
              </div>
            </form>
          </>
        ),
      })}

      {/* Unified Edit User Modal (Profile | Password | Role) */}
      {editingUser && canManageTargetUser(currentUser, editingUser) && (() => {
        const isEditingBusy = isUpdatingUser || isResetting || isUpdatingRole;
        const canChangeThisUsersRole = canManageAllUsers && editingUser.id !== currentUser?.id;
        return renderHubModal({
          isOpen: true,
          onClose: handleCloseEditUser,
          disableBackdropClose: isEditingBusy,
          disableCloseButton: isEditingBusy,
          title: t('hub.users.editModalTitle'),
          icon: <Pencil className="h-5 w-5 text-sky-400" />,
          children: (
            <>

              {/* Target user summary */}
              <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold text-zinc-200 text-sm truncate">{editingUser.name}</div>
                  <div className="text-zinc-400 text-[11px] truncate">{editingUser.email}</div>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center whitespace-nowrap rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                    editingUser.role === 'superadmin'
                      ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                      : editingUser.role === 'access_manager'
                      ? 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/20'
                      : editingUser.role === 'auditor'
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                      : editingUser.role === 'admin'
                      ? 'bg-sky-500/10 text-sky-400 border border-sky-500/20'
                      : 'bg-zinc-800 text-zinc-300'
                  }`}
                >
                  {editingUser.role === 'access_manager'
                    ? t('hub.users.roleAccessManagerLower')
                    : editingUser.role}
                </span>
              </div>

              {/* Modal Section Tabs */}
              <div className="mb-4 flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900/60 p-1 text-xs font-semibold">
                <button
                  type="button"
                  disabled={isEditingBusy}
                  onClick={() => setEditModalTab('profile')}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 transition ${
                    editModalTab === 'profile'
                      ? 'bg-zinc-800 text-white shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Pencil className="h-3.5 w-3.5 text-sky-400" />
                  <span>{t('hub.account.profileTab')}</span>
                </button>
                <button
                  type="button"
                  disabled={isEditingBusy}
                  onClick={() => setEditModalTab('password')}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 transition ${
                    editModalTab === 'password'
                      ? 'bg-zinc-800 text-white shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <KeyRound className="h-3.5 w-3.5 text-amber-400" />
                  <span>{t('hub.account.passwordTab')}</span>
                </button>
                {canChangeThisUsersRole && (
                  <button
                    type="button"
                    disabled={isEditingBusy}
                    onClick={() => setEditModalTab('role')}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 transition ${
                      editModalTab === 'role'
                        ? 'bg-zinc-800 text-white shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Shield className="h-3.5 w-3.5 text-indigo-400" />
                    <span>{t('hub.users.roleTab')}</span>
                  </button>
                )}
              </div>

              {editModalTab === 'profile' && (
                <>
                  {editErrorMsg && (
                    <div className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                      {editErrorMsg}
                    </div>
                  )}

                  <form onSubmit={handleUpdateUser} className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-zinc-300 mb-1">
                        {t('account.cloudAuth.emailLabel')}
                      </label>
                      <input
                        type="email"
                        value={editingUser.email}
                        disabled
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2 text-xs text-zinc-500 cursor-not-allowed"
                      />
                      <p className="mt-1 text-[11px] text-zinc-500">{t('account.editProfile.emailImmutable')}</p>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-zinc-300 mb-1">
                        {t('account.editProfile.displayNameLabel')}
                      </label>
                      <input
                        type="text"
                        required
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        placeholder={t('hub.users.editNamePlaceholder')}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
                      />
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={handleCloseEditUser}
                        disabled={isEditingBusy}
                        className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900 disabled:opacity-50"
                      >
                        {t('common.actions.cancel')}
                      </button>
                      <button
                        type="submit"
                        disabled={isUpdatingUser || !editName.trim()}
                        className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-md disabled:opacity-50"
                      >
                        {isUpdatingUser ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>{t('account.actions.saving')}</span>
                          </>
                        ) : (
                          <span>{t('account.actions.saveChanges')}</span>
                        )}
                      </button>
                    </div>
                  </form>
                </>
              )}

              {editModalTab === 'password' && (
                <>
                  {resetErrorMsg && (
                    <div className="mb-4 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                      <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                      <span>{resetErrorMsg}</span>
                    </div>
                  )}

                  {resetSuccessMsg && (
                    <div className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-300">
                      <UserCheck className="h-4 w-4 shrink-0 text-emerald-400" />
                      <span>{resetSuccessMsg}</span>
                    </div>
                  )}

                  <form onSubmit={handleResetPassword} className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-zinc-300 mb-1">
                        {t('account.changePassword.newLabel')}
                      </label>
                      <div className="relative">
                        <input
                          type={showResetPassword ? 'text' : 'password'}
                          required
                          minLength={8}
                          placeholder={t('account.cloudAuth.passwordPlaceholder')}
                          value={resetPassword}
                          onChange={(e) => setResetPassword(e.target.value)}
                          className="w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-3 pr-10 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowResetPassword(!showResetPassword)}
                          className="absolute right-3 top-2.5 text-zinc-500 hover:text-zinc-300 transition"
                          title={showResetPassword ? t('account.cloudAuth.hidePassword') : t('account.cloudAuth.showPassword')}
                          aria-label={showResetPassword ? t('account.cloudAuth.hidePassword') : t('account.cloudAuth.showPassword')}
                        >
                          {showResetPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      <p className="text-[11px] text-zinc-500 mt-1.5">
                        {t('hub.users.adminPasswordResetHint')}
                      </p>
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={handleCloseEditUser}
                        disabled={isEditingBusy}
                        className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900 disabled:opacity-50"
                      >
                        {t('common.actions.cancel')}
                      </button>
                      <button
                        type="submit"
                        disabled={isResetting || resetPassword.length < 8}
                        className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 transition shadow-md shadow-amber-500/20 disabled:opacity-50"
                      >
                        {isResetting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t('account.changePassword.updateButton')}
                      </button>
                    </div>
                  </form>
                </>
              )}

              {editModalTab === 'role' && canChangeThisUsersRole && (
                <>
                  {roleErrorMsg && (
                    <div className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                      {roleErrorMsg}
                    </div>
                  )}

                  <form onSubmit={handleUpdateUserRole} className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-zinc-300 mb-1">
                        {t('hub.users.colSystemRole')}
                      </label>
                      <select
                        value={targetRole}
                        onChange={(e) => setTargetRole(e.target.value as SystemRole)}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
                      >
                        <option value="user">{t('hub.users.roleOptionUser')}</option>
                        <option value="admin">{t('hub.users.roleOptionAdmin')}</option>
                        <option value="access_manager">{t('hub.users.roleOptionAccessManager')}</option>
                        {canManageSuperadminAccounts && (
                          <>
                            <option value="auditor">{t('hub.users.roleOptionAuditor')}</option>
                            <option value="superadmin">{t('hub.users.roleOptionSuperadmin')}</option>
                          </>
                        )}
                      </select>
                      <p className="mt-1.5 text-[11px] text-zinc-500">
                        {t('hub.users.roleChangeSessionHint')}
                      </p>
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={handleCloseEditUser}
                        disabled={isEditingBusy}
                        className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900 disabled:opacity-50"
                      >
                        {t('common.actions.cancel')}
                      </button>
                      <button
                        type="submit"
                        disabled={isUpdatingRole || targetRole === editingUser.role}
                        className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 transition shadow-md disabled:opacity-50"
                      >
                        {isUpdatingRole ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t('hub.users.saveRoleButton')}
                      </button>
                    </div>
                  </form>
                </>
              )}
            </>
          ),
        });
      })()}

      {/* Deactivate User Confirmation Modal */}
      {renderHubModal({
        isOpen: !!userToDelete,
        onClose: handleCloseDeleteUser,
        disableBackdropClose: isDeletingUser,
        disableCloseButton: isDeletingUser,
        title: t('hub.users.deactivateModalTitle'),
        icon: (
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/10 text-rose-400 border border-rose-500/20">
            <AlertTriangle className="h-4 w-4" />
          </div>
        ),
        children: userToDelete && (
          <>
            {deleteErrorMsg && (
              <div className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                {deleteErrorMsg}
              </div>
            )}

            <p className="text-xs text-zinc-300 leading-relaxed mb-4">
              {tRich(
                'hub.users.deactivatePrompt',
                { name: userToDelete.name, email: userToDelete.email },
                { name: (content) => <strong className="text-white font-semibold">{content}</strong> }
              )}
            </p>

            <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-3 text-[11px] text-zinc-400 space-y-1.5 mb-5">
              <div className="font-semibold text-rose-300 flex items-center gap-1.5">
                <AlertCircle className="h-3.5 w-3.5" />
                <span>{t('hub.users.deactivateConsequencesHeading')}</span>
              </div>
              <ul className="list-disc pl-4 space-y-0.5 text-zinc-400">
                <li>{t('hub.users.deactivateBulletSessions')}</li>
                <li>{t('hub.users.deactivateBulletMemberships')}</li>
                <li>{t('hub.users.deactivateBulletPreserved')}</li>
              </ul>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isDeletingUser}
                onClick={handleCloseDeleteUser}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition"
              >
                {t('common.actions.cancel')}
              </button>
              <button
                type="button"
                disabled={isDeletingUser}
                onClick={handleConfirmDelete}
                className="flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 transition shadow-md shadow-rose-600/20 disabled:opacity-50"
              >
                {isDeletingUser ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>{t('hub.users.deactivating')}</span>
                  </>
                ) : (
                  <>
                    <UserX className="h-3.5 w-3.5" />
                    <span>{t('hub.users.deactivateConfirmButton')}</span>
                  </>
                )}
              </button>
            </div>
          </>
        ),
      })}

      {/* User Memberships Inspection Modal */}
      {renderUserMembershipsModal({
        user: membershipsModalUser,
        data: membershipsData,
        isLoading: isLoadingMemberships,
        error: membershipsError,
        expandedKeys: expandedMembershipKeys,
        onToggleExpandKey: handleToggleMembershipExpandKey,
        onClose: handleCloseMembershipsModal,
        onRetry: () => {
          if (membershipsModalUser) {
            void loadUserMemberships(membershipsModalUser);
          }
        },
      })}

      {/* User Audit Logs Inspection Modal */}
      {canViewAuditLogs &&
        renderUserAuditLogsModal({
          user: auditModalUser,
          activeTab: auditModalTab,
          logs: userAuditLogs,
          isLoading: isLoadingUserAudit,
          hasMore: userAuditHasMore,
          error: userAuditError,
          onTabChange: handleAuditModalTabChange,
          onRefresh: () => {
            if (auditModalUser) {
              void loadUserAuditLogs(auditModalUser, auditModalTab, false);
            }
          },
          onLoadMore: () => {
            if (auditModalUser && userAuditHasMore && !isLoadingUserAudit) {
              void loadUserAuditLogs(auditModalUser, auditModalTab, true);
            }
          },
          onClose: handleCloseAuditModal,
        })}
    </div>
  );
};
