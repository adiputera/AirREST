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
  Save,
  Pencil,
  Shield,
  Filter,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useHubStore } from '../store/useHubStore';
import { apiListAllUsers, apiProvisionUser, apiUpdateUser, apiUpdateUserRole, apiResetUserPassword, apiDeleteUser, apiReactivateUser, apiGetFeaturePolicy, apiUpdateFeaturePolicy } from '../lib/api';
import { FeatureFlags, FeaturePolicy, SystemRole, User } from '../types';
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

export const SuperadminView: React.FC = () => {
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
  const [featurePolicy, setFeaturePolicy] = useState<FeaturePolicy | null>(null);
  const [featureFlags, setFeatureFlags] = useState<FeatureFlags | null>(null);
  const [featurePolicyError, setFeaturePolicyError] = useState<string | null>(null);
  const [isLoadingFeaturePolicy, setIsLoadingFeaturePolicy] = useState(false);
  const [isSavingFeaturePolicy, setIsSavingFeaturePolicy] = useState(false);

  const resetTimerRef = useRef<NodeJS.Timeout | number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current as any);
      }
    };
  }, []);

  const isAuthenticated = Boolean(token);
  const canReadUsers = hasSystemCapability(currentUser, 'users:read');
  const canCreateUsers = hasSystemCapability(currentUser, 'users:create');
  const canManageAllUsers = hasSystemCapability(currentUser, 'users:manage_all');
  const canReadFeaturePolicy = hasSystemCapability(currentUser, 'feature_policy:read');
  const canManageSystemSettings = hasSystemCapability(currentUser, 'system:settings');
  const canManageSuperadminAccounts = currentUser?.role === 'superadmin' || canManageSystemSettings;
  const isAuditorReadOnly = !canCreateUsers && !canManageAllUsers && hasSystemCapability(currentUser, 'users:read_all');
  const usersLoadSeqRef = useRef(0);
  const policyLoadSeqRef = useRef(0);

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
    } catch (err: any) {
      if (seq !== usersLoadSeqRef.current) return;
      setLoadError(err.message || 'Failed to list users');
    } finally {
      if (seq === usersLoadSeqRef.current) {
        setIsLoading(false);
      }
    }
  };

  const loadFeaturePolicy = async (clearError = true) => {
    const seq = ++policyLoadSeqRef.current;
    const live = useHubStore.getState();
    if (!live.token || !hasSystemCapability(live.user, 'feature_policy:read')) return;
    setIsLoadingFeaturePolicy(true);
    if (clearError) setFeaturePolicyError(null);
    try {
      const policy = await apiGetFeaturePolicy(apiUrl, live.token, live.refreshToken || undefined);
      if (seq !== policyLoadSeqRef.current) return;
      setFeaturePolicy(policy);
      setFeatureFlags(policy.flags);
    } catch (err: unknown) {
      if (seq !== policyLoadSeqRef.current) return;
      setFeaturePolicyError(err instanceof Error ? err.message : 'Failed to load feature controls');
    } finally {
      if (seq === policyLoadSeqRef.current) {
        setIsLoadingFeaturePolicy(false);
      }
    }
  };

  useEffect(() => {
    if (isAuthenticated && canReadUsers) {
      loadUsers();
    }
    if (isAuthenticated && canReadFeaturePolicy) {
      loadFeaturePolicy();
    }
  }, [apiUrl, isAuthenticated, currentUser?.id, currentUser?.role, canReadUsers, canReadFeaturePolicy]);

  const saveFeaturePolicy = async () => {
    if (!token || !featurePolicy || !featureFlags || !canManageSystemSettings) return;
    setIsSavingFeaturePolicy(true);
    setFeaturePolicyError(null);
    try {
      const policy = await apiUpdateFeaturePolicy(apiUrl, token, featurePolicy.revision, featureFlags, refreshToken || undefined);
      setFeaturePolicy(policy);
      setFeatureFlags(policy.flags);
    } catch (err: any) {
      if (err?.status === 409 && err?.data) {
        setFeaturePolicy(err.data);
        if (err.data.flags) setFeatureFlags(err.data.flags);
        setFeaturePolicyError('Conflict: Feature policy was modified by another administrator. Form refreshed with latest revision.');
      } else {
        setFeaturePolicyError(err instanceof Error ? err.message : 'Failed to save feature controls');
      }
    } finally {
      setIsSavingFeaturePolicy(false);
    }
  };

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
    } catch (err: any) {
      setErrorMsg(err.message || 'Provisioning failed');
    } finally {
      setIsProvisioning(false);
    }
  };

  const handleOpenEditUser = (u: User, initialTab: 'profile' | 'password' | 'role' = 'profile') => {
    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current as any);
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
    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current as any);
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
      setEditErrorMsg('Display name is required');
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
    } catch (err: any) {
      setEditErrorMsg(err.message || 'Failed to update user');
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
      setResetSuccessMsg(`Password for ${editingUser.email} has been updated. All of their sessions are signed out.`);
      setResetPassword('');
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current as any);
      }
      resetTimerRef.current = setTimeout(() => {
        handleCloseEditUser();
      }, 1500);
    } catch (err: any) {
      setResetErrorMsg(err.message || 'Failed to reset password');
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
    } catch (err: any) {
      setRoleErrorMsg(err?.message || 'Failed to update user role');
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
    } catch (err: any) {
      setDeleteErrorMsg(err.message || 'Failed to deactivate user');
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
    } catch (err: any) {
      setReactivateErrorMsg(err?.message || 'Failed to reactivate user');
    } finally {
      setReactivatingUserId(null);
    }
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
        Access Denied: Administrator privileges required.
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
                  ? 'Superadmin System Console'
                  : canManageAllUsers
                  ? 'User & Access Management Console'
                  : isAuditorReadOnly
                  ? 'Compliance User Directory'
                  : 'User Administration Console'}
              </h1>
              <p className="text-xs text-zinc-400 mt-0.5">
                {canManageSystemSettings
                  ? 'System-wide user administration, account provisioning, and global role management.'
                  : canManageAllUsers
                  ? 'Full user & access management across all non-superadmin and non-auditor users, teams, and projects.'
                  : isAuditorReadOnly
                  ? 'Read-only system user directory and global feature controls for security & compliance auditing.'
                  : 'Provision standard user accounts and view users across your teams. Profile edits and password resets are managed by an Access Manager or Superadmin.'}
              </p>
            </div>
          </div>

          {canCreateUsers && (
            <button
              onClick={handleOpenProvision}
              className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400 transition shadow-md shadow-amber-500/20 shrink-0 self-start sm:self-auto"
            >
              <Plus className="h-4 w-4" />
              <span>Provision New User</span>
            </button>
          )}
        </div>

        {canReadFeaturePolicy && (
          <section className="rounded-2xl border border-sky-500/20 bg-sky-500/5 p-4 sm:p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-zinc-100">Global Feature Controls</h2>
                  {!canManageSystemSettings && (
                    <span className="rounded bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-400 border border-emerald-500/20">
                      Read-Only
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-zinc-400">Applies to every cloud workspace, team, and project. Role permissions still apply.</p>
              </div>
              {canManageSystemSettings && (
                <button
                  type="button"
                  onClick={() => void saveFeaturePolicy()}
                  disabled={!featurePolicy || !featureFlags || isLoadingFeaturePolicy || isSavingFeaturePolicy}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50 shrink-0 self-start sm:self-auto"
                >
                  {isSavingFeaturePolicy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  Save controls
                </button>
              )}
            </div>

            {featurePolicyError && <p className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">{featurePolicyError}</p>}
            {isLoadingFeaturePolicy ? (
              <p className="mt-4 text-xs text-zinc-400"><Loader2 className="mr-2 inline h-3.5 w-3.5 animate-spin" />Loading feature controls…</p>
            ) : featureFlags ? (
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {([
                  ['collection.move', 'Move Collection', 'Allow moving cloud collections between eligible scopes.'],
                  ['collection.delete', 'Delete Collection', 'Allow deleting cloud collections, including sync deletions.'],
                  ['collection.export', 'Export Collection', 'Allow supported clients to export cloud collections.'],
                ] as const).map(([key, label, description]) => (
                  <label key={key} className={`flex items-start justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 ${canManageSystemSettings ? 'cursor-pointer' : 'cursor-default opacity-80'}`}>
                    <span>
                      <span className="block text-xs font-semibold text-zinc-200">{label}</span>
                      <span className="mt-1 block text-[11px] leading-relaxed text-zinc-500">{description}</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={featureFlags[key]}
                      disabled={!canManageSystemSettings}
                      onChange={(event) => setFeatureFlags((current) => current ? { ...current, [key]: event.target.checked } : current)}
                      className="mt-0.5 h-4 w-4 accent-sky-500 disabled:cursor-not-allowed"
                    />
                  </label>
                ))}
              </div>
            ) : null}
            {featurePolicy && <p className="mt-3 text-[11px] text-zinc-500">Policy revision {featurePolicy.revision} · last updated {formatDateTimeOrFallback(featurePolicy.updated_at)}</p>}
          </section>
        )}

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
                <span>Active Users</span>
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
                <span>Inactive Users</span>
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
                  placeholder={userDirectoryTab === 'active' ? 'Search active users...' : 'Search inactive users...'}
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
                <span>Filters</span>
                {activeFilterCount > 0 && (
                  <span className="rounded-full bg-amber-500 px-1.5 py-0.2 text-[10px] font-bold text-zinc-950">
                    {activeFilterCount}
                  </span>
                )}
              </button>

              <div className="flex items-center gap-2">
                <label htmlFor="user-directory-sort" className="text-[11px] font-medium text-zinc-400 whitespace-nowrap">
                  Sort:
                </label>
                <select
                  id="user-directory-sort"
                  value={`${sortField}:${sortDir}`}
                  onChange={(e) => handleSortSelectChange(e.target.value)}
                  className="rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none"
                >
                  <option value="created_at:desc">Newest created</option>
                  <option value="created_at:asc">Oldest created</option>
                  <option value="name:asc">Name (A–Z)</option>
                  <option value="name:desc">Name (Z–A)</option>
                  <option value="email:asc">Email (A–Z)</option>
                  <option value="email:desc">Email (Z–A)</option>
                  <option value="role:desc">Role (Highest first)</option>
                  <option value="role:asc">Role (Lowest first)</option>
                  {userDirectoryTab === 'active' ? (
                    <>
                      <option value="last_login_at:desc">Most recent login</option>
                      <option value="last_login_at:asc">Oldest / never logged in</option>
                      <option value="last_token_refresh_at:desc">Most recent token refresh</option>
                      <option value="last_token_refresh_at:asc">Oldest / never refreshed</option>
                    </>
                  ) : (
                    <>
                      <option value="deleted_at:desc">Recently deactivated</option>
                      <option value="deleted_at:asc">Oldest deactivated</option>
                    </>
                  )}
                </select>
              </div>
            </div>

            <div className="text-xs text-zinc-400 whitespace-nowrap">
              {activeFilterCount > 0 || search.trim() ? (
                <>
                  Matching: <strong className="text-zinc-200">{filtered.length}</strong> / {scopedUsers.length}
                </>
              ) : (
                <>
                  {userDirectoryTab === 'active' ? 'Active' : 'Inactive'} Users:{' '}
                  <strong className="text-zinc-200">{scopedUsers.length}</strong>
                </>
              )}
            </div>
          </div>

          {isFilterPanelOpen && (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3.5 sm:p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-zinc-200 flex items-center gap-2">
                  <Filter className="h-3.5 w-3.5 text-amber-400" />
                  <span>Advanced Filters</span>
                  <span className="text-[11px] font-normal text-zinc-400">(match all conditions)</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAddFilterRule}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] font-semibold text-zinc-200 hover:bg-zinc-700 transition"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Add rule</span>
                  </button>
                  {(filterRules.length > 0 || search.trim() !== '') && (
                    <button
                      type="button"
                      onClick={handleClearAllFilters}
                      className="rounded-lg px-2 py-1 text-[11px] font-semibold text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition"
                    >
                      Clear all
                    </button>
                  )}
                </div>
              </div>

              {filterRules.length === 0 ? (
                <p className="text-[11px] text-zinc-500">
                  No filter rules added. Click &ldquo;Add rule&rdquo; to filter by role, name, or email.
                </p>
              ) : (
                <div className="space-y-2">
                  {filterRules.map((rule) => (
                    <div key={rule.id} className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <select
                        aria-label="Filter field"
                        value={rule.field}
                        onChange={(e) => handleFilterFieldChange(rule.id, e.target.value as UserFilterField)}
                        className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none sm:w-32"
                      >
                        <option value="role">Role</option>
                        <option value="name">Name</option>
                        <option value="email">Email</option>
                      </select>

                      <select
                        aria-label="Filter operator"
                        value={rule.operator}
                        onChange={(e) => handleFilterOperatorChange(rule.id, e.target.value as UserRoleOperator | UserTextOperator)}
                        className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none sm:w-36"
                      >
                        {rule.field === 'role' ? (
                          <>
                            <option value="eq">Equals</option>
                            <option value="neq">Not equals</option>
                          </>
                        ) : (
                          <>
                            <option value="contains">Contains</option>
                            <option value="eq">Equals</option>
                            <option value="starts_with">Starts with</option>
                          </>
                        )}
                      </select>

                      {rule.field === 'role' ? (
                        <select
                          aria-label="Filter role value"
                          value={rule.value}
                          onChange={(e) => handleFilterValueChange(rule.id, e.target.value)}
                          className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none"
                        >
                          <option value="user">User</option>
                          <option value="admin">Admin</option>
                          <option value="auditor">Auditor</option>
                          <option value="access_manager">Access Manager</option>
                          <option value="superadmin">Superadmin</option>
                        </select>
                      ) : (
                        <input
                          type="text"
                          aria-label="Filter text value"
                          placeholder={rule.field === 'email' ? 'e.g. @example.com' : 'e.g. Alice'}
                          value={rule.value}
                          onChange={(e) => handleFilterValueChange(rule.id, e.target.value)}
                          className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
                        />
                      )}

                      <button
                        type="button"
                        onClick={() => handleRemoveFilterRule(rule.id)}
                        aria-label="Remove filter rule"
                        className="self-end sm:self-auto rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-rose-400 transition"
                        title="Remove rule"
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
                      <span>User</span>
                      {renderSortIcon('name')}
                    </button>
                  </th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => handleToggleColumnSort('email')}
                      className="inline-flex items-center gap-1 uppercase hover:text-zinc-200 transition"
                    >
                      <span>Email Address</span>
                      {renderSortIcon('email')}
                    </button>
                  </th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => handleToggleColumnSort('role')}
                      className="inline-flex items-center gap-1 uppercase hover:text-zinc-200 transition"
                    >
                      <span>{userDirectoryTab === 'active' ? 'System Role' : 'Last Role'}</span>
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
                          <span>Last Login</span>
                          {renderSortIcon('last_login_at')}
                        </button>
                      </th>
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => handleToggleColumnSort('last_token_refresh_at')}
                          className="inline-flex items-center gap-1 uppercase hover:text-zinc-200 transition"
                        >
                          <span>Last Token Refresh</span>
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
                          <span>Deactivated At</span>
                          {renderSortIcon('deleted_at')}
                        </button>
                      </th>
                      <th className="px-4 py-3">Deactivated By</th>
                    </>
                  )}
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60 text-zinc-200">
                {isLoading ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-zinc-500">
                      <Loader2 className="h-4 w-4 animate-spin inline mr-2 text-amber-400" />
                      Loading registered users...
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
                      {userDirectoryTab === 'active' ? 'No matching active users found.' : 'No inactive users found.'}
                    </td>
                  </tr>
                ) : (
                  paginated.items.map((u) => {
                    const canManageRow = canManageTargetUser(currentUser, u);
                    const isSelf = u.id === currentUser?.id;
                    return (
                    <tr key={u.id} className="hover:bg-zinc-800/30 transition">
                      <td className="px-4 py-3 font-medium flex items-center gap-2">
                        <div className="h-7 w-7 rounded-full bg-zinc-800 flex items-center justify-center font-bold text-[11px] text-zinc-300 border border-zinc-700/50">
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
                          {u.role === 'access_manager' ? 'access manager' : u.role}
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
                      <td className="px-4 py-3 text-right">
                        {userDirectoryTab === 'active' ? (
                          <div className="flex items-center justify-end gap-2">
                            <button
                              onClick={() => handleOpenEditUser(u)}
                              disabled={!canManageRow}
                              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 hover:text-white hover:border-sky-500/40 transition disabled:opacity-40 disabled:cursor-not-allowed"
                              title={
                                canManageRow
                                  ? 'Edit user profile, password, or role'
                                  : u.role === 'superadmin'
                                  ? 'Only Superadmin can modify Superadmin accounts'
                                  : u.role === 'auditor'
                                  ? 'Only Superadmin can modify Auditor accounts'
                                  : 'Access Manager or Superadmin required to modify user accounts'
                              }
                            >
                              <Pencil className="h-3.5 w-3.5 text-sky-400" />
                              <span>Edit</span>
                            </button>

                            {isSelf || !canManageRow ? (
                              <button
                                disabled
                                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-800/40 bg-zinc-900/30 px-2.5 py-1 text-xs font-semibold text-zinc-600 cursor-not-allowed"
                                title={
                                  isSelf
                                    ? 'You cannot deactivate your own account'
                                    : u.role === 'superadmin'
                                    ? 'Only Superadmin can deactivate Superadmin accounts'
                                    : u.role === 'auditor'
                                    ? 'Only Superadmin can deactivate Auditor accounts'
                                    : 'Access Manager or Superadmin required to deactivate user accounts'
                                }
                              >
                                <UserX className="h-3.5 w-3.5" />
                                <span>Deactivate</span>
                              </button>
                            ) : (
                              <button
                                onClick={() => handleOpenDeleteUser(u)}
                                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs font-semibold text-rose-400 hover:bg-rose-500/10 hover:border-rose-500/40 hover:text-rose-300 transition"
                                title="Deactivate user account"
                              >
                                <UserX className="h-3.5 w-3.5" />
                                <span>Deactivate</span>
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
                                  ? 'Reactivate user account'
                                  : u.role === 'superadmin'
                                  ? 'Only Superadmin can reactivate Superadmin accounts'
                                  : u.role === 'auditor'
                                  ? 'Only Superadmin can reactivate Auditor accounts'
                                  : 'Access Manager or Superadmin required to reactivate user accounts'
                              }
                            >
                              {reactivatingUserId === u.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <RotateCcw className="h-3.5 w-3.5" />
                              )}
                              <span>Reactivate</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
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
                    Rows per page:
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
                    ? 'Showing 0 users'
                    : `Showing ${paginated.startIndex}–${paginated.endIndex} of ${paginated.totalItems}`}
                </span>
              </div>

              <div className="flex items-center gap-1 self-end sm:self-auto">
                <button
                  type="button"
                  disabled={paginated.page <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous page"
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 hover:text-white transition disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Prev</span>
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
                  aria-label="Next page"
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 hover:text-white transition disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <span>Next</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
            </div>
      </div>

      {/* Provision User Modal */}
      {isProvisionOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isProvisioning) {
              handleCloseProvision();
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150"
        >
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-950 p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
                <UserCheck className="h-5 w-5 text-amber-400" />
                <span>Provision User Account</span>
              </h3>
              <button
                onClick={handleCloseProvision}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {errorMsg && (
              <div className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleProvision} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">Display Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. System Engineer"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  placeholder="user@example.com"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">Password</label>
                <div className="relative">
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    placeholder="Minimum 8 characters"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-3 pr-10 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    className="absolute right-3 top-2.5 text-zinc-500 hover:text-zinc-300 transition"
                    title={showNewPassword ? 'Hide password' : 'Show password'}
                    aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                  >
                    {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">System Role</label>
                <select
                  value={canManageAllUsers ? newRole : 'user'}
                  disabled={!canManageAllUsers}
                  onChange={(e) => setNewRole(e.target.value as SystemRole)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <option value="user">User (Standard account)</option>
                  {canManageAllUsers && (
                    <>
                      <option value="admin">Admin (Team &amp; user provisioning)</option>
                      <option value="access_manager">Access Manager (Full user, team &amp; project access management)</option>
                      {canManageSuperadminAccounts && (
                        <>
                          <option value="auditor">Auditor (Read-only security audit logs &amp; directories)</option>
                          <option value="superadmin">Superadmin (Full platform control)</option>
                        </>
                      )}
                    </>
                  )}
                </select>
                {!canManageAllUsers && (
                  <p className="mt-1 text-[11px] text-zinc-500">
                    Admins can only provision standard User accounts.
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleCloseProvision}
                  className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isProvisioning}
                  className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 transition shadow-md disabled:opacity-50"
                >
                  {isProvisioning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Provision Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Unified Edit User Modal (Profile | Password | Role) */}
      {editingUser && canManageTargetUser(currentUser, editingUser) && (() => {
        const isEditingBusy = isUpdatingUser || isResetting || isUpdatingRole;
        const canChangeThisUsersRole = canManageAllUsers && editingUser.id !== currentUser?.id;
        return (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget && !isEditingBusy) {
                handleCloseEditUser();
              }
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150"
          >
            <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-950 p-5 sm:p-6 shadow-2xl">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
                  <Pencil className="h-5 w-5 text-sky-400" />
                  <span>Edit User</span>
                </h3>
                <button
                  onClick={handleCloseEditUser}
                  disabled={isEditingBusy}
                  className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 disabled:opacity-50"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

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
                  {editingUser.role === 'access_manager' ? 'access manager' : editingUser.role}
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
                  <span>Profile</span>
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
                  <span>Password</span>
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
                    <span>Role</span>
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
                      <label className="block text-xs font-semibold text-zinc-300 mb-1">Email Address</label>
                      <input
                        type="email"
                        value={editingUser.email}
                        disabled
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2 text-xs text-zinc-500 cursor-not-allowed"
                      />
                      <p className="mt-1 text-[11px] text-zinc-500">Email address cannot be changed.</p>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-zinc-300 mb-1">Display Name</label>
                      <input
                        type="text"
                        required
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        placeholder="e.g. John Doe"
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
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isUpdatingUser || !editName.trim()}
                        className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-md disabled:opacity-50"
                      >
                        {isUpdatingUser ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>Saving...</span>
                          </>
                        ) : (
                          <span>Save Changes</span>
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
                        New Password
                      </label>
                      <div className="relative">
                        <input
                          type={showResetPassword ? 'text' : 'password'}
                          required
                          minLength={8}
                          placeholder="Minimum 8 characters"
                          value={resetPassword}
                          onChange={(e) => setResetPassword(e.target.value)}
                          className="w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-3 pr-10 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowResetPassword(!showResetPassword)}
                          className="absolute right-3 top-2.5 text-zinc-500 hover:text-zinc-300 transition"
                          title={showResetPassword ? 'Hide password' : 'Show password'}
                          aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                        >
                          {showResetPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      <p className="text-[11px] text-zinc-500 mt-1.5">
                        Updating the password immediately signs out all active sessions for this user.
                      </p>
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={handleCloseEditUser}
                        disabled={isEditingBusy}
                        className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900 disabled:opacity-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isResetting || resetPassword.length < 8}
                        className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 transition shadow-md shadow-amber-500/20 disabled:opacity-50"
                      >
                        {isResetting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Update Password'}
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
                      <label className="block text-xs font-semibold text-zinc-300 mb-1">System Role</label>
                      <select
                        value={targetRole}
                        onChange={(e) => setTargetRole(e.target.value as SystemRole)}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
                      >
                        <option value="user">User (Standard account)</option>
                        <option value="admin">Admin (Team &amp; user provisioning)</option>
                        <option value="access_manager">Access Manager (Full user, team &amp; project access management)</option>
                        {canManageSuperadminAccounts && (
                          <>
                            <option value="auditor">Auditor (Read-only security audit logs &amp; directories)</option>
                            <option value="superadmin">Superadmin (Full platform control)</option>
                          </>
                        )}
                      </select>
                      <p className="mt-1.5 text-[11px] text-zinc-500">
                        Changing a user&apos;s system role immediately revokes their active sessions across Extension, Desktop, and Hub.
                      </p>
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={handleCloseEditUser}
                        disabled={isEditingBusy}
                        className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900 disabled:opacity-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isUpdatingRole || targetRole === editingUser.role}
                        className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 transition shadow-md disabled:opacity-50"
                      >
                        {isUpdatingRole ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Save Role'}
                      </button>
                    </div>
                  </form>
                </>
              )}
            </div>
          </div>
        );
      })()}

      {/* Deactivate User Confirmation Modal */}
      {userToDelete && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isDeletingUser) {
              handleCloseDeleteUser();
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150"
        >
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-950 p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/10 text-rose-400 border border-rose-500/20">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <span>Deactivate User Account</span>
              </h3>
              <button
                onClick={handleCloseDeleteUser}
                disabled={isDeletingUser}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 transition"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {deleteErrorMsg && (
              <div className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                {deleteErrorMsg}
              </div>
            )}

            <p className="text-xs text-zinc-300 leading-relaxed mb-4">
              Are you sure you want to deactivate user{' '}
              <strong className="text-white font-semibold">{userToDelete.name}</strong> ({userToDelete.email})?
            </p>

            <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-3 text-[11px] text-zinc-400 space-y-1.5 mb-5">
              <div className="font-semibold text-rose-300 flex items-center gap-1.5">
                <AlertCircle className="h-3.5 w-3.5" />
                <span>What happens on deactivation:</span>
              </div>
              <ul className="list-disc pl-4 space-y-0.5 text-zinc-400">
                <li>Active sessions in the AirREST Extension, Desktop, and Hub will be immediately revoked.</li>
                <li>Team and project memberships will be removed and must be re-assigned if reactivated.</li>
                <li>Personal workspaces and historical audit trail entries (shown as inactive) are preserved, and you can reactivate this account later.</li>
              </ul>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isDeletingUser}
                onClick={handleCloseDeleteUser}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition"
              >
                Cancel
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
                    <span>Deactivating...</span>
                  </>
                ) : (
                  <>
                    <UserX className="h-3.5 w-3.5" />
                    <span>Deactivate User</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
