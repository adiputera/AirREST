import {
  ApiRequest,
  AuthConfig,
  Collection,
  CollectionItem,
  KeyValuePair,
  OAuth2Config,
  StoredOAuth2Token,
} from '../types/api';

export interface AuthResolutionSource {
  kind: 'request' | 'folder' | 'collection' | 'none';
  collectionId?: string;
  folderId?: string;
  name?: string;
}

export interface ResolvedInheritedAuth {
  effectiveAuth: AuthConfig;
  isInherited: boolean;
  source: AuthResolutionSource;
}

export interface ItemAncestorChain {
  collection: Collection;
  /** Outermost ancestor folder first, innermost parent folder last (excludes target item itself). */
  ancestorFolders: CollectionItem[];
  item: CollectionItem;
}

export interface AuthQueryPreview {
  id: string;
  key: string;
  resolvedKey: string;
  value: string;
  valueType: 'password';
  authType: 'apikey' | 'oauth2';
}

export interface EditorQueryParamsAnalysis {
  authPreview: AuthQueryPreview | null;
  warningsById: Record<string, string>;
  overriddenIds: Set<string>;
  effectiveCount: number;
}

export interface EffectiveAuthHeader {
  key: string;
  normalizedKey: string;
  value: string;
  authType: 'bearer' | 'basic' | 'apikey' | 'oauth2';
  basicCredentials?: {
    username: string;
    password: string;
  };
}

export interface EffectiveAuthQueryParam {
  key: string;
  value: string;
  authType: 'apikey' | 'oauth2';
}

export interface AuthHeaderPreview {
  id: string;
  key: string;
  normalizedKey: string;
  displayKey: string;
  value: string;
  valueType: 'text' | 'password';
  authType: 'bearer' | 'basic' | 'apikey' | 'oauth2';
}

export interface BodyContentTypeHeader {
  key: 'Content-Type';
  normalizedKey: 'content-type';
  value: string;
  isManagedByRuntime: boolean;
}

export interface BodyContentTypePreview {
  id: string;
  key: 'Content-Type';
  normalizedKey: 'content-type';
  value: string;
  valueType: 'text';
  isManagedByRuntime: boolean;
  isOverridden: boolean;
  overriddenBy?: 'auth' | 'manual';
}

export interface ResolvedManualHeader {
  id: string;
  key: string;
  value: string;
}

export interface EditorHeadersAnalysis {
  authPreview: AuthHeaderPreview | null;
  bodyContentTypePreview: BodyContentTypePreview | null;
  warningsById: Record<string, string>;
  overriddenIds: Set<string>;
  effectiveCount: number;
}

export type BodyContentTypeSource = Pick<ApiRequest, 'method' | 'bodyType' | 'rawType' | 'bodyBinaryFile'>;

export type VariableResolver = (input: string) => string;

/**
 * Normalizes an HTTP header name for case-insensitive comparison.
 */
export function normalizeHeaderName(name: string): string {
  return String(name ?? '').trim().toLowerCase();
}

/**
 * Resolves {{variable}} placeholders using a static variable map only,
 * leaving dynamic built-in tokens (e.g. {{$guid}}, {{$randomInt}}) and
 * unresolved placeholders untouched for safe UI preview rendering.
 */
export function interpolateStaticVariables(
  input: string,
  variables: Record<string, string> = {}
): string {
  if (!input) return input;
  return input.replace(/\{\{([^{}]+)\}\}/g, (match, varName) => {
    const trimmed = varName.trim();
    if (Object.prototype.hasOwnProperty.call(variables, trimmed) && variables[trimmed] !== undefined) {
      return variables[trimmed];
    }
    return match;
  });
}

/**
 * Encodes Basic Auth credentials using UTF-8 compatible Base64.
 */
export function encodeBasicCredentials(username: string, password: string): string {
  const raw = `${username}:${password}`;
  try {
    return btoa(unescape(encodeURIComponent(raw)));
  } catch {
    return btoa(raw);
  }
}

/**
 * Decodes Base64 Basic Auth credentials (`username:password`) using UTF-8.
 */
export function decodeBasicCredentials(b64: string): { username: string; password: string } | null {
  try {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const decoded = typeof TextDecoder !== 'undefined'
      ? new TextDecoder('utf-8', { fatal: false }).decode(bytes)
      : binary;
    const colonIdx = decoded.indexOf(':');
    if (colonIdx < 0) return null;
    return {
      username: decoded.substring(0, colonIdx),
      password: decoded.substring(colonIdx + 1),
    };
  } catch {
    return null;
  }
}

