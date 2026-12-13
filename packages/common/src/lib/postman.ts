import {
  ApiRequest,
  Collection,
  CollectionItem,
  HttpMethod,
  KeyValuePair,
  Environment,
  EnvironmentVariable,
  AsapAlgorithm,
  AsapConfig,
  AuthConfig,
  AwsV4Config,
  DigestAlgorithm,
  DigestAuthConfig,
  DigestQop,
  EdgeGridConfig,
  HawkAlgorithm,
  HawkConfig,
  JwtAlgorithm,
  JwtConfig,
  NtlmConfig,
  OAuth1Config,
  OAuth1SignatureMethod,
  OAuth2Config,
  OAuth2ExtraParam,
  OAuth2ExtraParamTarget,
  OAuth2GrantType,
  OAuth2JwtAssertionMode,
  BinaryFileData,
  BodyType,
  RawType,
  FormDataItem,
  SavedExample,
  SavedExampleHeader,
} from '../types/api';
import {
  evaluateExamplePayloadEligibility,
  getExampleUtf8ByteLength,
  hasUnloadedCollectionExamples,
  MAX_SAVED_EXAMPLES_PER_ITEM,
  MAX_SAVED_EXAMPLES_TOTAL_BYTES_PER_ITEM,
  MAX_SAVED_EXAMPLE_BYTES,
  resolveHttpReasonPhrase,
  sanitizeJsonValue,
  stripInternalExampleFieldsForPostman,
  validateSavedExampleName,
} from './examples';
import { parseQueryParamsFromUrl, parsePathVariablesFromUrl } from './urlParams';
import {
  REDACTED_PLACEHOLDER,
  detectInlineSecretPatterns,
  isSensitiveVariableKey,
  redactAuthConfig,
  redactExportUrlSecrets,
  redactHeaderValue,
  redactLiteralSecret,
} from './secretRedaction';

export type PostmanDescription = string | { content?: string; type?: string };

export interface PostmanHeader {
  key?: string;
  value?: string;
  disabled?: boolean;
  description?: PostmanDescription;
}

export interface PostmanQueryParam {
  key?: string;
  value?: string;
  disabled?: boolean;
  description?: PostmanDescription;
}

export interface PostmanVariable {
  key?: string;
  value?: string;
  disabled?: boolean;
  description?: PostmanDescription;
}

export interface PostmanUrlObject {
  raw?: string;
  protocol?: string;
  host?: string[] | string;
  port?: string;
  path?: string[] | string;
  query?: PostmanQueryParam[];
  variable?: PostmanVariable[];
}

interface PostmanRequestBody {
  mode?: 'raw' | 'urlencoded' | 'formdata' | 'file' | 'graphql';
  raw?: string;
  graphql?: {
    query?: string;
    variables?: string;
  };
  file?: {
    src?: string;
    content?: string;
  };
  urlencoded?: Array<{
    key?: string;
    value?: string;
    type?: string;
    disabled?: boolean;
    description?: PostmanDescription;
  }>;
  formdata?: Array<{
    key?: string;
    value?: string;
    type?: 'text' | 'file';
    src?: string | string[];
    contentType?: string;
    disabled?: boolean;
    description?: PostmanDescription;
  }>;
  options?: {
    raw?: {
      language?: string;
    };
  };
}

export interface PostmanAuthAttribute {
  key?: string;
  value?: unknown;
  type?: string;
}

export interface PostmanAuth {
  type?: string;
  bearer?: PostmanAuthAttribute[] | Record<string, unknown> | string;
  oauth2?: PostmanAuthAttribute[] | Record<string, unknown>;
  oauth1?: PostmanAuthAttribute[] | Record<string, unknown>;
  awsv4?: PostmanAuthAttribute[] | Record<string, unknown>;
  jwt?: PostmanAuthAttribute[] | Record<string, unknown>;
  digest?: PostmanAuthAttribute[] | Record<string, unknown>;
  hawk?: PostmanAuthAttribute[] | Record<string, unknown>;
  edgegrid?: PostmanAuthAttribute[] | Record<string, unknown>;
  asap?: PostmanAuthAttribute[] | Record<string, unknown>;
  ntlm?: PostmanAuthAttribute[] | Record<string, unknown>;
  basic?: PostmanAuthAttribute[] | Record<string, unknown>;
  apikey?: PostmanAuthAttribute[] | Record<string, unknown>;
  token?: string;
  bearerToken?: string;
  username?: string;
  password?: string;
  key?: string;
  value?: string;
  [key: string]: unknown;
}

interface PostmanRequestObject {
  method?: string;
  header?: PostmanHeader[];
  url?: string | PostmanUrlObject;
  body?: PostmanRequestBody;
  description?: PostmanDescription;
  auth?: PostmanAuth;
}

interface PostmanEvent {
  listen: 'prerequest' | 'test' | string;
  script?: {
    type?: string;
    exec?: string[] | string;
  };
}

interface PostmanRawItem {
  id?: string;
  name?: string;
  description?: PostmanDescription;
  item?: PostmanRawItem[]; // Folder
  request?: PostmanRequestObject | string;
  event?: PostmanEvent[];
  auth?: PostmanAuth;
  protocolProfileBehavior?: {
    followRedirects?: boolean;
    [key: string]: unknown;
  };
  response?: unknown;
}

export interface PostmanExampleImportSummary {
  imported: number;
  skipped: number;
  skippedReasons: string[];
}

interface PostmanVariableItem {
  id?: string;
  key?: string;
  value?: unknown;
  type?: string;
  disabled?: boolean;
}

interface PostmanCollectionSchema {
  info?: {
    _postman_id?: string;
    name?: string;
    description?: PostmanDescription;
    schema?: string;
  };
  item?: PostmanRawItem[];
  auth?: PostmanAuth;
  variable?: PostmanVariableItem[];
}

function normalizePostmanDescription(raw: unknown): string | undefined {
  if (typeof raw === 'string') return raw;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const content = (raw as { content?: unknown }).content;
    if (typeof content === 'string') return content;
  }
  return undefined;
}

export function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function generateId(): string {
  return generateUUID();
}

function parseHeaders(headers?: PostmanHeader[]): KeyValuePair[] {
  if (!Array.isArray(headers)) return [];
  return headers.map((h) => {
    const desc = normalizePostmanDescription(h?.description);
    return {
      id: generateId(),
      key: String(h?.key ?? ''),
      value: String(h?.value ?? ''),
      enabled: !h?.disabled,
      ...(desc !== undefined ? { description: desc } : {}),
    };
  });
}

function parseQueryParams(url?: string | PostmanUrlObject, rawUrl?: string): KeyValuePair[] {
  if (url && typeof url === 'object' && Array.isArray(url.query)) {
    const fromQuery: KeyValuePair[] = url.query
      .filter((q) => String(q?.key ?? '').trim() !== '' || String(q?.value ?? '').trim() !== '')
      .map((q) => {
        const desc = normalizePostmanDescription(q?.description);
        return {
          id: generateId(),
          key: String(q?.key ?? ''),
          value: String(q?.value ?? ''),
          enabled: !q?.disabled,
          ...(desc !== undefined ? { description: desc } : {}),
        };
      });
    if (fromQuery.length > 0) {
      if (!fromQuery.some((p) => p.key === '' && p.value === '')) {
        fromQuery.push({ id: generateId(), key: '', value: '', enabled: true });
      }
      return fromQuery;
    }
  }

  const targetUrl = typeof url === 'string' ? url : (url?.raw || rawUrl || '');
  if (targetUrl) {
    return parseQueryParamsFromUrl(targetUrl);
  }

  return [{ id: generateId(), key: '', value: '', enabled: true }];
}

function parsePathVariables(url?: string | PostmanUrlObject, rawUrl?: string): KeyValuePair[] {
  const targetUrl = typeof url === 'string' ? url : (url?.raw || rawUrl || '');
  const extractedFromUrl = parsePathVariablesFromUrl(targetUrl);

  if (url && typeof url === 'object' && Array.isArray(url.variable)) {
    const fromVariables: KeyValuePair[] = url.variable
      .filter((v) => String(v?.key ?? '').trim() !== '')
      .map((v) => ({
        id: generateId(),
        key: String(v?.key ?? '').trim(),
        value: String(v?.value ?? ''),
        enabled: !v?.disabled,
        description: normalizePostmanDescription(v?.description),
      }));

    if (fromVariables.length > 0) {
      return parsePathVariablesFromUrl(targetUrl, fromVariables);
    }
  }

  return extractedFromUrl;
}

function extractRawUrl(url?: string | PostmanUrlObject): string {
  if (!url) return '';
  if (typeof url === 'string') return url;
  if (url.raw) return url.raw;

  let built = '';
  if (url.protocol) built += `${url.protocol}://`;
  if (url.host) built += Array.isArray(url.host) ? url.host.join('.') : url.host;
  if (url.port) built += `:${url.port}`;
  if (url.path) {
    const pathStr = Array.isArray(url.path) ? url.path.join('/') : url.path;
    if (pathStr) {
      built += (built.endsWith('/') || pathStr.startsWith('/') ? '' : '/') + pathStr;
    }
  }
  if (Array.isArray(url.query) && url.query.length > 0) {
    const qParams = url.query
      .filter((q) => !q.disabled && (String(q.key ?? '').trim() !== '' || String(q.value ?? '').trim() !== ''))
      .map((q) => (q.value ? `${q.key}=${q.value}` : (q.key || '')))
      .filter(Boolean)
      .join('&');
    if (qParams) {
      built += `?${qParams}`;
    }
  }
  return built;
}

export interface PostmanAuthImportSummary {
  unsupportedCount: number;
  unsupportedTypes: string[];
}

export interface PostmanAuthParseResult {
  status: 'missing' | 'supported' | 'unsupported';
  auth?: AuthConfig;
  rawType?: string;
}

function recordUnsupportedAuth(
  summary: PostmanAuthImportSummary | undefined,
  rawType: string
): void {
  if (!summary) return;
  summary.unsupportedCount += 1;
  const normalized = String(rawType || 'unknown').trim().toLowerCase() || 'unknown';
  if (!summary.unsupportedTypes.includes(normalized)) {
    summary.unsupportedTypes.push(normalized);
  }
}

/**
 * Detailed parser for Postman auth definitions distinguishing missing (inherit),
 * supported (bearer, oauth2, basic, apikey, noauth), and unsupported schemes (e.g. awsv4, digest, ntlm).
 */
export function parsePostmanAuthDetailed(
  rawAuth: PostmanAuth | Record<string, unknown> | null | undefined
): PostmanAuthParseResult {
  if (!rawAuth || typeof rawAuth !== 'object') {
    return { status: 'missing' };
  }
  const authType = String(rawAuth.type || '').trim().toLowerCase();
  if (!authType) {
    return { status: 'missing' };
  }
  const parsed = parsePostmanAuth(rawAuth);
  if (parsed) {
    return { status: 'supported', auth: parsed };
  }
  return { status: 'unsupported', rawType: authType };
}

/**
 * Parses a Postman auth definition into an AuthConfig.
 * Supports Postman v2.0 & v2.1 formats for bearer, oauth2, basic, and apikey.
 */
