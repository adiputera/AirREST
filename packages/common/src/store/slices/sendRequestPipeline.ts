import type { ApiRequest, ApiResponse, AuthConfig, HistoryItem } from '../../types/api';
import type { ScriptConsoleEntry, ScriptRequest, ScriptSubRequestTrace } from '../../types/platform';
import { revokeBlobUrl } from '../../lib/blobManager';
import { executeApiRequest, interpolateVariables } from '../../lib/fetcher';
import { getLocalIgnoreSslErrors } from '../storeHelpers';
import {
  materializeAuthForTransport,
  resolveEffectiveRequestAuth,
  withEffectiveAuth,
} from '../../lib/authHeaders';
import { ensureFreshOAuth2Auth } from '../../lib/oauth2Client';
import { executePostResponseScript, executePreRequestScript } from '../../lib/scriptRunner';
import {
  applyScriptMutatedBodyAndMethod,
  authConfigToScriptAuth,
  createHostSendRequestHandler,
  scriptAuthToAuthConfig,
} from '../../lib/scriptAuth';
import {
  applyVariableUpdatesToCurrentValues,
  buildVariableMap,
  diffVariableMapChanges,
  findCollectionContainingItem,
  resolveEffectiveVariables,
} from '../../lib/variables';
import { getScopeCacheKey } from '../../workspace/scopeCache';
import { cloneRequestPreservingAttachments, generateId } from '../storeHelpers';
import type { StoreSliceContext } from '../sliceContext';

