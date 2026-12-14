import {
  AuditActorMetadata,
  AuthConfig,
  BodyType,
  Collection,
  CollectionAuthType,
  CollectionItem,
  Environment,
  EnvironmentVariable,
  FormDataItem,
  HttpMethod,
  ApiRequest,
  KeyValuePair,
  ProjectRole,
  RawType,
  SavedExample,
  SavedExampleSummary,
} from '../types/api';
import { buildExampleSummariesFromExamples, cloneSavedExamplesList, cloneSavedExampleSummaries } from './examples';
import { parsePathVariablesFromUrl } from './urlParams';
import { normalizeVariablesArray } from './variables';
import { normalizeCollectionAuth, normalizeItemAuth } from './authHeaders';

export interface CloudRawRecord {
  [key: string]: unknown;
}

export interface CloudRawCollectionItem extends CloudRawRecord {
  id?: string;
  parent_id?: string | null;
  type?: string;
  name?: string;
  description?: string | null;
  method?: string;
  url?: string;
  params?: unknown;
  path_variables?: unknown;
  headers?: unknown;
  auth?: unknown;
  body_type?: BodyType;
  raw_type?: RawType;
  body_content?: string;
  graphql_query?: string;
  graphql_variables?: string;
  body_form_data?: unknown;
  pre_request_script?: string;
  post_response_script?: string;
  settings?: unknown;
  sort_order?: number;
  version?: number;
  deleted_at?: string | null;
  created_at?: unknown;
  updated_at?: unknown;
  examples?: unknown;
  example_summaries?: unknown;
  example_count?: number;
  examples_loaded?: boolean;
  example_summaries_truncated?: boolean;
}

export interface CloudRawCollection extends CloudRawRecord {
  id?: string;
  name?: string;
  description?: string | null;
  variables?: unknown;
  auth?: unknown;
  version?: number;
  min_role?: ProjectRole;
  created_at?: unknown;
  updated_at?: unknown;
  deleted_at?: string | null;
  items?: CloudRawCollectionItem[];
}

export interface CloudRawEnvironment extends CloudRawRecord {
  id?: string;
  name?: string;
  variables?: unknown;
  min_role?: ProjectRole;
  version?: number;
  deleted_at?: string | null;
  created_at?: unknown;
  updated_at?: unknown;
}

const VALID_HTTP_METHODS = new Set<HttpMethod>(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

function normalizeHttpMethod(method: unknown): HttpMethod {
  const upper = typeof method === 'string' ? method.toUpperCase() : 'GET';
  return VALID_HTTP_METHODS.has(upper as HttpMethod) ? (upper as HttpMethod) : 'GET';
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function extractAuditActorMetadata(raw: Record<string, unknown> | null | undefined): AuditActorMetadata {
  if (!raw || typeof raw !== 'object') return {};
  const meta: AuditActorMetadata = {};
  if ('created_by' in raw) meta.createdBy = (raw.created_by as string | null | undefined) ?? null;
  if ('created_by_name' in raw) meta.createdByName = (raw.created_by_name as string | null | undefined) ?? null;
  if ('created_by_email' in raw) meta.createdByEmail = (raw.created_by_email as string | null | undefined) ?? null;
  if (raw.created_by_inactive === true) meta.createdByInactive = true;
  if ('last_modified_by' in raw) meta.lastModifiedBy = (raw.last_modified_by as string | null | undefined) ?? null;
  if ('last_modified_by_name' in raw) meta.lastModifiedByName = (raw.last_modified_by_name as string | null | undefined) ?? null;
  if ('last_modified_by_email' in raw) meta.lastModifiedByEmail = (raw.last_modified_by_email as string | null | undefined) ?? null;
  if (raw.last_modified_by_inactive === true) meta.lastModifiedByInactive = true;
  return meta;
}

function parseTimestampMs(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) return ms;
  }
  return undefined;
}


/**
 * Builds a single frontend Collection from a detailed backend collection object (with its items).
 */
