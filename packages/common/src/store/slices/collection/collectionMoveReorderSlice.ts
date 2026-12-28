/**
 * Cross-collection and cross-scope move/reordering actions and commitItemMove helper.
 *
 * @author Yusuf F. Adiputera
 */

import type { Collection, CollectionItem } from '../../../types/api';
import { CloudApiError } from '../../../lib/cloudApi';
import {
  collectionHasSavedExamples,
  findCollectionItemById,
  makeExampleTabId,
  syncVisualTabOrder,
} from '../../../lib/examples';
import { canModifyCollection, hasScopePermission } from '../../../lib/jwt';
import {
  collectAllItemIds,
} from '../../../lib/requestDiff';
import { isDescendantOf, reorderItemInTree } from '../../../lib/treeHelper';
import { isCloudSessionActive } from '../../../workspace/cloudSession';
import { getScopeCacheKey } from '../../../workspace/scopeCache';
import { DEFAULT_OFFLINE_WORKSPACE_ID, type ApiStoreState } from '../../storeTypes';
import {
  createInitialTab,
} from '../../storeHelpers';
import type { StoreSliceContext } from '../../sliceContext';

export type CollectionMoveReorderSlice = Pick<
  ApiStoreState,
  | 'moveRequest'
  | 'moveFolder'
  | 'reorderItem'
  | 'moveCollection'
>;

/**
 * Creates the `CollectionMoveReorderSlice` store slice bound to the shared slice context.
 *
 * @param ctx Shared store context containing state accessors, clients, refs, and helpers.
 * @return Slice action handlers for this collection sub-domain.
 */
