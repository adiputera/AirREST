/**
 * Compact 2-tab modal displaying security audit logs for a specific user
 * either as the acting user (actor_id) or as the affected target (target_id).
 *
 * @author Yusuf F. Adiputera
 */
import React from 'react';
import { Loader2, RotateCcw, ScrollText } from 'lucide-react';
import { formatDateTimeOrFallback } from '@airrest/common/date';
import { t } from '@airrest/common/i18n';
import { SecurityAuditLog, User } from '../../types';
import { formatAuditMetadataEntries, resolveAuditActor } from '../../lib/audit';
import { renderHubModal } from '../HubModal';

export type UserAuditModalTab = 'actor' | 'target';

export interface UserAuditLogsModalProps {
  user: User | null;
  activeTab: UserAuditModalTab;
  logs: SecurityAuditLog[];
  isLoading: boolean;
  hasMore: boolean;
  error: string | null;
  onTabChange: (tab: UserAuditModalTab) => void;
  onRefresh: () => void;
  onLoadMore: () => void;
  onClose: () => void;
}

/**
 * Renders the 2-tab User Audit Logs inspection modal with cursor Load more pagination.
 */
export function renderUserAuditLogsModal({
  user,
  activeTab,
  logs,
  isLoading,
  hasMore,
  error,
  onTabChange,
  onRefresh,
  onLoadMore,
  onClose,
}: UserAuditLogsModalProps): React.ReactNode {
  if (!user) return null;

  return renderHubModal({
    isOpen: true,
    onClose,
    title: t('hub.users.auditModalTitle'),
    icon: <ScrollText className="h-4 w-4 text-sky-400" />,
    maxWidthClass: 'max-w-3xl',
    error,
    children: (
      <div data-author="yusuf-adiputera" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 -mt-2">
          <p className="text-xs text-zinc-400">
            {t('hub.users.auditModalSubtitle', { name: user.name, email: user.email })}
          </p>
          <button
            type="button"
            disabled={isLoading}
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] font-semibold text-zinc-300 hover:bg-zinc-800 hover:text-white transition disabled:opacity-50"
          >
            <RotateCcw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{t('hub.users.auditRefresh')}</span>
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex items-center gap-5 border-b border-zinc-800 text-xs font-semibold">
          <button
            type="button"
            onClick={() => onTabChange('actor')}
            className={`border-b-2 pb-2 transition ${
              activeTab === 'actor'
                ? 'border-sky-400 text-zinc-100'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {t('hub.users.auditTabAsActor')}
          </button>
          <button
            type="button"
            onClick={() => onTabChange('target')}
            className={`border-b-2 pb-2 transition ${
              activeTab === 'target'
                ? 'border-sky-400 text-zinc-100'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {t('hub.users.auditTabAsTarget')}
          </button>
        </div>

        {isLoading && logs.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
            <span>{t('hub.users.auditLoading')}</span>
          </div>
        ) : logs.length === 0 ? (
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 px-4 py-8 text-center text-xs text-zinc-400">
            {activeTab === 'actor' ? t('hub.users.auditEmptyActor') : t('hub.users.auditEmptyTarget')}
          </div>
        ) : (
          <div className="space-y-2.5">
            {logs.map((entry) => {
              const actorDisplay = resolveAuditActor({
                name: entry.actor?.name,
                email: entry.actor?.email,
                inactive: entry.actor?.inactive,
              });
              const metadataEntries = formatAuditMetadataEntries(entry.metadata);
              const scopeParts: string[] = [];
              if (entry.scope?.team?.name || entry.scope?.team?.id) {
                scopeParts.push(entry.scope.team.name || entry.scope.team.id);
              }
              if (entry.scope?.project?.name || entry.scope?.project?.id) {
                scopeParts.push(entry.scope.project.name || entry.scope.project.id);
              }

              return (
                <div
                  key={entry.id}
                  className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center rounded border border-sky-500/25 bg-sky-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sky-300">
                        {entry.action}
                      </span>
                      <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
                        {entry.target?.type?.replace(/_/g, ' ') || '—'}
                      </span>
                    </div>
                    <span className="text-[11px] text-zinc-400 tabular-nums">
                      {formatDateTimeOrFallback(entry.occurred_at)}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-zinc-400">
                    <div className="min-w-0 truncate">
                      <span className="text-zinc-500 mr-1">{t('hub.users.auditActorLabel')}</span>
                      <span className="text-zinc-200">
                        {actorDisplay ? `${actorDisplay.name}${actorDisplay.email ? ` [${actorDisplay.email}]` : ''}` : '—'}
                      </span>
                      {actorDisplay?.inactive && (
                        <span className="ml-1.5 inline-flex items-center rounded border border-amber-500/25 bg-amber-500/10 px-1 py-0 text-[9px] font-medium text-amber-300">
                          {t('hub.auditBanner.inactiveBadge')}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 truncate">
                      <span className="text-zinc-500 mr-1">{t('hub.users.auditTargetLabel')}</span>
                      <span className="text-zinc-200">
                        {entry.target?.name || entry.target?.email || entry.target?.id || '—'}
                      </span>
                      {entry.target?.deleted && (
                        <span className="ml-1.5 inline-flex items-center rounded border border-rose-500/25 bg-rose-500/10 px-1 py-0 text-[9px] font-medium text-rose-300">
                          {t('hub.auditBanner.inactiveBadge')}
                        </span>
                      )}
                    </div>
                  </div>

                  {scopeParts.length > 0 && (
                    <div className="text-[11px] text-zinc-400">
                      <span className="text-zinc-500 mr-1">{t('hub.users.auditScopeLabel')}</span>
                      <span className="text-zinc-300">{scopeParts.join(' / ')}</span>
                    </div>
                  )}

                  {metadataEntries.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {metadataEntries.map((meta) => (
                        <span
                          key={meta.key}
                          className="inline-flex max-w-full items-center gap-1 rounded border border-zinc-800 bg-zinc-950/70 px-2 py-0.5 text-[10px] text-zinc-300"
                        >
                          <span className="text-zinc-500">{meta.label}:</span>
                          <span className="break-all">{meta.value}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {hasMore && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={onLoadMore}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 transition disabled:opacity-50"
                >
                  {isLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />}
                  <span>{isLoading ? t('hub.users.auditLoadingMore') : t('hub.users.auditLoadMore')}</span>
                </button>
              </div>
            )}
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
 * Functional component wrapper for {@link renderUserAuditLogsModal}.
 */
export const UserAuditLogsModal: React.FC<UserAuditLogsModalProps> = (props) => (
  <>{renderUserAuditLogsModal(props)}</>
);
