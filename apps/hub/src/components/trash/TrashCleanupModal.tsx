import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Square, Trash2 } from 'lucide-react';
import { t } from '@airrest/common/i18n';
import { HubModal } from '../HubModal';
import {
  RetentionCleanupCounts,
  TrashCleanupMode,
  TrashCleanupResult,
  TrashSummary,
} from '../../types';
import { apiRunTrashCleanup, formatFloorDuration } from '../../lib/trashApi';

export function sumRetentionCounts(counts?: RetentionCleanupCounts | null): number {
  if (!counts) return 0;
  return (
    counts.teams +
    counts.projects +
    counts.workspaces +
    counts.collections +
    counts.collection_items +
    counts.environments +
    counts.duplicate_operations +
    counts.item_example_operations +
    counts.collection_replace_operations +
    counts.security_audit_logs
  );
}

const TARGET_ROWS = [
  { key: 'teams', labelKey: 'hub.trash.targetTeams' },
  { key: 'projects', labelKey: 'hub.trash.targetProjects' },
  { key: 'workspaces', labelKey: 'hub.trash.targetWorkspaces' },
  { key: 'collections', labelKey: 'hub.trash.targetCollections' },
  { key: 'collection_items', labelKey: 'hub.trash.targetCollectionItems' },
  { key: 'environments', labelKey: 'hub.trash.targetEnvironments' },
  { key: 'duplicate_operations', labelKey: 'hub.trash.targetDuplicateOps', policyOnly: true },
  { key: 'item_example_operations', labelKey: 'hub.trash.targetExampleOps', policyOnly: true },
  { key: 'collection_replace_operations', labelKey: 'hub.trash.targetReplaceOps', policyOnly: true },
  { key: 'security_audit_logs', labelKey: 'hub.trash.targetAuditLogs', policyOnly: true },
] as const;

type TrashTargetRow = (typeof TARGET_ROWS)[number];

export interface TrashCleanupModalProps {
  mode: TrashCleanupMode;
  summary: TrashSummary;
  apiUrl: string;
  token: string;
  refreshToken?: string;
  onClose: () => void;
  onFinished: () => void;
}

