import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Info,
  Play,
  RotateCcw,
  Search,
  Settings,
  Square,
  X,
  XCircle,
} from 'lucide-react';
import type {
  Collection,
  FunctionalRunReport,
  FunctionalStepResult,
  FunctionalStepStatus,
} from '../../types/api';
import { t } from '../../i18n';
import { tRich } from '../../i18n/rich';
import { getFunctionalCapturedExchange } from '../../lib/functionalSessionStore';
import { formatDateTimeOrFallback } from '../../lib/dateFormat';
import { MethodBadge } from '../MethodBadge';
import { ScriptConsolePanel } from '../ScriptConsolePanel';
import { SessionOnlyReportBanner } from './SessionOnlyReportBanner';
import {
  CloudReportSyncButton,
  type CloudReportViewSyncProps,
} from './CloudReportSyncControls';
import { formatReportBytes } from './reportFormatHelpers';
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

interface FunctionalReportViewProps {
  report: FunctionalRunReport;
  recentReports: FunctionalRunReport[];
  isAnotherRunActive: boolean;
  isSessionOnlyImported?: boolean;
  sessionOnlyReason?: string;
  availableCollections?: Collection[];
  onStopRun: () => void;
  onRunAgain: () => void;
  onRerunFailed: (payload: {
    failedItemIds: string[];
    sourceReportId: string;
    onlyIterations?: number[];
  }) => void;
  onBackToSetup: () => void;
  onSelectHistoryReport: (report: FunctionalRunReport) => void;
  onDeleteHistoryReport: (reportId: string) => void;
  onExportHtml: (report: FunctionalRunReport) => void;
  onExportJson: (report: FunctionalRunReport) => void;
  onExportJunitXml: (report: FunctionalRunReport) => void;
  onExportMarkdown?: (report: FunctionalRunReport) => void;
  onCopyMarkdown?: (report: FunctionalRunReport) => void | Promise<void>;
  onShareReport?: (report: FunctionalRunReport) => void;
  onImportReportFile?: () => void;
  onAttachToCollection?: (collection: Collection) => void;
  cloudSync?: CloudReportViewSyncProps<FunctionalRunReport>;
}

type StepFilter = 'all' | FunctionalStepStatus;
type InspectorTab = 'tests' | 'response' | 'request' | 'data' | 'console';

