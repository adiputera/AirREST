import React, { useEffect } from 'react';
import {
  AlertTriangle,
  AlertCircle,
  X,
  Copy,
  RefreshCw,
  Loader2,
  Globe,
} from 'lucide-react';
import { Environment } from '../types/api';
import {
  EnvironmentDiffSummary,
  generateCopyEnvironmentName,
} from '../lib/requestDiff';
import { useApiStore } from '../store/useApiStore';
import { useBackHandler } from '../lib/backNavigation';
import { t } from '../i18n';
import { tRich } from '../i18n/rich';

export interface EnvironmentConflictModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingEnv: Environment;
  incomingEnv: Environment;
  diff: EnvironmentDiffSummary;
  onImportAsCopy: () => void;
  onReplace: () => void;
  isResolving?: boolean;
  errorMsg?: string | null;
}

export const EnvironmentConflictModal: React.FC<EnvironmentConflictModalProps> = ({
  isOpen,
  onClose,
  existingEnv,
  incomingEnv,
  diff,
  onImportAsCopy,
  onReplace,
  isResolving = false,
  errorMsg = null,
}) => {
  const environments = useApiStore((state) => state.environments);
  useBackHandler(isOpen, () => { if (!isResolving) onClose(); }, 30);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isResolving) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isResolving, onClose]);

  if (!isOpen) return null;

  const existingNames = (environments || []).map((e) => e?.name || '');
  const copyCandidateName = generateCopyEnvironmentName(
    incomingEnv?.name || t('environment.conflict.defaultName'),
    existingNames,
  );
  const totalChanges = (diff?.added?.length || 0) + (diff?.modified?.length || 0) + (diff?.removed?.length || 0);

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !isResolving) {
          onClose();
        }
      }}
      data-modal="true"
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-line-strong bg-card p-6 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-tx-primary">{t('environment.conflict.title')}</h2>
              <p className="text-xs text-tx-muted">
                {tRich(
                  'environment.conflict.subtitle',
                  { name: existingEnv.name },
                  { strong: (content) => <span className="font-semibold text-tx-secondary">{content}</span> },
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isResolving}
            className="rounded-lg p-1.5 text-tx-muted hover:bg-hover hover:text-tx-primary transition-colors disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Variable Differences Breakdown */}
        <div className="mt-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-tx-secondary flex items-center gap-2">
              <Globe className="h-3.5 w-3.5 text-sky-400" />
              <span>{t('environment.conflict.variableDifferences')}</span>
              <span className="text-[11px] font-normal text-tx-muted">
                {totalChanges === 1
                  ? t('environment.conflict.changesDetectedSingle', { count: totalChanges })
                  : t('environment.conflict.changesDetectedPlural', { count: totalChanges })}
              </span>
            </span>

            <div className="flex items-center gap-1.5 text-[11px]">
              {diff.added.length > 0 && (
                <span className="inline-flex items-center rounded-full bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-400 border border-emerald-500/20">
                  {t('environment.conflict.addedBadgeCount', { count: diff.added.length })}
                </span>
              )}
              {diff.modified.length > 0 && (
                <span className="inline-flex items-center rounded-full bg-amber-500/10 px-2 py-0.5 font-medium text-amber-400 border border-amber-500/20">
                  {t('environment.conflict.modifiedBadgeCount', { count: diff.modified.length })}
                </span>
              )}
              {diff.removed.length > 0 && (
                <span className="inline-flex items-center rounded-full bg-rose-500/10 px-2 py-0.5 font-medium text-rose-400 border border-rose-500/20">
                  {t('environment.conflict.removedBadgeCount', { count: diff.removed.length })}
                </span>
              )}
              {diff.unchangedCount > 0 && (
                <span className="inline-flex items-center rounded-full bg-element px-2 py-0.5 font-medium text-tx-muted border border-line">
                  {t('environment.conflict.sameBadgeCount', { count: diff.unchangedCount })}
                </span>
              )}
            </div>
          </div>

          {/* Changed Variables List */}
          <div className="max-h-56 overflow-y-auto rounded-xl border border-line bg-element/50 p-2 space-y-1.5">
            {totalChanges === 0 ? (
              <div className="py-6 text-center text-xs text-tx-muted">
                {t('environment.conflict.allIdentical', { count: diff.totalIncoming })}
              </div>
            ) : (
              <>
                {diff.added.map((item, idx) => (
                  <div
                    key={`added-${item.key}-${idx}`}
                    className="flex items-center justify-between rounded-lg bg-card px-3 py-2 border border-line hover:border-emerald-500/30 transition"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                        {t('environment.conflict.addedTag')}
                      </span>
                      <span className="text-xs font-mono font-medium text-sky-400 truncate">
                        {item.key}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-mono ml-3 shrink-0 max-w-[280px]">
                      <span className="text-emerald-400 truncate">
                        {item.newValue || <em className="text-tx-muted text-[11px] not-italic">{t('environment.conflict.emptyValue')}</em>}
                      </span>
                      {item.newEnabled === false && (
                        <span className="text-[10px] text-tx-muted italic">{t('environment.conflict.disabledTag')}</span>
                      )}
                    </div>
                  </div>
                ))}

                {diff.modified.map((item, idx) => (
                  <div
                    key={`mod-${item.key}-${idx}`}
                    className="flex items-center justify-between rounded-lg bg-card px-3 py-2 border border-line hover:border-amber-500/30 transition"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/20">
                        {t('environment.conflict.modifiedTag')}
                      </span>
                      <span className="text-xs font-mono font-medium text-sky-400 truncate">
                        {item.key}
                      </span>
                    </div>
                    <div className="flex flex-col items-end text-xs font-mono ml-3 shrink-0 max-w-[320px]">
                      {item.oldValue !== item.newValue ? (
                        <div className="flex items-center gap-1.5 truncate max-w-full">
                          <span className="text-rose-400 line-through opacity-70 truncate max-w-[130px]">
                            {item.oldValue || '""'}
                          </span>
                          <span className="text-tx-muted">→</span>
                          <span className="text-amber-300 font-medium truncate max-w-[130px]">
                            {item.newValue || '""'}
                          </span>
                        </div>
                      ) : (
                        <span className="text-tx-secondary truncate max-w-[200px]">{item.newValue}</span>
                      )}
                      {item.oldEnabled !== item.newEnabled && (
                        <span className="text-[10px] text-tx-muted mt-0.5">
                          {item.oldEnabled ? t('environment.conflict.stateEnabled') : t('environment.conflict.stateDisabled')} → {item.newEnabled ? t('environment.conflict.stateEnabled') : t('environment.conflict.stateDisabled')}
                        </span>
                      )}
                    </div>
                  </div>
                ))}

                {diff.removed.map((item, idx) => (
                  <div
                    key={`rem-${item.key}-${idx}`}
                    className="flex items-center justify-between rounded-lg bg-card px-3 py-2 border border-line hover:border-rose-500/30 transition"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/20">
                        {t('environment.conflict.removedTag')}
                      </span>
                      <span className="text-xs font-mono font-medium text-tx-muted line-through truncate">
                        {item.key}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-mono ml-3 shrink-0 max-w-[280px]">
                      <span className="text-rose-400/80 truncate">
                        {item.oldValue || <em className="text-tx-muted text-[11px] not-italic">{t('environment.conflict.emptyValue')}</em>}
                      </span>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>

        {/* Action Explanation Cards */}
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl border border-line bg-element/40 p-3">
            <div className="flex items-center gap-1.5 font-semibold text-tx-primary">
              <Copy className="h-3.5 w-3.5 text-sky-400" />
              <span>{t('environment.conflict.importAsCopyTitle')}</span>
            </div>
            <p className="mt-1 text-tx-muted text-[11px] leading-relaxed">
              {tRich(
                'environment.conflict.importAsCopyDescription',
                { name: copyCandidateName },
                { strong: (content) => <span className="font-semibold text-sky-300">{content}</span> },
              )}
            </p>
          </div>

          <div className="rounded-xl border border-line bg-element/40 p-3">
            <div className="flex items-center gap-1.5 font-semibold text-tx-primary">
              <RefreshCw className="h-3.5 w-3.5 text-amber-400" />
              <span>{t('environment.conflict.replaceTitle')}</span>
            </div>
            <p className="mt-1 text-tx-muted text-[11px] leading-relaxed">
              {tRich(
                'environment.conflict.replaceDescription',
                { name: existingEnv.name },
                { strong: (content) => <span className="font-semibold text-amber-300">{content}</span> },
              )}
            </p>
          </div>
        </div>

        {errorMsg && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-600 dark:text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Footer Actions */}
        <div className="mt-6 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={isResolving}
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-xs font-medium text-tx-muted hover:bg-hover hover:text-tx-primary transition disabled:opacity-50"
          >
            {t('common.actions.cancel')}
          </button>
          <button
            type="button"
            disabled={isResolving}
            onClick={onImportAsCopy}
            className="flex items-center justify-center gap-2 rounded-xl border border-line bg-element hover:bg-hover px-4 py-2 text-xs font-semibold text-tx-primary shadow transition active:scale-95 disabled:opacity-50"
          >
            {isResolving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-sky-400" />
            )}
            <span>{t('environment.conflict.importAsCopyTitle')}</span>
          </button>
          <button
            type="button"
            disabled={isResolving}
            onClick={onReplace}
            className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-rose-600 hover:from-amber-400 hover:to-rose-500 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-amber-500/20 transition active:scale-95 disabled:opacity-50"
          >
            {isResolving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>{t('environment.conflict.replaceButton')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
