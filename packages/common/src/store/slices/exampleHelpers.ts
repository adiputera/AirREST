import type {
  ActiveScope,
  AuthConfig,
  Collection,
  OpenContainerTab,
  PendingExampleIntent,
  SavedExample,
  SavedExampleSummary,
} from '../../types/api';
import { CloudApiError, normalizeCloudApiUrl } from '../../lib/cloudApi';
import {
  applyServerItemToLocalItem,
  findCollectionItemById,
  getExampleUtf8ByteLength,
  MAX_SAVED_EXAMPLES_PER_ITEM,
  MAX_SAVED_EXAMPLES_TOTAL_BYTES_PER_ITEM,
  syncVisualTabOrder,
  updateCollectionItemById,
} from '../../lib/examples';
import { cloudCacheOwnerKey } from '../../workspace/cloudCacheArchive';
import { hasServerCapability } from '../../lib/serverCapabilities';
import { getScopeCacheKey } from '../../workspace/scopeCache';
import type { ApiStoreState, SavedExampleActionResult, SelectedSavedExample } from '../storeTypes';
import {
  FEATURE_POLICY_TTL_MS,
  withoutPendingExampleIntent,
} from '../storeHelpers';
import type { StoreSliceContext } from '../sliceContext';

export function registerExampleHelpers(ctx: StoreSliceContext): void {
  const { set, get, isOfflineOnly, cloudClient, refs, collections, helpers } = ctx;
  const { patchScopeItemExamples, fetchScopeItem } = cloudClient;
  const { inFlightExampleOperations } = collections;
  const { beginAsyncOperation, completeAsyncOperation, flushStorePersistence } = helpers;

  const isSelectedExampleStillPresent = (
    cols: Collection[],
    selection: SelectedSavedExample | null | undefined,
  ): boolean => {
    if (!selection) return false;
    const col = cols.find((c) => c.id === selection.collectionId);
    if (!col) return false;
    const item = findCollectionItemById(col.items, selection.itemId);
    if (!item || item.type !== 'request') return false;
    const inExamples = Array.isArray(item.examples)
      && item.examples.some((ex) => ex.id === selection.exampleId);
    const inSummaries = Array.isArray(item.exampleSummaries)
      && item.exampleSummaries.some((s) => s.id === selection.exampleId);
    return inExamples || inSummaries;
  };

  const pruneExampleTabsState = (
    state: Pick<ApiStoreState, 'openExampleTabs' | 'openPerformanceTabs' | 'openContainerTabs' | 'selectedExample' | 'tabOrder' | 'tabs'>,
    shouldKeep: (selection: SelectedSavedExample) => boolean,
  ): Pick<ApiStoreState, 'openExampleTabs' | 'selectedExample' | 'tabOrder'> => {
    const nextExampleTabs = (state.openExampleTabs || []).filter((ex) => shouldKeep(ex));
    const nextSelected = state.selectedExample && shouldKeep(state.selectedExample)
      ? state.selectedExample
      : null;
    return {
      openExampleTabs: nextExampleTabs,
      selectedExample: nextSelected,
      tabOrder: syncVisualTabOrder(state.tabs, nextExampleTabs, state.tabOrder, state.openPerformanceTabs, state.openContainerTabs),
    };
  };

  const pruneContainerTabsState = (
    state: Pick<
      ApiStoreState,
      | 'openExampleTabs'
      | 'openPerformanceTabs'
      | 'openContainerTabs'
      | 'selectedContainerTabId'
      | 'containerDescriptionDrafts'
      | 'containerAuthDrafts'
      | 'containerActiveSectionById'
      | 'tabOrder'
      | 'tabs'
    >,
    shouldKeep: (containerTab: OpenContainerTab) => boolean,
  ): Pick<
    ApiStoreState,
    | 'openContainerTabs'
    | 'selectedContainerTabId'
    | 'containerDescriptionDrafts'
    | 'containerAuthDrafts'
    | 'containerActiveSectionById'
    | 'tabOrder'
  > => {
    const nextContainerTabs = (state.openContainerTabs || []).filter((tab) => shouldKeep(tab));
    const keptIds = new Set(nextContainerTabs.map((tab) => tab.id));
    const nextSelected =
      state.selectedContainerTabId && keptIds.has(state.selectedContainerTabId)
        ? state.selectedContainerTabId
        : null;
    const nextDrafts: Record<string, string> = {};
    for (const [id, draft] of Object.entries(state.containerDescriptionDrafts || {})) {
      if (keptIds.has(id)) nextDrafts[id] = draft;
    }
    const nextAuthDrafts: Record<string, AuthConfig> = {};
    for (const [id, draft] of Object.entries(state.containerAuthDrafts || {})) {
      if (keptIds.has(id)) nextAuthDrafts[id] = draft;
    }
    const nextSections: Record<string, 'description' | 'requests' | 'variables' | 'auth'> = {};
    for (const [id, section] of Object.entries(state.containerActiveSectionById || {})) {
      if (keptIds.has(id)) nextSections[id] = section;
    }
    return {
      openContainerTabs: nextContainerTabs,
      selectedContainerTabId: nextSelected,
      containerDescriptionDrafts: nextDrafts,
      containerAuthDrafts: nextAuthDrafts,
      containerActiveSectionById: nextSections,
      tabOrder: syncVisualTabOrder(
        state.tabs,
        state.openExampleTabs,
        state.tabOrder,
        state.openPerformanceTabs,
        nextContainerTabs,
      ),
    };
  };

  const ensureSavedExamplesCapability = async (forceCloudCheck = false): Promise<boolean> => {
    const live = get();
    if (isOfflineOnly) return false;
    if (!forceCloudCheck && live.workspaceMode !== 'cloud') return true;
    const isFresh =
      live.featurePolicyStatus === 'ready' &&
      live.featurePolicyFetchedAt !== null &&
      Date.now() - live.featurePolicyFetchedAt < FEATURE_POLICY_TTL_MS;
    let policy = live.featurePolicy;
    if (!isFresh || !hasServerCapability(policy?.capabilities, 'saved_examples')) {
      policy = await live.refreshFeaturePolicy(true);
    }
    return hasServerCapability(policy?.capabilities, 'saved_examples');
  };

  const applyServerItemToCollectionsList = (
    cols: Collection[],
    collectionId: string,
    itemId: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    serverItem: any,
  ): Collection[] =>
    cols.map((col) => {
      if (col.id !== collectionId) return col;
      const updated = updateCollectionItemById(col.items || [], itemId, (item) =>
        applyServerItemToLocalItem(item, serverItem),
      );
      return updated.found ? { ...col, items: updated.items } : col;
    });

  const commitServerItemToStore = (
    collectionId: string,
    itemId: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    serverItem: any,
    targetScope?: ActiveScope,
    intentToRemove?: string,
  ) => {
    set((state) => {
      const nextIntents = intentToRemove
        ? withoutPendingExampleIntent(state.pendingExampleIntents, intentToRemove)
        : state.pendingExampleIntents;
      const isSameScope =
        !targetScope ||
        (state.workspaceMode === 'cloud' &&
          state.cloudConfig.activeScope?.id === targetScope.id &&
          state.cloudConfig.activeScope?.type === targetScope.type);
      if (isSameScope) {
        const nextCollections = applyServerItemToCollectionsList(
          state.collections,
          collectionId,
          itemId,
          serverItem,
        );
        return {
          collections: nextCollections,
          pendingExampleIntents: nextIntents,
          ...pruneExampleTabsState(state, (sel) => isSelectedExampleStillPresent(nextCollections, sel)),
        };
      }
      if (targetScope) {
        const scopeKey = getScopeCacheKey(targetScope);
        const entry = state.scopeCache?.[scopeKey];
        if (entry) {
          return {
            scopeCache: {
              ...(state.scopeCache || {}),
              [scopeKey]: {
                ...entry,
                collections: applyServerItemToCollectionsList(
                  entry.collections || [],
                  collectionId,
                  itemId,
                  serverItem,
                ),
              },
            },
            pendingExampleIntents: nextIntents,
          };
        }
      }
      return { pendingExampleIntents: nextIntents };
    });
  };

  const executeExampleIntent = async (
    intent: PendingExampleIntent,
    opts?: {
      preMutationCollections?: Collection[];
      apiUrl?: string;
      token?: string;
      refreshToken?: string;
      signal?: AbortSignal;
    },
  ): Promise<SavedExampleActionResult> => {
    if (inFlightExampleOperations.has(intent.operationId)) {
      return {
        success: false,
        reconcilePending: true,
        error: 'Saved example operation is already in progress.',
      };
    }
    inFlightExampleOperations.add(intent.operationId);
    const capturedSessionGen = refs.cloudSessionGeneration;
    const operation = opts?.signal ? null : beginAsyncOperation();
    const signal = opts?.signal || operation?.controller.signal;
    let currentBaseVersion = intent.baseVersion ?? 1;
    const currentBaseExampleRev = intent.baseExampleRevision ?? 1;

    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const liveConfig = get().cloudConfig;
        const apiUrl = opts?.apiUrl || liveConfig.apiUrl;
        const token = opts?.token || liveConfig.token;
        const refreshToken = opts?.refreshToken ?? liveConfig.refreshToken;
        const currentOwnerKey = cloudCacheOwnerKey(liveConfig, normalizeCloudApiUrl);

        if (
          refs.isStoreDisposed ||
          refs.cloudSessionGeneration !== capturedSessionGen ||
          (intent.ownerKey !== null && currentOwnerKey !== intent.ownerKey)
        ) {
          return { success: false, error: 'Session or workspace changed before sync completed.' };
        }

        try {
          const serverItem = await patchScopeItemExamples(
            apiUrl,
            token,
            intent.itemId,
            {
              operation_id: intent.operationId,
              op: intent.op,
              base_version: currentBaseVersion,
              ...(intent.op === 'add' ? { example: intent.example } : {}),
              ...(intent.op === 'rename'
                ? {
                  example_id: intent.exampleId,
                  base_example_revision: currentBaseExampleRev,
                  name: intent.name,
                }
                : {}),
              ...(intent.op === 'delete'
                ? {
                  example_id: intent.exampleId,
                  base_example_revision: currentBaseExampleRev,
                }
                : {}),
            },
            refreshToken,
            signal,
          );

          if (
            refs.isStoreDisposed ||
            refs.cloudSessionGeneration !== capturedSessionGen ||
            (intent.ownerKey !== null &&
              cloudCacheOwnerKey(get().cloudConfig, normalizeCloudApiUrl) !== intent.ownerKey)
          ) {
            return { success: false, error: 'Session changed before response could be applied.' };
          }

          commitServerItemToStore(
            intent.collectionId,
            intent.itemId,
            serverItem,
            intent.targetScope,
            intent.operationId,
          );
          await flushStorePersistence().catch(() => undefined);
          const matched = Array.isArray(serverItem?.examples)
            ? serverItem.examples.find((ex: SavedExample) => ex.id === intent.exampleId)
            : intent.example;
          return { success: true, example: matched };
        } catch (err: unknown) {
          if (signal?.aborted || refs.isStoreDisposed || refs.cloudSessionGeneration !== capturedSessionGen) {
            return { success: false, error: 'Operation cancelled.' };
          }

          if (err instanceof CloudApiError && err.status === 409 && attempt < 3) {
            try {
              const latest = await fetchScopeItem(
                apiUrl,
                token,
                intent.itemId,
                refreshToken,
                signal,
              );
              if (refs.isStoreDisposed || refs.cloudSessionGeneration !== capturedSessionGen) {
                return { success: false, error: 'Operation cancelled.' };
              }
              const latestExamples: SavedExample[] = Array.isArray(latest?.examples) ? latest.examples : [];
              const latestSummaries: SavedExampleSummary[] = Array.isArray(latest?.example_summaries)
                ? latest.example_summaries
                : [];

              if (intent.op === 'add') {
                if (latestExamples.some((ex) => ex.id === intent.exampleId)) {
                  commitServerItemToStore(intent.collectionId, intent.itemId, latest, intent.targetScope, intent.operationId);
                  await flushStorePersistence().catch(() => undefined);
                  return { success: true, example: latestExamples.find((ex) => ex.id === intent.exampleId) || intent.example };
                }
                const totalBytes =
                  latestExamples.reduce((sum, ex) => sum + getExampleUtf8ByteLength(JSON.stringify(ex)), 0) +
                  (intent.example ? getExampleUtf8ByteLength(JSON.stringify(intent.example)) : 0);
                if (
                  latestExamples.length >= MAX_SAVED_EXAMPLES_PER_ITEM ||
                  totalBytes > MAX_SAVED_EXAMPLES_TOTAL_BYTES_PER_ITEM
                ) {
                  commitServerItemToStore(intent.collectionId, intent.itemId, latest, intent.targetScope, intent.operationId);
                  await flushStorePersistence().catch(() => undefined);
                  return {
                    success: false,
                    error: 'Saved example limit reached on server item.',
                    code: 'LIMIT_EXCEEDED',
                  };
                }
                currentBaseVersion = typeof latest?.version === 'number' ? latest.version : currentBaseVersion;
                continue;
              }

              const targetSummaryOrExample =
                latestExamples.find((ex) => ex.id === intent.exampleId) ||
                latestSummaries.find((s) => s.id === intent.exampleId);

              if (intent.op === 'delete' && !targetSummaryOrExample) {
                commitServerItemToStore(intent.collectionId, intent.itemId, latest, intent.targetScope, intent.operationId);
                await flushStorePersistence().catch(() => undefined);
                return { success: true };
              }

              if (
                !targetSummaryOrExample ||
                (typeof targetSummaryOrExample.revision === 'number' &&
                  targetSummaryOrExample.revision !== currentBaseExampleRev)
              ) {
                commitServerItemToStore(intent.collectionId, intent.itemId, latest, intent.targetScope, intent.operationId);
                await flushStorePersistence().catch(() => undefined);
                return {
                  success: false,
                  error:
                    intent.op === 'rename'
                      ? 'This saved example was modified or deleted on the server.'
                      : 'This saved example was modified on the server before deletion.',
                  code: 'CONFLICT',
                };
              }

              currentBaseVersion = typeof latest?.version === 'number' ? latest.version : currentBaseVersion;
              continue;
            } catch (fetchErr: unknown) {
              if (fetchErr instanceof CloudApiError && (fetchErr.status === 403 || fetchErr.status === 404)) {
                set((state) => {
                  const isSameScope =
                    !intent.targetScope ||
                    (state.workspaceMode === 'cloud' &&
                      state.cloudConfig.activeScope?.id === intent.targetScope.id &&
                      state.cloudConfig.activeScope?.type === intent.targetScope.type);
                  const preCol = opts?.preMutationCollections?.find((c) => c.id === intent.collectionId);
                  const preItem = preCol ? findCollectionItemById(preCol.items, intent.itemId) : undefined;
                  const revertedCollections =
                    isSameScope && preItem
                      ? state.collections.map((c) => {
                        if (c.id !== intent.collectionId) return c;
                        const res = updateCollectionItemById(c.items || [], intent.itemId, (cur) => ({
                          ...cur,
                          ...(preItem.examples ? { examples: preItem.examples } : { examples: undefined }),
                          ...(preItem.exampleSummaries ? { exampleSummaries: preItem.exampleSummaries } : { exampleSummaries: undefined }),
                          exampleCount: preItem.exampleCount,
                          examplesLoaded: preItem.examplesLoaded,
                          exampleSummariesTruncated: preItem.exampleSummariesTruncated,
                        }));
                        return res.found ? { ...c, items: res.items } : c;
                      })
                      : state.collections;
                  return {
                    pendingExampleIntents: withoutPendingExampleIntent(state.pendingExampleIntents, intent.operationId),
                    collections: revertedCollections,
                    ...(fetchErr.status === 404
                      ? pruneExampleTabsState(state, (sel) => sel.itemId !== intent.itemId)
                      : {}),
                  };
                });
                await flushStorePersistence().catch(() => undefined);
                return {
                  success: false,
                  error: fetchErr.status === 404 ? 'Item unavailable or deleted.' : fetchErr.message,
                  code: fetchErr.code,
                };
              }
            }
          }

          if (err instanceof CloudApiError && [400, 403, 404, 409, 413].includes(err.status)) {
            set((state) => {
              const isSameScope =
                !intent.targetScope ||
                (state.workspaceMode === 'cloud' &&
                  state.cloudConfig.activeScope?.id === intent.targetScope.id &&
                  state.cloudConfig.activeScope?.type === intent.targetScope.type);
              const preCol = opts?.preMutationCollections?.find((c) => c.id === intent.collectionId);
              const preItem = preCol ? findCollectionItemById(preCol.items, intent.itemId) : undefined;
              const revertedCollections =
                isSameScope && preItem
                  ? state.collections.map((c) => {
                    if (c.id !== intent.collectionId) return c;
                    const res = updateCollectionItemById(c.items || [], intent.itemId, (cur) => ({
                      ...cur,
                      ...(preItem.examples ? { examples: preItem.examples } : { examples: undefined }),
                      ...(preItem.exampleSummaries ? { exampleSummaries: preItem.exampleSummaries } : { exampleSummaries: undefined }),
                      exampleCount: preItem.exampleCount,
                      examplesLoaded: preItem.examplesLoaded,
                      exampleSummariesTruncated: preItem.exampleSummariesTruncated,
                    }));
                    return res.found ? { ...c, items: res.items } : c;
                  })
                  : state.collections;
              return {
                pendingExampleIntents: withoutPendingExampleIntent(state.pendingExampleIntents, intent.operationId),
                collections: revertedCollections,
                ...(err.status === 404
                  ? pruneExampleTabsState(state, (sel) => sel.itemId !== intent.itemId)
                  : {}),
              };
            });
            await flushStorePersistence().catch(() => undefined);
            return {
              success: false,
              error: err.status === 404 ? 'Item unavailable or deleted.' : err.message,
              code: err.code,
            };
          }

          const msg = err instanceof Error ? err.message : 'Failed to sync saved example.';
          set((state) => ({
            pendingExampleIntents: {
              ...(state.pendingExampleIntents || {}),
              [intent.operationId]: {
                ...intent,
                baseVersion: currentBaseVersion,
                status: 'reconcile_required',
                lastError: msg,
              },
            },
          }));
          await flushStorePersistence().catch(() => undefined);
          return { success: false, reconcilePending: true, error: msg };
        }
      }

      return {
        success: false,
        reconcilePending: true,
        error: 'Saved example update conflicted repeatedly; sync to reconcile.',
      };
    } finally {
      inFlightExampleOperations.delete(intent.operationId);
      if (operation) completeAsyncOperation(operation);
    }
  };

  const replayPendingExampleIntentsForScope = async (
    targetScope: ActiveScope,
    apiUrl: string,
    token: string | undefined,
    refreshToken: string | undefined,
    signal: AbortSignal,
  ) => {
    const live = get();
    const ownerKey = cloudCacheOwnerKey(live.cloudConfig, normalizeCloudApiUrl);
    const pendingList = Object.values(live.pendingExampleIntents || {})
      .filter((intent) => {
        if (!intent) return false;
        if (!ownerKey || intent.ownerKey !== ownerKey) return false;
        if (intent.targetScope) {
          return intent.targetScope.id === targetScope.id && intent.targetScope.type === targetScope.type;
        }
        return true;
      })
      .sort((a, b) => a.createdAt - b.createdAt);

    for (const intent of pendingList) {
      if (signal.aborted || refs.isStoreDisposed) break;
      await executeExampleIntent(intent, { apiUrl, token, refreshToken, signal });
    }
  };

  helpers.isSelectedExampleStillPresent = isSelectedExampleStillPresent;
  helpers.pruneExampleTabsState = pruneExampleTabsState;
  helpers.pruneContainerTabsState = pruneContainerTabsState;
  helpers.ensureSavedExamplesCapability = ensureSavedExamplesCapability;
  helpers.commitServerItemToStore = commitServerItemToStore;
  helpers.executeExampleIntent = executeExampleIntent;
  helpers.replayPendingExampleIntentsForScope = replayPendingExampleIntentsForScope;

}
