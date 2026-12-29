import React, { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, Settings2 } from 'lucide-react';
import { t } from '../../i18n';
import { tRich } from '../../i18n/rich';
import type {
  FunctionalRunnerConfig,
  FunctionalStopOnErrorMode,
  PerformanceDataFileMeta,
} from '../../types/api';
import { getPlatformPerformanceLimits } from '../../lib/loadProfileMath';
import { NumericIntegerInput } from './NumericIntegerInput';

interface FunctionalConfigPanelProps {
  config: FunctionalRunnerConfig;
  selectedRequestCount: number;
  dataFile?: PerformanceDataFileMeta;
  activeEnvironmentName?: string | null;
  platformId: 'desktop' | 'extension' | 'android' | 'ios' | 'web';
  onChange: (next: FunctionalRunnerConfig) => void;
  onValidationChange?: (error: string | null) => void;
}

type StopOnErrorLabelKey =
  | 'runner.functional.stopNeverLabel'
  | 'runner.functional.stopErrorLabel'
  | 'runner.functional.stopFailedTestLabel';
type StopOnErrorDescKey =
  | 'runner.functional.stopNeverDesc'
  | 'runner.functional.stopErrorDesc'
  | 'runner.functional.stopFailedTestDesc';

const STOP_ON_ERROR_OPTIONS: Array<{
  value: FunctionalStopOnErrorMode;
  labelKey: StopOnErrorLabelKey;
  descKey: StopOnErrorDescKey;
}> = [
  { value: 'never', labelKey: 'runner.functional.stopNeverLabel', descKey: 'runner.functional.stopNeverDesc' },
  { value: 'request_or_script_error', labelKey: 'runner.functional.stopErrorLabel', descKey: 'runner.functional.stopErrorDesc' },
  { value: 'failed_test', labelKey: 'runner.functional.stopFailedTestLabel', descKey: 'runner.functional.stopFailedTestDesc' },
];

