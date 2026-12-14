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
import {
  describeInternalParameterRedefinition,
  UTF8_HELPERS_SOURCE,
  SANDBOX_RUNTIME_CORE_SOURCE,
} from '@airrest/common/sandbox-runtime';
import type { ScriptSendRequestHandler } from '@airrest/common/platform';
import { CRYPTO_JS_SOURCE } from '@airrest/common/crypto';

let quickJsModulePromise: Promise<QuickJSWASMModule> | null = null;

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
    const guestPreamble = `
      (function() {
        ${SANDBOX_RUNTIME_CORE_SOURCE}

        // Stub console to prevent ReferenceError while avoiding unvetted host output
        const _noop = function() {};
        globalThis.console = {
          log: _noop,
          info: _noop,
          warn: _noop,
          error: _noop,
          debug: _noop
        };

        function _normalizeGuestError(err) {
          try {
            if (typeof err === 'string') {
              return err;
            }
            if (err && typeof err === 'object') {
              try {
                const desc = _Reflect_apply(_Object_getOwnPropertyDescriptor, _Object, [err, 'message']);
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
            const ts = typeof entry.timestamp === 'number' && _Number_isFinite(entry.timestamp) ? Math.round(entry.timestamp) : 0;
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
              if (typeof c.expires === 'number' && _Number_isFinite(c.expires)) item += ',"expires":' + _String(c.expires);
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

        globalThis.__runAirrestScript = function(payloadStr) {
          const payload = _JSON_parse(payloadStr);
          const currentEnv = createNullPrototypeMap(payload.environment);
          const currentCollectionVars = createNullPrototypeMap(payload.collectionVariables);
          const currentVars = createNullPrototypeMap(payload.variables);
          const currentIterationData = createNullPrototypeMap(payload.iterationData);

          const consoleState = createConsoleCapture();
          globalThis.console = consoleState.sandboxConsole;

          let finalEnvelope = null;
          let scriptSettled = false;
          let mainBodyFinished = false;

          const ctx = buildScriptSandboxContext({
            request: payload.request,
            response: payload.response,
            jarCookies: payload.jarCookies,
            info: payload.info,
            currentEnv: currentEnv,
            currentCollectionVars: currentCollectionVars,
            currentVars: currentVars,
            currentIterationData: currentIterationData,
            canSendRequest: function() {
              return Boolean(payload.hasSendRequest && typeof globalThis.__airrestHostSendRequest === 'function');
            },
            dispatchSendRequest: function(callId, normalized) {
              globalThis.__airrestHostSendRequest(callId, _JSON_stringify(normalized));
            },
            normalizeTestError: _normalizeGuestError
          });

          globalThis.pm = ctx.pm;
          globalThis.postman = ctx.postman;
          globalThis.response = ctx.rawBody;
          globalThis.responseBody = ctx.rawBody;
          globalThis.responseCode = ctx.responseCode;
          globalThis.responseTime = ctx.responseTime;
          globalThis.responseHeaders = ctx.responseHeaders;
          globalThis.tests = ctx.tests;

          function finalizeSuccess() {
            if (scriptSettled) return;
            scriptSettled = true;
            ctx.appendLegacyTests();
            const cookieMuts = ctx.cookiesApi && typeof ctx.cookiesApi.__getMutations === 'function'
              ? ctx.cookiesApi.__getMutations()
              : [];
            const nextReq = ctx.getNextRequestState();
            finalEnvelope = safeSerializeEnvelope(
              true,
              null,
              currentEnv,
              currentCollectionVars,
              currentVars,
              ctx.collectMutatedRequest() || null,
              ctx.collectedTestResults,
              nextReq.set,
              nextReq.target,
              cookieMuts,
              consoleState.capturedLogs,
              ctx.getSkipRequestFlag()
            );
          }

          function finalizeErr(err) {
            if (scriptSettled) return;
            scriptSettled = true;
            ctx.appendLegacyTests();
            const nextReq = ctx.getNextRequestState();
            finalEnvelope = safeSerializeEnvelope(
              false,
              _normalizeGuestError(err),
              currentEnv,
              currentCollectionVars,
              currentVars,
              null,
              ctx.collectedTestResults,
              nextReq.set,
              nextReq.target,
              null,
              consoleState.capturedLogs,
              false
            );
          }

          function tryFinalize() {
            if (scriptSettled) return;
            const asyncErr = ctx.getAsyncErrorCaught();
            if (asyncErr) {
              finalizeErr(asyncErr);
              return;
            }
            if (mainBodyFinished && ctx.getPendingSendRequestCount() === 0) {
              finalizeSuccess();
            }
          }

          globalThis.__airrestDeliverSendRequest = function(callId, errMsg, resJson) {
            let parsedRes = {};
            if (!errMsg && resJson) {
              try {
                parsedRes = _JSON_parse(resJson);
              } catch {
                parsedRes = {};
              }
            }
            if (ctx.deliverSendRequestResponse(callId, errMsg, parsedRes)) {
              tryFinalize();
            }
          };

          globalThis.__airrestPollResult = function() {
            return finalEnvelope;
          };

          const isAsync = ctx.runUserScript(
            payload.script,
            function() {
              mainBodyFinished = true;
              tryFinalize();
            },
            function(err) {
              finalizeErr(err);
            }
          );
          if (!isAsync) {
            mainBodyFinished = true;
            tryFinalize();
            return finalEnvelope;
          }
          return null;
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

        ${UTF8_HELPERS_SOURCE}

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
            return _truncateUtf8(str, 32768);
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
