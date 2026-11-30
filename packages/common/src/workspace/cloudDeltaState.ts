import type { ActiveScope, RequestTab, Collection, Environment, HistoryItem, SyncStatus } from '../types/api';
import { findSavedRequestInCollections } from '../lib/requestDiff';
import { mergeVariablesPreservingCurrentValues } from '../lib/variables';
import { getScopeCacheKey } from './scopeCache';
import { snapshotWorkspaceResources, type WorkspaceScopeSnapshot } from './scopeSnapshot';

export interface CloudDeltaStateInput {
  scope: ActiveScope;
  scopeCache: Record<string, WorkspaceScopeSnapshot>;
  collections: Collection[];
  currentCollections: Collection[];
  pulledEnvironments: Environment[];
  currentEnvironments: Environment[];
  activeEnvironmentId: string | null;
  tabs: RequestTab[];
  activeTabId: string;
  history: HistoryItem[];
  partialCollectionCount: number;
  syncedAt: number;
}

export interface CloudDeltaState {
  collections: Collection[];
  tabs: RequestTab[];
  environments: Environment[];
  activeEnvironmentId: string | null;
  scopeCache: Record<string, WorkspaceScopeSnapshot>;
  syncStatus: Extract<SyncStatus, 'synced' | 'error'>;
  syncError: string | null;
  lastSyncedAt: number;
}

export function preserveEnvironmentCurrentValues(
  pulledEnvironments: Environment[],
  currentEnvironments: Environment[],
): Environment[] {
  return pulledEnvironments.map((environment) => {
    const localEnvironment = currentEnvironments.find((candidate) => candidate.id === environment.id);
    if (!localEnvironment) return environment;
    return {
      ...environment,
      variables: environment.variables.map((variable) => {
        const localVariable = localEnvironment.variables.find(
          (candidate) => candidate.id === variable.id || candidate.key === variable.key,
        );
        return {
          ...variable,
          currentValue: localVariable?.currentValue !== undefined ? localVariable.currentValue : variable.initialValue,
        };
      }),
    };
  });
}

export function retainPendingCloudEnvironments(
  pulledEnvironments: Environment[],
  currentEnvironments: Environment[],
): Environment[] {
  const syncedIds = new Set(pulledEnvironments.map((e) => e.id));
  const pendingLocals = currentEnvironments.filter(
    (env) => !syncedIds.has(env.id) && (env._syncStatus === 'pending' || env._pendingCreate === true),
  );
  return pendingLocals.length > 0 ? [...pulledEnvironments, ...pendingLocals] : pulledEnvironments;
}

/** Builds the cache and UI state from data already fetched by a cloud sync. */
export function prepareCloudDeltaState(input: CloudDeltaStateInput): CloudDeltaState {
  const currentColById = new Map((input.currentCollections || []).map((c) => [c.id, c]));
  const collections = (input.collections || []).map((col) => {
    const localCol = currentColById.get(col.id);
    if (!localCol) return col;
    return {
      ...col,
      variables: mergeVariablesPreservingCurrentValues(col.variables, localCol.variables),
    };
  });
  const tabs = input.tabs.map((tab) => {
    if (findSavedRequestInCollections(collections, tab.id)) {
      if (!tab.deletedFromCollection) return tab;
      const restoredTab = { ...tab };
      delete restoredTab.deletedFromCollection;
      return restoredTab;
    }
    const previous = findSavedRequestInCollections(input.currentCollections, tab.id);
    if (!previous || collections.some((collection) => collection.id === previous.collection.id && collection.isPartial)) {
      return tab;
    }
    return { ...tab, deletedFromCollection: previous.collection.name };
  });
  const environments = retainPendingCloudEnvironments(
    preserveEnvironmentCurrentValues(input.pulledEnvironments, input.currentEnvironments),
    input.currentEnvironments,
  );
  const activeEnvironmentId = environments.some((environment) => environment.id === input.activeEnvironmentId)
    ? input.activeEnvironmentId
    : (environments[0]?.id || null);
  const scopeKey = getScopeCacheKey(input.scope);
  const scopeCache = {
    ...input.scopeCache,
    [scopeKey]: {
      ...input.scopeCache[scopeKey],
      ...snapshotWorkspaceResources({
        collections,
        environments,
        activeEnvironmentId,
        tabs,
        activeTabId: input.activeTabId,
        history: input.history,
      }, input.syncedAt),
    },
  };
  const hasPartialCollections = input.partialCollectionCount > 0;
  return {
    collections,
    tabs,
    environments,
    activeEnvironmentId,
    scopeCache,
    syncStatus: hasPartialCollections ? 'error' : 'synced',
    syncError: hasPartialCollections
      ? `${input.partialCollectionCount} collection detail${input.partialCollectionCount === 1 ? '' : 's'} could not be loaded. Click sync to retry.`
      : null,
    lastSyncedAt: input.syncedAt,
  };
}
