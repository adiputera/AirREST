import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, Flame, History, Link2, Play, Save } from 'lucide-react';
import type {
  ChainedRunReport,
  ChainedRunScopeMode,
  ChainStepDefinition,
  ChainVariableExtractor,
  FunctionalRunReport,
  OpenPerformanceTab,
  PerformanceRunReport,
  RunnerMode,
  SavedChain,
} from '../../types/api';
import { usePlatformAdapter } from '../../context';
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
} from '../../lib/perfStorage';
import {
  buildChainStepsFromDescriptors,
  createDefaultChainedRunnerConfig,
  createDefaultFunctionalRunnerConfig,
  replaceRunnerTabTitleMode,
  syncRunnerTabItemsFromSource,
  validateRunnerPreflight,
} from '../../lib/perfLaunch';
import { getFunctionalRunVariablesSnapshot } from '../../lib/functionalSessionStore';
import { hasChainedSnapshotForStep } from '../../lib/chainSessionStore';
import { isSensitiveVariableName } from '../../lib/chainExtractor';
import { resolveLiveChainStepRequest } from '../../lib/chainOverrides';
import {
  exportChainedReportHtml,
  exportChainedReportJson,
} from '../../lib/chainReportExporter';
import {
  clearPerformanceTabDataRows,
  getPerformanceTabDataRows,
  setPerformanceTabDataRows,
} from '../../lib/perfDataFile';
import { parseImportedPerformanceReport } from '../../lib/perfComparison';
import { captureImportTarget, isImportTargetMatching, MAX_IMPORT_FILE_BYTES } from '../../lib/importBatch';
import {
  AIRREST_REPORT_FILE_EXTENSION,
  buildSourceMetaFromContext,
  exportShareableFunctionalReport,
  exportShareablePerformanceReport,
} from '../../lib/reportShare';
import {
  exportFunctionalReportHtml,
  exportFunctionalReportJson,
  exportFunctionalReportJunitXml,
} from '../../lib/functionalReportExporter';
import {
  exportPerformanceEndpointsCsv,
  exportPerformanceReportHtml,
  exportPerformanceReportJson,
  exportPerformanceTimeSeriesCsv,
} from '../../lib/perfReportExporter';
import { getPlatformPerformanceLimits } from '../../lib/loadProfileMath';
import { buildVariableMap, findCollectionContainingItem } from '../../lib/variables';
import { RunSequencePanel } from './RunSequencePanel';
import { LoadProfileEditor } from './LoadProfileEditor';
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

