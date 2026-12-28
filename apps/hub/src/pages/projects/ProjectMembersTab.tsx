/**
 * Assigned project members tab renderer with expandable audit details and RBAC controls.
 *
 * @author Yusuf F. Adiputera
 */

import React from 'react';
import {
  ChevronDown,
  ChevronRight,
  Loader2,
  Pencil,
  Shield,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { t } from '@airrest/common/i18n';
import { tRich } from '@airrest/common/i18n/rich';
import { sortMembersByRoleAndName } from '../../lib/permissions';
import { ProjectMember } from '../../types';
import { renderMemberAuditDetailRow } from '../../components/MemberAuditDetailRow';

/**
 * Props for rendering the assigned project members tab.
 */
export interface ProjectMembersTabProps {
  projectMembers: ProjectMember[];
  isLoadingMembers: boolean;
  canEditProject: boolean;
  isNonBypassUamProject: boolean;
  currentUserId?: string;
  expandedMemberIds: string[];
  onToggleExpandMember: (memberUserId: string) => void;
  onMemberRowClick: (memberUserId: string) => void;
  onOpenAssignMember: () => void;
  onOpenEditMember: (member: ProjectMember) => void;
  onRequestRemoveMember: (member: ProjectMember) => void;
}

/**
 * Renders the assigned project members table and action toolbar.
 *
 * @param props Tab state and callbacks.
 * @return React node representing the members tab content.
 */
export function renderProjectMembersTab({
  projectMembers,
  isLoadingMembers,
  canEditProject,
  isNonBypassUamProject,
  currentUserId,
  expandedMemberIds,
  onToggleExpandMember,
  onMemberRowClick,
  onOpenAssignMember,
  onOpenEditMember,
  onRequestRemoveMember,
}: ProjectMembersTabProps): React.ReactNode {
  return (
    <div className="space-y-4" data-creator="yusuf-adiputera">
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
                    : 'hub.teams.memberPlural',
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
            onClick={onOpenAssignMember}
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
                    (member.user_id === currentUserId || member.user?.role === 'access_manager');
                  const isExpanded = expandedMemberIds.includes(member.user_id);
                  return (
                    <React.Fragment key={member.user_id}>
                      <tr
                        onClick={() => onMemberRowClick(member.user_id)}
                        className={`cursor-pointer transition ${
                          isExpanded ? 'bg-zinc-800/35' : 'hover:bg-zinc-800/30'
                        }`}
                      >
                        <td className="px-4 py-3 font-medium flex items-center gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleExpandMember(member.user_id);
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
                                  onClick={() => onOpenEditMember(member)}
                                  className="rounded p-1 text-zinc-500 hover:bg-sky-500/10 hover:text-sky-400 transition disabled:opacity-40 disabled:cursor-not-allowed"
                                  title={
                                    isUamPeerBlocked
                                      ? t('hub.projects.editRoleTitleBlocked')
                                      : t('hub.teams.editRoleTitle')
                                  }
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                {member.user_id !== currentUserId && (
                                  <button
                                    type="button"
                                    disabled={isUamPeerBlocked}
                                    onClick={() => onRequestRemoveMember(member)}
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
  );
}
