import type {
  LoadProfileConfig,
  PerformanceDataFileMeta,
  PerformanceDataFileReadMode,
  PerformanceEngineMode,
  PerformanceExecutionMode,
  PerformanceNetworkOptions,
  PerformanceRequestDescriptor,
  PerformanceRunReport,
  PerformanceSetupRefreshConfig,
  PerformanceSetupRefreshStats,
  PerformanceSetupStepResult,
  PerformanceSubMode,
  PerformanceThresholdConfig,
  PerformanceTimeBucket,
  StoredOAuth2Token,
  StressTestConfig,
} from '../types/api';
import type {
  NativePerformanceAttachmentPayload,
  NativePerformanceRequestItem,
  PlatformAdapter,
} from '../types/platform';
import { materializeAuthForTransport, withEffectiveAuth } from './authHeaders';
import { signAsapRequest } from './asapAuth';
import { buildResolvedProxyConfig, getRuntimeNetworkSettings } from './networkSettings';
import { isHmacJwtAlgorithm, normalizeJwtAlgorithm, signJwtToken } from './jwtSigner';
import { ensureFreshOAuth2Auth } from './oauth2Client';
import {
  getActiveChainedRunState,
  getActiveFunctionalRunState,
  getActivePerformanceRun,
  setActivePerformanceRunController,
  stopActivePerformanceRun,
} from './examples';
import { getDefaultPlatformAdapter, interpolateVariables } from './fetcher';
import {
  clampPerformanceTimeoutMs,
  getDurationSeconds,
  getPlatformPerformanceLimits,
} from './loadProfileMath';
import { resolveOrderedSetupItems } from './perfLaunch';
import { createAutoStopTracker, createStressAutoStopTracker, evaluatePerformanceThresholds } from './perfThresholds';
import {
  applyScriptMutatedBodyAndMethod,
  applyScriptMutatedRequest,
  executePerfHttpStep,
  executePerfHttpStepWithOAuth2Retry,
  executePreRunSetup,
  toScriptRequest,
} from './perfHttpStep';
import type { ExecutePreRunSetupResult, SingleHttpExecutionResult } from './perfHttpStep';
import { runJsPerformanceEngine } from './perfJsEngine';

const MAX_NATIVE_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MiB per attachment for native preload

export {
  getActivePerformanceRun,
  stopActivePerformanceRun,
  applyScriptMutatedBodyAndMethod,
  applyScriptMutatedRequest,
  executePerfHttpStep,
  executePerfHttpStepWithOAuth2Retry,
  executePreRunSetup,
  toScriptRequest,
};
export type { ExecutePreRunSetupResult, SingleHttpExecutionResult };

