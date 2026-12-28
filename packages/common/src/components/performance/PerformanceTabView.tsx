import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { t } from '../../i18n';
import type {
  ChainedRunReport,
  ChainStepDefinition,
  FunctionalRunReport,
  OpenPerformanceTab,
  PerformanceRunReport,
  PerformanceSubMode,
  ProjectRole,
  RunnerMode,
} from '../../types/api';
import { useCloudClient, usePlatformAdapter, useProductPolicy } from '../../context';
import { useStoreContext } from '../../store/storeContext';
import { useApiStore } from '../../store/useApiStore';
import { getActivePerformanceRun, stopActivePerformanceRun } from '../../lib/perfRunner';
import { getActiveFunctionalRun, stopActiveFunctionalRun } from '../../lib/functionalRunner';
import { getActiveChainedRun, stopActiveChainedRun } from '../../lib/chainedRunner';
import {
  buildPerfScopeKey,
  deleteChainedReport,
  deleteFunctionalReport,
  deletePerfReport,
  listChainedReports,
  listFunctionalReports,
  listPerfReports,
} from '../../lib/perfStorage';
import {
  buildChainStepsFromDescriptors,
  createDefaultChainedRunnerConfig,
  createDefaultFunctionalRunnerConfig,
  replaceRunnerTabTitleMode,
} from '../../lib/perfLaunch';
import { isSensitiveVariableName } from '../../lib/chainExtractor';
import { resolveLiveChainStepRequest } from '../../lib/chainOverrides';
import {
  exportChainedReportHtml,
  exportChainedReportJson,
  exportChainedReportJunitXml,
  exportChainedReportMarkdown,
} from '../../lib/chainReportExporter';
import {
  getPerformanceTabDataRows,
  getPerformanceTabRawDataRows,
} from '../../lib/perfDataFile';
import {
  AIRREST_REPORT_FILE_EXTENSION,
  buildSourceMetaFromContext,
  exportShareableChainedReport,
  exportShareableFunctionalReport,
  exportShareablePerformanceReport,
} from '../../lib/reportShare';
import {
  exportFunctionalReportHtml,
  exportFunctionalReportJson,
  exportFunctionalReportJunitXml,
  exportFunctionalReportMarkdown,
} from '../../lib/functionalReportExporter';
import {
  exportPerformanceEndpointsCsv,
  exportPerformanceReportHtml,
  exportPerformanceReportJson,
  exportPerformanceReportMarkdown,
  exportPerformanceTimeSeriesCsv,
} from '../../lib/perfReportExporter';
import { getPlatformPerformanceLimits } from '../../lib/loadProfileMath';
import { createDefaultStressTestConfig } from '../../lib/stressTestMath';
import type { ChainConditionVariableOption } from './ChainStepConfigPanel';
import { ChainedReportView } from './ChainedReportView';
import { PerformanceReportView } from './PerformanceReportView';
import { FunctionalReportView } from './FunctionalReportView';
import { ReportImportResolveModal } from './ReportImportResolveModal';
import { useReportImporter } from './useReportImporter';
import { usePerformanceRunnerExecution } from './usePerformanceRunnerExecution';
import { useChainLibraryEditor } from './useChainLibraryEditor';
import { useCloudReportHistoryActions } from './useCloudReportHistoryActions';
import { RunnerSetupHeaderBar } from './RunnerSetupHeaderBar';
import { RunnerSetupSplitPane } from './RunnerSetupSplitPane';