export function buildCollectionFromDetails(bc: CloudRawCollection): Collection {
  const colItems = (bc.items || []).filter((item) => !item.deleted_at);
  const nestedItems = buildItemTree(colItems, null);

  return {
    id: String(bc.id || ''),
    name: String(bc.name || ''),
    description: bc.description || '',
    variables: normalizeVariablesArray(bc.variables as Parameters<typeof normalizeVariablesArray>[0]),
    auth: normalizeCollectionAuth(safeJsonObject<{ type: CollectionAuthType }>(bc.auth, { type: 'none' })),
    items: nestedItems,
    version: typeof bc.version === 'number' ? bc.version : undefined,
    minRole: bc.min_role || 'reader',
    isPartial: false,
    createdAt: parseTimestampMs(bc.created_at) ?? Date.now(),
    updatedAt: parseTimestampMs(bc.updated_at) ?? Date.now(),
    ...extractAuditActorMetadata(bc),
    _origin: 'cloud',
  };
}

export const MAX_TREE_DEPTH = 32;

export function buildItemTree(
  items: CloudRawCollectionItem[],
  parentId: string | null = null,
  depth: number = 0,
  visited: Set<string> = new Set(),
  groupedByParent?: Map<string | null, CloudRawCollectionItem[]>
): CollectionItem[] {
  if (depth > MAX_TREE_DEPTH || !Array.isArray(items)) {
    return [];
  }

  // Pre-group by parent_id on root invocation to reduce complexity from O(N^2) to O(N)
  let parentMap = groupedByParent;
  if (!parentMap) {
    parentMap = new Map<string | null, CloudRawCollectionItem[]>();
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const pid = item.parent_id || null;
      const list = parentMap.get(pid);
      if (list) {
        list.push(item);
      } else {
        parentMap.set(pid, [item]);
      }
    }
  }

  const matching = parentMap.get(parentId) || [];
  // Sort by sort_order
  const sorted = [...matching].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

  return sorted.flatMap<CollectionItem>((item) => {
    if (!item.id || visited.has(item.id)) {
      // Detected cycle or missing ID; break recursion safely
      return [];
    }

    const nextVisited = new Set(visited);
    nextVisited.add(item.id);

    const itemAudit = extractAuditActorMetadata(item);
    const itemCreatedAt = parseTimestampMs(item.created_at);
    const itemUpdatedAt = parseTimestampMs(item.updated_at);

    if (item.type === 'folder') {
      const folderRawAuth = item.auth !== undefined && item.auth !== null
        ? safeJsonObject<AuthConfig | undefined>(item.auth, undefined)
        : undefined;
      return [{
        id: item.id,
        name: item.name || '',
        ...(typeof item.description === 'string' && item.description ? { description: item.description } : {}),
        ...(folderRawAuth ? { auth: normalizeItemAuth(folderRawAuth, 'inherit') } : {}),
        type: 'folder' as const,
        ...(typeof item.version === 'number' ? { version: item.version } : {}),
        ...(itemCreatedAt !== undefined ? { createdAt: itemCreatedAt } : {}),
        ...(itemUpdatedAt !== undefined ? { updatedAt: itemUpdatedAt } : {}),
        ...itemAudit,
        items: buildItemTree(items, item.id, depth + 1, nextVisited, parentMap),
      }];
    }

    // Parse request
    const reqDescription = typeof item.description === 'string' ? item.description : '';
    const parsedSettings = safeRequestSettings(item.settings);
    const req: ApiRequest = {
      id: item.id,
      name: item.name || '',
      description: reqDescription,
      method: normalizeHttpMethod(item.method),
      url: item.url || '',
      params: safeJsonArray(item.params, [{ id: 'p1', key: '', value: '', enabled: true }]),
      pathVariables: parsePathVariablesFromUrl(item.url || '', safeJsonArray(item.path_variables, [])),
      headers: safeJsonArray(item.headers, [{ id: 'h1', key: 'Accept', value: 'application/json', enabled: true }]),
      auth: safeJsonObject<AuthConfig>(item.auth, { type: 'none' }),
      bodyType: item.body_type || 'none',
      rawType: item.raw_type || 'text',
      bodyContent: item.body_content || '',
      graphqlQuery: item.graphql_query || '',
      graphqlVariables: item.graphql_variables || '',
      bodyFormData: item.body_type === 'x-www-form-urlencoded' ? [] : safeFormDataArray(item.body_form_data, []),
      bodyUrlEncoded: item.body_type === 'x-www-form-urlencoded' ? safeJsonArray(item.body_form_data, []) : [],
      preRequestScript: item.pre_request_script || '',
      postResponseScript: item.post_response_script || '',
      ...(parsedSettings ? { settings: parsedSettings } : {}),
      createdAt: itemCreatedAt ?? Date.now(),
      updatedAt: itemUpdatedAt ?? Date.now(),
      ...itemAudit,
    };

    let examples: SavedExample[] | undefined;
    if (Array.isArray(item.examples)) {
      examples = cloneSavedExamplesList(item.examples as SavedExample[]);
    } else if (typeof item.examples === 'string' && item.examples.trim()) {
      const parsedEx = safeJsonParse<unknown>(item.examples, undefined);
      if (Array.isArray(parsedEx)) {
        examples = cloneSavedExamplesList(parsedEx as SavedExample[]);
      }
    }

    const exampleSummaries: SavedExampleSummary[] | undefined = Array.isArray(item.example_summaries)
      ? cloneSavedExampleSummaries(item.example_summaries as SavedExampleSummary[])
      : examples
        ? buildExampleSummariesFromExamples(examples)
        : undefined;
    const exampleCount =
      typeof item.example_count === 'number'
        ? item.example_count
        : examples
          ? examples.length
          : exampleSummaries
            ? exampleSummaries.length
            : 0;
    const examplesLoaded =
      typeof item.examples_loaded === 'boolean'
        ? item.examples_loaded
        : Array.isArray(examples)
          ? true
          : exampleCount === 0;

    return [{
      id: item.id,
      name: item.name || '',
      ...(reqDescription ? { description: reqDescription } : {}),
      type: 'request' as const,
      request: req,
      ...(typeof item.version === 'number' ? { version: item.version } : {}),
      ...(itemCreatedAt !== undefined ? { createdAt: itemCreatedAt } : {}),
      ...(itemUpdatedAt !== undefined ? { updatedAt: itemUpdatedAt } : {}),
      ...itemAudit,
      ...(examples ? { examples } : exampleCount === 0 ? { examples: [] } : {}),
      ...(exampleSummaries ? { exampleSummaries } : {}),
      exampleCount,
      ...(item.example_summaries_truncated === true ? { exampleSummariesTruncated: true } : {}),
      examplesLoaded,
    }];
  });
}