export const FunctionalConfigPanel: React.FC<FunctionalConfigPanelProps> = ({
  config,
  selectedRequestCount,
  dataFile,
  activeEnvironmentName,
  platformId,
  onChange,
  onValidationChange,
}) => {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [iterationsError, setIterationsError] = useState<string | null>(null);
  const limits = getPlatformPerformanceLimits(platformId);
  const plannedSteps = Math.max(1, config.iterations || 1) * Math.max(0, selectedRequestCount);

  const handleIterationsError = (err: string | null) => {
    setIterationsError(err);
    onValidationChange?.(err);
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-tx-primary">{t('runner.functional.title')}</h3>
        <p className="mt-0.5 text-xs text-tx-muted">
          {tRich('runner.functional.subtitle', undefined, {
            testCode: (text) => <code className="rounded bg-element px-1 font-mono text-[11px]">{text}</code>,
          })}
        </p>
      </div>

      {/* Iterations & Delay */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-line bg-card p-3.5 sm:grid-cols-2">
        <div>
          <label className="mb-1 flex items-center justify-between text-xs font-medium text-tx-muted">
            <span>{t('runner.functional.iterationsLabel')}</span>
            {dataFile && (
              <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-600 dark:text-emerald-300">
                {t('runner.functional.datasetRowsBadge', { rowCount: dataFile.rowCount })}
              </span>
            )}
          </label>
          <NumericIntegerInput
            value={config.iterations}
            min={1}
            max={10000}
            required
            fieldLabel={t('runner.functional.iterationsLabel')}
            placeholder={t('runner.functional.iterationsPlaceholder')}
            onCommit={(iterations) =>
              onChange({
                ...config,
                iterations,
              })
            }
            onErrorChange={handleIterationsError}
            className={`h-9 w-full rounded-lg border bg-element px-2.5 font-mono text-xs text-tx-primary focus:outline-none ${
              iterationsError
                ? 'border-rose-500 focus:border-rose-500'
                : 'border-line-strong focus:border-emerald-500'
            }`}
          />
          {iterationsError && <p className="mt-1 text-[11px] text-rose-500">{iterationsError}</p>}
          {dataFile && config.iterations > dataFile.rowCount && (
            <p className="mt-1 text-[10px] text-tx-muted">
              {t('runner.functional.iterationsWrapHint', { rowCount: dataFile.rowCount })}
            </p>
          )}
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-tx-muted">{t('runner.functional.delayLabel')}</label>
          <NumericIntegerInput
            value={config.delayMs}
            min={0}
            max={60000}
            emptyFallback={0}
            blurFallback={0}
            onCommit={(delayMs) =>
              onChange({
                ...config,
                delayMs,
              })
            }
            className="h-9 w-full rounded-lg border border-line-strong bg-element px-2.5 font-mono text-xs text-tx-primary focus:border-emerald-500 focus:outline-none"
          />
          <p className="mt-1 text-[10px] text-tx-muted">{t('runner.functional.delayHelp')}</p>
        </div>
      </div>

      {/* Options: Persist Responses & Keep Variable Values */}
      <div className="space-y-3 rounded-xl border border-line bg-card p-3.5 text-xs">
        <label className="flex items-start justify-between gap-3 cursor-pointer">
          <div>
            <div className="font-semibold text-tx-primary">{t('runner.functional.persistResponsesLabel')}</div>
            <div className="mt-0.5 text-[11px] text-tx-muted">
              {t('runner.functional.persistResponsesHelp')}
            </div>
          </div>
          <input
            type="checkbox"
            checked={config.persistResponses}
            onChange={(e) => onChange({ ...config, persistResponses: e.target.checked })}
            className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-500"
          />
        </label>

        {config.persistResponses && plannedSteps > 200 && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-700 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              {tRich(
                'runner.functional.plannedStepsWarning',
                { count: plannedSteps.toLocaleString() },
                { countBold: (text) => <b>{text}</b> },
              )}
            </span>
          </div>
        )}

        <div className="border-t border-line pt-3">
          <label className="flex items-start justify-between gap-3 cursor-pointer">
            <div>
              <div className="font-semibold text-tx-primary">{t('runner.functional.keepVarValuesLabel')}</div>
              <div className="mt-0.5 text-[11px] text-tx-muted">
                {activeEnvironmentName
                  ? t('runner.functional.keepVarValuesHelpActive', { envName: activeEnvironmentName })
                  : t('runner.functional.keepVarValuesHelpEmpty')}
              </div>
            </div>
            <input
              type="checkbox"
              checked={config.keepVariableValues}
              onChange={(e) => onChange({ ...config, keepVariableValues: e.target.checked })}
              className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-500"
            />
          </label>
        </div>

        <div className="border-t border-line pt-3">
          <label className="flex items-start justify-between gap-3 cursor-pointer">
            <div>
              <div className="font-semibold text-tx-primary">{t('runner.functional.failOnHttpErrorLabel')}</div>
              <div className="mt-0.5 text-[11px] text-tx-muted">
                {tRich('runner.functional.failOnHttpErrorHelp', undefined, {
                  testCode: (text) => <code className="rounded bg-element px-1 font-mono text-[10px]">{text}</code>,
                })}
              </div>
            </div>
            <input
              type="checkbox"
              checked={Boolean(config.failOnHttpError)}
              onChange={(e) => onChange({ ...config, failOnHttpError: e.target.checked })}
              className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-500"
            />
          </label>
        </div>

        <div className="border-t border-line pt-3">
          <div className="mb-1.5 font-semibold text-tx-primary">{t('runner.functional.stopOnErrorTitle')}</div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            {STOP_ON_ERROR_OPTIONS.map((opt) => {
              const active = config.stopOnError === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChange({ ...config, stopOnError: opt.value })}
                  className={`rounded-lg border px-2.5 py-2 text-left transition ${
                    active
                      ? 'border-emerald-500 bg-emerald-500/10 text-tx-primary'
                      : 'border-line bg-element/40 text-tx-muted hover:bg-hover hover:text-tx-primary'
                  }`}
                >
                  <div className="text-[11px] font-semibold">{t(opt.labelKey)}</div>
                  <div className="mt-0.5 text-[10px] opacity-80">{t(opt.descKey)}</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Advanced Network Settings */}
      <div className="rounded-xl border border-line bg-card">
        <button
          type="button"
          onClick={() => setAdvancedOpen((prev) => !prev)}
          className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-medium text-tx-secondary hover:bg-hover rounded-xl transition"
        >
          <span className="flex items-center gap-2">
            <Settings2 className="h-3.5 w-3.5 text-tx-muted" />
            <span>{t('runner.network.title')}</span>
          </span>
          {advancedOpen ? (
            <ChevronDown className="h-3.5 w-3.5 text-tx-muted" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-tx-muted" />
          )}
        </button>

        {advancedOpen && (
          <div className="space-y-3 border-t border-line px-3.5 py-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-medium text-tx-primary">{t('runner.network.timeoutLabel')}</div>
                <div className="text-[11px] text-tx-muted">{t('runner.functional.timeoutHelp')}</div>
              </div>
              <NumericIntegerInput
                value={config.requestTimeoutMs}
                min={500}
                max={300000}
                blurFallback={config.requestTimeoutMs || 60000}
                onCommit={(requestTimeoutMs) =>
                  onChange({
                    ...config,
                    requestTimeoutMs,
                  })
                }
                className="h-8 w-28 rounded-lg border border-line-strong bg-element px-2.5 font-mono text-xs text-tx-primary focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div className="font-medium text-tx-primary">{t('runner.network.followRedirectsLabel')}</div>
                <div className="text-[11px] text-tx-muted">{t('runner.network.followRedirectsHelp')}</div>
              </div>
              <input
                type="checkbox"
                checked={config.followRedirects}
                onChange={(e) => onChange({ ...config, followRedirects: e.target.checked })}
                className="h-4 w-4 accent-emerald-500"
              />
            </label>

            <label
              className={`flex items-center justify-between gap-3 ${
                limits.supportsIgnoreSslErrors ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'
              }`}
            >
              <div>
                <div className="font-medium text-tx-primary">{t('runner.network.ignoreSslLabel')}</div>
                <div className="text-[11px] text-tx-muted">
                  {limits.supportsIgnoreSslErrors
                    ? t('runner.functional.ignoreSslHelp')
                    : t('runner.network.ignoreSslHelpUnsupported')}
                </div>
              </div>
              <input
                type="checkbox"
                disabled={!limits.supportsIgnoreSslErrors}
                checked={limits.supportsIgnoreSslErrors && config.ignoreSslErrors}
                onChange={(e) => onChange({ ...config, ignoreSslErrors: e.target.checked })}
                className="h-4 w-4 accent-emerald-500"
              />
            </label>
          </div>
        )}
      </div>
    </div>
  );
};
