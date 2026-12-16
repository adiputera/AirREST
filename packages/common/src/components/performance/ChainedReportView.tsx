import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  Link2,
  Lock,
  Play,
  RefreshCw,
  Settings,
  SkipForward,
  Sparkles,
  Square,
  XCircle,
} from 'lucide-react';
import type {
  ChainedRunReport,
  ChainedStepResult,
  ChainVariableExtractor,
  Collection,
  FunctionalStepStatus,
  MergedReportHistoryItem,
  SavedChain,
} from '../../types/api';
import { isSensitiveVariableName, REDACTED_SECRET_LABEL } from '../../lib/chainExtractor';
import { t } from '../../i18n';
import { tRich } from '../../i18n/rich';
import { formatDateTimeOrFallback } from '../../lib/dateFormat';
import { getChainedCapturedExchange, getChainedSessionSecret } from '../../lib/chainSessionStore';
import { MethodBadge } from '../MethodBadge';
import { ScriptConsolePanel } from '../ScriptConsolePanel';
import { JsonPathPicker } from './JsonPathPicker';
import { SessionOnlyReportBanner } from './SessionOnlyReportBanner';
import {
  CloudReportSyncButton,
  type CloudReportViewSyncProps,
} from './CloudReportSyncControls';
import { tryPrettyBody } from './reportFormatHelpers';
import {
  ReportCommittedVarsBanners,
  ReportExportMenu,
  ReportHistoryMenu,
  ReportSyncErrorBanner,
} from './ReportToolbarMenus';
import {
  StepBodyBlock,
  StepHeadersBlock,
  StepTestsInspectorPanel,
} from './StepExchangeInspectorPanels';

interface ChainedReportViewProps {
  report: ChainedRunReport;
  recentReports: ChainedRunReport[];
  isAnotherRunActive: boolean;
  isSessionOnlyImported?: boolean;
  sessionOnlyReason?: string;
  availableCollections?: Collection[];
  availableChains?: SavedChain[];
  onStopRun: () => void;
  onRunAgain: () => void;
  onRunFromStep?: (stepId: string, sourceReportId: string) => void;
  onAddExtractorToStep?: (stepId: string, extractor: Omit<ChainVariableExtractor, 'id'>) => void;
  onBackToSetup: () => void;
  onSelectHistoryReport: (report: ChainedRunReport) => void;
  onDeleteHistoryReport: (reportId: string) => void;
  onExportHtml: (report: ChainedRunReport) => void;
  onExportJson: (report: ChainedRunReport) => void;
  onExportJunitXml?: (report: ChainedRunReport) => void;
  onExportMarkdown?: (report: ChainedRunReport) => void;
  onCopyMarkdown?: (report: ChainedRunReport) => void | Promise<void>;
  onShareReport?: (report: ChainedRunReport) => void;
  onImportReportFile?: () => void;
  onAttachToCollection?: (collection: Collection) => void;
  onAttachToChain?: (chain: SavedChain) => void;
  cloudSync?: CloudReportViewSyncProps<ChainedRunReport>;
  isReadOnlyCloudReport?: boolean;
  allScopeChainItems?: {
    items: MergedReportHistoryItem<ChainedRunReport>[];
    showAll: boolean;
    isLoading?: boolean;
    onToggleShowAll: () => void;
  };
}

type InspectorTab = 'variables' | 'response' | 'request' | 'tests' | 'console' | 'attempts';
type StepFilter = 'all' | FunctionalStepStatus;

