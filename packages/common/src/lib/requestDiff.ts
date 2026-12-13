import {
  ApiRequest,
  RequestTab,
  Collection,
  CollectionItem,
  KeyValuePair,
  FormDataItem,
  AuthConfig,
  Environment,
  EnvironmentVariable,
} from '../types/api';
import { cloneSavedExamplesList, cloneSavedExampleSummaries } from './examples';

/**
 * Normalizes a list of key-value pairs by ignoring rows that have both empty key and empty value.
 */
function normalizeKeyValue(list?: KeyValuePair[]): Array<{ key: string; value: string; enabled: boolean }> {
  if (!list || !Array.isArray(list)) return [];
  return list
    .filter((item) => {
      if (!item) return false;
      const k = String(item.key ?? '').trim();
      const v = String(item.value ?? '').trim();
      return k !== '' || v !== '';
    })
    .map((item) => ({
      key: String(item?.key ?? '').trim(),
      value: String(item?.value ?? '').trim(),
      enabled: Boolean(item?.enabled),
    }));
}

/**
 * Normalizes form-data rows by ignoring empty rows.
 */
function normalizeFormData(list?: FormDataItem[]): Array<{ key: string; value: string; type: string; contentType: string; enabled: boolean }> {
  if (!list || !Array.isArray(list)) return [];
  return list
    .filter((item) => {
      if (!item) return false;
      const k = String(item.key ?? '').trim();
      const v = String(item.value ?? '').trim();
      const ct = String(item.contentType ?? '').trim();
      return k !== '' || v !== '' || ct !== '';
    })
    .map((item) => ({
      key: String(item?.key ?? '').trim(),
      value: String(item?.value ?? '').trim(),
      type: item?.type || 'text',
      contentType: String(item?.contentType ?? '').trim(),
      enabled: Boolean(item?.enabled),
    }));
}

/**
 * Normalizes authentication config.
 */
