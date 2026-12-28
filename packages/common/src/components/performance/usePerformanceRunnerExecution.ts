/**
 * Unified execution hook for Load/Stress Performance, Functional, and Chained
 * runner modes with shared OAuth2 token-refresh and session-ownership guards.
 *
 * @author Yusuf F. Adiputera
 */

import { t } from '../../i18n';
import type {
  ApiRequest,
  ChainedRunReport,
  ChainedRunScopeMode,
  ChainStepDefinition,
  Collection,
  Environment,
  FunctionalRunnerConfig,
  FunctionalRunReport,
  OpenPerformanceTab,
  PerformanceRunReport,
  PerformanceSubMode,
  StoredOAuth2Token,
  StressTestConfig,
} from '../../types/api';
import type { PlatformAdapter } from '../../types/platform';
import { startPerformanceTest } from '../../lib/perfRunner';
import { startFunctionalRun } from '../../lib/functionalRunner';
import { startChainedRun } from '../../lib/chainedRunner';
import {
  listChainedReports,
  listFunctionalReports,
  listPerfReports,
  saveChainedReport,
  saveFunctionalReport,
  savePerfReport,
} from '../../lib/perfStorage';
import {
  replaceRunnerTabTitleMode,
  syncRunnerTabItemsFromSource,
  validateChainedRunnerPreflight,
  validateRunnerPreflight,
} from '../../lib/perfLaunch';
import { getFunctionalRunVariablesSnapshot } from '../../lib/functionalSessionStore';
import { captureImportTarget, isImportTargetMatching } from '../../lib/importBatch';
import { compileStressConfigToLoadProfile } from '../../lib/stressTestMath';
import { buildVariableMap, findCollectionContainingItem } from '../../lib/variables';

/**
 * Subset of Zustand store state and actions accessed during runner execution.
 */
interface RunnerStoreApi {
  getState: () => {
    workspaceMode?: string;
    cloudConfig?: { token?: string; user?: { id?: string }; apiUrl?: string };
    openPerformanceTabs?: OpenPerformanceTab[];
    getCloudSessionGeneration?: () => number;
    getActiveOAuth2ScopeKey: () => string;
  };
  setState: (
    updater: (state: { oauth2Tokens?: Record<string, StoredOAuth2Token> }) => Record<string, unknown>,
  ) => void;
}

/**
 * Parameters required to configure `usePerformanceRunnerExecution`.
 */
export interface UsePerformanceRunnerExecutionParams {
  activeStore: RunnerStoreApi;
  tab: OpenPerformanceTab;
  collections: Collection[];
  openTabs: ApiRequest[];
  environments: Environment[];
  activeEnvironmentId: string | null;
  sourceCollection: Collection | null;
  chainSteps: ChainStepDefinition[];
  functionalConfig: FunctionalRunnerConfig;
  chainedConfig: NonNullable<OpenPerformanceTab['chainedConfig']>;
  performanceSubMode: PerformanceSubMode;
  stressConfig: StressTestConfig;
  isSavedChainTab: boolean;
  scopeKey: string;
  dataRowsInMemory: Record<string, string>[] | undefined;
  rawDataRowsInMemory: Record<string, unknown>[] | undefined;
  oauth2Tokens: Record<string, StoredOAuth2Token> | undefined;
  cookieSettings: { sendCookies?: boolean; saveCookies?: boolean } | undefined;
  getCookiesForRequestUrl: (url: string) => unknown;
  applyCookieMutations: (mutations: unknown[]) => unknown;
  captureResponseSetCookies: (url: string, headers: unknown) => unknown;
  adapter: PlatformAdapter | null | undefined;
  configValidationErrorByTab: Record<string, string | null>;
  setTabStartError: (msg: string | null, targetTabId?: string) => void;
  updatePerformanceTab: (tabId: string, patch: Partial<OpenPerformanceTab> | ((prev: OpenPerformanceTab) => OpenPerformanceTab)) => void;
  setPerformanceReport: (report: PerformanceRunReport) => void;
  setFunctionalReport: (report: FunctionalRunReport) => void;
  setChainedReport: (report: ChainedRunReport) => void;
  setRecentReports: (list: PerformanceRunReport[]) => void;
  setRecentFunctionalReports: (list: FunctionalRunReport[]) => void;
  setRecentChainedReports: (list: ChainedRunReport[]) => void;
  applyEnvironmentVariableUpdates: (updates: Record<string, string>, unsetKeys: string[], envId: string) => unknown;
  applyCollectionVariableMutations: (colId: string, updates: Record<string, string>, unsetKeys: string[]) => unknown;
}

/**
 * Checks whether the active store still belongs to the same user session as a run start binding.
 *
 * @param activeStore Store handle used to inspect current session metadata.
 * @param targetBinding Session binding captured when the run started.
 * @return True if the live session still matches the binding owner.
 */
function isSameSessionOwner(
  activeStore: RunnerStoreApi,
  targetBinding: ReturnType<typeof captureImportTarget>,
): boolean {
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
}

