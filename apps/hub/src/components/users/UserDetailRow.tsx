/**
 * Expandable detail row component displaying audit metadata, timestamps,
 * identifier copy controls, and contextual inspection actions for a Hub user.
 *
 * @author Yusuf F. Adiputera
 */
import React from 'react';
import { Check, Clock, Copy, FolderGit2, LogIn, RefreshCw, ScrollText, UserX } from 'lucide-react';
import { formatDateTimeOrFallback } from '@airrest/common/date';
import { t } from '@airrest/common/i18n';
import { User } from '../../types';
import { AuditMetadataBanner } from '../AuditMetadataBanner';
import { resolveAuditActor } from '../../lib/audit';

export interface UserDetailRowProps {
  user: User;
  colSpan?: number;
  copiedUserId: string | null;
  canViewAuditLogs: boolean;
  onCopyUserId: (userId: string) => void;
  onOpenMemberships: (user: User) => void;
  onOpenAuditLogs: (user: User) => void;
}

/**
 * Renders the expandable accordion detail row for a user directory entry.
 */
export function renderUserDetailRow({
  user,
  colSpan = 6,
  copiedUserId,
  canViewAuditLogs,
  onCopyUserId,
  onOpenMemberships,
  onOpenAuditLogs,
}: UserDetailRowProps): React.ReactNode {
  const isInactive = Boolean(user.deleted_at);
  const isCopied = copiedUserId === user.id;
  const deactivatedActor = resolveAuditActor({
    name: user.deleted_by_name,
    email: user.deleted_by_email,
    inactive: user.deleted_by_inactive,
  });

  const hasAuditBanner = Boolean(
    user.created_at ||
      user.created_by_name ||
      user.created_by_email ||
      user.updated_at ||
      user.last_modified_by_name ||
      user.last_modified_by_email
  );

  return (
    <tr key={`${user.id}-detail`} className="bg-zinc-950/70">
      <td colSpan={colSpan} className="px-4 py-4">
        <div
          data-creator="yusuf-adiputera"
          className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-4 space-y-4"
        >
          {/* User Identity & Activity Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3 space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                {t('hub.users.detailUserId')}
              </div>
              <div className="flex items-center justify-between gap-2">
                <code className="text-[11px] font-mono text-zinc-200 break-all">{user.id}</code>
                <button
                  type="button"
                  onClick={() => onCopyUserId(user.id)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-[10px] font-semibold text-zinc-300 hover:bg-zinc-800 hover:text-white transition"
                  title={isCopied ? t('hub.users.copiedUserId') : t('hub.users.copyUserId')}
                >
                  {isCopied ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-400" />
                      <span className="text-emerald-300">{t('hub.users.copiedUserId')}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3 text-zinc-400" />
                      <span>{t('hub.users.copyUserId')}</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                <LogIn className="h-3 w-3 text-zinc-500" />
                <span>{t('hub.users.detailLastLogin')}</span>
              </div>
              <div className="text-xs font-medium text-zinc-200 tabular-nums">
                {user.last_login_at ? formatDateTimeOrFallback(user.last_login_at) : t('hub.users.detailNever')}
              </div>
            </div>

            <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                <RefreshCw className="h-3 w-3 text-zinc-500" />
                <span>{t('hub.users.detailLastRefresh')}</span>
              </div>
              <div className="text-xs font-medium text-zinc-200 tabular-nums">
                {user.last_token_refresh_at
                  ? formatDateTimeOrFallback(user.last_token_refresh_at)
                  : t('hub.users.detailNever')}
              </div>
            </div>
          </div>

          {/* Audit Metadata (Created / Last Modified) */}
          {hasAuditBanner && (
            <AuditMetadataBanner
              createdAt={user.created_at}
              createdByName={user.created_by_name}
              createdByEmail={user.created_by_email}
              createdByInactive={user.created_by_inactive}
              updatedAt={user.updated_at}
              lastModifiedByName={user.last_modified_by_name}
              lastModifiedByEmail={user.last_modified_by_email}
              lastModifiedByInactive={user.last_modified_by_inactive}
            />
          )}

          {/* Deactivation Metadata (Inactive Users) */}
          {isInactive && (
            <div className="rounded-lg border border-rose-500/25 bg-rose-500/5 p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-rose-400">
                <UserX className="h-3 w-3" />
                <span>{t('hub.users.detailDeactivated')}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-200">
                <span className="inline-flex items-center gap-1 font-medium tabular-nums">
                  <Clock className="h-3 w-3 text-rose-300" />
                  <span>{formatDateTimeOrFallback(user.deleted_at || undefined)}</span>
                </span>
                {(deactivatedActor || user.deleted_by) && (
                  <span className="text-[11px] text-zinc-400">
                    {deactivatedActor ? (
                      <>
                        {t('hub.auditBanner.byActor', { name: deactivatedActor.name })}
                        {deactivatedActor.email ? ` [${deactivatedActor.email}]` : ''}
                        {deactivatedActor.inactive && (
                          <span className="ml-1.5 inline-flex items-center rounded border border-amber-500/25 bg-amber-500/10 px-1.5 py-0 text-[10px] font-medium text-amber-300">
                            {t('hub.auditBanner.inactiveBadge')}
                          </span>
                        )}
                      </>
                    ) : (
                      t('hub.auditBanner.byActor', { name: user.deleted_by || '' })
                    )}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Contextual Inspection Actions */}
          <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800/80 pt-3">
            <button
              type="button"
              disabled={isInactive}
              onClick={() => onOpenMemberships(user)}
              title={isInactive ? t('hub.users.viewMembershipsInactiveTitle') : undefined}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 hover:border-amber-500/40 hover:text-white transition disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-zinc-900 disabled:hover:border-zinc-700"
            >
              <FolderGit2 className="h-3.5 w-3.5 text-amber-400" />
              <span>{t('hub.users.viewMembershipsButton')}</span>
            </button>

            {canViewAuditLogs && (
              <button
                type="button"
                onClick={() => onOpenAuditLogs(user)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 hover:border-sky-500/40 hover:text-white transition"
              >
                <ScrollText className="h-3.5 w-3.5 text-sky-400" />
                <span>{t('hub.users.viewAuditLogsButton')}</span>
              </button>
            )}
          </div>
        </div>
      </td>
    </tr>
  );
}

/**
 * Functional component wrapper for {@link renderUserDetailRow}.
 */
export const UserDetailRow: React.FC<UserDetailRowProps> = (props) => (
  <>{renderUserDetailRow(props)}</>
);