function normalizeAuth(auth?: AuthConfig) {
  if (!auth || auth.type === 'none') {
    return { type: 'none' };
  }
  if (auth.type === 'inherit') {
    return { type: 'inherit' };
  }
  if (auth.type === 'bearer') {
    return { type: 'bearer', bearerToken: String(auth.bearerToken ?? '').trim() };
  }
  if (auth.type === 'basic') {
    return {
      type: 'basic',
      basicUsername: String(auth.basicUsername ?? '').trim(),
      basicPassword: String(auth.basicPassword ?? '').trim(),
    };
  }
  if (auth.type === 'apikey') {
    return {
      type: 'apikey',
      key: String(auth.apiKeyKey ?? '').trim(),
      value: String(auth.apiKeyValue ?? '').trim(),
      in: auth.apiKeyIn || 'header',
    };
  }
  if (auth.type === 'oauth2') {
    const o = auth.oauth2 || {};
    return {
      type: 'oauth2',
      oauth2: {
        grantType: o.grantType || 'authorization_code_with_pkce',
        addTokenTo: o.addTokenTo || 'header',
        headerPrefix: o.headerPrefix ?? 'Bearer',
        queryParamKey: o.queryParamKey ?? 'access_token',
        tokenSource: o.tokenSource || 'access_token',
        autoRefresh: o.autoRefresh !== false,
        authUrl: String(o.authUrl ?? '').trim(),
        accessTokenUrl: String(o.accessTokenUrl ?? '').trim(),
        callbackUrl: String(o.callbackUrl ?? '').trim(),
        clientId: String(o.clientId ?? '').trim(),
        clientSecret: String(o.clientSecret ?? '').trim(),
        scope: String(o.scope ?? '').trim(),
        state: String(o.state ?? '').trim(),
        username: String(o.username ?? '').trim(),
        password: String(o.password ?? '').trim(),
        refreshToken: String(o.refreshToken ?? '').trim(),
        codeVerifier: String(o.codeVerifier ?? '').trim(),
        pkceMethod: o.pkceMethod || 'S256',
        clientAuthentication: o.clientAuthentication || 'body',
        tokenName: String(o.tokenName ?? '').trim(),
        accessToken: String(o.accessToken ?? '').trim(),
        selectedTokenId: String(o.selectedTokenId ?? '').trim(),
        extraParams: Array.isArray(o.extraParams)
          ? o.extraParams.map((p) => ({
              key: String(p?.key ?? '').trim(),
              value: String(p?.value ?? '').trim(),
              sendIn: p?.sendIn || 'auth',
              enabled: p?.enabled !== false,
            }))
          : [],
      },
    };
  }
  if (auth.type === 'awsv4') {
    const a = auth.awsv4 || {};
    return {
      type: 'awsv4',
      awsv4: {
        accessKey: String(a.accessKey ?? '').trim(),
        secretKey: String(a.secretKey ?? '').trim(),
        region: String(a.region ?? '').trim(),
        service: String(a.service ?? '').trim(),
        sessionToken: String(a.sessionToken ?? '').trim(),
        addAuthDataToQuery: a.addAuthDataToQuery === true,
        expires: typeof a.expires === 'number' && Number.isFinite(a.expires) ? Math.trunc(a.expires) : 300,
      },
    };
  }
  if (auth.type === 'jwt') {
    const j = auth.jwt || {};
    return {
      type: 'jwt',
      jwt: {
        algorithm: j.algorithm || 'HS256',
        secret: String(j.secret ?? ''),
        isSecretBase64Encoded: j.isSecretBase64Encoded === true,
        privateKey: String(j.privateKey ?? ''),
        privateKeyPassphrase: String(j.privateKeyPassphrase ?? ''),
        payload: String(j.payload ?? ''),
        headers: String(j.headers ?? ''),
        addTokenTo: j.addTokenTo === 'query' ? 'query' : 'header',
        headerName: String(j.headerName ?? 'Authorization').trim() || 'Authorization',
        headerPrefix: j.headerPrefix !== undefined ? String(j.headerPrefix).trim() : 'Bearer',
        queryParamKey: String(j.queryParamKey ?? 'token').trim() || 'token',
        autoIat: j.autoIat === true,
        autoJti: j.autoJti === true,
        expiresInSeconds:
          typeof j.expiresInSeconds === 'number' && Number.isFinite(j.expiresInSeconds)
            ? Math.trunc(j.expiresInSeconds)
            : undefined,
      },
    };
  }
  if (auth.type === 'digest') {
    const d = auth.digest || {};
    return {
      type: 'digest',
      digest: {
        username: String(d.username ?? ''),
        password: String(d.password ?? ''),
        realm: String(d.realm ?? '').trim(),
        nonce: String(d.nonce ?? '').trim(),
        algorithm: d.algorithm || undefined,
        qop: d.qop || undefined,
        nonceCount: String(d.nonceCount ?? '').trim(),
        clientNonce: String(d.clientNonce ?? '').trim(),
        opaque: String(d.opaque ?? '').trim(),
        disableRetryRequest: d.disableRetryRequest === true,
      },
    };
  }
  if (auth.type === 'oauth1') {
    const o = auth.oauth1 || {};
    return {
      type: 'oauth1',
      oauth1: {
        signatureMethod: o.signatureMethod || 'HMAC-SHA1',
        consumerKey: String(o.consumerKey ?? ''),
        consumerSecret: String(o.consumerSecret ?? ''),
        token: String(o.token ?? ''),
        tokenSecret: String(o.tokenSecret ?? ''),
        privateKey: String(o.privateKey ?? ''),
        callback: String(o.callback ?? '').trim(),
        verifier: String(o.verifier ?? '').trim(),
        timestamp: String(o.timestamp ?? '').trim(),
        nonce: String(o.nonce ?? '').trim(),
        version: String(o.version ?? '1.0').trim() || '1.0',
        realm: String(o.realm ?? '').trim(),
        addParamsToHeader: o.addParamsToHeader !== false,
        addEmptyParamsToSign: o.addEmptyParamsToSign === true,
        includeBodyHash: o.includeBodyHash === true,
        encodeSignature: o.encodeSignature !== false,
      },
    };
  }
  if (auth.type === 'hawk') {
    const h = auth.hawk || {};
    return {
      type: 'hawk',
      hawk: {
        authId: String(h.authId ?? ''),
        authKey: String(h.authKey ?? ''),
        algorithm: h.algorithm || 'sha256',
        user: String(h.user ?? ''),
        nonce: String(h.nonce ?? '').trim(),
        timestamp: String(h.timestamp ?? '').trim(),
        ext: String(h.ext ?? ''),
        app: String(h.app ?? '').trim(),
        dlg: String(h.dlg ?? '').trim(),
        includePayloadHash: h.includePayloadHash === true,
      },
    };
  }
  if (auth.type === 'edgegrid') {
    const e = auth.edgegrid || {};
    return {
      type: 'edgegrid',
      edgegrid: {
        accessToken: String(e.accessToken ?? ''),
        clientToken: String(e.clientToken ?? ''),
        clientSecret: String(e.clientSecret ?? ''),
        nonce: String(e.nonce ?? '').trim(),
        timestamp: String(e.timestamp ?? '').trim(),
        baseURL: String(e.baseURL ?? '').trim(),
        headersToSign: String(e.headersToSign ?? '').trim(),
        maxBody:
          typeof e.maxBody === 'number' && Number.isFinite(e.maxBody)
            ? Math.trunc(e.maxBody)
            : undefined,
      },
    };
  }
  if (auth.type === 'asap') {
    const a = auth.asap || {};
    return {
      type: 'asap',
      asap: {
        algorithm: a.algorithm || 'RS256',
        issuer: String(a.issuer ?? '').trim(),
        audience: String(a.audience ?? '').trim(),
        subject: String(a.subject ?? '').trim(),
        kid: String(a.kid ?? '').trim(),
        privateKey: String(a.privateKey ?? ''),
        privateKeyPassphrase: String(a.privateKeyPassphrase ?? ''),
        claims: String(a.claims ?? ''),
        expiresInSeconds:
          typeof a.expiresInSeconds === 'number' && Number.isFinite(a.expiresInSeconds)
            ? Math.trunc(a.expiresInSeconds)
            : undefined,
      },
    };
  }
  if (auth.type === 'ntlm') {
    const n = auth.ntlm || {};
    return {
      type: 'ntlm',
      ntlm: {
        username: String(n.username ?? ''),
        password: String(n.password ?? ''),
        domain: String(n.domain ?? '').trim(),
        workstation: String(n.workstation ?? '').trim(),
      },
    };
  }
  return { type: 'none' };
}