/**
 * Transforms backend environment rows into frontend Environment models.
 */
export function buildEnvironmentsFromDelta(backendEnvs: readonly unknown[]): Environment[] {
  return (backendEnvs || [])
    .filter(isPlainRecord)
    .filter((e) => !e.deleted_at)
    .map((e) => {
      const parsedVars = safeJsonArray(e.variables, []);
      const variables: EnvironmentVariable[] = (Array.isArray(parsedVars) ? parsedVars : []).map((rawVar) => {
        const v: Record<string, unknown> = rawVar;
        const initialVal = String(v.initialValue ?? v.initial_value ?? v.value ?? '');
        const currentVal = String(v.currentValue ?? v.current_value ?? v.value ?? initialVal);
        return {
          id: String(v.id || Math.random().toString(36).substring(2, 9)),
          key: String(v.key ?? ''),
          value: initialVal,
          initialValue: initialVal,
          currentValue: currentVal,
          enabled: v.enabled !== false,
        };
      });
      return {
        id: String(e.id || ''),
        name: String(e.name || ''),
        variables,
        minRole: (e.min_role as ProjectRole | undefined) || 'reader',
        version: typeof e.version === 'number' ? e.version : 1,
        createdAt: parseTimestampMs(e.created_at) ?? Date.now(),
        updatedAt: parseTimestampMs(e.updated_at) ?? Date.now(),
        ...extractAuditActorMetadata(e),
      };
    });
}

