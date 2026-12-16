import { useState, useEffect, useMemo } from 'react';
import { ActiveScope, CloudConfig, OfflineWorkspace } from '../../types/api';
import { isCloudSessionActive } from '../../workspace/cloudSession';
import { fetchUserWorkspaces, fetchUserTeams, fetchTeamProjects } from '../../lib/cloudApi';
import { getRoleFromJwt, hasScopePermission, ROLE_RANK } from '../../lib/jwt';
import { CloudClient } from '../../lib/cloudApi';
import { t } from '../../i18n';

export interface TargetOption {
  scope: ActiveScope;
  label: string;
  subLabel?: string;
  role?: string;
  isCurrent: boolean;
}

interface UseDuplicateTargetScopesOptions {
  isOpen: boolean;
  entityId?: string;
  permission: 'collection:write' | 'env:write';
  cloudClient: CloudClient | null;
  productPolicy: { workspace: { offline?: boolean } };
  isOfflineOnly: boolean;
  cloudConfig: CloudConfig;
  workspaceMode: 'offline' | 'cloud';
  offlineWorkspaces: OfflineWorkspace[];
  activeOfflineWorkspaceId?: string | null;
  reloadNonce: number;
  onResetState: () => void;
}

/** Discovers eligible offline, personal cloud, and project scopes for collection/environment duplication. */
export function useDuplicateTargetScopes({
  isOpen,
  entityId,
  permission,
  cloudClient,
  productPolicy,
  isOfflineOnly,
  cloudConfig,
  workspaceMode,
  offlineWorkspaces,
  activeOfflineWorkspaceId,
  reloadNonce,
  onResetState,
}: UseDuplicateTargetScopesOptions) {
  const [isLoadingTargets, setIsLoadingTargets] = useState(false);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);
  const [targetOptions, setTargetOptions] = useState<TargetOption[]>([]);
  const [selectedTargetScope, setSelectedTargetScope] = useState<ActiveScope | null>(null);

  const activeScope = cloudConfig.activeScope;
  const isSourceProject = workspaceMode === 'cloud' && activeScope?.type === 'project';

  useEffect(() => {
    onResetState();
    if (!isOpen || !entityId) {
      setTargetOptions([]);
      setSelectedTargetScope(null);
      setDiscoveryError(null);
      return;
    }

    let isMounted = true;
    const controller = new AbortController();
    setIsLoadingTargets(true);
    setDiscoveryError(null);

    const loadTargets = async () => {
      try {
        const options: TargetOption[] = [];
        let partialFailures = 0;

        if (workspaceMode === 'offline' && productPolicy.workspace.offline !== false) {
          for (const ws of offlineWorkspaces) {
            const isCurrent = ws.id === activeOfflineWorkspaceId;
            options.push({
              scope: {
                id: ws.id,
                name: ws.name,
                type: 'offline_workspace',
              },
              label: ws.name,
              subLabel: isCurrent
                ? t('collections.duplicate.currentOfflineWorkspace')
                : t('collections.duplicate.offlineWorkspaceLocalStorage'),
              role: t('collections.duplicate.localRoleBadge'),
              isCurrent,
            });
          }
        }

        if (!isOfflineOnly && isCloudSessionActive(cloudConfig)) {
          const effectiveUserRole = (
            cloudConfig.user?.role ||
            getRoleFromJwt(cloudConfig.token) ||
            ''
          ).toLowerCase();
          const isSuperadmin = effectiveUserRole === 'superadmin';

          const [wsResult, teamsResult] = await Promise.allSettled([
            (cloudClient?.fetchUserWorkspaces ?? fetchUserWorkspaces)(
              cloudConfig.apiUrl,
              cloudConfig.token,
              cloudConfig.refreshToken,
              controller.signal,
            ),
            (cloudClient?.fetchUserTeams ?? fetchUserTeams)(
              cloudConfig.apiUrl,
              cloudConfig.token,
              cloudConfig.refreshToken,
              controller.signal,
            ),
          ]);

          if (controller.signal.aborted || !isMounted) return;

          const workspaces = wsResult.status === 'fulfilled' ? wsResult.value : [];
          const teams = teamsResult.status === 'fulfilled' ? teamsResult.value : [];
          if (wsResult.status === 'rejected') partialFailures++;
          if (teamsResult.status === 'rejected') partialFailures++;

          const teamProjects = await Promise.all(
            teams.map(async (team) => {
              try {
                const projs = await (cloudClient?.fetchTeamProjects ?? fetchTeamProjects)(
                  cloudConfig.apiUrl,
                  team.id,
                  cloudConfig.token,
                  cloudConfig.refreshToken,
                  controller.signal,
                );
                return { team, projects: projs };
              } catch {
                partialFailures++;
                return { team, projects: [] };
              }
            }),
          );

          if (controller.signal.aborted || !isMounted) return;

          if (!isSourceProject) {
            for (const ws of workspaces) {
              const isCurrent =
                workspaceMode === 'cloud' &&
                activeScope?.type === 'workspace' &&
                activeScope.id === ws.id;
              options.push({
                scope: {
                  id: ws.id,
                  name: ws.name || t('account.cloudAuth.defaultWorkspaceName'),
                  type: 'workspace',
                },
                label: ws.name || t('account.cloudAuth.defaultWorkspaceName'),
                subLabel: isCurrent
                  ? t('collections.duplicate.currentPersonalCloudWorkspace')
                  : t('collections.duplicate.personalCloudWorkspace'),
                role: t('collections.duplicate.ownerRoleBadge'),
                isCurrent,
              });
            }
          }

          for (const tp of teamProjects) {
            const teamWithUserRole = tp.team as typeof tp.team & { user_role?: string };
            const isTeamAdmin =
              isSuperadmin ||
              tp.team.role === 'admin' ||
              tp.team.role === 'owner' ||
              teamWithUserRole.user_role === 'admin' ||
              teamWithUserRole.user_role === 'owner';

            for (const proj of tp.projects) {
              const effectiveRole = isTeamAdmin ? 'admin' : proj.user_role;
              const hasWrite =
                isSuperadmin ||
                isTeamAdmin ||
                hasScopePermission(
                  { type: 'project', role: effectiveRole, permissions: proj.permissions },
                  permission,
                  'cloud',
                  cloudConfig.user?.role,
                );
              if (!hasWrite) continue;

              const isCurrent =
                workspaceMode === 'cloud' &&
                activeScope?.type === 'project' &&
                activeScope.id === proj.id;

              options.push({
                scope: {
                  id: proj.id,
                  name: proj.name,
                  type: 'project',
                  teamId: tp.team.id,
                  teamName: tp.team.name,
                  role: effectiveRole,
                  permissions: proj.permissions,
                },
                label: `${tp.team.name} / ${proj.name}`,
                subLabel: isCurrent
                  ? t('collections.duplicate.currentProjectTeam', { team: tp.team.name })
                  : t('collections.duplicate.teamSubLabel', { team: tp.team.name }),
                role: effectiveRole ? effectiveRole.toUpperCase() : undefined,
                isCurrent,
              });
            }
          }

          if (partialFailures > 0) {
            setDiscoveryError(t('collections.duplicate.partialDestinationsWarning'));
          }
        }

        if (!isMounted) return;
        setTargetOptions(options);
        const currentOption = options.find((opt) => opt.isCurrent) || options[0] || null;
        setSelectedTargetScope(currentOption ? currentOption.scope : null);
      } catch (err: unknown) {
        if (!isMounted || controller.signal.aborted) return;
        const message = err instanceof Error ? err.message : undefined;
        setDiscoveryError(message || t('collections.duplicate.loadDestinationsFailed'));
      } finally {
        if (isMounted) setIsLoadingTargets(false);
      }
    };

    void loadTargets();

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [
    isOpen,
    entityId,
    permission,
    cloudClient,
    productPolicy,
    isOfflineOnly,
    cloudConfig.apiUrl,
    cloudConfig.token,
    cloudConfig.refreshToken,
    cloudConfig.user?.id,
    cloudConfig.user?.role,
    workspaceMode,
    activeScope?.type,
    activeScope?.id,
    activeOfflineWorkspaceId,
    offlineWorkspaces,
    isSourceProject,
    reloadNonce,
    onResetState,
  ]);

  const isSameContainer = useMemo(() => {
    if (!selectedTargetScope) return false;
    if (workspaceMode === 'offline') {
      return (
        selectedTargetScope.type === 'offline_workspace' &&
        selectedTargetScope.id === activeOfflineWorkspaceId
      );
    }
    return (
      selectedTargetScope.type === activeScope?.type &&
      selectedTargetScope.id === activeScope?.id
    );
  }, [selectedTargetScope, workspaceMode, activeOfflineWorkspaceId, activeScope?.type, activeScope?.id]);

  return {
    isLoadingTargets,
    discoveryError,
    targetOptions,
    selectedTargetScope,
    setSelectedTargetScope,
    isSameContainer,
  };
}

/** Computes a warning notice when duplicating into a project whose member role clamps source `minRole`. */
export function computeMinRoleClampNotice(
  sourceMinRoleInput: string | undefined,
  workspaceMode: 'offline' | 'cloud',
  selectedTargetScope: ActiveScope | null,
  cloudConfig: CloudConfig,
): string | null {
  if (workspaceMode !== 'cloud' || selectedTargetScope?.type !== 'project') {
    return null;
  }
  const effectiveUserRole = (
    cloudConfig.user?.role ||
    getRoleFromJwt(cloudConfig.token) ||
    ''
  ).toLowerCase();
  if (effectiveUserRole === 'superadmin') return null;

  const sourceMinRole = (sourceMinRoleInput || 'reader').toLowerCase();
  const targetRole = (selectedTargetScope.role || 'reader').toLowerCase();
  if ((ROLE_RANK[targetRole] || 1) < (ROLE_RANK[sourceMinRole] || 1)) {
    return t('collections.duplicate.roleClampNotice', {
      name: selectedTargetScope.name,
      targetRole,
      sourceRole: sourceMinRole,
    });
  }
  return null;
}
