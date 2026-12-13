import type {
  ApiRequest,
  ApiResponse,
  AuthConfig,
  HistoryItem,
  KeyValuePair,
  OpenContainerTab,
  OpenExampleTab,
  OpenPerformanceTab,
  RequestSettings,
  RequestTab,
} from '../../types/api';
import type { ScriptRequest } from '../../types/platform';
import { revokeBlobUrl } from '../../lib/blobManager';
import {
  buildOrderedVisualTabs,
  clearChainedSessionHook,
  clearFunctionalSessionHook,
  clearPerformanceDataRowsHook,
  getActiveChainedRunState,
  getActiveFunctionalRunState,
  getActivePerformanceRun,
  isContainerTabId,
  isExampleTabId,
  isPerformanceTabId,
  makeExampleTabId,
  stopActivePerformanceRun,
  stopChainedRunHook,
  stopFunctionalRunHook,
  syncVisualTabOrder,
} from '../../lib/examples';
import { executeApiRequest, interpolateVariables, MAX_REQUEST_TIMEOUT_MS } from '../../lib/fetcher';
import { getLocalIgnoreSslErrors } from '../storeHelpers';
import {
  materializeAuthForTransport,
  resolveEffectiveRequestAuth,
  withEffectiveAuth,
} from '../../lib/authHeaders';
import { ensureFreshOAuth2Auth } from '../../lib/oauth2Client';
import { executePostResponseScript, executePreRequestScript } from '../../lib/scriptRunner';
import {
  applyScriptMutatedBodyAndMethod,
  authConfigToScriptAuth,
  createHostSendRequestHandler,
  scriptAuthToAuthConfig,
} from '../../lib/scriptAuth';
import type { ScriptConsoleEntry, ScriptSubRequestTrace } from '../../types/platform';
import {
  applyVariableUpdatesToCurrentValues,
  buildVariableMap,
  diffVariableMapChanges,
  findCollectionContainingItem,
  resolveEffectiveVariables,
} from '../../lib/variables';
import {
  buildUrlWithParams,
  parsePathVariablesFromUrl,
  parseQueryParamsFromUrl,
} from '../../lib/urlParams';
import { getScopeCacheKey } from '../../workspace/scopeCache';
import type { ApiStoreState } from '../storeTypes';
import {
  cloneRequestPreservingAttachments,
  generateId,
  MAX_UNDO_HISTORY,
} from '../storeHelpers';
import type { StoreSliceContext } from '../sliceContext';

export type RequestTabsSlice = Pick<
  ApiStoreState,
  | 'setSidebarTab'
  | 'setActiveTabId'
  | 'createTab'
  | 'closeTab'
  | 'closeOtherTabs'
  | 'closeAllTabs'
  | 'closeTabsToRight'
  | 'duplicateTab'
  | 'updateActiveRequest'
  | 'updateParam'
  | 'addParam'
  | 'removeParam'
  | 'setParams'
  | 'updatePathVariable'
  | 'updateHeader'
  | 'addHeader'
  | 'removeHeader'
  | 'setHeaders'
  | 'updateAuth'
  | 'setBodyType'
  | 'setRawType'
  | 'setBodyContent'
  | 'setGraphqlQuery'
  | 'setGraphqlVariables'
  | 'setPreRequestScript'
  | 'setPostResponseScript'
  | 'setRequestDescription'
  | 'updateRequestSettings'
  | 'updateFormDataItem'
  | 'addFormDataItem'
  | 'removeFormDataItem'
  | 'setBodyBinaryFile'
  | 'updateUrlEncodedItem'
  | 'addUrlEncodedItem'
  | 'removeUrlEncodedItem'
  | 'setUrlEncodedItems'
  | 'undoActiveRequest'
  | 'redoActiveRequest'
  | 'sendRequest'
  | 'cancelActiveRequest'
  | 'openRequestInTab'
  | 'clearHistory'
  | 'deleteHistoryItem'
>;

