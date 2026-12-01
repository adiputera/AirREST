import React, { useState, useEffect, useRef } from 'react';
import { ShieldAlert, Plus, Search, Loader2, UserCheck, X, Eye, EyeOff, KeyRound, AlertCircle, UserX, RotateCcw, AlertTriangle, Save, Pencil } from 'lucide-react';
import { useHubStore } from '../store/useHubStore';
import { apiListAllUsers, apiProvisionUser, apiUpdateUser, apiResetUserPassword, apiDeleteUser, apiReactivateUser, apiGetFeaturePolicy, apiUpdateFeaturePolicy } from '../lib/api';
import { FeatureFlags, FeaturePolicy, User } from '../types';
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
  const [reactivatingUserId, setReactivatingUserId] = useState<string | null>(null);
  const [reactivateErrorMsg, setReactivateErrorMsg] = useState<string | null>(null);

  // Provision Modal
  const [isProvisionOpen, setIsProvisionOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<'user' | 'superadmin'>('user');
  const [isProvisioning, setIsProvisioning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Edit User Modal
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [editName, setEditName] = useState('');
  const [isUpdatingUser, setIsUpdatingUser] = useState(false);
  const [editErrorMsg, setEditErrorMsg] = useState<string | null>(null);

  // Reset Password Modal
  const [resetUser, setResetUser] = useState<User | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [resetSuccessMsg, setResetSuccessMsg] = useState<string | null>(null);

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
  const usersLoadSeqRef = useRef(0);
  const policyLoadSeqRef = useRef(0);

  const loadUsers = async () => {
    const seq = ++usersLoadSeqRef.current;
    const live = useHubStore.getState();
    if (!live.token || currentUser?.role !== 'superadmin') return;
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
    if (!live.token || currentUser?.role !== 'superadmin') return;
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
    if (isAuthenticated && currentUser?.role === 'superadmin') {
      loadUsers();
      loadFeaturePolicy();
    }
  }, [apiUrl, isAuthenticated, currentUser?.id, currentUser?.role]);

  const saveFeaturePolicy = async () => {
    if (!token || !featurePolicy || !featureFlags || currentUser?.role !== 'superadmin') return;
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

  const handleOpenEditUser = (u: User) => {
    setEditingUser(u);
    setEditName(u.name || '');
    setEditErrorMsg(null);
  };

  const handleCloseEditUser = () => {
    setEditingUser(null);
    setEditName('');
    setEditErrorMsg(null);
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

  const handleOpenResetPassword = (u: User) => {
    setResetUser(u);
    setResetPassword('');
    setShowResetPassword(false);
    setErrorMsg(null);
    setResetSuccessMsg(null);
  };

  const handleCloseResetPassword = () => {
    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current as any);
      resetTimerRef.current = null;
    }
    setResetUser(null);
    setResetPassword('');
    setShowResetPassword(false);
    setErrorMsg(null);
    setResetSuccessMsg(null);
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !resetUser) return;
    setIsResetting(true);
    setErrorMsg(null);
    setResetSuccessMsg(null);
    try {
      await apiResetUserPassword(apiUrl, token, resetUser.id, resetPassword, refreshToken || undefined);
      if (resetUser.id === currentUser?.id) {
        useHubStore.getState().logout();
        return;
      }
      setResetSuccessMsg(`Password for ${resetUser.email} has been updated. All of their sessions are signed out.`);
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current as any);
      }
      resetTimerRef.current = setTimeout(() => {
        handleCloseResetPassword();
      }, 1500);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to reset password');
    } finally {
      setIsResetting(false);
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
  const normalizedSearch = search.toLowerCase();
  const filtered = scopedUsers.filter(
    (u) =>
      u.email.toLowerCase().includes(normalizedSearch) ||
      u.name.toLowerCase().includes(normalizedSearch)
  );

  if (currentUser?.role !== 'superadmin') {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-zinc-400">
        Access Denied: Superadmin privileges required.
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
              <h1 className="text-lg font-bold text-zinc-100">Superadmin System Console</h1>
              <p className="text-xs text-zinc-400 mt-0.5">
                System-wide user administration, account provisioning, and global role management.
              </p>
            </div>
          </div>

          <button
            onClick={handleOpenProvision}
            className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400 transition shadow-md shadow-amber-500/20 shrink-0 self-start sm:self-auto"
          >
            <Plus className="h-4 w-4" />
            <span>Provision New User</span>
          </button>
        </div>

        <section className="rounded-2xl border border-sky-500/20 bg-sky-500/5 p-4 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-sm font-bold text-zinc-100">Global Feature Controls</h2>
              <p className="mt-1 text-xs text-zinc-400">Applies to every cloud workspace, team, and project. Role permissions still apply.</p>
            </div>
            <button
              type="button"
              onClick={() => void saveFeaturePolicy()}
              disabled={!featurePolicy || !featureFlags || isLoadingFeaturePolicy || isSavingFeaturePolicy}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50 shrink-0 self-start sm:self-auto"
            >
              {isSavingFeaturePolicy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Save controls
            </button>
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
                <label key={key} className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
                  <span>
                    <span className="block text-xs font-semibold text-zinc-200">{label}</span>
                    <span className="mt-1 block text-[11px] leading-relaxed text-zinc-500">{description}</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={featureFlags[key]}
                    onChange={(event) => setFeatureFlags((current) => current ? { ...current, [key]: event.target.checked } : current)}
                    className="mt-0.5 h-4 w-4 accent-sky-500"
                  />
                </label>
              ))}
            </div>
          ) : null}
          {featurePolicy && <p className="mt-3 text-[11px] text-zinc-500">Policy revision {featurePolicy.revision} · last updated {formatDateTimeOrFallback(featurePolicy.updated_at)}</p>}
        </section>

        {/* Directory Tabs & Controls */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-zinc-800">
            <div className="flex items-center gap-5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setUserDirectoryTab('active');
                  setReactivateErrorMsg(null);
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

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
              <input
                type="text"
                placeholder={userDirectoryTab === 'active' ? 'Search active users...' : 'Search inactive users...'}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 pl-9 pr-3 py-2 text-xs text-zinc-200 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div className="text-xs text-zinc-400">
              {userDirectoryTab === 'active' ? 'Active' : 'Inactive'} Users:{' '}
              <strong className="text-zinc-200">{scopedUsers.length}</strong>
            </div>
          </div>

          {reactivateErrorMsg && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
              {reactivateErrorMsg}
            </div>
          )}
        </div>

        {/* Users Table */}
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] sm:min-w-full text-left text-xs">
              <thead className="border-b border-zinc-800 bg-zinc-950/80 text-zinc-400 uppercase text-[10px] font-semibold">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Email Address</th>
                  <th className="px-4 py-3">{userDirectoryTab === 'active' ? 'System Role' : 'Last Role'}</th>
                  {userDirectoryTab === 'active' ? (
                    <th className="px-4 py-3">User ID</th>
                  ) : (
                    <>
                      <th className="px-4 py-3">Deactivated At</th>
                      <th className="px-4 py-3">Deactivated By</th>
                    </>
                  )}
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60 text-zinc-200">
                {isLoading ? (
                  <tr>
                    <td colSpan={userDirectoryTab === 'active' ? 5 : 6} className="py-10 text-center text-zinc-500">
                      <Loader2 className="h-4 w-4 animate-spin inline mr-2 text-amber-400" />
                      Loading registered users...
                    </td>
                  </tr>
                ) : loadError ? (
                  <tr>
                    <td colSpan={userDirectoryTab === 'active' ? 5 : 6} className="py-10 text-center text-rose-400">
                      <div className="flex items-center justify-center gap-2">
                        <AlertCircle className="h-4 w-4 text-rose-400" />
                        <span>{loadError}</span>
                      </div>
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={userDirectoryTab === 'active' ? 5 : 6} className="py-10 text-center text-zinc-500">
                      {userDirectoryTab === 'active' ? 'No matching active users found.' : 'No inactive users found.'}
                    </td>
                  </tr>
                ) : (
                  filtered.map((u) => (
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
                          className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                            u.role === 'superadmin'
                              ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                              : 'bg-zinc-800 text-zinc-300'
                          }`}
                        >
                          {u.role}
                        </span>
                      </td>
                      {userDirectoryTab === 'active' ? (
                        <td className="px-4 py-3 text-zinc-500 font-mono text-[11px]">{u.id}</td>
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
                              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 hover:text-white hover:border-sky-500/40 transition"
                              title="Edit User Name"
                            >
                              <Pencil className="h-3.5 w-3.5 text-sky-400" />
                              <span>Edit</span>
                            </button>

                            <button
                              onClick={() => handleOpenResetPassword(u)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 hover:text-white hover:border-amber-500/40 transition"
                              title="Change / Reset Password"
                            >
                              <KeyRound className="h-3.5 w-3.5 text-amber-400" />
                              <span>Change Password</span>
                            </button>

                            {u.id === currentUser?.id ? (
                              <button
                                disabled
                                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800/40 bg-zinc-900/30 px-2.5 py-1 text-xs font-semibold text-zinc-600 cursor-not-allowed"
                                title="You cannot deactivate your own account"
                              >
                                <UserX className="h-3.5 w-3.5" />
                                <span>Deactivate</span>
                              </button>
                            ) : (
                              <button
                                onClick={() => handleOpenDeleteUser(u)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs font-semibold text-rose-400 hover:bg-rose-500/10 hover:border-rose-500/40 hover:text-rose-300 transition"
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
                              disabled={reactivatingUserId === u.id}
                              onClick={() => void handleReactivateUser(u)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs font-semibold text-emerald-400 hover:bg-emerald-500/10 hover:border-emerald-500/40 hover:text-emerald-300 transition disabled:opacity-50"
                              title="Reactivate user account"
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
                  ))
                )}
              </tbody>
            </table>
          </div>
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
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as any)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                >
                  <option value="user">User (Standard account)</option>
                  <option value="superadmin">Superadmin (Full platform control)</option>
                </select>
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

      {/* Edit User Modal */}
      {editingUser && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isUpdatingUser) {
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
                disabled={isUpdatingUser}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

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
                  disabled={isUpdatingUser}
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
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetUser && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isResetting) {
              handleCloseResetPassword();
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150"
        >
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-950 p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-amber-400" />
                <span>Change User Password</span>
              </h3>
              <button
                onClick={handleCloseResetPassword}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Target user details */}
            <div className="mb-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 text-xs">
              <div className="text-zinc-400">Target User:</div>
              <div className="font-semibold text-zinc-200 text-sm mt-0.5">{resetUser.name}</div>
              <div className="text-zinc-400 text-[11px]">{resetUser.email}</div>
            </div>

            {errorMsg && (
              <div className="mb-4 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{errorMsg}</span>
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
                <p className="text-[10px] text-zinc-500 mt-1">
                  Directly updates the user&apos;s password hash in the database.
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleCloseResetPassword}
                  className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900"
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
          </div>
        </div>
      )}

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
