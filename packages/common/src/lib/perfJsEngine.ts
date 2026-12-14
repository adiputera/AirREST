import type {
  HttpMethod,
  LoadProfileConfig,
  PerformanceDataFileReadMode,
  PerformanceEndpointBreakdown,
  PerformanceErrorSample,
  PerformanceNetworkOptions,
  PerformanceRequestBucketMetrics,
  PerformanceRequestDescriptor,
  PerformanceRunReport,
  PerformanceSubMode,
  PerformanceTimeBucket,
  StoredOAuth2Token,
  StressTestConfig,
} from '../types/api';
import type { PlatformAdapter } from '../types/platform';
import { getDurationSeconds, getTargetVusAtTime } from './loadProfileMath';
import { selectDataRowIndex } from './perfDataFile';
import { PerfHistogram } from './perfHistogram';
import { executePostResponseScript, executePreRequestScript } from './scriptRunner';
import { sanitizeUrlSecrets } from './reportShare';
import {
  applyScriptMutatedRequest,
  executePerfHttpStepWithOAuth2Retry,
  toScriptRequest,
} from './perfHttpStep';

const MAX_ERROR_SAMPLES = 50;

export class EndpointAccumulator {
  readonly requestId: string;
  readonly name: string;
  readonly method: HttpMethod;
  readonly path: string;
  readonly hist = new PerfHistogram();
  totalRequests = 0;
  errorCount = 0;
  warningCount = 0;
  bytesReceived = 0;

  constructor(item: PerformanceRequestDescriptor) {
    this.requestId = item.id;
    this.name = item.name;
    this.method = item.request.method;
    this.path = item.path;
  }

  record(timeMs: number, bytes: number, isError: boolean, isWarning = false): void {
    this.totalRequests += 1;
    if (isError) this.errorCount += 1;
    if (isWarning) this.warningCount += 1;
    this.bytesReceived += bytes;
    this.hist.record(timeMs);
  }

  toBreakdown(elapsedSec: number): PerformanceEndpointBreakdown {
    const h = this.hist.getSummary();
    const safeSec = Math.max(0.001, elapsedSec);
    return {
      requestId: this.requestId,
      name: this.name,
      method: this.method,
      path: this.path,
      totalRequests: this.totalRequests,
      errorCount: this.errorCount,
      warningCount: this.warningCount,
      errorRatePct: this.totalRequests > 0 ? Number(((this.errorCount / this.totalRequests) * 100).toFixed(2)) : 0,
      requestsPerSec: Number((this.totalRequests / safeSec).toFixed(2)),
      avgMs: h.avgMs,
      minMs: h.minMs,
      maxMs: h.maxMs,
      p90Ms: h.p90Ms,
      p95Ms: h.p95Ms,
      p99Ms: h.p99Ms,
      bytesReceived: this.bytesReceived,
    };
  }
}

export class SecondBucketAccumulator {
  readonly second: number;
  readonly timestampMs: number;
  virtualUsers = 0;
  readonly hist = new PerfHistogram();
  totalRequests = 0;
  errorCount = 0;
  readonly byRequest = new Map<
    string,
    { hist: PerfHistogram; totalRequests: number; errorCount: number }
  >();

  constructor(second: number, timestampMs: number) {
    this.second = second;
    this.timestampMs = timestampMs;
  }

  record(requestId: string, timeMs: number, isError: boolean): void {
    this.totalRequests += 1;
    if (isError) this.errorCount += 1;
    this.hist.record(timeMs);

    let reqAcc = this.byRequest.get(requestId);
    if (!reqAcc) {
      reqAcc = { hist: new PerfHistogram(), totalRequests: 0, errorCount: 0 };
      this.byRequest.set(requestId, reqAcc);
    }
    reqAcc.totalRequests += 1;
    if (isError) reqAcc.errorCount += 1;
    reqAcc.hist.record(timeMs);
  }