export function safeJsonArray(
  val: unknown,
  fallback: KeyValuePair[],
): Array<KeyValuePair & Record<string, unknown>> {
  if (val === null || val === undefined) return fallback as Array<KeyValuePair & Record<string, unknown>>;
  let parsed: unknown = val;
  if (typeof val === 'string') {
    try {
      parsed = JSON.parse(val);
    } catch {
      return fallback as Array<KeyValuePair & Record<string, unknown>>;
    }
  }
  if (!Array.isArray(parsed)) return fallback as Array<KeyValuePair & Record<string, unknown>>;
  return parsed
    .filter(isPlainRecord)
    .map((item) => ({
      id: String(item.id || Math.random().toString(36).substring(2, 9)),
      key: String(item.key ?? ''),
      value: String(item.value ?? ''),
      enabled: item.enabled !== false,
      ...(item.description ? { description: String(item.description) } : {}),
      ...(item.type ? { type: item.type } : {}),
    }));
}

/**
 * Parses form-data rows while retaining typed attachment metadata allowlist fields.
 */
export function safeFormDataArray(val: unknown, fallback: FormDataItem[]): FormDataItem[] {
  if (val === null || val === undefined) return fallback;
  let parsed: unknown = val;
  if (typeof val === 'string') {
    try {
      parsed = JSON.parse(val);
    } catch {
      return fallback;
    }
  }
  if (!Array.isArray(parsed)) return fallback;
  return parsed
    .filter(isPlainRecord)
    .map((item): FormDataItem => {
      const type: 'text' | 'file' = item.type === 'file' ? 'file' : 'text';
      const entry: FormDataItem = {
        id: String(item.id || Math.random().toString(36).substring(2, 9)),
        key: String(item.key ?? ''),
        type,
        value: String(item.value ?? ''),
        ...(typeof item.contentType === 'string' && item.contentType.trim()
          ? { contentType: item.contentType.trim() }
          : {}),
        enabled: item.enabled !== false,
      };
      if (type === 'file') {
        if (typeof item.fileName === 'string') entry.fileName = item.fileName;
        if (typeof item.fileSize === 'number' && Number.isFinite(item.fileSize) && item.fileSize >= 0) {
          entry.fileSize = item.fileSize;
        }
        if (typeof item.fileType === 'string') entry.fileType = item.fileType;
        if (typeof item.needsReselection === 'boolean') entry.needsReselection = item.needsReselection;
      }
      return entry;
    });
}

export function safeRequestSettings(val: unknown): ApiRequest['settings'] | undefined {
  if (val === null || val === undefined) return undefined;
  let parsed: unknown = val;
  if (typeof val === 'string') {
    try {
      parsed = JSON.parse(val);
    } catch {
      return undefined;
    }
  }
  if (!isPlainRecord(parsed)) return undefined;
  const out: NonNullable<ApiRequest['settings']> = {};
  if (typeof parsed.followRedirects === 'boolean') {
    out.followRedirects = parsed.followRedirects;
  }
  if (typeof parsed.timeoutMs === 'number' && Number.isFinite(parsed.timeoutMs)) {
    const truncated = Math.trunc(parsed.timeoutMs);
    out.timeoutMs = truncated <= 0 ? 0 : Math.min(600_000, truncated);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function safeJsonObject<T = Record<string, unknown>>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  let parsed: unknown = val;
  if (typeof val === 'string') {
    try {
      parsed = JSON.parse(val);
    } catch {
      return fallback;
    }
  }
  if (!isPlainRecord(parsed)) return fallback;
  return parsed as T;
}

export function safeJsonParse<T = unknown>(val: unknown, fallback: T): T {
  if (!val) return fallback;
  if (typeof val === 'object') return val as T;
  if (typeof val !== 'string') return fallback;
  try {
    return JSON.parse(val) as T;
  } catch {
    return fallback;
  }
}
