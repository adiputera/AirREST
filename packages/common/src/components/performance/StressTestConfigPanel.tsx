import React, { useEffect, useMemo, useRef } from 'react';
import { AlertTriangle, Flame, Info, ShieldAlert } from 'lucide-react';
import { t } from '../../i18n';
import type { PerformanceNetworkOptions, StressTestConfig } from '../../types/api';
import {
  formatDurationShort,
  getPlatformPerformanceLimits,
  MIN_STAIRCASE_STEP_SECONDS,
} from '../../lib/loadProfileMath';
import {
  compileStressConfigToLoadProfile,
  MAX_STRESS_DURATION_SEC,
  MAX_STRESS_STEPS,
  MAX_STRESS_SUSTAINED_WINDOW_SEC,
  MIN_STRESS_SUSTAINED_WINDOW_SEC,
  validateStressTestConfig,
} from '../../lib/stressTestMath';
import { NumericIntegerInput } from './NumericIntegerInput';
import { PerformanceNetworkSettingsCard } from './PerformanceNetworkSettingsCard';
import { PlatformGuardrailBanner } from './PlatformGuardrailBanner';

interface StressTestConfigPanelProps {
  config: StressTestConfig;
  network: PerformanceNetworkOptions;
  platformId?: 'extension' | 'desktop' | 'android' | 'ios' | 'web';
  onChangeConfig: (next: StressTestConfig) => void;
  onChangeNetwork: (next: PerformanceNetworkOptions) => void;
  onValidationChange?: (error: string | null) => void;
}

const SVG_W = 680;
const SVG_H = 160;
const PAD = { left: 48, right: 16, top: 20, bottom: 24 };

/**
 * Configuration form & step-up preview for the Stress Test sub-mode under Performance.
 */
