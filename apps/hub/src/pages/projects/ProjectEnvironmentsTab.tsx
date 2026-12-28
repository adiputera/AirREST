/**
 * Project environments tab renderer with secret reveal toggles and permission actions.
 *
 * @author Yusuf F. Adiputera
 */

import React from 'react';
import {
  Eye,
  EyeOff,
  Layers,
  Loader2,
  Search,
  Shield,
  Trash2,
} from 'lucide-react';
import { t } from '@airrest/common/i18n';
import { tRich } from '@airrest/common/i18n/rich';
import { Environment, ProjectRole } from '../../types';
import { AuditMetadataBanner } from '../../components/AuditMetadataBanner';
import { normalizeEnvironmentVariables } from '../../lib/environmentVariables';
import { getMinRoleBadge } from './projectViewHelpers';

/**
 * Props for rendering the project environments tab.
 */
export interface ProjectEnvironmentsTabProps {
  filteredEnvironments: Environment[];
  searchEnvironment: string;
  onSearchEnvironmentChange: (value: string) => void;
  revealedEnvVars: Record<string, boolean>;
  onToggleRevealVar: (revealKey: string) => void;
  isLoadingEnvironments: boolean;
  workspaceAccessRestricted: boolean;
  isGlobalProjectAdmin: boolean;
  canManagePermissions: boolean;
  onOpenPermModal: (type: 'collection' | 'environment', id: string, name: string, currentRole?: ProjectRole, version?: number) => void;
  onRequestDeleteEnvironment: (env: Environment) => void;
}

/**
 * Renders the project environments tab with variable inspection tables.
 *
 * @param props Tab state and callbacks.
 * @return React node representing the environments tab content.
 */
export function renderProjectEnvironmentsTab({
  filteredEnvironments,
  searchEnvironment,
  onSearchEnvironmentChange,
  revealedEnvVars,
  onToggleRevealVar,
  isLoadingEnvironments,
  workspaceAccessRestricted,
  isGlobalProjectAdmin,
  canManagePermissions,
  onOpenPermModal,
  onRequestDeleteEnvironment,
}: ProjectEnvironmentsTabProps): React.ReactNode {
  return (
    <div className="space-y-4" data-author="y-u-s-u-f">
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
            onChange={(e) => onSearchEnvironmentChange(e.target.value)}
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
                                  : 'hub.projects.variablePlural',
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
                              onOpenPermModal('environment', env.id, env.name, minRole, env.version)
                            }
                            className="flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800/80 px-2.5 py-1 text-xs font-semibold text-zinc-300 hover:text-white hover:bg-zinc-700 transition"
                            title={t('hub.projects.changeEnvPermTitle')}
                          >
                            <Shield className="h-3 w-3 text-sky-400" />
                            <span>{t('hub.projects.permissionButton')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onRequestDeleteEnvironment(env)}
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
                                      onClick={() => onToggleRevealVar(varRevealKey)}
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
  );
}
