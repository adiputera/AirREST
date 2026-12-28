/**
 * Environment conflict resolution step displaying variable diffs and
 * Skip / Import as Copy / Replace actions inside ImportModal.
 *
 * @author Yusuf F. Adiputera
 */

import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Globe,
  Loader2,
  RefreshCw,
  SkipForward,
  X,
} from 'lucide-react';
import { t } from '../../i18n';
import { tRich } from '../../i18n/rich';
import { generateCopyEnvironmentName, type EnvironmentDiffSummary } from '../../lib/requestDiff';
import type { Environment } from '../../types/api';

/**
 * Props for `EnvironmentConflictStep`.
 */
export interface EnvironmentConflictStepProps {
  conflict: {
    existingEnv: Environment;
    incomingEnv: Environment;
    diff: EnvironmentDiffSummary;
  };
  environments: Environment[];
  isBatchConflict: boolean;
  batchQueueLength: number;
  isResolvingConflict: boolean;
  errorMsg: string | null;
  successMsg: string | null;
  onClose: () => void;
  onBack: () => void;
  onSkip: () => void;
  onImportAsCopy: () => void;
  onReplace: () => void;
}

/**
 * Renders the environment import conflict resolution view.
 *
 * @param props Conflict diff summary, status messages, and resolution callbacks.
 * @return Environment conflict resolution element.
 */
