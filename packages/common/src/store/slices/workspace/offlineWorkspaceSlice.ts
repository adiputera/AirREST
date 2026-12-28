/**
 * Offline workspace creation, switching, renaming, deletion, and duplication actions.
 *
 * @author Yusuf F. Adiputera
 */

import type {
  ApiResponse,
  HistoryItem,
  OfflineWorkspace,
} from '../../../types/api';
import {
  clearChainedSessionHook,
  clearFunctionalSessionHook,
  clearPerformanceDataRowsHook,
  stopActivePerformanceRun,
  stopChainedRunHook,
  stopFunctionalRunHook,
  triggerOfflinePerfCleanup,
} from '../../../lib/examples';
import { getScopeCacheKey } from '../../../workspace/scopeCache';
import {
  defaultOfflineWorkspace,
  type ApiStoreState,
} from '../../storeTypes';
import {
  cloneCollectionPreservingAttachments,
  cloneRequestPreservingAttachments,
  createInitialTab,
  normalizePersistedRequestAttachments,
  serializeRequestAttachments,
} from '../../storeHelpers';
import type { StoreSliceContext } from '../../sliceContext';

export type OfflineWorkspaceSlice = Pick<
  ApiStoreState,
  | 'createOfflineWorkspace'
  | 'switchOfflineWorkspace'
  | 'renameOfflineWorkspace'
  | 'deleteOfflineWorkspace'
  | 'duplicateOfflineWorkspace'
>;

/**
 * Creates the `OfflineWorkspaceSlice` store slice bound to the shared slice context.
 *
 * @param ctx Shared store context containing state accessors, clients, refs, and helpers.
 * @return Slice action handlers for this workspace sub-domain.
 */
