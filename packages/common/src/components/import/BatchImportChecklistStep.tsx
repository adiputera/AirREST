/**
 * Multi-file batch import checklist preview step inside ImportModal.
 *
 * @author Yusuf F. Adiputera
 */

import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileJson,
  Flame,
  FolderGit2,
  Globe,
  Loader2,
  Play,
  Plus,
  SkipForward,
  Upload,
  X,
} from 'lucide-react';
import { t } from '../../i18n';
import type { ImportBatchItem } from '../../lib/importBatch';

/**
 * Selection summary metrics displayed in the batch toolbar and footer.
 */
export interface BatchImportSummary {
  selected: number;
  selectable: number;
  total: number;
  selectedConflicts: number;
}

/**
 * Props for `BatchImportChecklistStep`.
 */
export interface BatchImportChecklistStepProps {
  batchItems: ImportBatchItem[];
  batchSummary: BatchImportSummary;
  masterCheckboxRef: React.RefObject<HTMLInputElement | null>;
  openedFromInitialFiles: boolean;
  isImporting: boolean;
  errorMsg: string | null;
  successMsg: string | null;
  onFileDrop: (e: React.DragEvent) => void;
  onChooseFileClick: (e?: React.MouseEvent) => void;
  onToggleAll: (checked: boolean) => void;
  onToggleItem: (itemId: string) => void;
  onBackOrCancel: () => void;
  onClose: () => void;
  onImportBatch: () => void;
}

/**
 * Renders the multi-file batch import checklist review screen.
 *
 * @param props Parsed batch items, selection metrics, status messages, and handlers.
 * @return Batch import checklist element.
 */
