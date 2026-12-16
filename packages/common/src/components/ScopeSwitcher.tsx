import React, { useState, useEffect, useRef } from 'react';
import { useBackHandler } from '../lib/backNavigation';
import {
  ChevronDown,
  ChevronRight,
  User,
  Users,
  FolderGit2,
  RefreshCw,
  Laptop,
  LogOut,
  Search,
  Check,
  AlertTriangle,
  Loader2,
  Cloud,
  Plus,
  Pencil,
  Copy,
  Trash2,
  X,
} from 'lucide-react';
import { useApiStore } from '../store/useApiStore';
import { useStoreContext } from '../store/storeContext';
import { isCloudSessionActive } from '../workspace/cloudSession';
import { ActiveScope, OfflineWorkspace, CloudWorkspace, CloudProject } from '../types/api';
import { getRoleFromJwt } from '../lib/jwt';
import { useAuthProvider, useProductPolicy } from '../context';
import { ConfirmModal } from './ConfirmModal';
import { t } from '../i18n';
import { tRich } from '../i18n/rich';

function formatTimeAgo(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return t('account.scopeSwitcher.justNow');
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return t('account.scopeSwitcher.minutesAgo', { minutes: diffMin });
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return t('account.scopeSwitcher.hoursAgo', { hours: diffHour });
  const diffDay = Math.floor(diffHour / 24);
  return t('account.scopeSwitcher.daysAgo', { days: diffDay });
}

interface ScopeSwitcherProps {
  onOpenModeSelector: () => void;
  onOpenCloudAuth: () => void;
}