export function parsePostmanAuth(rawAuth: PostmanAuth | Record<string, unknown> | null | undefined): AuthConfig | null {
  if (!rawAuth || typeof rawAuth !== 'object') return null;

  const authType = String(rawAuth.type || '').toLowerCase();

  // 1. Bearer Token
  if (authType === 'bearer') {
    let token = '';
    if (Array.isArray(rawAuth.bearer)) {
      const tokenItem = (rawAuth.bearer as PostmanAuthAttribute[]).find((item) => {
        if (!item || !item.key) return false;
        const k = String(item.key).toLowerCase();
        return (
          k === 'token' ||
          k === 'bearertoken' ||
          k === 'accesstoken' ||
          k === 'jwt' ||
          k === 'value'
        );
      });
      token = tokenItem ? String(tokenItem.value ?? '') : '';
      if (!token && rawAuth.bearer[0]?.value) {
        token = String(rawAuth.bearer[0].value ?? '');
      }
    } else if (rawAuth.bearer && typeof rawAuth.bearer === 'object') {
      const bObj = rawAuth.bearer as Record<string, unknown>;
      token = String(
        bObj.token ||
        bObj.bearerToken ||
        bObj.accessToken ||
        bObj.value ||
        ''
      );
    } else if (typeof rawAuth.bearer === 'string') {
      token = rawAuth.bearer;
    }

    if (!token && typeof rawAuth.token === 'string') token = rawAuth.token;
    if (!token && typeof rawAuth.bearerToken === 'string') token = rawAuth.bearerToken;

    return {
      type: 'bearer',
      bearerToken: token,
    };
  }

  // 2. OAuth 2.0 (native OAuth 2.0 config preserving Postman v2.1 attributes & templates)
  if (authType === 'oauth2') {
    const rawMap: Record<string, unknown> = {};
    if (Array.isArray(rawAuth.oauth2)) {
      for (const item of rawAuth.oauth2 as PostmanAuthAttribute[]) {
        if (!item || !item.key) continue;
        rawMap[String(item.key).toLowerCase()] = item.value;
      }
    } else if (rawAuth.oauth2 && typeof rawAuth.oauth2 === 'object') {
      for (const [k, v] of Object.entries(rawAuth.oauth2 as Record<string, unknown>)) {
        rawMap[String(k).toLowerCase()] = v;
      }
    }

    const readStr = (...keys: string[]): string | undefined => {
      for (const k of keys) {
        const val = rawMap[k];
        if (typeof val === 'string') return val;
        if (typeof val === 'number' || typeof val === 'boolean') return String(val);
      }
      return undefined;
    };

    const rawGrant = String(readStr('grant_type', 'granttype') ?? '').trim().toLowerCase();
    let grantType: OAuth2GrantType = 'authorization_code_with_pkce';
    if (rawGrant === 'authorization_code') grantType = 'authorization_code';
    else if (rawGrant === 'authorization_code_with_pkce' || rawGrant === 'pkce') grantType = 'authorization_code_with_pkce';
    else if (rawGrant === 'implicit') grantType = 'implicit';
    else if (rawGrant === 'client_credentials') grantType = 'client_credentials';
    else if (rawGrant === 'password_credentials' || rawGrant === 'password') grantType = 'password_credentials';
    else if (rawGrant === 'refresh_token') grantType = 'refresh_token';
    else if (rawGrant === 'device_code' || rawGrant === 'urn:ietf:params:oauth:grant-type:device_code') grantType = 'device_code';
    else if (rawGrant === 'jwt_bearer' || rawGrant === 'urn:ietf:params:oauth:grant-type:jwt-bearer') grantType = 'jwt_bearer';

    const rawAddTo = String(readStr('addtokento') ?? 'header').trim().toLowerCase();
    const addTokenTo = rawAddTo === 'query' || rawAddTo === 'queryparams' ? 'query' : 'header';

    const rawClientAuth = String(readStr('client_authentication', 'clientauthentication') ?? 'body').trim().toLowerCase();
    const clientAuthentication = rawClientAuth === 'header' ? 'header' : 'body';

    const rawChallenge = String(readStr('challengealgorithm', 'challengemethod', 'pkcemethod') ?? 'S256').trim().toUpperCase();
    const pkceMethod = rawChallenge === 'PLAIN' ? 'plain' : 'S256';

    const rawTokenSource = String(readStr('tokensource') ?? 'access_token').trim().toLowerCase();
    const tokenSource = rawTokenSource === 'id_token' ? 'id_token' : 'access_token';

    const parseExtraParamBucket = (rawVal: unknown, sendIn: OAuth2ExtraParamTarget): OAuth2ExtraParam[] => {
      if (!Array.isArray(rawVal)) return [];
      const out: OAuth2ExtraParam[] = [];
      for (const entry of rawVal) {
        if (!entry || typeof entry !== 'object') continue;
        const obj = entry as Record<string, unknown>;
        const k = String(obj.key ?? '').trim();
        if (!k && obj.value === undefined) continue;
        out.push({
          id: typeof obj.id === 'string' && obj.id ? obj.id : generateId(),
          key: k,
          value: String(obj.value ?? ''),
          sendIn,
          enabled: obj.enabled !== false && obj.disabled !== true,
        });
      }
      return out;
    };

    const extraParams: OAuth2ExtraParam[] = [
      ...parseExtraParamBucket(rawMap.authrequestparams, 'auth'),
      ...parseExtraParamBucket(rawMap.tokenrequestparams, 'token'),
      ...parseExtraParamBucket(rawMap.refreshrequestparams, 'refresh'),
    ];
    if (Array.isArray(rawMap.extraparams)) {
      for (const entry of rawMap.extraparams) {
        if (!entry || typeof entry !== 'object') continue;
        const obj = entry as Record<string, unknown>;
        const targetRaw = String(obj.sendIn ?? 'auth').toLowerCase();
        const sendIn: OAuth2ExtraParamTarget =
          targetRaw === 'token' ? 'token' : targetRaw === 'refresh' ? 'refresh' : 'auth';
        extraParams.push({
          id: typeof obj.id === 'string' && obj.id ? obj.id : generateId(),
          key: String(obj.key ?? '').trim(),
          value: String(obj.value ?? ''),
          sendIn,
          enabled: obj.enabled !== false && obj.disabled !== true,
        });
      }
    }

    let accessToken = readStr('accesstoken', 'token', 'value') ?? '';
    if (!accessToken && Array.isArray(rawAuth.oauth2) && rawAuth.oauth2[0]?.key === undefined && rawAuth.oauth2[0]?.value) {
      accessToken = String(rawAuth.oauth2[0].value ?? '');
    }
    if (!accessToken && typeof rawAuth.accessToken === 'string') accessToken = rawAuth.accessToken;
    if (!accessToken && typeof rawAuth.token === 'string') accessToken = rawAuth.token;

    const headerPrefixRaw = readStr('headerprefix');
    const queryParamKeyRaw = readStr('queryparamkey', 'queryparam');
    const autoRefreshRaw = rawMap.autorefresh;

    const rawJwtMode = readStr('jwtassertionmode');
    const jwtAssertionMode: OAuth2JwtAssertionMode | undefined =
      rawJwtMode === 'raw' ? 'raw' : rawJwtMode === 'sign' ? 'sign' : undefined;
    const rawJwtAlg = readStr('jwtassertionalgorithm');
    const normalizedJwtAlg = rawJwtAlg ? (rawJwtAlg.toUpperCase() === 'EDDSA' ? 'EdDSA' : rawJwtAlg.toUpperCase()) : '';
    const jwtAssertionAlgorithm =
      normalizedJwtAlg && ['HS256', 'HS384', 'HS512', 'RS256', 'RS384', 'RS512', 'ES256', 'ES384', 'ES512', 'PS256', 'PS384', 'PS512', 'EdDSA'].includes(normalizedJwtAlg)
        ? (normalizedJwtAlg as JwtAlgorithm)
        : undefined;
    const rawJwtExp = readStr('jwtassertionexpiresinseconds');
    const parsedJwtExp = rawJwtExp ? Number.parseInt(rawJwtExp, 10) : NaN;
    const rawJwtSecretB64 = rawMap.jwtassertionsecretbase64;

    const oauth2: OAuth2Config = {
      grantType,
      addTokenTo,
      ...(headerPrefixRaw !== undefined ? { headerPrefix: headerPrefixRaw } : {}),
      ...(queryParamKeyRaw !== undefined && queryParamKeyRaw !== '' ? { queryParamKey: queryParamKeyRaw } : {}),
      ...(tokenSource === 'id_token' ? { tokenSource } : {}),
      ...(autoRefreshRaw === false || autoRefreshRaw === 'false' ? { autoRefresh: false } : {}),
      ...(readStr('authurl') !== undefined ? { authUrl: readStr('authurl') } : {}),
      ...(readStr('accesstokenurl') !== undefined ? { accessTokenUrl: readStr('accesstokenurl') } : {}),
      ...(readStr('deviceauthurl', 'device_authorization_endpoint') !== undefined
        ? { deviceAuthUrl: readStr('deviceauthurl', 'device_authorization_endpoint') }
        : {}),
      ...(readStr('redirect_uri', 'redirecturi', 'callbackurl') !== undefined
        ? { callbackUrl: readStr('redirect_uri', 'redirecturi', 'callbackurl') }
        : {}),
      ...(readStr('clientid') !== undefined ? { clientId: readStr('clientid') } : {}),
      ...(readStr('clientsecret') !== undefined ? { clientSecret: readStr('clientsecret') } : {}),
      ...(readStr('scope') !== undefined ? { scope: readStr('scope') } : {}),
      ...(readStr('state') !== undefined ? { state: readStr('state') } : {}),
      ...(readStr('username') !== undefined ? { username: readStr('username') } : {}),
      ...(readStr('password') !== undefined ? { password: readStr('password') } : {}),
      ...(readStr('refreshtoken') !== undefined ? { refreshToken: readStr('refreshtoken') } : {}),
      ...(readStr('code_verifier', 'codeverifier') !== undefined
        ? { codeVerifier: readStr('code_verifier', 'codeverifier') }
        : {}),
      ...(rawGrant === 'authorization_code_with_pkce' || readStr('challengealgorithm', 'challengemethod', 'pkcemethod') !== undefined
        ? { pkceMethod }
        : {}),
      clientAuthentication,
      ...(readStr('tokenname') !== undefined ? { tokenName: readStr('tokenname') } : {}),
      ...(accessToken ? { accessToken } : {}),
      ...(jwtAssertionMode !== undefined ? { jwtAssertionMode } : {}),
      ...(readStr('jwtassertion', 'assertion') !== undefined
        ? { jwtAssertion: readStr('jwtassertion', 'assertion') }
        : {}),
      ...(jwtAssertionAlgorithm !== undefined ? { jwtAssertionAlgorithm } : {}),
      ...(readStr('jwtassertionsecret') !== undefined ? { jwtAssertionSecret: readStr('jwtassertionsecret') } : {}),
      ...(rawJwtSecretB64 === true || rawJwtSecretB64 === 'true' ? { jwtAssertionSecretBase64: true } : {}),
      ...(readStr('jwtassertionprivatekey') !== undefined
        ? { jwtAssertionPrivateKey: readStr('jwtassertionprivatekey') }
        : {}),
      ...(readStr('jwtassertionprivatekeypassphrase') !== undefined
        ? { jwtAssertionPrivateKeyPassphrase: readStr('jwtassertionprivatekeypassphrase') }
        : {}),
      ...(readStr('jwtassertionpayload') !== undefined ? { jwtAssertionPayload: readStr('jwtassertionpayload') } : {}),
      ...(readStr('jwtassertionheaders') !== undefined ? { jwtAssertionHeaders: readStr('jwtassertionheaders') } : {}),
      ...(Number.isFinite(parsedJwtExp) && parsedJwtExp > 0 ? { jwtAssertionExpiresInSeconds: parsedJwtExp } : {}),
      ...(extraParams.length > 0 ? { extraParams } : {}),
    };

    return {
      type: 'oauth2',
      oauth2,
    };
  }

  // 3. Basic Auth
  if (authType === 'basic') {
    let username = '';
    let password = '';
    if (Array.isArray(rawAuth.basic)) {
      const basicList = rawAuth.basic as PostmanAuthAttribute[];
      const uItem = basicList.find((item) => {
        if (!item || !item.key) return false;
        const k = String(item.key).toLowerCase();
        return k === 'username' || k === 'user';
      });
      const pItem = basicList.find((item) => {
        if (!item || !item.key) return false;
        const k = String(item.key).toLowerCase();
        return k === 'password' || k === 'pass';
      });
      username = uItem ? String(uItem.value ?? '') : '';
      password = pItem ? String(pItem.value ?? '') : '';
    } else if (rawAuth.basic && typeof rawAuth.basic === 'object') {
      const bObj = rawAuth.basic as Record<string, unknown>;
      username = String(bObj.username ?? bObj.user ?? '');
      password = String(bObj.password ?? bObj.pass ?? '');
    }

    if (!username && typeof rawAuth.username === 'string') username = rawAuth.username;
    if (!password && typeof rawAuth.password === 'string') password = rawAuth.password;

    return {
      type: 'basic',
      basicUsername: username,
      basicPassword: password,
    };
  }

  // 4. API Key
  if (authType === 'apikey') {
    let key = '';
    let val = '';
    let inWhere: 'header' | 'query' = 'header';

    if (Array.isArray(rawAuth.apikey)) {
      const apiKeyList = rawAuth.apikey as PostmanAuthAttribute[];
      const kItem = apiKeyList.find((item) => item && String(item.key).toLowerCase() === 'key');
      const vItem = apiKeyList.find((item) => item && String(item.key).toLowerCase() === 'value');
      const inItem = apiKeyList.find((item) => item && String(item.key).toLowerCase() === 'in');

      key = kItem ? String(kItem.value ?? '') : '';
      val = vItem ? String(vItem.value ?? '') : '';
      if (inItem && String(inItem.value).toLowerCase() === 'query') {
        inWhere = 'query';
      }
    } else if (rawAuth.apikey && typeof rawAuth.apikey === 'object') {
      const aObj = rawAuth.apikey as Record<string, unknown>;
      key = String(aObj.key ?? '');
      val = String(aObj.value ?? '');
      if (String(aObj.in).toLowerCase() === 'query') {
        inWhere = 'query';
      }
    }

    if (!key && typeof rawAuth.key === 'string') key = rawAuth.key;
    if (!val && typeof rawAuth.value === 'string') val = rawAuth.value;

    return {
      type: 'apikey',
      apiKeyKey: key,
      apiKeyValue: val,
      apiKeyIn: inWhere,
    };
  }

  // 5. AWS Signature v4
  if (authType === 'awsv4') {
    const rawMap: Record<string, unknown> = {};
    if (Array.isArray(rawAuth.awsv4)) {
      for (const item of rawAuth.awsv4 as PostmanAuthAttribute[]) {
        if (!item || !item.key) continue;
        rawMap[String(item.key).toLowerCase()] = item.value;
      }
    } else if (rawAuth.awsv4 && typeof rawAuth.awsv4 === 'object') {
      for (const [k, v] of Object.entries(rawAuth.awsv4 as Record<string, unknown>)) {
        rawMap[String(k).toLowerCase()] = v;
      }
    }

    const readStr = (...keys: string[]): string | undefined => {
      for (const k of keys) {
        const val = rawMap[k];
        if (typeof val === 'string') return val;
        if (typeof val === 'number' || typeof val === 'boolean') return String(val);
      }
      return undefined;
    };

    const accessKey = readStr('accesskey', 'access_key') ?? (typeof rawAuth.accessKey === 'string' ? rawAuth.accessKey : undefined);
    const secretKey = readStr('secretkey', 'secret_key') ?? (typeof rawAuth.secretKey === 'string' ? rawAuth.secretKey : undefined);
    const region = readStr('region');
    const service = readStr('service');
    const sessionToken = readStr('sessiontoken', 'session_token');
    const rawAddQuery = rawMap.addauthdatatoquery;
    const addAuthDataToQuery = rawAddQuery === true || rawAddQuery === 'true';
    const rawExpires = readStr('expires');
    const parsedExpires = rawExpires && /^\d+$/.test(rawExpires.trim()) ? Number(rawExpires.trim()) : undefined;

    const awsv4: AwsV4Config = {
      ...(accessKey !== undefined ? { accessKey } : {}),
      ...(secretKey !== undefined ? { secretKey } : {}),
      ...(region !== undefined ? { region } : {}),
      ...(service !== undefined ? { service } : {}),
      ...(sessionToken !== undefined ? { sessionToken } : {}),
      ...(addAuthDataToQuery ? { addAuthDataToQuery: true } : {}),
      ...(parsedExpires !== undefined && parsedExpires >= 1 && parsedExpires <= 604800 ? { expires: parsedExpires } : {}),
    };

    return {
      type: 'awsv4',
      awsv4,
    };
  }

  // 6. JWT Bearer
  if (authType === 'jwt') {
    const rawMap: Record<string, unknown> = {};
    if (Array.isArray(rawAuth.jwt)) {
      for (const item of rawAuth.jwt as PostmanAuthAttribute[]) {
        if (!item || !item.key) continue;
        rawMap[String(item.key).toLowerCase()] = item.value;
      }
    } else if (rawAuth.jwt && typeof rawAuth.jwt === 'object') {
      for (const [k, v] of Object.entries(rawAuth.jwt as Record<string, unknown>)) {
        rawMap[String(k).toLowerCase()] = v;
      }
    }

    const readStrOrJson = (...keys: string[]): string | undefined => {
      for (const k of keys) {
        const val = rawMap[k];
        if (typeof val === 'string') return val;
        if (typeof val === 'number' || typeof val === 'boolean') return String(val);
        if (val && typeof val === 'object') {
          try {
            return JSON.stringify(val, null, 2);
          } catch {
            return undefined;
          }
        }
      }
      return undefined;
    };

    const rawAlg = (readStrOrJson('algorithm', 'alg') ?? 'HS256').trim();
    const rawAlgNorm = rawAlg.toUpperCase() === 'EDDSA' ? 'EdDSA' : rawAlg.toUpperCase();
    const validAlgs = new Set([
      'HS256', 'HS384', 'HS512',
      'RS256', 'RS384', 'RS512',
      'ES256', 'ES384', 'ES512',
      'PS256', 'PS384', 'PS512',
      'EdDSA',
    ]);
    const algorithm = (validAlgs.has(rawAlgNorm) ? rawAlgNorm : 'HS256') as JwtAlgorithm;

    const secret = readStrOrJson('secret');
    const privateKey = readStrOrJson('privatekey', 'private_key');
    const privateKeyPassphrase = readStrOrJson('privatekeypassphrase', 'private_key_passphrase');
    const rawB64 = rawMap.issecretbase64encoded ?? rawMap.is_secret_base64_encoded;
    const isSecretBase64Encoded = rawB64 === true || rawB64 === 'true';
    const payload = readStrOrJson('payload');
    const headers = readStrOrJson('headers', 'header');
    const rawAddTo = (readStrOrJson('addtokento', 'add_token_to') ?? 'header').trim().toLowerCase();
    const addTokenTo: 'header' | 'query' =
      rawAddTo === 'query' || rawAddTo === 'queryparam' || rawAddTo === 'queryparams' ? 'query' : 'header';
    const headerName = readStrOrJson('headername', 'header_name');
    const headerPrefix = readStrOrJson('headerprefix', 'header_prefix');
    const queryParamKey = readStrOrJson('queryparamkey', 'query_param_key');
    const rawAutoIat = rawMap.autoiat ?? rawMap.auto_iat;
    const autoIat = rawAutoIat === true || rawAutoIat === 'true';
    const rawAutoJti = rawMap.autojti ?? rawMap.auto_jti;
    const autoJti = rawAutoJti === true || rawAutoJti === 'true';
    const rawExpSec = readStrOrJson('expiresinseconds', 'expires_in_seconds');
    const parsedExpSec = rawExpSec && /^\d+$/.test(rawExpSec.trim()) ? Number(rawExpSec.trim()) : undefined;

    const jwt: JwtConfig = {
      algorithm,
      ...(secret !== undefined ? { secret } : {}),
      ...(isSecretBase64Encoded ? { isSecretBase64Encoded: true } : {}),
      ...(privateKey !== undefined ? { privateKey } : {}),
      ...(privateKeyPassphrase !== undefined ? { privateKeyPassphrase } : {}),
      ...(payload !== undefined ? { payload } : {}),
      ...(headers !== undefined ? { headers } : {}),
      addTokenTo,
      ...(headerName !== undefined ? { headerName } : {}),
      ...(headerPrefix !== undefined ? { headerPrefix } : {}),
      ...(queryParamKey !== undefined ? { queryParamKey } : {}),
      ...(autoIat ? { autoIat: true } : {}),
      ...(autoJti ? { autoJti: true } : {}),
      ...(parsedExpSec !== undefined && parsedExpSec > 0 ? { expiresInSeconds: parsedExpSec } : {}),
    };

    return {
      type: 'jwt',
      jwt,
    };
  }

  // 7. Digest Auth (RFC 7616 / RFC 2617)
  if (authType === 'digest') {
    const rawMap: Record<string, unknown> = {};
    if (Array.isArray(rawAuth.digest)) {
      for (const item of rawAuth.digest as PostmanAuthAttribute[]) {
        if (!item || !item.key) continue;
        rawMap[String(item.key).toLowerCase()] = item.value;
      }
    } else if (rawAuth.digest && typeof rawAuth.digest === 'object') {
      for (const [k, v] of Object.entries(rawAuth.digest as Record<string, unknown>)) {
        rawMap[String(k).toLowerCase()] = v;
      }
    }

    const readStr = (...keys: string[]): string | undefined => {
      for (const k of keys) {
        const val = rawMap[k];
        if (typeof val === 'string') return val;
        if (typeof val === 'number' || typeof val === 'boolean') return String(val);
      }
      return undefined;
    };

    const username = readStr('username', 'user') ?? (typeof rawAuth.username === 'string' ? rawAuth.username : undefined);
    const password = readStr('password', 'pass') ?? (typeof rawAuth.password === 'string' ? rawAuth.password : undefined);
    const realm = readStr('realm');
    const nonce = readStr('nonce');
    const rawAlg = readStr('algorithm');
    const algLookup: Record<string, DigestAlgorithm> = {
      md5: 'MD5',
      'md5-sess': 'MD5-sess',
      'sha-256': 'SHA-256',
      'sha-256-sess': 'SHA-256-sess',
      'sha-512-256': 'SHA-512-256',
      'sha-512-256-sess': 'SHA-512-256-sess',
    };
    const algorithm = rawAlg ? algLookup[rawAlg.trim().toLowerCase()] : undefined;
    const rawQop = readStr('qop')?.trim().toLowerCase();
    const qop: DigestQop | undefined = rawQop === 'auth' || rawQop === 'auth-int' ? rawQop : undefined;
    const nonceCount = readStr('noncecount', 'nc');
    const clientNonce = readStr('clientnonce', 'cnonce');
    const opaque = readStr('opaque');
    const rawDisableRetry = rawMap.disableretryrequest ?? rawMap.disable_retry_request;
    const disableRetryRequest = rawDisableRetry === true || rawDisableRetry === 'true';

    const digest: DigestAuthConfig = {
      ...(username !== undefined ? { username } : {}),
      ...(password !== undefined ? { password } : {}),
      ...(realm !== undefined ? { realm } : {}),
      ...(nonce !== undefined ? { nonce } : {}),
      ...(algorithm !== undefined ? { algorithm } : {}),
      ...(qop !== undefined ? { qop } : {}),
      ...(nonceCount !== undefined ? { nonceCount } : {}),
      ...(clientNonce !== undefined ? { clientNonce } : {}),
      ...(opaque !== undefined ? { opaque } : {}),
      ...(disableRetryRequest ? { disableRetryRequest: true } : {}),
    };

    return {
      type: 'digest',
      digest,
    };
  }

  // 7b. OAuth 1.0 (RFC 5849)
  if (authType === 'oauth1') {
    const rawMap: Record<string, unknown> = {};
    if (Array.isArray(rawAuth.oauth1)) {
      for (const item of rawAuth.oauth1 as PostmanAuthAttribute[]) {
        if (!item || !item.key) continue;
        rawMap[String(item.key).toLowerCase()] = item.value;
      }
    } else if (rawAuth.oauth1 && typeof rawAuth.oauth1 === 'object') {
      for (const [k, v] of Object.entries(rawAuth.oauth1 as Record<string, unknown>)) {
        rawMap[String(k).toLowerCase()] = v;
      }
    }

    const readStr = (...keys: string[]): string | undefined => {
      for (const k of keys) {
        const val = rawMap[k];
        if (typeof val === 'string') return val;
        if (typeof val === 'number' || typeof val === 'boolean') return String(val);
      }
      return undefined;
    };

    const readBool = (...keys: string[]): boolean | undefined => {
      for (const k of keys) {
        const val = rawMap[k];
        if (typeof val === 'boolean') return val;
        if (typeof val === 'string') {
          const lower = val.trim().toLowerCase();
          if (lower === 'true') return true;
          if (lower === 'false') return false;
        }
      }
      return undefined;
    };

    const rawSigMethod = readStr('signaturemethod')?.trim().toUpperCase();
    const validSigMethods: ReadonlySet<string> = new Set([
      'HMAC-SHA1',
      'HMAC-SHA256',
      'HMAC-SHA512',
      'RSA-SHA1',
      'RSA-SHA256',
      'RSA-SHA512',
      'PLAINTEXT',
    ]);
    const signatureMethod: OAuth1SignatureMethod | undefined =
      rawSigMethod && validSigMethods.has(rawSigMethod) ? (rawSigMethod as OAuth1SignatureMethod) : undefined;

    const addParamsToHeader = readBool('addparamstoheader');
    const addEmptyParamsToSign = readBool('addemptyparamstosign');
    const includeBodyHash = readBool('includebodyhash');
    const encodeSignature = readBool('encodeoauthsign', 'encodesignature');

    const oauth1: OAuth1Config = {
      ...(signatureMethod !== undefined ? { signatureMethod } : {}),
      ...(readStr('consumerkey') !== undefined ? { consumerKey: readStr('consumerkey') } : {}),
      ...(readStr('consumersecret') !== undefined ? { consumerSecret: readStr('consumersecret') } : {}),
      ...(readStr('token') !== undefined ? { token: readStr('token') } : {}),
      ...(readStr('tokensecret') !== undefined ? { tokenSecret: readStr('tokensecret') } : {}),
      ...(readStr('privatekey') !== undefined ? { privateKey: readStr('privatekey') } : {}),
      ...(readStr('callback') !== undefined ? { callback: readStr('callback') } : {}),
      ...(readStr('verifier') !== undefined ? { verifier: readStr('verifier') } : {}),
      ...(readStr('timestamp') !== undefined ? { timestamp: readStr('timestamp') } : {}),
      ...(readStr('nonce') !== undefined ? { nonce: readStr('nonce') } : {}),
      ...(readStr('version') !== undefined ? { version: readStr('version') } : {}),
      ...(readStr('realm') !== undefined ? { realm: readStr('realm') } : {}),
      ...(addParamsToHeader !== undefined ? { addParamsToHeader } : {}),
      ...(addEmptyParamsToSign !== undefined ? { addEmptyParamsToSign } : {}),
      ...(includeBodyHash !== undefined ? { includeBodyHash } : {}),
      ...(encodeSignature !== undefined ? { encodeSignature } : {}),
    };

    return {
      type: 'oauth1',
      oauth1,
    };
  }

  // 7c. Hawk Authentication
  if (authType === 'hawk') {
    const rawMap: Record<string, unknown> = {};
    if (Array.isArray(rawAuth.hawk)) {
      for (const item of rawAuth.hawk as PostmanAuthAttribute[]) {
        if (!item || !item.key) continue;
        rawMap[String(item.key).toLowerCase()] = item.value;
      }
    } else if (rawAuth.hawk && typeof rawAuth.hawk === 'object') {
      for (const [k, v] of Object.entries(rawAuth.hawk as Record<string, unknown>)) {
        rawMap[String(k).toLowerCase()] = v;
      }
    }
    const readStr = (...keys: string[]): string | undefined => {
      for (const k of keys) {
        const val = rawMap[k];
        if (typeof val === 'string') return val;
        if (typeof val === 'number' || typeof val === 'boolean') return String(val);
      }
      return undefined;
    };
    const rawAlg = (readStr('algorithm', 'alg') ?? 'sha256').trim().toLowerCase();
    const algorithm: HawkAlgorithm = rawAlg === 'sha1' ? 'sha1' : 'sha256';
    const rawHash = rawMap.includepayloadhash ?? rawMap.include_payload_hash;
    const includePayloadHash = rawHash === true || rawHash === 'true';

    const hawk: HawkConfig = {
      ...(readStr('authid', 'auth_id', 'id') !== undefined ? { authId: readStr('authid', 'auth_id', 'id') } : {}),
      ...(readStr('authkey', 'auth_key', 'key') !== undefined ? { authKey: readStr('authkey', 'auth_key', 'key') } : {}),
      algorithm,
      ...(readStr('user') !== undefined ? { user: readStr('user') } : {}),
      ...(readStr('nonce') !== undefined ? { nonce: readStr('nonce') } : {}),
      ...(readStr('timestamp', 'ts') !== undefined ? { timestamp: readStr('timestamp', 'ts') } : {}),
      ...(readStr('ext', 'extraData', 'extradata') !== undefined ? { ext: readStr('ext', 'extraData', 'extradata') } : {}),
      ...(readStr('app') !== undefined ? { app: readStr('app') } : {}),
      ...(readStr('dlg', 'delegation') !== undefined ? { dlg: readStr('dlg', 'delegation') } : {}),
      ...(includePayloadHash ? { includePayloadHash: true } : {}),
    };
    return { type: 'hawk', hawk };
  }

  // 7d. Akamai EdgeGrid
  if (authType === 'edgegrid') {
    const rawMap: Record<string, unknown> = {};
    if (Array.isArray(rawAuth.edgegrid)) {
      for (const item of rawAuth.edgegrid as PostmanAuthAttribute[]) {
        if (!item || !item.key) continue;
        rawMap[String(item.key).toLowerCase()] = item.value;
      }
    } else if (rawAuth.edgegrid && typeof rawAuth.edgegrid === 'object') {
      for (const [k, v] of Object.entries(rawAuth.edgegrid as Record<string, unknown>)) {
        rawMap[String(k).toLowerCase()] = v;
      }
    }
    const readStr = (...keys: string[]): string | undefined => {
      for (const k of keys) {
        const val = rawMap[k];
        if (typeof val === 'string') return val;
        if (typeof val === 'number' || typeof val === 'boolean') return String(val);
      }
      return undefined;
    };
    const rawMaxBody = readStr('maxbody', 'max_body');
    const parsedMaxBody = rawMaxBody && /^\d+$/.test(rawMaxBody.trim()) ? Number(rawMaxBody.trim()) : undefined;

    const edgegrid: EdgeGridConfig = {
      ...(readStr('accesstoken', 'access_token') !== undefined ? { accessToken: readStr('accesstoken', 'access_token') } : {}),
      ...(readStr('clienttoken', 'client_token') !== undefined ? { clientToken: readStr('clienttoken', 'client_token') } : {}),
      ...(readStr('clientsecret', 'client_secret') !== undefined ? { clientSecret: readStr('clientsecret', 'client_secret') } : {}),
      ...(readStr('nonce') !== undefined ? { nonce: readStr('nonce') } : {}),
      ...(readStr('timestamp') !== undefined ? { timestamp: readStr('timestamp') } : {}),
      ...(readStr('baseurl', 'base_url') !== undefined ? { baseURL: readStr('baseurl', 'base_url') } : {}),
      ...(readStr('headerstosign', 'headers_to_sign') !== undefined ? { headersToSign: readStr('headerstosign', 'headers_to_sign') } : {}),
      ...(parsedMaxBody !== undefined && parsedMaxBody > 0 ? { maxBody: parsedMaxBody } : {}),
    };
    return { type: 'edgegrid', edgegrid };
  }

  // 7e. Atlassian ASAP
  if (authType === 'asap') {
    const rawMap: Record<string, unknown> = {};
    if (Array.isArray(rawAuth.asap)) {
      for (const item of rawAuth.asap as PostmanAuthAttribute[]) {
        if (!item || !item.key) continue;
        rawMap[String(item.key).toLowerCase()] = item.value;
      }
    } else if (rawAuth.asap && typeof rawAuth.asap === 'object') {
      for (const [k, v] of Object.entries(rawAuth.asap as Record<string, unknown>)) {
        rawMap[String(k).toLowerCase()] = v;
      }
    }
    const readStrOrJson = (...keys: string[]): string | undefined => {
      for (const k of keys) {
        const val = rawMap[k];
        if (typeof val === 'string') return val;
        if (typeof val === 'number' || typeof val === 'boolean') return String(val);
        if (val && typeof val === 'object') {
          try {
            return JSON.stringify(val, null, 2);
          } catch {
            return undefined;
          }
        }
      }
      return undefined;
    };
    const rawAlg = (readStrOrJson('alg', 'algorithm') ?? 'RS256').trim();
    const normAlg = rawAlg.toUpperCase() === 'EDDSA' ? 'EdDSA' : rawAlg.toUpperCase();
    const validAsapAlgs = new Set(['RS256', 'RS384', 'RS512', 'ES256', 'ES384', 'ES512', 'PS256', 'PS384', 'PS512', 'EdDSA']);
    const algorithm = (validAsapAlgs.has(normAlg) ? normAlg : 'RS256') as AsapAlgorithm;
    const rawExp = readStrOrJson('expiry', 'expiresinseconds', 'expires_in_seconds');
    const parsedExp = rawExp && /^\d+$/.test(rawExp.trim()) ? Number(rawExp.trim()) : undefined;

    const asap: AsapConfig = {
      algorithm,
      ...(readStrOrJson('iss', 'issuer') !== undefined ? { issuer: readStrOrJson('iss', 'issuer') } : {}),
      ...(readStrOrJson('aud', 'audience') !== undefined ? { audience: readStrOrJson('aud', 'audience') } : {}),
      ...(readStrOrJson('sub', 'subject') !== undefined ? { subject: readStrOrJson('sub', 'subject') } : {}),
      ...(readStrOrJson('kid') !== undefined ? { kid: readStrOrJson('kid') } : {}),
      ...(readStrOrJson('privatekey', 'private_key') !== undefined ? { privateKey: readStrOrJson('privatekey', 'private_key') } : {}),
      ...(readStrOrJson('privatekeypassphrase', 'private_key_passphrase') !== undefined
        ? { privateKeyPassphrase: readStrOrJson('privatekeypassphrase', 'private_key_passphrase') }
        : {}),
      ...(readStrOrJson('claims') !== undefined ? { claims: readStrOrJson('claims') } : {}),
      ...(parsedExp !== undefined && parsedExp > 0 ? { expiresInSeconds: parsedExp } : {}),
    };
    return { type: 'asap', asap };
  }

  // 7f. NTLM Authentication
  if (authType === 'ntlm') {
    const rawMap: Record<string, unknown> = {};
    if (Array.isArray(rawAuth.ntlm)) {
      for (const item of rawAuth.ntlm as PostmanAuthAttribute[]) {
        if (!item || !item.key) continue;
        rawMap[String(item.key).toLowerCase()] = item.value;
      }
    } else if (rawAuth.ntlm && typeof rawAuth.ntlm === 'object') {
      for (const [k, v] of Object.entries(rawAuth.ntlm as Record<string, unknown>)) {
        rawMap[String(k).toLowerCase()] = v;
      }
    }
    const readStr = (...keys: string[]): string | undefined => {
      for (const k of keys) {
        const val = rawMap[k];
        if (typeof val === 'string') return val;
        if (typeof val === 'number' || typeof val === 'boolean') return String(val);
      }
      return undefined;
    };
    const ntlm: NtlmConfig = {
      ...(readStr('username', 'user') !== undefined ? { username: readStr('username', 'user') } : {}),
      ...(readStr('password', 'pass') !== undefined ? { password: readStr('password', 'pass') } : {}),
      ...(readStr('domain') !== undefined ? { domain: readStr('domain') } : {}),
      ...(readStr('workstation') !== undefined ? { workstation: readStr('workstation') } : {}),
    };
    return { type: 'ntlm', ntlm };
  }

  // 8. Explicitly No Auth
  if (authType === 'noauth' || authType === 'none') {
    return { type: 'none' };
  }

  return null;
}

