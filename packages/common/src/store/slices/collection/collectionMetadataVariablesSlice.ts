/**
 * Collection creation, metadata, auth, and variable CRUD/cloud-sync actions.
 *
 * @author Yusuf F. Adiputera
 */

import type { Collection, CollectionItem, EnvironmentVariable } from '../../../types/api';
import { CloudApiError, normalizeCloudApiUrl } from '../../../lib/cloudApi';
import { validateDuplicateName } from '../../../lib/duplicate';
import {
  findCollectionItemById,
  makeCollectionTabId,
  makeFolderTabId,
} from '../../../lib/examples';
import { validateDescriptionSafety } from '../../../lib/markdownRenderer';
import { normalizeCollectionAuth, normalizeItemAuth } from '../../../lib/authHeaders';
import { canModifyCollection, hasScopePermission } from '../../../lib/jwt';
import { cloudCacheOwnerKey } from '../../../workspace/cloudCacheArchive';
import { isCloudSessionActive } from '../../../workspace/cloudSession';
import { getScopeCacheKey } from '../../../workspace/scopeCache';
import { DEFAULT_OFFLINE_WORKSPACE_ID, type ApiStoreState } from '../../storeTypes';
import {
  buildCloudActorCreatePatch,
  buildCloudActorModifyPatch,
  cloneCollectionPreservingAttachments,
  generateId,
  sanitizeVariablesForUpstream,
} from '../../storeHelpers';
import { applyVariableUpdatesToCurrentValues } from '../../../lib/variables';
import type { StoreSliceContext } from '../../sliceContext';

export type CollectionMetadataVariablesSlice = Pick<
  ApiStoreState,
  | 'createCollection'
  | 'createCollectionAsync'
  | 'renameCollection'
  | 'updateCollectionDescription'
  | 'updateCollectionAuth'
  | 'updateFolderAuth'
  | 'addCollectionVariable'
  | 'updateCollectionVariable'
  | 'removeCollectionVariable'
  | 'resetCollectionCurrentValues'
  | 'persistCollectionCurrentValues'
  | 'applyCollectionVariableMutations'
>;

/**
 * Creates the `CollectionMetadataVariablesSlice` store slice bound to the shared slice context.
 *
 * @param ctx Shared store context containing state accessors, clients, refs, and helpers.
 * @return Slice action handlers for this collection sub-domain.
 */
