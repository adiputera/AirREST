import type {
  ApiRequest,
  AuditActorMetadata,
  CloudConfig,
  CloudUser,
  Collection,
  CollectionItem,
  Environment,
  EnvironmentVariable,
  HistoryItem,
  PendingDuplicateIntent,
  PendingExampleIntent,
} from '../types/api';
import type { NativeCredentialScope } from '../types/credentials';
import type { ImportTargetBinding } from '../lib/importBatch';
import {
  buildExampleSummariesFromExamples,
  cloneSavedExampleSummaries,
  cloneSavedExamplesList,
} from '../lib/examples';
import { parsePathVariablesFromUrl } from '../lib/urlParams';
import { buildEnvironmentsFromDelta } from '../lib/cloudSyncTransformer';
import { mergeVariablesPreservingCurrentValues, sanitizeVariablesForUpstreamList } from '../lib/variables';
import { DEFAULT_OFFLINE_WORKSPACE_ID, type ApiStoreState } from './storeTypes';

export const FEATURE_POLICY_TTL_MS = 30 * 60 * 1000;
export const MAX_UNDO_HISTORY = 50;

export function matchesImportTarget(
  state: ApiStoreState,
  target: ImportTargetBinding,
  sessionGeneration: number,
): boolean {
  if (state.isSwitchingWorkspace) return false;
  const liveMode = state.workspaceMode === 'cloud' ? 'cloud' : 'offline';
  if (liveMode !== target.workspaceMode) return false;
  if (sessionGeneration !== target.sessionGeneration) return false;
  if (target.workspaceMode === 'offline') {
    return (state.activeOfflineWorkspaceId || DEFAULT_OFFLINE_WORKSPACE_ID) === target.offlineWorkspaceId;
  }
  if (!state.cloudConfig?.token) return false;
  return (
    state.cloudConfig?.activeScope?.type === target.scopeType &&
    state.cloudConfig?.activeScope?.id === target.scopeId &&
    state.cloudConfig?.user?.id === target.cloudUserId &&
    state.cloudConfig?.apiUrl === target.cloudApiUrl
  );
}

export function getNativeCredentialScope(config: Pick<CloudConfig, 'apiUrl' | 'user'>): NativeCredentialScope | null {
  const apiUrl = config.apiUrl?.trim();
  const userId = config.user?.id?.trim();
  return apiUrl && userId ? { apiUrl, userId } : null;
}

