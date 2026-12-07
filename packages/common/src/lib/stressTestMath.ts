import type {
  LoadProfileConfig,
  PerformanceRunReport,
  PerformanceTimeBucket,
  StaircaseStep,
  StressTestConfig,
} from '../types/api';
import {
  DEFAULT_LOAD_PROFILE_HANDLES,
  MAX_ENGINE_STAIRCASE_STEPS,
  MIN_STAIRCASE_STEP_SECONDS,
} from './loadProfileMath';

export const MAX_STRESS_STEPS = MAX_ENGINE_STAIRCASE_STEPS; // 60
export const MAX_STRESS_DURATION_SEC = 3600;
export const DEFAULT_STRESS_SUSTAINED_WINDOW_SEC = 5;
export const MIN_STRESS_SUSTAINED_WINDOW_SEC = 2;
export const MAX_STRESS_SUSTAINED_WINDOW_SEC = 30;
export const DEFAULT_STRESS_RECOVERY_SEC = 10;

export interface StressCompiledStep {
  stepNumber: number;
  phase: 'ramp' | 'recovery';
  virtualUsers: number;
  durationSec: number;
  startSec: number;
  endSec: number;
}

export interface StressConfigValidation {
  valid: boolean;
  error: string | null;
  rampStepCount: number;
  totalStepCount: number;
  totalDurationSec: number;
  suggestedMinStepVus?: number;
}

export type StressAnalysisOutcome = 'breaking_point' | 'saturation_detected' | 'no_breaking_point';

export interface StressStepBreakdown {
  stepNumber: number;
  phase: 'ramp' | 'recovery';
  virtualUsers: number;
  durationSec: number;
  totalRequests: number;
  errorCount: number;
  errorRatePct: number;
  requestsPerSec: number;
  avgMs: number;
  p95Ms: number;
  p99Ms: number;
  statusNote: 'healthy' | 'saturated' | 'degraded' | 'breaking' | 'recovery_ok' | 'recovery_degraded';
}

export interface StressTestAnalysis {
  outcome: StressAnalysisOutcome;
  headline: string;
  detail: string;
  peakTestedVus: number;
  maxSustainableVus: number;
  peakRps: number;
  breakingVus?: number;
  breakingAtSec?: number;
  saturationVus?: number;
  recoveryStatus?: 'recovered' | 'degraded' | 'not_reached';
  recoveryNote?: string;
  hitGeneratorCeiling: boolean;
  steps: StressStepBreakdown[];
}

/**
 * Returns default Stress Test configuration scaled to the active platform's VU limit.
 */
export function createDefaultStressTestConfig(maxVUsLimit = 10000): StressTestConfig {
  const safeLimit = Math.max(1, Math.round(maxVUsLimit || 10000));
  const defaultMax = Math.min(500, safeLimit);
  const defaultStart = Math.min(10, defaultMax);
  const defaultStep =
    defaultMax >= 100
      ? 50
      : Math.max(1, Math.ceil((defaultMax - defaultStart) / 4) || 1);

  return {
    startVus: defaultStart,
    stepVus: defaultStep,
    holdSec: 15,
    maxVus: defaultMax,
    thinkTimeMs: 0,
    includeRecoveryPhase: false,
    recoverySec: DEFAULT_STRESS_RECOVERY_SEC,
    stopOnErrorEnabled: true,
    errorThresholdPct: 5,
    stopOnLatencyEnabled: false,
    p95ThresholdMs: 2000,
    sustainedWindowSec: DEFAULT_STRESS_SUSTAINED_WINDOW_SEC,
  };
}

