import type { OpenPerformanceTab } from '../../types/api';
import {
  buildOrderedVisualTabs,
  clearChainedSessionHook,
  clearFunctionalSessionHook,
  clearPerformanceDataRowsHook,
  getActivePerformanceRun,
  makePerformanceTabId,
  stopActivePerformanceRun,
  stopChainedRunHook,
  stopFunctionalRunHook,
  syncVisualTabOrder,
} from '../../lib/examples';
import type { ApiStoreState } from '../storeTypes';
import type { StoreSliceContext } from '../sliceContext';

export type PerformanceTabsSlice = Pick<
  ApiStoreState,
  | 'openPerformanceTestTab'
  | 'selectPerformanceTab'
  | 'updatePerformanceTab'
  | 'closePerformanceTab'
  | 'setPerformanceReport'
  | 'setFunctionalReport'
  | 'setChainedReport'
  | 'removePerformanceReport'
  | 'removeFunctionalReport'
  | 'removeChainedReport'
>;

export function createPerformanceTabsSlice(ctx: StoreSliceContext): PerformanceTabsSlice {
  const { set, collections } = ctx;
  const { tabUndoHistory } = collections;

  return {
    openPerformanceTestTab: (config) => {
      const tabId = config.id || makePerformanceTabId(config.sourceType, config.sourceId);
      set((state) => {
        const existing = (state.openPerformanceTabs || []).find((p) => p.id === tabId);
        if (existing && existing.viewMode === 'running') {
          return {
            selectedExample: null,
            selectedPerformanceTabId: tabId,
            tabRevealRevision: state.tabRevealRevision + 1,
          };
        }
        const nextRunnerMode = config.runnerMode || existing?.runnerMode || 'performance';
        const mergedExistingItems = (() => {
          if (!existing) return config.items;
          if (!existing.items || existing.items.length === 0) return config.items;
          const liveById = new Map((config.items || []).map((it) => [it.id, it]));
          const seen = new Set<string>();
          const out: typeof config.items = [];
          for (const prev of existing.items) {
            const fresh = liveById.get(prev.id) || liveById.get(prev.itemId);
            if (!fresh) continue;
            seen.add(fresh.id);
            out.push({ ...fresh, selected: prev.selected });
          }
          for (const fresh of config.items || []) {
            if (!seen.has(fresh.id)) out.push({ ...fresh });
          }
          return out;
        })();
        const preservedChainSteps = existing
          ? existing.chainSteps &&
            existing.chainSteps.length > 0 &&
            (existing.chainDirty || config.sourceType !== 'chain')
            ? existing.chainSteps
            : config.chainSteps !== undefined
              ? config.chainSteps
              : existing.chainSteps
          : config.chainSteps;
        const nextTab: OpenPerformanceTab = existing
          ? {
            ...existing,
            title: config.title,
            runnerMode: nextRunnerMode,
            items: mergedExistingItems,
            collectionId: config.collectionId ?? existing.collectionId,
            ...(config.chainId !== undefined ? { chainId: config.chainId } : {}),
            ...(preservedChainSteps !== undefined ? { chainSteps: preservedChainSteps } : {}),
            functionalConfig: existing.functionalConfig || config.functionalConfig,
            performanceSubMode: config.performanceSubMode ?? existing.performanceSubMode ?? 'load',
            stressConfig: existing.stressConfig || config.stressConfig,
            chainedConfig:
              existing.chainDirty || (existing.chainedConfig && config.sourceType !== 'chain')
                ? existing.chainedConfig
                : config.chainedConfig || existing.chainedConfig,
            ...(config.viewingReportId !== undefined ? { viewingReportId: config.viewingReportId } : {}),
            ...(config.viewingFunctionalReportId !== undefined
              ? { viewingFunctionalReportId: config.viewingFunctionalReportId }
              : {}),
            ...(config.viewingChainedReportId !== undefined
              ? { viewingChainedReportId: config.viewingChainedReportId }
              : {}),
            ...(config.isSessionOnlyImported !== undefined
              ? { isSessionOnlyImported: config.isSessionOnlyImported }
              : {}),
            ...(config.sessionOnlyReason !== undefined
              ? { sessionOnlyReason: config.sessionOnlyReason }
              : {}),
            viewMode:
              existing.viewMode === 'running'
                ? 'running'
                : config.viewMode
                  ? config.viewMode
                  : config.runnerMode && config.runnerMode !== existing.runnerMode
                    ? 'setup'
                    : existing.viewMode,
          }
          : {
            ...config,
            runnerMode: nextRunnerMode,
            id: tabId,
            viewMode: config.viewMode || 'setup',
            createdAt: Date.now(),
          };
        const nextPerfTabs = existing
          ? (state.openPerformanceTabs || []).map((p) => (p.id === tabId ? nextTab : p))
          : [...(state.openPerformanceTabs || []), nextTab];
        const currentOrder = syncVisualTabOrder(state.tabs, state.openExampleTabs, state.tabOrder, state.openPerformanceTabs, state.openContainerTabs);
        const nextTabOrder = existing ? currentOrder : [...currentOrder, tabId];
        return {
          openPerformanceTabs: nextPerfTabs,
          tabOrder: nextTabOrder,
          selectedExample: null,
          selectedPerformanceTabId: tabId,
          selectedContainerTabId: null,
          tabRevealRevision: state.tabRevealRevision + 1,
        };
      });
      return tabId;
    },

    selectPerformanceTab: (tabId) => {
      if (!tabId) {
        set({ selectedPerformanceTabId: null });
        return;
      }
      set((state) => ({
        selectedPerformanceTabId: tabId,
        selectedExample: null,
        selectedContainerTabId: null,
        tabRevealRevision: state.tabRevealRevision + 1,
      }));
    },

    updatePerformanceTab: (tabId, updater) => {
      set((state) => ({
        openPerformanceTabs: (state.openPerformanceTabs || []).map((tab) => {
          if (tab.id !== tabId) return tab;
          return typeof updater === 'function' ? updater(tab) : { ...tab, ...updater };
        }),
      }));
    },

    closePerformanceTab: (tabId) => {
      const activePerf = getActivePerformanceRun?.();
      if (activePerf && activePerf.tabId === tabId) {
        void stopActivePerformanceRun?.();
      }
      clearPerformanceDataRowsHook?.(tabId);
      clearFunctionalSessionHook?.(tabId);
      clearChainedSessionHook?.(tabId);
      void stopFunctionalRunHook?.(tabId);
      void stopChainedRunHook?.(tabId);
      set((state) => {
        const closingTab = (state.openPerformanceTabs || []).find((p) => p.id === tabId);
        if (!closingTab) return state;

        let nextPerformanceReports = state.performanceReports;
        let nextFunctionalReports = state.functionalReports;
        let nextChainedReports = state.chainedReports;
        const remainingTabsAfterClose = (state.openPerformanceTabs || []).filter((p) => p.id !== tabId);
        if (
          closingTab.viewingReportId &&
          state.performanceReports?.[closingTab.viewingReportId] &&
          !remainingTabsAfterClose.some((p) => p.viewingReportId === closingTab.viewingReportId)
        ) {
          const restPerf = { ...nextPerformanceReports };
          delete restPerf[closingTab.viewingReportId];
          nextPerformanceReports = restPerf;
        }
        if (
          closingTab.viewingFunctionalReportId &&
          state.functionalReports?.[closingTab.viewingFunctionalReportId] &&
          !remainingTabsAfterClose.some((p) => p.viewingFunctionalReportId === closingTab.viewingFunctionalReportId)
        ) {
          const restFunc = { ...nextFunctionalReports };
          delete restFunc[closingTab.viewingFunctionalReportId];
          nextFunctionalReports = restFunc;
        }
        if (
          closingTab.viewingChainedReportId &&
          state.chainedReports?.[closingTab.viewingChainedReportId] &&
          !remainingTabsAfterClose.some((p) => p.viewingChainedReportId === closingTab.viewingChainedReportId)
        ) {
          const restChain = { ...nextChainedReports };
          delete restChain[closingTab.viewingChainedReportId];
          nextChainedReports = restChain;
        }

        const ordered = buildOrderedVisualTabs(state.tabs, state.openExampleTabs, state.tabOrder, state.openPerformanceTabs, state.openContainerTabs);
        const closingIndex = ordered.findIndex((entry) => entry.kind === 'performance' && entry.id === tabId);
        const nextPerfTabs = (state.openPerformanceTabs || []).filter((p) => p.id !== tabId);
        const remainingOrdered = ordered.filter((entry) => entry.id !== tabId);
        const nextTabOrder = remainingOrdered.map((entry) => entry.id);

        const wasActive = state.selectedPerformanceTabId === tabId;
        if (!wasActive) {
          return {
            openPerformanceTabs: nextPerfTabs,
            tabOrder: nextTabOrder,
            performanceReports: nextPerformanceReports,
            functionalReports: nextFunctionalReports,
            chainedReports: nextChainedReports,
          };
        }

        const adj =
          remainingOrdered[closingIndex] ||
          remainingOrdered[closingIndex - 1] ||
          remainingOrdered[0];

        if (!adj) {
          return {
            openPerformanceTabs: nextPerfTabs,
            tabOrder: nextTabOrder,
            performanceReports: nextPerformanceReports,
            functionalReports: nextFunctionalReports,
            chainedReports: nextChainedReports,
            selectedExample: null,
            selectedPerformanceTabId: null,
            selectedContainerTabId: null,
            activeTabId: '',
            activeResponse: null,
            canUndoActiveRequest: false,
            canRedoActiveRequest: false,
          };
        }

        if (adj.kind === 'container') {
          return {
            openPerformanceTabs: nextPerfTabs,
            tabOrder: nextTabOrder,
            performanceReports: nextPerformanceReports,
            functionalReports: nextFunctionalReports,
            chainedReports: nextChainedReports,
            selectedExample: null,
            selectedPerformanceTabId: null,
            selectedContainerTabId: adj.id,
            tabRevealRevision: state.tabRevealRevision + 1,
          };
        }

        if (adj.kind === 'example') {
          return {
            openPerformanceTabs: nextPerfTabs,
            tabOrder: nextTabOrder,
            performanceReports: nextPerformanceReports,
            functionalReports: nextFunctionalReports,
            chainedReports: nextChainedReports,
            selectedExample: {
              collectionId: adj.exampleTab.collectionId,
              itemId: adj.exampleTab.itemId,
              exampleId: adj.exampleTab.exampleId,
            },
            selectedPerformanceTabId: null,
            selectedContainerTabId: null,
            tabRevealRevision: state.tabRevealRevision + 1,
          };
        }

        if (adj.kind === 'performance') {
          return {
            openPerformanceTabs: nextPerfTabs,
            tabOrder: nextTabOrder,
            performanceReports: nextPerformanceReports,
            functionalReports: nextFunctionalReports,
            chainedReports: nextChainedReports,
            selectedExample: null,
            selectedPerformanceTabId: adj.id,
            selectedContainerTabId: null,
            tabRevealRevision: state.tabRevealRevision + 1,
          };
        }

        return {
          openPerformanceTabs: nextPerfTabs,
          tabOrder: nextTabOrder,
          performanceReports: nextPerformanceReports,
          functionalReports: nextFunctionalReports,
          chainedReports: nextChainedReports,
          selectedExample: null,
          selectedPerformanceTabId: null,
          selectedContainerTabId: null,
          activeTabId: adj.id,
          activeResponse: state.tabResponses?.[adj.id] || null,
          tabRevealRevision: state.tabRevealRevision + 1,
          canUndoActiveRequest: (tabUndoHistory[adj.id]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[adj.id]?.future?.length ?? 0) > 0,
        };
      });
    },

    setPerformanceReport: (report) => {
      set((state) => ({
        performanceReports: {
          ...(state.performanceReports || {}),
          [report.id]: report,
        },
      }));
    },

    setFunctionalReport: (report) => {
      set((state) => ({
        functionalReports: {
          ...(state.functionalReports || {}),
          [report.id]: report,
        },
      }));
    },

    removePerformanceReport: (reportId) => {
      set((state) => {
        if (!state.performanceReports?.[reportId]) return state;
        const next = { ...state.performanceReports };
        delete next[reportId];
        return { performanceReports: next };
      });
    },

    removeFunctionalReport: (reportId) => {
      set((state) => {
        if (!state.functionalReports?.[reportId]) return state;
        const next = { ...state.functionalReports };
        delete next[reportId];
        return { functionalReports: next };
      });
    },

    setChainedReport: (report) => {
      set((state) => ({
        chainedReports: {
          ...(state.chainedReports || {}),
          [report.id]: report,
        },
      }));
    },

    removeChainedReport: (reportId) => {
      set((state) => {
        if (!state.chainedReports?.[reportId]) return state;
        const next = { ...state.chainedReports };
        delete next[reportId];
        return { chainedReports: next };
      });
    },
  };
}