/**
 * Extracts authorization from Authorization header if present.
 */
export function extractAuthFromHeaders(headers: KeyValuePair[]): AuthConfig | null {
  const authHeader = headers.find((h) => String(h?.key ?? '').trim().toLowerCase() === 'authorization');
  if (!authHeader || !authHeader.value) return null;

  const val = String(authHeader.value).trim();
  if (/^bearer\s+/i.test(val)) {
    return {
      type: 'bearer',
      bearerToken: val.replace(/^bearer\s+/i, '').trim(),
    };
  }

  if (/^basic\s+/i.test(val)) {
    const b64 = val.replace(/^basic\s+/i, '').trim();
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
      if (colonIdx >= 0) {
        return {
          type: 'basic',
          basicUsername: decoded.substring(0, colonIdx),
          basicPassword: decoded.substring(colonIdx + 1),
        };
      }
    } catch {
      // Ignore if non-standard or templated
    }
  }

  return null;
}

const KNOWN_POSTMAN_RESPONSE_KEYS = new Set([
  'id',
  'revision',
  'name',
  'originalRequest',
  'status',
  'code',
  'header',
  'cookie',
  'body',
  '_postman_previewlanguage',
]);

function recordSkippedExample(
  summary: PostmanExampleImportSummary | undefined,
  reason: string,
  count = 1,
): void {
  if (!summary || count <= 0) return;
  summary.skipped += count;
  if (reason && !summary.skippedReasons.includes(reason) && summary.skippedReasons.length < 10) {
    summary.skippedReasons.push(reason);
  }
}