/**
 * Produces a stable, comparable object representing the meaningful content of an ApiRequest.
 */
export function normalizeRequestForDiff(req: ApiRequest) {
  return {
    name: String(req?.name ?? '').trim(),
    description: String(req?.description ?? '').trim(),
    method: req?.method || 'GET',
    url: String(req?.url ?? '').trim(),
    params: normalizeKeyValue(req?.params),
    headers: normalizeKeyValue(req?.headers),
    auth: normalizeAuth(req?.auth),
    bodyType: req?.bodyType || 'none',
    rawType: req?.rawType || 'text',
    bodyContent: String(req?.bodyContent ?? '').trim(),
    graphqlQuery: String(req?.graphqlQuery ?? '').trim(),
    graphqlVariables: String(req?.graphqlVariables ?? '').trim(),
    bodyFormData: normalizeFormData(req?.bodyFormData),
    bodyUrlEncoded: normalizeKeyValue(req?.bodyUrlEncoded),
    binaryFile: req?.bodyBinaryFile
      ? { name: req.bodyBinaryFile.name, size: req.bodyBinaryFile.size }
      : null,
    preRequestScript: String(req?.preRequestScript ?? '').trim(),
    postResponseScript: String(req?.postResponseScript ?? '').trim(),
    settings: {
      followRedirects: typeof req?.settings?.followRedirects === 'boolean' ? req.settings.followRedirects : null,
      timeoutMs:
        typeof req?.settings?.timeoutMs === 'number' && Number.isFinite(req.settings.timeoutMs)
          ? (Math.trunc(req.settings.timeoutMs) <= 0 ? 0 : Math.min(600_000, Math.trunc(req.settings.timeoutMs)))
          : null,
    },
  };
}

/**
 * Checks if a request represents a pristine/empty tab (e.g. newly created via `+` button).
 */
export function isBlankRequest(req?: ApiRequest | null): boolean {
  if (!req) return true;
  const norm = normalizeRequestForDiff(req);
  const isDefaultName =
    norm.name === '' ||
    norm.name.toLowerCase() === 'untitled request' ||
    norm.name.toLowerCase() === 'new request';

  return (
    isDefaultName &&
    norm.description === '' &&
    norm.method === 'GET' &&
    norm.url === '' &&
    norm.bodyContent === '' &&
    norm.graphqlQuery === '' &&
    norm.graphqlVariables === '' &&
    norm.params.length === 0 &&
    norm.headers.length === 0 &&
    norm.bodyFormData.length === 0 &&
    norm.bodyUrlEncoded.length === 0 &&
    norm.binaryFile === null &&
    norm.preRequestScript === '' &&
    norm.postResponseScript === '' &&
    norm.settings.followRedirects === null &&
    norm.settings.timeoutMs === null &&
    (norm.auth.type === 'none' || norm.auth.type === 'inherit') &&
    (norm.bodyType === 'none' || norm.bodyType === 'raw' || norm.bodyType === 'json')
  );
}

/**
 * Finds a saved request in collections that matches the given request ID.
 */