export const BatchImportChecklistStep: React.FC<BatchImportChecklistStepProps> = ({
  batchItems,
  batchSummary,
  masterCheckboxRef,
  openedFromInitialFiles,
  isImporting,
  errorMsg,
  successMsg,
  onFileDrop: handleFileDrop,
  onChooseFileClick: handleChooseFileClick,
  onToggleAll,
  onToggleItem,
  onBackOrCancel,
  onClose: handleModalClose,
  onImportBatch: handleImportBatch,
}) => {
  return (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onDragEnter={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onDrop={handleFileDrop}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-line pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/10 text-sky-500 dark:text-sky-400 border border-sky-500/20">
                  <FileJson className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-tx-primary">{t('import.batch.title')}</h2>
                  <p className="text-xs text-tx-muted">
                    {t('import.batch.subtitle')}
                  </p>
                </div>
              </div>
              <button
                onClick={handleModalClose}
                className="rounded-lg p-1.5 text-tx-muted hover:bg-hover hover:text-tx-primary transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Selection Toolbar */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-tx-primary select-none">
                <input
                  ref={masterCheckboxRef}
                  type="checkbox"
                  checked={batchSummary.selectable > 0 && batchSummary.selected === batchSummary.selectable}
                  disabled={batchSummary.selectable === 0 || isImporting}
                  onChange={(e) =>
                    onToggleAll(e.target.checked)
                  }
                  className="h-4 w-4 rounded border-line-strong bg-card text-sky-500 focus:ring-sky-500 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                />
                <span>{t('import.batch.selectAll')}</span>
                <span className="rounded-full bg-element border border-line px-2 py-0.5 text-[11px] font-normal text-tx-muted">
                  {t('import.batch.selectedOfTotal', { selected: batchSummary.selected, total: batchSummary.total })}
                </span>
              </label>

              <button
                type="button"
                disabled={isImporting}
                onClick={handleChooseFileClick}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                <span>{t('import.batch.addFilesButton')}</span>
              </button>
            </div>

            {/* File Checklist */}
            <div className="mt-3 max-h-72 overflow-y-auto rounded-xl border border-line bg-card/60 p-2 space-y-1.5">
              {batchItems.map((item) => {
                const isCollection = item.type === 'collection';
                const isEnvironment = item.type === 'environment';
                const isPerfReport = item.type === 'performance_report';
                const isFuncReport = item.type === 'functional_report';
                const isChainReport = item.type === 'chained_report';
                return (
                  <label
                    key={item.id}
                    className={`flex items-start gap-3 rounded-lg border px-3 py-2.5 transition ${
                      item.disabled
                        ? 'border-line/70 bg-element/40 opacity-65 cursor-not-allowed'
                        : item.checked
                          ? 'border-sky-500/35 bg-sky-500/5 hover:bg-sky-500/10 cursor-pointer'
                          : 'border-line bg-surface/80 hover:bg-hover cursor-pointer'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={item.checked}
                      disabled={item.disabled || isImporting}
                      onChange={() =>
                        onToggleItem(item.id)
                      }
                      className="mt-0.5 h-4 w-4 shrink-0 rounded border-line-strong bg-card text-sky-500 focus:ring-sky-500 cursor-pointer disabled:cursor-not-allowed"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-tx-primary truncate max-w-[260px]">
                          {item.name}
                        </span>
                        {isCollection && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/25 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-600 dark:text-sky-300">
                            <FolderGit2 className="h-3 w-3" />
                            <span>
                              {item.sourceFormat === 'http'
                                ? t('import.batch.typeCollectionHttp')
                                : item.sourceFormat === 'openapi'
                                  ? t('import.batch.typeCollectionOpenApi')
                                  : t('import.batch.typeCollection')}
                            </span>
                          </span>
                        )}
                        {isEnvironment && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-300">
                            <Globe className="h-3 w-3" />
                            <span>
                              {item.sourceFormat === 'http-env'
                                ? t('import.batch.typeHttpEnv')
                                : item.sourceFormat === 'openapi'
                                  ? t('import.batch.typeOpenApiEnv')
                                  : t('import.batch.typeEnvironment')}
                            </span>
                          </span>
                        )}
                        {isPerfReport && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-300">
                            <Flame className="h-3 w-3" />
                            <span>{t('import.batch.typePerfReport')}</span>
                          </span>
                        )}
                        {isFuncReport && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-teal-500/25 bg-teal-500/10 px-2 py-0.5 text-[10px] font-semibold text-teal-600 dark:text-teal-300">
                            <Play className="h-3 w-3" />
                            <span>{t('import.batch.typeFuncReport')}</span>
                          </span>
                        )}
                        {isChainReport && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/25 bg-violet-500/10 px-2 py-0.5 text-[10px] font-semibold text-violet-600 dark:text-violet-300">
                            <Play className="h-3 w-3" />
                            <span>{t('import.batch.typeChainReport')}</span>
                          </span>
                        )}
                        {item.type === 'invalid' && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/25 bg-rose-500/10 px-2 py-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-300">
                            <AlertCircle className="h-3 w-3" />
                            <span>{t('import.batch.typeInvalid')}</span>
                          </span>
                        )}
                        {item.outcome === 'imported' && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>{t('import.batch.statusImported')}</span>
                          </span>
                        )}
                        {item.outcome === 'skipped' && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-zinc-500/30 bg-zinc-500/10 px-2 py-0.5 text-[10px] font-semibold text-zinc-400">
                            <SkipForward className="h-3 w-3" />
                            <span>{t('import.batch.statusSkipped')}</span>
                          </span>
                        )}
                        {item.hasConflict && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-300">
                            <AlertTriangle className="h-3 w-3" />
                            <span>{t('import.batch.statusAlreadyExists')}</span>
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-tx-muted">
                        {item.itemCountLabel && <span>{item.itemCountLabel}</span>}
                        {typeof item.skippedExamplesCount === 'number' && item.skippedExamplesCount > 0 && (
                          <span
                            className="text-amber-600 dark:text-amber-400"
                            title={item.skippedExamplesReasons?.join('; ')}
                          >
                            {item.skippedExamplesCount === 1
                              ? t('import.batch.skippedExampleSingle', { count: item.skippedExamplesCount })
                              : t('import.batch.skippedExamplePlural', { count: item.skippedExamplesCount })}
                          </span>
                        )}
                        {item.importWarnings && item.importWarnings.length > 0 && (
                          <span
                            className="text-amber-600 dark:text-amber-400"
                            title={item.importWarnings.join('\n')}
                          >
                            {item.importWarnings.length === 1
                              ? t('import.batch.warningSingle', { count: item.importWarnings.length })
                              : t('import.batch.warningPlural', { count: item.importWarnings.length })}
                          </span>
                        )}
                        {item.filename !== item.name && (
                          <span className="truncate font-mono text-[10px] text-tx-faint">
                            {item.filename}
                          </span>
                        )}
                      </div>

                      {item.error && (
                        <div className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">
                          {item.error}
                        </div>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>

            {batchSummary.selectedConflicts > 0 && (
              <p className="mt-2.5 text-[11px] text-amber-600 dark:text-amber-400">
                {t('import.batch.conflictsHint')}
              </p>
            )}

            {/* Alerts */}
            {errorMsg && (
              <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-600 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            {/* Footer Actions */}
            <div className="mt-6 flex items-center justify-between gap-2.5">
              <button
                type="button"
                disabled={isImporting}
                onClick={onBackOrCancel}
                className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium text-tx-muted hover:bg-hover hover:text-tx-primary transition disabled:opacity-50"
              >
                {!openedFromInitialFiles && <ArrowLeft className="h-3.5 w-3.5" />}
                <span>{openedFromInitialFiles ? t('common.actions.cancel') : t('import.conflict.backButton')}</span>
              </button>

              <button
                type="button"
                onClick={handleImportBatch}
                disabled={isImporting || batchSummary.selected === 0}
                className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-5 py-2 text-xs font-semibold text-white shadow-lg shadow-sky-500/20 hover:from-sky-400 hover:to-blue-500 active:scale-95 transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isImporting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>{t('import.batch.importingAndSyncing')}</span>
                  </>
                ) : (
                  <>
                    <Upload className="h-3.5 w-3.5" />
                    <span>{t('import.batch.importSelectedCount', { count: batchSummary.selected })}</span>
                  </>
                )}
              </button>
            </div>
          </div>
  );
};