function parsePostmanResponseHeaders(rawHeader: unknown): SavedExampleHeader[] {
  if (Array.isArray(rawHeader)) {
    const out: SavedExampleHeader[] = [];
    for (const h of rawHeader) {
      if (!h || typeof h !== 'object' || Array.isArray(h)) continue;
      const obj = h as Record<string, unknown>;
      out.push({
        key: String(obj.key ?? ''),
        value: String(obj.value ?? ''),
        ...(obj.disabled === true ? { disabled: true } : {}),
        ...(typeof obj.description === 'string' && obj.description ? { description: obj.description } : {}),
      });
    }
    return out;
  }
  if (typeof rawHeader === 'string' && rawHeader.trim()) {
    const out: SavedExampleHeader[] = [];
    for (const line of rawHeader.split(/\r?\n/)) {
      const idx = line.indexOf(':');
      if (idx > 0) {
        out.push({
          key: line.slice(0, idx).trim(),
          value: line.slice(idx + 1).trim(),
        });
      }
    }
    return out;
  }
  return [];
}

function parsePostmanItemExamples(
  rawResponses: unknown,
  summary?: PostmanExampleImportSummary,
): SavedExample[] {
  if (rawResponses === undefined || rawResponses === null) {
    return [];
  }
  if (!Array.isArray(rawResponses)) {
    recordSkippedExample(summary, 'Invalid example list format (expected an array).');
    return [];
  }

  const examples: SavedExample[] = [];
  let totalBytes = 0;

  for (const rawEntry of rawResponses) {
    if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) {
      recordSkippedExample(summary, 'Malformed saved example entry.');
      continue;
    }
    const rawObj = rawEntry as Record<string, unknown>;
    const code = typeof rawObj.code === 'number' ? rawObj.code : Number(rawObj.code);
    const headers = parsePostmanResponseHeaders(rawObj.header);
    const body = rawObj.body;

    const eligibility = evaluateExamplePayloadEligibility({
      code,
      body,
      headers,
    });
    if (!eligibility.eligible) {
      recordSkippedExample(summary, eligibility.reason);
      continue;
    }

    if (examples.length >= MAX_SAVED_EXAMPLES_PER_ITEM) {
      recordSkippedExample(summary, `Exceeded maximum of ${MAX_SAVED_EXAMPLES_PER_ITEM} saved examples per request.`);
      continue;
    }

    const status =
      typeof rawObj.status === 'string' && rawObj.status.trim()
        ? rawObj.status
        : resolveHttpReasonPhrase(code);

    const rawName = typeof rawObj.name === 'string' ? rawObj.name : '';
    const candidateName = rawName.trim() ? rawName : `${code} ${status}`.trim();
    const nameCheck = validateSavedExampleName(candidateName);
    if (!nameCheck.valid) {
      recordSkippedExample(summary, nameCheck.error);
      continue;
    }

    const cookie = Array.isArray(rawObj.cookie)
      ? rawObj.cookie
          .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object' && !Array.isArray(c)))
          .map((c) => sanitizeJsonValue({ ...c }))
      : [];

    const extraFields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rawObj)) {
      if (KNOWN_POSTMAN_RESPONSE_KEYS.has(k) || k === '__proto__' || k === 'constructor' || k === 'prototype') {
        continue;
      }
      if (v !== undefined) {
        extraFields[k] = sanitizeJsonValue(v);
      }
    }

    let originalRequest: Record<string, unknown> | undefined;
    if (rawObj.originalRequest && typeof rawObj.originalRequest === 'object' && !Array.isArray(rawObj.originalRequest)) {
      originalRequest = sanitizeJsonValue(rawObj.originalRequest as Record<string, unknown>);
    }

    const savedExample: SavedExample = {
      ...extraFields,
      id: generateId(),
      revision: 1,
      name: nameCheck.name,
      ...(originalRequest ? { originalRequest } : {}),
      status,
      code,
      header: headers,
      cookie,
      body: body as string,
      ...('_postman_previewlanguage' in rawObj
        ? {
            _postman_previewlanguage:
              rawObj._postman_previewlanguage === null
                ? null
                : typeof rawObj._postman_previewlanguage === 'string'
                ? rawObj._postman_previewlanguage
                : undefined,
          }
        : {}),
    };

    const serializedBytes = getExampleUtf8ByteLength(JSON.stringify(savedExample));
    if (serializedBytes > MAX_SAVED_EXAMPLE_BYTES) {
      recordSkippedExample(summary, `Example exceeded the ${MAX_SAVED_EXAMPLE_BYTES / 1024} KiB size limit.`);
      continue;
    }
    if (totalBytes + serializedBytes > MAX_SAVED_EXAMPLES_TOTAL_BYTES_PER_ITEM) {
      recordSkippedExample(summary, 'Exceeded total saved examples size limit for a single request.');
      continue;
    }

    totalBytes += serializedBytes;
    examples.push(savedExample);
    if (summary) summary.imported += 1;
  }

  return examples;
}