export async function executeSendRequestPipeline(ctx: StoreSliceContext): Promise<void> {
  const { set, get, boundAdapter, refs, helpers } = ctx;
  const {
    beginAsyncOperation,
    completeAsyncOperation,
    isAsyncOperationCurrent,
    safeReleaseRawBody,
    safeEvictRawBodiesToBudget,
    revokeUnreferencedResponses,
  } = helpers;
    const state = get();
    const activeReq = state.tabs.find((t) => t.id === state.activeTabId);
    if (!activeReq || !activeReq.url.trim() || state.isLoading) return;
    const owningCollection = findCollectionContainingItem(state.collections, activeReq.id);
    const resolvedAuth = resolveEffectiveRequestAuth(activeReq, state.collections, owningCollection?.id);
    const resolvedActiveReq = withEffectiveAuth(activeReq, resolvedAuth.effectiveAuth);
    const capturedRequest = cloneRequestPreservingAttachments(resolvedActiveReq);

    const operation = beginAsyncOperation();
    refs.activeRequestOperation = operation;
    refs.activeRequestTabId = activeReq.id;
    set((s) => {
      const prevTabResponse = s.tabResponses?.[activeReq.id];
      const prevActive = s.activeTabId === activeReq.id ? s.activeResponse : undefined;
      const remainingTabResponses = Object.entries(s.tabResponses || {})
        .filter(([tabId]) => tabId !== activeReq.id)
        .map(([, res]) => res);
      revokeUnreferencedResponses(
        [prevTabResponse, prevActive],
        remainingTabResponses,
        [
          s.history,
          ...Object.values(s.scopeCache || {}).map((e) => e.history),
          ...Object.values(s.offlineScopeCache || {}).map((e) => e.history),
        ]
      );

      const nextTabResponses = { ...(s.tabResponses || {}) };
      delete nextTabResponses[activeReq.id];
      return {
        isLoading: true,
        activeResponse: null,
        tabResponses: nextTabResponses,
      };
    });

    let pendingResponseCleanup: { blobUrl?: string; rawBodyId?: string } | null = null;
    try {
      // 1. Collect active environment and owning collection variables
      const activeEnv = state.environments.find((e) => e.id === state.activeEnvironmentId);
      const envVarsMap = buildVariableMap(activeEnv?.variables);
      const colVarsMap = buildVariableMap(owningCollection?.variables);

      // Construct script request snapshot (including resolved effective auth)
      const scriptRequest: ScriptRequest = {
        url: activeReq.url,
        method: activeReq.method,
        headers: activeReq.headers,
        params: activeReq.params,
        auth: authConfigToScriptAuth(resolvedAuth.effectiveAuth),
        body: {
          mode: activeReq.bodyType,
          raw: activeReq.bodyContent,
          urlencoded: activeReq.bodyUrlEncoded,
          formdata: activeReq.bodyFormData?.map((f) => ({ key: f.key, value: f.value, enabled: f.enabled })),
        },
      };

      const scriptSubRequests: ScriptSubRequestTrace[] = [];
      const preRequestUrl = interpolateVariables(activeReq.url || '', { ...colVarsMap, ...envVarsMap });
      const preJarCookies =
        activeReq.preRequestScript && activeReq.preRequestScript.trim() && get().getCookiesForRequestUrl
          ? await get().getCookiesForRequestUrl(preRequestUrl).catch(() => [])
          : [];

      // 2. Execute Pre-request Script (if present)
      const scriptResult = await executePreRequestScript(
        activeReq.preRequestScript || '',
        envVarsMap,
        {},
        {
          signal: operation.controller.signal,
          scriptExecutor: boundAdapter?.scriptExecutor,
          request: scriptRequest,
          info: {
            eventName: 'prerequest',
            requestName: activeReq.name,
            requestId: activeReq.id,
            iteration: 0,
            iterationCount: 1,
          },
          collectionVariables: colVarsMap,
          ...(preJarCookies.length > 0 ? { jarCookies: preJarCookies } : {}),
          sendRequest: createHostSendRequestHandler({
            stage: 'pre-request',
            testTransport: boundAdapter?.transport,
            traces: scriptSubRequests,
          }),
        }
      );

      if (!isAsyncOperationCurrent(operation)) return;

      const combinedScriptLogs: ScriptConsoleEntry[] = (scriptResult.logs || []).map((entry) => ({
        ...entry,
        stage: 'pre-request',
      }));

      if (scriptResult.success && scriptResult.cookieMutations?.length && get().applyCookieMutations) {
        await get().applyCookieMutations(scriptResult.cookieMutations).catch(() => {});
        if (!isAsyncOperationCurrent(operation)) return;
      }

      if (!scriptResult.success) {
        const scriptError = scriptResult.error || 'The pre-request script failed before the request could be sent.';
        const scriptFailureResponse: ApiResponse = {
          status: 0,
          statusText: 'Pre-request Script Failed',
          timeMs: 0,
          sizeBytes: 0,
          headers: {},
          data: 'Request was not sent because its pre-request script failed.',
          isError: true,
          errorDetail: scriptError,
          scriptError,
          scriptErrorStage: 'pre-request',
          scriptLogs: combinedScriptLogs.length > 0 ? [...combinedScriptLogs] : undefined,
          scriptSubRequests: scriptSubRequests.length > 0 ? [...scriptSubRequests] : undefined,
          requestUrl: activeReq.url,
          timestamp: Date.now(),
        };

        set((s) => {
          const isCurrentTab = s.activeTabId === activeReq.id;
          const tabStillExists = s.tabs.some((t) => t.id === activeReq.id);
          return {
            ...(isCurrentTab ? { activeResponse: scriptFailureResponse } : {}),
            tabResponses: tabStillExists
              ? { ...(s.tabResponses || {}), [activeReq.id]: scriptFailureResponse }
              : (s.tabResponses || {}),
            isLoading: false,
          };
        });
        return;
      }

      // Update environment with any modifications made by pm.environment (updates currentValue ONLY without upstream sync)
      if (activeEnv) {
        const preEnvDiff = diffVariableMapChanges(envVarsMap, scriptResult.environment);
        if (Object.keys(preEnvDiff.updates).length > 0 || preEnvDiff.unsetKeys.length > 0) {
          set((s) => ({
            environments: s.environments.map((e) => {
              if (e.id !== activeEnv.id) return e;
              const { variables: updatedVariables } = applyVariableUpdatesToCurrentValues(
                e.variables,
                preEnvDiff.updates,
                preEnvDiff.unsetKeys,
                generateId,
              );
              return {
                ...e,
                variables: updatedVariables,
                updatedAt: Date.now(),
              };
            }),
          }));
        }
      }

      // Update owning collection with any modifications made by pm.collectionVariables (updates currentValue ONLY)
      const postPreColVarsMap = scriptResult.collectionVariables ?? colVarsMap;
      if (owningCollection) {
        const preColDiff = diffVariableMapChanges(colVarsMap, postPreColVarsMap);
        if (Object.keys(preColDiff.updates).length > 0 || preColDiff.unsetKeys.length > 0) {
          get().applyCollectionVariableMutations(owningCollection.id, preColDiff.updates, preColDiff.unsetKeys);
        }
      }

      // Resolve variables following precedence: Collection < Environment < Local
      const finalVariables = resolveEffectiveVariables({
        collectionVariables: postPreColVarsMap,
        environmentVariables: scriptResult.environment,
        localVariables: scriptResult.variables,
      });

      if (scriptResult.skipRequest) {
        const skippedResponse: ApiResponse = {
          status: 0,
          statusText: 'Skipped',
          timeMs: 0,
          sizeBytes: 0,
          headers: {},
          data: '',
          isError: false,
          skippedByScript: true,
          testResults: scriptResult.testResults,
          scriptLogs: combinedScriptLogs.length > 0 ? [...combinedScriptLogs] : undefined,
          scriptSubRequests: scriptSubRequests.length > 0 ? [...scriptSubRequests] : undefined,
          requestUrl: activeReq.url,
          timestamp: Date.now(),
        };

        set((s) => {
          const isCurrentTab = s.activeTabId === activeReq.id;
          const tabStillExists = s.tabs.some((t) => t.id === activeReq.id);
          return {
            ...(isCurrentTab ? { activeResponse: skippedResponse } : {}),
            tabResponses: tabStillExists
              ? { ...(s.tabResponses || {}), [activeReq.id]: skippedResponse }
              : (s.tabResponses || {}),
            isLoading: false,
          };
        });
        return;
      }

      // If the script mutated the request (method, query params, headers, url, body, auth):
      let reqToSend = resolvedActiveReq;
      let effectiveDispatchAuth: AuthConfig = resolvedAuth.effectiveAuth;
      let scriptAuthOverridden = false;
      if (scriptResult.mutatedRequest) {
        const {
          url: mutatedUrl,
          queryParams: mutatedQueryParams,
          headers: mutatedHeaders,
          auth: mutatedAuth,
        } = scriptResult.mutatedRequest;
        let effectiveUrl = resolvedActiveReq.url;
        let effectiveParams = resolvedActiveReq.params;
        let effectiveHeaders = resolvedActiveReq.headers;

        if (mutatedQueryParams && mutatedQueryParams.length > 0) {
          effectiveParams = mutatedQueryParams.map((qp) => {
            const existing = (resolvedActiveReq.params || []).find((p) => p.key === qp.key);
            return {
              id: existing?.id || generateId(),
              key: qp.key,
              value: qp.value,
              enabled: true,
              description: existing?.description,
            };
          });
          if (mutatedUrl) {
            effectiveUrl = mutatedUrl;
          }
        } else if (mutatedUrl) {
          effectiveUrl = mutatedUrl;
        }

        if (mutatedHeaders && mutatedHeaders.length > 0) {
          effectiveHeaders = mutatedHeaders.map((mh) => {
            const existing = (resolvedActiveReq.headers || []).find((h) => h.key.toLowerCase() === mh.key.toLowerCase());
            return {
              id: existing?.id || generateId(),
              key: mh.key,
              value: mh.value,
              enabled: true,
              description: existing?.description,
            };
          });
        }

        if (mutatedAuth) {
          effectiveDispatchAuth = scriptAuthToAuthConfig(mutatedAuth, resolvedAuth.effectiveAuth);
          scriptAuthOverridden = true;
        }

        const mutatedBodyAndMethod = applyScriptMutatedBodyAndMethod(resolvedActiveReq, scriptResult.mutatedRequest);

        reqToSend = {
          ...resolvedActiveReq,
          ...mutatedBodyAndMethod,
          url: effectiveUrl,
          params: effectiveParams,
          headers: effectiveHeaders,
          auth: effectiveDispatchAuth,
        };
      }

      // 3. Pre-flight OAuth 2.0 refresh, materialize concrete transport auth, and dispatch API request (with 1x 401 retry)
      const oauth2ScopeKey = get().getActiveOAuth2ScopeKey();
      let workingOAuth2Tokens = { ...(get().oauth2Tokens || {}) };
      let canRetryOAuth401 = false;

      const recordRefreshedToken = (refreshed: import('../../types/api').StoredOAuth2Token) => {
        workingOAuth2Tokens = { ...workingOAuth2Tokens, [refreshed.id]: refreshed };
        if (!isAsyncOperationCurrent(operation) || refs.isStoreDisposed) return;
        if (get().getActiveOAuth2ScopeKey() === oauth2ScopeKey) {
          set((s) => ({
            oauth2Tokens: {
              ...(s.oauth2Tokens || {}),
              [refreshed.id]: refreshed,
            },
            oauth2TokensScopeKey: oauth2ScopeKey,
          }));
        }
      };

      if (effectiveDispatchAuth.type === 'oauth2') {
        const preflightOAuth = await ensureFreshOAuth2Auth({
          auth: effectiveDispatchAuth,
          scopeKey: oauth2ScopeKey,
          interpolate: (tmpl) => interpolateVariables(tmpl, finalVariables),
          localTokensById: workingOAuth2Tokens,
          adapter: boundAdapter,
          signal: operation.controller.signal,
          onTokenRefreshed: recordRefreshedToken,
        });
        if (!isAsyncOperationCurrent(operation)) return;
        effectiveDispatchAuth = preflightOAuth.auth;
        canRetryOAuth401 = preflightOAuth.canRetryOn401;
      }

      const buildConcreteDispatchReq = (authCfg: AuthConfig) => {
        if (authCfg.type !== 'oauth2') return reqToSend;
        const materialized = materializeAuthForTransport(
          authCfg,
          workingOAuth2Tokens,
          (tmpl) => interpolateVariables(tmpl, finalVariables),
        );
        return withEffectiveAuth(reqToSend, materialized);
      };

      const cookieCfg = get().cookieSettings || { sendCookies: true, saveCookies: true };
      const resolveDispatchJarCookies = async (targetReq: ApiRequest) => {
        if (cookieCfg.sendCookies === false || !get().getCookiesForRequestUrl) return [];
        const resolvedUrl = interpolateVariables(targetReq.url || '', finalVariables);
        return await get().getCookiesForRequestUrl(resolvedUrl).catch(() => []);
      };

      let finalDispatchReq = buildConcreteDispatchReq(effectiveDispatchAuth);
      let dispatchJarCookies = await resolveDispatchJarCookies(finalDispatchReq);
      if (!isAsyncOperationCurrent(operation)) return;

      const globalDefaults = get().requestDefaults;
      const supportsManualRedirects = Boolean(boundAdapter?.capabilities?.supportsManualRedirectResponse);
      const supportsIgnoreSsl = Boolean(boundAdapter?.capabilities?.supportsIgnoreSslErrors);
      const singleRequestOptions = {
        sendCookies: cookieCfg.sendCookies !== false,
        saveCookies: cookieCfg.saveCookies !== false,
        jarCookies: dispatchJarCookies,
        timeoutMs: finalDispatchReq.settings?.timeoutMs ?? globalDefaults?.timeoutMs,
        followRedirects: supportsManualRedirects
          ? (finalDispatchReq.settings?.followRedirects ?? globalDefaults?.followRedirects ?? true)
          : true,
        ignoreSslErrors:
          supportsIgnoreSsl &&
          (getLocalIgnoreSslErrors(activeReq.id) || Boolean(globalDefaults?.ignoreSslErrors)),
      };

      let response = await executeApiRequest(
        finalDispatchReq,
        finalVariables,
        operation.controller.signal,
        boundAdapter,
        singleRequestOptions
      );
      pendingResponseCleanup = { blobUrl: response.blobUrl, rawBodyId: response.rawBodyId };
      if (!isAsyncOperationCurrent(operation)) {
        revokeBlobUrl(response.blobUrl);
        safeReleaseRawBody(response.rawBodyId);
        pendingResponseCleanup = null;
        return;
      }

      if (
        response.status === 401 &&
        !response.failureKind &&
        effectiveDispatchAuth.type === 'oauth2' &&
        canRetryOAuth401
      ) {
        const retryOAuth = await ensureFreshOAuth2Auth({
          auth: effectiveDispatchAuth,
          scopeKey: oauth2ScopeKey,
          interpolate: (tmpl) => interpolateVariables(tmpl, finalVariables),
          localTokensById: workingOAuth2Tokens,
          adapter: boundAdapter,
          forceRefresh: true,
          signal: operation.controller.signal,
          onTokenRefreshed: recordRefreshedToken,
        });
        if (!isAsyncOperationCurrent(operation)) {
          revokeBlobUrl(response.blobUrl);
          safeReleaseRawBody(response.rawBodyId);
          pendingResponseCleanup = null;
          return;
        }
        if (retryOAuth.refreshedToken && !retryOAuth.refreshError) {
          revokeBlobUrl(response.blobUrl);
          safeReleaseRawBody(response.rawBodyId);
          pendingResponseCleanup = null;
          finalDispatchReq = buildConcreteDispatchReq(retryOAuth.auth);
          dispatchJarCookies = await resolveDispatchJarCookies(finalDispatchReq);
          if (!isAsyncOperationCurrent(operation)) return;
          response = await executeApiRequest(
            finalDispatchReq,
            finalVariables,
            operation.controller.signal,
            boundAdapter,
            {
              ...singleRequestOptions,
              jarCookies: dispatchJarCookies,
            }
          );
          pendingResponseCleanup = { blobUrl: response.blobUrl, rawBodyId: response.rawBodyId };
          if (!isAsyncOperationCurrent(operation)) {
            revokeBlobUrl(response.blobUrl);
            safeReleaseRawBody(response.rawBodyId);
            pendingResponseCleanup = null;
            return;
          }
        }
      }

      const effectiveResponseUrl = response.requestUrl || interpolateVariables(finalDispatchReq.url || '', finalVariables);
      if (!response.failureKind && cookieCfg.saveCookies !== false && get().captureResponseSetCookies) {
        await get()
          .captureResponseSetCookies(effectiveResponseUrl, response.setCookieHeaders || response.headers)
          .catch(() => {});
        if (!isAsyncOperationCurrent(operation)) {
          revokeBlobUrl(response.blobUrl);
          safeReleaseRawBody(response.rawBodyId);
          pendingResponseCleanup = null;
          return;
        }
      }

      let effectiveCapturedRequest =
        effectiveDispatchAuth.type === 'oauth2'
          ? cloneRequestPreservingAttachments(finalDispatchReq)
          : capturedRequest;

      if (
        (effectiveDispatchAuth.type === 'awsv4' ||
          effectiveDispatchAuth.type === 'jwt' ||
          effectiveDispatchAuth.type === 'digest' ||
          effectiveDispatchAuth.type === 'oauth1' ||
          effectiveDispatchAuth.type === 'hawk' ||
          effectiveDispatchAuth.type === 'edgegrid' ||
          effectiveDispatchAuth.type === 'asap') &&
        response.signedAuthMeta
      ) {
        const snapBase = cloneRequestPreservingAttachments(capturedRequest);
        const meta = response.signedAuthMeta;
        const nextHeaders = [...(snapBase.headers || [])];
        const nextParams = [...(snapBase.params || [])];
        let nextUrlEncoded = snapBase.bodyUrlEncoded;
        if (meta.mode === 'header' && meta.headers) {
          for (const [k, v] of Object.entries(meta.headers)) {
            const lowerK = k.toLowerCase();
            const existingIdx = nextHeaders.findIndex((h) => String(h.key ?? '').trim().toLowerCase() === lowerK);
            const row = { id: generateId(), key: k, value: v, enabled: true };
            if (existingIdx >= 0) nextHeaders[existingIdx] = row;
            else nextHeaders.push(row);
          }
        } else if (meta.mode === 'query' && meta.queryParams) {
          for (const [k, v] of meta.queryParams) {
            const lowerK = k.toLowerCase();
            const existingIdx = nextParams.findIndex((p) => String(p.key ?? '').trim().toLowerCase() === lowerK);
            const row = { id: generateId(), key: k, value: v, enabled: true };
            if (existingIdx >= 0) nextParams[existingIdx] = row;
            else nextParams.push(row);
          }
        } else if (meta.mode === 'body' && meta.bodyParams) {
          const updatedBodyRows = [...(snapBase.bodyUrlEncoded || [])];
          for (const [k, v] of meta.bodyParams) {
            const lowerK = k.toLowerCase();
            const existingIdx = updatedBodyRows.findIndex((p) => String(p.key ?? '').trim().toLowerCase() === lowerK);
            const row = { id: generateId(), key: k, value: v, enabled: true };
            if (existingIdx >= 0) updatedBodyRows[existingIdx] = row;
            else updatedBodyRows.push(row);
          }
          nextUrlEncoded = updatedBodyRows;
        }
        effectiveCapturedRequest = {
          ...snapBase,
          auth: { type: 'none' },
          headers: nextHeaders,
          params: nextParams,
          ...(nextUrlEncoded !== snapBase.bodyUrlEncoded ? { bodyUrlEncoded: nextUrlEncoded } : {}),
        };
      }

      // 4. Execute Post-response script (tests, token extraction)
      let scriptError: string | undefined;
      let scriptErrorStage: ApiResponse['scriptErrorStage'];
      let postScriptTestResults: ApiResponse['testResults'];
      const updatedKeys: string[] = [];
      const updatedCollectionKeys: string[] = [];

      if (!response.failureKind && activeReq.postResponseScript && activeReq.postResponseScript.trim()) {
        const postJarCookies = get().getCookiesForRequestUrl
          ? await get().getCookiesForRequestUrl(effectiveResponseUrl).catch(() => [])
          : [];
        const postScriptResult = await executePostResponseScript(
          activeReq.postResponseScript,
          response,
          scriptResult.environment,
          scriptResult.variables,
          {
            signal: operation.controller.signal,
            scriptExecutor: boundAdapter?.scriptExecutor,
            request: scriptRequest,
            info: {
              eventName: 'test',
              requestName: activeReq.name,
              requestId: activeReq.id,
              iteration: 0,
              iterationCount: 1,
            },
            collectionVariables: postPreColVarsMap,
            ...(postJarCookies.length > 0 ? { jarCookies: postJarCookies } : {}),
            sendRequest: createHostSendRequestHandler({
              stage: 'post-response',
              testTransport: boundAdapter?.transport,
              traces: scriptSubRequests,
            }),
          }
        );

        if (!isAsyncOperationCurrent(operation)) {
          revokeBlobUrl(response.blobUrl);
          safeReleaseRawBody(response.rawBodyId);
          pendingResponseCleanup = null;
          return;
        }

        if (postScriptResult.logs?.length) {
          for (const entry of postScriptResult.logs) {
            combinedScriptLogs.push({ ...entry, stage: 'post-response' });
          }
        }

        if (postScriptResult.success && postScriptResult.cookieMutations?.length && get().applyCookieMutations) {
          await get().applyCookieMutations(postScriptResult.cookieMutations).catch(() => {});
          if (!isAsyncOperationCurrent(operation)) {
            revokeBlobUrl(response.blobUrl);
            safeReleaseRawBody(response.rawBodyId);
            pendingResponseCleanup = null;
            return;
          }
        }

        if (postScriptResult.testResults && postScriptResult.testResults.length > 0) {
          postScriptTestResults = postScriptResult.testResults;
        }

        if (postScriptResult.success) {
          if (activeEnv) {
            const postEnvDiff = diffVariableMapChanges(scriptResult.environment, postScriptResult.environment);
            if (Object.keys(postEnvDiff.updates).length > 0 || postEnvDiff.unsetKeys.length > 0) {
              set((s) => ({
                environments: s.environments.map((e) => {
                  if (e.id !== activeEnv.id) return e;
                  const { variables: updatedVariables, changedKeys } = applyVariableUpdatesToCurrentValues(
                    e.variables,
                    postEnvDiff.updates,
                    postEnvDiff.unsetKeys,
                    generateId,
                  );
                  updatedKeys.push(...changedKeys);
                  return {
                    ...e,
                    variables: updatedVariables,
                    updatedAt: Date.now(),
                  };
                }),
              }));
            }
          }
          if (owningCollection) {
            const postColVarsMap = postScriptResult.collectionVariables ?? postPreColVarsMap;
            const postColDiff = diffVariableMapChanges(postPreColVarsMap, postColVarsMap);
            if (Object.keys(postColDiff.updates).length > 0 || postColDiff.unsetKeys.length > 0) {
              const colChanged = get().applyCollectionVariableMutations(
                owningCollection.id,
                postColDiff.updates,
                postColDiff.unsetKeys,
              );
              updatedCollectionKeys.push(...colChanged);
            }
          }
        } else if (postScriptResult.error) {
          scriptError = postScriptResult.error;
          scriptErrorStage = 'post-response';
        }
      }

      const finalResponse: ApiResponse = {
        ...response,
        scriptError,
        scriptErrorStage,
        testResults: postScriptTestResults,
        scriptLogs: combinedScriptLogs.length > 0 ? [...combinedScriptLogs] : undefined,
        scriptSubRequests: scriptSubRequests.length > 0 ? [...scriptSubRequests] : undefined,
        scriptAuthOverridden: scriptAuthOverridden || undefined,
        updatedEnvVars: updatedKeys.length > 0 ? updatedKeys : undefined,
        updatedCollectionVars: updatedCollectionKeys.length > 0 ? updatedCollectionKeys : undefined,
        capturedRequest: effectiveCapturedRequest,
      };

      const historyResponse: ApiResponse = {
        ...finalResponse,
        scriptLogs: undefined,
      };

      const historyEntry: HistoryItem = {
        id: generateId(),
        request: cloneRequestPreservingAttachments(
          effectiveDispatchAuth.type === 'awsv4' ||
            effectiveDispatchAuth.type === 'jwt' ||
            effectiveDispatchAuth.type === 'oauth1' ||
            effectiveDispatchAuth.type === 'hawk' ||
            effectiveDispatchAuth.type === 'edgegrid' ||
            effectiveDispatchAuth.type === 'asap'
            ? capturedRequest
            : effectiveCapturedRequest
        ),
        response: historyResponse,
        timestamp: Date.now(),
      };

      set((s) => {
        const isCurrentTab = s.activeTabId === activeReq.id;
        const tabStillExists = s.tabs.some((t) => t.id === activeReq.id);

        const evictedHistory = s.history.slice(49);
        const newHistory = [historyEntry, ...s.history].slice(0, 50);
        const updatedTabResponses = tabStillExists
          ? {
            ...(s.tabResponses || {}),
            [activeReq.id]: finalResponse,
          }
          : (s.tabResponses || {});

        pendingResponseCleanup = null;
        const nextActiveResponse = isCurrentTab ? finalResponse : s.activeResponse;
        const protectedResponses = [
          nextActiveResponse,
          ...Object.values(updatedTabResponses),
        ];
        revokeUnreferencedResponses(
          evictedHistory.map((entry) => entry.response),
          protectedResponses,
          [newHistory],
          [
            ...Object.values(s.scopeCache || {}).map((e) => e.history),
            ...Object.values(s.offlineScopeCache || {}).map((e) => e.history),
          ]
        );

        const pinnedRawIds = new Set<string>();
        for (const res of protectedResponses) {
          if (res?.rawBodyId) pinnedRawIds.add(res.rawBodyId);
        }
        if (finalResponse.rawBodyId) pinnedRawIds.add(finalResponse.rawBodyId);
        safeEvictRawBodiesToBudget(pinnedRawIds);

        if (s.workspaceMode === 'offline') {
          return {
            ...(isCurrentTab ? { activeResponse: finalResponse } : {}),
            tabResponses: updatedTabResponses,
            isLoading: false,
            history: newHistory,
          };
        }

        const activeScope = s.cloudConfig.activeScope;
        let updatedScopeCache = s.scopeCache;
        if (activeScope) {
          const scopeKey = getScopeCacheKey(activeScope);
          const entry = (s.scopeCache || {})[scopeKey] || {
            collections: s.collections,
            environments: s.environments,
          };
          updatedScopeCache = {
            ...(s.scopeCache || {}),
            [scopeKey]: {
              ...entry,
              history: newHistory,
            },
          };
        }

        return {
          ...(isCurrentTab ? { activeResponse: finalResponse } : {}),
          tabResponses: updatedTabResponses,
          isLoading: false,
          history: newHistory,
          scopeCache: updatedScopeCache,
        };
      });
    } catch (err: unknown) {
      if (pendingResponseCleanup) {
        revokeBlobUrl(pendingResponseCleanup.blobUrl);
        safeReleaseRawBody(pendingResponseCleanup.rawBodyId);
        pendingResponseCleanup = null;
      }
      if (!isAsyncOperationCurrent(operation)) return;
      const errorMsg = err instanceof Error ? err.message : String(err);
      const fallbackResponse: ApiResponse = {
        status: 0,
        statusText: 'Client Error',
        timeMs: 0,
        sizeBytes: 0,
        headers: {},
        data: `Failed to initiate request: ${errorMsg}`,
        isError: true,
        errorDetail: errorMsg,
        requestUrl: activeReq.url,
        timestamp: Date.now(),
      };

      set((s) => {
        const isCurrentTab = s.activeTabId === activeReq.id;
        const tabStillExists = s.tabs.some((t) => t.id === activeReq.id);
        const updatedTabResponses = tabStillExists
          ? { ...(s.tabResponses || {}), [activeReq.id]: fallbackResponse }
          : (s.tabResponses || {});
        return {
          ...(isCurrentTab ? { activeResponse: fallbackResponse } : {}),
          tabResponses: updatedTabResponses,
          isLoading: false,
        };
      });
    } finally {
      if (refs.activeRequestOperation === operation) {
        refs.activeRequestOperation = null;
        refs.activeRequestTabId = null;
      }
      completeAsyncOperation(operation);
    }
}
