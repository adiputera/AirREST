import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, Flame, History, Link2, Play, Save } from 'lucide-react';
import { t } from '../../i18n';
import type {
  ChainedRunReport,
  ChainedRunScopeMode,
  ChainStepDefinition,
  ChainVariableExtractor,
  CloudReportKind,
  CloudReportListItem,
  FunctionalRunReport,
  MergedReportHistoryItem,
  OpenPerformanceTab,
  PerformanceRunReport,
  PerformanceSubMode,
  ProjectRole,
  RunnerMode,
  SavedChain,
} from '../../types/api';
import { useCloudClient, usePlatformAdapter, useProductPolicy } from '../../context';
import { useStoreContext } from '../../store/storeContext';
import { useApiStore } from '../../store/useApiStore';
import { getActivePerformanceRun, startPerformanceTest, stopActivePerformanceRun } from '../../lib/perfRunner';
import {
  getActiveFunctionalRun,
  startFunctionalRun,
  stopActiveFunctionalRun,
} from '../../lib/functionalRunner';
import {
  getActiveChainedRun,
  startChainedRun,
  stopActiveChainedRun,
} from '../../lib/chainedRunner';
import {
  buildPerfScopeKey,
  deleteChainedReport,
  deleteFunctionalReport,
  deletePerfReport,
  listChainedReports,
  listFunctionalReports,
  listPerfReports,
  saveChainedReport,
  saveFunctionalReport,
  savePerfReport,
  updateChainedReportCloudMeta,
  updateFunctionalReportCloudMeta,
  updatePerfReportCloudMeta,
} from '../../lib/perfStorage';
import {
  apiDeleteCloudReport,
  apiGetCloudReport,
  apiListCloudReports,
  apiSyncCloudReport,
} from '../../lib/cloudApi';
import {
  buildCloudReportUploadPayload,
  canDeleteCloudReport,
  canSyncReportToCloud,
  findStaleLocalSyncedReportIds,
  mergeLocalAndCloudReports,
} from '../../lib/cloudReports';
import {
  buildChainStepsFromDescriptors,
  createDefaultChainedRunnerConfig,
  createDefaultFunctionalRunnerConfig,
  replaceRunnerTabTitleMode,
  syncRunnerTabItemsFromSource,
  validateChainedRunnerPreflight,
  validateRunnerPreflight,
} from '../../lib/perfLaunch';
import { getFunctionalRunVariablesSnapshot } from '../../lib/functionalSessionStore';
import { hasChainedSnapshotForStep } from '../../lib/chainSessionStore';
import { isSensitiveVariableName } from '../../lib/chainExtractor';
import { resolveLiveChainStepRequest } from '../../lib/chainOverrides';
import {
  exportChainedReportHtml,
  exportChainedReportJson,
  exportChainedReportJunitXml,
  exportChainedReportMarkdown,
} from '../../lib/chainReportExporter';
import {
  clearPerformanceTabDataRows,
  getPerformanceTabDataRows,
  getPerformanceTabRawDataRows,
  setPerformanceTabDataRows,
} from '../../lib/perfDataFile';
import { parseImportedPerformanceReport } from '../../lib/perfComparison';
import { captureImportTarget, isImportTargetMatching, MAX_IMPORT_FILE_BYTES } from '../../lib/importBatch';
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
import { compileStressConfigToLoadProfile, createDefaultStressTestConfig } from '../../lib/stressTestMath';
import { buildVariableMap, findCollectionContainingItem } from '../../lib/variables';
import { RunSequencePanel } from './RunSequencePanel';
import { LoadProfileEditor } from './LoadProfileEditor';
import { StressTestConfigPanel } from './StressTestConfigPanel';
import { FunctionalConfigPanel } from './FunctionalConfigPanel';
import { ChainStepPipelinePanel } from './ChainStepPipelinePanel';
import { ChainStepConfigPanel, type ChainConditionVariableOption } from './ChainStepConfigPanel';
import { ChainedReportView } from './ChainedReportView';
import { DataFilePanel } from './DataFilePanel';
import { ThresholdRulesEditor } from './ThresholdRulesEditor';
import { PerformanceReportView } from './PerformanceReportView';
import { FunctionalReportView } from './FunctionalReportView';
import { ReportImportResolveModal } from './ReportImportResolveModal';
import { useReportImporter } from './useReportImporter';
import {
  CloudReportDeleteModal,
  type CloudReportViewSyncProps,
  type PendingCloudDeleteState,
} from './CloudReportSyncControls';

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
    [openPerformanceTabs, selectedPerformanceTabId]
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
    [workspaceMode, activeOfflineWorkspaceId, cloudConfig]
  );

  const [recentReports, setRecentReports] = useState<PerformanceRunReport[]>([]);
  const [recentFunctionalReports, setRecentFunctionalReports] = useState<FunctionalRunReport[]>([]);
  const [recentChainedReports, setRecentChainedReports] = useState<ChainedRunReport[]>([]);
  const [startErrorByTab, setStartErrorByTab] = useState<Record<string, string | null>>({});
  const [configValidationErrorByTab, setConfigValidationErrorByTab] = useState<Record<string, string | null>>({});
  const [selectedChainStepByTab, setSelectedChainStepByTab] = useState<Record<string, string | null>>({});
  const [chainSaveFeedback, setChainSaveFeedback] = useState<string | null>(null);
  const [isSavingAsChain, setIsSavingAsChain] = useState(false);
  const [saveAsChainName, setSaveAsChainName] = useState('');
  const [initialItemsCache, setInitialItemsCache] = useState<Record<string, OpenPerformanceTab['items']>>({});
  const baselineFileInputRef = useRef<HTMLInputElement | null>(null);
  const baselineResolverRef = useRef<((res: { report?: PerformanceRunReport; error?: string } | null) => void) | null>(null);

  const cloudFeatureVisible = Boolean(productPolicy.workspace.cloud);
  const isCloudSession = Boolean(
    cloudFeatureVisible &&
      workspaceMode === 'cloud' &&
      cloudConfig?.apiUrl &&
      cloudConfig?.token &&
      cloudConfig?.activeScope &&
      cloudConfig.activeScope.type !== 'offline_workspace'
  );
  const userProjectRole = (
    cloudConfig?.activeScope?.role && cloudConfig.activeScope.role !== 'owner'
      ? cloudConfig.activeScope.role
      : undefined
  ) as ProjectRole | undefined;
  const isSuperadmin = cloudConfig?.user?.role === 'superadmin';

  const scopeGenerationRef = useRef(0);
  const cloudSessionCacheRef = useRef<
    Map<string, PerformanceRunReport | FunctionalRunReport | ChainedRunReport>
  >(new Map());
  const [cloudPerfScopeItems, setCloudPerfScopeItems] = useState<CloudReportListItem[]>([]);
  const [cloudFuncItems, setCloudFuncItems] = useState<CloudReportListItem[]>([]);
  const [cloudChainItems, setCloudChainItems] = useState<CloudReportListItem[]>([]);
  const [cloudAllChainItems, setCloudAllChainItems] = useState<CloudReportListItem[]>([]);
  const [showAllCloudChains, setShowAllCloudChains] = useState(false);
  const [isLoadingCloudByKind, setIsLoadingCloudByKind] = useState<Record<CloudReportKind, boolean>>({
    performance: false,
    functional: false,
    chained: false,
  });
  const [isLoadingAllCloudChains, setIsLoadingAllCloudChains] = useState(false);
  const [cloudErrorByKind, setCloudErrorByKind] = useState<Record<CloudReportKind, string | null>>({
    performance: null,
    functional: null,
    chained: null,
  });
  const [loadingCloudReportId, setLoadingCloudReportId] = useState<string | null>(null);
  const [isSyncingByKind, setIsSyncingByKind] = useState<Record<CloudReportKind, boolean>>({
    performance: false,
    functional: false,
    chained: false,
  });
  const [syncErrorByKind, setSyncErrorByKind] = useState<Record<CloudReportKind, string | null>>({
    performance: null,
    functional: null,
    chained: null,
  });
  const [pendingCloudDelete, setPendingCloudDelete] = useState<PendingCloudDeleteState | null>(null);

  useEffect(() => {
    scopeGenerationRef.current += 1;
    cloudSessionCacheRef.current.clear();
    setCloudPerfScopeItems([]);
    setCloudFuncItems([]);
    setCloudChainItems([]);
    setCloudAllChainItems([]);
    setShowAllCloudChains(false);
    setPendingCloudDelete(null);
    setLoadingCloudReportId(null);
    setCloudErrorByKind({ performance: null, functional: null, chained: null });
    setSyncErrorByKind({ performance: null, functional: null, chained: null });
  }, [scopeKey, cloudConfig?.token]);

  useEffect(() => {
    if (!tab) return;
    setInitialItemsCache((prev) => (prev[tab.id] ? prev : { ...prev, [tab.id]: tab.items }));
  }, [tab]);

  const listCloudReportsForSession = async (
    kind: CloudReportKind,
    opts: { sourceId?: string; chainId?: string; includeAll?: boolean }
  ): Promise<CloudReportListItem[]> => {
    if (!isCloudSession || !cloudConfig?.apiUrl || !cloudConfig?.activeScope) return [];
    const scope = cloudConfig.activeScope;
    if (scope.type === 'offline_workspace') return [];
    return cloudClient
      ? cloudClient.listCloudReports(
          cloudConfig.apiUrl,
          cloudConfig.token,
          { scope, kind, ...opts },
          cloudConfig.refreshToken
        )
      : apiListCloudReports(
          cloudConfig.apiUrl,
          cloudConfig.token,
          { scope, kind, ...opts },
          cloudConfig.refreshToken
        );
  };

  const reconcileStaleLocalSyncedFlags = async (
    kind: CloudReportKind,
    localList: Array<PerformanceRunReport | FunctionalRunReport | ChainedRunReport>,
    cloudItems: CloudReportListItem[],
    capturedScopeKey: string,
    capturedGen: number
  ) => {
    const staleIds = findStaleLocalSyncedReportIds(localList, cloudItems);
    if (staleIds.length === 0) return;

    for (const id of staleIds) {
      if (scopeGenerationRef.current !== capturedGen) return;
      if (kind === 'performance') {
        const updated = await updatePerfReportCloudMeta(capturedScopeKey, id, null);
        if (updated && scopeGenerationRef.current === capturedGen && activeStore.getState().performanceReports?.[id]) {
          setPerformanceReport(updated);
        }
      } else if (kind === 'functional') {
        const updated = await updateFunctionalReportCloudMeta(capturedScopeKey, id, null);
        if (updated && scopeGenerationRef.current === capturedGen && activeStore.getState().functionalReports?.[id]) {
          setFunctionalReport(updated);
        }
      } else {
        const updated = await updateChainedReportCloudMeta(capturedScopeKey, id, null);
        if (updated && scopeGenerationRef.current === capturedGen && activeStore.getState().chainedReports?.[id]) {
          setChainedReport(updated);
        }
      }
    }

    if (scopeGenerationRef.current !== capturedGen) return;
    if (kind === 'performance') {
      void listPerfReports(capturedScopeKey).then((list) => {
        if (scopeGenerationRef.current === capturedGen) setRecentReports(list);
      });
    } else if (kind === 'functional') {
      void listFunctionalReports(capturedScopeKey).then((list) => {
        if (scopeGenerationRef.current === capturedGen) setRecentFunctionalReports(list);
      });
    } else {
      void listChainedReports(capturedScopeKey).then((list) => {
        if (scopeGenerationRef.current === capturedGen) setRecentChainedReports(list);
      });
    }
  };

  const refreshCloudHistoryForTab = async (kind: CloudReportKind) => {
    if (!tab || tab.isSessionOnlyImported || tab.sourceType === 'imported' || !isCloudSession) return;
    const capturedGen = scopeGenerationRef.current;
    const capturedScopeKey = scopeKey;
    const capturedSourceId = tab.sourceId;
    const capturedChainId = tab.chainId;

    setIsLoadingCloudByKind((prev) => ({ ...prev, [kind]: true }));
    setCloudErrorByKind((prev) => ({ ...prev, [kind]: null }));

    try {
      if (kind === 'performance') {
        const allItems = await listCloudReportsForSession('performance', { includeAll: true });
        if (scopeGenerationRef.current !== capturedGen) return;
        setCloudPerfScopeItems(allItems);
        const tabCloudItems = allItems.filter((item) => item.source_id === capturedSourceId);
        const localFiltered = (await listPerfReports(capturedScopeKey)).filter(
          (r) => r.sourceId === capturedSourceId
        );
        await reconcileStaleLocalSyncedFlags('performance', localFiltered, tabCloudItems, capturedScopeKey, capturedGen);
      } else if (kind === 'functional') {
        const items = await listCloudReportsForSession('functional', { sourceId: capturedSourceId });
        if (scopeGenerationRef.current !== capturedGen) return;
        setCloudFuncItems(items);
        const localFiltered = (await listFunctionalReports(capturedScopeKey)).filter(
          (r) => r.sourceId === capturedSourceId
        );
        await reconcileStaleLocalSyncedFlags('functional', localFiltered, items, capturedScopeKey, capturedGen);
      } else {
        const items = await listCloudReportsForSession('chained', {
          sourceId: capturedSourceId,
          chainId: capturedChainId,
        });
        if (scopeGenerationRef.current !== capturedGen) return;
        setCloudChainItems(items);
        const localFiltered = (await listChainedReports(capturedScopeKey)).filter(
          (r) => (capturedChainId && r.chainId === capturedChainId) || r.sourceId === capturedSourceId
        );
        await reconcileStaleLocalSyncedFlags('chained', localFiltered, items, capturedScopeKey, capturedGen);
      }
    } catch (err) {
      if (scopeGenerationRef.current !== capturedGen) return;
      setCloudErrorByKind((prev) => ({
        ...prev,
        [kind]: err instanceof Error ? err.message : t('runner.tab.loadCloudReportsFailed'),
      }));
    } finally {
      if (scopeGenerationRef.current === capturedGen) {
        setIsLoadingCloudByKind((prev) => ({ ...prev, [kind]: false }));
      }
    }
  };

  const refreshAllCloudChainItemsInScope = async () => {
    if (!isCloudSession) return;
    const capturedGen = scopeGenerationRef.current;
    setIsLoadingAllCloudChains(true);
    try {
      const items = await listCloudReportsForSession('chained', { includeAll: true });
      if (scopeGenerationRef.current !== capturedGen) return;
      setCloudAllChainItems(items);
    } catch (err) {
      if (scopeGenerationRef.current !== capturedGen) return;
      setCloudErrorByKind((prev) => ({
        ...prev,
        chained: err instanceof Error ? err.message : t('runner.tab.loadCloudChainReportsFailed'),
      }));
    } finally {
      if (scopeGenerationRef.current === capturedGen) {
        setIsLoadingAllCloudChains(false);
      }
    }
  };

  useEffect(() => {
    if (!tab || tab.isSessionOnlyImported || tab.sourceType === 'imported' || !isCloudSession) return;
    const activeKind: CloudReportKind =
      tab.runnerMode === 'functional'
        ? 'functional'
        : tab.runnerMode === 'chained'
          ? 'chained'
          : 'performance';
    void refreshCloudHistoryForTab(activeKind);
  }, [isCloudSession, scopeKey, tab?.id, tab?.runnerMode, tab?.sourceId, tab?.chainId, tab?.isSessionOnlyImported]);

  useEffect(() => {
    let cancelled = false;
    void listPerfReports(scopeKey).then((list) => {
      if (!cancelled) setRecentReports(list);
    });
    void listFunctionalReports(scopeKey).then((list) => {
      if (!cancelled) setRecentFunctionalReports(list);
    });
    void listChainedReports(scopeKey).then((list) => {
      if (!cancelled) setRecentChainedReports(list);
    });
    return () => {
      cancelled = true;
    };
  }, [scopeKey, tab?.viewingReportId, tab?.viewingFunctionalReportId, tab?.viewingChainedReportId]);

  const refreshSavedReports = () => {
    void listPerfReports(scopeKey).then(setRecentReports);
    void listFunctionalReports(scopeKey).then(setRecentFunctionalReports);
    void listChainedReports(scopeKey).then(setRecentChainedReports);
  };

  const tabRecentReports = useMemo(() => {
    if (!tab || tab.isSessionOnlyImported || tab.sourceType === 'imported') return [];
    return recentReports.filter((r) => r.sourceId === tab.sourceId);
  }, [recentReports, tab]);

  const tabRecentFunctionalReports = useMemo(() => {
    if (!tab || tab.isSessionOnlyImported || tab.sourceType === 'imported') return [];
    return recentFunctionalReports.filter((r) => r.sourceId === tab.sourceId);
  }, [recentFunctionalReports, tab]);

  const tabRecentChainedReports = useMemo(() => {
    if (!tab || tab.isSessionOnlyImported || tab.sourceType === 'imported') return [];
    return recentChainedReports.filter(
      (r) => (tab.chainId && r.chainId === tab.chainId) || r.sourceId === tab.sourceId
    );
  }, [recentChainedReports, tab]);

  const tabCloudPerfItems = useMemo(() => {
    if (!tab || tab.isSessionOnlyImported || tab.sourceType === 'imported') return [];
    return cloudPerfScopeItems.filter((r) => r.source_id === tab.sourceId);
  }, [cloudPerfScopeItems, tab]);

  const mergedPerfHistoryItems = useMemo(
    () => (isCloudSession ? mergeLocalAndCloudReports(tabRecentReports, tabCloudPerfItems) : mergeLocalAndCloudReports(tabRecentReports, [])),
    [isCloudSession, tabRecentReports, tabCloudPerfItems]
  );

  const mergedCompareScopePerfItems = useMemo(
    () => (isCloudSession ? mergeLocalAndCloudReports(recentReports, cloudPerfScopeItems) : mergeLocalAndCloudReports(recentReports, [])),
    [isCloudSession, recentReports, cloudPerfScopeItems]
  );

  const mergedFuncHistoryItems = useMemo(
    () => (isCloudSession ? mergeLocalAndCloudReports(tabRecentFunctionalReports, cloudFuncItems) : mergeLocalAndCloudReports(tabRecentFunctionalReports, [])),
    [isCloudSession, tabRecentFunctionalReports, cloudFuncItems]
  );

  const mergedChainHistoryItems = useMemo(
    () => (isCloudSession ? mergeLocalAndCloudReports(tabRecentChainedReports, cloudChainItems) : mergeLocalAndCloudReports(tabRecentChainedReports, [])),
    [isCloudSession, tabRecentChainedReports, cloudChainItems]
  );

  const extraScopeChainHistoryItems = useMemo(() => {
    if (!isCloudSession) return [];
    const matchedIds = new Set(mergedChainHistoryItems.map((i) => i.cloudReportId || i.clientReportId));
    const unmatchedCloud = cloudAllChainItems.filter(
      (c) => !matchedIds.has(c.id) && !matchedIds.has(c.client_report_id)
    );
    return mergeLocalAndCloudReports<ChainedRunReport>([], unmatchedCloud);
  }, [isCloudSession, mergedChainHistoryItems, cloudAllChainItems]);

  if (!tab) return null;

  const startError = startErrorByTab[tab.id] || null;
  const setTabStartError = (msg: string | null, targetTabId = tab.id) => {
    setStartErrorByTab((prev) => ({ ...prev, [targetTabId]: msg }));
  };

  const runnerMode: RunnerMode = tab.runnerMode || 'performance';
  const isFunctionalMode = runnerMode === 'functional';
  const isChainedMode = runnerMode === 'chained';
  const performanceSubMode: PerformanceSubMode = tab.performanceSubMode === 'stress' ? 'stress' : 'load';
  const stressConfig = tab.stressConfig || createDefaultStressTestConfig(limits.maxVUs);
  const activeConfigValidationError =
    tab.viewMode === 'setup' ? configValidationErrorByTab[tab.id] || null : null;
  const isSavedChainTab = tab.sourceType === 'chain';
  const functionalConfig = tab.functionalConfig || createDefaultFunctionalRunnerConfig();
  const chainedConfig = tab.chainedConfig || createDefaultChainedRunnerConfig();
  const chainSteps: ChainStepDefinition[] = tab.chainSteps || [];

  const activePerfRun = getActivePerformanceRun();
  const activeFuncRun = getActiveFunctionalRun();
  const activeChainRun = getActiveChainedRun();
  const isAnotherRunActive = Boolean(
    (activePerfRun && activePerfRun.tabId !== tab.id) ||
      (activeFuncRun && activeFuncRun.tabId !== tab.id) ||
      (activeChainRun && activeChainRun.tabId !== tab.id)
  );
  const isThisTabRunning = Boolean(
    (activePerfRun && activePerfRun.tabId === tab.id) ||
      (activeFuncRun && activeFuncRun.tabId === tab.id) ||
      (activeChainRun && activeChainRun.tabId === tab.id)
  );

  const viewingReport = tab.viewingReportId
    ? performanceReports?.[tab.viewingReportId] ||
      recentReports.find((r) => r.id === tab.viewingReportId) ||
      null
    : null;

  const viewingFunctionalReport = tab.viewingFunctionalReportId
    ? functionalReports?.[tab.viewingFunctionalReportId] ||
      recentFunctionalReports.find((r) => r.id === tab.viewingFunctionalReportId) ||
      null
    : null;

  const viewingChainedReport = tab.viewingChainedReportId
    ? chainedReports?.[tab.viewingChainedReportId] ||
      recentChainedReports.find((r) => r.id === tab.viewingChainedReportId) ||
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

    // 1. Upstream steps' enabled Response Extractors (highest precedence; later upstream step overrides earlier)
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

    // 2. Data File columns
    for (const col of tab.dataFile?.columns || []) {
      const varName = col?.trim();
      if (!varName || byName.has(varName)) continue;
      byName.set(varName, {
        name: varName,
        source: 'data_file',
        sourceLabel: t('runner.tab.varSourceDataFile'),
        isSecret: isSensitiveVariableName(varName),
      });
    }

    // 3. Chain Initial Variables
    for (const iv of chainedConfig.initialVariables || []) {
      if (!iv.enabled) continue;
      const varName = iv.key?.trim();
      if (!varName || byName.has(varName)) continue;
      byName.set(varName, {
        name: varName,
        source: 'chain_initial',
        sourceLabel: t('runner.tab.varSourceChainInitial'),
        isSecret: isSensitiveVariableName(varName),
      });
    }

    // 4. Active Environment Variables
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

  const sourceCollection = tab.collectionId
    ? collections.find((c) => c.id === tab.collectionId) || null
    : null;

  const setupSet = new Set(tab.setupItemIds);
  const loopEndpoints = (tab.items || []).filter(
    (it) => it.selected && !(tab.executionMode === 'pre_run_setup' && setupSet.has(it.id))
  );

  const dataRowsInMemory = getPerformanceTabDataRows(tab.id);
  const rawDataRowsInMemory = getPerformanceTabRawDataRows(tab.id);

  const resolveActiveEnvVariables = (): Record<string, string> => {
    const activeEnv = environments.find((e) => e.id === activeEnvironmentId);
    return buildVariableMap(activeEnv?.variables);
  };

  const resolveCollectionContext = () => {
    const col =
      sourceCollection ||
      findCollectionContainingItem(collections, tab.sourceId) ||
      (chainSteps[0]?.collectionId ? collections.find((c) => c.id === chainSteps[0].collectionId) || null : null);
    return {
      collectionId: col?.id || null,
      collectionVariables: buildVariableMap(col?.variables),
    };
  };

  const isSameSessionOwner = (targetBinding: ReturnType<typeof captureImportTarget>) => {
    const s = activeStore.getState();
    const liveGen =
      typeof s.getCloudSessionGeneration === 'function'
        ? s.getCloudSessionGeneration()
        : targetBinding.sessionGeneration;
    if (targetBinding.workspaceMode === 'offline') {
      return s.workspaceMode !== 'cloud';
    }
    return (
      s.workspaceMode === 'cloud' &&
      Boolean(s.cloudConfig?.token) &&
      liveGen === targetBinding.sessionGeneration &&
      s.cloudConfig?.user?.id === targetBinding.cloudUserId &&
      s.cloudConfig?.apiUrl === targetBinding.cloudApiUrl
    );
  };

  const makeOAuth2TokenRefreshHandler = (
    targetBinding: ReturnType<typeof captureImportTarget>,
    capturedScopeKey: string
  ) => {
    return (tok: import('../../types/api').StoredOAuth2Token) => {
      if (!isImportTargetMatching(activeStore.getState(), targetBinding)) return;
      if (activeStore.getState().getActiveOAuth2ScopeKey() === capturedScopeKey) {
        activeStore.setState((s) => ({
          oauth2Tokens: { ...(s.oauth2Tokens || {}), [tok.id]: tok },
          oauth2TokensScopeKey: capturedScopeKey,
        }));
      }
    };
  };

  const handleStartRun = async () => {
    if (tab.isSessionOnlyImported || tab.sourceType === 'imported' || tab.sourceType === 'chain') return;
    const capturedTabId = tab.id;
    setTabStartError(null, capturedTabId);

    const configInputErr = tab.viewMode === 'setup' ? configValidationErrorByTab[capturedTabId] : null;
    if (configInputErr) {
      setTabStartError(configInputErr, capturedTabId);
      return;
    }

    const synced = syncRunnerTabItemsFromSource(tab, collections, openTabs);
    const effectiveItems = synced.items;
    const effectiveSetupIds = synced.setupItemIds;
    if (synced.changed) {
      updatePerformanceTab(capturedTabId, {
        items: effectiveItems,
        setupItemIds: effectiveSetupIds,
      });
    }

    const preflight = validateRunnerPreflight({
      items: effectiveItems,
      executionMode: tab.executionMode,
      setupItemIds: effectiveSetupIds,
      dataFile: tab.dataFile,
      dataRows: dataRowsInMemory,
    });
    if (!preflight.ok) {
      setTabStartError(preflight.error || t('runner.tab.preflightFailed'), capturedTabId);
      return;
    }

    const initialVariables = resolveActiveEnvVariables();
    const { collectionVariables: initialCollectionVariables } = resolveCollectionContext();
    const targetBinding = captureImportTarget(activeStore.getState());
    const capturedScopeKey = scopeKey;
    const isRunStillBound = () => isImportTargetMatching(activeStore.getState(), targetBinding);
    const hasOpenRunnerTab = () =>
      (activeStore.getState().openPerformanceTabs || []).some((p) => p.id === capturedTabId);
    const handleOAuth2TokenRefreshed = makeOAuth2TokenRefreshHandler(targetBinding, capturedScopeKey);

    const runTitle = replaceRunnerTabTitleMode(tab.title, 'performance');
    const effectiveLoadProfile =
      performanceSubMode === 'stress'
        ? compileStressConfigToLoadProfile(stressConfig).loadProfile
        : tab.loadProfile;
    const res = await startPerformanceTest({
      tabId: capturedTabId,
      title: runTitle,
      sourceType: tab.sourceType,
      sourceId: tab.sourceId,
      items: effectiveItems,
      executionMode: tab.executionMode,
      setupItemIds: effectiveSetupIds,
      setupRefresh: tab.setupRefresh,
      runInLoopScripts: tab.runInLoopScripts,
      loadProfile: effectiveLoadProfile,
      performanceSubMode,
      ...(performanceSubMode === 'stress' ? { stressConfig } : {}),
      network: tab.network,
      dataFileMeta: tab.dataFile,
      dataRows: dataRowsInMemory,
      thresholds: tab.thresholds,
      initialVariables,
      initialCollectionVariables,
      oauth2ScopeKey: capturedScopeKey,
      oauth2Tokens: { ...(oauth2Tokens || {}) },
      onOAuth2TokenRefreshed: handleOAuth2TokenRefreshed,
      adapter: adapter || undefined,
      onUpdate: (liveReport) => {
        if (!isRunStillBound()) return;
        setPerformanceReport(liveReport);
      },
      onFinish: (finalReport) => {
        const bound = isRunStillBound();
        if (bound && hasOpenRunnerTab()) {
          setPerformanceReport(finalReport);
          updatePerformanceTab(capturedTabId, {
            viewMode: 'report',
            activeRunId: null,
            viewingReportId: finalReport.id,
          });
        }
        if (bound || isSameSessionOwner(targetBinding)) {
          void savePerfReport(capturedScopeKey, finalReport).then(() => {
            if (!isRunStillBound()) return;
            void listPerfReports(capturedScopeKey).then((list) => {
              if (isRunStillBound()) {
                setRecentReports(list);
              }
            });
          });
        }
      },
    });

    if (!res.started || !res.runId) {
      setTabStartError(res.error || t('runner.tab.startPerfFailed'), capturedTabId);
      return;
    }

    if (isRunStillBound() && hasOpenRunnerTab()) {
      updatePerformanceTab(capturedTabId, {
        title: runTitle,
        viewMode: 'running',
        activeRunId: res.runId,
        viewingReportId: res.runId,
      });
    }
  };

  const handleStartFunctional = async (
    onlyItemIds?: string[],
    options?: { sourceReportId?: string; onlyIterations?: number[] }
  ) => {
    if (tab.isSessionOnlyImported || tab.sourceType === 'imported' || tab.sourceType === 'chain') return;
    const capturedTabId = tab.id;
    setTabStartError(null, capturedTabId);

    const configInputErr = tab.viewMode === 'setup' ? configValidationErrorByTab[capturedTabId] : null;
    if (configInputErr) {
      setTabStartError(configInputErr, capturedTabId);
      return;
    }

    const synced = syncRunnerTabItemsFromSource(tab, collections, openTabs);
    const effectiveItems = synced.items;
    const effectiveSetupIds = synced.setupItemIds;
    if (synced.changed) {
      updatePerformanceTab(capturedTabId, {
        items: effectiveItems,
        setupItemIds: effectiveSetupIds,
      });
    }

    const preflight = validateRunnerPreflight({
      items: effectiveItems,
      onlyItemIds,
      dataFile: tab.dataFile,
      dataRows: dataRowsInMemory,
    });
    if (!preflight.ok) {
      setTabStartError(preflight.error || t('runner.tab.preflightFailed'), capturedTabId);
      return;
    }

    const baseEnvVariables = resolveActiveEnvVariables();
    const { collectionId: capturedColId, collectionVariables: initialCollectionVariables } = resolveCollectionContext();
    const chainedSnapshot =
      onlyItemIds && options?.sourceReportId
        ? getFunctionalRunVariablesSnapshot(options.sourceReportId)
        : undefined;
    const initialVariables = chainedSnapshot
      ? { ...baseEnvVariables, ...chainedSnapshot.env }
      : baseEnvVariables;
    const targetBinding = captureImportTarget(activeStore.getState());
    const capturedScopeKey = scopeKey;
    const capturedEnvId = activeEnvironmentId;
    const isRunStillBound = () => isImportTargetMatching(activeStore.getState(), targetBinding);
    const hasOpenRunnerTab = () =>
      (activeStore.getState().openPerformanceTabs || []).some((p) => p.id === capturedTabId);
    const handleOAuth2TokenRefreshed = makeOAuth2TokenRefreshHandler(targetBinding, capturedScopeKey);

    const runTitle = replaceRunnerTabTitleMode(tab.title, 'functional');
    const res = await startFunctionalRun({
      tabId: capturedTabId,
      title: runTitle,
      sourceType: tab.sourceType,
      sourceId: tab.sourceId,
      items: effectiveItems,
      onlyItemIds,
      onlyIterations: options?.onlyIterations,
      config: functionalConfig,
      dataFileMeta: tab.dataFile,
      dataRows: dataRowsInMemory,
      rawDataRows: rawDataRowsInMemory,
      initialVariables,
      initialCollectionVariables,
      initialLocalVariables: chainedSnapshot?.vars,
      oauth2ScopeKey: capturedScopeKey,
      oauth2Tokens: { ...(oauth2Tokens || {}) },
      onOAuth2TokenRefreshed: handleOAuth2TokenRefreshed,
      adapter: adapter || undefined,
      cookieJar: {
        sendCookies: cookieSettings?.sendCookies !== false,
        saveCookies: cookieSettings?.saveCookies !== false,
        getCookiesForUrl: getCookiesForRequestUrl,
        applyMutations: applyCookieMutations,
        captureSetCookies: captureResponseSetCookies,
      },
      onCommitEnvironmentUpdates: (updates, unsetKeys) => {
        if (!capturedEnvId || !isRunStillBound()) return [];
        return applyEnvironmentVariableUpdates(updates, unsetKeys, capturedEnvId);
      },
      onCommitCollectionVariableUpdates: (updates, unsetKeys) => {
        if (!capturedColId || !isRunStillBound()) return [];
        return applyCollectionVariableMutations(capturedColId, updates, unsetKeys);
      },
      onUpdate: (liveReport) => {
        if (!isRunStillBound()) return;
        setFunctionalReport(liveReport);
      },
      onFinish: (finalReport) => {
        const bound = isRunStillBound();
        if (bound && hasOpenRunnerTab()) {
          setFunctionalReport(finalReport);
          updatePerformanceTab(capturedTabId, {
            viewMode: 'report',
            activeFunctionalRunId: null,
            viewingFunctionalReportId: finalReport.id,
          });
        }
        if (bound || isSameSessionOwner(targetBinding)) {
          void saveFunctionalReport(capturedScopeKey, finalReport).then(() => {
            if (!isRunStillBound()) return;
            void listFunctionalReports(capturedScopeKey).then((list) => {
              if (isRunStillBound()) {
                setRecentFunctionalReports(list);
              }
            });
          });
        }
      },
    });

    if (!res.started || !res.runId) {
      setTabStartError(res.error || t('runner.tab.startFuncFailed'), capturedTabId);
      return;
    }

    if (isRunStillBound() && hasOpenRunnerTab()) {
      updatePerformanceTab(capturedTabId, {
        title: runTitle,
        runnerMode: 'functional',
        viewMode: 'running',
        activeFunctionalRunId: res.runId,
        viewingFunctionalReportId: res.runId,
      });
    }
  };

  const handleStartChained = async (options?: {
    runMode?: ChainedRunScopeMode;
    anchorStepId?: string;
    sourceReportId?: string;
  }) => {
    if (tab.isSessionOnlyImported || tab.sourceType === 'imported') return;
    const capturedTabId = tab.id;
    setTabStartError(null, capturedTabId);

    const configInputErr = tab.viewMode === 'setup' ? configValidationErrorByTab[capturedTabId] : null;
    if (configInputErr) {
      setTabStartError(configInputErr, capturedTabId);
      return;
    }

    const preflight = validateChainedRunnerPreflight({
      steps: chainSteps,
      collections,
      openRequestDrafts: openTabs,
      runMode: options?.runMode || 'all',
      anchorStepId: options?.anchorStepId,
      dataFile: tab.dataFile,
      dataRows: dataRowsInMemory,
    });
    if (!preflight.ok) {
      setTabStartError(preflight.error || t('runner.tab.preflightFailed'), capturedTabId);
      return;
    }

    const baseEnvVariables = resolveActiveEnvVariables();
    const { collectionId: capturedColId, collectionVariables: initialCollectionVariables } = resolveCollectionContext();
    const targetBinding = captureImportTarget(activeStore.getState());
    const capturedScopeKey = scopeKey;
    const capturedEnvId = activeEnvironmentId;
    const isRunStillBound = () => isImportTargetMatching(activeStore.getState(), targetBinding);
    const hasOpenRunnerTab = () =>
      (activeStore.getState().openPerformanceTabs || []).some((p) => p.id === capturedTabId);
    const handleOAuth2TokenRefreshed = makeOAuth2TokenRefreshHandler(targetBinding, capturedScopeKey);

    const runTitle = isSavedChainTab ? tab.title : replaceRunnerTabTitleMode(tab.title, 'chained');
    const res = await startChainedRun({
      tabId: capturedTabId,
      chainId: tab.chainId,
      title: runTitle,
      sourceType: tab.sourceType,
      sourceId: tab.sourceId,
      steps: chainSteps,
      collections,
      openRequestDrafts: openTabs,
      runMode: options?.runMode || 'all',
      anchorStepId: options?.anchorStepId,
      sourceReportId: options?.sourceReportId || tab.viewingChainedReportId || undefined,
      config: chainedConfig,
      dataFileMeta: tab.dataFile,
      dataRows: dataRowsInMemory,
      rawDataRows: rawDataRowsInMemory,
      initialEnvironmentVariables: baseEnvVariables,
      initialCollectionVariables,
      oauth2ScopeKey: capturedScopeKey,
      oauth2Tokens: { ...(oauth2Tokens || {}) },
      onOAuth2TokenRefreshed: handleOAuth2TokenRefreshed,
      adapter: adapter || undefined,
      cookieJar: {
        sendCookies: cookieSettings?.sendCookies !== false,
        saveCookies: cookieSettings?.saveCookies !== false,
        getCookiesForUrl: getCookiesForRequestUrl,
        applyMutations: applyCookieMutations,
        captureSetCookies: captureResponseSetCookies,
      },
      onCommitEnvironmentUpdates: (updates, unsetKeys) => {
        if (!capturedEnvId || !isRunStillBound()) return [];
        return applyEnvironmentVariableUpdates(updates, unsetKeys, capturedEnvId);
      },
      onCommitCollectionVariableUpdates: (updates, unsetKeys) => {
        if (!capturedColId || !isRunStillBound()) return [];
        return applyCollectionVariableMutations(capturedColId, updates, unsetKeys);
      },
      onUpdate: (liveReport) => {
        if (!isRunStillBound()) return;
        setChainedReport(liveReport);
      },
      onFinish: (finalReport) => {
        const bound = isRunStillBound();
        if (bound && hasOpenRunnerTab()) {
          setChainedReport(finalReport);
          updatePerformanceTab(capturedTabId, {
            viewMode: 'report',
            activeChainedRunId: null,
            viewingChainedReportId: finalReport.id,
          });
        }
        if (bound || isSameSessionOwner(targetBinding)) {
          void saveChainedReport(capturedScopeKey, finalReport).then(() => {
            if (!isRunStillBound()) return;
            void listChainedReports(capturedScopeKey).then((list) => {
              if (isRunStillBound()) {
                setRecentChainedReports(list);
              }
            });
          });
        }
      },
    });

    if (!res.started || !res.runId) {
      setTabStartError(res.error || t('runner.tab.startChainFailed'), capturedTabId);
      return;
    }

    if (isRunStillBound() && hasOpenRunnerTab()) {
      updatePerformanceTab(capturedTabId, {
        title: runTitle,
        runnerMode: 'chained',
        viewMode: 'running',
        activeChainedRunId: res.runId,
        viewingChainedReportId: res.runId,
      });
    }
  };

  const handleSaveChainToLibrary = async (explicitName?: string) => {
    const existingSaved = tab.chainId ? (savedChains || []).find((c) => c.id === tab.chainId) : undefined;
    const finalName =
      (explicitName || existingSaved?.name || tab.title.replace(/\s+—\s+(Chain|Functional|Runner|Performance)$/i, '')).trim() ||
      t('runner.tab.untitledChain');
    const now = Date.now();
    const chainPayload: SavedChain = {
      id: existingSaved?.id || `chain_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      name: finalName,
      description: existingSaved?.description,
      version: (existingSaved?.version || 0) + 1,
      steps: chainSteps,
      config: chainedConfig,
      createdAt: existingSaved?.createdAt || now,
      updatedAt: now,
    };
    const saved = await upsertSavedChain(scopeKey, chainPayload);
    updatePerformanceTab(tab.id, {
      chainId: saved.id,
      chainDirty: false,
      ...(tab.sourceType === 'chain' ? { title: saved.name } : {}),
    });
    setIsSavingAsChain(false);
    setSaveAsChainName('');
    setChainSaveFeedback(t('runner.tab.savedChainToast', { name: saved.name }));
    setTimeout(() => setChainSaveFeedback(null), 2500);
  };

  const handleUpdateChainSteps = (nextSteps: ChainStepDefinition[]) => {
    updatePerformanceTab(tab.id, { chainSteps: nextSteps, chainDirty: true });
  };

  const handleUpdateChainStep = (stepId: string, updater: (prev: ChainStepDefinition) => ChainStepDefinition) => {
    updatePerformanceTab(tab.id, (prev) => ({
      ...prev,
      chainSteps: (prev.chainSteps || []).map((s) => (s.stepId === stepId ? updater(s) : s)),
      chainDirty: true,
    }));
  };

  const handleAddExtractorFromReport = (stepId: string, extractor: Omit<ChainVariableExtractor, 'id'>) => {
    const newExt: ChainVariableExtractor = {
      ...extractor,
      id: `ext_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    };
    handleUpdateChainStep(stepId, (prev) => ({
      ...prev,
      extractors: [...(prev.extractors || []), newExt],
    }));
  };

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
    mimeType: string
  ) => {
    const slug = (report.title || 'performance-report').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const dateTag = safeReportDateTag(report.startedAt);
    const filename = `${slug}-${suffix ? `${suffix}-` : ''}${dateTag}.${ext}`;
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
    kind: 'performance' | 'functional' | 'chained'
  ) => {
    const slug = (report.title || `${kind}-report`).toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const dateTag = safeReportDateTag(report.startedAt);
    const filename = `${slug}-${dateTag}${AIRREST_REPORT_FILE_EXTENSION}`;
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
      onAttachedSaved: refreshSavedReports,
    });
    if (!res.ok && !res.cancelled && res.error) {
      setTabStartError(res.error);
    }
  };

  const handleLoadBaselineJson = async (): Promise<{
    report?: PerformanceRunReport;
    error?: string;
  } | null> => {
    if (adapter?.capabilities?.supportsNativeFileSystem && adapter.openFile) {
      try {
        const picked = await adapter.openFile({
          filters: [{ name: t('runner.tab.filterPerfJson'), extensions: ['json'] }],
        });
        if (!picked) return null;
        return parseImportedPerformanceReport(picked.content);
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) };
      }
    }

    return new Promise((resolve) => {
      baselineResolverRef.current = resolve;
      baselineFileInputRef.current?.click();
    });
  };

  const fetchAndHydrateCloudReport = async <
    T extends PerformanceRunReport | FunctionalRunReport | ChainedRunReport
  >(
    cloudId: string
  ): Promise<T | null> => {
    if (!isCloudSession || !cloudConfig?.apiUrl) return null;
    const cached = cloudSessionCacheRef.current.get(cloudId);
    if (cached) return cached as T;

    const capturedGen = scopeGenerationRef.current;
    const detail = cloudClient
      ? await cloudClient.getCloudReport<T>(cloudConfig.apiUrl, cloudConfig.token, cloudId, cloudConfig.refreshToken)
      : await apiGetCloudReport<T>(cloudConfig.apiUrl, cloudConfig.token, cloudId, cloudConfig.refreshToken);

    if (scopeGenerationRef.current !== capturedGen) return null;
    const hydrated: T = {
      ...detail.report_json,
      cloudReportId: detail.id,
      syncedAt: Date.parse(detail.created_at) || Date.now(),
      syncedByUserId: detail.created_by,
      syncedByName: detail.created_by_name,
    };
    cloudSessionCacheRef.current.set(detail.id, hydrated);
    return hydrated;
  };

  const openReportFromHistoryItem = async (
    kind: CloudReportKind,
    item: MergedReportHistoryItem<PerformanceRunReport | FunctionalRunReport | ChainedRunReport>
  ) => {
    if (item.localReport) {
      if (kind === 'performance') {
        setPerformanceReport(item.localReport as PerformanceRunReport);
        updatePerformanceTab(tab.id, {
          viewMode: 'report',
          viewingReportId: item.localReport.id,
          isSessionOnlyImported: false,
          sessionOnlyReason: '',
        });
      } else if (kind === 'functional') {
        setFunctionalReport(item.localReport as FunctionalRunReport);
        updatePerformanceTab(tab.id, {
          viewMode: 'report',
          viewingFunctionalReportId: item.localReport.id,
          isSessionOnlyImported: false,
          sessionOnlyReason: '',
        });
      } else {
        setChainedReport(item.localReport as ChainedRunReport);
        updatePerformanceTab(tab.id, {
          viewMode: 'report',
          viewingChainedReportId: item.localReport.id,
        });
      }
      return;
    }

    if (!item.cloudReportId) return;
    const capturedGen = scopeGenerationRef.current;
    setLoadingCloudReportId(item.cloudReportId);
    setCloudErrorByKind((prev) => ({ ...prev, [kind]: null }));
    try {
      const hydrated = await fetchAndHydrateCloudReport(item.cloudReportId);
      if (!hydrated || scopeGenerationRef.current !== capturedGen) return;
      if (kind === 'performance') {
        setPerformanceReport(hydrated as PerformanceRunReport);
        updatePerformanceTab(tab.id, {
          viewMode: 'report',
          viewingReportId: hydrated.id,
          isSessionOnlyImported: false,
          sessionOnlyReason: '',
        });
      } else if (kind === 'functional') {
        setFunctionalReport(hydrated as FunctionalRunReport);
        updatePerformanceTab(tab.id, {
          viewMode: 'report',
          viewingFunctionalReportId: hydrated.id,
          isSessionOnlyImported: false,
          sessionOnlyReason: '',
        });
      } else {
        setChainedReport(hydrated as ChainedRunReport);
        updatePerformanceTab(tab.id, {
          viewMode: 'report',
          viewingChainedReportId: hydrated.id,
        });
      }
    } catch (err) {
      if (scopeGenerationRef.current !== capturedGen) return;
      setCloudErrorByKind((prev) => ({
        ...prev,
        [kind]: err instanceof Error ? err.message : t('runner.tab.loadCloudReportFailed'),
      }));
    } finally {
      if (scopeGenerationRef.current === capturedGen) {
        setLoadingCloudReportId(null);
      }
    }
  };

  const handleSyncReportToCloud = async (
    kind: CloudReportKind,
    report: PerformanceRunReport | FunctionalRunReport | ChainedRunReport
  ) => {
    if (!isCloudSession || !cloudConfig?.apiUrl || !cloudConfig?.activeScope) return;
    const scope = cloudConfig.activeScope;
    const check = canSyncReportToCloud({
      cloudEnabled: cloudFeatureVisible,
      workspaceMode,
      activeScope: scope,
      userRole: userProjectRole,
      isSuperadmin,
      status: report.status,
      isSessionOnlyImported: Boolean(tab.isSessionOnlyImported),
    });
    if (!check.allowed) {
      setSyncErrorByKind((prev) => ({ ...prev, [kind]: check.reason || t('runner.tab.syncNotAllowed') }));
      return;
    }

    const built = buildCloudReportUploadPayload({
      kind,
      report,
      collections,
      scope,
    });
    if (!built.ok) {
      setSyncErrorByKind((prev) => ({ ...prev, [kind]: built.error }));
      return;
    }

    const capturedGen = scopeGenerationRef.current;
    const capturedScopeKey = scopeKey;
    setIsSyncingByKind((prev) => ({ ...prev, [kind]: true }));
    setSyncErrorByKind((prev) => ({ ...prev, [kind]: null }));
    try {
      const meta = cloudClient
        ? await cloudClient.syncCloudReport(cloudConfig.apiUrl, cloudConfig.token, built.payload, cloudConfig.refreshToken)
        : await apiSyncCloudReport(cloudConfig.apiUrl, cloudConfig.token, built.payload, cloudConfig.refreshToken);

      if (scopeGenerationRef.current !== capturedGen) return;

      const syncMeta = {
        cloudReportId: meta.id,
        syncedAt: Date.parse(meta.created_at) || Date.now(),
        syncedByUserId: meta.created_by,
        syncedByName: meta.created_by_name,
      };
      const updatedReport = { ...report, ...syncMeta };
      cloudSessionCacheRef.current.set(meta.id, updatedReport);

      if (kind === 'performance') {
        await updatePerfReportCloudMeta(capturedScopeKey, report.id, syncMeta);
        setPerformanceReport(updatedReport as PerformanceRunReport);
        void listPerfReports(capturedScopeKey).then((list) => {
          if (scopeGenerationRef.current === capturedGen) setRecentReports(list);
        });
        setCloudPerfScopeItems((prev) => [meta, ...prev.filter((i) => i.id !== meta.id)]);
      } else if (kind === 'functional') {
        await updateFunctionalReportCloudMeta(capturedScopeKey, report.id, syncMeta);
        setFunctionalReport(updatedReport as FunctionalRunReport);
        void listFunctionalReports(capturedScopeKey).then((list) => {
          if (scopeGenerationRef.current === capturedGen) setRecentFunctionalReports(list);
        });
        setCloudFuncItems((prev) => [meta, ...prev.filter((i) => i.id !== meta.id)]);
      } else {
        await updateChainedReportCloudMeta(capturedScopeKey, report.id, syncMeta);
        setChainedReport(updatedReport as ChainedRunReport);
        void listChainedReports(capturedScopeKey).then((list) => {
          if (scopeGenerationRef.current === capturedGen) setRecentChainedReports(list);
        });
        setCloudChainItems((prev) => [meta, ...prev.filter((i) => i.id !== meta.id)]);
      }
    } catch (err) {
      if (scopeGenerationRef.current !== capturedGen) return;
      setSyncErrorByKind((prev) => ({
        ...prev,
        [kind]: err instanceof Error ? err.message : t('runner.tab.syncFailed'),
      }));
    } finally {
      if (scopeGenerationRef.current === capturedGen) {
        setIsSyncingByKind((prev) => ({ ...prev, [kind]: false }));
      }
    }
  };

  const removeLocalReportCopy = async (kind: CloudReportKind, clientReportId: string, capturedScopeKey: string) => {
    if (kind === 'performance') {
      removePerformanceReport?.(clientReportId);
      await deletePerfReport(clientReportId, capturedScopeKey);
      const list = await listPerfReports(capturedScopeKey);
      setRecentReports(list);
    } else if (kind === 'functional') {
      removeFunctionalReport?.(clientReportId);
      await deleteFunctionalReport(clientReportId, capturedScopeKey);
      const list = await listFunctionalReports(capturedScopeKey);
      setRecentFunctionalReports(list);
    } else {
      removeChainedReport?.(clientReportId);
      await deleteChainedReport(clientReportId, capturedScopeKey);
      const list = await listChainedReports(capturedScopeKey);
      setRecentChainedReports(list);
    }
  };

  const clearViewingIfDeleted = (
    kind: CloudReportKind,
    item: MergedReportHistoryItem<PerformanceRunReport | FunctionalRunReport | ChainedRunReport>
  ) => {
    const matchesActive = (activeId?: string | null) =>
      Boolean(activeId && (activeId === item.clientReportId || (item.cloudReportId && activeId === item.cloudReportId)));
    if (kind === 'performance' && matchesActive(tab.viewingReportId)) {
      updatePerformanceTab(tab.id, { viewMode: 'setup', viewingReportId: undefined });
    } else if (kind === 'functional' && matchesActive(tab.viewingFunctionalReportId)) {
      updatePerformanceTab(tab.id, { viewMode: 'setup', viewingFunctionalReportId: undefined });
    } else if (kind === 'chained' && matchesActive(tab.viewingChainedReportId)) {
      updatePerformanceTab(tab.id, { viewMode: 'setup', viewingChainedReportId: undefined });
    }
  };

  const handleRequestDeleteHistoryItem = (
    kind: CloudReportKind,
    item: MergedReportHistoryItem<PerformanceRunReport | FunctionalRunReport | ChainedRunReport>
  ) => {
    if (item.origin === 'local') {
      void removeLocalReportCopy(kind, item.clientReportId, scopeKey).then(() => {
        clearViewingIfDeleted(kind, item);
      });
      return;
    }
    const kindLabel =
      kind === 'performance'
        ? t('runner.tab.kindPerformance')
        : kind === 'functional'
          ? t('runner.tab.kindFunctional')
          : t('runner.tab.kindChained');
    setPendingCloudDelete({
      item,
      kindLabel,
      isDeleting: false,
      error: null,
    });
  };

  const handleConfirmDeleteCloudAndLocal = async () => {
    if (!pendingCloudDelete || !isCloudSession || !cloudConfig?.apiUrl) return;
    const { item } = pendingCloudDelete;
    const kind = (item.cloudMeta?.report_kind ||
      (pendingCloudDelete.kindLabel === t('runner.tab.kindPerformance')
        ? 'performance'
        : pendingCloudDelete.kindLabel === t('runner.tab.kindFunctional')
          ? 'functional'
          : 'chained')) as CloudReportKind;
    const cloudId = item.cloudReportId;
    if (!cloudId) return;

    const capturedGen = scopeGenerationRef.current;
    const capturedScopeKey = scopeKey;
    setPendingCloudDelete((prev) => (prev ? { ...prev, isDeleting: true, error: null } : null));

    try {
      if (cloudClient) {
        await cloudClient.deleteCloudReport(cloudConfig.apiUrl, cloudConfig.token, cloudId, cloudConfig.refreshToken);
      } else {
        await apiDeleteCloudReport(cloudConfig.apiUrl, cloudConfig.token, cloudId, cloudConfig.refreshToken);
      }
      if (scopeGenerationRef.current !== capturedGen) return;

      cloudSessionCacheRef.current.delete(cloudId);
      if (item.localReport) {
        await removeLocalReportCopy(kind, item.clientReportId, capturedScopeKey);
      }
      if (kind === 'performance') {
        setCloudPerfScopeItems((prev) => prev.filter((c) => c.id !== cloudId));
      } else if (kind === 'functional') {
        setCloudFuncItems((prev) => prev.filter((c) => c.id !== cloudId));
      } else {
        setCloudChainItems((prev) => prev.filter((c) => c.id !== cloudId));
        setCloudAllChainItems((prev) => prev.filter((c) => c.id !== cloudId));
      }
      clearViewingIfDeleted(kind, item);
      setPendingCloudDelete(null);
    } catch (err) {
      if (scopeGenerationRef.current !== capturedGen) return;
      setPendingCloudDelete((prev) =>
        prev
          ? {
              ...prev,
              isDeleting: false,
              error: err instanceof Error ? err.message : t('runner.tab.deleteCloudFailed'),
            }
          : null
      );
    }
  };

  const handleDeleteLocalCopyOnlyFromModal = async () => {
    if (!pendingCloudDelete) return;
    const { item } = pendingCloudDelete;
    const kind = (item.cloudMeta?.report_kind ||
      (pendingCloudDelete.kindLabel === t('runner.tab.kindPerformance')
        ? 'performance'
        : pendingCloudDelete.kindLabel === t('runner.tab.kindFunctional')
          ? 'functional'
          : 'chained')) as CloudReportKind;
    await removeLocalReportCopy(kind, item.clientReportId, scopeKey);
    clearViewingIfDeleted(kind, item);
    setPendingCloudDelete(null);
  };

  const buildCloudSyncProps = <
    T extends PerformanceRunReport | FunctionalRunReport | ChainedRunReport
  >(
    kind: CloudReportKind,
    report: T,
    historyItems: MergedReportHistoryItem<T>[]
  ): CloudReportViewSyncProps<T> => {
    const syncCheck = canSyncReportToCloud({
      cloudEnabled: cloudFeatureVisible,
      workspaceMode,
      activeScope: cloudConfig?.activeScope,
      userRole: userProjectRole,
      isSuperadmin,
      status: report.status,
      isSessionOnlyImported: Boolean(tab.isSessionOnlyImported),
    });
    const matchedItem = historyItems.find(
      (i) => i.clientReportId === report.id || (report.cloudReportId && i.cloudReportId === report.cloudReportId)
    );
    const isSynced = Boolean(report.cloudReportId || matchedItem?.cloudReportId);
    return {
      cloudFeatureVisible,
      cloudMode: isCloudSession,
      historyItems,
      isLoadingCloudHistory: isLoadingCloudByKind[kind],
      loadingCloudReportId,
      cloudHistoryError: cloudErrorByKind[kind],
      isSynced,
      isSyncing: isSyncingByKind[kind],
      canSync: syncCheck.allowed,
      syncDisabledReason: syncCheck.reason,
      syncError: syncErrorByKind[kind],
      onDismissSyncError: () => setSyncErrorByKind((prev) => ({ ...prev, [kind]: null })),
      syncedByName: report.syncedByName || matchedItem?.createdByName,
      syncedAt: report.syncedAt || matchedItem?.syncedAt,
      onSyncToCloud: () => void handleSyncReportToCloud(kind, report),
      onRefreshCloudHistory: () => void refreshCloudHistoryForTab(kind),
      onSelectHistoryItem: (item) => void openReportFromHistoryItem(kind, item),
      onDeleteHistoryItem: (item) => handleRequestDeleteHistoryItem(kind, item),
      canDeleteHistoryItem: (item) => {
        if (item.origin === 'local') return true;
        return canDeleteCloudReport({
          activeScope: cloudConfig?.activeScope,
          userId: cloudConfig?.user?.id,
          userRole: userProjectRole,
          isSuperadmin,
          createdByUserId: item.createdByUserId,
        });
      },
    };
  };

  const deleteModalElement = (
    <CloudReportDeleteModal
      pending={pendingCloudDelete}
      onCancel={() => setPendingCloudDelete(null)}
      onConfirmDeleteCloudAndLocal={() => void handleConfirmDeleteCloudAndLocal()}
      onDeleteLocalOnly={() => void handleDeleteLocalCopyOnlyFromModal()}
    />
  );

  const handleBaselineInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const resolver = baselineResolverRef.current;
    baselineResolverRef.current = null;
    if (!resolver) return;
    if (!file) {
      resolver(null);
      return;
    }
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      resolver({ error: t('runner.tab.baselineFileTooLarge') });
      return;
    }
    try {
      const content = await file.text();
      resolver(parseImportedPerformanceReport(content));
    } catch (err) {
      resolver({ error: err instanceof Error ? err.message : String(err) });
    }
  };

  if ((tab.viewMode === 'running' || tab.viewMode === 'report') && isChainedMode && viewingChainedReport) {
    const isViewingForeignCloudChainReport = Boolean(
      viewingChainedReport.cloudReportId &&
        !(tab.chainId && viewingChainedReport.chainId === tab.chainId) &&
        viewingChainedReport.sourceId !== tab.sourceId
    );
    return (
      <>
        <ChainedReportView
          report={viewingChainedReport}
          recentReports={tabRecentChainedReports}
          isAnotherRunActive={isAnotherRunActive}
          isSessionOnlyImported={Boolean(tab.isSessionOnlyImported)}
          sessionOnlyReason={tab.sessionOnlyReason}
          availableCollections={collections}
          availableChains={savedChains || []}
          isReadOnlyCloudReport={isViewingForeignCloudChainReport}
          cloudSync={buildCloudSyncProps('chained', viewingChainedReport, mergedChainHistoryItems)}
          allScopeChainItems={
            isCloudSession
              ? {
                  items: extraScopeChainHistoryItems,
                  showAll: showAllCloudChains,
                  isLoading: isLoadingAllCloudChains,
                  onToggleShowAll: () => {
                    const next = !showAllCloudChains;
                    setShowAllCloudChains(next);
                    if (next) {
                      void refreshAllCloudChainItemsInScope();
                    }
                  },
                }
              : undefined
          }
          onStopRun={() => void stopActiveChainedRun()}
          onRunAgain={() => void handleStartChained({ runMode: 'all' })}
          onRunFromStep={(stepId, sourceReportId) =>
            void handleStartChained({ runMode: 'from', anchorStepId: stepId, sourceReportId })
          }
          onAddExtractorToStep={handleAddExtractorFromReport}
          onBackToSetup={() =>
            updatePerformanceTab(tab.id, {
              viewMode: 'setup',
            })
          }
          onSelectHistoryReport={(selected) => {
            setChainedReport(selected);
            updatePerformanceTab(tab.id, {
              viewMode: 'report',
              viewingChainedReportId: selected.id,
              isSessionOnlyImported: false,
              sessionOnlyReason: '',
            });
          }}
          onDeleteHistoryReport={(reportId) => {
            removeChainedReport?.(reportId);
            void deleteChainedReport(reportId, scopeKey).then(() => {
              void listChainedReports(scopeKey).then(setRecentChainedReports);
            });
          }}
          onExportHtml={(r) =>
            void downloadExportArtifact(
              r,
              'html',
              'chained',
              exportChainedReportHtml(r),
              t('runner.tab.filterHtmlReport'),
              'text/html'
            )
          }
          onExportJson={(r) =>
            void downloadExportArtifact(
              r,
              'json',
              'chained',
              exportChainedReportJson(r),
              t('runner.tab.filterJsonReport'),
              'application/json'
            )
          }
          onExportJunitXml={(r) =>
            void downloadExportArtifact(
              r,
              'xml',
              'chained-junit',
              exportChainedReportJunitXml(r),
              t('runner.tab.filterJunitReport'),
              'application/xml'
            )
          }
          onExportMarkdown={(r) =>
            void downloadExportArtifact(
              r,
              'md',
              'chained',
              exportChainedReportMarkdown(r),
              t('runner.tab.filterMarkdownReport'),
              'text/markdown'
            )
          }
          onCopyMarkdown={(r) => copyMarkdownSummary(exportChainedReportMarkdown(r))}
          onShareReport={(r) => void downloadShareBundle(r, 'chained')}
          onImportReportFile={() => void handleImportReportFromRunner()}
          onAttachToCollection={(col) =>
            void reportImporter.attachSessionReportToCollection({
              kind: 'chained',
              chainedReport: viewingChainedReport,
              collection: col,
              currentTabId: tab.id,
              onAttachedSaved: refreshSavedReports,
            })
          }
          onAttachToChain={(chain) =>
            void reportImporter.attachSessionReportToChain({
              chainedReport: viewingChainedReport,
              chain,
              currentTabId: tab.id,
              onAttachedSaved: refreshSavedReports,
            })
          }
        />
        <ReportImportResolveModal
          prompt={reportImporter.resolvePrompt}
          onResolve={reportImporter.handleResolveChoice}
        />
        {deleteModalElement}
      </>
    );
  }

  if ((tab.viewMode === 'running' || tab.viewMode === 'report') && isFunctionalMode && viewingFunctionalReport) {
    return (
      <>
        <FunctionalReportView
          report={viewingFunctionalReport}
          recentReports={tabRecentFunctionalReports}
          isAnotherRunActive={isAnotherRunActive}
          isSessionOnlyImported={Boolean(tab.isSessionOnlyImported)}
          sessionOnlyReason={tab.sessionOnlyReason}
          availableCollections={collections}
          cloudSync={buildCloudSyncProps('functional', viewingFunctionalReport, mergedFuncHistoryItems)}
          onStopRun={() => void stopActiveFunctionalRun()}
          onRunAgain={() => void handleStartFunctional()}
          onRerunFailed={(payload) =>
            void handleStartFunctional(payload.failedItemIds, {
              sourceReportId: payload.sourceReportId,
              onlyIterations: payload.onlyIterations,
            })
          }
          onBackToSetup={() =>
            updatePerformanceTab(tab.id, {
              viewMode: 'setup',
            })
          }
          onSelectHistoryReport={(selected) => {
            setFunctionalReport(selected);
            updatePerformanceTab(tab.id, {
              viewMode: 'report',
              viewingFunctionalReportId: selected.id,
              isSessionOnlyImported: false,
              sessionOnlyReason: '',
            });
          }}
          onDeleteHistoryReport={(reportId) => {
            removeFunctionalReport?.(reportId);
            void deleteFunctionalReport(reportId, scopeKey).then(() => {
              void listFunctionalReports(scopeKey).then(setRecentFunctionalReports);
            });
          }}
          onExportHtml={(r) =>
            void downloadExportArtifact(
              r,
              'html',
              'functional',
              exportFunctionalReportHtml(r),
              t('runner.tab.filterHtmlReport'),
              'text/html'
            )
          }
          onExportJson={(r) =>
            void downloadExportArtifact(
              r,
              'json',
              'functional',
              exportFunctionalReportJson(r),
              t('runner.tab.filterJsonReport'),
              'application/json'
            )
          }
          onExportJunitXml={(r) =>
            void downloadExportArtifact(
              r,
              'xml',
              'junit',
              exportFunctionalReportJunitXml(r),
              t('runner.tab.filterJunitReport'),
              'application/xml'
            )
          }
          onExportMarkdown={(r) =>
            void downloadExportArtifact(
              r,
              'md',
              'functional',
              exportFunctionalReportMarkdown(r),
              t('runner.tab.filterMarkdownReport'),
              'text/markdown'
            )
          }
          onCopyMarkdown={(r) => copyMarkdownSummary(exportFunctionalReportMarkdown(r))}
          onShareReport={(r) => void downloadShareBundle(r, 'functional')}
          onImportReportFile={() => void handleImportReportFromRunner()}
          onAttachToCollection={(col) =>
            void reportImporter.attachSessionReportToCollection({
              kind: 'functional',
              funcReport: viewingFunctionalReport,
              collection: col,
              currentTabId: tab.id,
              onAttachedSaved: refreshSavedReports,
            })
          }
        />
        <ReportImportResolveModal
          prompt={reportImporter.resolvePrompt}
          onResolve={reportImporter.handleResolveChoice}
        />
        {deleteModalElement}
      </>
    );
  }

  if ((tab.viewMode === 'running' || tab.viewMode === 'report') && !isFunctionalMode && !isChainedMode && viewingReport) {
    return (
      <>
        <input
          ref={baselineFileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => void handleBaselineInputChange(e)}
        />
        <PerformanceReportView
          report={viewingReport}
          recentReports={tabRecentReports}
          isAnotherRunActive={isAnotherRunActive}
          isSessionOnlyImported={Boolean(tab.isSessionOnlyImported)}
          sessionOnlyReason={tab.sessionOnlyReason}
          availableCollections={collections}
          cloudSync={buildCloudSyncProps('performance', viewingReport, mergedPerfHistoryItems)}
          compareScopeItems={mergedCompareScopePerfItems}
          onLoadCompareBaselineItem={async (item) => {
            if (item.localReport) return item.localReport;
            if (!item.cloudReportId) return null;
            return fetchAndHydrateCloudReport<PerformanceRunReport>(item.cloudReportId);
          }}
          onStopRun={() => void stopActivePerformanceRun()}
          onRunAgain={() => void handleStartRun()}
          onBackToSetup={() =>
            updatePerformanceTab(tab.id, {
              viewMode: 'setup',
            })
          }
          onSelectHistoryReport={(selected) => {
            setPerformanceReport(selected);
            updatePerformanceTab(tab.id, {
              viewMode: 'report',
              viewingReportId: selected.id,
              isSessionOnlyImported: false,
              sessionOnlyReason: '',
            });
          }}
          onDeleteHistoryReport={(reportId) => {
            removePerformanceReport?.(reportId);
            void deletePerfReport(reportId, scopeKey).then(() => {
              void listPerfReports(scopeKey).then(setRecentReports);
            });
          }}
          onLoadBaselineJson={handleLoadBaselineJson}
          onExportHtml={(r, baseline) =>
            void downloadExportArtifact(
              r,
              'html',
              baseline ? 'compare' : '',
              exportPerformanceReportHtml(r, baseline),
              t('runner.tab.filterHtmlReport'),
              'text/html'
            )
          }
          onExportJson={(r) =>
            void downloadExportArtifact(
              r,
              'json',
              '',
              exportPerformanceReportJson(r),
              t('runner.tab.filterJsonReport'),
              'application/json'
            )
          }
          onExportEndpointsCsv={(r) =>
            void downloadExportArtifact(
              r,
              'csv',
              'endpoints',
              exportPerformanceEndpointsCsv(r),
              t('runner.tab.filterCsvSummary'),
              'text/csv'
            )
          }
          onExportTimeSeriesCsv={(r) =>
            void downloadExportArtifact(
              r,
              'csv',
              'timeseries',
              exportPerformanceTimeSeriesCsv(r),
              t('runner.tab.filterCsvTimeSeries'),
              'text/csv'
            )
          }
          onExportMarkdown={(r, baseline) =>
            void downloadExportArtifact(
              r,
              'md',
              baseline ? 'compare' : '',
              exportPerformanceReportMarkdown(r, baseline),
              t('runner.tab.filterMarkdownReport'),
              'text/markdown'
            )
          }
          onCopyMarkdown={(r, baseline) => copyMarkdownSummary(exportPerformanceReportMarkdown(r, baseline))}
          onShareReport={(r) => void downloadShareBundle(r, 'performance')}
          onImportReportFile={() => void handleImportReportFromRunner()}
          onAttachToCollection={(col) =>
            void reportImporter.attachSessionReportToCollection({
              kind: 'performance',
              perfReport: viewingReport,
              collection: col,
              currentTabId: tab.id,
              onAttachedSaved: refreshSavedReports,
            })
          }
        />
        <ReportImportResolveModal
          prompt={reportImporter.resolvePrompt}
          onResolve={reportImporter.handleResolveChoice}
        />
        {deleteModalElement}
      </>
    );
  }

  const handleSwitchRunnerMode = (nextMode: RunnerMode) => {
    if (isThisTabRunning || nextMode === runnerMode) return;
    if (isSavedChainTab && nextMode !== 'chained') return;
    setTabStartError(null);
    const shouldSyncFuncIterations =
      nextMode === 'functional' &&
      tab.dataFile &&
      tab.dataFile.rowCount > 0 &&
      functionalConfig.iterations === 1;
    const shouldSyncChainedIterations =
      nextMode === 'chained' &&
      tab.dataFile &&
      tab.dataFile.rowCount > 0 &&
      chainedConfig.iterations === 1;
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
      ...(shouldSeedChainSteps
        ? { chainSteps: buildChainStepsFromDescriptors(tab.items, tab.collectionId || '') }
        : {}),
      ...(nextChainedConfig ? { chainedConfig: nextChainedConfig } : {}),
      ...(shouldSyncFuncIterations
        ? {
            functionalConfig: {
              ...functionalConfig,
              iterations: tab.dataFile!.rowCount,
            },
          }
        : {}),
    });
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-app">
      {/* Setup Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface px-4 py-2.5 shrink-0">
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
                    onClick={() => handleSwitchRunnerMode('functional')}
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
                    onClick={() => handleSwitchRunnerMode('chained')}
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
                    onClick={() => handleSwitchRunnerMode('performance')}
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
                        runtime: platformId === 'android' ? t('runner.tab.runtimeMobile') : t('runner.tab.runtimeBrowser'),
                        maxVUs: limits.maxVUs,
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
                    onChange={(e) => setSaveAsChainName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && saveAsChainName.trim()) {
                        void handleSaveChainToLibrary(saveAsChainName.trim());
                      } else if (e.key === 'Escape') {
                        setIsSavingAsChain(false);
                      }
                    }}
                    placeholder={t('runner.tab.chainNamePlaceholder')}
                    className="h-8 w-40 rounded-lg border border-violet-500 bg-card px-2 text-xs text-tx-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!saveAsChainName.trim()}
                    onClick={() => void handleSaveChainToLibrary(saveAsChainName.trim())}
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
                      void handleSaveChainToLibrary();
                    } else {
                      setSaveAsChainName(tab.title.replace(/\s+—\s+(Chain|Runner|Performance)$/i, ''));
                      setIsSavingAsChain(true);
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
                  if (!latest) return;
                  void openReportFromHistoryItem('chained', latest);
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
                  if (!latest) return;
                  void openReportFromHistoryItem('functional', latest);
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
                  if (!latest) return;
                  void openReportFromHistoryItem('performance', latest);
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
            onClick={() =>
              void (isChainedMode
                ? handleStartChained({ runMode: 'all' })
                : isFunctionalMode
                  ? handleStartFunctional()
                  : handleStartRun())
            }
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

      {startError && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300 shrink-0">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{startError}</span>
        </div>
      )}

      {cloudErrorByKind[runnerMode] && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300 shrink-0">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{cloudErrorByKind[runnerMode]}</span>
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

      {/* Split Pane: Sequence Left, Mode Config + Data File Right */}
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-12 lg:overflow-hidden">
        <div className="border-b border-line p-4 lg:col-span-5 lg:border-r lg:border-b-0 lg:overflow-hidden">
          {isChainedMode ? (
            <ChainStepPipelinePanel
              steps={chainSteps}
              selectedStepId={selectedChainStepId}
              collections={collections}
              openRequestDrafts={openTabs}
              isRunning={isAnotherRunActive || isThisTabRunning}
              hasSnapshotForStep={(stepId) =>
                hasChainedSnapshotForStep(
                  tab.viewingChainedReportId,
                  stepId,
                  chainSteps.filter((s) => s.enabled).map((s) => s.stepId)
                )
              }
              onSelectStep={(stepId) =>
                setSelectedChainStepByTab((prev) => ({ ...prev, [tab.id]: stepId }))
              }
              onChangeSteps={handleUpdateChainSteps}
              onRunUpToStep={(stepId) => void handleStartChained({ runMode: 'up_to', anchorStepId: stepId })}
              onRunFromStep={(stepId) =>
                void handleStartChained({
                  runMode: 'from',
                  anchorStepId: stepId,
                  sourceReportId: tab.viewingChainedReportId || undefined,
                })
              }
            />
          ) : (
            <RunSequencePanel
              runnerMode={runnerMode}
              items={tab.items}
              initialItems={initialItemsCache[tab.id] || tab.items}
              executionMode={tab.executionMode}
              setupItemIds={tab.setupItemIds}
              setupRefresh={tab.setupRefresh}
              runInLoopScripts={tab.runInLoopScripts}
              platformId={platformId}
              sourceCollection={sourceCollection}
              onChangeItems={(items) => updatePerformanceTab(tab.id, { items })}
              onChangeExecutionMode={(executionMode) => updatePerformanceTab(tab.id, { executionMode })}
              onChangeSetupItemIds={(setupItemIds) => updatePerformanceTab(tab.id, { setupItemIds })}
              onChangeSetupRefresh={(setupRefresh) => updatePerformanceTab(tab.id, { setupRefresh })}
              onChangeRunInLoopScripts={(runInLoopScripts) => updatePerformanceTab(tab.id, { runInLoopScripts })}
            />
          )}
        </div>

        <div className="space-y-4 p-4 lg:col-span-7 lg:overflow-y-auto">
          {isChainedMode ? (
            <ChainStepConfigPanel
              key={tab.id}
              selectedStep={selectedChainStep}
              selectedStepLiveName={selectedChainStepLive?.liveName}
              config={chainedConfig}
              dataFile={tab.dataFile}
              activeEnvironmentName={activeEnvironment?.name || null}
              availableConditionVariables={availableConditionVariables}
              platformId={platformId}
              onUpdateStep={handleUpdateChainStep}
              onChangeConfig={(nextCfg) =>
                updatePerformanceTab(tab.id, { chainedConfig: nextCfg, chainDirty: true })
              }
              onValidationChange={(err) =>
                setConfigValidationErrorByTab((prev) =>
                  (prev[tab.id] || null) === err ? prev : { ...prev, [tab.id]: err }
                )
              }
            />
          ) : isFunctionalMode ? (
            <FunctionalConfigPanel
              key={tab.id}
              config={functionalConfig}
              selectedRequestCount={(tab.items || []).filter((it) => it.selected).length}
              dataFile={tab.dataFile}
              activeEnvironmentName={activeEnvironment?.name || null}
              platformId={platformId}
              onChange={(nextCfg) => updatePerformanceTab(tab.id, { functionalConfig: nextCfg })}
              onValidationChange={(err) =>
                setConfigValidationErrorByTab((prev) =>
                  (prev[tab.id] || null) === err ? prev : { ...prev, [tab.id]: err }
                )
              }
            />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card px-3.5 py-2">
                <div className="text-xs font-semibold text-tx-primary">{t('runner.tab.testModeLabel')}</div>
                <div className="flex rounded-lg border border-line bg-element p-0.5 text-[11px]">
                  <button
                    type="button"
                    disabled={isThisTabRunning}
                    onClick={() =>
                      updatePerformanceTab(tab.id, {
                        performanceSubMode: 'load',
                        stressConfig,
                      })
                    }
                    className={`rounded-md px-2.5 py-0.5 font-semibold transition cursor-pointer ${
                      performanceSubMode === 'load'
                        ? 'bg-amber-500 text-white shadow-xs'
                        : 'text-tx-muted hover:text-tx-primary'
                    }`}
                  >
                    {t('runner.tab.loadTestMode')}
                  </button>
                  <button
                    type="button"
                    disabled={isThisTabRunning}
                    onClick={() =>
                      updatePerformanceTab(tab.id, {
                        performanceSubMode: 'stress',
                        stressConfig,
                      })
                    }
                    className={`rounded-md px-2.5 py-0.5 font-semibold transition cursor-pointer ${
                      performanceSubMode === 'stress'
                        ? 'bg-rose-500 text-white shadow-xs'
                        : 'text-tx-muted hover:text-tx-primary'
                    }`}
                  >
                    {t('runner.tab.stressTestMode')}
                  </button>
                </div>
              </div>

              {performanceSubMode === 'stress' ? (
                <StressTestConfigPanel
                  key={`${tab.id}:stress`}
                  config={stressConfig}
                  network={tab.network}
                  platformId={platformId}
                  onChangeConfig={(nextStress) =>
                    updatePerformanceTab(tab.id, { stressConfig: nextStress })
                  }
                  onChangeNetwork={(network) => updatePerformanceTab(tab.id, { network })}
                  onValidationChange={(err) =>
                    setConfigValidationErrorByTab((prev) =>
                      (prev[tab.id] || null) === err ? prev : { ...prev, [tab.id]: err }
                    )
                  }
                />
              ) : (
                <LoadProfileEditor
                  key={`${tab.id}:load`}
                  loadProfile={tab.loadProfile}
                  network={tab.network}
                  platformId={platformId}
                  onChangeLoadProfile={(loadProfile) => updatePerformanceTab(tab.id, { loadProfile })}
                  onChangeNetwork={(network) => updatePerformanceTab(tab.id, { network })}
                  onValidationChange={(err) =>
                    setConfigValidationErrorByTab((prev) =>
                      (prev[tab.id] || null) === err ? prev : { ...prev, [tab.id]: err }
                    )
                  }
                />
              )}
            </div>
          )}

          <DataFilePanel
            runnerMode={isChainedMode ? 'functional' : runnerMode}
            platformId={platformId}
            dataFile={tab.dataFile}
            hasRowsInMemory={Boolean(dataRowsInMemory && dataRowsInMemory.length > 0)}
            onSelectNativeFile={
              adapter?.capabilities?.supportsNativeFileSystem && adapter.openFile
                ? () =>
                    adapter.openFile({
                      filters: [{ name: t('runner.tab.filterDataFile'), extensions: ['csv', 'json'] }],
                    })
                : undefined
            }
            onChangeDataFile={(meta, rows, rawRows) => {
              setPerformanceTabDataRows(tab.id, rows, rawRows);
              updatePerformanceTab(tab.id, {
                dataFile: meta,
                ...(isFunctionalMode && rows.length > 0
                  ? {
                      functionalConfig: {
                        ...functionalConfig,
                        iterations: rows.length,
                      },
                    }
                  : {}),
                ...(isChainedMode && rows.length > 0
                  ? {
                      chainedConfig: {
                        ...chainedConfig,
                        iterations: rows.length,
                      },
                    }
                  : {}),
              });
            }}
            onChangeReadMode={(readMode) => {
              if (!tab.dataFile) return;
              updatePerformanceTab(tab.id, {
                dataFile: { ...tab.dataFile, readMode },
              });
            }}
            onClearDataFile={() => {
              clearPerformanceTabDataRows(tab.id);
              updatePerformanceTab(tab.id, { dataFile: undefined });
            }}
          />

          {!isFunctionalMode && !isChainedMode && (
            <ThresholdRulesEditor
              thresholds={tab.thresholds}
              loopEndpoints={loopEndpoints}
              onChange={(thresholds) => updatePerformanceTab(tab.id, { thresholds })}
            />
          )}
        </div>
      </div>
      <ReportImportResolveModal
        prompt={reportImporter.resolvePrompt}
        onResolve={reportImporter.handleResolveChoice}
      />
    </div>
  );
};
