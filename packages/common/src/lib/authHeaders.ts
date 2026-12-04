import {
  ApiRequest,
  AsapAlgorithm,
  AsapConfig,
  AuthConfig,
  AwsV4Config,
  Collection,
  CollectionItem,
  DigestAlgorithm,
  DigestAuthConfig,
  DigestQop,
  EdgeGridConfig,
  HawkAlgorithm,
  HawkConfig,
  JwtAlgorithm,
  JwtConfig,
  KeyValuePair,
  NtlmConfig,
  OAuth1Config,
  OAuth1SignatureMethod,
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
  valueType: 'text' | 'password';
  authType: 'apikey' | 'oauth2' | 'oauth1' | 'awsv4' | 'jwt';
}

export interface EditorQueryParamsAnalysis {
  authPreview: AuthQueryPreview | null;
  authPreviews: AuthQueryPreview[];
  warningsById: Record<string, string>;
  overriddenIds: Set<string>;
  effectiveCount: number;
}

export interface EffectiveAuthHeader {
  key: string;
  normalizedKey: string;
  value: string;
  authType:
    | 'bearer'
    | 'basic'
    | 'apikey'
    | 'oauth2'
    | 'oauth1'
    | 'awsv4'
    | 'jwt'
    | 'digest'
    | 'hawk'
    | 'edgegrid'
    | 'asap'
    | 'ntlm';
  basicCredentials?: {
    username: string;
    password: string;
  };
}

export interface EffectiveAuthQueryParam {
  key: string;
  value: string;
  authType: 'apikey' | 'oauth2' | 'oauth1' | 'awsv4' | 'jwt';
}