export function createCollectionMoveReorderSlice(ctx: StoreSliceContext): CollectionMoveReorderSlice {
  const { set, get, isOfflineOnly, allowsOfflineWorkspace, cloudClient, refs, collections, helpers } = ctx;
  const {
    batchImportToScope,
    moveScopeCollection,
    moveScopeItem,
    reorderCollectionItems,
  } = cloudClient;
  const {
    movingCollections,
    duplicatingCollections,
    pendingReorderBaseSnapshots,
    collectionSaveSyncRevisions,
    collectionSaveSyncQueues,
  } = collections;
  const {
    beginAsyncOperation,
    completeAsyncOperation,
    isAsyncOperationCurrent,
    enqueueCollectionSyncTask,
    flushStorePersistence,
  } = helpers;

  async function commitItemMove(
    itemId: string,
    sourceCollectionId: string,
    targetCollectionId: string,
    targetParentId: string | null,
    commit: () => void,
  ): Promise<{ success: boolean; error?: string }> {
    const { workspaceMode, cloudConfig } = get();
    if (workspaceMode !== 'cloud') {
      commit();
      return { success: true };
    }
    const scope = cloudConfig.activeScope;
    if (isOfflineOnly || !isCloudSessionActive(cloudConfig) || !scope) {
      return { success: false, error: 'Sign in before moving cloud items.' };
    }
    if (refs.activePullOperation && isAsyncOperationCurrent(refs.activePullOperation)) {
      return { success: false, error: 'Wait for workspace sync to finish before moving items.' };
    }
    const ids = [...new Set([sourceCollectionId, targetCollectionId])];
    if (get().collections.some((col) => ids.includes(col.id) && col._needsMoveReconciliation)) {
      return { success: false, error: 'Sync the workspace to confirm the previous move before moving items again.' };
    }
    if (ids.some((id) => movingCollections.has(id) || duplicatingCollections.has(id))) {
      return { success: false, error: 'A move or duplicate operation is already in progress for this collection.' };
    }
    const lock = Symbol('item move');
    ids.forEach((id) => movingCollections.set(id, lock));
    const operation = beginAsyncOperation();
    try {
      await Promise.all(ids.map((id) => collectionSaveSyncQueues.get(`${scope.type}:${scope.id}:${id}`)));
      if (!isAsyncOperationCurrent(operation)) return { success: false, error: 'Operation cancelled.' };
      if (get().collections.some((col) => ids.includes(col.id) && col._syncStatus === 'pending')) {
        return { success: false, error: 'Sync pending changes in both collections before moving this item.' };
      }
      // Persist before sending: after a lost reply or restart, these old trees must
      // be fetched from the server before any import can recreate moved items.
      set((state) => ({ collections: state.collections.map((col) => ids.includes(col.id) ? { ...col, _needsMoveReconciliation: true } : col) }));
      await moveScopeItem(cloudConfig.apiUrl, get().cloudConfig.token, itemId, sourceCollectionId, targetCollectionId, targetParentId, get().cloudConfig.refreshToken, operation.controller.signal);
      if (!isAsyncOperationCurrent(operation)) return { success: false, error: 'Operation cancelled.' };
      commit();
      set((state) => {
        const activeScopeKey = state.cloudConfig.activeScope ? getScopeCacheKey(state.cloudConfig.activeScope) : null;
        const updatedScopeCache = { ...(state.scopeCache || {}) };
        if (activeScopeKey && updatedScopeCache[activeScopeKey]) {
          updatedScopeCache[activeScopeKey] = {
            ...updatedScopeCache[activeScopeKey],
            lastSyncedAt: 0,
          };
        }
        const movedIds = new Set<string>([itemId]);
        for (const colId of [sourceCollectionId, targetCollectionId]) {
          const col = state.collections.find((c) => c.id === colId);
          const movedNode = col ? findCollectionItemById(col.items, itemId) : undefined;
          if (movedNode) {
            for (const descendantId of collectAllItemIds([movedNode])) {
              movedIds.add(descendantId);
            }
          }
        }
        const nextOpenExampleTabs = (state.openExampleTabs || []).map((ex) =>
          ex.collectionId === sourceCollectionId && movedIds.has(ex.itemId) && sourceCollectionId !== targetCollectionId
            ? {
              ...ex,
              collectionId: targetCollectionId,
              id: makeExampleTabId({
                collectionId: targetCollectionId,
                itemId: ex.itemId,
                exampleId: ex.exampleId,
              }),
            }
            : ex
        );
        const tabIdRewrite = new Map<string, string>();
        (state.openExampleTabs || []).forEach((oldEx, idx) => {
          const nextEx = nextOpenExampleTabs[idx];
          if (nextEx && oldEx.id !== nextEx.id) {
            tabIdRewrite.set(oldEx.id, nextEx.id);
          }
        });
        const nextTabOrder = tabIdRewrite.size > 0
          ? syncVisualTabOrder(
            state.tabs,
            nextOpenExampleTabs,
            (state.tabOrder || []).map((id) => tabIdRewrite.get(id) ?? id),
            state.openPerformanceTabs,
          )
          : state.tabOrder;
        return {
          collections: state.collections.map((col) =>
            ids.includes(col.id)
              ? {
                ...col,
                version: typeof col.version === 'number' ? col.version + 1 : col.version,
                _needsMoveReconciliation: undefined,
              }
              : col
          ),
          openExampleTabs: nextOpenExampleTabs,
          tabOrder: nextTabOrder,
          selectedExample:
            state.selectedExample &&
              state.selectedExample.collectionId === sourceCollectionId &&
              movedIds.has(state.selectedExample.itemId) &&
              sourceCollectionId !== targetCollectionId
              ? { ...state.selectedExample, collectionId: targetCollectionId }
              : state.selectedExample,
          scopeCache: updatedScopeCache,
        };
      });
      return { success: true };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to move item to the target collection.';
      if (isAsyncOperationCurrent(operation)) {
        const rejected = error instanceof CloudApiError && [400, 403, 404].includes(error.status);
        set((state) => ({
          syncStatus: 'error', syncError: message,
          collections: rejected ? state.collections.map((col) => ids.includes(col.id) ? { ...col, _needsMoveReconciliation: undefined } : col) : state.collections,
        }));
      }
      return { success: false, error: message };
    } finally {
      completeAsyncOperation(operation);
      ids.forEach((id) => { if (movingCollections.get(id) === lock) movingCollections.delete(id); });
    }
  }

  helpers.commitItemMove = commitItemMove;

  return {
    moveRequest: async (sourceCollectionId, requestId, targetCollectionId, targetFolderId) => {
      const { collections: storeCols, workspaceMode, cloudConfig } = get();
      const sourceCol = storeCols.find((c) => c.id === sourceCollectionId);
      const targetCol = storeCols.find((c) => c.id === targetCollectionId);

      if (!sourceCol) {
        return { success: false, error: 'Source collection not found' };
      }
      if (!targetCol) {
        return { success: false, error: 'Target collection not found' };
      }
      if (sourceCol.isPartial) {
        return { success: false, error: 'Source collection is only partially loaded. Sync or reload details before moving items.' };
      }
      if (targetCol.isPartial) {
        return { success: false, error: 'Target collection is only partially loaded. Sync or reload details before moving items.' };
      }

      if (!canModifyCollection(sourceCol.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
        return { success: false, error: 'Cannot move request: source collection is read-only' };
      }
      if (!canModifyCollection(targetCol.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
        return { success: false, error: 'Cannot move request: target collection is read-only' };
      }

      const applyRequestMove = (cols: Collection[]): {
        foundItem: CollectionItem | null;
        targetFolderFound: boolean;
        nextCollections: Collection[];
      } => {
        const curSource = cols.find((c) => c.id === sourceCollectionId);
        const curTarget = cols.find((c) => c.id === targetCollectionId);
        if (!curSource || !curTarget) {
          return { foundItem: null, targetFolderFound: false, nextCollections: cols };
        }

        let itemToMove: CollectionItem | null = null;
        const removeItem = (items: CollectionItem[]): CollectionItem[] => {
          const result: CollectionItem[] = [];
          for (const it of items) {
            if (!itemToMove && it.type === 'request' && (it.id === requestId || it.request?.id === requestId)) {
              itemToMove = it;
              continue;
            }
            if (it.type === 'folder') {
              result.push({
                ...it,
                items: removeItem(it.items || []),
              });
              continue;
            }
            result.push(it);
          }
          return result;
        };

        const updatedSourceItems = removeItem(curSource.items || []);
        if (!itemToMove) {
          return { foundItem: null, targetFolderFound: false, nextCollections: cols };
        }

        let targetFolderFound = !targetFolderId;
        const insertItem = (items: CollectionItem[]): CollectionItem[] => {
          if (!targetFolderId) {
            return [...items, itemToMove!];
          }
          return items.map((it) => {
            if (it.type === 'folder') {
              if (it.id === targetFolderId) {
                targetFolderFound = true;
                return {
                  ...it,
                  items: [...(it.items || []), itemToMove!],
                };
              }
              return {
                ...it,
                items: insertItem(it.items || []),
              };
            }
            return it;
          });
        };

        const updatedTargetItems = insertItem(
          sourceCollectionId === targetCollectionId ? updatedSourceItems : (curTarget.items || [])
        );
        if (!targetFolderFound) {
          return { foundItem: itemToMove, targetFolderFound: false, nextCollections: cols };
        }

        const now = Date.now();
        const nextCollections = cols.map((col) => {
          if (sourceCollectionId === targetCollectionId && col.id === sourceCollectionId) {
            return { ...col, items: updatedTargetItems, updatedAt: now };
          }
          if (col.id === sourceCollectionId) {
            return { ...col, items: updatedSourceItems, updatedAt: now };
          }
          if (col.id === targetCollectionId) {
            return { ...col, items: updatedTargetItems, updatedAt: now };
          }
          return col;
        });

        return { foundItem: itemToMove, targetFolderFound: true, nextCollections };
      };

      const findCurrentRequestFolderId = (items: CollectionItem[], parentId: string | null = null): string | null | undefined => {
        for (const it of items) {
          if (it.type === 'request' && (it.id === requestId || it.request?.id === requestId)) {
            return parentId;
          }
          if (it.type === 'folder' && it.items) {
            const found = findCurrentRequestFolderId(it.items, it.id);
            if (found !== undefined) return found;
          }
        }
        return undefined;
      };
      const currentFolderId = findCurrentRequestFolderId(sourceCol.items || []);
      if (
        currentFolderId !== undefined &&
        sourceCollectionId === targetCollectionId &&
        currentFolderId === (targetFolderId || null)
      ) {
        return { success: true };
      }

      const preview = applyRequestMove(storeCols);
      if (!preview.foundItem) {
        return { success: false, error: 'Request not found in source collection' };
      }
      if (!preview.targetFolderFound) {
        return { success: false, error: 'Target folder not found in target collection' };
      }

      return commitItemMove(preview.foundItem.id, sourceCollectionId, targetCollectionId, targetFolderId, () => {
        set((state) => {
          const committed = applyRequestMove(state.collections);
          if (!committed.foundItem || !committed.targetFolderFound) {
            return state;
          }
          return { collections: committed.nextCollections };
        });
      });
    },

    moveFolder: async (sourceCollectionId, folderId, targetCollectionId, targetFolderId) => {
      const { collections: storeCols, workspaceMode, cloudConfig } = get();
      const sourceCol = storeCols.find((c) => c.id === sourceCollectionId);
      const targetCol = storeCols.find((c) => c.id === targetCollectionId);

      if (!sourceCol) {
        return { success: false, error: 'Source collection not found' };
      }
      if (!targetCol) {
        return { success: false, error: 'Target collection not found' };
      }
      if (sourceCol.isPartial) {
        return { success: false, error: 'Source collection is only partially loaded. Sync or reload details before moving items.' };
      }
      if (targetCol.isPartial) {
        return { success: false, error: 'Target collection is only partially loaded. Sync or reload details before moving items.' };
      }

      if (!canModifyCollection(sourceCol.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
        return { success: false, error: 'Cannot move folder: source collection is read-only' };
      }
      if (!canModifyCollection(targetCol.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
        return { success: false, error: 'Cannot move folder: target collection is read-only' };
      }

      // Circular check: a folder cannot be moved into itself
      if (targetFolderId && targetFolderId === folderId) {
        return { success: false, error: 'Cannot move folder into itself' };
      }

      const applyFolderMove = (cols: Collection[]): {
        folderToMove: CollectionItem | null;
        isCycle: boolean;
        targetFolderFound: boolean;
        nextCollections: Collection[];
      } => {
        const curSource = cols.find((c) => c.id === sourceCollectionId);
        const curTarget = cols.find((c) => c.id === targetCollectionId);
        if (!curSource || !curTarget) {
          return { folderToMove: null, isCycle: false, targetFolderFound: false, nextCollections: cols };
        }

        let folderToMove: CollectionItem | null = null;
        const removeFolder = (items: CollectionItem[]): CollectionItem[] => {
          const result: CollectionItem[] = [];
          for (const it of items) {
            if (!folderToMove && it.type === 'folder' && it.id === folderId) {
              folderToMove = it;
              continue;
            }
            if (it.type === 'folder') {
              result.push({
                ...it,
                items: removeFolder(it.items || []),
              });
              continue;
            }
            result.push(it);
          }
          return result;
        };

        const updatedSourceItems = removeFolder(curSource.items || []);
        if (!folderToMove) {
          return { folderToMove: null, isCycle: false, targetFolderFound: false, nextCollections: cols };
        }

        // Circular check: if target is in the same collection, cannot move folder into any of its own subfolders
        if (sourceCollectionId === targetCollectionId && targetFolderId) {
          if (isDescendantOf([folderToMove], folderId, targetFolderId)) {
            return { folderToMove, isCycle: true, targetFolderFound: false, nextCollections: cols };
          }
        }

        let targetFolderFound = !targetFolderId;
        const insertFolder = (items: CollectionItem[]): CollectionItem[] => {
          if (!targetFolderId) {
            return [...items, folderToMove!];
          }
          return items.map((it) => {
            if (it.type === 'folder') {
              if (it.id === targetFolderId) {
                targetFolderFound = true;
                return {
                  ...it,
                  items: [...(it.items || []), folderToMove!],
                };
              }
              return {
                ...it,
                items: insertFolder(it.items || []),
              };
            }
            return it;
          });
        };

        const updatedTargetItems = insertFolder(
          sourceCollectionId === targetCollectionId ? updatedSourceItems : (curTarget.items || [])
        );
        if (targetFolderId && !targetFolderFound) {
          return { folderToMove, isCycle: false, targetFolderFound: false, nextCollections: cols };
        }

        const now = Date.now();
        const nextCollections = cols.map((col) => {
          if (sourceCollectionId === targetCollectionId && col.id === sourceCollectionId) {
            return { ...col, items: updatedTargetItems, updatedAt: now };
          }
          if (col.id === sourceCollectionId) {
            return { ...col, items: updatedSourceItems, updatedAt: now };
          }
          if (col.id === targetCollectionId) {
            return { ...col, items: updatedTargetItems, updatedAt: now };
          }
          return col;
        });

        return { folderToMove, isCycle: false, targetFolderFound: true, nextCollections };
      };

      const findCurrentParentFolderId = (items: CollectionItem[], parentId: string | null = null): string | null | undefined => {
        for (const it of items) {
          if (it.type === 'folder') {
            if (it.id === folderId) return parentId;
            if (it.items) {
              const found = findCurrentParentFolderId(it.items, it.id);
              if (found !== undefined) return found;
            }
          }
        }
        return undefined;
      };
      const currentParentId = findCurrentParentFolderId(sourceCol.items || []);
      if (
        currentParentId !== undefined &&
        sourceCollectionId === targetCollectionId &&
        currentParentId === (targetFolderId || null)
      ) {
        return { success: true };
      }

      const preview = applyFolderMove(storeCols);
      const folderToMove = preview.folderToMove;
      if (!folderToMove) {
        return { success: false, error: 'Folder not found in source collection' };
      }
      if (preview.isCycle) {
        return { success: false, error: 'Cannot move folder into one of its subfolders' };
      }
      if (targetFolderId && !preview.targetFolderFound) {
        return { success: false, error: 'Target folder not found in target collection' };
      }

      return commitItemMove((folderToMove as CollectionItem).id, sourceCollectionId, targetCollectionId, targetFolderId, () => {
        set((state) => {
          const committed = applyFolderMove(state.collections);
          if (!committed.folderToMove || committed.isCycle || (targetFolderId && !committed.targetFolderFound)) {
            return state;
          }
          return { collections: committed.nextCollections };
        });
      });
    },

    reorderItem: async (collectionId, activeId, targetId, position) => {
      const { collections: storeCols, workspaceMode, cloudConfig } = get();
      if (movingCollections.has(collectionId) || duplicatingCollections.has(collectionId)) {
        return { success: false, error: 'A move or duplicate operation is already in progress for this collection.' };
      }
      const col = storeCols.find((c) => c.id === collectionId);
      if (!col) return { success: false, error: 'Collection not found' };
      if (col._needsMoveReconciliation || col.isPartial) {
        return { success: false, error: 'Sync the collection before reordering items.' };
      }

      if (!canModifyCollection(col.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
        return { success: false, error: 'User lacks permission to reorder items in this collection' };
      }

      const previousItems = col.items;
      const previousSyncStatus = col._syncStatus;
      const result = reorderItemInTree(col.items, activeId, targetId, position);
      if (!result) return { success: false, error: 'Invalid reorder operation' };

      const { updatedItems, payload } = result;
      const shouldSync = !isOfflineOnly && workspaceMode === 'cloud' && isCloudSessionActive(cloudConfig) && Boolean(cloudConfig.activeScope);

      if (shouldSync && !pendingReorderBaseSnapshots.has(collectionId)) {
        pendingReorderBaseSnapshots.set(collectionId, {
          items: previousItems,
          syncStatus: previousSyncStatus,
        });
      }

      set((state) => ({
        collections: state.collections.map((c) => {
          if (c.id !== collectionId) return c;
          return {
            ...c,
            items: updatedItems,
            updatedAt: Date.now(),
            ...(shouldSync ? { _syncStatus: 'pending' as const } : {}),
          };
        }),
      }));

      const token = cloudConfig.token;
      if (shouldSync && cloudConfig.activeScope) {
        const syncScope = cloudConfig.activeScope;
        const revision = (collectionSaveSyncRevisions.get(collectionId) ?? 0) + 1;
        collectionSaveSyncRevisions.set(collectionId, revision);
        void enqueueCollectionSyncTask(collectionId, syncScope, async (operation, generation) => {
          const send = async () => {
            const liveCloudConfig = get().cloudConfig;
            await reorderCollectionItems(
              liveCloudConfig.apiUrl || cloudConfig.apiUrl,
              liveCloudConfig.token || token,
              collectionId,
              payload,
              liveCloudConfig.refreshToken ?? cloudConfig.refreshToken,
              operation.controller.signal,
            );
          };
          try {
            try {
              await send();
            } catch {
              if (
                operation.controller.signal.aborted ||
                !isAsyncOperationCurrent(operation) ||
                generation !== refs.collectionSaveSyncGeneration
              ) {
                return;
              }
              // Retry once after 250ms for transient race condition or network glitch
              await new Promise((r) => setTimeout(r, 250));
              if (
                operation.controller.signal.aborted ||
                !isAsyncOperationCurrent(operation) ||
                generation !== refs.collectionSaveSyncGeneration
              ) {
                return;
              }
              await send();
            }
            if (
              !isAsyncOperationCurrent(operation) ||
              generation !== refs.collectionSaveSyncGeneration ||
              collectionSaveSyncRevisions.get(collectionId) !== revision ||
              get().cloudConfig.activeScope?.id !== syncScope.id ||
              get().cloudConfig.activeScope?.type !== syncScope.type
            ) {
              return;
            }
            pendingReorderBaseSnapshots.delete(collectionId);
            set((state) => {
              const activeScopeKey = state.cloudConfig.activeScope ? getScopeCacheKey(state.cloudConfig.activeScope) : null;
              const updatedScopeCache = { ...(state.scopeCache || {}) };
              if (activeScopeKey && updatedScopeCache[activeScopeKey]) {
                updatedScopeCache[activeScopeKey] = {
                  ...updatedScopeCache[activeScopeKey],
                  lastSyncedAt: 0,
                };
              }
              return {
                collections: state.collections.map((c) =>
                  c.id === collectionId
                    ? {
                      ...c,
                      version: typeof c.version === 'number' ? c.version + 1 : c.version,
                      _syncStatus: 'synced',
                    }
                    : c
                ),
                scopeCache: updatedScopeCache,
                ...(state.syncStatus === 'error' ? { syncStatus: 'idle', syncError: null } : {}),
              };
            });
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          } catch (retryErr: any) {
            if (
              operation.controller.signal.aborted ||
              !isAsyncOperationCurrent(operation) ||
              generation !== refs.collectionSaveSyncGeneration ||
              collectionSaveSyncRevisions.get(collectionId) !== revision
            ) {
              return;
            }
            console.error('Failed to sync reordered items to cloud:', retryErr);
            const rejected = retryErr instanceof CloudApiError && [400, 403, 404, 409].includes(retryErr.status);
            const rollbackBase = rejected ? pendingReorderBaseSnapshots.get(collectionId) : undefined;
            if (rejected) {
              pendingReorderBaseSnapshots.delete(collectionId);
            }
            set((state) => ({
              collections: state.collections.map((c) => {
                if (c.id !== collectionId) return c;
                return rejected && rollbackBase
                  ? { ...c, items: rollbackBase.items, _syncStatus: rollbackBase.syncStatus ?? 'synced', updatedAt: Date.now() }
                  : { ...c, _syncStatus: 'pending' };
              }),
              syncStatus: 'error',
              syncError: retryErr.message || 'Failed to sync reordered items to cloud',
            }));
          }
        });
      }

      return { success: true };
    },

    moveCollection: async (collectionId, targetScope) => {
      const {
        workspaceMode,
        collections: storeCols,
        cloudConfig,
        activeOfflineWorkspaceId,
      } = get();

      if (movingCollections.has(collectionId) || duplicatingCollections.has(collectionId)) {
        return { success: false, error: 'A move or duplicate operation is already in progress for this collection.' };
      }

      // 1. Target is an offline workspace
      if (targetScope.type === 'offline_workspace') {
        if (!allowsOfflineWorkspace) return { success: false, error: 'Offline workspaces are disabled for this product.' };
        const col = storeCols.find((c) => c.id === collectionId);
        if (!col) {
          return { success: false, error: 'Collection not found' };
        }
        if (col._needsMoveReconciliation) {
          return { success: false, error: 'Sync the workspace to confirm the previous move before moving this collection.' };
        }

        if (workspaceMode === 'cloud') {
          if (cloudConfig.activeScope?.type === 'project' &&
            (!hasScopePermission(cloudConfig.activeScope, 'collection:move', workspaceMode, cloudConfig.user?.role) ||
              !canModifyCollection(col.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role))) {
            return { success: false, error: 'Insufficient permission to move collection from this project' };
          }
          if (cloudConfig.activeScope?.type === 'project') {
            return { success: false, error: 'Collections in projects cannot be moved to personal workspaces.' };
          }
          return { success: false, error: 'Moving cloud collections to offline workspaces is unavailable.' };
        }

        if (workspaceMode === 'offline' && targetScope.id === activeOfflineWorkspaceId) {
          return { success: false, error: 'Cannot move to the current active workspace' };
        }
        if (!get().offlineWorkspaces?.some((w) => w.id === targetScope.id)) {
          return { success: false, error: 'Target offline workspace not found.' };
        }

        set((state) => {
          const latestCol = state.collections.find((c) => c.id === collectionId);
          if (!latestCol) return {};
          const remainingActive = state.collections.filter((c) => c.id !== collectionId);
          const updatedOfflineCache = { ...(state.offlineScopeCache || {}) };

          if (state.workspaceMode === 'offline' && state.activeOfflineWorkspaceId) {
            updatedOfflineCache[state.activeOfflineWorkspaceId] = {
              ...(updatedOfflineCache[state.activeOfflineWorkspaceId] || {}),
              collections: remainingActive,
              environments: state.environments,
              activeEnvironmentId: state.activeEnvironmentId,
              tabs: state.tabs,
              activeTabId: state.activeTabId,
              history: state.history,
            };
          }

          const targetEntry = updatedOfflineCache[targetScope.id] || {
            collections: [],
            environments: [],
            tabs: [createInitialTab()],
            history: [],
          };

          const existingTargetCols = (targetEntry.collections || []).filter((c) => c.id !== collectionId);
          updatedOfflineCache[targetScope.id] = {
            ...targetEntry,
            collections: [...existingTargetCols, { ...latestCol, _origin: 'offline' }],
          };

          return {
            collections: remainingActive,
            offlineScopeCache: updatedOfflineCache,
            ...helpers.pruneExampleTabsState(state, (sel) => sel.collectionId !== collectionId),
          };
        });

        await flushStorePersistence();
        return { success: true };
      }

      if (isOfflineOnly) {
        return { success: false, error: 'Offline edition cannot move collections to online scopes' };
      }

      if (workspaceMode === 'offline') {
        // Moving from offline to online scope
        const col = storeCols.find((c) => c.id === collectionId);
        if (!col) {
          return { success: false, error: 'Collection not found' };
        }
        if (!isCloudSessionActive(cloudConfig)) {
          return { success: false, error: 'Cloud authentication required to move collection to an online workspace' };
        }

        const sourceOfflineWorkspaceId = activeOfflineWorkspaceId || DEFAULT_OFFLINE_WORKSPACE_ID;
        const capturedSessionGen = refs.cloudSessionGeneration;
        const lock = Symbol('collection move offline-to-cloud');
        movingCollections.set(collectionId, lock);
        const operation = beginAsyncOperation();

        try {
          const policy = await get().refreshFeaturePolicy();
          if (
            !isAsyncOperationCurrent(operation) ||
            refs.isStoreDisposed ||
            refs.cloudSessionGeneration !== capturedSessionGen ||
            get().workspaceMode !== 'offline' ||
            (get().activeOfflineWorkspaceId || DEFAULT_OFFLINE_WORKSPACE_ID) !== sourceOfflineWorkspaceId
          ) {
            return { success: false, error: 'Operation cancelled' };
          }
          if (!policy?.flags['collection.move']) {
            return { success: false, error: 'Collection move is disabled or feature policy is unavailable.' };
          }

          const latestCol = get().collections.find((c) => c.id === collectionId);
          if (!latestCol) {
            return { success: false, error: 'Collection not found' };
          }
          if (
            collectionHasSavedExamples(latestCol) &&
            policy?.capabilities?.saved_examples !== true
          ) {
            return {
              success: false,
              error: 'This cloud server does not support Saved Examples. Update the server before moving collections with examples.',
            };
          }

          set({ syncStatus: 'syncing', syncError: null });
          await batchImportToScope(
            cloudConfig.apiUrl,
            cloudConfig.token,
            targetScope,
            [latestCol],
            cloudConfig.refreshToken,
            operation.controller.signal
          );
          if (
            !isAsyncOperationCurrent(operation) ||
            refs.isStoreDisposed ||
            refs.cloudSessionGeneration !== capturedSessionGen
          ) {
            return { success: false, error: 'Operation cancelled' };
          }

          const targetKey = getScopeCacheKey(targetScope);
          set((state) => {
            const remainingActive = state.collections.filter((c) => c.id !== collectionId);
            const updatedOfflineCache = { ...(state.offlineScopeCache || {}) };
            if (updatedOfflineCache[sourceOfflineWorkspaceId]) {
              updatedOfflineCache[sourceOfflineWorkspaceId] = {
                ...updatedOfflineCache[sourceOfflineWorkspaceId],
                collections: (updatedOfflineCache[sourceOfflineWorkspaceId].collections || []).filter(
                  (c) => c.id !== collectionId
                ),
              };
            }

            // Invalidate target scope cache freshness without inserting an unversioned _origin:'cloud'
            // stub (which would otherwise trigger a duplicate pending re-upload on scope switch)
            const updatedScopeCache = { ...(state.scopeCache || {}) };
            if (updatedScopeCache[targetKey]) {
              updatedScopeCache[targetKey] = {
                ...updatedScopeCache[targetKey],
                collections: (updatedScopeCache[targetKey].collections || []).filter(
                  (c) => c.id !== collectionId
                ),
                lastSyncedAt: 0,
              };
            }

            return {
              collections: remainingActive,
              offlineScopeCache: updatedOfflineCache,
              scopeCache: updatedScopeCache,
              ...helpers.pruneExampleTabsState(state, (sel) => sel.collectionId !== collectionId),
              syncStatus: 'idle',
            };
          });

          return { success: true };
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } catch (err: any) {
          if (!isAsyncOperationCurrent(operation)) return { success: false, error: 'Operation cancelled' };
          set({ syncStatus: 'error', syncError: err.message || 'Failed to move collection' });
          return { success: false, error: err.message || 'Failed to move collection' };
        } finally {
          completeAsyncOperation(operation);
          if (movingCollections.get(collectionId) === lock) movingCollections.delete(collectionId);
        }
      } else {
        // Moving from an online scope to another online scope
        const col = storeCols.find((c) => c.id === collectionId);
        if (!col) {
          return { success: false, error: 'Collection not found' };
        }
        if (col._needsMoveReconciliation) {
          return { success: false, error: 'Sync the workspace to confirm the previous move before moving this collection.' };
        }
        if (col._syncStatus === 'pending') {
          return { success: false, error: 'Sync pending changes in this collection before moving it.' };
        }
        if (!isCloudSessionActive(cloudConfig) || !cloudConfig.activeScope) {
          return { success: false, error: 'Not connected to cloud' };
        }
        if (refs.activePullOperation && isAsyncOperationCurrent(refs.activePullOperation)) {
          return { success: false, error: 'Wait for workspace sync to finish before moving collections.' };
        }
        if (workspaceMode === 'cloud' && cloudConfig.activeScope?.type === 'project') {
          if (!hasScopePermission(cloudConfig.activeScope, 'collection:move', workspaceMode, cloudConfig.user?.role) ||
            !canModifyCollection(col.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
            return { success: false, error: 'Insufficient permission to move collection from this project' };
          }
        }

        const sourceScope = cloudConfig.activeScope;
        const lock = Symbol('collection move cloud-to-cloud');
        movingCollections.set(collectionId, lock);
        const operation = beginAsyncOperation();
        try {
          if (!get().isFeatureEnabled('collection.move')) {
            const policy = await get().refreshFeaturePolicy();
            if (!isAsyncOperationCurrent(operation)) return { success: false, error: 'Operation cancelled' };
            if (!policy?.flags['collection.move']) {
              return { success: false, error: 'Collection move is disabled or feature policy is unavailable.' };
            }
          }

          await collectionSaveSyncQueues.get(`${sourceScope.type}:${sourceScope.id}:${collectionId}`);
          if (!isAsyncOperationCurrent(operation)) return { success: false, error: 'Operation cancelled' };

          const latestCol = get().collections.find((c) => c.id === collectionId);
          if (!latestCol) {
            return { success: false, error: 'Collection not found' };
          }
          if (latestCol._syncStatus === 'pending') {
            return { success: false, error: 'Sync pending changes in this collection before moving it.' };
          }

          // Persist reconciliation flag before sending: after a lost reply, prevent local saves
          // from re-importing this collection into the source scope until cloud sync reconciles.
          set((state) => ({
            syncStatus: 'syncing',
            syncError: null,
            collections: state.collections.map((c) =>
              c.id === collectionId ? { ...c, _needsMoveReconciliation: true } : c
            ),
          }));
          await moveScopeCollection(
            cloudConfig.apiUrl,
            cloudConfig.token,
            collectionId,
            targetScope,
            cloudConfig.refreshToken,
            operation.controller.signal
          );
          if (!isAsyncOperationCurrent(operation)) return { success: false, error: 'Operation cancelled' };

          const currentScopeKey = getScopeCacheKey(sourceScope);
          const targetScopeKey = getScopeCacheKey(targetScope);
          set((state) => {
            const remainingCols = state.collections.filter((c) => c.id !== collectionId);
            const updatedScopeCache = { ...(state.scopeCache || {}) };

            if (updatedScopeCache[currentScopeKey]) {
              updatedScopeCache[currentScopeKey] = {
                ...updatedScopeCache[currentScopeKey],
                collections: (updatedScopeCache[currentScopeKey].collections || []).filter((c) => c.id !== collectionId),
              };
            }

            if (updatedScopeCache[targetScopeKey]) {
              const movedEntry: Collection = {
                ...latestCol,
                version: typeof latestCol.version === 'number' ? latestCol.version + 1 : 2,
                _syncStatus: 'synced',
                _needsMoveReconciliation: undefined,
              };
              updatedScopeCache[targetScopeKey] = {
                ...updatedScopeCache[targetScopeKey],
                collections: [
                  ...(updatedScopeCache[targetScopeKey].collections || []).filter((c) => c.id !== collectionId),
                  movedEntry,
                ],
                lastSyncedAt: 0,
              };
            }

            return {
              collections: remainingCols,
              scopeCache: updatedScopeCache,
              ...helpers.pruneExampleTabsState(state, (sel) => sel.collectionId !== collectionId),
              syncStatus: 'idle',
            };
          });

          return { success: true };
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } catch (err: any) {
          if (!isAsyncOperationCurrent(operation)) return { success: false, error: 'Operation cancelled' };
          if (err instanceof CloudApiError && err.code === 'FEATURE_DISABLED') {
            void get().refreshFeaturePolicy(true);
          }
          const rejected = err instanceof CloudApiError && [400, 403, 404, 409].includes(err.status);
          set((state) => ({
            syncStatus: 'error',
            syncError: err.message || 'Failed to move collection',
            collections: rejected
              ? state.collections.map((c) =>
                c.id === collectionId ? { ...c, _needsMoveReconciliation: undefined } : c
              )
              : state.collections,
          }));
          return { success: false, error: err.message || 'Failed to move collection' };
        } finally {
          completeAsyncOperation(operation);
          if (movingCollections.get(collectionId) === lock) movingCollections.delete(collectionId);
        }
      }
    },
  };
}
