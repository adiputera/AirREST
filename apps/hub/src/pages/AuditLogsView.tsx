import React, { useEffect, useRef, useState } from 'react';
import { ScrollText, RotateCcw, Loader2, AlertCircle } from 'lucide-react';
import { useHubStore } from '../store/useHubStore';
import { apiGetSecurityAuditLogFilters, apiListSecurityAuditLogs } from '../lib/api';
import { hasSystemCapability } from '../lib/permissions';
import { formatAuditMetadataEntries, resolveAuditActor } from '../lib/audit';
import { AuditLogFilterOptions, SecurityAuditLog } from '../types';
import { formatDateTimeOrFallback } from '@airrest/common/date';
import { t } from '@airrest/common/i18n';

const AUDIT_PAGE_SIZE = 50;
const EMPTY_FILTER_OPTIONS: AuditLogFilterOptions = {
  target_types: [],
  actions: [],
  actors: [],
  teams: [],
  projects: [],
};

type TargetTypeLabelKey =
  | 'hub.auditLogs.target.user'
  | 'hub.auditLogs.target.team'
  | 'hub.auditLogs.target.teamMember'
  | 'hub.auditLogs.target.project'
  | 'hub.auditLogs.target.projectMember'
  | 'hub.auditLogs.target.collection'
  | 'hub.auditLogs.target.environment'
  | 'hub.auditLogs.target.featurePolicy'
  | 'hub.auditLogs.target.retention';

const TARGET_TYPE_LABEL_KEYS: Record<string, TargetTypeLabelKey> = {
  user: 'hub.auditLogs.target.user',
  team: 'hub.auditLogs.target.team',
  team_member: 'hub.auditLogs.target.teamMember',
  project: 'hub.auditLogs.target.project',
  project_member: 'hub.auditLogs.target.projectMember',
  collection: 'hub.auditLogs.target.collection',
  environment: 'hub.auditLogs.target.environment',
  feature_policy: 'hub.auditLogs.target.featurePolicy',
  retention: 'hub.auditLogs.target.retention',
};

function formatTargetTypeLabel(targetType: string): string {
  const key = TARGET_TYPE_LABEL_KEYS[targetType];
  return key ? t(key) : targetType.replace(/_/g, ' ');
}

