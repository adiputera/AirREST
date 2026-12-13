import type {
  ApiRequest,
  AsapAlgorithm,
  AsapConfig,
  AuthConfig,
  AwsV4Config,
  BodyType,
  DigestAlgorithm,
  DigestAuthConfig,
  DigestQop,
  EdgeGridConfig,
  HawkAlgorithm,
  HawkConfig,
  HttpMethod,
  JwtAlgorithm,
  JwtConfig,
  NtlmConfig,
  OAuth1Config,
  OAuth1SignatureMethod,
  OAuth2Config,
} from '../types/api';
import type {
  ScriptAuth,
  ScriptAuthType,
  ScriptMutatedRequest,
  ScriptSendRequestHandler,
  ScriptSendRequestPayload,
  ScriptSendRequestResponse,
  ScriptSubRequestTrace,
  TestTransport,
} from '../types/platform';
import { getDefaultPlatformAdapter } from './fetcher';
import { hasHostPermission } from './hostPermissions';
import { SCRIPT_LIMITS, truncateUtf8Bytes, getUtf8ByteLength } from './scriptProtocol';

const VALID_JWT_ALGS = new Set<JwtAlgorithm>([
  'HS256', 'HS384', 'HS512',
  'RS256', 'RS384', 'RS512',
  'ES256', 'ES384', 'ES512',
  'PS256', 'PS384', 'PS512',
  'EdDSA',
]);

const VALID_ASAP_ALGS = new Set<AsapAlgorithm>([
  'RS256', 'RS384', 'RS512',
  'ES256', 'ES384', 'ES512',
  'PS256', 'PS384', 'PS512',
  'EdDSA',
]);

const VALID_DIGEST_ALGS = new Set<DigestAlgorithm>([
  'MD5', 'MD5-sess', 'SHA-256', 'SHA-256-sess', 'SHA-512-256', 'SHA-512-256-sess',
]);

const VALID_DIGEST_QOPS = new Set<DigestQop>(['auth', 'auth-int']);

const VALID_OAUTH1_SIG_METHODS = new Set<OAuth1SignatureMethod>([
  'HMAC-SHA1',
  'HMAC-SHA256',
  'HMAC-SHA512',
  'RSA-SHA1',
  'RSA-SHA256',
  'RSA-SHA512',
  'PLAINTEXT',
]);

function parseBoolParam(value: string | undefined): boolean | undefined {
  if (value === undefined) return undefined;
  const lowered = value.trim().toLowerCase();
  if (lowered === 'true' || lowered === '1') return true;
  if (lowered === 'false' || lowered === '0') return false;
  return undefined;
}