export function createCollectionMetadataVariablesSlice(ctx: StoreSliceContext): CollectionMetadataVariablesSlice {
  const { set, get, isOfflineOnly, cloudClient, refs, collections, helpers } = ctx;
  const {
    batchImportToScope,
    updateScopeCollection,
  } = cloudClient;
  const {
    movingCollections,
    duplicatingCollections,
    pendingReorderBaseSnapshots,
    collectionSaveSyncRevisions,
    collectionVarSyncDebounceTimers,
  } = collections;
  const {
    beginAsyncOperation,
    completeAsyncOperation,
    isAsyncOperationCurrent,
    enqueueCollectionSyncTask,
    queueSavedCollectionSync,
  } = helpers;

  function scheduleCollectionVariablesCloudSync(collectionId: string) {
    if (isOfflineOnly || refs.isStoreDisposed) return;
    if (collectionVarSyncDebounceTimers[collectionId]) {
      clearTimeout(collectionVarSyncDebounceTimers[collectionId]);
      delete collectionVarSyncDebounceTimers[collectionId];
    }

    const revision = (collectionSaveSyncRevisions.get(collectionId) ?? 0) + 1;
    collectionSaveSyncRevisions.set(collectionId, revision);

    collectionVarSyncDebounceTimers[collectionId] = setTimeout(() => {
      delete collectionVarSyncDebounceTimers[collectionId];
      if (refs.isStoreDisposed) return;
      const { workspaceMode, cloudConfig } = get();
      if (workspaceMode !== 'cloud' || !isCloudSessionActive(cloudConfig) || !cloudConfig.activeScope) return;
      const scope = cloudConfig.activeScope;

      void enqueueCollectionSyncTask(collectionId, scope, async (operation, generation) => {
        try {
          const liveState = get();
          if (liveState.workspaceMode !== 'cloud' || !isCloudSessionActive(liveState.cloudConfig)) return;
          const currentCol = liveState.collections.find((c) => c.id === collectionId);
          if (!currentCol || currentCol.isPartial || currentCol._needsMoveReconciliation) return;

          const syncStartedAt = currentCol.updatedAt;
          const liveCloud = liveState.cloudConfig;
          let nextVersion: number | undefined;
          let syncedRemoteCol: Record<string, any> | null = null;

          if (typeof currentCol.version === 'number' && currentCol.version >= 1) {
            const updated = await updateScopeCollection(
              liveCloud.apiUrl,
              liveCloud.token,
              collectionId,
              {
                name: currentCol.name,
                description: currentCol.description || '',
                variables: sanitizeVariablesForUpstream(currentCol.variables || []),
                base_version: currentCol.version,
              },
              liveCloud.refreshToken,
              operation.controller.signal,
            );
            if (updated && typeof updated === 'object') {
              syncedRemoteCol = updated as Record<string, any>;
              if (typeof updated.version === 'number') {
                nextVersion = updated.version;
              }
            }
          } else {
            await batchImportToScope(
              liveCloud.apiUrl,
              liveCloud.token,
              scope,
              [cloneCollectionPreservingAttachments(currentCol)],
              liveCloud.refreshToken,
              operation.controller.signal,
              { includeExamples: false },
            );
          }

          if (
            !isAsyncOperationCurrent(operation) ||
            generation !== refs.collectionSaveSyncGeneration ||
            collectionSaveSyncRevisions.get(collectionId) !== revision ||
            get().cloudConfig.activeScope?.id !== scope.id ||
            get().cloudConfig.activeScope?.type !== scope.type
          ) {
            return;
          }

          const updatedAtMs = syncedRemoteCol?.updated_at ? Date.parse(String(syncedRemoteCol.updated_at)) : NaN;
          set((state) => ({
            collections: state.collections.map((candidate) =>
              candidate.id === collectionId
                ? {
                    ...candidate,
                    ...(typeof nextVersion === 'number' ? { version: nextVersion } : {}),
                    ...(Number.isFinite(updatedAtMs) ? { updatedAt: updatedAtMs } : {}),
                    ...(syncedRemoteCol && 'last_modified_by' in syncedRemoteCol
                      ? {
                          lastModifiedBy: syncedRemoteCol.last_modified_by ?? null,
                          lastModifiedByName: syncedRemoteCol.last_modified_by_name ?? null,
                          lastModifiedByEmail: syncedRemoteCol.last_modified_by_email ?? null,
                          lastModifiedByInactive: Boolean(syncedRemoteCol.last_modified_by_inactive),
                        }
                      : {}),
                    _syncStatus: candidate.updatedAt > syncStartedAt ? 'pending' : 'synced',
                  }
                : candidate,
            ),
          }));
        } catch (err: unknown) {
          if (
            operation.controller.signal.aborted ||
            !isAsyncOperationCurrent(operation) ||
            generation !== refs.collectionSaveSyncGeneration ||
            collectionSaveSyncRevisions.get(collectionId) !== revision
          ) {
            return;
          }
          const message =
            err instanceof CloudApiError && err.status === 409
              ? 'Collection variables conflict with a newer server version. Sync to resolve.'
              : err instanceof Error
                ? err.message
                : 'Failed to sync collection variables to cloud';
          set((state) => ({
            collections: state.collections.map((candidate) =>
              candidate.id === collectionId ? { ...candidate, _syncStatus: 'pending' } : candidate,
            ),
            syncStatus: 'error',
            syncError: message,
          }));
        }
      });
    }, 800);
  }

  return {
    createCollection: (name, description = '') => {
      const { workspaceMode, cloudConfig } = get();
      if (workspaceMode === 'cloud' && cloudConfig.activeScope?.type === 'project') {
        if (!hasScopePermission(cloudConfig.activeScope, 'collection:write', workspaceMode, cloudConfig.user?.role)) {
          console.warn('Insufficient permissions to create collection in project scope');
          return '';
        }
      }

      const isCloud = workspaceMode === 'cloud';
      const newCol: Collection = {
        id: generateId(),
        name: name.trim() || 'New Collection',
        description: description.trim(),
        variables: [],
        items: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        ...(isCloud ? buildCloudActorCreatePatch(cloudConfig.user) : {}),
        _origin: isCloud ? 'cloud' : 'offline',
        _syncStatus: isCloud ? 'pending' : 'synced',
      };
      set((state) => ({
        collections: [newCol, ...state.collections],
      }));

      if (!isOfflineOnly && isCloud && isCloudSessionActive(cloudConfig) && cloudConfig.activeScope) {
        const revision = (collectionSaveSyncRevisions.get(newCol.id) ?? 0) + 1;
        collectionSaveSyncRevisions.set(newCol.id, revision);
        queueSavedCollectionSync(
          cloneCollectionPreservingAttachments(newCol),
          cloudConfig.activeScope,
          cloudConfig,
          revision,
          get,
          set,
          'Failed to sync created collection to cloud',
        );
      }

      return newCol.id;
    },

    createCollectionAsync: async (name, description = '') => {
      const { workspaceMode, cloudConfig, activeOfflineWorkspaceId } = get();
      if (!hasScopePermission(cloudConfig.activeScope, 'collection:write', workspaceMode, cloudConfig.user?.role)) {
        return { success: false, error: 'Write permission in the active workspace is required to create a collection.' };
      }

      let validatedName: string;
      try {
        validatedName = validateDuplicateName(name, 'Collection name');
      } catch (err: unknown) {
        return { success: false, error: err instanceof Error ? err.message : 'Invalid collection name.' };
      }

      const isCloud = workspaceMode === 'cloud';
      const now = Date.now();
      const newCol: Collection = {
        id: generateId(),
        name: validatedName,
        description: description.trim(),
        variables: [],
        items: [],
        createdAt: now,
        updatedAt: now,
        _origin: isCloud ? 'cloud' : 'offline',
        _syncStatus: 'synced',
        ...(isCloud ? { version: 1, minRole: 'reader' as const, isPartial: false, ...buildCloudActorCreatePatch(cloudConfig.user) } : {}),
      };

      if (!isCloud) {
        const capturedOfflineWsId = activeOfflineWorkspaceId || DEFAULT_OFFLINE_WORKSPACE_ID;
        set((state) => {
          const nextCollections = [newCol, ...state.collections];
          return {
            collections: nextCollections,
            offlineWorkspaces: (state.offlineWorkspaces || []).map((w) =>
              w.id === capturedOfflineWsId ? { ...w, updatedAt: Date.now() } : w,
            ),
          };
        });
        try {
          await get().persistStoreState();
          return { success: true, collectionId: newCol.id };
        } catch {
          set((state) => {
            const isTargetActive =
              state.workspaceMode === 'offline' &&
              (state.activeOfflineWorkspaceId || DEFAULT_OFFLINE_WORKSPACE_ID) === capturedOfflineWsId;
            const prevCache = state.offlineScopeCache || {};
            const cachedEntry = prevCache[capturedOfflineWsId];
            const nextOfflineCache = cachedEntry
              ? {
                ...prevCache,
                [capturedOfflineWsId]: {
                  ...cachedEntry,
                  collections: (cachedEntry.collections || []).filter((c) => c.id !== newCol.id),
                },
              }
              : prevCache;
            const nextOfflineWorkspaces = (state.offlineWorkspaces || []).map((w) => {
              if (w.id !== capturedOfflineWsId) return w;
              const wsWithCols = w as typeof w & { collections?: Collection[] };
              if (!Array.isArray(wsWithCols.collections)) return w;
              return {
                ...w,
                collections: wsWithCols.collections.filter((c) => c.id !== newCol.id),
              };
            });
            return {
              ...(isTargetActive
                ? { collections: state.collections.filter((c) => c.id !== newCol.id) }
                : {}),
              offlineScopeCache: nextOfflineCache,
              offlineWorkspaces: nextOfflineWorkspaces,
            };
          });
          return { success: false, error: 'Failed to persist new collection.' };
        }
      }

      if (isOfflineOnly || !isCloudSessionActive(cloudConfig) || !cloudConfig.activeScope) {
        return { success: false, error: 'Cloud session required to create a cloud collection.' };
      }
      if (refs.activePullOperation && isAsyncOperationCurrent(refs.activePullOperation)) {
        return { success: false, error: 'Wait for workspace sync to finish before creating a collection.' };
      }

      const capturedSessionGen = refs.cloudSessionGeneration;
      const currentOwnerKey = cloudCacheOwnerKey(cloudConfig, normalizeCloudApiUrl);
      const operation = beginAsyncOperation();
      try {
        await batchImportToScope(
          cloudConfig.apiUrl,
          cloudConfig.token,
          cloudConfig.activeScope,
          [newCol],
          cloudConfig.refreshToken,
          operation.controller.signal,
        );
        if (
          !isAsyncOperationCurrent(operation) ||
          refs.isStoreDisposed ||
          refs.cloudSessionGeneration !== capturedSessionGen ||
          cloudCacheOwnerKey(get().cloudConfig, normalizeCloudApiUrl) !== currentOwnerKey
        ) {
          return { success: false, error: 'Session or workspace changed before creation finished.' };
        }

        const scopeKey = getScopeCacheKey(cloudConfig.activeScope);
        set((state) => {
          const nextCollections = [newCol, ...state.collections];
          const prevScopeCache = state.scopeCache || {};
          const existingScopeEntry = prevScopeCache[scopeKey];
          const nextScopeCache = existingScopeEntry
            ? {
              ...prevScopeCache,
              [scopeKey]: { ...existingScopeEntry, collections: nextCollections, lastSyncedAt: Date.now() },
            }
            : prevScopeCache;
          return {
            collections: nextCollections,
            scopeCache: nextScopeCache,
          };
        });
        return { success: true, collectionId: newCol.id };
      } catch (err: unknown) {
        if (operation.controller.signal.aborted || !isAsyncOperationCurrent(operation)) {
          return { success: false, error: 'Collection creation cancelled.' };
        }
        return { success: false, error: err instanceof Error ? err.message : 'Failed to create collection in cloud.' };
      } finally {
        completeAsyncOperation(operation);
      }
    },

    renameCollection: (id, name) => {
      const trimmed = name.trim();
      if (!trimmed) return;

      const { workspaceMode, cloudConfig, collections: storeCols } = get();
      if (movingCollections.has(id) || duplicatingCollections.has(id)) {
        set({ syncError: 'Wait for the collection move or duplicate to finish before renaming.' });
        return;
      }
      const col = storeCols.find((c) => c.id === id);
      if (col?._needsMoveReconciliation || col?.isPartial) {
        set({
          syncError: col?.isPartial
            ? 'Wait for collection details to finish loading before renaming.'
            : 'Sync the workspace to confirm the previous move before renaming.',
        });
        return;
      }
      if (col) {
        if (!canModifyCollection(col.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
          console.warn(`User lacks permission to rename collection "${col.name}"`);
          return;
        }
      }

      const shouldSync = !isOfflineOnly && workspaceMode === 'cloud' && isCloudSessionActive(cloudConfig) && Boolean(cloudConfig.activeScope);

      if (shouldSync) {
        pendingReorderBaseSnapshots.delete(id);
      }

      const actorPatch = shouldSync ? buildCloudActorModifyPatch(cloudConfig.user) : {};
      set((state) => ({
        collections: state.collections.map((c) => {
          if (c.id !== id) return c;
          return {
            ...c,
            name: trimmed,
            updatedAt: Date.now(),
            ...actorPatch,
            ...(shouldSync ? { _syncStatus: 'pending' as const } : {}),
          };
        }),
      }));

      const updatedCols = get().collections;
      if (shouldSync && cloudConfig.activeScope) {
        const updatedCol = updatedCols.find((c) => c.id === id);
        if (updatedCol) {
          const revision = (collectionSaveSyncRevisions.get(id) ?? 0) + 1;
          collectionSaveSyncRevisions.set(id, revision);
          queueSavedCollectionSync(
            cloneCollectionPreservingAttachments(updatedCol),
            cloudConfig.activeScope,
            cloudConfig,
            revision,
            get,
            set,
            'Failed to sync renamed collection to cloud',
          );
        }
      }
    },

    updateCollectionDescription: (collectionId, rawDescription) => {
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
        const error = col.isPartial
          ? 'Wait for collection details to finish loading before updating description.'
          : 'Sync the workspace to confirm the previous move before updating description.';
        set({ syncError: error });
        return { success: false, error };
      }
      if (!canModifyCollection(col.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
        return { success: false, error: `Collection "${col.name}" is read-only.` };
      }

      const shouldSync = !isOfflineOnly && workspaceMode === 'cloud' && isCloudSessionActive(cloudConfig) && Boolean(cloudConfig.activeScope);
      if (shouldSync) {
        pendingReorderBaseSnapshots.delete(collectionId);
      }

      const tabId = makeCollectionTabId(collectionId);
      const actorPatch = shouldSync ? buildCloudActorModifyPatch(cloudConfig.user) : {};
      set((state) => {
        const nextDrafts = { ...(state.containerDescriptionDrafts || {}) };
        delete nextDrafts[tabId];
        return {
          collections: state.collections.map((c) => {
            if (c.id !== collectionId) return c;
            return {
              ...c,
              description: safety.normalized,
              updatedAt: Date.now(),
              ...actorPatch,
              ...(shouldSync ? { _syncStatus: 'pending' as const } : {}),
            };
          }),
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
            'Failed to sync collection description to cloud',
          );
        }
      }
      return { success: true };
    },

    updateCollectionAuth: (collectionId, rawAuth) => {
      const { workspaceMode, cloudConfig, collections: storeCols } = get();
      if (movingCollections.has(collectionId) || duplicatingCollections.has(collectionId)) {
        const error = 'Wait for the collection move or duplicate to finish before updating authorization.';
        set({ syncError: error });
        return { success: false, error };
      }
      const col = storeCols.find((c) => c.id === collectionId);
      if (!col) {
        return { success: false, error: 'Collection not found.' };
      }
      if (col._needsMoveReconciliation || col.isPartial) {
        const error = col.isPartial
          ? 'Wait for collection details to finish loading before updating authorization.'
          : 'Sync the workspace to confirm the previous move before updating authorization.';
        set({ syncError: error });
        return { success: false, error };
      }
      if (!canModifyCollection(col.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
        return { success: false, error: `Collection "${col.name}" is read-only.` };
      }

      const normalizedAuth = normalizeCollectionAuth(rawAuth);
      const shouldSync = !isOfflineOnly && workspaceMode === 'cloud' && isCloudSessionActive(cloudConfig) && Boolean(cloudConfig.activeScope);
      if (shouldSync) {
        pendingReorderBaseSnapshots.delete(collectionId);
      }

      const tabId = makeCollectionTabId(collectionId);
      const actorPatch = shouldSync ? buildCloudActorModifyPatch(cloudConfig.user) : {};
      set((state) => {
        const nextAuthDrafts = { ...(state.containerAuthDrafts || {}) };
        delete nextAuthDrafts[tabId];
        return {
          collections: state.collections.map((c) => {
            if (c.id !== collectionId) return c;
            return {
              ...c,
              auth: normalizedAuth,
              updatedAt: Date.now(),
              ...actorPatch,
              ...(shouldSync ? { _syncStatus: 'pending' as const } : {}),
            };
          }),
          containerAuthDrafts: nextAuthDrafts,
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
            'Failed to sync collection authorization to cloud',
          );
        }
      }
      return { success: true };
    },

    updateFolderAuth: (collectionId, folderId, rawAuth) => {
      const { workspaceMode, cloudConfig, collections: storeCols } = get();
      if (movingCollections.has(collectionId) || duplicatingCollections.has(collectionId)) {
        const error = 'Wait for the collection move or duplicate to finish before updating folder authorization.';
        set({ syncError: error });
        return { success: false, error };
      }
      const col = storeCols.find((c) => c.id === collectionId);
      if (!col) {
        return { success: false, error: 'Collection not found.' };
      }
      if (col._needsMoveReconciliation || col.isPartial) {
        const error = col.isPartial
          ? 'Wait for collection details to finish loading before updating folder authorization.'
          : 'Sync the workspace to confirm the previous move before updating folder authorization.';
        set({ syncError: error });
        return { success: false, error };
      }
      if (!canModifyCollection(col.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
        return { success: false, error: `Collection "${col.name}" is read-only.` };
      }

      const targetItem = findCollectionItemById(col.items, folderId);
      if (!targetItem || targetItem.type !== 'folder') {
        return { success: false, error: 'Folder not found.' };
      }

      const normalizedAuth = normalizeItemAuth(rawAuth, 'inherit');
      const shouldSync = !isOfflineOnly && workspaceMode === 'cloud' && isCloudSessionActive(cloudConfig) && Boolean(cloudConfig.activeScope);
      if (shouldSync) {
        pendingReorderBaseSnapshots.delete(collectionId);
      }

      const folderTabId = makeFolderTabId(collectionId, folderId);
      const now = Date.now();
      const actorPatch = shouldSync ? buildCloudActorModifyPatch(cloudConfig.user) : {};
      set((state) => {
        const updateItems = (items: CollectionItem[]): CollectionItem[] =>
          items.map((item) => {
            if (item.id === folderId && item.type === 'folder') {
              return {
                ...item,
                auth: normalizedAuth,
                updatedAt: now,
                ...actorPatch,
              };
            }
            if (item.type === 'folder' && item.items) {
              return { ...item, items: updateItems(item.items) };
            }
            return item;
          });

        const nextAuthDrafts = { ...(state.containerAuthDrafts || {}) };
        delete nextAuthDrafts[folderTabId];

        return {
          collections: state.collections.map((c) => {
            if (c.id !== collectionId) return c;
            return {
              ...c,
              items: updateItems(c.items),
              updatedAt: now,
              ...actorPatch,
              ...(shouldSync ? { _syncStatus: 'pending' as const } : {}),
            };
          }),
          containerAuthDrafts: nextAuthDrafts,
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
            'Failed to sync folder authorization to cloud',
          );
        }
      }
      return { success: true };
    },

    addCollectionVariable: (collectionId) => {
      const { workspaceMode, cloudConfig, collections: storeCols } = get();
      if (movingCollections.has(collectionId) || duplicatingCollections.has(collectionId)) {
        return;
      }
      const col = storeCols.find((c) => c.id === collectionId);
      if (!col || col._needsMoveReconciliation || col.isPartial) return;
      if (!canModifyCollection(col.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
        console.warn(`User lacks permission to modify variables in collection "${col.name}"`);
        return;
      }

      const shouldSync =
        !isOfflineOnly &&
        workspaceMode === 'cloud' &&
        isCloudSessionActive(cloudConfig) &&
        Boolean(cloudConfig.activeScope);
      if (shouldSync) {
        pendingReorderBaseSnapshots.delete(collectionId);
      }

      const newVar: EnvironmentVariable = {
        id: generateId(),
        key: '',
        value: '',
        initialValue: '',
        currentValue: '',
        enabled: true,
      };
      set((state) => ({
        collections: state.collections.map((c) =>
          c.id === collectionId
            ? {
                ...c,
                ...(shouldSync ? { _syncStatus: 'pending' as const } : {}),
                variables: [...(c.variables || []), newVar],
                updatedAt: Date.now(),
              }
            : c,
        ),
      }));

      if (shouldSync) {
        scheduleCollectionVariablesCloudSync(collectionId);
      }
    },

    updateCollectionVariable: (collectionId, varId, updates) => {
      const updateKeys = Object.keys(updates);
      const isOnlyCurrentValue = updateKeys.length === 1 && updateKeys[0] === 'currentValue';
      const { workspaceMode, cloudConfig, collections: storeCols } = get();
      const col = storeCols.find((c) => c.id === collectionId);
      if (!col) return;

      if (!isOnlyCurrentValue) {
        if (movingCollections.has(collectionId) || duplicatingCollections.has(collectionId)) return;
        if (col._needsMoveReconciliation || col.isPartial) return;
        if (!canModifyCollection(col.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
          console.warn(`User lacks permission to modify variables in collection "${col.name}"`);
          return;
        }
      }

      const shouldSync =
        !isOnlyCurrentValue &&
        !isOfflineOnly &&
        workspaceMode === 'cloud' &&
        isCloudSessionActive(cloudConfig) &&
        Boolean(cloudConfig.activeScope);
      if (shouldSync) {
        pendingReorderBaseSnapshots.delete(collectionId);
      }

      set((state) => ({
        collections: state.collections.map((c) => {
          if (c.id !== collectionId) return c;
          return {
            ...c,
            ...(shouldSync ? { _syncStatus: 'pending' as const } : {}),
            variables: (c.variables || []).map((v) => {
              if (v.id !== varId) return v;
              const next = { ...v, ...updates };
              if (updates.initialValue !== undefined) {
                next.value = updates.initialValue;
              }
              return next;
            }),
            updatedAt: Date.now(),
          };
        }),
      }));

      if (shouldSync) {
        scheduleCollectionVariablesCloudSync(collectionId);
      }
    },

    removeCollectionVariable: (collectionId, varId) => {
      const { workspaceMode, cloudConfig, collections: storeCols } = get();
      if (movingCollections.has(collectionId) || duplicatingCollections.has(collectionId)) return;
      const col = storeCols.find((c) => c.id === collectionId);
      if (!col || col._needsMoveReconciliation || col.isPartial) return;
      if (!canModifyCollection(col.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
        console.warn(`User lacks permission to modify variables in collection "${col.name}"`);
        return;
      }

      const shouldSync =
        !isOfflineOnly &&
        workspaceMode === 'cloud' &&
        isCloudSessionActive(cloudConfig) &&
        Boolean(cloudConfig.activeScope);
      if (shouldSync) {
        pendingReorderBaseSnapshots.delete(collectionId);
      }

      set((state) => ({
        collections: state.collections.map((c) =>
          c.id === collectionId
            ? {
                ...c,
                ...(shouldSync ? { _syncStatus: 'pending' as const } : {}),
                variables: (c.variables || []).filter((v) => v.id !== varId),
                updatedAt: Date.now(),
              }
            : c,
        ),
      }));

      if (shouldSync) {
        scheduleCollectionVariablesCloudSync(collectionId);
      }
    },

    resetCollectionCurrentValues: (collectionId) => {
      set((state) => ({
        collections: state.collections.map((c) => {
          if (c.id !== collectionId) return c;
          return {
            ...c,
            variables: (c.variables || []).map((v) => ({
              ...v,
              currentValue: v.initialValue ?? v.value ?? '',
            })),
            updatedAt: Date.now(),
          };
        }),
      }));
    },

    persistCollectionCurrentValues: (collectionId) => {
      const { workspaceMode, cloudConfig, collections: storeCols } = get();
      if (movingCollections.has(collectionId) || duplicatingCollections.has(collectionId)) return;
      const col = storeCols.find((c) => c.id === collectionId);
      if (!col || col._needsMoveReconciliation || col.isPartial) return;
      if (!canModifyCollection(col.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
        console.warn(`User lacks permission to modify variables in collection "${col.name}"`);
        return;
      }

      const shouldSync =
        !isOfflineOnly &&
        workspaceMode === 'cloud' &&
        isCloudSessionActive(cloudConfig) &&
        Boolean(cloudConfig.activeScope);
      if (shouldSync) {
        pendingReorderBaseSnapshots.delete(collectionId);
      }

      set((state) => ({
        collections: state.collections.map((c) => {
          if (c.id !== collectionId) return c;
          return {
            ...c,
            ...(shouldSync ? { _syncStatus: 'pending' as const } : {}),
            variables: (c.variables || []).map((v) => {
              const effective = v.currentValue ?? v.initialValue ?? v.value ?? '';
              return {
                ...v,
                initialValue: effective,
                value: effective,
              };
            }),
            updatedAt: Date.now(),
          };
        }),
      }));

      if (shouldSync) {
        scheduleCollectionVariablesCloudSync(collectionId);
      }
    },

    applyCollectionVariableMutations: (collectionId, updates, unsetKeys = []) => {
      if (!collectionId) return [];
      const hasUpdates = Object.keys(updates).length > 0;
      const hasUnsets = unsetKeys.length > 0;
      if (!hasUpdates && !hasUnsets) return [];

      let changedKeys: string[] = [];
      set((state) => ({
        collections: state.collections.map((col) => {
          if (col.id !== collectionId) return col;
          const res = applyVariableUpdatesToCurrentValues(col.variables, updates, unsetKeys, generateId);
          changedKeys = res.changedKeys;
          if (changedKeys.length === 0) return col;
          return {
            ...col,
            variables: res.variables,
            updatedAt: Date.now(),
          };
        }),
      }));
      return changedKeys;
    },
  };
}