export const EnvironmentConflictStep: React.FC<EnvironmentConflictStepProps> = ({
  conflict,
  environments,
  isBatchConflict,
  batchQueueLength,
  isResolvingConflict,
  errorMsg,
  successMsg,
  onClose: handleModalClose,
  onBack: handleBackFromConflict,
  onSkip: handleSkipConflict,
  onImportAsCopy: handleImportAsCopy,
  onReplace: handleReplace,
}) => {
  const batchQueue = { length: batchQueueLength };
  return (
            <div>
              {/* Header */}
              <div className="flex items-center justify-between border-b border-line pb-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/10 text-amber-500 dark:text-amber-400 border border-amber-500/20">
                    <AlertTriangle className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-base font-semibold text-tx-primary">{t('environment.conflict.title')}</h2>
                      {isBatchConflict && (
                        <span className="inline-flex items-center rounded-full border border-sky-500/25 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-600 dark:text-sky-300">
                          {t('import.conflict.batchRemaining', { count: batchQueue.length })}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-tx-muted">
                      {tRich(
                        'environment.conflict.subtitle',
                        { name: conflict.existingEnv.name },
                        { strong: (chunks) => <span className="font-semibold text-zinc-200">{chunks}</span> },
                      )}
                    </p>
                  </div>
                </div>
                <button
                  onClick={handleModalClose}
                  className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Variable Differences Breakdown */}
              <div className="mt-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-zinc-200 flex items-center gap-2">
                    <Globe className="h-3.5 w-3.5 text-sky-400" />
                    <span>{t('environment.conflict.variableDifferences')}</span>
                    <span className="text-[11px] font-normal text-zinc-500">
                      {(() => {
                        const n = conflict.diff.added.length + conflict.diff.modified.length + conflict.diff.removed.length;
                        return n === 1
                          ? t('environment.conflict.changesDetectedSingle', { count: n })
                          : t('environment.conflict.changesDetectedPlural', { count: n });
                      })()}
                    </span>
                  </span>

                  <div className="flex items-center gap-1.5 text-[11px]">
                    {conflict.diff.added.length > 0 && (
                      <span className="inline-flex items-center rounded-full bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-400 border border-emerald-500/20">
                        {t('environment.conflict.addedBadgeCount', { count: conflict.diff.added.length })}
                      </span>
                    )}
                    {conflict.diff.modified.length > 0 && (
                      <span className="inline-flex items-center rounded-full bg-amber-500/10 px-2 py-0.5 font-medium text-amber-400 border border-amber-500/20">
                        {t('environment.conflict.modifiedBadgeCount', { count: conflict.diff.modified.length })}
                      </span>
                    )}
                    {conflict.diff.removed.length > 0 && (
                      <span className="inline-flex items-center rounded-full bg-rose-500/10 px-2 py-0.5 font-medium text-rose-400 border border-rose-500/20">
                        {t('environment.conflict.removedBadgeCount', { count: conflict.diff.removed.length })}
                      </span>
                    )}
                    {conflict.diff.unchangedCount > 0 && (
                      <span className="inline-flex items-center rounded-full bg-zinc-850 px-2 py-0.5 font-medium text-zinc-400 border border-zinc-750">
                        {t('environment.conflict.sameBadgeCount', { count: conflict.diff.unchangedCount })}
                      </span>
                    )}
                  </div>
                </div>

                {/* Changed Variables List */}
                <div className="max-h-56 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-900/60 p-2 space-y-1.5">
                  {conflict.diff.added.length === 0 &&
                  conflict.diff.modified.length === 0 &&
                  conflict.diff.removed.length === 0 ? (
                    <div className="py-6 text-center text-xs text-zinc-400">
                      {t('environment.conflict.allIdentical', { count: conflict.diff.totalIncoming })}
                    </div>
                  ) : (
                    <>
                      {conflict.diff.added.map((item, idx) => (
                        <div
                          key={`added-${item.key}-${idx}`}
                          className="flex items-center justify-between rounded-lg bg-zinc-950/70 px-3 py-2 border border-zinc-850/80 hover:border-emerald-500/30 transition"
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
                              {item.newValue || <em className="text-zinc-600 text-[11px] not-italic">{t('environment.conflict.emptyValue')}</em>}
                            </span>
                            {item.newEnabled === false && (
                              <span className="text-[10px] text-zinc-500 italic">{t('environment.conflict.disabledTag')}</span>
                            )}
                          </div>
                        </div>
                      ))}

                      {conflict.diff.modified.map((item, idx) => (
                        <div
                          key={`mod-${item.key}-${idx}`}
                          className="flex items-center justify-between rounded-lg bg-zinc-950/70 px-3 py-2 border border-zinc-850/80 hover:border-amber-500/30 transition"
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
                                <span className="text-zinc-500">→</span>
                                <span className="text-amber-300 font-medium truncate max-w-[130px]">
                                  {item.newValue || '""'}
                                </span>
                              </div>
                            ) : (
                              <span className="text-zinc-400 truncate max-w-[200px]">{item.newValue}</span>
                            )}
                            {item.oldEnabled !== item.newEnabled && (
                              <span className="text-[10px] text-zinc-500 mt-0.5">
                                {item.oldEnabled ? t('environment.conflict.stateEnabled') : t('environment.conflict.stateDisabled')} → {item.newEnabled ? t('environment.conflict.stateEnabled') : t('environment.conflict.stateDisabled')}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}

                      {conflict.diff.removed.map((item, idx) => (
                        <div
                          key={`rem-${item.key}-${idx}`}
                          className="flex items-center justify-between rounded-lg bg-zinc-950/70 px-3 py-2 border border-zinc-850/80 hover:border-rose-500/30 transition"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/20">
                              {t('environment.conflict.removedTag')}
                            </span>
                            <span className="text-xs font-mono font-medium text-zinc-400 line-through truncate">
                              {item.key}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-xs font-mono ml-3 shrink-0 max-w-[280px]">
                            <span className="text-rose-400/80 truncate">
                              {item.oldValue || <em className="text-zinc-600 text-[11px] not-italic">{t('environment.conflict.emptyValue')}</em>}
                            </span>
                          </div>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              </div>

              {/* Explanation Options */}
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
                  <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
                    <Copy className="h-3.5 w-3.5 text-sky-400" />
                    <span>{t('environment.conflict.importAsCopyTitle')}</span>
                  </div>
                  <p className="mt-1 text-zinc-400 text-[11px] leading-relaxed">
                    {tRich(
                      'environment.conflict.importAsCopyDescription',
                      {
                        name: generateCopyEnvironmentName(
                          conflict.incomingEnv.name,
                          environments.map((e) => e.name),
                        ),
                      },
                      { strong: (chunks) => <span className="font-semibold text-sky-300">{chunks}</span> },
                    )}
                  </p>
                </div>

                <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
                  <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
                    <RefreshCw className="h-3.5 w-3.5 text-amber-400" />
                    <span>{t('environment.conflict.replaceTitle')}</span>
                  </div>
                  <p className="mt-1 text-zinc-400 text-[11px] leading-relaxed">
                    {tRich(
                      'environment.conflict.replaceDescription',
                      { name: conflict.existingEnv.name },
                      { strong: (chunks) => <span className="font-semibold text-amber-300">{chunks}</span> },
                    )}
                  </p>
                </div>
              </div>

              {/* Alerts */}
              {errorMsg && (
                <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {successMsg && (
                <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              {/* Conflict Footer Actions */}
              <div className="mt-6 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={isResolvingConflict}
                  onClick={handleBackFromConflict}
                  className="rounded-xl px-4 py-2 text-xs font-medium text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition disabled:opacity-50"
                >
                  {t('import.conflict.backButton')}
                </button>
                {isBatchConflict && (
                  <button
                    type="button"
                    disabled={isResolvingConflict}
                    onClick={handleSkipConflict}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 px-4 py-2 text-xs font-semibold text-zinc-300 shadow transition active:scale-95 disabled:opacity-50"
                  >
                    <SkipForward className="h-3.5 w-3.5 text-zinc-400" />
                    <span>{t('import.conflict.skipButton')}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isResolvingConflict}
                  onClick={handleImportAsCopy}
                  className="flex items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-850 hover:bg-zinc-800 px-4 py-2 text-xs font-semibold text-zinc-100 shadow transition active:scale-95 disabled:opacity-50"
                >
                  {isResolvingConflict ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-sky-400" />
                  )}
                  <span>{t('environment.conflict.importAsCopyTitle')}</span>
                </button>
                <button
                  type="button"
                  disabled={isResolvingConflict}
                  onClick={handleReplace}
                  className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-rose-600 hover:from-amber-400 hover:to-rose-500 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-amber-500/20 transition active:scale-95 disabled:opacity-50"
                >
                  {isResolvingConflict ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  <span>{t('environment.conflict.replaceButton')}</span>
                </button>
              </div>
            </div>
  );
};