export interface AuthHeaderPreview {
  id: string;
  key: string;
  normalizedKey: string;
  displayKey: string;
  value: string;
  valueType: 'text' | 'password';
  authType:
    | 'bearer'
    | 'basic'
    | 'apikey'
    | 'oauth2'
    | 'oauth1'
    | 'awsv4'
    | 'jwt'
    | 'digest'
    | 'hawk'
    | 'edgegrid'
    | 'asap'
    | 'ntlm';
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
  authPreviews: AuthHeaderPreview[];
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
 * Derives all readonly preview row descriptors for the Headers table from Auth config
 * without mutating the request's stored headers or executing dynamic variables.
 */
export function deriveAuthHeaderPreviews(
  auth?: AuthConfig | null,
  resolveVariable: VariableResolver = (s) => s,
  localTokensById: Record<string, StoredOAuth2Token> = {}
): AuthHeaderPreview[] {
  if (!auth || auth.type === 'none' || auth.type === 'inherit') {
    return [];
  }

  if (auth.type === 'bearer') {
    const rawToken = String(auth.bearerToken ?? '').trim();
    if (!rawToken) return [];
    return [{
      id: '__auth_derived_header__',
      key: 'Authorization',
      normalizedKey: 'authorization',
      displayKey: 'Authorization',
      value: `Bearer ${rawToken}`,
      valueType: 'password',
      authType: 'bearer',
    }];
  }

  if (auth.type === 'oauth2') {
    const parts = resolveOAuth2Parts(auth.oauth2, localTokensById, resolveVariable);
    if (!parts || parts.addTo === 'query') return [];
    return [{
      id: '__auth_derived_header__',
      key: 'Authorization',
      normalizedKey: 'authorization',
      displayKey: 'Authorization',
      value: parts.headerPrefix ? `${parts.headerPrefix} ${parts.rawToken}` : parts.rawToken,
      valueType: 'password',
      authType: 'oauth2',
    }];
  }

  if (auth.type === 'basic') {
    const rawUser = String(auth.basicUsername ?? '');
    const rawPass = String(auth.basicPassword ?? '');
    if (rawUser === '' && rawPass === '') return [];
    const username = resolveVariable(rawUser);
    const password = resolveVariable(rawPass);
    return [{
      id: '__auth_derived_header__',
      key: 'Authorization',
      normalizedKey: 'authorization',
      displayKey: 'Authorization',
      value: `Basic ${encodeBasicCredentials(username, password)}`,
      valueType: 'password',
      authType: 'basic',
    }];
  }

  if (auth.type === 'apikey') {
    if (auth.apiKeyIn === 'query') return [];
    const rawKey = String(auth.apiKeyKey ?? '').trim();
    const rawValue = String(auth.apiKeyValue ?? '').trim();
    if (!rawKey || !rawValue) return [];
    const resolvedKey = resolveVariable(rawKey).trim();
    if (!resolvedKey) return [];
    const normalizedKey = normalizeHeaderName(resolvedKey);
    return [{
      id: '__auth_derived_header__',
      key: rawKey,
      normalizedKey,
      displayKey: normalizedKey === 'authorization' ? 'Authorization' : resolvedKey,
      value: rawValue,
      valueType: 'password',
      authType: 'apikey',
    }];
  }

  if (auth.type === 'awsv4') {
    const cfg = auth.awsv4;
    if (cfg?.addAuthDataToQuery === true) return [];
    const accessKey = String(cfg?.accessKey ?? '').trim();
    const secretKey = String(cfg?.secretKey ?? '').trim();
    if (!accessKey && !secretKey) return [];
    const regionLabel = String(cfg?.region ?? '').trim() || 'auto';
    const serviceLabel = String(cfg?.service ?? '').trim() || 'auto';
    const rows: AuthHeaderPreview[] = [
      {
        id: '__auth_derived_header_awsv4_auth__',
        key: 'Authorization',
        normalizedKey: 'authorization',
        displayKey: 'Authorization',
        value: `AWS4-HMAC-SHA256 Credential=${accessKey || '<accessKey>'}/<date>/${regionLabel}/${serviceLabel}/aws4_request (computed on send)`,
        valueType: 'password',
        authType: 'awsv4',
      },
      {
        id: '__auth_derived_header_awsv4_date__',
        key: 'X-Amz-Date',
        normalizedKey: 'x-amz-date',
        displayKey: 'X-Amz-Date',
        value: '<computed on send>',
        valueType: 'text',
        authType: 'awsv4',
      },
      {
        id: '__auth_derived_header_awsv4_sha__',
        key: 'X-Amz-Content-Sha256',
        normalizedKey: 'x-amz-content-sha256',
        displayKey: 'X-Amz-Content-Sha256',
        value: '<computed on send>',
        valueType: 'text',
        authType: 'awsv4',
      },
    ];
    const sessionTok = String(cfg?.sessionToken ?? '').trim();
    if (sessionTok) {
      rows.push({
        id: '__auth_derived_header_awsv4_token__',
        key: 'X-Amz-Security-Token',
        normalizedKey: 'x-amz-security-token',
        displayKey: 'X-Amz-Security-Token',
        value: sessionTok,
        valueType: 'password',
        authType: 'awsv4',
      });
    }
    return rows;
  }

  if (auth.type === 'jwt') {
    const cfg = auth.jwt || {};
    if (cfg.addTokenTo === 'query') return [];
    const rawHeaderName = String(cfg.headerName ?? '').trim() || 'Authorization';
    const resolvedHeaderName = resolveVariable(rawHeaderName).trim() || 'Authorization';
    const normalizedKey = normalizeHeaderName(resolvedHeaderName);
    const displayKey = normalizedKey === 'authorization' ? 'Authorization' : resolvedHeaderName;
    const prefix =
      cfg.headerPrefix !== undefined ? resolveVariable(String(cfg.headerPrefix)).trim() : 'Bearer';
    const algLabel = resolveVariable(String(cfg.algorithm ?? 'HS256')).trim().toUpperCase() || 'HS256';
    return [{
      id: '__auth_derived_header_jwt__',
      key: rawHeaderName,
      normalizedKey,
      displayKey,
      value: `${prefix ? `${prefix} ` : ''}<signed JWT (${algLabel}) computed on send>`,
      valueType: 'password',
      authType: 'jwt',
    }];
  }

  if (auth.type === 'digest') {
    const cfg = auth.digest || {};
    const username = resolveVariable(String(cfg.username ?? '')).trim();
    const algLabel = resolveVariable(String(cfg.algorithm ?? '')).trim() || 'Auto';
    return [{
      id: '__auth_derived_header_digest__',
      key: 'Authorization',
      normalizedKey: 'authorization',
      displayKey: 'Authorization',
      value: `Digest username="${username || '<username>'}", algorithm=${algLabel} (computed on challenge/send)`,
      valueType: 'password',
      authType: 'digest',
    }];
  }

  if (auth.type === 'oauth1') {
    const cfg = auth.oauth1 || {};
    if (cfg.addParamsToHeader === false) return [];
    const consumerKey = resolveVariable(String(cfg.consumerKey ?? '')).trim();
    const sigMethod = resolveVariable(String(cfg.signatureMethod ?? 'HMAC-SHA1')).trim() || 'HMAC-SHA1';
    const token = resolveVariable(String(cfg.token ?? '')).trim();
    const parts = [
      `oauth_consumer_key="${consumerKey || '<consumerKey>'}"`,
      ...(token ? [`oauth_token="${token}"`] : []),
      `oauth_signature_method="${sigMethod}"`,
    ];
    return [{
      id: '__auth_derived_header_oauth1__',
      key: 'Authorization',
      normalizedKey: 'authorization',
      displayKey: 'Authorization',
      value: `OAuth ${parts.join(', ')} (signed on send)`,
      valueType: 'password',
      authType: 'oauth1',
    }];
  }

  if (auth.type === 'hawk') {
    const cfg = auth.hawk || {};
    const id = resolveVariable(String(cfg.authId ?? '')).trim();
    const alg = resolveVariable(String(cfg.algorithm ?? 'sha256')).trim() || 'sha256';
    return [{
      id: '__auth_derived_header_hawk__',
      key: 'Authorization',
      normalizedKey: 'authorization',
      displayKey: 'Authorization',
      value: `Hawk id="${id || '<authId>'}", alg=${alg} (MAC computed on send)`,
      valueType: 'password',
      authType: 'hawk',
    }];
  }

  if (auth.type === 'edgegrid') {
    const cfg = auth.edgegrid || {};
    const clientToken = resolveVariable(String(cfg.clientToken ?? '')).trim();
    const accessToken = resolveVariable(String(cfg.accessToken ?? '')).trim();
    return [{
      id: '__auth_derived_header_edgegrid__',
      key: 'Authorization',
      normalizedKey: 'authorization',
      displayKey: 'Authorization',
      value: `EG1-HMAC-SHA256 client_token=${clientToken || '<clientToken>'};access_token=${accessToken || '<accessToken>'} (signed on send)`,
      valueType: 'password',
      authType: 'edgegrid',
    }];
  }

  if (auth.type === 'asap') {
    const cfg = auth.asap || {};
    const issuer = resolveVariable(String(cfg.issuer ?? '')).trim();
    const kid = resolveVariable(String(cfg.kid ?? '')).trim();
    const alg = resolveVariable(String(cfg.algorithm ?? 'RS256')).trim() || 'RS256';
    return [{
      id: '__auth_derived_header_asap__',
      key: 'Authorization',
      normalizedKey: 'authorization',
      displayKey: 'Authorization',
      value: `Bearer <ASAP JWT (${alg}, iss=${issuer || '<issuer>'}, kid=${kid || '<kid>'}) computed on send>`,
      valueType: 'password',
      authType: 'asap',
    }];
  }

  if (auth.type === 'ntlm') {
    const cfg = auth.ntlm || {};
    const username = resolveVariable(String(cfg.username ?? '')).trim();
    const domain = resolveVariable(String(cfg.domain ?? '')).trim();
    const acct = domain ? `${domain}\\${username || '<username>'}` : username || '<username>';
    return [{
      id: '__auth_derived_header_ntlm__',
      key: 'Authorization',
      normalizedKey: 'authorization',
      displayKey: 'Authorization',
      value: `NTLM <NTLMSSP Type 1->2->3 handshake for ${acct}>`,
      valueType: 'password',
      authType: 'ntlm',
    }];
  }

  return [];
}

/**
 * Derives the primary readonly preview row descriptor for the Headers table from Auth config.
 */
export function deriveAuthHeaderPreview(
  auth?: AuthConfig | null,
  resolveVariable: VariableResolver = (s) => s,
  localTokensById: Record<string, StoredOAuth2Token> = {}
): AuthHeaderPreview | null {
  return deriveAuthHeaderPreviews(auth, resolveVariable, localTokensById)[0] ?? null;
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
  const authPreviews = deriveAuthHeaderPreviews(auth, resolveVariable, localTokensById);
  const authPreview = authPreviews[0] ?? null;
  const authByNormKey = new Map(authPreviews.map((ap) => [ap.normalizedKey, ap]));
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
    const matchedAuth = authByNormKey.get(normalizedKey);
    if (matchedAuth && !(auth?.type === 'awsv4' && normalizedKey === 'x-amz-content-sha256')) {
      overriddenIds.add(h.id);
      warningsById[h.id] = formatOverriddenHeaderWarning(matchedAuth.displayKey);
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
    const authOwnsContentType = authByNormKey.has('content-type');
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
    bodyHeaderSpec?.isManagedByRuntime && authByNormKey.has('content-type')
  );
  const bodyContributesHeader = Boolean(
    bodyContentTypePreview && !bodyContentTypePreview.isOverridden && !runtimeOverridesAuthContentType
  );

  return {
    authPreview,
    authPreviews,
    bodyContentTypePreview,
    warningsById,
    overriddenIds,
    effectiveCount: nonOverriddenManualCount + authPreviews.length + (bodyContributesHeader ? 1 : 0),
  };
}

const CONCRETE_AUTH_TYPES = new Set([
  'none', 'bearer', 'basic', 'apikey', 'oauth2', 'oauth1', 'awsv4', 'jwt', 'digest', 'hawk', 'edgegrid', 'asap', 'ntlm',
]);
const ITEM_AUTH_TYPES = new Set([
  'inherit', 'none', 'bearer', 'basic', 'apikey', 'oauth2', 'oauth1', 'awsv4', 'jwt', 'digest', 'hawk', 'edgegrid', 'asap', 'ntlm',
]);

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
    case 'oauth1':
      return 'OAuth 1.0';
    case 'awsv4':
      return 'AWS Signature';
    case 'jwt':
      return 'JWT Bearer';
    case 'digest':
      return 'Digest Auth';
    case 'hawk':
      return 'Hawk Auth';
    case 'edgegrid':
      return 'Akamai EdgeGrid';
    case 'asap':
      return 'Atlassian ASAP';
    case 'ntlm':
      return 'NTLM Auth';
    case 'none':
    default:
      return 'No Auth';
  }
}

