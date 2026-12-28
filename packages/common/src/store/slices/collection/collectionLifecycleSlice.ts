/**
 * Collection import/add, replace, delete, permission, and detail-hydration actions.
 *
 * @author Yusuf F. Adiputera
 */

import type { Collection } from '../../../types/api';
import type { ImportTargetBinding } from '../../../lib/importBatch';
import { CloudApiError, normalizeCloudApiUrl } from '../../../lib/cloudApi';
import { buildCollectionFromDetails } from '../../../lib/cloudSyncTransformer';
import {
  countCollectionSavedExamples,
  collectionHasSavedExamples,
  overlayPendingExampleIntentsOnCollections,
  preserveHydratedItemExamples,
} from '../../../lib/examples';
import { canModifyCollection, getUserScopeRank, hasScopePermission } from '../../../lib/jwt';
import {
  alignCollectionItemIds,
} from '../../../lib/requestDiff';
import { cloudCacheOwnerKey } from '../../../workspace/cloudCacheArchive';
import { isCloudSessionActive } from '../../../workspace/cloudSession';
import { getScopeCacheKey } from '../../../workspace/scopeCache';
import { DEFAULT_OFFLINE_WORKSPACE_ID, type ApiStoreState } from '../../storeTypes';
import {
  matchesImportTarget,
  preserveCollectionCurrentValues,
  prunePendingExampleIntentsForTarget,
} from '../../storeHelpers';
import type { StoreSliceContext } from '../../sliceContext';

export type CollectionLifecycleSlice = Pick<
  ApiStoreState,
  | 'addCollection'
  | 'replaceCollection'
  | 'deleteCollection'
  | 'updateCollectionPermission'
  | 'loadCollectionDetails'
>;

/**
 * Creates the `CollectionLifecycleSlice` store slice bound to the shared slice context.
 *
 * @param ctx Shared store context containing state accessors, clients, refs, and helpers.
 * @return Slice action handlers for this collection sub-domain.
 */