function buildStepSchedule(config: StressTestConfig): StressCompiledStep[] {
  const startVus = Math.max(1, Math.round(config.startVus || 1));
  const stepVus = Math.max(1, Math.round(config.stepVus || 1));
  const holdSec = Math.max(MIN_STAIRCASE_STEP_SECONDS, Math.round(config.holdSec || MIN_STAIRCASE_STEP_SECONDS));
  const maxVus = Math.max(startVus, Math.round(config.maxVus || startVus));
  const recoverySec = Math.max(MIN_STAIRCASE_STEP_SECONDS, Math.round(config.recoverySec || DEFAULT_STRESS_RECOVERY_SEC));

  const vuLevels: number[] = [];
  for (let vu = startVus; vu < maxVus; vu += stepVus) {
    vuLevels.push(vu);
    if (vuLevels.length > MAX_STRESS_STEPS + 10) break;
  }
  vuLevels.push(maxVus);

  const steps: StressCompiledStep[] = [];
  let cursor = 0;
  for (let i = 0; i < vuLevels.length; i++) {
    steps.push({
      stepNumber: i + 1,
      phase: 'ramp',
      virtualUsers: vuLevels[i],
      durationSec: holdSec,
      startSec: cursor,
      endSec: cursor + holdSec,
    });
    cursor += holdSec;
  }

  if (config.includeRecoveryPhase) {
    steps.push({
      stepNumber: steps.length + 1,
      phase: 'recovery',
      virtualUsers: startVus,
      durationSec: recoverySec,
      startSec: cursor,
      endSec: cursor + recoverySec,
    });
  }

  return steps;
}

/**
 * Validates Stress Test parameters strictly against step count (<= 60), duration (<= 3600s),
 * and platform VU limits without mutating step sizes silently.
 */
