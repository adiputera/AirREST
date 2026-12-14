import type { ActiveScope, PendingDuplicateIntent } from '../../types/api';
import { CloudApiError, normalizeCloudApiUrl } from '../../lib/cloudApi';
import { cloudCacheOwnerKey } from '../../workspace/cloudCacheArchive';
import type { StoreSliceContext } from '../sliceContext';
import { withoutPendingDuplicateIntent, withReconcileRequiredIntent } from '../storeHelpers';

export const DUPLICATE_REJECTED_STATUSES = [400, 403, 404, 409, 413] as const;
export const DUPLICATE_REJECTED_WITH_UNAUTH_STATUSES = [400, 401, 403, 404, 409, 413] as const;
export const DUPLICATE_IMPORT_REPLAY_REJECTED_STATUSES = [400, 403, 404, 409, 413, 415] as const;
export const DUPLICATE_IMPORT_REJECTED_STATUSES = [400, 401, 403, 404, 409, 413, 415] as const;

export function resolveDuplicateReceiptScopeKey(
  receipt: { workspace_id?: string | null; project_id?: string | null },
  fallbackScopeKey: string,
): string {
  if (receipt.workspace_id) return `workspace:${receipt.workspace_id}`;
  if (receipt.project_id) return `project:${receipt.project_id}`;
  return fallbackScopeKey;
}

export function resolveDuplicateReceiptTargetScope(
  receipt: { workspace_id?: string | null; project_id?: string | null },
  fallbackScope: ActiveScope,
): ActiveScope {
  if (receipt.workspace_id) {
    return fallbackScope.type === 'workspace' && fallbackScope.id === receipt.workspace_id
      ? fallbackScope
      : { id: receipt.workspace_id, name: fallbackScope.name, type: 'workspace' };
  }
  if (receipt.project_id) {
    return fallbackScope.type === 'project' && fallbackScope.id === receipt.project_id
      ? fallbackScope
      : { id: receipt.project_id, name: fallbackScope.name, type: 'project' };
  }
  return fallbackScope;
}

export function clearDuplicateAffectedScopeCaches(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  baseCache: Record<string, any> | undefined,
  authoritativeScopeKey: string,
  fallbackScopeKey: string,
  extraScopeKey?: string | null,
) {
  const nextScopeCache = { ...(baseCache || {}) };
  delete nextScopeCache[authoritativeScopeKey];
  if (fallbackScopeKey !== authoritativeScopeKey) {
    delete nextScopeCache[fallbackScopeKey];
  }
  if (extraScopeKey && extraScopeKey !== authoritativeScopeKey && extraScopeKey !== fallbackScopeKey) {
    delete nextScopeCache[extraScopeKey];
  }
  return nextScopeCache;
}

export function isSameDuplicateOwner(
  refs: StoreSliceContext['refs'],
  get: StoreSliceContext['get'],
  capturedSessionGen: number,
  currentOwnerKey: string | null,
  requireNonNullOwner = true,
): boolean {
  if (refs.isStoreDisposed || refs.cloudSessionGeneration !== capturedSessionGen) {
    return false;
  }
  if (requireNonNullOwner && currentOwnerKey === null) {
    return false;
  }
  return cloudCacheOwnerKey(get().cloudConfig, normalizeCloudApiUrl) === currentOwnerKey;
}

export function handleDuplicateOperationFailure(
  ctx: Pick<StoreSliceContext, 'set' | 'get' | 'refs'>,
  params: {
    err: unknown;
    fallbackError: string;
    operationId: string;
    intent: PendingDuplicateIntent;
    capturedSessionGen: number;
    currentOwnerKey: string | null;
    rejectionStatuses: readonly number[];
    requireNonNullOwner?: boolean;
    shouldRecordIntent?: boolean;
  },
): {
  success: false;
  operationId: string;
  reconcilePending: boolean;
  error: string;
} {
  const {
    err,
    fallbackError,
    operationId,
    intent,
    capturedSessionGen,
    currentOwnerKey,
    rejectionStatuses,
    requireNonNullOwner = true,
    shouldRecordIntent = true,
  } = params;

  const rejected = err instanceof CloudApiError && rejectionStatuses.includes(err.status);
  const errMsg = err instanceof Error ? err.message : fallbackError;
  const stillSameOwner = isSameDuplicateOwner(
    ctx.refs,
    ctx.get,
    capturedSessionGen,
    currentOwnerKey,
    requireNonNullOwner,
  );

  if (stillSameOwner && shouldRecordIntent) {
    ctx.set((state) => ({
      pendingDuplicateIntents: rejected
        ? withoutPendingDuplicateIntent(state.pendingDuplicateIntents, operationId)
        : withReconcileRequiredIntent(state.pendingDuplicateIntents, operationId, intent, errMsg),
      syncStatus: 'error',
      syncError: errMsg,
    }));
  }

  return {
    success: false,
    operationId,
    reconcilePending: !rejected,
    error: errMsg,
  };
}