export function sameNativeCredentialScope(
  left: NativeCredentialScope | null | undefined,
  right: NativeCredentialScope | null | undefined,
): boolean {
  return Boolean(left && right && left.apiUrl === right.apiUrl && left.userId === right.userId);
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export const defaultRequest: ApiRequest = {
  id: 'req-default-1',
  name: 'New Request',
  description: '',
  method: 'GET',
  url: '',
  params: [{ id: 'p1', key: '', value: '', enabled: true }],
  pathVariables: [],
  headers: [{ id: 'h1', key: 'Accept', value: 'application/json', enabled: true }],
  auth: { type: 'none' },
  bodyType: 'none',
  rawType: 'text',
  bodyContent: '',
  graphqlQuery: '',
  graphqlVariables: '',
  bodyFormData: [],
  bodyUrlEncoded: [{ id: 'u1', key: '', value: '', enabled: true }],
  preRequestScript: '',
  postResponseScript: '',
  createdAt: Date.now(),
  updatedAt: Date.now(),
};

export function createInitialTab(): ApiRequest {
  return {
    id: generateId(),
    name: 'New Request',
    description: '',
    method: 'GET',
    url: '',
    params: [{ id: generateId(), key: '', value: '', enabled: true }],
    pathVariables: [],
    headers: [{ id: generateId(), key: '', value: '', enabled: true }],
    auth: { type: 'none' },
    bodyType: 'none',
    rawType: 'text',
    bodyContent: '',
    graphqlQuery: '',
    graphqlVariables: '',
    bodyFormData: [],
    bodyBinaryFile: undefined,
    bodyUrlEncoded: [{ id: generateId(), key: '', value: '', enabled: true }],
    preRequestScript: '',
    postResponseScript: '',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

export function hasLiveFile(value: unknown): value is File {
  return typeof Blob !== 'undefined' && value instanceof Blob;
}

export function isRequestIdentical(a: ApiRequest, b: ApiRequest): boolean {
  if (a.name !== b.name || (a.description || '') !== (b.description || '') || a.method !== b.method || a.url !== b.url) return false;
  if (a.bodyType !== b.bodyType || a.rawType !== b.rawType || a.bodyContent !== b.bodyContent) return false;
  if (a.graphqlQuery !== b.graphqlQuery || a.graphqlVariables !== b.graphqlVariables) return false;
  if (a.preRequestScript !== b.preRequestScript || a.postResponseScript !== b.postResponseScript) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

export function cloneRequestPreservingAttachments(request: ApiRequest): ApiRequest {
  const pathVariables = parsePathVariablesFromUrl(request.url, request.pathVariables);
  return {
    ...request,
    params: (request.params || []).map((item) => ({ ...item })),
    pathVariables: pathVariables.map((item) => ({ ...item })),
    headers: (request.headers || []).map((item) => ({ ...item })),
    bodyFormData: request.bodyFormData?.map((item) => ({ ...item })),
    bodyUrlEncoded: request.bodyUrlEncoded?.map((item) => ({ ...item })),
    bodyBinaryFile: request.bodyBinaryFile ? { ...request.bodyBinaryFile } : undefined,
    settings: request.settings ? { ...request.settings } : undefined,
  };
}

export function cloneCollectionPreservingAttachments(collection: Collection): Collection {
  const cloneItems = (items: CollectionItem[]): CollectionItem[] => items.map((item) => ({
    ...item,
    request: item.request ? cloneRequestPreservingAttachments(item.request) : undefined,
    examples: Array.isArray(item.examples) ? cloneSavedExamplesList(item.examples, false) : undefined,
    exampleSummaries: Array.isArray(item.exampleSummaries) ? cloneSavedExampleSummaries(item.exampleSummaries) : undefined,
    items: item.items ? cloneItems(item.items) : undefined,
  }));
  return { ...collection, items: cloneItems(collection.items || []) };
}

export function serializeRequestAttachments(request: ApiRequest): ApiRequest {
  const copy = cloneRequestPreservingAttachments(request);
  copy.bodyFormData = copy.bodyFormData?.map((item) => {
    if (item.type !== 'file') return item;
    const { file, ...metadata } = item;
    return {
      ...metadata,
      fileName: hasLiveFile(file) ? file.name : item.fileName || item.value || '',
      fileSize: hasLiveFile(file) ? file.size : item.fileSize || 0,
      fileType: hasLiveFile(file) ? file.type : item.fileType || '',
      needsReselection: true,
    };
  });
  if (copy.bodyBinaryFile) {
    const { file, ...metadata } = copy.bodyBinaryFile;
    copy.bodyBinaryFile = {
      ...metadata,
      name: hasLiveFile(file) ? file.name : metadata.name || 'unnamed file',
      size: hasLiveFile(file) ? file.size : metadata.size || 0,
      type: hasLiveFile(file) ? file.type : metadata.type || '',
      needsReselection: true,
    };
  }
  return copy;
}

export function normalizePersistedRequestAttachments(request: ApiRequest): ApiRequest {
  const copy = cloneRequestPreservingAttachments(request);
  copy.bodyFormData = copy.bodyFormData?.map((item) => {
    if (item.type !== 'file' || hasLiveFile(item.file)) return item;
    const { file: _invalidFile, ...metadata } = item;
    return {
      ...metadata,
      fileName: item.fileName || item.value || '',
      fileSize: item.fileSize || 0,
      fileType: item.fileType || '',
      needsReselection: true,
    };
  });
  if (copy.bodyBinaryFile && !hasLiveFile(copy.bodyBinaryFile.file)) {
    const { file: _invalidFile, ...metadata } = copy.bodyBinaryFile;
    copy.bodyBinaryFile = {
      ...metadata,
      name: metadata.name || 'unnamed file',
      size: metadata.size || 0,
      type: metadata.type || '',
      needsReselection: true,
    };
  }
  return copy;
}

export function serializeCollectionAttachments(collection: Collection): Collection {
  const serializeItems = (items: CollectionItem[]): CollectionItem[] => items.map((item) => ({
    ...item,
    request: item.request ? serializeRequestAttachments(item.request) : undefined,
    examples: Array.isArray(item.examples) ? cloneSavedExamplesList(item.examples, false) : undefined,
    exampleSummaries: Array.isArray(item.exampleSummaries) ? cloneSavedExampleSummaries(item.exampleSummaries) : undefined,
    items: item.items ? serializeItems(item.items) : undefined,
  }));
  return { ...collection, items: serializeItems(collection.items || []) };
}

export function normalizeCollectionAttachments(collection: Collection): Collection {
  const normalizeItems = (items: CollectionItem[]): CollectionItem[] => items.map((item) => {
    const resolvedId = item.request?.id || item.id;
    const isRequest = item.type === 'request';
    const hasExplicitLoadedFlag = typeof item.examplesLoaded === 'boolean';
    const clonedExamples = Array.isArray(item.examples) ? cloneSavedExamplesList(item.examples, false) : undefined;
    const clonedSummaries = Array.isArray(item.exampleSummaries)
      ? cloneSavedExampleSummaries(item.exampleSummaries)
      : clonedExamples
        ? buildExampleSummariesFromExamples(clonedExamples)
        : undefined;
    return {
      ...item,
      request: item.request ? {
        ...normalizePersistedRequestAttachments(item.request),
        id: resolvedId,
        name: item.name || item.request.name || 'Untitled Request',
      } : undefined,
      ...(isRequest
        ? {
          examples: clonedExamples ?? (hasExplicitLoadedFlag && !item.examplesLoaded ? undefined : []),
          ...(clonedSummaries ? { exampleSummaries: clonedSummaries } : {}),
          exampleCount:
            typeof item.exampleCount === 'number'
              ? item.exampleCount
              : clonedExamples
                ? clonedExamples.length
                : clonedSummaries
                  ? clonedSummaries.length
                  : 0,
          examplesLoaded: hasExplicitLoadedFlag ? item.examplesLoaded : true,
        }
        : {}),
      items: item.items ? normalizeItems(item.items) : undefined,
    };
  });
  return { ...collection, items: normalizeItems(collection.items || []) };
}

export function ensureUniqueCollectionItemIds(collections: Collection[]): Collection[] {
  const seenIds = new Set<string>();

  const processItems = (items: CollectionItem[]): CollectionItem[] => {
    return (items || []).map((item) => {
      let itemId = item.id;
      if (seenIds.has(itemId)) {
        itemId = generateId();
      }
      seenIds.add(itemId);

      const updatedRequest = item.request
        ? {
          ...item.request,
          id: itemId,
        }
        : undefined;

      return {
        ...item,
        id: itemId,
        request: updatedRequest,
        items: item.items ? processItems(item.items) : undefined,
      };
    });
  };

  return (collections || []).map((col) => ({
    ...col,
    items: processItems(col.items || []),
  }));
}

export function serializeHistoryAttachments(history: HistoryItem[]): HistoryItem[] {
  return history.map((entry) => ({
    ...entry,
    request: serializeRequestAttachments(entry.request),
    response: entry.response
      ? {
        ...entry.response,
        blobUrl: undefined,
        rawBodyId: undefined,
        scriptLogs: undefined,
        capturedRequest: entry.response.capturedRequest
          ? serializeRequestAttachments(entry.response.capturedRequest)
          : undefined,
      }
      : undefined,
  }));
}

export function normalizeHistoryAttachments(history: HistoryItem[]): HistoryItem[] {
  return history.map((entry) => ({
    ...entry,
    request: normalizePersistedRequestAttachments(entry.request),
    response: entry.response
      ? {
        ...entry.response,
        blobUrl: undefined,
        rawBodyId: undefined,
        scriptLogs: undefined,
        capturedRequest: entry.response.capturedRequest
          ? normalizePersistedRequestAttachments(entry.response.capturedRequest)
          : undefined,
      }
      : undefined,
  }));
}

export const withoutPendingDuplicateIntent = (
  intents: Record<string, PendingDuplicateIntent> | undefined,
  targetOpId: string,
): Record<string, PendingDuplicateIntent> => {
  if (!intents || !(targetOpId in intents)) return intents || {};
  const next = { ...intents };
  delete next[targetOpId];
  return next;
};

export const withoutPendingExampleIntent = (
  intents: Record<string, PendingExampleIntent> | undefined,
  targetOpId: string,
): Record<string, PendingExampleIntent> => {
  if (!intents || !(targetOpId in intents)) return intents || {};
  const next = { ...intents };
  delete next[targetOpId];
  return next;
};

export const prunePendingExampleIntentsForTarget = (
  intents: Record<string, PendingExampleIntent> | undefined,
  collectionId: string,
  itemIds?: Set<string>,
): Record<string, PendingExampleIntent> => {
  if (!intents) return {};
  let changed = false;
  const next: Record<string, PendingExampleIntent> = {};
  for (const [opId, intent] of Object.entries(intents)) {
    const matchesCol = intent.collectionId === collectionId;
    const matchesItem = !itemIds || itemIds.has(intent.itemId);
    if (matchesCol && matchesItem) {
      changed = true;
      continue;
    }
    next[opId] = intent;
  }
  return changed ? next : intents;
};

export const withReconcileRequiredIntent = (
  intents: Record<string, PendingDuplicateIntent> | undefined,
  targetOpId: string,
  fallbackIntent: PendingDuplicateIntent,
  errorMessage: string,
): Record<string, PendingDuplicateIntent> => ({
  ...(intents || {}),
  [targetOpId]: {
    ...(intents?.[targetOpId] || fallbackIntent),
    status: 'reconcile_required',
    lastError: errorMessage,
  },
});

export function sanitizeVariablesForUpstream(vars: EnvironmentVariable[]) {
  return sanitizeVariablesForUpstreamList(vars);
}

export function getRemoteEnvironment(data: unknown): Environment | null {
  const candidate = (data as { environment?: unknown })?.environment || data;
  return buildEnvironmentsFromDelta(candidate ? [candidate] : [])[0] || null;
}

export function preserveCurrentValues(remote: Environment, local: Environment): Environment {
  return {
    ...remote,
    variables: mergeVariablesPreservingCurrentValues(remote.variables, local.variables),
  };
}

export function preserveCollectionCurrentValues(remote: Collection, local?: Collection): Collection {
  if (!local) return remote;
  return {
    ...remote,
    variables: mergeVariablesPreservingCurrentValues(remote.variables, local.variables),
  };
}

/**
 * Builds optimistic creator + modifier metadata from the signed-in cloud user.
 */
export function buildCloudActorCreatePatch(user?: CloudUser | null): AuditActorMetadata {
  if (!user?.id) return {};
  return {
    createdBy: user.id,
    createdByName: user.name ?? null,
    createdByEmail: user.email ?? null,
    createdByInactive: false,
    lastModifiedBy: user.id,
    lastModifiedByName: user.name ?? null,
    lastModifiedByEmail: user.email ?? null,
    lastModifiedByInactive: false,
  };
}

/**
 * Builds optimistic last-modified actor metadata from the signed-in cloud user.
 */
export function buildCloudActorModifyPatch(user?: CloudUser | null): AuditActorMetadata {
  if (!user?.id) return {};
  return {
    lastModifiedBy: user.id,
    lastModifiedByName: user.name ?? null,
    lastModifiedByEmail: user.email ?? null,
    lastModifiedByInactive: false,
  };
}

/**
 * Extracts timestamp and actor audit metadata returned from backend create/update responses.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function buildServerAuditSyncPatch(remote: any, includeModified = true): Partial<Pick<Environment, 'createdAt' | 'updatedAt'>> & AuditActorMetadata {
  if (!remote || typeof remote !== 'object') return {};
  const patch: Partial<Pick<Environment, 'createdAt' | 'updatedAt'>> & AuditActorMetadata = {};
  if (typeof remote.created_at === 'string') {
    const ms = Date.parse(remote.created_at);
    if (Number.isFinite(ms)) patch.createdAt = ms;
  }
  if ('created_by' in remote) patch.createdBy = remote.created_by ?? null;
  if ('created_by_name' in remote) patch.createdByName = remote.created_by_name ?? null;
  if ('created_by_email' in remote) patch.createdByEmail = remote.created_by_email ?? null;
  if ('created_by_inactive' in remote) patch.createdByInactive = Boolean(remote.created_by_inactive);

  if (includeModified) {
    if (typeof remote.updated_at === 'string') {
      const ms = Date.parse(remote.updated_at);
      if (Number.isFinite(ms)) patch.updatedAt = ms;
    }
    if ('last_modified_by' in remote) patch.lastModifiedBy = remote.last_modified_by ?? null;
    if ('last_modified_by_name' in remote) patch.lastModifiedByName = remote.last_modified_by_name ?? null;
    if ('last_modified_by_email' in remote) patch.lastModifiedByEmail = remote.last_modified_by_email ?? null;
    if ('last_modified_by_inactive' in remote) patch.lastModifiedByInactive = Boolean(remote.last_modified_by_inactive);
  }

  return patch;
}

const LOCAL_SSL_STORAGE_KEY = 'airrest_local_ssl_bypass_v1';
const MAX_LOCAL_SSL_ENTRIES = 500;
const localSslMemoryFallback = new Map<string, boolean>();

function readLocalSslStoreMap(): Record<string, boolean> {
  if (typeof globalThis.localStorage === 'undefined') {
    return Object.fromEntries(localSslMemoryFallback.entries());
  }
  try {
    const raw = globalThis.localStorage.getItem(LOCAL_SSL_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof key === 'string' && key && value === true) {
        result[key] = true;
      }
    }
    return result;
  } catch {
    return Object.fromEntries(localSslMemoryFallback.entries());
  }
}

function writeLocalSslStoreMap(map: Record<string, boolean>): void {
  const entries = Object.entries(map).filter(([, value]) => value === true);
  const bounded =
    entries.length > MAX_LOCAL_SSL_ENTRIES
      ? entries.slice(entries.length - MAX_LOCAL_SSL_ENTRIES)
      : entries;

  localSslMemoryFallback.clear();
  for (const [k, v] of bounded) {
    localSslMemoryFallback.set(k, v);
  }

  if (typeof globalThis.localStorage === 'undefined') return;
  try {
    if (bounded.length === 0) {
      globalThis.localStorage.removeItem(LOCAL_SSL_STORAGE_KEY);
    } else {
      globalThis.localStorage.setItem(LOCAL_SSL_STORAGE_KEY, JSON.stringify(Object.fromEntries(bounded)));
    }
  } catch {
    // Ignore storage quota or private-mode access errors; memory fallback remains active.
  }
}

/**
 * Returns whether local TLS certificate verification bypass is enabled on this device
 * for the given request ID. Never synced to Cloud or exported.
 */
export function getLocalIgnoreSslErrors(requestId?: string | null): boolean {
  const id = String(requestId || '').trim();
  if (!id) return false;
  return readLocalSslStoreMap()[id] === true;
}

/**
 * Persists device-local TLS certificate verification bypass for the given request ID.
 */
export function setLocalIgnoreSslErrors(requestId: string | undefined | null, enabled: boolean): void {
  const id = String(requestId || '').trim();
  if (!id) return;
  const map = readLocalSslStoreMap();
  if (enabled) {
    delete map[id];
    map[id] = true;
  } else {
    delete map[id];
  }
  writeLocalSslStoreMap(map);
}

/**
 * Removes any device-local TLS bypass flag for a deleted request/tab ID.
 */
export function removeLocalIgnoreSslErrors(requestId?: string | null): void {
  setLocalIgnoreSslErrors(requestId, false);
}
