import {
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
  KeyValuePair,
  NtlmConfig,
  OAuth1Config,
  OAuth1SignatureMethod,
  OAuth2Config,
  OAuth2ExtraParam,
  OAuth2ExtraParamTarget,
  OAuth2GrantType,
  OAuth2JwtAssertionMode,
} from '../types/api';

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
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

export interface PostmanAuthImportSummary {
  unsupportedCount: number;
  unsupportedTypes: string[];
}

export interface PostmanAuthParseResult {
  status: 'missing' | 'supported' | 'unsupported';
  auth?: AuthConfig;
  rawType?: string;
}

export function recordUnsupportedAuth(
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

/**
 * Converts an internal AuthConfig to a Postman Collection v2.1 auth object.
 * - Root collections: omit auth for 'none'/'inherit'.
 * - Folders & requests: omit auth (undefined) for 'inherit', emit { type: 'noauth' } for 'none'.
 */
export function authConfigToPostmanAuth(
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
