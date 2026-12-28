import React, { useState, useEffect, useRef } from 'react';
import {
  FolderGit2,
  Users,
  Plus,
  Shield,
  Trash2,
  Search,
  Loader2,
  UserCheck,
  AlertCircle,
  X,
  Info,
  Pencil,
  Folder,
  Layers,
  ChevronDown,
  ChevronRight,
  FolderInput,
  ArrowLeft,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useHubStore } from '../store/useHubStore';
import { t } from '@airrest/common/i18n';
import { tRich } from '@airrest/common/i18n/rich';
import { hasSystemCapability, sortMembersByRoleAndName } from '../lib/permissions';
import {
  apiListTeams,
  apiListTeamProjects,
  apiCreateProject,
  apiUpdateProject,
  apiDeleteProject,
  apiListProjectMembers,
  apiAddProjectMember,
  apiRemoveProjectMember,
  apiListTeamMembers,
  apiListProjectCollections,
  apiGetCollection,
  apiListProjectEnvironments,
  apiUpdateCollectionPermission,
  apiUpdateEnvironmentPermission,
  apiDeleteCollection,
  apiDeleteEnvironment,
  apiMoveCollection,
  apiGetClientFeaturePolicy,
} from '../lib/api';
import {
  Team,
  Project,
  ProjectMember,
  TeamMember,
  Collection,
  Environment,
  ProjectRole,
  CollectionItem,
} from '../types';
import { ConfirmModal } from '../components/ConfirmModal';
import { renderHubModal } from '../components/HubModal';
import { renderEditMemberRoleModal } from '../components/EditMemberRoleModal';
import { renderMemberMultiSelectPicker } from '../components/MemberMultiSelectPicker';
import { AuditMetadataBanner } from '../components/AuditMetadataBanner';
import { renderMemberAuditDetailRow } from '../components/MemberAuditDetailRow';
import { normalizeEnvironmentVariables } from '../lib/environmentVariables';
import { mapConcurrent, toErrorMessage, getErrorStatus, getErrorCode, getConflictVersion } from '../lib/hubHelpers';
import { ROLE_RANK } from '@airrest/common/jwt';

