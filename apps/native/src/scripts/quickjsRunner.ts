import { getQuickJS, QuickJSWASMModule, QuickJSHandle } from 'quickjs-emscripten';
import {
  ScriptInput,
  ScriptResult,
  ScriptSendRequestPayload,
  ScriptSendRequestResponse,
  SCRIPT_LIMITS,
  validateScriptInput,
  validateScriptOutput,
  getUtf8ByteLength,
} from '@airrest/common/protocol';
import type { ScriptSendRequestHandler } from '@airrest/common/platform';
import { CRYPTO_JS_SOURCE } from '@airrest/common/crypto';

let quickJsModulePromise: Promise<QuickJSWASMModule> | null = null;

const INTERNAL_SANDBOX_PARAMETERS = [
  'pm',
  'postman',
  'response',
  'responseBody',
  'responseCode',
  'responseTime',
  'responseHeaders',
  'tests',
] as const;

function describeInternalParameterRedefinition(errorMessage: string, script: string): string {
  if (!/(?:invalid redefinition of parameter name|(?:identifier|parameter).*?(?:already been declared|redeclared)|redeclaration)/i.test(errorMessage)) {
    return errorMessage;
  }

  for (const parameter of INTERNAL_SANDBOX_PARAMETERS) {
    const declarationPattern = new RegExp(`\\b(?:const|let|class|function)\\s+${parameter}\\b`);
    if (declarationPattern.test(script)) {
      return `${errorMessage}\n\nParameter '${parameter}' is already used by the internal sandbox. Rename your local variable; for example, use 'responseJson' instead of 'response'.`;
    }
  }

  return errorMessage;
}

export function getCachedQuickJS(): Promise<QuickJSWASMModule> {
  if (!quickJsModulePromise) {
    quickJsModulePromise = getQuickJS().catch((err) => {
      quickJsModulePromise = null;
      throw err;
    });
  }
  return quickJsModulePromise;
}

/**
 * Runs a script in a completely fresh, isolated QuickJS WASM runtime and context.
 * Enforces resource bounds, execution timeouts, safe console stubs,
 * captured serialization primitives, and boundary output validation.
 */
