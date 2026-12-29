import type {
  ApiRequest,
  ChainedRunScopeMode,
  ChainedRunnerConfig,
  ChainStepDefinition,
  Collection,
  CollectionItem,
  FunctionalRunnerConfig,
  OpenPerformanceTab,
  PerformanceDataFileMeta,
  PerformanceRequestDescriptor,
  RunnerMode,
  SavedChain,
} from '../types/api';
import { applyChainStepOverride, resolveLiveChainStepRequest } from './chainOverrides';
import {
  computeDefaultPerformanceTimeoutMs,
  createDefaultLoadProfileConfig,
  getDurationSeconds,
  getPlatformPerformanceLimits,
} from './loadProfileMath';
import { createDefaultStressTestConfig } from './stressTestMath';
import { flattenCollectionRequests } from './requestDiff';
import {
  normalizeCollectionAuth,
  resolveEffectiveFolderAuth,
  resolveEffectiveRequestAuth,
  withEffectiveAuth,
} from './authHeaders';
import type { AuthConfig } from '../types/api';

export function createDefaultFunctionalRunnerConfig(): FunctionalRunnerConfig {
  return {
    iterations: 1,
    delayMs: 0,
    persistResponses: true,
    keepVariableValues: false,
    failOnHttpError: false,
    stopOnError: 'never',
    requestTimeoutMs: 60_000,
    followRedirects: true,
    ignoreSslErrors: false,
  };
}

export function createDefaultChainedRunnerConfig(): ChainedRunnerConfig {
  return {
    iterations: 1,
    delayMs: 0,
    persistResponses: true,
    keepVariableValues: false,
    failOnHttpError: true,
    requestTimeoutMs: 60_000,
    followRedirects: true,
    ignoreSslErrors: false,
    initialVariables: [],
  };
}