export const ProjectsView: React.FC = () => {
  const apiUrl = useHubStore((state) => state.apiUrl);
  const token = useHubStore((state) => state.token);
  const refreshToken = useHubStore((state) => state.refreshToken);
  const user = useHubStore((state) => state.user);
  const selectedTeamId = useHubStore((state) => state.selectedTeamId);
  const setSelectedTeamId = useHubStore((state) => state.setSelectedTeamId);
  const selectedProjectId = useHubStore((state) => state.selectedProjectId);
  const setSelectedProjectId = useHubStore((state) => state.setSelectedProjectId);
  const featurePolicy = useHubStore((state) => state.featurePolicy);
  const featurePolicyFetchedAt = useHubStore((state) => state.featurePolicyFetchedAt);
  const setFeaturePolicy = useHubStore((state) => state.setFeaturePolicy);

  const [teams, setTeams] = useState<Team[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectMembers, setProjectMembers] = useState<ProjectMember[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);

  const [isLoadingProjects, setIsLoadingProjects] = useState(false);
  const [isPolicyFetchError, setIsPolicyFetchError] = useState(false);
  const [isLoadingMembers, setIsLoadingMembers] = useState(false);
  const [searchProject, setSearchProject] = useState('');
  const [mobileView, setMobileView] = useState<'list' | 'detail'>('list');

  // Modals
  const [isCreateProjOpen, setIsCreateProjOpen] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjDesc, setNewProjDesc] = useState('');
  const [isCreatingProj, setIsCreatingProj] = useState(false);

  const [isEditProjOpen, setIsEditProjOpen] = useState(false);
  const [editProjName, setEditProjName] = useState('');
  const [editProjDesc, setEditProjDesc] = useState('');
  const [isUpdatingProj, setIsUpdatingProj] = useState(false);

  const [isAssignMemberOpen, setIsAssignMemberOpen] = useState(false);
  const [memberFilterQuery, setMemberFilterQuery] = useState('');
  const [selectedUserIdsToAssign, setSelectedUserIdsToAssign] = useState<string[]>([]);
  const [assignedRole, setAssignedRole] = useState<'admin' | 'maintainer' | 'contributor' | 'reader'>('contributor');
  const [isAssigningMember, setIsAssigningMember] = useState(false);

  const [editingMember, setEditingMember] = useState<ProjectMember | null>(null);
  const [editRole, setEditRole] = useState<'admin' | 'maintainer' | 'contributor' | 'reader'>('contributor');
  const [selfDemoteConfirmed, setSelfDemoteConfirmed] = useState(false);
  const [isUpdatingRole, setIsUpdatingRole] = useState(false);
  const [expandedMemberIds, setExpandedMemberIds] = useState<string[]>([]);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [assignMemberError, setAssignMemberError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  // Sub-tabs: 'members' | 'collections' | 'environments'
  const [projectSubTab, setProjectSubTab] = useState<'members' | 'collections' | 'environments'>('members');
  const [collections, setCollections] = useState<Collection[]>([]);
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [revealedEnvVars, setRevealedEnvVars] = useState<Record<string, boolean>>({});
  const [isLoadingCollections, setIsLoadingCollections] = useState(false);
  const [isLoadingEnvironments, setIsLoadingEnvironments] = useState(false);
  const [workspaceAccessRestricted, setWorkspaceAccessRestricted] = useState(false);
  const [searchCollection, setSearchCollection] = useState('');
  const [searchEnvironment, setSearchEnvironment] = useState('');
  const [collapsedCollections, setCollapsedCollections] = useState<Record<string, boolean>>({});

  // Permission Modal
  const [permModalItem, setPermModalItem] = useState<{
    type: 'collection' | 'environment';
    id: string;
    name: string;
    currentRole: ProjectRole;
    version: number;
  } | null>(null);
  const [selectedPermRole, setSelectedPermRole] = useState<ProjectRole>('reader');
  const [isUpdatingPerm, setIsUpdatingPerm] = useState(false);

  // Move Collection Modal
  const [moveColItem, setMoveColItem] = useState<{ id: string; name: string; min_role?: ProjectRole } | null>(null);
  const [targetMoveProjectId, setTargetMoveProjectId] = useState<string>('');
  const [isMovingCol, setIsMovingCol] = useState(false);

  const isAuthenticated = Boolean(token);
  const teamsSeqRef = useRef(0);
  const projectsSeqRef = useRef(0);
  const membersSeqRef = useRef(0);
  const resourcesSeqRef = useRef(0);

  // 1. Load teams list
  useEffect(() => {
    if (!isAuthenticated) return;
    const seq = ++teamsSeqRef.current;
    let cancelled = false;
    const loadTeams = async () => {
      const live = useHubStore.getState();
      if (!live.token) return;
      try {
        const data = await apiListTeams(apiUrl, live.token, live.refreshToken || undefined);
        if (cancelled || seq !== teamsSeqRef.current) return;
        setTeams(data);
        if (!data.some((team) => team.id === useHubStore.getState().selectedTeamId)) {
          setSelectedTeamId(data[0]?.id || null);
        }
      } catch (err) {
        if (!cancelled && seq === teamsSeqRef.current) {
          setErrorMsg(err instanceof Error ? err.message : t('hub.teams.loadTeamsFailed'));
        }
      }
    };
    loadTeams();
    return () => { cancelled = true; };
  }, [apiUrl, isAuthenticated, user?.id]);

  // 2. Load projects for selected team
  useEffect(() => {
    const seq = ++projectsSeqRef.current;
    setProjects([]);
    setTeamMembers([]);
    setIsLoadingProjects(false);
    if (!selectedTeamId || !isAuthenticated) return;
    let cancelled = false;
    const loadProjects = async () => {
      const live = useHubStore.getState();
      if (!live.token) return;
      setIsLoadingProjects(true);
      setErrorMsg(null);
      try {
        const [projData, tmData] = await Promise.all([
          apiListTeamProjects(apiUrl, live.token, selectedTeamId, live.refreshToken || undefined),
          apiListTeamMembers(apiUrl, live.token, selectedTeamId, live.refreshToken || undefined),
        ]);
        if (cancelled || seq !== projectsSeqRef.current || useHubStore.getState().selectedTeamId !== selectedTeamId) return;
        setProjects(projData);
        setTeamMembers(tmData);

        if (projData.length > 0) {
          if (!projData.some((p) => p.id === useHubStore.getState().selectedProjectId)) {
            setSelectedProjectId(projData[0].id);
          }
        } else {
          setSelectedProjectId(null);
        }
      } catch (err: unknown) {
        if (!cancelled && seq === projectsSeqRef.current) setErrorMsg(toErrorMessage(err, t('hub.projects.loadFailed')));
      } finally {
        if (!cancelled && seq === projectsSeqRef.current) setIsLoadingProjects(false);
      }
    };
    loadProjects();
    return () => { cancelled = true; };
  }, [selectedTeamId, apiUrl, isAuthenticated, user?.id]);

  // 3. Load project members for selected project
  useEffect(() => {
    const seq = ++membersSeqRef.current;
    setProjectMembers([]);
    setExpandedMemberIds([]);
    setIsLoadingMembers(false);
    if (!selectedProjectId || !isAuthenticated) return;
    let cancelled = false;
    const loadMembers = async () => {
      const live = useHubStore.getState();
      if (!live.token) return;
      setIsLoadingMembers(true);
      try {
        const data = await apiListProjectMembers(apiUrl, live.token, selectedProjectId, live.refreshToken || undefined);
        if (cancelled || seq !== membersSeqRef.current || useHubStore.getState().selectedProjectId !== selectedProjectId) return;
        setProjectMembers(data);
      } catch (err) {
        if (!cancelled && seq === membersSeqRef.current) {
          setErrorMsg(err instanceof Error ? err.message : t('hub.projects.loadMembersFailed'));
        }
      } finally {
        if (!cancelled && seq === membersSeqRef.current) setIsLoadingMembers(false);
      }
    };
    loadMembers();
    return () => { cancelled = true; };
  }, [selectedProjectId, apiUrl, isAuthenticated, user?.id]);

  // 4. Load project collections and environments for selected project
  useEffect(() => {
    const seq = ++resourcesSeqRef.current;
    setCollections([]);
    setEnvironments([]);
    setRevealedEnvVars({});
    setWorkspaceAccessRestricted(false);
    setIsLoadingCollections(false);
    setIsLoadingEnvironments(false);
    if (!selectedProjectId || !isAuthenticated) return;
    let cancelled = false;
    const loadResources = async () => {
      const live = useHubStore.getState();
      if (!live.token) return;
      setIsLoadingCollections(true);
      setIsLoadingEnvironments(true);
      try {
        const [colList, envData] = await Promise.all([
          apiListProjectCollections(apiUrl, live.token, selectedProjectId, live.refreshToken || undefined),
          apiListProjectEnvironments(apiUrl, live.token, selectedProjectId, live.refreshToken || undefined),
        ]);
        if (cancelled || seq !== resourcesSeqRef.current) return;
        const colDetails = await mapConcurrent(colList, 4, async (c) => {
          const latest = useHubStore.getState();
          try {
            return await apiGetCollection(apiUrl, latest.token || live.token!, c.id, latest.refreshToken || undefined);
          } catch {
            return { ...c, items: [], detailsLoadFailed: true };
          }
        });
        if (cancelled || seq !== resourcesSeqRef.current || useHubStore.getState().selectedProjectId !== selectedProjectId) return;
        setWorkspaceAccessRestricted(false);
        setCollections(colDetails);
        setEnvironments(envData);
      } catch (err) {
        if (!cancelled && seq === resourcesSeqRef.current && useHubStore.getState().selectedProjectId === selectedProjectId) {
          setCollections([]);
          setEnvironments([]);
        }
        if (!cancelled && seq === resourcesSeqRef.current) {
          const status = getErrorStatus(err);
          const isRestrictedNonBypass =
            (hasSystemCapability(live.user, 'projects:manage_all') || hasSystemCapability(live.user, 'projects:read_all')) &&
            !hasSystemCapability(live.user, 'workspace:bypass');
          if (status === 403 && isRestrictedNonBypass) {
            setWorkspaceAccessRestricted(true);
          } else {
            setErrorMsg(err instanceof Error ? err.message : t('hub.projects.loadResourcesFailed'));
          }
        }
      } finally {
        if (!cancelled && seq === resourcesSeqRef.current) {
          setIsLoadingCollections(false);
          setIsLoadingEnvironments(false);
        }
      }
    };
    loadResources();
    return () => { cancelled = true; };
  }, [selectedProjectId, apiUrl, isAuthenticated, user?.id]);

  const refreshResources = async () => {
    const targetProjectId = selectedProjectId;
    const live = useHubStore.getState();
    if (!targetProjectId || !live.token) return;
    try {
      const [colList, envData] = await Promise.all([
        apiListProjectCollections(apiUrl, live.token, targetProjectId, live.refreshToken || undefined),
        apiListProjectEnvironments(apiUrl, live.token, targetProjectId, live.refreshToken || undefined),
      ]);
      const colDetails = await mapConcurrent(colList, 4, async (c) => {
        const latest = useHubStore.getState();
        try {
          return await apiGetCollection(apiUrl, latest.token || live.token!, c.id, latest.refreshToken || undefined);
        } catch {
          return { ...c, items: [], detailsLoadFailed: true };
        }
      });
      if (useHubStore.getState().selectedProjectId !== targetProjectId) return;
      setWorkspaceAccessRestricted(false);
      setCollections(colDetails);
      setEnvironments(envData);
    } catch (err) {
      const status = getErrorStatus(err);
      const isRestrictedNonBypass =
        (hasSystemCapability(live.user, 'projects:manage_all') || hasSystemCapability(live.user, 'projects:read_all')) &&
        !hasSystemCapability(live.user, 'workspace:bypass');
      if (status === 403 && isRestrictedNonBypass) {
        setWorkspaceAccessRestricted(true);
      } else {
        setErrorMsg(err instanceof Error ? err.message : t('hub.projects.loadResourcesFailed'));
      }
    }
  };

  const refreshFeaturePolicy = async () => {
    const live = useHubStore.getState();
    if (!live.token) return;
    try {
      const policy = await apiGetClientFeaturePolicy(apiUrl, live.token, live.refreshToken || undefined);
      setIsPolicyFetchError(false);
      setFeaturePolicy(policy, Date.now());
    } catch {
      setIsPolicyFetchError(true);
      setFeaturePolicy(null);
    }
  };

  useEffect(() => {
    if (!token) return;
    const live = useHubStore.getState();
    const isFresh = Boolean(
      live.featurePolicy &&
      live.featurePolicyFetchedAt &&
      Date.now() - live.featurePolicyFetchedAt < 30 * 60 * 1000
    );
    if (!isFresh) {
      void refreshFeaturePolicy();
    }
  }, [apiUrl, token]);

  const activeProject = projects.find((p) => p.id === selectedProjectId);
  const handleToggleExpandMember = (memberUserId: string) => {
    setExpandedMemberIds((prev) =>
      prev.includes(memberUserId) ? prev.filter((id) => id !== memberUserId) : [...prev, memberUserId]
    );
  };

  const handleMemberRowClick = (memberUserId: string) => {
    if (typeof window !== 'undefined' && typeof window.getSelection === 'function') {
      const selectedText = window.getSelection()?.toString() ?? '';
      if (selectedText.trim().length > 0) return;
    }
    handleToggleExpandMember(memberUserId);
  };

  const activeTeam = teams.find((team) => team.id === selectedTeamId);
  const isGlobalProjectAdmin = hasSystemCapability(user, 'projects:manage_all');
  const hasWorkspaceBypass = hasSystemCapability(user, 'workspace:bypass');
  const isExplicitTeamAdmin = activeTeam?.user_role === 'admin';
  const isTeamAdmin = isGlobalProjectAdmin || isExplicitTeamAdmin;
  const canEditProject = isTeamAdmin || activeProject?.user_role === 'admin';
  const canModifyProjectData =
    hasWorkspaceBypass ||
    isExplicitTeamAdmin ||
    activeProject?.user_role === 'admin' ||
    activeProject?.user_role === 'maintainer';
  const canManagePermissions = canModifyProjectData;
  const isNonBypassUamProject =
    isGlobalProjectAdmin &&
    !hasWorkspaceBypass &&
    !isExplicitTeamAdmin &&
    activeProject?.user_role !== 'admin';

  const isPolicyFresh = Boolean(
    featurePolicy &&
    featurePolicyFetchedAt &&
    Date.now() - featurePolicyFetchedAt < 30 * 60 * 1000
  );
  const isMoveAllowed = isPolicyFresh && featurePolicy?.flags?.['collection.move'] === true;
  const isDeleteAllowed = isPolicyFresh && featurePolicy?.flags?.['collection.delete'] === true;

  const canMoveCollection = canModifyProjectData && isMoveAllowed;
  const canDeleteCollection = canModifyProjectData && isDeleteAllowed;

  const getEligibleTargetProjects = (minRole: ProjectRole = 'reader') =>
    projects.filter((p) => {
      if (p.id === selectedProjectId) return false;
      if (hasWorkspaceBypass || isExplicitTeamAdmin) return true;
      const role = p.user_role as ProjectRole | undefined;
      if (!role || !(role in ROLE_RANK)) return false;
      const requiredRank = Math.max(ROLE_RANK.maintainer, ROLE_RANK[minRole] || ROLE_RANK.reader);
      return ROLE_RANK[role] >= requiredRank;
    });

  const eligibleTargetProjects = getEligibleTargetProjects(moveColItem?.min_role || 'reader');

  const handleOpenMoveCollection = (col: { id: string; name: string; min_role?: ProjectRole }) => {
    setMoveColItem(col);
    const targets = getEligibleTargetProjects(col.min_role || 'reader');
    setTargetMoveProjectId(targets[0]?.id || '');
    setErrorMsg(null);
  };

  const handleCloseMoveCollection = () => {
    setMoveColItem(null);
    setTargetMoveProjectId('');
    setErrorMsg(null);
  };

  const handleConfirmMoveCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    const live = useHubStore.getState();
    if (!live.token || !moveColItem || !targetMoveProjectId) return;
    setIsMovingCol(true);
    setErrorMsg(null);
    try {
      await apiMoveCollection(apiUrl, live.token, moveColItem.id, targetMoveProjectId, undefined, live.refreshToken || undefined);
      handleCloseMoveCollection();
      if (useHubStore.getState().selectedProjectId !== selectedProjectId) return;
      if (selectedProjectId) {
        await refreshResources();
      }
    } catch (err: unknown) {
      const msg = toErrorMessage(err, t('hub.projects.moveFailed'));
      if (getErrorCode(err) === 'FEATURE_DISABLED' || msg.includes('FEATURE_DISABLED')) {
        await refreshFeaturePolicy();
        setErrorMsg(t('hub.projects.featureDisabledError'));
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setIsMovingCol(false);
    }
  };

  // Handle Open Permission Modal
  const handleOpenPermModal = (
    type: 'collection' | 'environment',
    id: string,
    name: string,
    currentRole: ProjectRole = 'reader',
    version: number = 1
  ) => {
    setPermModalItem({ type, id, name, currentRole, version });
    setSelectedPermRole(currentRole);
    setErrorMsg(null);
  };

  const handleClosePermModal = () => {
    setPermModalItem(null);
    setSelectedPermRole('reader');
    setErrorMsg(null);
  };

  // Handle Save Permission
  const handleSavePermission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !permModalItem) return;
    setIsUpdatingPerm(true);
    setErrorMsg(null);
    try {
      if (permModalItem.type === 'collection') {
        const updated = await apiUpdateCollectionPermission(
          apiUrl,
          token,
          permModalItem.id,
          permModalItem.name,
          selectedPermRole,
          permModalItem.version,
          refreshToken || undefined
        );
        setCollections((prev) =>
          prev.map((c) =>
            c.id === permModalItem.id
              ? { ...c, min_role: selectedPermRole, version: updated.version || c.version + 1 }
              : c
          )
        );
      } else {
        const updated = await apiUpdateEnvironmentPermission(
          apiUrl,
          token,
          permModalItem.id,
          selectedPermRole,
          permModalItem.version,
          refreshToken || undefined
        );
        setEnvironments((prev) =>
          prev.map((env) =>
            env.id === permModalItem.id
              ? { ...env, min_role: selectedPermRole, version: updated.version || env.version + 1 }
              : env
          )
        );
      }
      handleClosePermModal();
    } catch (err: unknown) {
      const newVersion = getConflictVersion(err, permModalItem.version + 1);
      if (newVersion !== null) {
        setPermModalItem((prev) => (prev ? { ...prev, version: newVersion } : null));
        if (permModalItem.type === 'collection') {
          setCollections((prev) =>
            prev.map((c) => (c.id === permModalItem.id ? { ...c, version: newVersion } : c))
          );
        } else {
          setEnvironments((prev) =>
            prev.map((env) => (env.id === permModalItem.id ? { ...env, version: newVersion } : env))
          );
        }
        setErrorMsg(t('hub.projects.permissionConflictError', { version: newVersion }));
      } else {
        setErrorMsg(toErrorMessage(err, t('hub.projects.updatePermissionFailed')));
      }
    } finally {
      setIsUpdatingPerm(false);
    }
  };

  const toggleCollectionCollapse = (colId: string) => {
    setCollapsedCollections((prev) => ({
      ...prev,
      [colId]: !prev[colId],
    }));
  };

  const getMethodBadgeClass = (method: string) => {
    switch (method.toUpperCase()) {
      case 'GET':
        return 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20';
      case 'POST':
        return 'bg-sky-500/10 text-sky-400 border border-sky-500/20';
      case 'PUT':
        return 'bg-amber-500/10 text-amber-400 border border-amber-500/20';
      case 'DELETE':
        return 'bg-rose-500/10 text-rose-400 border border-rose-500/20';
      case 'PATCH':
        return 'bg-purple-500/10 text-purple-400 border border-purple-500/20';
      default:
        return 'bg-zinc-800 text-zinc-300 border border-zinc-700';
    }
  };

  const getMinRoleBadge = (role: ProjectRole = 'reader') => {
    switch (role) {
      case 'admin':
        return {
          label: t('hub.projects.minRoleAdminOnly'),
          badgeClass: 'bg-rose-500/10 text-rose-400 border border-rose-500/20',
        };
      case 'maintainer':
        return {
          label: t('hub.projects.minRoleMaintainer'),
          badgeClass: 'bg-amber-500/10 text-amber-400 border border-amber-500/20',
        };
      case 'contributor':
        return {
          label: t('hub.projects.minRoleContributor'),
          badgeClass: 'bg-sky-500/10 text-sky-400 border border-sky-500/20',
        };
      case 'reader':
      default:
        return {
          label: t('hub.projects.minRoleReader'),
          badgeClass: 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20',
        };
    }
  };

  const renderCollectionItems = (items: CollectionItem[] = []) => {
    const activeItems = (items || []).filter((i) => !i?.deleted_at);
    if (activeItems.length === 0) {
      return (
        <div className="py-6 text-center text-xs text-zinc-500">
          {t('hub.projects.noRequestsInCollection')}
        </div>
      );
    }

    const sortByOrder = (list: CollectionItem[]) =>
      [...list].sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0));

    const rootItems = sortByOrder(activeItems.filter((i) => !i.parent_id));
    if (rootItems.length === 0 && activeItems.length > 0) {
      return (
        <div className="px-3 py-2 text-xs text-amber-400">
          {t('hub.projects.cycleHierarchyError')}
        </div>
      );
    }
    const childMap = new Map<string, CollectionItem[]>();
    for (const item of activeItems) {
      if (item.parent_id) {
        const list = childMap.get(item.parent_id) || [];
        list.push(item);
        childMap.set(item.parent_id, list);
      }
    }
    for (const [parentId, list] of childMap.entries()) {
      childMap.set(parentId, sortByOrder(list));
    }

    const renderItem = (item: CollectionItem, depth = 0, ancestors = new Set<string>()): React.ReactNode => {
      if (ancestors.has(item.id) || depth >= 32) {
        return <div key={item.id} className="px-3 py-2 text-xs text-amber-400">{t('hub.projects.cycleHierarchyError')}</div>;
      }
      const path = new Set(ancestors);
      path.add(item.id);
      const isFolder = item.type === 'folder';
      const children = childMap.get(item.id) || [];

      if (isFolder) {
        return (
          <div key={item.id} className="space-y-1">
            <div
              className="flex items-center gap-2 py-1.5 px-3 rounded-lg bg-zinc-950/40 text-xs font-semibold text-zinc-300 border border-zinc-800/60"
              style={{ marginLeft: `${depth * 16}px` }}
            >
              <Folder className="h-3.5 w-3.5 text-amber-400 shrink-0" />
              <span className="truncate">{item.name}</span>
              <span className="text-[10px] text-zinc-500 font-normal">
                {t('hub.projects.itemCount', {
                  count: children.length,
                  noun: t(children.length === 1 ? 'hub.projects.itemSingular' : 'hub.projects.itemPlural'),
                })}
              </span>
            </div>
            {children.length > 0 && (
              <div className="space-y-1">
                {children.map((child) => renderItem(child, depth + 1, path))}
              </div>
            )}
          </div>
        );
      }

      // It is a request item - purely list title, cannot click like in extension
      const method = (typeof item.method === 'string' && item.method ? item.method : 'GET').toUpperCase();
      const displayUrl = typeof item.url === 'string'
        ? item.url
        : (item.url && typeof item.url.raw === 'string' ? item.url.raw : '');
      return (
        <div
          key={item.id}
          className="flex items-center justify-between py-1.5 px-3 rounded-lg bg-zinc-900/60 border border-zinc-800/40 text-xs cursor-default select-none transition"
          style={{ marginLeft: `${depth * 16}px` }}
          title={item.name}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wider uppercase shrink-0 ${getMethodBadgeClass(
                method
              )}`}
            >
              {method}
            </span>
            <span className="font-medium text-zinc-200 truncate">{item.name}</span>
          </div>
          {displayUrl ? (
            <span className="text-[10px] text-zinc-500 font-mono truncate max-w-xs ml-2 hidden sm:inline">
              {displayUrl}
            </span>
          ) : null}
        </div>
      );
    };

    return (
      <div className="p-3 space-y-1 bg-zinc-950/60 border-t border-zinc-800/80">
        {rootItems.length > 0
          ? rootItems.map((item) => renderItem(item, 0))
          : items.map((item) => renderItem(item, 0))}
      </div>
    );
  };

  // Handle Open Edit Project
  const handleOpenEditProject = (proj: Project) => {
    setEditProjName(proj.name);
    setEditProjDesc(proj.description || '');
    setErrorMsg(null);
    setIsEditProjOpen(true);
  };

  const handleCloseEditProject = () => {
    setIsEditProjOpen(false);
    setEditProjName('');
    setEditProjDesc('');
    setErrorMsg(null);
  };

  // Handle Update Project
  const handleUpdateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !selectedProjectId) return;
    setIsUpdatingProj(true);
    setErrorMsg(null);
    try {
      const updated = await apiUpdateProject(
        apiUrl,
        token,
        selectedProjectId,
        editProjName.trim(),
        editProjDesc.trim(),
        refreshToken || undefined
      );
      setProjects((previous) => previous.map((p) => (p.id === selectedProjectId ? { ...p, ...updated } : p)));
      handleCloseEditProject();
    } catch (err: unknown) {
      setErrorMsg(toErrorMessage(err, t('hub.projects.updateFailed')));
    } finally {
      setIsUpdatingProj(false);
    }
  };

  // Handle Create Project
  const resetCreateProjForm = () => {
    setNewProjName('');
    setNewProjDesc('');
    setErrorMsg(null);
  };

  const handleOpenCreateProj = () => {
    resetCreateProjForm();
    setIsCreateProjOpen(true);
  };

  const handleCloseCreateProj = () => {
    setIsCreateProjOpen(false);
    resetCreateProjForm();
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (!selectedTeamId) {
      setErrorMsg(t('hub.projects.selectTeamFirst'));
      return;
    }
    setIsCreatingProj(true);
    setErrorMsg(null);
    try {
      const newProj = await apiCreateProject(
        apiUrl,
        token,
        selectedTeamId,
        newProjName,
        newProjDesc,
        refreshToken || undefined
      );
      if (useHubStore.getState().selectedTeamId !== selectedTeamId) return;
      setProjects((previous) => [newProj, ...previous]);
      setSelectedProjectId(newProj.id);
      setMobileView('detail');
      handleCloseCreateProj();
    } catch (err: unknown) {
      setErrorMsg(toErrorMessage(err, t('hub.projects.createFailed')));
    } finally {
      setIsCreatingProj(false);
    }
  };

  // Toggle selection for assigning team member to project
  const toggleSelectTeamMember = (userId: string) => {
    setAssignMemberError(null);
    setSelectedUserIdsToAssign((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  // Select / Deselect all eligible team members (filtered)
  const handleSelectAllTeamMembers = (eligibleList: TeamMember[]) => {
    setSelectedUserIdsToAssign((prev) => {
      const allSelected = eligibleList.length > 0 && eligibleList.every((tm) => prev.includes(tm.user_id));
      if (allSelected) {
        const eligibleSet = new Set(eligibleList.map((tm) => tm.user_id));
        return prev.filter((id) => !eligibleSet.has(id));
      } else {
        const combined = new Set([...prev, ...eligibleList.map((tm) => tm.user_id)]);
        return Array.from(combined);
      }
    });
  };

  // Handle Assign Member(s)
  const resetAssignMemberForm = () => {
    setMemberFilterQuery('');
    setSelectedUserIdsToAssign([]);
    setAssignedRole('contributor');
    setAssignMemberError(null);
    setErrorMsg(null);
  };

  const handleOpenAssignMember = () => {
    resetAssignMemberForm();
    setIsAssignMemberOpen(true);
  };

  const handleCloseAssignMember = () => {
    setIsAssignMemberOpen(false);
    resetAssignMemberForm();
  };

  const handleAssignMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !selectedProjectId || selectedUserIdsToAssign.length === 0) return;
    setIsAssigningMember(true);
    setAssignMemberError(null);
    try {
      const results = await Promise.allSettled(
        selectedUserIdsToAssign.map((userId) =>
          apiAddProjectMember(
            apiUrl,
            token,
            selectedProjectId,
            userId,
            assignedRole,
            refreshToken || undefined
          )
        )
      );

      const successfulIds = new Set<string>();
      const failedAssignments: { userId: string; error: string }[] = [];

      results.forEach((res, index) => {
        const uid = selectedUserIdsToAssign[index];
        if (res.status === 'fulfilled') {
          successfulIds.add(uid);
        } else {
          failedAssignments.push({
            userId: uid,
            error: res.reason?.message || t('hub.projects.assignMemberItemFailed'),
          });
        }
      });

      if (useHubStore.getState().selectedProjectId === selectedProjectId) {
        const updated = await apiListProjectMembers(apiUrl, token, selectedProjectId, refreshToken || undefined);
        if (useHubStore.getState().selectedProjectId === selectedProjectId) {
          setProjectMembers(updated);
        }
      }

      if (failedAssignments.length === 0) {
        handleCloseAssignMember();
      } else {
        setSelectedUserIdsToAssign((prev) => prev.filter((id) => !successfulIds.has(id)));
        const errorList = failedAssignments
          .map((f) => {
            const tm = teamMembers.find((m) => m.user_id === f.userId);
            const name = tm?.user?.name || tm?.name || f.userId;
            return `${name}: ${f.error}`;
          })
          .join('\n');
        const prefix = successfulIds.size > 0 ? t('hub.projects.assignedPrefix', { count: successfulIds.size }) : '';
        setAssignMemberError(
          t('hub.projects.assignMembersBatchFailed', {
            prefix,
            count: failedAssignments.length,
            details: errorList,
          })
        );
      }
    } catch (err: unknown) {
      setAssignMemberError(toErrorMessage(err, t('hub.projects.assignMemberFailed')));
    } finally {
      setIsAssigningMember(false);
    }
  };

  // State for Confirmations
  const [memberToRemove, setMemberToRemove] = useState<ProjectMember | null>(null);
  const [isRemovingMember, setIsRemovingMember] = useState(false);
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);
  const [isDeletingProject, setIsDeletingProject] = useState(false);
  const [collectionToDelete, setCollectionToDelete] = useState<Collection | null>(null);
  const [isDeletingCollection, setIsDeletingCollection] = useState(false);
  const [environmentToDelete, setEnvironmentToDelete] = useState<Environment | null>(null);
  const [isDeletingEnvironment, setIsDeletingEnvironment] = useState(false);

  // Handle Remove Member Confirmation
  const confirmRemoveMember = async () => {
    if (!token || !selectedProjectId || !memberToRemove) return;
    setIsRemovingMember(true);
    setConfirmError(null);
    try {
      await apiRemoveProjectMember(apiUrl, token, selectedProjectId, memberToRemove.user_id, refreshToken || undefined);
      if (useHubStore.getState().selectedProjectId !== selectedProjectId) return;
      setProjectMembers((previous) => previous.filter((m) => m.user_id !== memberToRemove.user_id));
      setMemberToRemove(null);
      setConfirmError(null);
    } catch (err: unknown) {
      setConfirmError(toErrorMessage(err, t('hub.projects.unassignFailed')));
    } finally {
      setIsRemovingMember(false);
    }
  };

  // Handle Delete Project Confirmation
  const confirmDeleteProject = async () => {
    if (!token || !projectToDelete) return;
    setIsDeletingProject(true);
    setConfirmError(null);
    try {
      await apiDeleteProject(apiUrl, token, projectToDelete.id, refreshToken || undefined);
      if (useHubStore.getState().selectedTeamId !== selectedTeamId) return;
      const updatedProjects = projects.filter((p) => p.id !== projectToDelete.id);
      setProjects(updatedProjects);
      if (useHubStore.getState().selectedProjectId === projectToDelete.id) {
        const nextId = updatedProjects[0]?.id || null;
        setSelectedProjectId(nextId);
        if (!nextId) {
          setMobileView('list');
        }
      }
      setProjectToDelete(null);
      setConfirmError(null);
    } catch (err: unknown) {
      setConfirmError(toErrorMessage(err, t('hub.projects.deleteFailed')));
    } finally {
      setIsDeletingProject(false);
    }
  };

  // Handle Delete Collection Confirmation
  const confirmDeleteCollection = async () => {
    const live = useHubStore.getState();
    if (!live.token || !collectionToDelete) return;
    setIsDeletingCollection(true);
    setConfirmError(null);
    try {
      await apiDeleteCollection(apiUrl, live.token, collectionToDelete.id, live.refreshToken || undefined);
      setCollections((prev) => prev.filter((c) => c.id !== collectionToDelete.id));
      setCollectionToDelete(null);
      setConfirmError(null);
    } catch (err: unknown) {
      const msg = toErrorMessage(err, t('hub.projects.deleteCollectionFailed'));
      if (getErrorCode(err) === 'FEATURE_DISABLED' || msg.includes('FEATURE_DISABLED')) {
        await refreshFeaturePolicy();
        setConfirmError(t('hub.projects.featureDisabledError'));
      } else {
        setConfirmError(msg);
      }
    } finally {
      setIsDeletingCollection(false);
    }
  };

  // Handle Delete Environment Confirmation
  const confirmDeleteEnvironment = async () => {
    if (!token || !environmentToDelete) return;
    setIsDeletingEnvironment(true);
    setConfirmError(null);
    try {
      await apiDeleteEnvironment(apiUrl, token, environmentToDelete.id, refreshToken || undefined);
      setEnvironments((prev) => prev.filter((e) => e.id !== environmentToDelete.id));
      setEnvironmentToDelete(null);
      setConfirmError(null);
    } catch (err: unknown) {
      setConfirmError(toErrorMessage(err, t('hub.projects.deleteEnvFailed')));
    } finally {
      setIsDeletingEnvironment(false);
    }
  };

  // Handle Update Member Role
  const handleOpenEditMember = (member: ProjectMember) => {
    setEditingMember(member);
    setEditRole(member.role);
    setSelfDemoteConfirmed(false);
    setErrorMsg(null);
  };

  const handleCloseEditMember = () => {
    setEditingMember(null);
    setEditRole('contributor');
    setSelfDemoteConfirmed(false);
    setErrorMsg(null);
  };

  const handleUpdateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    const live = useHubStore.getState();
    if (!live.token || !selectedProjectId || !editingMember) return;
    if (editingMember.user_id === user?.id && editRole !== editingMember.role && !selfDemoteConfirmed) {
      return;
    }
    setIsUpdatingRole(true);
    setErrorMsg(null);
    try {
      const targetProjectId = selectedProjectId;
      await apiAddProjectMember(
        apiUrl,
        live.token,
        targetProjectId,
        editingMember.user_id,
        editRole,
        live.refreshToken || undefined
      );
      if (useHubStore.getState().selectedProjectId !== targetProjectId) return;
      const afterRoleAuth = useHubStore.getState();
      const updated = await apiListProjectMembers(
        apiUrl,
        afterRoleAuth.token || live.token,
        targetProjectId,
        afterRoleAuth.refreshToken || undefined
      );
      if (useHubStore.getState().selectedProjectId !== targetProjectId) return;
      setProjectMembers(updated);
      if (editingMember.user_id === user?.id) {
        if (selectedTeamId) {
          const latestForTeams = useHubStore.getState();
          const updatedProjects = await apiListTeamProjects(
            apiUrl,
            latestForTeams.token || live.token,
            selectedTeamId,
            latestForTeams.refreshToken || undefined
          );
          if (useHubStore.getState().selectedTeamId === selectedTeamId) {
            setProjects(updatedProjects);
          }
        }
        await refreshResources();
      }
      handleCloseEditMember();
    } catch (err: unknown) {
      setErrorMsg(toErrorMessage(err, t('hub.projects.updateRoleFailed')));
    } finally {
      setIsUpdatingRole(false);
    }
  };

  const filteredProjects = projects.filter((p) =>
    p.name.toLowerCase().includes(searchProject.toLowerCase())
  );

  const filteredCollections = collections.filter((c) => {
    const q = searchCollection.toLowerCase();
    if (!q) return true;
    if (c.name.toLowerCase().includes(q)) return true;
    if (c.description?.toLowerCase().includes(q)) return true;
    return (c.items || []).some((item) => item.name.toLowerCase().includes(q));
  });

  const filteredEnvironments = environments.filter((env) => {
    const q = searchEnvironment.toLowerCase();
    if (!q) return true;
    if (env.name.toLowerCase().includes(q)) return true;
    const rawVars = normalizeEnvironmentVariables(env.variables);
    return rawVars.some(
      (v) =>
        (typeof v.key === 'string' && v.key.toLowerCase().includes(q)) ||
        (typeof v.value === 'string' && v.value.toLowerCase().includes(q))
    );
  });

  const showListOnMobile = mobileView === 'list' || !activeProject;
  const showDetailOnMobile = mobileView === 'detail' && !!activeProject;

  return (
    <div className="flex flex-1 overflow-hidden">
      {/* Left Column: Team Switcher & Projects List */}
      <div
        className={`w-full md:w-72 lg:w-80 shrink-0 border-r border-zinc-800 bg-zinc-950/50 flex flex-col justify-between ${
          showListOnMobile ? 'flex' : 'hidden md:flex'
        }`}
      >
        <div className="p-4 border-b border-zinc-800 space-y-3">
          {/* Team Switcher */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
              {t('hub.projects.activeTeamLabel')}
            </label>
            <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5">
              <Users className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
              <select
                value={selectedTeamId || ''}
                onChange={(e) => {
                  setSelectedTeamId(e.target.value);
                  setMobileView('list');
                }}
                disabled={teams.length === 0}
                className="w-full bg-transparent text-xs font-semibold text-zinc-200 focus:outline-none cursor-pointer truncate disabled:opacity-50"
              >
                {teams.length === 0 ? (
                  <option value="" disabled className="bg-zinc-900 text-zinc-400">
                    {t('hub.projects.noTeamsAvailable')}
                  </option>
                ) : (
                  teams.map((team) => (
                    <option key={team.id} value={team.id} className="bg-zinc-900 text-zinc-200">
                      {team.name}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <h2 className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
              <FolderGit2 className="h-3.5 w-3.5 text-sky-400" />
              <span>{t('hub.projects.listTitle', { count: projects.length })}</span>
            </h2>
            {isTeamAdmin && selectedTeamId && (
              <button
                onClick={handleOpenCreateProj}
                className="flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-sm"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('hub.projects.newProjectButton')}</span>
              </button>
            )}
          </div>

          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
            <input
              type="text"
              placeholder={t('hub.projects.searchPlaceholder')}
              value={searchProject}
              onChange={(e) => setSearchProject(e.target.value)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-8 pr-3 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Projects Scrollable List */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {isLoadingProjects ? (
            <div className="flex items-center justify-center py-10 text-xs text-zinc-500 gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
              <span>{t('hub.teams.loadingProjects')}</span>
            </div>
          ) : filteredProjects.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500">
              {t('hub.teams.emptyTeamProjectsDefault')}
            </div>
          ) : (
            filteredProjects.map((proj) => {
              const isSelected = proj.id === selectedProjectId;
              return (
                <button
                  key={proj.id}
                  onClick={() => {
                    setSelectedProjectId(proj.id);
                    setMobileView('detail');
                  }}
                  className={`w-full text-left rounded-xl p-3 transition border ${
                    isSelected
                      ? 'border-sky-500/50 bg-sky-950/20 text-white shadow-sm'
                      : 'border-zinc-800/40 bg-zinc-900/40 text-zinc-300 hover:border-zinc-700 hover:bg-zinc-900'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-semibold text-xs truncate">{proj.name}</span>
                    {proj.user_role && (
                      <span className="rounded bg-zinc-800 px-1.5 py-0.2 text-[9px] font-bold text-zinc-400 uppercase">
                        {proj.user_role}
                      </span>
                    )}
                  </div>
                  {proj.description && (
                    <p className="text-[11px] text-zinc-400 line-clamp-1">{proj.description}</p>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Column: Selected Project & RBAC Members */}
      <div
        className={`flex-1 overflow-y-auto p-4 sm:p-6 md:p-8 bg-zinc-950 ${
          showDetailOnMobile ? 'block' : 'hidden md:block'
        }`}
      >
        {activeProject ? (
          <div className="max-w-5xl mx-auto space-y-6 sm:space-y-8 animate-in fade-in duration-150">
            {/* Mobile Back Button */}
            <div className="md:hidden flex items-center justify-between">
              <button
                type="button"
                onClick={() => setMobileView('list')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-1.5 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 hover:text-white transition shadow-sm"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{t('hub.projects.backToProjects')}</span>
              </button>
              {activeTeam && (
                <span className="text-[11px] text-zinc-400 truncate max-w-[140px]">
                  {activeTeam.name}
                </span>
              )}
            </div>

            {errorMsg && (
              <div className="flex items-center gap-2 rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-400">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span className="flex-1">{errorMsg}</span>
                <button type="button" onClick={() => setErrorMsg(null)} className="text-red-400 hover:text-red-300">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Project Banner */}
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4 sm:p-6 space-y-4">
              <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 sm:gap-6">
                <div className="min-w-0 flex-1 space-y-2">
                  <h1 className="text-xl md:text-2xl font-bold text-zinc-100 tracking-tight">
                    {activeProject.name}
                  </h1>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-xs font-semibold text-sky-400 shrink-0">
                      <Users className="h-3 w-3" />
                      {t('hub.projects.teamBadge', { name: activeTeam?.name || '' })}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 leading-relaxed max-w-2xl">
                    {activeProject.description || t('hub.projects.noDescription')}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 self-start xl:self-auto">
                  {canEditProject && (
                    <>
                      <button
                        onClick={() => handleOpenEditProject(activeProject)}
                        className="flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800/80 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-700 hover:text-white transition shadow-sm whitespace-nowrap"
                      >
                        <Pencil className="h-3.5 w-3.5 text-zinc-400" />
                        <span>{t('hub.projects.editProject')}</span>
                      </button>
                      <button
                        onClick={() => {
                          setConfirmError(null);
                          setProjectToDelete(activeProject);
                        }}
                        className="flex items-center gap-1.5 rounded-xl border border-rose-500/20 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 hover:text-rose-200 transition shadow-sm whitespace-nowrap"
                        title={t('hub.projects.deleteProject')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{t('hub.projects.deleteProject')}</span>
                      </button>
                    </>
                  )}
                  {workspaceAccessRestricted ? (
                    <div className="flex items-center gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-2 text-xs shrink-0 whitespace-nowrap">
                      <Shield className="h-4 w-4 text-indigo-400" />
                      <span className="font-semibold text-indigo-300">
                        {isGlobalProjectAdmin ? t('hub.projects.uamBadge') : t('hub.projects.auditorBadge')}
                      </span>
                    </div>
                  ) : activeProject.user_role ? (
                    <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs shrink-0 whitespace-nowrap">
                      <Shield className="h-4 w-4 text-sky-400" />
                      <span className="text-zinc-400">{t('hub.projects.yourRoleLabel')}</span>
                      <span className="font-bold text-zinc-100 uppercase">{activeProject.user_role}</span>
                    </div>
                  ) : null}
                </div>
              </div>

              <AuditMetadataBanner
                createdAt={activeProject.created_at}
                createdByName={activeProject.created_by_name}
                createdByEmail={activeProject.created_by_email}
                createdByInactive={activeProject.created_by_inactive}
                updatedAt={activeProject.updated_at}
                lastModifiedByName={activeProject.last_modified_by_name}
                lastModifiedByEmail={activeProject.last_modified_by_email}
                lastModifiedByInactive={activeProject.last_modified_by_inactive}
              />
            </div>

            {/* Project Isolation Info Box */}
            <div className="flex items-start gap-3 rounded-xl border border-sky-500/20 bg-sky-500/5 p-4 text-xs text-sky-300">
              <Info className="h-4 w-4 shrink-0 text-sky-400 mt-0.5" />
              <div>
                <strong className="font-semibold text-sky-200">{t('hub.projects.isolationTitle')}</strong>{' '}
                {t('hub.projects.isolationBody')}
              </div>
            </div>

            {/* Project Sub-Navigation Tabs */}
            <div className="flex items-center gap-1.5 border-b border-zinc-800 pb-3 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setProjectSubTab('members')}
                className={`flex items-center gap-2 rounded-xl px-3.5 sm:px-4 py-2 text-xs font-semibold shrink-0 transition ${
                  projectSubTab === 'members'
                    ? 'bg-zinc-800 text-white shadow-sm border border-zinc-700/60'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/60'
                }`}
              >
                <Users className="h-3.5 w-3.5 text-indigo-400" />
                <span>{t('hub.projects.tabMembers')}</span>
                <span className="rounded-full bg-zinc-700/60 px-2 py-0.5 text-[10px] font-bold text-zinc-300">
                  {projectMembers.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setProjectSubTab('collections')}
                className={`flex items-center gap-2 rounded-xl px-3.5 sm:px-4 py-2 text-xs font-semibold shrink-0 transition ${
                  projectSubTab === 'collections'
                    ? 'bg-zinc-800 text-white shadow-sm border border-zinc-700/60'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/60'
                }`}
              >
                <Folder className="h-3.5 w-3.5 text-amber-400" />
                <span>{t('hub.projects.tabCollections')}</span>
                <span className="rounded-full bg-zinc-700/60 px-2 py-0.5 text-[10px] font-bold text-zinc-300">
                  {collections.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setProjectSubTab('environments')}
                className={`flex items-center gap-2 rounded-xl px-3.5 sm:px-4 py-2 text-xs font-semibold shrink-0 transition ${
                  projectSubTab === 'environments'
                    ? 'bg-zinc-800 text-white shadow-sm border border-zinc-700/60'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/60'
                }`}
              >
                <Layers className="h-3.5 w-3.5 text-emerald-400" />
                <span>{t('hub.projects.tabEnvironments')}</span>
                <span className="rounded-full bg-zinc-700/60 px-2 py-0.5 text-[10px] font-bold text-zinc-300">
                  {environments.length}
                </span>
              </button>
            </div>

            {/* TAB 1: Assigned Project Members */}
            {projectSubTab === 'members' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-zinc-100">{t('hub.projects.assignedMembersHeading')}</h3>
                      <span className="rounded-full bg-zinc-800/80 px-2 py-0.5 text-[10px] font-semibold text-zinc-400 border border-zinc-700/50">
                        {t('hub.teams.membersCountBadge', {
                          count: projectMembers.length,
                          noun: t(
                            projectMembers.length === 1
                              ? 'hub.teams.memberSingular'
                              : 'hub.teams.memberPlural'
                          ),
                        })}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      {tRich('hub.projects.rbacSummary', undefined, {
                        role: (content) => <span className="text-zinc-300 font-medium">{content}</span>,
                      })}
                    </p>
                  </div>

                  {canEditProject && (
                    <button
                      onClick={handleOpenAssignMember}
                      className="flex items-center gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2 text-xs font-semibold text-sky-400 hover:bg-sky-500/20 transition shadow-sm shrink-0 whitespace-nowrap self-start sm:self-auto"
                    >
                      <UserCheck className="h-4 w-4" />
                      <span>{t('hub.projects.assignTeamMembersButton')}</span>
                    </button>
                  )}
                </div>

                {/* Members Table */}
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 overflow-hidden shadow-sm">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[540px] sm:min-w-full text-left text-xs">
                      <thead className="border-b border-zinc-800 bg-zinc-950/80 text-zinc-400 uppercase text-[10px] font-semibold">
                        <tr>
                          <th className="px-4 py-3">{t('hub.teams.colMember')}</th>
                          <th className="px-4 py-3">{t('hub.teams.colEmail')}</th>
                          <th className="px-4 py-3">{t('hub.projects.accessLevelCol')}</th>
                          {canEditProject && <th className="px-4 py-3 text-right">{t('hub.users.colActions')}</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/60 text-zinc-200">
                        {isLoadingMembers ? (
                          <tr>
                            <td colSpan={canEditProject ? 4 : 3} className="py-8 text-center text-zinc-500">
                              <Loader2 className="h-4 w-4 animate-spin inline mr-2 text-sky-400" />
                              {t('hub.projects.loadingMembers')}
                            </td>
                          </tr>
                        ) : projectMembers.length === 0 ? (
                          <tr>
                            <td colSpan={canEditProject ? 4 : 3} className="py-8 text-center text-zinc-500">
                              {t('hub.projects.noMembersYet')}
                            </td>
                          </tr>
                        ) : (
                          sortMembersByRoleAndName(projectMembers).map((member) => {
                            const mName = member.user?.name || member.name || t('hub.teams.fallbackMemberName');
                            const mEmail = member.user?.email || member.email || '';
                            const isSuper = member.user?.role === 'superadmin';
                            const isUamPeerBlocked =
                              isNonBypassUamProject &&
                              (member.user_id === user?.id || member.user?.role === 'access_manager');
                            const isExpanded = expandedMemberIds.includes(member.user_id);
                            return (
                              <React.Fragment key={member.user_id}>
                              <tr
                                onClick={() => handleMemberRowClick(member.user_id)}
                                className={`cursor-pointer transition ${
                                  isExpanded ? 'bg-zinc-800/35' : 'hover:bg-zinc-800/30'
                                }`}
                              >
                                <td className="px-4 py-3 font-medium flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleToggleExpandMember(member.user_id);
                                    }}
                                    aria-expanded={isExpanded}
                                    aria-label={
                                      isExpanded
                                        ? t('hub.members.collapseRowAria', { name: mName })
                                        : t('hub.members.expandRowAria', { name: mName })
                                    }
                                    className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 transition shrink-0"
                                  >
                                    {isExpanded ? (
                                      <ChevronDown className="h-3.5 w-3.5 text-sky-400" />
                                    ) : (
                                      <ChevronRight className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                  <div className="h-7 w-7 rounded-full bg-zinc-800 flex items-center justify-center font-bold text-[11px] text-zinc-300 border border-zinc-700/50 shrink-0">
                                    {mName[0].toUpperCase()}
                                  </div>
                                  <span>{mName}</span>
                                </td>
                                <td className="px-4 py-3 text-zinc-400">{mEmail}</td>
                                <td className="px-4 py-3">
                                  {isSuper ? (
                                    <span className="rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1">
                                      <Shield className="h-3 w-3" />
                                      {t('hub.roles.superadmin')}
                                    </span>
                                  ) : (
                                    <span
                                      className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                                        member.role === 'admin'
                                          ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                                          : member.role === 'maintainer'
                                          ? 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/20'
                                          : member.role === 'contributor'
                                          ? 'bg-sky-500/10 text-sky-400 border border-sky-500/20'
                                          : 'bg-zinc-800 text-zinc-300'
                                      }`}
                                    >
                                      {member.role}
                                    </span>
                                  )}
                                </td>
                                {canEditProject && (
                                  <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                                    {isSuper ? (
                                      <span className="text-[10px] text-zinc-500 italic pr-1" title={t('hub.teams.permanentTitle')}>
                                        {t('hub.teams.permanentBadge')}
                                      </span>
                                    ) : (
                                      <div className="flex items-center justify-end gap-1">
                                        <button
                                          type="button"
                                          disabled={isUamPeerBlocked}
                                          onClick={() => handleOpenEditMember(member)}
                                          className="rounded p-1 text-zinc-500 hover:bg-sky-500/10 hover:text-sky-400 transition disabled:opacity-40 disabled:cursor-not-allowed"
                                          title={
                                            isUamPeerBlocked
                                              ? t('hub.projects.editRoleTitleBlocked')
                                              : t('hub.teams.editRoleTitle')
                                          }
                                        >
                                          <Pencil className="h-3.5 w-3.5" />
                                        </button>
                                        {member.user_id !== user?.id && (
                                          <button
                                            type="button"
                                            disabled={isUamPeerBlocked}
                                            onClick={() => {
                                              setConfirmError(null);
                                              setMemberToRemove(member);
                                            }}
                                            className="rounded p-1 text-zinc-500 hover:bg-rose-500/10 hover:text-rose-400 transition disabled:opacity-40 disabled:cursor-not-allowed"
                                            title={
                                              isUamPeerBlocked
                                                ? t('hub.projects.unassignTitleBlocked')
                                                : t('hub.projects.unassignTitle')
                                            }
                                          >
                                            <Trash2 className="h-3.5 w-3.5" />
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </td>
                                )}
                              </tr>
                              {isExpanded &&
                                renderMemberAuditDetailRow({
                                  rowKey: member.user_id,
                                  colSpan: canEditProject ? 4 : 3,
                                  member,
                                })}
                              </React.Fragment>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: Project Collections */}
            {projectSubTab === 'collections' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
                      <Folder className="h-4 w-4 text-amber-400" />
                      <span>{t('hub.projects.collectionsHeading', { count: filteredCollections.length })}</span>
                    </h3>
                    <p className="text-xs text-zinc-400">
                      {t('hub.projects.collectionsSubtitle')}
                    </p>
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                    <input
                      type="text"
                      placeholder={t('hub.projects.filterCollectionsPlaceholder')}
                      value={searchCollection}
                      onChange={(e) => setSearchCollection(e.target.value)}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-8 pr-3 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                </div>

                {isPolicyFetchError && canModifyProjectData && !workspaceAccessRestricted && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                    <AlertCircle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                    <span>{t('hub.projects.policyFetchWarning')}</span>
                  </div>
                )}

                {isLoadingCollections ? (
                  <div className="py-12 text-center text-xs text-zinc-500">
                    <Loader2 className="h-5 w-5 animate-spin inline mr-2 text-sky-400" />
                    {t('hub.projects.loadingCollections')}
                  </div>
                ) : workspaceAccessRestricted ? (
                  <div className="rounded-2xl border border-indigo-500/20 bg-indigo-500/5 p-8 text-center text-xs text-zinc-400">
                    <Shield className="h-8 w-8 mx-auto text-indigo-400 mb-2" />
                    <div className="font-semibold text-indigo-200 mb-1">
                      {isGlobalProjectAdmin
                        ? t('hub.teams.accessManagementOnly')
                        : t('hub.projects.complianceViewTitle')}
                    </div>
                    <p className="max-w-md mx-auto text-zinc-400 leading-relaxed">
                      {isGlobalProjectAdmin
                        ? tRich('hub.projects.uamRestrictedNotice', undefined, {
                            role: (content) => <span className="font-semibold text-indigo-300">{content}</span>,
                          })
                        : tRich('hub.projects.auditorRestrictedNotice', undefined, {
                            role: (content) => <span className="font-semibold text-emerald-300">{content}</span>,
                          })}
                    </p>
                  </div>
                ) : filteredCollections.length === 0 ? (
                  <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/30 p-10 text-center text-xs text-zinc-500">
                    <Folder className="h-8 w-8 mx-auto text-zinc-600 mb-2" />
                    <div className="font-semibold text-zinc-400 mb-1">{t('hub.projects.noCollectionsTitle')}</div>
                    <p className="max-w-xs mx-auto text-zinc-500">
                      {t('hub.projects.noCollectionsDesc')}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredCollections.map((col) => {
                      const isCollapsed = !!collapsedCollections[col.id];
                      const minRole = col.min_role || 'reader';
                      const roleBadge = getMinRoleBadge(minRole);
                      const reqCount = (col.items || []).filter((i) => !i?.deleted_at && i.type === 'request').length;

                      return (
                        <div
                          key={col.id}
                          className="rounded-2xl border border-zinc-800 bg-zinc-900/40 overflow-hidden shadow-sm transition hover:border-zinc-700/80"
                        >
                          <div className="p-3 sm:p-4 space-y-3 bg-zinc-950/60">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <button
                                type="button"
                                onClick={() => toggleCollectionCollapse(col.id)}
                                className="flex items-center gap-3 text-left min-w-0 flex-1 group"
                              >
                                <div className="text-zinc-500 group-hover:text-zinc-300 transition">
                                  {isCollapsed ? (
                                    <ChevronRight className="h-4 w-4" />
                                  ) : (
                                    <ChevronDown className="h-4 w-4" />
                                  )}
                                </div>
                                <Folder className="h-4 w-4 text-amber-400 shrink-0" />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="font-bold text-xs text-zinc-100 group-hover:text-sky-300 transition truncate">
                                      {col.name}
                                    </span>
                                    <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-400 font-semibold">
                                      {t('hub.projects.countNoun', {
                                        count: reqCount,
                                        noun: t(
                                          reqCount === 1
                                            ? 'hub.projects.requestSingular'
                                            : 'hub.projects.requestPlural'
                                        ),
                                      })}
                                    </span>
                                  </div>
                                  {col.description && (
                                    <p className="text-[11px] text-zinc-400 line-clamp-1 mt-0.5">
                                      {col.description}
                                    </p>
                                  )}
                                </div>
                              </button>

                              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0 self-start sm:self-auto">
                                <span
                                  className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${roleBadge.badgeClass}`}
                                  title={t('hub.projects.minRoleTooltip', { role: minRole })}
                                >
                                  {roleBadge.label}
                                </span>

                                {canManagePermissions && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleOpenPermModal('collection', col.id, col.name, minRole, col.version)
                                      }
                                      className="flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800/80 px-2.5 py-1 text-xs font-semibold text-zinc-300 hover:text-white hover:bg-zinc-700 transition"
                                      title={t('hub.projects.changeCollectionPermTitle')}
                                    >
                                      <Shield className="h-3 w-3 text-sky-400" />
                                      <span>{t('hub.projects.permissionButton')}</span>
                                    </button>
                                    {canMoveCollection && (
                                      <button
                                        type="button"
                                        onClick={() => handleOpenMoveCollection({ id: col.id, name: col.name, min_role: minRole })}
                                        className="flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800/80 px-2.5 py-1 text-xs font-semibold text-zinc-300 hover:text-white hover:bg-zinc-700 transition"
                                        title={t('hub.projects.moveCollectionTitle')}
                                      >
                                        <FolderInput className="h-3 w-3 text-amber-400" />
                                        <span>{t('hub.projects.moveButton')}</span>
                                      </button>
                                    )}
                                    {canDeleteCollection && (
                                      <button
                                        type="button"
                                        disabled={col.detailsLoadFailed}
                                        onClick={() => {
                                          setConfirmError(null);
                                          setCollectionToDelete(col);
                                        }}
                                        className="flex items-center gap-1 rounded-lg border border-red-500/20 bg-red-500/10 px-2.5 py-1 text-xs font-semibold text-red-400 hover:text-red-300 hover:bg-red-500/20 transition disabled:opacity-50"
                                        title={
                                          col.detailsLoadFailed
                                            ? t('hub.projects.deleteCollectionDisabledTitle')
                                            : t('hub.projects.deleteCollectionTitle')
                                        }
                                      >
                                        <Trash2 className="h-3 w-3" />
                                        <span>{t('hub.projects.deleteButton')}</span>
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>

                            <AuditMetadataBanner
                              createdAt={col.created_at}
                              createdByName={col.created_by_name}
                              createdByEmail={col.created_by_email}
                              createdByInactive={col.created_by_inactive}
                              updatedAt={col.updated_at}
                              lastModifiedByName={col.last_modified_by_name}
                              lastModifiedByEmail={col.last_modified_by_email}
                              lastModifiedByInactive={col.last_modified_by_inactive}
                            />
                          </div>

                          {col.detailsLoadFailed ? (
                            <div className="flex items-center gap-2 p-3 text-xs text-amber-400 bg-amber-500/10 rounded-xl border border-amber-500/20 m-3">
                              <AlertCircle className="h-4 w-4 shrink-0" />
                              <span>{t('hub.projects.loadCollectionItemsFailed')}</span>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    const detailed = await apiGetCollection(apiUrl, token!, col.id, refreshToken || undefined);
                                    setCollections((prev) => prev.map((item) => (item.id === col.id ? detailed : item)));
                                  } catch (err: unknown) {
                                    setErrorMsg(toErrorMessage(err, t('hub.projects.retryLoadCollectionFailed')));
                                  }
                                }}
                                className="ml-auto underline font-semibold hover:text-amber-300"
                              >
                                {t('hub.projects.retryButton')}
                              </button>
                            </div>
                          ) : (
                            !isCollapsed && renderCollectionItems(col.items || [])
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: Project Environments */}
            {projectSubTab === 'environments' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
                      <Layers className="h-4 w-4 text-emerald-400" />
                      <span>{t('hub.projects.environmentsHeading', { count: filteredEnvironments.length })}</span>
                    </h3>
                    <p className="text-xs text-zinc-400">
                      {t('hub.projects.environmentsSubtitle')}
                    </p>
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                    <input
                      type="text"
                      placeholder={t('hub.projects.filterEnvironmentsPlaceholder')}
                      value={searchEnvironment}
                      onChange={(e) => setSearchEnvironment(e.target.value)}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-8 pr-3 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                </div>

                {isLoadingEnvironments ? (
                  <div className="py-12 text-center text-xs text-zinc-500">
                    <Loader2 className="h-5 w-5 animate-spin inline mr-2 text-sky-400" />
                    {t('hub.projects.loadingEnvironments')}
                  </div>
                ) : workspaceAccessRestricted ? (
                  <div className="rounded-2xl border border-indigo-500/20 bg-indigo-500/5 p-8 text-center text-xs text-zinc-400">
                    <Shield className="h-8 w-8 mx-auto text-indigo-400 mb-2" />
                    <div className="font-semibold text-indigo-200 mb-1">
                      {isGlobalProjectAdmin
                        ? t('hub.teams.accessManagementOnly')
                        : t('hub.projects.complianceViewTitle')}
                    </div>
                    <p className="max-w-md mx-auto text-zinc-400 leading-relaxed">
                      {isGlobalProjectAdmin
                        ? tRich('hub.projects.uamEnvRestrictedNotice', undefined, {
                            role: (content) => <span className="font-semibold text-indigo-300">{content}</span>,
                          })
                        : tRich('hub.projects.auditorEnvRestrictedNotice', undefined, {
                            role: (content) => <span className="font-semibold text-emerald-300">{content}</span>,
                          })}
                    </p>
                  </div>
                ) : filteredEnvironments.length === 0 ? (
                  <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/30 p-10 text-center text-xs text-zinc-500">
                    <Layers className="h-8 w-8 mx-auto text-zinc-600 mb-2" />
                    <div className="font-semibold text-zinc-400 mb-1">{t('hub.projects.noEnvironmentsTitle')}</div>
                    <p className="max-w-xs mx-auto text-zinc-500">
                      {t('hub.projects.noEnvironmentsDesc')}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {filteredEnvironments.map((env) => {
                      const minRole = env.min_role || 'reader';
                      const roleBadge = getMinRoleBadge(minRole);
                      const rawVars = normalizeEnvironmentVariables(env.variables);

                      return (
                        <div
                          key={env.id}
                          className="rounded-2xl border border-zinc-800 bg-zinc-900/40 overflow-hidden shadow-sm"
                        >
                          <div className="p-3 sm:p-4 space-y-3 bg-zinc-950/60">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="flex items-center gap-3">
                                <div className="h-8 w-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0">
                                  <Layers className="h-4 w-4" />
                                </div>
                                <div>
                                  <div className="flex items-center gap-2">
                                    <span className="font-bold text-xs text-zinc-100">{env.name}</span>
                                    <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-400 font-semibold">
                                      {t('hub.projects.countNoun', {
                                        count: rawVars.length,
                                        noun: t(
                                          rawVars.length === 1
                                            ? 'hub.projects.variableSingular'
                                            : 'hub.projects.variablePlural'
                                        ),
                                      })}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0 self-start sm:self-auto">
                                <span
                                  className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${roleBadge.badgeClass}`}
                                  title={t('hub.projects.minRoleTooltip', { role: minRole })}
                                >
                                  {roleBadge.label}
                                </span>

                                {canManagePermissions && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleOpenPermModal('environment', env.id, env.name, minRole, env.version)
                                      }
                                      className="flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800/80 px-2.5 py-1 text-xs font-semibold text-zinc-300 hover:text-white hover:bg-zinc-700 transition"
                                      title={t('hub.projects.changeEnvPermTitle')}
                                    >
                                      <Shield className="h-3 w-3 text-sky-400" />
                                      <span>{t('hub.projects.permissionButton')}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setConfirmError(null);
                                        setEnvironmentToDelete(env);
                                      }}
                                      className="flex items-center gap-1 rounded-lg border border-red-500/20 bg-red-500/10 px-2.5 py-1 text-xs font-semibold text-red-400 hover:text-red-300 hover:bg-red-500/20 transition"
                                      title={t('hub.projects.deleteEnvTitle')}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                      <span>{t('hub.projects.deleteButton')}</span>
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>

                            <AuditMetadataBanner
                              createdAt={env.created_at}
                              createdByName={env.created_by_name}
                              createdByEmail={env.created_by_email}
                              createdByInactive={env.created_by_inactive}
                              updatedAt={env.updated_at}
                              lastModifiedByName={env.last_modified_by_name}
                              lastModifiedByEmail={env.last_modified_by_email}
                              lastModifiedByInactive={env.last_modified_by_inactive}
                            />
                          </div>

                          {/* Variables Table */}
                          <div className="overflow-x-auto border-t border-zinc-800/80">
                            <table className="w-full min-w-[460px] sm:min-w-full text-left text-xs">
                              <thead className="border-b border-zinc-800 bg-zinc-950 text-zinc-400 uppercase text-[10px] font-semibold">
                                <tr>
                                  <th className="px-4 py-2.5 w-1/3">{t('hub.projects.colVarKey')}</th>
                                  <th className="px-4 py-2.5 w-1/2">{t('hub.projects.colVarValue')}</th>
                                  <th className="px-4 py-2.5 text-right">{t('hub.projects.colVarStatus')}</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-zinc-800/40 text-zinc-200">
                                {rawVars.length === 0 ? (
                                  <tr>
                                    <td colSpan={3} className="py-6 text-center text-xs text-zinc-500">
                                      {t('hub.projects.noVariables')}
                                    </td>
                                  </tr>
                                ) : (
                                    rawVars.map((v, idx) => {
                                      const isEnabled = v.enabled !== false;
                                      const varRevealKey = `${env.id}:${v.id || v.key || idx}`;
                                      const isRevealed = Boolean(revealedEnvVars[varRevealKey]);
                                      const rawValueStr = v.value !== undefined && v.value !== null ? String(v.value) : '';
                                      return (
                                        <tr key={v.id || v.key || idx} className="hover:bg-zinc-800/20 transition">
                                          <td className="px-4 py-2.5 font-mono text-xs text-zinc-200 font-semibold">
                                            {v.key || <span className="text-zinc-500 italic">{t('hub.projects.unnamedVar')}</span>}
                                          </td>
                                          <td className="px-4 py-2.5 font-mono text-xs text-zinc-300">
                                            <div className="flex items-center gap-2">
                                              <span className="rounded bg-zinc-950/80 px-2 py-1 text-[11px] border border-zinc-800 inline-block max-w-md truncate">
                                                {rawValueStr === '' ? '' : isRevealed ? rawValueStr : '••••••••'}
                                              </span>
                                              {rawValueStr !== '' && (
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    setRevealedEnvVars((prev) => ({
                                                      ...prev,
                                                      [varRevealKey]: !prev[varRevealKey],
                                                    }))
                                                  }
                                                  className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 transition"
                                                  title={isRevealed ? t('hub.projects.hideVarValue') : t('hub.projects.revealVarValue')}
                                                  aria-label={isRevealed ? t('hub.projects.hideVarValue') : t('hub.projects.revealVarValue')}
                                                >
                                                  {isRevealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                                                </button>
                                              )}
                                            </div>
                                          </td>
                                        <td className="px-4 py-2.5 text-right">
                                          <span
                                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                              isEnabled
                                                ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                                : 'bg-zinc-800 text-zinc-400 border border-zinc-700/50'
                                            }`}
                                          >
                                            <span
                                              className={`h-1.5 w-1.5 rounded-full ${
                                                isEnabled ? 'bg-emerald-400' : 'bg-zinc-500'
                                              }`}
                                            />
                                            <span>
                                              {isEnabled ? t('hub.projects.statusActive') : t('hub.projects.statusDisabled')}
                                            </span>
                                          </span>
                                        </td>
                                      </tr>
                                    );
                                  })
                                )}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-zinc-500">
            {t('hub.projects.selectProjectPrompt')}
          </div>
        )}
      </div>

      {/* Modal: Create Project */}
      {renderHubModal({
        isOpen: isCreateProjOpen,
        onClose: handleCloseCreateProj,
        disableBackdropClose: isCreatingProj,
        title: t('hub.projects.createModalTitle'),
        icon: <FolderGit2 className="h-5 w-5 text-sky-400" />,
        children: (
          <form onSubmit={handleCreateProject} className="space-y-4">
            {errorMsg && (
              <div className="flex items-center gap-2 rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-400">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span className="flex-1">{errorMsg}</span>
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1">
                {t('hub.projects.projectNameLabel')}
              </label>
              <input
                type="text"
                required
                placeholder={t('hub.projects.createNamePlaceholder')}
                value={newProjName}
                onChange={(e) => setNewProjName(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1">
                {t('hub.teams.descriptionOptionalLabel')}
              </label>
              <textarea
                placeholder={t('hub.projects.createDescPlaceholder')}
                rows={3}
                value={newProjDesc}
                onChange={(e) => setNewProjDesc(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={handleCloseCreateProj}
                className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900"
              >
                {t('common.actions.cancel')}
              </button>
              <button
                type="submit"
                disabled={isCreatingProj}
                className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-md disabled:opacity-50"
              >
                {isCreatingProj ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t('hub.projects.createSubmit')}
              </button>
            </div>
          </form>
        ),
      })}

      {/* Modal: Assign Team Member to Project */}
      {renderHubModal({
        isOpen: isAssignMemberOpen,
        onClose: handleCloseAssignMember,
        maxWidthClass: 'max-w-lg',
        bodyClassName: 'p-4 sm:p-6 flex flex-col max-h-[90dvh]',
        disableBackdropClose: isAssigningMember,
        title: t('hub.projects.assignModalTitle'),
        icon: <UserCheck className="h-5 w-5 text-sky-400" />,
        error: assignMemberError,
        onDismissError: () => setAssignMemberError(null),
        children: (
          <form onSubmit={handleAssignMember} className="space-y-4 flex flex-col flex-1 overflow-hidden">
            {(() => {
              const query = memberFilterQuery.trim().toLowerCase();
              const selfId = user?.id;
              const selfEmail = user?.email?.toLowerCase();
              const filteredTeamMembers = sortMembersByRoleAndName(
                teamMembers.filter((tm) => {
                  const tmEmail = (tm.user?.email || tm.email || '').toLowerCase();
                  if (selfId && tm.user_id === selfId) return false;
                  if (selfEmail && tmEmail === selfEmail) return false;
                  if (!query) return true;
                  const name = (tm.user?.name || tm.name || '').toLowerCase();
                  return name.includes(query) || tmEmail.includes(query);
                })
              );

              const eligibleList = filteredTeamMembers.filter((tm) => {
                const isSuper = tm.user?.role === 'superadmin' || tm.user_role === 'superadmin';
                const isUamRestricted =
                  isNonBypassUamProject && (tm.user_id === user?.id || tm.user?.role === 'access_manager');
                return !isSuper && !isUamRestricted && !projectMembers.some((pm) => pm.user_id === tm.user_id);
              });
              const allEligibleSelected =
                eligibleList.length > 0 &&
                eligibleList.every((tm) => selectedUserIdsToAssign.includes(tm.user_id));

              return renderMemberMultiSelectPicker({
                searchLabel: t('hub.projects.searchTeamMembersLabel'),
                searchPlaceholder: t('hub.projects.searchTeamMembersPlaceholder'),
                searchValue: memberFilterQuery,
                onSearchChange: setMemberFilterQuery,
                listItems: filteredTeamMembers.map((tm) => {
                  const tmName = tm.user?.name || tm.name || t('hub.teams.fallbackMemberName');
                  const tmEmail = tm.user?.email || tm.email || '';
                  const isSuper = tm.user?.role === 'superadmin' || tm.user_role === 'superadmin';
                  const isUamRestricted =
                    isNonBypassUamProject && (tm.user_id === user?.id || tm.user?.role === 'access_manager');
                  const isAlreadyAssigned =
                    isSuper || isUamRestricted || projectMembers.some((pm) => pm.user_id === tm.user_id);
                  return {
                    id: tm.user_id,
                    name: tmName,
                    email: tmEmail,
                    disabled: isAlreadyAssigned,
                    checked: selectedUserIdsToAssign.includes(tm.user_id),
                    badge: isSuper
                      ? {
                          label: t('hub.roles.superadmin'),
                          tone: 'superadmin',
                          title: t('hub.projects.superadminAllProjectsTitle'),
                        }
                      : isUamRestricted
                      ? { label: t('hub.teams.uamRestrictedBadge'), tone: 'uam' }
                      : isAlreadyAssigned
                      ? { label: t('hub.projects.inProjectBadge'), tone: 'assigned' }
                      : undefined,
                    subtitleBadge: tm.role,
                  };
                }),
                eligibleCount: eligibleList.length,
                allEligibleSelected,
                onToggleSelectAll: () => handleSelectAllTeamMembers(eligibleList),
                selectAllLabel: t('hub.projects.selectAllAvailable'),
                deselectAllLabel: t('hub.projects.deselectAll'),
                unavailableCountLabel: t('hub.projects.availabilityCount', {
                  available: eligibleList.length,
                  unavailable: filteredTeamMembers.length - eligibleList.length,
                }),
                emptyListMessage: t('hub.projects.noTeamMembersMatch', { query: memberFilterQuery }),
                onToggleItem: toggleSelectTeamMember,
                selectedChips: selectedUserIdsToAssign.map((userId) => {
                  const tm = teamMembers.find((m) => m.user_id === userId);
                  return { id: userId, name: tm?.user?.name || tm?.name || t('hub.teams.fallbackMemberName') };
                }),
                onRemoveChip: toggleSelectTeamMember,
                onClearSelected: () => setSelectedUserIdsToAssign([]),
                emptySelectionMessage: t('hub.projects.emptyAssignSelection'),
              });
            })()}

            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1">
                {t('hub.projects.projectRoleLabel')}
              </label>
              <select
                value={assignedRole}
                onChange={(e) => setAssignedRole(e.target.value as ProjectRole)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
              >
                <option value="reader">{t('hub.projects.roleOptionReader')}</option>
                <option value="contributor">{t('hub.projects.roleOptionContributor')}</option>
                <option value="maintainer">{t('hub.projects.roleOptionMaintainer')}</option>
                <option value="admin">{t('hub.projects.roleOptionAdmin')}</option>
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-zinc-800">
              <button
                type="button"
                onClick={handleCloseAssignMember}
                className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900"
              >
                {t('common.actions.cancel')}
              </button>
              <button
                type="submit"
                disabled={selectedUserIdsToAssign.length === 0 || isAssigningMember}
                className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-md disabled:opacity-50"
              >
                {isAssigningMember ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : selectedUserIdsToAssign.length > 0 ? (
                  t('hub.projects.confirmAssignCount', {
                    count: selectedUserIdsToAssign.length,
                    noun: t(
                      selectedUserIdsToAssign.length === 1
                        ? 'hub.teams.memberSingular'
                        : 'hub.teams.memberPlural'
                    ),
                  })
                ) : (
                  t('hub.projects.confirmAssignZero')
                )}
              </button>
            </div>
          </form>
        ),
      })}

      {/* Modal: Edit Project Member Role */}
      {renderEditMemberRoleModal<ProjectRole>({
        isOpen: !!editingMember,
        title: t('hub.projects.editRoleModalTitle'),
        roleLabel: t('hub.projects.projectRoleLabel'),
        memberName: editingMember?.user?.name || editingMember?.name || t('hub.teams.fallbackMemberName'),
        memberEmail: editingMember?.user?.email || editingMember?.email,
        currentRole: editingMember?.role || 'reader',
        selectedRole: editRole,
        roleOptions: [
          { value: 'reader', label: t('hub.projects.roleOptionReader') },
          { value: 'contributor', label: t('hub.projects.roleOptionContributor') },
          { value: 'maintainer', label: t('hub.projects.roleOptionMaintainer') },
          { value: 'admin', label: t('hub.projects.roleOptionAdmin') },
        ],
        isSelfTarget: editingMember?.user_id === user?.id,
        selfDemoteConfirmed,
        selfDemoteWarning: t('hub.projects.selfDemoteWarning', {
          fromRole: editingMember?.role || '',
          toRole: editRole,
        }),
        isUpdating: isUpdatingRole,
        error: errorMsg,
        onSelectRole: setEditRole,
        onSelfDemoteConfirmChange: setSelfDemoteConfirmed,
        onClose: handleCloseEditMember,
        onSubmit: handleUpdateRole,
      })}

      {/* Modal: Edit Project */}
      {renderHubModal({
        isOpen: isEditProjOpen,
        onClose: handleCloseEditProject,
        disableBackdropClose: isUpdatingProj,
        title: t('hub.projects.editProject'),
        icon: <Pencil className="h-5 w-5 text-sky-400" />,
        error: errorMsg,
        children: (
          <form onSubmit={handleUpdateProject} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1">
                {t('hub.projects.projectNameLabel')}
              </label>
              <input
                type="text"
                required
                placeholder={t('hub.projects.editNamePlaceholder')}
                value={editProjName}
                onChange={(e) => setEditProjName(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1">
                {t('hub.teams.descriptionOptionalLabel')}
              </label>
              <textarea
                placeholder={t('hub.projects.editDescPlaceholder')}
                rows={3}
                value={editProjDesc}
                onChange={(e) => setEditProjDesc(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={handleCloseEditProject}
                className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900"
              >
                {t('common.actions.cancel')}
              </button>
              <button
                type="submit"
                disabled={isUpdatingProj || !editProjName.trim()}
                className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-md disabled:opacity-50"
              >
                {isUpdatingProj ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t('account.actions.saveChanges')}
              </button>
            </div>
          </form>
        ),
      })}

      {/* Confirmation Modal for Unassigning Member */}
      <ConfirmModal
        isOpen={!!memberToRemove}
        onClose={() => {
          setMemberToRemove(null);
          setConfirmError(null);
        }}
        onConfirm={confirmRemoveMember}
        isLoading={isRemovingMember}
        error={confirmError}
        title={t('hub.projects.unassignModalTitle')}
        message={
          <span>
            {tRich(
              'hub.projects.unassignConfirm',
              { target: memberToRemove?.name || memberToRemove?.email || t('hub.teams.thisMember') },
              { target: (content) => <strong className="text-zinc-200">{content}</strong> }
            )}
          </span>
        }
        confirmText={t('hub.projects.unassignTitle')}
        variant="danger"
      />

      {/* Confirmation Modal for Deleting Project */}
      <ConfirmModal
        isOpen={!!projectToDelete}
        onClose={() => {
          setProjectToDelete(null);
          setConfirmError(null);
        }}
        onConfirm={confirmDeleteProject}
        isLoading={isDeletingProject}
        error={confirmError}
        title={t('hub.projects.deleteProject')}
        message={
          <span>
            {tRich(
              'hub.projects.deleteProjectConfirm',
              { name: projectToDelete?.name || '' },
              { target: (content) => <strong className="text-zinc-200">{content}</strong> }
            )}
          </span>
        }
        confirmText={t('hub.projects.deleteProject')}
        variant="danger"
      />

      {/* Confirmation Modal for Deleting Collection */}
      <ConfirmModal
        isOpen={!!collectionToDelete}
        onClose={() => {
          setCollectionToDelete(null);
          setConfirmError(null);
        }}
        onConfirm={confirmDeleteCollection}
        isLoading={isDeletingCollection}
        error={confirmError}
        title={t('hub.projects.deleteCollectionTitle')}
        message={
          <span>
            {tRich(
              'hub.projects.deleteCollectionConfirm',
              { name: collectionToDelete?.name || '' },
              { target: (content) => <strong className="text-zinc-200">{content}</strong> }
            )}
          </span>
        }
        confirmText={t('hub.projects.deleteCollectionTitle')}
        variant="danger"
      />

      {/* Confirmation Modal for Deleting Environment */}
      <ConfirmModal
        isOpen={!!environmentToDelete}
        onClose={() => {
          setEnvironmentToDelete(null);
          setConfirmError(null);
        }}
        onConfirm={confirmDeleteEnvironment}
        isLoading={isDeletingEnvironment}
        error={confirmError}
        title={t('hub.projects.deleteEnvTitle')}
        message={
          <span>
            {tRich(
              'hub.projects.deleteEnvironmentConfirm',
              { name: environmentToDelete?.name || '' },
              { target: (content) => <strong className="text-zinc-200">{content}</strong> }
            )}
          </span>
        }
        confirmText={t('hub.projects.deleteEnvTitle')}
        variant="danger"
      />

      {/* Modal: Change Permission for Collection or Environment */}
      {renderHubModal({
        isOpen: !!permModalItem,
        onClose: handleClosePermModal,
        disableBackdropClose: isUpdatingPerm,
        title:
          permModalItem?.type === 'collection'
            ? t('hub.projects.changePermTitleCollection')
            : t('hub.projects.changePermTitleEnvironment'),
        icon: <Shield className="h-5 w-5 text-sky-400" />,
        children: permModalItem && (
          <>
            <p className="text-xs text-zinc-400 mb-4">
              {tRich(
                'hub.projects.changePermPrompt',
                { name: permModalItem.name },
                { target: (content) => <strong className="text-zinc-200">{content}</strong> }
              )}
            </p>

            <form onSubmit={handleSavePermission} className="space-y-4">
              <div className="space-y-2">
                {[
                  {
                    role: 'reader' as ProjectRole,
                    title: t('hub.projects.permReaderTitle'),
                    desc: t('hub.projects.permReaderDesc'),
                    badgeClass: 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20',
                  },
                  {
                    role: 'contributor' as ProjectRole,
                    title: t('hub.projects.minRoleContributor'),
                    desc: t('hub.projects.permContributorDesc'),
                    badgeClass: 'bg-sky-500/10 text-sky-400 border border-sky-500/20',
                  },
                  {
                    role: 'maintainer' as ProjectRole,
                    title: t('hub.projects.minRoleMaintainer'),
                    desc: t('hub.projects.permMaintainerDesc'),
                    badgeClass: 'bg-amber-500/10 text-amber-400 border border-amber-500/20',
                  },
                  {
                    role: 'admin' as ProjectRole,
                    title: t('hub.projects.minRoleAdminOnly'),
                    desc: t('hub.projects.permAdminDesc'),
                    badgeClass: 'bg-rose-500/10 text-rose-400 border border-rose-500/20',
                    disabled: !canEditProject,
                  },
                ].map((opt) => {
                  const isSelected = selectedPermRole === opt.role;
                  return (
                    <label
                      key={opt.role}
                      onClick={() => {
                        if (!opt.disabled) setSelectedPermRole(opt.role);
                      }}
                      className={`flex items-start gap-3 p-3 rounded-xl border transition ${
                        opt.disabled
                          ? 'opacity-40 cursor-not-allowed border-zinc-900 bg-zinc-950'
                          : isSelected
                          ? 'border-sky-500/60 bg-sky-950/20 shadow-sm cursor-pointer'
                          : 'border-zinc-800 bg-zinc-900/40 hover:bg-zinc-900 hover:border-zinc-700 cursor-pointer'
                      }`}
                    >
                      <input
                        type="radio"
                        name="permMinRole"
                        value={opt.role}
                        disabled={opt.disabled}
                        checked={isSelected}
                        onChange={() => setSelectedPermRole(opt.role)}
                        className="mt-0.5 text-sky-500 focus:ring-sky-500"
                      />
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="text-xs font-semibold text-zinc-200">{opt.title}</span>
                          <span className={`rounded px-1.5 py-0.2 text-[9px] font-bold uppercase ${opt.badgeClass}`}>
                            {opt.role}
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-400">{opt.desc}</p>
                        {opt.disabled && (
                          <p className="text-[10px] text-amber-400/80 mt-1">{t('hub.projects.requiresProjectAdmin')}</p>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleClosePermModal}
                  className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900 transition"
                >
                  {t('common.actions.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isUpdatingPerm}
                  className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-md disabled:opacity-50"
                >
                  {isUpdatingPerm ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t('hub.projects.savePermissionButton')}
                </button>
              </div>
            </form>
          </>
        ),
      })}

      {/* Move Collection Modal */}
      {renderHubModal({
        isOpen: !!moveColItem,
        onClose: handleCloseMoveCollection,
        disableBackdropClose: isMovingCol,
        error: errorMsg,
        header: (
          <div className="flex items-center justify-between pb-4 border-b border-zinc-800/80 mb-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-500/20 bg-amber-500/10 text-amber-400">
                <FolderInput className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-zinc-100">{t('hub.projects.moveModalTitle')}</h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {tRich(
                    'hub.projects.moveModalSubtitle',
                    { name: moveColItem?.name || '' },
                    { target: (content) => <span className="font-semibold text-zinc-200">{content}</span> }
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCloseMoveCollection}
              className="rounded-lg p-1 text-zinc-500 hover:text-zinc-300 hover:bg-zinc-900 transition"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ),
        children: (
          <form onSubmit={handleConfirmMoveCollection} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                {t('hub.projects.destinationProjectLabel', { teamName: activeTeam?.name || '' })}
              </label>
              {eligibleTargetProjects.length === 0 ? (
                <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3 text-center">
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    {t('hub.projects.noEligibleDestinations')}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <select
                    value={targetMoveProjectId}
                    onChange={(e) => setTargetMoveProjectId(e.target.value)}
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-900 p-2.5 text-xs text-zinc-200 focus:border-sky-500 focus:outline-none cursor-pointer"
                  >
                    <option value="" disabled>{t('hub.projects.selectDestinationPlaceholder')}</option>
                    {eligibleTargetProjects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} {p.user_role ? `(${p.user_role.toUpperCase()})` : ''}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-zinc-500">
                    {t('hub.projects.moveModalHint')}
                  </p>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-zinc-800/80">
              <button
                type="button"
                onClick={handleCloseMoveCollection}
                className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900 transition"
              >
                {t('common.actions.cancel')}
              </button>
              <button
                type="submit"
                disabled={isMovingCol || eligibleTargetProjects.length === 0 || !targetMoveProjectId}
                className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-md disabled:opacity-50"
              >
                {isMovingCol ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t('hub.projects.moveModalTitle')}
              </button>
            </div>
          </form>
        ),
      })}
    </div>
  );
};
