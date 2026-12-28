/**
 * Collection conflict resolution step displaying request/variable diffs and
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
  Loader2,
  RefreshCw,
  SkipForward,
  X,
} from 'lucide-react';
import { t } from '../../i18n';
import { tRich } from '../../i18n/rich';
import { generateCopyCollectionName, type CollectionDiffSummary } from '../../lib/requestDiff';
import type { Collection, HttpMethod } from '../../types/api';
import { MethodBadge } from '../MethodBadge';

/**
 * Props for `CollectionConflictStep`.
 */
export interface CollectionConflictStepProps {
  conflict: {
    existingCol: Collection;
    incomingCol: Collection;
    diff: CollectionDiffSummary;
  };
  collections: Collection[];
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
 * Renders the collection import conflict resolution view.
 *
 * @param props Conflict diff summary, status messages, and resolution callbacks.
 * @return Collection conflict resolution element.
 */
export const CollectionConflictStep: React.FC<CollectionConflictStepProps> = ({
  conflict,
  collections,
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
              <div className="flex items-center justify-between border-b border-zinc-850 pb-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20">
                    <AlertTriangle className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-base font-semibold text-zinc-100">{t('import.conflict.colTitle')}</h2>
                      {isBatchConflict && (
                        <span className="inline-flex items-center rounded-full border border-sky-500/25 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                          {t('import.conflict.batchRemaining', { count: batchQueue.length })}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-400">
                      {tRich(
                        'import.conflict.colSubtitle',
                        { name: conflict.existingCol.name },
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

              {/* Request Differences Breakdown */}
              <div className="mt-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-zinc-200 flex items-center gap-2">
                    <span>{t('import.conflict.requestDifferences')}</span>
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

                {/* Changed Requests List */}
                <div className="max-h-56 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-900/60 p-2 space-y-1.5">
                  {conflict.diff.added.length === 0 &&
                  conflict.diff.modified.length === 0 &&
                  conflict.diff.removed.length === 0 ? (
                    <div className="py-6 text-center text-xs text-zinc-400">
                      {t('import.conflict.allColsIdentical', { count: conflict.diff.totalIncoming })}
                    </div>
                  ) : (
                    <>
                      {conflict.diff.added.map((item, idx) => (
                        <div
                          key={`added-${item.name}-${idx}`}
                          className="flex items-center justify-between rounded-lg bg-zinc-950/70 px-3 py-2 border border-zinc-850/80 hover:border-emerald-500/30 transition"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                              {t('environment.conflict.addedTag')}
                            </span>
                            <MethodBadge method={item.method as HttpMethod} />
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-zinc-200 truncate">
                                {item.name}
                              </div>
                              {item.path !== item.name && (
                                <div className="text-[11px] text-zinc-500 truncate">
                                  {item.path}
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="text-[11px] font-mono text-zinc-500 max-w-[200px] truncate ml-3 shrink-0">
                            {item.url}
                          </div>
                        </div>
                      ))}

                      {conflict.diff.modified.map((item, idx) => (
                        <div
                          key={`mod-${item.name}-${idx}`}
                          className="flex items-center justify-between rounded-lg bg-zinc-950/70 px-3 py-2 border border-zinc-850/80 hover:border-amber-500/30 transition"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/20">
                              {t('environment.conflict.modifiedTag')}
                            </span>
                            <MethodBadge method={item.method as HttpMethod} />
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-zinc-200 truncate">
                                {item.name}
                              </div>
                              {item.path !== item.name && (
                                <div className="text-[11px] text-zinc-500 truncate">
                                  {item.path}
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="text-[11px] font-mono text-zinc-500 max-w-[200px] truncate ml-3 shrink-0">
                            {item.url}
                          </div>
                        </div>
                      ))}

                      {conflict.diff.removed.map((item, idx) => (
                        <div
                          key={`rem-${item.name}-${idx}`}
                          className="flex items-center justify-between rounded-lg bg-zinc-950/70 px-3 py-2 border border-zinc-850/80 hover:border-rose-500/30 transition"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/20">
                              {t('environment.conflict.removedTag')}
                            </span>
                            <MethodBadge method={item.method as HttpMethod} />
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-zinc-200 truncate">
                                {item.name}
                              </div>
                              {item.path !== item.name && (
                                <div className="text-[11px] text-zinc-500 truncate">
                                  {item.path}
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="text-[11px] font-mono text-zinc-500 max-w-[200px] truncate ml-3 shrink-0">
                            {item.url}
                          </div>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              </div>

              {conflict.diff.variableDiff &&
                (conflict.diff.variableDiff.hasDifferences ||
                  conflict.diff.variableDiff.totalExisting > 0 ||
                  conflict.diff.variableDiff.totalIncoming > 0) && (
                <div className="mt-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-zinc-200 flex items-center gap-2">
                      <span>{t('import.conflict.colVariableDifferences')}</span>
                      <span className="text-[11px] font-normal text-zinc-500">
                        {(() => {
                          const n =
                            conflict.diff.variableDiff.added.length +
                            conflict.diff.variableDiff.modified.length +
                            conflict.diff.variableDiff.removed.length;
                          return n === 1
                            ? t('environment.conflict.changesDetectedSingle', { count: n })
                            : t('environment.conflict.changesDetectedPlural', { count: n });
                        })()}
                      </span>
                    </span>
                    <div className="flex items-center gap-1.5 text-[11px]">
                      {conflict.diff.variableDiff.added.length > 0 && (
                        <span className="inline-flex items-center rounded-full bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-400 border border-emerald-500/20">
                          {t('environment.conflict.addedBadgeCount', { count: conflict.diff.variableDiff.added.length })}
                        </span>
                      )}
                      {conflict.diff.variableDiff.modified.length > 0 && (
                        <span className="inline-flex items-center rounded-full bg-amber-500/10 px-2 py-0.5 font-medium text-amber-400 border border-amber-500/20">
                          {t('environment.conflict.modifiedBadgeCount', { count: conflict.diff.variableDiff.modified.length })}
                        </span>
                      )}
                      {conflict.diff.variableDiff.removed.length > 0 && (
                        <span className="inline-flex items-center rounded-full bg-rose-500/10 px-2 py-0.5 font-medium text-rose-400 border border-rose-500/20">
                          {t('environment.conflict.removedBadgeCount', { count: conflict.diff.variableDiff.removed.length })}
                        </span>
                      )}
                      {conflict.diff.variableDiff.unchangedCount > 0 && (
                        <span className="inline-flex items-center rounded-full bg-zinc-850 px-2 py-0.5 font-medium text-zinc-400 border border-zinc-750">
                          {t('environment.conflict.sameBadgeCount', { count: conflict.diff.variableDiff.unchangedCount })}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Explanation Options */}
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
                  <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
                    <Copy className="h-3.5 w-3.5 text-sky-400" />
                    <span>{t('environment.conflict.importAsCopyTitle')}</span>
                  </div>
                  <p className="mt-1 text-zinc-400 text-[11px] leading-relaxed">
                    {tRich(
                      'import.conflict.importCopyColDesc',
                      {
                        name: generateCopyCollectionName(
                          conflict.incomingCol.name,
                          collections.map((c) => c.name),
                        ),
                      },
                      { strong: (chunks) => <span className="font-semibold text-sky-300">{chunks}</span> },
                    )}
                  </p>
                </div>

                <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
                  <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
                    <RefreshCw className="h-3.5 w-3.5 text-amber-400" />
                    <span>{t('import.conflict.replaceColTitle')}</span>
                  </div>
                  <p className="mt-1 text-zinc-400 text-[11px] leading-relaxed">
                    {tRich(
                      'import.conflict.replaceColDesc',
                      { name: conflict.existingCol.name },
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
