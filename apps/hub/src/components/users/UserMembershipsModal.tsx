/**
 * Read-only modal displaying a user's active team and project memberships
 * grouped hierarchically by team, including server-computed hidden counts.
 *
 * @author Yusuf F. Adiputera
 */
import React from 'react';
import { ChevronDown, ChevronRight, Folder, FolderGit2, Loader2, Lock, RotateCcw, Users } from 'lucide-react';
import { t } from '@airrest/common/i18n';
import { User, UserMembershipsSummary } from '../../types';
import { renderHubModal } from '../HubModal';
import { AuditMetadataBanner } from '../AuditMetadataBanner';

export interface UserMembershipsModalProps {
  user: User | null;
  data: UserMembershipsSummary | null;
  isLoading: boolean;
  error: string | null;
  expandedKeys: string[];
  onToggleExpandKey: (key: string) => void;
  onClose: () => void;
  onRetry: () => void;
}

function getTeamRoleBadgeClass(role: 'admin' | 'member'): string {
  return role === 'admin'
    ? 'bg-sky-500/10 text-sky-400 border border-sky-500/20'
    : 'bg-zinc-800 text-zinc-300 border border-zinc-700/60';
}

function getProjectRoleBadgeClass(role: string): string {
  switch (role) {
    case 'admin':
      return 'bg-amber-500/10 text-amber-400 border border-amber-500/20';
    case 'maintainer':
      return 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/20';
    case 'contributor':
      return 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20';
    default:
      return 'bg-zinc-800 text-zinc-300 border border-zinc-700/60';
  }
}

function formatHiddenTeamsSummary(hiddenTeamsCount: number, hiddenTeamsProjectsCount: number): string {
  if (hiddenTeamsProjectsCount > 0) {
    const projectsText =
      hiddenTeamsProjectsCount === 1
        ? t('hub.users.membershipsProjectCountSingular')
        : t('hub.users.membershipsProjectCountPlural', { count: hiddenTeamsProjectsCount });
    return hiddenTeamsCount === 1
      ? t('hub.users.membershipsHiddenTeamsWithProjectsSingular', { projects: projectsText })
      : t('hub.users.membershipsHiddenTeamsWithProjectsPlural', {
          count: hiddenTeamsCount,
          projects: projectsText,
        });
  }
  return hiddenTeamsCount === 1
    ? t('hub.users.membershipsHiddenTeamsOnlySingular')
    : t('hub.users.membershipsHiddenTeamsOnlyPlural', { count: hiddenTeamsCount });
}

function hasAuditMeta(item: {
  created_at?: string | null;
  created_by_name?: string | null;
  created_by_email?: string | null;
  updated_at?: string | null;
  last_modified_by_name?: string | null;
  last_modified_by_email?: string | null;
}): boolean {
  return Boolean(
    item.created_at ||
      item.created_by_name ||
      item.created_by_email ||
      item.updated_at ||
      item.last_modified_by_name ||
      item.last_modified_by_email
  );
}

function handleToggleWithoutSelection(onToggle: () => void) {
  if (typeof window !== 'undefined' && typeof window.getSelection === 'function') {
    const selectedText = window.getSelection()?.toString() ?? '';
    if (selectedText.trim().length > 0) return;
  }
  onToggle();
}

/**
 * Renders the read-only Teams & Projects memberships inspection modal.
 */