export const ChainedReportView: React.FC<ChainedReportViewProps> = ({
  report,
  recentReports,
  isAnotherRunActive,
  isSessionOnlyImported = false,
  sessionOnlyReason,
  availableCollections = [],
  availableChains = [],
  onStopRun,
  onRunAgain,
  onRunFromStep,
  onAddExtractorToStep,
  onBackToSetup,
  onSelectHistoryReport,
  onDeleteHistoryReport,
  onExportHtml,
  onExportJson,
  onExportJunitXml,
  onExportMarkdown,
  onCopyMarkdown,
  onShareReport,
  onImportReportFile,
  onAttachToCollection,
  onAttachToChain,
  cloudSync,
  isReadOnlyCloudReport = false,
  allScopeChainItems,
}) => {
  const [selectedStepResultId, setSelectedStepResultId] = useState<string | null>(
    report.steps[0]?.id || null
  );
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('variables');
  const [responseSubView, setResponseSubView] = useState<'pretty' | 'picker'>('pretty');
  const [statusFilter, setStatusFilter] = useState<StepFilter>('all');
  const [iterFilter, setIterFilter] = useState<number | 'all'>('all');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, boolean>>({});

  const isRunning = report.status === 'running';
  const hasFailures =
    report.stepsFailed > 0 || report.stepsErrored > 0 || report.testsFailed > 0;

  const iterations = useMemo(() => {
    const s = new Set<number>();
    for (const step of report.steps) s.add(step.iteration);
    return Array.from(s).sort((a, b) => a - b);
  }, [report.steps]);

  const filteredSteps = useMemo(() => {
    return report.steps.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (iterFilter !== 'all' && s.iteration !== iterFilter) return false;
      return true;
    });
  }, [report.steps, statusFilter, iterFilter]);

  const selectedStep: ChainedStepResult | null = useMemo(() => {
    if (selectedStepResultId) {
      const match = report.steps.find((s) => s.id === selectedStepResultId);
      if (match) return match;
    }
    return filteredSteps[0] || report.steps[0] || null;
  }, [report.steps, filteredSteps, selectedStepResultId]);

  const capturedExchange = selectedStep?.hasCapturedExchange
    ? getChainedCapturedExchange(report.id, selectedStep.id)
    : undefined;

  const statusBadge = (() => {
    if (isRunning) {
      return {
        label: t('runner.reports.status.running'),
        cls: 'border-violet-500/35 bg-violet-500/15 text-violet-600 dark:text-violet-300',
      };
    }
    if (report.status === 'stopped') {
      return {
        label: t('runner.reports.status.stopped'),
        cls: 'border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-300',
      };
    }
    if (hasFailures || report.status === 'failed') {
      return {
        label: t('runner.reports.status.failed'),
        cls: 'border-rose-500/35 bg-rose-500/15 text-rose-600 dark:text-rose-300',
      };
    }
    if (report.stepsWarned > 0) {
      return {
        label: t('runner.reports.status.passedWarnings'),
        cls: 'border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-300',
      };
    }
    return {
      label: t('runner.reports.status.allPassed'),
      cls: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
    };
  })();

  const toggleReveal = (revealKey: string) => {
    setRevealedSecrets((prev) => ({ ...prev, [revealKey]: !prev[revealKey] }));
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-app">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line bg-surface px-4 py-2.5 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-violet-500/25 bg-violet-500/15 text-violet-500">
            <Link2 className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-sm font-bold text-tx-primary">{report.title}</h2>
              <span className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${statusBadge.cls}`}>
                {statusBadge.label}
              </span>
              <span className="rounded bg-violet-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-violet-600 dark:text-violet-300">
                {t('runner.tab.kindChained')}
              </span>
              {report.runScope && report.runScope.mode !== 'all' && (
                <span className="rounded bg-element px-1.5 py-0.5 text-[10px] text-tx-muted">
                  {report.runScope.mode === 'up_to'
                    ? t('runner.reports.chained.partialUpTo')
                    : t('runner.reports.chained.partialFrom')}
                </span>
              )}
            </div>
            <p className="text-[11px] text-tx-muted">
              {t('runner.reports.chained.subtitle', {
                passed: report.stepsPassed,
                total: report.totalStepsExecuted,
                sec: (report.durationMs / 1000).toFixed(2),
                startedAt: formatDateTimeOrFallback(report.startedAt, ''),
              })}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isRunning ? (
            <button
              type="button"
              onClick={onStopRun}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-500 transition"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>{t('runner.reports.common.stopRun')}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={isAnotherRunActive || isReadOnlyCloudReport || isSessionOnlyImported}
                onClick={onRunAgain}
                title={
                  isSessionOnlyImported
                    ? t('runner.reports.chained.attachToRerunTitle')
                    : isReadOnlyCloudReport
                      ? t('runner.reports.chained.readOnlyCloudTitle')
                      : undefined
                }
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-violet-600 px-3 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-45 disabled:cursor-not-allowed transition"
              >
                <Play className="h-3 w-3 fill-current" />
                <span>{t('runner.reports.common.runAgain')}</span>
              </button>

              <button
                type="button"
                disabled={isSessionOnlyImported}
                onClick={onBackToSetup}
                title={
                  isSessionOnlyImported
                    ? t('runner.reports.chained.attachToConfigureTitle')
                    : isReadOnlyCloudReport
                      ? t('runner.reports.chained.backToActiveChainTitle')
                      : t('runner.reports.chained.backToEditorTitle')
                }
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary disabled:opacity-45 disabled:cursor-not-allowed transition"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>
                  {isReadOnlyCloudReport
                    ? t('runner.reports.chained.backToSetup')
                    : t('runner.reports.chained.editChain')}
                </span>
              </button>

              {cloudSync && !isSessionOnlyImported && (
                <CloudReportSyncButton
                  visible={cloudSync.cloudFeatureVisible && cloudSync.cloudMode}
                  isSynced={cloudSync.isSynced}
                  isSyncing={cloudSync.isSyncing}
                  canSync={cloudSync.canSync}
                  disabledReason={cloudSync.syncDisabledReason}
                  syncedByName={cloudSync.syncedByName}
                  syncedAt={cloudSync.syncedAt}
                  onSync={cloudSync.onSyncToCloud}
                />
              )}

              {/* History Dropdown */}
              {((cloudSync
                ? cloudSync.historyItems.length > 0 || (cloudSync.cloudFeatureVisible && cloudSync.cloudMode)
                : recentReports.length > 0) ||
                Boolean(onImportReportFile)) && (
                <ReportHistoryMenu
                  open={historyOpen}
                  onToggle={() => {
                    setHistoryOpen((p) => !p);
                    setExportOpen(false);
                  }}
                  onClose={() => setHistoryOpen(false)}
                  buttonLabel={t('runner.reports.chained.historyButton', {
                    count: cloudSync ? cloudSync.historyItems.length : recentReports.length,
                  })}
                  historyIconClass="h-3.5 w-3.5 text-violet-500"
                  dropdownBgClass="bg-card"
                  dropdownTitle={t('runner.reports.chained.historyTitle')}
                  accentBgClass="bg-violet-500/10 text-tx-primary"
                  localRowActiveClass="bg-violet-500/10"
                  importLabel={t('runner.reports.chained.importLabel')}
                  importButtonClassName="mb-1.5 flex w-full items-center gap-2 rounded-lg border border-dashed border-violet-500/35 bg-violet-500/5 px-2.5 py-2 text-left text-xs font-medium text-violet-600 dark:text-violet-300 hover:bg-violet-500/15 transition"
                  deleteButtonTitle={t('runner.reports.chained.deleteHistoryTitle')}
                  cloudSync={cloudSync}
                  recentReports={recentReports}
                  activeReportId={report.id}
                  onSelectHistoryReport={onSelectHistoryReport}
                  onDeleteHistoryReport={onDeleteHistoryReport}
                  onImportReportFile={onImportReportFile}
                  renderCloudTitle={(item) => {
                    const summary = item.localReport || item.cloudMeta?.summary_json;
                    const passed = summary?.stepsPassed ?? 0;
                    const total = summary?.totalStepsExecuted ?? 0;
                    return `${item.title || `${item.status.toUpperCase()} • ${passed}/${total}`}`;
                  }}
                  renderCloudSubtitle={(item) => {
                    const summary = item.localReport || item.cloudMeta?.summary_json;
                    const passed = Number(summary?.stepsPassed ?? 0);
                    const total = Number(summary?.totalStepsExecuted ?? 0);
                    return t('runner.reports.chained.historyCloudSubtitle', {
                      status: item.status.toUpperCase(),
                      passed,
                      total,
                      startedAt: formatDateTimeOrFallback(item.startedAt, ''),
                    });
                  }}
                  extraCloudSection={
                    allScopeChainItems
                      ? {
                          showAll: allScopeChainItems.showAll,
                          onToggleShowAll: allScopeChainItems.onToggleShowAll,
                          items: allScopeChainItems.items,
                          isLoading: allScopeChainItems.isLoading,
                        }
                      : undefined
                  }
                  renderLocalRowBody={(r) => (
                    <>
                      <div className="truncate font-semibold text-tx-primary">
                        {t('runner.reports.chained.historyRowSummary', {
                          status: r.status.toUpperCase(),
                          passed: r.stepsPassed,
                          total: r.totalStepsExecuted,
                        })}
                      </div>
                      <div className="text-[10px] text-tx-muted">
                        {formatDateTimeOrFallback(r.startedAt, '')}
                      </div>
                    </>
                  )}
                />
              )}

              {/* Export Dropdown */}
              <ReportExportMenu
                open={exportOpen}
                onToggle={() => {
                  setExportOpen((p) => !p);
                  setHistoryOpen(false);
                }}
                onClose={() => setExportOpen(false)}
                onShareReport={onShareReport ? () => onShareReport(report) : undefined}
                onExportHtml={() => onExportHtml(report)}
                onExportJson={() => onExportJson(report)}
                onExportJunitXml={onExportJunitXml ? () => onExportJunitXml(report) : undefined}
                onExportMarkdown={onExportMarkdown ? () => onExportMarkdown(report) : undefined}
                onCopyMarkdown={onCopyMarkdown ? () => onCopyMarkdown(report) : undefined}
              />
            </>
          )}
        </div>
      </div>

      {isSessionOnlyImported && (
        <div className="px-4 pt-3 shrink-0">
          <SessionOnlyReportBanner
            reason={sessionOnlyReason}
            availableCollections={availableCollections}
            onAttachToCollection={onAttachToCollection}
            availableChains={availableChains}
            onAttachToChain={onAttachToChain}
          />
        </div>
      )}

      {/* Sync Error Banner */}
      <ReportSyncErrorBanner
        syncError={cloudSync?.syncError}
        onDismiss={cloudSync?.onDismissSyncError}
      />

      {/* Summary Banner / Early Exit / Stop Reason */}
      {report.earlyExitReason && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-lg border border-sky-500/35 bg-sky-500/10 px-3 py-2 text-xs text-sky-700 dark:text-sky-300 shrink-0">
          <Info className="h-4 w-4 shrink-0" />
          <span>{report.earlyExitReason}</span>
        </div>
      )}
      {report.stopReason && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300 shrink-0">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{report.stopReason}</span>
        </div>
      )}
      <ReportCommittedVarsBanners
        updatedEnvVars={report.updatedEnvVars}
        updatedCollectionVars={report.updatedCollectionVars}
        envLabel={t('runner.reports.chained.committedEnv')}
        collectionLabel={t('runner.reports.chained.committedCol')}
        className="mx-4 mt-2 flex items-center gap-2 rounded-lg border px-3 py-1.5 text-[11px] shrink-0"
      />

      {/* Split Pane: Timeline Left, Inspector Right */}
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-12">
        {/* Left: Step Timeline */}
        <div className="flex flex-col border-b border-line p-3 lg:col-span-5 lg:border-r lg:border-b-0 overflow-hidden">
          <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[11px]">
            {(
              [
                { id: 'all', labelKey: 'runner.reports.chained.filterStatusAll' },
                { id: 'passed', labelKey: 'runner.reports.chained.filterStatusPassed' },
                { id: 'failed', labelKey: 'runner.reports.chained.filterStatusFailed' },
                { id: 'error', labelKey: 'runner.reports.chained.filterStatusError' },
                { id: 'skipped', labelKey: 'runner.reports.chained.filterStatusSkipped' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`rounded-md px-2 py-0.5 font-semibold transition ${
                  statusFilter === f.id
                    ? 'bg-violet-600 text-white'
                    : 'bg-element text-tx-muted hover:text-tx-primary'
                }`}
              >
                {t(f.labelKey)}
              </button>
            ))}
            {iterations.length > 1 && (
              <select
                value={iterFilter}
                onChange={(e) => setIterFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                className="ml-auto h-6 rounded border border-line bg-element px-1.5 text-[11px]"
              >
                <option value="all">{t('runner.reports.common.allIterations')}</option>
                {iterations.map((n) => (
                  <option key={n} value={n}>
                    {t('runner.reports.chained.iterShort', { n })}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
            {filteredSteps.map((step) => {
              const isSelected = selectedStep?.id === step.id;
              const StatusIcon =
                step.status === 'passed'
                  ? CheckCircle2
                  : step.status === 'warning'
                    ? AlertTriangle
                    : step.status === 'skipped'
                      ? SkipForward
                      : XCircle;
              const statusColor =
                step.status === 'passed'
                  ? 'text-emerald-500'
                  : step.status === 'warning'
                    ? 'text-amber-500'
                    : step.status === 'skipped'
                      ? 'text-tx-faint'
                      : 'text-rose-500';

              return (
                <div
                  key={step.id}
                  onClick={() => setSelectedStepResultId(step.id)}
                  className={`cursor-pointer rounded-xl border p-2.5 text-xs transition ${
                    isSelected
                      ? 'border-violet-500 bg-violet-500/10'
                      : 'border-line bg-card hover:border-line-strong'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <StatusIcon className={`h-4 w-4 shrink-0 ${statusColor}`} />
                    <MethodBadge method={step.method} size="sm" />
                    <span className="min-w-0 flex-1 truncate font-semibold text-tx-primary">{step.name}</span>
                    {(step.attempts ?? 1) > 1 && (
                      <span
                        className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-700 dark:text-amber-300 shrink-0"
                        title={
                          step.totalAttemptDurationMs
                            ? t('runner.reports.chained.attemptsWithDuration', {
                                attempts: step.attempts ?? 1,
                                sec: (step.totalAttemptDurationMs / 1000).toFixed(2),
                              })
                            : t('runner.reports.chained.attemptsCount', { attempts: step.attempts ?? 1 })
                        }
                      >
                        <RefreshCw className="h-2.5 w-2.5" />
                        <span>{t('runner.reports.chained.attemptsCount', { attempts: step.attempts ?? 1 })}</span>
                      </span>
                    )}
                    {step.httpStatus > 0 && (
                      <span className="font-mono text-[11px] font-semibold text-tx-secondary">
                        {step.httpStatus}
                      </span>
                    )}
                    <span className="font-mono text-[10px] text-tx-muted">{step.timeMs}ms</span>
                  </div>

                  {step.status === 'skipped' && step.skippedReason && (
                    <div className="mt-1 truncate pl-5 text-[10px] text-sky-600 dark:text-sky-300" title={step.skippedReason}>
                      {step.skippedReason}
                    </div>
                  )}

                  {step.extractedOutputs.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1 pl-5">
                      {step.extractedOutputs.map((out, idx) => (
                        <span
                          key={`${step.id}-out-${idx}`}
                          className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 font-mono text-[10px] ${
                            out.matched
                              ? 'border-violet-500/35 bg-violet-500/10 text-violet-700 dark:text-violet-300'
                              : 'border-rose-500/35 bg-rose-500/10 text-rose-600 dark:text-rose-300'
                          }`}
                        >
                          {out.isSecret && <Lock className="h-2.5 w-2.5 text-amber-500" />}
                          <span>
                            {out.key}={out.matched ? out.value : t('runner.reports.chained.missingOutput')}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}

                  {step.errorMessage && (
                    <div className="mt-1 truncate pl-5 text-[10px] text-rose-600 dark:text-rose-300">
                      {step.errorMessage}
                    </div>
                  )}

                  {!isRunning && !isReadOnlyCloudReport && onRunFromStep && (
                    <div className="mt-1.5 pl-5">
                      <button
                        type="button"
                        disabled={isAnotherRunActive}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRunFromStep(step.stepId, report.id);
                        }}
                        className="inline-flex items-center gap-1 rounded border border-line bg-element px-1.5 py-0.5 text-[10px] font-medium text-tx-secondary hover:border-violet-500/50 hover:text-violet-600 dark:hover:text-violet-300 disabled:opacity-40"
                      >
                        <SkipForward className="h-2.5 w-2.5" />
                        <span>{t('runner.reports.chained.runFromHere')}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Step Inspector */}
        <div className="flex flex-col overflow-hidden p-3 lg:col-span-7">
          {!selectedStep ? (
            <div className="flex h-full items-center justify-center text-xs text-tx-muted">
              {t('runner.reports.chained.selectStepPrompt')}
            </div>
          ) : (
            <>
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <MethodBadge method={selectedStep.method} size="sm" />
                    <span className="truncate text-sm font-bold text-tx-primary">{selectedStep.name}</span>
                  </div>
                  <div className="truncate font-mono text-[11px] text-tx-muted">{selectedStep.url}</div>
                </div>
                <div className="flex rounded-lg border border-line bg-element p-0.5 text-[11px]">
                  {(
                    [
                      { id: 'variables', label: t('runner.reports.chained.tabVariables') },
                      { id: 'response', label: t('runner.reports.functional.tabResponse') },
                      { id: 'request', label: t('runner.reports.functional.tabRequest') },
                      { id: 'tests', label: t('runner.reports.functional.tabTests', { count: selectedStep.testResults.length }) },
                      ...(capturedExchange?.scriptLogs && capturedExchange.scriptLogs.length > 0
                        ? [{ id: 'console' as InspectorTab, label: t('runner.reports.functional.tabConsole', { count: capturedExchange.scriptLogs.length }) }]
                        : []),
                      ...((selectedStep.attemptHistory?.length ?? 0) > 1
                        ? [{ id: 'attempts' as InspectorTab, label: t('runner.reports.chained.tabAttempts', { count: selectedStep.attemptHistory!.length }) }]
                        : []),
                    ] as Array<{ id: InspectorTab; label: string }>
                  ).map((tabItem) => {
                    const effectiveTab: InspectorTab =
                      (inspectorTab === 'attempts' && (selectedStep.attemptHistory?.length ?? 0) <= 1) ||
                      (inspectorTab === 'console' && !(capturedExchange?.scriptLogs && capturedExchange.scriptLogs.length > 0))
                        ? 'variables'
                        : inspectorTab;
                    return (
                      <button
                        key={tabItem.id}
                        type="button"
                        onClick={() => setInspectorTab(tabItem.id)}
                        className={`rounded-md px-2.5 py-1 font-semibold transition ${
                          effectiveTab === tabItem.id
                            ? 'bg-card text-tx-primary shadow-xs'
                            : 'text-tx-muted hover:text-tx-primary'
                        }`}
                      >
                        {tabItem.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto space-y-3 pr-1 text-xs">
                {(inspectorTab === 'variables' ||
                  (inspectorTab === 'attempts' && (selectedStep.attemptHistory?.length ?? 0) <= 1)) && (
                  <>
                    {/* Resolved Inputs */}
                    <div className="rounded-xl border border-line bg-card p-3">
                      <div className="mb-2 font-semibold text-tx-primary">
                        {t('runner.reports.chained.resolvedInputsHeading', { count: selectedStep.resolvedInputs.length })}
                      </div>
                      {selectedStep.resolvedInputs.length === 0 ? (
                        <div className="text-[11px] text-tx-muted">{t('runner.reports.chained.noResolvedInputs')}</div>
                      ) : (
                        <div className="space-y-1.5">
                          {selectedStep.resolvedInputs.map((inp, idx) => {
                            const revealKey = `in:${selectedStep.id}:${inp.key}`;
                            const rawSecret = inp.isSecret
                              ? getChainedSessionSecret(report.id, selectedStep.id, inp.key)
                              : undefined;
                            const isRevealed = Boolean(revealedSecrets[revealKey] && rawSecret);
                            return (
                              <div
                                key={`${inp.key}-${idx}`}
                                className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-element/40 px-2.5 py-1.5 font-mono text-[11px]"
                              >
                                <span className="font-semibold text-sky-600 dark:text-sky-300">
                                  {'{{'}
                                  {inp.key}
                                  {'}}'}
                                </span>
                                <span className="rounded bg-card px-1.5 py-0.5 text-[10px] text-tx-muted">
                                  {inp.unresolved ? t('runner.reports.chained.unresolvedBadge') : inp.source}
                                </span>
                                <span
                                  className={`min-w-0 flex-1 break-all ${
                                    inp.unresolved ? 'text-amber-600 dark:text-amber-300' : 'text-tx-primary'
                                  }`}
                                >
                                  {inp.unresolved
                                    ? t('runner.reports.chained.unresolvedValue')
                                    : isRevealed
                                      ? rawSecret
                                      : inp.value}
                                </span>
                                {inp.isSecret && rawSecret && (
                                  <button
                                    type="button"
                                    onClick={() => toggleReveal(revealKey)}
                                    className="rounded p-1 text-tx-muted hover:bg-hover hover:text-tx-primary"
                                    title={
                                      isRevealed
                                        ? t('runner.reports.chained.hideSecretTitle')
                                        : t('runner.reports.chained.revealSecretTitle')
                                    }
                                  >
                                    {isRevealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Extracted Outputs */}
                    <div className="rounded-xl border border-line bg-card p-3">
                      <div className="mb-2 font-semibold text-tx-primary">
                        {t('runner.reports.chained.extractedOutputsHeading', { count: selectedStep.extractedOutputs.length })}
                      </div>
                      {selectedStep.extractedOutputs.length === 0 ? (
                        <div className="text-[11px] text-tx-muted">
                          {tRich('runner.reports.chained.noExtractedOutputs', undefined, {
                            resp: (content) => <strong>{content}</strong>,
                            pick: (content) => <strong>{content}</strong>,
                          })}
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {selectedStep.extractedOutputs.map((out, idx) => {
                            const revealKey = `out:${selectedStep.id}:${out.key}:${idx}`;
                            const rawSecret = out.isSecret
                              ? getChainedSessionSecret(report.id, selectedStep.id, out.key)
                              : undefined;
                            const isRevealed = Boolean(revealedSecrets[revealKey] && rawSecret);
                            return (
                              <div
                                key={`${out.key}-${idx}`}
                                className={`flex flex-wrap items-center gap-2 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] ${
                                  out.matched
                                    ? 'border-violet-500/30 bg-violet-500/5'
                                    : 'border-rose-500/35 bg-rose-500/10'
                                }`}
                              >
                                <span className="inline-flex items-center gap-1 font-semibold text-violet-600 dark:text-violet-300">
                                  {out.isSecret && <Lock className="h-3 w-3 text-amber-500" />}
                                  {'{{'}
                                  {out.key}
                                  {'}}'}
                                </span>
                                {out.expression && (
                                  <span className="rounded bg-card px-1.5 py-0.5 text-[10px] text-tx-muted">
                                    {out.extractorSource}: {out.expression}
                                  </span>
                                )}
                                <span className="min-w-0 flex-1 break-all text-tx-primary">
                                  {out.matched
                                    ? isRevealed
                                      ? rawSecret
                                      : out.value
                                    : out.error || t('runner.reports.chained.outputNotFound')}
                                </span>
                                {out.isSecret && rawSecret && (
                                  <button
                                    type="button"
                                    onClick={() => toggleReveal(revealKey)}
                                    className="rounded p-1 text-tx-muted hover:bg-hover hover:text-tx-primary"
                                    title={
                                      isRevealed
                                        ? t('runner.reports.chained.hideSecretTitle')
                                        : t('runner.reports.chained.revealSecretTitle')
                                    }
                                  >
                                    {isRevealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </>
                )}

                {inspectorTab === 'response' && (
                  <>
                    {!capturedExchange ? (
                      <div className="rounded-xl border border-line bg-card p-4 text-tx-muted">
                        {tRich('runner.reports.chained.responseNotRetained', undefined, {
                          persist: (content) => <strong>{content}</strong>,
                        })}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex rounded-lg border border-line bg-element p-0.5 text-[11px]">
                            <button
                              type="button"
                              onClick={() => setResponseSubView('pretty')}
                              className={`rounded-md px-2.5 py-1 font-semibold ${
                                responseSubView === 'pretty' ? 'bg-card text-tx-primary' : 'text-tx-muted'
                              }`}
                            >
                              {t('runner.reports.chained.prettyBody')}
                            </button>
                            {onAddExtractorToStep && !isReadOnlyCloudReport && (
                              <button
                                type="button"
                                onClick={() => setResponseSubView('picker')}
                                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold ${
                                  responseSubView === 'picker'
                                    ? 'bg-violet-600 text-white'
                                    : 'text-violet-600 dark:text-violet-300'
                                }`}
                              >
                                <Sparkles className="h-3 w-3" />
                                <span>{t('runner.reports.chained.pickJsonField')}</span>
                              </button>
                            )}
                          </div>
                          <span className="font-mono text-[11px] text-tx-muted">
                            {t('runner.reports.chained.responseMeta', {
                              status: selectedStep.httpStatus,
                              bytes: selectedStep.sizeBytes,
                            })}
                          </span>
                        </div>

                        {responseSubView === 'picker' && onAddExtractorToStep ? (
                          <JsonPathPicker
                            rawJson={capturedExchange.responseBody}
                            onAddExtractor={(ext) => onAddExtractorToStep(selectedStep.stepId, ext)}
                          />
                        ) : (
                          <pre className="max-h-96 overflow-auto rounded-xl border border-line bg-card p-3 font-mono text-[11px] text-tx-primary whitespace-pre-wrap break-words">
                            {tryPrettyBody(
                              capturedExchange.responseBody || t('runner.reports.chained.emptyResponseFallback')
                            )}
                          </pre>
                        )}

                        <StepHeadersBlock
                          title={t('runner.reports.common.responseHeadersTitle')}
                          headers={capturedExchange.responseHeaders || {}}
                          layout="list"
                          formatValue={(k, v) =>
                            isSensitiveVariableName(k) ? REDACTED_SECRET_LABEL : v
                          }
                        />
                      </div>
                    )}
                  </>
                )}

                {inspectorTab === 'request' && (
                  <>
                    {!capturedExchange ? (
                      <div className="rounded-xl border border-line bg-card p-4 text-tx-muted">
                        {t('runner.reports.chained.requestNotRetained')}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <StepHeadersBlock
                          title={t('runner.reports.common.requestHeadersTitle')}
                          headers={capturedExchange.requestHeaders || {}}
                          layout="list"
                          formatValue={(k, v) =>
                            isSensitiveVariableName(k) ? REDACTED_SECRET_LABEL : v
                          }
                        />
                        {capturedExchange.requestBody && (
                          <StepBodyBlock
                            title={t('runner.reports.common.requestBodyTitle')}
                            body={capturedExchange.requestBody}
                            variant="card"
                          />
                        )}
                      </div>
                    )}
                  </>
                )}

                {inspectorTab === 'tests' && (
                  <StepTestsInspectorPanel
                    scriptErrorText={
                      selectedStep.scriptError
                        ? `[${selectedStep.scriptErrorStage}] ${selectedStep.scriptError}`
                        : undefined
                    }
                    testResults={selectedStep.testResults}
                    emptyMessage={t('runner.reports.chained.noAssertions')}
                    variant="chained"
                  />
                )}

                {inspectorTab === 'console' && capturedExchange?.scriptLogs && capturedExchange.scriptLogs.length > 0 && (
                  <ScriptConsolePanel logs={capturedExchange.scriptLogs} compact />
                )}

                {inspectorTab === 'attempts' && selectedStep.attemptHistory && selectedStep.attemptHistory.length > 1 && (
                  <div className="rounded-xl border border-line bg-card p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-tx-primary">
                        {t('runner.reports.chained.attemptHistoryTitle', {
                          count: selectedStep.attemptHistory.length,
                        })}
                      </span>
                      {selectedStep.totalAttemptDurationMs !== undefined && (
                        <span className="font-mono text-[11px] text-tx-muted">
                          {t('runner.reports.chained.attemptHistoryTotal', {
                            sec: (selectedStep.totalAttemptDurationMs / 1000).toFixed(2),
                          })}
                        </span>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      {selectedStep.attemptHistory.map((att) => {
                        const pillCls =
                          att.outcome === 'passed'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                            : att.outcome === 'retrying'
                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              : 'bg-rose-500/15 text-rose-600 dark:text-rose-300';
                        return (
                          <div
                            key={att.attempt}
                            className="rounded-lg border border-line bg-element/40 px-2.5 py-2 text-[11px]"
                          >
                            <div className="flex flex-wrap items-center gap-2 font-mono">
                              <span className="font-bold text-tx-primary">#{att.attempt}</span>
                              <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${pillCls}`}>
                                {att.outcome.replace('_', ' ')}
                              </span>
                              <span className="text-tx-secondary">
                                {t('runner.reports.chained.attemptHttp', { status: att.httpStatus || '-' })}
                              </span>
                              <span className="text-tx-muted">{att.timeMs}ms</span>
                              {att.delayBeforeNextMs !== undefined && (
                                <span className="ml-auto text-[10px] text-tx-faint">
                                  {t('runner.reports.chained.attemptWaited', { ms: att.delayBeforeNextMs })}
                                </span>
                              )}
                            </div>
                            {att.reason && (
                              <div className="mt-1 font-mono text-[10px] text-tx-muted break-words">
                                {att.reason}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
