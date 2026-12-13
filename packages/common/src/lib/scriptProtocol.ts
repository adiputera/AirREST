import {
  CookieEntry,
  CookieMutation,
  ScriptAuth,
  ScriptAuthType,
  ScriptConsoleEntry,
  ScriptConsoleLevel,
  ScriptExecutionInfo,
  ScriptInput,
  ScriptResult,
  ScriptRequest,
  ScriptMutatedRequest,
  ScriptMutatedRequestBody,
  ScriptSendRequestPayload,
  ScriptSendRequestResponse,
  ScriptSubRequestTrace,
  ScriptTestResult,
} from '../types/platform';
export type {
  ScriptAuth,
  ScriptAuthType,
  ScriptConsoleEntry,
  ScriptConsoleLevel,
  ScriptExecutionInfo,
  ScriptInput,
  ScriptResult,
  ScriptRequest,
  ScriptMutatedRequest,
  ScriptMutatedRequestBody,
  ScriptSendRequestPayload,
  ScriptSendRequestResponse,
  ScriptSubRequestTrace,
  ScriptTestResult,
};

export const SCRIPT_LIMITS = {
  MAX_SCRIPT_BYTES: 256 * 1024, // 256 KiB
  MAX_SERIALIZED_ENV_BYTES: 1024 * 1024, // 1 MiB
  MAX_SERIALIZED_COLLECTION_VARS_BYTES: 1024 * 1024, // 1 MiB
  MAX_SERIALIZED_VARS_BYTES: 1024 * 1024, // 1 MiB
  MAX_SERIALIZED_ITERATION_DATA_BYTES: 512 * 1024, // 512 KiB
  MAX_RESPONSE_BYTES: 2 * 1024 * 1024, // 2 MiB
  MAX_HEAP_BYTES: 64 * 1024 * 1024, // 64 MiB
  MAX_STACK_BYTES: 512 * 1024, // 512 KiB
  DEFAULT_TIMEOUT_MS: 2000,
  DEFAULT_ASYNC_TIMEOUT_MS: 15000,
  SUB_REQUEST_TIMEOUT_MS: 10000,
  MAX_SUB_REQUESTS_PER_SCRIPT: 5,
  MAX_SUB_REQUEST_BODY_BYTES: 1024 * 1024, // 1 MiB
  MAX_SUB_REQUEST_RESPONSE_BYTES: 2 * 1024 * 1024, // 2 MiB
  STARTUP_TIMEOUT_MS: 5000,
  MAX_TEST_RESULTS_COUNT: 250,
  MAX_TEST_RESULT_MESSAGE_BYTES: 4096,
  MAX_CONSOLE_LOGS: 100,
  MAX_CONSOLE_LOG_BYTES: 64 * 1024, // 64 KiB
} as const;

export const VALID_SCRIPT_METHODS: ReadonlySet<string> = new Set([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
]);

export const VALID_CONSOLE_LEVELS: ReadonlySet<ScriptConsoleLevel> = new Set<ScriptConsoleLevel>([
  'log',
  'info',
  'warn',
  'error',
  'debug',
]);

export const VALID_SCRIPT_AUTH_TYPES: ReadonlySet<ScriptAuthType> = new Set<ScriptAuthType>([
  'none',
  'noauth',
  'bearer',
  'basic',
  'apikey',
  'oauth2',
  'oauth1',
  'awsv4',
  'jwt',
  'digest',
  'hawk',
  'edgegrid',
  'asap',
  'ntlm',
]);

export type ScriptWorkerRequest =
  | {
      id: string;
      type: 'EXECUTE';
      input: ScriptInput;
      timeoutMs?: number;
      asyncTimeoutMs?: number;
      hasSendRequest?: boolean;
    }
  | {
      id: string;
      type: 'SEND_REQUEST_RESPONSE';
      callId: string;
      response?: ScriptSendRequestResponse;
      error?: string;
    };

export type ScriptWorkerResponse =
  | { id: string; type: 'EVAL_START' }
  | { id: string; type: 'SEND_REQUEST'; callId: string; request: ScriptSendRequestPayload }
  | { id: string; type: 'RESULT'; result: ScriptResult };

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function getUtf8ByteLength(str: string): number {
  return new TextEncoder().encode(str).length;
}