export function validateStressTestConfig(
  config: StressTestConfig,
  maxVUsLimit: number
): StressConfigValidation {
  const safeLimit = Math.max(1, Math.round(maxVUsLimit || 1));
  const startVus = Math.round(config.startVus);
  const stepVus = Math.round(config.stepVus);
  const holdSec = Math.round(config.holdSec);
  const maxVus = Math.round(config.maxVus);
  const recoverySec = Math.round(config.recoverySec);
  const sustainedWindowSec = Math.round(config.sustainedWindowSec);

  const countInfo = (() => {
    if (!Number.isFinite(startVus) || !Number.isFinite(stepVus) || !Number.isFinite(maxVus) || stepVus < 1 || maxVus < startVus) {
      return { rampCount: 1, totalCount: config.includeRecoveryPhase ? 2 : 1 };
    }
    const diff = maxVus - startVus;
    const rampCount = diff === 0 ? 1 : Math.floor(diff / stepVus) + (diff % stepVus === 0 ? 1 : 2);
    return {
      rampCount,
      totalCount: rampCount + (config.includeRecoveryPhase ? 1 : 0),
    };
  })();

  const totalDur =
    countInfo.rampCount * (Number.isFinite(holdSec) ? Math.max(0, holdSec) : 0) +
    (config.includeRecoveryPhase && Number.isFinite(recoverySec) ? Math.max(0, recoverySec) : 0);

  const fail = (error: string, suggestedMinStepVus?: number): StressConfigValidation => ({
    valid: false,
    error,
    rampStepCount: countInfo.rampCount,
    totalStepCount: countInfo.totalCount,
    totalDurationSec: totalDur,
    ...(suggestedMinStepVus !== undefined ? { suggestedMinStepVus } : {}),
  });

  if (!Number.isFinite(startVus) || startVus < 1) return fail('Start VUs must be at least 1.');
  if (!Number.isFinite(maxVus) || maxVus < 1) return fail('Max VUs must be at least 1.');
  if (maxVus > safeLimit) return fail(`Max VUs cannot exceed ${safeLimit.toLocaleString()} on this platform.`);
  if (startVus > maxVus) return fail('Start VUs cannot exceed Max VUs.');
  if (!Number.isFinite(stepVus) || stepVus < 1) return fail('Step +VUs must be at least 1.');
  if (!Number.isFinite(holdSec) || holdSec < MIN_STAIRCASE_STEP_SECONDS) {
    return fail(`Hold per step must be at least ${MIN_STAIRCASE_STEP_SECONDS} seconds.`);
  }
  if (config.includeRecoveryPhase && (!Number.isFinite(recoverySec) || recoverySec < MIN_STAIRCASE_STEP_SECONDS)) {
    return fail(`Recovery duration must be at least ${MIN_STAIRCASE_STEP_SECONDS} seconds.`);
  }
  if (
    !Number.isFinite(sustainedWindowSec) ||
    sustainedWindowSec < MIN_STRESS_SUSTAINED_WINDOW_SEC ||
    sustainedWindowSec > MAX_STRESS_SUSTAINED_WINDOW_SEC
  ) {
    return fail(
      `Sustained auto-stop window must be between ${MIN_STRESS_SUSTAINED_WINDOW_SEC} and ${MAX_STRESS_SUSTAINED_WINDOW_SEC} seconds.`
    );
  }
  if (config.stopOnErrorEnabled && (!Number.isFinite(config.errorThresholdPct) || config.errorThresholdPct <= 0 || config.errorThresholdPct > 100)) {
    return fail('Error rate stop threshold must be between 0.1% and 100%.');
  }
  if (config.stopOnLatencyEnabled && (!Number.isFinite(config.p95ThresholdMs) || config.p95ThresholdMs < 10)) {
    return fail('P95 latency stop threshold must be at least 10 ms.');
  }

  const maxRampAllowed = config.includeRecoveryPhase ? MAX_STRESS_STEPS - 1 : MAX_STRESS_STEPS;
  if (countInfo.totalCount > MAX_STRESS_STEPS) {
    const intervals = Math.max(1, maxRampAllowed - 1);
    const minStepNeeded = Math.max(1, Math.ceil((maxVus - startVus) / intervals));
    return fail(
      `Produces ${countInfo.totalCount} steps (max ${MAX_STRESS_STEPS}). Increase Step +VUs to at least ${minStepNeeded} or lower Max VUs.`,
      minStepNeeded
    );
  }

  if (totalDur > MAX_STRESS_DURATION_SEC) {
    return fail(`Total duration (${totalDur}s) exceeds maximum ${MAX_STRESS_DURATION_SEC}s (60 minutes). Reduce Hold per Step or step count.`);
  }

  return {
    valid: true,
    error: null,
    rampStepCount: countInfo.rampCount,
    totalStepCount: countInfo.totalCount,
    totalDurationSec: totalDur,
  };
}

/**
 * Compiles a StressTestConfig into an engine-compatible `LoadProfileConfig` (`staircase`).
 */
export function compileStressConfigToLoadProfile(config: StressTestConfig): {
  loadProfile: LoadProfileConfig;
  stepPlan: StressCompiledStep[];
  totalDurationSec: number;
  recoveryStepIndex: number | null;
} {
  const stepPlan = buildStepSchedule(config);
  const totalDurationSec = Math.max(
    MIN_STAIRCASE_STEP_SECONDS,
    stepPlan.reduce((sum, s) => sum + s.durationSec, 0)
  );
  const staircaseSteps: StaircaseStep[] = stepPlan.map((step, idx) => ({
    endNorm: idx === stepPlan.length - 1 ? 1 : Number((step.endSec / totalDurationSec).toFixed(6)),
    virtualUsers: step.virtualUsers,
  }));

  const maxVus = Math.max(1, Math.round(config.maxVus || 1));
  const startVus = Math.max(1, Math.min(maxVus, Math.round(config.startVus || 1)));
  const recoveryIdx = stepPlan.findIndex((s) => s.phase === 'recovery');

  return {
    loadProfile: {
      profile: 'staircase',
      virtualUsers: maxVus,
      baseLoad: Math.min(startVus, Math.max(0, maxVus - 1)),
      durationValue: totalDurationSec,
      durationUnit: 'seconds',
      handles: {
        fixed: [...DEFAULT_LOAD_PROFILE_HANDLES.fixed],
        ramp_up: [...DEFAULT_LOAD_PROFILE_HANDLES.ramp_up],
        spike: [...DEFAULT_LOAD_PROFILE_HANDLES.spike],
        peak: [...DEFAULT_LOAD_PROFILE_HANDLES.peak],
        staircase: [...DEFAULT_LOAD_PROFILE_HANDLES.staircase],
      },
      staircaseSteps,
      thinkTimeMs: Math.max(0, Math.round(config.thinkTimeMs || 0)),
    },
    stepPlan,
    totalDurationSec,
    recoveryStepIndex: recoveryIdx >= 0 ? recoveryIdx : null,
  };
}