export const AuditLogsView: React.FC = () => {
  const apiUrl = useHubStore((state) => state.apiUrl);
  const token = useHubStore((state) => state.token);
  const currentUser = useHubStore((state) => state.user);

  const [auditLogs, setAuditLogs] = useState<SecurityAuditLog[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [targetTypeFilter, setTargetTypeFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [actorFilter, setActorFilter] = useState('');
  const [teamFilter, setTeamFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [filterOptions, setFilterOptions] = useState<AuditLogFilterOptions>(EMPTY_FILTER_OPTIONS);

  const isAuthenticated = Boolean(token);
  const canViewAuditLogs = hasSystemCapability(currentUser, 'audit:read');
  const loadSeqRef = useRef(0);
  const filterSeqRef = useRef(0);

  const loadFilterOptions = async () => {
    const seq = ++filterSeqRef.current;
    const live = useHubStore.getState();
    if (!live.token || !hasSystemCapability(live.user, 'audit:read')) return;
    if (typeof apiGetSecurityAuditLogFilters !== 'function') return;
    try {
      const options = await apiGetSecurityAuditLogFilters(apiUrl, live.token, live.refreshToken || undefined);
      if (seq !== filterSeqRef.current) return;
      setFilterOptions({
        target_types: Array.isArray(options?.target_types) ? options.target_types : [],
        actions: Array.isArray(options?.actions) ? options.actions : [],
        actors: Array.isArray(options?.actors) ? options.actors : [],
        teams: Array.isArray(options?.teams) ? options.teams : [],
        projects: Array.isArray(options?.projects) ? options.projects : [],
      });
    } catch {
      // Keep existing filter options if auxiliary filter list fails to load.
    }
  };

  const loadAuditLogs = async (append = false) => {
    const seq = ++loadSeqRef.current;
    const live = useHubStore.getState();
    if (!live.token || !hasSystemCapability(live.user, 'audit:read')) return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const before = append && auditLogs.length > 0 ? auditLogs[auditLogs.length - 1].occurred_at : undefined;
      const data = await apiListSecurityAuditLogs(
        apiUrl,
        live.token,
        {
          action: actionFilter || undefined,
          target_type: targetTypeFilter || undefined,
          actor_id: actorFilter || undefined,
          team_id: teamFilter || undefined,
          project_id: projectFilter || undefined,
          before,
          limit: AUDIT_PAGE_SIZE,
        },
        live.refreshToken || undefined
      );
      if (seq !== loadSeqRef.current) return;
      setAuditLogs((prev) => (append ? [...prev, ...data] : data));
      setHasMore(data.length >= AUDIT_PAGE_SIZE);
    } catch (err: any) {
      if (seq !== loadSeqRef.current) return;
      setErrorMsg(err?.message || t('hub.auditLogs.loadFailed'));
    } finally {
      if (seq === loadSeqRef.current) {
        setIsLoading(false);
      }
    }
  };

  useEffect(() => {
    if (isAuthenticated && canViewAuditLogs) {
      void loadFilterOptions();
    }
  }, [apiUrl, isAuthenticated, currentUser?.id, canViewAuditLogs]);

  useEffect(() => {
    if (isAuthenticated && canViewAuditLogs) {
      void loadAuditLogs(false);
    }
  }, [apiUrl, isAuthenticated, currentUser?.id, canViewAuditLogs, actionFilter, targetTypeFilter, actorFilter, teamFilter, projectFilter]);

  if (!canViewAuditLogs) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-zinc-400">
        {t('hub.auditLogs.accessDenied')}
      </div>
    );
  }

  const hasFilters = Boolean(actionFilter || targetTypeFilter || actorFilter || teamFilter || projectFilter);
  const teamNameById = new Map(filterOptions.teams.map((team) => [team.id, team.name]));
  const visibleProjectOptions = teamFilter
    ? filterOptions.projects.filter((p) => p.team_id === teamFilter)
    : filterOptions.projects;

  const handleTeamFilterChange = (nextTeamId: string) => {
    setTeamFilter(nextTeamId);
    if (nextTeamId && projectFilter) {
      const selectedProject = filterOptions.projects.find((p) => p.id === projectFilter);
      if (selectedProject && selectedProject.team_id !== nextTeamId) {
        setProjectFilter('');
      }
    }
  };

  const handleResetFilters = () => {
    setActionFilter('');
    setTargetTypeFilter('');
    setActorFilter('');
    setTeamFilter('');
    setProjectFilter('');
  };

  const handleRefresh = () => {
    void loadFilterOptions();
    void loadAuditLogs(false);
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8 bg-zinc-950">
      <div className="max-w-6xl mx-auto space-y-6 animate-in fade-in duration-150">
        {/* Banner */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 sm:p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20 shrink-0">
              <ScrollText className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-zinc-100">{t('hub.auditLogs.title')}</h1>
              <p className="text-xs text-zinc-400 mt-0.5">
                {t('hub.auditLogs.subtitle')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleRefresh}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 transition disabled:opacity-50 shrink-0 self-start sm:self-auto"
          >
            {isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
            <span>{t('hub.common.refresh')}</span>
          </button>
        </div>

        {/* Filters */}
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <select
              aria-label={t('hub.auditLogs.filterTargetAria')}
              value={targetTypeFilter}
              onChange={(e) => setTargetTypeFilter(e.target.value)}
              className="rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none"
            >
              <option value="">{t('hub.auditLogs.allTargets')}</option>
              {filterOptions.target_types.map((targetType) => (
                <option key={targetType} value={targetType}>
                  {formatTargetTypeLabel(targetType)}
                </option>
              ))}
            </select>

            <select
              aria-label={t('hub.auditLogs.filterActionAria')}
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none"
            >
              <option value="">{t('hub.auditLogs.allActions')}</option>
              {filterOptions.actions.map((action) => (
                <option key={action} value={action}>
                  {action}
                </option>
              ))}
            </select>

            <select
              aria-label={t('hub.auditLogs.filterActorAria')}
              value={actorFilter}
              onChange={(e) => setActorFilter(e.target.value)}
              className="rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none"
            >
              <option value="">{t('hub.auditLogs.allActors')}</option>
              {filterOptions.actors.map((actor) => {
                const label = actor.name ? `${actor.name} (${actor.email})` : actor.email;
                return (
                  <option key={actor.id} value={actor.id}>
                    {actor.inactive ? `${label}${t('hub.auditLogs.inactiveSuffix')}` : label}
                  </option>
                );
              })}
            </select>

            <select
              aria-label={t('hub.auditLogs.filterTeamAria')}
              value={teamFilter}
              onChange={(e) => handleTeamFilterChange(e.target.value)}
              className="rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none"
            >
              <option value="">{t('hub.auditLogs.allTeams')}</option>
              {filterOptions.teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.deleted ? `${team.name}${t('hub.auditLogs.deletedSuffix')}` : team.name}
                </option>
              ))}
            </select>

            <select
              aria-label={t('hub.auditLogs.filterProjectAria')}
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none"
            >
              <option value="">{t('hub.auditLogs.allProjects')}</option>
              {visibleProjectOptions.map((project) => {
                const parentTeamName =
                  !teamFilter && project.team_id ? teamNameById.get(project.team_id) : undefined;
                const baseLabel = parentTeamName ? `${project.name} · ${parentTeamName}` : project.name;
                return (
                  <option key={project.id} value={project.id}>
                    {project.deleted ? `${baseLabel}${t('hub.auditLogs.deletedSuffix')}` : baseLabel}
                  </option>
                );
              })}
            </select>

            <div className="flex items-center gap-2">
              {hasFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 transition"
                >
                  {t('hub.auditLogs.resetFilters')}
                </button>
              )}
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            <span className="flex-1">{errorMsg}</span>
          </div>
        )}

        {/* Logs Table */}
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="border-b border-zinc-800 bg-zinc-950/80 text-zinc-400 uppercase text-[10px] font-semibold">
                <tr>
                  <th className="px-4 py-3">{t('hub.auditLogs.colTime')}</th>
                  <th className="px-4 py-3">{t('hub.auditLogs.colActor')}</th>
                  <th className="px-4 py-3">{t('hub.auditLogs.colAction')}</th>
                  <th className="px-4 py-3">{t('hub.auditLogs.colTarget')}</th>
                  <th className="px-4 py-3">{t('hub.auditLogs.colScope')}</th>
                  <th className="px-4 py-3">{t('hub.auditLogs.colDetails')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60 text-zinc-200">
                {isLoading && auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-zinc-500">
                      <Loader2 className="mx-auto h-5 w-5 animate-spin mb-2" />
                      {t('hub.auditLogs.loading')}
                    </td>
                  </tr>
                ) : auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-zinc-500">
                      {t('hub.auditLogs.empty')}
                    </td>
                  </tr>
                ) : (
                  auditLogs.map((log) => {
                    const actorDisplay = resolveAuditActor({
                      name: log.actor?.name,
                      email: log.actor?.email,
                      inactive: log.actor?.inactive,
                    });
                    const isUserTarget =
                      log.target?.type === 'user' ||
                      log.target?.type === 'team_member' ||
                      log.target?.type === 'project_member';
                    const targetPrimary = isUserTarget
                      ? log.target?.name || log.target?.email || (log.target?.id ? `${log.target.id.slice(0, 8)}…` : '')
                      : log.target?.name || (log.target?.id ? `${log.target.id.slice(0, 8)}…` : '');
                    const targetSecondary =
                      isUserTarget && log.target?.name && log.target?.email ? log.target.email : '';
                    const targetStatusLabel = isUserTarget
                      ? t('hub.auditBanner.inactiveBadge')
                      : t('hub.auditLogs.deletedBadge');
                    const detailEntries = formatAuditMetadataEntries(log.metadata);

                    return (
                      <tr key={log.id} className="hover:bg-zinc-800/30 transition align-top">
                        <td className="px-4 py-3 whitespace-nowrap text-zinc-400 text-[11px]">
                          {formatDateTimeOrFallback(log.occurred_at)}
                        </td>
                        <td className="px-4 py-3" title={log.actor?.id || log.actor?.email || undefined}>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-zinc-200 truncate max-w-[190px]">
                              {actorDisplay?.name || t('hub.auditLogs.systemActor')}
                            </span>
                            {actorDisplay?.inactive && (
                              <span className="inline-flex items-center rounded border border-amber-500/25 bg-amber-500/10 px-1.5 py-0 text-[9px] font-medium text-amber-300">
                                {t('hub.auditBanner.inactiveBadge')}
                              </span>
                            )}
                          </div>
                          {actorDisplay?.email && (
                            <div className="text-[11px] text-zinc-400 truncate max-w-[210px]">
                              {actorDisplay.email}
                            </div>
                          )}
                          <div className="mt-1 flex items-center gap-1.5">
                            <span className="inline-flex rounded px-1.5 py-0.2 text-[9px] font-bold uppercase tracking-wider bg-zinc-800 text-zinc-300 border border-zinc-700/60">
                              {log.actor?.role || t('hub.auditLogs.systemActor')}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="inline-flex items-center rounded-md bg-amber-500/10 px-2 py-0.5 text-[11px] font-mono text-amber-300 border border-amber-500/20">
                            {log.action}
                          </span>
                        </td>
                        <td className="px-4 py-3" title={log.target?.id || undefined}>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex rounded px-1.5 py-0.5 text-[10px] font-semibold bg-zinc-800/90 text-zinc-300 border border-zinc-700/60">
                              {log.target?.type || t('hub.auditLogs.unknownTarget')}
                            </span>
                            {log.target?.deleted && (
                              <span className="inline-flex items-center rounded border border-amber-500/25 bg-amber-500/10 px-1.5 py-0 text-[9px] font-medium text-amber-300">
                                {targetStatusLabel}
                              </span>
                            )}
                          </div>
                          {targetPrimary && (
                            <div className="mt-1 font-medium text-zinc-200 truncate max-w-[220px]">
                              {targetPrimary}
                            </div>
                          )}
                          {targetSecondary && (
                            <div className="text-[11px] text-zinc-400 truncate max-w-[220px]">
                              {targetSecondary}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-[11px] text-zinc-300 whitespace-nowrap">
                          {log.scope?.team && (
                            <div className="flex items-center gap-1.5" title={log.scope.team.id}>
                              <span className="text-[10px] uppercase tracking-wider text-zinc-500">
                                {t('hub.auditLogs.scopeTeam')}
                              </span>
                              <span className="font-medium text-zinc-200 truncate max-w-[160px]">
                                {log.scope.team.name || `${log.scope.team.id.slice(0, 8)}…`}
                              </span>
                              {log.scope.team.deleted && (
                                <span className="inline-flex items-center rounded border border-amber-500/25 bg-amber-500/10 px-1 py-0 text-[9px] font-medium text-amber-300">
                                  {t('hub.auditLogs.deletedBadge')}
                                </span>
                              )}
                            </div>
                          )}
                          {log.scope?.project && (
                            <div className="mt-0.5 flex items-center gap-1.5" title={log.scope.project.id}>
                              <span className="text-[10px] uppercase tracking-wider text-zinc-500">
                                {t('hub.auditLogs.scopeProject')}
                              </span>
                              <span className="font-medium text-zinc-200 truncate max-w-[160px]">
                                {log.scope.project.name || `${log.scope.project.id.slice(0, 8)}…`}
                              </span>
                              {log.scope.project.deleted && (
                                <span className="inline-flex items-center rounded border border-amber-500/25 bg-amber-500/10 px-1 py-0 text-[9px] font-medium text-amber-300">
                                  {t('hub.auditLogs.deletedBadge')}
                                </span>
                              )}
                            </div>
                          )}
                          {!log.scope?.team && !log.scope?.project && <span className="text-zinc-600">—</span>}
                        </td>
                        <td className="px-4 py-3 max-w-xs">
                          {detailEntries.length === 0 ? (
                            <span className="text-zinc-600">—</span>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {detailEntries.map((entry) => (
                                <span
                                  key={entry.key}
                                  className="inline-flex items-baseline gap-1 rounded-md border border-zinc-800 bg-zinc-950/70 px-2 py-0.5 text-[11px] max-w-full"
                                >
                                  <span className="text-zinc-500 shrink-0">{entry.label}:</span>
                                  <span
                                    className={`text-zinc-300 break-all ${entry.isComplex ? 'font-mono text-[10px]' : ''}`}
                                  >
                                    {entry.value}
                                  </span>
                                </span>
                              ))}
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
        </div>

        {hasMore && (
          <div className="flex justify-center">
            <button
              type="button"
              disabled={isLoading}
              onClick={() => void loadAuditLogs(true)}
              className="rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 hover:text-white transition disabled:opacity-50"
            >
              {isLoading ? t('hub.auditLogs.loadingMore') : t('hub.auditLogs.loadOlder')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