export const TrashCleanupModal: React.FC<TrashCleanupModalProps> = ({
  mode,
  summary,
  apiUrl,
  token,
  refreshToken,
  onClose,
  onFinished,
}) => {
  const [preview, setPreview] = useState<TrashCleanupResult | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(true);
  const [isRunning, setIsRunning] = useState(false);
  const [batchesCompleted, setBatchesCompleted] = useState(0);
  const [deletedTotal, setDeletedTotal] = useState(0);
  const [isStopped, setIsStopped] = useState(false);
  const [isDone, setIsDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stopRequestedRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  const floorLabel = formatFloorDuration(summary.effective_floor_hours);
  const totalPreviewRows = sumRetentionCounts(preview?.counts);
  const visibleTargets = TARGET_ROWS.filter((row: TrashTargetRow) => mode === 'policy' || !('policyOnly' in row && row.policyOnly));

  useEffect(() => {
    const controller = new AbortController();
    setIsLoadingPreview(true);
    setError(null);
    apiRunTrashCleanup({
      apiUrl,
      token,
      refreshToken,
      mode,
      dryRun: true,
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) {
          setPreview(res);
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : t('hub.trash.previewFailed'));
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingPreview(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [apiUrl, token, refreshToken, mode]);

  useEffect(() => {
    return () => {
      stopRequestedRef.current = true;
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleStop = () => {
    stopRequestedRef.current = true;
    abortControllerRef.current?.abort();
  };

  const handleRunCleanup = async () => {
    stopRequestedRef.current = false;
    setIsRunning(true);
    setIsStopped(false);
    setIsDone(false);
    setError(null);
    setBatchesCompleted(0);
    setDeletedTotal(0);

    let accumulatedDeleted = 0;
    let totalBatches = 0;

    try {
      while (!stopRequestedRef.current) {
        const controller = new AbortController();
        abortControllerRef.current = controller;

        const res = await apiRunTrashCleanup({
          apiUrl,
          token,
          refreshToken,
          mode,
          dryRun: false,
          signal: controller.signal,
        });

        totalBatches += Math.max(res.batches_executed, 1);
        accumulatedDeleted += sumRetentionCounts(res.counts);
        setBatchesCompleted(totalBatches);
        setDeletedTotal(accumulatedDeleted);

        if (!res.has_more || stopRequestedRef.current) {
          break;
        }
      }

      if (stopRequestedRef.current) {
        setIsStopped(true);
      } else {
        setIsDone(true);
      }
      onFinished();
    } catch (err: unknown) {
      const errObj = err as { name?: string; status?: number; message?: string } | null;
      if (stopRequestedRef.current || errObj?.name === 'AbortError') {
        setIsStopped(true);
        onFinished();
      } else if (errObj?.status === 409) {
        setError(t('hub.trash.cleanupConflict'));
      } else {
        setError(err instanceof Error ? err.message : t('hub.trash.cleanupFailed'));
      }
    } finally {
      abortControllerRef.current = null;
      setIsRunning(false);
    }
  };

  const title =
    mode === 'policy'
      ? t('hub.trash.cleanPolicyTitle')
      : t('hub.trash.cleanAllTitle', { window: floorLabel });

  return (
    <HubModal
      isOpen
      onClose={onClose}
      title={title}
      icon={<Trash2 className={`h-4 w-4 ${mode === 'all' ? 'text-rose-400' : 'text-sky-400'}`} />}
      maxWidthClass="max-w-lg"
      disableBackdropClose={isRunning}
      disableCloseButton={isRunning}
      error={error}
      onDismissError={() => setError(null)}
    >
      <div className="space-y-4 text-xs">
        <p className="text-zinc-300 leading-relaxed">
          {mode === 'policy'
            ? t('hub.trash.cleanPolicyDesc', {
                days: summary.retention_policy.soft_delete_days,
                receiptDays: summary.retention_policy.receipt_days,
                auditDays: summary.retention_policy.audit_log_days,
              })
            : t('hub.trash.cleanAllDesc', { window: floorLabel })}
        </p>

        {mode === 'all' && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div className="space-y-1">
              <p>{t('hub.trash.cleanAllWarning', { window: floorLabel })}</p>
              {summary.total_protected > 0 && (
                <p className="text-[11px] text-amber-300/90">
                  {t('hub.trash.protectedNotice', {
                    count: summary.total_protected.toLocaleString(),
                    window: floorLabel,
                  })}
                </p>
              )}
            </div>
          </div>
        )}

        <p className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-2.5 text-[11px] text-zinc-400">
          {t('hub.trash.cascadeWarning')}
        </p>

        {/* Preview Breakdown */}
        {isLoadingPreview ? (
          <div className="flex items-center justify-center py-6 text-zinc-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            {t('hub.trash.previewLoading')}
          </div>
        ) : preview && !isRunning && !isDone && !isStopped ? (
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 divide-y divide-zinc-800/80">
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 p-3">
              {visibleTargets.map((row) => (
                <div key={row.key} className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-zinc-400">{t(row.labelKey)}</span>
                  <span className="font-mono font-semibold text-zinc-100">
                    {preview.counts[row.key].toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between px-3 py-2.5 bg-zinc-900/60 text-xs font-semibold">
              <span className="text-zinc-200">{t('hub.trash.previewTotal')}</span>
              <span className={`font-mono ${totalPreviewRows > 0 ? 'text-rose-300' : 'text-zinc-400'}`}>
                {totalPreviewRows.toLocaleString()}
              </span>
            </div>
          </div>
        ) : null}

        {isRunning && (
          <div className="flex items-center justify-between rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-sky-200">
            <div className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
              <span>
                {t('hub.trash.cleaningProgress', {
                  batch: batchesCompleted + 1,
                  deleted: deletedTotal.toLocaleString(),
                })}
              </span>
            </div>
            <button
              type="button"
              onClick={handleStop}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20"
            >
              <Square className="h-3 w-3" />
              {t('hub.trash.stopCleanup')}
            </button>
          </div>
        )}

        {isStopped && !isRunning && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200">
            {t('hub.trash.cleanupStopped', {
              batch: batchesCompleted,
              deleted: deletedTotal.toLocaleString(),
            })}
          </div>
        )}

        {isDone && !isRunning && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              {t('hub.trash.cleanupDone', {
                deleted: deletedTotal.toLocaleString(),
                batches: batchesCompleted,
              })}
            </span>
          </div>
        )}

        {!isLoadingPreview && preview && totalPreviewRows === 0 && !isRunning && !isDone && !isStopped && (
          <p className="text-center text-zinc-400">{t('hub.trash.nothingToClean')}</p>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={isRunning}
            onClick={onClose}
            className="rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
          >
            {isDone || isStopped ? t('hub.trash.closeButton') : t('hub.trash.cancelButton')}
          </button>

          {!isDone && !isStopped && (
            <button
              type="button"
              disabled={isLoadingPreview || isRunning || !preview || totalPreviewRows === 0}
              onClick={() => void handleRunCleanup()}
              className={`rounded-xl px-4 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                mode === 'all'
                  ? 'bg-rose-500 text-white hover:bg-rose-400'
                  : 'bg-sky-500 text-zinc-950 hover:bg-sky-400'
              }`}
            >
              {mode === 'policy'
                ? t('hub.trash.confirmCleanPolicy')
                : t('hub.trash.confirmCleanAll', { count: totalPreviewRows.toLocaleString() })}
            </button>
          )}
        </div>
      </div>
    </HubModal>
  );
};
