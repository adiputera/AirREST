/**
 * Folder and request item CRUD, description editing, and save actions.
 *
 * @author Yusuf F. Adiputera
 */

import type { ApiRequest, CollectionItem, RequestTab } from '../../../types/api';
import {
  findCollectionItemById,
  makeFolderTabId,
  syncVisualTabOrder,
} from '../../../lib/examples';
import { validateDescriptionSafety } from '../../../lib/markdownRenderer';
import { canModifyCollection } from '../../../lib/jwt';
import {
  collectAllItemIds,
  findSavedRequestInCollections,
} from '../../../lib/requestDiff';
import { isCloudSessionActive } from '../../../workspace/cloudSession';
import { type ApiStoreState } from '../../storeTypes';
import {
  buildCloudActorCreatePatch,
  buildCloudActorModifyPatch,
  cloneCollectionPreservingAttachments,
  cloneRequestPreservingAttachments,
  generateId,
  prunePendingExampleIntentsForTarget,
} from '../../storeHelpers';
import type { StoreSliceContext } from '../../sliceContext';

export type CollectionItemCrudSlice = Pick<
  ApiStoreState,
  | 'updateItemDescription'
  | 'createFolder'
  | 'createRequestInCollection'
  | 'deleteCollectionItem'
  | 'renameCollectionItem'
  | 'saveRequestToCollection'
  | 'saveActiveRequest'
>;

/**
 * Creates the `CollectionItemCrudSlice` store slice bound to the shared slice context.
 *
 * @param ctx Shared store context containing state accessors, clients, refs, and helpers.
 * @return Slice action handlers for this collection sub-domain.
 */