export function convertPostmanItem(
  item: PostmanRawItem,
  _inheritedAuth?: AuthConfig,
  depth: number = 0,
  exampleImportSummary?: PostmanExampleImportSummary,
  seenIds: Set<string> = new Set(),
  authImportSummary?: PostmanAuthImportSummary,
): CollectionItem {
  const allocateItemId = (candidate?: string): string => {
    const trimmed = typeof candidate === 'string' ? candidate.trim() : '';
    if (trimmed && !seenIds.has(trimmed)) {
      seenIds.add(trimmed);
      return trimmed;
    }
    let nextId = generateId();
    while (seenIds.has(nextId)) {
      nextId = generateId();
    }
    seenIds.add(nextId);
    return nextId;
  };
  const resolvedId = allocateItemId(item.id);

  if (depth >= 32) {
    return {
      id: resolvedId,
      name: item.name || 'Unnamed Folder (depth exceeded)',
      type: 'folder',
      items: [],
    };
  }

  const isFolder = Array.isArray(item.item);

  if (isFolder) {
    if (Array.isArray(item.response) && item.response.length > 0) {
      recordSkippedExample(exampleImportSummary, 'Folders cannot contain saved examples.', item.response.length);
    } else if (item.response !== undefined && item.response !== null && !Array.isArray(item.response)) {
      recordSkippedExample(exampleImportSummary, 'Folders cannot contain saved examples.');
    }
    const parsedFolderAuth = parsePostmanAuthDetailed(item.auth);
    let folderAuth: AuthConfig = { type: 'inherit' };
    if (parsedFolderAuth.status === 'supported' && parsedFolderAuth.auth) {
      folderAuth = parsedFolderAuth.auth;
    } else if (parsedFolderAuth.status === 'unsupported') {
      recordUnsupportedAuth(authImportSummary, parsedFolderAuth.rawType || 'unknown');
      folderAuth = { type: 'none' };
    }
    const folderDesc = normalizePostmanDescription(item.description);
    return {
      id: resolvedId,
      name: item.name || 'Unnamed Folder',
      ...(folderDesc !== undefined && folderDesc !== '' ? { description: folderDesc } : {}),
      type: 'folder',
      auth: folderAuth,
      items: (item.item || []).map((child) =>
        convertPostmanItem(child, undefined, depth + 1, exampleImportSummary, seenIds, authImportSummary),
      ),
    };
  }

  // It's a request
  const rawReq: PostmanRequestObject =
    typeof item.request === 'string'
      ? { method: 'GET', url: item.request }
      : (typeof item.request === 'object' && item.request !== null ? item.request : {});
  const method = (rawReq.method || 'GET').toUpperCase() as HttpMethod;
  const validMethods: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
  const safeMethod: HttpMethod = validMethods.includes(method) ? method : 'GET';

  const rawUrl = extractRawUrl(rawReq.url);
  const params = parseQueryParams(rawReq.url);
  const pathVariables = parsePathVariables(rawReq.url, rawUrl);
  const headers = parseHeaders(rawReq.header);

  let bodyType: BodyType = 'none';
  let rawType: RawType = 'text';
  let bodyContent = '';
  let graphqlQuery = '';
  let graphqlVariables = '';
  let bodyBinaryFile: BinaryFileData | undefined = undefined;
  let bodyFormData: FormDataItem[] = [];
  let bodyUrlEncoded: KeyValuePair[] = [];

  if (rawReq.body) {
    if (rawReq.body.mode === 'graphql') {
      bodyType = 'graphql';
      graphqlQuery = rawReq.body.graphql?.query || '';
      graphqlVariables = rawReq.body.graphql?.variables || '';
      bodyContent = graphqlQuery;
    } else if (rawReq.body.mode === 'raw') {
      const rawLang = rawReq.body.options?.raw?.language?.toLowerCase();
      const rawStr = rawReq.body.raw || '';
      const trimmed = rawStr.trim();

      if (rawLang === 'xml' || (trimmed.startsWith('<') && trimmed.endsWith('>'))) {
        bodyType = 'xml';
        rawType = 'xml';
      } else if (rawLang === 'json' || trimmed.startsWith('{') || trimmed.startsWith('[')) {
        bodyType = 'json';
        rawType = 'json';
      } else if (rawLang === 'html') {
        bodyType = 'raw';
        rawType = 'html';
      } else {
        bodyType = 'raw';
        rawType = 'text';
      }
      bodyContent = rawStr;
    } else if (rawReq.body.mode === 'urlencoded') {
      bodyType = 'x-www-form-urlencoded';
      const urlencodedList = Array.isArray(rawReq.body.urlencoded) ? rawReq.body.urlencoded : [];
      if (urlencodedList.length > 0) {
        bodyUrlEncoded = urlencodedList.map((item) => {
          const desc = normalizePostmanDescription(item?.description);
          return {
            id: generateId(),
            key: String(item?.key ?? ''),
            value: String(item?.value ?? ''),
            enabled: item?.disabled !== true,
            ...(desc !== undefined ? { description: desc } : {}),
          };
        });
        const urlParams = new URLSearchParams();
        for (const item of bodyUrlEncoded) {
          if (item.enabled && String(item.key ?? '').trim()) {
            urlParams.append(String(item.key).trim(), String(item.value ?? ''));
          }
        }
        bodyContent = urlParams.toString();
      } else if (rawReq.body.raw) {
        bodyContent = rawReq.body.raw;
        try {
          const params = new URLSearchParams(rawReq.body.raw);
          params.forEach((value, key) => {
            bodyUrlEncoded.push({
              id: generateId(),
              key,
              value,
              enabled: true,
            });
          });
        } catch {
          // ignore
        }
      }
      if (bodyUrlEncoded.length === 0) {
        bodyUrlEncoded = [{ id: generateId(), key: '', value: '', enabled: true }];
      }
    } else if (rawReq.body.mode === 'formdata') {
      bodyType = 'form-data';
      const formdataList = Array.isArray(rawReq.body.formdata) ? rawReq.body.formdata : [];
      if (formdataList.length > 0) {
        bodyFormData = formdataList.map((item) => {
          const isFile = item?.type === 'file';
          const rawSrc = Array.isArray(item?.src) ? (item.src[0] ?? '') : (item?.src ?? '');
          const nonEmptyValue = item?.value !== undefined && String(item.value).trim() !== '' ? String(item.value) : '';
          const resolvedValue = isFile ? String(rawSrc || nonEmptyValue) : String(item?.value ?? item?.src ?? '');
          const rawContentType = typeof item?.contentType === 'string' ? item.contentType.trim() : '';
          return {
            id: generateId(),
            key: String(item?.key ?? ''),
            type: isFile ? 'file' : 'text',
            value: resolvedValue,
            ...(rawContentType ? { contentType: rawContentType } : {}),
            ...(isFile && resolvedValue ? { fileName: resolvedValue } : {}),
            enabled: item?.disabled !== true,
          };
        });
      }
      if (bodyFormData.length === 0) {
        bodyFormData = [{ id: generateId(), key: '', type: 'text', value: '', enabled: true }];
      }
    } else if (rawReq.body.mode === 'file') {
      bodyType = 'binary';
      const fileSrc =
        typeof rawReq.body.file === 'object' && rawReq.body.file?.src
          ? rawReq.body.file.src
          : typeof rawReq.body.file === 'string'
          ? rawReq.body.file
          : '';
      const fileName = fileSrc
        ? fileSrc.split('/').pop()?.split('\\').pop() || fileSrc
        : 'upload.bin';
      bodyBinaryFile = {
        name: fileName,
        size: 0,
        type: 'application/octet-stream',
      };
    }
  }

  // Check headers for Content-Type fallback if raw mode without language options
  if (bodyType === 'raw' && rawType === 'text') {
    const ctHeader = headers.find((h) => h.key.trim().toLowerCase() === 'content-type');
    if (ctHeader && ctHeader.value) {
      const ctVal = ctHeader.value.toLowerCase();
      if (ctVal.includes('application/xml') || ctVal.includes('text/xml')) {
        bodyType = 'xml';
        rawType = 'xml';
      } else if (ctVal.includes('application/json')) {
        bodyType = 'json';
        rawType = 'json';
      } else if (ctVal.includes('text/html')) {
        bodyType = 'raw';
        rawType = 'html';
      } else if (ctVal.includes('application/x-www-form-urlencoded')) {
        bodyType = 'x-www-form-urlencoded';
        if (bodyContent && bodyUrlEncoded.length === 0) {
          try {
            const params = new URLSearchParams(bodyContent);
            params.forEach((value, key) => {
              bodyUrlEncoded.push({
                id: generateId(),
                key,
                value,
                enabled: true,
              });
            });
          } catch {
            // ignore
          }
        }
        if (bodyUrlEncoded.length === 0) {
          bodyUrlEncoded = [{ id: generateId(), key: '', value: '', enabled: true }];
        }
      }
    }
  }

  let preRequestScript = '';
  let postResponseScript = '';
  const events = Array.isArray(item.event) ? item.event : [];
  for (const ev of events) {
    const exec = Array.isArray(ev.script?.exec)
      ? ev.script.exec.join('\n')
      : typeof ev.script?.exec === 'string'
      ? ev.script.exec
      : '';
    if (ev.listen === 'prerequest') {
      preRequestScript = exec;
    } else if (ev.listen === 'test') {
      postResponseScript = exec;
    }
  }

  // Resolve authorization preserving Postman inheritance semantics:
  // 1. Explicit request-level auth (rawReq.auth or item.auth):
  //    - supported (bearer/oauth2/basic/apikey/noauth) -> use parsed config
  //    - unsupported (awsv4/digest/ntlm/etc.) -> fallback to { type: 'none' } + record warning
  // 2. Request Authorization header (when no explicit auth object is set)
  // 3. Inherit from parent folder/collection -> { type: 'inherit' }
  let auth: AuthConfig = { type: 'inherit' };
  let finalHeaders = headers;

  const rawExplicitAuth = rawReq.auth !== undefined ? rawReq.auth : item.auth;
  const parsedExplicit = parsePostmanAuthDetailed(rawExplicitAuth);

  if (parsedExplicit.status === 'supported' && parsedExplicit.auth) {
    auth = parsedExplicit.auth;
  } else if (parsedExplicit.status === 'unsupported') {
    recordUnsupportedAuth(authImportSummary, parsedExplicit.rawType || 'unknown');
    auth = { type: 'none' };
  } else {
    // Check if request headers has an explicit Authorization header
    const fromHeader = extractAuthFromHeaders(headers);
    if (fromHeader) {
      auth = fromHeader;
      // Strip redundant Authorization header to keep request headers clean
      finalHeaders = headers.filter((h) => h.key.trim().toLowerCase() !== 'authorization');
    } else {
      auth = { type: 'inherit' };
    }
  }

  const requestDescription =
    normalizePostmanDescription(rawReq.description) ??
    normalizePostmanDescription(item.description) ??
    '';

  const importedFollowRedirects =
    item.protocolProfileBehavior && item.protocolProfileBehavior.followRedirects === false
      ? false
      : undefined;

  const apiRequest: ApiRequest = {
    id: resolvedId,
    name: item.name || 'Untitled Request',
    description: requestDescription,
    method: safeMethod,
    url: rawUrl,
    params,
    pathVariables,
    headers: finalHeaders,
    auth,
    bodyType,
    rawType,
    bodyContent,
    graphqlQuery,
    graphqlVariables,
    bodyFormData,
    bodyBinaryFile,
    bodyUrlEncoded: bodyUrlEncoded.length > 0 ? bodyUrlEncoded : [{ id: generateId(), key: '', value: '', enabled: true }],
    preRequestScript,
    postResponseScript,
    ...(importedFollowRedirects === false ? { settings: { followRedirects: false } } : {}),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  const examples = parsePostmanItemExamples(item.response, exampleImportSummary);

  return {
    id: resolvedId,
    name: item.name || 'Untitled Request',
    ...(requestDescription ? { description: requestDescription } : {}),
    type: 'request',
    request: apiRequest,
    examples,
    examplesLoaded: true,
    exampleCount: examples.length,
  };
}

/**
 * Imports a Postman v2.0 or v2.1 collection JSON string into a Collection object
 * along with a summary of imported and skipped saved examples.
 */
export function importPostmanCollectionWithSummary(jsonString: string): {
  collection: Collection;
  exampleImportSummary: PostmanExampleImportSummary;
  authImportSummary: PostmanAuthImportSummary;
} {
  const parsed = JSON.parse(jsonString) as PostmanCollectionSchema;

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid JSON format: root is not an object.');
  }

  const name = parsed.info?.name || 'Imported Postman Collection';
  const description = normalizePostmanDescription(parsed.info?.description) || '';
  const rawItems = Array.isArray(parsed.item) ? parsed.item : [];

  const authImportSummary: PostmanAuthImportSummary = {
    unsupportedCount: 0,
    unsupportedTypes: [],
  };

  // Parse collection-level authorization (preserved on Collection, never flattened)
  const parsedColAuth = parsePostmanAuthDetailed(parsed.auth);
  let collectionAuth: AuthConfig = { type: 'none' };
  if (parsedColAuth.status === 'supported' && parsedColAuth.auth) {
    collectionAuth = parsedColAuth.auth.type === 'inherit' ? { type: 'none' } : parsedColAuth.auth;
  } else if (parsedColAuth.status === 'unsupported') {
    recordUnsupportedAuth(authImportSummary, parsedColAuth.rawType || 'unknown');
    collectionAuth = { type: 'none' };
  }

  const exampleImportSummary: PostmanExampleImportSummary = {
    imported: 0,
    skipped: 0,
    skippedReasons: [],
  };

  const seenIds = new Set<string>();
  const items: CollectionItem[] = rawItems.map((item) =>
    convertPostmanItem(item, undefined, 0, exampleImportSummary, seenIds, authImportSummary),
  );

  const variables = (Array.isArray(parsed.variable) ? parsed.variable : [])
    .filter((v): v is PostmanVariableItem => Boolean(v && typeof v === 'object'))
    .map((v) => {
      const val = v.value !== undefined && v.value !== null ? String(v.value) : '';
      return {
        id: v.id ? String(v.id) : generateId(),
        key: String(v.key ?? ''),
        value: val,
        initialValue: val,
        currentValue: val,
        enabled: v.disabled !== true,
      };
    });

  return {
    collection: {
      id: generateId(),
      name,
      description,
      auth: collectionAuth,
      items,
      ...(variables.length > 0 ? { variables } : {}),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
    exampleImportSummary,
    authImportSummary,
  };
}

/**
 * Converts an internal AuthConfig to a Postman Collection v2.1 auth object.
 * - Root collections: omit auth for 'none'/'inherit'.
 * - Folders & requests: omit auth (undefined) for 'inherit', emit { type: 'noauth' } for 'none'.
 */
function authConfigToPostmanAuth(
  auth: AuthConfig | undefined,
  isRootCollection: boolean,
): PostmanAuth | undefined {
  if (!auth) return undefined;
  if (auth.type === 'inherit') {
    return undefined;
  }
  if (auth.type === 'none') {
    return isRootCollection ? undefined : { type: 'noauth' };
  }
  if (auth.type === 'bearer') {
    return {
      type: 'bearer',
      bearer: [
        {
          key: 'token',
          value: auth.bearerToken || '',
          type: 'string',
        },
      ],
    };
  }
  if (auth.type === 'basic') {
    return {
      type: 'basic',
      basic: [
        {
          key: 'username',
          value: auth.basicUsername || '',
          type: 'string',
        },
        {
          key: 'password',
          value: auth.basicPassword || '',
          type: 'string',
        },
      ],
    };
  }
  if (auth.type === 'apikey') {
    return {
      type: 'apikey',
      apikey: [
        {
          key: 'key',
          value: auth.apiKeyKey || '',
          type: 'string',
        },
        {
          key: 'value',
          value: auth.apiKeyValue || '',
          type: 'string',
        },
        {
          key: 'in',
          value: auth.apiKeyIn || 'header',
          type: 'string',
        },
      ],
    };
  }
  if (auth.type === 'oauth2') {
    const o = auth.oauth2 || {};
    const attrs: PostmanAuthAttribute[] = [];
    const pushStr = (key: string, val: string | undefined) => {
      if (val !== undefined && val !== '') {
        attrs.push({ key, value: val, type: 'string' });
      }
    };

    pushStr('tokenName', o.tokenName);
    pushStr('grant_type', o.grantType || 'authorization_code_with_pkce');
    pushStr('authUrl', o.authUrl);
    pushStr('accessTokenUrl', o.accessTokenUrl);
    pushStr('deviceAuthUrl', o.deviceAuthUrl);
    pushStr('redirect_uri', o.callbackUrl);
    pushStr('clientId', o.clientId);
    pushStr('clientSecret', o.clientSecret);
    pushStr('scope', o.scope);
    pushStr('state', o.state);
    pushStr('username', o.username);
    pushStr('password', o.password);
    pushStr('refreshToken', o.refreshToken);
    pushStr('code_verifier', o.codeVerifier);
    if (o.grantType === 'jwt_bearer') {
      pushStr('jwtAssertionMode', o.jwtAssertionMode);
      pushStr('jwtAssertion', o.jwtAssertion);
      pushStr('jwtAssertionAlgorithm', o.jwtAssertionAlgorithm);
      pushStr('jwtAssertionSecret', o.jwtAssertionSecret);
      if (o.jwtAssertionSecretBase64) {
        attrs.push({ key: 'jwtAssertionSecretBase64', value: true, type: 'boolean' });
      }
      pushStr('jwtAssertionPrivateKey', o.jwtAssertionPrivateKey);
      pushStr('jwtAssertionPrivateKeyPassphrase', o.jwtAssertionPrivateKeyPassphrase);
      pushStr('jwtAssertionPayload', o.jwtAssertionPayload);
      pushStr('jwtAssertionHeaders', o.jwtAssertionHeaders);
      if (o.jwtAssertionExpiresInSeconds) {
        attrs.push({ key: 'jwtAssertionExpiresInSeconds', value: o.jwtAssertionExpiresInSeconds, type: 'number' });
      }
    }
    if (o.pkceMethod && o.grantType !== 'implicit') {
      attrs.push({ key: 'challengeAlgorithm', value: o.pkceMethod, type: 'string' });
    }
    if (o.grantType !== 'implicit') {
      attrs.push({ key: 'client_authentication', value: o.clientAuthentication || 'body', type: 'string' });
    }
    attrs.push({
      key: 'headerPrefix',
      value: o.headerPrefix !== undefined ? o.headerPrefix : 'Bearer',
      type: 'string',
    });
    attrs.push({
      key: 'addTokenTo',
      value: o.addTokenTo === 'query' ? 'queryParams' : 'header',
      type: 'string',
    });
    pushStr('queryParamKey', o.queryParamKey);
    if (o.tokenSource === 'id_token') {
      attrs.push({ key: 'tokenSource', value: 'id_token', type: 'string' });
    }
    if (o.autoRefresh === false) {
      attrs.push({ key: 'autoRefresh', value: false, type: 'boolean' });
    }
    // Emit only explicit static/template accessToken; NEVER emit local runtime generated tokens or selectedTokenId
    pushStr('accessToken', o.accessToken);

    if (Array.isArray(o.extraParams) && o.extraParams.length > 0) {
      const mapBucket = (target: OAuth2ExtraParamTarget) =>
        o.extraParams!
          .filter((p) => p && p.sendIn === target)
          .map((p) => ({
            key: p.key,
            value: p.value,
            enabled: p.enabled !== false,
            type: 'string',
          }));
      const authReqParams = mapBucket('auth');
      const tokenReqParams = mapBucket('token');
      const refreshReqParams = mapBucket('refresh');
      if (authReqParams.length > 0) {
        attrs.push({ key: 'authRequestParams', value: authReqParams, type: 'any' });
      }
      if (tokenReqParams.length > 0) {
        attrs.push({ key: 'tokenRequestParams', value: tokenReqParams, type: 'any' });
      }
      if (refreshReqParams.length > 0) {
        attrs.push({ key: 'refreshRequestParams', value: refreshReqParams, type: 'any' });
      }
    }

    return {
      type: 'oauth2',
      oauth2: attrs,
    };
  }
  if (auth.type === 'awsv4') {
    const a = auth.awsv4 || {};
    const attrs: PostmanAuthAttribute[] = [];
    const pushStr = (key: string, val: string | undefined) => {
      if (val !== undefined && val !== '') {
        attrs.push({ key, value: val, type: 'string' });
      }
    };
    pushStr('accessKey', a.accessKey);
    pushStr('secretKey', a.secretKey);
    pushStr('region', a.region);
    pushStr('service', a.service);
    pushStr('sessionToken', a.sessionToken);
    if (a.addAuthDataToQuery) {
      attrs.push({ key: 'addAuthDataToQuery', value: true, type: 'boolean' });
    }
    if (typeof a.expires === 'number' && Number.isFinite(a.expires) && a.expires !== 300) {
      attrs.push({ key: 'expires', value: Math.max(1, Math.min(604800, Math.trunc(a.expires))), type: 'number' });
    }
    return {
      type: 'awsv4',
      awsv4: attrs,
    };
  }
  if (auth.type === 'jwt') {
    const j = auth.jwt || {};
    const attrs: PostmanAuthAttribute[] = [];
    const pushStr = (key: string, val: string | undefined, includeEmpty = false) => {
      if (val !== undefined && (includeEmpty || val !== '')) {
        attrs.push({ key, value: val, type: 'string' });
      }
    };
    pushStr('algorithm', j.algorithm || 'HS256');
    pushStr('secret', j.secret);
    if (j.isSecretBase64Encoded) {
      attrs.push({ key: 'isSecretBase64Encoded', value: true, type: 'boolean' });
    }
    pushStr('privateKey', j.privateKey);
    pushStr('privateKeyPassphrase', j.privateKeyPassphrase);
    pushStr('payload', j.payload);
    pushStr('headers', j.headers);
    attrs.push({
      key: 'addTokenTo',
      value: j.addTokenTo === 'query' ? 'queryParam' : 'header',
      type: 'string',
    });
    if (j.headerName && j.headerName.trim() && j.headerName.trim() !== 'Authorization') {
      pushStr('headerName', j.headerName);
    }
    if (j.headerPrefix !== undefined) {
      pushStr('headerPrefix', j.headerPrefix, true);
    }
    if (j.queryParamKey !== undefined && j.queryParamKey !== '') {
      pushStr('queryParamKey', j.queryParamKey);
    }
    if (j.autoIat) {
      attrs.push({ key: 'autoIat', value: true, type: 'boolean' });
    }
    if (j.autoJti) {
      attrs.push({ key: 'autoJti', value: true, type: 'boolean' });
    }
    if (typeof j.expiresInSeconds === 'number' && Number.isFinite(j.expiresInSeconds) && j.expiresInSeconds > 0) {
      attrs.push({ key: 'expiresInSeconds', value: Math.trunc(j.expiresInSeconds), type: 'number' });
    }
    return {
      type: 'jwt',
      jwt: attrs,
    };
  }
  if (auth.type === 'digest') {
    const d = auth.digest || {};
    const attrs: PostmanAuthAttribute[] = [];
    const pushStr = (key: string, val: string | undefined) => {
      if (val !== undefined && val !== '') {
        attrs.push({ key, value: val, type: 'string' });
      }
    };
    pushStr('username', d.username);
    pushStr('password', d.password);
    pushStr('realm', d.realm);
    pushStr('nonce', d.nonce);
    pushStr('algorithm', d.algorithm);
    pushStr('qop', d.qop);
    pushStr('nonceCount', d.nonceCount);
    pushStr('clientNonce', d.clientNonce);
    pushStr('opaque', d.opaque);
    if (d.disableRetryRequest) {
      attrs.push({ key: 'disableRetryRequest', value: true, type: 'boolean' });
    }
    return {
      type: 'digest',
      digest: attrs,
    };
  }
  if (auth.type === 'oauth1') {
    const o = auth.oauth1 || {};
    const attrs: PostmanAuthAttribute[] = [];
    const pushStr = (key: string, val: string | undefined) => {
      if (val !== undefined && val !== '') {
        attrs.push({ key, value: val, type: 'string' });
      }
    };
    pushStr('signatureMethod', o.signatureMethod || 'HMAC-SHA1');
    pushStr('consumerKey', o.consumerKey);
    pushStr('consumerSecret', o.consumerSecret);
    pushStr('token', o.token);
    pushStr('tokenSecret', o.tokenSecret);
    pushStr('privateKey', o.privateKey);
    pushStr('callback', o.callback);
    pushStr('verifier', o.verifier);
    pushStr('timestamp', o.timestamp);
    pushStr('nonce', o.nonce);
    pushStr('version', o.version || '1.0');
    pushStr('realm', o.realm);
    attrs.push({ key: 'addParamsToHeader', value: o.addParamsToHeader !== false, type: 'boolean' });
    if (o.addEmptyParamsToSign) {
      attrs.push({ key: 'addEmptyParamsToSign', value: true, type: 'boolean' });
    }
    if (o.includeBodyHash) {
      attrs.push({ key: 'includeBodyHash', value: true, type: 'boolean' });
    }
    attrs.push({ key: 'encodeOAuthSign', value: o.encodeSignature !== false, type: 'boolean' });
    return {
      type: 'oauth1',
      oauth1: attrs,
    };
  }
  if (auth.type === 'hawk') {
    const h = auth.hawk || {};
    const attrs: PostmanAuthAttribute[] = [];
    const pushStr = (key: string, val: string | undefined) => {
      if (val !== undefined && val !== '') attrs.push({ key, value: val, type: 'string' });
    };
    pushStr('authId', h.authId);
    pushStr('authKey', h.authKey);
    pushStr('algorithm', h.algorithm || 'sha256');
    pushStr('user', h.user);
    pushStr('nonce', h.nonce);
    pushStr('timestamp', h.timestamp);
    pushStr('extraData', h.ext);
    pushStr('app', h.app);
    pushStr('delegation', h.dlg);
    if (h.includePayloadHash) {
      attrs.push({ key: 'includePayloadHash', value: true, type: 'boolean' });
    }
    return { type: 'hawk', hawk: attrs };
  }
  if (auth.type === 'edgegrid') {
    const e = auth.edgegrid || {};
    const attrs: PostmanAuthAttribute[] = [];
    const pushStr = (key: string, val: string | undefined) => {
      if (val !== undefined && val !== '') attrs.push({ key, value: val, type: 'string' });
    };
    pushStr('accessToken', e.accessToken);
    pushStr('clientToken', e.clientToken);
    pushStr('clientSecret', e.clientSecret);
    pushStr('nonce', e.nonce);
    pushStr('timestamp', e.timestamp);
    pushStr('baseURL', e.baseURL);
    pushStr('headersToSign', e.headersToSign);
    if (typeof e.maxBody === 'number' && Number.isFinite(e.maxBody) && e.maxBody > 0) {
      attrs.push({ key: 'maxBody', value: Math.trunc(e.maxBody), type: 'number' });
    }
    return { type: 'edgegrid', edgegrid: attrs };
  }
  if (auth.type === 'asap') {
    const a = auth.asap || {};
    const attrs: PostmanAuthAttribute[] = [];
    const pushStr = (key: string, val: string | undefined) => {
      if (val !== undefined && val !== '') attrs.push({ key, value: val, type: 'string' });
    };
    pushStr('alg', a.algorithm || 'RS256');
    pushStr('iss', a.issuer);
    pushStr('aud', a.audience);
    pushStr('sub', a.subject);
    pushStr('kid', a.kid);
    pushStr('privateKey', a.privateKey);
    pushStr('privateKeyPassphrase', a.privateKeyPassphrase);
    pushStr('claims', a.claims);
    if (typeof a.expiresInSeconds === 'number' && Number.isFinite(a.expiresInSeconds) && a.expiresInSeconds > 0) {
      attrs.push({ key: 'expiry', value: Math.trunc(a.expiresInSeconds), type: 'number' });
    }
    return { type: 'asap', asap: attrs };
  }
  if (auth.type === 'ntlm') {
    const n = auth.ntlm || {};
    const attrs: PostmanAuthAttribute[] = [];
    const pushStr = (key: string, val: string | undefined) => {
      if (val !== undefined && val !== '') attrs.push({ key, value: val, type: 'string' });
    };
    pushStr('username', n.username);
    pushStr('password', n.password);
    pushStr('domain', n.domain);
    pushStr('workstation', n.workstation);
    return { type: 'ntlm', ntlm: attrs };
  }
  return undefined;
}

/**
 * Imports a Postman v2.0 or v2.1 collection JSON string into a Collection object.
 */
export function importPostmanCollection(jsonString: string): Collection {
  return importPostmanCollectionWithSummary(jsonString).collection;
}

function itemToPostmanJson(item: CollectionItem, redactSecrets: boolean = false): PostmanRawItem {
  if (item.type === 'folder') {
    const folderAuth = authConfigToPostmanAuth(redactSecrets ? redactAuthConfig(item.auth) : item.auth, false);
    return {
      name: item.name,
      ...(item.description ? { description: item.description } : {}),
      ...(folderAuth ? { auth: folderAuth } : {}),
      item: (item.items || []).map((child) => itemToPostmanJson(child, redactSecrets)),
    };
  }

  const req = item.request;
  if (!req) {
    return { name: item.name };
  }

  const extraSensitiveHeaders: string[] = [];
  const extraSensitiveQueryKeys: string[] = [];
  if (req.auth?.type === 'apikey' && req.auth.apiKeyKey?.trim()) {
    if (req.auth.apiKeyIn === 'query') extraSensitiveQueryKeys.push(req.auth.apiKeyKey.trim());
    else extraSensitiveHeaders.push(req.auth.apiKeyKey.trim());
  }

  const headers: PostmanHeader[] = (req.headers || [])
    .filter((h) => h && (String(h.key ?? '').trim() !== '' || String(h.value ?? '').trim() !== ''))
    .map((h) => {
      const k = String(h?.key ?? '');
      const v = String(h?.value ?? '');
      return {
        key: k,
        value: redactSecrets ? redactHeaderValue(k, v, extraSensitiveHeaders) : v,
        ...(h.enabled === false ? { disabled: true } : {}),
        ...(h.description ? { description: h.description } : {}),
      };
    });

  let body: PostmanRequestBody | undefined = undefined;
  if (req.bodyType === 'json' || (req.bodyType === 'raw' && req.rawType === 'json')) {
    body = {
      mode: 'raw',
      raw: req.bodyContent,
      options: {
        raw: {
          language: 'json',
        },
      },
    };
  } else if (req.bodyType === 'xml' || (req.bodyType === 'raw' && req.rawType === 'xml')) {
    body = {
      mode: 'raw',
      raw: req.bodyContent,
      options: {
        raw: {
          language: 'xml',
        },
      },
    };
  } else if (req.bodyType === 'raw' && req.rawType === 'html') {
    body = {
      mode: 'raw',
      raw: req.bodyContent,
      options: {
        raw: {
          language: 'html',
        },
      },
    };
  } else if (req.bodyType === 'raw' && req.rawType === 'text') {
    body = {
      mode: 'raw',
      raw: req.bodyContent,
      options: {
        raw: {
          language: 'text',
        },
      },
    };
  } else if (req.bodyType === 'graphql') {
    body = {
      mode: 'graphql',
      graphql: {
        query: req.graphqlQuery || req.bodyContent || '',
        variables: req.graphqlVariables || '',
      },
    };
  } else if (req.bodyType === 'x-www-form-urlencoded') {
    body = {
      mode: 'urlencoded',
      urlencoded: (req.bodyUrlEncoded || [])
        .filter((item) => item && (String(item.key ?? '').trim() !== '' || String(item.value ?? '').trim() !== ''))
        .map((item) => ({
          key: String(item?.key ?? ''),
          value: String(item?.value ?? ''),
          type: 'text',
          ...(item.enabled === false ? { disabled: true } : {}),
          ...(item.description ? { description: item.description } : {}),
        })),
    };
  } else if (req.bodyType === 'form-data') {
    body = {
      mode: 'formdata',
      formdata: (req.bodyFormData || [])
        .filter((item) =>
          item &&
          (String(item.key ?? '').trim() !== '' ||
            (item.value && String(item.value).trim() !== '') ||
            Boolean(item.file) ||
            (item.fileName && String(item.fileName).trim() !== ''))
        )
        .map((item) => {
          const resolvedFileName = item.file?.name || item.fileName || (item.type === 'file' ? String(item?.value ?? '') : undefined);
          const trimmedContentType = typeof item.contentType === 'string' ? item.contentType.trim() : '';
          return {
            key: String(item?.key ?? ''),
            value: String(item?.value ?? ''),
            type: item.type,
            src: resolvedFileName,
            ...(trimmedContentType ? { contentType: trimmedContentType } : {}),
            ...(item.enabled === false ? { disabled: true } : {}),
          };
        }),
    };
  } else if (req.bodyType === 'raw') {
    body = {
      mode: 'raw',
      raw: req.bodyContent,
    };
  } else if (req.bodyType === 'binary') {
    body = {
      mode: 'file',
      file: {
        src: req.bodyBinaryFile?.name || '',
      },
    };
  }

  const event: PostmanEvent[] = [];
  if (req.preRequestScript && req.preRequestScript.trim()) {
    event.push({
      listen: 'prerequest',
      script: {
        type: 'text/javascript',
        exec: req.preRequestScript.split('\n'),
      },
    });
  }
  if (req.postResponseScript && req.postResponseScript.trim()) {
    event.push({
      listen: 'test',
      script: {
        type: 'text/javascript',
        exec: req.postResponseScript.split('\n'),
      },
    });
  }

  // Export authorization (inherit -> omitted/undefined, none -> { type: 'noauth' })
  const auth = authConfigToPostmanAuth(redactSecrets ? redactAuthConfig(req.auth) : req.auth, false);

  if (item.examplesLoaded === false && (item.exampleCount ?? 0) > 0) {
    throw new Error(`Cannot export collection: saved examples for "${item.name}" are not fully loaded.`);
  }

  const effectiveExportUrl = redactSecrets
    ? redactExportUrlSecrets(req.url || '', extraSensitiveQueryKeys)
    : req.url;
  const effectiveExportParams = redactSecrets
    ? (req.params || []).map((p) => {
        if (!p) return p;
        const normKey = String(p.key ?? '').trim().toLowerCase();
        const isSensitive =
          isSensitiveVariableKey(normKey) ||
          extraSensitiveQueryKeys.some((k) => k.toLowerCase() === normKey) ||
          Boolean(detectInlineSecretPatterns(p.value));
        return isSensitive ? { ...p, value: redactLiteralSecret(p.value) ?? '' } : p;
      })
    : req.params;
  const postmanUrl = buildPostmanUrl(effectiveExportUrl, effectiveExportParams, req.pathVariables);
  const exportedExamples = (item.examples || []).map((ex) => {
    const cleaned = stripInternalExampleFieldsForPostman(ex);
    if (!redactSecrets) return cleaned;
    if (Array.isArray(cleaned.header)) {
      cleaned.header = (cleaned.header as PostmanHeader[]).map((h) => ({
        ...h,
        value: redactHeaderValue(String(h?.key ?? ''), String(h?.value ?? ''), extraSensitiveHeaders),
      }));
    }
    if (cleaned.originalRequest && typeof cleaned.originalRequest === 'object') {
      const orig = { ...(cleaned.originalRequest as Record<string, unknown>) };
      if (Array.isArray(orig.header)) {
        orig.header = (orig.header as PostmanHeader[]).map((h) => ({
          ...h,
          value: redactHeaderValue(String(h?.key ?? ''), String(h?.value ?? ''), extraSensitiveHeaders),
        }));
      }
      if (orig.url && typeof orig.url === 'object' && typeof (orig.url as { raw?: unknown }).raw === 'string') {
        orig.url = {
          ...(orig.url as Record<string, unknown>),
          raw: redactExportUrlSecrets((orig.url as { raw: string }).raw, extraSensitiveQueryKeys),
        };
      }
      cleaned.originalRequest = orig;
    }
    return cleaned;
  });

  const exportedDescription = req.description ?? item.description ?? '';

  return {
    name: req.name || item.name,
    request: {
      method: req.method,
      header: headers,
      url: postmanUrl,
      body,
      auth,
      ...(exportedDescription ? { description: exportedDescription } : {}),
    },
    ...(req.settings?.followRedirects === false ? { protocolProfileBehavior: { followRedirects: false } } : {}),
    response: exportedExamples,
    event: event.length > 0 ? event : undefined,
  };
}

/**
 * Builds a standard Postman v2.1 URL object from a raw URL string and query parameters.
 * Accurately extracts protocol, host, port, path, and non-empty query parameters.
 */
export function buildPostmanUrl(
  rawUrl: string,
  params: KeyValuePair[] = [],
  pathVariables: KeyValuePair[] = []
): PostmanUrlObject {
  const trimmedUrl = (rawUrl || '').trim();

  // 1. Filter out completely empty placeholder rows from params
  const validParams: PostmanQueryParam[] = (params || [])
    .filter((p) => p && (String(p.key ?? '').trim() !== '' || String(p.value ?? '').trim() !== ''))
    .map((p) => ({
      key: String(p?.key ?? ''),
      value: String(p?.value ?? ''),
      ...(p.enabled === false ? { disabled: true } : {}),
      ...(p.description ? { description: p.description } : {}),
    }));

  if (!trimmedUrl) {
    return {
      raw: '',
      ...(validParams.length > 0 ? { query: validParams } : {}),
    };
  }

  // 2. Separate query and hash from the base url
  let baseWithoutQueryOrHash = trimmedUrl;
  const hashIdx = baseWithoutQueryOrHash.indexOf('#');
  if (hashIdx >= 0) {
    baseWithoutQueryOrHash = baseWithoutQueryOrHash.substring(0, hashIdx);
  }
  const queryIdx = baseWithoutQueryOrHash.indexOf('?');
  if (queryIdx >= 0) {
    baseWithoutQueryOrHash = baseWithoutQueryOrHash.substring(0, queryIdx);
  }

  // Fallback: If no validParams passed but rawUrl has query params, extract them
  if (validParams.length === 0 && queryIdx >= 0) {
    const qStr = trimmedUrl.substring(queryIdx + 1).split('#')[0];
    if (qStr.trim()) {
      const searchParams = new URLSearchParams(qStr);
      searchParams.forEach((val, key) => {
        if (key.trim() !== '' || val.trim() !== '') {
          validParams.push({
            key,
            value: val,
          });
        }
      });
    }
  }

  // 3. Extract protocol (e.g., https://, http://, ws://, etc.)
  let protocol: string | undefined;
  let rest = baseWithoutQueryOrHash;

  const protoMatch = rest.match(/^([a-zA-Z][a-zA-Z0-9+\-.]*):\/\//);
  if (protoMatch) {
    protocol = protoMatch[1].toLowerCase();
    rest = rest.substring(protoMatch[0].length);
  }

  // 4. Separate host (+ port) and path
  let hostStr = '';
  let pathStr = '';

  if (rest.startsWith('/')) {
    pathStr = rest.substring(1);
  } else {
    const firstSlash = rest.indexOf('/');
    if (firstSlash >= 0) {
      hostStr = rest.substring(0, firstSlash);
      pathStr = rest.substring(firstSlash + 1);
    } else {
      hostStr = rest;
    }
  }

  // Remove credentials if any (e.g. user:pass@host)
  const atIdx = hostStr.lastIndexOf('@');
  if (atIdx >= 0) {
    hostStr = hostStr.substring(atIdx + 1);
  }

  // 5. Extract port (e.g., :9002 or :{{port}})
  let port: string | undefined;
  const portMatch = hostStr.match(/:(\d+|{{[^}]+}})$/);
  if (portMatch) {
    port = portMatch[1];
    hostStr = hostStr.substring(0, hostStr.length - portMatch[0].length);
  }

  // 6. Split host into segments (Postman standard)
  let host: string[] | undefined;
  if (hostStr) {
    if (/^{{[^}]+}}$/.test(hostStr)) {
      host = [hostStr];
    } else {
      host = hostStr.split('.').filter(Boolean);
      if (host.length === 0) {
        host = [hostStr];
      }
    }
  }

  // 7. Split path into segments
  let path: string[] | undefined;
  if (pathStr) {
    path = pathStr.split('/').filter(Boolean);
  }

  const urlObj: PostmanUrlObject = {
    raw: trimmedUrl,
  };

  if (protocol) {
    urlObj.protocol = protocol;
  }
  if (host && host.length > 0) {
    urlObj.host = host;
  }
  if (port) {
    urlObj.port = port;
  }
  if (path && path.length > 0) {
    urlObj.path = path;
  }
  if (validParams.length > 0) {
    urlObj.query = validParams;
  }

  const validVariables: PostmanVariable[] = (pathVariables || [])
    .filter((v) => v && String(v.key ?? '').trim() !== '')
    .map((v) => ({
      key: String(v.key).trim(),
      value: String(v.value ?? ''),
      ...(v.enabled === false ? { disabled: true } : {}),
      ...(v.description ? { description: v.description } : {}),
    }));

  if (validVariables.length > 0) {
    urlObj.variable = validVariables;
  }

  return urlObj;
}