export function truncateUtf8Bytes(str: string, maxBytes: number): string {
  if (getUtf8ByteLength(str) <= maxBytes) return str;
  const suffix = '... (truncated)';
  const suffixBytes = getUtf8ByteLength(suffix);
  const targetBytes = Math.max(0, maxBytes - suffixBytes);
  let currentBytes = 0;
  let cutIndex = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    let charBytes = 1;
    let isPair = false;
    if (code > 0x7f) {
      if (code <= 0x7ff) {
        charBytes = 2;
      } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
        const nextCode = str.charCodeAt(i + 1);
        if (nextCode >= 0xdc00 && nextCode <= 0xdfff) {
          charBytes = 4;
          isPair = true;
        } else {
          charBytes = 3;
        }
      } else {
        charBytes = 3;
      }
    }
    if (currentBytes + charBytes > targetBytes) break;
    currentBytes += charBytes;
    cutIndex = isPair ? i + 2 : i + 1;
    if (isPair) i++;
  }
  return str.slice(0, cutIndex) + suffix;
}

export function sanitizeScriptAuth(raw: unknown): ScriptAuth | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const rawType = typeof obj.type === 'string' ? obj.type.trim().toLowerCase() : '';
  if (!VALID_SCRIPT_AUTH_TYPES.has(rawType as ScriptAuthType)) return undefined;
  const normalizedType: ScriptAuthType = rawType === 'noauth' ? 'none' : (rawType as ScriptAuthType);
  const params: Record<string, string> = {};
  if (obj.params && typeof obj.params === 'object' && !Array.isArray(obj.params)) {
    let count = 0;
    for (const [k, v] of Object.entries(obj.params as Record<string, unknown>)) {
      if (count >= 64) break;
      if (isForbiddenKey(k)) continue;
      if (typeof v === 'string') {
        params[k] = v.length > 65536 ? v.slice(0, 65536) : v;
        count++;
      } else if (typeof v === 'number' || typeof v === 'boolean') {
        params[k] = String(v);
        count++;
      }
    }
  }
  return Object.keys(params).length > 0 ? { type: normalizedType, params } : { type: normalizedType };
}

export function isForbiddenKey(key: string): boolean {
  return FORBIDDEN_KEYS.has(key);
}

function findForbiddenKeyDeep(val: unknown, depth = 0): string | null {
  if (depth > 32 || !val || typeof val !== 'object') return null;
  if (Array.isArray(val)) {
    for (const item of val) {
      const found = findForbiddenKeyDeep(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (isForbiddenKey(k)) return k;
    const found = findForbiddenKeyDeep(v, depth + 1);
    if (found) return found;
  }
  return null;
}

function sanitizeConsoleLogs(rawLogs: unknown): ScriptConsoleEntry[] | undefined {
  if (!Array.isArray(rawLogs) || rawLogs.length === 0) return undefined;
  const collected: ScriptConsoleEntry[] = [];
  let totalBytes = 0;

  for (const rawEntry of rawLogs) {
    if (collected.length >= SCRIPT_LIMITS.MAX_CONSOLE_LOGS) break;
    if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) continue;
    const entry = rawEntry as Record<string, unknown>;
    const rawLevel = typeof entry.level === 'string' ? entry.level : 'log';
    const level: ScriptConsoleLevel = VALID_CONSOLE_LEVELS.has(rawLevel as ScriptConsoleLevel)
      ? (rawLevel as ScriptConsoleLevel)
      : 'log';

    let message =
      typeof entry.message === 'string'
        ? entry.message
        : Array.isArray(entry.args)
          ? entry.args.map((a) => (typeof a === 'string' ? a : String(a ?? ''))).join(' ')
          : '';
    const remaining = SCRIPT_LIMITS.MAX_CONSOLE_LOG_BYTES - totalBytes;
    if (remaining <= 0) break;
    const maxEntryBytes = Math.min(16384, remaining);
    if (getUtf8ByteLength(message) > maxEntryBytes) {
      message = truncateUtf8Bytes(message, maxEntryBytes);
    }
    totalBytes += getUtf8ByteLength(message);

    const timestamp =
      typeof entry.timestamp === 'number' && Number.isFinite(entry.timestamp) && entry.timestamp >= 0
        ? Math.round(entry.timestamp)
        : Date.now();

    const stage =
      entry.stage === 'pre-request' || entry.stage === 'post-response'
        ? entry.stage
        : undefined;

    collected.push({
      level,
      message,
      timestamp,
      ...(stage ? { stage } : {}),
    });
    if (totalBytes >= SCRIPT_LIMITS.MAX_CONSOLE_LOG_BYTES) break;
  }

  return collected.length > 0 ? collected : undefined;
}

function sanitizeMutatedRequestBody(rawBody: unknown): ScriptMutatedRequestBody | undefined {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) return undefined;
  const b = rawBody as Record<string, unknown>;
  const mode = typeof b.mode === 'string' ? b.mode.slice(0, 64) : undefined;
  let raw: string | undefined;
  if (typeof b.raw === 'string') {
    raw =
      getUtf8ByteLength(b.raw) > SCRIPT_LIMITS.MAX_RESPONSE_BYTES
        ? truncateUtf8Bytes(b.raw, SCRIPT_LIMITS.MAX_RESPONSE_BYTES)
        : b.raw;
  }
  let urlencoded: Array<{ key: string; value: string }> | undefined;
  if (Array.isArray(b.urlencoded)) {
    urlencoded = [];
    for (const item of b.urlencoded) {
      if (urlencoded.length >= 500) break;
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as { key?: unknown }).key === 'string' &&
        !isForbiddenKey((item as { key: string }).key)
      ) {
        urlencoded.push({
          key: (item as { key: string }).key,
          value: String((item as { value?: unknown }).value ?? ''),
        });
      }
    }
  }
  if (mode === undefined && raw === undefined && urlencoded === undefined) {
    return undefined;
  }
  return {
    ...(mode !== undefined ? { mode } : {}),
    ...(raw !== undefined ? { raw } : {}),
    ...(urlencoded !== undefined ? { urlencoded } : {}),
  };
}