function cloneOAuth1Config(oauth1?: OAuth1Config): OAuth1Config | undefined {
  if (!oauth1 || typeof oauth1 !== 'object') return undefined;
  return {
    ...(oauth1.signatureMethod !== undefined ? { signatureMethod: String(oauth1.signatureMethod) as OAuth1SignatureMethod } : {}),
    ...(oauth1.consumerKey !== undefined ? { consumerKey: String(oauth1.consumerKey) } : {}),
    ...(oauth1.consumerSecret !== undefined ? { consumerSecret: String(oauth1.consumerSecret) } : {}),
    ...(oauth1.token !== undefined ? { token: String(oauth1.token) } : {}),
    ...(oauth1.tokenSecret !== undefined ? { tokenSecret: String(oauth1.tokenSecret) } : {}),
    ...(oauth1.privateKey !== undefined ? { privateKey: String(oauth1.privateKey) } : {}),
    ...(oauth1.callback !== undefined ? { callback: String(oauth1.callback) } : {}),
    ...(oauth1.verifier !== undefined ? { verifier: String(oauth1.verifier) } : {}),
    ...(oauth1.timestamp !== undefined ? { timestamp: String(oauth1.timestamp) } : {}),
    ...(oauth1.nonce !== undefined ? { nonce: String(oauth1.nonce) } : {}),
    ...(oauth1.version !== undefined ? { version: String(oauth1.version) } : {}),
    ...(oauth1.realm !== undefined ? { realm: String(oauth1.realm) } : {}),
    ...(oauth1.addParamsToHeader !== undefined ? { addParamsToHeader: Boolean(oauth1.addParamsToHeader) } : {}),
    ...(oauth1.addEmptyParamsToSign !== undefined ? { addEmptyParamsToSign: Boolean(oauth1.addEmptyParamsToSign) } : {}),
    ...(oauth1.includeBodyHash !== undefined ? { includeBodyHash: Boolean(oauth1.includeBodyHash) } : {}),
    ...(oauth1.encodeSignature !== undefined ? { encodeSignature: Boolean(oauth1.encodeSignature) } : {}),
  };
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

function cloneAwsV4Config(awsv4?: AwsV4Config): AwsV4Config | undefined {
  if (!awsv4 || typeof awsv4 !== 'object') return undefined;
  return {
    ...(awsv4.accessKey !== undefined ? { accessKey: String(awsv4.accessKey) } : {}),
    ...(awsv4.secretKey !== undefined ? { secretKey: String(awsv4.secretKey) } : {}),
    ...(awsv4.region !== undefined ? { region: String(awsv4.region) } : {}),
    ...(awsv4.service !== undefined ? { service: String(awsv4.service) } : {}),
    ...(awsv4.sessionToken !== undefined ? { sessionToken: String(awsv4.sessionToken) } : {}),
    ...(awsv4.addAuthDataToQuery !== undefined ? { addAuthDataToQuery: Boolean(awsv4.addAuthDataToQuery) } : {}),
    ...(typeof awsv4.expires === 'number' && Number.isFinite(awsv4.expires) ? { expires: Math.trunc(awsv4.expires) } : {}),
  };
}

function cloneJwtConfig(jwt?: JwtConfig): JwtConfig | undefined {
  if (!jwt || typeof jwt !== 'object') return undefined;
  return {
    ...(jwt.algorithm !== undefined ? { algorithm: String(jwt.algorithm) as JwtAlgorithm } : {}),
    ...(jwt.secret !== undefined ? { secret: String(jwt.secret) } : {}),
    ...(jwt.isSecretBase64Encoded !== undefined ? { isSecretBase64Encoded: Boolean(jwt.isSecretBase64Encoded) } : {}),
    ...(jwt.privateKey !== undefined ? { privateKey: String(jwt.privateKey) } : {}),
    ...(jwt.privateKeyPassphrase !== undefined ? { privateKeyPassphrase: String(jwt.privateKeyPassphrase) } : {}),
    ...(jwt.payload !== undefined ? { payload: String(jwt.payload) } : {}),
    ...(jwt.headers !== undefined ? { headers: String(jwt.headers) } : {}),
    ...(jwt.addTokenTo === 'header' || jwt.addTokenTo === 'query' ? { addTokenTo: jwt.addTokenTo } : {}),
    ...(jwt.headerName !== undefined ? { headerName: String(jwt.headerName) } : {}),
    ...(jwt.headerPrefix !== undefined ? { headerPrefix: String(jwt.headerPrefix) } : {}),
    ...(jwt.queryParamKey !== undefined ? { queryParamKey: String(jwt.queryParamKey) } : {}),
    ...(jwt.autoIat !== undefined ? { autoIat: Boolean(jwt.autoIat) } : {}),
    ...(jwt.autoJti !== undefined ? { autoJti: Boolean(jwt.autoJti) } : {}),
    ...(typeof jwt.expiresInSeconds === 'number' && Number.isFinite(jwt.expiresInSeconds)
      ? { expiresInSeconds: Math.trunc(jwt.expiresInSeconds) }
      : {}),
  };
}

function cloneDigestConfig(digest?: DigestAuthConfig): DigestAuthConfig | undefined {
  if (!digest || typeof digest !== 'object') return undefined;
  return {
    ...(digest.username !== undefined ? { username: String(digest.username) } : {}),
    ...(digest.password !== undefined ? { password: String(digest.password) } : {}),
    ...(digest.realm !== undefined ? { realm: String(digest.realm) } : {}),
    ...(digest.nonce !== undefined ? { nonce: String(digest.nonce) } : {}),
    ...(digest.algorithm !== undefined ? { algorithm: String(digest.algorithm) as DigestAlgorithm } : {}),
    ...(digest.qop !== undefined ? { qop: String(digest.qop) as DigestQop } : {}),
    ...(digest.nonceCount !== undefined ? { nonceCount: String(digest.nonceCount) } : {}),
    ...(digest.clientNonce !== undefined ? { clientNonce: String(digest.clientNonce) } : {}),
    ...(digest.opaque !== undefined ? { opaque: String(digest.opaque) } : {}),
    ...(digest.disableRetryRequest !== undefined ? { disableRetryRequest: Boolean(digest.disableRetryRequest) } : {}),
  };
}

function cloneHawkConfig(hawk?: HawkConfig): HawkConfig | undefined {
  if (!hawk || typeof hawk !== 'object') return undefined;
  return {
    ...(hawk.authId !== undefined ? { authId: String(hawk.authId) } : {}),
    ...(hawk.authKey !== undefined ? { authKey: String(hawk.authKey) } : {}),
    ...(hawk.algorithm !== undefined ? { algorithm: String(hawk.algorithm) as HawkAlgorithm } : {}),
    ...(hawk.user !== undefined ? { user: String(hawk.user) } : {}),
    ...(hawk.nonce !== undefined ? { nonce: String(hawk.nonce) } : {}),
    ...(hawk.timestamp !== undefined ? { timestamp: String(hawk.timestamp) } : {}),
    ...(hawk.ext !== undefined ? { ext: String(hawk.ext) } : {}),
    ...(hawk.app !== undefined ? { app: String(hawk.app) } : {}),
    ...(hawk.dlg !== undefined ? { dlg: String(hawk.dlg) } : {}),
    ...(hawk.includePayloadHash !== undefined ? { includePayloadHash: Boolean(hawk.includePayloadHash) } : {}),
  };
}

function cloneEdgeGridConfig(edgegrid?: EdgeGridConfig): EdgeGridConfig | undefined {
  if (!edgegrid || typeof edgegrid !== 'object') return undefined;
  return {
    ...(edgegrid.accessToken !== undefined ? { accessToken: String(edgegrid.accessToken) } : {}),
    ...(edgegrid.clientToken !== undefined ? { clientToken: String(edgegrid.clientToken) } : {}),
    ...(edgegrid.clientSecret !== undefined ? { clientSecret: String(edgegrid.clientSecret) } : {}),
    ...(edgegrid.nonce !== undefined ? { nonce: String(edgegrid.nonce) } : {}),
    ...(edgegrid.timestamp !== undefined ? { timestamp: String(edgegrid.timestamp) } : {}),
    ...(edgegrid.baseURL !== undefined ? { baseURL: String(edgegrid.baseURL) } : {}),
    ...(edgegrid.headersToSign !== undefined ? { headersToSign: String(edgegrid.headersToSign) } : {}),
    ...(typeof edgegrid.maxBody === 'number' && Number.isFinite(edgegrid.maxBody)
      ? { maxBody: Math.trunc(edgegrid.maxBody) }
      : {}),
  };
}

function cloneAsapConfig(asap?: AsapConfig): AsapConfig | undefined {
  if (!asap || typeof asap !== 'object') return undefined;
  return {
    ...(asap.algorithm !== undefined ? { algorithm: String(asap.algorithm) as AsapAlgorithm } : {}),
    ...(asap.issuer !== undefined ? { issuer: String(asap.issuer) } : {}),
    ...(asap.audience !== undefined ? { audience: String(asap.audience) } : {}),
    ...(asap.subject !== undefined ? { subject: String(asap.subject) } : {}),
    ...(asap.kid !== undefined ? { kid: String(asap.kid) } : {}),
    ...(asap.privateKey !== undefined ? { privateKey: String(asap.privateKey) } : {}),
    ...(asap.privateKeyPassphrase !== undefined ? { privateKeyPassphrase: String(asap.privateKeyPassphrase) } : {}),
    ...(asap.claims !== undefined ? { claims: String(asap.claims) } : {}),
    ...(typeof asap.expiresInSeconds === 'number' && Number.isFinite(asap.expiresInSeconds)
      ? { expiresInSeconds: Math.trunc(asap.expiresInSeconds) }
      : {}),
  };
}

function cloneNtlmConfig(ntlm?: NtlmConfig): NtlmConfig | undefined {
  if (!ntlm || typeof ntlm !== 'object') return undefined;
  return {
    ...(ntlm.username !== undefined ? { username: String(ntlm.username) } : {}),
    ...(ntlm.password !== undefined ? { password: String(ntlm.password) } : {}),
    ...(ntlm.domain !== undefined ? { domain: String(ntlm.domain) } : {}),
    ...(ntlm.workstation !== undefined ? { workstation: String(ntlm.workstation) } : {}),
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
    ...(auth.type === 'oauth1' ? { oauth1: cloneOAuth1Config(auth.oauth1) ?? {} } : {}),
    ...(auth.type === 'awsv4' ? { awsv4: cloneAwsV4Config(auth.awsv4) ?? {} } : {}),
    ...(auth.type === 'jwt' ? { jwt: cloneJwtConfig(auth.jwt) ?? {} } : {}),
    ...(auth.type === 'digest' ? { digest: cloneDigestConfig(auth.digest) ?? {} } : {}),
    ...(auth.type === 'hawk' ? { hawk: cloneHawkConfig(auth.hawk) ?? {} } : {}),
    ...(auth.type === 'edgegrid' ? { edgegrid: cloneEdgeGridConfig(auth.edgegrid) ?? {} } : {}),
    ...(auth.type === 'asap' ? { asap: cloneAsapConfig(auth.asap) ?? {} } : {}),
    ...(auth.type === 'ntlm' ? { ntlm: cloneNtlmConfig(auth.ntlm) ?? {} } : {}),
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
    ...(auth.type === 'oauth1' ? { oauth1: cloneOAuth1Config(auth.oauth1) ?? {} } : {}),
    ...(auth.type === 'awsv4' ? { awsv4: cloneAwsV4Config(auth.awsv4) ?? {} } : {}),
    ...(auth.type === 'jwt' ? { jwt: cloneJwtConfig(auth.jwt) ?? {} } : {}),
    ...(auth.type === 'digest' ? { digest: cloneDigestConfig(auth.digest) ?? {} } : {}),
    ...(auth.type === 'hawk' ? { hawk: cloneHawkConfig(auth.hawk) ?? {} } : {}),
    ...(auth.type === 'edgegrid' ? { edgegrid: cloneEdgeGridConfig(auth.edgegrid) ?? {} } : {}),
    ...(auth.type === 'asap' ? { asap: cloneAsapConfig(auth.asap) ?? {} } : {}),
    ...(auth.type === 'ntlm' ? { ntlm: cloneNtlmConfig(auth.ntlm) ?? {} } : {}),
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
  if (left.type === 'oauth1') {
    const l1 = left.oauth1 || {};
    const r1 = right.oauth1 || {};
    return (
      (l1.signatureMethod || 'HMAC-SHA1') === (r1.signatureMethod || 'HMAC-SHA1') &&
      (l1.consumerKey ?? '') === (r1.consumerKey ?? '') &&
      (l1.consumerSecret ?? '') === (r1.consumerSecret ?? '') &&
      (l1.token ?? '') === (r1.token ?? '') &&
      (l1.tokenSecret ?? '') === (r1.tokenSecret ?? '') &&
      (l1.privateKey ?? '') === (r1.privateKey ?? '') &&
      (l1.callback ?? '') === (r1.callback ?? '') &&
      (l1.verifier ?? '') === (r1.verifier ?? '') &&
      (l1.timestamp ?? '') === (r1.timestamp ?? '') &&
      (l1.nonce ?? '') === (r1.nonce ?? '') &&
      (l1.version ?? '1.0') === (r1.version ?? '1.0') &&
      (l1.realm ?? '') === (r1.realm ?? '') &&
      (l1.addParamsToHeader !== false) === (r1.addParamsToHeader !== false) &&
      Boolean(l1.addEmptyParamsToSign) === Boolean(r1.addEmptyParamsToSign) &&
      Boolean(l1.includeBodyHash) === Boolean(r1.includeBodyHash) &&
      (l1.encodeSignature !== false) === (r1.encodeSignature !== false)
    );
  }
  if (left.type === 'awsv4') {
    const la = left.awsv4 || {};
    const ra = right.awsv4 || {};
    return (
      (la.accessKey ?? '') === (ra.accessKey ?? '') &&
      (la.secretKey ?? '') === (ra.secretKey ?? '') &&
      (la.region ?? '') === (ra.region ?? '') &&
      (la.service ?? '') === (ra.service ?? '') &&
      (la.sessionToken ?? '') === (ra.sessionToken ?? '') &&
      Boolean(la.addAuthDataToQuery) === Boolean(ra.addAuthDataToQuery) &&
      (la.expires ?? 300) === (ra.expires ?? 300)
    );
  }
  if (left.type === 'jwt') {
    const lj = left.jwt || {};
    const rj = right.jwt || {};
    return (
      (lj.algorithm || 'HS256') === (rj.algorithm || 'HS256') &&
      (lj.secret ?? '') === (rj.secret ?? '') &&
      Boolean(lj.isSecretBase64Encoded) === Boolean(rj.isSecretBase64Encoded) &&
      (lj.privateKey ?? '') === (rj.privateKey ?? '') &&
      (lj.privateKeyPassphrase ?? '') === (rj.privateKeyPassphrase ?? '') &&
      (lj.payload ?? '') === (rj.payload ?? '') &&
      (lj.headers ?? '') === (rj.headers ?? '') &&
      (lj.addTokenTo || 'header') === (rj.addTokenTo || 'header') &&
      (lj.headerName ?? 'Authorization') === (rj.headerName ?? 'Authorization') &&
      (lj.headerPrefix ?? 'Bearer') === (rj.headerPrefix ?? 'Bearer') &&
      (lj.queryParamKey ?? 'token') === (rj.queryParamKey ?? 'token') &&
      Boolean(lj.autoIat) === Boolean(rj.autoIat) &&
      Boolean(lj.autoJti) === Boolean(rj.autoJti) &&
      (lj.expiresInSeconds ?? undefined) === (rj.expiresInSeconds ?? undefined)
    );
  }
  if (left.type === 'digest') {
    const ld = left.digest || {};
    const rd = right.digest || {};
    return (
      (ld.username ?? '') === (rd.username ?? '') &&
      (ld.password ?? '') === (rd.password ?? '') &&
      (ld.realm ?? '') === (rd.realm ?? '') &&
      (ld.nonce ?? '') === (rd.nonce ?? '') &&
      (ld.algorithm ?? '') === (rd.algorithm ?? '') &&
      (ld.qop ?? '') === (rd.qop ?? '') &&
      (ld.nonceCount ?? '') === (rd.nonceCount ?? '') &&
      (ld.clientNonce ?? '') === (rd.clientNonce ?? '') &&
      (ld.opaque ?? '') === (rd.opaque ?? '') &&
      Boolean(ld.disableRetryRequest) === Boolean(rd.disableRetryRequest)
    );
  }
  if (left.type === 'hawk') {
    const lh = left.hawk || {};
    const rh = right.hawk || {};
    return (
      (lh.authId ?? '') === (rh.authId ?? '') &&
      (lh.authKey ?? '') === (rh.authKey ?? '') &&
      (lh.algorithm || 'sha256') === (rh.algorithm || 'sha256') &&
      (lh.user ?? '') === (rh.user ?? '') &&
      (lh.nonce ?? '') === (rh.nonce ?? '') &&
      (lh.timestamp ?? '') === (rh.timestamp ?? '') &&
      (lh.ext ?? '') === (rh.ext ?? '') &&
      (lh.app ?? '') === (rh.app ?? '') &&
      (lh.dlg ?? '') === (rh.dlg ?? '') &&
      Boolean(lh.includePayloadHash) === Boolean(rh.includePayloadHash)
    );
  }
  if (left.type === 'edgegrid') {
    const le = left.edgegrid || {};
    const re = right.edgegrid || {};
    return (
      (le.accessToken ?? '') === (re.accessToken ?? '') &&
      (le.clientToken ?? '') === (re.clientToken ?? '') &&
      (le.clientSecret ?? '') === (re.clientSecret ?? '') &&
      (le.nonce ?? '') === (re.nonce ?? '') &&
      (le.timestamp ?? '') === (re.timestamp ?? '') &&
      (le.baseURL ?? '') === (re.baseURL ?? '') &&
      (le.headersToSign ?? '') === (re.headersToSign ?? '') &&
      (le.maxBody ?? undefined) === (re.maxBody ?? undefined)
    );
  }
  if (left.type === 'asap') {
    const ls = left.asap || {};
    const rs = right.asap || {};
    return (
      (ls.algorithm || 'RS256') === (rs.algorithm || 'RS256') &&
      (ls.issuer ?? '') === (rs.issuer ?? '') &&
      (ls.audience ?? '') === (rs.audience ?? '') &&
      (ls.subject ?? '') === (rs.subject ?? '') &&
      (ls.kid ?? '') === (rs.kid ?? '') &&
      (ls.privateKey ?? '') === (rs.privateKey ?? '') &&
      (ls.privateKeyPassphrase ?? '') === (rs.privateKeyPassphrase ?? '') &&
      (ls.claims ?? '') === (rs.claims ?? '') &&
      (ls.expiresInSeconds ?? undefined) === (rs.expiresInSeconds ?? undefined)
    );
  }
  if (left.type === 'ntlm') {
    const ln = left.ntlm || {};
    const rn = right.ntlm || {};
    return (
      (ln.username ?? '') === (rn.username ?? '') &&
      (ln.password ?? '') === (rn.password ?? '') &&
      (ln.domain ?? '') === (rn.domain ?? '') &&
      (ln.workstation ?? '') === (rn.workstation ?? '')
    );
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
  authType: 'apikey' | 'oauth2' | 'oauth1' | 'awsv4' | 'jwt' = 'apikey'
): string {
  const displayKey = String(paramKey ?? '').trim();
  const label =
    authType === 'oauth2'
      ? 'OAuth 2.0 parameter'
      : authType === 'oauth1'
        ? 'OAuth 1.0 parameter'
        : authType === 'awsv4'
          ? 'AWS Signature parameter'
          : authType === 'jwt'
            ? 'JWT Bearer parameter'
            : 'API Key';
  return `This is a duplicate query parameter and will be overridden by the ${displayKey} ${label} set in Auth tab`;
}

/**
 * Derives all readonly preview row descriptors for the Query Params table when API Key, OAuth 2.0,
 * or AWS Signature v4 is configured to be added to URL Query Params.
 */
export function deriveAuthQueryPreviews(
  auth?: AuthConfig | null,
  resolveVariable: VariableResolver = (s) => s,
  localTokensById: Record<string, StoredOAuth2Token> = {}
): AuthQueryPreview[] {
  if (!auth || auth.type === 'none' || auth.type === 'inherit') {
    return [];
  }

  if (auth.type === 'apikey' && auth.apiKeyIn === 'query') {
    const rawKey = String(auth.apiKeyKey ?? '').trim();
    const rawValue = String(auth.apiKeyValue ?? '').trim();
    if (!rawKey || !rawValue) return [];
    const resolvedKey = resolveVariable(rawKey).trim();
    if (!resolvedKey) return [];
    return [{
      id: '__auth_derived_query_param__',
      key: rawKey,
      resolvedKey,
      value: rawValue,
      valueType: 'password',
      authType: 'apikey',
    }];
  }

  if (auth.type === 'oauth2') {
    const parts = resolveOAuth2Parts(auth.oauth2, localTokensById, resolveVariable);
    if (!parts || parts.addTo !== 'query') return [];
    const rawKey = String(auth.oauth2?.queryParamKey ?? '').trim() || 'access_token';
    return [{
      id: '__auth_derived_query_param__',
      key: rawKey,
      resolvedKey: parts.queryParamKey,
      value: parts.rawToken,
      valueType: 'password',
      authType: 'oauth2',
    }];
  }

  if (auth.type === 'awsv4' && auth.awsv4?.addAuthDataToQuery === true) {
    const cfg = auth.awsv4;
    const accessKey = String(cfg.accessKey ?? '').trim();
    const secretKey = String(cfg.secretKey ?? '').trim();
    if (!accessKey && !secretKey) return [];
    const regionLabel = String(cfg.region ?? '').trim() || 'auto';
    const serviceLabel = String(cfg.service ?? '').trim() || 'auto';
    const expiresVal =
      typeof cfg.expires === 'number' && Number.isFinite(cfg.expires)
        ? String(Math.max(1, Math.min(604800, Math.trunc(cfg.expires))))
        : '300';
    const rows: AuthQueryPreview[] = [
      {
        id: '__auth_derived_query_awsv4_alg__',
        key: 'X-Amz-Algorithm',
        resolvedKey: 'X-Amz-Algorithm',
        value: 'AWS4-HMAC-SHA256',
        valueType: 'text',
        authType: 'awsv4',
      },
      {
        id: '__auth_derived_query_awsv4_cred__',
        key: 'X-Amz-Credential',
        resolvedKey: 'X-Amz-Credential',
        value: `${accessKey || '<accessKey>'}/<date>/${regionLabel}/${serviceLabel}/aws4_request`,
        valueType: 'text',
        authType: 'awsv4',
      },
      {
        id: '__auth_derived_query_awsv4_date__',
        key: 'X-Amz-Date',
        resolvedKey: 'X-Amz-Date',
        value: '<computed on send>',
        valueType: 'text',
        authType: 'awsv4',
      },
      {
        id: '__auth_derived_query_awsv4_exp__',
        key: 'X-Amz-Expires',
        resolvedKey: 'X-Amz-Expires',
        value: expiresVal,
        valueType: 'text',
        authType: 'awsv4',
      },
      {
        id: '__auth_derived_query_awsv4_hdr__',
        key: 'X-Amz-SignedHeaders',
        resolvedKey: 'X-Amz-SignedHeaders',
        value: '<computed on send>',
        valueType: 'text',
        authType: 'awsv4',
      },
      {
        id: '__auth_derived_query_awsv4_sig__',
        key: 'X-Amz-Signature',
        resolvedKey: 'X-Amz-Signature',
        value: '<computed on send>',
        valueType: 'password',
        authType: 'awsv4',
      },
    ];
    const sessionTok = String(cfg.sessionToken ?? '').trim();
    if (sessionTok) {
      rows.push({
        id: '__auth_derived_query_awsv4_tok__',
        key: 'X-Amz-Security-Token',
        resolvedKey: 'X-Amz-Security-Token',
        value: sessionTok,
        valueType: 'password',
        authType: 'awsv4',
      });
    }
    return rows;
  }

  if (auth.type === 'jwt' && auth.jwt?.addTokenTo === 'query') {
    const cfg = auth.jwt;
    const rawKey = String(cfg.queryParamKey ?? '').trim() || 'token';
    const resolvedKey = resolveVariable(rawKey).trim() || 'token';
    const algLabel = resolveVariable(String(cfg.algorithm ?? 'HS256')).trim().toUpperCase() || 'HS256';
    return [{
      id: '__auth_derived_query_jwt__',
      key: rawKey,
      resolvedKey,
      value: `<signed JWT (${algLabel}) computed on send>`,
      valueType: 'password',
      authType: 'jwt',
    }];
  }

  if (auth.type === 'oauth1' && auth.oauth1?.addParamsToHeader === false) {
    const cfg = auth.oauth1;
    const consumerKey = resolveVariable(String(cfg.consumerKey ?? '')).trim();
    const sigMethod = resolveVariable(String(cfg.signatureMethod ?? 'HMAC-SHA1')).trim() || 'HMAC-SHA1';
    const token = resolveVariable(String(cfg.token ?? '')).trim();
    const version = resolveVariable(String(cfg.version ?? '1.0')).trim() || '1.0';
    const rows: AuthQueryPreview[] = [
      {
        id: '__auth_derived_query_oauth1_ck__',
        key: 'oauth_consumer_key',
        resolvedKey: 'oauth_consumer_key',
        value: consumerKey || '<consumerKey>',
        valueType: 'text',
        authType: 'oauth1',
      },
      {
        id: '__auth_derived_query_oauth1_sm__',
        key: 'oauth_signature_method',
        resolvedKey: 'oauth_signature_method',
        value: sigMethod,
        valueType: 'text',
        authType: 'oauth1',
      },
      {
        id: '__auth_derived_query_oauth1_ts__',
        key: 'oauth_timestamp',
        resolvedKey: 'oauth_timestamp',
        value: cfg.timestamp ? resolveVariable(cfg.timestamp) : '<computed on send>',
        valueType: 'text',
        authType: 'oauth1',
      },
      {
        id: '__auth_derived_query_oauth1_nc__',
        key: 'oauth_nonce',
        resolvedKey: 'oauth_nonce',
        value: cfg.nonce ? resolveVariable(cfg.nonce) : '<computed on send>',
        valueType: 'text',
        authType: 'oauth1',
      },
      {
        id: '__auth_derived_query_oauth1_ver__',
        key: 'oauth_version',
        resolvedKey: 'oauth_version',
        value: version,
        valueType: 'text',
        authType: 'oauth1',
      },
      {
        id: '__auth_derived_query_oauth1_sig__',
        key: 'oauth_signature',
        resolvedKey: 'oauth_signature',
        value: '<computed on send>',
        valueType: 'password',
        authType: 'oauth1',
      },
    ];
    if (token) {
      rows.splice(1, 0, {
        id: '__auth_derived_query_oauth1_tok__',
        key: 'oauth_token',
        resolvedKey: 'oauth_token',
        value: token,
        valueType: 'password',
        authType: 'oauth1',
      });
    }
    return rows;
  }

  return [];
}

/**
 * Derives the primary readonly preview row descriptor for the Query Params table.
 */
export function deriveAuthQueryPreview(
  auth?: AuthConfig | null,
  resolveVariable: VariableResolver = (s) => s,
  localTokensById: Record<string, StoredOAuth2Token> = {}
): AuthQueryPreview | null {
  return deriveAuthQueryPreviews(auth, resolveVariable, localTokensById)[0] ?? null;
}

/**
 * Analyzes Auth query params (API Key, OAuth 2.0, or AWS SigV4 in query) and manual query params for RequestEditor UI presentation:
 * produces readonly Auth query rows, duplicate override warnings per manual row ID,
 * and the effective configured query param count.
 */
export function analyzeQueryParamsForEditor(
  params: KeyValuePair[] = [],
  auth?: AuthConfig | null,
  resolveVariable: VariableResolver = (s) => s,
  localTokensById: Record<string, StoredOAuth2Token> = {}
): EditorQueryParamsAnalysis {
  const authPreviews = deriveAuthQueryPreviews(auth, resolveVariable, localTokensById);
  const authPreview = authPreviews[0] ?? null;
  const authByLowerKey = new Map(authPreviews.map((ap) => [ap.resolvedKey.toLowerCase(), ap]));
  const warningsById: Record<string, string> = {};
  const overriddenIds = new Set<string>();
  let nonOverriddenManualCount = 0;

  for (const p of Array.isArray(params) ? params : []) {
    if (!p || !p.enabled) continue;
    const rawKey = String(p.key ?? '').trim();
    if (!rawKey) continue;
    const resolvedKey = resolveVariable(rawKey).trim();
    if (!resolvedKey) continue;

    const matchedAuth = authByLowerKey.get(resolvedKey.toLowerCase());
    if (matchedAuth && !(auth?.type === 'awsv4' && resolvedKey.toLowerCase() === 'x-amz-expires')) {
      overriddenIds.add(p.id);
      warningsById[p.id] = formatOverriddenQueryParamWarning(matchedAuth.resolvedKey, matchedAuth.authType);
    } else {
      nonOverriddenManualCount += 1;
    }
  }

  return {
    authPreview,
    authPreviews,
    warningsById,
    overriddenIds,
    effectiveCount: nonOverriddenManualCount + authPreviews.length,
  };
}