export function createCollectionItemCrudSlice(ctx: StoreSliceContext): CollectionItemCrudSlice {
  const { set, get, isOfflineOnly, cloudClient, refs, collections, helpers } = ctx;
  const {
    batchImportToScope,
    deleteScopeItem,
  } = cloudClient;
  const {
    movingCollections,
    duplicatingCollections,
    pendingReorderBaseSnapshots,
    collectionSaveSyncRevisions,
    tabUndoHistory,
    undoTypingTimers,
  } = collections;
  const {
    isAsyncOperationCurrent,
    enqueueCollectionSyncTask,
    queueSavedCollectionSync,
  } = helpers;

  return {
    updateItemDescription: (collectionId, itemId, rawDescription) => {
      const safety = validateDescriptionSafety(rawDescription);
      if (!safety.valid) {
        return { success: false, error: safety.error || 'Description contains unsafe HTML or script content.' };
      }

      const { workspaceMode, cloudConfig, collections: storeCols } = get();
      if (movingCollections.has(collectionId) || duplicatingCollections.has(collectionId)) {
        const error = 'Wait for the collection move or duplicate to finish before updating description.';
        set({ syncError: error });
        return { success: false, error };
      }
      const col = storeCols.find((c) => c.id === collectionId);
      if (!col) {
        return { success: false, error: 'Collection not found.' };
      }
      if (col._needsMoveReconciliation || col.isPartial) {
        const error = 'Sync the collection before updating descriptions.';
        set({ syncError: error });
        return { success: false, error };
      }
      if (!canModifyCollection(col.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
        return { success: false, error: `Collection "${col.name}" is read-only.` };
      }

      const targetItem = findCollectionItemById(col.items, itemId);
      if (!targetItem) {
        return { success: false, error: 'Item not found.' };
      }

      const shouldSync = !isOfflineOnly && workspaceMode === 'cloud' && isCloudSessionActive(cloudConfig) && Boolean(cloudConfig.activeScope);
      if (shouldSync) {
        pendingReorderBaseSnapshots.delete(collectionId);
      }

      const folderTabId = makeFolderTabId(collectionId, itemId);
      const now = Date.now();
      const actorPatch = shouldSync ? buildCloudActorModifyPatch(cloudConfig.user) : {};
      set((state) => {
        const updateItems = (items: CollectionItem[]): CollectionItem[] =>
          items.map((item) => {
            if (item.id === itemId) {
              const updated: CollectionItem = {
                ...item,
                description: safety.normalized,
                updatedAt: now,
                ...actorPatch,
              };
              if (item.type === 'request' && item.request) {
                updated.request = {
                  ...item.request,
                  description: safety.normalized,
                  updatedAt: now,
                  ...actorPatch,
                };
              }
              return updated;
            }
            if (item.type === 'folder' && item.items) {
              return { ...item, items: updateItems(item.items) };
            }
            return item;
          });

        const nextCollections = state.collections.map((c) => {
          if (c.id !== collectionId) return c;
          return {
            ...c,
            items: updateItems(c.items),
            updatedAt: now,
            ...actorPatch,
            ...(shouldSync ? { _syncStatus: 'pending' as const } : {}),
          };
        });

        const nextDrafts = { ...(state.containerDescriptionDrafts || {}) };
        delete nextDrafts[folderTabId];

        const nextTabs = state.tabs.map((tab) => {
          if (tab.id !== itemId) return tab;
          return { ...tab, description: safety.normalized, updatedAt: now, ...actorPatch };
        });

        return {
          collections: nextCollections,
          tabs: nextTabs,
          containerDescriptionDrafts: nextDrafts,
        };
      });

      const updatedCols = get().collections;
      if (shouldSync && cloudConfig.activeScope) {
        const updatedCol = updatedCols.find((c) => c.id === collectionId);
        if (updatedCol) {
          const revision = (collectionSaveSyncRevisions.get(collectionId) ?? 0) + 1;
          collectionSaveSyncRevisions.set(collectionId, revision);
          queueSavedCollectionSync(
            cloneCollectionPreservingAttachments(updatedCol),
            cloudConfig.activeScope,
            cloudConfig,
            revision,
            get,
            set,
            'Failed to sync item description to cloud',
          );
        }
      }
      return { success: true };
    },

    createFolder: (collectionId, parentFolderId, name) => {
      const { workspaceMode, cloudConfig, collections: storeCols } = get();
      if (movingCollections.has(collectionId) || duplicatingCollections.has(collectionId)) {
        set({ syncError: 'Wait for the collection move or duplicate to finish before creating a folder.' });
        return '';
      }
      const col = storeCols.find((c) => c.id === collectionId);
      if (col?._needsMoveReconciliation || col?.isPartial) {
        set({ syncError: 'Sync the collection before creating a folder.' });
        return '';
      }
      if (col) {
        if (!canModifyCollection(col.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
          console.warn(`User lacks permission to add folder to collection "${col.name}"`);
          return '';
        }
      }

      const newFolderId = generateId();
      const folderName = name?.trim() || 'New Folder';
      const now = Date.now();
      const shouldSync = !isOfflineOnly && workspaceMode === 'cloud' && isCloudSessionActive(cloudConfig) && Boolean(cloudConfig.activeScope);
      const createActorPatch = shouldSync ? buildCloudActorCreatePatch(cloudConfig.user) : {};
      const modifyActorPatch = shouldSync ? buildCloudActorModifyPatch(cloudConfig.user) : {};
      const newFolder: CollectionItem = {
        id: newFolderId,
        name: folderName,
        type: 'folder',
        auth: { type: 'inherit' },
        createdAt: now,
        updatedAt: now,
        ...createActorPatch,
        items: [],
      };

      if (shouldSync) {
        pendingReorderBaseSnapshots.delete(collectionId);
      }

      set((state) => {
        const updateItems = (items: CollectionItem[]): CollectionItem[] => {
          if (!parentFolderId) {
            return [...items, newFolder];
          }
          return items.map((item) => {
            if (item.type === 'folder') {
              if (item.id === parentFolderId) {
                return {
                  ...item,
                  items: [...(item.items || []), newFolder],
                };
              }
              return {
                ...item,
                items: updateItems(item.items || []),
              };
            }
            return item;
          });
        };

        const nextCollections = state.collections.map((c) => {
          if (c.id !== collectionId) return c;
          return {
            ...c,
            items: updateItems(c.items),
            updatedAt: now,
            ...modifyActorPatch,
            ...(shouldSync ? { _syncStatus: 'pending' as const } : {}),
          };
        });

        return {
          collections: nextCollections,
        };
      });

      const updatedCols = get().collections;
      if (shouldSync && cloudConfig.activeScope) {
        const updatedCol = updatedCols.find((c) => c.id === collectionId);
        if (updatedCol) {
          const revision = (collectionSaveSyncRevisions.get(collectionId) ?? 0) + 1;
          collectionSaveSyncRevisions.set(collectionId, revision);
          queueSavedCollectionSync(
            cloneCollectionPreservingAttachments(updatedCol),
            cloudConfig.activeScope,
            cloudConfig,
            revision,
            get,
            set,
            'Failed to sync created folder to cloud',
          );
        }
      }

      return newFolderId;
    },

    createRequestInCollection: (collectionId, folderId, name) => {
      const { workspaceMode, cloudConfig, collections: storeCols } = get();
      if (movingCollections.has(collectionId) || duplicatingCollections.has(collectionId)) {
        set({ syncError: 'Wait for the collection move or duplicate to finish before creating a request.' });
        return null;
      }
      const col = storeCols.find((c) => c.id === collectionId);
      if (col?._needsMoveReconciliation || col?.isPartial) {
        set({ syncError: 'Sync the collection before creating a request.' });
        return null;
      }
      if (col) {
        if (!canModifyCollection(col.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
          console.warn(`User lacks permission to add request to collection "${col.name}"`);
          return null;
        }
      }

      const reqId = generateId();
      const reqName = name?.trim() || 'New Request';
      const shouldSync = !isOfflineOnly && workspaceMode === 'cloud' && isCloudSessionActive(cloudConfig) && Boolean(cloudConfig.activeScope);
      const createActorPatch = shouldSync ? buildCloudActorCreatePatch(cloudConfig.user) : {};
      const modifyActorPatch = shouldSync ? buildCloudActorModifyPatch(cloudConfig.user) : {};
      const now = Date.now();
      const newReq: ApiRequest = {
        id: reqId,
        name: reqName,
        description: '',
        method: 'GET',
        url: '',
        params: [{ id: generateId(), key: '', value: '', enabled: true }],
        headers: [{ id: generateId(), key: '', value: '', enabled: true }],
        auth: { type: 'inherit' },
        bodyType: 'none',
        rawType: 'text',
        bodyContent: '',
        graphqlQuery: '',
        graphqlVariables: '',
        bodyFormData: [],
        bodyUrlEncoded: [{ id: generateId(), key: '', value: '', enabled: true }],
        preRequestScript: '',
        postResponseScript: '',
        createdAt: now,
        updatedAt: now,
        ...createActorPatch,
      };

      const newColItem: CollectionItem = {
        id: reqId,
        name: reqName,
        type: 'request',
        createdAt: now,
        updatedAt: now,
        ...createActorPatch,
        request: newReq,
      };

      if (shouldSync) {
        pendingReorderBaseSnapshots.delete(collectionId);
      }

      set((state) => {
        const updateItems = (items: CollectionItem[]): CollectionItem[] => {
          if (!folderId) {
            return [...items, newColItem];
          }
          return items.map((item) => {
            if (item.type === 'folder') {
              if (item.id === folderId) {
                return {
                  ...item,
                  items: [...(item.items || []), newColItem],
                };
              }
              return {
                ...item,
                items: updateItems(item.items || []),
              };
            }
            return item;
          });
        };

        const nextCollections = state.collections.map((c) => {
          if (c.id !== collectionId) return c;
          return {
            ...c,
            items: updateItems(c.items),
            updatedAt: now,
            ...modifyActorPatch,
            ...(shouldSync ? { _syncStatus: 'pending' as const } : {}),
          };
        });

        return {
          collections: nextCollections,
          tabs: [...state.tabs, newReq],
          activeTabId: reqId,
          activeResponse: null,
          selectedExample: null,
          selectedPerformanceTabId: null,
          selectedContainerTabId: null,
          tabOrder: [...syncVisualTabOrder(state.tabs, state.openExampleTabs, state.tabOrder, state.openPerformanceTabs, state.openContainerTabs), reqId],
          tabRevealRevision: state.tabRevealRevision + 1,
          canUndoActiveRequest: false,
          canRedoActiveRequest: false,
        };
      });

      const updatedCols = get().collections;
      if (shouldSync && cloudConfig.activeScope) {
        const updatedCol = updatedCols.find((c) => c.id === collectionId);
        if (updatedCol) {
          const revision = (collectionSaveSyncRevisions.get(collectionId) ?? 0) + 1;
          collectionSaveSyncRevisions.set(collectionId, revision);
          queueSavedCollectionSync(
            cloneCollectionPreservingAttachments(updatedCol),
            cloudConfig.activeScope,
            cloudConfig,
            revision,
            get,
            set,
            'Failed to sync created request to cloud',
          );
        }
      }

      return newReq;
    },

    deleteCollectionItem: (collectionId, itemId) => {
      const { workspaceMode, cloudConfig, collections: storeCols } = get();
      if (movingCollections.has(collectionId) || duplicatingCollections.has(collectionId)) {
        set({ syncError: 'Wait for the collection move or duplicate to finish before deleting items.' });
        return;
      }
      const col = storeCols.find((c) => c.id === collectionId);
      if (col?._needsMoveReconciliation || col?.isPartial) {
        set({ syncError: 'Sync the collection before deleting items.' });
        return;
      }
      if (col) {
        if (!canModifyCollection(col.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
          console.warn(`User lacks permission to delete item from collection "${col.name}"`);
          return;
        }
      }
      const shouldSync = !isOfflineOnly && workspaceMode === 'cloud' && isCloudSessionActive(cloudConfig) && Boolean(cloudConfig.activeScope);

      if (shouldSync) {
        pendingReorderBaseSnapshots.delete(collectionId);
      }

      set((state) => {
        const deletedIds = new Set<string>();
        const collectTargetIds = (items: CollectionItem[]) => {
          for (const item of items) {
            if (!item) continue;
            if (item.id === itemId) {
              deletedIds.add(item.id);
              if (item.type === 'folder' && item.items) {
                for (const childId of collectAllItemIds(item.items)) {
                  deletedIds.add(childId);
                }
              }
              return;
            }
            if (item.type === 'folder' && item.items) {
              collectTargetIds(item.items);
            }
          }
        };
        const targetCol = state.collections.find((c) => c.id === collectionId);
        if (targetCol) collectTargetIds(targetCol.items || []);
        if (deletedIds.size === 0) deletedIds.add(itemId);

        const filterItems = (items: CollectionItem[]): CollectionItem[] => {
          return items
            .filter((item) => item.id !== itemId)
            .map((item) => {
              if (item.type === 'folder' && item.items) {
                return {
                  ...item,
                  items: filterItems(item.items),
                };
              }
              return item;
            });
        };

        const nextCollections = state.collections.map((c) => {
          if (c.id !== collectionId) return c;
          return {
            ...c,
            items: filterItems(c.items),
            updatedAt: Date.now(),
            ...(shouldSync ? { _syncStatus: 'pending' as const } : {}),
          };
        });

        const prunedExamples = helpers.pruneExampleTabsState(
          state,
          (sel) => !(sel.collectionId === collectionId && deletedIds.has(sel.itemId)),
        );
        const prunedContainers = helpers.pruneContainerTabsState(
          { ...state, ...prunedExamples },
          (ct) => !(ct.collectionId === collectionId && ct.kind === 'folder' && ct.folderId && deletedIds.has(ct.folderId)),
        );
        return {
          collections: nextCollections,
          ...prunedExamples,
          ...prunedContainers,
          pendingExampleIntents: prunePendingExampleIntentsForTarget(
            state.pendingExampleIntents,
            collectionId,
            deletedIds,
          ),
        };
      });

      const updatedCols = get().collections;
      if (shouldSync && cloudConfig.activeScope) {
        const syncScope = cloudConfig.activeScope;
        const updatedCol = updatedCols.find((c) => c.id === collectionId);
        const snapshotCol = updatedCol ? cloneCollectionPreservingAttachments(updatedCol) : null;
        const revision = (collectionSaveSyncRevisions.get(collectionId) ?? 0) + 1;
        collectionSaveSyncRevisions.set(collectionId, revision);
        void enqueueCollectionSyncTask(collectionId, syncScope, async (operation, generation) => {
          try {
            const liveCloudConfig = get().cloudConfig;
            const activeApiUrl = liveCloudConfig.apiUrl || cloudConfig.apiUrl;
            const activeToken = liveCloudConfig.token || cloudConfig.token;
            const activeRefreshToken = liveCloudConfig.refreshToken ?? cloudConfig.refreshToken;
            await deleteScopeItem(
              activeApiUrl,
              activeToken,
              itemId,
              activeRefreshToken,
              operation.controller.signal
            ).catch((err) => {
              if (!isAsyncOperationCurrent(operation)) return;
              console.error('Failed to delete item from cloud:', err);
            });
            if (
              !isAsyncOperationCurrent(operation) ||
              generation !== refs.collectionSaveSyncGeneration ||
              refs.isStoreDisposed
            ) {
              return;
            }
            if (snapshotCol) {
              await batchImportToScope(
                activeApiUrl,
                activeToken,
                syncScope,
                [snapshotCol],
                activeRefreshToken,
                operation.controller.signal,
                { includeExamples: false },
              );
              if (
                !isAsyncOperationCurrent(operation) ||
                generation !== refs.collectionSaveSyncGeneration ||
                collectionSaveSyncRevisions.get(collectionId) !== revision ||
                get().cloudConfig.activeScope?.id !== syncScope.id ||
                get().cloudConfig.activeScope?.type !== syncScope.type
              ) {
                return;
              }
              set((state) => ({
                collections: state.collections.map((c) =>
                  c.id === collectionId ? { ...c, _syncStatus: 'synced' } : c
                ),
              }));
            }
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          } catch (err: any) {
            if (
              operation.controller.signal.aborted ||
              !isAsyncOperationCurrent(operation) ||
              generation !== refs.collectionSaveSyncGeneration ||
              collectionSaveSyncRevisions.get(collectionId) !== revision
            ) {
              return;
            }
            console.error('Failed to sync item deletion to cloud:', err);
            set((state) => ({
              collections: state.collections.map((c) =>
                c.id === collectionId ? { ...c, _syncStatus: 'pending' } : c
              ),
              syncStatus: 'error',
              syncError: err.message || 'Failed to sync item deletion to cloud',
            }));
          }
        });
      }
    },

    renameCollectionItem: (collectionId, itemId, name) => {
      const trimmed = name.trim();
      if (!trimmed) return;

      const { workspaceMode, cloudConfig, collections: storeCols } = get();
      if (movingCollections.has(collectionId) || duplicatingCollections.has(collectionId)) {
        set({ syncError: 'Wait for the collection move or duplicate to finish before renaming items.' });
        return;
      }
      const col = storeCols.find((c) => c.id === collectionId);
      if (col?._needsMoveReconciliation || col?.isPartial) {
        set({ syncError: 'Sync the collection before renaming items.' });
        return;
      }
      if (col) {
        if (!canModifyCollection(col.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
          console.warn(`User lacks permission to rename item in collection "${col.name}"`);
          return;
        }
      }
      const shouldSync = !isOfflineOnly && workspaceMode === 'cloud' && isCloudSessionActive(cloudConfig) && Boolean(cloudConfig.activeScope);

      if (shouldSync) {
        pendingReorderBaseSnapshots.delete(collectionId);
      }

      const now = Date.now();
      const actorPatch = shouldSync ? buildCloudActorModifyPatch(cloudConfig.user) : {};
      set((state) => {
        const updateItems = (items: CollectionItem[]): CollectionItem[] => {
          return items.map((item) => {
            if (item.id === itemId) {
              const updated: CollectionItem = {
                ...item,
                name: trimmed,
                updatedAt: now,
                ...actorPatch,
              };
              if (item.type === 'request' && item.request) {
                updated.request = {
                  ...item.request,
                  name: trimmed,
                  updatedAt: now,
                  ...actorPatch,
                };
              }
              return updated;
            }
            if (item.type === 'folder' && item.items) {
              return {
                ...item,
                items: updateItems(item.items),
              };
            }
            return item;
          });
        };

        const nextCollections = state.collections.map((c) => {
          if (c.id !== collectionId) return c;
          return {
            ...c,
            items: updateItems(c.items),
            updatedAt: now,
            ...actorPatch,
            ...(shouldSync ? { _syncStatus: 'pending' as const } : {}),
          };
        });

        // Synchronize any open tabs with this item
        const tabs = state.tabs.map((tab) => {
          if (tab.id === itemId) {
            return {
              ...tab,
              name: trimmed,
              updatedAt: now,
              ...actorPatch,
            };
          }
          return tab;
        });

        return {
          collections: nextCollections,
          tabs,
        };
      });

      const updatedCols = get().collections;
      if (shouldSync && cloudConfig.activeScope) {
        const updatedCol = updatedCols.find((c) => c.id === collectionId);
        if (updatedCol) {
          const revision = (collectionSaveSyncRevisions.get(collectionId) ?? 0) + 1;
          collectionSaveSyncRevisions.set(collectionId, revision);
          queueSavedCollectionSync(
            cloneCollectionPreservingAttachments(updatedCol),
            cloudConfig.activeScope,
            cloudConfig,
            revision,
            get,
            set,
            'Failed to sync renamed item to cloud',
          );
        }
      }
    },

    saveRequestToCollection: (collectionId, folderId, request, sourceTabId) => {
      const { workspaceMode, cloudConfig, collections: storeCols, tabs } = get();
      if (movingCollections.has(collectionId) || duplicatingCollections.has(collectionId)) {
        return { success: false, cloudStatus: 'not-applicable', error: 'Wait for the collection move or duplicate to finish before saving.' };
      }
      const collection = storeCols.find((candidate) => candidate.id === collectionId);
      if (!collection) {
        return { success: false, cloudStatus: 'not-applicable', error: 'The target collection no longer exists.' };
      }
      if (collection._needsMoveReconciliation) {
        return { success: false, cloudStatus: 'not-applicable', error: 'Sync the workspace to confirm the previous move before saving.' };
      }
      if (collection.isPartial) {
        return { success: false, cloudStatus: 'not-applicable', error: 'Wait for collection details to finish loading before saving.' };
      }
      if (!canModifyCollection(collection.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
        return { success: false, cloudStatus: 'not-applicable', error: `Collection "${collection.name}" is read-only.` };
      }

      const findFolder = (items: CollectionItem[]): CollectionItem | undefined => {
        for (const item of items) {
          if (item.type !== 'folder') continue;
          if (item.id === folderId) return item;
          const nested = findFolder(item.items || []);
          if (nested) return nested;
        }
        return undefined;
      };
      const targetItems = folderId ? findFolder(collection.items || [])?.items : collection.items || [];
      if (!targetItems) {
        return { success: false, cloudStatus: 'not-applicable', error: 'The target folder no longer exists.' };
      }
      if (sourceTabId && !tabs.some((tab) => tab.id === sourceTabId)) {
        return { success: false, sourceTabId, cloudStatus: 'not-applicable', error: 'The source tab is no longer open.' };
      }

      const existingItem = targetItems.find(
        (item) => item.type === 'request' && (item.id === request.id || item.request?.id === request.id),
      );
      const savedRequestId = existingItem?.id ?? (request.id.trim() || generateId());
      const targetTabAlreadyOpen = sourceTabId && savedRequestId !== sourceTabId && tabs.some((tab) => tab.id === savedRequestId);
      if (targetTabAlreadyOpen) {
        return {
          success: false,
          sourceTabId,
          cloudStatus: 'not-applicable',
          error: 'The request being replaced is already open in another tab. Close it before replacing.',
        };
      }

      const descSafety = validateDescriptionSafety(request.description);
      if (!descSafety.valid) {
        return {
          success: false,
          sourceTabId,
          cloudStatus: 'not-applicable',
          error: descSafety.error || 'Request description contains unsafe HTML or script content.',
        };
      }

      const shouldSync = !isOfflineOnly && workspaceMode === 'cloud' && isCloudSessionActive(cloudConfig) && cloudConfig.activeScope;
      if (shouldSync) {
        pendingReorderBaseSnapshots.delete(collectionId);
      }
      const now = Date.now();
      const createActorPatch = shouldSync ? buildCloudActorCreatePatch(cloudConfig.user) : {};
      const modifyActorPatch = shouldSync ? buildCloudActorModifyPatch(cloudConfig.user) : {};
      const cleanRequest: RequestTab = cloneRequestPreservingAttachments({
        ...request,
        id: savedRequestId,
        description: descSafety.normalized,
        updatedAt: now,
      });
      delete cleanRequest.deletedFromCollection;

      set((state) => {
        const insertOrUpdateInList = (items: CollectionItem[]): CollectionItem[] => {
          const existingIndex = items.findIndex(
            (item) => item.type === 'request' && (item.id === savedRequestId || item.request?.id === savedRequestId),
          );
          if (existingIndex >= 0) {
            const existingItem = items[existingIndex];
            const preservedCreatedAt = existingItem.createdAt ?? existingItem.request?.createdAt ?? cleanRequest.createdAt ?? now;
            const mergedRequest: ApiRequest = {
              ...cleanRequest,
              createdAt: preservedCreatedAt,
              updatedAt: now,
              createdBy: existingItem.createdBy ?? existingItem.request?.createdBy ?? modifyActorPatch.lastModifiedBy ?? null,
              createdByName: existingItem.createdByName ?? existingItem.request?.createdByName ?? null,
              createdByEmail: existingItem.createdByEmail ?? existingItem.request?.createdByEmail ?? null,
              createdByInactive: existingItem.createdByInactive ?? existingItem.request?.createdByInactive,
              ...modifyActorPatch,
            };
            const updated = [...items];
            updated[existingIndex] = {
              ...existingItem,
              name: mergedRequest.name,
              description: mergedRequest.description || '',
              createdAt: preservedCreatedAt,
              updatedAt: now,
              ...modifyActorPatch,
              request: mergedRequest,
            };
            return updated;
          }
          const createdRequest: ApiRequest = {
            ...cleanRequest,
            createdAt: now,
            updatedAt: now,
            ...createActorPatch,
          };
          return [...items, {
            id: savedRequestId,
            name: createdRequest.name || 'Untitled Request',
            description: createdRequest.description || '',
            type: 'request',
            createdAt: now,
            updatedAt: now,
            ...createActorPatch,
            request: createdRequest,
            examples: [],
            exampleSummaries: [],
            exampleCount: 0,
            examplesLoaded: true,
          }];
        };
        const updateFolderItems = (items: CollectionItem[]): CollectionItem[] => items.map((item) => {
          if (item.type !== 'folder') return item;
          if (item.id === folderId) return { ...item, items: insertOrUpdateInList(item.items || []) };
          return { ...item, items: updateFolderItems(item.items || []) };
        });

        const nextCollections = state.collections.map((candidate) => candidate.id === collectionId
          ? {
            ...candidate,
            items: folderId ? updateFolderItems(candidate.items || []) : insertOrUpdateInList(candidate.items || []),
            updatedAt: now,
            ...modifyActorPatch,
            ...(shouldSync ? { _syncStatus: 'pending' as const } : {}),
          }
          : candidate,
        );

        if (!sourceTabId) return { collections: nextCollections };

        if (sourceTabId !== savedRequestId) {
          const sourceHistory = tabUndoHistory[sourceTabId];
          if (sourceHistory) {
            tabUndoHistory[savedRequestId] = sourceHistory;
            delete tabUndoHistory[sourceTabId];
          }
          // The typing timer closure deletes the key it was created for, so moving it to the
          // new ID would leave a stale entry that merges the next edit into the pre-save group.
          const sourceTimer = undoTypingTimers[sourceTabId];
          if (sourceTimer) {
            clearTimeout(sourceTimer);
            delete undoTypingTimers[sourceTabId];
          }
        }

        const nextTabResponses = { ...(state.tabResponses || {}) };
        if (sourceTabId !== savedRequestId && nextTabResponses[sourceTabId]) {
          nextTabResponses[savedRequestId] = nextTabResponses[sourceTabId];
          delete nextTabResponses[sourceTabId];
        }
        const nextActiveTabId = state.activeTabId === sourceTabId ? savedRequestId : state.activeTabId;
        const nextTabOrder = sourceTabId !== savedRequestId
          ? (state.tabOrder || []).map((tabId) => (tabId === sourceTabId ? savedRequestId : tabId))
          : state.tabOrder;
        return {
          collections: nextCollections,
          tabs: state.tabs.map((tab) => tab.id === sourceTabId
            ? { ...tab, id: savedRequestId, name: cleanRequest.name, updatedAt: Date.now() }
            : tab,
          ),
          activeTabId: nextActiveTabId,
          tabOrder: nextTabOrder,
          tabResponses: nextTabResponses,
          activeResponse: nextActiveTabId === state.activeTabId
            ? state.activeResponse
            : nextTabResponses[nextActiveTabId] || null,
          canUndoActiveRequest: (tabUndoHistory[nextActiveTabId]?.past.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[nextActiveTabId]?.future.length ?? 0) > 0,
        };
      });

      const syncScope = shouldSync ? cloudConfig.activeScope : undefined;
      if (syncScope) {
        const updatedCollection = get().collections.find((candidate) => candidate.id === collectionId);
        if (updatedCollection) {
          const revision = (collectionSaveSyncRevisions.get(collectionId) ?? 0) + 1;
          collectionSaveSyncRevisions.set(collectionId, revision);
          queueSavedCollectionSync(
            cloneCollectionPreservingAttachments(updatedCollection),
            syncScope,
            cloudConfig,
            revision,
            get,
            set,
          );
        }
      }

      return {
        success: true,
        ...(sourceTabId ? { sourceTabId } : {}),
        savedRequestId,
        cloudStatus: shouldSync ? 'pending' : 'not-applicable',
      };
    },

    saveActiveRequest: () => {
      const { tabs, activeTabId, collections: storeCols, saveRequestToCollection, workspaceMode, cloudConfig } = get();
      const currentTab = tabs.find((t) => t.id === activeTabId);
      if (!currentTab) return { success: false, isDirectSaved: false };

      const saved = findSavedRequestInCollections(storeCols, currentTab.id);
      if (saved) {
        if (!canModifyCollection(saved.collection.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
          return { success: false, isDirectSaved: false };
        }
        const result = saveRequestToCollection(saved.collection.id, saved.folderId, currentTab, currentTab.id);
        return { success: result.success, isDirectSaved: result.success };
      }

      return { success: false, isDirectSaved: false };
    },
  };
}