/**
 * Formats the warning message shown when an active manual header is overridden by Auth.
 */
export function formatOverriddenHeaderWarning(authHeaderName: string): string {
  const normalized = normalizeHeaderName(authHeaderName);
  const displayHeaderName = normalized === 'authorization'
    ? 'Authorization'
    : String(authHeaderName ?? '').trim();
  return `This is a duplicate header and will be overridden by the ${displayHeaderName} header set in Auth tab`;
}

/**
 * Formats the warning message shown when an active manual Content-Type header
 * is automatically overridden on multipart/form-data requests.
 */
export function formatFormDataContentTypeWarning(): string {
  return 'This is a duplicate header and will be overridden by the Content-Type header managed automatically for form-data in Body tab';
}

/**
 * Resolves the Content-Type header implied by the active request method and Body configuration.
 * Returns null for GET/HEAD requests or bodyType "none".
 */
export function resolveBodyContentTypeHeader(
  bodySource?: BodyContentTypeSource | null
): BodyContentTypeHeader | null {
  if (!bodySource) return null;
  const method = String(bodySource.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') return null;

  const { bodyType, rawType, bodyBinaryFile } = bodySource;
  if (bodyType === 'json' || (bodyType === 'raw' && rawType === 'json')) {
    return { key: 'Content-Type', normalizedKey: 'content-type', value: 'application/json', isManagedByRuntime: false };
  }
  if (bodyType === 'graphql') {
    return { key: 'Content-Type', normalizedKey: 'content-type', value: 'application/json', isManagedByRuntime: false };
  }
  if (bodyType === 'xml' || (bodyType === 'raw' && rawType === 'xml')) {
    return { key: 'Content-Type', normalizedKey: 'content-type', value: 'application/xml', isManagedByRuntime: false };
  }
  if (bodyType === 'raw' && rawType === 'html') {
    return { key: 'Content-Type', normalizedKey: 'content-type', value: 'text/html', isManagedByRuntime: false };
  }
  if (bodyType === 'raw') {
    return { key: 'Content-Type', normalizedKey: 'content-type', value: 'text/plain', isManagedByRuntime: false };
  }
  if (bodyType === 'x-www-form-urlencoded') {
    return { key: 'Content-Type', normalizedKey: 'content-type', value: 'application/x-www-form-urlencoded', isManagedByRuntime: false };
  }
  if (bodyType === 'form-data') {
    return { key: 'Content-Type', normalizedKey: 'content-type', value: 'multipart/form-data', isManagedByRuntime: true };
  }
  if (bodyType === 'binary') {
    return {
      key: 'Content-Type',
      normalizedKey: 'content-type',
      value: bodyBinaryFile?.type || 'application/octet-stream',
      isManagedByRuntime: false,
    };
  }
  return null;
}

function resolveOAuth2Parts(
  oauth2: OAuth2Config | undefined,
  localTokensById: Record<string, StoredOAuth2Token> = {},
  resolveVariable: VariableResolver = (s) => s
): {
  rawToken: string;
  resolvedToken: string;
  addTo: 'header' | 'query';
  headerPrefix: string;
  queryParamKey: string;
} | null {
  if (!oauth2) return null;
  const selectedId = String(oauth2.selectedTokenId ?? '').trim();
  const stored = selectedId ? localTokensById[selectedId] : undefined;
  let rawToken = '';
  let resolvedToken = '';
  if (stored) {
    const candidate =
      oauth2.tokenSource === 'id_token'
        ? (stored.idToken || stored.accessToken || '')
        : (stored.accessToken || '');
    rawToken = candidate.trim();
    resolvedToken = rawToken;
  }
  if (!rawToken) {
    const manual = String(oauth2.accessToken ?? '').trim();
    if (manual) {
      rawToken = manual;
      resolvedToken = resolveVariable(manual).trim();
    }
  }
  if (!rawToken || !resolvedToken) return null;

  const addTo = oauth2.addTokenTo === 'query' ? 'query' : 'header';
  const rawPrefix = oauth2.headerPrefix !== undefined ? String(oauth2.headerPrefix) : 'Bearer';
  const headerPrefix = resolveVariable(rawPrefix).trim();
  const rawQueryKey = String(oauth2.queryParamKey ?? '').trim() || 'access_token';
  const queryParamKey = resolveVariable(rawQueryKey).trim() || 'access_token';

  return {
    rawToken,
    resolvedToken,
    addTo,
    headerPrefix,
    queryParamKey,
  };
}

/**
 * Resolves the effective header generated by the request's Auth configuration
 * for request dispatch and cURL export. Returns null when Auth does not emit a header.
 */
export function resolveEffectiveAuthHeader(
  auth?: AuthConfig | null,
  resolveVariable: VariableResolver = (s) => s,
  localTokensById: Record<string, StoredOAuth2Token> = {}
): EffectiveAuthHeader | null {
  if (!auth || auth.type === 'none' || auth.type === 'inherit') {
    return null;
  }

  if (auth.type === 'bearer') {
    const rawToken = String(auth.bearerToken ?? '').trim();
    if (!rawToken) return null;
    const token = resolveVariable(rawToken);
    return {
      key: 'Authorization',
      normalizedKey: 'authorization',
      value: `Bearer ${token}`,
      authType: 'bearer',
    };
  }

  if (auth.type === 'oauth2') {
    const parts = resolveOAuth2Parts(auth.oauth2, localTokensById, resolveVariable);
    if (!parts || parts.addTo === 'query') return null;
    const headerVal = parts.headerPrefix
      ? `${parts.headerPrefix} ${parts.resolvedToken}`
      : parts.resolvedToken;
    return {
      key: 'Authorization',
      normalizedKey: 'authorization',
      value: headerVal,
      authType: 'oauth2',
    };
  }

  if (auth.type === 'basic') {
    const rawUser = String(auth.basicUsername ?? '');
    const rawPass = String(auth.basicPassword ?? '');
    if (rawUser === '' && rawPass === '') return null;
    const username = resolveVariable(rawUser);
    const password = resolveVariable(rawPass);
    const credentials = encodeBasicCredentials(username, password);
    return {
      key: 'Authorization',
      normalizedKey: 'authorization',
      value: `Basic ${credentials}`,
      authType: 'basic',
      basicCredentials: { username, password },
    };
  }

  if (auth.type === 'apikey') {
    if (auth.apiKeyIn === 'query') return null;
    const rawKey = String(auth.apiKeyKey ?? '').trim();
    const rawValue = String(auth.apiKeyValue ?? '').trim();
    if (!rawKey || !rawValue) return null;
    const resolvedKey = resolveVariable(rawKey).trim();
    if (!resolvedKey) return null;
    const resolvedValue = resolveVariable(rawValue);
    return {
      key: resolvedKey,
      normalizedKey: normalizeHeaderName(resolvedKey),
      value: resolvedValue,
      authType: 'apikey',
    };
  }

  return null;
}

/**
 * Resolves the effective query parameter generated by API Key (in query) or OAuth 2.0 (in query).
 */
export function resolveEffectiveAuthQueryParam(
  auth?: AuthConfig | null,
  resolveVariable: VariableResolver = (s) => s,
  localTokensById: Record<string, StoredOAuth2Token> = {}
): EffectiveAuthQueryParam | null {
  if (!auth || auth.type === 'none' || auth.type === 'inherit') return null;

  if (auth.type === 'apikey' && auth.apiKeyIn === 'query') {
    const rawKey = String(auth.apiKeyKey ?? '').trim();
    const rawValue = String(auth.apiKeyValue ?? '').trim();
    if (!rawKey || !rawValue) return null;
    const resolvedKey = resolveVariable(rawKey).trim();
    if (!resolvedKey) return null;
    return {
      key: resolvedKey,
      value: resolveVariable(rawValue),
      authType: 'apikey',
    };
  }

  if (auth.type === 'oauth2') {
    const parts = resolveOAuth2Parts(auth.oauth2, localTokensById, resolveVariable);
    if (!parts || parts.addTo !== 'query') return null;
    return {
      key: parts.queryParamKey,
      value: parts.resolvedToken,
      authType: 'oauth2',
    };
  }

  return null;
}

/**
 * Derives a readonly preview row descriptor for the Headers table from Auth config
 * without mutating the request's stored headers or executing dynamic variables.
 */
export function deriveAuthHeaderPreview(
  auth?: AuthConfig | null,
  resolveVariable: VariableResolver = (s) => s,
  localTokensById: Record<string, StoredOAuth2Token> = {}
): AuthHeaderPreview | null {
  if (!auth || auth.type === 'none' || auth.type === 'inherit') {
    return null;
  }

  if (auth.type === 'bearer') {
    const rawToken = String(auth.bearerToken ?? '').trim();
    if (!rawToken) return null;
    return {
      id: '__auth_derived_header__',
      key: 'Authorization',
      normalizedKey: 'authorization',
      displayKey: 'Authorization',
      value: `Bearer ${rawToken}`,
      valueType: 'password',
      authType: 'bearer',
    };
  }

  if (auth.type === 'oauth2') {
    const parts = resolveOAuth2Parts(auth.oauth2, localTokensById, resolveVariable);
    if (!parts || parts.addTo === 'query') return null;
    return {
      id: '__auth_derived_header__',
      key: 'Authorization',
      normalizedKey: 'authorization',
      displayKey: 'Authorization',
      value: parts.headerPrefix ? `${parts.headerPrefix} ${parts.rawToken}` : parts.rawToken,
      valueType: 'password',
      authType: 'oauth2',
    };
  }

  if (auth.type === 'basic') {
    const rawUser = String(auth.basicUsername ?? '');
    const rawPass = String(auth.basicPassword ?? '');
    if (rawUser === '' && rawPass === '') return null;
    const username = resolveVariable(rawUser);
    const password = resolveVariable(rawPass);
    return {
      id: '__auth_derived_header__',
      key: 'Authorization',
      normalizedKey: 'authorization',
      displayKey: 'Authorization',
      value: `Basic ${encodeBasicCredentials(username, password)}`,
      valueType: 'password',
      authType: 'basic',
    };
  }

  if (auth.type === 'apikey') {
    if (auth.apiKeyIn === 'query') return null;
    const rawKey = String(auth.apiKeyKey ?? '').trim();
    const rawValue = String(auth.apiKeyValue ?? '').trim();
    if (!rawKey || !rawValue) return null;
    const resolvedKey = resolveVariable(rawKey).trim();
    if (!resolvedKey) return null;
    const normalizedKey = normalizeHeaderName(resolvedKey);
    return {
      id: '__auth_derived_header__',
      key: rawKey,
      normalizedKey,
      displayKey: normalizedKey === 'authorization' ? 'Authorization' : resolvedKey,
      value: rawValue,
      valueType: 'password',
      authType: 'apikey',
    };
  }

  return null;
}

/**
 * Resolves active manual headers once per dispatch/export and excludes any row
 * whose resolved header name collides case-insensitively with excluded header names
 * (such as an active Auth header or runtime-managed form-data Content-Type).
 */
export function resolveManualHeaders(
  headers: KeyValuePair[] = [],
  excludedNormalizedKeys: string | Iterable<string | null | undefined> | null,
  resolveVariable: VariableResolver = (s) => s
): ResolvedManualHeader[] {
  const excludedSet = new Set<string>();
  if (typeof excludedNormalizedKeys === 'string') {
    const normalized = normalizeHeaderName(excludedNormalizedKeys);
    if (normalized) excludedSet.add(normalized);
  } else if (excludedNormalizedKeys) {
    for (const key of excludedNormalizedKeys) {
      if (typeof key === 'string') {
        const normalized = normalizeHeaderName(key);
        if (normalized) excludedSet.add(normalized);
      }
    }
  }

  const result: ResolvedManualHeader[] = [];
  for (const h of Array.isArray(headers) ? headers : []) {
    if (!h || !h.enabled) continue;
    const rawKey = String(h.key ?? '').trim();
    if (!rawKey) continue;

    const resolvedKey = resolveVariable(rawKey).trim();
    if (!resolvedKey) continue;

    if (excludedSet.has(normalizeHeaderName(resolvedKey))) {
      continue;
    }

    const resolvedValue = resolveVariable(String(h.value ?? ''));
    result.push({
      id: h.id,
      key: resolvedKey,
      value: resolvedValue,
    });
  }
  return result;
}

/**
 * Analyzes Auth, Body Content-Type, and manual headers for RequestEditor UI presentation:
 * produces optional readonly Auth and Body Content-Type rows, duplicate override warnings per manual row ID,
 * and the effective configured header count.
 */
export function analyzeHeadersForEditor(
  headers: KeyValuePair[] = [],
  auth?: AuthConfig | null,
  resolveVariable: VariableResolver = (s) => s,
  bodySource?: BodyContentTypeSource | null,
  localTokensById: Record<string, StoredOAuth2Token> = {}
): EditorHeadersAnalysis {
  const authPreview = deriveAuthHeaderPreview(auth, resolveVariable, localTokensById);
  const bodyHeaderSpec = resolveBodyContentTypeHeader(bodySource);
  const warningsById: Record<string, string> = {};
  const overriddenIds = new Set<string>();
  let nonOverriddenManualCount = 0;
  let hasActiveManualContentType = false;

  for (const h of Array.isArray(headers) ? headers : []) {
    if (!h || !h.enabled) continue;
    const rawKey = String(h.key ?? '').trim();
    if (!rawKey) continue;

    const resolvedKey = resolveVariable(rawKey).trim();
    if (!resolvedKey) continue;

    const normalizedKey = normalizeHeaderName(resolvedKey);
    if (authPreview && normalizedKey === authPreview.normalizedKey) {
      overriddenIds.add(h.id);
      warningsById[h.id] = formatOverriddenHeaderWarning(authPreview.displayKey);
    } else if (bodyHeaderSpec?.isManagedByRuntime && normalizedKey === 'content-type') {
      overriddenIds.add(h.id);
      warningsById[h.id] = formatFormDataContentTypeWarning();
    } else {
      nonOverriddenManualCount++;
      if (normalizedKey === 'content-type') {
        hasActiveManualContentType = true;
      }
    }
  }

  let bodyContentTypePreview: BodyContentTypePreview | null = null;
  if (bodyHeaderSpec) {
    const authOwnsContentType = authPreview?.normalizedKey === 'content-type';
    const isOverridden = !bodyHeaderSpec.isManagedByRuntime && (authOwnsContentType || hasActiveManualContentType);
    bodyContentTypePreview = {
      id: '__body_content_type_header__',
      key: bodyHeaderSpec.key,
      normalizedKey: bodyHeaderSpec.normalizedKey,
      value: bodyHeaderSpec.value,
      valueType: 'text',
      isManagedByRuntime: bodyHeaderSpec.isManagedByRuntime,
      isOverridden,
      ...(isOverridden ? { overriddenBy: authOwnsContentType ? 'auth' : 'manual' } : {}),
    };
  }

  const runtimeOverridesAuthContentType = Boolean(
    bodyHeaderSpec?.isManagedByRuntime && authPreview?.normalizedKey === 'content-type'
  );
  const bodyContributesHeader = Boolean(
    bodyContentTypePreview && !bodyContentTypePreview.isOverridden && !runtimeOverridesAuthContentType
  );

  return {
    authPreview,
    bodyContentTypePreview,
    warningsById,
    overriddenIds,
    effectiveCount: nonOverriddenManualCount + (authPreview ? 1 : 0) + (bodyContributesHeader ? 1 : 0),
  };
}

const CONCRETE_AUTH_TYPES = new Set(['none', 'bearer', 'basic', 'apikey', 'oauth2']);
const ITEM_AUTH_TYPES = new Set(['inherit', 'none', 'bearer', 'basic', 'apikey', 'oauth2']);

/**
 * Formats a human-readable label for an AuthConfig type.
 */
export function formatAuthTypeLabel(type?: AuthConfig['type']): string {
  switch (type) {
    case 'inherit':
      return 'Inherit from parent';
    case 'bearer':
      return 'Bearer Token';
    case 'basic':
      return 'Basic Auth';
    case 'apikey':
      return 'API Key';
    case 'oauth2':
      return 'OAuth 2.0';
    case 'none':
    default:
      return 'No Auth';
  }
}

function cloneOAuth2Config(oauth2?: OAuth2Config): OAuth2Config | undefined {
  if (!oauth2 || typeof oauth2 !== 'object') return undefined;
  return {
    ...oauth2,
    ...(Array.isArray(oauth2.extraParams)
      ? { extraParams: oauth2.extraParams.map((p) => ({ ...p })) }
      : {}),
  };
}

/**
 * Normalizes a collection-level AuthConfig (root container; never 'inherit').
 */
export function normalizeCollectionAuth(auth?: AuthConfig | null): AuthConfig {
  if (!auth || typeof auth !== 'object' || !CONCRETE_AUTH_TYPES.has(auth.type)) {
    return { type: 'none' };
  }
  return {
    type: auth.type,
    ...(auth.bearerToken !== undefined ? { bearerToken: String(auth.bearerToken) } : {}),
    ...(auth.basicUsername !== undefined ? { basicUsername: String(auth.basicUsername) } : {}),
    ...(auth.basicPassword !== undefined ? { basicPassword: String(auth.basicPassword) } : {}),
    ...(auth.apiKeyKey !== undefined ? { apiKeyKey: String(auth.apiKeyKey) } : {}),
    ...(auth.apiKeyValue !== undefined ? { apiKeyValue: String(auth.apiKeyValue) } : {}),
    ...(auth.apiKeyIn === 'query' || auth.apiKeyIn === 'header' ? { apiKeyIn: auth.apiKeyIn } : {}),
    ...(auth.type === 'oauth2' ? { oauth2: cloneOAuth2Config(auth.oauth2) ?? {} } : {}),
  };
}

/**
 * Normalizes a folder- or request-level AuthConfig (supports 'inherit').
 */
export function normalizeItemAuth(
  auth?: AuthConfig | null,
  fallbackType: 'inherit' | 'none' = 'none'
): AuthConfig {
  if (!auth || typeof auth !== 'object' || !ITEM_AUTH_TYPES.has(auth.type)) {
    return { type: fallbackType };
  }
  return {
    type: auth.type,
    ...(auth.bearerToken !== undefined ? { bearerToken: String(auth.bearerToken) } : {}),
    ...(auth.basicUsername !== undefined ? { basicUsername: String(auth.basicUsername) } : {}),
    ...(auth.basicPassword !== undefined ? { basicPassword: String(auth.basicPassword) } : {}),
    ...(auth.apiKeyKey !== undefined ? { apiKeyKey: String(auth.apiKeyKey) } : {}),
    ...(auth.apiKeyValue !== undefined ? { apiKeyValue: String(auth.apiKeyValue) } : {}),
    ...(auth.apiKeyIn === 'query' || auth.apiKeyIn === 'header' ? { apiKeyIn: auth.apiKeyIn } : {}),
    ...(auth.type === 'oauth2' ? { oauth2: cloneOAuth2Config(auth.oauth2) ?? {} } : {}),
  };
}

/**
 * Compares two AuthConfig objects semantically for draft/dirty tracking.
 */
export function areAuthConfigsEqual(a?: AuthConfig | null, b?: AuthConfig | null): boolean {
  const left = normalizeItemAuth(a, 'none');
  const right = normalizeItemAuth(b, 'none');
  if (left.type !== right.type) return false;
  if (left.type === 'bearer') {
    return (left.bearerToken ?? '') === (right.bearerToken ?? '');
  }
  if (left.type === 'basic') {
    return (
      (left.basicUsername ?? '') === (right.basicUsername ?? '') &&
      (left.basicPassword ?? '') === (right.basicPassword ?? '')
    );
  }
  if (left.type === 'apikey') {
    return (
      (left.apiKeyKey ?? '') === (right.apiKeyKey ?? '') &&
      (left.apiKeyValue ?? '') === (right.apiKeyValue ?? '') &&
      (left.apiKeyIn || 'header') === (right.apiKeyIn || 'header')
    );
  }
  if (left.type === 'oauth2') {
    return JSON.stringify(left.oauth2 || {}) === JSON.stringify(right.oauth2 || {});
  }
  return true;
}

/**
 * Materializes an AuthConfig (especially OAuth 2.0 referencing local tokens or custom prefixes)
 * into a concrete transport-ready AuthConfig ('none' | 'bearer' | 'basic' | 'apikey') so that
 * History, Saved Examples, cURL, and the Native Rust Performance Runner execute deterministically.
 */
export function materializeAuthForTransport(
  auth?: AuthConfig | null,
  localTokensById: Record<string, StoredOAuth2Token> = {},
  resolveVariable: VariableResolver = (s) => s
): AuthConfig {
  const concrete = normalizeCollectionAuth(auth);
  if (concrete.type !== 'oauth2') {
    return concrete;
  }
  const parts = resolveOAuth2Parts(concrete.oauth2, localTokensById, resolveVariable);
  if (!parts) {
    return { type: 'none' };
  }
  if (parts.addTo === 'query') {
    return {
      type: 'apikey',
      apiKeyKey: parts.queryParamKey,
      apiKeyValue: parts.rawToken,
      apiKeyIn: 'query',
    };
  }
  if (parts.headerPrefix === 'Bearer') {
    return {
      type: 'bearer',
      bearerToken: parts.rawToken,
    };
  }
  return {
    type: 'apikey',
    apiKeyKey: 'Authorization',
    apiKeyValue: parts.headerPrefix ? `${parts.headerPrefix} ${parts.rawToken}` : parts.rawToken,
    apiKeyIn: 'header',
  };
}

/**
 * Finds the owning collection and ancestor folder chain (outermost -> innermost) for an item ID.
 */
export function findItemAncestorChain(
  collections: readonly Collection[] = [],
  itemId: string,
  preferredCollectionId?: string
): ItemAncestorChain | null {
  if (!itemId || !Array.isArray(collections) || collections.length === 0) return null;

  const orderedCols = preferredCollectionId
    ? [
        ...collections.filter((c) => c && c.id === preferredCollectionId),
        ...collections.filter((c) => c && c.id !== preferredCollectionId),
      ]
    : collections;

  const walk = (
    items: readonly CollectionItem[],
    ancestors: CollectionItem[],
    depth: number
  ): { ancestorFolders: CollectionItem[]; item: CollectionItem } | null => {
    if (depth > 64) return null;
    for (const item of items || []) {
      if (!item) continue;
      if (item.id === itemId || (item.type === 'request' && item.request?.id === itemId)) {
        return { ancestorFolders: ancestors, item };
      }
      if (item.type === 'folder' && Array.isArray(item.items) && item.items.length > 0) {
        const found = walk(item.items, [...ancestors, item], depth + 1);
        if (found) return found;
      }
    }
    return null;
  };

  for (const col of orderedCols) {
    if (!col || !Array.isArray(col.items)) continue;
    const found = walk(col.items, [], 0);
    if (found) {
      return {
        collection: col,
        ancestorFolders: found.ancestorFolders,
        item: found.item,
      };
    }
  }
  return null;
}

/**
 * Resolves effective authorization by walking up ancestor folders (innermost -> outermost)
 * and finally the owning collection when the item's auth type is 'inherit'.
 */
export function resolveInheritedAuthFromChain(
  itemAuth: AuthConfig | null | undefined,
  ancestorFolders: readonly CollectionItem[] = [],
  collection?: Collection | null,
  options?: { selfKind?: 'request' | 'folder'; selfFolderId?: string; selfName?: string }
): ResolvedInheritedAuth {
  const normalizedSelf = normalizeItemAuth(itemAuth, 'none');
  const selfKind = options?.selfKind ?? 'request';

  if (normalizedSelf.type !== 'inherit') {
    const concrete = normalizeCollectionAuth(normalizedSelf);
    return {
      effectiveAuth: concrete,
      isInherited: false,
      source:
        concrete.type === 'none'
          ? { kind: 'none' }
          : selfKind === 'folder'
            ? {
                kind: 'folder',
                collectionId: collection?.id,
                folderId: options?.selfFolderId,
                name: options?.selfName,
              }
            : { kind: 'request' },
    };
  }

  for (let i = ancestorFolders.length - 1; i >= 0; i -= 1) {
    const folder = ancestorFolders[i];
    if (!folder || !folder.auth) continue;
    const folderAuth = normalizeItemAuth(folder.auth, 'inherit');
    if (folderAuth.type !== 'inherit') {
      return {
        effectiveAuth: normalizeCollectionAuth(folderAuth),
        isInherited: true,
        source: {
          kind: 'folder',
          collectionId: collection?.id,
          folderId: folder.id,
          name: folder.name,
        },
      };
    }
  }

  if (collection) {
    const colAuth = normalizeCollectionAuth(collection.auth);
    return {
      effectiveAuth: colAuth,
      isInherited: true,
      source: {
        kind: 'collection',
        collectionId: collection.id,
        name: collection.name,
      },
    };
  }

  return {
    effectiveAuth: { type: 'none' },
    isInherited: true,
    source: { kind: 'none' },
  };
}

/**
 * Resolves the effective authorization for an ApiRequest using its live collection/folder hierarchy.
 */
export function resolveEffectiveRequestAuth(
  request: Pick<ApiRequest, 'id' | 'auth'> | null | undefined,
  collections: readonly Collection[] = [],
  preferredCollectionId?: string
): ResolvedInheritedAuth {
  if (!request) {
    return { effectiveAuth: { type: 'none' }, isInherited: false, source: { kind: 'none' } };
  }
  const normalized = normalizeItemAuth(request.auth, 'none');
  if (normalized.type !== 'inherit') {
    const concrete = normalizeCollectionAuth(normalized);
    return {
      effectiveAuth: concrete,
      isInherited: false,
      source: concrete.type === 'none' ? { kind: 'none' } : { kind: 'request' },
    };
  }
  const chain = findItemAncestorChain(collections, request.id, preferredCollectionId);
  if (!chain) {
    return { effectiveAuth: { type: 'none' }, isInherited: true, source: { kind: 'none' } };
  }
  return resolveInheritedAuthFromChain(normalized, chain.ancestorFolders, chain.collection, {
    selfKind: 'request',
  });
}

/**
 * Resolves the effective authorization for a Folder inside a Collection.
 */
export function resolveEffectiveFolderAuth(
  folder: CollectionItem | null | undefined,
  collection: Collection | null | undefined
): ResolvedInheritedAuth {
  if (!folder || !collection) {
    return { effectiveAuth: { type: 'none' }, isInherited: false, source: { kind: 'none' } };
  }
  const folderAuth = folder.auth ?? { type: 'inherit' };
  const chain = findItemAncestorChain([collection], folder.id, collection.id);
  return resolveInheritedAuthFromChain(folderAuth, chain?.ancestorFolders ?? [], collection, {
    selfKind: 'folder',
    selfFolderId: folder.id,
    selfName: folder.name,
  });
}

/**
 * Returns a shallow copy of the request with its concrete resolved AuthConfig attached.
 */
export function withEffectiveAuth<T extends ApiRequest>(request: T, effectiveAuth: AuthConfig): T {
  const concrete = normalizeCollectionAuth(effectiveAuth);
  if (request.auth === concrete) return request;
  return {
    ...request,
    auth: { ...concrete },
  };
}

/**
 * Formats the warning message shown when an active manual query param is overridden by Auth.
 */
export function formatOverriddenQueryParamWarning(
  paramKey: string,
  authType: 'apikey' | 'oauth2' = 'apikey'
): string {
  const displayKey = String(paramKey ?? '').trim();
  const label = authType === 'oauth2' ? 'OAuth 2.0 parameter' : 'API Key';
  return `This is a duplicate query parameter and will be overridden by the ${displayKey} ${label} set in Auth tab`;
}

/**
 * Derives a readonly preview row descriptor for the Query Params table when API Key or OAuth 2.0
 * auth is configured to be added to Query Params.
 */
export function deriveAuthQueryPreview(
  auth?: AuthConfig | null,
  resolveVariable: VariableResolver = (s) => s,
  localTokensById: Record<string, StoredOAuth2Token> = {}
): AuthQueryPreview | null {
  if (!auth || auth.type === 'none' || auth.type === 'inherit') {
    return null;
  }

  if (auth.type === 'apikey' && auth.apiKeyIn === 'query') {
    const rawKey = String(auth.apiKeyKey ?? '').trim();
    const rawValue = String(auth.apiKeyValue ?? '').trim();
    if (!rawKey || !rawValue) return null;
    const resolvedKey = resolveVariable(rawKey).trim();
    if (!resolvedKey) return null;
    return {
      id: '__auth_derived_query_param__',
      key: rawKey,
      resolvedKey,
      value: rawValue,
      valueType: 'password',
      authType: 'apikey',
    };
  }

  if (auth.type === 'oauth2') {
    const parts = resolveOAuth2Parts(auth.oauth2, localTokensById, resolveVariable);
    if (!parts || parts.addTo !== 'query') return null;
    const rawKey = String(auth.oauth2?.queryParamKey ?? '').trim() || 'access_token';
    return {
      id: '__auth_derived_query_param__',
      key: rawKey,
      resolvedKey: parts.queryParamKey,
      value: parts.rawToken,
      valueType: 'password',
      authType: 'oauth2',
    };
  }

  return null;
}

/**
 * Analyzes Auth query params (API Key or OAuth 2.0 in query) and manual query params for RequestEditor UI presentation:
 * produces optional readonly Auth query row, duplicate override warnings per manual row ID,
 * and the effective configured query param count.
 */
export function analyzeQueryParamsForEditor(
  params: KeyValuePair[] = [],
  auth?: AuthConfig | null,
  resolveVariable: VariableResolver = (s) => s,
  localTokensById: Record<string, StoredOAuth2Token> = {}
): EditorQueryParamsAnalysis {
  const authPreview = deriveAuthQueryPreview(auth, resolveVariable, localTokensById);
  const warningsById: Record<string, string> = {};
  const overriddenIds = new Set<string>();
  let nonOverriddenManualCount = 0;

  for (const p of Array.isArray(params) ? params : []) {
    if (!p || !p.enabled) continue;
    const rawKey = String(p.key ?? '').trim();
    if (!rawKey) continue;
    const resolvedKey = resolveVariable(rawKey).trim();
    if (!resolvedKey) continue;

    if (authPreview && resolvedKey === authPreview.resolvedKey) {
      overriddenIds.add(p.id);
      warningsById[p.id] = formatOverriddenQueryParamWarning(authPreview.resolvedKey, authPreview.authType);
    } else {
      nonOverriddenManualCount += 1;
    }
  }

  return {
    authPreview,
    warningsById,
    overriddenIds,
    effectiveCount: nonOverriddenManualCount + (authPreview ? 1 : 0),
  };
}
