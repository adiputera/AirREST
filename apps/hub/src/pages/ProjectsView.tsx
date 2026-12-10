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
import { AuditMetadataBanner } from '../components/AuditMetadataBanner';
import { normalizeEnvironmentVariables } from '../lib/environmentVariables';

async function mapConcurrent<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const i = index++;
      results[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return results;
}

const ROLE_RANK: Record<ProjectRole, number> = {
  reader: 1,
  contributor: 2,
  maintainer: 3,
  admin: 4,
};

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
          setErrorMsg(err instanceof Error ? err.message : 'Failed to load teams');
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
      } catch (err: any) {
        if (!cancelled && seq === projectsSeqRef.current) setErrorMsg(err.message || 'Failed to load projects');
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
          setErrorMsg(err instanceof Error ? err.message : 'Failed to load project members');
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
            return { ...c, items: [], detailsLoadFailed: true } as Collection & { detailsLoadFailed?: boolean };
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
          const status = (err as any)?.status;
          const isRestrictedNonBypass =
            (hasSystemCapability(live.user, 'projects:manage_all') || hasSystemCapability(live.user, 'projects:read_all')) &&
            !hasSystemCapability(live.user, 'workspace:bypass');
          if (status === 403 && isRestrictedNonBypass) {
            setWorkspaceAccessRestricted(true);
          } else {
            setErrorMsg(err instanceof Error ? err.message : 'Failed to load project resources');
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
          return { ...c, items: [], detailsLoadFailed: true } as Collection & { detailsLoadFailed?: boolean };
        }
      });
      if (useHubStore.getState().selectedProjectId !== targetProjectId) return;
      setWorkspaceAccessRestricted(false);
      setCollections(colDetails);
      setEnvironments(envData);
    } catch (err) {
      const status = (err as any)?.status;
      const isRestrictedNonBypass =
        (hasSystemCapability(live.user, 'projects:manage_all') || hasSystemCapability(live.user, 'projects:read_all')) &&
        !hasSystemCapability(live.user, 'workspace:bypass');
      if (status === 403 && isRestrictedNonBypass) {
        setWorkspaceAccessRestricted(true);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load project resources');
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
  const activeTeam = teams.find((t) => t.id === selectedTeamId);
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
    } catch (err: any) {
      if (err?.code === 'FEATURE_DISABLED' || err?.message?.includes('FEATURE_DISABLED')) {
        await refreshFeaturePolicy();
        setErrorMsg('This feature has been disabled by an administrator.');
      } else {
        setErrorMsg(err.message || 'Failed to move collection');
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
    } catch (err: any) {
      if (err?.status === 409 && (err?.data?.version || err?.data)) {
        const newVersion = err.data.version || (permModalItem.version + 1);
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
        setErrorMsg(`Conflict: Modified by another user. Version updated to ${newVersion}. Please review and click Save again.`);
      } else {
        setErrorMsg(err.message || 'Failed to update permission');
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
          label: 'Admin Only',
          badgeClass: 'bg-rose-500/10 text-rose-400 border border-rose-500/20',
        };
      case 'maintainer':
        return {
          label: 'Maintainer+',
          badgeClass: 'bg-amber-500/10 text-amber-400 border border-amber-500/20',
        };
      case 'contributor':
        return {
          label: 'Contributor+',
          badgeClass: 'bg-sky-500/10 text-sky-400 border border-sky-500/20',
        };
      case 'reader':
      default:
        return {
          label: 'Reader (All)',
          badgeClass: 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20',
        };
    }
  };

  const renderCollectionItems = (items: CollectionItem[] = []) => {
    const activeItems = (items || []).filter((i) => !(i as any)?.deleted_at);
    if (activeItems.length === 0) {
      return (
        <div className="py-6 text-center text-xs text-zinc-500">
          No requests in this collection yet.
        </div>
      );
    }

    const sortByOrder = (list: CollectionItem[]) =>
      [...list].sort((a, b) => Number((a as any).sort_order ?? 0) - Number((b as any).sort_order ?? 0));

    const rootItems = sortByOrder(activeItems.filter((i) => !i.parent_id));
    if (rootItems.length === 0 && activeItems.length > 0) {
      return (
        <div className="px-3 py-2 text-xs text-amber-400">
          Folder hierarchy cannot be displayed: cycle or excessive depth.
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
        return <div key={item.id} className="px-3 py-2 text-xs text-amber-400">Folder hierarchy cannot be displayed: cycle or excessive depth.</div>;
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
                ({children.length} {children.length === 1 ? 'item' : 'items'})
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
        : (item.url && typeof (item.url as any).raw === 'string' ? (item.url as any).raw : '');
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
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to update project');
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
      setErrorMsg('A team must be selected before creating a project.');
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
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to create project');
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
            error: res.reason?.message || 'Failed to assign member',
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
        const prefix = successfulIds.size > 0 ? `Successfully assigned ${successfulIds.size} member(s). ` : '';
        setAssignMemberError(`${prefix}Failed to assign ${failedAssignments.length} member(s):\n${errorList}`);
      }
    } catch (err: any) {
      setAssignMemberError(err.message || 'Failed to assign project member');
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
    } catch (err: any) {
      setConfirmError(err.message || 'Failed to unassign member');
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
    } catch (err: any) {
      setConfirmError(err.message || 'Failed to delete project');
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
    } catch (err: any) {
      if (err?.code === 'FEATURE_DISABLED' || err?.message?.includes('FEATURE_DISABLED')) {
        await refreshFeaturePolicy();
        setConfirmError('This feature has been disabled by an administrator.');
      } else {
        setConfirmError(err.message || 'Failed to delete collection');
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
    } catch (err: any) {
      setConfirmError(err.message || 'Failed to delete environment');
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
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to update project member role');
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
              Active Team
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
                    -- No Teams Available --
                  </option>
                ) : (
                  teams.map((t) => (
                    <option key={t.id} value={t.id} className="bg-zinc-900 text-zinc-200">
                      {t.name}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <h2 className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
              <FolderGit2 className="h-3.5 w-3.5 text-sky-400" />
              <span>Projects ({projects.length})</span>
            </h2>
            {isTeamAdmin && selectedTeamId && (
              <button
                onClick={handleOpenCreateProj}
                className="flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-sm"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New Project</span>
              </button>
            )}
          </div>

          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
            <input
              type="text"
              placeholder="Search projects..."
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
              <span>Loading projects...</span>
            </div>
          ) : filteredProjects.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500">
              No projects in this team yet.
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
                <span>Back to Projects</span>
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
                      Team: {activeTeam?.name}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 leading-relaxed max-w-2xl">
                    {activeProject.description || 'No description provided for this project.'}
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
                        <span>Edit Project</span>
                      </button>
                      <button
                        onClick={() => {
                          setConfirmError(null);
                          setProjectToDelete(activeProject);
                        }}
                        className="flex items-center gap-1.5 rounded-xl border border-rose-500/20 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 hover:text-rose-200 transition shadow-sm whitespace-nowrap"
                        title="Delete Project"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Delete Project</span>
                      </button>
                    </>
                  )}
                  {workspaceAccessRestricted ? (
                    <div className="flex items-center gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-2 text-xs shrink-0 whitespace-nowrap">
                      <Shield className="h-4 w-4 text-indigo-400" />
                      <span className="font-semibold text-indigo-300">
                        {isGlobalProjectAdmin ? 'Access Manager (UAM)' : 'Read-Only Compliance (Auditor)'}
                      </span>
                    </div>
                  ) : activeProject.user_role ? (
                    <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs shrink-0 whitespace-nowrap">
                      <Shield className="h-4 w-4 text-sky-400" />
                      <span className="text-zinc-400">Your Role:</span>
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
                <strong className="font-semibold text-sky-200">Strict Project Isolation:</strong>{' '}
                Team members only see and synchronize projects to which they are explicitly assigned below.
                Unassigned team members cannot view, pull, or modify endpoints in this project.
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
                <span>Members</span>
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
                <span>Collections</span>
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
                <span>Environments</span>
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
                      <h3 className="text-base font-bold text-zinc-100">Assigned Project Members</h3>
                      <span className="rounded-full bg-zinc-800/80 px-2 py-0.5 text-[10px] font-semibold text-zinc-400 border border-zinc-700/50">
                        {projectMembers.length} {projectMembers.length === 1 ? 'member' : 'members'}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      Granular RBAC:{' '}
                      <span className="text-zinc-300 font-medium">Admin</span> (full),{' '}
                      <span className="text-zinc-300 font-medium">Maintainer</span> (move, delete &amp; manage collections),{' '}
                      <span className="text-zinc-300 font-medium">Contributor</span> (read &amp; write collections),{' '}
                      <span className="text-zinc-300 font-medium">Reader</span> (read-only)
                    </p>
                  </div>

                  {canEditProject && (
                    <button
                      onClick={handleOpenAssignMember}
                      className="flex items-center gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2 text-xs font-semibold text-sky-400 hover:bg-sky-500/20 transition shadow-sm shrink-0 whitespace-nowrap self-start sm:self-auto"
                    >
                      <UserCheck className="h-4 w-4" />
                      <span>Assign Team Members</span>
                    </button>
                  )}
                </div>

                {/* Members Table */}
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 overflow-hidden shadow-sm">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[540px] sm:min-w-full text-left text-xs">
                      <thead className="border-b border-zinc-800 bg-zinc-950/80 text-zinc-400 uppercase text-[10px] font-semibold">
                        <tr>
                          <th className="px-4 py-3">Member</th>
                          <th className="px-4 py-3">Email</th>
                          <th className="px-4 py-3">Access Level (RBAC)</th>
                          {canEditProject && <th className="px-4 py-3 text-right">Actions</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/60 text-zinc-200">
                        {isLoadingMembers ? (
                          <tr>
                            <td colSpan={canEditProject ? 4 : 3} className="py-8 text-center text-zinc-500">
                              <Loader2 className="h-4 w-4 animate-spin inline mr-2 text-sky-400" />
                              Loading project members...
                            </td>
                          </tr>
                        ) : projectMembers.length === 0 ? (
                          <tr>
                            <td colSpan={canEditProject ? 4 : 3} className="py-8 text-center text-zinc-500">
                              No members assigned to this project yet. Assign team members to grant access.
                            </td>
                          </tr>
                        ) : (
                          sortMembersByRoleAndName(projectMembers).map((member) => {
                            const mName = member.user?.name || member.name || 'Member';
                            const mEmail = member.user?.email || member.email || '';
                            const isSuper = member.user?.role === 'superadmin';
                            const isUamPeerBlocked =
                              isNonBypassUamProject &&
                              (member.user_id === user?.id || member.user?.role === 'access_manager');
                            return (
                              <tr key={member.user_id} className="hover:bg-zinc-800/30 transition">
                                <td className="px-4 py-3 font-medium flex items-center gap-2">
                                  <div className="h-7 w-7 rounded-full bg-zinc-800 flex items-center justify-center font-bold text-[11px] text-zinc-300 border border-zinc-700/50">
                                    {mName[0].toUpperCase()}
                                  </div>
                                  <span>{mName}</span>
                                </td>
                                <td className="px-4 py-3 text-zinc-400">{mEmail}</td>
                                <td className="px-4 py-3">
                                  {isSuper ? (
                                    <span className="rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1">
                                      <Shield className="h-3 w-3" />
                                      Superadmin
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
                                  <td className="px-4 py-3 text-right">
                                    {isSuper ? (
                                      <span className="text-[10px] text-zinc-500 italic pr-1" title="Superadmin permissions are system-wide and cannot be modified">
                                        Permanent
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
                                              ? 'Access Managers cannot modify self or peer Access Manager memberships without explicit Project Admin access'
                                              : 'Edit Role'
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
                                                ? 'Access Managers cannot unassign peer Access Managers without explicit Project Admin access'
                                                : 'Unassign Member'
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
                      <span>Project Collections ({filteredCollections.length})</span>
                    </h3>
                    <p className="text-xs text-zinc-400">
                      Listing all request titles. Detail editing is handled in the AirREST Extension.
                    </p>
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                    <input
                      type="text"
                      placeholder="Filter collections or requests..."
                      value={searchCollection}
                      onChange={(e) => setSearchCollection(e.target.value)}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-8 pr-3 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                </div>

                {isPolicyFetchError && canModifyProjectData && !workspaceAccessRestricted && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                    <AlertCircle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                    <span>Unable to verify feature policy with the server. Collection Move and Delete actions are temporarily locked.</span>
                  </div>
                )}

                {isLoadingCollections ? (
                  <div className="py-12 text-center text-xs text-zinc-500">
                    <Loader2 className="h-5 w-5 animate-spin inline mr-2 text-sky-400" />
                    Loading project collections...
                  </div>
                ) : workspaceAccessRestricted ? (
                  <div className="rounded-2xl border border-indigo-500/20 bg-indigo-500/5 p-8 text-center text-xs text-zinc-400">
                    <Shield className="h-8 w-8 mx-auto text-indigo-400 mb-2" />
                    <div className="font-semibold text-indigo-200 mb-1">
                      {isGlobalProjectAdmin ? 'Access Management Only' : 'Read-Only Compliance View'}
                    </div>
                    <p className="max-w-md mx-auto text-zinc-400 leading-relaxed">
                      {isGlobalProjectAdmin ? (
                        <>
                          Your <span className="font-semibold text-indigo-300">Access Manager</span> role manages team and project membership without workspace data access. Assign your account as a Team Admin or Project Member to view or modify collections in this project.
                        </>
                      ) : (
                        <>
                          Your <span className="font-semibold text-emerald-300">Auditor</span> role reviews project metadata and audit logs without workspace payload access. Assign your account as a Project Member to view collections in this project.
                        </>
                      )}
                    </p>
                  </div>
                ) : filteredCollections.length === 0 ? (
                  <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/30 p-10 text-center text-xs text-zinc-500">
                    <Folder className="h-8 w-8 mx-auto text-zinc-600 mb-2" />
                    <div className="font-semibold text-zinc-400 mb-1">No collections found</div>
                    <p className="max-w-xs mx-auto text-zinc-500">
                      No collections match your criteria. Create or sync collections from the AirREST extension.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredCollections.map((col) => {
                      const isCollapsed = !!collapsedCollections[col.id];
                      const minRole = col.min_role || 'reader';
                      const roleBadge = getMinRoleBadge(minRole);
                      const reqCount = (col.items || []).filter((i) => !(i as any)?.deleted_at && i.type === 'request').length;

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
                                      {reqCount} {reqCount === 1 ? 'request' : 'requests'}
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
                                  title={`Minimum role required: ${minRole}`}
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
                                      title="Change Collection Permission"
                                    >
                                      <Shield className="h-3 w-3 text-sky-400" />
                                      <span>Permission</span>
                                    </button>
                                    {canMoveCollection && (
                                      <button
                                        type="button"
                                        onClick={() => handleOpenMoveCollection({ id: col.id, name: col.name, min_role: minRole })}
                                        className="flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800/80 px-2.5 py-1 text-xs font-semibold text-zinc-300 hover:text-white hover:bg-zinc-700 transition"
                                        title="Move Collection to Another Project"
                                      >
                                        <FolderInput className="h-3 w-3 text-amber-400" />
                                        <span>Move</span>
                                      </button>
                                    )}
                                    {canDeleteCollection && (
                                      <button
                                        type="button"
                                        disabled={(col as any).detailsLoadFailed}
                                        onClick={() => {
                                          setConfirmError(null);
                                          setCollectionToDelete(col);
                                        }}
                                        className="flex items-center gap-1 rounded-lg border border-red-500/20 bg-red-500/10 px-2.5 py-1 text-xs font-semibold text-red-400 hover:text-red-300 hover:bg-red-500/20 transition disabled:opacity-50"
                                        title={(col as any).detailsLoadFailed ? 'Cannot delete collection while details failed to load' : 'Delete Collection'}
                                      >
                                        <Trash2 className="h-3 w-3" />
                                        <span>Delete</span>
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

                          {(col as any).detailsLoadFailed ? (
                            <div className="flex items-center gap-2 p-3 text-xs text-amber-400 bg-amber-500/10 rounded-xl border border-amber-500/20 m-3">
                              <AlertCircle className="h-4 w-4 shrink-0" />
                              <span>Failed to load requests for this collection.</span>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    const detailed = await apiGetCollection(apiUrl, token!, col.id, refreshToken || undefined);
                                    setCollections((prev) => prev.map((item) => (item.id === col.id ? detailed : item)));
                                  } catch (err: any) {
                                    setErrorMsg(err.message || 'Retry failed to load collection');
                                  }
                                }}
                                className="ml-auto underline font-semibold hover:text-amber-300"
                              >
                                Retry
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
                      <span>Project Environments ({filteredEnvironments.length})</span>
                    </h3>
                    <p className="text-xs text-zinc-400">
                      Showing synchronized environment variables. Access is protected by minimum role.
                    </p>
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                    <input
                      type="text"
                      placeholder="Filter environments or variables..."
                      value={searchEnvironment}
                      onChange={(e) => setSearchEnvironment(e.target.value)}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-8 pr-3 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                </div>

                {isLoadingEnvironments ? (
                  <div className="py-12 text-center text-xs text-zinc-500">
                    <Loader2 className="h-5 w-5 animate-spin inline mr-2 text-sky-400" />
                    Loading project environments...
                  </div>
                ) : workspaceAccessRestricted ? (
                  <div className="rounded-2xl border border-indigo-500/20 bg-indigo-500/5 p-8 text-center text-xs text-zinc-400">
                    <Shield className="h-8 w-8 mx-auto text-indigo-400 mb-2" />
                    <div className="font-semibold text-indigo-200 mb-1">
                      {isGlobalProjectAdmin ? 'Access Management Only' : 'Read-Only Compliance View'}
                    </div>
                    <p className="max-w-md mx-auto text-zinc-400 leading-relaxed">
                      {isGlobalProjectAdmin ? (
                        <>
                          Your <span className="font-semibold text-indigo-300">Access Manager</span> role manages team and project membership without workspace data access. Assign your account as a Team Admin or Project Member to view or modify environments in this project.
                        </>
                      ) : (
                        <>
                          Your <span className="font-semibold text-emerald-300">Auditor</span> role reviews project metadata and audit logs without workspace payload access. Assign your account as a Project Member to view environments in this project.
                        </>
                      )}
                    </p>
                  </div>
                ) : filteredEnvironments.length === 0 ? (
                  <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/30 p-10 text-center text-xs text-zinc-500">
                    <Layers className="h-8 w-8 mx-auto text-zinc-600 mb-2" />
                    <div className="font-semibold text-zinc-400 mb-1">No environments found</div>
                    <p className="max-w-xs mx-auto text-zinc-500">
                      No environments match your criteria. Create or sync environments from the AirREST extension.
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
                                      {rawVars.length} {rawVars.length === 1 ? 'variable' : 'variables'}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0 self-start sm:self-auto">
                                <span
                                  className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${roleBadge.badgeClass}`}
                                  title={`Minimum role required: ${minRole}`}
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
                                      title="Change Environment Permission"
                                    >
                                      <Shield className="h-3 w-3 text-sky-400" />
                                      <span>Permission</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setConfirmError(null);
                                        setEnvironmentToDelete(env);
                                      }}
                                      className="flex items-center gap-1 rounded-lg border border-red-500/20 bg-red-500/10 px-2.5 py-1 text-xs font-semibold text-red-400 hover:text-red-300 hover:bg-red-500/20 transition"
                                      title="Delete Environment"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                      <span>Delete</span>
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
                                  <th className="px-4 py-2.5 w-1/3">Variable Key</th>
                                  <th className="px-4 py-2.5 w-1/2">Value</th>
                                  <th className="px-4 py-2.5 text-right">Status</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-zinc-800/40 text-zinc-200">
                                {rawVars.length === 0 ? (
                                  <tr>
                                    <td colSpan={3} className="py-6 text-center text-xs text-zinc-500">
                                      No variables configured in this environment.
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
                                            {v.key || <span className="text-zinc-500 italic">unnamed</span>}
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
                                                  title={isRevealed ? 'Hide variable value' : 'Reveal variable value'}
                                                  aria-label={isRevealed ? 'Hide variable value' : 'Reveal variable value'}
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
                                            <span>{isEnabled ? 'Active' : 'Disabled'}</span>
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
            Select a project from the list to view settings and manage member access.
          </div>
        )}
      </div>

      {/* Modal: Create Project */}
      {isCreateProjOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isCreatingProj) {
              handleCloseCreateProj();
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150"
        >
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-950 p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
                <FolderGit2 className="h-5 w-5 text-sky-400" />
                <span>Create New Project</span>
              </h3>
              <button
                onClick={handleCloseCreateProj}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateProject} className="space-y-4">
              {errorMsg && (
                <div className="flex items-center gap-2 rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-400">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span className="flex-1">{errorMsg}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">Project Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Payment Gateway APIs"
                  value={newProjName}
                  onChange={(e) => setNewProjName(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">Description (Optional)</label>
                <textarea
                  placeholder="Project purpose and endpoint scopes"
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
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreatingProj}
                  className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-md disabled:opacity-50"
                >
                  {isCreatingProj ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Create Project'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Assign Team Member to Project */}
      {isAssignMemberOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isAssigningMember) {
              handleCloseAssignMember();
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150"
        >
          <div className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-950 p-4 sm:p-6 shadow-2xl flex flex-col max-h-[90dvh]">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
                <UserCheck className="h-5 w-5 text-sky-400" />
                <span>Assign Members to Project</span>
              </h3>
              <button
                onClick={handleCloseAssignMember}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAssignMember} className="space-y-4 flex flex-col flex-1 overflow-hidden">
              {assignMemberError && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300 shrink-0">
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
                  <span className="flex-1 whitespace-pre-line">{assignMemberError}</span>
                  <button
                    type="button"
                    onClick={() => setAssignMemberError(null)}
                    className="text-rose-400 hover:text-rose-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Filter search */}
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Search Team Members
                </label>
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-400" />
                  <input
                    type="text"
                    placeholder="Filter by name or email..."
                    value={memberFilterQuery}
                    onChange={(e) => setMemberFilterQuery(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-9 pr-8 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                  />
                  {memberFilterQuery && (
                    <button
                      type="button"
                      onClick={() => setMemberFilterQuery('')}
                      className="absolute right-2.5 top-2 text-zinc-500 hover:text-zinc-300 p-0.5"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Members Selection List */}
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
                  const isSuper = tm.user?.role === 'superadmin' || (tm as any).user_role === 'superadmin';
                  const isUamRestricted =
                    isNonBypassUamProject && (tm.user_id === user?.id || tm.user?.role === 'access_manager');
                  return !isSuper && !isUamRestricted && !projectMembers.some((pm) => pm.user_id === tm.user_id);
                });
                const allEligibleSelected =
                  eligibleList.length > 0 &&
                  eligibleList.every((tm) => selectedUserIdsToAssign.includes(tm.user_id));

                return (
                  <div className="flex flex-col flex-1 min-h-[140px] max-h-52 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900/60">
                    {/* Header with select all */}
                    <div className="flex items-center justify-between px-3 py-2 border-b border-zinc-800 bg-zinc-900/90 text-[11px] text-zinc-400">
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          disabled={eligibleList.length === 0}
                          checked={allEligibleSelected}
                          onChange={() => handleSelectAllTeamMembers(eligibleList)}
                          className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-800 text-sky-500 focus:ring-sky-500 focus:ring-offset-zinc-950 cursor-pointer disabled:cursor-not-allowed"
                        />
                        <span className="font-medium text-zinc-300">
                          {allEligibleSelected ? 'Deselect All' : 'Select All Available'}
                        </span>
                      </label>
                      <span>
                        {eligibleList.length} available · {filteredTeamMembers.length - eligibleList.length} assigned / superadmin
                      </span>
                    </div>

                    {/* Member rows */}
                    {filteredTeamMembers.length === 0 ? (
                      <div className="p-4 text-center text-xs text-zinc-500">
                        No team members found matching "{memberFilterQuery}"
                      </div>
                    ) : (
                      <div className="overflow-y-auto divide-y divide-zinc-800/60 p-1">
                        {filteredTeamMembers.map((tm) => {
                          const tmName = tm.user?.name || tm.name || 'Member';
                          const tmEmail = tm.user?.email || tm.email || '';
                          const isSuper = tm.user?.role === 'superadmin' || (tm as any).user_role === 'superadmin';
                          const isUamRestricted =
                            isNonBypassUamProject && (tm.user_id === user?.id || tm.user?.role === 'access_manager');
                          const isAlreadyAssigned = isSuper || isUamRestricted || projectMembers.some((pm) => pm.user_id === tm.user_id);
                          const isChecked = selectedUserIdsToAssign.includes(tm.user_id);

                          return (
                            <label
                              key={tm.user_id}
                              className={`flex items-center justify-between px-3 py-2 rounded-md transition select-none ${
                                isAlreadyAssigned
                                  ? 'opacity-40 cursor-not-allowed bg-zinc-900/30'
                                  : isChecked
                                  ? 'bg-sky-500/10 cursor-pointer hover:bg-sky-500/15'
                                  : 'hover:bg-zinc-800/60 cursor-pointer'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <input
                                  type="checkbox"
                                  disabled={isAlreadyAssigned}
                                  checked={isChecked}
                                  onChange={() => !isAlreadyAssigned && toggleSelectTeamMember(tm.user_id)}
                                  className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-800 text-sky-500 focus:ring-sky-500 focus:ring-offset-zinc-950 cursor-pointer disabled:cursor-not-allowed"
                                />
                                <div className="truncate">
                                  <div className="text-xs font-semibold text-zinc-200 truncate">{tmName}</div>
                                  {tmEmail && (
                                    <div className="text-[11px] text-zinc-400 truncate">{tmEmail}</div>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                {isSuper ? (
                                  <span className="text-[10px] uppercase font-bold tracking-wider text-amber-400 bg-amber-400/10 px-1.5 py-0.5 rounded border border-amber-400/20 inline-flex items-center gap-1" title="Superadmin automatically has permanent admin access to all projects">
                                    <Shield className="h-2.5 w-2.5" />
                                    Superadmin
                                  </span>
                                ) : isUamRestricted ? (
                                  <span className="text-[10px] uppercase font-semibold tracking-wider text-indigo-300 bg-indigo-500/10 px-1.5 py-0.5 rounded border border-indigo-500/20">
                                    UAM Restricted
                                  </span>
                                ) : isAlreadyAssigned ? (
                                  <span className="text-[10px] uppercase font-semibold tracking-wider text-amber-400/80 bg-amber-400/10 px-1.5 py-0.5 rounded border border-amber-400/20">
                                    In Project
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-zinc-500 capitalize">
                                    {tm.role}
                                  </span>
                                )}
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Selected Chips */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-zinc-300">
                    Selected Members ({selectedUserIdsToAssign.length})
                  </label>
                  {selectedUserIdsToAssign.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedUserIdsToAssign([])}
                      className="text-[11px] text-zinc-400 hover:text-red-400 transition"
                    >
                      Clear all
                    </button>
                  )}
                </div>

                {selectedUserIdsToAssign.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-zinc-800 p-3 text-center text-xs text-zinc-500">
                    No members selected yet. Choose one or more members above.
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-2 rounded-lg border border-zinc-800 bg-zinc-900/50">
                    {selectedUserIdsToAssign.map((userId) => {
                      const tm = teamMembers.find((m) => m.user_id === userId);
                      const name = tm?.user?.name || tm?.name || 'Member';
                      return (
                        <span
                          key={userId}
                          className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/15 border border-sky-500/30 px-2.5 py-0.5 text-[11px] text-sky-200"
                        >
                          <span className="font-medium truncate max-w-[120px]">{name}</span>
                          <button
                            type="button"
                            onClick={() => toggleSelectTeamMember(userId)}
                            className="text-sky-400 hover:text-white transition"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Project Role selection */}
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">Project Role (RBAC)</label>
                <select
                  value={assignedRole}
                  onChange={(e) => setAssignedRole(e.target.value as any)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                >
                  <option value="reader">Reader (Read-Only Collections)</option>
                  <option value="contributor">Contributor (Read &amp; Write Collections)</option>
                  <option value="maintainer">Maintainer (Move, Delete &amp; Manage Collections)</option>
                  <option value="admin">Admin (Manage Project &amp; Assign Members)</option>
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={handleCloseAssignMember}
                  className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={selectedUserIdsToAssign.length === 0 || isAssigningMember}
                  className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-md disabled:opacity-50"
                >
                  {isAssigningMember ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    `Confirm Assign ${selectedUserIdsToAssign.length > 0 ? `${selectedUserIdsToAssign.length} ` : ''}Member${
                      selectedUserIdsToAssign.length > 1 ? 's' : ''
                    }`
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Modal: Edit Project Member Role */}
      {editingMember && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isUpdatingRole) {
              handleCloseEditMember();
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150"
        >
          <div className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-950 p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
                <Shield className="h-4 w-4 text-sky-400" />
                <span>Edit Project Role (RBAC)</span>
              </h3>
              <button
                onClick={handleCloseEditMember}
                className="text-zinc-500 hover:text-zinc-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-4 rounded-lg bg-zinc-900/60 border border-zinc-800/80 p-3 text-xs">
              <div className="font-semibold text-zinc-200">
                {editingMember.user?.name || editingMember.name || 'Member'}
              </div>
              <div className="text-zinc-400 text-[11px] truncate">
                {editingMember.user?.email || editingMember.email}
              </div>
            </div>

            {errorMsg && (
              <div className="mb-4 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
                <span className="flex-1">{errorMsg}</span>
              </div>
            )}

            <form onSubmit={handleUpdateRole} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Project Role (RBAC)
                </label>
                <select
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value as any)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                >
                  <option value="reader">Reader (Read-Only Collections)</option>
                  <option value="contributor">Contributor (Read &amp; Write Collections)</option>
                  <option value="maintainer">Maintainer (Move, Delete &amp; Manage Collections)</option>
                  <option value="admin">Admin (Manage Project &amp; Assign Members)</option>
                </select>
              </div>

              {editingMember.user_id === user?.id && editRole !== editingMember.role && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200 space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                    <span>
                      Changing your own project role from <strong>{editingMember.role}</strong> to <strong>{editRole}</strong> may immediately revoke your administrative access.
                    </span>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer select-none text-[11px] font-medium">
                    <input
                      type="checkbox"
                      checked={selfDemoteConfirmed}
                      onChange={(e) => setSelfDemoteConfirmed(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-amber-500/50 bg-zinc-900 text-amber-500 focus:ring-amber-500"
                    />
                    <span>I understand and want to change my own role</span>
                  </label>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleCloseEditMember}
                  className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    isUpdatingRole ||
                    (editingMember.user_id === user?.id && editRole !== editingMember.role && !selfDemoteConfirmed)
                  }
                  className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-md disabled:opacity-50"
                >
                  {isUpdatingRole ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Modal: Edit Project */}
      {isEditProjOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isUpdatingProj) {
              handleCloseEditProject();
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150"
        >
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-950 p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
                <Pencil className="h-5 w-5 text-sky-400" />
                <span>Edit Project</span>
              </h3>
              <button
                onClick={handleCloseEditProject}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {errorMsg && (
              <div className="mb-4 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{errorMsg}</span>
              </div>
            )}

            <form onSubmit={handleUpdateProject} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">Project Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Payments Microservice"
                  value={editProjName}
                  onChange={(e) => setEditProjName(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">Description (Optional)</label>
                <textarea
                  placeholder="Project scope or documentation details"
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
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUpdatingProj || !editProjName.trim()}
                  className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-md disabled:opacity-50"
                >
                  {isUpdatingProj ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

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
        title="Unassign Project Member"
        message={
          <span>
            Are you sure you want to unassign{' '}
            <strong className="text-zinc-200">
              {memberToRemove?.name || memberToRemove?.email || 'this member'}
            </strong>{' '}
            from the project? They will no longer have access to this project's collections and environments.
          </span>
        }
        confirmText="Unassign Member"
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
        title="Delete Project"
        message={
          <span>
            Are you sure you want to remove project{' '}
            <strong className="text-zinc-200">"{projectToDelete?.name}"</strong> from active directories? Collections, environments, and reports inside it will no longer be accessible while historical audit records remain preserved.
          </span>
        }
        confirmText="Delete Project"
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
        title="Delete Collection"
        message={
          <span>
            Are you sure you want to delete collection{' '}
            <strong className="text-zinc-200">"{collectionToDelete?.name}"</strong>? This will permanently remove the collection and all its requests.
          </span>
        }
        confirmText="Delete Collection"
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
        title="Delete Environment"
        message={
          <span>
            Are you sure you want to delete environment{' '}
            <strong className="text-zinc-200">"{environmentToDelete?.name}"</strong>? All variables defined in this environment will be permanently removed.
          </span>
        }
        confirmText="Delete Environment"
        variant="danger"
      />

      {/* Modal: Change Permission for Collection or Environment */}
      {permModalItem && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isUpdatingPerm) {
              handleClosePermModal();
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150"
        >
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-950 p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
                <Shield className="h-5 w-5 text-sky-400" />
                <span>
                  Change {permModalItem.type === 'collection' ? 'Collection' : 'Environment'} Permission
                </span>
              </h3>
              <button
                type="button"
                onClick={handleClosePermModal}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 transition"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-zinc-400 mb-4">
              Configure the minimum project role required to view and sync{' '}
              <strong className="text-zinc-200">"{permModalItem.name}"</strong>.
            </p>

            <form onSubmit={handleSavePermission} className="space-y-4">
              <div className="space-y-2">
                {[
                  {
                    role: 'reader' as ProjectRole,
                    title: 'Reader (All Assigned Members)',
                    desc: 'Accessible to all members assigned to this project.',
                    badgeClass: 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20',
                  },
                  {
                    role: 'contributor' as ProjectRole,
                    title: 'Contributor+',
                    desc: 'Restricted to Contributors, Maintainers, and Admins.',
                    badgeClass: 'bg-sky-500/10 text-sky-400 border border-sky-500/20',
                  },
                  {
                    role: 'maintainer' as ProjectRole,
                    title: 'Maintainer+',
                    desc: 'Restricted to Maintainers and Admins.',
                    badgeClass: 'bg-amber-500/10 text-amber-400 border border-amber-500/20',
                  },
                  {
                    role: 'admin' as ProjectRole,
                    title: 'Admin Only',
                    desc: 'Restricted strictly to Project Admins and Superadmins.',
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
                          <p className="text-[10px] text-amber-400/80 mt-1">Requires Project Admin role</p>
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
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUpdatingPerm}
                  className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-md disabled:opacity-50"
                >
                  {isUpdatingPerm ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Save Permission'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Move Collection Modal */}
      {moveColItem && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isMovingCol) {
              handleCloseMoveCollection();
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150"
        >
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-950 p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-zinc-800/80 mb-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-500/20 bg-amber-500/10 text-amber-400">
                  <FolderInput className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-zinc-100">Move Collection</h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Relocate <span className="font-semibold text-zinc-200">"{moveColItem.name}"</span> to another project.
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

            {errorMsg && (
              <div className="mb-4 flex items-center gap-2 rounded-xl border border-rose-500/20 bg-rose-500/10 p-3 text-xs text-rose-400">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <form onSubmit={handleConfirmMoveCollection} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                  Destination Project (Same Team: {activeTeam?.name})
                </label>
                {eligibleTargetProjects.length === 0 ? (
                  <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3 text-center">
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      No other eligible projects found in this team. You must have at least Maintainer role in the destination project.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <select
                      value={targetMoveProjectId}
                      onChange={(e) => setTargetMoveProjectId(e.target.value)}
                      className="w-full rounded-xl border border-zinc-800 bg-zinc-900 p-2.5 text-xs text-zinc-200 focus:border-sky-500 focus:outline-none cursor-pointer"
                    >
                      <option value="" disabled>Select a destination project...</option>
                      {eligibleTargetProjects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} {p.user_role ? `(${p.user_role.toUpperCase()})` : ''}
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-zinc-500">
                      Collection and all requests will be relocated to the selected project.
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
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isMovingCol || eligibleTargetProjects.length === 0 || !targetMoveProjectId}
                  className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-md disabled:opacity-50"
                >
                  {isMovingCol ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Move Collection'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
