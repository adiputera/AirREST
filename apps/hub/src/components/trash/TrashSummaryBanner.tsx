import React from 'react';
import { Clock, RotateCcw, SlidersHorizontal, Trash2 } from 'lucide-react';
import { t } from '@airrest/common/i18n';
import { TrashCleanupMode, TrashSummary } from '../../types';
import { formatFloorDuration } from '../../lib/trashApi';

export interface TrashSummaryBannerProps {
  summary: TrashSummary | null;
  isLoading: boolean;
  canManageCleanup: boolean;
  canConfigurePolicy: boolean;
  onRefresh: () => void;
  onConfigurePolicy: () => void;
  onOpenCleanup: (mode: TrashCleanupMode) => void;
}

export const TrashSummaryBanner: React.FC<TrashSummaryBannerProps> = ({
  summary,
  isLoading,
  canManageCleanup,
  canConfigurePolicy,
  onRefresh,
  onConfigurePolicy,
  onOpenCleanup,
}) => {
  const floorLabel = formatFloorDuration(summary?.effective_floor_hours ?? 24);
  const policySourceLabel =
    summary?.retention_policy.source === 'database'
      ? t('hub.featurePolicy.sourceDatabase')
      : t('hub.featurePolicy.sourceEnv');

  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 sm:p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20 shrink-0">
            <Trash2 className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold text-zinc-100">{t('hub.trash.title')}</h1>
              {!canManageCleanup && (
                <span className="rounded bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-400 border border-emerald-500/20">
                  {t('hub.trash.readOnlyBadge')}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">{t('hub.trash.subtitle')}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-300 transition hover:border-zinc-700 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCcw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            {t('hub.common.refresh')}
          </button>

          {canConfigurePolicy && (
            <button
              type="button"
              onClick={onConfigurePolicy}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 transition hover:border-zinc-700 hover:text-white"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-sky-400" />
              {t('hub.trash.configurePolicy')}
            </button>
          )}

          {canManageCleanup && (
            <>
              <button
                type="button"
                onClick={() => onOpenCleanup('policy')}
                disabled={isLoading || !summary}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Clock className="h-3.5 w-3.5" />
                {t('hub.trash.cleanByPolicy')}
              </button>
              <button
                type="button"
                onClick={() => onOpenCleanup('all')}
                disabled={isLoading || !summary}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t('hub.trash.cleanAllDynamic', { window: floorLabel })}
              </button>
            </>
          )}
        </div>
      </div>

      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3.5">
            <div className="text-[11px] font-medium text-zinc-400">{t('hub.trash.statTotal')}</div>
            <div className="mt-1 text-xl font-bold text-zinc-100">{summary.total_items.toLocaleString()}</div>
            <div className="mt-0.5 text-[10px] text-zinc-500">{t('hub.trash.usersExcludedNote')}</div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3.5">
            <div className="text-[11px] font-medium text-zinc-400">{t('hub.trash.statEligiblePolicy')}</div>
            <div className="mt-1 text-xl font-bold text-sky-400">
              {summary.total_eligible_policy.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[10px] text-zinc-500">
              {t('hub.trash.statEligiblePolicyHint', {
                days: summary.retention_policy.soft_delete_days,
                source: policySourceLabel,
              })}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3.5">
            <div className="text-[11px] font-medium text-zinc-400">
              {t('hub.trash.statEligibleFloor', { window: floorLabel })}
            </div>
            <div className="mt-1 text-xl font-bold text-amber-400">
              {summary.total_eligible_floor.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[10px] text-zinc-500">
              {t('hub.trash.statEligibleFloorHint', { protected: summary.total_protected.toLocaleString() })}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3.5">
            <div className="text-[11px] font-medium text-zinc-400">{t('hub.trash.statActiveWindow')}</div>
            <div className="mt-1 text-xl font-bold text-emerald-400">&gt; {floorLabel}</div>
            <div className="mt-0.5 text-[10px] text-zinc-500">{t('hub.trash.statActiveWindowHint')}</div>
          </div>
        </div>
      )}
    </div>
  );
};
