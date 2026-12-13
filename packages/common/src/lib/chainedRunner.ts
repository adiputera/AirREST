import type {
  ApiRequest,
  ApiResponse,
  ChainedExtractedOutputTrace,
  ChainedResolvedInputTrace,
  ChainedRunReport,
  ChainedRunScopeMode,
  ChainedRunnerConfig,
  ChainedStepAttemptSummary,
  ChainedStepResult,
  ChainedVariableSource,
  ChainStepDefinition,
  Collection,
  PerformanceDataFileMeta,
  PerformanceNetworkOptions,
  StoredOAuth2Token,
} from '../types/api';
import type { PlatformAdapter, RunnerCookieJarBridge, ScriptConsoleEntry, ScriptTestResult } from '../types/platform';
import {
  computeRetryDelayMs,
  evaluateResponseMatchRule,
  evaluateStepCondition,
  hasActiveStepRetry,
} from './chainControlFlow';
import {
  isSensitiveVariableName,
  matchesExpectedStatus,
  REDACTED_SECRET_LABEL,
  redactSensitiveUrlQueryParams,
  runChainExtractors,
} from './chainExtractor';
import {
  applyChainStepOverride,
  collectStepReferencedVariables,
  resolveLiveChainStepRequest,
} from './chainOverrides';
import {
  captureChainedExchange,
  getChainedPreStepSnapshot,
  saveChainedStepSecrets,
  saveChainedStepVarSnapshot,
} from './chainSessionStore';
import {
  getActiveFunctionalRunState,
  getActivePerformanceRun,
  registerChainedStopHook,
  setActiveChainedRunState,
} from './examples';
import { interpolateVariables } from './fetcher';
import {
  applyScriptMutatedRequest,
  executePerfHttpStepWithOAuth2Retry,
  type SingleHttpExecutionResult,
  toScriptRequest,
} from './perfRunner';
import { executePostResponseScript, executePreRequestScript } from './scriptRunner';
import { createHostSendRequestHandler } from './scriptAuth';

export const MAX_CHAINED_STORED_STEPS = 5_000;
const CHAINED_UI_THROTTLE_MS = 180;

export interface ActiveChainedRunController {
  runId: string;
  tabId: string;
  stop: () => Promise<void>;
}

let activeChainedRun: ActiveChainedRunController | null = null;

export function getActiveChainedRun(): ActiveChainedRunController | null {
  return activeChainedRun;
}

export async function stopActiveChainedRun(): Promise<void> {
  if (activeChainedRun) {
    await activeChainedRun.stop();
  }
}

registerChainedStopHook(async (tabId?: string) => {
  if (!activeChainedRun) return;
  if (!tabId || activeChainedRun.tabId === tabId) {
    await activeChainedRun.stop();
  }
});