export function createOfflineWorkspaceSlice(ctx: StoreSliceContext): OfflineWorkspaceSlice {
  const {
    set,
    get,
    persistCloudCredentials: _persistCloudCredentials,
    allowsOfflineWorkspace,
    collections,
    helpers,
  } = ctx;

  
  const {
    tabUndoHistory,
    undoTypingTimers,
  } = collections;

  const {
    invalidateAsyncOperations,
    safeSetTimeout,
    stripBackgroundCacheBlobUrls,
    revokeUnreferencedResponses,
    revokeUnreferencedTabBlobs,
  } = helpers;

  return {
    createOfflineWorkspace: (name, description) => {
      if (!allowsOfflineWorkspace) return '';
      const trimmedName = name.trim() || 'New Workspace';
      const newId = `ws_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const newWs: OfflineWorkspace = {
        id: newId,
        name: trimmedName,
        description: description?.trim(),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      const {
        workspaceMode,
        activeOfflineWorkspaceId,
        offlineWorkspaces,
        offlineScopeCache,
        collections: storeCols,
        environments,
        activeEnvironmentId,
        tabs,
        activeTabId,
        history,
      } = get();

      const updatedOfflineCache = { ...(offlineScopeCache || {}) };
      if (workspaceMode === 'offline' && activeOfflineWorkspaceId) {
        updatedOfflineCache[activeOfflineWorkspaceId] = {
          collections: storeCols,
          environments,
          activeEnvironmentId,
          tabs,
          activeTabId,
          history,
        };
      }

      const initialTab = createInitialTab();
      updatedOfflineCache[newId] = {
        collections: [],
        environments: [],
        activeEnvironmentId: null,
        tabs: [initialTab],
        activeTabId: initialTab.id,
        history: [],
      };

      set({
        offlineWorkspaces: [...(offlineWorkspaces || [defaultOfflineWorkspace]), newWs],
        offlineScopeCache: updatedOfflineCache,
      });

      get().switchOfflineWorkspace(newId);
      return newId;
    },

    switchOfflineWorkspace: (workspaceId, skipSnapshot = false) => {
      if (!allowsOfflineWorkspace) return;
      const {
        activeOfflineWorkspaceId,
        offlineScopeCache,
        workspaceMode,
        cloudConfig,
        scopeCache,
        collections: storeCols,
        environments,
        activeEnvironmentId,
        tabs,
        activeTabId,
        history,
        lastSyncedAt,
      } = get();

      if (workspaceMode === 'offline' && activeOfflineWorkspaceId === workspaceId) {
        return;
      }

      invalidateAsyncOperations();
      void stopActivePerformanceRun?.();
      clearPerformanceDataRowsHook?.();
      clearFunctionalSessionHook?.();
      clearChainedSessionHook?.();
      void stopFunctionalRunHook?.();
      void stopChainedRunHook?.();
      for (const key of Object.keys(tabUndoHistory)) {
        delete tabUndoHistory[key];
      }
      for (const key of Object.keys(undoTypingTimers)) {
        clearTimeout(undoTypingTimers[key]);
        delete undoTypingTimers[key];
      }
      set({ isSwitchingWorkspace: true });

      const updatedOfflineCache = { ...(offlineScopeCache || {}) };
      const updatedScopeCache = { ...(scopeCache || {}) };

      if (!skipSnapshot) {
        if (workspaceMode === 'offline' && activeOfflineWorkspaceId) {
          updatedOfflineCache[activeOfflineWorkspaceId] = {
            collections: storeCols,
            environments,
            activeEnvironmentId,
            tabs,
            activeTabId,
            history,
          };
        } else if (cloudConfig.activeScope) {
          const cloudKey = getScopeCacheKey(cloudConfig.activeScope);
          updatedScopeCache[cloudKey] = {
            ...(updatedScopeCache[cloudKey] || {}),
            collections: storeCols,
            environments,
            activeEnvironmentId,
            lastSyncedAt,
            tabs,
            activeTabId,
            history,
          };
        }
      }

      const targetEntry = updatedOfflineCache[workspaceId] || {
        collections: [],
        environments: [],
        activeEnvironmentId: null,
        tabs: [createInitialTab()],
        activeTabId: '',
        history: [],
      };

      const restoredTabs =
        targetEntry.tabs && targetEntry.tabs.length > 0
          ? targetEntry.tabs
          : [createInitialTab()];
      const restoredActiveTabId =
        targetEntry.activeTabId && restoredTabs.some((t) => t.id === targetEntry.activeTabId)
          ? targetEntry.activeTabId
          : restoredTabs[0].id;

      const strippedOfflineCache = stripBackgroundCacheBlobUrls(updatedOfflineCache, workspaceId);
      const strippedScopeCache = stripBackgroundCacheBlobUrls(updatedScopeCache);

      revokeUnreferencedTabBlobs(
        get().tabResponses,
        get().activeResponse,
        [targetEntry.history],
        [
          ...Object.values(strippedOfflineCache).map((e) => e.history),
          ...Object.values(strippedScopeCache).map((e) => e.history),
        ],
        get().history
      );

      set({
        workspaceMode: 'offline',
        hasConfiguredMode: true,
        activeOfflineWorkspaceId: workspaceId,
        offlineScopeCache: strippedOfflineCache,
        scopeCache: strippedScopeCache,
        collections: targetEntry.collections || [],
        environments: targetEntry.environments || [],
        activeEnvironmentId: targetEntry.activeEnvironmentId || null,
        tabs: restoredTabs,
        activeTabId: restoredActiveTabId,
        openExampleTabs: [],
        openPerformanceTabs: [],
        openContainerTabs: [],
        selectedContainerTabId: null,
        containerDescriptionDrafts: {},
        containerAuthDrafts: {},
        containerActiveSectionById: {},
        tabOrder: restoredTabs.map((t) => t.id),
        activeResponse: null,
        tabResponses: {},
        selectedExample: null,
        selectedPerformanceTabId: null,
        performanceReports: {},
        functionalReports: {},
          chainedReports: {},
          savedChains: [],
          savedChainsScopeKey: null,
          oauth2Tokens: {},
          oauth2TokensScopeKey: null,
        isLoading: false,
        history: targetEntry.history || [],
        canUndoActiveRequest: false,
        canRedoActiveRequest: false,
        syncStatus: 'idle',
        syncError: null,
      });

      safeSetTimeout(() => {
        set({ isSwitchingWorkspace: false });
      }, 80);
      safeSetTimeout(() => {
        void get().refreshOAuth2Tokens().catch(() => {});
      }, 0);
    },

    renameOfflineWorkspace: (id, name) => {
      if (!allowsOfflineWorkspace) return;
      const trimmed = name.trim();
      if (!trimmed) return;
      set((state) => ({
        offlineWorkspaces: (state.offlineWorkspaces || [defaultOfflineWorkspace]).map((w) =>
          w.id === id ? { ...w, name: trimmed, updatedAt: Date.now() } : w
        ),
      }));
    },

    deleteOfflineWorkspace: (id) => {
      if (!allowsOfflineWorkspace) return { success: false, error: 'Offline workspaces are disabled for this product.' };
      const { offlineWorkspaces, activeOfflineWorkspaceId, offlineScopeCache } = get();
      const list = offlineWorkspaces || [defaultOfflineWorkspace];
      if (list.length <= 1) {
        return { success: false, error: 'Cannot delete the only offline workspace' };
      }

      const remainingWorkspaces = list.filter((w) => w.id !== id);
      const updatedOfflineCache = { ...(offlineScopeCache || {}) };
      const deletedCacheHistory = updatedOfflineCache[id]?.history || [];
      delete updatedOfflineCache[id];

      const { workspaceMode, history: liveHistory, scopeCache: currentScopeCache } = get();
      const deletingLiveOffline = activeOfflineWorkspaceId === id && workspaceMode === 'offline';
      const candidateResponses: Array<ApiResponse | null | undefined> = [
        ...deletedCacheHistory.map((entry) => entry.response),
        ...(deletingLiveOffline ? liveHistory.map((entry) => entry.response) : []),
        ...(activeOfflineWorkspaceId === id
          ? [get().activeResponse, ...Object.values(get().tabResponses || {})]
          : []),
      ];
      const protectedResponses: Array<ApiResponse | null | undefined> =
        activeOfflineWorkspaceId !== id
          ? [get().activeResponse, ...Object.values(get().tabResponses || {})]
          : [];
      const protectedHistories: Array<Array<HistoryItem> | undefined> = [
        ...(deletingLiveOffline ? [] : [liveHistory]),
        ...Object.values(updatedOfflineCache).map((e) => e.history),
        ...Object.values(currentScopeCache || {}).map((e) => e.history),
      ];
      revokeUnreferencedResponses(candidateResponses, protectedResponses, protectedHistories);

      if (activeOfflineWorkspaceId === id) {
        const nextWs = remainingWorkspaces[0];

        set({
          offlineWorkspaces: remainingWorkspaces,
          offlineScopeCache: updatedOfflineCache,
        });
        get().switchOfflineWorkspace(nextWs.id, true);
      } else {
        set({
          offlineWorkspaces: remainingWorkspaces,
          offlineScopeCache: updatedOfflineCache,
        });
      }

      void triggerOfflinePerfCleanup?.(id);
      return { success: true };
    },

    duplicateOfflineWorkspace: (id, newName) => {
      if (!allowsOfflineWorkspace) return '';
      const {
        offlineWorkspaces,
        activeOfflineWorkspaceId,
        offlineScopeCache,
        workspaceMode,
        collections: storeCols,
        environments,
        activeEnvironmentId,
        tabs,
        activeTabId,
        history,
      } = get();

      const list = offlineWorkspaces || [defaultOfflineWorkspace];
      const sourceWs = list.find((w) => w.id === id);
      if (!sourceWs) return '';

      const updatedOfflineCache = { ...(offlineScopeCache || {}) };
      if (workspaceMode === 'offline' && activeOfflineWorkspaceId === id) {
        updatedOfflineCache[id] = {
          collections: storeCols,
          environments,
          activeEnvironmentId,
          tabs,
          activeTabId,
          history,
        };
      }

      const sourceData = updatedOfflineCache[id] || {
        collections: [],
        environments: [],
        activeEnvironmentId: null,
        tabs: [createInitialTab()],
        activeTabId: '',
        history: [],
      };

      const newId = `ws_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const cloneName = newName?.trim() || `${sourceWs.name} (Copy)`;
      const clonedWs: OfflineWorkspace = {
        id: newId,
        name: cloneName,
        description: sourceWs.description,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      const clonedCollections = (sourceData.collections || []).map(cloneCollectionPreservingAttachments);
      const clonedEnvironments = JSON.parse(JSON.stringify(sourceData.environments || []));
      const clonedTabs = (sourceData.tabs && sourceData.tabs.length > 0 ? sourceData.tabs : [createInitialTab()])
        .map((tab) => normalizePersistedRequestAttachments(serializeRequestAttachments(tab)));

      updatedOfflineCache[newId] = {
        collections: clonedCollections,
        environments: clonedEnvironments,
        activeEnvironmentId: sourceData.activeEnvironmentId || null,
        tabs: clonedTabs,
        activeTabId: clonedTabs[0]?.id || '',
        history: (sourceData.history || []).map((entry) => ({
          ...entry,
          request: cloneRequestPreservingAttachments(entry.request),
          response: entry.response ? { ...entry.response } : undefined,
        })),
      };

      set({
        offlineWorkspaces: [...list, clonedWs],
        offlineScopeCache: updatedOfflineCache,
      });

      get().switchOfflineWorkspace(newId);
      return newId;
    },
  };
}