export const ScopeSwitcher: React.FC<ScopeSwitcherProps> = ({
  onOpenModeSelector: _onOpenModeSelector,
  onOpenCloudAuth,
}) => {
  const productPolicy = useProductPolicy();
  const authProvider = useAuthProvider();
  const store = useStoreContext() || useApiStore;
  const signingOut = useRef(false);
  const isOfflineOnly = !productPolicy.workspace.cloud;
  const [isOpen, setIsOpen] = useState(false);
  useBackHandler(isOpen, () => setIsOpen(false), 15);
  const [search, setSearch] = useState('');
  const [isLoadingScopes, setIsLoadingScopes] = useState(false);

  // Offline Workspace Management State
  const [isCreatingWs, setIsCreatingWs] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [editingWsId, setEditingWsId] = useState<string | null>(null);
  const [editingWsName, setEditingWsName] = useState('');
  const [deletingWs, setDeletingWs] = useState<OfflineWorkspace | null>(null);

  // Online / Cloud Workspace Management State
  const [isCreatingCloudWs, setIsCreatingCloudWs] = useState(false);
  const [newCloudWsName, setNewCloudWsName] = useState('');
  const [editingCloudWsId, setEditingCloudWsId] = useState<string | null>(null);
  const [editingCloudWsName, setEditingCloudWsName] = useState('');
  const [deletingCloudWs, setDeletingCloudWs] = useState<CloudWorkspace | null>(null);
  const [isSubmittingCloudWs, setIsSubmittingCloudWs] = useState(false);
  const [cloudWsError, setCloudWsError] = useState<string | null>(null);

  const dropdownRef = useRef<HTMLDivElement>(null);

  const workspaceMode = useApiStore((state) => state.workspaceMode);
  const cloudConfig = useApiStore((state) => state.cloudConfig);
  const activeScope = cloudConfig.activeScope;
  const syncStatus = useApiStore((state) => state.syncStatus);
  const syncError = useApiStore((state) => state.syncError);
  const lastSyncedAt = useApiStore((state) => state.lastSyncedAt);
  const scopesCache = useApiStore((state) => state.scopesCache);

  const offlineWorkspaces = useApiStore((state) => state.offlineWorkspaces) || [];
  const activeOfflineWorkspaceId = useApiStore((state) => state.activeOfflineWorkspaceId);
  const switchOfflineWorkspace = useApiStore((state) => state.switchOfflineWorkspace);
  const createOfflineWorkspace = useApiStore((state) => state.createOfflineWorkspace);
  const renameOfflineWorkspace = useApiStore((state) => state.renameOfflineWorkspace);
  const deleteOfflineWorkspace = useApiStore((state) => state.deleteOfflineWorkspace);
  const duplicateOfflineWorkspace = useApiStore((state) => state.duplicateOfflineWorkspace);

  const createCloudWorkspace = useApiStore((state) => state.createCloudWorkspace);
  const renameCloudWorkspace = useApiStore((state) => state.renameCloudWorkspace);
  const deleteCloudWorkspace = useApiStore((state) => state.deleteCloudWorkspace);

  const setActiveScope = useApiStore((state) => state.setActiveScope);
  const pullCloudDelta = useApiStore((state) => state.pullCloudDelta);
  const refreshFeaturePolicy = useApiStore((state) => state.refreshFeaturePolicy);
  const fetchScopes = useApiStore((state) => state.fetchScopes);
  const fetchProjectsForTeam = useApiStore((state) => state.fetchProjectsForTeam);
  const logoutCloud = useApiStore((state) => state.logoutCloud);

  const [expandedTeams, setExpandedTeams] = useState<Record<string, boolean>>({});
  const [loadingTeams, setLoadingTeams] = useState<Record<string, boolean>>({});
  const fetchedTeamsRef = React.useRef<Set<string>>(new Set());

  const workspaces = scopesCache?.workspaces || [];
  const teams = scopesCache?.teams || scopesCache?.teamsWithProjects?.map((tp) => tp.team) || [];
  const teamProjects: Record<string, CloudProject[] | undefined> = React.useMemo(() => {
    if (scopesCache?.teamProjects) {
      return scopesCache.teamProjects;
    }
    const map: Record<string, CloudProject[]> = {};
    if (scopesCache?.teamsWithProjects) {
      for (const tp of scopesCache.teamsWithProjects) {
        if (tp.team?.id && tp.projects && tp.projects.length > 0) {
          map[tp.team.id] = tp.projects;
        }
      }
    }
    return map;
  }, [scopesCache?.teamProjects, scopesCache?.teamsWithProjects]);

  const isOffline = workspaceMode === 'offline';
  const activeOfflineWs = offlineWorkspaces.find((w) => w.id === activeOfflineWorkspaceId);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent | TouchEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setIsCreatingWs(false);
        setEditingWsId(null);
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('touchstart', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [isOpen]);

  // Load accessible workspaces and teams (uses 12-hour cache unless forced)
  const loadScopes = async (force = false) => {
    if (isOfflineOnly || !isCloudSessionActive(cloudConfig)) return;
    setIsLoadingScopes(true);
    try {
      await fetchScopes(force);
    } finally {
      setIsLoadingScopes(false);
    }
  };

  useEffect(() => {
    if (!isOfflineOnly && isCloudSessionActive(cloudConfig)) {
      loadScopes(false);
    }
  }, [cloudConfig.token, cloudConfig.sessionKind, cloudConfig.user?.id]);

  // Auto-expand the currently active team project accordion and ensure projects are loaded
  useEffect(() => {
    if (activeScope?.type === 'project' && activeScope.teamId) {
      const activeTeamId = activeScope.teamId;
      setExpandedTeams((prev) => ({
        ...prev,
        [activeTeamId]: true,
      }));

      const isLoaded =
        fetchedTeamsRef.current.has(activeTeamId) ||
        Boolean(
          scopesCache?.teamProjects &&
            Object.prototype.hasOwnProperty.call(scopesCache.teamProjects, activeTeamId) &&
            (scopesCache.teamProjects[activeTeamId]?.length ?? 0) > 0
        );

      if (!isLoaded && !isOfflineOnly && isCloudSessionActive(cloudConfig)) {
        setLoadingTeams((prev) => ({ ...prev, [activeTeamId]: true }));
        fetchProjectsForTeam(activeTeamId, true)
          .then(() => {
            fetchedTeamsRef.current.add(activeTeamId);
          })
          .finally(() => {
            setLoadingTeams((prev) => ({ ...prev, [activeTeamId]: false }));
          });
      }
    }
  }, [activeScope?.teamId, activeScope?.id]);

  const handleSelectScope = async (scope: ActiveScope) => {
    setIsOpen(false);
    setIsCreatingWs(false);
    setEditingWsId(null);
    setIsCreatingCloudWs(false);
    setEditingCloudWsId(null);
    setCloudWsError(null);
    await setActiveScope(scope);
  };

  const handleSelectOfflineWorkspace = (id: string) => {
    switchOfflineWorkspace(id);
    setIsOpen(false);
    setIsCreatingWs(false);
    setEditingWsId(null);
    setIsCreatingCloudWs(false);
    setEditingCloudWsId(null);
    setCloudWsError(null);
  };

  const handleCreateWorkspace = () => {
    const trimmed = newWsName.trim();
    if (!trimmed) return;
    createOfflineWorkspace(trimmed);
    setNewWsName('');
    setIsCreatingWs(false);
    setIsOpen(false);
  };

  const handleRenameWorkspace = (id: string) => {
    const trimmed = editingWsName.trim();
    if (!trimmed) return;
    renameOfflineWorkspace(id, trimmed);
    setEditingWsId(null);
    setEditingWsName('');
  };

  const handleDeleteWorkspace = () => {
    if (!deletingWs) return;
    deleteOfflineWorkspace(deletingWs.id);
    setDeletingWs(null);
  };

  const handleCreateCloudWorkspace = async () => {
    const trimmed = newCloudWsName.trim();
    if (!trimmed) return;
    setIsSubmittingCloudWs(true);
    setCloudWsError(null);
    const res = await createCloudWorkspace(trimmed);
    setIsSubmittingCloudWs(false);
    if (res.success) {
      setNewCloudWsName('');
      setIsCreatingCloudWs(false);
      setIsOpen(false);
    } else {
      setCloudWsError(res.error || t('account.scopeSwitcher.createCloudWorkspaceFailed'));
    }
  };

  const handleRenameCloudWorkspace = async (id: string) => {
    const trimmed = editingCloudWsName.trim();
    if (!trimmed) return;
    setIsSubmittingCloudWs(true);
    setCloudWsError(null);
    const res = await renameCloudWorkspace(id, trimmed);
    setIsSubmittingCloudWs(false);
    if (res.success) {
      setEditingCloudWsId(null);
      setEditingCloudWsName('');
    } else {
      setCloudWsError(res.error || t('account.scopeSwitcher.renameCloudWorkspaceFailed'));
    }
  };

  const handleDeleteCloudWorkspace = async () => {
    if (!deletingCloudWs) return;
    setIsSubmittingCloudWs(true);
    const res = await deleteCloudWorkspace(deletingCloudWs.id);
    setIsSubmittingCloudWs(false);
    if (res.success) {
      setDeletingCloudWs(null);
    } else {
      alert(res.error || t('account.scopeSwitcher.deleteWorkspaceFailed'));
    }
  };

  const handleDuplicateWorkspace = (ws: OfflineWorkspace, e: React.MouseEvent) => {
    e.stopPropagation();
    duplicateOfflineWorkspace(ws.id);
    setIsOpen(false);
  };

  const handleManualSync = async () => {
    await Promise.all([
      refreshFeaturePolicy(true),
      pullCloudDelta(),
    ]);
  };

  const effectiveUserRole = (cloudConfig.user?.role || getRoleFromJwt(cloudConfig.token) || '').toLowerCase();
  const scopeRole = effectiveUserRole === 'superadmin' ? 'admin' : activeScope?.role;

  const scopeLabel = isOffline
    ? (activeOfflineWs ? activeOfflineWs.name : t('account.scopeSwitcher.offlineWorkspace'))
    : activeScope
    ? activeScope.type === 'project'
      ? `${activeScope.teamName || t('account.scopeSwitcher.teamBadge')} / ${activeScope.name}`
      : activeScope.name
    : t('account.scopeSwitcher.selectWorkspace');

  const searchLower = search.toLowerCase();

  // Filter offline workspaces
  const filteredOfflineWorkspaces = (offlineWorkspaces || []).filter(
    (w) =>
      !search ||
      String(w?.name || '').toLowerCase().includes(searchLower) ||
      'offline workspace'.includes(searchLower) ||
      'local'.includes(searchLower)
  );

  // Filter cloud scopes based on search query
  const filteredWorkspaces = (workspaces || []).filter((w) =>
    String(w?.name || '').toLowerCase().includes(searchLower)
  );

  const isTeamExpanded = (teamId: string) => {
    if (searchLower) {
      const projs = teamProjects[teamId] || [];
      if (projs.some((p) => String(p?.name || '').toLowerCase().includes(searchLower))) {
        return true;
      }
    }
    return !!expandedTeams[teamId];
  };

  const filteredTeams = (teams || []).filter((team) => {
    if (!searchLower) return true;
    if (String(team?.name || '').toLowerCase().includes(searchLower)) return true;
    const projs = teamProjects[team.id] || [];
    return projs.some((p) => String(p?.name || '').toLowerCase().includes(searchLower));
  });

  const handleToggleTeam = async (teamId: string) => {
    const isCurrentlyOpen = isTeamExpanded(teamId);
    const next = !isCurrentlyOpen;
    setExpandedTeams((prev) => ({ ...prev, [teamId]: next }));

    const isLoaded =
      fetchedTeamsRef.current.has(teamId) ||
      Boolean(
        scopesCache?.teamProjects &&
          Object.prototype.hasOwnProperty.call(scopesCache.teamProjects, teamId) &&
          (scopesCache.teamProjects[teamId]?.length ?? 0) > 0
      );

    if (next && !isLoaded) {
      setLoadingTeams((prev) => ({ ...prev, [teamId]: true }));
      try {
        await fetchProjectsForTeam(teamId, true);
        fetchedTeamsRef.current.add(teamId);
      } finally {
        setLoadingTeams((prev) => ({ ...prev, [teamId]: false }));
      }
    }
  };

  const handleRefreshTeamProjects = async (teamId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setLoadingTeams((prev) => ({ ...prev, [teamId]: true }));
    try {
      await fetchProjectsForTeam(teamId, true);
      fetchedTeamsRef.current.add(teamId);
    } finally {
      setLoadingTeams((prev) => ({ ...prev, [teamId]: false }));
    }
  };

  return (
    <>
      <div className="relative z-30 w-full" ref={dropdownRef}>
        {/* Switcher Header Button */}
        <div className="flex items-center gap-1.5 w-full">
          <button
            onClick={() => {
              const next = !isOpen;
              setIsOpen(next);
              if (next && !isOfflineOnly && isCloudSessionActive(cloudConfig)) loadScopes(false);
            }}
            className="group flex flex-1 min-w-0 items-center justify-between gap-1.5 rounded-lg border border-line bg-card/90 px-2.5 py-1.5 text-xs text-tx-secondary hover:border-line-strong hover:bg-hover hover:text-tx-primary transition shadow-sm"
            title={t('account.scopeSwitcher.switchWorkspaceTooltip')}
          >
            <div className="flex items-center gap-2 min-w-0">
              {isOffline ? (
                <Laptop className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              ) : activeScope?.type === 'project' ? (
                <Users className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              ) : (
                <User className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
              )}

              <span className="font-semibold truncate max-w-[80px] sm:max-w-[100px] xl:max-w-[140px]">{scopeLabel}</span>

              {isOffline ? (
                <span className="rounded bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 px-1 py-0.2 text-[9px] font-bold uppercase tracking-wider shrink-0">
                  {t('account.scopeSwitcher.offlineBadge')}
                </span>
              ) : scopeRole ? (
                <span
                  className={`rounded px-1 py-0.2 text-[9px] font-bold uppercase tracking-wider shrink-0 ${
                    scopeRole === 'admin' || scopeRole === 'owner'
                      ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20'
                      : scopeRole === 'reader'
                      ? 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20'
                      : 'bg-sky-500/10 text-sky-700 dark:text-sky-400 border border-sky-500/20'
                  }`}
                >
                  {scopeRole}
                </span>
              ) : null}
            </div>

            <ChevronDown
              className={`h-3.5 w-3.5 text-tx-muted transition-transform shrink-0 ${
                isOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {/* Sync Status Button (Cloud edition only) */}
          {!isOfflineOnly && !isOffline ? (
            <button
              onClick={handleManualSync}
              disabled={syncStatus === 'syncing'}
              className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                syncStatus === 'syncing'
                  ? 'border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400'
                  : syncStatus === 'error'
                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20'
                  : 'border-line bg-card/80 text-tx-secondary hover:border-sky-500/30 hover:bg-hover hover:text-tx-primary'
              }`}
              title={
                syncError
                  ? t('account.scopeSwitcher.syncErrorTooltip', { error: syncError })
                  : syncStatus === 'syncing'
                  ? t('account.scopeSwitcher.syncingTooltip')
                  : t('account.scopeSwitcher.syncedOnlineTooltip', {
                      time: lastSyncedAt ? formatTimeAgo(lastSyncedAt) : t('account.scopeSwitcher.cached'),
                    })
              }
            >
              {syncStatus === 'syncing' ? (
                <>
                  <RefreshCw className="h-3 w-3 animate-spin text-sky-600 dark:text-sky-400" />
                  <span className="hidden xl:inline">{t('account.scopeSwitcher.syncingBadge')}</span>
                </>
              ) : syncStatus === 'error' ? (
                <>
                  <AlertTriangle className="h-3 w-3 text-rose-600 dark:text-rose-400" />
                  <span className="hidden xl:inline">{t('account.scopeSwitcher.retryBadge')}</span>
                </>
              ) : (
                <>
                  <RefreshCw className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                  <span className="hidden xl:inline text-emerald-700 dark:text-emerald-400">{t('account.scopeSwitcher.syncOnlineTooltip')}</span>
                </>
              )}
            </button>
          ) : !isOfflineOnly ? (
            <div
              className="flex items-center gap-1.5 rounded-lg border border-amber-500/20 bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-400 select-none"
              title={t('account.scopeSwitcher.offlineTooltip')}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500 dark:bg-amber-400"></span>
              <span className="hidden xl:inline">{t('account.scopeSwitcher.offlineBadge')}</span>
            </div>
          ) : null}
        </div>

        {/* Floating Scope Switcher Dropdown */}
        {isOpen && (
          <div className="absolute left-0 top-full mt-2 w-72 sm:w-80 max-w-[calc(100vw-1.5rem)] rounded-xl border border-line bg-surface p-2 shadow-2xl z-50 animate-in fade-in zoom-in-95 duration-100">
            {/* Search Scope */}
            <div className="relative mb-2">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-tx-muted" />
              <input
                type="text"
                placeholder={t('account.scopeSwitcher.searchPlaceholder')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-lg border border-line bg-card pl-8 pr-2.5 py-1.5 text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="max-h-[calc(100dvh-7rem)] md:max-h-80 overflow-y-auto space-y-3 pr-1">
              {/* Section 1: Offline Workspaces */}
              {productPolicy.workspace.offline !== false && (
              <div>
                <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Laptop className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                    <span>{t('account.scopeSwitcher.offlineWorkspacesSection')}</span>
                    <span className="rounded bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 px-1 py-0.2 text-[9px] font-medium lowercase">
                      {offlineWorkspaces.length}
                    </span>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsCreatingWs(true);
                      setEditingWsId(null);
                    }}
                    className="flex items-center gap-1 text-[10px] font-medium text-amber-700 dark:text-amber-400 hover:text-amber-800 dark:hover:text-amber-300 hover:bg-amber-500/10 px-1.5 py-0.5 rounded transition"
                    title={t('account.scopeSwitcher.createOfflineWorkspaceTitle')}
                  >
                    <Plus className="h-3 w-3" />
                    <span>{t('account.scopeSwitcher.newButton')}</span>
                  </button>
                </div>

                {/* Inline Create Input */}
                {isCreatingWs && (
                  <div className="p-2 my-1 rounded-lg border border-amber-500/30 bg-amber-500/5 dark:bg-amber-950/20 animate-in fade-in duration-100">
                    <div className="text-[10px] text-amber-700 dark:text-amber-400/90 font-medium mb-1">
                      {t('account.scopeSwitcher.newOfflineWorkspaceTitle')}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        autoFocus
                        placeholder={t('account.scopeSwitcher.newOfflineWorkspacePlaceholder')}
                        value={newWsName}
                        onChange={(e) => setNewWsName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleCreateWorkspace();
                          if (e.key === 'Escape') {
                            setIsCreatingWs(false);
                            setNewWsName('');
                          }
                        }}
                        className="flex-1 rounded-md border border-line bg-card px-2 py-1 text-xs text-tx-primary placeholder-tx-faint focus:border-amber-500 focus:outline-none"
                      />
                      <button
                        onClick={handleCreateWorkspace}
                        disabled={!newWsName.trim()}
                        className="rounded-md bg-amber-600 hover:bg-amber-500 dark:bg-amber-500 dark:hover:bg-amber-400 px-2.5 py-1 text-xs font-semibold text-white dark:text-zinc-950 disabled:opacity-40 transition"
                      >
                        {t('account.scopeSwitcher.addButton')}
                      </button>
                      <button
                        onClick={() => {
                          setIsCreatingWs(false);
                          setNewWsName('');
                        }}
                        className="rounded-md p-1 text-tx-muted hover:text-tx-primary transition"
                        title={t('common.actions.cancel')}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Offline Workspaces List */}
                <div className="space-y-0.5 mt-1">
                  {filteredOfflineWorkspaces.map((ws) => {
                    const isSelected = isOffline && activeOfflineWorkspaceId === ws.id;
                    const isEditing = editingWsId === ws.id;

                    if (isEditing) {
                      return (
                        <div
                          key={ws.id}
                          className="flex items-center gap-1.5 p-1 rounded-lg bg-card border border-amber-500/30 my-0.5"
                        >
                          <input
                            type="text"
                            autoFocus
                            value={editingWsName}
                            onChange={(e) => setEditingWsName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleRenameWorkspace(ws.id);
                              if (e.key === 'Escape') setEditingWsId(null);
                            }}
                            className="flex-1 rounded px-1.5 py-0.5 text-xs bg-element text-tx-primary focus:outline-none focus:ring-1 focus:ring-amber-500"
                          />
                          <button
                            onClick={() => handleRenameWorkspace(ws.id)}
                            className="p-1 text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 transition"
                            title={t('account.scopeSwitcher.saveNameTitle')}
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => setEditingWsId(null)}
                            className="p-1 text-tx-muted hover:text-tx-primary transition"
                            title={t('common.actions.cancel')}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={ws.id}
                        onClick={() => handleSelectOfflineWorkspace(ws.id)}
                        className={`group w-full flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition cursor-pointer ${
                          isSelected
                            ? 'bg-amber-500/10 text-amber-800 dark:text-amber-300 font-semibold border border-amber-500/30'
                            : 'text-tx-secondary hover:bg-hover hover:text-tx-primary border border-transparent'
                        }`}
                      >
                        <div className="flex items-center gap-2 truncate min-w-0 mr-2">
                          <Laptop className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                          <span className="truncate">{ws.name}</span>
                          {isSelected && (
                            <span className="rounded bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/30 px-1 py-0.2 text-[9px] font-bold uppercase shrink-0">
                              {t('account.scopeSwitcher.activeBadge')}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {/* Hover Action Buttons */}
                          <div className="hidden group-hover:flex items-center gap-0.5">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingWsId(ws.id);
                                setEditingWsName(ws.name);
                              }}
                              className="p-1 rounded text-tx-muted hover:text-tx-primary hover:bg-hover transition"
                              title={t('account.scopeSwitcher.renameWorkspaceTitle')}
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              onClick={(e) => handleDuplicateWorkspace(ws, e)}
                              className="p-1 rounded text-tx-muted hover:text-tx-primary hover:bg-hover transition"
                              title={t('account.scopeSwitcher.duplicateWorkspaceTitle')}
                            >
                              <Copy className="h-3 w-3" />
                            </button>
                            {offlineWorkspaces.length > 1 && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDeletingWs(ws);
                                }}
                                className="p-1 rounded text-tx-muted hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition"
                                title={t('account.scopeSwitcher.deleteWorkspaceTitle')}
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>

                          {isSelected && (
                            <Check className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0 group-hover:hidden" />
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {filteredOfflineWorkspaces.length === 0 && (
                    <div className="py-2 text-center text-xs text-tx-muted">
                      {t('account.scopeSwitcher.noOfflineMatch')}
                    </div>
                  )}
                </div>
              </div>
              )}

              {/* Section 2: Online Workspaces (Cloud Sync) - Omitted in offline-only edition */}
              {!isOfflineOnly && (
                <div>
                  <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-400 flex items-center justify-between border-t border-line pt-2">
                    <span>{t('account.scopeSwitcher.onlineWorkspacesSection')}</span>
                    {isCloudSessionActive(cloudConfig) && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          loadScopes(true);
                        }}
                        disabled={isLoadingScopes}
                        title={t('account.scopeSwitcher.refreshTeamsTooltip')}
                        className="flex items-center gap-1 px-1.5 py-0.5 rounded text-sky-700 dark:text-sky-400 hover:text-sky-800 dark:hover:text-sky-300 hover:bg-sky-500/10 transition"
                      >
                        <RefreshCw className={`h-3 w-3 ${isLoadingScopes ? 'animate-spin' : ''}`} />
                        <span className="text-[9px] font-semibold uppercase tracking-wider">{t('account.scopeSwitcher.refreshTeams')}</span>
                      </button>
                    )}
                  </div>

                  {isCloudSessionActive(cloudConfig) ? (
                    isLoadingScopes ? (
                      <div className="flex items-center justify-center py-6 text-xs text-tx-muted gap-2">
                        <Loader2 className="h-4 w-4 animate-spin text-sky-600 dark:text-sky-400" />
                        <span>{t('account.scopeSwitcher.loadingOnlineWorkspaces')}</span>
                      </div>
                    ) : (
                      <div className="space-y-3 mt-1">
                        {/* Personal Cloud Workspaces */}
                        <div>
                          <div className="px-2 py-0.5 text-[10px] font-semibold text-tx-muted flex items-center justify-between">
                            <div className="flex items-center gap-1.5">
                              <span>{t('account.scopeSwitcher.personalSection')}</span>
                              <span className="rounded bg-sky-500/10 text-sky-700 dark:text-sky-400 border border-sky-500/20 px-1 py-0.2 text-[9px] font-medium lowercase">
                                {workspaces.length}
                              </span>
                            </div>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setIsCreatingCloudWs(true);
                                setEditingCloudWsId(null);
                                setCloudWsError(null);
                              }}
                              className="flex items-center gap-1 text-[10px] font-medium text-sky-700 dark:text-sky-400 hover:text-sky-800 dark:hover:text-sky-300 hover:bg-sky-500/10 px-1.5 py-0.5 rounded transition"
                              title={t('account.scopeSwitcher.createOnlineWorkspaceTitle')}
                            >
                              <Plus className="h-3 w-3" />
                              <span>{t('account.scopeSwitcher.newButton')}</span>
                            </button>
                          </div>

                          {/* Inline Create Input for Cloud Workspace */}
                          {isCreatingCloudWs && (
                            <div className="p-2 my-1 rounded-lg border border-sky-500/30 bg-sky-500/5 dark:bg-sky-950/20 animate-in fade-in duration-100">
                              <div className="text-[10px] text-sky-700 dark:text-sky-400/90 font-medium mb-1">
                                {t('account.scopeSwitcher.newOnlineWorkspaceTitle')}
                              </div>
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  autoFocus
                                  placeholder={t('account.scopeSwitcher.newOnlineWorkspacePlaceholder')}
                                  value={newCloudWsName}
                                  onChange={(e) => setNewCloudWsName(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleCreateCloudWorkspace();
                                    if (e.key === 'Escape') {
                                      setIsCreatingCloudWs(false);
                                      setNewCloudWsName('');
                                      setCloudWsError(null);
                                    }
                                  }}
                                  className="flex-1 rounded-md border border-line bg-card px-2 py-1 text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none"
                                />
                                <button
                                  onClick={handleCreateCloudWorkspace}
                                  disabled={!newCloudWsName.trim() || isSubmittingCloudWs}
                                  className="flex items-center gap-1 rounded-md bg-sky-600 hover:bg-sky-500 dark:bg-sky-500 dark:hover:bg-sky-400 px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-40 transition"
                                >
                                  {isSubmittingCloudWs ? <Loader2 className="h-3 w-3 animate-spin" /> : t('account.scopeSwitcher.addButton')}
                                </button>
                                <button
                                  onClick={() => {
                                    setIsCreatingCloudWs(false);
                                    setNewCloudWsName('');
                                    setCloudWsError(null);
                                  }}
                                  className="rounded-md p-1 text-tx-muted hover:text-tx-primary transition"
                                  title={t('common.actions.cancel')}
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                              {cloudWsError && (
                                <div className="text-[10px] text-rose-600 dark:text-rose-400 mt-1">{cloudWsError}</div>
                              )}
                            </div>
                          )}

                          {/* Workspaces List */}
                          <div className="space-y-0.5 mt-1">
                            {filteredWorkspaces.map((ws) => {
                              const isSelected =
                                !isOffline &&
                                activeScope?.type === 'workspace' &&
                                activeScope.id === ws.id;
                              const isEditing = editingCloudWsId === ws.id;

                              if (isEditing) {
                                return (
                                  <div
                                    key={ws.id}
                                    className="flex items-center gap-1.5 p-1 rounded-lg bg-card border border-sky-500/30 my-0.5"
                                  >
                                    <input
                                      type="text"
                                      autoFocus
                                      value={editingCloudWsName}
                                      onChange={(e) => setEditingCloudWsName(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') handleRenameCloudWorkspace(ws.id);
                                        if (e.key === 'Escape') setEditingCloudWsId(null);
                                      }}
                                      className="flex-1 rounded px-1.5 py-0.5 text-xs bg-element text-tx-primary focus:outline-none focus:ring-1 focus:ring-sky-500"
                                    />
                                    <button
                                      onClick={() => handleRenameCloudWorkspace(ws.id)}
                                      disabled={isSubmittingCloudWs}
                                      className="p-1 text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 transition"
                                      title={t('account.scopeSwitcher.saveNameTitle')}
                                    >
                                      {isSubmittingCloudWs ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                                    </button>
                                    <button
                                      onClick={() => setEditingCloudWsId(null)}
                                      className="p-1 text-tx-muted hover:text-tx-primary transition"
                                      title={t('common.actions.cancel')}
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                );
                              }

                              return (
                                <div
                                  key={ws.id}
                                  onClick={() =>
                                    handleSelectScope({
                                      type: 'workspace',
                                      id: ws.id,
                                      name: ws.name,
                                      role: 'owner',
                                    })
                                  }
                                  className={`group w-full flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition cursor-pointer ${
                                    isSelected
                                      ? 'bg-sky-500/10 text-sky-800 dark:text-sky-300 font-semibold border border-sky-500/20'
                                      : 'text-tx-secondary hover:bg-hover hover:text-tx-primary border border-transparent'
                                  }`}
                                >
                                  <div className="flex items-center gap-2 truncate min-w-0 mr-2">
                                    <User className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                                    <span className="truncate">{ws.name}</span>
                                    {ws.is_default && (
                                      <span className="rounded bg-sky-500/10 text-sky-700 dark:text-sky-400/80 border border-sky-500/20 px-1 py-0.2 text-[8px] font-semibold shrink-0">
                                        {t('account.scopeSwitcher.defaultBadge')}
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    {/* Hover Action Buttons */}
                                    <div className="hidden group-hover:flex items-center gap-0.5">
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setEditingCloudWsId(ws.id);
                                          setEditingCloudWsName(ws.name);
                                          setCloudWsError(null);
                                        }}
                                        className="p-1 rounded text-tx-muted hover:text-tx-primary hover:bg-hover transition"
                                        title={t('account.scopeSwitcher.renameWorkspaceTitle')}
                                      >
                                        <Pencil className="h-3 w-3" />
                                      </button>
                                      {!ws.is_default && (
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setDeletingCloudWs(ws);
                                          }}
                                          className="p-1 rounded text-tx-muted hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition"
                                          title={t('account.scopeSwitcher.deleteWorkspaceTitle')}
                                        >
                                          <Trash2 className="h-3 w-3" />
                                        </button>
                                      )}
                                    </div>

                                    <span className="rounded bg-sky-500/10 text-sky-700 dark:text-sky-400 border border-sky-500/20 px-1 py-0.2 text-[9px] uppercase font-bold group-hover:hidden">
                                      {t('account.scopeSwitcher.onlineBadge')}
                                    </span>
                                    {isSelected && <Check className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 shrink-0 group-hover:hidden" />}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Team Projects 2-Level Accordion */}
                        {filteredTeams.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="px-2 py-0.5 text-[10px] font-semibold text-tx-muted flex items-center justify-between">
                              <span>{t('account.scopeSwitcher.teamProjectsSection')}</span>
                              <span className="text-[9px] text-tx-faint font-normal">
                                {t('account.scopeSwitcher.clickTeamToExpand')}
                              </span>
                            </div>
                            {filteredTeams.map((team) => {
                              const isExpanded = isTeamExpanded(team.id);
                              const projs = teamProjects[team.id];
                              const isLoadingThisTeam = loadingTeams[team.id];
                              const isTeamActive =
                                !isOffline &&
                                activeScope?.type === 'project' &&
                                activeScope.teamId === team.id;

                              return (
                                <div
                                  key={team.id}
                                  className="rounded-lg border border-line bg-card/60 dark:bg-card/40 overflow-hidden transition"
                                >
                                  {/* Team Accordion Header */}
                                  <div
                                    role="button"
                                    tabIndex={0}
                                    onClick={() => handleToggleTeam(team.id)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        handleToggleTeam(team.id);
                                      }
                                    }}
                                    className="w-full flex items-center justify-between px-2.5 py-1.5 text-left text-xs font-semibold text-tx-primary hover:bg-hover transition group select-none cursor-pointer"
                                  >
                                    <div className="flex items-center gap-2 min-w-0 flex-1 mr-1">
                                      <ChevronRight
                                        className={`h-3.5 w-3.5 text-tx-muted transition-transform duration-150 shrink-0 ${
                                          isExpanded ? 'rotate-90 text-indigo-600 dark:text-indigo-400' : 'group-hover:text-tx-primary'
                                        }`}
                                      />
                                      <Users className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                                      <span className="truncate">{team.name}</span>
                                    </div>

                                    <div className="flex items-center gap-1.5 shrink-0">
                                      {isTeamActive && (
                                        <span
                                          className="h-1.5 w-1.5 rounded-full bg-indigo-500 dark:bg-indigo-400 shrink-0"
                                          title={t('account.scopeSwitcher.activeTeamScope')}
                                        />
                                      )}
                                      {isLoadingThisTeam ? (
                                        <Loader2 className="h-3 w-3 animate-spin text-indigo-600 dark:text-indigo-400" />
                                      ) : projs !== undefined && (projs.length > 0 || fetchedTeamsRef.current.has(team.id)) ? (
                                        <div className="flex items-center gap-1">
                                          <button
                                            type="button"
                                            onClick={(e) => handleRefreshTeamProjects(team.id, e)}
                                            className="p-1 rounded text-tx-muted hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-hover transition"
                                            title={t('account.scopeSwitcher.refreshTeamProjectsTitle', { name: team.name })}
                                          >
                                            <RefreshCw className="h-2.5 w-2.5" />
                                          </button>
                                          <span className="rounded-full bg-element px-1.5 py-0.2 text-[9px] font-mono text-tx-secondary">
                                            {projs.length}
                                          </span>
                                        </div>
                                      ) : (
                                        <span className="rounded bg-element px-1.5 py-0.5 text-[9px] text-tx-secondary font-medium">
                                          {t('account.scopeSwitcher.loadButton')}
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  {/* Accordion Content: Projects */}
                                  {isExpanded && (
                                    <div className="border-t border-line bg-element/30 p-1 space-y-0.5 animate-in fade-in duration-100">
                                      {isLoadingThisTeam && (!projs || projs.length === 0) ? (
                                        <div className="flex items-center justify-center py-2.5 text-xs text-tx-muted gap-1.5">
                                          <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600 dark:text-indigo-400" />
                                          <span>{t('account.scopeSwitcher.loadingProjects')}</span>
                                        </div>
                                      ) : !projs && !fetchedTeamsRef.current.has(team.id) ? (
                                        <div className="py-2 text-center text-[11px] text-tx-muted italic">
                                          <button
                                            type="button"
                                            onClick={() => handleToggleTeam(team.id)}
                                            className="text-indigo-600 dark:text-indigo-400 hover:underline"
                                          >
                                            {t('account.scopeSwitcher.clickToLoadProjects')}
                                          </button>
                                        </div>
                                      ) : projs && projs.length === 0 ? (
                                        <div className="py-2 text-center text-[11px] text-tx-muted italic">
                                          {t('account.scopeSwitcher.noProjectsInTeam')}
                                        </div>
                                      ) : projs ? (
                                        projs
                                          .filter(
                                            (proj) =>
                                              !searchLower ||
                                              String(team?.name || '').toLowerCase().includes(searchLower) ||
                                              String(proj?.name || '').toLowerCase().includes(searchLower)
                                          )
                                          .map((proj) => {
                                            const isSelected =
                                              !isOffline &&
                                              activeScope?.type === 'project' &&
                                              activeScope.id === proj.id;
                                            return (
                                              <button
                                                key={proj.id}
                                                onClick={() =>
                                                  handleSelectScope({
                                                    type: 'project',
                                                    id: proj.id,
                                                    name: proj.name,
                                                    teamId: team.id,
                                                    teamName: team.name,
                                                    role: proj.user_role || 'reader',
                                                    permissions: proj.permissions,
                                                  })
                                                }
                                                className={`w-full flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                                                  isSelected
                                                    ? 'bg-indigo-500/15 text-indigo-800 dark:text-indigo-300 font-semibold border border-indigo-500/30'
                                                    : 'text-tx-secondary hover:bg-hover hover:text-tx-primary border border-transparent'
                                                }`}
                                              >
                                                <div className="flex items-center gap-2 truncate">
                                                  <FolderGit2 className="h-3.5 w-3.5 text-tx-muted shrink-0" />
                                                  <span className="truncate">{proj.name}</span>
                                                </div>
                                                <div className="flex items-center gap-1.5 shrink-0">
                                                  <span className="rounded bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border border-indigo-500/20 px-1 py-0.2 text-[9px] uppercase font-bold">
                                                    {t('account.scopeSwitcher.onlineBadge')}
                                                  </span>
                                                  {proj.user_role && (
                                                    <span className="rounded bg-element px-1 py-0.2 text-[9px] text-tx-secondary uppercase font-medium">
                                                      {proj.user_role}
                                                    </span>
                                                  )}
                                                  {isSelected && (
                                                    <Check className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                                                  )}
                                                </div>
                                              </button>
                                            );
                                          })
                                      ) : null}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {filteredWorkspaces.length === 0 && filteredTeams.length === 0 && (
                          <div className="py-3 text-center text-xs text-tx-muted">
                            {t('account.scopeSwitcher.noOnlineWorkspacesOrProjects')}
                          </div>
                        )}
                      </div>
                    )
                  ) : (
                    <div className="mt-2 rounded-xl border border-dashed border-line bg-card/50 p-3 text-center">
                      <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400 mb-2 border border-sky-500/20">
                        <Cloud className="h-4 w-4" />
                      </div>
                      <div className="text-xs font-semibold text-tx-primary">
                        {t('account.scopeSwitcher.onlineCloudWorkspacesTitle')}
                      </div>
                      <p className="mt-1 text-[11px] text-tx-muted leading-relaxed">
                        {t('account.scopeSwitcher.connectAccountPrompt')}
                      </p>
                      <button
                        onClick={() => {
                          setIsOpen(false);
                          onOpenCloudAuth();
                        }}
                        className="mt-2.5 w-full rounded-lg bg-gradient-to-r from-sky-500 to-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow hover:from-sky-400 hover:to-blue-500 transition"
                      >
                        {t('account.scopeSwitcher.connectCloudAccount')}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer Controls */}
            {!isOfflineOnly && isCloudSessionActive(cloudConfig) && (
              <div className="mt-2 border-t border-line pt-1.5 space-y-1.5">
                {syncStatus === 'error' && syncError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] leading-snug text-rose-600 dark:text-rose-300"
                  >
                    {syncError}
                  </div>
                )}
                <button
                  onClick={() => {
                    setIsOpen(false);
                    if (signingOut.current) return;
                    signingOut.current = true;
                    const signOutCloud = store.getState().signOutCloud;
                    const task = signOutCloud
                      ? signOutCloud({ authProvider })
                      : Promise.resolve(logoutCloud());
                    void task
                      .catch((error) => console.warn('Unexpected sign-out failure:', error))
                      .finally(() => {
                        signingOut.current = false;
                      });
                  }}
                  className="w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition"
                >
                  <LogOut className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                  <span>{t('account.scopeSwitcher.signOutAndDisconnect')}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Confirmation Modal for Offline Workspace Deletion */}
      <ConfirmModal
        isOpen={Boolean(deletingWs)}
        onClose={() => setDeletingWs(null)}
        onConfirm={handleDeleteWorkspace}
        title={t('account.scopeSwitcher.deleteOfflineConfirmTitle')}
        message={
          <span>
            {tRich(
              'account.scopeSwitcher.deleteOfflineConfirmMessage',
              { name: deletingWs?.name || '' },
              { strong: (content) => <strong className="text-tx-primary">{content}</strong> }
            )}
          </span>
        }
        confirmText={t('account.scopeSwitcher.deleteWorkspaceAction')}
        variant="danger"
      />

      {/* Confirmation Modal for Cloud Workspace Deletion */}
      <ConfirmModal
        isOpen={Boolean(deletingCloudWs)}
        onClose={() => setDeletingCloudWs(null)}
        onConfirm={handleDeleteCloudWorkspace}
        title={t('account.scopeSwitcher.deleteCloudConfirmTitle')}
        message={
          <span>
            {tRich(
              'account.scopeSwitcher.deleteCloudConfirmMessage',
              { name: deletingCloudWs?.name || '' },
              { strong: (content) => <strong className="text-tx-primary">{content}</strong> }
            )}
          </span>
        }
        confirmText={t('account.scopeSwitcher.deleteWorkspaceAction')}
        variant="danger"
        isLoading={isSubmittingCloudWs}
      />
    </>
  );
};
