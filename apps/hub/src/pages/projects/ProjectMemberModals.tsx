/**
 * Renderer for the Assign Team Members to Project modal.
 *
 * @author Yusuf F. Adiputera
 */

import React from 'react';
import { Loader2, UserCheck } from 'lucide-react';
import { t } from '@airrest/common/i18n';
import { sortMembersByRoleAndName } from '../../lib/permissions';
import { ProjectMember, ProjectRole, TeamMember } from '../../types';
import { renderHubModal } from '../../components/HubModal';
import { renderMemberMultiSelectPicker } from '../../components/MemberMultiSelectPicker';

/**
 * Props for rendering the Assign Team Members modal.
 */
export interface AssignProjectMemberModalProps {
  isOpen: boolean;
  onClose: () => void;
  isAssigningMember: boolean;
  assignMemberError: string | null;
  onDismissError: () => void;
  memberFilterQuery: string;
  onMemberFilterQueryChange: (value: string) => void;
  teamMembers: TeamMember[];
  projectMembers: ProjectMember[];
  currentUserId?: string;
  currentUserEmail?: string;
  isNonBypassUamProject: boolean;
  selectedUserIdsToAssign: string[];
  onToggleSelectTeamMember: (userId: string) => void;
  onSelectAllTeamMembers: (eligibleList: TeamMember[]) => void;
  onClearSelected: () => void;
  assignedRole: ProjectRole;
  onAssignedRoleChange: (role: ProjectRole) => void;
  onSubmit: (e: React.FormEvent) => void;
}

/**
 * Renders the multi-select modal for assigning team members to the active project.
 *
 * @param props Modal state and callbacks.
 * @return React node representing the modal overlay or null when closed.
 */
export function renderAssignProjectMemberModal({
  isOpen,
  onClose,
  isAssigningMember,
  assignMemberError,
  onDismissError,
  memberFilterQuery,
  onMemberFilterQueryChange,
  teamMembers,
  projectMembers,
  currentUserId,
  currentUserEmail,
  isNonBypassUamProject,
  selectedUserIdsToAssign,
  onToggleSelectTeamMember,
  onSelectAllTeamMembers,
  onClearSelected,
  assignedRole,
  onAssignedRoleChange,
  onSubmit,
}: AssignProjectMemberModalProps): React.ReactNode {
  const query = memberFilterQuery.trim().toLowerCase();
  const selfEmail = currentUserEmail?.toLowerCase();
  const filteredTeamMembers = sortMembersByRoleAndName(
    teamMembers.filter((tm) => {
      const tmEmail = (tm.user?.email || tm.email || '').toLowerCase();
      if (currentUserId && tm.user_id === currentUserId) return false;
      if (selfEmail && tmEmail === selfEmail) return false;
      if (!query) return true;
      const name = (tm.user?.name || tm.name || '').toLowerCase();
      return name.includes(query) || tmEmail.includes(query);
    }),
  );

  const eligibleList = filteredTeamMembers.filter((tm) => {
    const isSuper = tm.user?.role === 'superadmin' || tm.user_role === 'superadmin';
    const isUamRestricted =
      isNonBypassUamProject && (tm.user_id === currentUserId || tm.user?.role === 'access_manager');
    return !isSuper && !isUamRestricted && !projectMembers.some((pm) => pm.user_id === tm.user_id);
  });
  const allEligibleSelected =
    eligibleList.length > 0 &&
    eligibleList.every((tm) => selectedUserIdsToAssign.includes(tm.user_id));

  return renderHubModal({
    isOpen,
    onClose,
    maxWidthClass: 'max-w-lg',
    bodyClassName: 'p-4 sm:p-6 flex flex-col max-h-[90dvh]',
    disableBackdropClose: isAssigningMember,
    title: t('hub.projects.assignModalTitle'),
    icon: <UserCheck className="h-5 w-5 text-sky-400" />,
    error: assignMemberError,
    onDismissError,
    children: (
      <form onSubmit={onSubmit} className="space-y-4 flex flex-col flex-1 overflow-hidden">
        {renderMemberMultiSelectPicker({
          searchLabel: t('hub.projects.searchTeamMembersLabel'),
          searchPlaceholder: t('hub.projects.searchTeamMembersPlaceholder'),
          searchValue: memberFilterQuery,
          onSearchChange: onMemberFilterQueryChange,
          listItems: filteredTeamMembers.map((tm) => {
            const tmName = tm.user?.name || tm.name || t('hub.teams.fallbackMemberName');
            const tmEmail = tm.user?.email || tm.email || '';
            const isSuper = tm.user?.role === 'superadmin' || tm.user_role === 'superadmin';
            const isUamRestricted =
              isNonBypassUamProject && (tm.user_id === currentUserId || tm.user?.role === 'access_manager');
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
          onToggleSelectAll: () => onSelectAllTeamMembers(eligibleList),
          selectAllLabel: t('hub.projects.selectAllAvailable'),
          deselectAllLabel: t('hub.projects.deselectAll'),
          unavailableCountLabel: t('hub.projects.availabilityCount', {
            available: eligibleList.length,
            unavailable: filteredTeamMembers.length - eligibleList.length,
          }),
          emptyListMessage: t('hub.projects.noTeamMembersMatch', { query: memberFilterQuery }),
          onToggleItem: onToggleSelectTeamMember,
          selectedChips: selectedUserIdsToAssign.map((userId) => {
            const tm = teamMembers.find((m) => m.user_id === userId);
            return { id: userId, name: tm?.user?.name || tm?.name || t('hub.teams.fallbackMemberName') };
          }),
          onRemoveChip: onToggleSelectTeamMember,
          onClearSelected,
          emptySelectionMessage: t('hub.projects.emptyAssignSelection'),
        })}

        <div>
          <label className="block text-xs font-semibold text-zinc-300 mb-1">
            {t('hub.projects.projectRoleLabel')}
          </label>
          <select
            value={assignedRole}
            onChange={(e) => onAssignedRoleChange(e.target.value as ProjectRole)}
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
            onClick={onClose}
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
                    : 'hub.teams.memberPlural',
                ),
              })
            ) : (
              t('hub.projects.confirmAssignZero')
            )}
          </button>
        </div>
      </form>
    ),
  });
}