function parseIntParam(value: string | undefined): number | undefined {
  if (value === undefined || !value.trim()) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Converts an effective (resolved, non-inherit) AuthConfig into a flat, Postman-compatible
 * ScriptAuth snapshot suitable for passing into the isolated script sandbox.
 */
export function authConfigToScriptAuth(auth?: AuthConfig): ScriptAuth {
  if (!auth || auth.type === 'none' || auth.type === 'inherit') {
    return { type: 'none' };
  }

  switch (auth.type) {
    case 'bearer':
      return {
        type: 'bearer',
        params: { token: auth.bearerToken || '' },
      };

    case 'basic':
      return {
        type: 'basic',
        params: {
          username: auth.basicUsername || '',
          password: auth.basicPassword || '',
        },
      };

    case 'apikey':
      return {
        type: 'apikey',
        params: {
          key: auth.apiKeyKey || '',
          value: auth.apiKeyValue || '',
          in: auth.apiKeyIn === 'query' ? 'query' : 'header',
        },
      };

    case 'oauth2': {
      const cfg = auth.oauth2 || {};
      const params: Record<string, string> = {};
      if (cfg.accessToken !== undefined) params.accessToken = cfg.accessToken;
      if (cfg.headerPrefix !== undefined) params.headerPrefix = cfg.headerPrefix;
      if (cfg.addTokenTo !== undefined) params.addTokenTo = cfg.addTokenTo;
      if (cfg.queryParamKey !== undefined) params.queryParamKey = cfg.queryParamKey;
      if (cfg.tokenSource !== undefined) params.tokenSource = cfg.tokenSource;
      return { type: 'oauth2', params };
    }

    case 'oauth1': {
      const cfg = auth.oauth1 || {};
      const params: Record<string, string> = {};
      if (cfg.signatureMethod !== undefined) params.signatureMethod = cfg.signatureMethod;
      if (cfg.consumerKey !== undefined) params.consumerKey = cfg.consumerKey;
      if (cfg.consumerSecret !== undefined) params.consumerSecret = cfg.consumerSecret;
      if (cfg.token !== undefined) params.token = cfg.token;
      if (cfg.tokenSecret !== undefined) params.tokenSecret = cfg.tokenSecret;
      if (cfg.privateKey !== undefined) params.privateKey = cfg.privateKey;
      if (cfg.callback !== undefined) params.callback = cfg.callback;
      if (cfg.verifier !== undefined) params.verifier = cfg.verifier;
      if (cfg.timestamp !== undefined) params.timestamp = cfg.timestamp;
      if (cfg.nonce !== undefined) params.nonce = cfg.nonce;
      if (cfg.version !== undefined) params.version = cfg.version;
      if (cfg.realm !== undefined) params.realm = cfg.realm;
      if (cfg.addParamsToHeader !== undefined) params.addParamsToHeader = String(cfg.addParamsToHeader);
      if (cfg.addEmptyParamsToSign !== undefined) params.addEmptyParamsToSign = String(cfg.addEmptyParamsToSign);
      if (cfg.includeBodyHash !== undefined) params.includeBodyHash = String(cfg.includeBodyHash);
      if (cfg.encodeSignature !== undefined) params.encodeSignature = String(cfg.encodeSignature);
      return { type: 'oauth1', params };
    }

    case 'awsv4': {
      const cfg = auth.awsv4 || {};
      const params: Record<string, string> = {};
      if (cfg.accessKey !== undefined) params.accessKey = cfg.accessKey;
      if (cfg.secretKey !== undefined) params.secretKey = cfg.secretKey;
      if (cfg.region !== undefined) params.region = cfg.region;
      if (cfg.service !== undefined) params.service = cfg.service;
      if (cfg.sessionToken !== undefined) params.sessionToken = cfg.sessionToken;
      if (cfg.addAuthDataToQuery !== undefined) params.addAuthDataToQuery = String(cfg.addAuthDataToQuery);
      if (cfg.expires !== undefined) params.expires = String(cfg.expires);
      return { type: 'awsv4', params };
    }

    case 'jwt': {
      const cfg = auth.jwt || {};
      const params: Record<string, string> = {};
      if (cfg.algorithm !== undefined) params.algorithm = cfg.algorithm;
      if (cfg.secret !== undefined) params.secret = cfg.secret;
      if (cfg.isSecretBase64Encoded !== undefined) params.isSecretBase64Encoded = String(cfg.isSecretBase64Encoded);
      if (cfg.privateKey !== undefined) params.privateKey = cfg.privateKey;
      if (cfg.privateKeyPassphrase !== undefined) params.privateKeyPassphrase = cfg.privateKeyPassphrase;
      if (cfg.payload !== undefined) params.payload = cfg.payload;
      if (cfg.headers !== undefined) params.headers = cfg.headers;
      if (cfg.addTokenTo !== undefined) params.addTokenTo = cfg.addTokenTo;
      if (cfg.headerName !== undefined) params.headerName = cfg.headerName;
      if (cfg.headerPrefix !== undefined) params.headerPrefix = cfg.headerPrefix;
      if (cfg.queryParamKey !== undefined) params.queryParamKey = cfg.queryParamKey;
      if (cfg.autoIat !== undefined) params.autoIat = String(cfg.autoIat);
      if (cfg.autoJti !== undefined) params.autoJti = String(cfg.autoJti);
      if (cfg.expiresInSeconds !== undefined) params.expiresInSeconds = String(cfg.expiresInSeconds);
      return { type: 'jwt', params };
    }

    case 'digest': {
      const cfg = auth.digest || {};
      const params: Record<string, string> = {};
      if (cfg.username !== undefined) params.username = cfg.username;
      if (cfg.password !== undefined) params.password = cfg.password;
      if (cfg.realm !== undefined) params.realm = cfg.realm;
      if (cfg.nonce !== undefined) params.nonce = cfg.nonce;
      if (cfg.algorithm !== undefined) params.algorithm = cfg.algorithm;
      if (cfg.qop !== undefined) params.qop = cfg.qop;
      if (cfg.nonceCount !== undefined) params.nonceCount = cfg.nonceCount;
      if (cfg.clientNonce !== undefined) params.clientNonce = cfg.clientNonce;
      if (cfg.opaque !== undefined) params.opaque = cfg.opaque;
      if (cfg.disableRetryRequest !== undefined) params.disableRetryRequest = String(cfg.disableRetryRequest);
      return { type: 'digest', params };
    }

    case 'hawk': {
      const cfg = auth.hawk || {};
      const params: Record<string, string> = {};
      if (cfg.authId !== undefined) params.authId = cfg.authId;
      if (cfg.authKey !== undefined) params.authKey = cfg.authKey;
      if (cfg.algorithm !== undefined) params.algorithm = cfg.algorithm;
      if (cfg.user !== undefined) params.user = cfg.user;
      if (cfg.nonce !== undefined) params.nonce = cfg.nonce;
      if (cfg.timestamp !== undefined) params.timestamp = cfg.timestamp;
      if (cfg.ext !== undefined) params.ext = cfg.ext;
      if (cfg.app !== undefined) params.app = cfg.app;
      if (cfg.dlg !== undefined) params.dlg = cfg.dlg;
      if (cfg.includePayloadHash !== undefined) params.includePayloadHash = String(cfg.includePayloadHash);
      return { type: 'hawk', params };
    }

    case 'edgegrid': {
      const cfg = auth.edgegrid || {};
      const params: Record<string, string> = {};
      if (cfg.accessToken !== undefined) params.accessToken = cfg.accessToken;
      if (cfg.clientToken !== undefined) params.clientToken = cfg.clientToken;
      if (cfg.clientSecret !== undefined) params.clientSecret = cfg.clientSecret;
      if (cfg.nonce !== undefined) params.nonce = cfg.nonce;
      if (cfg.timestamp !== undefined) params.timestamp = cfg.timestamp;
      if (cfg.baseURL !== undefined) params.baseURL = cfg.baseURL;
      if (cfg.headersToSign !== undefined) params.headersToSign = cfg.headersToSign;
      if (cfg.maxBody !== undefined) params.maxBody = String(cfg.maxBody);
      return { type: 'edgegrid', params };
    }

    case 'asap': {
      const cfg = auth.asap || {};
      const params: Record<string, string> = {};
      if (cfg.algorithm !== undefined) params.algorithm = cfg.algorithm;
      if (cfg.issuer !== undefined) params.issuer = cfg.issuer;
      if (cfg.audience !== undefined) params.audience = cfg.audience;
      if (cfg.subject !== undefined) params.subject = cfg.subject;
      if (cfg.kid !== undefined) params.kid = cfg.kid;
      if (cfg.privateKey !== undefined) params.privateKey = cfg.privateKey;
      if (cfg.privateKeyPassphrase !== undefined) params.privateKeyPassphrase = cfg.privateKeyPassphrase;
      if (cfg.claims !== undefined) params.claims = cfg.claims;
      if (cfg.expiresInSeconds !== undefined) params.expiresInSeconds = String(cfg.expiresInSeconds);
      return { type: 'asap', params };
    }

    case 'ntlm': {
      const cfg = auth.ntlm || {};
      const params: Record<string, string> = {};
      if (cfg.username !== undefined) params.username = cfg.username;
      if (cfg.password !== undefined) params.password = cfg.password;
      if (cfg.domain !== undefined) params.domain = cfg.domain;
      if (cfg.workstation !== undefined) params.workstation = cfg.workstation;
      return { type: 'ntlm', params };
    }

    default:
      return { type: 'none' };
  }
}

/**
 * Converts a mutated ScriptAuth back into an ephemeral AuthConfig for request execution.
 * When the auth type matches `baseAuth.type`, unmentioned fields from `baseAuth` are preserved
 * (supporting partial `pm.request.auth.update(...)` calls).
 */
export function scriptAuthToAuthConfig(scriptAuth: ScriptAuth, baseAuth?: AuthConfig): AuthConfig {
  const normalizedType: ScriptAuthType = scriptAuth.type === 'noauth' ? 'none' : scriptAuth.type;
  const p = scriptAuth.params || {};
  const sameType = baseAuth && baseAuth.type === normalizedType;

  switch (normalizedType) {
    case 'none':
      return { type: 'none' };

    case 'bearer':
      return {
        type: 'bearer',
        bearerToken: p.token ?? p.bearerToken ?? (sameType ? baseAuth.bearerToken : '') ?? '',
      };

    case 'basic':
      return {
        type: 'basic',
        basicUsername: p.username ?? p.basicUsername ?? (sameType ? baseAuth.basicUsername : '') ?? '',
        basicPassword: p.password ?? p.basicPassword ?? (sameType ? baseAuth.basicPassword : '') ?? '',
      };

    case 'apikey': {
      const rawIn = (p.in ?? p.apiKeyIn ?? (sameType ? baseAuth.apiKeyIn : 'header') ?? 'header').toLowerCase();
      return {
        type: 'apikey',
        apiKeyKey: p.key ?? p.apiKeyKey ?? (sameType ? baseAuth.apiKeyKey : '') ?? '',
        apiKeyValue: p.value ?? p.apiKeyValue ?? (sameType ? baseAuth.apiKeyValue : '') ?? '',
        apiKeyIn: rawIn === 'query' ? 'query' : 'header',
      };
    }

    case 'oauth2': {
      const base: OAuth2Config = sameType && baseAuth.oauth2 ? { ...baseAuth.oauth2 } : {};
      const next: OAuth2Config = { ...base };
      if (p.accessToken !== undefined || p.token !== undefined) {
        next.accessToken = p.accessToken ?? p.token;
        // Clear stored token binding if the script explicitly supplied a new accessToken
        delete next.selectedTokenId;
      }
      if (p.headerPrefix !== undefined) next.headerPrefix = p.headerPrefix;
      if (p.addTokenTo !== undefined) {
        next.addTokenTo = p.addTokenTo === 'query' || p.addTokenTo === 'queryParams' ? 'query' : 'header';
      }
      if (p.queryParamKey !== undefined) next.queryParamKey = p.queryParamKey;
      if (p.tokenSource === 'id_token' || p.tokenSource === 'access_token') {
        next.tokenSource = p.tokenSource;
      }
      return { type: 'oauth2', oauth2: next };
    }

    case 'oauth1': {
      const base: OAuth1Config = sameType && baseAuth.oauth1 ? { ...baseAuth.oauth1 } : {};
      const next: OAuth1Config = { ...base };
      if (p.signatureMethod && VALID_OAUTH1_SIG_METHODS.has(p.signatureMethod.toUpperCase() as OAuth1SignatureMethod)) {
        next.signatureMethod = p.signatureMethod.toUpperCase() as OAuth1SignatureMethod;
      }
      if (p.consumerKey !== undefined) next.consumerKey = p.consumerKey;
      if (p.consumerSecret !== undefined) next.consumerSecret = p.consumerSecret;
      if (p.token !== undefined) next.token = p.token;
      if (p.tokenSecret !== undefined) next.tokenSecret = p.tokenSecret;
      if (p.privateKey !== undefined) next.privateKey = p.privateKey;
      if (p.callback !== undefined) next.callback = p.callback;
      if (p.verifier !== undefined) next.verifier = p.verifier;
      if (p.timestamp !== undefined) next.timestamp = p.timestamp;
      if (p.nonce !== undefined) next.nonce = p.nonce;
      if (p.version !== undefined) next.version = p.version;
      if (p.realm !== undefined) next.realm = p.realm;
      const addHeader = parseBoolParam(p.addParamsToHeader);
      if (addHeader !== undefined) next.addParamsToHeader = addHeader;
      const addEmpty = parseBoolParam(p.addEmptyParamsToSign);
      if (addEmpty !== undefined) next.addEmptyParamsToSign = addEmpty;
      const bodyHash = parseBoolParam(p.includeBodyHash);
      if (bodyHash !== undefined) next.includeBodyHash = bodyHash;
      const encSig = parseBoolParam(p.encodeSignature);
      if (encSig !== undefined) next.encodeSignature = encSig;
      return { type: 'oauth1', oauth1: next };
    }

    case 'awsv4': {
      const base: AwsV4Config = sameType && baseAuth.awsv4 ? { ...baseAuth.awsv4 } : {};
      const next: AwsV4Config = { ...base };
      if (p.accessKey !== undefined) next.accessKey = p.accessKey;
      if (p.secretKey !== undefined) next.secretKey = p.secretKey;
      if (p.region !== undefined) next.region = p.region;
      if (p.service !== undefined) next.service = p.service;
      if (p.sessionToken !== undefined) next.sessionToken = p.sessionToken;
      const addToQuery = parseBoolParam(p.addAuthDataToQuery);
      if (addToQuery !== undefined) next.addAuthDataToQuery = addToQuery;
      const expires = parseIntParam(p.expires);
      if (expires !== undefined) next.expires = expires;
      return { type: 'awsv4', awsv4: next };
    }

    case 'jwt': {
      const base: JwtConfig = sameType && baseAuth.jwt ? { ...baseAuth.jwt } : {};
      const next: JwtConfig = { ...base };
      if (p.algorithm) {
        const algNorm = p.algorithm.trim().toUpperCase() === 'EDDSA' ? 'EdDSA' : p.algorithm.trim().toUpperCase();
        if (VALID_JWT_ALGS.has(algNorm as JwtAlgorithm)) {
          next.algorithm = algNorm as JwtAlgorithm;
        }
      }
      if (p.secret !== undefined) next.secret = p.secret;
      const isB64 = parseBoolParam(p.isSecretBase64Encoded);
      if (isB64 !== undefined) next.isSecretBase64Encoded = isB64;
      if (p.privateKey !== undefined) next.privateKey = p.privateKey;
      if (p.privateKeyPassphrase !== undefined) next.privateKeyPassphrase = p.privateKeyPassphrase;
      if (p.payload !== undefined) next.payload = p.payload;
      if (p.headers !== undefined || p.header !== undefined) next.headers = p.headers ?? p.header;
      if (p.addTokenTo !== undefined) {
        next.addTokenTo = p.addTokenTo === 'query' || p.addTokenTo === 'queryParam' ? 'query' : 'header';
      }
      if (p.headerName !== undefined) next.headerName = p.headerName;
      if (p.headerPrefix !== undefined) next.headerPrefix = p.headerPrefix;
      if (p.queryParamKey !== undefined) next.queryParamKey = p.queryParamKey;
      const autoIat = parseBoolParam(p.autoIat);
      if (autoIat !== undefined) next.autoIat = autoIat;
      const autoJti = parseBoolParam(p.autoJti);
      if (autoJti !== undefined) next.autoJti = autoJti;
      const expSec = parseIntParam(p.expiresInSeconds);
      if (expSec !== undefined) next.expiresInSeconds = expSec;
      return { type: 'jwt', jwt: next };
    }

    case 'digest': {
      const base: DigestAuthConfig = sameType && baseAuth.digest ? { ...baseAuth.digest } : {};
      const next: DigestAuthConfig = { ...base };
      if (p.username !== undefined) next.username = p.username;
      if (p.password !== undefined) next.password = p.password;
      if (p.realm !== undefined) next.realm = p.realm;
      if (p.nonce !== undefined) next.nonce = p.nonce;
      if (p.algorithm && VALID_DIGEST_ALGS.has(p.algorithm as DigestAlgorithm)) {
        next.algorithm = p.algorithm as DigestAlgorithm;
      }
      if (p.qop && VALID_DIGEST_QOPS.has(p.qop as DigestQop)) {
        next.qop = p.qop as DigestQop;
      }
      if (p.nonceCount !== undefined) next.nonceCount = p.nonceCount;
      if (p.clientNonce !== undefined) next.clientNonce = p.clientNonce;
      if (p.opaque !== undefined) next.opaque = p.opaque;
      const disableRetry = parseBoolParam(p.disableRetryRequest);
      if (disableRetry !== undefined) next.disableRetryRequest = disableRetry;
      return { type: 'digest', digest: next };
    }

    case 'hawk': {
      const base: HawkConfig = sameType && baseAuth.hawk ? { ...baseAuth.hawk } : {};
      const next: HawkConfig = { ...base };
      if (p.authId !== undefined || p.id !== undefined) next.authId = p.authId ?? p.id;
      if (p.authKey !== undefined || p.key !== undefined) next.authKey = p.authKey ?? p.key;
      if (p.algorithm) {
        const lower = p.algorithm.trim().toLowerCase();
        if (lower === 'sha1' || lower === 'sha256') next.algorithm = lower as HawkAlgorithm;
      }
      if (p.user !== undefined) next.user = p.user;
      if (p.nonce !== undefined) next.nonce = p.nonce;
      if (p.timestamp !== undefined) next.timestamp = p.timestamp;
      if (p.ext !== undefined || p.extraData !== undefined) next.ext = p.ext ?? p.extraData;
      if (p.app !== undefined) next.app = p.app;
      if (p.dlg !== undefined || p.delegation !== undefined) next.dlg = p.dlg ?? p.delegation;
      const incHash = parseBoolParam(p.includePayloadHash);
      if (incHash !== undefined) next.includePayloadHash = incHash;
      return { type: 'hawk', hawk: next };
    }

    case 'edgegrid': {
      const base: EdgeGridConfig = sameType && baseAuth.edgegrid ? { ...baseAuth.edgegrid } : {};
      const next: EdgeGridConfig = { ...base };
      if (p.accessToken !== undefined) next.accessToken = p.accessToken;
      if (p.clientToken !== undefined) next.clientToken = p.clientToken;
      if (p.clientSecret !== undefined) next.clientSecret = p.clientSecret;
      if (p.nonce !== undefined) next.nonce = p.nonce;
      if (p.timestamp !== undefined) next.timestamp = p.timestamp;
      if (p.baseURL !== undefined) next.baseURL = p.baseURL;
      if (p.headersToSign !== undefined) next.headersToSign = p.headersToSign;
      const maxB = parseIntParam(p.maxBody);
      if (maxB !== undefined && maxB > 0) next.maxBody = maxB;
      return { type: 'edgegrid', edgegrid: next };
    }

    case 'asap': {
      const base: AsapConfig = sameType && baseAuth.asap ? { ...baseAuth.asap } : {};
      const next: AsapConfig = { ...base };
      if (p.algorithm || p.alg) {
        const rawAlg = (p.algorithm ?? p.alg ?? '').trim();
        const normAlg = rawAlg.toUpperCase() === 'EDDSA' ? 'EdDSA' : rawAlg.toUpperCase();
        if (VALID_ASAP_ALGS.has(normAlg as AsapAlgorithm)) {
          next.algorithm = normAlg as AsapAlgorithm;
        }
      }
      if (p.issuer !== undefined || p.iss !== undefined) next.issuer = p.issuer ?? p.iss;
      if (p.audience !== undefined || p.aud !== undefined) next.audience = p.audience ?? p.aud;
      if (p.subject !== undefined || p.sub !== undefined) next.subject = p.subject ?? p.sub;
      if (p.kid !== undefined) next.kid = p.kid;
      if (p.privateKey !== undefined) next.privateKey = p.privateKey;
      if (p.privateKeyPassphrase !== undefined) next.privateKeyPassphrase = p.privateKeyPassphrase;
      if (p.claims !== undefined) next.claims = p.claims;
      const expSec = parseIntParam(p.expiresInSeconds ?? p.expiry);
      if (expSec !== undefined) next.expiresInSeconds = expSec;
      return { type: 'asap', asap: next };
    }

    case 'ntlm': {
      const base: NtlmConfig = sameType && baseAuth.ntlm ? { ...baseAuth.ntlm } : {};
      const next: NtlmConfig = { ...base };
      if (p.username !== undefined) next.username = p.username;
      if (p.password !== undefined) next.password = p.password;
      if (p.domain !== undefined) next.domain = p.domain;
      if (p.workstation !== undefined) next.workstation = p.workstation;
      return { type: 'ntlm', ntlm: next };
    }

    default:
      return { type: 'none' };
  }
}

/**
 * Strips any embedded userinfo credentials from a URL before recording in UI trace summaries.
 */
function sanitizeTraceUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.username || parsed.password) {
      parsed.username = '';
      parsed.password = '';
    }
    return parsed.toString();
  } catch {
    return rawUrl.slice(0, 512);
  }
}