export function makeChainStepId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `step_${crypto.randomUUID()}`;
  }
  return `step_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function buildChainStepFromDescriptor(
  item: PerformanceRequestDescriptor,
  collectionId = ''
): ChainStepDefinition {
  return {
    stepId: makeChainStepId(),
    enabled: item.selected !== false,
    collectionId,
    itemId: item.itemId || item.id,
    fallbackName: item.name,
    fallbackMethod: item.method,
    fallbackPath: item.path,
    onError: 'stop',
    extractors: [],
  };
}

export function buildChainStepsFromDescriptors(
  items: PerformanceRequestDescriptor[],
  collectionId = ''
): ChainStepDefinition[] {
  return (items || []).map((item) => buildChainStepFromDescriptor(item, collectionId));
}

export function reorderChainSteps(
  steps: ChainStepDefinition[],
  activeStepId: string,
  targetStepId: string,
  position: 'before' | 'after'
): ChainStepDefinition[] {
  if (!activeStepId || !targetStepId || activeStepId === targetStepId) return steps;
  const fromIdx = steps.findIndex((s) => s.stepId === activeStepId);
  const toIdx = steps.findIndex((s) => s.stepId === targetStepId);
  if (fromIdx < 0 || toIdx < 0) return steps;
  const next = [...steps];
  const [moved] = next.splice(fromIdx, 1);
  const adjustedTargetIdx = next.findIndex((s) => s.stepId === targetStepId);
  if (adjustedTargetIdx < 0) return steps;
  const insertAt = position === 'after' ? adjustedTargetIdx + 1 : adjustedTargetIdx;
  next.splice(insertAt, 0, moved);
  return next;
}

function reorderArray<T>(
  list: T[],
  isActive: (item: T) => boolean,
  isTarget: (item: T) => boolean,
  position: 'before' | 'after'
): T[] {
  const fromIdx = list.findIndex(isActive);
  const toIdx = list.findIndex(isTarget);
  if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return list;

  const next = [...list];
  const [moved] = next.splice(fromIdx, 1);
  const adjustedTargetIdx = next.findIndex(isTarget);
  if (adjustedTargetIdx < 0) return list;
  const insertAt = position === 'after' ? adjustedTargetIdx + 1 : adjustedTargetIdx;
  next.splice(insertAt, 0, moved);
  return next;
}

export function reorderRunnerItems(
  items: PerformanceRequestDescriptor[],
  activeId: string,
  targetId: string,
  position: 'before' | 'after'
): PerformanceRequestDescriptor[] {
  if (!activeId || !targetId || activeId === targetId) return items;
  return reorderArray(
    items,
    (it) => it.id === activeId,
    (it) => it.id === targetId,
    position
  );
}

/**
 * Resolves Pre-run Setup items in the exact order defined by `setupItemIds`,
 * deduplicating repeated IDs and omitting IDs absent from `items`.
 */
export function resolveOrderedSetupItems(
  items: PerformanceRequestDescriptor[],
  setupItemIds: string[]
): PerformanceRequestDescriptor[] {
  if (!Array.isArray(items) || items.length === 0 || !Array.isArray(setupItemIds) || setupItemIds.length === 0) {
    return [];
  }
  const byId = new Map<string, PerformanceRequestDescriptor>();
  for (const it of items) {
    byId.set(it.id, it);
  }
  const ordered: PerformanceRequestDescriptor[] = [];
  const seen = new Set<string>();
  for (const id of setupItemIds) {
    if (seen.has(id)) continue;
    const found = byId.get(id);
    if (found) {
      seen.add(id);
      ordered.push(found);
    }
  }
  return ordered;
}

function appendRemainingSetupIds(reorderedVisible: string[], allSetupIds: string[]): string[] {
  const seen = new Set(reorderedVisible);
  const trailing = allSetupIds.filter((id) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  return [...reorderedVisible, ...trailing];
}

/**
 * Moves a Pre-run Setup request up (-1) or down (+1) within the ordered setup list.
 */
export function moveSetupItemId(
  setupItemIds: string[],
  items: PerformanceRequestDescriptor[],
  id: string,
  direction: -1 | 1
): string[] {
  const visibleIds = resolveOrderedSetupItems(items, setupItemIds).map((it) => it.id);
  const idx = visibleIds.indexOf(id);
  const targetIdx = idx + direction;
  if (idx < 0 || targetIdx < 0 || targetIdx >= visibleIds.length) return setupItemIds;
  const next = [...visibleIds];
  const [moved] = next.splice(idx, 1);
  next.splice(targetIdx, 0, moved);
  return appendRemainingSetupIds(next, setupItemIds);
}

/**
 * Reorders Pre-run Setup request IDs via drag-and-drop while preserving any non-visible IDs.
 */
export function reorderSetupItemIds(
  setupItemIds: string[],
  items: PerformanceRequestDescriptor[],
  activeId: string,
  targetId: string,
  position: 'before' | 'after'
): string[] {
  if (!activeId || !targetId || activeId === targetId) return setupItemIds;
  const visibleIds = resolveOrderedSetupItems(items, setupItemIds).map((it) => it.id);
  const next = reorderArray(
    visibleIds,
    (id) => id === activeId,
    (id) => id === targetId,
    position
  );
  if (next === visibleIds) return setupItemIds;
  return appendRemainingSetupIds(next, setupItemIds);
}

function collectPerformanceItemsWithAuth(
  items: CollectionItem[],
  inheritedAuth: AuthConfig,
  prefix: string,
  out: PerformanceRequestDescriptor[],
  depth = 0
): void {
  if (depth > 64 || !Array.isArray(items)) return;
  for (const item of items) {
    if (!item) continue;
    const itemPath = prefix ? `${prefix} / ${item.name}` : item.name;
    if (item.type === 'folder') {
      const folderEffectiveAuth =
        !item.auth || item.auth.type === 'inherit'
          ? inheritedAuth
          : normalizeCollectionAuth(item.auth);
      collectPerformanceItemsWithAuth(item.items || [], folderEffectiveAuth, itemPath, out, depth + 1);
    } else if (item.type === 'request' && item.request) {
      const reqEffectiveAuth =
        item.request.auth?.type === 'inherit'
          ? inheritedAuth
          : normalizeCollectionAuth(item.request.auth);
      out.push({
        id: item.id,
        itemId: item.id,
        name: item.name,
        method: item.request.method,
        path: itemPath,
        request: withEffectiveAuth(item.request, reqEffectiveAuth),
        selected: true,
      });
    }
  }
}

export function buildPerformanceItemsFromCollection(
  items: CollectionItem[],
  inheritedAuth: AuthConfig = { type: 'none' }
): PerformanceRequestDescriptor[] {
  const out: PerformanceRequestDescriptor[] = [];
  collectPerformanceItemsWithAuth(items || [], normalizeCollectionAuth(inheritedAuth), '', out, 0);
  return out;
}

export function formatRunnerTabTitle(baseName: string, runnerMode: RunnerMode): string {
  const suffix =
    runnerMode === 'functional'
      ? 'Functional'
      : runnerMode === 'chained'
        ? 'Chain'
        : 'Performance';
  return `${baseName} — ${suffix}`;
}

export function replaceRunnerTabTitleMode(title: string, nextMode: RunnerMode): string {
  const suffix =
    nextMode === 'functional'
      ? 'Functional'
      : nextMode === 'chained'
        ? 'Chain'
        : 'Performance';
  return title.replace(/\s+[—-]\s+(?:Performance|Functional|Runner|Chain)$/i, ` — ${suffix}`);
}

export function buildCollectionPerformanceLaunchConfig(
  collection: Collection,
  platformId?: 'extension' | 'desktop' | 'android' | 'ios' | 'web',
  runnerMode: RunnerMode = 'performance'
): Omit<OpenPerformanceTab, 'id' | 'createdAt' | 'viewMode'> {
  const limits = getPlatformPerformanceLimits(platformId);
  const loadProfile = createDefaultLoadProfileConfig(limits.maxVUs);
  const defaultTimeoutMs = computeDefaultPerformanceTimeoutMs(getDurationSeconds(loadProfile));
  const items = buildPerformanceItemsFromCollection(collection.items || [], normalizeCollectionAuth(collection.auth));
  return {
    title: formatRunnerTabTitle(collection.name, runnerMode),
    runnerMode,
    sourceType: 'collection',
    sourceId: collection.id,
    collectionId: collection.id,
    items,
    chainSteps: buildChainStepsFromDescriptors(items, collection.id),
    executionMode: 'sequential',
    setupItemIds: [],
    runInLoopScripts: false,
    loadProfile,
    performanceSubMode: 'load',
    stressConfig: createDefaultStressTestConfig(limits.maxVUs),
    network: {
      requestTimeoutMs: defaultTimeoutMs,
      requestTimeoutAuto: true,
      followRedirects: true,
      ignoreSslErrors: false,
    },
    functionalConfig: createDefaultFunctionalRunnerConfig(),
    chainedConfig: createDefaultChainedRunnerConfig(),
  };
}

export function buildFolderPerformanceLaunchConfig(
  collectionId: string,
  folder: CollectionItem,
  platformId?: 'extension' | 'desktop' | 'android' | 'ios' | 'web',
  runnerMode: RunnerMode = 'performance',
  inheritedAuth: AuthConfig = { type: 'none' }
): Omit<OpenPerformanceTab, 'id' | 'createdAt' | 'viewMode'> {
  const limits = getPlatformPerformanceLimits(platformId);
  const loadProfile = createDefaultLoadProfileConfig(limits.maxVUs);
  const defaultTimeoutMs = computeDefaultPerformanceTimeoutMs(getDurationSeconds(loadProfile));
  const folderEffectiveAuth =
    !folder.auth || folder.auth.type === 'inherit'
      ? normalizeCollectionAuth(inheritedAuth)
      : normalizeCollectionAuth(folder.auth);
  const items = buildPerformanceItemsFromCollection(folder.items || [], folderEffectiveAuth);
  return {
    title: formatRunnerTabTitle(folder.name, runnerMode),
    runnerMode,
    sourceType: 'folder',
    sourceId: folder.id,
    collectionId,
    items,
    chainSteps: buildChainStepsFromDescriptors(items, collectionId),
    executionMode: 'sequential',
    setupItemIds: [],
    runInLoopScripts: false,
    loadProfile,
    performanceSubMode: 'load',
    stressConfig: createDefaultStressTestConfig(limits.maxVUs),
    network: {
      requestTimeoutMs: defaultTimeoutMs,
      requestTimeoutAuto: true,
      followRedirects: true,
      ignoreSslErrors: false,
    },
    functionalConfig: createDefaultFunctionalRunnerConfig(),
    chainedConfig: createDefaultChainedRunnerConfig(),
  };
}

export function buildSingleRequestPerformanceLaunchConfig(
  request: ApiRequest,
  collectionId?: string,
  platformId?: 'extension' | 'desktop' | 'android' | 'ios' | 'web',
  runnerMode: RunnerMode = 'performance'
): Omit<OpenPerformanceTab, 'id' | 'createdAt' | 'viewMode'> {
  const limits = getPlatformPerformanceLimits(platformId);
  const loadProfile = createDefaultLoadProfileConfig(limits.maxVUs);
  const defaultTimeoutMs = computeDefaultPerformanceTimeoutMs(getDurationSeconds(loadProfile));
  const label = request.name?.trim() || request.url?.trim() || 'Untitled Request';
  const items: PerformanceRequestDescriptor[] = [
    {
      id: request.id,
      itemId: request.id,
      name: label,
      method: request.method,
      path: request.url || label,
      request: { ...request },
      selected: true,
    },
  ];
  return {
    title: formatRunnerTabTitle(label, runnerMode),
    runnerMode,
    sourceType: 'request',
    sourceId: request.id,
    collectionId,
    items,
    chainSteps: buildChainStepsFromDescriptors(items, collectionId || ''),
    executionMode: 'sequential',
    setupItemIds: [],
    runInLoopScripts: false,
    loadProfile,
    performanceSubMode: 'load',
    stressConfig: createDefaultStressTestConfig(limits.maxVUs),
    network: {
      requestTimeoutMs: defaultTimeoutMs,
      requestTimeoutAuto: true,
      followRedirects: true,
      ignoreSslErrors: false,
    },
    functionalConfig: createDefaultFunctionalRunnerConfig(),
    chainedConfig: createDefaultChainedRunnerConfig(),
  };
}

export function buildSavedChainLaunchConfig(
  chain: SavedChain,
  platformId?: 'extension' | 'desktop' | 'android' | 'ios' | 'web'
): Omit<OpenPerformanceTab, 'id' | 'createdAt' | 'viewMode'> {
  const limits = getPlatformPerformanceLimits(platformId);
  const loadProfile = createDefaultLoadProfileConfig(limits.maxVUs);
  const defaultTimeoutMs = computeDefaultPerformanceTimeoutMs(getDurationSeconds(loadProfile));
  return {
    title: chain.name || 'Untitled Chain',
    runnerMode: 'chained',
    sourceType: 'chain',
    sourceId: chain.id,
    chainId: chain.id,
    chainDirty: false,
    items: [],
    chainSteps: (chain.steps || []).map((s) => ({
      ...s,
      extractors: (s.extractors || []).map((e) => ({ ...e })),
      ...(s.override ? { override: { ...s.override } } : {}),
      ...(s.condition
        ? {
            condition: {
              ...s.condition,
              rules: (s.condition.rules || []).map((r) => ({ ...r })),
            },
          }
        : {}),
      ...(s.retry
        ? {
            retry: {
              ...s.retry,
              ...(s.retry.pollUntil ? { pollUntil: { ...s.retry.pollUntil } } : {}),
              ...(s.retry.failIf ? { failIf: { ...s.retry.failIf } } : {}),
            },
          }
        : {}),
    })),
    executionMode: 'sequential',
    setupItemIds: [],
    runInLoopScripts: false,
    loadProfile,
    performanceSubMode: 'load',
    stressConfig: createDefaultStressTestConfig(limits.maxVUs),
    network: {
      requestTimeoutMs: defaultTimeoutMs,
      requestTimeoutAuto: true,
      followRedirects: true,
      ignoreSslErrors: false,
    },
    functionalConfig: createDefaultFunctionalRunnerConfig(),
    chainedConfig: chain.config
      ? {
          ...createDefaultChainedRunnerConfig(),
          ...chain.config,
          initialVariables: (chain.config.initialVariables || []).map((v) => ({ ...v })),
        }
      : createDefaultChainedRunnerConfig(),
  };
}

function findFolderInTree(items: CollectionItem[], folderId: string): CollectionItem | null {
  for (const item of items || []) {
    if (item.type === 'folder' && item.id === folderId) return item;
    if (item.items?.length) {
      const found = findFolderInTree(item.items, folderId);
      if (found) return found;
    }
  }
  return null;
}

function findRequestItemInTree(
  items: CollectionItem[],
  targetId: string
): { item: CollectionItem; path: string } | null {
  const flat = flattenCollectionRequests(items || []);
  const match = flat.find((e) => e.id === targetId || e.request.id === targetId);
  if (!match) return null;
  return {
    item: {
      id: match.id,
      name: match.name,
      type: 'request',
      request: match.request,
    },
    path: match.path,
  };
}

export interface SyncRunnerTabItemsResult {
  items: PerformanceRequestDescriptor[];
  setupItemIds: string[];
  changed: boolean;
  syncedCount: number;
  addedCount: number;
  removedNames: string[];
}

function requestsDiffer(a: ApiRequest, b: ApiRequest): boolean {
  if (a === b) return false;
  try {
    return JSON.stringify(a) !== JSON.stringify(b);
  } catch {
    return true;
  }
}

/**
 * Re-syncs runner tab items against live collections / open request drafts before execution
 * while preserving custom row ordering, checkbox selections, and Pre-run Setup assignments.
 */
export function syncRunnerTabItemsFromSource(
  tab: Pick<OpenPerformanceTab, 'sourceType' | 'sourceId' | 'collectionId' | 'items' | 'setupItemIds'>,
  collections: Collection[],
  openRequestDrafts?: ApiRequest[]
): SyncRunnerTabItemsResult {
  const existingItems = tab.items || [];
  const existingSetupIds = tab.setupItemIds || [];

  if (tab.sourceType === 'imported' || tab.sourceType === 'chain') {
    return {
      items: existingItems,
      setupItemIds: existingSetupIds,
      changed: false,
      syncedCount: 0,
      addedCount: 0,
      removedNames: [],
    };
  }

  let liveItems: PerformanceRequestDescriptor[] | null = null;
  let setupSupplementItems: PerformanceRequestDescriptor[] = [];

  const collectSetupSupplements = (col: Collection) => {
    if (existingSetupIds.length === 0) return [];
    const wanted = new Set(existingSetupIds);
    return buildPerformanceItemsFromCollection(col.items || [], normalizeCollectionAuth(col.auth)).filter(
      (item) => wanted.has(item.id) || wanted.has(item.itemId)
    );
  };

  if (tab.sourceType === 'collection') {
    const col = collections.find((c) => c.id === (tab.collectionId || tab.sourceId));
    if (col && !col.isPartial) {
      liveItems = buildPerformanceItemsFromCollection(col.items || [], normalizeCollectionAuth(col.auth));
    }
  } else if (tab.sourceType === 'folder') {
    const col = tab.collectionId
      ? collections.find((c) => c.id === tab.collectionId)
      : collections.find((c) => !c.isPartial && Boolean(findFolderInTree(c.items || [], tab.sourceId)));
    if (col && !col.isPartial) {
      setupSupplementItems = collectSetupSupplements(col);
      const folder = findFolderInTree(col.items || [], tab.sourceId);
      if (folder) {
        const folderAuth = resolveEffectiveFolderAuth(folder, col).effectiveAuth;
        liveItems = buildPerformanceItemsFromCollection(folder.items || [], folderAuth);
      } else {
        liveItems = [];
      }
    }
  } else if (tab.sourceType === 'request') {
    const draftMatch = (openRequestDrafts || []).find((r) => r.id === tab.sourceId);
    if (draftMatch) {
      const label = draftMatch.name?.trim() || draftMatch.url?.trim() || 'Untitled Request';
      const resolvedDraftAuth = resolveEffectiveRequestAuth(draftMatch, collections, tab.collectionId).effectiveAuth;
      liveItems = [
        {
          id: draftMatch.id,
          itemId: draftMatch.id,
          name: label,
          method: draftMatch.method,
          path: draftMatch.url || label,
          request: withEffectiveAuth({ ...draftMatch }, resolvedDraftAuth),
          selected: true,
        },
      ];
      if (tab.collectionId) {
        const parentCol = collections.find((c) => c.id === tab.collectionId);
        if (parentCol && !parentCol.isPartial) {
          setupSupplementItems = collectSetupSupplements(parentCol);
        }
      }
    } else {
      const col = tab.collectionId
        ? collections.find((c) => c.id === tab.collectionId)
        : undefined;
      const searchCols = col ? [col] : collections;
      for (const c of searchCols) {
        if (c.isPartial) continue;
        const found = findRequestItemInTree(c.items || [], tab.sourceId);
        if (found?.item.request) {
          setupSupplementItems = collectSetupSupplements(c);
          const resolvedAuth = resolveEffectiveRequestAuth(found.item.request, [c], c.id).effectiveAuth;
          liveItems = [
            {
              id: found.item.id,
              itemId: found.item.id,
              name: found.item.name,
              method: found.item.request.method,
              path: found.path,
              request: withEffectiveAuth({ ...found.item.request }, resolvedAuth),
              selected: true,
            },
          ];
          break;
        }
      }
    }
  }

  if (!liveItems) {
    return {
      items: existingItems,
      setupItemIds: existingSetupIds,
      changed: false,
      syncedCount: 0,
      addedCount: 0,
      removedNames: [],
    };
  }

  const liveById = new Map<string, PerformanceRequestDescriptor>();
  for (const li of liveItems) {
    liveById.set(li.id, li);
  }
  for (const sup of setupSupplementItems) {
    if (!liveById.has(sup.id)) {
      liveById.set(sup.id, sup);
    }
  }

  const syncedItems: PerformanceRequestDescriptor[] = [];
  const seenIds = new Set<string>();
  const removedNames: string[] = [];
  let syncedCount = 0;
  let updatedCount = 0;

  for (const prev of existingItems) {
    const fresh = liveById.get(prev.id) || liveById.get(prev.itemId);
    if (!fresh) {
      removedNames.push(prev.name);
      continue;
    }
    seenIds.add(fresh.id);
    syncedCount += 1;
    if (
      prev.name !== fresh.name ||
      prev.method !== fresh.method ||
      prev.path !== fresh.path ||
      requestsDiffer(prev.request, fresh.request)
    ) {
      updatedCount += 1;
    }
    syncedItems.push({
      ...fresh,
      selected: prev.selected,
    });
  }

  let addedCount = 0;
  for (const fresh of liveItems) {
    if (!seenIds.has(fresh.id)) {
      addedCount += 1;
      syncedItems.push({
        ...fresh,
        selected: existingItems.length === 0,
      });
    }
  }

  const validIdSet = new Set(syncedItems.map((it) => it.id));
  for (const sup of setupSupplementItems) {
    validIdSet.add(sup.id);
    validIdSet.add(sup.itemId);
  }
  const nextSetupIds = existingSetupIds.filter((id) => validIdSet.has(id));
  const setupChanged = nextSetupIds.length !== existingSetupIds.length;
  const changed = removedNames.length > 0 || addedCount > 0 || setupChanged || updatedCount > 0;

  return {
    items: syncedItems,
    setupItemIds: nextSetupIds,
    changed,
    syncedCount,
    addedCount,
    removedNames,
  };
}

export interface RunnerPreflightValidationParams {
  items: PerformanceRequestDescriptor[];
  executionMode?: 'sequential' | 'pre_run_setup';
  setupItemIds?: string[];
  onlyItemIds?: string[];
  dataFile?: PerformanceDataFileMeta;
  dataRows?: Array<Record<string, string>>;
}

export interface RunnerPreflightValidationResult {
  ok: boolean;
  error?: string;
}

function isBlobLike(val: unknown): boolean {
  if (!val || typeof val !== 'object') return false;
  if (typeof Blob !== 'undefined' && val instanceof Blob) return true;
  return typeof (val as { arrayBuffer?: unknown }).arrayBuffer === 'function';
}

function validateDataFilePreflight(
  dataFile?: PerformanceDataFileMeta,
  dataRows?: Array<Record<string, string>>
): RunnerPreflightValidationResult | null {
  if (dataFile && (!dataRows || dataRows.length === 0)) {
    return {
      ok: false,
      error: `Data file "${dataFile.filename}" is not loaded in session memory (cleared on reload). Re-select the file or click Clear to continue.`,
    };
  }
  return null;
}

function validateRequestAttachmentsPreflight(
  items: Array<{ name: string; request?: ApiRequest }>
): RunnerPreflightValidationResult {
  for (const item of items) {
    const req = item.request;
    if (!req || req.method === 'GET' || req.method === 'HEAD') continue;

    if (req.bodyType === 'binary' && req.bodyBinaryFile?.name && !isBlobLike(req.bodyBinaryFile.file)) {
      return {
        ok: false,
        error: `Request "${item.name}" is missing binary file "${req.bodyBinaryFile.name}" (file handles are cleared after reload). Re-attach the file before running.`,
      };
    }

    if (req.bodyType === 'form-data' && Array.isArray(req.bodyFormData)) {
      for (const field of req.bodyFormData) {
        if (!field.enabled || field.type !== 'file') continue;
        if (field.fileName && !isBlobLike(field.file)) {
          return {
            ok: false,
            error: `Request "${item.name}" is missing form-data attachment "${field.fileName}" (field "${field.key || 'file'}"). Re-attach the file before running.`,
          };
        }
      }
    }
  }
  return { ok: true };
}

/**
 * Fail-fast pre-flight check before executing a Performance or Functional run.
 * Blocks silent runs when a Data File's RAM rows or a binary/form-data Blob handle was lost across reload.
 */
export function validateRunnerPreflight(
  params: RunnerPreflightValidationParams
): RunnerPreflightValidationResult {
  const dataErr = validateDataFilePreflight(params.dataFile, params.dataRows);
  if (dataErr) return dataErr;

  const onlySet = params.onlyItemIds ? new Set(params.onlyItemIds) : null;
  const setupSet = new Set(params.executionMode === 'pre_run_setup' ? params.setupItemIds || [] : []);

  const activeItems = (params.items || []).filter((it) => {
    if (setupSet.has(it.id)) return true;
    if (!it.selected) return false;
    if (onlySet && !onlySet.has(it.id) && !onlySet.has(it.itemId)) return false;
    return true;
  });

  return validateRequestAttachmentsPreflight(activeItems);
}

export interface ChainedPreflightValidationParams {
  steps: ChainStepDefinition[];
  collections: Collection[];
  openRequestDrafts?: ApiRequest[];
  runMode?: ChainedRunScopeMode;
  anchorStepId?: string;
  dataFile?: PerformanceDataFileMeta;
  dataRows?: Array<Record<string, string>>;
}

/**
 * Fail-fast pre-flight check before executing a Chained run.
 * Validates session Data File rows and binary/form-data Blob handles on resolved step requests.
 */
export function validateChainedRunnerPreflight(
  params: ChainedPreflightValidationParams
): RunnerPreflightValidationResult {
  const dataErr = validateDataFilePreflight(params.dataFile, params.dataRows);
  if (dataErr) return dataErr;

  const enabledSteps = (params.steps || []).filter((s) => s && s.enabled);
  const runMode = params.runMode || 'all';
  let executionSteps = enabledSteps;
  if (runMode === 'up_to' && params.anchorStepId) {
    const idx = enabledSteps.findIndex((s) => s.stepId === params.anchorStepId);
    if (idx >= 0) executionSteps = enabledSteps.slice(0, idx + 1);
  } else if (runMode === 'from' && params.anchorStepId) {
    const idx = enabledSteps.findIndex((s) => s.stepId === params.anchorStepId);
    if (idx >= 0) executionSteps = enabledSteps.slice(idx);
  }

  const resolvedRequests: Array<{ name: string; request?: ApiRequest }> = [];
  for (const step of executionSteps) {
    const live = resolveLiveChainStepRequest(step, params.collections, params.openRequestDrafts);
    if (!live.found || !live.request) continue;
    resolvedRequests.push({
      name: live.liveName,
      request: applyChainStepOverride(live.request, step.override),
    });
  }

  return validateRequestAttachmentsPreflight(resolvedRequests);
}
