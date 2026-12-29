/**
 * Setup header bar component for the Performance, Functional, and Chained runner tab.
 *
 * @author Yusuf F. Adiputera
 */

import React from 'react';
import { Check, Flame, History, Link2, Play, Save } from 'lucide-react';
import { t } from '../../i18n';
import type {
  ChainedRunReport,
  CloudReportKind,
  FunctionalRunReport,
  MergedReportHistoryItem,
  OpenPerformanceTab,
  PerformanceRunReport,
  PerformanceSubMode,
  RunnerMode,
} from '../../types/api';

/**
 * Props for `RunnerSetupHeaderBar`.
 */
export interface RunnerSetupHeaderBarProps {
  tab: OpenPerformanceTab;
  runnerMode: RunnerMode;
  performanceSubMode: PerformanceSubMode;
  isChainedMode: boolean;
  isFunctionalMode: boolean;
  isSavedChainTab: boolean;
  isThisTabRunning: boolean;
  isAnotherRunActive: boolean;
  activeConfigValidationError: string | null;
  platformId: string;
  maxVUs: number;
  isSavingAsChain: boolean;
  saveAsChainName: string;
  chainSaveFeedback: string | null;
  loadingCloudReportId: string | null;
  mergedChainHistoryItems: MergedReportHistoryItem<ChainedRunReport>[];
  mergedFuncHistoryItems: MergedReportHistoryItem<FunctionalRunReport>[];
  mergedPerfHistoryItems: MergedReportHistoryItem<PerformanceRunReport>[];
  onSwitchRunnerMode: (nextMode: RunnerMode) => void;
  onSetIsSavingAsChain: (open: boolean) => void;
  onSetSaveAsChainName: (name: string) => void;
  onSaveChainToLibrary: (explicitName?: string) => void;
  onOpenLatestReport: (
    kind: CloudReportKind,
    item: MergedReportHistoryItem<PerformanceRunReport | FunctionalRunReport | ChainedRunReport>,
  ) => void;
  onStartPrimaryRun: () => void;
}

/**
 * Renders the top bar with runner mode switcher, save-chain controls, latest report button, and Run CTA.
 *
 * @param props Active tab metadata, history summaries, and event handlers.
 * @return Setup header bar element.
 */