export function createRequestTabsSlice(ctx: StoreSliceContext): RequestTabsSlice {
  const { set, get, boundAdapter, refs, collections, helpers } = ctx;
  const { tabUndoHistory, undoTypingTimers } = collections;
  const {
    pushTabSnapshot,
    beginAsyncOperation,
    completeAsyncOperation,
    isAsyncOperationCurrent,
    safeReleaseRawBody,
    safeEvictRawBodiesToBudget,
    ensureResponseImageBlobUrl,
    revokeUnreferencedResponses,
  } = helpers;

  return {
    setSidebarTab: (sidebarTab) => set({ sidebarTab }),

    setActiveTabId: (activeTabId) => {
      set((state) => ({
        activeTabId,
        activeResponse: state.tabResponses?.[activeTabId] || null,
        selectedExample: null,
        selectedPerformanceTabId: null,
        selectedContainerTabId: null,
        tabRevealRevision: state.tabRevealRevision + 1,
        canUndoActiveRequest: (tabUndoHistory[activeTabId]?.past?.length ?? 0) > 0,
        canRedoActiveRequest: (tabUndoHistory[activeTabId]?.future?.length ?? 0) > 0,
      }));
    },

    createTab: (initial) => {
      const url = initial?.url || '';
      const newReq: ApiRequest = {
        id: generateId(),
        name: initial?.name || 'Untitled Request',
        description: initial?.description || '',
        method: initial?.method || 'GET',
        url,
        params: initial?.params?.length ? initial.params : parseQueryParamsFromUrl(url),
        pathVariables: initial?.pathVariables ?? parsePathVariablesFromUrl(url),
        headers: initial?.headers?.length ? initial.headers : [{ id: generateId(), key: '', value: '', enabled: true }],
        auth: initial?.auth || { type: 'none' },
        bodyType: initial?.bodyType || 'none',
        rawType: initial?.rawType || 'text',
        bodyContent: initial?.bodyContent || '',
        graphqlQuery: initial?.graphqlQuery || '',
        graphqlVariables: initial?.graphqlVariables || '',
        bodyFormData: initial?.bodyFormData || [],
        bodyBinaryFile: initial?.bodyBinaryFile,
        bodyUrlEncoded: initial?.bodyUrlEncoded?.length ? initial.bodyUrlEncoded : [{ id: generateId(), key: '', value: '', enabled: true }],
        preRequestScript: initial?.preRequestScript || '',
        postResponseScript: initial?.postResponseScript || '',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      set((state) => ({
        tabs: [...state.tabs, newReq],
        activeTabId: newReq.id,
        activeResponse: null,
        selectedExample: null,
        selectedPerformanceTabId: null,
        selectedContainerTabId: null,
        tabOrder: [...syncVisualTabOrder(state.tabs, state.openExampleTabs, state.tabOrder, state.openPerformanceTabs, state.openContainerTabs), newReq.id],
        tabRevealRevision: state.tabRevealRevision + 1,
        canUndoActiveRequest: false,
        canRedoActiveRequest: false,
      }));
    },

    closeTab: (id) => {
      if (isContainerTabId(id)) {
        get().closeContainerTab(id);
        return;
      }
      if (isPerformanceTabId(id)) {
        get().closePerformanceTab(id);
        return;
      }
      if (isExampleTabId(id)) {
        get().closeExampleTab(id);
        return;
      }
      let aborted = false;
      if (refs.activeRequestOperation && refs.activeRequestTabId === id) {
        refs.activeRequestOperation.controller.abort();
        refs.activeRequestOperation = null;
        refs.activeRequestTabId = null;
        aborted = true;
      }

      delete tabUndoHistory[id];
      if (undoTypingTimers[id]) {
        clearTimeout(undoTypingTimers[id]);
        delete undoTypingTimers[id];
      }

      set((state) => {
        const shouldResetLoading = aborted || (state.isLoading && state.activeTabId === id && !refs.activeRequestOperation);
        const closedResponse = state.tabResponses?.[id];
        const remainingTabResponses = Object.entries(state.tabResponses || {})
          .filter(([tabId]) => tabId !== id)
          .map(([, res]) => res);
        revokeUnreferencedResponses(
          [closedResponse],
          remainingTabResponses,
          [
            state.history,
            ...Object.values(state.scopeCache || {}).map((e) => e.history),
            ...Object.values(state.offlineScopeCache || {}).map((e) => e.history),
          ]
        );

        const nextTabResponses = { ...(state.tabResponses || {}) };
        delete nextTabResponses[id];

        const ordered = buildOrderedVisualTabs(state.tabs, state.openExampleTabs, state.tabOrder, state.openPerformanceTabs, state.openContainerTabs);
        const closingVisualIndex = ordered.findIndex((entry) => entry.kind === 'request' && entry.id === id);
        const remainingOrdered = ordered.filter((entry) => entry.id !== id);
        const nextTabOrder = remainingOrdered.map((entry) => entry.id);
        const filteredTabs = state.tabs.filter((t) => t.id !== id);

        const wasRequestTabActive = !state.selectedExample && !state.selectedPerformanceTabId && !state.selectedContainerTabId && state.activeTabId === id;
        let newActiveId = state.activeTabId;
        let nextSelectedExample = state.selectedExample;
        let nextSelectedPerfId = state.selectedPerformanceTabId;
        let nextSelectedContainerId = state.selectedContainerTabId;
        let nextRevealRevision = state.tabRevealRevision;

        if (wasRequestTabActive) {
          const adj =
            remainingOrdered[closingVisualIndex] ||
            remainingOrdered[closingVisualIndex - 1] ||
            remainingOrdered[0];
          if (!adj) {
            newActiveId = '';
            nextSelectedExample = null;
            nextSelectedPerfId = null;
            nextSelectedContainerId = null;
          } else if (adj.kind === 'container') {
            nextSelectedContainerId = adj.id;
            nextSelectedExample = null;
            nextSelectedPerfId = null;
            newActiveId = filteredTabs[0]?.id || '';
            nextRevealRevision += 1;
          } else if (adj.kind === 'example') {
            nextSelectedExample = {
              collectionId: adj.exampleTab.collectionId,
              itemId: adj.exampleTab.itemId,
              exampleId: adj.exampleTab.exampleId,
            };
            nextSelectedPerfId = null;
            nextSelectedContainerId = null;
            newActiveId = filteredTabs[0]?.id || '';
            nextRevealRevision += 1;
          } else if (adj.kind === 'performance') {
            nextSelectedPerfId = adj.id;
            nextSelectedExample = null;
            nextSelectedContainerId = null;
            newActiveId = filteredTabs[0]?.id || '';
            nextRevealRevision += 1;
          } else {
            newActiveId = adj.id;
            nextSelectedExample = null;
            nextSelectedPerfId = null;
            nextSelectedContainerId = null;
            nextRevealRevision += 1;
          }
        } else if (state.activeTabId === id) {
          const closingIndex = state.tabs.findIndex((t) => t.id === id);
          const fallbackTab = filteredTabs[closingIndex] || filteredTabs[closingIndex - 1] || filteredTabs[0];
          newActiveId = fallbackTab?.id || '';
        }

        return {
          tabs: filteredTabs,
          activeTabId: newActiveId,
          activeResponse: newActiveId ? (nextTabResponses[newActiveId] || null) : null,
          tabResponses: nextTabResponses,
          selectedExample: nextSelectedExample,
          selectedPerformanceTabId: nextSelectedPerfId,
          selectedContainerTabId: nextSelectedContainerId,
          tabOrder: nextTabOrder,
          tabRevealRevision: nextRevealRevision,
          canUndoActiveRequest: newActiveId ? (tabUndoHistory[newActiveId]?.past?.length ?? 0) > 0 : false,
          canRedoActiveRequest: newActiveId ? (tabUndoHistory[newActiveId]?.future?.length ?? 0) > 0 : false,
          ...(shouldResetLoading ? { isLoading: false } : {}),
        };
      });
    },

    closeOtherTabs: (id) => {
      if (isContainerTabId(id)) {
        const currentContainer = (get().openContainerTabs || []).find((c) => c.id === id);
        if (!currentContainer) return;
        void stopActivePerformanceRun?.();
        clearPerformanceDataRowsHook?.();
        clearFunctionalSessionHook?.();
        clearChainedSessionHook?.();
        void stopFunctionalRunHook?.();
        void stopChainedRunHook?.();
        if (refs.activeRequestOperation) {
          refs.activeRequestOperation.controller.abort();
          refs.activeRequestOperation = null;
          refs.activeRequestTabId = null;
        }
        for (const key of Object.keys(tabUndoHistory)) delete tabUndoHistory[key];
        for (const key of Object.keys(undoTypingTimers)) {
          clearTimeout(undoTypingTimers[key]);
          delete undoTypingTimers[key];
        }
        set((state) => {
          revokeUnreferencedResponses(
            [state.activeResponse, ...Object.values(state.tabResponses || {})],
            [],
            [
              state.history,
              ...Object.values(state.scopeCache || {}).map((e) => e.history),
              ...Object.values(state.offlineScopeCache || {}).map((e) => e.history),
            ],
          );
          const nextDrafts: Record<string, string> = {};
          if (id in (state.containerDescriptionDrafts || {})) {
            nextDrafts[id] = state.containerDescriptionDrafts[id];
          }
          const nextAuthDrafts: Record<string, AuthConfig> = {};
          if (id in (state.containerAuthDrafts || {})) {
            nextAuthDrafts[id] = state.containerAuthDrafts[id];
          }
          const nextSections: Record<string, 'description' | 'requests' | 'variables' | 'auth'> = {};
          if (id in (state.containerActiveSectionById || {})) {
            nextSections[id] = state.containerActiveSectionById[id];
          }
          return {
            tabs: [],
            activeTabId: '',
            activeResponse: null,
            tabResponses: {},
            openExampleTabs: [],
            openPerformanceTabs: [],
            openContainerTabs: [currentContainer],
            containerDescriptionDrafts: nextDrafts,
            containerAuthDrafts: nextAuthDrafts,
            containerActiveSectionById: nextSections,
            tabOrder: [currentContainer.id],
            selectedExample: null,
            selectedPerformanceTabId: null,
            selectedContainerTabId: currentContainer.id,
            performanceReports: {},
            functionalReports: {},
            chainedReports: {},
            tabRevealRevision: state.tabRevealRevision + 1,
            isLoading: false,
            canUndoActiveRequest: false,
            canRedoActiveRequest: false,
          };
        });
        return;
      }

      if (isPerformanceTabId(id)) {
        const currentPerf = (get().openPerformanceTabs || []).find((p) => p.id === id);
        if (!currentPerf) return;
        const activePerf = getActivePerformanceRun?.();
        if (activePerf && activePerf.tabId !== id) {
          void stopActivePerformanceRun?.();
        }
        const activeFunc = getActiveFunctionalRunState?.();
        if (activeFunc && activeFunc.tabId !== id) {
          void stopFunctionalRunHook?.(activeFunc.tabId);
        }
        const activeChain = getActiveChainedRunState?.();
        if (activeChain && activeChain.tabId !== id) {
          void stopChainedRunHook?.(activeChain.tabId);
        }
        const closingPerfTabs = (get().openPerformanceTabs || []).filter((p) => p.id !== id);
        for (const p of closingPerfTabs) {
          clearPerformanceDataRowsHook?.(p.id);
          clearFunctionalSessionHook?.(p.id);
          clearChainedSessionHook?.(p.id);
        }
        if (refs.activeRequestOperation) {
          refs.activeRequestOperation.controller.abort();
          refs.activeRequestOperation = null;
          refs.activeRequestTabId = null;
        }
        for (const key of Object.keys(tabUndoHistory)) delete tabUndoHistory[key];
        for (const key of Object.keys(undoTypingTimers)) {
          clearTimeout(undoTypingTimers[key]);
          delete undoTypingTimers[key];
        }
        set((state) => {
          let nextPerformanceReports = state.performanceReports;
          let nextFunctionalReports = state.functionalReports;
          let nextChainedReports = state.chainedReports;
          for (const p of state.openPerformanceTabs || []) {
            if (p.id === id) continue;
            if (p.viewingReportId && nextPerformanceReports?.[p.viewingReportId]) {
              const restPerf = { ...nextPerformanceReports };
              delete restPerf[p.viewingReportId];
              nextPerformanceReports = restPerf;
            }
            if (p.viewingFunctionalReportId && nextFunctionalReports?.[p.viewingFunctionalReportId]) {
              const restFunc = { ...nextFunctionalReports };
              delete restFunc[p.viewingFunctionalReportId];
              nextFunctionalReports = restFunc;
            }
            if (p.viewingChainedReportId && nextChainedReports?.[p.viewingChainedReportId]) {
              const restChain = { ...nextChainedReports };
              delete restChain[p.viewingChainedReportId];
              nextChainedReports = restChain;
            }
          }
          revokeUnreferencedResponses(
            [state.activeResponse, ...Object.values(state.tabResponses || {})],
            [],
            [
              state.history,
              ...Object.values(state.scopeCache || {}).map((e) => e.history),
              ...Object.values(state.offlineScopeCache || {}).map((e) => e.history),
            ]
          );
          return {
            tabs: [],
            activeTabId: '',
            activeResponse: null,
            tabResponses: {},
            openExampleTabs: [],
            openPerformanceTabs: [currentPerf],
            openContainerTabs: [],
            containerDescriptionDrafts: {},
            containerAuthDrafts: {},
            containerActiveSectionById: {},
            tabOrder: [currentPerf.id],
            selectedExample: null,
            selectedPerformanceTabId: currentPerf.id,
            selectedContainerTabId: null,
            performanceReports: nextPerformanceReports,
            functionalReports: nextFunctionalReports,
            chainedReports: nextChainedReports,
            tabRevealRevision: state.tabRevealRevision + 1,
            isLoading: false,
            canUndoActiveRequest: false,
            canRedoActiveRequest: false,
          };
        });
        return;
      }

      if (isExampleTabId(id)) {
        const currentExample = (get().openExampleTabs || []).find((ex) => ex.id === id);
        if (!currentExample) return;
        void stopActivePerformanceRun?.();
        clearPerformanceDataRowsHook?.();
        clearFunctionalSessionHook?.();
        clearChainedSessionHook?.();
        void stopFunctionalRunHook?.();
        void stopChainedRunHook?.();

        if (refs.activeRequestOperation) {
          refs.activeRequestOperation.controller.abort();
          refs.activeRequestOperation = null;
          refs.activeRequestTabId = null;
        }
        for (const key of Object.keys(tabUndoHistory)) {
          delete tabUndoHistory[key];
        }
        for (const key of Object.keys(undoTypingTimers)) {
          clearTimeout(undoTypingTimers[key]);
          delete undoTypingTimers[key];
        }

        set((state) => {
          let nextPerformanceReports = state.performanceReports;
          let nextFunctionalReports = state.functionalReports;
          let nextChainedReports = state.chainedReports;
          for (const p of state.openPerformanceTabs || []) {
            if (p.viewingReportId && nextPerformanceReports?.[p.viewingReportId]) {
              const restPerf = { ...nextPerformanceReports };
              delete restPerf[p.viewingReportId];
              nextPerformanceReports = restPerf;
            }
            if (p.viewingFunctionalReportId && nextFunctionalReports?.[p.viewingFunctionalReportId]) {
              const restFunc = { ...nextFunctionalReports };
              delete restFunc[p.viewingFunctionalReportId];
              nextFunctionalReports = restFunc;
            }
            if (p.viewingChainedReportId && nextChainedReports?.[p.viewingChainedReportId]) {
              const restChain = { ...nextChainedReports };
              delete restChain[p.viewingChainedReportId];
              nextChainedReports = restChain;
            }
          }
          revokeUnreferencedResponses(
            [state.activeResponse, ...Object.values(state.tabResponses || {})],
            [],
            [
              state.history,
              ...Object.values(state.scopeCache || {}).map((e) => e.history),
              ...Object.values(state.offlineScopeCache || {}).map((e) => e.history),
            ]
          );
          return {
            tabs: [],
            activeTabId: '',
            activeResponse: null,
            tabResponses: {},
            openExampleTabs: [currentExample],
            openPerformanceTabs: [],
            openContainerTabs: [],
            containerDescriptionDrafts: {},
            containerAuthDrafts: {},
            containerActiveSectionById: {},
            tabOrder: [currentExample.id],
            selectedExample: {
              collectionId: currentExample.collectionId,
              itemId: currentExample.itemId,
              exampleId: currentExample.exampleId,
            },
            selectedPerformanceTabId: null,
            selectedContainerTabId: null,
            performanceReports: nextPerformanceReports,
            functionalReports: nextFunctionalReports,
            chainedReports: nextChainedReports,
            tabRevealRevision: state.tabRevealRevision + 1,
            isLoading: false,
            canUndoActiveRequest: false,
            canRedoActiveRequest: false,
          };
        });
        return;
      }

      void stopActivePerformanceRun?.();
      clearPerformanceDataRowsHook?.();
      clearFunctionalSessionHook?.();
      clearChainedSessionHook?.();
      void stopFunctionalRunHook?.();
      void stopChainedRunHook?.();
      let aborted = false;
      if (refs.activeRequestOperation && refs.activeRequestTabId && refs.activeRequestTabId !== id) {
        refs.activeRequestOperation.controller.abort();
        refs.activeRequestOperation = null;
        refs.activeRequestTabId = null;
        aborted = true;
      }

      for (const key of Object.keys(tabUndoHistory)) {
        if (key !== id) {
          delete tabUndoHistory[key];
        }
      }
      for (const key of Object.keys(undoTypingTimers)) {
        if (key !== id) {
          clearTimeout(undoTypingTimers[key]);
          delete undoTypingTimers[key];
        }
      }

      set((state) => {
        const targetTab = state.tabs.find((t) => t.id === id);
        if (!targetTab) return state;

        const shouldResetLoading = aborted || (state.isLoading && !refs.activeRequestOperation);

        let nextPerformanceReports = state.performanceReports;
        let nextFunctionalReports = state.functionalReports;
        let nextChainedReports = state.chainedReports;
        for (const p of state.openPerformanceTabs || []) {
          if (p.viewingReportId && nextPerformanceReports?.[p.viewingReportId]) {
            const restPerf = { ...nextPerformanceReports };
            delete restPerf[p.viewingReportId];
            nextPerformanceReports = restPerf;
          }
          if (p.viewingFunctionalReportId && nextFunctionalReports?.[p.viewingFunctionalReportId]) {
            const restFunc = { ...nextFunctionalReports };
            delete restFunc[p.viewingFunctionalReportId];
            nextFunctionalReports = restFunc;
          }
          if (p.viewingChainedReportId && nextChainedReports?.[p.viewingChainedReportId]) {
            const restChain = { ...nextChainedReports };
            delete restChain[p.viewingChainedReportId];
            nextChainedReports = restChain;
          }
        }

        const nextTabResponses: Record<string, ApiResponse> = {};
        if (state.tabResponses?.[id]) {
          nextTabResponses[id] = state.tabResponses[id];
        }

        const removedResponses = Object.entries(state.tabResponses || {})
          .filter(([tabId]) => tabId !== id)
          .map(([, res]) => res);
        revokeUnreferencedResponses(
          removedResponses,
          nextTabResponses[id] ? [nextTabResponses[id]] : [],
          [
            state.history,
            ...Object.values(state.scopeCache || {}).map((e) => e.history),
            ...Object.values(state.offlineScopeCache || {}).map((e) => e.history),
          ]
        );

        return {
          tabs: [targetTab],
          activeTabId: id,
          activeResponse: nextTabResponses[id] || null,
          tabResponses: nextTabResponses,
          openExampleTabs: [],
          openPerformanceTabs: [],
          openContainerTabs: [],
          containerDescriptionDrafts: {},
          containerAuthDrafts: {},
          containerActiveSectionById: {},
          tabOrder: [id],
          selectedExample: null,
          selectedPerformanceTabId: null,
          selectedContainerTabId: null,
          performanceReports: nextPerformanceReports,
          functionalReports: nextFunctionalReports,
          chainedReports: nextChainedReports,
          tabRevealRevision: state.tabRevealRevision + 1,
          canUndoActiveRequest: (tabUndoHistory[id]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[id]?.future?.length ?? 0) > 0,
          ...(shouldResetLoading ? { isLoading: false } : {}),
        };
      });
    },

    closeAllTabs: () => {
      void stopActivePerformanceRun?.();
      clearPerformanceDataRowsHook?.();
      clearFunctionalSessionHook?.();
      clearChainedSessionHook?.();
      void stopFunctionalRunHook?.();
      void stopChainedRunHook?.();
      if (refs.activeRequestOperation) {
        refs.activeRequestOperation.controller.abort();
        refs.activeRequestOperation = null;
        refs.activeRequestTabId = null;
      }

      for (const key of Object.keys(tabUndoHistory)) {
        delete tabUndoHistory[key];
      }
      for (const key of Object.keys(undoTypingTimers)) {
        clearTimeout(undoTypingTimers[key]);
        delete undoTypingTimers[key];
      }

      set((state) => {
        revokeUnreferencedResponses(
          [state.activeResponse, ...Object.values(state.tabResponses || {})],
          [],
          [
            state.history,
            ...Object.values(state.scopeCache || {}).map((e) => e.history),
            ...Object.values(state.offlineScopeCache || {}).map((e) => e.history),
          ]
        );

        return {
          tabs: [],
          activeTabId: '',
          activeResponse: null,
          tabResponses: {},
          openExampleTabs: [],
          openPerformanceTabs: [],
          openContainerTabs: [],
          containerDescriptionDrafts: {},
          containerAuthDrafts: {},
          containerActiveSectionById: {},
          tabOrder: [],
          selectedExample: null,
          selectedPerformanceTabId: null,
          selectedContainerTabId: null,
          performanceReports: {},
          functionalReports: {},
          chainedReports: {},
          isLoading: false,
          canUndoActiveRequest: false,
          canRedoActiveRequest: false,
        };
      });
    },

    closeTabsToRight: (id) => {
      set((state) => {
        const ordered = buildOrderedVisualTabs(state.tabs, state.openExampleTabs, state.tabOrder, state.openPerformanceTabs, state.openContainerTabs);
        const pivotIndex = ordered.findIndex((entry) => entry.id === id);
        if (pivotIndex === -1) return state;

        const keptEntries = ordered.slice(0, pivotIndex + 1);
        const remainingTabs = keptEntries
          .filter((entry): entry is { kind: 'request'; id: string; tab: RequestTab } => entry.kind === 'request')
          .map((entry) => entry.tab);
        const remainingExampleTabs = keptEntries
          .filter((entry): entry is { kind: 'example'; id: string; exampleTab: OpenExampleTab } => entry.kind === 'example')
          .map((entry) => entry.exampleTab);
        const remainingPerformanceTabs = keptEntries
          .filter((entry): entry is { kind: 'performance'; id: string; performanceTab: OpenPerformanceTab } => entry.kind === 'performance')
          .map((entry) => entry.performanceTab);
        const remainingContainerTabs = keptEntries
          .filter((entry): entry is { kind: 'container'; id: string; containerTab: OpenContainerTab } => entry.kind === 'container')
          .map((entry) => entry.containerTab);
        const remainingContainerIds = new Set(remainingContainerTabs.map((c) => c.id));
        const nextContainerDrafts: Record<string, string> = {};
        for (const [cid, draft] of Object.entries(state.containerDescriptionDrafts || {})) {
          if (remainingContainerIds.has(cid)) nextContainerDrafts[cid] = draft;
        }
        const nextContainerAuthDrafts: Record<string, AuthConfig> = {};
        for (const [cid, draft] of Object.entries(state.containerAuthDrafts || {})) {
          if (remainingContainerIds.has(cid)) nextContainerAuthDrafts[cid] = draft;
        }
        const nextContainerSections: Record<string, 'description' | 'requests' | 'variables' | 'auth'> = {};
        for (const [cid, section] of Object.entries(state.containerActiveSectionById || {})) {
          if (remainingContainerIds.has(cid)) nextContainerSections[cid] = section;
        }
        const remainingOrder = keptEntries.map((entry) => entry.id);
        const remainingRequestIds = new Set(remainingTabs.map((t) => t.id));
        const remainingPerfIds = new Set(remainingPerformanceTabs.map((p) => p.id));

        const activePerf = getActivePerformanceRun?.();
        if (activePerf && !remainingPerfIds.has(activePerf.tabId)) {
          void stopActivePerformanceRun?.();
        }
        const activeFunc = getActiveFunctionalRunState?.();
        if (activeFunc && !remainingPerfIds.has(activeFunc.tabId)) {
          void stopFunctionalRunHook?.(activeFunc.tabId);
        }
        const activeChain = getActiveChainedRunState?.();
        if (activeChain && !remainingPerfIds.has(activeChain.tabId)) {
          void stopChainedRunHook?.(activeChain.tabId);
        }
        const closedPerfTabs = (state.openPerformanceTabs || []).filter((p) => !remainingPerfIds.has(p.id));
        let nextPerformanceReports = state.performanceReports;
        let nextFunctionalReports = state.functionalReports;
        let nextChainedReports = state.chainedReports;
        const stillOpenPerfIds = new Set(remainingPerformanceTabs.map((p) => p.viewingReportId).filter(Boolean));
        const stillOpenFuncIds = new Set(remainingPerformanceTabs.map((p) => p.viewingFunctionalReportId).filter(Boolean));
        const stillOpenChainIds = new Set(remainingPerformanceTabs.map((p) => p.viewingChainedReportId).filter(Boolean));
        for (const p of closedPerfTabs) {
          clearPerformanceDataRowsHook?.(p.id);
          clearFunctionalSessionHook?.(p.id);
          clearChainedSessionHook?.(p.id);
          if (p.viewingReportId && !stillOpenPerfIds.has(p.viewingReportId) && nextPerformanceReports?.[p.viewingReportId]) {
            const restPerf = { ...nextPerformanceReports };
            delete restPerf[p.viewingReportId];
            nextPerformanceReports = restPerf;
          }
          if (p.viewingFunctionalReportId && !stillOpenFuncIds.has(p.viewingFunctionalReportId) && nextFunctionalReports?.[p.viewingFunctionalReportId]) {
            const restFunc = { ...nextFunctionalReports };
            delete restFunc[p.viewingFunctionalReportId];
            nextFunctionalReports = restFunc;
          }
          if (p.viewingChainedReportId && !stillOpenChainIds.has(p.viewingChainedReportId) && nextChainedReports?.[p.viewingChainedReportId]) {
            const restChain = { ...nextChainedReports };
            delete restChain[p.viewingChainedReportId];
            nextChainedReports = restChain;
          }
        }

        for (const key of Object.keys(tabUndoHistory)) {
          if (!remainingRequestIds.has(key)) {
            delete tabUndoHistory[key];
          }
        }
        for (const key of Object.keys(undoTypingTimers)) {
          if (!remainingRequestIds.has(key)) {
            clearTimeout(undoTypingTimers[key]);
            delete undoTypingTimers[key];
          }
        }

        let shouldResetLoading = false;
        if (refs.activeRequestOperation && refs.activeRequestTabId && !remainingRequestIds.has(refs.activeRequestTabId)) {
          refs.activeRequestOperation.controller.abort();
          refs.activeRequestOperation = null;
          refs.activeRequestTabId = null;
          shouldResetLoading = true;
        }

        const currentVisualId = state.selectedContainerTabId
          ? state.selectedContainerTabId
          : state.selectedPerformanceTabId
            ? state.selectedPerformanceTabId
            : state.selectedExample
              ? makeExampleTabId(state.selectedExample)
              : state.activeTabId;
        const wasCurrentVisualClosed = !keptEntries.some((entry) => entry.id === currentVisualId);
        const pivotEntry = keptEntries[pivotIndex];

        let nextActiveId = remainingRequestIds.has(state.activeTabId)
          ? state.activeTabId
          : (remainingTabs[0]?.id || '');
        let nextSelectedExample = state.selectedExample;
        let nextSelectedPerfId = state.selectedPerformanceTabId;
        let nextSelectedContainerId = state.selectedContainerTabId;
        let nextRevealRevision = state.tabRevealRevision;

        if (wasCurrentVisualClosed) {
          nextRevealRevision += 1;
          if (pivotEntry.kind === 'container') {
            nextSelectedContainerId = pivotEntry.id;
            nextSelectedExample = null;
            nextSelectedPerfId = null;
          } else if (pivotEntry.kind === 'example') {
            nextSelectedExample = {
              collectionId: pivotEntry.exampleTab.collectionId,
              itemId: pivotEntry.exampleTab.itemId,
              exampleId: pivotEntry.exampleTab.exampleId,
            };
            nextSelectedPerfId = null;
            nextSelectedContainerId = null;
          } else if (pivotEntry.kind === 'performance') {
            nextSelectedPerfId = pivotEntry.id;
            nextSelectedExample = null;
            nextSelectedContainerId = null;
          } else {
            nextSelectedExample = null;
            nextSelectedPerfId = null;
            nextSelectedContainerId = null;
            nextActiveId = pivotEntry.id;
          }
        }

        const nextTabResponses: Record<string, ApiResponse> = {};
        const closedResponses: ApiResponse[] = [];
        Object.entries(state.tabResponses || {}).forEach(([tabId, res]) => {
          if (remainingRequestIds.has(tabId)) {
            nextTabResponses[tabId] = res;
          } else {
            closedResponses.push(res);
          }
        });
        revokeUnreferencedResponses(
          closedResponses,
          Object.values(nextTabResponses),
          [
            state.history,
            ...Object.values(state.scopeCache || {}).map((e) => e.history),
            ...Object.values(state.offlineScopeCache || {}).map((e) => e.history),
          ]
        );

        return {
          tabs: remainingTabs,
          activeTabId: nextActiveId,
          activeResponse: nextActiveId ? (nextTabResponses[nextActiveId] || null) : null,
          tabResponses: nextTabResponses,
          openExampleTabs: remainingExampleTabs,
          openPerformanceTabs: remainingPerformanceTabs,
          openContainerTabs: remainingContainerTabs,
          containerDescriptionDrafts: nextContainerDrafts,
          containerAuthDrafts: nextContainerAuthDrafts,
          containerActiveSectionById: nextContainerSections,
          tabOrder: remainingOrder,
          performanceReports: nextPerformanceReports,
          functionalReports: nextFunctionalReports,
          chainedReports: nextChainedReports,
          selectedExample: nextSelectedExample,
          selectedPerformanceTabId: nextSelectedPerfId,
          selectedContainerTabId: nextSelectedContainerId,
          tabRevealRevision: nextRevealRevision,
          canUndoActiveRequest: nextActiveId ? (tabUndoHistory[nextActiveId]?.past?.length ?? 0) > 0 : false,
          canRedoActiveRequest: nextActiveId ? (tabUndoHistory[nextActiveId]?.future?.length ?? 0) > 0 : false,
          ...(shouldResetLoading ? { isLoading: false } : {}),
        };
      });
    },

    duplicateTab: (id) => {
      set((state) => {
        const sourceTab = state.tabs.find((t) => t.id === id);
        if (!sourceTab) return state;
        const duplicatedTab: RequestTab = {
          ...sourceTab,
          id: generateId(),
          name: `${sourceTab.name || 'Untitled Request'} (Copy)`,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          params: sourceTab.params.map((p) => ({ ...p, id: generateId() })),
          headers: sourceTab.headers.map((h) => ({ ...h, id: generateId() })),
          bodyFormData: sourceTab.bodyFormData ? sourceTab.bodyFormData.map((f) => ({ ...f, id: generateId() })) : [],
          bodyUrlEncoded: sourceTab.bodyUrlEncoded ? sourceTab.bodyUrlEncoded.map((u) => ({ ...u, id: generateId() })) : [{ id: generateId(), key: '', value: '', enabled: true }],
        };
        delete duplicatedTab.deletedFromCollection;
        const index = state.tabs.findIndex((t) => t.id === id);
        const newTabs = [...state.tabs];
        newTabs.splice(index + 1, 0, duplicatedTab);
        const currentOrder = syncVisualTabOrder(state.tabs, state.openExampleTabs, state.tabOrder, state.openPerformanceTabs, state.openContainerTabs);
        const orderIdx = currentOrder.indexOf(id);
        const nextOrder = [...currentOrder];
        if (orderIdx >= 0) {
          nextOrder.splice(orderIdx + 1, 0, duplicatedTab.id);
        } else {
          nextOrder.push(duplicatedTab.id);
        }
        return {
          tabs: newTabs,
          activeTabId: duplicatedTab.id,
          activeResponse: null,
          selectedExample: null,
          selectedPerformanceTabId: null,
          selectedContainerTabId: null,
          tabOrder: nextOrder,
          tabRevealRevision: state.tabRevealRevision + 1,
          canUndoActiveRequest: false,
          canRedoActiveRequest: false,
        };
      });
    },

    updateActiveRequest: (updates) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab) {
          if (updates.id !== undefined && updates.id !== state.activeTabId) {
            if (tabUndoHistory[state.activeTabId]) {
              tabUndoHistory[updates.id] = tabUndoHistory[state.activeTabId];
              delete tabUndoHistory[state.activeTabId];
            }
            if (undoTypingTimers[state.activeTabId]) {
              undoTypingTimers[updates.id] = undoTypingTimers[state.activeTabId];
              delete undoTypingTimers[state.activeTabId];
            }
          } else {
            let isTyping = false;
            if (updates.name !== undefined) {
              isTyping = Math.abs((updates.name || '').length - (currentTab.name || '').length) <= 1;
            } else if (updates.url !== undefined) {
              isTyping = Math.abs((updates.url || '').length - (currentTab.url || '').length) <= 1;
            }
            pushTabSnapshot(currentTab.id, currentTab, isTyping);
          }
        }

        const nextActiveTabId = updates.id !== undefined ? updates.id : state.activeTabId;
        let nextTabResponses = state.tabResponses;
        if (updates.id !== undefined && updates.id !== state.activeTabId && state.tabResponses?.[state.activeTabId]) {
          nextTabResponses = { ...(state.tabResponses || {}) };
          nextTabResponses[updates.id] = nextTabResponses[state.activeTabId];
          delete nextTabResponses[state.activeTabId];
        }
        const nextTabOrder = updates.id !== undefined && updates.id !== state.activeTabId
          ? (state.tabOrder || []).map((tabId) => (tabId === state.activeTabId ? updates.id! : tabId))
          : state.tabOrder;
        return {
          activeTabId: nextActiveTabId,
          tabResponses: nextTabResponses,
          tabOrder: nextTabOrder,
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            if (updates.id !== undefined && updates.id !== tab.id) {
              tab = { ...tab };
              delete tab.deletedFromCollection;
            }
            if (updates.url !== undefined && updates.url !== tab.url) {
              const syncedParams = updates.params !== undefined ? updates.params : parseQueryParamsFromUrl(updates.url, tab.params);
              const syncedPathVars = updates.pathVariables !== undefined ? updates.pathVariables : parsePathVariablesFromUrl(updates.url, tab.pathVariables);
              return { ...tab, ...updates, params: syncedParams, pathVariables: syncedPathVars, updatedAt: Date.now() };
            }
            return { ...tab, ...updates, updatedAt: Date.now() };
          }),
          canUndoActiveRequest: (tabUndoHistory[nextActiveTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[nextActiveTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    updateParam: (id, updates) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab) {
          pushTabSnapshot(currentTab.id, currentTab, true);
        }
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            const updatedParams = tab.params.map((p) => (p.id === id ? { ...p, ...updates } : p));
            const updatedUrl = buildUrlWithParams(tab.url, updatedParams);
            return { ...tab, params: updatedParams, url: updatedUrl, updatedAt: Date.now() };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    addParam: () => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab) {
          pushTabSnapshot(currentTab.id, currentTab, false);
        }
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            const updatedParams = [...tab.params, { id: generateId(), key: '', value: '', enabled: true }];
            const updatedUrl = buildUrlWithParams(tab.url, updatedParams);
            return {
              ...tab,
              params: updatedParams,
              url: updatedUrl,
              updatedAt: Date.now(),
            };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    removeParam: (id) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab) {
          pushTabSnapshot(currentTab.id, currentTab, false);
        }
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            const updatedParams = tab.params.filter((p) => p.id !== id);
            const updatedUrl = buildUrlWithParams(tab.url, updatedParams);
            return {
              ...tab,
              params: updatedParams,
              url: updatedUrl,
              updatedAt: Date.now(),
            };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    setParams: (params) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab) {
          pushTabSnapshot(currentTab.id, currentTab, false);
        }
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            const updatedUrl = buildUrlWithParams(tab.url, params);
            return {
              ...tab,
              params,
              url: updatedUrl,
              updatedAt: Date.now(),
            };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    updatePathVariable: (id, updates) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab) {
          pushTabSnapshot(currentTab.id, currentTab, true);
        }
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            const updatedPathVars = (tab.pathVariables || []).map((pv) =>
              pv.id === id ? { ...pv, ...updates } : pv
            );
            return {
              ...tab,
              pathVariables: updatedPathVars,
              updatedAt: Date.now(),
            };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    updateHeader: (id, updates) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab) {
          pushTabSnapshot(currentTab.id, currentTab, true);
        }
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            const updatedHeaders = tab.headers.map((h) => (h.id === id ? { ...h, ...updates } : h));
            return { ...tab, headers: updatedHeaders, updatedAt: Date.now() };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    addHeader: () => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab) {
          pushTabSnapshot(currentTab.id, currentTab, false);
        }
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            return {
              ...tab,
              headers: [...tab.headers, { id: generateId(), key: '', value: '', enabled: true }],
              updatedAt: Date.now(),
            };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    removeHeader: (id) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab) {
          pushTabSnapshot(currentTab.id, currentTab, false);
        }
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            return {
              ...tab,
              headers: tab.headers.filter((h) => h.id !== id),
              updatedAt: Date.now(),
            };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    setHeaders: (headers) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab) {
          pushTabSnapshot(currentTab.id, currentTab, false);
        }
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            return {
              ...tab,
              headers,
              updatedAt: Date.now(),
            };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    updateAuth: (authUpdates) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab) {
          const isTyping = authUpdates.type === undefined;
          pushTabSnapshot(currentTab.id, currentTab, isTyping);
        }
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            return {
              ...tab,
              auth: { ...tab.auth, ...authUpdates },
              updatedAt: Date.now(),
            };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    setBodyType: (bodyType) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab && currentTab.bodyType !== bodyType) {
          pushTabSnapshot(currentTab.id, currentTab, false);
        }
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            let rawType = tab.rawType || 'text';
            if (bodyType === 'json') rawType = 'json';
            else if (bodyType === 'xml') rawType = 'xml';
            const method = (bodyType === 'graphql' || bodyType === 'form-data' || bodyType === 'x-www-form-urlencoded') && tab.method === 'GET' ? 'POST' : tab.method;

            let bodyUrlEncoded = tab.bodyUrlEncoded;
            if (bodyType === 'x-www-form-urlencoded') {
              const hasRealItems =
                bodyUrlEncoded &&
                bodyUrlEncoded.some(
                  (item) => String(item?.key ?? '').trim() || String(item?.value ?? '').trim()
                );
              if (!hasRealItems) {
                const trimmedBody = (tab.bodyContent || '').trim();
                if (trimmedBody.startsWith('{')) {
                  try {
                    const parsed = JSON.parse(trimmedBody);
                    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
                      const items: KeyValuePair[] = Object.entries(parsed).map(([k, v]) => ({
                        id: generateId(),
                        key: k,
                        value: typeof v === 'object' ? JSON.stringify(v) : String(v ?? ''),
                        enabled: true,
                      }));
                      if (items.length > 0) bodyUrlEncoded = items;
                    }
                  } catch {
                    // ignore JSON parse error
                  }
                } else if (trimmedBody.includes('=')) {
                  try {
                    const params = new URLSearchParams(trimmedBody);
                    const items: KeyValuePair[] = [];
                    params.forEach((v, k) => {
                      items.push({ id: generateId(), key: k, value: v, enabled: true });
                    });
                    if (items.length > 0) bodyUrlEncoded = items;
                  } catch {
                    // ignore
                  }
                }
              }

              if (!bodyUrlEncoded || bodyUrlEncoded.length === 0) {
                bodyUrlEncoded = [{ id: generateId(), key: '', value: '', enabled: true }];
              }
            }

            return { ...tab, bodyType, rawType, method, bodyUrlEncoded, updatedAt: Date.now() };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    setRawType: (rawType) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab && currentTab.rawType !== rawType) {
          pushTabSnapshot(currentTab.id, currentTab, false);
        }
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            return { ...tab, rawType, updatedAt: Date.now() };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    setBodyContent: (bodyContent, isDiscrete?: boolean) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab && currentTab.bodyContent !== bodyContent) {
          const isTyping = isDiscrete ? false : Math.abs(bodyContent.length - (currentTab.bodyContent || '').length) <= 1;
          pushTabSnapshot(currentTab.id, currentTab, isTyping);
        }
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            return { ...tab, bodyContent, updatedAt: Date.now() };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    setGraphqlQuery: (graphqlQuery, isDiscrete?: boolean) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab && currentTab.graphqlQuery !== graphqlQuery) {
          const isTyping = isDiscrete ? false : Math.abs(graphqlQuery.length - (currentTab.graphqlQuery || '').length) <= 1;
          pushTabSnapshot(currentTab.id, currentTab, isTyping);
        }
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            return { ...tab, graphqlQuery, updatedAt: Date.now() };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    setGraphqlVariables: (graphqlVariables, isDiscrete?: boolean) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab && currentTab.graphqlVariables !== graphqlVariables) {
          const isTyping = isDiscrete ? false : Math.abs(graphqlVariables.length - (currentTab.graphqlVariables || '').length) <= 1;
          pushTabSnapshot(currentTab.id, currentTab, isTyping);
        }
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            return { ...tab, graphqlVariables, updatedAt: Date.now() };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    setPreRequestScript: (preRequestScript, isDiscrete?: boolean) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab && currentTab.preRequestScript !== preRequestScript) {
          const isTyping = isDiscrete ? false : Math.abs(preRequestScript.length - (currentTab.preRequestScript || '').length) <= 1;
          pushTabSnapshot(currentTab.id, currentTab, isTyping);
        }
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            return { ...tab, preRequestScript, updatedAt: Date.now() };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    setPostResponseScript: (postResponseScript, isDiscrete?: boolean) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab && currentTab.postResponseScript !== postResponseScript) {
          const isTyping = isDiscrete ? false : Math.abs(postResponseScript.length - (currentTab.postResponseScript || '').length) <= 1;
          pushTabSnapshot(currentTab.id, currentTab, isTyping);
        }
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            return { ...tab, postResponseScript, updatedAt: Date.now() };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    setRequestDescription: (description, isDiscrete?: boolean) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab && (currentTab.description || '') !== description) {
          const isTyping = isDiscrete ? false : Math.abs(description.length - (currentTab.description || '').length) <= 1;
          pushTabSnapshot(currentTab.id, currentTab, isTyping);
        }
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            return { ...tab, description, updatedAt: Date.now() };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    updateRequestSettings: (updates) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (!currentTab) return state;
        pushTabSnapshot(currentTab.id, currentTab, false);
        const merged: RequestSettings = {
          ...(currentTab.settings || {}),
          ...updates,
        };
        const normalized: RequestSettings = {};
        if (typeof merged.followRedirects === 'boolean') {
          normalized.followRedirects = merged.followRedirects;
        }
        if (typeof merged.timeoutMs === 'number' && Number.isFinite(merged.timeoutMs)) {
          const maxTimeoutMs =
            typeof MAX_REQUEST_TIMEOUT_MS === 'number' && Number.isFinite(MAX_REQUEST_TIMEOUT_MS)
              ? MAX_REQUEST_TIMEOUT_MS
              : 600_000;
          const truncated = Math.trunc(merged.timeoutMs);
          normalized.timeoutMs = truncated <= 0 ? 0 : Math.min(maxTimeoutMs, truncated);
        }
        const nextSettings = Object.keys(normalized).length > 0 ? normalized : undefined;
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            return { ...tab, settings: nextSettings, updatedAt: Date.now() };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    // Form Data actions
    updateFormDataItem: (id, updates) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab) {
          const isTyping = updates.type === undefined && updates.file === undefined;
          pushTabSnapshot(currentTab.id, currentTab, isTyping);
        }
        const currentList = currentTab?.bodyFormData || [];
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            return {
              ...tab,
              bodyFormData: currentList.map((item) => (item.id === id ? { ...item, ...updates } : item)),
              updatedAt: Date.now(),
            };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    addFormDataItem: () => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab) {
          pushTabSnapshot(currentTab.id, currentTab, false);
        }
        const currentList = currentTab?.bodyFormData || [];
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            return {
              ...tab,
              bodyFormData: [
                ...currentList,
                { id: generateId(), key: '', type: 'text', value: '', enabled: true },
              ],
              updatedAt: Date.now(),
            };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    removeFormDataItem: (id) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab) {
          pushTabSnapshot(currentTab.id, currentTab, false);
        }
        const currentList = currentTab?.bodyFormData || [];
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            return {
              ...tab,
              bodyFormData: currentList.filter((item) => item.id !== id),
              updatedAt: Date.now(),
            };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    setBodyBinaryFile: (bodyBinaryFile) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab) {
          pushTabSnapshot(currentTab.id, currentTab, false);
        }
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            return { ...tab, bodyBinaryFile, updatedAt: Date.now() };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    // URL-Encoded Form actions
    updateUrlEncodedItem: (id, updates) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab) {
          pushTabSnapshot(currentTab.id, currentTab, true);
        }
        const currentList = currentTab?.bodyUrlEncoded || [];
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            return {
              ...tab,
              bodyUrlEncoded: currentList.map((item) => (item.id === id ? { ...item, ...updates } : item)),
              updatedAt: Date.now(),
            };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    addUrlEncodedItem: () => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab) {
          pushTabSnapshot(currentTab.id, currentTab, false);
        }
        const currentList = currentTab?.bodyUrlEncoded || [];
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            return {
              ...tab,
              bodyUrlEncoded: [
                ...currentList,
                { id: generateId(), key: '', value: '', enabled: true },
              ],
              updatedAt: Date.now(),
            };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    removeUrlEncodedItem: (id) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab) {
          pushTabSnapshot(currentTab.id, currentTab, false);
        }
        const currentList = currentTab?.bodyUrlEncoded || [];
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            return {
              ...tab,
              bodyUrlEncoded: currentList.filter((item) => item.id !== id),
              updatedAt: Date.now(),
            };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    setUrlEncodedItems: (items) => {
      set((state) => {
        const currentTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (currentTab) {
          pushTabSnapshot(currentTab.id, currentTab, false);
        }
        return {
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            return {
              ...tab,
              bodyUrlEncoded: items,
              updatedAt: Date.now(),
            };
          }),
          canUndoActiveRequest: (tabUndoHistory[state.activeTabId]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[state.activeTabId]?.future?.length ?? 0) > 0,
        };
      });
    },

    undoActiveRequest: () => {
      set((state) => {
        const activeTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (!activeTab) return state;

        const history = tabUndoHistory[activeTab.id];
        if (!history || history.past.length === 0) return state;

        if (undoTypingTimers[activeTab.id]) {
          clearTimeout(undoTypingTimers[activeTab.id]);
          delete undoTypingTimers[activeTab.id];
        }

        const previousState = history.past.pop()!;
        history.future.push(cloneRequestPreservingAttachments(activeTab));
        if (history.future.length > MAX_UNDO_HISTORY) {
          history.future.shift();
        }

        const restoredTab: RequestTab = {
          ...cloneRequestPreservingAttachments(previousState),
          id: activeTab.id,
          deletedFromCollection: activeTab.deletedFromCollection,
        };

        return {
          tabs: state.tabs.map((t) => (t.id === activeTab.id ? restoredTab : t)),
          canUndoActiveRequest: history.past.length > 0,
          canRedoActiveRequest: history.future.length > 0,
        };
      });
    },

    redoActiveRequest: () => {
      set((state) => {
        const activeTab = state.tabs.find((t) => t.id === state.activeTabId);
        if (!activeTab) return state;

        const history = tabUndoHistory[activeTab.id];
        if (!history || history.future.length === 0) return state;

        if (undoTypingTimers[activeTab.id]) {
          clearTimeout(undoTypingTimers[activeTab.id]);
          delete undoTypingTimers[activeTab.id];
        }

        const nextState = history.future.pop()!;
        history.past.push(cloneRequestPreservingAttachments(activeTab));
        if (history.past.length > MAX_UNDO_HISTORY) {
          history.past.shift();
        }

        const restoredTab: RequestTab = {
          ...cloneRequestPreservingAttachments(nextState),
          id: activeTab.id,
          deletedFromCollection: activeTab.deletedFromCollection,
        };

        return {
          tabs: state.tabs.map((t) => (t.id === activeTab.id ? restoredTab : t)),
          canUndoActiveRequest: history.past.length > 0,
          canRedoActiveRequest: history.future.length > 0,
        };
      });
    },

    sendRequest: async () => {
      const state = get();
      const activeReq = state.tabs.find((t) => t.id === state.activeTabId);
      if (!activeReq || !activeReq.url.trim() || state.isLoading) return;
      const owningCollection = findCollectionContainingItem(state.collections, activeReq.id);
      const resolvedAuth = resolveEffectiveRequestAuth(activeReq, state.collections, owningCollection?.id);
      const resolvedActiveReq = withEffectiveAuth(activeReq, resolvedAuth.effectiveAuth);
      const capturedRequest = cloneRequestPreservingAttachments(resolvedActiveReq);

      const operation = beginAsyncOperation();
      refs.activeRequestOperation = operation;
      refs.activeRequestTabId = activeReq.id;
      set((s) => {
        const prevTabResponse = s.tabResponses?.[activeReq.id];
        const prevActive = s.activeTabId === activeReq.id ? s.activeResponse : undefined;
        const remainingTabResponses = Object.entries(s.tabResponses || {})
          .filter(([tabId]) => tabId !== activeReq.id)
          .map(([, res]) => res);
        revokeUnreferencedResponses(
          [prevTabResponse, prevActive],
          remainingTabResponses,
          [
            s.history,
            ...Object.values(s.scopeCache || {}).map((e) => e.history),
            ...Object.values(s.offlineScopeCache || {}).map((e) => e.history),
          ]
        );

        const nextTabResponses = { ...(s.tabResponses || {}) };
        delete nextTabResponses[activeReq.id];
        return {
          isLoading: true,
          activeResponse: null,
          tabResponses: nextTabResponses,
        };
      });

      let pendingResponseCleanup: { blobUrl?: string; rawBodyId?: string } | null = null;
      try {
        // 1. Collect active environment and owning collection variables
        const activeEnv = state.environments.find((e) => e.id === state.activeEnvironmentId);
        const envVarsMap = buildVariableMap(activeEnv?.variables);
        const colVarsMap = buildVariableMap(owningCollection?.variables);

        // Construct script request snapshot (including resolved effective auth)
        const scriptRequest: ScriptRequest = {
          url: activeReq.url,
          method: activeReq.method,
          headers: activeReq.headers,
          params: activeReq.params,
          auth: authConfigToScriptAuth(resolvedAuth.effectiveAuth),
          body: {
            mode: activeReq.bodyType,
            raw: activeReq.bodyContent,
            urlencoded: activeReq.bodyUrlEncoded,
            formdata: activeReq.bodyFormData?.map((f) => ({ key: f.key, value: f.value, enabled: f.enabled })),
          },
        };

        const scriptSubRequests: ScriptSubRequestTrace[] = [];
        const preRequestUrl = interpolateVariables(activeReq.url || '', { ...colVarsMap, ...envVarsMap });
        const preJarCookies =
          activeReq.preRequestScript && activeReq.preRequestScript.trim() && get().getCookiesForRequestUrl
            ? await get().getCookiesForRequestUrl(preRequestUrl).catch(() => [])
            : [];

        // 2. Execute Pre-request Script (if present)
        const scriptResult = await executePreRequestScript(
          activeReq.preRequestScript || '',
          envVarsMap,
          {},
          {
            signal: operation.controller.signal,
            scriptExecutor: boundAdapter?.scriptExecutor,
            request: scriptRequest,
            info: {
              eventName: 'prerequest',
              requestName: activeReq.name,
              requestId: activeReq.id,
              iteration: 0,
              iterationCount: 1,
            },
            collectionVariables: colVarsMap,
            ...(preJarCookies.length > 0 ? { jarCookies: preJarCookies } : {}),
            sendRequest: createHostSendRequestHandler({
              stage: 'pre-request',
              testTransport: boundAdapter?.transport,
              traces: scriptSubRequests,
            }),
          }
        );

        if (!isAsyncOperationCurrent(operation)) return;

        const combinedScriptLogs: ScriptConsoleEntry[] = (scriptResult.logs || []).map((entry) => ({
          ...entry,
          stage: 'pre-request',
        }));

        if (scriptResult.success && scriptResult.cookieMutations?.length && get().applyCookieMutations) {
          await get().applyCookieMutations(scriptResult.cookieMutations).catch(() => {});
          if (!isAsyncOperationCurrent(operation)) return;
        }

        if (!scriptResult.success) {
          const scriptError = scriptResult.error || 'The pre-request script failed before the request could be sent.';
          const scriptFailureResponse: ApiResponse = {
            status: 0,
            statusText: 'Pre-request Script Failed',
            timeMs: 0,
            sizeBytes: 0,
            headers: {},
            data: 'Request was not sent because its pre-request script failed.',
            isError: true,
            errorDetail: scriptError,
            scriptError,
            scriptErrorStage: 'pre-request',
            scriptLogs: combinedScriptLogs.length > 0 ? [...combinedScriptLogs] : undefined,
            scriptSubRequests: scriptSubRequests.length > 0 ? [...scriptSubRequests] : undefined,
            requestUrl: activeReq.url,
            timestamp: Date.now(),
          };

          set((s) => {
            const isCurrentTab = s.activeTabId === activeReq.id;
            const tabStillExists = s.tabs.some((t) => t.id === activeReq.id);
            return {
              ...(isCurrentTab ? { activeResponse: scriptFailureResponse } : {}),
              tabResponses: tabStillExists
                ? { ...(s.tabResponses || {}), [activeReq.id]: scriptFailureResponse }
                : (s.tabResponses || {}),
              isLoading: false,
            };
          });
          return;
        }

        // Update environment with any modifications made by pm.environment (updates currentValue ONLY without upstream sync)
        if (activeEnv) {
          const preEnvDiff = diffVariableMapChanges(envVarsMap, scriptResult.environment);
          if (Object.keys(preEnvDiff.updates).length > 0 || preEnvDiff.unsetKeys.length > 0) {
            set((s) => ({
              environments: s.environments.map((e) => {
                if (e.id !== activeEnv.id) return e;
                const { variables: updatedVariables } = applyVariableUpdatesToCurrentValues(
                  e.variables,
                  preEnvDiff.updates,
                  preEnvDiff.unsetKeys,
                  generateId,
                );
                return {
                  ...e,
                  variables: updatedVariables,
                  updatedAt: Date.now(),
                };
              }),
            }));
          }
        }

        // Update owning collection with any modifications made by pm.collectionVariables (updates currentValue ONLY)
        const postPreColVarsMap = scriptResult.collectionVariables ?? colVarsMap;
        if (owningCollection) {
          const preColDiff = diffVariableMapChanges(colVarsMap, postPreColVarsMap);
          if (Object.keys(preColDiff.updates).length > 0 || preColDiff.unsetKeys.length > 0) {
            get().applyCollectionVariableMutations(owningCollection.id, preColDiff.updates, preColDiff.unsetKeys);
          }
        }

        // Resolve variables following precedence: Collection < Environment < Local
        const finalVariables = resolveEffectiveVariables({
          collectionVariables: postPreColVarsMap,
          environmentVariables: scriptResult.environment,
          localVariables: scriptResult.variables,
        });

        if (scriptResult.skipRequest) {
          const skippedResponse: ApiResponse = {
            status: 0,
            statusText: 'Skipped',
            timeMs: 0,
            sizeBytes: 0,
            headers: {},
            data: '',
            isError: false,
            skippedByScript: true,
            testResults: scriptResult.testResults,
            scriptLogs: combinedScriptLogs.length > 0 ? [...combinedScriptLogs] : undefined,
            scriptSubRequests: scriptSubRequests.length > 0 ? [...scriptSubRequests] : undefined,
            requestUrl: activeReq.url,
            timestamp: Date.now(),
          };

          set((s) => {
            const isCurrentTab = s.activeTabId === activeReq.id;
            const tabStillExists = s.tabs.some((t) => t.id === activeReq.id);
            return {
              ...(isCurrentTab ? { activeResponse: skippedResponse } : {}),
              tabResponses: tabStillExists
                ? { ...(s.tabResponses || {}), [activeReq.id]: skippedResponse }
                : (s.tabResponses || {}),
              isLoading: false,
            };
          });
          return;
        }

        // If the script mutated the request (method, query params, headers, url, body, auth):
        let reqToSend = resolvedActiveReq;
        let effectiveDispatchAuth: AuthConfig = resolvedAuth.effectiveAuth;
        let scriptAuthOverridden = false;
        if (scriptResult.mutatedRequest) {
          const {
            url: mutatedUrl,
            queryParams: mutatedQueryParams,
            headers: mutatedHeaders,
            auth: mutatedAuth,
          } = scriptResult.mutatedRequest;
          let effectiveUrl = resolvedActiveReq.url;
          let effectiveParams = resolvedActiveReq.params;
          let effectiveHeaders = resolvedActiveReq.headers;

          if (mutatedQueryParams && mutatedQueryParams.length > 0) {
            effectiveParams = mutatedQueryParams.map((qp) => {
              const existing = (resolvedActiveReq.params || []).find((p) => p.key === qp.key);
              return {
                id: existing?.id || generateId(),
                key: qp.key,
                value: qp.value,
                enabled: true,
                description: existing?.description,
              };
            });
            if (mutatedUrl) {
              effectiveUrl = mutatedUrl;
            }
          } else if (mutatedUrl) {
            effectiveUrl = mutatedUrl;
          }

          if (mutatedHeaders && mutatedHeaders.length > 0) {
            effectiveHeaders = mutatedHeaders.map((mh) => {
              const existing = (resolvedActiveReq.headers || []).find((h) => h.key.toLowerCase() === mh.key.toLowerCase());
              return {
                id: existing?.id || generateId(),
                key: mh.key,
                value: mh.value,
                enabled: true,
                description: existing?.description,
              };
            });
          }

          if (mutatedAuth) {
            effectiveDispatchAuth = scriptAuthToAuthConfig(mutatedAuth, resolvedAuth.effectiveAuth);
            scriptAuthOverridden = true;
          }

          const mutatedBodyAndMethod = applyScriptMutatedBodyAndMethod(resolvedActiveReq, scriptResult.mutatedRequest);

          reqToSend = {
            ...resolvedActiveReq,
            ...mutatedBodyAndMethod,
            url: effectiveUrl,
            params: effectiveParams,
            headers: effectiveHeaders,
            auth: effectiveDispatchAuth,
          };
        }

        // 3. Pre-flight OAuth 2.0 refresh, materialize concrete transport auth, and dispatch API request (with 1x 401 retry)
        const oauth2ScopeKey = get().getActiveOAuth2ScopeKey();
        let workingOAuth2Tokens = { ...(get().oauth2Tokens || {}) };
        let canRetryOAuth401 = false;

        const recordRefreshedToken = (refreshed: import('../../types/api').StoredOAuth2Token) => {
          workingOAuth2Tokens = { ...workingOAuth2Tokens, [refreshed.id]: refreshed };
          if (!isAsyncOperationCurrent(operation) || refs.isStoreDisposed) return;
          if (get().getActiveOAuth2ScopeKey() === oauth2ScopeKey) {
            set((s) => ({
              oauth2Tokens: {
                ...(s.oauth2Tokens || {}),
                [refreshed.id]: refreshed,
              },
              oauth2TokensScopeKey: oauth2ScopeKey,
            }));
          }
        };

        if (effectiveDispatchAuth.type === 'oauth2') {
          const preflightOAuth = await ensureFreshOAuth2Auth({
            auth: effectiveDispatchAuth,
            scopeKey: oauth2ScopeKey,
            interpolate: (tmpl) => interpolateVariables(tmpl, finalVariables),
            localTokensById: workingOAuth2Tokens,
            adapter: boundAdapter,
            signal: operation.controller.signal,
            onTokenRefreshed: recordRefreshedToken,
          });
          if (!isAsyncOperationCurrent(operation)) return;
          effectiveDispatchAuth = preflightOAuth.auth;
          canRetryOAuth401 = preflightOAuth.canRetryOn401;
        }

        const buildConcreteDispatchReq = (authCfg: AuthConfig) => {
          if (authCfg.type !== 'oauth2') return reqToSend;
          const materialized = materializeAuthForTransport(
            authCfg,
            workingOAuth2Tokens,
            (tmpl) => interpolateVariables(tmpl, finalVariables),
          );
          return withEffectiveAuth(reqToSend, materialized);
        };

        const cookieCfg = get().cookieSettings || { sendCookies: true, saveCookies: true };
        const resolveDispatchJarCookies = async (targetReq: ApiRequest) => {
          if (cookieCfg.sendCookies === false || !get().getCookiesForRequestUrl) return [];
          const resolvedUrl = interpolateVariables(targetReq.url || '', finalVariables);
          return await get().getCookiesForRequestUrl(resolvedUrl).catch(() => []);
        };

        let finalDispatchReq = buildConcreteDispatchReq(effectiveDispatchAuth);
        let dispatchJarCookies = await resolveDispatchJarCookies(finalDispatchReq);
        if (!isAsyncOperationCurrent(operation)) return;

        const globalDefaults = get().requestDefaults;
        const supportsManualRedirects = Boolean(boundAdapter?.capabilities?.supportsManualRedirectResponse);
        const supportsIgnoreSsl = Boolean(boundAdapter?.capabilities?.supportsIgnoreSslErrors);
        const singleRequestOptions = {
          sendCookies: cookieCfg.sendCookies !== false,
          saveCookies: cookieCfg.saveCookies !== false,
          jarCookies: dispatchJarCookies,
          timeoutMs: finalDispatchReq.settings?.timeoutMs ?? globalDefaults?.timeoutMs,
          followRedirects: supportsManualRedirects
            ? (finalDispatchReq.settings?.followRedirects ?? globalDefaults?.followRedirects ?? true)
            : true,
          ignoreSslErrors:
            supportsIgnoreSsl &&
            (getLocalIgnoreSslErrors(activeReq.id) || Boolean(globalDefaults?.ignoreSslErrors)),
        };

        let response = await executeApiRequest(
          finalDispatchReq,
          finalVariables,
          operation.controller.signal,
          boundAdapter,
          singleRequestOptions
        );
        pendingResponseCleanup = { blobUrl: response.blobUrl, rawBodyId: response.rawBodyId };
        if (!isAsyncOperationCurrent(operation)) {
          revokeBlobUrl(response.blobUrl);
          safeReleaseRawBody(response.rawBodyId);
          pendingResponseCleanup = null;
          return;
        }

        if (
          response.status === 401 &&
          !response.failureKind &&
          effectiveDispatchAuth.type === 'oauth2' &&
          canRetryOAuth401
        ) {
          const retryOAuth = await ensureFreshOAuth2Auth({
            auth: effectiveDispatchAuth,
            scopeKey: oauth2ScopeKey,
            interpolate: (tmpl) => interpolateVariables(tmpl, finalVariables),
            localTokensById: workingOAuth2Tokens,
            adapter: boundAdapter,
            forceRefresh: true,
            signal: operation.controller.signal,
            onTokenRefreshed: recordRefreshedToken,
          });
          if (!isAsyncOperationCurrent(operation)) {
            revokeBlobUrl(response.blobUrl);
            safeReleaseRawBody(response.rawBodyId);
            pendingResponseCleanup = null;
            return;
          }
          if (retryOAuth.refreshedToken && !retryOAuth.refreshError) {
            revokeBlobUrl(response.blobUrl);
            safeReleaseRawBody(response.rawBodyId);
            pendingResponseCleanup = null;
            finalDispatchReq = buildConcreteDispatchReq(retryOAuth.auth);
            dispatchJarCookies = await resolveDispatchJarCookies(finalDispatchReq);
            if (!isAsyncOperationCurrent(operation)) return;
            response = await executeApiRequest(
              finalDispatchReq,
              finalVariables,
              operation.controller.signal,
              boundAdapter,
              {
                ...singleRequestOptions,
                jarCookies: dispatchJarCookies,
              }
            );
            pendingResponseCleanup = { blobUrl: response.blobUrl, rawBodyId: response.rawBodyId };
            if (!isAsyncOperationCurrent(operation)) {
              revokeBlobUrl(response.blobUrl);
              safeReleaseRawBody(response.rawBodyId);
              pendingResponseCleanup = null;
              return;
            }
          }
        }

        const effectiveResponseUrl = response.requestUrl || interpolateVariables(finalDispatchReq.url || '', finalVariables);
        if (!response.failureKind && cookieCfg.saveCookies !== false && get().captureResponseSetCookies) {
          await get()
            .captureResponseSetCookies(effectiveResponseUrl, response.setCookieHeaders || response.headers)
            .catch(() => {});
          if (!isAsyncOperationCurrent(operation)) {
            revokeBlobUrl(response.blobUrl);
            safeReleaseRawBody(response.rawBodyId);
            pendingResponseCleanup = null;
            return;
          }
        }

        let effectiveCapturedRequest =
          effectiveDispatchAuth.type === 'oauth2'
            ? cloneRequestPreservingAttachments(finalDispatchReq)
            : capturedRequest;

        if (
          (effectiveDispatchAuth.type === 'awsv4' ||
            effectiveDispatchAuth.type === 'jwt' ||
            effectiveDispatchAuth.type === 'digest' ||
            effectiveDispatchAuth.type === 'oauth1' ||
            effectiveDispatchAuth.type === 'hawk' ||
            effectiveDispatchAuth.type === 'edgegrid' ||
            effectiveDispatchAuth.type === 'asap') &&
          response.signedAuthMeta
        ) {
          const snapBase = cloneRequestPreservingAttachments(capturedRequest);
          const meta = response.signedAuthMeta;
          const nextHeaders = [...(snapBase.headers || [])];
          const nextParams = [...(snapBase.params || [])];
          let nextUrlEncoded = snapBase.bodyUrlEncoded;
          if (meta.mode === 'header' && meta.headers) {
            for (const [k, v] of Object.entries(meta.headers)) {
              const lowerK = k.toLowerCase();
              const existingIdx = nextHeaders.findIndex((h) => String(h.key ?? '').trim().toLowerCase() === lowerK);
              const row = { id: generateId(), key: k, value: v, enabled: true };
              if (existingIdx >= 0) nextHeaders[existingIdx] = row;
              else nextHeaders.push(row);
            }
          } else if (meta.mode === 'query' && meta.queryParams) {
            for (const [k, v] of meta.queryParams) {
              const lowerK = k.toLowerCase();
              const existingIdx = nextParams.findIndex((p) => String(p.key ?? '').trim().toLowerCase() === lowerK);
              const row = { id: generateId(), key: k, value: v, enabled: true };
              if (existingIdx >= 0) nextParams[existingIdx] = row;
              else nextParams.push(row);
            }
          } else if (meta.mode === 'body' && meta.bodyParams) {
            const updatedBodyRows = [...(snapBase.bodyUrlEncoded || [])];
            for (const [k, v] of meta.bodyParams) {
              const lowerK = k.toLowerCase();
              const existingIdx = updatedBodyRows.findIndex((p) => String(p.key ?? '').trim().toLowerCase() === lowerK);
              const row = { id: generateId(), key: k, value: v, enabled: true };
              if (existingIdx >= 0) updatedBodyRows[existingIdx] = row;
              else updatedBodyRows.push(row);
            }
            nextUrlEncoded = updatedBodyRows;
          }
          effectiveCapturedRequest = {
            ...snapBase,
            auth: { type: 'none' },
            headers: nextHeaders,
            params: nextParams,
            ...(nextUrlEncoded !== snapBase.bodyUrlEncoded ? { bodyUrlEncoded: nextUrlEncoded } : {}),
          };
        }

        // 4. Execute Post-response script (tests, token extraction)
        let scriptError: string | undefined;
        let scriptErrorStage: ApiResponse['scriptErrorStage'];
        let postScriptTestResults: ApiResponse['testResults'];
        const updatedKeys: string[] = [];
        const updatedCollectionKeys: string[] = [];

        if (!response.failureKind && activeReq.postResponseScript && activeReq.postResponseScript.trim()) {
          const postJarCookies = get().getCookiesForRequestUrl
            ? await get().getCookiesForRequestUrl(effectiveResponseUrl).catch(() => [])
            : [];
          const postScriptResult = await executePostResponseScript(
            activeReq.postResponseScript,
            response,
            scriptResult.environment,
            scriptResult.variables,
            {
              signal: operation.controller.signal,
              scriptExecutor: boundAdapter?.scriptExecutor,
              request: scriptRequest,
              info: {
                eventName: 'test',
                requestName: activeReq.name,
                requestId: activeReq.id,
                iteration: 0,
                iterationCount: 1,
              },
              collectionVariables: postPreColVarsMap,
              ...(postJarCookies.length > 0 ? { jarCookies: postJarCookies } : {}),
              sendRequest: createHostSendRequestHandler({
                stage: 'post-response',
                testTransport: boundAdapter?.transport,
                traces: scriptSubRequests,
              }),
            }
          );

          if (!isAsyncOperationCurrent(operation)) {
            revokeBlobUrl(response.blobUrl);
            safeReleaseRawBody(response.rawBodyId);
            pendingResponseCleanup = null;
            return;
          }

          if (postScriptResult.logs?.length) {
            for (const entry of postScriptResult.logs) {
              combinedScriptLogs.push({ ...entry, stage: 'post-response' });
            }
          }

          if (postScriptResult.success && postScriptResult.cookieMutations?.length && get().applyCookieMutations) {
            await get().applyCookieMutations(postScriptResult.cookieMutations).catch(() => {});
            if (!isAsyncOperationCurrent(operation)) {
              revokeBlobUrl(response.blobUrl);
              safeReleaseRawBody(response.rawBodyId);
              pendingResponseCleanup = null;
              return;
            }
          }

          if (postScriptResult.testResults && postScriptResult.testResults.length > 0) {
            postScriptTestResults = postScriptResult.testResults;
          }

          if (postScriptResult.success) {
            if (activeEnv) {
              const postEnvDiff = diffVariableMapChanges(scriptResult.environment, postScriptResult.environment);
              if (Object.keys(postEnvDiff.updates).length > 0 || postEnvDiff.unsetKeys.length > 0) {
                set((s) => ({
                  environments: s.environments.map((e) => {
                    if (e.id !== activeEnv.id) return e;
                    const { variables: updatedVariables, changedKeys } = applyVariableUpdatesToCurrentValues(
                      e.variables,
                      postEnvDiff.updates,
                      postEnvDiff.unsetKeys,
                      generateId,
                    );
                    updatedKeys.push(...changedKeys);
                    return {
                      ...e,
                      variables: updatedVariables,
                      updatedAt: Date.now(),
                    };
                  }),
                }));
              }
            }
            if (owningCollection) {
              const postColVarsMap = postScriptResult.collectionVariables ?? postPreColVarsMap;
              const postColDiff = diffVariableMapChanges(postPreColVarsMap, postColVarsMap);
              if (Object.keys(postColDiff.updates).length > 0 || postColDiff.unsetKeys.length > 0) {
                const colChanged = get().applyCollectionVariableMutations(
                  owningCollection.id,
                  postColDiff.updates,
                  postColDiff.unsetKeys,
                );
                updatedCollectionKeys.push(...colChanged);
              }
            }
          } else if (postScriptResult.error) {
            scriptError = postScriptResult.error;
            scriptErrorStage = 'post-response';
          }
        }

        const finalResponse: ApiResponse = {
          ...response,
          scriptError,
          scriptErrorStage,
          testResults: postScriptTestResults,
          scriptLogs: combinedScriptLogs.length > 0 ? [...combinedScriptLogs] : undefined,
          scriptSubRequests: scriptSubRequests.length > 0 ? [...scriptSubRequests] : undefined,
          scriptAuthOverridden: scriptAuthOverridden || undefined,
          updatedEnvVars: updatedKeys.length > 0 ? updatedKeys : undefined,
          updatedCollectionVars: updatedCollectionKeys.length > 0 ? updatedCollectionKeys : undefined,
          capturedRequest: effectiveCapturedRequest,
        };

        const historyResponse: ApiResponse = {
          ...finalResponse,
          scriptLogs: undefined,
        };

        const historyEntry: HistoryItem = {
          id: generateId(),
          request: cloneRequestPreservingAttachments(
            effectiveDispatchAuth.type === 'awsv4' ||
              effectiveDispatchAuth.type === 'jwt' ||
              effectiveDispatchAuth.type === 'oauth1' ||
              effectiveDispatchAuth.type === 'hawk' ||
              effectiveDispatchAuth.type === 'edgegrid' ||
              effectiveDispatchAuth.type === 'asap'
              ? capturedRequest
              : effectiveCapturedRequest
          ),
          response: historyResponse,
          timestamp: Date.now(),
        };

        set((s) => {
          const isCurrentTab = s.activeTabId === activeReq.id;
          const tabStillExists = s.tabs.some((t) => t.id === activeReq.id);

          const evictedHistory = s.history.slice(49);
          const newHistory = [historyEntry, ...s.history].slice(0, 50);
          const updatedTabResponses = tabStillExists
            ? {
              ...(s.tabResponses || {}),
              [activeReq.id]: finalResponse,
            }
            : (s.tabResponses || {});

          pendingResponseCleanup = null;
          const nextActiveResponse = isCurrentTab ? finalResponse : s.activeResponse;
          const protectedResponses = [
            nextActiveResponse,
            ...Object.values(updatedTabResponses),
          ];
          revokeUnreferencedResponses(
            evictedHistory.map((entry) => entry.response),
            protectedResponses,
            [newHistory],
            [
              ...Object.values(s.scopeCache || {}).map((e) => e.history),
              ...Object.values(s.offlineScopeCache || {}).map((e) => e.history),
            ]
          );

          const pinnedRawIds = new Set<string>();
          for (const res of protectedResponses) {
            if (res?.rawBodyId) pinnedRawIds.add(res.rawBodyId);
          }
          if (finalResponse.rawBodyId) pinnedRawIds.add(finalResponse.rawBodyId);
          safeEvictRawBodiesToBudget(pinnedRawIds);

          if (s.workspaceMode === 'offline') {
            return {
              ...(isCurrentTab ? { activeResponse: finalResponse } : {}),
              tabResponses: updatedTabResponses,
              isLoading: false,
              history: newHistory,
            };
          }

          const activeScope = s.cloudConfig.activeScope;
          let updatedScopeCache = s.scopeCache;
          if (activeScope) {
            const scopeKey = getScopeCacheKey(activeScope);
            const entry = (s.scopeCache || {})[scopeKey] || {
              collections: s.collections,
              environments: s.environments,
            };
            updatedScopeCache = {
              ...(s.scopeCache || {}),
              [scopeKey]: {
                ...entry,
                history: newHistory,
              },
            };
          }

          return {
            ...(isCurrentTab ? { activeResponse: finalResponse } : {}),
            tabResponses: updatedTabResponses,
            isLoading: false,
            history: newHistory,
            scopeCache: updatedScopeCache,
          };
        });
      } catch (err: unknown) {
        if (pendingResponseCleanup) {
          revokeBlobUrl(pendingResponseCleanup.blobUrl);
          safeReleaseRawBody(pendingResponseCleanup.rawBodyId);
          pendingResponseCleanup = null;
        }
        if (!isAsyncOperationCurrent(operation)) return;
        const errorMsg = err instanceof Error ? err.message : String(err);
        const fallbackResponse: ApiResponse = {
          status: 0,
          statusText: 'Client Error',
          timeMs: 0,
          sizeBytes: 0,
          headers: {},
          data: `Failed to initiate request: ${errorMsg}`,
          isError: true,
          errorDetail: errorMsg,
          requestUrl: activeReq.url,
          timestamp: Date.now(),
        };

        set((s) => {
          const isCurrentTab = s.activeTabId === activeReq.id;
          const tabStillExists = s.tabs.some((t) => t.id === activeReq.id);
          const updatedTabResponses = tabStillExists
            ? { ...(s.tabResponses || {}), [activeReq.id]: fallbackResponse }
            : (s.tabResponses || {});
          return {
            ...(isCurrentTab ? { activeResponse: fallbackResponse } : {}),
            tabResponses: updatedTabResponses,
            isLoading: false,
          };
        });
      } finally {
        if (refs.activeRequestOperation === operation) {
          refs.activeRequestOperation = null;
          refs.activeRequestTabId = null;
        }
        completeAsyncOperation(operation);
      }
    },

    cancelActiveRequest: () => {
      const operation = refs.activeRequestOperation;
      if (!operation || operation.controller.signal.aborted) return;
      const targetTabId = refs.activeRequestTabId || get().activeTabId;
      operation.controller.abort();
      refs.activeRequestOperation = null;
      refs.activeRequestTabId = null;
      set((state) => {
        const isCurrentTab = state.activeTabId === targetTabId;
        const targetTabExists = state.tabs.some((tab) => tab.id === targetTabId);
        const prevTabResponse = state.tabResponses?.[targetTabId];
        const remainingTabResponses = Object.entries(state.tabResponses || {})
          .filter(([tabId]) => tabId !== targetTabId)
          .map(([, res]) => res);
        revokeUnreferencedResponses(
          [prevTabResponse, isCurrentTab ? state.activeResponse : undefined],
          remainingTabResponses,
          [
            state.history,
            ...Object.values(state.scopeCache || {}).map((e) => e.history),
            ...Object.values(state.offlineScopeCache || {}).map((e) => e.history),
          ]
        );

        const cancelledResponse: ApiResponse = {
          status: 0,
          statusText: 'Request Cancelled',
          timeMs: 0,
          sizeBytes: 0,
          headers: {},
          data: 'Request was cancelled before a complete response was received.',
          isError: true,
          failureKind: 'cancelled',
          requestUrl: state.tabs.find((tab) => tab.id === targetTabId)?.url,
          timestamp: Date.now(),
        };
        return {
          isLoading: false,
          ...(isCurrentTab ? { activeResponse: cancelledResponse } : {}),
          tabResponses: targetTabExists
            ? { ...(state.tabResponses || {}), [targetTabId]: cancelledResponse }
            : (state.tabResponses || {}),
        };
      });
    },

    openRequestInTab: (request, initialResponse) => {
      set((state) => {
        const resolvedInitialResponse = ensureResponseImageBlobUrl(initialResponse) ?? undefined;
        const targetId = request.id;
        const existingTab = targetId
          ? state.tabs.find((t) => t.id === targetId)
          : undefined;

        if (existingTab) {
          const cachedResponse = state.tabResponses?.[existingTab.id];
          const restoredResponse = ensureResponseImageBlobUrl(cachedResponse) || resolvedInitialResponse || null;
          const nextTabResponses = restoredResponse && restoredResponse !== cachedResponse
            ? { ...(state.tabResponses || {}), [existingTab.id]: restoredResponse }
            : state.tabResponses;
          return {
            activeTabId: existingTab.id,
            activeResponse: restoredResponse,
            selectedExample: null,
            selectedPerformanceTabId: null,
            selectedContainerTabId: null,
            tabResponses: nextTabResponses,
            tabRevealRevision: state.tabRevealRevision + 1,
            canUndoActiveRequest: (tabUndoHistory[existingTab.id]?.past?.length ?? 0) > 0,
            canRedoActiveRequest: (tabUndoHistory[existingTab.id]?.future?.length ?? 0) > 0,
          };
        }

        const newTab: ApiRequest = {
          ...cloneRequestPreservingAttachments(request),
          id: targetId || generateId(),
        };

        const nextTabResponses = resolvedInitialResponse
          ? { ...(state.tabResponses || {}), [newTab.id]: resolvedInitialResponse }
          : state.tabResponses;

        return {
          tabs: [...state.tabs, newTab],
          activeTabId: newTab.id,
          activeResponse: resolvedInitialResponse || null,
          selectedExample: null,
          selectedPerformanceTabId: null,
          selectedContainerTabId: null,
          tabOrder: [...syncVisualTabOrder(state.tabs, state.openExampleTabs, state.tabOrder, state.openPerformanceTabs, state.openContainerTabs), newTab.id],
          tabResponses: nextTabResponses,
          tabRevealRevision: state.tabRevealRevision + 1,
          canUndoActiveRequest: false,
          canRedoActiveRequest: false,
        };
      });
    },

    clearHistory: () => {
      set((s) => {
        const activeScopeKey = s.workspaceMode === 'cloud' && s.cloudConfig.activeScope
          ? getScopeCacheKey(s.cloudConfig.activeScope)
          : null;
        const otherCloudHistories = Object.entries(s.scopeCache || {})
          .filter(([key]) => key !== activeScopeKey)
          .map(([, entry]) => entry.history);
        const otherOfflineHistories = Object.entries(s.offlineScopeCache || {})
          .filter(([key]) => !(s.workspaceMode === 'offline' && key === s.activeOfflineWorkspaceId))
          .map(([, entry]) => entry.history);
        revokeUnreferencedResponses(
          s.history.map((entry) => entry.response),
          [s.activeResponse, ...Object.values(s.tabResponses || {})],
          [...otherCloudHistories, ...otherOfflineHistories]
        );
        if (s.workspaceMode === 'offline') {
          return { history: [] };
        }
        const activeScope = s.cloudConfig.activeScope;
        let updatedScopeCache = s.scopeCache;
        if (activeScope) {
          const scopeKey = getScopeCacheKey(activeScope);
          const entry = (s.scopeCache || {})[scopeKey];
          if (entry) {
            updatedScopeCache = {
              ...(s.scopeCache || {}),
              [scopeKey]: {
                ...entry,
                history: [],
              },
            };
          }
        }
        return {
          history: [],
          scopeCache: updatedScopeCache,
        };
      });
    },

    deleteHistoryItem: (id) => {
      set((state) => {
        const deleted = state.history.find((item) => item.id === id);
        const newHistory = state.history.filter((h) => h.id !== id);
        const activeScopeKey = state.workspaceMode === 'cloud' && state.cloudConfig.activeScope
          ? getScopeCacheKey(state.cloudConfig.activeScope)
          : null;
        const otherCloudHistories = Object.entries(state.scopeCache || {})
          .filter(([key]) => key !== activeScopeKey)
          .map(([, entry]) => entry.history);
        const otherOfflineHistories = Object.entries(state.offlineScopeCache || {})
          .filter(([key]) => !(state.workspaceMode === 'offline' && key === state.activeOfflineWorkspaceId))
          .map(([, entry]) => entry.history);
        revokeUnreferencedResponses(
          [deleted?.response],
          [state.activeResponse, ...Object.values(state.tabResponses || {})],
          [newHistory, ...otherCloudHistories, ...otherOfflineHistories]
        );
        if (state.workspaceMode === 'offline') {
          return {
            history: newHistory,
          };
        }
        const activeScope = state.cloudConfig.activeScope;
        let updatedScopeCache = state.scopeCache;
        if (activeScope) {
          const scopeKey = getScopeCacheKey(activeScope);
          const entry = (state.scopeCache || {})[scopeKey];
          if (entry) {
            updatedScopeCache = {
              ...(state.scopeCache || {}),
              [scopeKey]: {
                ...entry,
                history: newHistory,
              },
            };
          }
        }
        return {
          history: newHistory,
          scopeCache: updatedScopeCache,
        };
      });
    },
  };
}