export const PerformanceTabView: React.FC = () => {
  const contextStore = useStoreContext();
  const activeStore = contextStore || useApiStore;
  const adapter = usePlatformAdapter();
  const productPolicy = useProductPolicy();
  const cloudClient = useCloudClient();
  const reportImporter = useReportImporter();

  const selectedPerformanceTabId = activeStore((s) => s.selectedPerformanceTabId);
  const openPerformanceTabs = activeStore((s) => s.openPerformanceTabs);
  const openTabs = activeStore((s) => s.tabs);
  const performanceReports = activeStore((s) => s.performanceReports);
  const functionalReports = activeStore((s) => s.functionalReports);
  const chainedReports = activeStore((s) => s.chainedReports);
  const savedChains = activeStore((s) => s.savedChains);
  const collections = activeStore((s) => s.collections);
  const environments = activeStore((s) => s.environments);
  const activeEnvironmentId = activeStore((s) => s.activeEnvironmentId);
  const workspaceMode = activeStore((s) => s.workspaceMode);
  const activeOfflineWorkspaceId = activeStore((s) => s.activeOfflineWorkspaceId);
  const cloudConfig = activeStore((s) => s.cloudConfig);
  const updatePerformanceTab = activeStore((s) => s.updatePerformanceTab);
  const setPerformanceReport = activeStore((s) => s.setPerformanceReport);
  const setFunctionalReport = activeStore((s) => s.setFunctionalReport);
  const setChainedReport = activeStore((s) => s.setChainedReport);
  const removePerformanceReport = activeStore((s) => s.removePerformanceReport);
  const removeFunctionalReport = activeStore((s) => s.removeFunctionalReport);
  const removeChainedReport = activeStore((s) => s.removeChainedReport);
  const upsertSavedChain = activeStore((s) => s.upsertSavedChain);
  const applyEnvironmentVariableUpdates = activeStore((s) => s.applyEnvironmentVariableUpdates);
  const applyCollectionVariableMutations = activeStore((s) => s.applyCollectionVariableMutations);
  const oauth2Tokens = activeStore((s) => s.oauth2Tokens);
  const cookieSettings = activeStore((s) => s.cookieSettings);
  const getCookiesForRequestUrl = activeStore((s) => s.getCookiesForRequestUrl);
  const applyCookieMutations = activeStore((s) => s.applyCookieMutations);
  const captureResponseSetCookies = activeStore((s) => s.captureResponseSetCookies);

  const tab: OpenPerformanceTab | undefined = useMemo(
    () => (openPerformanceTabs || []).find((p) => p.id === selectedPerformanceTabId),
    [openPerformanceTabs, selectedPerformanceTabId],
  );

  const platformId = adapter?.platformId || 'web';
  const limits = getPlatformPerformanceLimits(platformId);

  const scopeKey = useMemo(
    () =>
      buildPerfScopeKey({
        workspaceMode,
        activeOfflineWorkspaceId,
        cloudApiUrl: cloudConfig?.apiUrl,
        cloudUserId: cloudConfig?.user?.id,
        activeScopeType: cloudConfig?.activeScope?.type,
        activeScopeId: cloudConfig?.activeScope?.id,
      }),
    [workspaceMode, activeOfflineWorkspaceId, cloudConfig],
  );

  const [startErrorByTab, setStartErrorByTab] = useState<Record<string, string | null>>({});
  const [configValidationErrorByTab, setConfigValidationErrorByTab] = useState<Record<string, string | null>>({});
  const [selectedChainStepByTab, setSelectedChainStepByTab] = useState<Record<string, string | null>>({});
  const [initialItemsCache, setInitialItemsCache] = useState<Record<string, OpenPerformanceTab['items']>>({});

  const cloudFeatureVisible = Boolean(productPolicy.workspace.cloud);
  const isCloudSession = Boolean(
    cloudFeatureVisible &&
      workspaceMode === 'cloud' &&
      cloudConfig?.apiUrl &&
      cloudConfig?.token &&
      cloudConfig?.activeScope &&
      cloudConfig.activeScope.type !== 'offline_workspace',
  );
  const userProjectRole = (
    cloudConfig?.activeScope?.role && cloudConfig.activeScope.role !== 'owner'
      ? cloudConfig.activeScope.role
      : undefined
  ) as ProjectRole | undefined;
  const isSuperadmin = cloudConfig?.user?.role === 'superadmin';

  useEffect(() => {
    if (!tab) return;
    setInitialItemsCache((prev) => (prev[tab.id] ? prev : { ...prev, [tab.id]: tab.items }));
  }, [tab]);

  const history = useCloudReportHistoryActions({
    tab,
    activeStore: activeStore as never,
    adapter,
    cloudClient,
    cloudFeatureVisible,
    isCloudSession,
    workspaceMode,
    cloudConfig,
    userProjectRole,
    isSuperadmin,
    collections,
    scopeKey,
    updatePerformanceTab,
    setPerformanceReport,
    setFunctionalReport,
    setChainedReport,
    removePerformanceReport,
    removeFunctionalReport,
    removeChainedReport,
  });

  const functionalConfig = tab?.functionalConfig || createDefaultFunctionalRunnerConfig();
  const chainedConfig = tab?.chainedConfig || createDefaultChainedRunnerConfig();
  const chainSteps: ChainStepDefinition[] = tab?.chainSteps || [];

  const chainEditor = useChainLibraryEditor({
    tab,
    chainSteps,
    chainedConfig,
    savedChains,
    scopeKey,
    upsertSavedChain,
    updatePerformanceTab,
  });

  const runnerMode: RunnerMode = tab?.runnerMode || 'performance';
  const isFunctionalMode = runnerMode === 'functional';
  const isChainedMode = runnerMode === 'chained';
  const performanceSubMode: PerformanceSubMode = tab?.performanceSubMode === 'stress' ? 'stress' : 'load';
  const stressConfig = tab?.stressConfig || createDefaultStressTestConfig(limits.maxVUs);
  const isSavedChainTab = tab?.sourceType === 'chain';

  const sourceCollection = tab?.collectionId
    ? collections.find((c) => c.id === tab.collectionId) || null
    : null;

  const dataRowsInMemory = tab ? getPerformanceTabDataRows(tab.id) : undefined;
  const rawDataRowsInMemory = tab ? getPerformanceTabRawDataRows(tab.id) : undefined;

  const setTabStartError = (msg: string | null, targetTabId = tab?.id || '') => {
    if (!targetTabId) return;
    setStartErrorByTab((prev) => ({ ...prev, [targetTabId]: msg }));
  };

  const execution = usePerformanceRunnerExecution({
    activeStore: activeStore as never,
    tab: tab as OpenPerformanceTab,
    collections,
    openTabs,
    environments,
    activeEnvironmentId,
    sourceCollection,
    chainSteps,
    functionalConfig,
    chainedConfig,
    performanceSubMode,
    stressConfig,
    isSavedChainTab,
    scopeKey,
    dataRowsInMemory,
    rawDataRowsInMemory,
    oauth2Tokens,
    cookieSettings,
    getCookiesForRequestUrl: getCookiesForRequestUrl as never,
    applyCookieMutations: applyCookieMutations as never,
    captureResponseSetCookies: captureResponseSetCookies as never,
    adapter,
    configValidationErrorByTab,
    setTabStartError,
    updatePerformanceTab,
    setPerformanceReport,
    setFunctionalReport,
    setChainedReport,
    setRecentReports: history.setRecentReports,
    setRecentFunctionalReports: history.setRecentFunctionalReports,
    setRecentChainedReports: history.setRecentChainedReports,
    applyEnvironmentVariableUpdates: applyEnvironmentVariableUpdates as never,
    applyCollectionVariableMutations: applyCollectionVariableMutations as never,
  });

  if (!tab) return null;

  const startError = startErrorByTab[tab.id] || null;
  const activeConfigValidationError =
    tab.viewMode === 'setup' ? configValidationErrorByTab[tab.id] || null : null;

  const activePerfRun = getActivePerformanceRun();
  const activeFuncRun = getActiveFunctionalRun();
  const activeChainRun = getActiveChainedRun();
  const isAnotherRunActive = Boolean(
    (activePerfRun && activePerfRun.tabId !== tab.id) ||
      (activeFuncRun && activeFuncRun.tabId !== tab.id) ||
      (activeChainRun && activeChainRun.tabId !== tab.id),
  );
  const isThisTabRunning = Boolean(
    (activePerfRun && activePerfRun.tabId === tab.id) ||
      (activeFuncRun && activeFuncRun.tabId === tab.id) ||
      (activeChainRun && activeChainRun.tabId === tab.id),
  );

  const viewingReport = tab.viewingReportId
    ? performanceReports?.[tab.viewingReportId] ||
      history.recentReports.find((r) => r.id === tab.viewingReportId) ||
      null
    : null;

  const viewingFunctionalReport = tab.viewingFunctionalReportId
    ? functionalReports?.[tab.viewingFunctionalReportId] ||
      history.recentFunctionalReports.find((r) => r.id === tab.viewingFunctionalReportId) ||
      null
    : null;

  const viewingChainedReport = tab.viewingChainedReportId
    ? chainedReports?.[tab.viewingChainedReportId] ||
      history.recentChainedReports.find((r) => r.id === tab.viewingChainedReportId) ||
      null
    : null;

  const selectedChainStepId =
    selectedChainStepByTab[tab.id] && chainSteps.some((s) => s.stepId === selectedChainStepByTab[tab.id])
      ? selectedChainStepByTab[tab.id]
      : chainSteps[0]?.stepId || null;
  const selectedChainStep = chainSteps.find((s) => s.stepId === selectedChainStepId) || null;
  const selectedChainStepLive = selectedChainStep
    ? resolveLiveChainStepRequest(selectedChainStep, collections, openTabs)
    : null;

  const activeEnvironment = environments.find((e) => e.id === activeEnvironmentId) || null;

  const availableConditionVariables: ChainConditionVariableOption[] = (() => {
    if (!isChainedMode) return [];
    const byName = new Map<string, ChainConditionVariableOption>();
    const selectedIdx = selectedChainStep
      ? chainSteps.findIndex((s) => s.stepId === selectedChainStep.stepId)
      : -1;
    const upstreamLimit = selectedIdx > 0 ? selectedIdx : 0;
    for (let i = 0; i < upstreamLimit; i++) {
      const step = chainSteps[i];
      if (!step.enabled) continue;
      const liveName =
        resolveLiveChainStepRequest(step, collections, openTabs).liveName ||
        step.fallbackName ||
        t('runner.tab.stepNumber', { stepNum: i + 1 });
      for (const ext of step.extractors || []) {
        if (!ext.enabled) continue;
        const varName = ext.targetVar?.trim();
        if (!varName) continue;
        byName.set(varName, {
          name: varName,
          source: 'extractor',
          sourceLabel: t('runner.tab.stepSourceLabel', { stepNum: i + 1, name: liveName }),
          isSecret: Boolean(ext.isSecret || isSensitiveVariableName(varName)),
        });
      }
    }
    for (const col of tab.dataFile?.columns || []) {
      const varName = col?.trim();
      if (!varName || byName.has(varName)) continue;
      byName.set(varName, { name: varName, source: 'data_file', sourceLabel: t('runner.tab.varSourceDataFile'), isSecret: isSensitiveVariableName(varName) });
    }
    for (const iv of chainedConfig.initialVariables || []) {
      if (!iv.enabled) continue;
      const varName = iv.key?.trim();
      if (!varName || byName.has(varName)) continue;
      byName.set(varName, { name: varName, source: 'chain_initial', sourceLabel: t('runner.tab.varSourceChainInitial'), isSecret: isSensitiveVariableName(varName) });
    }
    for (const envVar of activeEnvironment?.variables || []) {
      if (!envVar || !envVar.enabled) continue;
      const varName = envVar.key?.trim();
      if (!varName || byName.has(varName)) continue;
      byName.set(varName, {
        name: varName,
        source: 'environment',
        sourceLabel: activeEnvironment?.name
          ? t('runner.tab.varSourceNamedEnv', { name: activeEnvironment.name })
          : t('runner.tab.varSourceActiveEnv'),
        isSecret: isSensitiveVariableName(varName),
      });
    }
    return Array.from(byName.values());
  })();

  const setupSet = new Set(tab.setupItemIds);
  const loopEndpoints = (tab.items || []).filter(
    (it) => it.selected && !(tab.executionMode === 'pre_run_setup' && setupSet.has(it.id)),
  );

  const safeReportDateTag = (startedAt: number): string => {
    const safeMs = typeof startedAt === 'number' && Number.isFinite(startedAt) && startedAt >= 0 ? startedAt : 0;
    try {
      return new Date(safeMs).toISOString().slice(0, 10);
    } catch {
      return new Date(0).toISOString().slice(0, 10);
    }
  };

  const downloadExportArtifact = async (
    report: Pick<PerformanceRunReport, 'title' | 'startedAt'>,
    ext: 'html' | 'json' | 'csv' | 'xml' | 'md',
    suffix: string,
    content: string,
    filterName: string,
    mimeType: string,
  ) => {
    const slug = (report.title || 'performance-report').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const filename = `${slug}-${suffix ? `${suffix}-` : ''}${safeReportDateTag(report.startedAt)}.${ext}`;
    if (adapter?.saveFile) {
      await adapter.saveFile(filename, content, {
        filters: [{ name: filterName, extensions: [ext] }],
        mimeType,
      });
      return;
    }
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const copyMarkdownSummary = async (markdown: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(markdown);
    }
  };

  const downloadShareBundle = async (
    report: PerformanceRunReport | FunctionalRunReport | ChainedRunReport,
    kind: 'performance' | 'functional' | 'chained',
  ) => {
    const slug = (report.title || `${kind}-report`).toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const filename = `${slug}-${safeReportDateTag(report.startedAt)}${AIRREST_REPORT_FILE_EXTENSION}`;
    const sourceMeta = buildSourceMetaFromContext(report, collections, savedChains || []);
    const content =
      kind === 'functional'
        ? exportShareableFunctionalReport(report as FunctionalRunReport, sourceMeta)
        : kind === 'chained'
          ? exportShareableChainedReport(report as ChainedRunReport, sourceMeta)
          : exportShareablePerformanceReport(report as PerformanceRunReport, sourceMeta);

    if (adapter?.saveFile) {
      await adapter.saveFile(filename, content, {
        filters: [{ name: t('runner.tab.filterReportBundle'), extensions: ['json'] }],
        mimeType: 'application/json',
      });
      return;
    }
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportReportFromRunner = async () => {
    setTabStartError(null);
    const picked = await reportImporter.pickReportFileContent();
    if (!picked) return;
    if (picked.error) {
      setTabStartError(picked.error);
      return;
    }
    const res = await reportImporter.importReportContent(picked.content, {
      filename: picked.filename,
      onAttachedSaved: history.refreshSavedReports,
    });
    if (!res.ok && !res.cancelled && res.error) {
      setTabStartError(res.error);
    }
  };

  if ((tab.viewMode === 'running' || tab.viewMode === 'report') && isChainedMode && viewingChainedReport) {
    const isViewingForeignCloudChainReport = Boolean(
      viewingChainedReport.cloudReportId &&
        !(tab.chainId && viewingChainedReport.chainId === tab.chainId) &&
        viewingChainedReport.sourceId !== tab.sourceId,
    );
    return (
      <>
        <ChainedReportView
          report={viewingChainedReport}
          recentReports={history.tabRecentChainedReports}
          isAnotherRunActive={isAnotherRunActive}
          isSessionOnlyImported={Boolean(tab.isSessionOnlyImported)}
          sessionOnlyReason={tab.sessionOnlyReason}
          availableCollections={collections}
          availableChains={savedChains || []}
          isReadOnlyCloudReport={isViewingForeignCloudChainReport}
          cloudSync={history.buildCloudSyncProps('chained', viewingChainedReport, history.mergedChainHistoryItems)}
          allScopeChainItems={
            isCloudSession
              ? {
                  items: history.extraScopeChainHistoryItems,
                  showAll: history.showAllCloudChains,
                  isLoading: history.isLoadingAllCloudChains,
                  onToggleShowAll: () => {
                    const next = !history.showAllCloudChains;
                    history.setShowAllCloudChains(next);
                    if (next) void history.refreshAllCloudChainItemsInScope();
                  },
                }
              : undefined
          }
          onStopRun={() => void stopActiveChainedRun()}
          onRunAgain={() => void execution.handleStartChained({ runMode: 'all' })}
          onRunFromStep={(stepId, sourceReportId) =>
            void execution.handleStartChained({ runMode: 'from', anchorStepId: stepId, sourceReportId })
          }
          onAddExtractorToStep={chainEditor.handleAddExtractorFromReport}
          onBackToSetup={() => updatePerformanceTab(tab.id, { viewMode: 'setup' })}
          onSelectHistoryReport={(selected) => {
            setChainedReport(selected);
            updatePerformanceTab(tab.id, { viewMode: 'report', viewingChainedReportId: selected.id, isSessionOnlyImported: false, sessionOnlyReason: '' });
          }}
          onDeleteHistoryReport={(reportId) => {
            removeChainedReport?.(reportId);
            void deleteChainedReport(reportId, scopeKey).then(() => {
              void listChainedReports(scopeKey).then(history.setRecentChainedReports);
            });
          }}
          onExportHtml={(r) => void downloadExportArtifact(r, 'html', 'chained', exportChainedReportHtml(r), t('runner.tab.filterHtmlReport'), 'text/html')}
          onExportJson={(r) => void downloadExportArtifact(r, 'json', 'chained', exportChainedReportJson(r), t('runner.tab.filterJsonReport'), 'application/json')}
          onExportJunitXml={(r) => void downloadExportArtifact(r, 'xml', 'chained-junit', exportChainedReportJunitXml(r), t('runner.tab.filterJunitReport'), 'application/xml')}
          onExportMarkdown={(r) => void downloadExportArtifact(r, 'md', 'chained', exportChainedReportMarkdown(r), t('runner.tab.filterMarkdownReport'), 'text/markdown')}
          onCopyMarkdown={(r) => copyMarkdownSummary(exportChainedReportMarkdown(r))}
          onShareReport={(r) => void downloadShareBundle(r, 'chained')}
          onImportReportFile={() => void handleImportReportFromRunner()}
          onAttachToCollection={(col) =>
            void reportImporter.attachSessionReportToCollection({
              kind: 'chained',
              chainedReport: viewingChainedReport,
              collection: col,
              currentTabId: tab.id,
              onAttachedSaved: history.refreshSavedReports,
            })
          }
          onAttachToChain={(chain) =>
            void reportImporter.attachSessionReportToChain({
              chainedReport: viewingChainedReport,
              chain,
              currentTabId: tab.id,
              onAttachedSaved: history.refreshSavedReports,
            })
          }
        />
        <ReportImportResolveModal prompt={reportImporter.resolvePrompt} onResolve={reportImporter.handleResolveChoice} />
        {history.deleteModalElement}
      </>
    );
  }

  if ((tab.viewMode === 'running' || tab.viewMode === 'report') && isFunctionalMode && viewingFunctionalReport) {
    return (
      <>
        <FunctionalReportView
          report={viewingFunctionalReport}
          recentReports={history.tabRecentFunctionalReports}
          isAnotherRunActive={isAnotherRunActive}
          isSessionOnlyImported={Boolean(tab.isSessionOnlyImported)}
          sessionOnlyReason={tab.sessionOnlyReason}
          availableCollections={collections}
          cloudSync={history.buildCloudSyncProps('functional', viewingFunctionalReport, history.mergedFuncHistoryItems)}
          onStopRun={() => void stopActiveFunctionalRun()}
          onRunAgain={() => void execution.handleStartFunctional()}
          onRerunFailed={(payload) =>
            void execution.handleStartFunctional(payload.failedItemIds, {
              sourceReportId: payload.sourceReportId,
              onlyIterations: payload.onlyIterations,
            })
          }
          onBackToSetup={() => updatePerformanceTab(tab.id, { viewMode: 'setup' })}
          onSelectHistoryReport={(selected) => {
            setFunctionalReport(selected);
            updatePerformanceTab(tab.id, { viewMode: 'report', viewingFunctionalReportId: selected.id, isSessionOnlyImported: false, sessionOnlyReason: '' });
          }}
          onDeleteHistoryReport={(reportId) => {
            removeFunctionalReport?.(reportId);
            void deleteFunctionalReport(reportId, scopeKey).then(() => {
              void listFunctionalReports(scopeKey).then(history.setRecentFunctionalReports);
            });
          }}
          onExportHtml={(r) => void downloadExportArtifact(r, 'html', 'functional', exportFunctionalReportHtml(r), t('runner.tab.filterHtmlReport'), 'text/html')}
          onExportJson={(r) => void downloadExportArtifact(r, 'json', 'functional', exportFunctionalReportJson(r), t('runner.tab.filterJsonReport'), 'application/json')}
          onExportJunitXml={(r) => void downloadExportArtifact(r, 'xml', 'junit', exportFunctionalReportJunitXml(r), t('runner.tab.filterJunitReport'), 'application/xml')}
          onExportMarkdown={(r) => void downloadExportArtifact(r, 'md', 'functional', exportFunctionalReportMarkdown(r), t('runner.tab.filterMarkdownReport'), 'text/markdown')}
          onCopyMarkdown={(r) => copyMarkdownSummary(exportFunctionalReportMarkdown(r))}
          onShareReport={(r) => void downloadShareBundle(r, 'functional')}
          onImportReportFile={() => void handleImportReportFromRunner()}
          onAttachToCollection={(col) =>
            void reportImporter.attachSessionReportToCollection({
              kind: 'functional',
              funcReport: viewingFunctionalReport,
              collection: col,
              currentTabId: tab.id,
              onAttachedSaved: history.refreshSavedReports,
            })
          }
        />
        <ReportImportResolveModal prompt={reportImporter.resolvePrompt} onResolve={reportImporter.handleResolveChoice} />
        {history.deleteModalElement}
      </>
    );
  }

  if ((tab.viewMode === 'running' || tab.viewMode === 'report') && !isFunctionalMode && !isChainedMode && viewingReport) {
    return (
      <>
        <input
          ref={history.baselineFileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => void history.handleBaselineInputChange(e)}
        />
        <PerformanceReportView
          report={viewingReport}
          recentReports={history.tabRecentReports}
          isAnotherRunActive={isAnotherRunActive}
          isSessionOnlyImported={Boolean(tab.isSessionOnlyImported)}
          sessionOnlyReason={tab.sessionOnlyReason}
          availableCollections={collections}
          cloudSync={history.buildCloudSyncProps('performance', viewingReport, history.mergedPerfHistoryItems)}
          compareScopeItems={history.mergedCompareScopePerfItems}
          onLoadCompareBaselineItem={async (item) => {
            if (item.localReport) return item.localReport;
            if (!item.cloudReportId) return null;
            return history.fetchAndHydrateCloudReport<PerformanceRunReport>(item.cloudReportId);
          }}
          onStopRun={() => void stopActivePerformanceRun()}
          onRunAgain={() => void execution.handleStartRun()}
          onBackToSetup={() => updatePerformanceTab(tab.id, { viewMode: 'setup' })}
          onSelectHistoryReport={(selected) => {
            setPerformanceReport(selected);
            updatePerformanceTab(tab.id, { viewMode: 'report', viewingReportId: selected.id, isSessionOnlyImported: false, sessionOnlyReason: '' });
          }}
          onDeleteHistoryReport={(reportId) => {
            removePerformanceReport?.(reportId);
            void deletePerfReport(reportId, scopeKey).then(() => {
              void listPerfReports(scopeKey).then(history.setRecentReports);
            });
          }}
          onLoadBaselineJson={history.handleLoadBaselineJson}
          onExportHtml={(r, baseline) => void downloadExportArtifact(r, 'html', baseline ? 'compare' : '', exportPerformanceReportHtml(r, baseline), t('runner.tab.filterHtmlReport'), 'text/html')}
          onExportJson={(r) => void downloadExportArtifact(r, 'json', '', exportPerformanceReportJson(r), t('runner.tab.filterJsonReport'), 'application/json')}
          onExportEndpointsCsv={(r) => void downloadExportArtifact(r, 'csv', 'endpoints', exportPerformanceEndpointsCsv(r), t('runner.tab.filterCsvSummary'), 'text/csv')}
          onExportTimeSeriesCsv={(r) => void downloadExportArtifact(r, 'csv', 'timeseries', exportPerformanceTimeSeriesCsv(r), t('runner.tab.filterCsvTimeSeries'), 'text/csv')}
          onExportMarkdown={(r, baseline) => void downloadExportArtifact(r, 'md', baseline ? 'compare' : '', exportPerformanceReportMarkdown(r, baseline), t('runner.tab.filterMarkdownReport'), 'text/markdown')}
          onCopyMarkdown={(r, baseline) => copyMarkdownSummary(exportPerformanceReportMarkdown(r, baseline))}
          onShareReport={(r) => void downloadShareBundle(r, 'performance')}
          onImportReportFile={() => void handleImportReportFromRunner()}
          onAttachToCollection={(col) =>
            void reportImporter.attachSessionReportToCollection({
              kind: 'performance',
              perfReport: viewingReport,
              collection: col,
              currentTabId: tab.id,
              onAttachedSaved: history.refreshSavedReports,
            })
          }
        />
        <ReportImportResolveModal prompt={reportImporter.resolvePrompt} onResolve={reportImporter.handleResolveChoice} />
        {history.deleteModalElement}
      </>
    );
  }

  const handleSwitchRunnerMode = (nextMode: RunnerMode) => {
    if (isThisTabRunning || nextMode === runnerMode) return;
    if (isSavedChainTab && nextMode !== 'chained') return;
    setTabStartError(null);
    const shouldSyncFuncIterations =
      nextMode === 'functional' && tab.dataFile && tab.dataFile.rowCount > 0 && functionalConfig.iterations === 1;
    const shouldSyncChainedIterations =
      nextMode === 'chained' && tab.dataFile && tab.dataFile.rowCount > 0 && chainedConfig.iterations === 1;
    const shouldSeedChainSteps =
      nextMode === 'chained' && (!tab.chainSteps || tab.chainSteps.length === 0) && tab.items.length > 0;
    const nextChainedConfig =
      nextMode === 'chained' && (shouldSeedChainSteps || shouldSyncChainedIterations)
        ? {
            ...(tab.chainedConfig || createDefaultChainedRunnerConfig()),
            ...(shouldSyncChainedIterations ? { iterations: tab.dataFile!.rowCount } : {}),
          }
        : undefined;
    updatePerformanceTab(tab.id, {
      runnerMode: nextMode,
      title: replaceRunnerTabTitleMode(tab.title, nextMode),
      ...(shouldSeedChainSteps ? { chainSteps: buildChainStepsFromDescriptors(tab.items, tab.collectionId || '') } : {}),
      ...(nextChainedConfig ? { chainedConfig: nextChainedConfig } : {}),
      ...(shouldSyncFuncIterations ? { functionalConfig: { ...functionalConfig, iterations: tab.dataFile!.rowCount } } : {}),
    });
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-app">
      <RunnerSetupHeaderBar
        tab={tab}
        runnerMode={runnerMode}
        performanceSubMode={performanceSubMode}
        isChainedMode={isChainedMode}
        isFunctionalMode={isFunctionalMode}
        isSavedChainTab={isSavedChainTab}
        isThisTabRunning={isThisTabRunning}
        isAnotherRunActive={isAnotherRunActive}
        activeConfigValidationError={activeConfigValidationError}
        platformId={platformId}
        maxVUs={limits.maxVUs}
        isSavingAsChain={chainEditor.isSavingAsChain}
        saveAsChainName={chainEditor.saveAsChainName}
        chainSaveFeedback={chainEditor.chainSaveFeedback}
        loadingCloudReportId={history.loadingCloudReportId}
        mergedChainHistoryItems={history.mergedChainHistoryItems}
        mergedFuncHistoryItems={history.mergedFuncHistoryItems}
        mergedPerfHistoryItems={history.mergedPerfHistoryItems}
        onSwitchRunnerMode={handleSwitchRunnerMode}
        onSetIsSavingAsChain={chainEditor.setIsSavingAsChain}
        onSetSaveAsChainName={chainEditor.setSaveAsChainName}
        onSaveChainToLibrary={(explicitName) => void chainEditor.handleSaveChainToLibrary(explicitName)}
        onOpenLatestReport={(kind, item) => void history.openReportFromHistoryItem(kind, item)}
        onStartPrimaryRun={() =>
          void (isChainedMode
            ? execution.handleStartChained({ runMode: 'all' })
            : isFunctionalMode
              ? execution.handleStartFunctional()
              : execution.handleStartRun())
        }
      />

      {startError && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300 shrink-0">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{startError}</span>
        </div>
      )}

      {history.cloudErrorByKind[runnerMode] && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300 shrink-0">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{history.cloudErrorByKind[runnerMode]}</span>
        </div>
      )}

      {isAnotherRunActive && (
        <div className="mx-4 mt-3 flex items-center justify-between gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300 shrink-0">
          <span>{t('runner.tab.anotherRunActiveBanner')}</span>
          <button
            type="button"
            onClick={() => {
              void stopActivePerformanceRun();
              void stopActiveFunctionalRun();
              void stopActiveChainedRun();
            }}
            className="rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-500"
          >
            {t('runner.tab.stopActiveRun')}
          </button>
        </div>
      )}

      <RunnerSetupSplitPane
        tab={tab}
        runnerMode={runnerMode}
        performanceSubMode={performanceSubMode}
        stressConfig={stressConfig}
        functionalConfig={functionalConfig}
        chainedConfig={chainedConfig}
        isChainedMode={isChainedMode}
        isFunctionalMode={isFunctionalMode}
        isAnotherRunActive={isAnotherRunActive}
        isThisTabRunning={isThisTabRunning}
        chainSteps={chainSteps}
        selectedChainStepId={selectedChainStepId}
        selectedChainStep={selectedChainStep}
        selectedChainStepLiveName={selectedChainStepLive?.liveName}
        availableConditionVariables={availableConditionVariables}
        collections={collections}
        openTabs={openTabs}
        sourceCollection={sourceCollection}
        activeEnvironment={activeEnvironment}
        initialItems={initialItemsCache[tab.id] || tab.items}
        loopEndpoints={loopEndpoints}
        dataRowsInMemory={dataRowsInMemory}
        platformId={platformId}
        adapter={adapter}
        onSelectChainStep={(stepId) => setSelectedChainStepByTab((prev) => ({ ...prev, [tab.id]: stepId }))}
        onUpdateChainSteps={chainEditor.handleUpdateChainSteps}
        onUpdateChainStep={chainEditor.handleUpdateChainStep}
        onStartChained={(options) => void execution.handleStartChained(options)}
        onUpdateTab={(patch) => updatePerformanceTab(tab.id, patch)}
        onValidationChange={(err) =>
          setConfigValidationErrorByTab((prev) =>
            (prev[tab.id] || null) === err ? prev : { ...prev, [tab.id]: err },
          )
        }
      />
      <ReportImportResolveModal prompt={reportImporter.resolvePrompt} onResolve={reportImporter.handleResolveChoice} />
    </div>
  );
};