  toBucket(): PerformanceTimeBucket {
    const h = this.hist.getSummary();
    const byReqOut: Record<string, PerformanceRequestBucketMetrics> = {};
    for (const [reqId, acc] of this.byRequest.entries()) {
      const rh = acc.hist.getSummary();
      byReqOut[reqId] = {
        totalRequests: acc.totalRequests,
        errorCount: acc.errorCount,
        errorRatePct: acc.totalRequests > 0 ? Number(((acc.errorCount / acc.totalRequests) * 100).toFixed(2)) : 0,
        requestsPerSec: acc.totalRequests,
        avgMs: rh.avgMs,
        minMs: rh.minMs,
        maxMs: rh.maxMs,
        p90Ms: rh.p90Ms,
        p95Ms: rh.p95Ms,
        p99Ms: rh.p99Ms,
      };
    }

    return {
      second: this.second,
      timestampMs: this.timestampMs,
      virtualUsers: this.virtualUsers,
      totalRequests: this.totalRequests,
      errorCount: this.errorCount,
      errorRatePct: this.totalRequests > 0 ? Number(((this.errorCount / this.totalRequests) * 100).toFixed(2)) : 0,
      requestsPerSec: this.totalRequests,
      avgMs: h.avgMs,
      minMs: h.minMs,
      maxMs: h.maxMs,
      p90Ms: h.p90Ms,
      p95Ms: h.p95Ms,
      p99Ms: h.p99Ms,
      byRequest: byReqOut,
    };
  }
}