/**
 * Validates script input bounds and sanity before sending to sandbox.
 */
export function validateScriptInput(input: ScriptInput): { valid: boolean; error?: string } {
  if (input.script) {
    const scriptBytes = getUtf8ByteLength(input.script);
    if (scriptBytes > SCRIPT_LIMITS.MAX_SCRIPT_BYTES) {
      return {
        valid: false,
        error: `Script source size (${(scriptBytes / 1024).toFixed(1)} KiB) exceeded the limit of ${SCRIPT_LIMITS.MAX_SCRIPT_BYTES / 1024} KiB.`,
      };
    }
  }

  if (input.environment !== undefined) {
    if (!input.environment || typeof input.environment !== 'object' || Array.isArray(input.environment)) {
      return { valid: false, error: 'Input environment must be an object map.' };
    }
    for (const [k, v] of Object.entries(input.environment)) {
      if (isForbiddenKey(k)) {
        return { valid: false, error: `Input environment contains forbidden key "${k}".` };
      }
      if (typeof v !== 'string') {
        return { valid: false, error: `Environment key "${k}" must have a string value.` };
      }
    }
  }

  if (input.collectionVariables !== undefined) {
    if (!input.collectionVariables || typeof input.collectionVariables !== 'object' || Array.isArray(input.collectionVariables)) {
      return { valid: false, error: 'Input collectionVariables must be an object map.' };
    }
    for (const [k, v] of Object.entries(input.collectionVariables)) {
      if (isForbiddenKey(k)) {
        return { valid: false, error: `Input collectionVariables contains forbidden key "${k}".` };
      }
      if (typeof v !== 'string') {
        return { valid: false, error: `Collection variable key "${k}" must have a string value.` };
      }
    }
    const colVarsBytes = getUtf8ByteLength(JSON.stringify(input.collectionVariables));
    if (colVarsBytes > SCRIPT_LIMITS.MAX_SERIALIZED_COLLECTION_VARS_BYTES) {
      return {
        valid: false,
        error: `Serialized collectionVariables size exceeded the 1 MiB limit.`,
      };
    }
  }

  if (input.variables !== undefined) {
    if (!input.variables || typeof input.variables !== 'object' || Array.isArray(input.variables)) {
      return { valid: false, error: 'Input variables must be an object map.' };
    }
    for (const [k, v] of Object.entries(input.variables)) {
      if (isForbiddenKey(k)) {
        return { valid: false, error: `Input variables contains forbidden key "${k}".` };
      }
      if (typeof v !== 'string') {
        return { valid: false, error: `Variable key "${k}" must have a string value.` };
      }
    }
  }

  const envStr = JSON.stringify(input.environment || {});
  const envBytes = getUtf8ByteLength(envStr);
  if (envBytes > SCRIPT_LIMITS.MAX_SERIALIZED_ENV_BYTES) {
    return {
      valid: false,
      error: `Serialized environment size exceeded the 1 MiB limit.`,
    };
  }

  const varsStr = JSON.stringify(input.variables || {});
  const varsBytes = getUtf8ByteLength(varsStr);
  if (varsBytes > SCRIPT_LIMITS.MAX_SERIALIZED_VARS_BYTES) {
    return {
      valid: false,
      error: `Serialized variables size exceeded the 1 MiB limit.`,
    };
  }

  if (input.iterationData !== undefined) {
    if (!input.iterationData || typeof input.iterationData !== 'object' || Array.isArray(input.iterationData)) {
      return { valid: false, error: 'Input iterationData must be an object map.' };
    }
    const forbiddenKey = findForbiddenKeyDeep(input.iterationData);
    if (forbiddenKey) {
      return { valid: false, error: `Input iterationData contains forbidden key "${forbiddenKey}".` };
    }
    let serializedIter: string;
    try {
      serializedIter = JSON.stringify(input.iterationData);
    } catch {
      return { valid: false, error: 'Input iterationData must be JSON-serializable.' };
    }
    const iterBytes = getUtf8ByteLength(serializedIter);
    if (iterBytes > SCRIPT_LIMITS.MAX_SERIALIZED_ITERATION_DATA_BYTES) {
      return {
        valid: false,
        error: `Serialized iterationData size exceeded the 512 KiB limit.`,
      };
    }
  }

  if (input.response?.data && typeof input.response.data === 'string') {
    if (getUtf8ByteLength(input.response.data) > SCRIPT_LIMITS.MAX_RESPONSE_BYTES) {
      input.response.data = truncateUtf8Bytes(input.response.data, SCRIPT_LIMITS.MAX_RESPONSE_BYTES);
    }
  }

  if (input.request !== undefined) {
    if (!input.request || typeof input.request !== 'object' || Array.isArray(input.request)) {
      return { valid: false, error: 'Input request must be an object map.' };
    }
    if (typeof input.request.url !== 'string') {
      return { valid: false, error: 'Input request.url must be a string.' };
    }
    if (getUtf8ByteLength(input.request.url) > 65536) {
      return { valid: false, error: 'Input request.url exceeded maximum allowed length.' };
    }
  }

  if (input.jarCookies !== undefined) {
    if (!Array.isArray(input.jarCookies)) {
      return { valid: false, error: 'Input jarCookies must be an array.' };
    }
    if (input.jarCookies.length > 500) {
      return { valid: false, error: 'Input jarCookies exceeded 500 cookie entries.' };
    }
    for (const c of input.jarCookies) {
      if (!c || typeof c !== 'object' || typeof c.name !== 'string' || typeof c.value !== 'string' || isForbiddenKey(c.name)) {
        return { valid: false, error: 'Input jarCookies contains invalid cookie entry.' };
      }
    }
  }

  return { valid: true };
}