export function findSavedRequestInCollections(
  collections: Collection[],
  requestId: string
): { collection: Collection; folderId: string | null; savedRequest: ApiRequest; savedItem: CollectionItem } | null {
  if (!requestId || !Array.isArray(collections)) return null;

  for (const col of collections) {
    const searchItems = (
      items: CollectionItem[] = [],
      folderId: string | null
    ): { collection: Collection; folderId: string | null; savedRequest: ApiRequest; savedItem: CollectionItem } | null => {
      for (const item of items || []) {
        if (!item) continue;
        if (item.type === 'request' && item.request) {
          if (item.id === requestId || item.request.id === requestId) {
            return { collection: col, folderId, savedRequest: item.request, savedItem: item };
          }
        }
        if (item.type === 'folder' && item.items) {
          const found = searchItems(item.items, item.id);
          if (found) return found;
        }
      }
      return null;
    };

    const result = searchItems(col?.items || [], null);
    if (result) return result;
  }

  return null;
}

/**
 * Finds a saved folder in collections that matches the given folder ID.
 */
export function findSavedFolderInCollections(
  collections: Collection[],
  folderId: string
): { collection: Collection; parentFolderId: string | null; folder: CollectionItem } | null {
  if (!folderId || !Array.isArray(collections)) return null;

  for (const col of collections) {
    const searchItems = (
      items: CollectionItem[] = [],
      parentFolderId: string | null
    ): { collection: Collection; parentFolderId: string | null; folder: CollectionItem } | null => {
      for (const item of items || []) {
        if (!item) continue;
        if (item.type === 'folder') {
          if (item.id === folderId) {
            return { collection: col, parentFolderId, folder: item };
          }
          if (item.items) {
            const found = searchItems(item.items, item.id);
            if (found) return found;
          }
        }
      }
      return null;
    };

    const result = searchItems(col?.items || [], null);
    if (result) return result;
  }

  return null;
}

export interface ItemBreadcrumbSegment {
  kind: 'collection' | 'folder';
  id: string;
  collectionId: string;
  name: string;
}

/**
 * Resolves the ancestor breadcrumb chain (Collection -> Parent Folder -> ...) for a folder or request item.
 * If `includeSelf` is true and `itemId` is a folder, the folder itself is included as the final segment.
 */
export function findItemBreadcrumbPath(
  collections: Collection[],
  itemId: string,
  options?: { collectionId?: string; includeSelf?: boolean },
): ItemBreadcrumbSegment[] {
  if (!itemId || !Array.isArray(collections)) return [];
  const includeSelf = Boolean(options?.includeSelf);

  const candidates = options?.collectionId
    ? collections.filter((c) => c && c.id === options.collectionId)
    : collections;

  for (const col of candidates) {
    if (!col) continue;
    const walk = (
      items: CollectionItem[] = [],
      ancestors: ItemBreadcrumbSegment[],
    ): ItemBreadcrumbSegment[] | null => {
      for (const item of items) {
        if (!item) continue;
        if (item.type === 'request') {
          if (item.id === itemId || item.request?.id === itemId) {
            return ancestors;
          }
        } else if (item.type === 'folder') {
          const folderSegment: ItemBreadcrumbSegment = {
            kind: 'folder',
            id: item.id,
            collectionId: col.id,
            name: item.name,
          };
          if (item.id === itemId) {
            return includeSelf ? [...ancestors, folderSegment] : ancestors;
          }
          if (Array.isArray(item.items) && item.items.length > 0) {
            const found = walk(item.items, [...ancestors, folderSegment]);
            if (found) return found;
          }
        }
      }
      return null;
    };

    const rootSegment: ItemBreadcrumbSegment = {
      kind: 'collection',
      id: col.id,
      collectionId: col.id,
      name: col.name,
    };
    const found = walk(col.items || [], [rootSegment]);
    if (found) return found;
  }

  return [];
}

/**
 * Determines whether a tab has unsaved changes.
 * 1. If it belongs to a saved collection item, compares with that saved item.
 * 2. If it is not in any collection, checks whether it has non-empty content compared to a blank request.
 */
export function isRequestModified(tab?: RequestTab | null, collections: Collection[] = []): boolean {
  if (!tab || !tab.id) return false;

  const saved = findSavedRequestInCollections(collections || [], tab.id);

  if (saved) {
    const normTab = JSON.stringify(normalizeRequestForDiff(tab));
    const normSaved = JSON.stringify(normalizeRequestForDiff(saved.savedRequest));
    return normTab !== normSaved;
  }

  // Deleted saved requests need recovery even if their content was blank.
  return Boolean(tab.deletedFromCollection) || !isBlankRequest(tab);
}

function makeUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export interface FlattenedCollectionRequest {
  id: string;
  name: string;
  path: string;
  method: string;
  url: string;
  request: ApiRequest;
}

export function flattenCollectionRequests(
  items: CollectionItem[],
  prefix = ''
): FlattenedCollectionRequest[] {
  const list: FlattenedCollectionRequest[] = [];
  if (!Array.isArray(items)) return list;

  for (const item of items) {
    const currentPath = prefix ? `${prefix} / ${item.name}` : item.name;
    if (item.type === 'folder' && item.items) {
      list.push(...flattenCollectionRequests(item.items, currentPath));
    } else if (item.type === 'request' && item.request) {
      list.push({
        id: item.id || item.request.id,
        name: item.name || item.request.name || 'Untitled Request',
        path: currentPath,
        method: (item.request.method || 'GET').toUpperCase(),
        url: item.request.url || '',
        request: item.request,
      });
    }
  }

  return list;
}

export interface CollectionRequestDiff {
  name: string;
  method: string;
  url: string;
  path: string;
  status: 'added' | 'removed' | 'modified';
}

export interface CollectionDiffSummary {
  existingName: string;
  incomingName: string;
  hasDifferences: boolean;
  totalExisting: number;
  totalIncoming: number;
  added: CollectionRequestDiff[];
  modified: CollectionRequestDiff[];
  removed: CollectionRequestDiff[];
  unchangedCount: number;
  variableDiff?: {
    hasDifferences: boolean;
    totalExisting: number;
    totalIncoming: number;
    added: EnvironmentVariableDiff[];
    modified: EnvironmentVariableDiff[];
    removed: EnvironmentVariableDiff[];
    unchangedCount: number;
  };
}

export function compareCollections(
  existingCol: Collection,
  incomingCol: Collection
): CollectionDiffSummary {
  const existingReqs = flattenCollectionRequests(existingCol.items || []);
  const incomingReqs = flattenCollectionRequests(incomingCol.items || []);

  const added: CollectionRequestDiff[] = [];
  const modified: CollectionRequestDiff[] = [];
  const removed: CollectionRequestDiff[] = [];
  let unchangedCount = 0;

  const matchedIncomingIndices = new Set<number>();

  for (const ex of existingReqs) {
    let matchIdx = incomingReqs.findIndex(
      (inc, idx) => !matchedIncomingIndices.has(idx) && inc.id && ex.id && inc.id === ex.id
    );

    if (matchIdx === -1) {
      matchIdx = incomingReqs.findIndex(
        (inc, idx) => !matchedIncomingIndices.has(idx) && inc.path.toLowerCase() === ex.path.toLowerCase()
      );
    }

    if (matchIdx === -1) {
      matchIdx = incomingReqs.findIndex(
        (inc, idx) =>
          !matchedIncomingIndices.has(idx) &&
          inc.method.toLowerCase() === ex.method.toLowerCase() &&
          inc.name.toLowerCase() === ex.name.toLowerCase()
      );
    }

    if (matchIdx >= 0) {
      matchedIncomingIndices.add(matchIdx);
      const inc = incomingReqs[matchIdx];

      const normEx = JSON.stringify(normalizeRequestForDiff(ex.request));
      const normInc = JSON.stringify(normalizeRequestForDiff(inc.request));

      if (normEx !== normInc) {
        modified.push({
          name: inc.name,
          method: inc.method,
          url: inc.url,
          path: inc.path,
          status: 'modified',
        });
      } else {
        unchangedCount++;
      }
    } else {
      removed.push({
        name: ex.name,
        method: ex.method,
        url: ex.url,
        path: ex.path,
        status: 'removed',
      });
    }
  }

  for (let i = 0; i < incomingReqs.length; i++) {
    if (!matchedIncomingIndices.has(i)) {
      const inc = incomingReqs[i];
      added.push({
        name: inc.name,
        method: inc.method,
        url: inc.url,
        path: inc.path,
        status: 'added',
      });
    }
  }

  const variableDiff = compareVariableArrays(existingCol.variables || [], incomingCol.variables || []);
  const hasDifferences =
    added.length > 0 ||
    modified.length > 0 ||
    removed.length > 0 ||
    variableDiff.hasDifferences;

  return {
    existingName: existingCol.name,
    incomingName: incomingCol.name,
    hasDifferences,
    totalExisting: existingReqs.length,
    totalIncoming: incomingReqs.length,
    added,
    modified,
    removed,
    unchangedCount,
    variableDiff,
  };
}

