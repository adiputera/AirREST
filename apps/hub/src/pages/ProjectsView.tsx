import React, { useState, useEffect, useRef } from 'react';
import {
  FolderGit2,
  Users,
  Plus,
  Shield,
  Trash2,
  Search,
  Loader2,
  AlertCircle,
  X,
  Info,
  Pencil,
  Folder,
  Layers,
  ArrowLeft,
} from 'lucide-react';
import { useHubStore } from '../store/useHubStore';
import { t } from '@airrest/common/i18n';
import { tRich } from '@airrest/common/i18n/rich';
import { hasSystemCapability } from '../lib/permissions';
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
} from '../types';
import { ConfirmModal } from '../components/ConfirmModal';
import { renderEditMemberRoleModal } from '../components/EditMemberRoleModal';
import { AuditMetadataBanner } from '../components/AuditMetadataBanner';
import { normalizeEnvironmentVariables } from '../lib/environmentVariables';
import { mapConcurrent, toErrorMessage, getErrorStatus, getErrorCode, getConflictVersion } from '../lib/hubHelpers';
import { ROLE_RANK } from '@airrest/common/jwt';
import { renderProjectMembersTab } from './projects/ProjectMembersTab';
import { renderProjectCollectionsTab } from './projects/ProjectCollectionsTab';
import { renderProjectEnvironmentsTab } from './projects/ProjectEnvironmentsTab';
import { CreateProjectModal, EditProjectModal } from './projects/ProjectFormModals';
import { renderAssignProjectMemberModal } from './projects/ProjectMemberModals';
import { PermissionModalTarget, renderCollectionPermissionModal } from './projects/CollectionPermissionModal';
import { MoveCollectionTarget, renderMoveCollectionModal } from './projects/MoveCollectionModal';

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
  const [isCreatingProj, setIsCreatingProj] = useState(false);

  const [isEditProjOpen, setIsEditProjOpen] = useState(false);
  const [isUpdatingProj, setIsUpdatingProj] = useState(false);

  const [isAssignMemberOpen, setIsAssignMemberOpen] = useState(false);
  const [memberFilterQuery, setMemberFilterQuery] = useState('');
  const [selectedUserIdsToAssign, setSelectedUserIdsToAssign] = useState<string[]>([]);
  const [assignedRole, setAssignedRole] = useState<ProjectRole>('contributor');
  const [isAssigningMember, setIsAssigningMember] = useState(false);

  const [editingMember, setEditingMember] = useState<ProjectMember | null>(null);
  const [editRole, setEditRole] = useState<ProjectRole>('contributor');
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
  const [permModalItem, setPermModalItem] = useState<PermissionModalTarget | null>(null);
  const [selectedPermRole, setSelectedPermRole] = useState<ProjectRole>('reader');
  const [isUpdatingPerm, setIsUpdatingPerm] = useState(false);

  // Move Collection Modal
  const [moveColItem, setMoveColItem] = useState<MoveCollectionTarget | null>(null);
  const [targetMoveProjectId, setTargetMoveProjectId] = useState<string>('');
  const [isMovingCol, setIsMovingCol] = useState(false);

  // Confirmations
  const [memberToRemove, setMemberToRemove] = useState<ProjectMember | null>(null);
  const [isRemovingMember, setIsRemovingMember] = useState(false);
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);
  const [isDeletingProject, setIsDeletingProject] = useState(false);
  const [collectionToDelete, setCollectionToDelete] = useState<Collection | null>(null);
  const [isDeletingCollection, setIsDeletingCollection] = useState(false);
  const [environmentToDelete, setEnvironmentToDelete] = useState<Environment | null>(null);
  const [isDeletingEnvironment, setIsDeletingEnvironment] = useState(false);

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
      Date.now() - live.featurePolicyFetchedAt < 30 * 60 * 1000,
    );
    if (!isFresh) {
      void refreshFeaturePolicy();
    }
  }, [apiUrl, token]);

  const activeProject = projects.find((p) => p.id === selectedProjectId);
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
    Date.now() - featurePolicyFetchedAt < 30 * 60 * 1000,
  );
  const isMoveAllowed = isPolicyFresh && featurePolicy?.flags?.['collection.move'] === true;
  const isDeleteAllowed = isPolicyFresh && featurePolicy?.flags?.['collection.delete'] === true;

  const canMoveCollection = canModifyProjectData && isMoveAllowed;
  const canDeleteCollection = canModifyProjectData && isDeleteAllowed;

  const handleToggleExpandMember = (memberUserId: string) => {
    setExpandedMemberIds((prev) =>
      prev.includes(memberUserId) ? prev.filter((id) => id !== memberUserId) : [...prev, memberUserId],
    );
  };

  const handleMemberRowClick = (memberUserId: string) => {
    if (typeof window !== 'undefined' && typeof window.getSelection === 'function') {
      const selectedText = window.getSelection()?.toString() ?? '';
      if (selectedText.trim().length > 0) return;
    }
    handleToggleExpandMember(memberUserId);
  };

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

  const handleOpenMoveCollection = (col: MoveCollectionTarget) => {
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

  const handleOpenPermModal = (
    type: 'collection' | 'environment',
    id: string,
    name: string,
    currentRole: ProjectRole = 'reader',
    version: number = 1,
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
          refreshToken || undefined,
        );
        setCollections((prev) =>
          prev.map((c) =>
            c.id === permModalItem.id
              ? { ...c, min_role: selectedPermRole, version: updated.version || c.version + 1 }
              : c,
          ),
        );
      } else {
        const updated = await apiUpdateEnvironmentPermission(
          apiUrl,
          token,
          permModalItem.id,
          selectedPermRole,
          permModalItem.version,
          refreshToken || undefined,
        );
        setEnvironments((prev) =>
          prev.map((env) =>
            env.id === permModalItem.id
              ? { ...env, min_role: selectedPermRole, version: updated.version || env.version + 1 }
              : env,
          ),
        );
      }
      handleClosePermModal();
    } catch (err: unknown) {
      const newVersion = getConflictVersion(err, permModalItem.version + 1);
      if (newVersion !== null) {
        setPermModalItem((prev) => (prev ? { ...prev, version: newVersion } : null));
        if (permModalItem.type === 'collection') {
          setCollections((prev) =>
            prev.map((c) => (c.id === permModalItem.id ? { ...c, version: newVersion } : c)),
          );
        } else {
          setEnvironments((prev) =>
            prev.map((env) => (env.id === permModalItem.id ? { ...env, version: newVersion } : env)),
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

  const handleOpenEditProject = () => {
    setErrorMsg(null);
    setIsEditProjOpen(true);
  };

  const handleCloseEditProject = () => {
    setIsEditProjOpen(false);
    setErrorMsg(null);
  };

  const handleUpdateProject = async (name: string, description: string) => {
    if (!token || !selectedProjectId) return;
    setIsUpdatingProj(true);
    setErrorMsg(null);
    try {
      const updated = await apiUpdateProject(
        apiUrl,
        token,
        selectedProjectId,
        name,
        description,
        refreshToken || undefined,
      );
      setProjects((previous) => previous.map((p) => (p.id === selectedProjectId ? { ...p, ...updated } : p)));
      handleCloseEditProject();
    } catch (err: unknown) {
      setErrorMsg(toErrorMessage(err, t('hub.projects.updateFailed')));
    } finally {
      setIsUpdatingProj(false);
    }
  };

  const handleOpenCreateProj = () => {
    setErrorMsg(null);
    setIsCreateProjOpen(true);
  };

  const handleCloseCreateProj = () => {
    setIsCreateProjOpen(false);
    setErrorMsg(null);
  };

  const handleCreateProject = async (name: string, description: string) => {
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
        name,
        description,
        refreshToken || undefined,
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

  const toggleSelectTeamMember = (userId: string) => {
    setAssignMemberError(null);
    setSelectedUserIdsToAssign((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  };

  const handleSelectAllTeamMembers = (eligibleList: TeamMember[]) => {
    setSelectedUserIdsToAssign((prev) => {
      const allSelected = eligibleList.length > 0 && eligibleList.every((tm) => prev.includes(tm.user_id));
      if (allSelected) {
        const eligibleSet = new Set(eligibleList.map((tm) => tm.user_id));
        return prev.filter((id) => !eligibleSet.has(id));
      }
      return Array.from(new Set([...prev, ...eligibleList.map((tm) => tm.user_id)]));
    });
  };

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
          apiAddProjectMember(apiUrl, token, selectedProjectId, userId, assignedRole, refreshToken || undefined),
        ),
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
          }),
        );
      }
    } catch (err: unknown) {
      setAssignMemberError(toErrorMessage(err, t('hub.projects.assignMemberFailed')));
    } finally {
      setIsAssigningMember(false);
    }
  };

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
      await apiAddProjectMember(apiUrl, live.token, targetProjectId, editingMember.user_id, editRole, live.refreshToken || undefined);
      if (useHubStore.getState().selectedProjectId !== targetProjectId) return;
      const afterRoleAuth = useHubStore.getState();
      const updated = await apiListProjectMembers(
        apiUrl,
        afterRoleAuth.token || live.token,
        targetProjectId,
        afterRoleAuth.refreshToken || undefined,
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
            latestForTeams.refreshToken || undefined,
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

  const handleRetryLoadCollection = async (collectionId: string) => {
    try {
      const detailed = await apiGetCollection(apiUrl, token!, collectionId, refreshToken || undefined);
      setCollections((prev) => prev.map((item) => (item.id === collectionId ? detailed : item)));
    } catch (err: unknown) {
      setErrorMsg(toErrorMessage(err, t('hub.projects.retryLoadCollectionFailed')));
    }
  };

  const filteredProjects = projects.filter((p) =>
    p.name.toLowerCase().includes(searchProject.toLowerCase()),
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
        (typeof v.value === 'string' && v.value.toLowerCase().includes(q)),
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
                        onClick={handleOpenEditProject}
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

            <div className="flex items-start gap-3 rounded-xl border border-sky-500/20 bg-sky-500/5 p-4 text-xs text-sky-300">
              <Info className="h-4 w-4 shrink-0 text-sky-400 mt-0.5" />
              <div>
                <strong className="font-semibold text-sky-200">{t('hub.projects.isolationTitle')}</strong>{' '}
                {t('hub.projects.isolationBody')}
              </div>
            </div>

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

            {projectSubTab === 'members' &&
              renderProjectMembersTab({
                projectMembers,
                isLoadingMembers,
                canEditProject,
                isNonBypassUamProject,
                currentUserId: user?.id,
                expandedMemberIds,
                onToggleExpandMember: handleToggleExpandMember,
                onMemberRowClick: handleMemberRowClick,
                onOpenAssignMember: handleOpenAssignMember,
                onOpenEditMember: handleOpenEditMember,
                onRequestRemoveMember: (member) => {
                  setConfirmError(null);
                  setMemberToRemove(member);
                },
              })}

            {projectSubTab === 'collections' &&
              renderProjectCollectionsTab({
                filteredCollections,
                searchCollection,
                onSearchCollectionChange: setSearchCollection,
                collapsedCollections,
                onToggleCollapse: (colId) =>
                  setCollapsedCollections((prev) => ({ ...prev, [colId]: !prev[colId] })),
                isLoadingCollections,
                isPolicyFetchError,
                canModifyProjectData,
                canManagePermissions,
                canMoveCollection,
                canDeleteCollection,
                workspaceAccessRestricted,
                isGlobalProjectAdmin,
                onOpenPermModal: handleOpenPermModal,
                onOpenMoveCollection: handleOpenMoveCollection,
                onRequestDeleteCollection: (col) => {
                  setConfirmError(null);
                  setCollectionToDelete(col);
                },
                onRetryLoadCollection: handleRetryLoadCollection,
              })}

            {projectSubTab === 'environments' &&
              renderProjectEnvironmentsTab({
                filteredEnvironments,
                searchEnvironment,
                onSearchEnvironmentChange: setSearchEnvironment,
                revealedEnvVars,
                onToggleRevealVar: (revealKey) =>
                  setRevealedEnvVars((prev) => ({ ...prev, [revealKey]: !prev[revealKey] })),
                isLoadingEnvironments,
                workspaceAccessRestricted,
                isGlobalProjectAdmin,
                canManagePermissions,
                onOpenPermModal: handleOpenPermModal,
                onRequestDeleteEnvironment: (env) => {
                  setConfirmError(null);
                  setEnvironmentToDelete(env);
                },
              })}
          </div>
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-zinc-500">
            {t('hub.projects.selectProjectPrompt')}
          </div>
        )}
      </div>

      <CreateProjectModal
        isOpen={isCreateProjOpen}
        isSubmitting={isCreatingProj}
        error={errorMsg}
        onClose={handleCloseCreateProj}
        onSubmit={handleCreateProject}
      />

      {renderAssignProjectMemberModal({
        isOpen: isAssignMemberOpen,
        onClose: handleCloseAssignMember,
        isAssigningMember,
        assignMemberError,
        onDismissError: () => setAssignMemberError(null),
        memberFilterQuery,
        onMemberFilterQueryChange: setMemberFilterQuery,
        teamMembers,
        projectMembers,
        currentUserId: user?.id,
        currentUserEmail: user?.email,
        isNonBypassUamProject,
        selectedUserIdsToAssign,
        onToggleSelectTeamMember: toggleSelectTeamMember,
        onSelectAllTeamMembers: handleSelectAllTeamMembers,
        onClearSelected: () => setSelectedUserIdsToAssign([]),
        assignedRole,
        onAssignedRoleChange: setAssignedRole,
        onSubmit: handleAssignMember,
      })}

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

      <EditProjectModal
        isOpen={isEditProjOpen}
        project={activeProject || null}
        isSubmitting={isUpdatingProj}
        error={errorMsg}
        onClose={handleCloseEditProject}
        onSubmit={handleUpdateProject}
      />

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
              { target: (content) => <strong className="text-zinc-200">{content}</strong> },
            )}
          </span>
        }
        confirmText={t('hub.projects.unassignTitle')}
        variant="danger"
      />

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
              { target: (content) => <strong className="text-zinc-200">{content}</strong> },
            )}
          </span>
        }
        confirmText={t('hub.projects.deleteProject')}
        variant="danger"
      />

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
              { target: (content) => <strong className="text-zinc-200">{content}</strong> },
            )}
          </span>
        }
        confirmText={t('hub.projects.deleteCollectionTitle')}
        variant="danger"
      />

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
              { target: (content) => <strong className="text-zinc-200">{content}</strong> },
            )}
          </span>
        }
        confirmText={t('hub.projects.deleteEnvTitle')}
        variant="danger"
      />

      {renderCollectionPermissionModal({
        item: permModalItem,
        selectedPermRole,
        canEditProject,
        isUpdatingPerm,
        onSelectRole: setSelectedPermRole,
        onClose: handleClosePermModal,
        onSubmit: handleSavePermission,
      })}

      {renderMoveCollectionModal({
        item: moveColItem,
        activeTeam,
        eligibleTargetProjects,
        targetMoveProjectId,
        isMovingCol,
        error: errorMsg,
        onTargetProjectChange: setTargetMoveProjectId,
        onClose: handleCloseMoveCollection,
        onSubmit: handleConfirmMoveCollection,
      })}
    </div>
  );
};