/**
 * Creates a session-scoped OAuth2 token refresh callback shared by all runner modes.
 *
 * @param activeStore Store handle used to persist refreshed tokens.
 * @param targetBinding Session binding captured at run start.
 * @param capturedScopeKey OAuth2 scope key active at run start.
 * @return Callback storing rotated OAuth2 tokens when the session still matches.
 */
function createOAuth2TokenRefreshHandler(
  activeStore: RunnerStoreApi,
  targetBinding: ReturnType<typeof captureImportTarget>,
  capturedScopeKey: string,
): (tok: StoredOAuth2Token) => void {
  return (tok: StoredOAuth2Token) => {
    if (!isImportTargetMatching(activeStore.getState() as never, targetBinding)) return;
    if (activeStore.getState().getActiveOAuth2ScopeKey() === capturedScopeKey) {
      activeStore.setState((s) => ({
        oauth2Tokens: { ...(s.oauth2Tokens || {}), [tok.id]: tok },
        oauth2TokensScopeKey: capturedScopeKey,
      }));
    }
  };
}

/**
 * Provides unified start handlers for Performance, Functional, and Chained runner modes.
 *
 * @param params Store state, active tab metadata, and callbacks.
 * @return Object containing `handleStartRun`, `handleStartFunctional`, and `handleStartChained`.
 */
export function usePerformanceRunnerExecution(params: UsePerformanceRunnerExecutionParams) {
  const {
    activeStore,
    tab,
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
    getCookiesForRequestUrl,
    applyCookieMutations,
    captureResponseSetCookies,
    adapter,
    configValidationErrorByTab,
    setTabStartError,
    updatePerformanceTab,
    setPerformanceReport,
    setFunctionalReport,
    setChainedReport,
    setRecentReports,
    setRecentFunctionalReports,
    setRecentChainedReports,
    applyEnvironmentVariableUpdates,
    applyCollectionVariableMutations,
  } = params;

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

  const createCookieJar = () => ({
    sendCookies: cookieSettings?.sendCookies !== false,
    saveCookies: cookieSettings?.saveCookies !== false,
    getCookiesForUrl: getCookiesForRequestUrl as never,
    applyMutations: applyCookieMutations as never,
    captureSetCookies: captureResponseSetCookies as never,
  });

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
    const targetBinding = captureImportTarget(activeStore.getState() as never);
    const capturedScopeKey = scopeKey;
    const isRunStillBound = () => isImportTargetMatching(activeStore.getState() as never, targetBinding);
    const hasOpenRunnerTab = () =>
      (activeStore.getState().openPerformanceTabs || []).some((p) => p.id === capturedTabId);
    const handleOAuth2TokenRefreshed = createOAuth2TokenRefreshHandler(activeStore, targetBinding, capturedScopeKey);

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
        if (bound || isSameSessionOwner(activeStore, targetBinding)) {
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
    options?: { sourceReportId?: string; onlyIterations?: number[] },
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
    const targetBinding = captureImportTarget(activeStore.getState() as never);
    const capturedScopeKey = scopeKey;
    const capturedEnvId = activeEnvironmentId;
    const isRunStillBound = () => isImportTargetMatching(activeStore.getState() as never, targetBinding);
    const hasOpenRunnerTab = () =>
      (activeStore.getState().openPerformanceTabs || []).some((p) => p.id === capturedTabId);
    const handleOAuth2TokenRefreshed = createOAuth2TokenRefreshHandler(activeStore, targetBinding, capturedScopeKey);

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
      cookieJar: createCookieJar(),
      onCommitEnvironmentUpdates: (updates, unsetKeys) => {
        if (!capturedEnvId || !isRunStillBound()) return [];
        return applyEnvironmentVariableUpdates(updates, unsetKeys, capturedEnvId) as never;
      },
      onCommitCollectionVariableUpdates: (updates, unsetKeys) => {
        if (!capturedColId || !isRunStillBound()) return [];
        return applyCollectionVariableMutations(capturedColId, updates, unsetKeys) as never;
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
        if (bound || isSameSessionOwner(activeStore, targetBinding)) {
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
    const targetBinding = captureImportTarget(activeStore.getState() as never);
    const capturedScopeKey = scopeKey;
    const capturedEnvId = activeEnvironmentId;
    const isRunStillBound = () => isImportTargetMatching(activeStore.getState() as never, targetBinding);
    const hasOpenRunnerTab = () =>
      (activeStore.getState().openPerformanceTabs || []).some((p) => p.id === capturedTabId);
    const handleOAuth2TokenRefreshed = createOAuth2TokenRefreshHandler(activeStore, targetBinding, capturedScopeKey);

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
      cookieJar: createCookieJar(),
      onCommitEnvironmentUpdates: (updates, unsetKeys) => {
        if (!capturedEnvId || !isRunStillBound()) return [];
        return applyEnvironmentVariableUpdates(updates, unsetKeys, capturedEnvId) as never;
      },
      onCommitCollectionVariableUpdates: (updates, unsetKeys) => {
        if (!capturedColId || !isRunStillBound()) return [];
        return applyCollectionVariableMutations(capturedColId, updates, unsetKeys) as never;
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
        if (bound || isSameSessionOwner(activeStore, targetBinding)) {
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

  return {
    handleStartRun,
    handleStartFunctional,
    handleStartChained,
  };
}

