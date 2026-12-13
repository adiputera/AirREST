import type {
  ApiResponse,
  FunctionalRunReport,
  FunctionalRunnerConfig,
  FunctionalStepResult,
  PerformanceDataFileMeta,
  PerformanceNetworkOptions,
  PerformanceRequestDescriptor,
  StoredOAuth2Token,
} from '../types/api';
import type { PlatformAdapter, RunnerCookieJarBridge, ScriptConsoleEntry, ScriptTestResult } from '../types/platform';
import { interpolateVariables } from './fetcher';
import {
  applyScriptMutatedRequest,
  executePerfHttpStepWithOAuth2Retry,
  toScriptRequest,
} from './perfRunner';
import {
  captureFunctionalExchange,
  saveFunctionalRunEnvSnapshot,
} from './functionalSessionStore';
import {
  getActiveChainedRunState,
  getActivePerformanceRun,
  registerFunctionalStopHook,
  setActiveFunctionalRunState,
} from './examples';
import { executePostResponseScript, executePreRequestScript } from './scriptRunner';
import { createHostSendRequestHandler } from './scriptAuth';
import { sanitizeUrlSecrets } from './reportShare';

export const MAX_FUNCTIONAL_STORED_STEPS = 5_000;
const FUNCTIONAL_UI_THROTTLE_MS = 200;

export interface ActiveFunctionalRunController {
  runId: string;
  tabId: string;
  stop: () => Promise<void>;
}

let activeFunctionalRun: ActiveFunctionalRunController | null = null;

export function getActiveFunctionalRun(): ActiveFunctionalRunController | null {
  return activeFunctionalRun;
}

export async function stopActiveFunctionalRun(): Promise<void> {
  if (activeFunctionalRun) {
    await activeFunctionalRun.stop();
  }
}

registerFunctionalStopHook(async (tabId?: string) => {
  if (!activeFunctionalRun) return;
  if (!tabId || activeFunctionalRun.tabId === tabId) {
    await activeFunctionalRun.stop();
  }
});