export function createCollectionLifecycleSlice(ctx: StoreSliceContext): CollectionLifecycleSlice {
  const { set, get, isOfflineOnly, cloudClient, refs, collections, helpers } = ctx;
  const {
    batchImportToScope,
    replaceScopeCollection,
    fetchScopeCollections: fetchScopeCollectionsForRuntime,
    fetchCollectionById: fetchCollectionByIdForRuntime,
    deleteScopeCollection,
    updateScopeCollectionPermission,
  } = cloudClient;
  const {
    movingCollections,
    duplicatingCollections,
  } = collections;
  const {
    beginAsyncOperation,
    completeAsyncOperation,
    isAsyncOperationCurrent,
    flushStorePersistence,
  } = helpers;

  return {
    addCollection: async (collection, options?: { target?: ImportTargetBinding; isRetry?: boolean }) => {
      if (options?.target && !matchesImportTarget(get(), options.target, refs.cloudSessionGeneration)) {
        throw new Error('Workspace changed before collection import could be applied.');
      }

      const { workspaceMode, cloudConfig } = get();
      if (workspaceMode === 'cloud' && cloudConfig.activeScope?.type === 'project') {
        if (!hasScopePermission(cloudConfig.activeScope, 'collection:write', workspaceMode, cloudConfig.user?.role)) {
          console.warn('Insufficient permissions to add collections in project scope');
          throw new Error('Insufficient permissions to add collections in project scope (requires collection:write)');
        }
      }

      const isCloud = workspaceMode === 'cloud';
      const taggedCol: Collection = {
        ...collection,
        _origin: isCloud ? 'cloud' : 'offline',
        _syncStatus: isCloud ? 'pending' : 'synced',
      };
      set((state) => {
        const exists = state.collections.some((c) => c.id === taggedCol.id);
        const nextCollections = exists
          ? state.collections.map((c) => (c.id === taggedCol.id ? taggedCol : c))
          : [taggedCol, ...state.collections];
        const localId = state.activeOfflineWorkspaceId || DEFAULT_OFFLINE_WORKSPACE_ID;
        const nextOfflineCache =
          state.workspaceMode === 'offline'
            ? {
              ...(state.offlineScopeCache || {}),
              [localId]: {
                environments: state.environments,
                activeEnvironmentId: state.activeEnvironmentId,
                tabs: state.tabs,
                activeTabId: state.activeTabId,
                history: state.history,
                ...(state.offlineScopeCache?.[localId] || {}),
                collections: nextCollections,
              },
            }
            : state.offlineScopeCache;
        return {
          collections: nextCollections,
          offlineScopeCache: nextOfflineCache,
        };
      });

      if (!isOfflineOnly && isCloud && isCloudSessionActive(cloudConfig) && cloudConfig.activeScope) {
        const expectedExamples = countCollectionSavedExamples(collection);
        if (expectedExamples > 0) {
          const supported = await helpers.ensureSavedExamplesCapability();
          if (!supported) {
            throw new Error('This cloud server does not support Saved Examples. Update the server or remove examples before uploading.');
          }
        }
        const operation = beginAsyncOperation();
        const targetScope = cloudConfig.activeScope;
        const capturedSessionGen = refs.cloudSessionGeneration;
        let uploadSucceeded = false;
        const isSameTargetScope = () => {
          const live = get();
          return (
            !refs.isStoreDisposed &&
            refs.cloudSessionGeneration === capturedSessionGen &&
            live.workspaceMode === 'cloud' &&
            live.cloudConfig.activeScope?.id === targetScope.id &&
            live.cloudConfig.activeScope?.type === targetScope.type
          );
        };
        const markCollectionSyncedInTargetScope = (remoteVersion?: number) => {
          if (refs.isStoreDisposed || refs.cloudSessionGeneration !== capturedSessionGen) return;
          const applySynced = (c: Collection): Collection =>
            c.id === taggedCol.id
              ? {
                ...c,
                _syncStatus: 'synced',
                ...(typeof remoteVersion === 'number' ? { version: remoteVersion } : {}),
              }
              : c;
          if (isSameTargetScope()) {
            set((state) => ({
              collections: state.collections.map(applySynced),
            }));
            return;
          }
          const targetKey = getScopeCacheKey(targetScope);
          set((state) => {
            const cached = state.scopeCache?.[targetKey];
            if (!cached) return {};
            return {
              scopeCache: {
                ...state.scopeCache,
                [targetKey]: {
                  ...cached,
                  collections: (cached.collections || []).map(applySynced),
                },
              },
            };
          });
        };
        try {
          set({ syncStatus: 'syncing', syncError: null });
          let alreadyOnServer = false;
          let matchedRemoteVersion: number | undefined = undefined;
          if (options?.isRetry) {
            const remoteCols = await fetchScopeCollectionsForRuntime(
              cloudConfig.apiUrl,
              cloudConfig.token,
              targetScope,
              cloudConfig.refreshToken,
              operation.controller.signal
            );
            if (refs.isStoreDisposed || refs.cloudSessionGeneration !== capturedSessionGen) return;
            const matchedRemote = Array.isArray(remoteCols)
              ? remoteCols.find((rc) => rc.id === taggedCol.id)
              : undefined;
            alreadyOnServer = Boolean(matchedRemote);
            if (matchedRemote) {
              if (expectedExamples > 0) {
                try {
                  const detailRaw = await fetchCollectionByIdForRuntime(
                    cloudConfig.apiUrl,
                    cloudConfig.token,
                    taggedCol.id,
                    cloudConfig.refreshToken,
                    operation.controller.signal,
                  );
                  const detailCol = detailRaw ? buildCollectionFromDetails(detailRaw) : null;
                  const remoteExampleCount = countCollectionSavedExamples(detailCol);
                  alreadyOnServer = remoteExampleCount >= expectedExamples;
                } catch {
                  alreadyOnServer = false;
                }
              } else {
                alreadyOnServer = true;
              }
              if (alreadyOnServer) {
                matchedRemoteVersion =
                  typeof matchedRemote.version === 'number' ? matchedRemote.version : 1;
              }
            }
            if (!alreadyOnServer && (!isAsyncOperationCurrent(operation) || operation.controller.signal.aborted)) {
              if (isSameTargetScope()) {
                throw new Error('Import operation was cancelled before completion.');
              }
              return;
            }
          }

          if (!alreadyOnServer) {
            const batchResult = await batchImportToScope(
              cloudConfig.apiUrl,
              cloudConfig.token,
              targetScope,
              [collection],
              cloudConfig.refreshToken,
              operation.controller.signal
            );
            if (
              expectedExamples > 0 &&
              (typeof batchResult?.imported_examples !== 'number' ||
                batchResult.imported_examples < expectedExamples)
            ) {
              throw new Error(`Cloud server did not confirm saved examples during import of "${collection.name}".`);
            }
          }
          uploadSucceeded = true;
          if (refs.isStoreDisposed || refs.cloudSessionGeneration !== capturedSessionGen) return;
          markCollectionSyncedInTargetScope(matchedRemoteVersion);
          if (!isSameTargetScope() || !isAsyncOperationCurrent(operation)) return;
          await get().pullCloudDelta();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } catch (err: any) {
          if (!uploadSucceeded && (operation.controller.signal.aborted || !isAsyncOperationCurrent(operation))) {
            if (!refs.isStoreDisposed && isSameTargetScope()) {
              throw new Error('Import operation was cancelled before completion.', { cause: err });
            }
            return;
          }
          if (operation.controller.signal.aborted || !isAsyncOperationCurrent(operation) || refs.isStoreDisposed || !isSameTargetScope()) return;
          set((state) => ({
            collections: uploadSucceeded
              ? state.collections
              : state.collections.map((c) =>
                c.id === taggedCol.id ? { ...c, _syncStatus: 'pending' } : c
              ),
            syncStatus: 'error',
            syncError: err.message || 'Failed to sync collection to cloud',
          }));
          throw err;
        } finally {
          completeAsyncOperation(operation);
        }
      } else {
        await flushStorePersistence();
      }
    },

    replaceCollection: async (existingId: string, newCollection: Collection, options?: { target?: ImportTargetBinding }) => {
      if (options?.target && !matchesImportTarget(get(), options.target, refs.cloudSessionGeneration)) {
        throw new Error('Workspace changed before collection replacement could be applied.');
      }

      const state = get();
      if (movingCollections.has(existingId) || duplicatingCollections.has(existingId)) {
        throw new Error('Wait for the collection move or duplicate to finish before replacing.');
      }
      const existingCol = state.collections.find((c) => c.id === existingId);
      if (!existingCol) {
        throw new Error('Existing collection not found');
      }
      if (existingCol._needsMoveReconciliation) {
        throw new Error('Sync the workspace to confirm the previous move before replacing.');
      }

      if (!canModifyCollection(existingCol.minRole, state.cloudConfig.activeScope, state.workspaceMode, state.cloudConfig.user?.role)) {
        throw new Error(`Insufficient permissions to replace collection "${existingCol.name}"`);
      }

      const isCloud = state.workspaceMode === 'cloud';
      let resolvedExistingCol = existingCol;
      if (!isOfflineOnly && isCloud && isCloudSessionActive(state.cloudConfig) && state.cloudConfig.activeScope) {
        if (collectionHasSavedExamples(newCollection)) {
          const supported = await helpers.ensureSavedExamplesCapability();
          if (!supported) {
            throw new Error('This cloud server does not support Saved Examples. Update the server or remove examples before replacing.');
          }
        }
        if (resolvedExistingCol.isPartial) {
          const loaded = await get().loadCollectionDetails(existingId);
          if (!loaded.success || !loaded.collection) {
            throw new Error(loaded.error || 'Failed to load collection details before replacing.');
          }
          resolvedExistingCol = loaded.collection;
        }
      }

      const alignedItems = alignCollectionItemIds(resolvedExistingCol.items || [], newCollection.items || []);
      const baseVersion = typeof resolvedExistingCol.version === 'number' ? resolvedExistingCol.version : 1;

      const replacedCol: Collection = {
        ...newCollection,
        id: existingId,
        name: newCollection.name,
        minRole: newCollection.minRole || resolvedExistingCol.minRole,
        version: baseVersion,
        items: alignedItems,
        updatedAt: Date.now(),
        _origin: isCloud ? 'cloud' : 'offline',
        _syncStatus: isCloud ? 'pending' : 'synced',
      };

      set((s) => {
        const nextCollections = s.collections.map((c) => (c.id === existingId ? replacedCol : c));
        const localId = s.activeOfflineWorkspaceId || DEFAULT_OFFLINE_WORKSPACE_ID;
        const nextOfflineCache =
          s.workspaceMode === 'offline'
            ? {
              ...(s.offlineScopeCache || {}),
              [localId]: {
                environments: s.environments,
                activeEnvironmentId: s.activeEnvironmentId,
                tabs: s.tabs,
                activeTabId: s.activeTabId,
                history: s.history,
                ...(s.offlineScopeCache?.[localId] || {}),
                collections: nextCollections,
              },
            }
            : s.offlineScopeCache;
        return {
          collections: nextCollections,
          offlineScopeCache: nextOfflineCache,
          ...helpers.pruneExampleTabsState(
            s,
            (sel) => sel.collectionId !== existingId || helpers.isSelectedExampleStillPresent(nextCollections, sel),
          ),
        };
      });

      const { workspaceMode, cloudConfig } = get();
      if (!isOfflineOnly && workspaceMode === 'cloud' && isCloudSessionActive(cloudConfig) && cloudConfig.activeScope) {
        const operation = beginAsyncOperation();
        const targetScope = cloudConfig.activeScope;
        const capturedSessionGen = refs.cloudSessionGeneration;
        const replaceOperationId = crypto.randomUUID();
        let uploadSucceeded = false;
        const isSameTargetScope = () => {
          const live = get();
          return (
            !refs.isStoreDisposed &&
            refs.cloudSessionGeneration === capturedSessionGen &&
            live.workspaceMode === 'cloud' &&
            live.cloudConfig.activeScope?.id === targetScope.id &&
            live.cloudConfig.activeScope?.type === targetScope.type
          );
        };
        try {
          set({ syncStatus: 'syncing', syncError: null });

          if (!isAsyncOperationCurrent(operation) || operation.controller.signal.aborted) {
            if (!refs.isStoreDisposed && isSameTargetScope()) {
              throw new Error('Import operation was cancelled before completion.');
            }
            return;
          }
          if (!isSameTargetScope()) return;
          const receipt = await replaceScopeCollection(
            cloudConfig.apiUrl,
            cloudConfig.token,
            existingId,
            replacedCol,
            baseVersion,
            replaceOperationId,
            cloudConfig.refreshToken,
            operation.controller.signal,
          );
          uploadSucceeded = true;
          if (refs.isStoreDisposed || refs.cloudSessionGeneration !== capturedSessionGen) return;
          const nextVersion = typeof receipt?.version === 'number' ? receipt.version : baseVersion + 1;
          if (isSameTargetScope()) {
            set((s) => ({
              collections: s.collections.map((c) =>
                c.id === existingId ? { ...c, version: nextVersion, _syncStatus: 'synced' } : c
              ),
            }));
            if (isAsyncOperationCurrent(operation)) {
              await get().pullCloudDelta();
            }
          } else {
            const targetKey = getScopeCacheKey(targetScope);
            set((s) => {
              const cached = s.scopeCache?.[targetKey];
              if (!cached) return {};
              return {
                scopeCache: {
                  ...s.scopeCache,
                  [targetKey]: {
                    ...cached,
                    collections: (cached.collections || []).map((c) =>
                      c.id === existingId ? { ...c, version: nextVersion, _syncStatus: 'synced' } : c
                    ),
                  },
                },
              };
            });
            return;
          }
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } catch (err: any) {
          if (!uploadSucceeded && (operation.controller.signal.aborted || !isAsyncOperationCurrent(operation))) {
            if (!refs.isStoreDisposed && isSameTargetScope()) {
              throw new Error('Import operation was cancelled before completion.', { cause: err });
            }
            return;
          }
          if (operation.controller.signal.aborted || !isAsyncOperationCurrent(operation) || refs.isStoreDisposed || !isSameTargetScope()) return;
          set((s) => ({
            collections: uploadSucceeded
              ? s.collections
              : s.collections.map((c) =>
                c.id === existingId ? { ...c, _syncStatus: 'pending' } : c
              ),
            syncStatus: 'error',
            syncError: err.message || 'Failed to sync replaced collection',
          }));
          throw err;
        } finally {
          completeAsyncOperation(operation);
        }
      } else {
        await flushStorePersistence();
      }
    },

    deleteCollection: async (id) => {
      const { workspaceMode, cloudConfig, collections: storeCols } = get();
      if (movingCollections.has(id) || duplicatingCollections.has(id)) {
        return { success: false, error: 'A move or duplicate operation is already in progress for this collection.' };
      }
      const col = storeCols.find((c) => c.id === id);
      if (workspaceMode === 'cloud' && !get().isFeatureEnabled('collection.delete')) {
        void get().refreshFeaturePolicy(true);
        return { success: false, error: 'Collection deletion is disabled or feature policy is unavailable.' };
      }
      if (col) {
        if (!hasScopePermission(cloudConfig.activeScope, 'collection:delete', workspaceMode, cloudConfig.user?.role)) {
          console.warn(`User lacks permission to delete collection "${col.name}"`);
          return { success: false, error: 'You do not have permission to delete this collection.' };
        }
        if (!canModifyCollection(col.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
          console.warn(`User lacks permission to delete collection "${col.name}"`);
          return { success: false, error: 'You do not have permission to delete this collection.' };
        }
      }

      if (!isOfflineOnly && workspaceMode === 'cloud' && isCloudSessionActive(cloudConfig)) {
        const operation = beginAsyncOperation();
        try {
          await deleteScopeCollection(
            cloudConfig.apiUrl,
            cloudConfig.token,
            id,
            cloudConfig.refreshToken,
            operation.controller.signal
          );
          if (!isAsyncOperationCurrent(operation)) return { success: false, error: 'Operation cancelled.' };
          set((state) => {
            const prunedExamples = helpers.pruneExampleTabsState(state, (sel) => sel.collectionId !== id);
            const prunedContainers = helpers.pruneContainerTabsState(
              { ...state, ...prunedExamples },
              (ct) => ct.collectionId !== id,
            );
            return {
              collections: state.collections.filter((c) => c.id !== id),
              ...prunedExamples,
              ...prunedContainers,
              pendingExampleIntents: prunePendingExampleIntentsForTarget(state.pendingExampleIntents, id),
            };
          });
          return { success: true };
        } catch (err) {
          if (err instanceof CloudApiError && err.code === 'FEATURE_DISABLED') {
            void get().refreshFeaturePolicy(true);
          }
          if (!isAsyncOperationCurrent(operation)) return { success: false, error: 'Operation cancelled.' };
          console.error('Failed to delete collection from cloud:', err);
          return { success: false, error: err instanceof Error ? err.message : 'Failed to delete collection.' };
        } finally {
          completeAsyncOperation(operation);
        }
      }
      set((state) => {
        const prunedExamples = helpers.pruneExampleTabsState(state, (sel) => sel.collectionId !== id);
        const prunedContainers = helpers.pruneContainerTabsState(
          { ...state, ...prunedExamples },
          (ct) => ct.collectionId !== id,
        );
        return {
          collections: state.collections.filter((c) => c.id !== id),
          ...prunedExamples,
          ...prunedContainers,
          pendingExampleIntents: prunePendingExampleIntentsForTarget(state.pendingExampleIntents, id),
        };
      });
      return { success: true };
    },

    updateCollectionPermission: async (collectionId, minRole) => {
      const { workspaceMode, cloudConfig, collections: storeCols } = get();
      const col = storeCols.find((c) => c.id === collectionId);
      if (!col) return { success: false, error: 'Collection not found' };

      if (workspaceMode === 'cloud' && cloudConfig.activeScope?.type === 'project') {
        const isProjectAdmin = hasScopePermission(cloudConfig.activeScope, '*', workspaceMode, cloudConfig.user?.role);
        const isProjectMaintainer = hasScopePermission(cloudConfig.activeScope, 'collection:delete', workspaceMode, cloudConfig.user?.role);
        if (!isProjectAdmin && !isProjectMaintainer) {
          return { success: false, error: 'You do not have permission to manage permissions for this collection.' };
        }
        const userRank = getUserScopeRank(workspaceMode, cloudConfig.activeScope, cloudConfig.token, cloudConfig.user);
        const roleRanks: Record<string, number> = { admin: 4, maintainer: 3, contributor: 2, reader: 1 };
        if ((roleRanks[minRole] || 1) > userRank) {
          return { success: false, error: 'You cannot set a minimum role higher than your own role.' };
        }
      }

      if (!isOfflineOnly && workspaceMode === 'cloud' && isCloudSessionActive(cloudConfig) && cloudConfig.activeScope?.type === 'project') {
        const operation = beginAsyncOperation();
        try {
          const updated = await updateScopeCollectionPermission(
            cloudConfig.apiUrl,
            cloudConfig.token,
            collectionId,
            minRole,
            col.version || 1,
            cloudConfig.refreshToken,
            operation.controller.signal
          );
          if (!isAsyncOperationCurrent(operation)) return { success: false, error: 'Operation cancelled.' };
          set((state) => ({
            collections: state.collections.map((c) =>
              c.id === collectionId
                ? {
                  ...c,
                  minRole,
                  version: typeof updated?.version === 'number' ? updated.version : (c.version || 1) + 1,
                  updatedAt: Date.now(),
                }
                : c
            ),
          }));
          return { success: true };
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } catch (err: any) {
          if (!isAsyncOperationCurrent(operation)) return { success: false, error: 'Operation cancelled.' };
          console.error('Failed to update collection permission:', err);
          return { success: false, error: err.message || 'Failed to update collection permission.' };
        } finally {
          completeAsyncOperation(operation);
        }
      }

      set((state) => ({
        collections: state.collections.map((c) =>
          c.id === collectionId ? { ...c, minRole, updatedAt: Date.now() } : c
        ),
      }));
      return { success: true };
    },
    loadCollectionDetails: async (collectionId) => {
      if (isOfflineOnly) {
        return { success: false, error: 'Cloud collections are disabled for this product.' };
      }
      const { workspaceMode, cloudConfig } = get();
      if (workspaceMode !== 'cloud' || !isCloudSessionActive(cloudConfig) || !cloudConfig.activeScope) {
        return { success: false, error: 'Sign in to load cloud collection details.' };
      }
      const operation = beginAsyncOperation();
      try {
        const raw = await fetchCollectionByIdForRuntime(
          cloudConfig.apiUrl,
          cloudConfig.token,
          collectionId,
          cloudConfig.refreshToken,
          operation.controller.signal,
        );
        if (!isAsyncOperationCurrent(operation)) {
          return { success: false, error: 'Session or scope changed.' };
        }
        const currentOwnerKey = cloudCacheOwnerKey(get().cloudConfig, normalizeCloudApiUrl);
        const built = buildCollectionFromDetails(raw);
        set((state) => {
          const exists = state.collections.some((c) => c.id === built.id);
          const nextCollections = exists
            ? state.collections.map((c) => {
              if (c.id !== built.id) return c;
              if (c._syncStatus === 'pending') return c;
              const hydratedItems = preserveHydratedItemExamples(built.items || [], c.items || []);
              return {
                ...preserveCollectionCurrentValues(built, c),
                items: hydratedItems,
                ...(c._needsMoveReconciliation ? { _needsMoveReconciliation: true } : {}),
              };
            })
            : [...state.collections, built];
          const overlaid = overlayPendingExampleIntentsOnCollections(
            nextCollections,
            state.pendingExampleIntents,
            currentOwnerKey,
            state.cloudConfig.activeScope,
          );
          return { collections: overlaid };
        });
        return { success: true, collection: built };
      } catch (err: unknown) {
        if (!isAsyncOperationCurrent(operation)) {
          return { success: false, error: 'Operation cancelled.' };
        }
        return { success: false, error: err instanceof Error ? err.message : 'Failed to load collection details.' };
      } finally {
        completeAsyncOperation(operation);
      }
    },
  };
}