/**
 * Enforces strict boundary verification on the guest's return payload.
 * Guarantees that only valid, string-valued own properties are accepted,
 * and rolls back to initialInput if tampered or invalid.
 */
export function validateScriptOutput(rawResult: unknown, initialInput?: ScriptInput): ScriptResult {
  const fallbackEnv = initialInput?.environment ? { ...initialInput.environment } : {};
  const fallbackCollectionVars = initialInput?.collectionVariables ? { ...initialInput.collectionVariables } : {};
  const fallbackVars = initialInput?.variables ? { ...initialInput.variables } : {};

  if (!rawResult || typeof rawResult !== 'object' || Array.isArray(rawResult)) {
    return {
      success: false,
      error: 'Invalid result envelope received from script guest.',
      environment: fallbackEnv,
      collectionVariables: fallbackCollectionVars,
      variables: fallbackVars,
    };
  }

  const record = rawResult as Record<string, unknown>;

  if (typeof record.success !== 'boolean') {
    return {
      success: false,
      error: 'Script result missing boolean success indicator.',
      environment: fallbackEnv,
      collectionVariables: fallbackCollectionVars,
      variables: fallbackVars,
    };
  }

  let sanitizedTestResults: ScriptTestResult[] | undefined;
  if (Array.isArray(record.testResults)) {
    const collected: ScriptTestResult[] = [];
    for (const rawTest of record.testResults) {
      if (collected.length >= SCRIPT_LIMITS.MAX_TEST_RESULTS_COUNT) break;
      if (!rawTest || typeof rawTest !== 'object' || Array.isArray(rawTest)) continue;
      const t = rawTest as Record<string, unknown>;
      if (typeof t.name !== 'string' || typeof t.passed !== 'boolean') continue;
      let errStr = typeof t.error === 'string' && t.error ? t.error : undefined;
      if (errStr && getUtf8ByteLength(errStr) > SCRIPT_LIMITS.MAX_TEST_RESULT_MESSAGE_BYTES) {
        errStr = truncateUtf8Bytes(errStr, SCRIPT_LIMITS.MAX_TEST_RESULT_MESSAGE_BYTES);
      }
      const durationMs =
        typeof t.durationMs === 'number' && Number.isFinite(t.durationMs) && t.durationMs >= 0
          ? Math.round(t.durationMs)
          : undefined;
      collected.push({
        name: t.name.slice(0, 512),
        passed: t.passed,
        ...(errStr ? { error: errStr } : {}),
        ...(durationMs !== undefined ? { durationMs } : {}),
      });
    }
    if (collected.length > 0) {
      sanitizedTestResults = collected;
    }
  }

  const hasNextRequest = Object.prototype.hasOwnProperty.call(record, 'nextRequest');
  let sanitizedNextRequest: string | null | undefined;
  if (hasNextRequest) {
    if (record.nextRequest === null) {
      sanitizedNextRequest = null;
    } else if (typeof record.nextRequest === 'string') {
      sanitizedNextRequest = record.nextRequest.slice(0, 512);
    }
  }

  const sanitizedLogs = sanitizeConsoleLogs(record.logs);
  const skipRequest = record.skipRequest === true ? true : undefined;

  if (!record.success) {
    let rawError = typeof record.error === 'string' ? record.error : 'Script execution failed.';
    if (getUtf8ByteLength(rawError) > 32768) {
      rawError = truncateUtf8Bytes(rawError, 32768);
    }
    return {
      success: false,
      error: rawError,
      environment: fallbackEnv,
      collectionVariables: fallbackCollectionVars,
      variables: fallbackVars,
      ...(sanitizedTestResults ? { testResults: sanitizedTestResults } : {}),
      ...(sanitizedLogs ? { logs: sanitizedLogs } : {}),
      ...(sanitizedNextRequest !== undefined ? { nextRequest: sanitizedNextRequest } : {}),
    };
  }

  // Reject malformed or array environment/variables maps
  if (!record.environment || typeof record.environment !== 'object' || Array.isArray(record.environment)) {
    return {
      success: false,
      error: 'Script result contains invalid environment format (must be a key-value object).',
      environment: fallbackEnv,
      collectionVariables: fallbackCollectionVars,
      variables: fallbackVars,
    };
  }

  if (
    record.collectionVariables !== undefined &&
    (!record.collectionVariables || typeof record.collectionVariables !== 'object' || Array.isArray(record.collectionVariables))
  ) {
    return {
      success: false,
      error: 'Script result contains invalid collectionVariables format (must be a key-value object).',
      environment: fallbackEnv,
      collectionVariables: fallbackCollectionVars,
      variables: fallbackVars,
    };
  }

  if (!record.variables || typeof record.variables !== 'object' || Array.isArray(record.variables)) {
    return {
      success: false,
      error: 'Script result contains invalid variables format (must be a key-value object).',
      environment: fallbackEnv,
      collectionVariables: fallbackCollectionVars,
      variables: fallbackVars,
    };
  }

  const sanitizedEnv: Record<string, string> = {};
  for (const [k, v] of Object.entries(record.environment as Record<string, unknown>)) {
    if (isForbiddenKey(k)) {
      return {
        success: false,
        error: `Script result returned forbidden key "${k}" in environment.`,
        environment: fallbackEnv,
        variables: fallbackVars,
      };
    }
    if (typeof v !== 'string') {
      return {
        success: false,
        error: `Environment key "${k}" has non-string value. Only string values are allowed.`,
        environment: fallbackEnv,
        variables: fallbackVars,
      };
    }
    sanitizedEnv[k] = v;
  }

  const sanitizedCollectionVars: Record<string, string> = {};
  if (record.collectionVariables !== undefined) {
    for (const [k, v] of Object.entries(record.collectionVariables as Record<string, unknown>)) {
      if (isForbiddenKey(k)) {
        return {
          success: false,
          error: `Script result returned forbidden key "${k}" in collectionVariables.`,
          environment: fallbackEnv,
          collectionVariables: fallbackCollectionVars,
          variables: fallbackVars,
        };
      }
      if (typeof v !== 'string') {
        return {
          success: false,
          error: `Collection variable key "${k}" has non-string value. Only string values are allowed.`,
          environment: fallbackEnv,
          collectionVariables: fallbackCollectionVars,
          variables: fallbackVars,
        };
      }
      sanitizedCollectionVars[k] = v;
    }
  } else {
    Object.assign(sanitizedCollectionVars, fallbackCollectionVars);
  }

  const sanitizedVars: Record<string, string> = {};
  for (const [k, v] of Object.entries(record.variables as Record<string, unknown>)) {
    if (isForbiddenKey(k)) {
      return {
        success: false,
        error: `Script result returned forbidden key "${k}" in variables.`,
        environment: fallbackEnv,
        collectionVariables: fallbackCollectionVars,
        variables: fallbackVars,
      };
    }
    if (typeof v !== 'string') {
      return {
        success: false,
        error: `Variable key "${k}" has non-string value. Only string values are allowed.`,
        environment: fallbackEnv,
        collectionVariables: fallbackCollectionVars,
        variables: fallbackVars,
      };
    }
    sanitizedVars[k] = v;
  }

  const envBytes = getUtf8ByteLength(JSON.stringify(sanitizedEnv));
  if (envBytes > SCRIPT_LIMITS.MAX_SERIALIZED_ENV_BYTES) {
    return {
      success: false,
      error: `Output environment size (${(envBytes / (1024 * 1024)).toFixed(2)} MiB) exceeded the 1 MiB limit.`,
      environment: fallbackEnv,
      collectionVariables: fallbackCollectionVars,
      variables: fallbackVars,
    };
  }

  const colVarsBytes = getUtf8ByteLength(JSON.stringify(sanitizedCollectionVars));
  if (colVarsBytes > SCRIPT_LIMITS.MAX_SERIALIZED_COLLECTION_VARS_BYTES) {
    return {
      success: false,
      error: `Output collectionVariables size (${(colVarsBytes / (1024 * 1024)).toFixed(2)} MiB) exceeded the 1 MiB limit.`,
      environment: fallbackEnv,
      collectionVariables: fallbackCollectionVars,
      variables: fallbackVars,
    };
  }

  const varsBytes = getUtf8ByteLength(JSON.stringify(sanitizedVars));
  if (varsBytes > SCRIPT_LIMITS.MAX_SERIALIZED_VARS_BYTES) {
    return {
      success: false,
      error: `Output variables size (${(varsBytes / (1024 * 1024)).toFixed(2)} MiB) exceeded the 1 MiB limit.`,
      environment: fallbackEnv,
      collectionVariables: fallbackCollectionVars,
      variables: fallbackVars,
    };
  }

  let sanitizedMutatedRequest: ScriptMutatedRequest | undefined;
  if (record.mutatedRequest && typeof record.mutatedRequest === 'object' && !Array.isArray(record.mutatedRequest)) {
    const mut = record.mutatedRequest as Record<string, unknown>;
    const queryParams: Array<{ key: string; value: string }> = [];
    if (Array.isArray(mut.queryParams)) {
      for (const q of mut.queryParams) {
        if (q && typeof q === 'object' && typeof q.key === 'string' && typeof q.value === 'string' && !isForbiddenKey(q.key)) {
          queryParams.push({ key: q.key, value: q.value });
        }
      }
    }
    const headers: Array<{ key: string; value: string }> = [];
    if (Array.isArray(mut.headers)) {
      for (const h of mut.headers) {
        if (h && typeof h === 'object' && typeof h.key === 'string' && typeof h.value === 'string' && !isForbiddenKey(h.key)) {
          headers.push({ key: h.key, value: h.value });
        }
      }
    }
    const rawMethod = typeof mut.method === 'string' ? mut.method.trim().toUpperCase() : '';
    const sanitizedMethod = VALID_SCRIPT_METHODS.has(rawMethod) ? rawMethod : undefined;
    const sanitizedBody = sanitizeMutatedRequestBody(mut.body);
    const sanitizedAuth = sanitizeScriptAuth(mut.auth);
    sanitizedMutatedRequest = {
      ...(sanitizedMethod ? { method: sanitizedMethod } : {}),
      url: typeof mut.url === 'string' ? mut.url : undefined,
      queryParams,
      headers,
      ...(sanitizedBody ? { body: sanitizedBody } : {}),
      ...(sanitizedAuth ? { auth: sanitizedAuth } : {}),
    };
  }

  let sanitizedCookieMutations: CookieMutation[] | undefined;
  if (Array.isArray(record.cookieMutations)) {
    const out: CookieMutation[] = [];
    for (const rawMut of record.cookieMutations) {
      if (out.length >= 200) break;
      if (!rawMut || typeof rawMut !== 'object' || Array.isArray(rawMut)) continue;
      const m = rawMut as Record<string, unknown>;
      if (m.op !== 'set' && m.op !== 'unset' && m.op !== 'clear') continue;
      const name = typeof m.name === 'string' && !isForbiddenKey(m.name) ? m.name : undefined;
      const url = typeof m.url === 'string' ? m.url.slice(0, 2048) : undefined;
      const domain = typeof m.domain === 'string' ? m.domain.slice(0, 255) : undefined;
      let cookieObj: Partial<CookieEntry> | undefined;
      if (m.cookie && typeof m.cookie === 'object' && !Array.isArray(m.cookie)) {
        const rawC = m.cookie as Record<string, unknown>;
        const cName = typeof rawC.name === 'string' && !isForbiddenKey(rawC.name) ? rawC.name : name;
        if (cName) {
          cookieObj = {
            name: cName,
            value: typeof rawC.value === 'string' ? rawC.value.slice(0, 8192) : String(rawC.value ?? ''),
            ...(typeof rawC.domain === 'string' ? { domain: rawC.domain.slice(0, 255) } : {}),
            ...(typeof rawC.path === 'string' ? { path: rawC.path.slice(0, 512) } : {}),
            ...(typeof rawC.expires === 'number' && Number.isFinite(rawC.expires) ? { expires: rawC.expires } : {}),
            ...(typeof rawC.httpOnly === 'boolean' ? { httpOnly: rawC.httpOnly } : {}),
            ...(typeof rawC.secure === 'boolean' ? { secure: rawC.secure } : {}),
            ...(typeof rawC.sameSite === 'string' ? { sameSite: rawC.sameSite as CookieEntry['sameSite'] } : {}),
          };
        }
      }
      out.push({
        op: m.op,
        ...(url ? { url } : {}),
        ...(domain ? { domain } : {}),
        ...(name ? { name } : {}),
        ...(cookieObj ? { cookie: cookieObj } : {}),
      });
    }
    if (out.length > 0) sanitizedCookieMutations = out;
  }

  return {
    success: true,
    environment: sanitizedEnv,
    collectionVariables: sanitizedCollectionVars,
    variables: sanitizedVars,
    ...(sanitizedMutatedRequest ? { mutatedRequest: sanitizedMutatedRequest } : {}),
    ...(sanitizedTestResults ? { testResults: sanitizedTestResults } : {}),
    ...(sanitizedLogs ? { logs: sanitizedLogs } : {}),
    ...(skipRequest ? { skipRequest: true } : {}),
    ...(sanitizedNextRequest !== undefined ? { nextRequest: sanitizedNextRequest } : {}),
    ...(sanitizedCookieMutations ? { cookieMutations: sanitizedCookieMutations } : {}),
  };
}