export const StressTestConfigPanel: React.FC<StressTestConfigPanelProps> = ({
  config,
  network,
  platformId,
  onChangeConfig,
  onChangeNetwork,
  onValidationChange,
}) => {
  const limits = getPlatformPerformanceLimits(platformId);
  const validation = useMemo(
    () => validateStressTestConfig(config, limits.maxVUs),
    [config, limits.maxVUs]
  );

  const onValidationChangeRef = useRef(onValidationChange);
  onValidationChangeRef.current = onValidationChange;

  useEffect(() => {
    onValidationChangeRef.current?.(validation.error);
  }, [validation.error]);

  useEffect(() => {
    return () => {
      onValidationChangeRef.current?.(null);
    };
  }, []);

  const compiled = useMemo(() => {
    if (!validation.valid) return null;
    return compileStressConfigToLoadProfile(config);
  }, [config, validation.valid]);

  const effectiveDurationSec = compiled?.totalDurationSec ?? Math.min(MAX_STRESS_DURATION_SEC, Math.max(5, validation.totalDurationSec || 60));

  const update = (patch: Partial<StressTestConfig>) => {
    onChangeConfig({ ...config, ...patch });
  };

  // Build step preview SVG coordinates
  const svgPreview = useMemo(() => {
    if (!compiled || compiled.stepPlan.length === 0) return null;
    const plotW = SVG_W - PAD.left - PAD.right;
    const plotH = SVG_H - PAD.top - PAD.bottom;
    const maxVu = Math.max(1, ...compiled.stepPlan.map((s) => s.virtualUsers));
    const totalSec = Math.max(1, compiled.totalDurationSec);
    const xOf = (sec: number) => PAD.left + (sec / totalSec) * plotW;
    const yOf = (vu: number) => PAD.top + plotH - (vu / maxVu) * plotH;

    const polyPoints: string[] = [];
    for (const s of compiled.stepPlan) {
      polyPoints.push(`${xOf(s.startSec).toFixed(1)},${yOf(s.virtualUsers).toFixed(1)}`);
      polyPoints.push(`${xOf(s.endSec).toFixed(1)},${yOf(s.virtualUsers).toFixed(1)}`);
    }
    const baseY = yOf(0).toFixed(1);
    const areaPath =
      `M ${xOf(0).toFixed(1)} ${baseY} ` +
      polyPoints.map((pt) => `L ${pt.replace(',', ' ')}`).join(' ') +
      ` L ${xOf(totalSec).toFixed(1)} ${baseY} Z`;

    const recoveryStep =
      compiled.recoveryStepIndex !== null ? compiled.stepPlan[compiled.recoveryStepIndex] : null;

    return {
      maxVu,
      totalSec,
      polyline: polyPoints.join(' '),
      areaPath,
      recoveryXStart: recoveryStep ? xOf(recoveryStep.startSec) : null,
      recoveryXWidth: recoveryStep ? xOf(recoveryStep.endSec) - xOf(recoveryStep.startSec) : null,
      plotH,
    };
  }, [compiled]);

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-tx-primary">{t('runner.stress.title')}</h3>
        <p className="mt-0.5 text-xs text-tx-muted">
          {t('runner.stress.subtitle')}
        </p>
      </div>

      {/* Platform / Engine Ceiling Guardrail Banner */}
      <PlatformGuardrailBanner platformId={platformId} limits={limits} goalLabel={t('runner.stress.goalLabel')} />

      {platformId === 'desktop' && (
        <div className="flex items-start gap-2.5 rounded-lg border border-sky-500/25 bg-sky-500/10 px-3 py-2 text-xs text-sky-700 dark:text-sky-300">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <span className="font-semibold">{t('runner.stress.desktopLimitLabel')}</span>{' '}
            {t('runner.stress.desktopLimitBody')}
          </div>
        </div>
      )}

      <div className="rounded-xl border border-line bg-card p-3.5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-tx-primary">
            <Flame className="h-4 w-4 text-rose-500" />
            <span>{t('runner.stress.planTitle')}</span>
          </div>
          {compiled && (
            <span className="rounded-full border border-line bg-element px-2.5 py-0.5 font-mono text-[11px] text-tx-secondary">
              {compiled.stepPlan.length}{' '}
              {compiled.stepPlan.length === 1 ? t('runner.stress.stepSingular') : t('runner.stress.stepPlural')} ·{' '}
              {formatDurationShort(compiled.totalDurationSec)}
              {compiled.recoveryStepIndex !== null ? t('runner.stress.inclRecoverySuffix') : ''}
            </span>
          )}
        </div>

        {/* Core Step-Up Parameters */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-tx-secondary">{t('runner.stress.startVusLabel')}</label>
            <NumericIntegerInput
              value={config.startVus}
              min={1}
              max={limits.maxVUs}
              required
              fieldLabel={t('runner.stress.startVusLabel')}
              onCommit={(startVus) => update({ startVus })}
              className="h-8 w-full rounded-lg border border-line-strong bg-element px-2.5 font-mono text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-tx-secondary">{t('runner.stress.stepVusLabel')}</label>
            <NumericIntegerInput
              value={config.stepVus}
              min={1}
              max={limits.maxVUs}
              required
              fieldLabel={t('runner.stress.stepVusLabel')}
              onCommit={(stepVus) => update({ stepVus })}
              className="h-8 w-full rounded-lg border border-line-strong bg-element px-2.5 font-mono text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-tx-secondary">
              {t('runner.stress.holdPerStepHeader')}
            </label>
            <NumericIntegerInput
              value={config.holdSec}
              min={MIN_STAIRCASE_STEP_SECONDS}
              max={600}
              required
              fieldLabel={t('runner.stress.holdPerStepFieldLabel')}
              unitLabel={t('runner.stress.unitSecs')}
              onCommit={(holdSec) => update({ holdSec })}
              className="h-8 w-full rounded-lg border border-line-strong bg-element px-2.5 font-mono text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1">
              <label className="block text-[11px] font-medium text-tx-secondary">{t('runner.stress.maxVusLabel')}</label>
              <button
                type="button"
                onClick={() => update({ maxVus: limits.maxVUs })}
                className="rounded border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.2 font-mono text-[10px] font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-500/20 transition cursor-pointer"
                title={t('runner.stress.maxCeilingTitle', { max: limits.maxVUs.toLocaleString() })}
              >
                {t('runner.stress.maxShortButton', {
                  label: limits.maxVUs >= 1000 ? `${limits.maxVUs / 1000}k` : String(limits.maxVUs),
                })}
              </button>
            </div>
            <NumericIntegerInput
              value={config.maxVus}
              min={1}
              max={limits.maxVUs}
              required
              fieldLabel={t('runner.stress.maxVusLabel')}
              onCommit={(maxVus) => update({ maxVus })}
              className="h-8 w-full rounded-lg border border-line-strong bg-element px-2.5 font-mono text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Inline Validation / Auto-Suggest Error */}
        {!validation.valid && validation.error && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{validation.error}</span>
            </div>
            {validation.suggestedMinStepVus !== undefined && (
              <button
                type="button"
                onClick={() => update({ stepVus: validation.suggestedMinStepVus! })}
                className="rounded border border-rose-500/40 bg-rose-500/20 px-2 py-0.5 text-[11px] font-semibold hover:bg-rose-500/30 transition cursor-pointer"
              >
                {t('runner.stress.useSuggestedStep', { step: validation.suggestedMinStepVus })}
              </button>
            )}
          </div>
        )}

        {/* Step Staircase Preview SVG */}
        {svgPreview && (
          <div className="rounded-lg border border-line bg-surface/60 p-2">
            <svg viewBox={`0 0 ${SVG_W} ${SVG_H}`} className="h-[140px] w-full select-none">
              <defs>
                <linearGradient id="stressAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.32" />
                  <stop offset="100%" stopColor="#f43f5e" stopOpacity="0.02" />
                </linearGradient>
              </defs>
              <line
                x1={PAD.left}
                y1={PAD.top}
                x2={PAD.left}
                y2={SVG_H - PAD.bottom}
                stroke="currentColor"
                className="text-line-strong"
              />
              <line
                x1={PAD.left}
                y1={SVG_H - PAD.bottom}
                x2={SVG_W - PAD.right}
                y2={SVG_H - PAD.bottom}
                stroke="currentColor"
                className="text-line-strong"
              />
              {svgPreview.recoveryXStart !== null && svgPreview.recoveryXWidth !== null && (
                <rect
                  x={svgPreview.recoveryXStart}
                  y={PAD.top}
                  width={Math.max(1, svgPreview.recoveryXWidth)}
                  height={svgPreview.plotH}
                  fill="#10b981"
                  fillOpacity="0.12"
                />
              )}
              <path d={svgPreview.areaPath} fill="url(#stressAreaGrad)" />
              <polyline
                fill="none"
                stroke="#f43f5e"
                strokeWidth="2.2"
                points={svgPreview.polyline}
              />
              <text
                x={PAD.left - 6}
                y={PAD.top + 8}
                textAnchor="end"
                className="fill-tx-muted font-mono text-[10px]"
              >
                {svgPreview.maxVu}
              </text>
              <text
                x={PAD.left - 6}
                y={SVG_H - PAD.bottom}
                textAnchor="end"
                className="fill-tx-muted font-mono text-[10px]"
              >
                0
              </text>
              <text
                x={SVG_W - PAD.right}
                y={SVG_H - 6}
                textAnchor="end"
                className="fill-tx-muted font-mono text-[10px]"
              >
                {t('runner.stress.svgMaxSteps', {
                  duration: formatDurationShort(svgPreview.totalSec),
                  maxSteps: MAX_STRESS_STEPS,
                })}
              </text>
            </svg>
          </div>
        )}

        {/* Think Time & Optional Recovery Phase */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-t border-line pt-3">
          <div className="w-44 space-y-1">
            <label className="block text-[11px] font-medium text-tx-muted">{t('runner.stress.thinkTimeLabel')}</label>
            <NumericIntegerInput
              value={config.thinkTimeMs}
              min={0}
              max={60000}
              emptyFallback={0}
              blurFallback={0}
              fieldLabel={t('runner.stress.thinkTimeFieldLabel')}
              onCommit={(thinkTimeMs) => update({ thinkTimeMs })}
              className="h-8 w-full rounded-lg border border-line-strong bg-element px-2.5 font-mono text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-tx-secondary cursor-pointer select-none">
              <input
                type="checkbox"
                checked={config.includeRecoveryPhase}
                onChange={(e) => update({ includeRecoveryPhase: e.target.checked })}
                className="h-4 w-4 accent-emerald-500"
              />
              <span>{t('runner.stress.includeRecoveryLabel', { startVus: config.startVus })}</span>
            </label>
            {config.includeRecoveryPhase && (
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-tx-muted">{t('runner.stress.recoveryFor')}</span>
                <NumericIntegerInput
                  value={config.recoverySec}
                  min={MIN_STAIRCASE_STEP_SECONDS}
                  max={300}
                  required
                  fieldLabel={t('runner.stress.recoveryFieldLabel')}
                  unitLabel={t('runner.stress.unitSecs')}
                  onCommit={(recoverySec) => update({ recoverySec })}
                  className="h-7 w-16 rounded-md border border-line-strong bg-element px-2 font-mono text-xs text-tx-primary focus:border-emerald-500 focus:outline-none"
                />
                <span className="text-[11px] text-tx-muted">{t('runner.thresholds.secondsShort')}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Breaking Point Criteria (Rolling Window Auto-Stop) */}
      <div className="rounded-xl border border-line bg-card p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-tx-primary">
            <ShieldAlert className="h-4 w-4 text-amber-500" />
            <span>{t('runner.stress.breakingPointTitle')}</span>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-tx-muted">
            <span>{t('runner.stress.sustainedFor')}</span>
            <NumericIntegerInput
              value={config.sustainedWindowSec}
              min={MIN_STRESS_SUSTAINED_WINDOW_SEC}
              max={MAX_STRESS_SUSTAINED_WINDOW_SEC}
              required
              fieldLabel={t('runner.stress.sustainedWindowFieldLabel')}
              unitLabel={t('runner.stress.unitSecs')}
              onCommit={(sustainedWindowSec) => update({ sustainedWindowSec })}
              className="h-7 w-14 rounded-md border border-line-strong bg-element px-2 font-mono text-xs text-tx-primary focus:border-amber-500 focus:outline-none"
            />
            <span>{t('runner.thresholds.secondsShort')}</span>
          </div>
        </div>

        <p className="text-[11px] text-tx-muted">
          {t('runner.stress.breakingPointHelp', { sec: config.sustainedWindowSec })}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <label className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface/50 px-3 py-2 text-xs cursor-pointer">
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={config.stopOnErrorEnabled}
                onChange={(e) => update({ stopOnErrorEnabled: e.target.checked })}
                className="h-4 w-4 accent-rose-500"
              />
              <span className="font-medium text-tx-primary">{t('runner.stress.stopIfErrorRate')}</span>
            </div>
            <div className="flex items-center gap-1">
              <NumericIntegerInput
                value={config.errorThresholdPct}
                min={1}
                max={100}
                required
                disabled={!config.stopOnErrorEnabled}
                fieldLabel={t('runner.stress.errorRateFieldLabel')}
                onCommit={(errorThresholdPct) => update({ errorThresholdPct })}
                className="h-7 w-16 rounded-md border border-line-strong bg-element px-2 font-mono text-xs text-tx-primary disabled:opacity-50 focus:border-rose-500 focus:outline-none"
              />
              <span className="text-[11px] text-tx-muted">%</span>
            </div>
          </label>

          <label className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface/50 px-3 py-2 text-xs cursor-pointer">
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={config.stopOnLatencyEnabled}
                onChange={(e) => update({ stopOnLatencyEnabled: e.target.checked })}
                className="h-4 w-4 accent-amber-500"
              />
              <span className="font-medium text-tx-primary">{t('runner.stress.stopIfP95Latency')}</span>
            </div>
            <div className="flex items-center gap-1">
              <NumericIntegerInput
                value={config.p95ThresholdMs}
                min={10}
                max={300000}
                required
                disabled={!config.stopOnLatencyEnabled}
                fieldLabel={t('runner.stress.p95FieldLabel')}
                onCommit={(p95ThresholdMs) => update({ p95ThresholdMs })}
                className="h-7 w-20 rounded-md border border-line-strong bg-element px-2 font-mono text-xs text-tx-primary disabled:opacity-50 focus:border-amber-500 focus:outline-none"
              />
              <span className="text-[11px] text-tx-muted">{t('runner.stress.unitMs')}</span>
            </div>
          </label>
        </div>
      </div>

      <PerformanceNetworkSettingsCard
        network={network}
        durationSec={effectiveDurationSec}
        supportsIgnoreSslErrors={limits.supportsIgnoreSslErrors}
        onChangeNetwork={onChangeNetwork}
      />
    </div>
  );
};