function summarizeBuckets(buckets: readonly PerformanceTimeBucket[]): {
  totalRequests: number;
  errorCount: number;
  errorRatePct: number;
  requestsPerSec: number;
  avgMs: number;
  p95Ms: number;
  p99Ms: number;
} {
  if (buckets.length === 0) {
    return {
      totalRequests: 0,
      errorCount: 0,
      errorRatePct: 0,
      requestsPerSec: 0,
      avgMs: 0,
      p95Ms: 0,
      p99Ms: 0,
    };
  }
  let totalRequests = 0;
  let errorCount = 0;
  let weightedAvgSum = 0;
  let maxP95 = 0;
  let maxP99 = 0;
  for (const b of buckets) {
    const reqs = Math.max(0, b.totalRequests || 0);
    totalRequests += reqs;
    errorCount += Math.max(0, b.errorCount || 0);
    weightedAvgSum += (b.avgMs || 0) * reqs;
    if ((b.p95Ms || 0) > maxP95) maxP95 = b.p95Ms || 0;
    if ((b.p99Ms || 0) > maxP99) maxP99 = b.p99Ms || 0;
  }
  const secs = buckets.length;
  const errorRatePct = totalRequests > 0 ? Number(((errorCount / totalRequests) * 100).toFixed(2)) : 0;
  const requestsPerSec = Number((totalRequests / secs).toFixed(2));
  const avgMs = totalRequests > 0 ? Math.round(weightedAvgSum / totalRequests) : 0;
  return {
    totalRequests,
    errorCount,
    errorRatePct,
    requestsPerSec,
    avgMs,
    p95Ms: Math.round(maxP95),
    p99Ms: Math.round(maxP99),
  };
}

function groupReportBucketsIntoSteps(
  report: PerformanceRunReport
): Array<{ stepNumber: number; phase: 'ramp' | 'recovery'; virtualUsers: number; buckets: PerformanceTimeBucket[] }> {
  const timeSeries = report.timeSeries || [];
  if (timeSeries.length === 0) return [];

  const stressConfig = report.configSnapshot?.stressConfig;
  if (stressConfig) {
    const { stepPlan } = compileStressConfigToLoadProfile(stressConfig);
    const out: Array<{ stepNumber: number; phase: 'ramp' | 'recovery'; virtualUsers: number; buckets: PerformanceTimeBucket[] }> = [];
    for (const step of stepPlan) {
      const matched = timeSeries.filter((b) => b.second > step.startSec && b.second <= step.endSec);
      if (matched.length === 0) continue;
      out.push({
        stepNumber: step.stepNumber,
        phase: step.phase,
        virtualUsers: step.virtualUsers,
        buckets: matched,
      });
    }
    if (out.length > 0) return out;
  }

  // Fallback grouping by contiguous virtualUsers plateaus
  const out: Array<{ stepNumber: number; phase: 'ramp' | 'recovery'; virtualUsers: number; buckets: PerformanceTimeBucket[] }> = [];
  for (const b of timeSeries) {
    const last = out[out.length - 1];
    if (last && last.virtualUsers === b.virtualUsers) {
      last.buckets.push(b);
    } else {
      out.push({
        stepNumber: out.length + 1,
        phase: 'ramp',
        virtualUsers: b.virtualUsers,
        buckets: [b],
      });
    }
  }
  return out;
}

