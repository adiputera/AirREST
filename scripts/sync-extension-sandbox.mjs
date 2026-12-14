import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';

function loadTsExports(relPath) {
  const src = fs.readFileSync(new URL(relPath, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exportsObj = {};
  vm.runInNewContext(compiled, { exports: exportsObj }, { filename: relPath });
  return exportsObj;
}

export function renderExtensionSandboxHtml() {
  const { CRYPTO_JS_SOURCE } = loadTsExports('../packages/common/src/lib/cryptoJsSource.ts');
  const { SANDBOX_RUNTIME_CORE_SOURCE } = loadTsExports('../packages/common/src/lib/scriptSandboxRuntime.ts');

  assert.equal(/<\/script>/i.test(SANDBOX_RUNTIME_CORE_SOURCE), false, 'sandbox runtime source must not contain </script>');

  const inlineScript = `(function () {
${SANDBOX_RUNTIME_CORE_SOURCE}

      const _queueMicrotask =
        typeof queueMicrotask === 'function'
          ? queueMicrotask
          : function (fn) { _Promise.resolve().then(fn); };
      const _TextEncoder = typeof TextEncoder !== 'undefined' ? TextEncoder : null;
      const _textEncoder = _TextEncoder ? new _TextEncoder() : null;
      const _portPostMessage =
        typeof MessagePort !== 'undefined' &&
        MessagePort.prototype &&
        typeof MessagePort.prototype.postMessage === 'function'
          ? MessagePort.prototype.postMessage
          : null;

      function isValidOrigin(origin) {
        if (!origin || typeof origin !== 'string' || origin === 'null') return false;
        if (typeof location !== 'undefined' && location.ancestorOrigins && location.ancestorOrigins.length > 0) {
          if (origin !== location.ancestorOrigins[0]) return false;
        }
        if (origin.startsWith('chrome-extension://')) {
          if (typeof location !== 'undefined' && location.protocol === 'chrome-extension:' && location.origin && location.origin !== 'null') {
            return origin === location.origin;
          }
          return true;
        }
        // Allow localhost only during development / test runners
        if (location.protocol === 'http:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
          if (/^https?:\\/\\/(localhost|127\\.0\\.0\\.1)(:\\d+)?$/.test(origin)) return true;
        }
        return false;
      }

      const MAX_RETURN_PAYLOAD_BYTES = 2 * 1024 * 1024; // 2 MiB

      function measurePayloadUtf8Bytes(payload) {
        try {
          const json = _JSON_stringify(payload);
          if (_textEncoder) {
            return _textEncoder.encode(json).length;
          }
          return _getUtf8ByteLength(json);
        } catch {
          return Number.POSITIVE_INFINITY;
        }
      }

      /* Bundled CryptoJS */
${CRYPTO_JS_SOURCE}

      window.addEventListener('message', function (event) {
        if (!event.source || event.source !== window.parent) return;
        if (!isValidOrigin(event.origin)) return;
        if (!event.data || typeof event.data !== 'object') return;
        const { id, script, request, response, environment = {}, collectionVariables = {}, variables = {}, iterationData = {}, info, jarCookies = [], hasSendRequest = false } = event.data;
        if (!id || !script) return;

        const currentEnv = createNullPrototypeMap(environment);
        const currentCollectionVars = createNullPrototypeMap(collectionVariables);
        const currentVars = createNullPrototypeMap(variables);
        const currentIterationData = createNullPrototypeMap(iterationData);
        const safeInitialEnv = toSafePlainObject(currentEnv);
        const safeInitialCollectionVars = toSafePlainObject(currentCollectionVars);
        const safeInitialVars = toSafePlainObject(currentVars);
        const replyPort = event.ports && event.ports.length > 0 ? event.ports[0] : null;

        const consoleState = createConsoleCapture();
        const capturedLogs = consoleState.capturedLogs;
        const _globalObj = typeof globalThis !== 'undefined' ? globalThis : window;
        const _origConsole = _globalObj ? _globalObj.console : undefined;
        if (_globalObj) {
          _globalObj.console = consoleState.sandboxConsole;
        }
        function restoreConsole() {
          if (_globalObj && typeof _origConsole !== 'undefined') {
            _globalObj.console = _origConsole;
          }
        }

        let scriptSettled = false;
        let mainBodyFinished = false;
        const targetOrigin = event.origin;

        function normalizeBrowserTestError(err) {
          try {
            if (err && typeof err.message === 'string') return err.message;
            if (err) return _String(err);
          } catch {}
          return 'Test failed';
        }

        const ctx = buildScriptSandboxContext({
          request: request,
          response: response,
          jarCookies: jarCookies,
          info: info,
          currentEnv: currentEnv,
          currentCollectionVars: currentCollectionVars,
          currentVars: currentVars,
          currentIterationData: currentIterationData,
          canSendRequest: function () { return Boolean(hasSendRequest && replyPort); },
          dispatchSendRequest: function (callId, normalized) {
            const rpcPayload = {
              id: id,
              type: 'SEND_REQUEST',
              callId: callId,
              request: normalized
            };
            if (_portPostMessage) {
              _portPostMessage.call(replyPort, rpcPayload);
            } else {
              replyPort.postMessage(rpcPayload);
            }
          },
          normalizeTestError: normalizeBrowserTestError
        });

        function postSandboxResult(payload) {
          let safePayload = payload;
          if (measurePayloadUtf8Bytes(safePayload) > MAX_RETURN_PAYLOAD_BYTES) {
            safePayload = {
              id: id,
              success: false,
              error: 'Script output payload exceeded the 2 MiB size limit.',
              environment: safeInitialEnv,
              collectionVariables: safeInitialCollectionVars,
              variables: safeInitialVars
            };
          }
          if (replyPort) {
            if (_portPostMessage) {
              _portPostMessage.call(replyPort, safePayload);
              return;
            }
            if (typeof replyPort.postMessage === 'function') {
              replyPort.postMessage(safePayload);
              return;
            }
          }
          if (event.source && typeof event.source.postMessage === 'function') {
            event.source.postMessage(safePayload, targetOrigin);
          }
        }

        function finalizeSuccess() {
          if (scriptSettled) return;
          scriptSettled = true;
          restoreConsole();
          ctx.appendLegacyTests();

          const outPayload = {
            id: id,
            success: true,
            environment: toSafePlainObject(currentEnv),
            collectionVariables: toSafePlainObject(currentCollectionVars),
            variables: toSafePlainObject(currentVars),
            mutatedRequest: ctx.collectMutatedRequest()
          };
          const cookieMuts = ctx.cookiesApi && typeof ctx.cookiesApi.__getMutations === 'function'
            ? ctx.cookiesApi.__getMutations()
            : [];
          if (cookieMuts.length > 0) {
            outPayload.cookieMutations = cookieMuts;
          }
          if (ctx.collectedTestResults.length > 0) {
            outPayload.testResults = ctx.collectedTestResults;
          }
          if (capturedLogs.length > 0) {
            outPayload.logs = capturedLogs.slice();
          }
          if (ctx.getSkipRequestFlag()) {
            outPayload.skipRequest = true;
          }
          const nextReq = ctx.getNextRequestState();
          if (nextReq.set) {
            outPayload.nextRequest = nextReq.target;
          }
          postSandboxResult(outPayload);
        }

        function finalizeError(err) {
          if (scriptSettled) return;
          scriptSettled = true;
          restoreConsole();
          ctx.appendLegacyTests();
          let errorMessage = 'Script execution failed.';
          try {
            if (err && typeof err.message === 'string') {
              errorMessage = err.message;
            } else if (err) {
              errorMessage = _String(err);
            }
          } catch {
            errorMessage = 'Script execution failed.';
          }
          errorMessage = describeInternalParameterRedefinition(errorMessage, script);
          const errPayload = {
            id: id,
            success: false,
            error: errorMessage,
            environment: toSafePlainObject(currentEnv),
            collectionVariables: toSafePlainObject(currentCollectionVars),
            variables: toSafePlainObject(currentVars)
          };
          if (ctx.collectedTestResults.length > 0) {
            errPayload.testResults = ctx.collectedTestResults;
          }
          if (capturedLogs.length > 0) {
            errPayload.logs = capturedLogs.slice();
          }
          const nextReq = ctx.getNextRequestState();
          if (nextReq.set) {
            errPayload.nextRequest = nextReq.target;
          }
          postSandboxResult(errPayload);
        }

        function maybeFinish() {
          if (scriptSettled) return;
          const asyncErr = ctx.getAsyncErrorCaught();
          if (asyncErr) {
            finalizeError(asyncErr);
            return;
          }
          if (mainBodyFinished && ctx.getPendingSendRequestCount() === 0) {
            _queueMicrotask(function () {
              if (scriptSettled) return;
              const lateAsyncErr = ctx.getAsyncErrorCaught();
              if (lateAsyncErr) {
                finalizeError(lateAsyncErr);
              } else if (ctx.getPendingSendRequestCount() === 0) {
                finalizeSuccess();
              }
            });
          }
        }

        if (replyPort) {
          replyPort.onmessage = function (portEvent) {
            const msg = portEvent && portEvent.data;
            if (!msg || typeof msg !== 'object' || msg.id !== id || msg.type !== 'SEND_REQUEST_RESPONSE') return;
            if (ctx.deliverSendRequestResponse(msg.callId, msg.error ? _String(msg.error) : '', msg.response || {})) {
              maybeFinish();
            }
          };
        }

        try {
          const isAsync = ctx.runUserScript(
            script,
            function () {
              mainBodyFinished = true;
              maybeFinish();
            },
            function (err) {
              finalizeError(err);
            }
          );
          if (!isAsync) {
            mainBodyFinished = true;
            const asyncErr = ctx.getAsyncErrorCaught();
            if (asyncErr) {
              finalizeError(asyncErr);
            } else if (ctx.getPendingSendRequestCount() === 0) {
              finalizeSuccess();
            }
          }
        } catch (err) {
          finalizeError(err);
        }
      });
      }).call(this);`;

  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval';" />
    <title>AirREST Script Sandbox</title>
  </head>
  <body>
    <script>
${inlineScript}
    </script>
  </body>
</html>
`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const targetUrl = new URL('../apps/extension/public/sandbox.html', import.meta.url);
  const rendered = renderExtensionSandboxHtml();
  if (process.argv.includes('--check')) {
    const existing = fs.readFileSync(targetUrl, 'utf8');
    if (existing !== rendered) {
      console.error('apps/extension/public/sandbox.html is out of sync with packages/common/src/lib/scriptSandboxRuntime.ts. Run: node scripts/sync-extension-sandbox.mjs');
      process.exit(1);
    }
    console.log('sandbox.html is in sync with scriptSandboxRuntime.ts');
  } else {
    fs.writeFileSync(targetUrl, rendered, 'utf8');
    console.log('Generated apps/extension/public/sandbox.html');
  }
}
