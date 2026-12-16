import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudUpload,
  Loader2,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { t } from '../../i18n';
import type {
  ChainedRunReport,
  FunctionalRunReport,
  MergedReportHistoryItem,
  PerformanceRunReport,
} from '../../types/api';
import { formatDateTimeDisplay } from '../../lib/dateFormat';

export interface CloudReportViewSyncProps<T extends { id: string; startedAt: number; title: string }> {
  cloudFeatureVisible: boolean;
  cloudMode: boolean;
  historyItems: MergedReportHistoryItem<T>[];
  isLoadingCloudHistory?: boolean;
  loadingCloudReportId?: string | null;
  cloudHistoryError?: string | null;
  isSynced: boolean;
  isSyncing: boolean;
  canSync: boolean;
  syncDisabledReason?: string;
  syncError?: string | null;
  onDismissSyncError?: () => void;
  syncedByName?: string;
  syncedAt?: number;
  onSyncToCloud: () => void;
  onRefreshCloudHistory: () => void;
  onSelectHistoryItem: (item: MergedReportHistoryItem<T>) => void;
  onDeleteHistoryItem: (item: MergedReportHistoryItem<T>) => void;
  canDeleteHistoryItem: (item: MergedReportHistoryItem<T>) => boolean;
}

interface CloudReportSyncButtonProps {
  visible: boolean;
  isSynced: boolean;
  isSyncing: boolean;
  canSync: boolean;
  disabledReason?: string;
  syncedByName?: string;
  syncedAt?: number;
  onSync: () => void;
}

export const CloudReportSyncButton: React.FC<CloudReportSyncButtonProps> = ({
  visible,
  isSynced,
  isSyncing,
  canSync,
  disabledReason,
  syncedByName,
  syncedAt,
  onSync,
}) => {
  if (!visible) return null;

  if (isSynced) {
    const syncedDisplay = formatDateTimeDisplay(syncedAt);
    const details = [
      syncedByName ? t('runner.reports.cloud.syncedBy', { name: syncedByName }) : '',
      syncedDisplay ? t('runner.reports.cloud.syncedAt', { time: syncedDisplay }) : '',
    ]
      .filter(Boolean)
      .join(' ');
    return (
      <span
        title={
          details
            ? t('runner.reports.cloud.syncedTooltipWithDetails', { details })
            : t('runner.reports.cloud.syncedTooltip')
        }
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 text-xs font-medium text-emerald-600 dark:text-emerald-300"
      >
        <CheckCircle2 className="h-3.5 w-3.5" />
        <span>{t('runner.reports.cloud.syncedBadge')}</span>
      </span>
    );
  }

  return (
    <button
      type="button"
      disabled={isSyncing || !canSync}
      onClick={onSync}
      title={!canSync && disabledReason ? disabledReason : t('runner.reports.cloud.syncButtonTitle')}
      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 text-xs font-medium text-sky-600 dark:text-sky-300 hover:bg-sky-500/20 disabled:cursor-not-allowed disabled:opacity-45 transition"
    >
      {isSyncing ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <CloudUpload className="h-3.5 w-3.5" />
      )}
      <span>{isSyncing ? t('runner.reports.cloud.syncingButton') : t('runner.reports.cloud.syncButton')}</span>
    </button>
  );
};

interface OriginBadgeProps {
  origin: 'local' | 'synced' | 'cloud';
  imported?: boolean;
}

export const ReportOriginBadges: React.FC<OriginBadgeProps> = ({ origin, imported }) => (
  <>
    {origin === 'synced' && (
      <span className="shrink-0 rounded border border-emerald-500/30 bg-emerald-500/10 px-1 py-px text-[9px] font-semibold text-emerald-600 dark:text-emerald-300">
        {t('runner.reports.cloud.syncedBadge')}
      </span>
    )}
    {origin === 'cloud' && (
      <span className="shrink-0 rounded border border-sky-500/30 bg-sky-500/10 px-1 py-px text-[9px] font-semibold text-sky-600 dark:text-sky-300">
        {t('runner.reports.cloud.originCloud')}
      </span>
    )}
    {origin === 'local' && (
      <span className="shrink-0 rounded border border-line bg-element px-1 py-px text-[9px] font-medium text-tx-muted">
        {t('runner.reports.cloud.originLocal')}
      </span>
    )}
    {imported && (
      <span className="shrink-0 rounded border border-violet-500/30 bg-violet-500/10 px-1 py-px text-[9px] font-semibold text-violet-600 dark:text-violet-300">
        {t('runner.reports.cloud.originImported')}
      </span>
    )}
  </>
);