export async function runJsPerformanceEngine(params: {
  baseReport: PerformanceRunReport;
  loopItems: PerformanceRequestDescriptor[];
  sharedBaseVarsRef: {
    current: Record<string, string>;
    env?: Record<string, string>;
    collectionVariables?: Record<string, string>;
    version: number;
  };
  loadProfile: LoadProfileConfig;
  performanceSubMode?: PerformanceSubMode;
  stressConfig?: StressTestConfig;
  network: PerformanceNetworkOptions;
  dataReadMode: PerformanceDataFileReadMode;
  dataRows?: Array<Record<string, string>>;
  useInLoopScripts: boolean;
  oauth2Context?: {
    scopeKey?: string;
    localTokensById: Record<string, StoredOAuth2Token>;
    onTokenRefreshed?: (token: StoredOAuth2Token) => void;
  };
  adapter?: PlatformAdapter;
  signal: AbortSignal;
  stoppedByUser: () => boolean;
  onTick: (report: PerformanceRunReport, elapsedMs: number, unauthorizedCount: number) => void;
}): Promise<PerformanceRunReport> {
  const {
    baseReport,
    loopItems,
    sharedBaseVarsRef,
    loadProfile,
    network,
    dataReadMode,
    dataRows,
    useInLoopScripts,
    oauth2Context,
    adapter,
    signal,
  } = params;
  const durationSec = getDurationSeconds(loadProfile);
  const peakVus = Math.max(1, loadProfile.virtualUsers || 1);
  const runStartPerf = performance.now();
  const runStartWall = Date.now();

  const totalHist = new PerfHistogram();
  const endpointMap = new Map<string, EndpointAccumulator>();
  for (const item of loopItems) {
    endpointMap.set(item.id, new EndpointAccumulator(item));
  }

  let totalRequests = 0;
  let errorCount = 0;
  let warningCount = 0;
  let unauthorizedCount = 0;
  let totalBytes = 0;
  let seqRowCounter = 0;
  let nextVuIndex = 0;
  const errorGroupMap = new Map<string, { status: number; category: string; label: string; count: number; requestIds: Set<string> }>();
  const errorSamples: PerformanceErrorSample[] = [];
  const secondBuckets = new Map<number, SecondBucketAccumulator>();

  const getBucket = (secIndex: number): SecondBucketAccumulator => {
    let b = secondBuckets.get(secIndex);
    if (!b) {
      b = new SecondBucketAccumulator(secIndex, runStartWall + secIndex * 1000);
      secondBuckets.set(secIndex, b);
    }
    return b;
  };

  const recordOutcome = (
    item: PerformanceRequestDescriptor,
    timeMs: number,
    bytes: number,
    isError: boolean,
    errInfo?: { status: number; statusText: string; category: string; message: string; snippet?: string; url: string },
    isWarning = false
  ) => {
    const elapsedSec = Math.min(durationSec - 1, Math.max(0, Math.floor((performance.now() - runStartPerf) / 1000)));
    totalRequests += 1;
    if (isError) errorCount += 1;
    if (isWarning) warningCount += 1;
    if (errInfo?.status === 401) unauthorizedCount += 1;
    totalBytes += bytes;
    totalHist.record(timeMs);
    endpointMap.get(item.id)?.record(timeMs, bytes, isError, isWarning);
    getBucket(elapsedSec).record(item.id, timeMs, isError);

    if (isError && errInfo) {
      const groupKey = `${errInfo.status}:${errInfo.category}`;
      let grp = errorGroupMap.get(groupKey);
      if (!grp) {
        const label = errInfo.status > 0 ? `HTTP ${errInfo.status} ${errInfo.statusText}`.trim() : errInfo.statusText || errInfo.category;
        grp = { status: errInfo.status, category: errInfo.category, label, count: 0, requestIds: new Set() };
        errorGroupMap.set(groupKey, grp);
      }
      grp.count += 1;
      grp.requestIds.add(item.id);

      if (errorSamples.length < MAX_ERROR_SAMPLES) {
        errorSamples.push({
          id: `err_${errorSamples.length + 1}_${Date.now()}`,
          timestampMs: Date.now(),
          requestId: item.id,
          requestName: item.name,
          method: item.request.method,
          url: errInfo.url,
          status: errInfo.status,
          statusText: errInfo.statusText,
          category: errInfo.category,
          message: errInfo.message,
          responseSnippet: errInfo.snippet,
          timeMs,
        });
      }
    }
  };

  const buildSnapshot = (elapsedMs: number): Pick<
    PerformanceRunReport,
    'durationMs' | 'summary' | 'timeSeries' | 'endpoints' | 'errorGroups' | 'errorSamples'
  > => {
    const elapsedSec = Math.max(0.001, elapsedMs / 1000);
    const h = totalHist.getSummary();
    const sortedBuckets = Array.from(secondBuckets.values())
      .sort((a, b) => a.second - b.second)
      .map((b) => b.toBucket());
    const maxRequestsPerSec = sortedBuckets.reduce((max, b) => Math.max(max, b.requestsPerSec), 0);

    return {
      durationMs: Math.round(elapsedMs),
      summary: {
        totalRequests,
        errorCount,
        warningCount,
        errorRatePct: totalRequests > 0 ? Number(((errorCount / totalRequests) * 100).toFixed(2)) : 0,
        requestsPerSec: Number((totalRequests / elapsedSec).toFixed(2)),
        maxRequestsPerSec,
        avgMs: h.avgMs,
        minMs: h.minMs,
        maxMs: h.maxMs,
        p90Ms: h.p90Ms,
        p95Ms: h.p95Ms,
        p99Ms: h.p99Ms,
        bytesReceived: totalBytes,
      },
      timeSeries: sortedBuckets,
      endpoints: loopItems.map((it) => {
        const ep = endpointMap.get(it.id)!.toBreakdown(elapsedSec);
        const epMaxRps = sortedBuckets.reduce(
          (max, b) => Math.max(max, b.byRequest?.[it.id]?.requestsPerSec ?? 0),
          0
        );
        return {
          ...ep,
          maxRequestsPerSec: epMaxRps,
        };
      }),
      errorGroups: Array.from(errorGroupMap.entries())
        .map(([key, g]) => ({
          key,
          status: g.status,
          category: g.category,
          label: g.label,
          count: g.count,
          requestIds: Array.from(g.requestIds),
        }))
        .sort((a, b) => b.count - a.count),
      errorSamples: [...errorSamples],
    };
  };

  // Manage active VU loops dynamically via per-VU AbortController
  const activeVus: AbortController[] = [];
  const vuPromises: Promise<void>[] = [];
  const runDeadlinePerf = runStartPerf + durationSec * 1000;

  const spawnVu = () => {
    const vuCtrl = new AbortController();
    activeVus.push(vuCtrl);

    const vuIndex = nextVuIndex++;
    const promise = (async () => {
      // Isolated per-VU variable state cloned from run snapshot
      let vuEnv: Record<string, string> = { ...(sharedBaseVarsRef.env ?? sharedBaseVarsRef.current) };
      let vuColVars: Record<string, string> = { ...(sharedBaseVarsRef.collectionVariables ?? {}) };
      let vuVars: Record<string, string> = {};
      let seenBaseVersion = sharedBaseVarsRef.version;
      let vuIteration = 0;

      while (!vuCtrl.signal.aborted && !signal.aborted && performance.now() < runDeadlinePerf) {
        if (sharedBaseVarsRef.version !== seenBaseVersion) {
          vuEnv = { ...(sharedBaseVarsRef.env ?? sharedBaseVarsRef.current) };
          vuColVars = { ...(sharedBaseVarsRef.collectionVariables ?? {}) };
          seenBaseVersion = sharedBaseVarsRef.version;
        }

        let iterationRow: Record<string, string> | undefined;
        if (dataRows && dataRows.length > 0) {
          const rowIdx = selectDataRowIndex(
            dataReadMode,
            dataRows.length,
            vuIndex,
            peakVus,
            vuIteration,
            seqRowCounter++
          );
          iterationRow = dataRows[rowIdx];
        }
        vuIteration += 1;

        for (const item of loopItems) {
          if (vuCtrl.signal.aborted || signal.aborted || performance.now() >= runDeadlinePerf) break;

          let reqToRun = item.request;
          const hasPre = useInLoopScripts && Boolean(reqToRun.preRequestScript?.trim());
          const hasPost = useInLoopScripts && Boolean(reqToRun.postResponseScript?.trim());

          if (hasPre) {
            const preRes = await executePreRequestScript(reqToRun.preRequestScript!, vuEnv, vuVars, {
              signal: vuCtrl.signal,
              scriptExecutor: adapter?.perfScriptExecutor || adapter?.scriptExecutor,
              request: toScriptRequest(reqToRun),
              iterationData: iterationRow,
              info: {
                eventName: 'prerequest',
                requestName: item.name,
                requestId: item.itemId,
                iteration: Math.max(0, vuIteration - 1),
                iterationCount: 1,
              },
              collectionVariables: vuColVars,
            });
            vuEnv = { ...preRes.environment };
            vuColVars = { ...(preRes.collectionVariables ?? vuColVars) };
            vuVars = { ...preRes.variables };
            if (!preRes.success) {
              recordOutcome(item, 0, 0, true, {
                status: 0,
                statusText: 'Script Error',
                category: 'script_error',
                message: preRes.error || 'Pre-request script error',
                url: sanitizeUrlSecrets(reqToRun.url),
              });
              continue;
            }
            if (preRes.skipRequest) {
              continue;
            }
            reqToRun = applyScriptMutatedRequest(reqToRun, preRes.mutatedRequest);
          }

          const mergedVars = iterationRow
            ? { ...vuColVars, ...vuEnv, ...iterationRow, ...vuVars }
            : { ...vuColVars, ...vuEnv, ...vuVars };
          const res = await executePerfHttpStepWithOAuth2Retry({
            request: reqToRun,
            variables: mergedVars,
            signal: vuCtrl.signal,
            adapter,
            network,
            needTextBody: hasPost,
            oauth2ScopeKey: oauth2Context?.scopeKey,
            localTokensById: oauth2Context?.localTokensById,
            onTokenRefreshed: oauth2Context?.onTokenRefreshed,
          });

          if (vuCtrl.signal.aborted && res.errorCategory === 'cancelled') {
            break;
          }

          let finalIsError = res.isError;
          let errMeta:
            | {
              status: number;
              statusText: string;
              category: string;
              message: string;
              snippet?: string;
              url: string;
            }
            | undefined = res.isError
              ? {
                status: res.status,
                statusText: res.statusText,
                category: res.errorCategory,
                message: res.errorMessage,
                snippet: res.errorSnippet,
                url: sanitizeUrlSecrets(res.finalUrl),
              }
              : undefined;

          if (hasPost && !res.errorCategory.startsWith('cancelled')) {
            const postRes = await executePostResponseScript(
              reqToRun.postResponseScript!,
              {
                status: res.status,
                statusText: res.statusText,
                timeMs: res.timeMs,
                sizeBytes: res.sizeBytes,
                headers: res.headers,
                data: res.data,
                timestamp: Date.now(),
              },
              vuEnv,
              vuVars,
              {
                signal: vuCtrl.signal,
                scriptExecutor: adapter?.perfScriptExecutor || adapter?.scriptExecutor,
                request: toScriptRequest(reqToRun),
                iterationData: iterationRow,
                info: {
                  eventName: 'test',
                  requestName: item.name,
                  requestId: item.itemId,
                  iteration: Math.max(0, vuIteration - 1),
                  iterationCount: 1,
                },
                collectionVariables: vuColVars,
              }
            );
            vuEnv = { ...postRes.environment };
            vuColVars = { ...(postRes.collectionVariables ?? vuColVars) };
            vuVars = { ...postRes.variables };
            if (!postRes.success && !finalIsError) {
              finalIsError = true;
              errMeta = {
                status: res.status,
                statusText: 'Script Assertion Failed',
                category: 'script_error',
                message: postRes.error || 'Post-response script failed',
                url: sanitizeUrlSecrets(res.finalUrl),
              };
            }
          }

          recordOutcome(item, res.timeMs, res.sizeBytes, finalIsError, errMeta, Boolean(res.isWarning && !finalIsError));
        }

        if (
          loadProfile.thinkTimeMs > 0 &&
          !vuCtrl.signal.aborted &&
          !signal.aborted &&
          performance.now() < runDeadlinePerf
        ) {
          await new Promise<void>((resSleep) => {
            const remaining = Math.max(0, runDeadlinePerf - performance.now());
            const waitMs = Math.min(loadProfile.thinkTimeMs, remaining);
            const t = setTimeout(resSleep, waitMs);
            vuCtrl.signal.addEventListener(
              'abort',
              () => {
                clearTimeout(t);
                resSleep();
              },
              { once: true }
            );
          });
        }
      }
    })();

    vuPromises.push(promise);
  };

  const reconcileVus = () => {
    const elapsedSec = Math.max(0, (performance.now() - runStartPerf) / 1000);
    const target = signal.aborted || performance.now() >= runDeadlinePerf
      ? 0
      : getTargetVusAtTime(loadProfile, elapsedSec);

    while (activeVus.length < target) {
      spawnVu();
    }
    while (activeVus.length > target) {
      const removed = activeVus.pop();
      removed?.abort();
    }
    const secIdx = Math.min(durationSec - 1, Math.max(0, Math.floor(elapsedSec)));
    const bucket = getBucket(secIdx);
    bucket.virtualUsers = Math.max(bucket.virtualUsers, activeVus.length);
  };

  reconcileVus();

  await new Promise<void>((resolveLoop) => {
    let lastTickSec = -1;
    let settled = false;
    const stopLoop = () => {
      if (settled) return;
      settled = true;
      clearInterval(schedulerTimer);
      signal.removeEventListener('abort', stopLoop);
      while (activeVus.length > 0) {
        activeVus.pop()?.abort();
      }
      resolveLoop();
    };

    const schedulerTimer = setInterval(() => {
      const elapsedMs = performance.now() - runStartPerf;
      if (signal.aborted || elapsedMs >= durationSec * 1000) {
        stopLoop();
        return;
      }

      reconcileVus();
      const currentSec = Math.floor(elapsedMs / 1000);
      if (currentSec > lastTickSec) {
        lastTickSec = currentSec;
        const snap = buildSnapshot(elapsedMs);
        params.onTick(
          {
            ...baseReport,
            ...snap,
            status: 'running',
          },
          elapsedMs,
          unauthorizedCount
        );
      }
    }, 250);

    if (signal.aborted) {
      stopLoop();
      return;
    }
    signal.addEventListener('abort', stopLoop, { once: true });
  });

  await Promise.allSettled(vuPromises);

  const totalElapsedMs = Math.min(durationSec * 1000, Math.max(1, performance.now() - runStartPerf));
  const finalSnap = buildSnapshot(totalElapsedMs);
  const runWarnings = [...(baseReport.warnings || [])];
  if (warningCount > 0) {
    runWarnings.push(
      `Received ${warningCount.toLocaleString()} HTTP 3xx redirect response(s) while "Follow HTTP redirects" was disabled (counted as warnings, not errors).`
    );
  }
  return {
    ...baseReport,
    ...finalSnap,
    warnings: Array.from(new Set(runWarnings)),
    status: params.stoppedByUser() ? 'stopped' : 'completed',
    finishedAt: Date.now(),
  };
}