export function renderUserMembershipsModal({
  user,
  data,
  isLoading,
  error,
  expandedKeys,
  onToggleExpandKey,
  onClose,
  onRetry,
}: UserMembershipsModalProps): React.ReactNode {
  if (!user) return null;

  const teams = data?.teams ?? [];
  const hiddenTeamsCount = data?.hidden_teams_count ?? 0;
  const hiddenTeamsProjectsCount = data?.hidden_teams_projects_count ?? 0;

  return renderHubModal({
    isOpen: true,
    onClose,
    title: t('hub.users.membershipsModalTitle'),
    icon: <FolderGit2 className="h-4 w-4 text-amber-400" />,
    maxWidthClass: 'max-w-2xl',
    error,
    children: (
      <div data-made-by="yusuf-adiputera" className="space-y-4">
        <p className="text-xs text-zinc-400 -mt-2">
          {t('hub.users.membershipsModalSubtitle', { name: user.name, email: user.email })}
        </p>

        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
            <span>{t('hub.users.membershipsLoading')}</span>
          </div>
        ) : error ? (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 transition"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{t('hub.users.membershipsRetry')}</span>
            </button>
          </div>
        ) : teams.length === 0 ? (
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 px-4 py-8 text-center text-xs text-zinc-400 space-y-2">
            {hiddenTeamsCount > 0 ? (
              <>
                <Lock className="h-4 w-4 text-amber-400 mx-auto" />
                <p>{t('hub.users.membershipsAllHidden')}</p>
              </>
            ) : (
              <p>{t('hub.users.membershipsEmpty')}</p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {teams.map((team) => {
              const teamKey = `team:${team.team_id}`;
              const isTeamExpanded = expandedKeys.includes(teamKey);
              return (
              <div
                key={team.team_id}
                className="rounded-xl border border-zinc-800 bg-zinc-900/40 overflow-hidden"
              >
                <div
                  onClick={() => handleToggleWithoutSelection(() => onToggleExpandKey(teamKey))}
                  className="flex items-center justify-between gap-3 border-b border-zinc-800/80 bg-zinc-950/60 px-4 py-2.5 cursor-pointer hover:bg-zinc-900/80 transition"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleExpandKey(teamKey);
                      }}
                      aria-expanded={isTeamExpanded}
                      aria-label={
                        isTeamExpanded
                          ? t('hub.members.collapseRowAria', { name: team.team_name })
                          : t('hub.members.expandRowAria', { name: team.team_name })
                      }
                      className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 transition shrink-0"
                    >
                      {isTeamExpanded ? (
                        <ChevronDown className="h-3.5 w-3.5 text-amber-400" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <Users className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                    <span className="text-xs font-semibold text-zinc-100 truncate">{team.team_name}</span>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${getTeamRoleBadgeClass(team.role)}`}
                  >
                    {team.role}
                  </span>
                </div>

                {isTeamExpanded && (
                  <div className="border-b border-zinc-800/70 bg-zinc-950/40 px-4 pb-3 pt-1">
                    {hasAuditMeta(team) ? (
                      <AuditMetadataBanner
                        createdAt={team.created_at}
                        createdByName={team.created_by_name}
                        createdByEmail={team.created_by_email}
                        createdByInactive={team.created_by_inactive}
                        updatedAt={team.updated_at}
                        lastModifiedByName={team.last_modified_by_name}
                        lastModifiedByEmail={team.last_modified_by_email}
                        lastModifiedByInactive={team.last_modified_by_inactive}
                        createdLabel={t('hub.members.addedLabel')}
                        updatedLabel={t('hub.members.lastModifiedLabel')}
                      />
                    ) : (
                      <p className="pt-2 text-[11px] text-zinc-500">{t('hub.members.noAuditMetadata')}</p>
                    )}
                  </div>
                )}

                <div className="p-3 space-y-2">
                  {team.projects.length === 0 ? (
                    <p className="text-[11px] text-zinc-500 px-1">{t('hub.users.membershipsNoProjects')}</p>
                  ) : (
                    <ul className="divide-y divide-zinc-800/60 rounded-lg border border-zinc-800/70 bg-zinc-950/40">
                      {team.projects.map((proj) => {
                        const projectKey = `project:${proj.project_id}`;
                        const isProjectExpanded = expandedKeys.includes(projectKey);
                        return (
                        <li key={proj.project_id} className="text-xs">
                          <div
                            onClick={() => handleToggleWithoutSelection(() => onToggleExpandKey(projectKey))}
                            className="flex items-center justify-between gap-3 px-3 py-2 cursor-pointer hover:bg-zinc-900/60 transition"
                          >
                            <div className="flex items-center gap-2 min-w-0 text-zinc-200">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleExpandKey(projectKey);
                                }}
                                aria-expanded={isProjectExpanded}
                                aria-label={
                                  isProjectExpanded
                                    ? t('hub.members.collapseRowAria', { name: proj.project_name })
                                    : t('hub.members.expandRowAria', { name: proj.project_name })
                                }
                                className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 transition shrink-0"
                              >
                                {isProjectExpanded ? (
                                  <ChevronDown className="h-3.5 w-3.5 text-sky-400" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <Folder className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                              <span className="truncate">{proj.project_name}</span>
                            </div>
                            <span
                              className={`inline-flex shrink-0 items-center rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${getProjectRoleBadgeClass(proj.role)}`}
                            >
                              {proj.role}
                            </span>
                          </div>

                          {isProjectExpanded && (
                            <div className="border-t border-zinc-800/60 bg-zinc-900/40 px-3 pb-3 pt-1">
                              {hasAuditMeta(proj) ? (
                                <AuditMetadataBanner
                                  createdAt={proj.created_at}
                                  createdByName={proj.created_by_name}
                                  createdByEmail={proj.created_by_email}
                                  createdByInactive={proj.created_by_inactive}
                                  updatedAt={proj.updated_at}
                                  lastModifiedByName={proj.last_modified_by_name}
                                  lastModifiedByEmail={proj.last_modified_by_email}
                                  lastModifiedByInactive={proj.last_modified_by_inactive}
                                  createdLabel={t('hub.members.addedLabel')}
                                  updatedLabel={t('hub.members.lastModifiedLabel')}
                                />
                              ) : (
                                <p className="pt-2 text-[11px] text-zinc-500">{t('hub.members.noAuditMetadata')}</p>
                              )}
                            </div>
                          )}
                        </li>
                        );
                      })}
                    </ul>
                  )}

                  {team.hidden_projects_count > 0 && (
                    <div className="flex items-center gap-1.5 px-1 pt-0.5 text-[11px] text-amber-300/90">
                      <Lock className="h-3 w-3 shrink-0" />
                      <span>
                        {team.hidden_projects_count === 1
                          ? t('hub.users.membershipsHiddenProjectsInTeamSingular')
                          : t('hub.users.membershipsHiddenProjectsInTeamPlural', {
                              count: team.hidden_projects_count,
                            })}
                      </span>
                    </div>
                  )}
                </div>
              </div>
              );
            })}
          </div>
        )}

        {!isLoading && !error && hiddenTeamsCount > 0 && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
            <Lock className="h-3.5 w-3.5 shrink-0 text-amber-400 mt-0.5" />
            <span>{formatHiddenTeamsSummary(hiddenTeamsCount, hiddenTeamsProjectsCount)}</span>
          </div>
        )}

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 transition"
          >
            {t('common.actions.close')}
          </button>
        </div>
      </div>
    ),
  });
}

/**
 * Functional component wrapper for {@link renderUserMembershipsModal}.
 */
export const UserMembershipsModal: React.FC<UserMembershipsModalProps> = (props) => (
  <>{renderUserMembershipsModal(props)}</>
);