export function generateCopyCollectionName(baseName: string, existingNames: string[]): string {
  const lowerNames = (existingNames || []).map((n) => String(n ?? '').toLowerCase().trim());
  let candidate = `${baseName} (Copy)`;
  let counter = 2;

  while (lowerNames.includes(candidate.toLowerCase().trim())) {
    candidate = `${baseName} (Copy ${counter})`;
    counter++;
  }

  return candidate;
}

/**
 * Generates an auto-incremented non-conflicting copy name for a request.
 * e.g. "Get Token (Copy)", "Get Token (Copy 2)", etc.
 */
export function generateCopyRequestName(baseName: string, existingNames: string[]): string {
  const lowerNames = (existingNames || []).map((n) => String(n ?? '').toLowerCase().trim());
  let candidate = `${baseName.trim() || 'Untitled Request'} (Copy)`;
  let counter = 2;

  while (lowerNames.includes(candidate.toLowerCase().trim())) {
    candidate = `${baseName.trim() || 'Untitled Request'} (Copy ${counter})`;
    counter++;
  }

  return candidate;
}

function cloneAuthShallowOrDeep(auth?: AuthConfig): AuthConfig | undefined {
  if (!auth) return undefined;
  if (auth.type === 'awsv4' && auth.awsv4) {
    return {
      ...auth,
      awsv4: { ...auth.awsv4 },
    };
  }
  if (auth.type === 'jwt' && auth.jwt) {
    return {
      ...auth,
      jwt: { ...auth.jwt },
    };
  }
  if (auth.type === 'digest' && auth.digest) {
    return {
      ...auth,
      digest: { ...auth.digest },
    };
  }
  if (auth.type === 'oauth1' && auth.oauth1) {
    return {
      ...auth,
      oauth1: { ...auth.oauth1 },
    };
  }
  if (auth.type === 'hawk' && auth.hawk) {
    return {
      ...auth,
      hawk: { ...auth.hawk },
    };
  }
  if (auth.type === 'edgegrid' && auth.edgegrid) {
    return {
      ...auth,
      edgegrid: { ...auth.edgegrid },
    };
  }
  if (auth.type === 'asap' && auth.asap) {
    return {
      ...auth,
      asap: { ...auth.asap },
    };
  }
  if (auth.type === 'ntlm' && auth.ntlm) {
    return {
      ...auth,
      ntlm: { ...auth.ntlm },
    };
  }
  if (auth.type !== 'oauth2' || !auth.oauth2) {
    return { ...auth };
  }
  return {
    ...auth,
    oauth2: {
      ...auth.oauth2,
      ...(Array.isArray(auth.oauth2.extraParams)
        ? { extraParams: auth.oauth2.extraParams.map((p) => ({ ...p })) }
        : {}),
    },
  };
}

