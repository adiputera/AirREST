import React, { useEffect, useRef, useState } from 'react';
import { ScrollText, RotateCcw, Loader2, AlertCircle, Search } from 'lucide-react';
import { useHubStore } from '../store/useHubStore';
import { apiListSecurityAuditLogs } from '../lib/api';
import { hasSystemCapability } from '../lib/permissions';
import { SecurityAuditLog } from '../types';
import { formatDateTimeOrFallback } from '@airrest/common/date';

const AUDIT_PAGE_SIZE = 50;

export const AuditLogsView: React.FC = () => {
  const apiUrl = useHubStore((state) => state.apiUrl);
  const token = useHubStore((state) => state.token);
  const refreshToken = useHubStore((state) => state.refreshToken);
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

  const isAuthenticated = Boolean(token);
  const canViewAuditLogs = hasSystemCapability(currentUser, 'audit:read');
  const loadSeqRef = useRef(0);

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
          actor_id: actorFilter.trim() || undefined,
          team_id: teamFilter.trim() || undefined,
          project_id: projectFilter.trim() || undefined,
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
      setErrorMsg(err?.message || 'Failed to load security audit logs');
    } finally {
      if (seq === loadSeqRef.current) {
        setIsLoading(false);
      }
    }
  };

  useEffect(() => {
    if (isAuthenticated && canViewAuditLogs) {
      loadAuditLogs(false);
    }
  }, [apiUrl, isAuthenticated, currentUser?.id, canViewAuditLogs, actionFilter, targetTypeFilter]);

  if (!canViewAuditLogs) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-zinc-400">
        Access Denied: Auditor or Superadmin privileges required.
      </div>
    );
  }

  const hasFilters = Boolean(actionFilter || targetTypeFilter || actorFilter || teamFilter || projectFilter);

  const handleResetFilters = () => {
    setActionFilter('');
    setTargetTypeFilter('');
    setActorFilter('');
    setTeamFilter('');
    setProjectFilter('');
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8 bg-zinc-950">
      <div className="max-w-5xl mx-auto space-y-6 animate-in fade-in duration-150">
        {/* Banner */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 sm:p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20 shrink-0">
              <ScrollText className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-zinc-100">Security Audit Logs</h1>
              <p className="text-xs text-zinc-400 mt-0.5">
                Append-only administrative timeline covering user lifecycle, team and project CRUD, membership grants, feature controls, retention cleanup, and resource boundary changes.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadAuditLogs(false)}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 transition disabled:opacity-50 shrink-0 self-start sm:self-auto"
          >
            {isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
            <span>Refresh</span>
          </button>
        </div>

        {/* Filters */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadAuditLogs(false);
          }}
          className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-3"
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <select
              aria-label="Filter by target type"
              value={targetTypeFilter}
              onChange={(e) => setTargetTypeFilter(e.target.value)}
              className="rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none"
            >
              <option value="">All target types</option>
              <option value="user">User</option>
              <option value="team">Team</option>
              <option value="team_member">Team Member</option>
              <option value="project">Project</option>
              <option value="project_member">Project Member</option>
              <option value="collection">Collection</option>
              <option value="environment">Environment</option>
              <option value="feature_policy">Feature Policy</option>
              <option value="retention">Retention Cleanup</option>
            </select>

            <select
              aria-label="Filter by action"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none"
            >
              <option value="">All actions</option>
              <option value="user.create">user.create</option>
              <option value="user.update">user.update</option>
              <option value="user.password_reset">user.password_reset</option>
              <option value="user.role_change">user.role_change</option>
              <option value="user.deactivate">user.deactivate</option>
              <option value="user.reactivate">user.reactivate</option>
              <option value="team.create">team.create</option>
              <option value="team.update">team.update</option>
              <option value="team.delete">team.delete</option>
              <option value="team.member_add">team.member_add</option>
              <option value="team.member_remove">team.member_remove</option>
              <option value="project.create">project.create</option>
              <option value="project.update">project.update</option>
              <option value="project.delete">project.delete</option>
              <option value="project.member_add">project.member_add</option>
              <option value="project.member_remove">project.member_remove</option>
              <option value="collection.min_role_change">collection.min_role_change</option>
              <option value="collection.move">collection.move</option>
              <option value="environment.min_role_change">environment.min_role_change</option>
              <option value="system.feature_policy_update">system.feature_policy_update</option>
              <option value="system.retention_cleanup">system.retention_cleanup</option>
            </select>

            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
              <input
                type="text"
                placeholder="Filter by actor UUID..."
                value={actorFilter}
                onChange={(e) => setActorFilter(e.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 pl-9 pr-3 py-2 text-xs text-zinc-200 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <input
              type="text"
              placeholder="Filter by team UUID..."
              value={teamFilter}
              onChange={(e) => setTeamFilter(e.target.value)}
              className="rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-xs text-zinc-200 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
            />

            <input
              type="text"
              placeholder="Filter by project UUID..."
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-xs text-zinc-200 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
            />

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={isLoading}
                className="flex-1 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400 transition disabled:opacity-50"
              >
                Apply UUID Filters
              </button>
              {hasFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 transition"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
        </form>

        {errorMsg && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            <span className="flex-1">{errorMsg}</span>
          </div>
        )}

        {/* Logs Table */}
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead className="border-b border-zinc-800 bg-zinc-950/80 text-zinc-400 uppercase text-[10px] font-semibold">
                <tr>
                  <th className="px-4 py-3">Time</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Target</th>
                  <th className="px-4 py-3">Scope</th>
                  <th className="px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60 text-zinc-200">
                {isLoading && auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-zinc-500">
                      <Loader2 className="mx-auto h-5 w-5 animate-spin mb-2" />
                      Loading security audit logs...
                    </td>
                  </tr>
                ) : auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-zinc-500">
                      No security audit events match the selected filters.
                    </td>
                  </tr>
                ) : (
                  auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-zinc-800/30 transition align-top">
                      <td className="px-4 py-3 whitespace-nowrap text-zinc-400 text-[11px]">
                        {formatDateTimeOrFallback(log.occurred_at)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-zinc-200 truncate max-w-[180px]" title={log.actor_email || undefined}>
                          {log.actor_email || 'system'}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <span className="inline-flex rounded px-1.5 py-0.2 text-[9px] font-bold uppercase tracking-wider bg-zinc-800 text-zinc-300 border border-zinc-700/60">
                            {log.actor_role || 'system'}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center rounded-md bg-amber-500/10 px-2 py-0.5 text-[11px] font-mono text-amber-300 border border-amber-500/20">
                          {log.action}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="text-zinc-200 font-medium">{log.target_type}</div>
                        {log.target_id && (
                          <div className="text-[10px] font-mono text-zinc-500" title={log.target_id}>
                            {log.target_id.slice(0, 8)}…
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[10px] font-mono text-zinc-400 whitespace-nowrap">
                        {log.scope_team_id && <div title={log.scope_team_id}>team:{log.scope_team_id.slice(0, 8)}</div>}
                        {log.scope_project_id && <div title={log.scope_project_id}>proj:{log.scope_project_id.slice(0, 8)}</div>}
                        {!log.scope_team_id && !log.scope_project_id && <span className="text-zinc-600">—</span>}
                      </td>
                      <td className="px-4 py-3 text-[11px] font-mono text-zinc-400 max-w-xs break-all">
                        {log.metadata && Object.keys(log.metadata).length > 0 ? JSON.stringify(log.metadata) : '{}'}
                      </td>
                    </tr>
                  ))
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
              {isLoading ? 'Loading...' : 'Load older logs'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