interface CloudReportHistoryDropdownContentProps<T extends { id: string; startedAt: number; title: string }> {
  title: string;
  items: MergedReportHistoryItem<T>[];
  activeReportId: string;
  accentBgClass: string;
  cloudMode: boolean;
  isLoadingCloud?: boolean;
  loadingReportId?: string | null;
  cloudError?: string | null;
  onRefreshCloud?: () => void;
  onSelectItem: (item: MergedReportHistoryItem<T>) => void;
  onDeleteItem: (item: MergedReportHistoryItem<T>) => void;
  canDeleteItem: (item: MergedReportHistoryItem<T>) => boolean;
  renderTitle?: (item: MergedReportHistoryItem<T>) => React.ReactNode;
  renderSubtitle: (item: MergedReportHistoryItem<T>) => React.ReactNode;
  extraCloudSection?: {
    showAll: boolean;
    onToggleShowAll: () => void;
    items: MergedReportHistoryItem<T>[];
    isLoading?: boolean;
  };
}

export function CloudReportHistoryDropdownContent<T extends { id: string; startedAt: number; title: string }>({
  title,
  items,
  activeReportId,
  accentBgClass,
  cloudMode,
  isLoadingCloud = false,
  loadingReportId,
  cloudError,
  onRefreshCloud,
  onSelectItem,
  onDeleteItem,
  canDeleteItem,
  renderTitle,
  renderSubtitle,
  extraCloudSection,
}: CloudReportHistoryDropdownContentProps<T>) {
  const renderRows = (list: MergedReportHistoryItem<T>[]) =>
    list.map((item) => {
      const isSelected =
        item.clientReportId === activeReportId ||
        (item.cloudReportId && item.cloudReportId === activeReportId);
      const isFetching = Boolean(loadingReportId && item.cloudReportId === loadingReportId);
      const allowDelete = canDeleteItem(item);
      return (
        <div
          key={item.key}
          className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition ${
            isSelected ? accentBgClass : 'hover:bg-hover text-tx-secondary'
          }`}
        >
          <button
            type="button"
            disabled={isFetching}
            onClick={() => onSelectItem(item)}
            className="min-w-0 flex-1 text-left disabled:opacity-60"
          >
            <div className="flex items-center gap-1.5 font-semibold">
              {isFetching && <Loader2 className="h-3 w-3 shrink-0 animate-spin text-sky-500" />}
              <span className="truncate">{renderTitle ? renderTitle(item) : item.title}</span>
              <ReportOriginBadges origin={item.origin} imported={item.imported} />
            </div>
            <div className="text-[10px] text-tx-muted">
              {renderSubtitle(item)}
              {item.createdByName ? t('runner.reports.cloud.historyCreatedBySuffix', { name: item.createdByName }) : ''}
            </div>
          </button>
          {allowDelete && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteItem(item);
              }}
              className="rounded p-1 text-tx-muted hover:bg-rose-500/15 hover:text-rose-500"
              title={
                item.origin === 'local'
                  ? t('runner.reports.cloud.deleteLocalRunTitle')
                  : t('runner.reports.cloud.deleteCloudAndLocalTitle')
              }
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      );
    });

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between px-2 py-1">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-tx-muted">{title}</span>
        {cloudMode && onRefreshCloud && (
          <button
            type="button"
            disabled={isLoadingCloud}
            onClick={(e) => {
              e.stopPropagation();
              onRefreshCloud();
            }}
            title={t('runner.reports.cloud.refreshTitle')}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-sky-600 dark:text-sky-300 hover:bg-sky-500/10 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${isLoadingCloud ? 'animate-spin' : ''}`} />
            <span>{t('runner.reports.cloud.refreshButton')}</span>
          </button>
        )}
      </div>

      {cloudError && (
        <div className="mx-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-700 dark:text-amber-300">
          {cloudError}
        </div>
      )}

      {items.length === 0 ? (
        <div className="px-2.5 py-3 text-center text-[11px] text-tx-muted">
          {isLoadingCloud ? t('runner.reports.cloud.loadingHistory') : t('runner.reports.cloud.emptyScopeHistory')}
        </div>
      ) : (
        <div className="space-y-0.5">{renderRows(items)}</div>
      )}

      {cloudMode && extraCloudSection && (
        <div className="mt-1.5 border-t border-line pt-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              extraCloudSection.onToggleShowAll();
            }}
            className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11px] font-medium text-tx-secondary hover:bg-hover transition"
          >
            <span className="inline-flex items-center gap-1.5">
              <Cloud className="h-3.5 w-3.5 text-sky-500" />
              <span>{t('runner.reports.cloud.allScopeChains')}</span>
            </span>
            <span className="text-[10px] text-tx-muted">
              {extraCloudSection.showAll ? t('runner.reports.cloud.hide') : t('runner.reports.cloud.show')}
            </span>
          </button>
          {extraCloudSection.showAll && (
            <div className="mt-1 space-y-0.5">
              {extraCloudSection.isLoading ? (
                <div className="flex items-center justify-center gap-1.5 px-2 py-2 text-[11px] text-tx-muted">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>{t('runner.reports.cloud.loadingScopeChains')}</span>
                </div>
              ) : extraCloudSection.items.length === 0 ? (
                <div className="px-2 py-2 text-center text-[10px] text-tx-muted">
                  {t('runner.reports.cloud.emptyScopeChains')}
                </div>
              ) : (
                renderRows(extraCloudSection.items)
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export interface PendingCloudDeleteState {
  item: MergedReportHistoryItem<PerformanceRunReport | FunctionalRunReport | ChainedRunReport>;
  kindLabel: string;
  isDeleting: boolean;
  error: string | null;
}

interface CloudReportDeleteModalProps {
  pending: PendingCloudDeleteState | null;
  onCancel: () => void;
  onConfirmDeleteCloudAndLocal: () => void;
  onDeleteLocalOnly: () => void;
}

export const CloudReportDeleteModal: React.FC<CloudReportDeleteModalProps> = ({
  pending,
  onCancel,
  onConfirmDeleteCloudAndLocal,
  onDeleteLocalOnly,
}) => {
  if (!pending) return null;
  const hasLocalCopy = Boolean(pending.item.localReport);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-xl border border-line bg-surface p-5 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rose-500/15 text-rose-500">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-tx-primary">
                {t('runner.reports.cloud.deleteModalTitle', { kindLabel: pending.kindLabel })}
              </h3>
              <p className="text-xs text-tx-muted truncate max-w-[290px]">{pending.item.title}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={pending.isDeleting}
            onClick={onCancel}
            className="rounded p-1 text-tx-muted hover:bg-hover hover:text-tx-primary disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs leading-relaxed text-tx-secondary">
          {hasLocalCopy
            ? t('runner.reports.cloud.deleteModalBodyWithLocal')
            : t('runner.reports.cloud.deleteModalBodyCloudOnly')}
        </p>

        {pending.error && (
          <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
            {pending.error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={pending.isDeleting}
            onClick={onCancel}
            className="inline-flex h-8 items-center rounded-lg border border-line bg-card px-3 text-xs font-medium text-tx-secondary hover:bg-hover disabled:opacity-50"
          >
            {t('common.actions.cancel')}
          </button>
          {pending.error && hasLocalCopy && (
            <button
              type="button"
              disabled={pending.isDeleting}
              onClick={onDeleteLocalOnly}
              className="inline-flex h-8 items-center rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 text-xs font-medium text-amber-600 dark:text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
            >
              {t('runner.reports.cloud.deleteLocalOnly')}
            </button>
          )}
          <button
            type="button"
            disabled={pending.isDeleting}
            onClick={onConfirmDeleteCloudAndLocal}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
          >
            {pending.isDeleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>
              {pending.error
                ? t('runner.reports.cloud.retryDelete')
                : hasLocalCopy
                  ? t('runner.reports.cloud.deleteCloudAndLocal')
                  : t('runner.reports.cloud.deleteFromCloud')}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