export interface HostSendRequestOptions {
  stage: 'pre-request' | 'post-response';
  testTransport?: TestTransport;
  ignoreSslErrors?: boolean;
  followRedirects?: boolean;
  maxSubRequests?: number;
  subRequestTimeoutMs?: number;
  checkHostPermission?: boolean;
  traces: ScriptSubRequestTrace[];
}

/**
 * Creates a safe, guarded host handler for `pm.sendRequest(...)` that executes HTTP calls via
 * TestTransport (never CloudTransport), enforces protocol/count/timeout/size guardrails,
 * and records sanitized trace summaries (without secret headers or bodies).
 */
export function createHostSendRequestHandler(config: HostSendRequestOptions): ScriptSendRequestHandler {
  const maxSubRequests = config.maxSubRequests ?? SCRIPT_LIMITS.MAX_SUB_REQUESTS_PER_SCRIPT;
  const defaultSubTimeout = config.subRequestTimeoutMs ?? SCRIPT_LIMITS.SUB_REQUEST_TIMEOUT_MS;
  let callCount = 0;

  return async (
    payload: ScriptSendRequestPayload,
    options?: { signal?: AbortSignal; timeoutMs?: number }
  ): Promise<ScriptSendRequestResponse> => {
    const method = (payload.method || 'GET').toUpperCase();
    const rawUrl = typeof payload.url === 'string' ? payload.url.trim() : '';
    const traceUrl = sanitizeTraceUrl(rawUrl || '(empty URL)');
    const startedAt = Date.now();

    const recordError = (msg: string): never => {
      config.traces.push({
        stage: config.stage,
        method,
        url: traceUrl,
        status: 0,
        statusText: 'Error',
        timeMs: Math.max(0, Date.now() - startedAt),
        error: msg,
      });
      throw new Error(msg);
    };

    if (callCount >= maxSubRequests) {
      recordError(`pm.sendRequest limit exceeded (maximum ${maxSubRequests} sub-requests per script).`);
    }
    callCount++;

    if (!rawUrl) {
      recordError('pm.sendRequest requires a non-empty URL.');
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      recordError(`pm.sendRequest received an invalid URL: "${traceUrl}".`);
    }

    if (parsedUrl!.protocol !== 'http:' && parsedUrl!.protocol !== 'https:') {
      recordError(`pm.sendRequest only allows http:// and https:// URLs (blocked "${parsedUrl!.protocol}").`);
    }

    if (payload.body !== undefined && getUtf8ByteLength(payload.body) > SCRIPT_LIMITS.MAX_SUB_REQUEST_BODY_BYTES) {
      recordError(`pm.sendRequest body exceeded the ${SCRIPT_LIMITS.MAX_SUB_REQUEST_BODY_BYTES / (1024 * 1024)} MiB limit.`);
    }

    if (config.checkHostPermission !== false) {
      try {
        const perm = await hasHostPermission(rawUrl);
        if (perm === false) {
          recordError(
            `Host permission required for pm.sendRequest target "${parsedUrl!.origin}". Grant host permission in the extension first.`
          );
        }
      } catch (err) {
        recordError(err instanceof Error ? err.message : 'Host permission check failed for pm.sendRequest.');
      }
    }

    const controller = new AbortController();
    const effectiveTimeout = Math.min(options?.timeoutMs ?? defaultSubTimeout, defaultSubTimeout);
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, effectiveTimeout);

    const onParentAbort = () => controller.abort();
    if (options?.signal) {
      if (options.signal.aborted) {
        clearTimeout(timer);
        recordError('pm.sendRequest aborted.');
      }
      options.signal.addEventListener('abort', onParentAbort, { once: true });
    }

    try {
      const transport = config.testTransport ?? getDefaultPlatformAdapter()?.transport;
      const headers: Record<string, string> = {};
      if (payload.headers && typeof payload.headers === 'object') {
        for (const [k, v] of Object.entries(payload.headers)) {
          if (typeof v === 'string') headers[k] = v;
        }
      }

      const initBody =
        method === 'GET' || method === 'HEAD' || payload.body === undefined ? undefined : payload.body;

      const res = transport
        ? await transport.fetch(
            rawUrl,
            {
              method,
              headers,
              body: initBody,
              signal: controller.signal,
            },
            {
              ignoreSslErrors: config.ignoreSslErrors,
              followRedirects: config.followRedirects ?? true,
            }
          )
        : await fetch(rawUrl, {
            method,
            headers,
            body: initBody,
            signal: controller.signal,
            redirect: config.followRedirects === false ? 'manual' : 'follow',
          });

      const rawText = await res.text();
      const rawBytes = getUtf8ByteLength(rawText);
      const body =
        rawBytes > SCRIPT_LIMITS.MAX_SUB_REQUEST_RESPONSE_BYTES
          ? truncateUtf8Bytes(rawText, SCRIPT_LIMITS.MAX_SUB_REQUEST_RESPONSE_BYTES)
          : rawText;

      const respHeaders: Record<string, string> = {};
      res.headers.forEach((value: string, key: string) => {
        if (respHeaders[key]) {
          respHeaders[key] = `${respHeaders[key]}, ${value}`;
        } else {
          respHeaders[key] = value;
        }
      });

      const timeMs = Math.max(0, Date.now() - startedAt);
      config.traces.push({
        stage: config.stage,
        method,
        url: traceUrl,
        status: res.status,
        statusText: res.statusText || '',
        timeMs,
      });

      return {
        status: res.status,
        statusText: res.statusText || '',
        headers: respHeaders,
        body,
        timeMs,
        sizeBytes: rawBytes,
      };
    } catch (err: unknown) {
      const msg = timedOut
        ? `pm.sendRequest timed out after ${effectiveTimeout}ms.`
        : options?.signal?.aborted
          ? 'pm.sendRequest aborted.'
          : err instanceof Error
            ? err.message
            : String(err);
      return recordError(msg);
    } finally {
      clearTimeout(timer);
      if (options?.signal) {
        options.signal.removeEventListener('abort', onParentAbort);
      }
    }
  };
}