function makeRunId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `perf_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}


async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function serializeNativeRequests(
  items: PerformanceRequestDescriptor[]
): Promise<NativePerformanceRequestItem[]> {
  const out: NativePerformanceRequestItem[] = [];
  for (const item of items) {
    const req = item.request;
    let binaryBase64: string | undefined;
    let formAttachments: Record<string, NativePerformanceAttachmentPayload> | undefined;

    if (req.bodyType === 'binary' && req.bodyBinaryFile?.file instanceof Blob) {
      if (req.bodyBinaryFile.file.size > MAX_NATIVE_ATTACHMENT_BYTES) {
        throw new Error(
          `Binary attachment "${req.bodyBinaryFile.name}" exceeds the 10 MiB limit for high-concurrency load tests.`
        );
      }
      binaryBase64 = await blobToBase64(req.bodyBinaryFile.file);
    }

    if (req.bodyType === 'form-data' && Array.isArray(req.bodyFormData)) {
      for (const f of req.bodyFormData) {
        if (f.enabled && f.type === 'file' && f.file instanceof Blob) {
          if (f.file.size > MAX_NATIVE_ATTACHMENT_BYTES) {
            throw new Error(
              `Attachment "${f.fileName || f.key}" exceeds the 10 MiB limit for high-concurrency load tests.`
            );
          }
          if (!formAttachments) formAttachments = {};
          formAttachments[f.id] = {
            fieldKey: f.key,
            fileName: f.file.name || f.fileName || 'file.bin',
            mimeType: f.file.type || f.fileType || 'application/octet-stream',
            bytesBase64: await blobToBase64(f.file),
          };
        }
      }
    }

    out.push({
      id: item.id,
      name: item.name,
      path: item.path,
      request: req,
      binaryBase64,
      formAttachments,
    });
  }
  return out;
}

export interface StartPerformanceRunParams {
  tabId: string;
  title: string;
  sourceType: 'collection' | 'folder' | 'request';
  sourceId: string;
  items: PerformanceRequestDescriptor[];
  executionMode: PerformanceExecutionMode;
  setupItemIds: string[];
  setupRefresh?: PerformanceSetupRefreshConfig;
  runInLoopScripts: boolean;
  loadProfile: LoadProfileConfig;
  performanceSubMode?: PerformanceSubMode;
  stressConfig?: StressTestConfig;
  network: PerformanceNetworkOptions;
  dataFileMeta?: PerformanceDataFileMeta;
  dataRows?: Array<Record<string, string>>;
  thresholds?: PerformanceThresholdConfig;
  initialVariables: Record<string, string>;
  initialCollectionVariables?: Record<string, string>;
  oauth2ScopeKey?: string;
  oauth2Tokens?: Record<string, StoredOAuth2Token>;
  onOAuth2TokenRefreshed?: (token: StoredOAuth2Token) => void;
  adapter?: PlatformAdapter;
  onUpdate: (report: PerformanceRunReport) => void;
  onFinish: (report: PerformanceRunReport) => void;
}

export async function startPerformanceTest(params: StartPerformanceRunParams): Promise<{
  started: boolean;
  runId?: string;
  error?: string;
}> {
  if (getActivePerformanceRun()) {
    return {
      started: false,
      error: 'Another performance test is already running. Stop it before starting a new run.',
    };
  }
  if (getActiveFunctionalRunState()) {
    return {
      started: false,
      error: 'A functional collection run is currently in progress. Stop it before starting a performance test.',
    };
  }
  if (getActiveChainedRunState()) {
    return {
      started: false,
      error: 'A chained run is currently in progress. Stop it before starting a performance test.',
    };
  }

  const adapter = params.adapter || getDefaultPlatformAdapter() || undefined;
  const platformId = adapter?.platformId || 'web';
  const limits = getPlatformPerformanceLimits(platformId);

  const selectedItems = params.items.filter((it) => it.selected);
  const setupSet = new Set(params.setupItemIds);
  const setupItems =
    params.executionMode === 'pre_run_setup'
      ? resolveOrderedSetupItems(params.items, params.setupItemIds)
      : [];
  const loopItems =
    params.executionMode === 'pre_run_setup'
      ? selectedItems.filter((it) => !setupSet.has(it.id))
      : selectedItems;

  if (params.executionMode === 'pre_run_setup' && setupItems.length === 0) {
    return {
      started: false,
      error: 'Select at least one Pre-run Setup request (e.g. token endpoint) or switch to Sequential mode.',
    };
  }
  if (loopItems.length === 0) {
    return {
      started: false,
      error: 'Select at least one request to run in the load loop.',
    };
  }

  const clampedPeakVu = Math.max(1, Math.min(limits.maxVUs, Math.round(params.loadProfile.virtualUsers || 1)));
  const clampedBaseVu = Math.max(0, Math.min(clampedPeakVu - 1, Math.round(params.loadProfile.baseLoad || 0)));
  const effectiveProfile: LoadProfileConfig = {
    ...params.loadProfile,
    virtualUsers: clampedPeakVu,
    baseLoad: clampedBaseVu,
  };
  const effectiveDurationSec = getDurationSeconds(effectiveProfile);
  const effectiveNetwork: PerformanceNetworkOptions = {
    ...params.network,
    requestTimeoutMs: clampPerformanceTimeoutMs(params.network.requestTimeoutMs, effectiveDurationSec),
  };

  const preflightVars: Record<string, string> = {
    ...(params.initialCollectionVariables || {}),
    ...params.initialVariables,
  };

  // Pre-flight host permissions for browser extension
  if (adapter && platformId === 'extension') {
    const candidateItems = [...setupItems, ...loopItems];
    const requestedOrigins = new Set<string>();
    for (const item of candidateItems) {
      const resolvedUrl = interpolateVariables((item.request.url || '').trim(), preflightVars);
      const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//i.test(resolvedUrl)
        ? resolvedUrl
        : `https://${resolvedUrl}`;
      try {
        const origin = new URL(withScheme).origin;
        if (!requestedOrigins.has(origin)) {
          requestedOrigins.add(origin);
          const hasPerm = await adapter.hasHostPermission(withScheme);
          if (hasPerm === false) {
            const granted = await adapter.requestHostPermission(withScheme);
            if (!granted) {
              return {
                started: false,
                error: `Host permission denied for ${origin}. Grant access to run the performance test.`,
              };
            }
          }
        }
      } catch {
        // Ignore uninterpolated URLs here; runtime will report Invalid URL if malformed
      }
    }
  }

  const runId = makeRunId();
  const startedAt = Date.now();
  const abortController = new AbortController();
  const warnings: string[] = [];

  if (platformId === 'extension') {
    warnings.push(
      `Browser Extension mode is capped at ${limits.maxVUs} VUs (Chromium limits HTTP/1.1 to ${limits.http1ConnectionLimit || 6} concurrent sockets per host). Use AirREST Desktop for high concurrency.`
    );
  } else if (platformId === 'android') {
    warnings.push(`Android mode is capped at ${limits.maxVUs} VUs for device stability.`);
  } else if (platformId === 'ios') {
    warnings.push(`iOS mode is capped at ${limits.maxVUs} VUs for device stability.`);
  } else if (clampedPeakVu > limits.strongWarnThreshold) {
    warnings.push(
      `High load configured (${clampedPeakVu} VUs): higher virtual users consume significant CPU, memory, and OS sockets.`
    );
  } else if (clampedPeakVu > limits.warnThreshold) {
    warnings.push(
      `Moderate-to-high load (${clampedPeakVu} VUs): ensure your machine and target host allow sufficient open file descriptors.`
    );
  }

  const hasLoopScripts = loopItems.some(
    (it) => Boolean(it.request.preRequestScript?.trim() || it.request.postResponseScript?.trim())
  );
  const useInLoopScripts = params.runInLoopScripts && hasLoopScripts;
  const hasRsaOAuth1 = loopItems.some((it) => {
    if (it.request.auth?.type !== 'oauth1') return false;
    const rawMethod = interpolateVariables(
      String(it.request.auth.oauth1?.signatureMethod ?? 'HMAC-SHA1'),
      preflightVars
    )
      .trim()
      .toUpperCase();
    return rawMethod.startsWith('RSA-');
  });
  const hasNtlmAuth = loopItems.some((it) => it.request.auth?.type === 'ntlm');
  const canUseNativeFastPath = Boolean(adapter?.performanceRunner) && !useInLoopScripts && !hasRsaOAuth1 && !hasNtlmAuth;
  const engineMode: PerformanceEngineMode = canUseNativeFastPath
    ? 'rust_native'
    : platformId === 'desktop'
      ? 'hybrid_pool'
      : 'js_bounded';

  if (hasRsaOAuth1 && adapter?.performanceRunner) {
    warnings.push(
      'OAuth 1.0 RSA-SHA* signing is executed via the JS runner rather than Pure Rust fast-path.'
    );
  }
  if (hasNtlmAuth && adapter?.performanceRunner) {
    warnings.push(
      'NTLM authentication requires per-socket Type 1->2->3 handshakes and executes via the Desktop hybrid JS runner rather than Pure Rust fast-path.'
    );
  }

  if (useInLoopScripts && platformId === 'desktop') {
    warnings.push(
      'In-loop Pre-request / Post-response scripts are active: executing via Reusable JS Worker Pool (lower max throughput than Pure Rust fast-path).'
    );
  }

  const safeDataRows = params.dataRows && params.dataRows.length > 0 ? params.dataRows : undefined;
  const dataReadMode: PerformanceDataFileReadMode = params.dataFileMeta?.readMode || 'sequential';
  const sanitizedDataFileMeta =
    params.dataFileMeta && safeDataRows
      ? {
        filename: params.dataFileMeta.filename,
        format: params.dataFileMeta.format,
        fileBytes: params.dataFileMeta.fileBytes,
        rowCount: safeDataRows.length,
        columns: params.dataFileMeta.columns,
        readMode: dataReadMode,
      }
      : undefined;

  if (params.dataFileMeta && !safeDataRows) {
    warnings.push(
      `Data file "${params.dataFileMeta.filename}" rows were not found in session memory; running without iteration dataset.`
    );
  }

  const baseReport: PerformanceRunReport = {
    id: runId,
    tabId: params.tabId,
    title: params.title,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    startedAt,
    finishedAt: startedAt,
    durationMs: 0,
    status: 'running',
    engineMode,
    platformId,
    executionMode: params.executionMode,
    setupResults: [],
    configSnapshot: {
      loadProfile: effectiveProfile,
      ...(params.performanceSubMode ? { performanceSubMode: params.performanceSubMode } : {}),
      ...(params.stressConfig ? { stressConfig: params.stressConfig } : {}),
      network: effectiveNetwork,
      requestCount: loopItems.length,
      setupRequestCount: setupItems.length,
      runInLoopScripts: useInLoopScripts,
      dataFile: sanitizedDataFileMeta,
      thresholds: params.thresholds,
      setupRefresh: params.executionMode === 'pre_run_setup' ? params.setupRefresh : undefined,
    },
    summary: {
      totalRequests: 0,
      errorCount: 0,
      warningCount: 0,
      errorRatePct: 0,
      requestsPerSec: 0,
      avgMs: 0,
      minMs: 0,
      maxMs: 0,
      p90Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      bytesReceived: 0,
    },
    timeSeries: [],
    endpoints: loopItems.map((it) => ({
      requestId: it.id,
      name: it.name,
      method: it.request.method,
      path: it.path,
      totalRequests: 0,
      errorCount: 0,
      warningCount: 0,
      errorRatePct: 0,
      requestsPerSec: 0,
      avgMs: 0,
      minMs: 0,
      maxMs: 0,
      p90Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      bytesReceived: 0,
    })),
    errorGroups: [],
    errorSamples: [],
    warnings,
  };

  let stoppedByUser = false;
  let activeNativeRunId: string | null = null;
  let refreshTimer: ReturnType<typeof setInterval> | null = null;

  const abortExecution = async (fromUserStop: boolean) => {
    if (fromUserStop) stoppedByUser = true;
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
    abortController.abort();
    if (activeNativeRunId && adapter?.performanceRunner) {
      try {
        await adapter.performanceRunner.stopRun(activeNativeRunId);
      } catch {
        // ignore native stop race
      }
    }
  };

  setActivePerformanceRunController({
    runId,
    tabId: params.tabId,
    stop: async () => {
      await abortExecution(true);
    },
  });

  const clearRunIfCurrent = () => {
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
    if (getActivePerformanceRun()?.runId === runId) {
      setActivePerformanceRunController(null);
    }
  };

  params.onUpdate({ ...baseReport });

  // Execute asynchronously so startPerformanceTest returns immediately with started: true
  void (async () => {
    try {
      let runEnvVars = { ...params.initialVariables };
      let runColVars = { ...(params.initialCollectionVariables || {}) };
      let runVariables = { ...runColVars, ...runEnvVars };
      let setupResults: PerformanceSetupStepResult[] = [];

      if (params.executionMode === 'pre_run_setup' && setupItems.length > 0) {
        const setupOutcome = await executePreRunSetup(setupItems, runEnvVars, {
          signal: abortController.signal,
          adapter,
          scriptExecutor: adapter?.perfScriptExecutor || adapter?.scriptExecutor,
          network: effectiveNetwork,
          collectionVariables: runColVars,
        });
        setupResults = setupOutcome.setupResults;
        baseReport.setupResults = setupResults;

        if (!setupOutcome.success) {
          const finishedAt = Date.now();
          const failedReport: PerformanceRunReport = {
            ...baseReport,
            status: stoppedByUser ? 'stopped' : 'failed',
            finishedAt,
            durationMs: Math.max(0, finishedAt - startedAt),
            failureReason: setupOutcome.error || 'Pre-run setup failed.',
          };
          clearRunIfCurrent();
          params.onFinish(failedReport);
          return;
        }
        runEnvVars = setupOutcome.environmentVariables ?? setupOutcome.variables;
        runColVars = setupOutcome.collectionVariables ?? runColVars;
        runVariables = setupOutcome.variables;
      }

      if (abortController.signal.aborted) {
        const finishedAt = Date.now();
        const stoppedReport: PerformanceRunReport = {
          ...baseReport,
          status: 'stopped',
          finishedAt,
          durationMs: Math.max(0, finishedAt - startedAt),
        };
        clearRunIfCurrent();
        params.onFinish(stoppedReport);
        return;
      }

      const sharedBaseVarsRef = {
        current: { ...runVariables },
        env: { ...runEnvVars },
        collectionVariables: { ...runColVars },
        version: 0,
      };
      const autoStopTracker = createAutoStopTracker(params.thresholds);
      const stressAutoStopTracker =
        params.performanceSubMode === 'stress' ? createStressAutoStopTracker(params.stressConfig) : null;
      let autoAbortMeta: { ruleId: string; reason: string } | undefined;
      let unauthorizedSeen = 0;
      let isRefreshingSetup = false;
      let last401RefreshAttemptAt = 0;
      const refreshStats: PerformanceSetupRefreshStats = {
        attempts: 0,
        successes: 0,
        failures: 0,
      };

      const canRefreshSetup =
        params.executionMode === 'pre_run_setup' &&
        setupItems.length > 0 &&
        Boolean(params.setupRefresh?.enabled || params.setupRefresh?.refreshOn401);
      const refreshCooldownMs = Math.max(15, params.setupRefresh?.cooldownSec ?? 15) * 1000;

      const MAX_CONSECUTIVE_REFRESH_FAILURES = 3;
      let consecutiveRefreshFailures = 0;
      let refreshDisabledByFailures = false;

      const triggerSetupRefresh = async (trigger: 'interval' | 'http_401') => {
        if (
          !canRefreshSetup ||
          refreshDisabledByFailures ||
          isRefreshingSetup ||
          abortController.signal.aborted ||
          autoAbortMeta
        ) {
          return;
        }
        const now = Date.now();
        if (trigger === 'http_401' && now - last401RefreshAttemptAt < refreshCooldownMs) return;
        isRefreshingSetup = true;
        if (trigger === 'http_401') {
          last401RefreshAttemptAt = now;
        }
        refreshStats.attempts += 1;

        try {
          const outcome = await executePreRunSetup(setupItems, { ...sharedBaseVarsRef.env }, {
            signal: abortController.signal,
            adapter,
            scriptExecutor: adapter?.perfScriptExecutor || adapter?.scriptExecutor,
            network: effectiveNetwork,
            collectionVariables: { ...sharedBaseVarsRef.collectionVariables },
          });
          if (outcome.success) {
            consecutiveRefreshFailures = 0;
            last401RefreshAttemptAt = Date.now();
            runVariables = outcome.variables;
            sharedBaseVarsRef.current = { ...outcome.variables };
            sharedBaseVarsRef.env = { ...(outcome.environmentVariables ?? outcome.variables) };
            sharedBaseVarsRef.collectionVariables = { ...(outcome.collectionVariables ?? sharedBaseVarsRef.collectionVariables) };
            sharedBaseVarsRef.version += 1;
            refreshStats.successes += 1;
            refreshStats.lastRefreshedAt = Date.now();
            refreshStats.lastError = undefined;
            if (canUseNativeFastPath && activeNativeRunId && adapter?.performanceRunner?.updateVariables) {
              await adapter.performanceRunner.updateVariables(activeNativeRunId, outcome.variables).catch(() => { });
            }
          } else {
            consecutiveRefreshFailures += 1;
            refreshStats.failures += 1;
            refreshStats.lastError = outcome.error || 'Setup refresh failed.';
            const warnMsg = `Token refresh (${trigger === 'http_401' ? '401 recovery' : 'periodic'}) failed: ${refreshStats.lastError}. Keeping previous variables.`;
            if (!warnings.includes(warnMsg)) warnings.push(warnMsg);
            if (consecutiveRefreshFailures >= MAX_CONSECUTIVE_REFRESH_FAILURES) {
              refreshDisabledByFailures = true;
              if (refreshTimer) {
                clearInterval(refreshTimer);
                refreshTimer = null;
              }
              const pauseMsg = `Token refresh paused after ${MAX_CONSECUTIVE_REFRESH_FAILURES} consecutive failures. Keeping last valid variables.`;
              if (!warnings.includes(pauseMsg)) warnings.push(pauseMsg);
            }
          }
        } catch (err) {
          consecutiveRefreshFailures += 1;
          refreshStats.failures += 1;
          refreshStats.lastError = err instanceof Error ? err.message : String(err);
          const warnMsg = `Token refresh failed: ${refreshStats.lastError}. Keeping previous variables.`;
          if (!warnings.includes(warnMsg)) warnings.push(warnMsg);
          if (consecutiveRefreshFailures >= MAX_CONSECUTIVE_REFRESH_FAILURES) {
            refreshDisabledByFailures = true;
            if (refreshTimer) {
              clearInterval(refreshTimer);
              refreshTimer = null;
            }
            const pauseMsg = `Token refresh paused after ${MAX_CONSECUTIVE_REFRESH_FAILURES} consecutive failures. Keeping last valid variables.`;
            if (!warnings.includes(pauseMsg)) warnings.push(pauseMsg);
          }
        } finally {
          isRefreshingSetup = false;
        }
      };

      if (canRefreshSetup && params.setupRefresh?.enabled) {
        const rawIntervalSec =
          params.setupRefresh.intervalUnit === 'minutes'
            ? (params.setupRefresh.intervalValue || 1) * 60
            : params.setupRefresh.intervalValue || 60;
        const clampedIntervalMs = Math.max(10, Math.round(rawIntervalSec)) * 1000;
        refreshTimer = setInterval(() => {
          void triggerSetupRefresh('interval');
        }, clampedIntervalMs);
      }

      const processLiveTick = (liveReport: PerformanceRunReport, elapsedMs: number, current401Count: number) => {
        if (!autoAbortMeta && !stoppedByUser) {
          const decision = autoStopTracker.evaluateTick(liveReport, elapsedMs / 1000);
          if (decision.shouldAbort && decision.ruleId && decision.reason) {
            autoAbortMeta = { ruleId: decision.ruleId, reason: decision.reason };
            if (!warnings.includes(decision.reason)) warnings.push(decision.reason);
            void abortExecution(false);
          } else if (stressAutoStopTracker) {
            const stressDecision = stressAutoStopTracker.evaluateTick(liveReport, elapsedMs / 1000);
            if (stressDecision.shouldAbort && stressDecision.ruleId && stressDecision.reason) {
              autoAbortMeta = { ruleId: stressDecision.ruleId, reason: stressDecision.reason };
              if (!warnings.includes(stressDecision.reason)) warnings.push(stressDecision.reason);
              void abortExecution(false);
            }
          }
        }

        if (canRefreshSetup && params.setupRefresh?.refreshOn401 && current401Count > unauthorizedSeen) {
          unauthorizedSeen = current401Count;
          void triggerSetupRefresh('http_401');
        } else {
          unauthorizedSeen = Math.max(unauthorizedSeen, current401Count);
        }

        params.onUpdate({
          ...liveReport,
          autoAborted: Boolean(autoAbortMeta),
          setupRefreshStats: refreshStats.attempts > 0 ? { ...refreshStats } : undefined,
          warnings: Array.from(new Set(warnings)),
        });
      };

      const finalizeReportWithSla = (rawReport: PerformanceRunReport): PerformanceRunReport => {
        if (refreshTimer) {
          clearInterval(refreshTimer);
          refreshTimer = null;
        }
        const slaResult = evaluatePerformanceThresholds(rawReport, params.thresholds, autoAbortMeta);
        return {
          ...rawReport,
          status: stoppedByUser || autoAbortMeta ? 'stopped' : rawReport.status,
          autoAborted: Boolean(autoAbortMeta),
          slaResult,
          setupRefreshStats: refreshStats.attempts > 0 ? { ...refreshStats } : undefined,
          warnings: Array.from(new Set([...(rawReport.warnings || []), ...warnings])),
        };
      };

      // Materialize OAuth 2.0 (and asymmetric JWTs when targeting Native Rust fast path)
      // into concrete headers/query params before loop execution
      const workingOAuth2Tokens: Record<string, StoredOAuth2Token> = { ...(params.oauth2Tokens || {}) };
      const handleOAuth2TokenRefreshed = (tok: StoredOAuth2Token) => {
        workingOAuth2Tokens[tok.id] = tok;
        params.onOAuth2TokenRefreshed?.(tok);
      };
      let warnedAsymmetricNativeJwt = false;
      let warnedNativeOAuth2WithSetupRefresh = false;
      const materializeDescriptorOAuth2 = async (
        itemsList: PerformanceRequestDescriptor[],
        varsMap: Record<string, string>
      ): Promise<PerformanceRequestDescriptor[]> => {
        const out: PerformanceRequestDescriptor[] = [];
        for (const item of itemsList) {
          const interpolateFn = (tmpl: string) => interpolateVariables(tmpl, varsMap);
          if (item.request.auth?.type === 'jwt' && canUseNativeFastPath && adapter?.performanceRunner) {
            const resolvedAlg = normalizeJwtAlgorithm(
              interpolateFn(String(item.request.auth.jwt?.algorithm ?? 'HS256'))
            );
            if (!isHmacJwtAlgorithm(resolvedAlg)) {
              const { token, settings } = await signJwtToken({
                config: item.request.auth.jwt,
                resolveVariable: interpolateFn,
              });
              if (!warnedAsymmetricNativeJwt) {
                warnedAsymmetricNativeJwt = true;
                warnings.push(
                  `Asymmetric JWT (${resolvedAlg}) is pre-signed once at run start in Native High-Concurrency mode.`
                );
              }
              const concrete: import('../types/api').AuthConfig =
                settings.addTokenTo === 'query'
                  ? {
                      type: 'apikey',
                      apiKeyKey: settings.queryParamKey,
                      apiKeyValue: token,
                      apiKeyIn: 'query',
                    }
                  : settings.headerName.toLowerCase() === 'authorization' && settings.headerPrefix === 'Bearer'
                    ? {
                        type: 'bearer',
                        bearerToken: token,
                      }
                    : {
                        type: 'apikey',
                        apiKeyKey: settings.headerName,
                        apiKeyValue: settings.headerPrefix ? `${settings.headerPrefix} ${token}` : token,
                        apiKeyIn: 'header',
                      };
              out.push({
                ...item,
                request: withEffectiveAuth(item.request, concrete),
              });
              continue;
            }
          }
          if (item.request.auth?.type === 'asap' && canUseNativeFastPath && adapter?.performanceRunner) {
            const signedAsap = await signAsapRequest({
              url: interpolateFn(item.request.url || 'https://example.com'),
              headers: {},
              config: item.request.auth.asap,
              resolveVariable: interpolateFn,
            });
            if (!warnedAsymmetricNativeJwt) {
              warnedAsymmetricNativeJwt = true;
              warnings.push(
                'Atlassian ASAP assertions are pre-signed once at run start in Native High-Concurrency mode.'
              );
            }
            out.push({
              ...item,
              request: withEffectiveAuth(item.request, {
                type: 'bearer',
                bearerToken: signedAsap.token,
              }),
            });
            continue;
          }
          if (item.request.auth?.type !== 'oauth2') {
            out.push(item);
            continue;
          }
          const fresh = await ensureFreshOAuth2Auth({
            auth: item.request.auth,
            scopeKey: params.oauth2ScopeKey || '',
            interpolate: interpolateFn,
            localTokensById: workingOAuth2Tokens,
            adapter,
            signal: abortController.signal,
            onTokenRefreshed: handleOAuth2TokenRefreshed,
          });
          if (abortController.signal.aborted) break;
          if (fresh.refreshError) {
            throw new Error(`OAuth 2.0 token refresh failed for "${item.name}": ${fresh.refreshError}`);
          }
          if (!canUseNativeFastPath) {
            // Keep OAuth 2.0 auth intact in JS/Hybrid engine so mid-run expiry & 401 retry can refresh dynamically.
            out.push({
              ...item,
              request: withEffectiveAuth(item.request, fresh.auth),
            });
            continue;
          }
          if (canRefreshSetup && !warnedNativeOAuth2WithSetupRefresh) {
            warnedNativeOAuth2WithSetupRefresh = true;
            warnings.push(
              'Endpoints using OAuth 2.0 auth directly are materialized once at run start in Native Rust mode; use {{variable}} auth headers if relying on Pre-run Setup Token Refresh.'
            );
          }
          const concrete = materializeAuthForTransport(fresh.auth, workingOAuth2Tokens, interpolateFn);
          out.push({
            ...item,
            request: withEffectiveAuth(item.request, concrete),
          });
        }
        return out;
      };

      const materializedLoopItems = await materializeDescriptorOAuth2(loopItems, runVariables);
      if (abortController.signal.aborted) {
        const finishedAt = Date.now();
        clearRunIfCurrent();
        params.onFinish({
          ...baseReport,
          status: 'stopped',
          finishedAt,
          durationMs: Math.max(0, finishedAt - startedAt),
        });
        return;
      }

      // Path A: Native Rust High-Concurrency Engine
      if (canUseNativeFastPath && adapter?.performanceRunner) {
        const serializedItems = await serializeNativeRequests(materializedLoopItems);
        const liveBuckets: PerformanceTimeBucket[] = [];
        const runtimeNet = typeof getRuntimeNetworkSettings === 'function' ? getRuntimeNetworkSettings() : undefined;
        const resolvedPerfProxy =
          runtimeNet && typeof buildResolvedProxyConfig === 'function'
            ? buildResolvedProxyConfig(runtimeNet.proxy, runtimeNet.proxyPassword)
            : undefined;
        const resolvedPerfCerts =
          runtimeNet?.clientCertificates?.filter((c) => c.enabled) || undefined;

        await new Promise<void>((resolve, reject) => {
          let settled = false;
          adapter.performanceRunner!
            .startRun(
              {
                runId,
                items: serializedItems,
                initialVariables: runVariables,
                loadProfile: effectiveProfile,
                network: effectiveNetwork,
                dataFile: safeDataRows
                  ? { readMode: dataReadMode, rows: safeDataRows }
                  : undefined,
                ...(resolvedPerfProxy ? { proxy: resolvedPerfProxy } : {}),
                ...(resolvedPerfCerts && resolvedPerfCerts.length > 0 ? { clientCertificates: resolvedPerfCerts } : {}),
              },
              {
                onTick: (tick) => {
                  if (tick.bucket) {
                    const idx = liveBuckets.findIndex((b) => b.second === tick.bucket!.second);
                    if (idx >= 0) liveBuckets[idx] = tick.bucket;
                    else liveBuckets.push(tick.bucket);
                  }
                  const liveReport: PerformanceRunReport = {
                    ...baseReport,
                    durationMs: tick.elapsedMs,
                    summary: tick.summary,
                    timeSeries: [...liveBuckets],
                    endpoints: tick.endpoints,
                    errorGroups: tick.errorGroups,
                    errorSamples: tick.errorSamples,
                  };
                  processLiveTick(liveReport, tick.elapsedMs, tick.unauthorizedCount ?? 0);
                },
                onComplete: (result) => {
                  if (settled) return;
                  settled = true;
                  const finishedAt = Date.now();
                  const finalReport = finalizeReportWithSla({
                    ...baseReport,
                    status: result.status,
                    finishedAt,
                    durationMs: result.durationMs,
                    failureReason: result.failureReason,
                    summary: result.summary,
                    timeSeries: result.timeSeries.length > 0 ? result.timeSeries : [...liveBuckets],
                    endpoints: result.endpoints,
                    errorGroups: result.errorGroups,
                    errorSamples: result.errorSamples,
                    warnings: result.warnings || [],
                  });
                  clearRunIfCurrent();
                  params.onFinish(finalReport);
                  resolve();
                },
              }
            )
            .then((handle) => {
              activeNativeRunId = handle.runId;
              if (handle.warnings?.length) {
                for (const w of handle.warnings) {
                  if (!warnings.includes(w)) warnings.push(w);
                }
              }
              if (sharedBaseVarsRef.version > 0 && adapter.performanceRunner?.updateVariables) {
                void adapter.performanceRunner.updateVariables(handle.runId, sharedBaseVarsRef.current).catch(() => { });
              }
              if (abortController.signal.aborted) {
                void adapter.performanceRunner?.stopRun(handle.runId);
              }
            })
            .catch((err) => {
              if (settled) return;
              settled = true;
              reject(err);
            });
        });
        return;
      }

      // Path B: Bounded JS / Hybrid VU Scheduler
      const rawFinalReport = await runJsPerformanceEngine({
        baseReport,
        loopItems: materializedLoopItems,
        sharedBaseVarsRef,
        loadProfile: effectiveProfile,
        network: effectiveNetwork,
        dataReadMode,
        dataRows: safeDataRows,
        useInLoopScripts,
        oauth2Context: {
          scopeKey: params.oauth2ScopeKey,
          localTokensById: workingOAuth2Tokens,
          onTokenRefreshed: handleOAuth2TokenRefreshed,
        },
        adapter,
        signal: abortController.signal,
        stoppedByUser: () => stoppedByUser || Boolean(autoAbortMeta),
        onTick: (report, elapsedMs, unauthCount) => processLiveTick(report, elapsedMs, unauthCount),
      });

      const finalReport = finalizeReportWithSla(rawFinalReport);
      clearRunIfCurrent();
      params.onFinish(finalReport);
    } catch (err: unknown) {
      const finishedAt = Date.now();
      const failedReport: PerformanceRunReport = {
        ...baseReport,
        status: stoppedByUser ? 'stopped' : 'failed',
        finishedAt,
        durationMs: Math.max(0, finishedAt - startedAt),
        failureReason: err instanceof Error ? err.message : String(err),
      };
      clearRunIfCurrent();
      params.onFinish(failedReport);
    }
  })();

  return { started: true, runId };
}