export const PerformanceTabView: React.FC = () => {
  const contextStore = useStoreContext();
  const activeStore = contextStore || useApiStore;
  const adapter = usePlatformAdapter();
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
  const [startError, setStartError] = useState<string | null>(null);
  const [selectedChainStepByTab, setSelectedChainStepByTab] = useState<Record<string, string | null>>({});
  const [chainSaveFeedback, setChainSaveFeedback] = useState<string | null>(null);
  const [isSavingAsChain, setIsSavingAsChain] = useState(false);
  const [saveAsChainName, setSaveAsChainName] = useState('');
  const [initialItemsCache, setInitialItemsCache] = useState<Record<string, OpenPerformanceTab['items']>>({});
  const baselineFileInputRef = useRef<HTMLInputElement | null>(null);
  const baselineResolverRef = useRef<((res: { report?: PerformanceRunReport; error?: string } | null) => void) | null>(null);

  useEffect(() => {
    if (!tab) return;
    setInitialItemsCache((prev) => (prev[tab.id] ? prev : { ...prev, [tab.id]: tab.items }));
  }, [tab]);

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

  if (!tab) return null;

  const runnerMode: RunnerMode = tab.runnerMode || 'performance';
  const isFunctionalMode = runnerMode === 'functional';
  const isChainedMode = runnerMode === 'chained';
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
        resolveLiveChainStepRequest(step, collections, openTabs).liveName || step.fallbackName || `Step ${i + 1}`;
      for (const ext of step.extractors || []) {
        if (!ext.enabled) continue;
        const varName = ext.targetVar?.trim();
        if (!varName) continue;
        byName.set(varName, {
          name: varName,
          source: 'extractor',
          sourceLabel: `Step ${i + 1} · ${liveName}`,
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
        sourceLabel: 'Data File',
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
        sourceLabel: 'Chain Initial',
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
        sourceLabel: activeEnvironment?.name ? `Env: ${activeEnvironment.name}` : 'Active Env',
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

  const handleStartRun = async () => {
    if (tab.isSessionOnlyImported || tab.sourceType === 'imported' || tab.sourceType === 'chain') return;
    setStartError(null);

    const synced = syncRunnerTabItemsFromSource(tab, collections, openTabs);
    const effectiveItems = synced.items;
    const effectiveSetupIds = synced.setupItemIds;
    if (synced.changed) {
      updatePerformanceTab(tab.id, {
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
      setStartError(preflight.error || 'Pre-flight check failed.');
      return;
    }

    const initialVariables = resolveActiveEnvVariables();
    const { collectionVariables: initialCollectionVariables } = resolveCollectionContext();
    const targetBinding = captureImportTarget(activeStore.getState());
    const capturedScopeKey = scopeKey;
    const capturedTabId = tab.id;
    const isRunStillBound = () => isImportTargetMatching(activeStore.getState(), targetBinding);
    const hasOpenRunnerTab = () =>
      (activeStore.getState().openPerformanceTabs || []).some((p) => p.id === capturedTabId);

    const runTitle = replaceRunnerTabTitleMode(tab.title, 'performance');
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
      loadProfile: tab.loadProfile,
      network: tab.network,
      dataFileMeta: tab.dataFile,
      dataRows: dataRowsInMemory,
      thresholds: tab.thresholds,
      initialVariables,
      initialCollectionVariables,
      adapter: adapter || undefined,
      onUpdate: (liveReport) => {
        if (!isRunStillBound()) return;
        setPerformanceReport(liveReport);
      },
      onFinish: (finalReport) => {
        if (!isRunStillBound()) return;
        if (hasOpenRunnerTab()) {
          setPerformanceReport(finalReport);
          updatePerformanceTab(capturedTabId, {
            viewMode: 'report',
            activeRunId: null,
            viewingReportId: finalReport.id,
          });
        }
        void savePerfReport(capturedScopeKey, finalReport).then(() => {
          if (!isRunStillBound()) return;
          void listPerfReports(capturedScopeKey).then((list) => {
            if (isRunStillBound()) {
              setRecentReports(list);
            }
          });
        });
      },
    });

    if (!res.started || !res.runId) {
      setStartError(res.error || 'Could not start performance test.');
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
    setStartError(null);

    const synced = syncRunnerTabItemsFromSource(tab, collections, openTabs);
    const effectiveItems = synced.items;
    const effectiveSetupIds = synced.setupItemIds;
    if (synced.changed) {
      updatePerformanceTab(tab.id, {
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
      setStartError(preflight.error || 'Pre-flight check failed.');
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
    const capturedTabId = tab.id;
    const isRunStillBound = () => isImportTargetMatching(activeStore.getState(), targetBinding);
    const hasOpenRunnerTab = () =>
      (activeStore.getState().openPerformanceTabs || []).some((p) => p.id === capturedTabId);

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
      initialVariables,
      initialCollectionVariables,
      initialLocalVariables: chainedSnapshot?.vars,
      adapter: adapter || undefined,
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
        if (!isRunStillBound()) return;
        if (hasOpenRunnerTab()) {
          setFunctionalReport(finalReport);
          updatePerformanceTab(capturedTabId, {
            viewMode: 'report',
            activeFunctionalRunId: null,
            viewingFunctionalReportId: finalReport.id,
          });
        }
        void saveFunctionalReport(capturedScopeKey, finalReport).then(() => {
          if (!isRunStillBound()) return;
          void listFunctionalReports(capturedScopeKey).then((list) => {
            if (isRunStillBound()) {
              setRecentFunctionalReports(list);
            }
          });
        });
      },
    });

    if (!res.started || !res.runId) {
      setStartError(res.error || 'Could not start functional collection run.');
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
    setStartError(null);

    if (tab.dataFile && (!dataRowsInMemory || dataRowsInMemory.length === 0)) {
      setStartError(
        `Data file "${tab.dataFile.filename}" is not loaded in session memory (cleared on reload). Re-select the file or click Clear to continue.`
      );
      return;
    }

    const baseEnvVariables = resolveActiveEnvVariables();
    const { collectionId: capturedColId, collectionVariables: initialCollectionVariables } = resolveCollectionContext();
    const targetBinding = captureImportTarget(activeStore.getState());
    const capturedScopeKey = scopeKey;
    const capturedEnvId = activeEnvironmentId;
    const capturedTabId = tab.id;
    const isRunStillBound = () => isImportTargetMatching(activeStore.getState(), targetBinding);
    const hasOpenRunnerTab = () =>
      (activeStore.getState().openPerformanceTabs || []).some((p) => p.id === capturedTabId);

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
      initialEnvironmentVariables: baseEnvVariables,
      initialCollectionVariables,
      adapter: adapter || undefined,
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
        if (!isRunStillBound()) return;
        if (hasOpenRunnerTab()) {
          setChainedReport(finalReport);
          updatePerformanceTab(capturedTabId, {
            viewMode: 'report',
            activeChainedRunId: null,
            viewingChainedReportId: finalReport.id,
          });
        }
        void saveChainedReport(capturedScopeKey, finalReport).then(() => {
          if (!isRunStillBound()) return;
          void listChainedReports(capturedScopeKey).then((list) => {
            if (isRunStillBound()) {
              setRecentChainedReports(list);
            }
          });
        });
      },
    });

    if (!res.started || !res.runId) {
      setStartError(res.error || 'Could not start chained run.');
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
    const finalName = (explicitName || existingSaved?.name || tab.title.replace(/\s+—\s+(Chain|Functional|Runner|Performance)$/i, '')).trim() || 'Untitled Chain';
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
    setChainSaveFeedback(`Saved "${saved.name}"`);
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
    ext: 'html' | 'json' | 'csv' | 'xml',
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

  const downloadShareBundle = async (
    report: PerformanceRunReport | FunctionalRunReport,
    kind: 'performance' | 'functional'
  ) => {
    const slug = (report.title || `${kind}-report`).toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const dateTag = safeReportDateTag(report.startedAt);
    const filename = `${slug}-${dateTag}${AIRREST_REPORT_FILE_EXTENSION}`;
    const sourceMeta = buildSourceMetaFromContext(report, collections);
    const content =
      kind === 'functional'
        ? exportShareableFunctionalReport(report as FunctionalRunReport, sourceMeta)
        : exportShareablePerformanceReport(report as PerformanceRunReport, sourceMeta);

    if (adapter?.saveFile) {
      await adapter.saveFile(filename, content, {
        filters: [{ name: 'AirREST Report Bundle', extensions: ['json'] }],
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
    setStartError(null);
    const picked = await reportImporter.pickReportFileContent();
    if (!picked) return;
    if (picked.error) {
      setStartError(picked.error);
      return;
    }
    const res = await reportImporter.importReportContent(picked.content, {
      filename: picked.filename,
      onAttachedSaved: refreshSavedReports,
    });
    if (!res.ok && !res.cancelled && res.error) {
      setStartError(res.error);
    }
  };

  const handleLoadBaselineJson = async (): Promise<{
    report?: PerformanceRunReport;
    error?: string;
  } | null> => {
    if (adapter?.capabilities?.supportsNativeFileSystem && adapter.openFile) {
      try {
        const picked = await adapter.openFile({
          filters: [{ name: 'AirREST Performance JSON', extensions: ['json'] }],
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
      resolver({ error: 'Selected baseline report file exceeds maximum allowed limit of 16 MB.' });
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
    return (
      <ChainedReportView
        report={viewingChainedReport}
        recentReports={tabRecentChainedReports}
        isAnotherRunActive={isAnotherRunActive}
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
            'HTML Report',
            'text/html'
          )
        }
        onExportJson={(r) =>
          void downloadExportArtifact(
            r,
            'json',
            'chained',
            exportChainedReportJson(r),
            'JSON Report',
            'application/json'
          )
        }
      />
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
              'HTML Report',
              'text/html'
            )
          }
          onExportJson={(r) =>
            void downloadExportArtifact(
              r,
              'json',
              'functional',
              exportFunctionalReportJson(r),
              'JSON Report',
              'application/json'
            )
          }
          onExportJunitXml={(r) =>
            void downloadExportArtifact(
              r,
              'xml',
              'junit',
              exportFunctionalReportJunitXml(r),
              'JUnit XML Report',
              'application/xml'
            )
          }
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
      </>
    );
  }

  if ((tab.viewMode === 'running' || tab.viewMode === 'report') && !isFunctionalMode && viewingReport) {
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
              'HTML Report',
              'text/html'
            )
          }
          onExportJson={(r) =>
            void downloadExportArtifact(
              r,
              'json',
              '',
              exportPerformanceReportJson(r),
              'JSON Report',
              'application/json'
            )
          }
          onExportEndpointsCsv={(r) =>
            void downloadExportArtifact(
              r,
              'csv',
              'endpoints',
              exportPerformanceEndpointsCsv(r),
              'CSV Summary',
              'text/csv'
            )
          }
          onExportTimeSeriesCsv={(r) =>
            void downloadExportArtifact(
              r,
              'csv',
              'timeseries',
              exportPerformanceTimeSeriesCsv(r),
              'CSV Time-Series',
              'text/csv'
            )
          }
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
      </>
    );
  }

  const handleSwitchRunnerMode = (nextMode: RunnerMode) => {
    if (isThisTabRunning || nextMode === runnerMode) return;
    if (isSavedChainTab && nextMode !== 'chained') return;
    setStartError(null);
    const shouldSyncIterations =
      nextMode === 'functional' &&
      tab.dataFile &&
      tab.dataFile.rowCount > 0 &&
      functionalConfig.iterations === 1;
    const shouldSeedChainSteps =
      nextMode === 'chained' && (!tab.chainSteps || tab.chainSteps.length === 0) && tab.items.length > 0;
    updatePerformanceTab(tab.id, {
      runnerMode: nextMode,
      title: replaceRunnerTabTitleMode(tab.title, nextMode),
      ...(shouldSeedChainSteps
        ? {
            chainSteps: buildChainStepsFromDescriptors(tab.items, tab.collectionId || ''),
            chainedConfig: tab.chainedConfig || createDefaultChainedRunnerConfig(),
          }
        : {}),
      ...(shouldSyncIterations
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
                  Saved Chain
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
                    Functional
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
                    Chained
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
                    Performance
                  </button>
                </div>
              )}
            </div>
            <p className="text-[11px] text-tx-muted">
              {isChainedMode
                ? 'Chained API Workflow • Declarative Response Extractors, Per-Step Overrides & Variable Trace'
                : isFunctionalMode
                  ? 'Sequential Collection Runner • Scripts & pm.test() Assertions'
                  : platformId === 'desktop'
                    ? 'Desktop Native Rust Engine • Up to 10,000 VUs'
                    : `Bounded JS Engine • Max ${limits.maxVUs} VUs`}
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
                    placeholder="Chain name..."
                    className="h-8 w-40 rounded-lg border border-violet-500 bg-card px-2 text-xs text-tx-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!saveAsChainName.trim()}
                    onClick={() => void handleSaveChainToLibrary(saveAsChainName.trim())}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-violet-600 px-2.5 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-40"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Save</span>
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
                  <span>{tab.chainId ? (tab.chainDirty ? 'Save Chain*' : 'Save Chain') : 'Save as Chain'}</span>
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
            tabRecentChainedReports.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const latest = tabRecentChainedReports[0];
                  if (!latest) return;
                  setChainedReport(latest);
                  updatePerformanceTab(tab.id, {
                    viewMode: 'report',
                    viewingChainedReportId: latest.id,
                  });
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
              >
                <History className="h-3.5 w-3.5 text-violet-500" />
                <span>Last Report ({tabRecentChainedReports.length})</span>
              </button>
            )
          ) : isFunctionalMode ? (
            tabRecentFunctionalReports.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const latest = tabRecentFunctionalReports[0];
                  if (!latest) return;
                  setFunctionalReport(latest);
                  updatePerformanceTab(tab.id, {
                    viewMode: 'report',
                    viewingFunctionalReportId: latest.id,
                  });
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
              >
                <History className="h-3.5 w-3.5 text-emerald-500" />
                <span>Last Report ({tabRecentFunctionalReports.length})</span>
              </button>
            )
          ) : (
            tabRecentReports.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const latest = tabRecentReports[0];
                  if (!latest) return;
                  setPerformanceReport(latest);
                  updatePerformanceTab(tab.id, {
                    viewMode: 'report',
                    viewingReportId: latest.id,
                  });
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
              >
                <History className="h-3.5 w-3.5 text-sky-500" />
                <span>Last Report ({tabRecentReports.length})</span>
              </button>
            )
          )}

          <button
            type="button"
            disabled={isAnotherRunActive}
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
                ? 'Another runner execution is currently active'
                : isChainedMode
                  ? 'Run Chained Workflow'
                  : isFunctionalMode
                    ? 'Start Functional Collection Run'
                    : 'Start Performance Test'
            }
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>{isChainedMode ? 'Run Chain' : isFunctionalMode ? 'Run Collection' : 'Run'}</span>
          </button>
        </div>
      </div>

      {startError && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300 shrink-0">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{startError}</span>
        </div>
      )}

      {isAnotherRunActive && (
        <div className="mx-4 mt-3 flex items-center justify-between gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300 shrink-0">
          <span>Another runner execution is currently active. Stop it before starting a new run.</span>
          <button
            type="button"
            onClick={() => {
              void stopActivePerformanceRun();
              void stopActiveFunctionalRun();
              void stopActiveChainedRun();
            }}
            className="rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-500"
          >
            Stop Active Run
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
            />
          ) : isFunctionalMode ? (
            <FunctionalConfigPanel
              config={functionalConfig}
              selectedRequestCount={(tab.items || []).filter((it) => it.selected).length}
              dataFile={tab.dataFile}
              activeEnvironmentName={activeEnvironment?.name || null}
              platformId={platformId}
              onChange={(nextCfg) => updatePerformanceTab(tab.id, { functionalConfig: nextCfg })}
            />
          ) : (
            <LoadProfileEditor
              loadProfile={tab.loadProfile}
              network={tab.network}
              platformId={platformId}
              onChangeLoadProfile={(loadProfile) => updatePerformanceTab(tab.id, { loadProfile })}
              onChangeNetwork={(network) => updatePerformanceTab(tab.id, { network })}
            />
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
                      filters: [{ name: 'CSV or JSON Data File', extensions: ['csv', 'json'] }],
                    })
                : undefined
            }
            onChangeDataFile={(meta, rows) => {
              setPerformanceTabDataRows(tab.id, rows);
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