/**
 * Exports an internal Collection object to standard Postman Collection v2.1.0 format.
 */
export function exportPostmanCollection(
  collection: Collection,
  options?: { redactSecrets?: boolean }
): string {
  const redactSecrets = options?.redactSecrets === true;
  if (hasUnloadedCollectionExamples(collection)) {
    throw new Error('Cannot export collection before all saved examples are loaded from cloud.');
  }
  const exportedVariables: PostmanVariableItem[] = (collection.variables || [])
    .filter((v) => v && String(v.key ?? '').trim() !== '')
    .map((v) => {
      const key = String(v.key);
      // Only export shared Initial Value; never export local-session Current Value
      let val = String(v.initialValue ?? v.value ?? '');
      if (redactSecrets && val && (isSensitiveVariableKey(key) || detectInlineSecretPatterns(val))) {
        val = REDACTED_PLACEHOLDER;
      }
      return {
        id: v.id,
        key,
        value: val,
        type: 'string',
        ...(v.enabled === false ? { disabled: true } : {}),
      };
    });

  const collectionAuth = authConfigToPostmanAuth(
    redactSecrets ? redactAuthConfig(collection.auth) : collection.auth,
    true
  );

  const postmanFormat: PostmanCollectionSchema = {
    info: {
      _postman_id: collection.id,
      name: collection.name,
      description: collection.description || '',
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    ...(collectionAuth ? { auth: collectionAuth } : {}),
    item: (collection.items || []).map((item) => itemToPostmanJson(item, redactSecrets)),
    ...(exportedVariables.length > 0 ? { variable: exportedVariables } : {}),
  };

  return JSON.stringify(postmanFormat, null, 2);
}

export interface PostmanEnvironmentValue {
  key: string;
  value: string;
  type?: string;
  enabled?: boolean;
}

export interface PostmanEnvironmentSchema {
  id?: string;
  name?: string;
  values?: PostmanEnvironmentValue[];
  _postman_variable_scope?: string;
  _postman_exported_at?: string;
  _postman_exported_using?: string;
}

/**
 * Detects whether a parsed JSON object represents a Postman Collection or Environment.
 */
export function detectPostmanJsonType(jsonString: string): 'collection' | 'environment' | 'unknown' {
  try {
    const parsed = JSON.parse(jsonString);
    if (!parsed || typeof parsed !== 'object') return 'unknown';

    if (
      parsed._postman_variable_scope === 'environment' ||
      (Array.isArray(parsed.values) && (parsed.name || parsed._postman_exported_at || parsed.id)) ||
      (parsed.environment && Array.isArray(parsed.environment.values))
    ) {
      return 'environment';
    }

    if (
      parsed.info?.schema?.includes('collection') ||
      Array.isArray(parsed.item) ||
      parsed.info?._postman_id
    ) {
      return 'collection';
    }

    // Secondary heuristics
    if (Array.isArray(parsed.values)) return 'environment';

    return 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Imports a Postman Environment JSON string into an Environment object.
 */
export function importPostmanEnvironment(jsonString: string): Environment {
  const parsed = JSON.parse(jsonString);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid JSON format: root is not an object.');
  }

  const rawEnv = parsed.environment && typeof parsed.environment === 'object' ? parsed.environment : parsed;
  const name = typeof rawEnv.name === 'string' && rawEnv.name.trim() ? rawEnv.name.trim() : 'Imported Environment';

  interface PostmanRawEnvItem {
    key?: unknown;
    value?: unknown;
    enabled?: unknown;
  }
  let rawValues: PostmanRawEnvItem[] = [];
  if (Array.isArray(rawEnv.values)) {
    rawValues = rawEnv.values;
  } else if (Array.isArray(rawEnv.variable)) {
    rawValues = rawEnv.variable;
  } else if (Array.isArray(parsed.values)) {
    rawValues = parsed.values;
  } else {
    // Flat key-value dictionary support
    const ignoreKeys = ['id', 'name', '_postman_variable_scope', '_postman_exported_at', '_postman_exported_using'];
    rawValues = Object.entries(rawEnv)
      .filter(([k, v]) => !ignoreKeys.includes(k) && typeof v !== 'object')
      .map(([k, v]) => ({ key: k, value: String(v), enabled: true }));
  }

  const variables: EnvironmentVariable[] = rawValues
    .map((v: any) => {
      const initialVal = String(v.initialValue ?? v.initial_value ?? v.value ?? '');
      const currentVal = String(v.currentValue ?? v.current_value ?? v.value ?? initialVal);
      return {
        id: generateId(),
        key: String(v.key ?? '').trim(),
        value: initialVal,
        initialValue: initialVal,
        currentValue: currentVal,
        enabled: v.enabled !== false,
      };
    })
    .filter((v) => v.key !== '');

  if (variables.length === 0) {
    variables.push({ id: generateId(), key: '', value: '', initialValue: '', currentValue: '', enabled: true });
  }

  return {
    id: generateId(),
    name,
    variables,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

/**
 * Exports an Environment object to standard Postman Environment format.
 */
export function exportPostmanEnvironment(
  env: Environment,
  options?: { redactSecrets?: boolean }
): string {
  const redactSecrets = options?.redactSecrets === true;
  const postmanFormat: PostmanEnvironmentSchema = {
    id: env.id,
    name: env.name,
    values: (env.variables || [])
      .filter((v) => v && v.key?.trim())
      .map((v) => {
        let val = v.initialValue ?? v.value ?? '';
        if (redactSecrets && val && (isSensitiveVariableKey(v.key) || detectInlineSecretPatterns(val))) {
          val = REDACTED_PLACEHOLDER;
        }
        return {
          key: v.key,
          value: val,
          type: 'default',
          enabled: v.enabled,
        };
      }),
    _postman_variable_scope: 'environment',
    _postman_exported_at: new Date().toISOString(),
    _postman_exported_using: 'AirREST/1.21.1',
  };

  return JSON.stringify(postmanFormat, null, 2);
}