export const FunctionalReportView: React.FC<FunctionalReportViewProps> = ({
  report,
  recentReports,
  isAnotherRunActive,
  isSessionOnlyImported = false,
  sessionOnlyReason,
  availableCollections = [],
  onStopRun,
  onRunAgain,
  onRerunFailed,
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
  cloudSync,
}) => {
  const [statusFilter, setStatusFilter] = useState<StepFilter>('all');
  const [iterFilter, setIterFilter] = useState<number | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('tests');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const isRunning = report.status === 'running';
  const hasFailures =
    report.requestsFailed > 0 || report.requestsErrored > 0 || report.testsFailed > 0;

  const iterationNumbers = useMemo(() => {
    const set = new Set<number>();
    for (const s of report.steps) set.add(s.iteration);
    return Array.from(set).sort((a, b) => a - b);
  }, [report.steps]);

  const filteredSteps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return report.steps.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (iterFilter !== 'all' && s.iteration !== iterFilter) return false;
      if (q) {
        const hay = `${s.name} ${s.url} ${s.method} ${s.testResults.map((testItem) => testItem.name).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [report.steps, statusFilter, iterFilter, searchQuery]);

  const groupedByIteration = useMemo(() => {
    const map = new Map<number, FunctionalStepResult[]>();
    for (const step of filteredSteps) {
      const list = map.get(step.iteration) || [];
      list.push(step);
      map.set(step.iteration, list);
    }
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [filteredSteps]);

  const selectedStep = useMemo(
    () => report.steps.find((s) => s.id === selectedStepId) || null,
    [report.steps, selectedStepId]
  );

  const capturedExchange = selectedStep?.hasCapturedExchange
    ? getFunctionalCapturedExchange(report.id, selectedStep.id)
    : undefined;

  const statusBadge = (() => {
    if (isRunning) {
      return {
        label: t('runner.reports.status.running'),
        cls: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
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
    if ((report.requestsWarned ?? 0) > 0) {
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

  return (
    <div className="flex h-full flex-col overflow-hidden bg-app">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line bg-surface px-4 py-2.5 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-500 border border-emerald-500/25">
            <FlaskConical className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-sm font-bold text-tx-primary">
                {report.title.replace(/\s+[—-]\s+(?:Performance|Runner)$/i, ' — Functional')}
              </h2>
              <span className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${statusBadge.cls}`}>
                {statusBadge.label}
              </span>
              {report.imported && (
                <span
                  className="rounded-md border border-violet-500/35 bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-violet-600 dark:text-violet-300"
                  title={
                    report.importedFilename
                      ? t('runner.reports.common.importedFrom', { filename: report.importedFilename })
                      : t('runner.reports.common.importedReportTitle')
                  }
                >
                  {t('runner.reports.cloud.originImported')}
                </span>
              )}
            </div>
            <p className="text-[11px] text-tx-muted">
              {t('runner.reports.functional.subtitle', {
                completed: report.completedIterations,
                planned: report.plannedIterations,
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
              {report.failedItemIds.length > 0 && (
                <button
                  type="button"
                  disabled={isAnotherRunActive || isSessionOnlyImported}
                  onClick={() =>
                    onRerunFailed({
                      failedItemIds: report.failedItemIds,
                      sourceReportId: report.id,
                      onlyIterations:
                        report.dataFile && report.failedIterations && report.failedIterations.length > 0
                          ? report.failedIterations
                          : undefined,
                    })
                  }
                  title={
                    isSessionOnlyImported
                      ? t('runner.reports.functional.attachToRerunTitle')
                      : undefined
                  }
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 text-xs font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-500/20 disabled:opacity-45 disabled:cursor-not-allowed transition"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{t('runner.reports.functional.rerunFailed', { count: report.failedItemIds.length })}</span>
                </button>
              )}

              <button
                type="button"
                disabled={isAnotherRunActive || isSessionOnlyImported}
                onClick={onRunAgain}
                title={
                  isSessionOnlyImported
                    ? t('runner.reports.functional.attachToRunAgainTitle')
                    : undefined
                }
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow-sm hover:from-emerald-400 hover:to-teal-500 disabled:opacity-45 disabled:cursor-not-allowed transition"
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
                    ? t('runner.reports.functional.attachToConfigureTitle')
                    : undefined
                }
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary disabled:opacity-45 disabled:cursor-not-allowed transition"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>{t('runner.reports.common.configure')}</span>
              </button>

              {cloudSync && (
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
            </>
          )}

          {/* History Dropdown */}
          {!isRunning &&
            ((cloudSync
              ? cloudSync.historyItems.length > 0 || (cloudSync.cloudFeatureVisible && cloudSync.cloudMode)
              : recentReports.length > 0) ||
              Boolean(onImportReportFile)) && (
              <ReportHistoryMenu
                open={historyOpen}
                onToggle={() => {
                  setHistoryOpen((prev) => !prev);
                  setExportOpen(false);
                }}
                onClose={() => setHistoryOpen(false)}
                buttonLabel={t('runner.reports.common.runsCount', {
                  count: cloudSync ? cloudSync.historyItems.length : recentReports.length,
                })}
                historyIconClass="h-3.5 w-3.5 text-sky-500"
                dropdownTitle={t('runner.reports.functional.historyHeading')}
                accentBgClass="bg-emerald-500/15 text-tx-primary"
                localRowActiveClass="bg-emerald-500/15 text-tx-primary"
                localSectionHeading={t('runner.reports.functional.historyHeading')}
                cloudSync={cloudSync}
                recentReports={recentReports}
                activeReportId={report.id}
                onSelectHistoryReport={onSelectHistoryReport}
                onDeleteHistoryReport={onDeleteHistoryReport}
                onImportReportFile={onImportReportFile}
                renderCloudTitle={(item) => {
                  const summary = item.localReport || item.cloudMeta?.summary_json;
                  const ok =
                    (summary?.requestsFailed ?? 0) === 0 &&
                    (summary?.requestsErrored ?? 0) === 0 &&
                    (summary?.testsFailed ?? 0) === 0;
                  return (
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${ok ? 'bg-emerald-500' : 'bg-rose-500'}`}
                      />
                      <span className="truncate">{item.title}</span>
                    </span>
                  );
                }}
                renderCloudSubtitle={(item) => {
                  const passed = Number(item.localReport?.testsPassed ?? item.cloudMeta?.summary_json?.testsPassed ?? 0);
                  const total = Number(item.localReport?.totalTests ?? item.cloudMeta?.summary_json?.totalTests ?? 0);
                  return t('runner.reports.functional.historySubtitle', {
                    passed,
                    total,
                    startedAt: formatDateTimeOrFallback(item.startedAt, ''),
                  });
                }}
                renderLocalRowBody={(r) => {
                  const ok = r.requestsFailed === 0 && r.requestsErrored === 0 && r.testsFailed === 0;
                  return (
                    <>
                      <div className="flex items-center gap-1.5 truncate font-medium">
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${ok ? 'bg-emerald-500' : 'bg-rose-500'}`}
                        />
                        <span className="truncate">{r.title}</span>
                        {r.imported && (
                          <span className="shrink-0 rounded border border-violet-500/30 bg-violet-500/10 px-1 py-px text-[9px] font-semibold text-violet-600 dark:text-violet-300">
                            {t('runner.reports.cloud.originImported')}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-tx-muted">
                        {t('runner.reports.functional.historySubtitle', {
                          passed: r.testsPassed,
                          total: r.totalTests,
                          startedAt: formatDateTimeOrFallback(r.startedAt, ''),
                        })}
                      </div>
                    </>
                  );
                }}
              />
            )}

          {/* Unified Export Dropdown */}
          {!isRunning && (
            <ReportExportMenu
              open={exportOpen}
              onToggle={() => {
                setExportOpen((prev) => !prev);
                setHistoryOpen(false);
              }}
              onClose={() => setExportOpen(false)}
              downloadIconClass="h-3.5 w-3.5 text-emerald-500"
              onShareReport={onShareReport ? () => onShareReport(report) : undefined}
              onExportHtml={() => onExportHtml(report)}
              onExportJson={() => onExportJson(report)}
              onExportJunitXml={() => onExportJunitXml(report)}
              onExportMarkdown={onExportMarkdown ? () => onExportMarkdown(report) : undefined}
              onCopyMarkdown={onCopyMarkdown ? () => onCopyMarkdown(report) : undefined}
            />
          )}
        </div>
      </div>

      <ReportSyncErrorBanner
        syncError={cloudSync?.syncError}
        onDismiss={cloudSync?.onDismissSyncError}
      />

      {isSessionOnlyImported && (
        <div className="px-4 pt-3 shrink-0">
          <SessionOnlyReportBanner
            reason={sessionOnlyReason}
            availableCollections={availableCollections}
            onAttachToCollection={onAttachToCollection}
          />
        </div>
      )}

      {/* Banners & KPI Strip */}
      <div className="space-y-3 border-b border-line bg-surface/60 px-4 py-3 shrink-0">
        {report.stopReason && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{report.stopReason}</span>
          </div>
        )}

        {report.stepsTruncated && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>
              {t('runner.reports.functional.stepsTruncated', {
                shown: report.steps.length.toLocaleString(),
                total: (report.totalStepsRecorded ?? report.totalRequestsExecuted).toLocaleString(),
              })}
            </span>
          </div>
        )}

        {report.captureBudgetExhausted && (
          <div className="flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-[11px] text-sky-700 dark:text-sky-300">
            <Info className="h-3.5 w-3.5 shrink-0" />
            <span>{t('runner.reports.functional.captureCapBanner')}</span>
          </div>
        )}

        <ReportCommittedVarsBanners
          updatedEnvVars={report.updatedEnvVars}
          updatedCollectionVars={report.updatedCollectionVars}
          formatTemplateNames
          envLabel={t('runner.reports.functional.updatedEnvLabel')}
          collectionLabel={t('runner.reports.functional.updatedColLabel')}
        />

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-xl border border-line bg-card px-3 py-2">
            <div className="text-[10px] uppercase tracking-wide text-tx-muted">{t('runner.reports.functional.kpiIterations')}</div>
            <div className="mt-0.5 font-mono text-base font-bold text-tx-primary">
              {report.completedIterations}/{report.plannedIterations}
            </div>
          </div>
          <div className="rounded-xl border border-line bg-card px-3 py-2">
            <div className="text-[10px] uppercase tracking-wide text-tx-muted">{t('runner.reports.functional.kpiExecuted')}</div>
            <div className="mt-0.5 font-mono text-base font-bold text-tx-primary">
              {report.totalRequestsExecuted}
              {report.requestsSkipped > 0 && (
                <span className="ml-1 text-[11px] font-normal text-tx-muted">
                  {t('runner.reports.functional.kpiSkippedInline', { count: report.requestsSkipped })}
                </span>
              )}
            </div>
          </div>
          <div className="rounded-xl border border-line bg-card px-3 py-2">
            <div className="text-[10px] uppercase tracking-wide text-tx-muted">{t('runner.reports.functional.kpiTestsPassed')}</div>
            <div className="mt-0.5 font-mono text-base font-bold text-emerald-500">
              {report.testsPassed}
            </div>
          </div>
          <div className="rounded-xl border border-line bg-card px-3 py-2">
            <div className="text-[10px] uppercase tracking-wide text-tx-muted">{t('runner.reports.functional.kpiTestsFailed')}</div>
            <div
              className={`mt-0.5 font-mono text-base font-bold ${
                report.testsFailed > 0 ? 'text-rose-500' : 'text-tx-primary'
              }`}
            >
              {report.testsFailed}
            </div>
          </div>
          <div className="rounded-xl border border-line bg-card px-3 py-2">
            <div className="text-[10px] uppercase tracking-wide text-tx-muted">{t('runner.reports.functional.kpiReqErrors')}</div>
            <div
              className={`mt-0.5 font-mono text-base font-bold ${
                report.requestsErrored > 0 ? 'text-rose-500' : 'text-tx-primary'
              }`}
            >
              {report.requestsErrored}
            </div>
          </div>
          <div className="rounded-xl border border-line bg-card px-3 py-2">
            <div className="text-[10px] uppercase tracking-wide text-tx-muted">{t('runner.reports.functional.kpiAvgLatency')}</div>
            <div className="mt-0.5 font-mono text-base font-bold text-sky-500">
              {t('runner.reports.functional.msValue', { ms: report.avgResponseTimeMs })}
            </div>
          </div>
        </div>

        {/* Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1 text-xs">
            {(
              [
                { id: 'all', label: t('runner.reports.functional.filterAll', { count: report.steps.length }) },
                { id: 'passed', label: t('runner.reports.functional.filterPassed', { count: report.requestsPassed }) },
                ...((report.requestsWarned ?? 0) > 0
                  ? [{ id: 'warning' as StepFilter, label: t('runner.reports.functional.filterWarning', { count: report.requestsWarned ?? 0 }) }]
                  : []),
                { id: 'failed', label: t('runner.reports.functional.filterFailed', { count: report.requestsFailed }) },
                { id: 'error', label: t('runner.reports.functional.filterError', { count: report.requestsErrored }) },
                { id: 'skipped', label: t('runner.reports.functional.filterSkipped', { count: report.requestsSkipped }) },
              ] as Array<{ id: StepFilter; label: string }>
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                  statusFilter === f.id
                    ? 'border-emerald-500 bg-emerald-500/15 text-tx-primary font-semibold'
                    : 'border-line bg-card text-tx-muted hover:bg-hover hover:text-tx-primary'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {iterationNumbers.length > 1 && (
              <select
                value={iterFilter === 'all' ? 'all' : String(iterFilter)}
                onChange={(e) =>
                  setIterFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
                }
                className="h-7 rounded-lg border border-line bg-card px-2 text-xs text-tx-secondary focus:border-emerald-500 focus:outline-none"
              >
                <option value="all">
                  {t('runner.reports.functional.allIterationsCount', { count: iterationNumbers.length })}
                </option>
                {iterationNumbers.map((n) => (
                  <option key={n} value={n}>
                    {t('runner.reports.common.iterationNum', { n })}
                  </option>
                ))}
              </select>
            )}

            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1.5 h-3.5 w-3.5 text-tx-faint" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('runner.reports.functional.searchPlaceholder')}
                className="h-7 w-48 rounded-lg border border-line bg-card pl-7 pr-2 text-xs text-tx-primary focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Main Split: Steps List + Optional Detail Inspector */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="min-w-0 flex-1 overflow-y-auto p-4 space-y-4">
          {groupedByIteration.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line p-8 text-center text-xs text-tx-muted">
              {isRunning
                ? t('runner.reports.functional.startingRun')
                : t('runner.reports.functional.noMatchingSteps')}
            </div>
          ) : (
            groupedByIteration.map(([iterNum, iterSteps]) => (
              <div key={iterNum} className="overflow-hidden rounded-xl border border-line bg-surface">
                <div className="flex items-center justify-between border-b border-line bg-element/60 px-3.5 py-2 text-xs">
                  <span className="font-semibold text-tx-primary">
                    {t('runner.reports.common.iterationNum', { n: iterNum })}
                  </span>
                  <span className="font-mono text-[11px] text-tx-muted">
                    {t('runner.reports.functional.stepCount', {
                      count: iterSteps.length,
                      noun: t(iterSteps.length === 1 ? 'runner.stress.stepSingular' : 'runner.stress.stepPlural'),
                    })}
                    {iterSteps[0]?.dataRowIndex !== undefined
                      ? t('runner.reports.functional.rowIndexSuffix', { row: iterSteps[0].dataRowIndex + 1 })
                      : ''}
                  </span>
                </div>

                <div className="divide-y divide-line">
                  {iterSteps.map((step) => {
                    const isSelected = step.id === selectedStepId;
                    const stepErr = step.scriptError || step.errorMessage;
                    return (
                      <div
                        key={step.id}
                        onClick={() => setSelectedStepId(isSelected ? null : step.id)}
                        className={`cursor-pointer px-3.5 py-2.5 transition ${
                          isSelected ? 'bg-emerald-500/10' : 'hover:bg-hover/60'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            {step.status === 'passed' ? (
                              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                            ) : step.status === 'warning' ? (
                              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
                            ) : step.status === 'skipped' ? (
                              <Info className="h-4 w-4 shrink-0 text-tx-muted" />
                            ) : (
                              <XCircle className="h-4 w-4 shrink-0 text-rose-500" />
                            )}
                            <MethodBadge method={step.method} size="sm" />
                            <span className="truncate text-xs font-semibold text-tx-primary">
                              {step.name}
                            </span>
                            <span className="hidden truncate font-mono text-[11px] text-tx-muted sm:inline">
                              {step.url}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 shrink-0 text-[11px] font-mono">
                            {step.testResults.length > 0 && (
                              <span
                                className={`rounded px-1.5 py-0.5 font-semibold ${
                                  step.testsFailed === 0
                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                    : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {t('runner.reports.functional.stepTestsRatio', {
                                  passed: step.testsPassed,
                                  total: step.testsPassed + step.testsFailed,
                                })}
                              </span>
                            )}
                            {step.httpStatus > 0 && (
                              <span
                                className={`rounded px-1.5 py-0.5 ${
                                  step.status === 'warning' || (step.httpStatus >= 300 && step.httpStatus < 400)
                                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                                    : step.httpStatus >= 200 && step.httpStatus < 300
                                      ? 'bg-sky-500/10 text-sky-600 dark:text-sky-300'
                                      : 'bg-rose-500/15 font-semibold text-rose-600 dark:text-rose-300'
                                }`}
                              >
                                {step.httpStatus} {step.statusText}
                              </span>
                            )}
                            <span className="text-tx-muted">
                              {t('runner.reports.functional.msValue', { ms: step.timeMs })}
                            </span>
                            {step.sizeBytes > 0 && (
                              <span className="hidden text-tx-faint md:inline">
                                {formatReportBytes(step.sizeBytes)}
                              </span>
                            )}
                          </div>
                        </div>

                        {stepErr && (
                          <div className="mt-1.5 ml-6 rounded border border-rose-500/25 bg-rose-500/10 px-2.5 py-1 font-mono text-[11px] text-rose-600 dark:text-rose-300">
                            {stepErr}
                          </div>
                        )}

                        {!stepErr && step.warningMessage && (
                          <div className="mt-1.5 ml-6 rounded border border-amber-500/25 bg-amber-500/10 px-2.5 py-1 font-mono text-[11px] text-amber-700 dark:text-amber-300">
                            {step.warningMessage}
                          </div>
                        )}

                        {step.testResults.length > 0 && (
                          <div className="mt-2 ml-6 space-y-1">
                            {step.testResults.map((testItem, tIdx) => (
                              <div key={`${step.id}-t-${tIdx}`} className="flex items-start gap-1.5 text-[11px]">
                                <span
                                  className={`mt-0.5 shrink-0 rounded px-1 font-mono text-[9px] font-bold ${
                                    testItem.passed
                                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                      : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                  }`}
                                >
                                  {t(testItem.passed ? 'runner.reports.step.passBadge' : 'runner.reports.step.failBadge')}
                                </span>
                                <div className="min-w-0">
                                  <span className="text-tx-secondary">{testItem.name}</span>
                                  {!testItem.passed && testItem.error && (
                                    <span className="ml-2 font-mono text-[10px] text-rose-500">
                                      — {testItem.error}
                                    </span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Step Detail Inspector Drawer */}
        {selectedStep && (
          <div className="flex w-full max-w-md flex-col border-l border-line bg-surface shrink-0">
            <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <MethodBadge method={selectedStep.method} size="sm" />
                  <span className="truncate text-xs font-bold text-tx-primary">
                    {selectedStep.name}
                  </span>
                </div>
                <div className="truncate font-mono text-[10px] text-tx-muted">
                  {t('runner.reports.functional.inspectorSubtitle', {
                    iteration: selectedStep.iteration,
                    url: selectedStep.url,
                  })}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStepId(null)}
                className="rounded p-1 text-tx-muted hover:bg-hover hover:text-tx-primary"
                title={t('runner.reports.functional.closeInspectorTitle')}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex gap-3 border-b border-line px-3.5 text-xs">
              {(
                [
                  { id: 'tests', label: t('runner.reports.functional.tabTests', { count: selectedStep.testResults.length }) },
                  { id: 'response', label: t('runner.reports.functional.tabResponse') },
                  { id: 'request', label: t('runner.reports.functional.tabRequest') },
                  ...(capturedExchange?.scriptLogs && capturedExchange.scriptLogs.length > 0
                    ? [{ id: 'console' as InspectorTab, label: t('runner.reports.functional.tabConsole', { count: capturedExchange.scriptLogs.length }) }]
                    : []),
                  ...(selectedStep.dataRowIndex !== undefined
                    ? [{ id: 'data' as InspectorTab, label: t('runner.reports.functional.tabDataRow') }]
                    : []),
                ] as Array<{ id: InspectorTab; label: string }>
              ).map((tabItem) => {
                const effectiveTab: InspectorTab =
                  inspectorTab === 'console' && !(capturedExchange?.scriptLogs && capturedExchange.scriptLogs.length > 0)
                    ? 'tests'
                    : inspectorTab;
                return (
                  <button
                    key={tabItem.id}
                    type="button"
                    onClick={() => setInspectorTab(tabItem.id)}
                    className={`border-b-2 py-2 font-medium transition ${
                      effectiveTab === tabItem.id
                        ? 'border-emerald-500 text-tx-primary font-semibold'
                        : 'border-transparent text-tx-muted hover:text-tx-secondary'
                    }`}
                  >
                    {tabItem.label}
                  </button>
                );
              })}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-3.5 text-xs space-y-3">
              {inspectorTab === 'tests' && (
                <StepTestsInspectorPanel
                  scriptErrorText={selectedStep.scriptError || selectedStep.errorMessage}
                  testResults={selectedStep.testResults}
                  emptyMessage={tRich('runner.reports.functional.noAssertions', undefined, {
                    pmCode: (content) => <code className="font-mono">{content}</code>,
                  })}
                  variant="functional"
                />
              )}

              {inspectorTab === 'response' && (
                <>
                  {!capturedExchange ? (
                    <div className="rounded-lg border border-dashed border-line p-5 text-center text-tx-muted">
                      {selectedStep.captureSkippedReason === 'disabled'
                        ? t('runner.reports.functional.captureDisabled')
                        : selectedStep.captureSkippedReason === 'step_limit' ||
                            selectedStep.captureSkippedReason === 'memory_budget'
                          ? t('runner.reports.functional.captureCapReached')
                          : t('runner.reports.functional.captureSessionOnly')}
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between rounded-lg border border-line bg-card px-2.5 py-1.5 font-mono text-[11px]">
                        <span>
                          {t('runner.reports.functional.statusLabel')}
                          <b>{selectedStep.httpStatus} {selectedStep.statusText}</b>
                        </span>
                        <span className="text-tx-muted">
                          {t('runner.reports.functional.msValue', { ms: selectedStep.timeMs })} • {formatReportBytes(selectedStep.sizeBytes)}
                        </span>
                      </div>
                      <StepHeadersBlock
                        title={t('runner.reports.common.responseHeadersTitle')}
                        headers={capturedExchange.responseHeaders}
                        layout="table"
                      />
                      <StepBodyBlock
                        title={t('runner.reports.common.responseBodyTitle')}
                        body={capturedExchange.responseBody}
                        truncated={capturedExchange.responseBodyTruncated}
                        variant="table"
                      />
                    </>
                  )}
                </>
              )}

              {inspectorTab === 'request' && (
                <>
                  {!capturedExchange ? (
                    <div className="rounded-lg border border-dashed border-line p-5 text-center text-tx-muted">
                      {t('runner.reports.functional.requestNotRetained')}
                    </div>
                  ) : (
                    <>
                      <div className="rounded-lg border border-line bg-card p-2.5 font-mono text-[11px] break-all">
                        <b>{capturedExchange.requestMethod}</b> {capturedExchange.requestUrl}
                      </div>
                      <StepHeadersBlock
                        title={t('runner.reports.common.requestHeadersTitle')}
                        headers={capturedExchange.requestHeaders}
                        layout="table"
                      />
                      {capturedExchange.requestBody !== undefined && (
                        <StepBodyBlock
                          title={t('runner.reports.common.requestBodyTitle')}
                          body={capturedExchange.requestBody}
                          truncated={capturedExchange.requestBodyTruncated}
                          variant="table"
                        />
                      )}
                    </>
                  )}
                </>
              )}

              {inspectorTab === 'console' && capturedExchange?.scriptLogs && capturedExchange.scriptLogs.length > 0 && (
                <ScriptConsolePanel logs={capturedExchange.scriptLogs} compact />
              )}

              {inspectorTab === 'data' && (
                <>
                  {capturedExchange?.dataRow ? (
                    <div className="overflow-x-auto rounded-lg border border-line bg-card">
                      <table className="w-full text-left font-mono text-[11px]">
                        <thead className="border-b border-line bg-element/60 text-tx-muted">
                          <tr>
                            <th className="px-2.5 py-1.5">{t('runner.reports.functional.dataColHeader')}</th>
                            <th className="px-2.5 py-1.5">
                              {t('runner.reports.functional.dataValHeader', { row: (selectedStep.dataRowIndex ?? 0) + 1 })}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {Object.entries(capturedExchange.dataRow).map(([k, v]) => (
                            <tr key={k}>
                              <td className="px-2.5 py-1.5 text-emerald-500">{k}</td>
                              <td className="px-2.5 py-1.5 text-tx-secondary break-all">{v}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed border-line p-5 text-center text-tx-muted">
                      {t('runner.reports.functional.dataSessionOnly', { row: (selectedStep.dataRowIndex ?? 0) + 1 })}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