function makeChainedRunId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `chain_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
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

function isPriorityRetainedStatus(status: ChainedStepResult['status']): boolean {
  return status === 'failed' || status === 'error' || status === 'warning';
}

export interface StartChainedRunParams {
  tabId: string;
  chainId?: string;
  title: string;
  sourceType: 'collection' | 'folder' | 'request' | 'chain';
  sourceId: string;
  steps: ChainStepDefinition[];
  collections: Collection[];
  openRequestDrafts?: ApiRequest[];
  runMode?: ChainedRunScopeMode;
  anchorStepId?: string;
  sourceReportId?: string;
  maxStoredSteps?: number;
  config: ChainedRunnerConfig;
  dataFileMeta?: PerformanceDataFileMeta;
  dataRows?: Array<Record<string, string>>;
  rawDataRows?: Array<Record<string, unknown>>;
  initialEnvironmentVariables: Record<string, string>;
  initialCollectionVariables?: Record<string, string>;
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
  onUpdate: (report: ChainedRunReport) => void;
  onFinish: (report: ChainedRunReport) => void;
}

export interface StartChainedRunOutcome {
  started: boolean;
  runId?: string;
  error?: string;
}

export async function startChainedRun(
  params: StartChainedRunParams
): Promise<StartChainedRunOutcome> {
  if (activeChainedRun) {
    return {
      started: false,
      error: 'Another chained run is already in progress. Stop it first.',
    };
  }
  if (getActivePerformanceRun()) {
    return {
      started: false,
      error: 'A performance test is currently running. Stop it before starting a chained run.',
    };
  }
  if (getActiveFunctionalRunState()) {
    return {
      started: false,
      error: 'A functional collection run is currently running. Stop it before starting a chained run.',
    };
  }

  const allEnabledSteps = (params.steps || []).filter((s) => s && s.enabled);
  if (allEnabledSteps.length === 0) {
    return {
      started: false,
      error: 'Enable at least one step to run the chain.',
    };
  }

  const runMode: ChainedRunScopeMode = params.runMode || 'all';
  let executionSteps = allEnabledSteps;
  if (runMode === 'up_to' && params.anchorStepId) {
    const idx = allEnabledSteps.findIndex((s) => s.stepId === params.anchorStepId);
    if (idx < 0) {
      return {
        started: false,
        error: 'Target step for "Run up to here" is disabled or not found.',
      };
    }
    executionSteps = allEnabledSteps.slice(0, idx + 1);
  } else if (runMode === 'from' && params.anchorStepId) {
    const idx = allEnabledSteps.findIndex((s) => s.stepId === params.anchorStepId);
    if (idx < 0) {
      return {
        started: false,
        error: 'Target step for "Run from here" is disabled or not found.',
      };
    }
    executionSteps = allEnabledSteps.slice(idx);
  }

  const initialChainMap: Record<string, string> = {};
  const initialSecretKeys = new Set<string>();
  for (const kv of params.config.initialVariables || []) {
    if (!kv || !kv.enabled || !kv.key?.trim()) continue;
    const key = kv.key.trim();
    initialChainMap[key] = kv.value ?? '';
    if (isSensitiveVariableName(key)) {
      initialSecretKeys.add(key);
    }
  }
  for (const k of Object.keys(params.initialEnvironmentVariables || {})) {
    if (isSensitiveVariableName(k)) initialSecretKeys.add(k);
  }

  const hydratedSnapshot =
    runMode === 'from' && params.anchorStepId && params.sourceReportId
      ? getChainedPreStepSnapshot(
          params.sourceReportId,
          params.anchorStepId,
          allEnabledSteps.map((s) => s.stepId)
        )
      : undefined;

  const platformId = params.adapter?.platformId || 'web';
  const grantedOrigins = new Set<string>();

  if (params.adapter && platformId === 'extension') {
    const previewVars: Record<string, string> = {
      ...(params.initialCollectionVariables || {}),
      ...params.initialEnvironmentVariables,
      ...initialChainMap,
      ...(params.dataRows?.[0] || {}),
      ...(hydratedSnapshot?.env || {}),
      ...(hydratedSnapshot?.vars || {}),
      ...(hydratedSnapshot?.chainVars || {}),
    };
    for (const step of executionSteps) {
      const resolved = resolveLiveChainStepRequest(step, params.collections, params.openRequestDrafts);
      if (!resolved.found || !resolved.request) continue;
      const effectiveReq = applyChainStepOverride(resolved.request, step.override);
      const interpolated = interpolateVariables((effectiveReq.url || '').trim(), previewVars);
      if (!interpolated || interpolated.includes('{{')) continue;
      const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//i.test(interpolated)
        ? interpolated
        : `https://${interpolated}`;
      try {
        const origin = new URL(withScheme).origin;
        if (!grantedOrigins.has(origin)) {
          const hasPerm = await params.adapter.hasHostPermission(withScheme);
          if (hasPerm === false) {
            const granted = await params.adapter.requestHostPermission(withScheme);
            if (!granted) {
              return {
                started: false,
                error: `Host permission denied for ${origin}. Grant access to execute chained steps.`,
              };
            }
          }
          grantedOrigins.add(origin);
        }
      } catch {
        // Malformed URL handled per-step during execution
      }
    }
  }

  const runId = makeChainedRunId();
  const startedAt = Date.now();
  const abortController = new AbortController();
  const safeIterations =
    runMode === 'all'
      ? Math.max(1, Math.min(10_000, Math.round(params.config.iterations || 1)))
      : 1;
  const safeDelayMs = Math.max(0, Math.min(60_000, Math.round(params.config.delayMs || 0)));
  const safeTimeoutMs = Math.max(500, Math.min(300_000, Math.round(params.config.requestTimeoutMs || 60_000)));
  const maxStoredSteps = Math.max(
    1,
    Math.min(MAX_CHAINED_STORED_STEPS, Math.round(params.maxStoredSteps || MAX_CHAINED_STORED_STEPS))
  );
  const effectiveConfig: ChainedRunnerConfig = {
    ...params.config,
    iterations: safeIterations,
    delayMs: safeDelayMs,
    requestTimeoutMs: safeTimeoutMs,
    failOnHttpError: params.config.failOnHttpError !== false,
    initialVariables: (params.config.initialVariables || []).map((v) => ({ ...v })),
  };
  const safeDataRows = params.dataRows && params.dataRows.length > 0 ? params.dataRows : undefined;
  const safeRawDataRows = params.rawDataRows && params.rawDataRows.length > 0 ? params.rawDataRows : undefined;

  const baseReport: ChainedRunReport = {
    id: runId,
    tabId: params.tabId,
    ...(params.chainId ? { chainId: params.chainId } : {}),
    title: params.title,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    status: 'running',
    runScope: {
      mode: runMode,
      ...(params.anchorStepId ? { anchorStepId: params.anchorStepId } : {}),
    },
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
    plannedIterations: safeIterations,
    completedIterations: 0,
    totalStepsExecuted: 0,
    stepsPassed: 0,
    stepsWarned: 0,
    stepsFailed: 0,
    stepsErrored: 0,
    stepsSkipped: 0,
    totalTests: 0,
    testsPassed: 0,
    testsFailed: 0,
    avgResponseTimeMs: 0,
    steps: [],
  };

  let stoppedByUser = false;
  activeChainedRun = {
    runId,
    tabId: params.tabId,
    stop: async () => {
      stoppedByUser = true;
      abortController.abort();
    },
  };
  setActiveChainedRunState({ runId, tabId: params.tabId });

  const clearRunIfCurrent = () => {
    if (activeChainedRun?.runId === runId) {
      activeChainedRun = null;
      setActiveChainedRunState(null);
    }
  };

  params.onUpdate({ ...baseReport });

  void (async () => {
    const steps: ChainedStepResult[] = [];
    let stepsPassed = 0;
    let stepsWarned = 0;
    let stepsFailed = 0;
    let stepsErrored = 0;
    let stepsSkipped = 0;
    let testsPassed = 0;
    let testsFailed = 0;
    let executedCount = 0;
    let totalLatencyMs = 0;
    let totalStepsRecorded = 0;
    let stepsTruncated = false;

    const recordStep = (step: ChainedStepResult) => {
      totalStepsRecorded += 1;
      testsPassed += step.testsPassed;
      testsFailed += step.testsFailed;

      if (step.status === 'skipped') {
        stepsSkipped += 1;
      } else {
        executedCount += 1;
        totalLatencyMs += step.timeMs;
        if (step.status === 'passed') stepsPassed += 1;
        else if (step.status === 'warning') stepsWarned += 1;
        else if (step.status === 'failed') stepsFailed += 1;
        else if (step.status === 'error') stepsErrored += 1;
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

    let runEnv: Record<string, string> = hydratedSnapshot
      ? { ...params.initialEnvironmentVariables, ...hydratedSnapshot.env }
      : { ...params.initialEnvironmentVariables };
    const initialCollectionVarsBase: Record<string, string> = (() => {
      if (params.initialCollectionVariables) return { ...params.initialCollectionVariables };
      const colId = params.sourceType === 'collection' ? params.sourceId : params.steps[0]?.collectionId;
      const col = params.collections?.find((c) => c.id === colId) || params.collections?.[0];
      const out: Record<string, string> = {};
      for (const v of col?.variables || []) {
        if (!v || v.enabled === false) continue;
        const k = String(v.key ?? '').trim();
        if (!k) continue;
        out[k] = v.currentValue !== undefined && v.currentValue !== null && v.currentValue !== ''
          ? String(v.currentValue)
          : String(v.initialValue ?? v.value ?? '');
      }
      return out;
    })();
    let runColVars: Record<string, string> = { ...initialCollectionVarsBase };
    let runVars: Record<string, string> = hydratedSnapshot ? { ...hydratedSnapshot.vars } : {};
    let chainVars: Record<string, string> = hydratedSnapshot ? { ...hydratedSnapshot.chainVars } : {};
    const secretKeys = new Set<string>([
      ...initialSecretKeys,
      ...(hydratedSnapshot?.secretKeys || []),
    ]);
    const explicitEnvCommitVars: Record<string, string> = {};
    let completedIterations = 0;
    let stopReason: string | undefined;
    let earlyExitReason: string | undefined;
    let captureBudgetExhausted = false;
    let lastEmitAt = Date.now();

    const buildSnapshot = (extra?: Partial<ChainedRunReport>): ChainedRunReport => ({
      ...baseReport,
      durationMs: Math.max(0, Date.now() - startedAt),
      completedIterations,
      totalStepsExecuted: executedCount,
      stepsPassed,
      stepsWarned,
      stepsFailed,
      stepsErrored,
      stepsSkipped,
      totalTests: testsPassed + testsFailed,
      testsPassed,
      testsFailed,
      avgResponseTimeMs: executedCount > 0 ? Math.round(totalLatencyMs / executedCount) : 0,
      steps: [...steps],
      ...(stepsTruncated ? { stepsTruncated: true, totalStepsRecorded } : {}),
      ...(stopReason ? { stopReason } : {}),
      ...(earlyExitReason ? { earlyExitReason } : {}),
      ...(captureBudgetExhausted ? { captureBudgetExhausted } : {}),
      ...extra,
    });

    const emitLiveUpdate = (force = false) => {
      const now = Date.now();
      if (!force && now - lastEmitAt < CHAINED_UI_THROTTLE_MS) return;
      lastEmitAt = now;
      params.onUpdate(buildSnapshot());
    };

    try {
      outerLoop: for (let iterIdx = 0; iterIdx < safeIterations; iterIdx++) {
        if (abortController.signal.aborted) break;
        const iterationNum = iterIdx + 1;
        const dataRowIndex = safeDataRows ? (iterationNum - 1) % safeDataRows.length : undefined;
        const dataRow = safeDataRows && dataRowIndex !== undefined ? safeDataRows[dataRowIndex] : undefined;
        const scriptDataRow = safeRawDataRows && dataRowIndex !== undefined ? safeRawDataRows[dataRowIndex] : dataRow;

        if (iterIdx > 0) {
          chainVars = {};
          runVars = {};
        }

        const markRemainingSkipped = (fromIdx: number, reasonText: string) => {
          for (let rem = fromIdx + 1; rem < executionSteps.length; rem++) {
            const remStep = executionSteps[rem];
            const remResolved = resolveLiveChainStepRequest(
              remStep,
              params.collections,
              params.openRequestDrafts
            );
            recordStep({
              id: `${runId}_i${iterationNum}_skip_${rem}`,
              iteration: iterationNum,
              stepIndex: rem,
              stepId: remStep.stepId,
              collectionId: remStep.collectionId,
              itemId: remStep.itemId,
              name: remResolved.liveName,
              method: remResolved.request?.method || remStep.fallbackMethod,
              url: redactSensitiveUrlQueryParams(remResolved.request?.url || remStep.fallbackPath),
              status: 'skipped',
              httpStatus: 0,
              statusText: 'Skipped',
              timeMs: 0,
              sizeBytes: 0,
              expectedStatus: remStep.expectedStatus,
              skippedReason: reasonText,
              resolvedInputs: [],
              extractedOutputs: [],
              testResults: [],
              testsPassed: 0,
              testsFailed: 0,
              errorMessage: reasonText,
              dataRowIndex,
              hasCapturedExchange: false,
              timestamp: Date.now(),
            });
          }
        };

        for (let stepIdx = 0; stepIdx < executionSteps.length; stepIdx++) {
          if (abortController.signal.aborted) break outerLoop;

          const stepDef = executionSteps[stepIdx];
          const stepResultId = `${runId}_i${iterationNum}_s${stepIdx}`;

          if (iterationNum === 1) {
            saveChainedStepVarSnapshot(runId, params.tabId, 'before', stepDef.stepId, {
              env: runEnv,
              vars: runVars,
              chainVars,
              secretKeys: Array.from(secretKeys),
            });
          }

          const buildEffectiveVars = (): Record<string, string> => ({
            ...runColVars,
            ...runEnv,
            ...initialChainMap,
            ...(dataRow || {}),
            ...runVars,
            ...chainVars,
          });

          const liveLookup = resolveLiveChainStepRequest(
            stepDef,
            params.collections,
            params.openRequestDrafts
          );

          // 0. Conditional Execution check (Run If / Skip If)
          const condRes = evaluateStepCondition(stepDef.condition, buildEffectiveVars(), secretKeys);
          if (!condRes.shouldRun) {
            const isEarlyExit = condRes.action === 'stop_cleanly';
            recordStep({
              id: stepResultId,
              iteration: iterationNum,
              stepIndex: stepIdx,
              stepId: stepDef.stepId,
              collectionId: stepDef.collectionId,
              itemId: stepDef.itemId,
              name: liveLookup.liveName,
              method: liveLookup.request?.method || stepDef.fallbackMethod,
              url: redactSensitiveUrlQueryParams(liveLookup.request?.url || stepDef.fallbackPath),
              status: 'skipped',
              httpStatus: 0,
              statusText: isEarlyExit ? 'Early Exit' : 'Skipped',
              timeMs: 0,
              sizeBytes: 0,
              expectedStatus: stepDef.expectedStatus,
              skippedReason: condRes.reason,
              earlyExitTriggered: isEarlyExit,
              resolvedInputs: [],
              extractedOutputs: [],
              testResults: [],
              testsPassed: 0,
              testsFailed: 0,
              dataRowIndex,
              hasCapturedExchange: false,
              timestamp: Date.now(),
            });

            if (iterationNum === 1) {
              saveChainedStepVarSnapshot(runId, params.tabId, 'after', stepDef.stepId, {
                env: runEnv,
                vars: runVars,
                chainVars,
                secretKeys: Array.from(secretKeys),
              });
            }

            if (isEarlyExit) {
              earlyExitReason = condRes.reason || `Early exit at "${liveLookup.liveName}".`;
              markRemainingSkipped(stepIdx, 'Skipped due to conditional early exit');
              completedIterations += 1;
              emitLiveUpdate(true);
              break outerLoop;
            }
            emitLiveUpdate(false);
            continue;
          }

          if (!liveLookup.found || !liveLookup.request) {
            const missingErr = liveLookup.missingReason || `Source request "${stepDef.fallbackName}" not found.`;
            recordStep({
              id: stepResultId,
              iteration: iterationNum,
              stepIndex: stepIdx,
              stepId: stepDef.stepId,
              collectionId: stepDef.collectionId,
              itemId: stepDef.itemId,
              name: stepDef.fallbackName,
              method: stepDef.fallbackMethod,
              url: redactSensitiveUrlQueryParams(stepDef.fallbackPath),
              status: 'error',
              httpStatus: 0,
              statusText: 'Missing Source Request',
              timeMs: 0,
              sizeBytes: 0,
              expectedStatus: stepDef.expectedStatus,
              resolvedInputs: [],
              extractedOutputs: [],
              testResults: [],
              testsPassed: 0,
              testsFailed: 0,
              errorMessage: missingErr,
              dataRowIndex,
              hasCapturedExchange: false,
              timestamp: Date.now(),
            });

            if (stepDef.onError !== 'continue') {
              stopReason = `Stopped at "${stepDef.fallbackName}": ${missingErr}`;
              markRemainingSkipped(stepIdx, 'Skipped due to earlier error');
              emitLiveUpdate(true);
              break outerLoop;
            }
            emitLiveUpdate(false);
            continue;
          }

          const resolveVarSource = (key: string): { found: boolean; value: string; source: ChainedVariableSource } => {
            if (Object.prototype.hasOwnProperty.call(chainVars, key)) {
              return { found: true, value: chainVars[key], source: 'extractor' };
            }
            if (Object.prototype.hasOwnProperty.call(runVars, key)) {
              return { found: true, value: runVars[key], source: 'script_var' };
            }
            if (dataRow && Object.prototype.hasOwnProperty.call(dataRow, key)) {
              return { found: true, value: dataRow[key], source: 'data_row' };
            }
            if (Object.prototype.hasOwnProperty.call(initialChainMap, key)) {
              return { found: true, value: initialChainMap[key], source: 'chain_initial' };
            }
            if (Object.prototype.hasOwnProperty.call(runEnv, key)) {
              return { found: true, value: runEnv[key], source: 'environment' };
            }
            if (Object.prototype.hasOwnProperty.call(runColVars, key)) {
              return { found: true, value: runColVars[key], source: 'collection' };
            }
            return { found: false, value: '', source: 'environment' };
          };

          const retryCfg = hasActiveStepRetry(stepDef.retry) ? stepDef.retry! : null;
          const maxAttempts = retryCfg
            ? Math.max(1, Math.min(100, Math.round(retryCfg.maxAttempts || 1)))
            : 1;
          const stepAttemptStartAt = Date.now();
          const deadlineAt =
            retryCfg?.maxDurationSec && retryCfg.maxDurationSec > 0
              ? stepAttemptStartAt + Math.min(3600, retryCfg.maxDurationSec) * 1000
              : null;

          const attemptHistory: ChainedStepAttemptSummary[] = [];
          let reqToRun = applyChainStepOverride(liveLookup.request, stepDef.override);
          let mergedTestResults: ScriptTestResult[] = [];
          const extractedOutputs: ChainedExtractedOutputTrace[] = [];
          const stepRawSecrets: Record<string, string> = {};
          let resolvedInputs: ChainedResolvedInputTrace[] = [];
          let preScriptError: string | undefined;
          let runtimePermDeniedError: string | undefined;
          let httpRes: SingleHttpExecutionResult | null = null;
          let pollEarlyFailedError: string | undefined;
          let pollExhaustedError: string | undefined;
          let skippedByPreScript = false;
          let stepLogs: ScriptConsoleEntry[] = [];

          // Attempt loop: Pre-request script + HTTP run per attempt; Post-response & pm.test run once on final attempt
          for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            if (abortController.signal.aborted) break outerLoop;

            reqToRun = applyChainStepOverride(liveLookup.request, stepDef.override);
            const preScript = reqToRun.preRequestScript || '';
            preScriptError = undefined;
            runtimePermDeniedError = undefined;
            skippedByPreScript = false;
            stepLogs = [];
            const attemptPreTests: ScriptTestResult[] = [];

            if (preScript.trim()) {
              const beforeEnv = { ...runEnv };
              const beforeColVars = { ...runColVars };
              const beforeVars = { ...initialChainMap, ...runVars, ...chainVars };
              const preUrl = interpolateVariables(reqToRun.url || '', buildEffectiveVars());
              const preCookies = params.cookieJar ? await params.cookieJar.getCookiesForUrl(preUrl).catch(() => []) : [];
              const preRes = await executePreRequestScript(preScript, runEnv, beforeVars, {
                signal: abortController.signal,
                scriptExecutor,
                request: toScriptRequest(reqToRun),
                iterationData: scriptDataRow,
                info: {
                  eventName: 'prerequest',
                  requestName: liveLookup.liveName,
                  requestId: stepDef.itemId,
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
              const afterPreVars = preRes.variables || {};
              for (const k of Object.keys(runVars)) {
                if (!Object.prototype.hasOwnProperty.call(afterPreVars, k)) {
                  delete runVars[k];
                }
              }
              for (const k of Object.keys(chainVars)) {
                if (!Object.prototype.hasOwnProperty.call(afterPreVars, k)) {
                  delete chainVars[k];
                }
              }
              for (const [k, v] of Object.entries(afterPreVars)) {
                if (beforeVars[k] !== v) {
                  runVars[k] = v;
                  if (Object.prototype.hasOwnProperty.call(chainVars, k)) {
                    chainVars[k] = v;
                  }
                  if (isSensitiveVariableName(k)) secretKeys.add(k);
                }
              }
              for (const [k, v] of Object.entries(runEnv)) {
                if (beforeEnv[k] !== v && isSensitiveVariableName(k)) {
                  secretKeys.add(k);
                }
              }
              for (const [k, v] of Object.entries(runColVars)) {
                if (beforeColVars[k] !== v && isSensitiveVariableName(k)) {
                  secretKeys.add(k);
                }
              }
              if (preRes.logs?.length) {
                for (const entry of preRes.logs) {
                  stepLogs.push({ ...entry, stage: 'pre-request' });
                }
              }
              if (preRes.testResults?.length) {
                attemptPreTests.push(...preRes.testResults);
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
                  skippedByPreScript = true;
                  mergedTestResults = attemptPreTests;
                  break;
                }
              }
            }

            if (abortController.signal.aborted) break outerLoop;

            const referencedKeys = collectStepReferencedVariables(reqToRun);
            resolvedInputs = referencedKeys.map((key) => {
              const lookup = resolveVarSource(key);
              const isSecret = secretKeys.has(key) || isSensitiveVariableName(key);
              if (lookup.found && isSecret) {
                stepRawSecrets[key] = lookup.value;
              }
              return {
                key,
                value: lookup.found ? (isSecret ? REDACTED_SECRET_LABEL : lookup.value) : '',
                isSecret,
                source: lookup.source,
                ...(lookup.found ? {} : { unresolved: true }),
              };
            });

            if (preScriptError) {
              mergedTestResults = attemptPreTests;
              const canRetryPre =
                Boolean(retryCfg && retryCfg.mode === 'on_error') &&
                attempt < maxAttempts &&
                (!deadlineAt || Date.now() < deadlineAt);
              if (canRetryPre && retryCfg) {
                let delayMs = computeRetryDelayMs(retryCfg, attempt);
                if (deadlineAt) delayMs = Math.max(0, Math.min(delayMs, deadlineAt - Date.now()));
                attemptHistory.push({
                  attempt,
                  httpStatus: 0,
                  statusText: 'Pre-request Script Error',
                  timeMs: 0,
                  outcome: 'retrying',
                  reason: preScriptError,
                  delayBeforeNextMs: delayMs,
                  timestamp: Date.now(),
                });
                await abortableDelay(delayMs, abortController.signal);
                continue;
              }
              if (retryCfg) {
                attemptHistory.push({
                  attempt,
                  httpStatus: 0,
                  statusText: 'Pre-request Script Error',
                  timeMs: 0,
                  outcome: 'error',
                  reason: preScriptError,
                  timestamp: Date.now(),
                });
              }
              break;
            }

            const effectiveVars = buildEffectiveVars();

            if (params.adapter && platformId === 'extension') {
              const interpolatedUrl = interpolateVariables((reqToRun.url || '').trim(), effectiveVars);
              const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//i.test(interpolatedUrl)
                ? interpolatedUrl
                : `https://${interpolatedUrl}`;
              try {
                const origin = new URL(withScheme).origin;
                if (!grantedOrigins.has(origin)) {
                  const hasPerm = await params.adapter.hasHostPermission(withScheme);
                  if (hasPerm === false) {
                    const granted = await params.adapter.requestHostPermission(withScheme);
                    if (!granted) {
                      runtimePermDeniedError = `Host permission denied for dynamic origin ${origin}.`;
                    } else {
                      grantedOrigins.add(origin);
                    }
                  } else {
                    grantedOrigins.add(origin);
                  }
                }
              } catch {
                // Malformed URL handled inside executePerfHttpStep
              }
            }

            if (runtimePermDeniedError) {
              mergedTestResults = attemptPreTests;
              break;
            }

            const sendJarCookies =
              params.cookieJar && params.cookieJar.sendCookies
                ? await params.cookieJar
                    .getCookiesForUrl(interpolateVariables(reqToRun.url || '', effectiveVars))
                    .catch(() => [])
                : [];

            httpRes = await executePerfHttpStepWithOAuth2Retry({
              request: reqToRun,
              variables: effectiveVars,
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

            mergedTestResults = attemptPreTests;

            if (!retryCfg) {
              break;
            }

            const hadTransportFailure = httpRes.status === 0 && httpRes.isError;
            const nowAfterAttempt = Date.now();
            const budgetRemaining = !deadlineAt || nowAfterAttempt < deadlineAt;
            const hasMoreAttempts = attempt < maxAttempts && budgetRemaining;

            if (retryCfg.mode === 'on_error') {
              const expCheck = hadTransportFailure
                ? null
                : matchesExpectedStatus(httpRes.status, stepDef.expectedStatus);
              const statusBad =
                expCheck === false ||
                (!hadTransportFailure && expCheck === null && effectiveConfig.failOnHttpError && httpRes.status >= 400);
              const extractPreview =
                !hadTransportFailure && stepDef.extractors?.length
                  ? runChainExtractors(stepDef.extractors, {
                      status: httpRes.status,
                      headers: httpRes.headers || {},
                      data: httpRes.data || '',
                    })
                  : null;
              const missingReqErr =
                extractPreview && extractPreview.missingRequiredErrors.length > 0
                  ? extractPreview.missingRequiredErrors.join('; ')
                  : undefined;

              const attemptFailed = hadTransportFailure || statusBad || Boolean(missingReqErr);
              if (!attemptFailed) {
                attemptHistory.push({
                  attempt,
                  httpStatus: httpRes.status,
                  statusText: httpRes.statusText,
                  timeMs: httpRes.timeMs,
                  outcome: 'passed',
                  timestamp: nowAfterAttempt,
                });
                break;
              }

              const failReason = hadTransportFailure
                ? httpRes.errorMessage || httpRes.statusText
                : expCheck === false
                  ? `Expected HTTP ${stepDef.expectedStatus}, got ${httpRes.status}`
                  : statusBad
                    ? `HTTP ${httpRes.status} ${httpRes.statusText || ''}`.trim()
                    : missingReqErr || 'Required extractor failed';

              if (hasMoreAttempts) {
                let delayMs = computeRetryDelayMs(retryCfg, attempt);
                if (deadlineAt) delayMs = Math.max(0, Math.min(delayMs, deadlineAt - Date.now()));
                attemptHistory.push({
                  attempt,
                  httpStatus: httpRes.status,
                  statusText: httpRes.statusText,
                  timeMs: httpRes.timeMs,
                  outcome: 'retrying',
                  reason: failReason,
                  delayBeforeNextMs: delayMs,
                  timestamp: nowAfterAttempt,
                });
                await abortableDelay(delayMs, abortController.signal);
                continue;
              }

              const timedOutBudget = Boolean(deadlineAt && nowAfterAttempt >= deadlineAt);
              attemptHistory.push({
                attempt,
                httpStatus: httpRes.status,
                statusText: httpRes.statusText,
                timeMs: httpRes.timeMs,
                outcome: timedOutBudget ? 'timeout_budget' : hadTransportFailure ? 'error' : 'failed',
                reason: failReason,
                timestamp: nowAfterAttempt,
              });
              break;
            }

            // mode === 'poll_until'
            if (!hadTransportFailure && retryCfg.failIf?.enabled) {
              const earlyFailEval = evaluateResponseMatchRule(
                retryCfg.failIf,
                { status: httpRes.status, headers: httpRes.headers || {}, data: httpRes.data || '' },
                effectiveVars,
                secretKeys
              );
              if (earlyFailEval.matched) {
                pollEarlyFailedError = `Polling stopped early (Fail If matched): ${earlyFailEval.detail}`;
                attemptHistory.push({
                  attempt,
                  httpStatus: httpRes.status,
                  statusText: httpRes.statusText,
                  timeMs: httpRes.timeMs,
                  outcome: 'early_failed',
                  reason: pollEarlyFailedError,
                  timestamp: nowAfterAttempt,
                });
                break;
              }
            }

            let pollMatched = false;
            let pollReason = '';
            if (hadTransportFailure) {
              pollReason = httpRes.errorMessage || httpRes.statusText;
            } else if (retryCfg.pollUntil) {
              const pollEval = evaluateResponseMatchRule(
                retryCfg.pollUntil,
                { status: httpRes.status, headers: httpRes.headers || {}, data: httpRes.data || '' },
                effectiveVars,
                secretKeys
              );
              pollMatched = pollEval.matched;
              pollReason = pollEval.detail;
            } else {
              pollReason = 'Poll Until condition is not configured.';
            }

            if (pollMatched) {
              attemptHistory.push({
                attempt,
                httpStatus: httpRes.status,
                statusText: httpRes.statusText,
                timeMs: httpRes.timeMs,
                outcome: 'passed',
                reason: `Matched: ${pollReason}`,
                timestamp: nowAfterAttempt,
              });
              break;
            }

            if (hasMoreAttempts) {
              let delayMs = computeRetryDelayMs(retryCfg, attempt);
              if (deadlineAt) delayMs = Math.max(0, Math.min(delayMs, deadlineAt - Date.now()));
              attemptHistory.push({
                attempt,
                httpStatus: httpRes.status,
                statusText: httpRes.statusText,
                timeMs: httpRes.timeMs,
                outcome: 'retrying',
                reason: `Waiting: ${pollReason}`,
                delayBeforeNextMs: delayMs,
                timestamp: nowAfterAttempt,
              });
              await abortableDelay(delayMs, abortController.signal);
              continue;
            }

            const timedOutBudget = Boolean(deadlineAt && nowAfterAttempt >= deadlineAt);
            pollExhaustedError = timedOutBudget
              ? `Polling exceeded ${retryCfg.maxDurationSec}s limit (${attempt} attempts): ${pollReason}`
              : `Polling condition not met after ${attempt} attempts: ${pollReason}`;
            attemptHistory.push({
              attempt,
              httpStatus: httpRes.status,
              statusText: httpRes.statusText,
              timeMs: httpRes.timeMs,
              outcome: timedOutBudget ? 'timeout_budget' : 'failed',
              reason: pollExhaustedError,
              timestamp: nowAfterAttempt,
            });
            break;
          }

          if (abortController.signal.aborted) break outerLoop;

          const multiAttemptMeta =
            attemptHistory.length > 1
              ? {
                  attempts: attemptHistory.length,
                  attemptHistory,
                  totalAttemptDurationMs: Math.max(0, Date.now() - stepAttemptStartAt),
                }
              : { attempts: 1 };

          if (skippedByPreScript) {
            if (iterationNum === 1) {
              saveChainedStepVarSnapshot(runId, params.tabId, 'after', stepDef.stepId, {
                env: runEnv,
                vars: runVars,
                chainVars,
                secretKeys: Array.from(secretKeys),
              });
            }
            let hasCapturedSkip = false;
            if (effectiveConfig.persistResponses && stepLogs.length > 0) {
              const capRes = captureChainedExchange(runId, params.tabId, stepResultId, {
                requestMethod: reqToRun.method,
                requestUrl: redactSensitiveUrlQueryParams(reqToRun.url || ''),
                requestHeaders: {},
                responseHeaders: {},
                responseBody: '',
                dataRow,
                scriptLogs: stepLogs,
              });
              hasCapturedSkip = capRes.captured;
            }
            recordStep({
              id: stepResultId,
              iteration: iterationNum,
              stepIndex: stepIdx,
              stepId: stepDef.stepId,
              collectionId: stepDef.collectionId,
              itemId: stepDef.itemId,
              name: liveLookup.liveName,
              method: reqToRun.method,
              url: redactSensitiveUrlQueryParams(reqToRun.url || ''),
              status: 'skipped',
              httpStatus: 0,
              statusText: 'Skipped',
              timeMs: 0,
              sizeBytes: 0,
              expectedStatus: stepDef.expectedStatus,
              skippedReason: 'Skipped by pre-request script',
              resolvedInputs,
              extractedOutputs,
              testResults: mergedTestResults,
              testsPassed: mergedTestResults.filter((t) => t.passed).length,
              testsFailed: mergedTestResults.filter((t) => !t.passed).length,
              dataRowIndex,
              hasCapturedExchange: hasCapturedSkip,
              timestamp: Date.now(),
            });
            emitLiveUpdate(false);
            continue;
          }

          if (preScriptError) {
            if (Object.keys(stepRawSecrets).length > 0) {
              saveChainedStepSecrets(runId, params.tabId, stepResultId, stepRawSecrets);
            }
            let hasCapturedErr = false;
            if (effectiveConfig.persistResponses && stepLogs.length > 0) {
              const capRes = captureChainedExchange(runId, params.tabId, stepResultId, {
                requestMethod: reqToRun.method,
                requestUrl: redactSensitiveUrlQueryParams(reqToRun.url || ''),
                requestHeaders: {},
                responseHeaders: {},
                responseBody: '',
                dataRow,
                scriptLogs: stepLogs,
              });
              hasCapturedErr = capRes.captured;
            }
            recordStep({
              id: stepResultId,
              iteration: iterationNum,
              stepIndex: stepIdx,
              stepId: stepDef.stepId,
              collectionId: stepDef.collectionId,
              itemId: stepDef.itemId,
              name: liveLookup.liveName,
              method: reqToRun.method,
              url: redactSensitiveUrlQueryParams(reqToRun.url || ''),
              status: 'error',
              httpStatus: 0,
              statusText: 'Pre-request Script Error',
              timeMs: 0,
              sizeBytes: 0,
              expectedStatus: stepDef.expectedStatus,
              ...multiAttemptMeta,
              resolvedInputs,
              extractedOutputs,
              testResults: mergedTestResults,
              testsPassed: mergedTestResults.filter((t) => t.passed).length,
              testsFailed: mergedTestResults.filter((t) => !t.passed).length,
              scriptError: preScriptError,
              scriptErrorStage: 'pre-request',
              dataRowIndex,
              hasCapturedExchange: hasCapturedErr,
              timestamp: Date.now(),
            });

            if (stepDef.onError !== 'continue') {
              stopReason = `Stopped on pre-request script error in "${liveLookup.liveName}".`;
              markRemainingSkipped(stepIdx, 'Skipped due to earlier error');
              emitLiveUpdate(true);
              break outerLoop;
            }
            emitLiveUpdate(false);
            continue;
          }

          if (runtimePermDeniedError || !httpRes) {
            const errMsg = runtimePermDeniedError || 'Step execution produced no HTTP response.';
            recordStep({
              id: stepResultId,
              iteration: iterationNum,
              stepIndex: stepIdx,
              stepId: stepDef.stepId,
              collectionId: stepDef.collectionId,
              itemId: stepDef.itemId,
              name: liveLookup.liveName,
              method: reqToRun.method,
              url: redactSensitiveUrlQueryParams(reqToRun.url || ''),
              status: 'error',
              httpStatus: 0,
              statusText: runtimePermDeniedError ? 'Host Permission Denied' : 'Execution Error',
              timeMs: 0,
              sizeBytes: 0,
              expectedStatus: stepDef.expectedStatus,
              ...multiAttemptMeta,
              resolvedInputs,
              extractedOutputs,
              testResults: mergedTestResults,
              testsPassed: mergedTestResults.filter((t) => t.passed).length,
              testsFailed: mergedTestResults.filter((t) => !t.passed).length,
              errorMessage: errMsg,
              dataRowIndex,
              hasCapturedExchange: false,
              timestamp: Date.now(),
            });
            if (stepDef.onError !== 'continue') {
              stopReason = `Stopped in "${liveLookup.liveName}": ${errMsg}`;
              markRemainingSkipped(stepIdx, 'Skipped due to earlier error');
              emitLiveUpdate(true);
              break outerLoop;
            }
            emitLiveUpdate(false);
            continue;
          }

          const hadTransportFailure = httpRes.status === 0 && httpRes.isError;
          let extractorError: string | undefined;

          // Final Declarative Extractors (run once on winning/final attempt)
          if (!hadTransportFailure && stepDef.extractors?.length) {
            const extractRes = runChainExtractors(stepDef.extractors, {
              status: httpRes.status,
              headers: httpRes.headers || {},
              data: httpRes.data || '',
            });
            for (const [k, v] of Object.entries(extractRes.extractedVars)) {
              chainVars[k] = v;
            }
            for (const sk of extractRes.secretKeys) {
              secretKeys.add(sk);
            }
            Object.assign(stepRawSecrets, extractRes.rawSecrets);
            for (const envKey of extractRes.envCommitKeys) {
              if (Object.prototype.hasOwnProperty.call(extractRes.extractedVars, envKey)) {
                explicitEnvCommitVars[envKey] = extractRes.extractedVars[envKey];
              }
            }
            extractedOutputs.push(...extractRes.traces);
            if (extractRes.missingRequiredErrors.length > 0) {
              extractorError = extractRes.missingRequiredErrors.join('; ');
            }
          }

          // Capture Set-Cookie before final Post-response script
          if (!hadTransportFailure && params.cookieJar?.saveCookies) {
            await params.cookieJar
              .captureSetCookies(httpRes.finalUrl, httpRes.setCookieHeaders || httpRes.headers)
              .catch(() => {});
          }

          // Final Post-response script (run once on winning/final attempt)
          let postScriptError: string | undefined;
          const postScript = reqToRun.postResponseScript || '';
          if (!hadTransportFailure && postScript.trim()) {
            const beforeEnv = { ...runEnv };
            const beforeColVars = { ...runColVars };
            const beforeScriptVars = { ...initialChainMap, ...runVars, ...chainVars };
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
            const postRes = await executePostResponseScript(
              postScript,
              postApiResp,
              runEnv,
              beforeScriptVars,
              {
                signal: abortController.signal,
                scriptExecutor,
                request: toScriptRequest(reqToRun),
                iterationData: scriptDataRow,
                info: {
                  eventName: 'test',
                  requestName: liveLookup.liveName,
                  requestId: stepDef.itemId,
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
              }
            );
            runEnv = { ...postRes.environment };
            runColVars = { ...(postRes.collectionVariables ?? runColVars) };
            if (postRes.logs?.length) {
              for (const entry of postRes.logs) {
                stepLogs.push({ ...entry, stage: 'post-response' });
              }
            }
            if (postRes.cookieMutations?.length && params.cookieJar) {
              await params.cookieJar.applyMutations(postRes.cookieMutations).catch(() => {});
            }

            for (const [k, v] of Object.entries(postRes.environment || {})) {
              if (beforeEnv[k] !== v) {
                const isSecret = secretKeys.has(k) || isSensitiveVariableName(k);
                if (isSecret) {
                  secretKeys.add(k);
                  stepRawSecrets[k] = v;
                }
                extractedOutputs.push({
                  key: k,
                  value: isSecret ? REDACTED_SECRET_LABEL : v,
                  isSecret,
                  source: 'script_env',
                  matched: true,
                });
              }
            }
            for (const [k, v] of Object.entries(runColVars)) {
              if (beforeColVars[k] !== v && isSensitiveVariableName(k)) {
                secretKeys.add(k);
                stepRawSecrets[k] = v;
              }
            }
            const afterPostVars = postRes.variables || {};
            for (const k of Object.keys(runVars)) {
              if (!Object.prototype.hasOwnProperty.call(afterPostVars, k)) {
                delete runVars[k];
              }
            }
            for (const k of Object.keys(chainVars)) {
              if (!Object.prototype.hasOwnProperty.call(afterPostVars, k)) {
                delete chainVars[k];
              }
            }
            for (const [k, v] of Object.entries(afterPostVars)) {
              if (beforeScriptVars[k] !== v) {
                runVars[k] = v;
                if (Object.prototype.hasOwnProperty.call(chainVars, k)) {
                  chainVars[k] = v;
                }
                const isSecret = secretKeys.has(k) || isSensitiveVariableName(k);
                if (isSecret) {
                  secretKeys.add(k);
                  stepRawSecrets[k] = v;
                }
                extractedOutputs.push({
                  key: k,
                  value: isSecret ? REDACTED_SECRET_LABEL : v,
                  isSecret,
                  source: 'script_var',
                  matched: true,
                });
              }
            }

            if (postRes.testResults?.length) {
              mergedTestResults = [...mergedTestResults, ...postRes.testResults];
            }
            if (!postRes.success) {
              postScriptError = postRes.error || 'Post-response script failed.';
            }
          }

          if (Object.keys(stepRawSecrets).length > 0) {
            saveChainedStepSecrets(runId, params.tabId, stepResultId, stepRawSecrets);
          }

          if (iterationNum === 1) {
            saveChainedStepVarSnapshot(runId, params.tabId, 'after', stepDef.stepId, {
              env: runEnv,
              vars: runVars,
              chainVars,
              secretKeys: Array.from(secretKeys),
            });
          }

          const testsPassedCount = mergedTestResults.filter((t) => t.passed).length;
          const testsFailedCount = mergedTestResults.filter((t) => !t.passed).length;

          const expectedStatusCheck = hadTransportFailure
            ? null
            : matchesExpectedStatus(httpRes.status, stepDef.expectedStatus);
          const isExpectedStatusFailure = expectedStatusCheck === false;
          const isHttpStatusFailure =
            !hadTransportFailure &&
            expectedStatusCheck === null &&
            effectiveConfig.failOnHttpError &&
            httpRes.status >= 400;
          const isRedirectWarning =
            !hadTransportFailure &&
            expectedStatusCheck === null &&
            effectiveConfig.followRedirects === false &&
            httpRes.status >= 300 &&
            httpRes.status < 400;

          const hasRequestOrScriptError = hadTransportFailure || Boolean(postScriptError);
          const hasFailure =
            testsFailedCount > 0 ||
            isExpectedStatusFailure ||
            isHttpStatusFailure ||
            Boolean(extractorError) ||
            Boolean(pollEarlyFailedError) ||
            Boolean(pollExhaustedError);

          const stepStatus: ChainedStepResult['status'] = hasRequestOrScriptError
            ? 'error'
            : hasFailure
              ? 'failed'
              : isRedirectWarning
                ? 'warning'
                : 'passed';

          let hasCapturedExchange = false;
          let captureSkippedReason: ChainedStepResult['captureSkippedReason'];
          if (!effectiveConfig.persistResponses) {
            captureSkippedReason = 'disabled';
          } else {
            const capRes = captureChainedExchange(runId, params.tabId, stepResultId, {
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
            : pollEarlyFailedError
              ? pollEarlyFailedError
              : pollExhaustedError
                ? pollExhaustedError
                : isExpectedStatusFailure
                  ? `Expected HTTP status ${stepDef.expectedStatus}, got ${httpRes.status} ${httpRes.statusText || ''}`.trim()
                  : extractorError
                    ? extractorError
                    : isHttpStatusFailure && testsFailedCount === 0
                      ? `HTTP ${httpRes.status} ${httpRes.statusText || ''}`.trim()
                      : undefined;

          const stepWarningMessage =
            stepStatus === 'warning'
              ? `HTTP ${httpRes.status} redirect not followed (Follow HTTP redirects is disabled).`
              : undefined;

          recordStep({
            id: stepResultId,
            iteration: iterationNum,
            stepIndex: stepIdx,
            stepId: stepDef.stepId,
            collectionId: stepDef.collectionId,
            itemId: stepDef.itemId,
            name: liveLookup.liveName,
            method: reqToRun.method,
            url: redactSensitiveUrlQueryParams(httpRes.finalUrl),
            status: stepStatus,
            httpStatus: httpRes.status,
            statusText: httpRes.statusText,
            timeMs: httpRes.timeMs,
            sizeBytes: httpRes.sizeBytes,
            expectedStatus: stepDef.expectedStatus,
            ...multiAttemptMeta,
            resolvedInputs,
            extractedOutputs,
            testResults: mergedTestResults,
            testsPassed: testsPassedCount,
            testsFailed: testsFailedCount,
            errorMessage: stepErrorMessage,
            warningMessage: stepWarningMessage,
            scriptError: postScriptError,
            scriptErrorStage: postScriptError ? 'post-response' : undefined,
            dataRowIndex,
            hasCapturedExchange,
            captureSkippedReason,
            timestamp: Date.now(),
          });

          const stepBroke = stepStatus === 'error' || stepStatus === 'failed';
          if (stepBroke && stepDef.onError !== 'continue') {
            stopReason =
              stepErrorMessage
                ? `Stopped at "${liveLookup.liveName}": ${stepErrorMessage}`
                : postScriptError
                  ? `Stopped on script error in "${liveLookup.liveName}": ${postScriptError}`
                  : `Stopped on failed test assertion in "${liveLookup.liveName}".`;
            markRemainingSkipped(stepIdx, 'Skipped due to fail-fast on earlier step');
            emitLiveUpdate(true);
            break outerLoop;
          }

          emitLiveUpdate(false);

          const effectiveStepDelay =
            typeof stepDef.delayAfterMs === 'number' && stepDef.delayAfterMs > 0
              ? Math.min(60_000, Math.round(stepDef.delayAfterMs))
              : safeDelayMs;
          if (effectiveStepDelay > 0 && stepIdx + 1 < executionSteps.length) {
            await abortableDelay(effectiveStepDelay, abortController.signal);
          }
        }

        completedIterations += 1;
        if (safeDelayMs > 0 && iterIdx + 1 < safeIterations && !abortController.signal.aborted) {
          await abortableDelay(safeDelayMs, abortController.signal);
        }
      }

      let updatedEnvVars: string[] | undefined;
      if (!stoppedByUser && params.onCommitEnvironmentUpdates) {
        const changedUpdates: Record<string, string> = {};
        const unsetKeys: string[] = [];

        if (effectiveConfig.keepVariableValues) {
          for (const [k, v] of Object.entries(runEnv)) {
            if (
              !Object.prototype.hasOwnProperty.call(params.initialEnvironmentVariables, k) ||
              params.initialEnvironmentVariables[k] !== v
            ) {
              changedUpdates[k] = v;
            }
          }
          for (const k of Object.keys(params.initialEnvironmentVariables)) {
            if (!Object.prototype.hasOwnProperty.call(runEnv, k)) {
              unsetKeys.push(k);
            }
          }
          for (const [k, v] of Object.entries(chainVars)) {
            changedUpdates[k] = v;
          }
        }

        for (const [k, v] of Object.entries(explicitEnvCommitVars)) {
          changedUpdates[k] = v;
        }

        if (Object.keys(changedUpdates).length > 0 || unsetKeys.length > 0) {
          const committed = params.onCommitEnvironmentUpdates(changedUpdates, unsetKeys);
          if (committed.length > 0) {
            updatedEnvVars = committed;
          }
        }
      }

      let updatedCollectionVars: string[] | undefined;
      if (!stoppedByUser && effectiveConfig.keepVariableValues && params.onCommitCollectionVariableUpdates) {
        const colUpdates: Record<string, string> = {};
        for (const [k, v] of Object.entries(runColVars)) {
          if (
            !Object.prototype.hasOwnProperty.call(initialCollectionVarsBase, k) ||
            initialCollectionVarsBase[k] !== v
          ) {
            colUpdates[k] = v;
          }
        }
        const colUnsetKeys = Object.keys(initialCollectionVarsBase).filter(
          (k) => !Object.prototype.hasOwnProperty.call(runColVars, k)
        );
        if (Object.keys(colUpdates).length > 0 || colUnsetKeys.length > 0) {
          const committedCol = params.onCommitCollectionVariableUpdates(colUpdates, colUnsetKeys);
          if (committedCol.length > 0) {
            updatedCollectionVars = committedCol;
          }
        }
      }

      const finalStatus = stoppedByUser
        ? 'stopped'
        : stopReason || stepsErrored > 0 || stepsFailed > 0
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