function makeFunctionalRunId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `func_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function resolveNextStepIndex(
  items: PerformanceRequestDescriptor[],
  target: string
): number {
  const trimmed = target.trim();
  if (!trimmed) return -1;
  const byId = items.findIndex((it) => it.id === trimmed || it.itemId === trimmed);
  if (byId >= 0) return byId;
  const byExactName = items.findIndex((it) => it.name === trimmed);
  if (byExactName >= 0) return byExactName;
  const lower = trimmed.toLowerCase();
  return items.findIndex((it) => it.name.trim().toLowerCase() === lower);
}

export interface StartFunctionalRunParams {
  tabId: string;
  title: string;
  sourceType: 'collection' | 'folder' | 'request';
  sourceId: string;
  items: PerformanceRequestDescriptor[];
  /** Optional subset of item IDs to execute (used by Re-run Failed). */
  onlyItemIds?: string[];
  /** Optional subset of 1-based iteration numbers to execute (used by Re-run Failed with Data File). */
  onlyIterations?: number[];
  /** Optional step retention cap override (defaults to MAX_FUNCTIONAL_STORED_STEPS = 5,000). */
  maxStoredSteps?: number;
  config: FunctionalRunnerConfig;
  dataFileMeta?: PerformanceDataFileMeta;
  dataRows?: Array<Record<string, string>>;
  rawDataRows?: Array<Record<string, unknown>>;
  initialVariables: Record<string, string>;
  /** Optional initial collection variables scoped to the target collection. */
  initialCollectionVariables?: Record<string, string>;
  /** Optional initial local variables (e.g. pm.variables snapshot from prior run on Re-run Failed). */
  initialLocalVariables?: Record<string, string>;
  oauth2ScopeKey?: string;
  oauth2Tokens?: Record<string, StoredOAuth2Token>;
  onOAuth2TokenRefreshed?: (token: StoredOAuth2Token) => void;
  adapter?: PlatformAdapter;
  onCommitEnvironmentUpdates?: (
    finalEnv: Record<string, string>,
    unsetKeys: string[]
  ) => string[];
  onCommitCollectionVariableUpdates?: (
    updates: Record<string, string>,
    unsetKeys: string[]
  ) => string[];
  cookieJar?: RunnerCookieJarBridge;
  onUpdate: (report: FunctionalRunReport) => void;
  onFinish: (report: FunctionalRunReport) => void;
}

export interface StartFunctionalRunOutcome {
  started: boolean;
  runId?: string;
  error?: string;
}

function isPriorityRetainedStatus(status: FunctionalStepResult['status']): boolean {
  return status === 'failed' || status === 'error' || status === 'warning';
}

export async function startFunctionalRun(
  params: StartFunctionalRunParams
): Promise<StartFunctionalRunOutcome> {
  if (activeFunctionalRun) {
    return {
      started: false,
      error: 'Another functional runner execution is already in progress. Stop it first.',
    };
  }
  if (getActivePerformanceRun()) {
    return {
      started: false,
      error: 'A performance test is currently running. Stop it before starting a functional collection run.',
    };
  }
  if (getActiveChainedRunState()) {
    return {
      started: false,
      error: 'A chained run is currently in progress. Stop it before starting a functional collection run.',
    };
  }

  const onlySet = params.onlyItemIds ? new Set(params.onlyItemIds) : null;
  const selectedItems = (params.items || []).filter(
    (it) => it.selected && (!onlySet || onlySet.has(it.id) || onlySet.has(it.itemId))
  );

  if (selectedItems.length === 0) {
    return {
      started: false,
      error: 'Select at least one request to run.',
    };
  }

  const platformId = params.adapter?.platformId || 'web';

  // Extension host permissions pre-flight
  if (params.adapter && platformId === 'extension') {
    const preflightVars: Record<string, string> = {
      ...(params.initialCollectionVariables || {}),
      ...params.initialVariables,
      ...(params.initialLocalVariables || {}),
      ...(params.dataRows?.[0] || {}),
    };
    const requestedOrigins = new Set<string>();
    for (const item of selectedItems) {
      const resolvedUrl = interpolateVariables((item.request.url || '').trim(), preflightVars);
      const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//i.test(resolvedUrl)
        ? resolvedUrl
        : `https://${resolvedUrl}`;
      try {
        const origin = new URL(withScheme).origin;
        if (!requestedOrigins.has(origin)) {
          requestedOrigins.add(origin);
          const hasPerm = await params.adapter.hasHostPermission(withScheme);
          if (hasPerm === false) {
            const granted = await params.adapter.requestHostPermission(withScheme);
            if (!granted) {
              return {
                started: false,
                error: `Host permission denied for ${origin}. Grant access to execute requests.`,
              };
            }
          }
        }
      } catch {
        // Malformed URL handled per-step during run
      }
    }
  }

  const runId = makeFunctionalRunId();
  const startedAt = Date.now();
  const abortController = new AbortController();
  const safeIterations = Math.max(1, Math.min(10_000, Math.round(params.config.iterations || 1)));
  const safeDelayMs = Math.max(0, Math.min(60_000, Math.round(params.config.delayMs || 0)));
  const safeTimeoutMs = Math.max(500, Math.min(300_000, Math.round(params.config.requestTimeoutMs || 60_000)));
  const maxStoredSteps = Math.max(
    1,
    Math.min(MAX_FUNCTIONAL_STORED_STEPS, Math.round(params.maxStoredSteps || MAX_FUNCTIONAL_STORED_STEPS))
  );
  const effectiveConfig: FunctionalRunnerConfig = {
    ...params.config,
    iterations: safeIterations,
    delayMs: safeDelayMs,
    requestTimeoutMs: safeTimeoutMs,
    failOnHttpError: Boolean(params.config.failOnHttpError),
  };
  const safeDataRows = params.dataRows && params.dataRows.length > 0 ? params.dataRows : undefined;
  const safeRawDataRows = params.rawDataRows && params.rawDataRows.length > 0 ? params.rawDataRows : undefined;

  const normalizedOnlyIterations =
    params.onlyIterations && params.onlyIterations.length > 0
      ? Array.from(
          new Set(
            params.onlyIterations
              .map((n) => Math.round(n))
              .filter((n) => Number.isFinite(n) && n >= 1 && n <= 10_000)
          )
        ).sort((a, b) => a - b)
      : null;

  const iterationPlan: number[] =
    normalizedOnlyIterations && normalizedOnlyIterations.length > 0
      ? normalizedOnlyIterations
      : Array.from({ length: safeIterations }, (_, i) => i + 1);

  const baseReport: FunctionalRunReport = {
    id: runId,
    tabId: params.tabId,
    title: params.title,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    status: 'running',
    startedAt,
    durationMs: 0,
    config: effectiveConfig,
    dataFile:
      params.dataFileMeta && safeDataRows
        ? {
            filename: params.dataFileMeta.filename,
            format: params.dataFileMeta.format,
            fileBytes: params.dataFileMeta.fileBytes,
            rowCount: safeDataRows.length,
            columns: params.dataFileMeta.columns,
            readMode: params.dataFileMeta.readMode,
          }
        : undefined,
    plannedIterations: iterationPlan.length,
    completedIterations: 0,
    totalRequestsExecuted: 0,
    requestsPassed: 0,
    requestsWarned: 0,
    requestsFailed: 0,
    requestsErrored: 0,
    requestsSkipped: 0,
    totalTests: 0,
    testsPassed: 0,
    testsFailed: 0,
    avgResponseTimeMs: 0,
    steps: [],
    failedItemIds: [],
    failedIterations: [],
  };

  let stoppedByUser = false;
  activeFunctionalRun = {
    runId,
    tabId: params.tabId,
    stop: async () => {
      stoppedByUser = true;
      abortController.abort();
    },
  };
  setActiveFunctionalRunState({ runId, tabId: params.tabId });

  const clearRunIfCurrent = () => {
    if (activeFunctionalRun?.runId === runId) {
      activeFunctionalRun = null;
      setActiveFunctionalRunState(null);
    }
  };

  params.onUpdate({ ...baseReport });

  void (async () => {
    const steps: FunctionalStepResult[] = [];
    let requestsPassed = 0;
    let requestsWarned = 0;
    let requestsFailed = 0;
    let requestsErrored = 0;
    let requestsSkipped = 0;
    let testsPassed = 0;
    let testsFailed = 0;
    let executedCount = 0;
    let totalLatencyMs = 0;
    let totalStepsRecorded = 0;
    let stepsTruncated = false;
    const failedItemSet = new Set<string>();
    const failedIterationSet = new Set<number>();

    const recordStep = (step: FunctionalStepResult) => {
      totalStepsRecorded += 1;
      testsPassed += step.testsPassed;
      testsFailed += step.testsFailed;

      if (step.status === 'skipped') {
        requestsSkipped += 1;
      } else {
        executedCount += 1;
        totalLatencyMs += step.timeMs;
        if (step.status === 'passed') {
          requestsPassed += 1;
        } else if (step.status === 'warning') {
          requestsWarned += 1;
        } else if (step.status === 'failed') {
          requestsFailed += 1;
          failedItemSet.add(step.itemId);
          failedIterationSet.add(step.iteration);
        } else if (step.status === 'error') {
          requestsErrored += 1;
          failedItemSet.add(step.itemId);
          failedIterationSet.add(step.iteration);
        }
      }

      if (steps.length < maxStoredSteps) {
        steps.push(step);
        return;
      }

      stepsTruncated = true;
      if (isPriorityRetainedStatus(step.status)) {
        const evictIdx = steps.findIndex((s) => !isPriorityRetainedStatus(s.status));
        if (evictIdx >= 0) {
          steps.splice(evictIdx, 1);
          steps.push(step);
        }
      }
    };

    const network: PerformanceNetworkOptions = {
      requestTimeoutMs: effectiveConfig.requestTimeoutMs,
      followRedirects: effectiveConfig.followRedirects,
      ignoreSslErrors: effectiveConfig.ignoreSslErrors,
    };
    const scriptExecutor = params.adapter?.scriptExecutor;
    let runEnv: Record<string, string> = { ...params.initialVariables };
    let runColVars: Record<string, string> = { ...(params.initialCollectionVariables || {}) };
    let runVars: Record<string, string> = { ...(params.initialLocalVariables || {}) };
    let completedIterations = 0;
    let stopReason: string | undefined;
    let captureBudgetExhausted = false;
    let lastEmitAt = Date.now();

    const buildSnapshot = (extra?: Partial<FunctionalRunReport>): FunctionalRunReport => ({
      ...baseReport,
      durationMs: Math.max(0, Date.now() - startedAt),
      completedIterations,
      totalRequestsExecuted: executedCount,
      requestsPassed,
      requestsWarned,
      requestsFailed,
      requestsErrored,
      requestsSkipped,
      totalTests: testsPassed + testsFailed,
      testsPassed,
      testsFailed,
      avgResponseTimeMs: executedCount > 0 ? Math.round(totalLatencyMs / executedCount) : 0,
      steps: [...steps],
      failedItemIds: Array.from(failedItemSet),
      failedIterations: Array.from(failedIterationSet).sort((a, b) => a - b),
      ...(stepsTruncated ? { stepsTruncated: true, totalStepsRecorded } : {}),
      ...(stopReason ? { stopReason } : {}),
      ...(captureBudgetExhausted ? { captureBudgetExhausted } : {}),
      ...extra,
    });

    const emitLiveUpdate = (force = false) => {
      const now = Date.now();
      if (!force && now - lastEmitAt < FUNCTIONAL_UI_THROTTLE_MS) return;
      lastEmitAt = now;
      params.onUpdate(buildSnapshot());
    };

    try {
      const maxStepsPerIteration = Math.max(selectedItems.length * 10, 100);

      outerLoop: for (let planIdx = 0; planIdx < iterationPlan.length; planIdx++) {
        if (abortController.signal.aborted) break;
        const iterationNum = iterationPlan[planIdx];
        const dataRowIndex = safeDataRows ? (iterationNum - 1) % safeDataRows.length : undefined;
        const dataRow = safeDataRows && dataRowIndex !== undefined ? safeDataRows[dataRowIndex] : undefined;
        const scriptDataRow = safeRawDataRows && dataRowIndex !== undefined ? safeRawDataRows[dataRowIndex] : dataRow;

        let cursor = 0;
        let iterStepCount = 0;
        const executedInIteration = new Set<string>();

        const markRemainingSkipped = (reasonText: string) => {
          let skipOffset = 1;
          for (let rem = 0; rem < selectedItems.length; rem++) {
            const remItem = selectedItems[rem];
            // Never mark already-executed steps as skipped when setNextRequest() jumped
            if (executedInIteration.has(remItem.id)) continue;
            recordStep({
              id: `${runId}_i${iterationNum}_skip_${rem}`,
              iteration: iterationNum,
              stepIndex: iterStepCount + skipOffset,
              itemId: remItem.itemId,
              name: remItem.name,
              method: remItem.request.method,
              url: sanitizeUrlSecrets(remItem.request.url || ''),
              status: 'skipped',
              httpStatus: 0,
              statusText: 'Skipped',
              timeMs: 0,
              sizeBytes: 0,
              testResults: [],
              testsPassed: 0,
              testsFailed: 0,
              errorMessage: reasonText,
              dataRowIndex,
              hasCapturedExchange: false,
              timestamp: Date.now(),
            });
            skipOffset += 1;
          }
        };

        while (cursor >= 0 && cursor < selectedItems.length) {
          if (abortController.signal.aborted) break outerLoop;

          if (iterStepCount >= maxStepsPerIteration) {
            stopReason = `Stopped iteration ${iterationNum}: setNextRequest() exceeded ${maxStepsPerIteration} steps (loop guard).`;
            break outerLoop;
          }

          const item = selectedItems[cursor];
          executedInIteration.add(item.id);
          const stepId = `${runId}_i${iterationNum}_s${iterStepCount}`;
          const preScript = item.request.preRequestScript || '';
          const postScript = item.request.postResponseScript || '';

          let reqToRun = item.request;
          let preScriptError: string | undefined;
          let skippedByScript = false;
          let nextReqDirective: string | null | undefined;
          let mergedTestResults: ScriptTestResult[] = [];
          const stepLogs: ScriptConsoleEntry[] = [];

          // Effective overlay matching pm.variables.get precedence: runVars > dataRow > runEnv > runColVars
          const buildEffectiveVars = (): Record<string, string> => ({
            ...runColVars,
            ...runEnv,
            ...(dataRow || {}),
            ...runVars,
          });

          if (preScript.trim()) {
            const preUrl = interpolateVariables(reqToRun.url || '', buildEffectiveVars());
            const preCookies = params.cookieJar ? await params.cookieJar.getCookiesForUrl(preUrl).catch(() => []) : [];
            const preRes = await executePreRequestScript(preScript, runEnv, runVars, {
              signal: abortController.signal,
              scriptExecutor,
              request: toScriptRequest(reqToRun),
              iterationData: scriptDataRow,
              info: {
                eventName: 'prerequest',
                requestName: item.name,
                requestId: item.itemId,
                iteration: iterationNum - 1,
                iterationCount: safeIterations,
              },
              collectionVariables: runColVars,
              ...(preCookies.length > 0 ? { jarCookies: preCookies } : {}),
              sendRequest: createHostSendRequestHandler({
                stage: 'pre-request',
                testTransport: params.adapter?.transport,
                ignoreSslErrors: network.ignoreSslErrors,
                followRedirects: network.followRedirects,
                traces: [],
              }),
            });
            runEnv = { ...preRes.environment };
            runColVars = { ...(preRes.collectionVariables ?? runColVars) };
            runVars = { ...preRes.variables };
            if (preRes.logs?.length) {
              for (const entry of preRes.logs) {
                stepLogs.push({ ...entry, stage: 'pre-request' });
              }
            }
            if (preRes.testResults?.length) {
              mergedTestResults = [...mergedTestResults, ...preRes.testResults];
            }
            if (preRes.nextRequest !== undefined) {
              nextReqDirective = preRes.nextRequest;
            }
            if (!preRes.success) {
              preScriptError = preRes.error || 'Pre-request script failed.';
            } else {
              if (preRes.mutatedRequest) {
                reqToRun = applyScriptMutatedRequest(reqToRun, preRes.mutatedRequest);
              }
              if (preRes.cookieMutations?.length && params.cookieJar) {
                await params.cookieJar.applyMutations(preRes.cookieMutations).catch(() => {});
              }
              if (preRes.skipRequest) {
                skippedByScript = true;
              }
            }
          }

          if (abortController.signal.aborted) break outerLoop;

          if (skippedByScript) {
            let hasCapturedSkip = false;
            if (effectiveConfig.persistResponses && stepLogs.length > 0) {
              const capRes = captureFunctionalExchange(runId, params.tabId, stepId, {
                requestMethod: reqToRun.method,
                requestUrl: sanitizeUrlSecrets(reqToRun.url || ''),
                requestHeaders: {},
                responseHeaders: {},
                responseBody: '',
                dataRow,
                scriptLogs: stepLogs,
              });
              hasCapturedSkip = capRes.captured;
            }
            recordStep({
              id: stepId,
              iteration: iterationNum,
              stepIndex: iterStepCount,
              itemId: item.itemId,
              name: item.name,
              method: reqToRun.method,
              url: sanitizeUrlSecrets(reqToRun.url || ''),
              status: 'skipped',
              httpStatus: 0,
              statusText: 'Skipped',
              timeMs: 0,
              sizeBytes: 0,
              testResults: mergedTestResults,
              testsPassed: mergedTestResults.filter((t) => t.passed).length,
              testsFailed: mergedTestResults.filter((t) => !t.passed).length,
              warningMessage: 'Skipped by pre-request script',
              nextRequestTarget: nextReqDirective,
              dataRowIndex,
              hasCapturedExchange: hasCapturedSkip,
              timestamp: Date.now(),
            });

            emitLiveUpdate(false);
            iterStepCount += 1;
            if (nextReqDirective === null) {
              break;
            }
            if (typeof nextReqDirective === 'string') {
              const targetIdx = resolveNextStepIndex(selectedItems, nextReqDirective);
              if (targetIdx < 0) {
                if (onlySet && resolveNextStepIndex(params.items || [], nextReqDirective) >= 0) {
                  cursor += 1;
                } else {
                  break;
                }
              } else {
                cursor = targetIdx;
              }
            } else {
              cursor += 1;
            }
            continue;
          }

          if (preScriptError) {
            let hasCapturedErr = false;
            if (effectiveConfig.persistResponses && stepLogs.length > 0) {
              const capRes = captureFunctionalExchange(runId, params.tabId, stepId, {
                requestMethod: reqToRun.method,
                requestUrl: sanitizeUrlSecrets(reqToRun.url || ''),
                requestHeaders: {},
                responseHeaders: {},
                responseBody: '',
                dataRow,
                scriptLogs: stepLogs,
              });
              hasCapturedErr = capRes.captured;
            }
            recordStep({
              id: stepId,
              iteration: iterationNum,
              stepIndex: iterStepCount,
              itemId: item.itemId,
              name: item.name,
              method: reqToRun.method,
              url: sanitizeUrlSecrets(reqToRun.url || ''),
              status: 'error',
              httpStatus: 0,
              statusText: 'Pre-request Script Error',
              timeMs: 0,
              sizeBytes: 0,
              testResults: mergedTestResults,
              testsPassed: mergedTestResults.filter((t) => t.passed).length,
              testsFailed: mergedTestResults.filter((t) => !t.passed).length,
              scriptError: preScriptError,
              scriptErrorStage: 'pre-request',
              dataRowIndex,
              hasCapturedExchange: hasCapturedErr,
              timestamp: Date.now(),
            });

            if (effectiveConfig.stopOnError !== 'never') {
              stopReason = `Stopped on pre-request script error in "${item.name}".`;
              markRemainingSkipped('Skipped due to earlier error');
              emitLiveUpdate(true);
              break outerLoop;
            }
            emitLiveUpdate(false);
            iterStepCount += 1;
            cursor += 1;
            continue;
          }

          const effectiveStepVars = buildEffectiveVars();
          const sendJarCookies =
            params.cookieJar && params.cookieJar.sendCookies
              ? await params.cookieJar.getCookiesForUrl(interpolateVariables(reqToRun.url || '', effectiveStepVars)).catch(() => [])
              : [];

          const httpRes = await executePerfHttpStepWithOAuth2Retry({
            request: reqToRun,
            variables: effectiveStepVars,
            signal: abortController.signal,
            adapter: params.adapter,
            network,
            needTextBody: true,
            capturePrepared: effectiveConfig.persistResponses,
            oauth2ScopeKey: params.oauth2ScopeKey,
            localTokensById: params.oauth2Tokens,
            onTokenRefreshed: params.onOAuth2TokenRefreshed,
            cookieOptions: {
              sendCookies: params.cookieJar ? params.cookieJar.sendCookies : true,
              jarCookies: sendJarCookies,
            },
          });

          if (abortController.signal.aborted && httpRes.errorCategory === 'cancelled') {
            break outerLoop;
          }

          let postScriptError: string | undefined;
          const hadTransportFailure = httpRes.status === 0 && httpRes.isError;
          if (!hadTransportFailure && params.cookieJar?.saveCookies) {
            await params.cookieJar
              .captureSetCookies(httpRes.finalUrl, httpRes.setCookieHeaders || httpRes.headers)
              .catch(() => {});
          }

          if (!hadTransportFailure && postScript.trim()) {
            const postApiResp: ApiResponse = {
              status: httpRes.status,
              statusText: httpRes.statusText,
              timeMs: httpRes.timeMs,
              sizeBytes: httpRes.sizeBytes,
              headers: httpRes.headers,
              data: httpRes.data,
              timestamp: Date.now(),
            };
            const postCookies = params.cookieJar
              ? await params.cookieJar.getCookiesForUrl(httpRes.finalUrl).catch(() => [])
              : [];
            const postRes = await executePostResponseScript(postScript, postApiResp, runEnv, runVars, {
              signal: abortController.signal,
              scriptExecutor,
              request: toScriptRequest(reqToRun),
              iterationData: scriptDataRow,
              info: {
                eventName: 'test',
                requestName: item.name,
                requestId: item.itemId,
                iteration: iterationNum - 1,
                iterationCount: safeIterations,
              },
              collectionVariables: runColVars,
              ...(postCookies.length > 0 ? { jarCookies: postCookies } : {}),
              sendRequest: createHostSendRequestHandler({
                stage: 'post-response',
                testTransport: params.adapter?.transport,
                ignoreSslErrors: network.ignoreSslErrors,
                followRedirects: network.followRedirects,
                traces: [],
              }),
            });
            runEnv = { ...postRes.environment };
            runColVars = { ...(postRes.collectionVariables ?? runColVars) };
            runVars = { ...postRes.variables };
            if (postRes.logs?.length) {
              for (const entry of postRes.logs) {
                stepLogs.push({ ...entry, stage: 'post-response' });
              }
            }
            if (postRes.testResults?.length) {
              mergedTestResults = [...mergedTestResults, ...postRes.testResults];
            }
            if (postRes.nextRequest !== undefined) {
              nextReqDirective = postRes.nextRequest;
            }
            if (!postRes.success) {
              postScriptError = postRes.error || 'Post-response script failed.';
            } else if (postRes.cookieMutations?.length && params.cookieJar) {
              await params.cookieJar.applyMutations(postRes.cookieMutations).catch(() => {});
            }
          }

          const testsPassedCount = mergedTestResults.filter((t) => t.passed).length;
          const testsFailedCount = mergedTestResults.filter((t) => !t.passed).length;

          const isRedirectWarning =
            effectiveConfig.followRedirects === false && httpRes.status >= 300 && httpRes.status < 400;
          const isHttpStatusFailure = Boolean(effectiveConfig.failOnHttpError) && httpRes.status >= 400;
          const hasRequestOrScriptError = hadTransportFailure || Boolean(postScriptError);

          const stepStatus: FunctionalStepResult['status'] = hasRequestOrScriptError
            ? 'error'
            : testsFailedCount > 0 || isHttpStatusFailure
              ? 'failed'
              : isRedirectWarning
                ? 'warning'
                : 'passed';

          let hasCapturedExchange = false;
          let captureSkippedReason: FunctionalStepResult['captureSkippedReason'];
          if (!effectiveConfig.persistResponses) {
            captureSkippedReason = 'disabled';
          } else {
            const capRes = captureFunctionalExchange(runId, params.tabId, stepId, {
              requestMethod: reqToRun.method,
              requestUrl: httpRes.finalUrl,
              requestHeaders: httpRes.requestHeaders || {},
              requestBody: httpRes.requestBody,
              responseHeaders: httpRes.headers || {},
              responseBody: httpRes.data || '',
              dataRow,
              ...(stepLogs.length > 0 ? { scriptLogs: stepLogs } : {}),
            });
            hasCapturedExchange = capRes.captured;
            if (!capRes.captured) {
              captureSkippedReason = capRes.reason;
              captureBudgetExhausted = true;
            }
          }

          const stepErrorMessage = hadTransportFailure
            ? httpRes.errorMessage
            : isHttpStatusFailure && testsFailedCount === 0
              ? `HTTP ${httpRes.status} ${httpRes.statusText || ''}`.trim()
              : undefined;
          const stepWarningMessage =
            stepStatus === 'warning'
              ? `HTTP ${httpRes.status} redirect not followed (Follow HTTP redirects is disabled).`
              : undefined;

          recordStep({
            id: stepId,
            iteration: iterationNum,
            stepIndex: iterStepCount,
            itemId: item.itemId,
            name: item.name,
            method: reqToRun.method,
            url: sanitizeUrlSecrets(httpRes.finalUrl),
            status: stepStatus,
            httpStatus: httpRes.status,
            statusText: httpRes.statusText,
            timeMs: httpRes.timeMs,
            sizeBytes: httpRes.sizeBytes,
            testResults: mergedTestResults,
            testsPassed: testsPassedCount,
            testsFailed: testsFailedCount,
            errorMessage: stepErrorMessage,
            warningMessage: stepWarningMessage,
            scriptError: postScriptError,
            scriptErrorStage: postScriptError ? 'post-response' : undefined,
            nextRequestTarget: nextReqDirective,
            dataRowIndex,
            hasCapturedExchange,
            captureSkippedReason,
            timestamp: Date.now(),
          });

          const shouldStopOnThisStep =
            (effectiveConfig.stopOnError === 'request_or_script_error' && hasRequestOrScriptError) ||
            (effectiveConfig.stopOnError === 'failed_test' &&
              (hasRequestOrScriptError || testsFailedCount > 0 || isHttpStatusFailure));

          if (shouldStopOnThisStep) {
            stopReason = hasRequestOrScriptError
              ? `Stopped on ${hadTransportFailure ? 'request' : 'script'} error in "${item.name}".`
              : isHttpStatusFailure && testsFailedCount === 0
                ? `Stopped on HTTP ${httpRes.status} failure in "${item.name}".`
                : `Stopped on failed test assertion in "${item.name}".`;
            markRemainingSkipped('Skipped due to Stop run on error');
            emitLiveUpdate(true);
            break outerLoop;
          }

          emitLiveUpdate(false);
          iterStepCount += 1;

          if (nextReqDirective === null) {
            break;
          }
          if (typeof nextReqDirective === 'string') {
            const targetIdx = resolveNextStepIndex(selectedItems, nextReqDirective);
            if (targetIdx < 0) {
              if (onlySet && resolveNextStepIndex(params.items || [], nextReqDirective) >= 0) {
                cursor += 1;
              } else {
                // Unknown setNextRequest target ends the current iteration without aborting subsequent iterations.
                break;
              }
            } else {
              cursor = targetIdx;
            }
          } else {
            cursor += 1;
          }

          if (safeDelayMs > 0 && cursor < selectedItems.length) {
            await abortableDelay(safeDelayMs, abortController.signal);
          }
        }

        completedIterations += 1;
        if (safeDelayMs > 0 && planIdx + 1 < iterationPlan.length && !abortController.signal.aborted) {
          await abortableDelay(safeDelayMs, abortController.signal);
        }
      }

      // Always keep runEnv and runVars in volatile session memory so Re-run Failed can reuse chained variables
      if (executedCount > 0 || totalStepsRecorded > 0) {
        saveFunctionalRunEnvSnapshot(runId, params.tabId, runEnv, runVars);
      }

      const computeDiff = (initialMap: Record<string, string>, finalMap: Record<string, string>) => {
        const changedUpdates: Record<string, string> = {};
        for (const [k, v] of Object.entries(finalMap)) {
          if (!Object.prototype.hasOwnProperty.call(initialMap, k) || initialMap[k] !== v) {
            changedUpdates[k] = v;
          }
        }
        const unsetKeys = Object.keys(initialMap).filter(
          (k) => !Object.prototype.hasOwnProperty.call(finalMap, k)
        );
        return { changedUpdates, unsetKeys };
      };

      // Do NOT commit partial variable updates to Active Environment / Collection when user manually clicked Stop
      let updatedEnvVars: string[] | undefined;
      let updatedCollectionVars: string[] | undefined;
      if (!stoppedByUser && effectiveConfig.keepVariableValues) {
        if (params.onCommitEnvironmentUpdates) {
          const { changedUpdates, unsetKeys } = computeDiff(params.initialVariables, runEnv);
          if (Object.keys(changedUpdates).length > 0 || unsetKeys.length > 0) {
            const committed = params.onCommitEnvironmentUpdates(changedUpdates, unsetKeys);
            if (committed.length > 0) {
              updatedEnvVars = committed;
            }
          }
        }
        if (params.onCommitCollectionVariableUpdates) {
          const baseCol = params.initialCollectionVariables || {};
          const { changedUpdates, unsetKeys } = computeDiff(baseCol, runColVars);
          if (Object.keys(changedUpdates).length > 0 || unsetKeys.length > 0) {
            const committedCol = params.onCommitCollectionVariableUpdates(changedUpdates, unsetKeys);
            if (committedCol.length > 0) {
              updatedCollectionVars = committedCol;
            }
          }
        }
      }

      const finalStatus = stoppedByUser
        ? 'stopped'
        : stopReason || requestsErrored > 0 || requestsFailed > 0
          ? 'failed'
          : 'completed';

      const finalReport = buildSnapshot({
        status: finalStatus,
        finishedAt: Date.now(),
        durationMs: Math.max(0, Date.now() - startedAt),
        ...(updatedEnvVars ? { updatedEnvVars } : {}),
        ...(updatedCollectionVars ? { updatedCollectionVars } : {}),
      });
      clearRunIfCurrent();
      params.onFinish(finalReport);
    } catch (err) {
      stopReason = err instanceof Error ? err.message : String(err);
      if (executedCount > 0 || totalStepsRecorded > 0) {
        saveFunctionalRunEnvSnapshot(runId, params.tabId, runEnv, runVars);
      }
      const finalReport = buildSnapshot({
        status: stoppedByUser ? 'stopped' : 'failed',
        finishedAt: Date.now(),
        durationMs: Math.max(0, Date.now() - startedAt),
      });
      clearRunIfCurrent();
      params.onFinish(finalReport);
    }
  })();

  return { started: true, runId };
}