export function cloneCollectionWithNewIds(col: Collection, newName: string): Collection {
  const cloneRequest = (request: ApiRequest): ApiRequest => ({
    ...request,
    ...(request.auth ? { auth: cloneAuthShallowOrDeep(request.auth) } : {}),
    params: (request.params || []).map((pair) => ({ ...pair })),
    headers: (request.headers || []).map((pair) => ({ ...pair })),
    bodyFormData: request.bodyFormData?.map((field) => ({ ...field })),
    bodyUrlEncoded: request.bodyUrlEncoded?.map((pair) => ({ ...pair })),
    bodyBinaryFile: request.bodyBinaryFile ? { ...request.bodyBinaryFile } : undefined,
    ...(request.settings ? { settings: { ...request.settings } } : {}),
  });
  const cloneItems = (items: CollectionItem[]): CollectionItem[] => {
    return items.map((item) => {
      const newItemId = makeUUID();

      if (item.type === 'folder') {
        return {
          ...item,
          id: newItemId,
          ...(item.auth ? { auth: cloneAuthShallowOrDeep(item.auth) } : {}),
          items: cloneItems(item.items || []),
        };
      }

      const reqClone: ApiRequest | undefined = item.request
        ? {
            ...cloneRequest(item.request),
            id: newItemId,
          }
        : undefined;

      return {
        ...item,
        id: newItemId,
        request: reqClone,
        examples: cloneSavedExamplesList(item.examples, true),
        exampleSummaries: cloneSavedExampleSummaries(item.exampleSummaries),
        version: undefined,
      };
    });
  };

  const newColId = makeUUID();

  return {
    ...col,
    id: newColId,
    name: newName,
    ...(col.auth ? { auth: cloneAuthShallowOrDeep(col.auth) } : {}),
    items: cloneItems(col.items || []),
    ...(Array.isArray(col.variables)
      ? { variables: col.variables.map((v) => ({ ...v, id: makeUUID() })) }
      : {}),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

export function collectAllItemIds(items: CollectionItem[]): string[] {
  const ids: string[] = [];
  const walk = (list: CollectionItem[]) => {
    for (const item of list) {
      if (item.id) ids.push(item.id);
      if (item.type === 'folder' && item.items) {
        walk(item.items);
      }
    }
  };
  walk(items);
  return ids;
}

export function alignCollectionItemIds(
  existingItems: CollectionItem[],
  incomingItems: CollectionItem[]
): CollectionItem[] {
  const existingFlat = flattenCollectionRequests(existingItems);
  const existingFolders: { id: string; path: string }[] = [];
  const collectFolders = (items: CollectionItem[], prefix = '') => {
    for (const item of items) {
      if (item.type === 'folder') {
        const currentPath = prefix ? `${prefix} / ${item.name}` : item.name;
        if (item.id) existingFolders.push({ id: item.id, path: currentPath });
        if (item.items) collectFolders(item.items, currentPath);
      }
    }
  };
  collectFolders(existingItems);
  const matchedFolderIds = new Set<string>();
  const matchedRequestIds = new Set<string>();

  const alignList = (items: CollectionItem[], prefix = ''): CollectionItem[] => {
    return items.map((item) => {
      const currentPath = prefix ? `${prefix} / ${item.name}` : item.name;
      if (item.type === 'folder') {
        const folderMatch = existingFolders.find(
          (f) =>
            !matchedFolderIds.has(f.id) &&
            ((item.id && f.id === item.id) || f.path.toLowerCase() === currentPath.toLowerCase())
        );
        const isValidUUID =
          item.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item.id);
        const resolvedFolderId = folderMatch
          ? folderMatch.id
          : isValidUUID
            ? item.id
            : makeUUID();
        if (folderMatch) matchedFolderIds.add(folderMatch.id);
        return {
          ...item,
          id: resolvedFolderId,
          items: alignList(item.items || [], currentPath),
        };
      }

      const itemMethod = (item.request?.method || 'GET').toUpperCase();
      const lowerPath = currentPath.toLowerCase();
      const match =
        (item.id
          ? existingFlat.find((ex) => !matchedRequestIds.has(ex.id) && ex.id === item.id)
          : undefined) ||
        existingFlat.find(
          (ex) =>
            !matchedRequestIds.has(ex.id) &&
            ex.path.toLowerCase() === lowerPath &&
            ex.method === itemMethod
        ) ||
        existingFlat.find(
          (ex) => !matchedRequestIds.has(ex.id) && ex.path.toLowerCase() === lowerPath
        );
      if (match) matchedRequestIds.add(match.id);

      const isValidUUID = item.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item.id);
      const resolvedId = match ? match.id : (isValidUUID ? item.id : makeUUID());

      const updatedReq = item.request
        ? { ...item.request, id: resolvedId }
        : undefined;

      return {
        ...item,
        id: resolvedId,
        request: updatedReq,
      };
    });
  };

  return alignList(incomingItems);
}

export interface EnvironmentVariableDiff {
  key: string;
  oldValue?: string;
  newValue?: string;
  oldEnabled?: boolean;
  newEnabled?: boolean;
  status: 'added' | 'removed' | 'modified';
}

export interface EnvironmentDiffSummary {
  existingName: string;
  incomingName: string;
  hasDifferences: boolean;
  totalExisting: number;
  totalIncoming: number;
  added: EnvironmentVariableDiff[];
  modified: EnvironmentVariableDiff[];
  removed: EnvironmentVariableDiff[];
  unchangedCount: number;
}

/**
 * Compares two variable arrays by key (case-sensitive first, then case-insensitive) and returns diff stats.
 */