const VALID_SCRIPT_METHODS = new Set<HttpMethod>(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

function mapScriptBodyMode(rawMode: string | undefined, currentBodyType: BodyType): BodyType {
  const mode = (rawMode || '').trim().toLowerCase();
  if (mode === 'urlencoded' || mode === 'x-www-form-urlencoded') return 'x-www-form-urlencoded';
  if (mode === 'json') return 'json';
  if (mode === 'xml') return 'xml';
  if (mode === 'graphql') return 'graphql';
  if (mode === 'formdata' || mode === 'form-data') return 'form-data';
  if (mode === 'raw') {
    return currentBodyType === 'json' || currentBodyType === 'xml' || currentBodyType === 'graphql'
      ? currentBodyType
      : 'raw';
  }
  return currentBodyType;
}

/**
 * Applies script-mutated HTTP method and request body (`pm.request.method` / `pm.request.body`)
 * onto an ephemeral request snapshot without altering the saved tab draft.
 */
export function applyScriptMutatedBodyAndMethod(
  req: ApiRequest,
  mutated?: ScriptMutatedRequest
): Pick<ApiRequest, 'method' | 'bodyType' | 'bodyContent' | 'graphqlQuery' | 'bodyUrlEncoded'> {
  if (!mutated) {
    return {
      method: req.method,
      bodyType: req.bodyType,
      bodyContent: req.bodyContent,
      graphqlQuery: req.graphqlQuery,
      bodyUrlEncoded: req.bodyUrlEncoded,
    };
  }
  const upperMethod = mutated.method ? mutated.method.trim().toUpperCase() : '';
  const nextMethod: HttpMethod = VALID_SCRIPT_METHODS.has(upperMethod as HttpMethod)
    ? (upperMethod as HttpMethod)
    : req.method;

  let nextBodyType: BodyType = req.bodyType;
  let nextBodyContent = req.bodyContent;
  let nextGraphqlQuery = req.graphqlQuery;
  let nextBodyUrlEncoded = req.bodyUrlEncoded;

  if (mutated.body) {
    nextBodyType = mapScriptBodyMode(mutated.body.mode, req.bodyType);
    if (mutated.body.raw !== undefined) {
      if (nextBodyType === 'graphql') {
        nextGraphqlQuery = mutated.body.raw;
      }
      nextBodyContent = mutated.body.raw;
      if (nextBodyType === 'none' && mutated.body.raw !== '') {
        nextBodyType = 'raw';
      }
    }
    if (mutated.body.urlencoded !== undefined) {
      nextBodyUrlEncoded = mutated.body.urlencoded.map((u, idx) => ({
        id: `mut_ue_${idx}`,
        key: u.key,
        value: u.value,
        enabled: true,
      }));
      if (
        mutated.body.mode === 'urlencoded' ||
        mutated.body.mode === 'x-www-form-urlencoded' ||
        nextBodyType === 'none'
      ) {
        nextBodyType = 'x-www-form-urlencoded';
      }
    }
  }

  return {
    method: nextMethod,
    bodyType: nextBodyType,
    bodyContent: nextBodyContent,
    graphqlQuery: nextGraphqlQuery,
    bodyUrlEncoded: nextBodyUrlEncoded,
  };
}