export async function runQuickJsGuest(
  input: ScriptInput,
  options?: {
    timeoutMs?: number;
    asyncTimeoutMs?: number;
    signal?: AbortSignal;
    onEvalStart?: () => void;
    sendRequest?: ScriptSendRequestHandler;
  }
): Promise<ScriptResult> {
  // 1. Validate input limits before spending WASM resources
  const inputValidation = validateScriptInput(input);
  if (!inputValidation.valid) {
    return {
      success: false,
      error: inputValidation.error || 'Input validation failed.',
      environment: { ...(input.environment || {}) },
      variables: { ...(input.variables || {}) },
    };
  }

  if (!input.script) {
    return {
      success: true,
      environment: { ...(input.environment || {}) },
      variables: { ...(input.variables || {}) },
    };
  }

  if (options?.signal?.aborted) {
    return {
      success: false,
      error: 'Script execution was aborted before evaluation.',
      environment: { ...(input.environment || {}) },
      variables: { ...(input.variables || {}) },
    };
  }

  const timeoutMs = options?.timeoutMs ?? SCRIPT_LIMITS.DEFAULT_TIMEOUT_MS;
  const asyncTimeoutMs = options?.asyncTimeoutMs ?? SCRIPT_LIMITS.DEFAULT_ASYNC_TIMEOUT_MS;
  const asyncDeadline = Date.now() + Math.max(timeoutMs, asyncTimeoutMs);
  const qjs = await getCachedQuickJS();
  const runtime = qjs.newRuntime();

  // Resource budgets: 64 MiB memory limit, 512 KiB max stack
  runtime.setMemoryLimit(SCRIPT_LIMITS.MAX_HEAP_BYTES);
  runtime.setMaxStackSize(SCRIPT_LIMITS.MAX_STACK_BYTES);

  // Execution deadline interrupt
  let deadline = Date.now() + timeoutMs;
  let timedOut = false;
  let abortedBySignal = false;
  runtime.setInterruptHandler(() => {
    if (options?.signal?.aborted) {
      abortedBySignal = true;
      return true;
    }
    if (Date.now() > deadline) {
      timedOut = true;
      return true;
    }
    return false;
  });

  const context = runtime.newContext();
  let errorFormatterFn: QuickJSHandle | null = null;

  try {
    // Guest preamble sets up safe environment and captures pristine primitives
    const guestPreamble = `
      (function() {
        // Capture pristine global primitives before user script runs
        const _Reflect_apply = Reflect.apply;
        const _JSON_stringify = JSON.stringify;
        const _JSON_parse = JSON.parse;
        const _Object_assign = Object.assign;
        const _Object_keys = Object.keys;
        const _Object_create = Object.create;
        const _Object_freeze = Object.freeze;
        const _Object_defineProperty = Object.defineProperty;
        const _Object_prototype_hasOwnProperty = Object.prototype.hasOwnProperty;
        const _Object_getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
        const _Array_isArray = Array.isArray;
        const _Promise = Promise;
        const _AsyncFunction = Object.getPrototypeOf(async function() {}).constructor;
        const _RegExp = RegExp;
        const _Date = Date;
        const _String = String;
        const _Number_isNaN = Number.isNaN;
        const _String_prototype_charCodeAt = String.prototype.charCodeAt;
        const _String_prototype_slice = String.prototype.slice;
        const _String_prototype_toLowerCase = String.prototype.toLowerCase;
        const _String_prototype_toUpperCase = String.prototype.toUpperCase;
        const _String_prototype_trim = String.prototype.trim;
        const _Math_max = Math.max;
        const _Math_floor = Math.floor;
        const _Math_random = Math.random;

        // Stub console to prevent ReferenceError while avoiding unvetted host output
        const _noop = function() {};
        globalThis.console = {
          log: _noop,
          info: _noop,
          warn: _noop,
          error: _noop,
          debug: _noop
        };

        function isForbiddenKey(k) {
          return k === '__proto__' || k === 'constructor' || k === 'prototype';
        }

        function _normalizeGuestError(err) {
          try {
            if (typeof err === 'string') {
              return err;
            }
            if (err && typeof err === 'object') {
              try {
                const desc = _Reflect_apply(_Object_getOwnPropertyDescriptor, Object, [err, 'message']);
                if (desc && typeof desc.value === 'string') {
                  return desc.value;
                }
              } catch {}
              try {
                if (typeof err.message === 'string') {
                  return err.message;
                }
              } catch {
                return 'Script execution threw an error with an unreadable message.';
              }
              try {
                return _String(err);
              } catch {
                return 'Script execution threw an uncoercible error object.';
              }
            }
            try {
              return _String(err);
            } catch {
              return 'Script execution threw an uncoercible value.';
            }
          } catch {
            return 'Script execution failed.';
          }
        }

        function _getUtf8ByteLength(str) {
          if (!str) return 0;
          let bytes = 0;
          const len = str.length;
          for (let i = 0; i < len; i++) {
            const code = _Reflect_apply(_String_prototype_charCodeAt, str, [i]);
            if (code <= 0x7f) {
              bytes += 1;
            } else if (code <= 0x7ff) {
              bytes += 2;
            } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < len) {
              const next = _Reflect_apply(_String_prototype_charCodeAt, str, [i + 1]);
              if (next >= 0xdc00 && next <= 0xdfff) {
                bytes += 4;
                i++;
              } else {
                bytes += 3;
              }
            } else {
              bytes += 3;
            }
          }
          return bytes;
        }

        function _truncateUtf8(str, maxBytes) {
          if (_getUtf8ByteLength(str) <= maxBytes) return str;
          const suffix = '... (truncated)';
          const suffixBytes = _getUtf8ByteLength(suffix);
          const targetBytes = _Math_max(0, maxBytes - suffixBytes);
          let currentBytes = 0;
          let cutIndex = 0;
          const len = str.length;
          for (let i = 0; i < len; i++) {
            const code = _Reflect_apply(_String_prototype_charCodeAt, str, [i]);
            let charBytes = 1;
            let isSurrogatePair = false;
            if (code > 0x7f) {
              if (code <= 0x7ff) {
                charBytes = 2;
              } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < len) {
                const next = _Reflect_apply(_String_prototype_charCodeAt, str, [i + 1]);
                if (next >= 0xdc00 && next <= 0xdfff) {
                  charBytes = 4;
                  isSurrogatePair = true;
                } else {
                  charBytes = 3;
                }
              } else {
                charBytes = 3;
              }
            }
            if (currentBytes + charBytes > targetBytes) break;
            currentBytes += charBytes;
            cutIndex = isSurrogatePair ? i + 2 : i + 1;
            if (isSurrogatePair) i++;
          }
          return _Reflect_apply(_String_prototype_slice, str, [0, cutIndex]) + suffix;
        }

        // Safe map serialization that NEVER evaluates guest toJSON, join, push or prototype hooks
        function safeSerializeMap(map) {
          if (!map || typeof map !== 'object' || _Array_isArray(map)) {
            return '{}';
          }
          const keys = _Object_keys(map);
          let result = '{';
          let first = true;
          for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if (isForbiddenKey(k)) continue;
            const v = _String(map[k]);
            if (!first) {
              result += ',';
            }
            result += _JSON_stringify(_String(k)) + ':' + _JSON_stringify(v);
            first = false;
          }
          result += '}';
          return result;
        }

        function safeSerializeMutatedReq(mut) {
          if (!mut || typeof mut !== 'object') return 'null';
          const methodField = typeof mut.method === 'string' && mut.method
            ? '"method":' + _JSON_stringify(_String(mut.method)) + ','
            : '';
          const urlJson = _JSON_stringify(_String(mut.url || ''));
          const qList = _Array_isArray(mut.queryParams) ? mut.queryParams : [];
          let qJson = '[';
          for (let i = 0; i < qList.length; i++) {
            if (i > 0) qJson += ',';
            const item = qList[i];
            const k = item && item.key !== undefined ? _String(item.key) : '';
            const v = item && item.value !== undefined ? _String(item.value) : '';
            qJson += '{"key":' + _JSON_stringify(k) + ',"value":' + _JSON_stringify(v) + '}';
          }
          qJson += ']';

          const hList = _Array_isArray(mut.headers) ? mut.headers : [];
          let hJson = '[';
          for (let i = 0; i < hList.length; i++) {
            if (i > 0) hJson += ',';
            const item = hList[i];
            const k = item && item.key !== undefined ? _String(item.key) : '';
            const v = item && item.value !== undefined ? _String(item.value) : '';
            hJson += '{"key":' + _JSON_stringify(k) + ',"value":' + _JSON_stringify(v) + '}';
          }
          hJson += ']';

          let bodyJson = '';
          if (mut.body && typeof mut.body === 'object') {
            let bParts = '';
            let bFirst = true;
            if (typeof mut.body.mode === 'string') {
              bParts += '"mode":' + _JSON_stringify(_String(mut.body.mode));
              bFirst = false;
            }
            if (typeof mut.body.raw === 'string') {
              bParts += (bFirst ? '' : ',') + '"raw":' + _JSON_stringify(_String(mut.body.raw));
              bFirst = false;
            }
            if (_Array_isArray(mut.body.urlencoded)) {
              let uArr = '[';
              for (let i = 0; i < mut.body.urlencoded.length; i++) {
                if (i > 0) uArr += ',';
                const u = mut.body.urlencoded[i];
                const k = u && u.key !== undefined ? _String(u.key) : '';
                const v = u && u.value !== undefined ? _String(u.value) : '';
                uArr += '{"key":' + _JSON_stringify(k) + ',"value":' + _JSON_stringify(v) + '}';
              }
              uArr += ']';
              bParts += (bFirst ? '' : ',') + '"urlencoded":' + uArr;
            }
            if (bParts) {
              bodyJson = ',"body":{' + bParts + '}';
            }
          }

          let authJson = '';
          if (mut.auth && typeof mut.auth === 'object' && typeof mut.auth.type === 'string') {
            const aType = _JSON_stringify(_String(mut.auth.type));
            if (mut.auth.params && typeof mut.auth.params === 'object') {
              authJson = ',"auth":{"type":' + aType + ',"params":' + safeSerializeMap(mut.auth.params) + '}';
            } else {
              authJson = ',"auth":{"type":' + aType + '}';
            }
          }

          return '{' + methodField + '"url":' + urlJson + ',"queryParams":' + qJson + ',"headers":' + hJson + bodyJson + authJson + '}';
        }

        function safeSerializeLogs(list) {
          if (!_Array_isArray(list) || list.length === 0) return 'null';
          const count = list.length > 100 ? 100 : list.length;
          let out = '[';
          for (let i = 0; i < count; i++) {
            if (i > 0) out += ',';
            const entry = list[i] || {};
            const levelStr = _JSON_stringify(_String(entry.level || 'log'));
            let msgStr = _String(entry.message ?? '');
            if (_getUtf8ByteLength(msgStr) > 16384) {
              msgStr = _truncateUtf8(msgStr, 16384);
            }
            const ts = typeof entry.timestamp === 'number' && Number.isFinite(entry.timestamp) ? Math.round(entry.timestamp) : 0;
            out += '{"level":' + levelStr + ',"message":' + _JSON_stringify(msgStr) + ',"timestamp":' + _String(ts) + '}';
          }
          out += ']';
          return out;
        }

        function safeSerializeTestResults(list) {
          if (!_Array_isArray(list) || list.length === 0) return 'null';
          const count = list.length > 250 ? 250 : list.length;
          let out = '[';
          for (let i = 0; i < count; i++) {
            if (i > 0) out += ',';
            const t = list[i] || {};
            const nameStr = _String(t.name || 'Unnamed Test');
            const passedBool = t.passed === true ? 'true' : 'false';
            let itemJson = '{"name":' + _JSON_stringify(nameStr) + ',"passed":' + passedBool;
            if (typeof t.error === 'string' && t.error) {
              let errStr = t.error;
              if (_getUtf8ByteLength(errStr) > 4096) {
                errStr = _truncateUtf8(errStr, 4096);
              }
              itemJson += ',"error":' + _JSON_stringify(errStr);
            }
            if (typeof t.durationMs === 'number' && t.durationMs >= 0) {
              itemJson += ',"durationMs":' + _String(Math.round(t.durationMs));
            }
            itemJson += '}';
            out += itemJson;
          }
          out += ']';
          return out;
        }

        function safeSerializeCookieMutations(list) {
          if (!_Array_isArray(list) || list.length === 0) return 'null';
          const count = list.length > 200 ? 200 : list.length;
          let out = '[';
          for (let i = 0; i < count; i++) {
            if (i > 0) out += ',';
            const m = list[i] || {};
            const opStr = _JSON_stringify(_String(m.op || 'set'));
            let item = '{"op":' + opStr;
            if (typeof m.url === 'string' && m.url) item += ',"url":' + _JSON_stringify(m.url);
            if (typeof m.domain === 'string' && m.domain) item += ',"domain":' + _JSON_stringify(m.domain);
            if (typeof m.name === 'string' && m.name) item += ',"name":' + _JSON_stringify(m.name);
            if (m.cookie && typeof m.cookie === 'object') {
              const c = m.cookie;
              item += ',"cookie":{"name":' + _JSON_stringify(_String(c.name || m.name || '')) + ',"value":' + _JSON_stringify(_String(c.value ?? ''));
              if (typeof c.domain === 'string' && c.domain) item += ',"domain":' + _JSON_stringify(c.domain);
              if (typeof c.path === 'string' && c.path) item += ',"path":' + _JSON_stringify(c.path);
              if (typeof c.expires === 'number' && Number.isFinite(c.expires)) item += ',"expires":' + _String(c.expires);
              if (typeof c.httpOnly === 'boolean') item += ',"httpOnly":' + (c.httpOnly ? 'true' : 'false');
              if (typeof c.secure === 'boolean') item += ',"secure":' + (c.secure ? 'true' : 'false');
              if (typeof c.sameSite === 'string' && c.sameSite) item += ',"sameSite":' + _JSON_stringify(c.sameSite);
              item += '}';
            }
            item += '}';
            out += item;
          }
          out += ']';
          return out;
        }

        // Safe envelope serialization that operates entirely on primitive strings
        function safeSerializeEnvelope(success, error, env, colVars, vars, mutatedReq, testResults, hasNextReq, nextReqVal, cookieMuts, logs, skipReq) {
          const envJson = safeSerializeMap(env);
          const colVarsJson = safeSerializeMap(colVars);
          const varsJson = safeSerializeMap(vars);

          if (_getUtf8ByteLength(envJson) > 1048576 || _getUtf8ByteLength(colVarsJson) > 1048576 || _getUtf8ByteLength(varsJson) > 1048576) {
            return '{"success":false,"error":"Output environment, collectionVariables, or variables exceeded 1 MiB boundary","environment":{},"collectionVariables":{},"variables":{}}';
          }

          const mutJson = safeSerializeMutatedReq(mutatedReq);
          const testsJson = safeSerializeTestResults(testResults);
          const testsField = testsJson !== 'null' ? ',"testResults":' + testsJson : '';
          const logsJson = safeSerializeLogs(logs);
          const logsField = logsJson !== 'null' ? ',"logs":' + logsJson : '';
          const skipField = skipReq === true ? ',"skipRequest":true' : '';
          const nextReqField = hasNextReq
            ? ',"nextRequest":' + (nextReqVal === null ? 'null' : _JSON_stringify(_String(nextReqVal)))
            : '';
          const mutsJson = safeSerializeCookieMutations(cookieMuts);
          const cookieMutsField = mutsJson !== 'null' ? ',"cookieMutations":' + mutsJson : '';

          if (success) {
            return '{"success":true,"environment":' + envJson + ',"collectionVariables":' + colVarsJson + ',"variables":' + varsJson + ',"mutatedRequest":' + mutJson + testsField + logsField + skipField + nextReqField + cookieMutsField + '}';
          } else {
            let errStr = _String(error || '');
            if (_getUtf8ByteLength(errStr) > 32768) {
              errStr = _truncateUtf8(errStr, 32768);
            }
            return '{"success":false,"error":' + _JSON_stringify(errStr) + ',"environment":' + envJson + ',"collectionVariables":' + colVarsJson + ',"variables":' + varsJson + testsField + logsField + nextReqField + cookieMutsField + '}';
          }
        }

        function createPmRequest(rawReq) {
          if (!rawReq || typeof rawReq !== 'object') return undefined;

          const rawUrl = typeof rawReq.url === 'string' ? rawReq.url : '';
          const hashIdx = rawUrl.indexOf('#');
          const urlWithoutHash = hashIdx >= 0 ? rawUrl.substring(0, hashIdx) : rawUrl;
          const qIdx = urlWithoutHash.indexOf('?');
          const baseUrl = qIdx >= 0 ? urlWithoutHash.substring(0, qIdx) : urlWithoutHash;

          const queryList = [];

          if (qIdx >= 0) {
            const qStr = urlWithoutHash.substring(qIdx + 1);
            if (_Reflect_apply(_String_prototype_trim, qStr, [])) {
              const pairs = qStr.split('&');
              for (let i = 0; i < pairs.length; i++) {
                const pair = pairs[i];
                if (!pair) continue;
                const eq = pair.indexOf('=');
                const k = eq >= 0 ? pair.substring(0, eq) : pair;
                const v = eq >= 0 ? pair.substring(eq + 1) : '';
                if (k || v) {
                  queryList.push({ key: k, value: v });
                }
              }
            }
          }

          if (_Array_isArray(rawReq.params)) {
            for (let i = 0; i < rawReq.params.length; i++) {
              const p = rawReq.params[i];
              if (p && p.enabled !== false && typeof p.key === 'string') {
                const k = _Reflect_apply(_String_prototype_trim, p.key, []);
                const v = p.value !== undefined ? _String(p.value) : '';
                if (k !== '' || _Reflect_apply(_String_prototype_trim, v, []) !== '') {
                  let exists = false;
                  for (let j = 0; j < queryList.length; j++) {
                    if (queryList[j].key === k) {
                      exists = true;
                      break;
                    }
                  }
                  if (!exists) {
                    queryList.push({ key: k, value: v });
                  }
                }
              }
            }
          }

          const headerList = [];
          if (_Array_isArray(rawReq.headers)) {
            for (let i = 0; i < rawReq.headers.length; i++) {
              const h = rawReq.headers[i];
              if (h && h.enabled !== false && typeof h.key === 'string') {
                const k = _Reflect_apply(_String_prototype_trim, h.key, []);
                if (k !== '') {
                  headerList.push({ key: k, value: h.value !== undefined ? _String(h.value) : '' });
                }
              }
            }
          } else if (rawReq.headers && typeof rawReq.headers === 'object') {
            const hKeys = _Object_keys(rawReq.headers);
            for (let i = 0; i < hKeys.length; i++) {
              const k = hKeys[i];
              if (typeof k === 'string') {
                const trimmedK = _Reflect_apply(_String_prototype_trim, k, []);
                if (trimmedK !== '') {
                  headerList.push({ key: trimmedK, value: _String(rawReq.headers[k] ?? '') });
                }
              }
            }
          }

          const VALID_METHODS = { GET: 1, POST: 1, PUT: 1, PATCH: 1, DELETE: 1, HEAD: 1, OPTIONS: 1 };
          let requestMethod = typeof rawReq.method === 'string' && rawReq.method
            ? _Reflect_apply(_String_prototype_toUpperCase, _Reflect_apply(_String_prototype_trim, rawReq.method, []), [])
            : 'GET';
          let methodMutated = false;

          const rawBodyObj = rawReq.body || {};
          let bodyModeState = _String(rawBodyObj.mode || 'none');
          let rawBodyState = _String(rawBodyObj.raw || '');
          let bodyMutated = false;
          let urlencodedMutated = false;

          const urlencodedList = [];
          if (_Array_isArray(rawBodyObj.urlencoded)) {
            for (let i = 0; i < rawBodyObj.urlencoded.length; i++) {
              const u = rawBodyObj.urlencoded[i];
              if (u && u.enabled !== false && typeof u.key === 'string' && !isForbiddenKey(u.key)) {
                urlencodedList.push({ key: u.key, value: _String(u.value ?? '') });
              }
            }
          }

          const query = {
            get: function(k) {
              for (let i = 0; i < queryList.length; i++) {
                if (queryList[i].key === k) return queryList[i].value;
              }
              return undefined;
            },
            set: function(k, v) {
              if (isForbiddenKey(k)) return;
              for (let i = 0; i < queryList.length; i++) {
                if (queryList[i].key === k) {
                  queryList[i].value = _String(v ?? '');
                  return;
                }
              }
              queryList.push({ key: _String(k), value: _String(v ?? '') });
            },
            upsert: function(param) {
              if (!param || typeof param !== 'object') return;
              const k = _String(param.key || '');
              if (!k || isForbiddenKey(k)) return;
              const v = _String(param.value ?? '');
              for (let i = 0; i < queryList.length; i++) {
                if (queryList[i].key === k) {
                  queryList[i].value = v;
                  return;
                }
              }
              queryList.push({ key: k, value: v });
            },
            add: function(param) {
              if (!param) return;
              if (typeof param === 'string') {
                const eq = param.indexOf('=');
                const k = eq >= 0 ? param.substring(0, eq) : param;
                const v = eq >= 0 ? param.substring(eq + 1) : '';
                if (k && !isForbiddenKey(k)) {
                  queryList.push({ key: k, value: v });
                }
              } else if (typeof param === 'object') {
                const k = _String(param.key || '');
                if (k && !isForbiddenKey(k)) {
                  queryList.push({ key: k, value: _String(param.value ?? '') });
                }
              }
            },
            remove: function(k) {
              for (let i = queryList.length - 1; i >= 0; i--) {
                if (queryList[i].key === k) {
                  queryList.splice(i, 1);
                }
              }
            },
            has: function(k) {
              for (let i = 0; i < queryList.length; i++) {
                if (queryList[i].key === k) return true;
              }
              return false;
            },
            all: function() {
              const res = [];
              for (let i = 0; i < queryList.length; i++) {
                res.push({ key: queryList[i].key, value: queryList[i].value });
              }
              return res;
            },
            count: function() {
              return queryList.length;
            },
            clear: function() {
              queryList.length = 0;
            },
            toString: function() {
              let res = '';
              for (let i = 0; i < queryList.length; i++) {
                if (i > 0) res += '&';
                const item = queryList[i];
                res += item.value !== '' ? item.key + '=' + item.value : item.key;
              }
              return res;
            },
            getQueryString: function() {
              return this.toString();
            }
          };

          const headers = {
            get: function(k) {
              if (!k) return undefined;
              const target = _Reflect_apply(_String_prototype_toLowerCase, _String(k), []);
              for (let i = 0; i < headerList.length; i++) {
                if (_Reflect_apply(_String_prototype_toLowerCase, headerList[i].key, []) === target) {
                  return headerList[i].value;
                }
              }
              return undefined;
            },
            set: function(k, v) {
              if (!k || isForbiddenKey(k)) return;
              const target = _Reflect_apply(_String_prototype_toLowerCase, _String(k), []);
              for (let i = 0; i < headerList.length; i++) {
                if (_Reflect_apply(_String_prototype_toLowerCase, headerList[i].key, []) === target) {
                  headerList[i].value = _String(v ?? '');
                  return;
                }
              }
              headerList.push({ key: _String(k), value: _String(v ?? '') });
            },
            upsert: function(header) {
              if (!header || typeof header !== 'object') return;
              const k = _String(header.key || '');
              if (!k || isForbiddenKey(k)) return;
              const target = _Reflect_apply(_String_prototype_toLowerCase, k, []);
              const v = _String(header.value ?? '');
              for (let i = 0; i < headerList.length; i++) {
                if (_Reflect_apply(_String_prototype_toLowerCase, headerList[i].key, []) === target) {
                  headerList[i].key = k;
                  headerList[i].value = v;
                  return;
                }
              }
              headerList.push({ key: k, value: v });
            },
            add: function(header) {
              if (!header || typeof header !== 'object') return;
              const k = _String(header.key || '');
              if (!k || isForbiddenKey(k)) return;
              headerList.push({ key: k, value: _String(header.value ?? '') });
            },
            remove: function(k) {
              if (!k) return;
              const target = _Reflect_apply(_String_prototype_toLowerCase, _String(k), []);
              for (let i = headerList.length - 1; i >= 0; i--) {
                if (_Reflect_apply(_String_prototype_toLowerCase, headerList[i].key, []) === target) {
                  headerList.splice(i, 1);
                }
              }
            },
            has: function(k) {
              if (!k) return false;
              const target = _Reflect_apply(_String_prototype_toLowerCase, _String(k), []);
              for (let i = 0; i < headerList.length; i++) {
                if (_Reflect_apply(_String_prototype_toLowerCase, headerList[i].key, []) === target) {
                  return true;
                }
              }
              return false;
            },
            all: function() {
              const res = [];
              for (let i = 0; i < headerList.length; i++) {
                res.push({ key: headerList[i].key, value: headerList[i].value });
              }
              return res;
            },
            count: function() {
              return headerList.length;
            },
            clear: function() {
              headerList.length = 0;
            },
            toObject: function() {
              const obj = {};
              for (let i = 0; i < headerList.length; i++) {
                obj[headerList[i].key] = headerList[i].value;
              }
              return obj;
            }
          };

          let protocol = '';
          let host = [];
          let path = [];
          const protoIdx = baseUrl.indexOf('://');
          let afterProto = baseUrl;
          if (protoIdx > 0) {
            protocol = _Reflect_apply(_String_prototype_toLowerCase, baseUrl.substring(0, protoIdx), []);
            afterProto = baseUrl.substring(protoIdx + 3);
          }
          const firstSlash = afterProto.indexOf('/');
          let hostPart = '';
          let pathPart = '';
          if (firstSlash >= 0) {
            hostPart = afterProto.substring(0, firstSlash);
            pathPart = afterProto.substring(firstSlash + 1);
          } else {
            hostPart = afterProto;
          }
          if (hostPart) {
            const rawParts = hostPart.split('.');
            for (let i = 0; i < rawParts.length; i++) {
              if (rawParts[i]) host.push(rawParts[i]);
            }
          }
          if (pathPart) {
            const rawParts = pathPart.split('/');
            for (let i = 0; i < rawParts.length; i++) {
              if (rawParts[i]) path.push(rawParts[i]);
            }
          }

          const url = {
            protocol: protocol,
            host: host,
            path: path,
            query: query,
            toString: function() {
              const qs = query.toString();
              return qs ? baseUrl + '?' + qs : baseUrl;
            },
            getQueryString: function() {
              return query.toString();
            },
            addQueryParams: function(params) {
              if (_Array_isArray(params)) {
                for (let i = 0; i < params.length; i++) {
                  query.add(params[i]);
                }
              } else if (typeof params === 'string') {
                query.add(params);
              }
            },
            removeQueryParams: function(params) {
              if (_Array_isArray(params)) {
                for (let i = 0; i < params.length; i++) {
                  query.remove(params[i]);
                }
              } else if (typeof params === 'string') {
                query.remove(params);
              }
            }
          };

          const urlencodedApi = {
            all: function() {
              const res = [];
              for (let i = 0; i < urlencodedList.length; i++) {
                res.push({ key: urlencodedList[i].key, value: urlencodedList[i].value });
              }
              return res;
            },
            get: function(k) {
              for (let i = 0; i < urlencodedList.length; i++) {
                if (urlencodedList[i].key === k) return urlencodedList[i].value;
              }
              return undefined;
            },
            has: function(k) {
              for (let i = 0; i < urlencodedList.length; i++) {
                if (urlencodedList[i].key === k) return true;
              }
              return false;
            },
            set: function(k, v) {
              if (!k || isForbiddenKey(k)) return;
              const keyStr = _String(k);
              const valStr = _String(v ?? '');
              bodyMutated = true;
              urlencodedMutated = true;
              for (let i = 0; i < urlencodedList.length; i++) {
                if (urlencodedList[i].key === keyStr) {
                  urlencodedList[i].value = valStr;
                  return;
                }
              }
              urlencodedList.push({ key: keyStr, value: valStr });
            },
            upsert: function(item) {
              if (!item || typeof item !== 'object') return;
              urlencodedApi.set(item.key, item.value);
            },
            add: function(item) {
              if (!item) return;
              bodyMutated = true;
              urlencodedMutated = true;
              if (typeof item === 'string') {
                const eq = item.indexOf('=');
                const k = eq >= 0 ? item.substring(0, eq) : item;
                const v = eq >= 0 ? item.substring(eq + 1) : '';
                if (k && !isForbiddenKey(k)) urlencodedList.push({ key: k, value: v });
              } else if (typeof item === 'object') {
                const k = _String(item.key || '');
                if (k && !isForbiddenKey(k)) urlencodedList.push({ key: k, value: _String(item.value ?? '') });
              }
            },
            remove: function(k) {
              bodyMutated = true;
              urlencodedMutated = true;
              for (let i = urlencodedList.length - 1; i >= 0; i--) {
                if (urlencodedList[i].key === k) urlencodedList.splice(i, 1);
              }
            },
            clear: function() {
              urlencodedList.length = 0;
              bodyMutated = true;
              urlencodedMutated = true;
            },
            toString: function() {
              const parts = [];
              for (let i = 0; i < urlencodedList.length; i++) {
                parts.push(encodeURIComponent(urlencodedList[i].key) + '=' + encodeURIComponent(urlencodedList[i].value));
              }
              return parts.join('&');
            }
          };

          const body = {
            urlencoded: urlencodedApi,
            formdata: {
              all: function() { return _Array_isArray(rawBodyObj.formdata) ? rawBodyObj.formdata : []; }
            },
            update: function(val) {
              bodyMutated = true;
              if (typeof val === 'string') {
                rawBodyState = val;
                if (bodyModeState === 'none' || bodyModeState === 'urlencoded' || bodyModeState === 'x-www-form-urlencoded') {
                  bodyModeState = 'raw';
                }
                return body;
              }
              if (val && typeof val === 'object') {
                if (typeof val.mode === 'string' && _Reflect_apply(_String_prototype_trim, val.mode, [])) {
                  bodyModeState = _Reflect_apply(_String_prototype_toLowerCase, _Reflect_apply(_String_prototype_trim, val.mode, []), []);
                }
                if (val.raw !== undefined) {
                  rawBodyState = typeof val.raw === 'string' ? val.raw : _JSON_stringify(val.raw);
                }
                if (_Array_isArray(val.urlencoded)) {
                  urlencodedList.length = 0;
                  for (let i = 0; i < val.urlencoded.length; i++) {
                    const u = val.urlencoded[i];
                    if (u && typeof u.key === 'string' && !isForbiddenKey(u.key)) {
                      urlencodedList.push({ key: u.key, value: _String(u.value ?? '') });
                    }
                  }
                  urlencodedMutated = true;
                  if (typeof val.mode !== 'string') {
                    bodyModeState = 'urlencoded';
                  }
                }
              }
              return body;
            },
            toString: function() {
              if (bodyModeState === 'urlencoded' || bodyModeState === 'x-www-form-urlencoded') {
                return urlencodedApi.toString();
              }
              return rawBodyState;
            }
          };
          _Object_defineProperty(body, 'mode', {
            enumerable: true,
            configurable: true,
            get: function() { return bodyModeState; },
            set: function(v) {
              if (typeof v === 'string' && _Reflect_apply(_String_prototype_trim, v, [])) {
                bodyModeState = _Reflect_apply(_String_prototype_toLowerCase, _Reflect_apply(_String_prototype_trim, v, []), []);
                bodyMutated = true;
              }
            }
          });
          _Object_defineProperty(body, 'raw', {
            enumerable: true,
            configurable: true,
            get: function() { return rawBodyState; },
            set: function(v) {
              rawBodyState = typeof v === 'string' ? v : _String(v ?? '');
              if (bodyModeState === 'none') {
                bodyModeState = 'raw';
              }
              bodyMutated = true;
            }
          });

          const VALID_AUTH_TYPES = {
            none: true,
            noauth: true,
            bearer: true,
            basic: true,
            apikey: true,
            oauth2: true,
            oauth1: true,
            awsv4: true,
            jwt: true,
            digest: true,
            hawk: true,
            edgegrid: true,
            asap: true,
            ntlm: true
          };

          function normalizeAuthType(t) {
            const s = typeof t === 'string'
              ? _Reflect_apply(_String_prototype_toLowerCase, _Reflect_apply(_String_prototype_trim, t, []), [])
              : '';
            if (!VALID_AUTH_TYPES[s]) return 'none';
            return s === 'noauth' ? 'none' : s;
          }

          function normalizeAuthParamsInput(input) {
            const out = _Object_create(null);
            if (!input) return out;
            if (_Array_isArray(input)) {
              for (let i = 0; i < input.length; i++) {
                const entry = input[i];
                if (entry && typeof entry === 'object' && typeof entry.key === 'string' && !isForbiddenKey(entry.key)) {
                  if (entry.value !== undefined && entry.value !== null) {
                    out[entry.key] = _String(entry.value);
                  }
                }
              }
            } else if (typeof input === 'object') {
              const keys = _Object_keys(input);
              for (let i = 0; i < keys.length; i++) {
                const k = keys[i];
                if (!isForbiddenKey(k) && input[k] !== undefined && input[k] !== null) {
                  out[k] = _String(input[k]);
                }
              }
            }
            return out;
          }

          function toPlainMap(src) {
            const out = {};
            const keys = _Object_keys(src);
            for (let i = 0; i < keys.length; i++) {
              const k = keys[i];
              if (!isForbiddenKey(k)) out[k] = src[k];
            }
            return out;
          }

          const authState = {
            type: rawReq.auth && typeof rawReq.auth === 'object' ? normalizeAuthType(rawReq.auth.type) : 'none',
            params: rawReq.auth && typeof rawReq.auth === 'object' ? normalizeAuthParamsInput(rawReq.auth.params) : _Object_create(null),
            mutated: false
          };

          const authParamsApi = {
            get: function(k) {
              return _Reflect_apply(_Object_prototype_hasOwnProperty, authState.params, [k]) ? authState.params[k] : undefined;
            },
            has: function(k) {
              return _Reflect_apply(_Object_prototype_hasOwnProperty, authState.params, [k]);
            },
            toObject: function() {
              return toPlainMap(authState.params);
            },
            all: function() {
              const keys = _Object_keys(authState.params);
              const list = [];
              for (let i = 0; i < keys.length; i++) {
                list.push({ key: keys[i], value: authState.params[keys[i]] });
              }
              return list;
            },
            each: function(cb) {
              if (typeof cb !== 'function') return;
              const keys = _Object_keys(authState.params);
              for (let i = 0; i < keys.length; i++) {
                cb({ key: keys[i], value: authState.params[keys[i]] });
              }
            },
            upsert: function(item) {
              if (!item || typeof item !== 'object') return;
              const k = _String(item.key || '');
              if (!k || isForbiddenKey(k)) return;
              authState.params[k] = _String(item.value ?? '');
              authState.mutated = true;
            },
            remove: function(k) {
              if (isForbiddenKey(k)) return;
              if (_Reflect_apply(_Object_prototype_hasOwnProperty, authState.params, [k])) {
                delete authState.params[k];
                authState.mutated = true;
              }
            },
            clear: function() {
              authState.params = _Object_create(null);
              authState.mutated = true;
            }
          };

          const auth = {
            parameters: function() { return authParamsApi; },
            toObject: function() {
              const out = toPlainMap(authState.params);
              out.type = authState.type;
              return out;
            },
            use: function(type, params) {
              authState.type = normalizeAuthType(type);
              authState.params = normalizeAuthParamsInput(params);
              authState.mutated = true;
              return auth;
            },
            update: function(params) {
              const incoming = normalizeAuthParamsInput(params);
              const keys = _Object_keys(incoming);
              for (let i = 0; i < keys.length; i++) {
                authState.params[keys[i]] = incoming[keys[i]];
              }
              authState.mutated = true;
              return auth;
            },
            clear: function() {
              authState.type = 'none';
              authState.params = _Object_create(null);
              authState.mutated = true;
              return auth;
            }
          };

          _Object_defineProperty(auth, 'type', {
            enumerable: true,
            configurable: true,
            get: function() { return authState.type; },
            set: function(v) {
              authState.type = normalizeAuthType(v);
              authState.mutated = true;
            }
          });

          const authSchemeNames = [
            'bearer', 'basic', 'apikey', 'oauth2', 'oauth1', 'awsv4', 'jwt', 'digest',
            'hawk', 'edgegrid', 'asap', 'ntlm'
          ];
          for (let i = 0; i < authSchemeNames.length; i++) {
            const schemeName = authSchemeNames[i];
            _Object_defineProperty(auth, schemeName, {
              enumerable: true,
              configurable: true,
              get: function() {
                return authState.type === schemeName ? authParamsApi : undefined;
              }
            });
          }

          const reqApi = {
            url: url,
            headers: headers,
            body: body,
            auth: auth,
            __getMutatedMethod: function() {
              return methodMutated ? requestMethod : undefined;
            },
            __getMutatedBody: function() {
              if (!bodyMutated) return undefined;
              const out = { mode: bodyModeState, raw: rawBodyState };
              if (urlencodedMutated || bodyModeState === 'urlencoded' || bodyModeState === 'x-www-form-urlencoded') {
                out.urlencoded = urlencodedApi.all();
              }
              return out;
            },
            __getMutatedAuth: function() {
              if (!authState.mutated) return undefined;
              const p = toPlainMap(authState.params);
              return _Object_keys(p).length > 0 ? { type: authState.type, params: p } : { type: authState.type };
            }
          };
          _Object_defineProperty(reqApi, 'method', {
            enumerable: true,
            configurable: true,
            get: function() { return requestMethod; },
            set: function(v) {
              const next = typeof v === 'string'
                ? _Reflect_apply(_String_prototype_toUpperCase, _Reflect_apply(_String_prototype_trim, v, []), [])
                : '';
              if (VALID_METHODS[next]) {
                requestMethod = next;
                methodMutated = true;
              }
            }
          });
          return reqApi;
        }

        function deepEqualValues(a, b, seen) {
          if (a === b) return true;
          if (a !== a && b !== b) return true;
          if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
          if (a instanceof _Date && b instanceof _Date) return a.getTime() === b.getTime();
          if (a instanceof _RegExp && b instanceof _RegExp) return _String(a) === _String(b);
          const aArr = _Array_isArray(a);
          const bArr = _Array_isArray(b);
          if (aArr !== bArr) return false;
          const pairs = seen || [];
          for (let i = 0; i < pairs.length; i++) {
            if (pairs[i][0] === a && pairs[i][1] === b) return true;
          }
          pairs.push([a, b]);
          if (aArr) {
            if (a.length !== b.length) return false;
            for (let i = 0; i < a.length; i++) {
              if (!deepEqualValues(a[i], b[i], pairs)) return false;
            }
            return true;
          }
          const aKeys = _Object_keys(a);
          const bKeys = _Object_keys(b);
          if (aKeys.length !== bKeys.length) return false;
          for (let i = 0; i < aKeys.length; i++) {
            const k = aKeys[i];
            if (!_Reflect_apply(_Object_prototype_hasOwnProperty, b, [k])) return false;
            if (!deepEqualValues(a[k], b[k], pairs)) return false;
          }
          return true;
        }

        function formatExpectVal(v, depth) {
          const d = depth || 0;
          if (v === null) return 'null';
          if (v === undefined) return 'undefined';
          if (typeof v === 'string') return _JSON_stringify(v);
          if (typeof v !== 'object') return _String(v);
          if (d >= 2) return _Array_isArray(v) ? '[Array]' : '[Object]';
          try {
            return _JSON_stringify(v);
          } catch {
            return _String(v);
          }
        }

        function resolveTypeName(v) {
          if (v === null) return 'null';
          if (v === undefined) return 'undefined';
          if (_Array_isArray(v)) return 'array';
          return typeof v;
        }

        function buildPmExpect(actual) {
          const state = { inverted: false, deep: false };

          function check(cond, posMsg, negMsg) {
            const passed = state.inverted ? !cond : Boolean(cond);
            if (!passed) {
              throw new Error(state.inverted ? negMsg : posMsg);
            }
          }

          function beAssertion(expected) {
            const pass = state.deep ? deepEqualValues(actual, expected) : actual === expected;
            check(
              pass,
              'Expected ' + formatExpectVal(actual) + ' to be ' + formatExpectVal(expected),
              'Expected ' + formatExpectVal(actual) + ' not to be ' + formatExpectVal(expected)
            );
            return chain;
          }

          const chain = {};
          const passThroughProps = ['to', 'been', 'is', 'that', 'which', 'and', 'has', 'have', 'with', 'at', 'of', 'same'];
          for (let i = 0; i < passThroughProps.length; i++) {
            const prop = passThroughProps[i];
            _Reflect_apply(_Object_defineProperty, Object, [chain, prop, {
              enumerable: true,
              configurable: true,
              get: function() { return chain; }
            }]);
          }

          _Reflect_apply(_Object_defineProperty, Object, [chain, 'not', {
            enumerable: true,
            configurable: true,
            get: function() { state.inverted = !state.inverted; return chain; }
          }]);
          _Reflect_apply(_Object_defineProperty, Object, [chain, 'deep', {
            enumerable: true,
            configurable: true,
            get: function() { state.deep = true; return chain; }
          }]);

          const methods = {
            a: function(expectedType) {
              const t = _Reflect_apply(_String_prototype_toLowerCase, _String(expectedType || ''), []);
              const actualType = resolveTypeName(actual);
              check(
                actualType === t,
                'Expected ' + formatExpectVal(actual) + ' to be a ' + t + ' (got ' + actualType + ')',
                'Expected ' + formatExpectVal(actual) + ' not to be a ' + t
              );
              return chain;
            },
            an: function(expectedType) { return methods.a(expectedType); },
            equal: function(expected) {
              const pass = state.deep ? deepEqualValues(actual, expected) : actual == expected;
              check(
                pass,
                'Expected ' + formatExpectVal(actual) + ' to equal ' + formatExpectVal(expected),
                'Expected ' + formatExpectVal(actual) + ' not to equal ' + formatExpectVal(expected)
              );
              return chain;
            },
            equals: function(expected) { return methods.equal(expected); },
            eq: function(expected) {
              const pass = state.deep ? deepEqualValues(actual, expected) : actual === expected;
              check(
                pass,
                'Expected ' + formatExpectVal(actual) + ' to strictly equal ' + formatExpectVal(expected),
                'Expected ' + formatExpectVal(actual) + ' not to strictly equal ' + formatExpectVal(expected)
              );
              return chain;
            },
            eql: function(expected) {
              check(
                deepEqualValues(actual, expected),
                'Expected ' + formatExpectVal(actual) + ' to deeply equal ' + formatExpectVal(expected),
                'Expected ' + formatExpectVal(actual) + ' not to deeply equal ' + formatExpectVal(expected)
              );
              return chain;
            },
            include: function(expected) {
              let found = false;
              if (typeof actual === 'string') {
                found = actual.indexOf(_String(expected)) >= 0;
              } else if (_Array_isArray(actual)) {
                for (let i = 0; i < actual.length; i++) {
                  if (state.deep ? deepEqualValues(actual[i], expected) : actual[i] === expected) {
                    found = true;
                    break;
                  }
                }
              } else if (actual && typeof actual === 'object' && expected && typeof expected === 'object') {
                found = true;
                const keys = _Object_keys(expected);
                for (let i = 0; i < keys.length; i++) {
                  const k = keys[i];
                  if (!_Reflect_apply(_Object_prototype_hasOwnProperty, actual, [k]) || !deepEqualValues(actual[k], expected[k])) {
                    found = false;
                    break;
                  }
                }
              }
              check(
                found,
                'Expected ' + formatExpectVal(actual) + ' to include ' + formatExpectVal(expected),
                'Expected ' + formatExpectVal(actual) + ' not to include ' + formatExpectVal(expected)
              );
              return chain;
            },
            includes: function(expected) { return methods.include(expected); },
            contain: function(expected) { return methods.include(expected); },
            contains: function(expected) { return methods.include(expected); },
            property: function(propName, expectedVal) {
              const key = _String(propName);
              const hasProp = actual !== null && actual !== undefined && _Reflect_apply(_Object_prototype_hasOwnProperty, Object(actual), [key]);
              if (arguments.length >= 2 && hasProp) {
                const valMatch = state.deep ? deepEqualValues(actual[key], expectedVal) : actual[key] === expectedVal;
                check(
                  hasProp && valMatch,
                  'Expected property ' + key + ' to equal ' + formatExpectVal(expectedVal) + ' (got ' + formatExpectVal(actual[key]) + ')',
                  'Expected property ' + key + ' not to equal ' + formatExpectVal(expectedVal)
                );
              } else {
                check(
                  hasProp,
                  'Expected ' + formatExpectVal(actual) + ' to have property ' + key,
                  'Expected ' + formatExpectVal(actual) + ' not to have property ' + key
                );
              }
              return chain;
            },
            lengthOf: function(expectedLen) {
              const actualLen = actual !== null && actual !== undefined && typeof actual.length === 'number'
                ? actual.length
                : (actual && typeof actual === 'object' ? _Object_keys(actual).length : undefined);
              check(
                actualLen === expectedLen,
                'Expected length ' + expectedLen + ' but got ' + actualLen,
                'Expected length not to be ' + expectedLen
              );
              return chain;
            },
            above: function(n) {
              check(typeof actual === 'number' && actual > n, 'Expected ' + actual + ' to be above ' + n, 'Expected ' + actual + ' not to be above ' + n);
              return chain;
            },
            gt: function(n) { return methods.above(n); },
            below: function(n) {
              check(typeof actual === 'number' && actual < n, 'Expected ' + actual + ' to be below ' + n, 'Expected ' + actual + ' not to be below ' + n);
              return chain;
            },
            lt: function(n) { return methods.below(n); },
            least: function(n) {
              check(typeof actual === 'number' && actual >= n, 'Expected ' + actual + ' to be at least ' + n, 'Expected ' + actual + ' not to be at least ' + n);
              return chain;
            },
            gte: function(n) { return methods.least(n); },
            most: function(n) {
              check(typeof actual === 'number' && actual <= n, 'Expected ' + actual + ' to be at most ' + n, 'Expected ' + actual + ' not to be at most ' + n);
              return chain;
            },
            lte: function(n) { return methods.most(n); },
            match: function(regex) {
              const re = regex instanceof _RegExp ? regex : new _RegExp(_String(regex));
              check(typeof actual === 'string' && re.test(actual), 'Expected ' + formatExpectVal(actual) + ' to match ' + _String(re), 'Expected ' + formatExpectVal(actual) + ' not to match ' + _String(re));
              return chain;
            },
            oneOf: function(list) {
              const arr = _Array_isArray(list) ? list : [];
              let found = false;
              for (let i = 0; i < arr.length; i++) {
                if (arr[i] === actual) { found = true; break; }
              }
              check(found, 'Expected ' + formatExpectVal(actual) + ' to be one of ' + formatExpectVal(arr), 'Expected ' + formatExpectVal(actual) + ' not to be one of ' + formatExpectVal(arr));
              return chain;
            }
          };

          const getterChecks = {
            ok: function() { check(Boolean(actual), 'Expected ' + formatExpectVal(actual) + ' to be truthy', 'Expected ' + formatExpectVal(actual) + ' to be falsy'); return chain; },
            true: function() { check(actual === true, 'Expected ' + formatExpectVal(actual) + ' to be true', 'Expected ' + formatExpectVal(actual) + ' not to be true'); return chain; },
            false: function() { check(actual === false, 'Expected ' + formatExpectVal(actual) + ' to be false', 'Expected ' + formatExpectVal(actual) + ' not to be false'); return chain; },
            null: function() { check(actual === null, 'Expected ' + formatExpectVal(actual) + ' to be null', 'Expected ' + formatExpectVal(actual) + ' not to be null'); return chain; },
            undefined: function() { check(actual === undefined, 'Expected ' + formatExpectVal(actual) + ' to be undefined', 'Expected ' + formatExpectVal(actual) + ' not to be undefined'); return chain; },
            exist: function() { check(actual !== null && actual !== undefined, 'Expected value to exist', 'Expected value not to exist'); return chain; },
            empty: function() {
              let isEmpty = false;
              if (typeof actual === 'string' || _Array_isArray(actual)) isEmpty = actual.length === 0;
              else if (actual && typeof actual === 'object') isEmpty = _Object_keys(actual).length === 0;
              check(isEmpty, 'Expected ' + formatExpectVal(actual) + ' to be empty', 'Expected ' + formatExpectVal(actual) + ' not to be empty');
              return chain;
            }
          };

          const mKeys = _Object_keys(methods);
          for (let i = 0; i < mKeys.length; i++) {
            const k = mKeys[i];
            chain[k] = methods[k];
            beAssertion[k] = methods[k];
          }
          const gKeys = _Object_keys(getterChecks);
          for (let i = 0; i < gKeys.length; i++) {
            const gk = gKeys[i];
            _Reflect_apply(_Object_defineProperty, Object, [chain, gk, { enumerable: true, configurable: true, get: getterChecks[gk] }]);
            _Reflect_apply(_Object_defineProperty, Object, [beAssertion, gk, { enumerable: true, configurable: true, get: getterChecks[gk] }]);
          }
          for (let i = 0; i < passThroughProps.length; i++) {
            const p = passThroughProps[i];
            _Reflect_apply(_Object_defineProperty, Object, [beAssertion, p, { enumerable: true, configurable: true, get: function() { return chain; } }]);
          }
          _Reflect_apply(_Object_defineProperty, Object, [beAssertion, 'not', {
            enumerable: true,
            configurable: true,
            get: function() { state.inverted = !state.inverted; return chain; }
          }]);
          _Reflect_apply(_Object_defineProperty, Object, [beAssertion, 'deep', {
            enumerable: true,
            configurable: true,
            get: function() { state.deep = true; return chain; }
          }]);
          _Reflect_apply(_Object_defineProperty, Object, [chain, 'be', {
            enumerable: true,
            configurable: true,
            get: function() { return beAssertion; }
          }]);
          _Reflect_apply(_Object_defineProperty, Object, [beAssertion, 'be', {
            enumerable: true,
            configurable: true,
            get: function() { return beAssertion; }
          }]);
          chain.length = methods.lengthOf;
          return chain;
        }

        globalThis.__runAirrestScript = function(payloadJson) {
          const payload = _JSON_parse(payloadJson);
          const initialEnv = _Object_assign({}, payload.environment || {});
          const initialColVars = _Object_assign({}, payload.collectionVariables || {});
          const initialVars = _Object_assign({}, payload.variables || {});
          const currentEnv = _Object_assign({}, payload.environment || {});
          const currentCollectionVars = _Object_assign({}, payload.collectionVariables || {});
          const currentVars = _Object_assign({}, payload.variables || {});
          const currentIterationData = _Object_assign({}, payload.iterationData || {});
          const rawInfo = payload.info && typeof payload.info === 'object' ? payload.info : {};
          const response = payload.response;
          const collectedTestResults = [];
          const capturedLogs = [];
          let capturedLogBytes = 0;
          let skipRequestFlag = false;
          let nextRequestSet = false;
          let nextRequestTarget = null;

          function formatConsoleArg(val) {
            if (val === null) return 'null';
            if (val === undefined) return 'undefined';
            const t = typeof val;
            if (t === 'string') return val;
            if (t === 'number' || t === 'boolean' || t === 'bigint' || t === 'symbol') return _String(val);
            if (t === 'function') return '[Function' + (val.name ? ': ' + val.name : '') + ']';
            if (val instanceof Error) {
              return val.stack ? _String(val.stack) : (val.name + ': ' + val.message);
            }
            try {
              const seen = [];
              return _JSON_stringify(val, function(_key, value) {
                if (value && typeof value === 'object') {
                  if (seen.indexOf(value) !== -1) return '[Circular]';
                  seen.push(value);
                }
                return value;
              }, 2);
            } catch {
              try {
                return _String(val);
              } catch {
                return '[Unserializable]';
              }
            }
          }

          function captureConsole(level, argList) {
            if (capturedLogs.length >= 100 || capturedLogBytes >= 65536) return;
            const parts = [];
            for (let i = 0; i < argList.length; i++) {
              parts.push(formatConsoleArg(argList[i]));
            }
            let msg = parts.join(' ');
            const remaining = 65536 - capturedLogBytes;
            if (remaining <= 0) return;
            const maxMsgBytes = Math.min(16384, remaining);
            if (_getUtf8ByteLength(msg) > maxMsgBytes) {
              msg = _truncateUtf8(msg, maxMsgBytes);
            }
            capturedLogBytes += Math.max(1, _getUtf8ByteLength(msg));
            capturedLogs.push({
              level: level,
              message: msg,
              timestamp: _Date.now()
            });
          }

          globalThis.console = {
            log: function() { captureConsole('log', arguments); },
            info: function() { captureConsole('info', arguments); },
            warn: function() { captureConsole('warn', arguments); },
            error: function() { captureConsole('error', arguments); },
            debug: function() { captureConsole('debug', arguments); }
          };

          function genUuidV4() {
            return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
              const r = _Math_floor(_Math_random() * 16);
              const v = c === 'x' ? r : ((r & 0x3) | 0x8);
              return v.toString(16);
            });
          }

          function pickRandom(arr) {
            return arr[_Math_floor(_Math_random() * arr.length)];
          }

          function resolveDynamicVariable(token) {
            switch (token) {
              case '$guid':
              case '$randomUUID':
                return genUuidV4();
              case '$timestamp':
                return _String(_Math_floor(_Date.now() / 1000));
              case '$isoTimestamp':
                return new _Date().toISOString();
              case '$randomInt':
                return _String(_Math_floor(_Math_random() * 1000) + 1);
              case '$randomBoolean':
                return _Math_random() < 0.5 ? 'true' : 'false';
              case '$randomAlphaNumeric': {
                const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
                let out = '';
                for (let i = 0; i < 16; i++) out += chars.charAt(_Math_floor(_Math_random() * chars.length));
                return out;
              }
              case '$randomHexColor': {
                const hex = _Math_floor(_Math_random() * 0xffffff).toString(16);
                return '#' + '000000'.slice(hex.length) + hex;
              }
              case '$randomIP':
                return [
                  _Math_floor(_Math_random() * 223) + 1,
                  _Math_floor(_Math_random() * 256),
                  _Math_floor(_Math_random() * 256),
                  _Math_floor(_Math_random() * 254) + 1
                ].join('.');
              case '$randomFirstName':
                return pickRandom(['Alex', 'Jordan', 'Taylor', 'Morgan', 'Casey', 'Riley', 'Quinn', 'Avery', 'Sam', 'Jamie', 'Drew', 'Parker']);
              case '$randomLastName':
                return pickRandom(['Smith', 'Johnson', 'Brown', 'Lee', 'Garcia', 'Miller', 'Davis', 'Wilson', 'Martinez', 'Anderson', 'Thomas', 'Moore']);
              case '$randomFullName':
                return resolveDynamicVariable('$randomFirstName') + ' ' + resolveDynamicVariable('$randomLastName');
              case '$randomUserName':
                return (
                  _Reflect_apply(_String_prototype_toLowerCase, resolveDynamicVariable('$randomFirstName'), []) +
                  '_' +
                  _Reflect_apply(_String_prototype_toLowerCase, resolveDynamicVariable('$randomLastName'), []) +
                  _String(_Math_floor(_Math_random() * 90) + 10)
                );
              case '$randomEmail':
                return (
                  _Reflect_apply(_String_prototype_toLowerCase, resolveDynamicVariable('$randomFirstName'), []) +
                  '.' +
                  _Reflect_apply(_String_prototype_toLowerCase, resolveDynamicVariable('$randomLastName'), []) +
                  _String(_Math_floor(_Math_random() * 900) + 100) +
                  '@example.com'
                );
              case '$randomPhoneNumber': {
                const a = _String(_Math_floor(_Math_random() * 800) + 200);
                const b = _String(_Math_floor(_Math_random() * 900) + 100);
                const c = _String(_Math_floor(_Math_random() * 9000) + 1000);
                return '+1-' + a + '-' + b + '-' + c;
              }
              case '$randomWord':
                return pickRandom(['alpha', 'beacon', 'cobalt', 'delta', 'ember', 'falcon', 'glacier', 'horizon', 'nimbus', 'orbit', 'prism', 'quartz']);
              case '$randomCity':
                return pickRandom(['Austin', 'Seattle', 'Denver', 'Toronto', 'London', 'Berlin', 'Tokyo', 'Sydney', 'Dublin', 'Singapore']);
              case '$randomCountry':
                return pickRandom(['United States', 'Canada', 'United Kingdom', 'Germany', 'Japan', 'Australia', 'Singapore', 'Netherlands']);
              case '$randomUrl':
                return 'https://example.com/' + resolveDynamicVariable('$randomWord') + '/' + _String(_Math_floor(_Math_random() * 9000) + 1000);
              case '$randomDatePast': {
                const offsetMs = (_Math_floor(_Math_random() * 365) + 1) * 86400000;
                return new _Date(_Date.now() - offsetMs).toISOString();
              }
              case '$randomDateFuture': {
                const offsetMs = (_Math_floor(_Math_random() * 365) + 1) * 86400000;
                return new _Date(_Date.now() + offsetMs).toISOString();
              }
              case '$randomPrice':
                return (_Math_random() * 998.99 + 1).toFixed(2);
              default:
                return undefined;
            }
          }

          function parseCookiesReadOnly(reqObj, respObj, initialJarCookies) {
            const cookieList = [];
            const cookieMap = _Object_create(null);
            const recordedMutations = [];

            function extractHostFromUrl(u) {
              try {
                const str = _Reflect_apply(_String_prototype_trim, _String(u || ''), []);
                if (!str) return '';
                const afterScheme = str.replace(/^https?:\\/\\//i, '');
                const slashIdx = afterScheme.indexOf('/');
                const authority = slashIdx >= 0 ? afterScheme.slice(0, slashIdx) : afterScheme;
                const qIdx = authority.indexOf('?');
                const cleanAuth = qIdx >= 0 ? authority.slice(0, qIdx) : authority;
                return _Reflect_apply(_String_prototype_toLowerCase, cleanAuth.split(':')[0], []);
              } catch {
                return '';
              }
            }

            function addCookie(name, value, attrs) {
              const cleanName = _Reflect_apply(_String_prototype_trim, _String(name || ''), []);
              if (!cleanName || isForbiddenKey(cleanName)) return;
              const entry = {
                name: cleanName,
                value: _String(value ?? ''),
                domain: attrs && attrs.domain ? _Reflect_apply(_String_prototype_toLowerCase, _String(attrs.domain), []) : '',
                path: attrs && attrs.path ? _String(attrs.path) : '/',
                expires: attrs && typeof attrs.expires === 'number' ? attrs.expires : null,
                httpOnly: Boolean(attrs && attrs.httpOnly),
                secure: Boolean(attrs && attrs.secure),
                sameSite: attrs && attrs.sameSite ? _String(attrs.sameSite) : ''
              };
              let foundIdx = -1;
              for (let i = 0; i < cookieList.length; i++) {
                if (cookieList[i].name === cleanName && (!entry.domain || !cookieList[i].domain || cookieList[i].domain === entry.domain)) {
                  foundIdx = i;
                  break;
                }
              }
              if (foundIdx >= 0) cookieList[foundIdx] = entry;
              else cookieList.push(entry);
              cookieMap[cleanName] = entry.value;
            }

            if (_Array_isArray(initialJarCookies)) {
              for (let i = 0; i < initialJarCookies.length; i++) {
                const c = initialJarCookies[i];
                if (c && typeof c.name === 'string') {
                  addCookie(c.name, c.value, c);
                }
              }
            }

            function removeWorkingCookie(name, domain) {
              const cleanName = _Reflect_apply(_String_prototype_trim, _String(name || ''), []);
              const cleanDom = domain ? extractHostFromUrl(domain) : '';
              for (let i = cookieList.length - 1; i >= 0; i--) {
                if (cookieList[i].name === cleanName && (!cleanDom || !cookieList[i].domain || cookieList[i].domain === cleanDom || cleanDom.endsWith('.' + cookieList[i].domain))) {
                  cookieList.splice(i, 1);
                }
              }
              let stillHas = false;
              for (let i = 0; i < cookieList.length; i++) {
                if (cookieList[i].name === cleanName) {
                  cookieMap[cleanName] = cookieList[i].value;
                  stillHas = true;
                  break;
                }
              }
              if (!stillHas) delete cookieMap[cleanName];
            }

            function clearWorkingCookies(domain) {
              const cleanDom = domain ? extractHostFromUrl(domain) : '';
              if (!cleanDom) {
                cookieList.length = 0;
                const keys = _Object_keys(cookieMap);
                for (let i = 0; i < keys.length; i++) delete cookieMap[keys[i]];
                return;
              }
              for (let i = cookieList.length - 1; i >= 0; i--) {
                if (!cookieList[i].domain || cookieList[i].domain === cleanDom || cleanDom.endsWith('.' + cookieList[i].domain)) {
                  const rmName = cookieList[i].name;
                  cookieList.splice(i, 1);
                  let hasOther = false;
                  for (let j = 0; j < cookieList.length; j++) {
                    if (cookieList[j].name === rmName) { hasOther = true; break; }
                  }
                  if (!hasOther) delete cookieMap[rmName];
                }
              }
            }

            function parseSetCookieHeader(raw) {
              if (!raw || typeof raw !== 'string') return;
              const parts = raw.split(/,(?=\\s*[^;=,\\s]+=)/);
              for (let i = 0; i < parts.length; i++) {
                const segs = parts[i].split(';');
                if (!segs.length) continue;
                const first = _Reflect_apply(_String_prototype_trim, segs[0], []);
                const eq = first.indexOf('=');
                if (eq <= 0) continue;
                const name = _Reflect_apply(_String_prototype_trim, first.substring(0, eq), []);
                const value = _Reflect_apply(_String_prototype_trim, first.substring(eq + 1), []);
                const attrs = {};
                for (let j = 1; j < segs.length; j++) {
                  const attr = _Reflect_apply(_String_prototype_trim, segs[j], []);
                  const aeq = attr.indexOf('=');
                  const ak = _Reflect_apply(_String_prototype_toLowerCase, _Reflect_apply(_String_prototype_trim, aeq >= 0 ? attr.substring(0, aeq) : attr, []), []);
                  const av = aeq >= 0 ? _Reflect_apply(_String_prototype_trim, attr.substring(aeq + 1), []) : '';
                  if (ak === 'domain') attrs.domain = av;
                  else if (ak === 'path') attrs.path = av;
                  else if (ak === 'httponly') attrs.httpOnly = true;
                  else if (ak === 'secure') attrs.secure = true;
                  else if (ak === 'samesite') attrs.sameSite = av;
                }
                addCookie(name, value, attrs);
              }
            }

            function parseRequestCookieHeader(raw) {
              if (!raw || typeof raw !== 'string') return;
              const pairs = raw.split(';');
              for (let i = 0; i < pairs.length; i++) {
                const pair = _Reflect_apply(_String_prototype_trim, pairs[i], []);
                if (!pair) continue;
                const eq = pair.indexOf('=');
                if (eq <= 0) continue;
                addCookie(
                  _Reflect_apply(_String_prototype_trim, pair.substring(0, eq), []),
                  _Reflect_apply(_String_prototype_trim, pair.substring(eq + 1), []),
                  null
                );
              }
            }

            if (reqObj && reqObj.headers) {
              if (_Array_isArray(reqObj.headers)) {
                for (let i = 0; i < reqObj.headers.length; i++) {
                  const h = reqObj.headers[i];
                  if (h && h.enabled !== false && typeof h.key === 'string' && _Reflect_apply(_String_prototype_toLowerCase, h.key, []) === 'cookie') {
                    parseRequestCookieHeader(_String(h.value || ''));
                  }
                }
              } else if (typeof reqObj.headers === 'object') {
                const hKeys = _Object_keys(reqObj.headers);
                for (let i = 0; i < hKeys.length; i++) {
                  if (_Reflect_apply(_String_prototype_toLowerCase, hKeys[i], []) === 'cookie') {
                    parseRequestCookieHeader(_String(reqObj.headers[hKeys[i]] || ''));
                  }
                }
              }
            }

            if (respObj && respObj.headers && typeof respObj.headers === 'object') {
              const rKeys = _Object_keys(respObj.headers);
              for (let i = 0; i < rKeys.length; i++) {
                if (_Reflect_apply(_String_prototype_toLowerCase, rKeys[i], []) === 'set-cookie') {
                  parseSetCookieHeader(_String(respObj.headers[rKeys[i]] || ''));
                }
              }
            }

            const currentReqUrl = reqObj && typeof reqObj.url === 'string' ? reqObj.url : '';
            const invokeCb = function(cb, err, res) {
              if (typeof cb === 'function') cb(err, res);
              return res;
            };
            const setInJar = function(targetUrl, nameOrObj, valOrCb, maybeCb) {
              const resolvedUrl = _String(targetUrl || currentReqUrl || '');
              const targetHost = extractHostFromUrl(resolvedUrl);
              const cb = typeof valOrCb === 'function' ? valOrCb : maybeCb;
              let cookieInput;
              if (nameOrObj && typeof nameOrObj === 'object') {
                cookieInput = {
                  name: _Reflect_apply(_String_prototype_trim, _String(nameOrObj.name || ''), []),
                  value: _String(nameOrObj.value ?? ''),
                  domain: nameOrObj.domain ? _String(nameOrObj.domain) : targetHost,
                  path: nameOrObj.path ? _String(nameOrObj.path) : '/',
                  ...(typeof nameOrObj.expires === 'number' ? { expires: nameOrObj.expires } : {}),
                  ...(typeof nameOrObj.httpOnly === 'boolean' ? { httpOnly: nameOrObj.httpOnly } : {}),
                  ...(typeof nameOrObj.secure === 'boolean' ? { secure: nameOrObj.secure } : {}),
                  ...(typeof nameOrObj.sameSite === 'string' ? { sameSite: nameOrObj.sameSite } : {})
                };
              } else {
                cookieInput = {
                  name: _Reflect_apply(_String_prototype_trim, _String(nameOrObj || ''), []),
                  value: typeof valOrCb === 'function' ? '' : _String(valOrCb ?? ''),
                  domain: targetHost,
                  path: '/'
                };
              }
              if (!cookieInput.name || isForbiddenKey(cookieInput.name)) {
                return invokeCb(cb, null, undefined);
              }
              addCookie(cookieInput.name, cookieInput.value, cookieInput);
              if (recordedMutations.length < 200) {
                recordedMutations.push({
                  op: 'set',
                  ...(resolvedUrl ? { url: resolvedUrl } : {}),
                  ...(cookieInput.domain ? { domain: cookieInput.domain } : {}),
                  name: cookieInput.name,
                  cookie: cookieInput
                });
              }
              return invokeCb(cb, null, _Object_assign({}, cookieInput));
            };
            const filterByUrlDomain = function(targetUrl) {
              const host = extractHostFromUrl(targetUrl);
              const out = [];
              for (let i = 0; i < cookieList.length; i++) {
                const c = cookieList[i];
                if (!host || !c.domain || c.domain === host || host.endsWith('.' + c.domain)) {
                  out.push(_Object_assign({}, c));
                }
              }
              return out;
            };

            return {
              has: function(name) { return _Reflect_apply(_Object_prototype_hasOwnProperty, cookieMap, [_String(name || '')]); },
              get: function(name) {
                const k = _String(name || '');
                return _Reflect_apply(_Object_prototype_hasOwnProperty, cookieMap, [k]) ? cookieMap[k] : undefined;
              },
              one: function(name) {
                const k = _String(name || '');
                for (let i = 0; i < cookieList.length; i++) {
                  if (cookieList[i].name === k) return _Object_assign({}, cookieList[i]);
                }
                return undefined;
              },
              all: function() {
                const out = [];
                for (let i = 0; i < cookieList.length; i++) out.push(_Object_assign({}, cookieList[i]));
                return out;
              },
              toObject: function() {
                const out = {};
                const keys = _Object_keys(cookieMap);
                for (let i = 0; i < keys.length; i++) out[keys[i]] = cookieMap[keys[i]];
                return out;
              },
              each: function(cb) {
                if (typeof cb !== 'function') return;
                for (let i = 0; i < cookieList.length; i++) cb(_Object_assign({}, cookieList[i]));
              },
              set: function(nameOrObj, value) {
                return setInJar(currentReqUrl, nameOrObj, value);
              },
              unset: function(name) {
                const cleanName = _Reflect_apply(_String_prototype_trim, _String(name || ''), []);
                if (!cleanName || isForbiddenKey(cleanName)) return;
                removeWorkingCookie(cleanName, currentReqUrl);
                if (recordedMutations.length < 200) {
                  recordedMutations.push({
                    op: 'unset',
                    ...(currentReqUrl ? { url: currentReqUrl } : {}),
                    name: cleanName
                  });
                }
              },
              clear: function() {
                clearWorkingCookies(currentReqUrl);
                if (recordedMutations.length < 200) {
                  recordedMutations.push({
                    op: 'clear',
                    ...(currentReqUrl ? { url: currentReqUrl } : {})
                  });
                }
              },
              jar: function() {
                return {
                  get: function(url, name, cb) {
                    const targetName = _Reflect_apply(_String_prototype_trim, _String(name || ''), []);
                    const matched = filterByUrlDomain(url);
                    let found = null;
                    for (let i = 0; i < matched.length; i++) {
                      if (matched[i].name === targetName) { found = matched[i].value; break; }
                    }
                    return invokeCb(cb, null, found);
                  },
                  getAll: function(url, cb) {
                    return invokeCb(cb, null, filterByUrlDomain(url));
                  },
                  set: function(url, nameOrObj, valueOrCb, cb) {
                    return setInJar(url, nameOrObj, valueOrCb, cb);
                  },
                  unset: function(url, name, cb) {
                    const cleanName = _Reflect_apply(_String_prototype_trim, _String(name || ''), []);
                    if (cleanName && !isForbiddenKey(cleanName)) {
                      removeWorkingCookie(cleanName, url);
                      if (recordedMutations.length < 200) {
                        recordedMutations.push({
                          op: 'unset',
                          url: _String(url || ''),
                          name: cleanName
                        });
                      }
                    }
                    return invokeCb(cb, null, undefined);
                  },
                  clear: function(url, cb) {
                    clearWorkingCookies(url);
                    if (recordedMutations.length < 200) {
                      recordedMutations.push({
                        op: 'clear',
                        url: _String(url || '')
                      });
                    }
                    return invokeCb(cb, null, undefined);
                  }
                };
              },
              __getMutations: function() { return recordedMutations.slice(); }
            };
          }

          const cookiesApi = parseCookiesReadOnly(payload.request, response, payload.jarCookies);

          let sendRequestSeq = 0;
          const pendingSendRequests = _Object_create(null);
          let pendingSendRequestCount = 0;
          let mainBodyFinished = false;
          let scriptSettled = false;
          let finalEnvelope = null;
          let asyncErrorCaught = null;

          function normalizeSendRequestArg(reqArg) {
            if (typeof reqArg === 'string') {
              return { url: reqArg, method: 'GET', headers: {} };
            }
            if (!reqArg || typeof reqArg !== 'object') {
              throw new Error('pm.sendRequest expects a URL string or request object.');
            }
            const url = typeof reqArg.url === 'string'
              ? reqArg.url
              : (reqArg.url && typeof reqArg.url.toString === 'function' ? reqArg.url.toString() : '');
            const method = typeof reqArg.method === 'string' && _Reflect_apply(_String_prototype_trim, reqArg.method, [])
              ? _Reflect_apply(_String_prototype_toUpperCase, _Reflect_apply(_String_prototype_trim, reqArg.method, []), [])
              : 'GET';
            const headers = {};
            const rawHeaders = reqArg.header !== undefined ? reqArg.header : reqArg.headers;
            if (_Array_isArray(rawHeaders)) {
              for (let i = 0; i < rawHeaders.length; i++) {
                const h = rawHeaders[i];
                if (h && h.disabled !== true && h.enabled !== false && typeof h.key === 'string') {
                  const k = _Reflect_apply(_String_prototype_trim, h.key, []);
                  if (k && !isForbiddenKey(k)) headers[k] = _String(h.value ?? '');
                }
              }
            } else if (rawHeaders && typeof rawHeaders === 'object') {
              const hKeys = _Object_keys(rawHeaders);
              for (let i = 0; i < hKeys.length; i++) {
                const k = _Reflect_apply(_String_prototype_trim, hKeys[i], []);
                if (k && !isForbiddenKey(k)) headers[k] = _String(rawHeaders[hKeys[i]] ?? '');
              }
            } else if (typeof rawHeaders === 'string') {
              const lines = rawHeaders.split(/\\r?\\n/);
              for (let i = 0; i < lines.length; i++) {
                const idx = lines[i].indexOf(':');
                if (idx > 0) {
                  const k = _Reflect_apply(_String_prototype_trim, lines[i].substring(0, idx), []);
                  const v = _Reflect_apply(_String_prototype_trim, lines[i].substring(idx + 1), []);
                  if (k && !isForbiddenKey(k)) headers[k] = v;
                }
              }
            }

            let body;
            if (typeof reqArg.body === 'string') {
              body = reqArg.body;
            } else if (reqArg.body && typeof reqArg.body === 'object') {
              const mode = _Reflect_apply(_String_prototype_toLowerCase, _String(reqArg.body.mode || 'raw'), []);
              if (mode === 'raw') {
                body = typeof reqArg.body.raw === 'string' ? reqArg.body.raw : _JSON_stringify(reqArg.body.raw ?? '');
              } else if (mode === 'urlencoded' && _Array_isArray(reqArg.body.urlencoded)) {
                const pairs = [];
                for (let i = 0; i < reqArg.body.urlencoded.length; i++) {
                  const p = reqArg.body.urlencoded[i];
                  if (p && p.disabled !== true && p.enabled !== false && typeof p.key === 'string') {
                    pairs.push(encodeURIComponent(p.key) + '=' + encodeURIComponent(_String(p.value ?? '')));
                  }
                }
                body = pairs.join('&');
                let hasCt = false;
                const hk = _Object_keys(headers);
                for (let i = 0; i < hk.length; i++) {
                  if (_Reflect_apply(_String_prototype_toLowerCase, hk[i], []) === 'content-type') { hasCt = true; break; }
                }
                if (!hasCt) headers['Content-Type'] = 'application/x-www-form-urlencoded';
              } else if (mode === 'graphql' && reqArg.body.graphql && typeof reqArg.body.graphql === 'object') {
                body = _JSON_stringify({
                  query: reqArg.body.graphql.query || '',
                  variables: reqArg.body.graphql.variables || undefined
                });
                let hasCt = false;
                const hk = _Object_keys(headers);
                for (let i = 0; i < hk.length; i++) {
                  if (_Reflect_apply(_String_prototype_toLowerCase, hk[i], []) === 'content-type') { hasCt = true; break; }
                }
                if (!hasCt) headers['Content-Type'] = 'application/json';
              } else if (reqArg.body.raw !== undefined) {
                body = _String(reqArg.body.raw);
              }
            }

            return {
              url: url,
              method: method,
              headers: headers,
              ...(body !== undefined ? { body: body } : {})
            };
          }

          function buildSendRequestPmResponse(res) {
            const respHeaders = (res && res.headers && typeof res.headers === 'object') ? res.headers : {};
            const bodyStr = typeof res.body === 'string' ? res.body : '';
            return {
              code: res.status,
              status: res.statusText || '',
              responseTime: res.timeMs || 0,
              responseSize: res.sizeBytes || 0,
              headers: {
                get: function(name) {
                  const lower = _Reflect_apply(_String_prototype_toLowerCase, _String(name || ''), []);
                  const hKeys = _Object_keys(respHeaders);
                  for (let i = 0; i < hKeys.length; i++) {
                    if (_Reflect_apply(_String_prototype_toLowerCase, hKeys[i], []) === lower) return respHeaders[hKeys[i]];
                  }
                  return undefined;
                },
                has: function(name) {
                  const lower = _Reflect_apply(_String_prototype_toLowerCase, _String(name || ''), []);
                  const hKeys = _Object_keys(respHeaders);
                  for (let i = 0; i < hKeys.length; i++) {
                    if (_Reflect_apply(_String_prototype_toLowerCase, hKeys[i], []) === lower) return true;
                  }
                  return false;
                },
                all: function() {
                  const hKeys = _Object_keys(respHeaders);
                  const out = [];
                  for (let i = 0; i < hKeys.length; i++) out.push({ key: hKeys[i], value: respHeaders[hKeys[i]] });
                  return out;
                },
                toObject: function() { return _Object_assign({}, respHeaders); }
              },
              text: function() { return bodyStr; },
              json: function() { return _JSON_parse(bodyStr); }
            };
          }

          function pmSendRequest(reqArg, callback) {
            if (!payload.hasSendRequest || typeof globalThis.__airrestHostSendRequest !== 'function') {
              const err = new Error('pm.sendRequest is not available in this execution context.');
              if (typeof callback === 'function') {
                callback(err, undefined);
                return _Promise.resolve(undefined);
              }
              return _Promise.reject(err);
            }
            let normalized;
            try {
              normalized = normalizeSendRequestArg(reqArg);
            } catch (err) {
              if (typeof callback === 'function') {
                callback(err, undefined);
                return _Promise.resolve(undefined);
              }
              return _Promise.reject(err);
            }
            const callId = 'sr_' + (++sendRequestSeq);
            return new _Promise(function(resolve, reject) {
              pendingSendRequests[callId] = {
                callback: typeof callback === 'function' ? callback : null,
                resolve: resolve,
                reject: reject
              };
              pendingSendRequestCount++;
              globalThis.__airrestHostSendRequest(callId, _JSON_stringify(normalized));
            });
          }

          function resolveVariableValue(k) {
            if (currentVars[k] !== undefined) return currentVars[k];
            if (_Reflect_apply(_Object_prototype_hasOwnProperty, currentIterationData, [k]) && !isForbiddenKey(k)) {
              return currentIterationData[k];
            }
            if (_Reflect_apply(_Object_prototype_hasOwnProperty, currentEnv, [k])) return currentEnv[k];
            if (_Reflect_apply(_Object_prototype_hasOwnProperty, currentCollectionVars, [k])) return currentCollectionVars[k];
            return undefined;
          }

          const pm = {
            request: createPmRequest(payload.request),
            cookies: cookiesApi,
            sendRequest: pmSendRequest,
            environment: {
              get: function(k) { return currentEnv[k]; },
              set: function(k, v) {
                if (isForbiddenKey(k)) return;
                currentEnv[k] = _String(v);
              },
              unset: function(k) { delete currentEnv[k]; },
              has: function(k) { return _Reflect_apply(_Object_prototype_hasOwnProperty, currentEnv, [k]); },
              toObject: function() { return _Object_assign({}, currentEnv); }
            },
            collectionVariables: {
              get: function(k) {
                return _Reflect_apply(_Object_prototype_hasOwnProperty, currentCollectionVars, [k])
                  ? currentCollectionVars[k]
                  : undefined;
              },
              set: function(k, v) {
                if (isForbiddenKey(k)) return;
                currentCollectionVars[k] = _String(v);
              },
              unset: function(k) { delete currentCollectionVars[k]; },
              has: function(k) { return _Reflect_apply(_Object_prototype_hasOwnProperty, currentCollectionVars, [k]); },
              clear: function() {
                const keys = _Object_keys(currentCollectionVars);
                for (let i = 0; i < keys.length; i++) {
                  delete currentCollectionVars[keys[i]];
                }
              },
              toObject: function() {
                const res = {};
                const keys = _Object_keys(currentCollectionVars);
                for (let i = 0; i < keys.length; i++) {
                  const k = keys[i];
                  if (!isForbiddenKey(k)) res[k] = currentCollectionVars[k];
                }
                return res;
              }
            },
            variables: {
              get: function(k) {
                if (currentVars[k] !== undefined) return currentVars[k];
                if (_Reflect_apply(_Object_prototype_hasOwnProperty, currentIterationData, [k]) && !isForbiddenKey(k)) {
                  return currentIterationData[k];
                }
                if (_Reflect_apply(_Object_prototype_hasOwnProperty, currentEnv, [k])) return currentEnv[k];
                if (_Reflect_apply(_Object_prototype_hasOwnProperty, currentCollectionVars, [k])) return currentCollectionVars[k];
                return undefined;
              },
              set: function(k, v) {
                if (isForbiddenKey(k)) return;
                currentVars[k] = _String(v);
              },
              has: function(k) {
                return resolveVariableValue(k) !== undefined;
              },
              replaceIn: function(template) {
                return _String(template ?? '').replace(/\\{\\{\\s*([^}\\s]+)\\s*\\}\\}/g, function(match, varName) {
                  const val = resolveVariableValue(varName);
                  if (val !== undefined) return _String(val);
                  if (varName.charAt(0) === '$') {
                    const dyn = resolveDynamicVariable(varName);
                    if (dyn !== undefined) return dyn;
                  }
                  return match;
                });
              },
              toObject: function() { return _Object_assign({}, currentVars); }
            },
            iterationData: {
              get: function(k) {
                if (!k || isForbiddenKey(k)) return undefined;
                return _Reflect_apply(_Object_prototype_hasOwnProperty, currentIterationData, [k])
                  ? currentIterationData[k]
                  : undefined;
              },
              has: function(k) {
                if (!k || isForbiddenKey(k)) return false;
                return _Reflect_apply(_Object_prototype_hasOwnProperty, currentIterationData, [k]);
              },
              toObject: function() {
                const res = {};
                const keys = _Object_keys(currentIterationData);
                for (let i = 0; i < keys.length; i++) {
                  const k = keys[i];
                  if (!isForbiddenKey(k)) res[k] = currentIterationData[k];
                }
                return res;
              }
            },
            info: _Object_freeze({
              eventName: rawInfo.eventName === 'test' ? 'test' : 'prerequest',
              requestName: typeof rawInfo.requestName === 'string' ? rawInfo.requestName : '',
              requestId: typeof rawInfo.requestId === 'string' ? rawInfo.requestId : '',
              iteration: typeof rawInfo.iteration === 'number' && Number.isFinite(rawInfo.iteration) ? rawInfo.iteration : 0,
              iterationCount: typeof rawInfo.iterationCount === 'number' && Number.isFinite(rawInfo.iterationCount) ? rawInfo.iterationCount : 1
            }),
            execution: {
              setNextRequest: function(target) {
                nextRequestSet = true;
                nextRequestTarget = target === null ? null : _String(target);
              },
              skipRequest: function() {
                skipRequestFlag = true;
              }
            },
            response: response ? {
              code: response.status,
              status: response.statusText,
              responseTime: response.timeMs || 0,
              headers: response.headers || {},
              json: function() {
                return typeof response.data === 'object' && response.data !== null
                  ? response.data
                  : _JSON_parse(response.data || '{}');
              },
              text: function() {
                return typeof response.data === 'string' ? response.data : _JSON_stringify(response.data || '');
              },
              cookies: cookiesApi,
              to: {
                have: {
                  status: function(code) {
                    if (typeof code === 'string') {
                      const actualText = _Reflect_apply(_String_prototype_toLowerCase, _String(response.statusText || ''), []);
                      const expectedText = _Reflect_apply(_String_prototype_toLowerCase, code, []);
                      if (actualText !== expectedText) {
                        throw new Error('Expected status "' + code + '" but got "' + response.statusText + '"');
                      }
                      return;
                    }
                    if (response.status !== code) {
                      throw new Error('Expected status code ' + code + ' but got ' + response.status);
                    }
                  },
                  header: function(key, expectedValue) {
                    const targetKey = _Reflect_apply(_String_prototype_toLowerCase, _String(key || ''), []);
                    const hdrs = response.headers || {};
                    const hKeys = _Object_keys(hdrs);
                    let found = false;
                    let matchedValue;
                    for (let i = 0; i < hKeys.length; i++) {
                      const hk = hKeys[i];
                      if (_Reflect_apply(_String_prototype_toLowerCase, _String(hk), []) === targetKey) {
                        found = true;
                        matchedValue = hdrs[hk];
                        break;
                      }
                    }
                    if (!found) {
                      throw new Error('Expected response header "' + key + '" to exist');
                    }
                    if (arguments.length >= 2 && _String(matchedValue) !== _String(expectedValue)) {
                      throw new Error('Expected header "' + key + '" to equal "' + expectedValue + '" but got "' + matchedValue + '"');
                    }
                  },
                  jsonBody: function(pathOrObj, expectedVal) {
                    let parsed;
                    try {
                      parsed = typeof response.data === 'object' && response.data !== null
                        ? response.data
                        : _JSON_parse(response.data || '');
                    } catch {
                      throw new Error('Expected response body to be valid JSON');
                    }
                    if (arguments.length === 0) return;
                    if (typeof pathOrObj === 'string') {
                      const rawSegs = pathOrObj.split('.');
                      const segments = [];
                      for (let i = 0; i < rawSegs.length; i++) {
                        if (rawSegs[i]) segments.push(rawSegs[i]);
                      }
                      let cursor = parsed;
                      for (let i = 0; i < segments.length; i++) {
                        if (cursor === null || cursor === undefined || !_Reflect_apply(_Object_prototype_hasOwnProperty, Object(cursor), [segments[i]])) {
                          throw new Error('Expected JSON body to have path "' + pathOrObj + '"');
                        }
                        cursor = cursor[segments[i]];
                      }
                      if (arguments.length >= 2 && !deepEqualValues(cursor, expectedVal)) {
                        throw new Error('Expected JSON body path "' + pathOrObj + '" to equal ' + formatExpectVal(expectedVal) + ' but got ' + formatExpectVal(cursor));
                      }
                    } else if (pathOrObj && typeof pathOrObj === 'object') {
                      if (!deepEqualValues(parsed, pathOrObj)) {
                        throw new Error('Expected JSON body to equal ' + formatExpectVal(pathOrObj));
                      }
                    }
                  },
                  body: function(expected) {
                    const text = typeof response.data === 'string' ? response.data : _JSON_stringify(response.data || '');
                    if (arguments.length === 0) {
                      if (!text) throw new Error('Expected response body not to be empty');
                      return;
                    }
                    if (expected instanceof _RegExp) {
                      if (!expected.test(text)) throw new Error('Expected response body to match ' + _String(expected));
                      return;
                    }
                    if (text !== _String(expected)) {
                      throw new Error('Expected response body to equal ' + formatExpectVal(expected));
                    }
                  }
                }
              }
            } : undefined,
            test: function(name, fn) {
              const testName = _String(name || 'Unnamed Test');
              const startedAt = _Date.now();
              try {
                if (typeof fn === 'function') fn();
                if (collectedTestResults.length < 250) {
                  collectedTestResults.push({
                    name: testName,
                    passed: true,
                    durationMs: _Math_max(0, _Date.now() - startedAt)
                  });
                }
              } catch (err) {
                const errMsg = _normalizeGuestError(err);
                if (collectedTestResults.length < 250) {
                  collectedTestResults.push({
                    name: testName,
                    passed: false,
                    error: errMsg,
                    durationMs: _Math_max(0, _Date.now() - startedAt)
                  });
                }
              }
            },
            expect: function(actual) {
              return buildPmExpect(actual);
            }
          };

          const postman = {
            setEnvironmentVariable: function(k, v) {
              if (isForbiddenKey(k)) return;
              currentEnv[k] = _String(v);
            },
            getEnvironmentVariable: function(k) { return currentEnv[k]; },
            clearEnvironmentVariable: function(k) { delete currentEnv[k]; },
            setGlobalVariable: function(k, v) {
              if (isForbiddenKey(k)) return;
              currentVars[k] = _String(v);
            },
            getGlobalVariable: function(k) { return currentVars[k]; },
            clearGlobalVariable: function(k) { delete currentVars[k]; },
            setNextRequest: function(target) {
              nextRequestSet = true;
              nextRequestTarget = target === null ? null : _String(target);
            }
          };

          const rawBody = response
            ? (typeof response.data === 'string' ? response.data : _JSON_stringify(response.data || ''))
            : '';
          const responseCode = response ? { code: response.status, name: response.statusText } : { code: 0, name: '' };
          const responseTime = response ? (response.timeMs || 0) : 0;
          const responseHeaders = response ? (response.headers || {}) : {};
          const tests = {};

          globalThis.pm = pm;
          globalThis.postman = postman;
          globalThis.response = rawBody;
          globalThis.responseBody = rawBody;
          globalThis.responseCode = responseCode;
          globalThis.responseTime = responseTime;
          globalThis.responseHeaders = responseHeaders;
          globalThis.tests = tests;

          function appendLegacyTests() {
            const legacyKeys = _Object_keys(tests);
            for (let i = 0; i < legacyKeys.length; i++) {
              const k = legacyKeys[i];
              if (isForbiddenKey(k)) continue;
              if (collectedTestResults.length >= 250) break;
              const passed = Boolean(tests[k]);
              collectedTestResults.push({
                name: _String(k),
                passed: passed,
                error: passed ? undefined : ('Legacy assertion "' + _String(k) + '" evaluated to false')
              });
            }
          }

          function finalizeSuccess() {
            if (scriptSettled) return;
            scriptSettled = true;
            appendLegacyTests();
            const mutatedMethod = pm.request && typeof pm.request.__getMutatedMethod === 'function'
              ? pm.request.__getMutatedMethod()
              : undefined;
            const mutatedBody = pm.request && typeof pm.request.__getMutatedBody === 'function'
              ? pm.request.__getMutatedBody()
              : undefined;
            const mutatedAuth = pm.request && typeof pm.request.__getMutatedAuth === 'function'
              ? pm.request.__getMutatedAuth()
              : undefined;
            const mutatedReq = pm.request ? {
              ...(mutatedMethod ? { method: mutatedMethod } : {}),
              url: pm.request.url.toString(),
              queryParams: pm.request.url.query.all(),
              headers: pm.request.headers.all(),
              ...(mutatedBody ? { body: mutatedBody } : {}),
              ...(mutatedAuth ? { auth: mutatedAuth } : {})
            } : null;
            const cookieMuts = cookiesApi && typeof cookiesApi.__getMutations === 'function'
              ? cookiesApi.__getMutations()
              : [];
            finalEnvelope = safeSerializeEnvelope(true, null, currentEnv, currentCollectionVars, currentVars, mutatedReq, collectedTestResults, nextRequestSet, nextRequestTarget, cookieMuts, capturedLogs, skipRequestFlag);
          }

          function finalizeErr(err) {
            if (scriptSettled) return;
            scriptSettled = true;
            appendLegacyTests();
            finalEnvelope = safeSerializeEnvelope(false, _normalizeGuestError(err), currentEnv, currentCollectionVars, currentVars, null, collectedTestResults, nextRequestSet, nextRequestTarget, null, capturedLogs, false);
          }

          function tryFinalize() {
            if (scriptSettled) return;
            if (asyncErrorCaught) {
              finalizeErr(asyncErrorCaught);
              return;
            }
            if (mainBodyFinished && pendingSendRequestCount === 0) {
              finalizeSuccess();
            }
          }

          globalThis.__airrestDeliverSendRequest = function(callId, errMsg, resJson) {
            const entry = pendingSendRequests[callId];
            if (!entry) return;
            delete pendingSendRequests[callId];
            pendingSendRequestCount = _Math_max(0, pendingSendRequestCount - 1);

            if (errMsg) {
              const errObj = new Error(_String(errMsg));
              if (entry.callback) {
                try {
                  entry.callback(errObj, undefined);
                } catch (cbErr) {
                  if (!asyncErrorCaught) asyncErrorCaught = cbErr;
                }
                entry.resolve(undefined);
              } else {
                entry.reject(errObj);
              }
            } else {
              let parsedRes = {};
              try {
                parsedRes = resJson ? _JSON_parse(resJson) : {};
              } catch {
                parsedRes = {};
              }
              const pmRes = buildSendRequestPmResponse(parsedRes);
              if (entry.callback) {
                try {
                  entry.callback(null, pmRes);
                } catch (cbErr) {
                  if (!asyncErrorCaught) asyncErrorCaught = cbErr;
                }
                entry.resolve(pmRes);
              } else {
                entry.resolve(pmRes);
              }
            }
            tryFinalize();
          };

          globalThis.__airrestPollResult = function() {
            return finalEnvelope;
          };

          const usesTopLevelAwait = /\\bawait\\b/.test(payload.script);
          if (usesTopLevelAwait) {
            const userFn = new _AsyncFunction('pm', 'postman', 'response', 'responseBody', 'responseCode', 'responseTime', 'responseHeaders', 'tests', payload.script);
            _Promise.resolve(userFn(pm, postman, rawBody, rawBody, responseCode, responseTime, responseHeaders, tests))
              .then(function() {
                mainBodyFinished = true;
                tryFinalize();
              })
              .catch(function(err) {
                finalizeErr(err);
              });
            return null;
          }

          const userFn = new Function('pm', 'postman', 'response', 'responseBody', 'responseCode', 'responseTime', 'responseHeaders', 'tests', payload.script);
          userFn(pm, postman, rawBody, rawBody, responseCode, responseTime, responseHeaders, tests);
          mainBodyFinished = true;
          tryFinalize();
          return finalEnvelope;
        };
      })();
    `;

    const preambleHandle = context.evalCode(guestPreamble);
    if (preambleHandle.error) {
      const err = context.dump(preambleHandle.error);
      preambleHandle.error.dispose();
      throw new Error(`Failed to initialize guest sandbox: ${JSON.stringify(err)}`);
    }
    if (preambleHandle.value) {
      preambleHandle.value.dispose();
    }

    const errorFormatterCode = `
      (function() {
        const _Reflect_apply = Reflect.apply;
        const _Object_getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
        const _String = String;
        const _String_prototype_charCodeAt = String.prototype.charCodeAt;
        const _String_prototype_slice = String.prototype.slice;
        const _Math_max = Math.max;

        function getBytes(str) {
          if (!str) return 0;
          let bytes = 0;
          const len = str.length;
          for (let i = 0; i < len; i++) {
            const code = _Reflect_apply(_String_prototype_charCodeAt, str, [i]);
            if (code <= 0x7f) bytes += 1;
            else if (code <= 0x7ff) bytes += 2;
            else if (code >= 0xd800 && code <= 0xdbff && i + 1 < len) {
              const next = _Reflect_apply(_String_prototype_charCodeAt, str, [i + 1]);
              if (next >= 0xdc00 && next <= 0xdfff) { bytes += 4; i++; }
              else bytes += 3;
            } else bytes += 3;
          }
          return bytes;
        }

        function truncate(str, maxBytes) {
          if (getBytes(str) <= maxBytes) return str;
          const suffix = '... (truncated)';
          const targetBytes = _Math_max(0, maxBytes - getBytes(suffix));
          let cur = 0;
          let cut = 0;
          for (let i = 0; i < str.length; i++) {
            const code = _Reflect_apply(_String_prototype_charCodeAt, str, [i]);
            let b = 1;
            let pair = false;
            if (code > 0x7f) {
              if (code <= 0x7ff) b = 2;
              else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
                const n = _Reflect_apply(_String_prototype_charCodeAt, str, [i + 1]);
                if (n >= 0xdc00 && n <= 0xdfff) { b = 4; pair = true; }
                else b = 3;
              } else b = 3;
            }
            if (cur + b > targetBytes) break;
            cur += b;
            cut = pair ? i + 2 : i + 1;
            if (pair) i++;
          }
          return _Reflect_apply(_String_prototype_slice, str, [0, cut]) + suffix;
        }

        return function(err) {
          try {
            let str = 'Script execution failed.';
            if (typeof err === 'string') {
              str = err;
            } else if (err && typeof err === 'object') {
              try {
                const desc = _Reflect_apply(_Object_getOwnPropertyDescriptor, Object, [err, 'message']);
                if (desc && typeof desc.value === 'string') {
                  str = desc.value;
                }
              } catch {}
              if (str === 'Script execution failed.') {
                try {
                  if (typeof err.message === 'string') str = err.message;
                } catch {
                  str = 'Script execution threw an error with an unreadable message.';
                }
              }
              if (str === 'Script execution failed.') {
                try {
                  str = _String(err);
                } catch {
                  str = 'Script execution threw an uncoercible error.';
                }
              }
            } else {
              try {
                str = _String(err);
              } catch {
                str = 'Script execution threw an uncoercible value.';
              }
            }
            return truncate(str, 32768);
          } catch {
            return 'Script execution failed.';
          }
        };
      })()
    `;
    const formatRes = context.evalCode(errorFormatterCode);
    if (formatRes.error) {
      const err = context.dump(formatRes.error);
      formatRes.error.dispose();
      throw new Error(`Failed to initialize guest error boundary: ${JSON.stringify(err)}`);
    }
    errorFormatterFn = formatRes.value;

    if (/\bCryptoJS\b/.test(input.script)) {
      const cryptoHandle = context.evalCode(CRYPTO_JS_SOURCE + '\n;globalThis.CryptoJS = CryptoJS;');
      if (cryptoHandle.error) {
        cryptoHandle.error.dispose();
      } else {
        cryptoHandle.value.dispose();
      }
    }

    const payloadString = JSON.stringify({
      script: input.script,
      environment: input.environment || {},
      collectionVariables: input.collectionVariables || {},
      variables: input.variables || {},
      iterationData: input.iterationData || {},
      ...(input.info ? { info: input.info } : {}),
      ...(input.jarCookies ? { jarCookies: input.jarCookies } : {}),
      request: input.request,
      response: input.response,
      hasSendRequest: Boolean(options?.sendRequest),
    });

    interface PendingHostCall {
      callId: string;
      promise: Promise<{ callId: string; response?: ScriptSendRequestResponse; error?: string }>;
    }
    const pendingHostCalls: PendingHostCall[] = [];

    const hostSendReqFn = context.newFunction('__airrestHostSendRequest', (callIdHandle, reqJsonHandle) => {
      const callId = context.getString(callIdHandle);
      const reqJson = context.getString(reqJsonHandle);
      if (!options?.sendRequest) {
        pendingHostCalls.push({
          callId,
          promise: Promise.resolve({
            callId,
            error: 'pm.sendRequest is not available in this execution context.',
          }),
        });
        return;
      }

      let reqPayload: ScriptSendRequestPayload;
      try {
        reqPayload = JSON.parse(reqJson) as ScriptSendRequestPayload;
      } catch {
        pendingHostCalls.push({
          callId,
          promise: Promise.resolve({
            callId,
            error: 'Invalid pm.sendRequest payload.',
          }),
        });
        return;
      }

      const remainingMs = Math.max(100, asyncDeadline - Date.now());
      const p = options
        .sendRequest(reqPayload, {
          signal: options.signal,
          timeoutMs: Math.min(SCRIPT_LIMITS.SUB_REQUEST_TIMEOUT_MS, remainingMs),
        })
        .then((response) => ({ callId, response }))
        .catch((err: unknown) => ({
          callId,
          error:
            err && typeof err === 'object' && typeof (err as { message?: unknown }).message === 'string'
              ? (err as { message: string }).message
              : String(err),
        }));
      pendingHostCalls.push({ callId, promise: p });
    });
    context.setProp(context.global, '__airrestHostSendRequest', hostSendReqFn);
    hostSendReqFn.dispose();

    const payloadHandle = context.newString(payloadString);
    context.setProp(context.global, '__airrestPayload', payloadHandle);
    payloadHandle.dispose();

    deadline = Date.now() + timeoutMs;
    timedOut = false;
    if (options?.onEvalStart) {
      options.onEvalStart();
    }
    const evalHandle = context.evalCode('globalThis.__runAirrestScript(globalThis.__airrestPayload)');
    context.setProp(context.global, '__airrestPayload', context.undefined);

    const handleGuestError = (errHandle: QuickJSHandle): ScriptResult => {
      if (options?.signal?.aborted || abortedBySignal) {
        errHandle.dispose();
        return {
          success: false,
          error: 'Script execution aborted.',
          environment: { ...(input.environment || {}) },
          variables: { ...(input.variables || {}) },
        };
      }

      let errNameOrMessage = '';
      try {
        errNameOrMessage = context.getString(errHandle);
      } catch {
        // ignore
      }

      if (/out of memory/i.test(errNameOrMessage)) {
        errHandle.dispose();
        return validateScriptOutput({
          success: false,
          error: 'out of memory',
          environment: { ...(input.environment || {}) },
          variables: { ...(input.variables || {}) },
        }, input);
      }

      if (timedOut) {
        errHandle.dispose();
        return {
          success: false,
          error: 'Script execution timed out.',
          environment: { ...(input.environment || {}) },
          variables: { ...(input.variables || {}) },
        };
      }

      let message = 'Script execution failed.';
      try {
        if (errorFormatterFn) {
          const cleanupDeadline = Date.now() + 50;
          let cleanupInterrupted = false;
          runtime.setInterruptHandler(() => {
            if (options?.signal?.aborted) {
              abortedBySignal = true;
              return true;
            }
            if (Date.now() > cleanupDeadline) {
              cleanupInterrupted = true;
              return true;
            }
            return false;
          });

          const boundedRes = context.callFunction(errorFormatterFn, context.undefined, errHandle);
          if ('value' in boundedRes && boundedRes.value) {
            message = context.getString(boundedRes.value);
            boundedRes.value.dispose();
          } else if ('error' in boundedRes && boundedRes.error) {
            let errStr = '';
            try {
              errStr = context.getString(boundedRes.error);
            } catch {
              // ignore
            }
            boundedRes.error.dispose();
            if (cleanupInterrupted || errStr.includes('interrupted') || Date.now() >= cleanupDeadline) {
              cleanupInterrupted = true;
              message = 'Script execution timed out.';
            } else {
              message = 'Script execution failed.';
            }
          }
        }
      } catch {
        message = 'Script execution failed.';
      } finally {
        errHandle.dispose();
      }

      if (options?.signal?.aborted || abortedBySignal) {
        return {
          success: false,
          error: 'Script execution aborted.',
          environment: { ...(input.environment || {}) },
          variables: { ...(input.variables || {}) },
        };
      }

      const isTimeout = message.includes('interrupted') || message === 'Script execution timed out.' || Date.now() > deadline;
      const finalError = isTimeout
        ? 'Script execution timed out.'
        : describeInternalParameterRedefinition(message, input.script);

      return validateScriptOutput({
        success: false,
        error: finalError,
        environment: { ...(input.environment || {}) },
        variables: { ...(input.variables || {}) },
      }, input);
    };

    if (evalHandle.error) {
      return handleGuestError(evalHandle.error);
    }
    evalHandle.value.dispose();

    const drainPendingJobs = (): ScriptResult | null => {
      const jobsRes = runtime.executePendingJobs();
      if (jobsRes.error) {
        return handleGuestError(jobsRes.error);
      }
      return null;
    };

    const pollFinalEnvelope = (): string | null => {
      const pollRes = context.evalCode('globalThis.__airrestPollResult ? globalThis.__airrestPollResult() : null');
      if (pollRes.error) {
        pollRes.error.dispose();
        return null;
      }
      const val = context.dump(pollRes.value);
      pollRes.value.dispose();
      return typeof val === 'string' ? val : null;
    };

    const initialJobErr = drainPendingJobs();
    if (initialJobErr) return initialJobErr;

    let rawResultJson: string | null = pollFinalEnvelope();

    while (rawResultJson === null && pendingHostCalls.length > 0) {
      if (options?.signal?.aborted) {
        return {
          success: false,
          error: 'Script execution aborted.',
          environment: { ...(input.environment || {}) },
          variables: { ...(input.variables || {}) },
        };
      }

      const remainingAsyncMs = asyncDeadline - Date.now();
      if (remainingAsyncMs <= 0) {
        return {
          success: false,
          error: 'Script execution timed out.',
          environment: { ...(input.environment || {}) },
          variables: { ...(input.variables || {}) },
        };
      }

      let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
      let onAbortListener: (() => void) | null = null;
      const raceCandidates: Array<
        Promise<
          | { kind: 'call'; index: number; result: { callId: string; response?: ScriptSendRequestResponse; error?: string } }
          | { kind: 'timeout' }
          | { kind: 'abort' }
        >
      > = pendingHostCalls.map((entry, idx) =>
        entry.promise.then((result) => ({ kind: 'call' as const, index: idx, result }))
      );
      if (typeof setTimeout === 'function') {
        raceCandidates.push(
          new Promise<{ kind: 'timeout' }>((resolve) => {
            timeoutHandle = setTimeout(() => resolve({ kind: 'timeout' }), remainingAsyncMs);
          })
        );
      }
      if (options?.signal) {
        raceCandidates.push(
          new Promise<{ kind: 'abort' }>((resolve) => {
            onAbortListener = () => resolve({ kind: 'abort' });
            options.signal!.addEventListener('abort', onAbortListener, { once: true });
          })
        );
      }
      const raceResult = await Promise.race(raceCandidates);

      if (timeoutHandle !== null && typeof clearTimeout === 'function') clearTimeout(timeoutHandle);
      if (onAbortListener && options?.signal) {
        options.signal.removeEventListener('abort', onAbortListener);
      }

      if (raceResult.kind === 'abort') {
        return {
          success: false,
          error: 'Script execution aborted.',
          environment: { ...(input.environment || {}) },
          variables: { ...(input.variables || {}) },
        };
      }
      if (raceResult.kind === 'timeout') {
        return {
          success: false,
          error: 'Script execution timed out.',
          environment: { ...(input.environment || {}) },
          variables: { ...(input.variables || {}) },
        };
      }

      pendingHostCalls.splice(raceResult.index, 1);

      // Reset per-turn CPU interrupt budget (bounded by overall asyncDeadline)
      deadline = Math.min(Date.now() + timeoutMs, asyncDeadline);
      timedOut = false;

      const deliverFn = context.getProp(context.global, '__airrestDeliverSendRequest');
      const callIdArg = context.newString(raceResult.result.callId);
      const errArg = raceResult.result.error ? context.newString(raceResult.result.error) : context.null;
      const resArg = raceResult.result.response
        ? context.newString(JSON.stringify(raceResult.result.response))
        : context.null;

      const deliverRes = context.callFunction(deliverFn, context.undefined, callIdArg, errArg, resArg);
      callIdArg.dispose();
      if (raceResult.result.error) errArg.dispose();
      if (raceResult.result.response) resArg.dispose();
      deliverFn.dispose();

      if (deliverRes.error) {
        return handleGuestError(deliverRes.error);
      }
      deliverRes.value.dispose();

      const jobErr = drainPendingJobs();
      if (jobErr) return jobErr;

      rawResultJson = pollFinalEnvelope();
    }

    if (options?.signal?.aborted || abortedBySignal) {
      return {
        success: false,
        error: 'Script execution aborted.',
        environment: { ...(input.environment || {}) },
        variables: { ...(input.variables || {}) },
      };
    }

    if (timedOut) {
      return {
        success: false,
        error: 'Script execution timed out.',
        environment: { ...(input.environment || {}) },
        variables: { ...(input.variables || {}) },
      };
    }

    if (typeof rawResultJson !== 'string') {
      return {
        success: false,
        error: 'Script finished without returning a result (unresolved async operation).',
        environment: { ...(input.environment || {}) },
        variables: { ...(input.variables || {}) },
      };
    }

    if (getUtf8ByteLength(rawResultJson) > 2 * 1024 * 1024) {
      return {
        success: false,
        error: 'Script output exceeded maximum transfer limit (2 MiB).',
        environment: { ...(input.environment || {}) },
        variables: { ...(input.variables || {}) },
      };
    }

    let parsedResult: unknown;
    try {
      parsedResult = JSON.parse(rawResultJson);
    } catch {
      return {
        success: false,
        error: 'Failed to parse guest script result.',
        environment: { ...(input.environment || {}) },
        variables: { ...(input.variables || {}) },
      };
    }

    if (
      parsedResult &&
      typeof parsedResult === 'object' &&
      !Array.isArray(parsedResult) &&
      (parsedResult as Record<string, unknown>).success === false &&
      typeof (parsedResult as Record<string, unknown>).error === 'string'
    ) {
      const rec = parsedResult as Record<string, unknown>;
      const errStr = rec.error as string;
      rec.error =
        timedOut || errStr.includes('interrupted')
          ? 'Script execution timed out.'
          : describeInternalParameterRedefinition(errStr, input.script);
    }

    // 2. Strict host boundary output validation
    return validateScriptOutput(parsedResult, input);
  } finally {
    if (errorFormatterFn) {
      errorFormatterFn.dispose();
    }
    context.dispose();
    runtime.dispose();
  }
}