export const RunnerSetupHeaderBar: React.FC<RunnerSetupHeaderBarProps> = ({
  tab,
  performanceSubMode,
  isChainedMode,
  isFunctionalMode,
  isSavedChainTab,
  isThisTabRunning,
  isAnotherRunActive,
  activeConfigValidationError,
  platformId,
  maxVUs,
  isSavingAsChain,
  saveAsChainName,
  chainSaveFeedback,
  loadingCloudReportId,
  mergedChainHistoryItems,
  mergedFuncHistoryItems,
  mergedPerfHistoryItems,
  onSwitchRunnerMode,
  onSetIsSavingAsChain,
  onSetSaveAsChainName,
  onSaveChainToLibrary,
  onOpenLatestReport,
  onStartPrimaryRun,
}) => {
  return (
    <div
      data-pembuat="yusuf-adiputera"
      className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface px-4 py-2.5 shrink-0"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
            isChainedMode
              ? 'bg-violet-500/15 text-violet-500 border-violet-500/25'
              : isFunctionalMode
                ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/25'
                : 'bg-amber-500/15 text-amber-500 border-amber-500/25'
          }`}
        >
          {isChainedMode ? (
            <Link2 className="h-4 w-4" />
          ) : isFunctionalMode ? (
            <Play className="h-3.5 w-3.5 fill-current" />
          ) : (
            <Flame className="h-4 w-4" />
          )}
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-sm font-bold text-tx-primary">{tab.title}</h2>
            {isSavedChainTab ? (
              <span className="rounded-md bg-violet-500/15 px-2 py-0.5 text-[11px] font-semibold text-violet-600 dark:text-violet-300">
                {t('runner.tab.savedChainBadge')}
              </span>
            ) : (
              <div className="flex rounded-lg border border-line bg-element p-0.5 text-[11px]">
                <button
                  type="button"
                  disabled={isThisTabRunning}
                  onClick={() => onSwitchRunnerMode('functional')}
                  className={`rounded-md px-2 py-0.5 font-semibold transition ${
                    isFunctionalMode
                      ? 'bg-emerald-500 text-white shadow-xs'
                      : 'text-tx-muted hover:text-tx-primary'
                  }`}
                >
                  {t('runner.tab.kindFunctional')}
                </button>
                <button
                  type="button"
                  disabled={isThisTabRunning}
                  onClick={() => onSwitchRunnerMode('chained')}
                  className={`rounded-md px-2 py-0.5 font-semibold transition ${
                    isChainedMode
                      ? 'bg-violet-600 text-white shadow-xs'
                      : 'text-tx-muted hover:text-tx-primary'
                  }`}
                >
                  {t('runner.tab.kindChained')}
                </button>
                <button
                  type="button"
                  disabled={isThisTabRunning}
                  onClick={() => onSwitchRunnerMode('performance')}
                  className={`rounded-md px-2 py-0.5 font-semibold transition ${
                    !isFunctionalMode && !isChainedMode
                      ? 'bg-amber-500 text-white shadow-xs'
                      : 'text-tx-muted hover:text-tx-primary'
                  }`}
                >
                  {t('runner.tab.kindPerformance')}
                </button>
              </div>
            )}
          </div>
          <p className="text-[11px] text-tx-muted">
            {isChainedMode
              ? t('runner.tab.subtitleChained')
              : isFunctionalMode
                ? t('runner.tab.subtitleFunctional')
                : platformId === 'desktop'
                  ? t('runner.tab.subtitleDesktop')
                  : t('runner.tab.subtitleOther', {
                      runtime: platformId === 'android' || platformId === 'ios' ? t('runner.tab.runtimeMobile') : t('runner.tab.runtimeBrowser'),
                      maxVUs,
                    })}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {isChainedMode && (
          <>
            {isSavingAsChain ? (
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  autoFocus
                  value={saveAsChainName}
                  onChange={(e) => onSetSaveAsChainName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && saveAsChainName.trim()) {
                      onSaveChainToLibrary(saveAsChainName.trim());
                    } else if (e.key === 'Escape') {
                      onSetIsSavingAsChain(false);
                    }
                  }}
                  placeholder={t('runner.tab.chainNamePlaceholder')}
                  className="h-8 w-40 rounded-lg border border-violet-500 bg-card px-2 text-xs text-tx-primary focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!saveAsChainName.trim()}
                  onClick={() => onSaveChainToLibrary(saveAsChainName.trim())}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-violet-600 px-2.5 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-40"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>{t('runner.tab.saveButton')}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (tab.chainId) {
                    onSaveChainToLibrary();
                  } else {
                    onSetSaveAsChainName(tab.title.replace(/\s+—\s+(Chain|Runner|Performance)$/i, ''));
                    onSetIsSavingAsChain(true);
                  }
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-violet-500/35 bg-violet-500/10 px-3 text-xs font-semibold text-violet-700 dark:text-violet-300 hover:bg-violet-500/20 transition"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{tab.chainId ? (tab.chainDirty ? t('runner.tab.saveChainDirty') : t('runner.tab.saveChain')) : t('runner.tab.saveAsChain')}</span>
              </button>
            )}
            {chainSaveFeedback && (
              <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                {chainSaveFeedback}
              </span>
            )}
          </>
        )}

        {isChainedMode ? (
          mergedChainHistoryItems.length > 0 && (
            <button
              type="button"
              disabled={Boolean(loadingCloudReportId)}
              onClick={() => {
                const latest = mergedChainHistoryItems[0];
                if (latest) onOpenLatestReport('chained', latest);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary disabled:opacity-55 transition"
            >
              <History className="h-3.5 w-3.5 text-violet-500" />
              <span>
                {loadingCloudReportId && mergedChainHistoryItems[0]?.cloudReportId === loadingCloudReportId
                  ? t('runner.tab.loadingReport')
                  : t('runner.tab.lastReportCount', { count: mergedChainHistoryItems.length })}
              </span>
            </button>
          )
        ) : isFunctionalMode ? (
          mergedFuncHistoryItems.length > 0 && (
            <button
              type="button"
              disabled={Boolean(loadingCloudReportId)}
              onClick={() => {
                const latest = mergedFuncHistoryItems[0];
                if (latest) onOpenLatestReport('functional', latest);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary disabled:opacity-55 transition"
            >
              <History className="h-3.5 w-3.5 text-emerald-500" />
              <span>
                {loadingCloudReportId && mergedFuncHistoryItems[0]?.cloudReportId === loadingCloudReportId
                  ? t('runner.tab.loadingReport')
                  : t('runner.tab.lastReportCount', { count: mergedFuncHistoryItems.length })}
              </span>
            </button>
          )
        ) : (
          mergedPerfHistoryItems.length > 0 && (
            <button
              type="button"
              disabled={Boolean(loadingCloudReportId)}
              onClick={() => {
                const latest = mergedPerfHistoryItems[0];
                if (latest) onOpenLatestReport('performance', latest);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary disabled:opacity-55 transition"
            >
              <History className="h-3.5 w-3.5 text-sky-500" />
              <span>
                {loadingCloudReportId && mergedPerfHistoryItems[0]?.cloudReportId === loadingCloudReportId
                  ? t('runner.tab.loadingReport')
                  : t('runner.tab.lastReportCount', { count: mergedPerfHistoryItems.length })}
              </span>
            </button>
          )
        )}

        <button
          type="button"
          disabled={isAnotherRunActive || Boolean(activeConfigValidationError)}
          onClick={onStartPrimaryRun}
          className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-4 text-xs font-semibold text-white shadow-md disabled:opacity-45 disabled:cursor-not-allowed transition ${
            isChainedMode
              ? 'bg-gradient-to-r from-violet-600 to-indigo-600 shadow-violet-500/20 hover:from-violet-500 hover:to-indigo-500'
              : isFunctionalMode
                ? 'bg-gradient-to-r from-emerald-500 to-teal-600 shadow-emerald-500/20 hover:from-emerald-400 hover:to-teal-500'
                : 'bg-gradient-to-r from-amber-500 to-orange-600 shadow-amber-500/20 hover:from-amber-400 hover:to-orange-500'
          }`}
          title={
            isAnotherRunActive
              ? t('runner.tab.anotherRunActiveTitle')
              : activeConfigValidationError
                ? activeConfigValidationError
                : isChainedMode
                  ? t('runner.tab.runChainedTitle')
                  : isFunctionalMode
                    ? t('runner.tab.runFunctionalTitle')
                    : performanceSubMode === 'stress'
                      ? t('runner.tab.runStressTitle')
                      : t('runner.tab.runLoadTitle')
          }
        >
          <Play className="h-3.5 w-3.5 fill-current" />
          <span>
            {isChainedMode
              ? t('runner.tab.runChainLabel')
              : isFunctionalMode
                ? t('runner.tab.runCollectionLabel')
                : performanceSubMode === 'stress'
                  ? t('runner.tab.runStressLabel')
                  : t('runner.tab.runDefaultLabel')}
          </span>
        </button>
      </div>
    </div>
  );
};