/**
 * Analyzes a completed/stopped Stress Test report into 3 outcomes (`breaking_point`,
 * `saturation_detected`, or `no_breaking_point`) plus optional recovery status and per-step metrics.
 */
export function analyzeStressReport(report: PerformanceRunReport): StressTestAnalysis | null {
  const grouped = groupReportBucketsIntoSteps(report);
  if (grouped.length === 0) return null;

  const stressCfg = report.configSnapshot?.stressConfig;
  const errThreshold = stressCfg?.stopOnErrorEnabled ? stressCfg.errorThresholdPct : 5;
  const p95HardThreshold = stressCfg?.stopOnLatencyEnabled ? stressCfg.p95ThresholdMs : null;

  const rampEntries = grouped.filter((g) => g.phase === 'ramp');
  const recoveryEntry = grouped.find((g) => g.phase === 'recovery');

  const firstRampSummary = rampEntries.length > 0 ? summarizeBuckets(rampEntries[0].buckets) : null;
  const baselineP95 = Math.max(5, firstRampSummary?.p95Ms || 0);

  let breakingVus: number | undefined;
  let breakingAtSec: number | undefined;
  let saturationVus: number | undefined;
  let maxSustainableVus = 0;
  let peakTestedVus = 0;
  let peakRps = 0;
  let plateauStreak = 0;
  let prevRps = 0;
  let prevVu = 0;

  const stepBreakdowns: StressStepBreakdown[] = [];

  for (const entry of rampEntries) {
    const m = summarizeBuckets(entry.buckets);
    if (entry.virtualUsers > peakTestedVus) peakTestedVus = entry.virtualUsers;
    if (m.requestsPerSec > peakRps) peakRps = m.requestsPerSec;

    const isErrorBreak = m.totalRequests > 0 && m.errorRatePct >= errThreshold;
    const isLatencyHardBreak = p95HardThreshold !== null && m.totalRequests > 0 && m.p95Ms >= p95HardThreshold;
    const isLatencySpike = m.totalRequests > 0 && m.p95Ms >= baselineP95 * 3;
    const isRpsPlateau =
      entry.virtualUsers > prevVu && prevRps > 0 && m.requestsPerSec <= prevRps * 1.02;

    if (isRpsPlateau) {
      plateauStreak += 1;
    } else {
      plateauStreak = 0;
    }

    let statusNote: StressStepBreakdown['statusNote'] = 'healthy';
    if (isErrorBreak || isLatencyHardBreak) {
      statusNote = 'breaking';
      if (breakingVus === undefined) {
        breakingVus = entry.virtualUsers;
        breakingAtSec = entry.buckets[0]?.second;
      }
    } else if (isLatencySpike || plateauStreak >= 2) {
      statusNote = plateauStreak >= 2 ? 'saturated' : 'degraded';
      if (saturationVus === undefined) {
        saturationVus = entry.virtualUsers;
      }
    } else if (breakingVus === undefined) {
      maxSustainableVus = Math.max(maxSustainableVus, entry.virtualUsers);
    }

    stepBreakdowns.push({
      stepNumber: entry.stepNumber,
      phase: 'ramp',
      virtualUsers: entry.virtualUsers,
      durationSec: entry.buckets.length,
      ...m,
      statusNote,
    });

    prevRps = Math.max(prevRps, m.requestsPerSec);
    prevVu = entry.virtualUsers;
  }

  if (report.autoAborted && breakingVus === undefined && rampEntries.length > 0) {
    const lastRamp = rampEntries[rampEntries.length - 1];
    breakingVus = lastRamp.virtualUsers;
    breakingAtSec = lastRamp.buckets[lastRamp.buckets.length - 1]?.second;
    const lastBreakdown = stepBreakdowns[stepBreakdowns.length - 1];
    if (lastBreakdown) lastBreakdown.statusNote = 'breaking';
  }

  let recoveryStatus: StressTestAnalysis['recoveryStatus'];
  let recoveryNote: string | undefined;
  if (stressCfg?.includeRecoveryPhase) {
    if (!recoveryEntry) {
      recoveryStatus = 'not_reached';
      recoveryNote = 'Run ended before reaching the cool-down recovery phase.';
    } else {
      const rm = summarizeBuckets(recoveryEntry.buckets);
      const recovered = rm.errorRatePct < errThreshold && rm.p95Ms <= baselineP95 * 2.5;
      recoveryStatus = recovered ? 'recovered' : 'degraded';
      recoveryNote = recovered
        ? `Recovered cleanly at ${recoveryEntry.virtualUsers} VUs (${rm.errorRatePct}% errors, P95 ${rm.p95Ms} ms).`
        : `Remained degraded at ${recoveryEntry.virtualUsers} VUs (${rm.errorRatePct}% errors, P95 ${rm.p95Ms} ms).`;
      stepBreakdowns.push({
        stepNumber: recoveryEntry.stepNumber,
        phase: 'recovery',
        virtualUsers: recoveryEntry.virtualUsers,
        durationSec: recoveryEntry.buckets.length,
        ...rm,
        statusNote: recovered ? 'recovery_ok' : 'recovery_degraded',
      });
    }
  }

  const configuredMax = stressCfg?.maxVus ?? report.configSnapshot?.loadProfile?.virtualUsers ?? peakTestedVus;
  const hitGeneratorCeiling = breakingVus === undefined && peakTestedVus >= configuredMax && configuredMax >= 10000;

  let outcome: StressAnalysisOutcome;
  let headline: string;
  let detail: string;

  if (breakingVus !== undefined) {
    outcome = 'breaking_point';
    headline = `Breaking point reached at ${breakingVus.toLocaleString()} VUs`;
    detail =
      maxSustainableVus > 0
        ? `Sustained up to ${maxSustainableVus.toLocaleString()} VUs (peak ${peakRps} req/s) before errors or threshold breaches occurred${breakingAtSec !== undefined ? ` around ${breakingAtSec}s` : ''}.`
        : `Endpoint degraded immediately at ${breakingVus.toLocaleString()} VUs (peak ${peakRps} req/s).`;
  } else if (saturationVus !== undefined) {
    outcome = 'saturation_detected';
    headline = `Throughput saturation / latency degradation at ${saturationVus.toLocaleString()} VUs`;
    detail = `No hard error collapse occurred up to ${peakTestedVus.toLocaleString()} VUs (peak ${peakRps} req/s), but latency spiked >=3x baseline or throughput plateaued starting around ${saturationVus.toLocaleString()} VUs.`;
  } else {
    outcome = 'no_breaking_point';
    headline = `No breaking point reached up to ${peakTestedVus.toLocaleString()} VUs`;
    detail = hitGeneratorCeiling
      ? `Target sustained the local Desktop ceiling of ${peakTestedVus.toLocaleString()} VUs at peak ${peakRps} req/s without exceeding thresholds.`
      : `Target remained healthy across all tested steps up to ${peakTestedVus.toLocaleString()} VUs (peak ${peakRps} req/s).`;
  }

  return {
    outcome,
    headline,
    detail,
    peakTestedVus,
    maxSustainableVus: breakingVus === undefined ? peakTestedVus : maxSustainableVus,
    peakRps,
    ...(breakingVus !== undefined ? { breakingVus } : {}),
    ...(breakingAtSec !== undefined ? { breakingAtSec } : {}),
    ...(saturationVus !== undefined ? { saturationVus } : {}),
    ...(recoveryStatus ? { recoveryStatus, recoveryNote } : {}),
    hitGeneratorCeiling,
    steps: stepBreakdowns,
  };
}