export function compareVariableArrays(
  existingList: readonly EnvironmentVariable[] = [],
  incomingList: readonly EnvironmentVariable[] = []
): Omit<EnvironmentDiffSummary, 'existingName' | 'incomingName'> {
  const existingVars = (existingList || [])
    .filter((v) => v && String(v.key ?? '').trim() !== '')
    .map((v) => ({
      id: v.id,
      key: String(v.key ?? '').trim(),
      value: String(v.initialValue ?? v.value ?? ''),
      enabled: v.enabled !== false,
    }));

  const incomingVars = (incomingList || [])
    .filter((v) => v && String(v.key ?? '').trim() !== '')
    .map((v) => ({
      id: v.id,
      key: String(v.key ?? '').trim(),
      value: String(v.initialValue ?? v.value ?? ''),
      enabled: v.enabled !== false,
    }));

  const added: EnvironmentVariableDiff[] = [];
  const modified: EnvironmentVariableDiff[] = [];
  const removed: EnvironmentVariableDiff[] = [];
  let unchangedCount = 0;

  const matchedIncomingIndices = new Set<number>();

  for (const ex of existingVars) {
    let matchIdx = incomingVars.findIndex(
      (inc, idx) => !matchedIncomingIndices.has(idx) && inc.key === ex.key
    );

    if (matchIdx === -1) {
      matchIdx = incomingVars.findIndex(
        (inc, idx) =>
          !matchedIncomingIndices.has(idx) &&
          inc.key.toLowerCase() === ex.key.toLowerCase()
      );
    }

    if (matchIdx >= 0) {
      matchedIncomingIndices.add(matchIdx);
      const inc = incomingVars[matchIdx];

      if (inc.value !== ex.value || inc.enabled !== ex.enabled) {
        modified.push({
          key: inc.key,
          oldValue: ex.value,
          newValue: inc.value,
          oldEnabled: ex.enabled,
          newEnabled: inc.enabled,
          status: 'modified',
        });
      } else {
        unchangedCount++;
      }
    } else {
      removed.push({
        key: ex.key,
        oldValue: ex.value,
        oldEnabled: ex.enabled,
        status: 'removed',
      });
    }
  }

  for (let i = 0; i < incomingVars.length; i++) {
    if (!matchedIncomingIndices.has(i)) {
      const inc = incomingVars[i];
      added.push({
        key: inc.key,
        newValue: inc.value,
        newEnabled: inc.enabled,
        status: 'added',
      });
    }
  }

  const hasDifferences = added.length > 0 || modified.length > 0 || removed.length > 0;

  return {
    hasDifferences,
    totalExisting: existingVars.length,
    totalIncoming: incomingVars.length,
    added,
    modified,
    removed,
    unchangedCount,
  };
}

/**
 * Compares two environments variable-by-variable and produces a summary of additions, modifications, and removals.
 */
export function compareEnvironments(
  existingEnv: Environment,
  incomingEnv: Environment
): EnvironmentDiffSummary {
  const diff = compareVariableArrays(existingEnv.variables || [], incomingEnv.variables || []);
  return {
    existingName: existingEnv.name,
    incomingName: incomingEnv.name,
    ...diff,
  };
}

/**
 * Generates an unused copy name for duplicate environments (e.g., "Dev (Copy)", "Dev (Copy 2)").
 */
export function generateCopyEnvironmentName(baseName: string, existingNames: string[]): string {
  const lowerNames = (existingNames || []).map((n) => String(n ?? '').toLowerCase().trim());
  let candidate = `${baseName} (Copy)`;
  let counter = 2;

  while (lowerNames.includes(candidate.toLowerCase().trim())) {
    candidate = `${baseName} (Copy ${counter})`;
    counter++;
  }

  return candidate;
}

/**
 * Clones an environment with brand new UUIDs and a new name.
 */
export function cloneEnvironmentWithNewIds(env: Environment, newName: string): Environment {
  return {
    ...JSON.parse(JSON.stringify(env)),
    id: makeUUID(),
    name: newName,
    variables: (env.variables || []).map((v) => {
      const initialVal = String(v.initialValue ?? v.value ?? '');
      const currentVal = String(v.currentValue ?? v.value ?? initialVal);
      return {
        ...v,
        id: makeUUID(),
        value: initialVal,
        initialValue: initialVal,
        currentValue: currentVal,
      };
    }),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

/**
 * Aligns incoming variable IDs with existing variable IDs when matching keys exist.
 */
export function alignEnvironmentVariableIds(
  existingVars: EnvironmentVariable[],
  incomingVars: EnvironmentVariable[]
): EnvironmentVariable[] {
  const existingMap = new Map<string, string>();
  for (const ex of existingVars) {
    if (ex.key) {
      existingMap.set(ex.key.trim().toLowerCase(), ex.id);
    }
  }

  return incomingVars.map((inc) => {
    const matchedId = existingMap.get(String(inc.key ?? '').trim().toLowerCase());
    const isValidUUID =
      inc.id &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(inc.id);

    const initialVal = String(inc.initialValue ?? inc.value ?? '');
    const currentVal = String(inc.currentValue ?? inc.value ?? initialVal);

    return {
      ...inc,
      id: matchedId || (isValidUUID ? inc.id : makeUUID()),
      initialValue: initialVal,
      currentValue: currentVal,
      value: initialVal,
    };
  });
}
