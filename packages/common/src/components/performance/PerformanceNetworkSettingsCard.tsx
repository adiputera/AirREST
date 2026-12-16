import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Settings2 } from 'lucide-react';
import type { PerformanceNetworkOptions } from '../../types/api';
import {
  clampPerformanceTimeoutMs,
  computeDefaultPerformanceTimeoutMs,
  MIN_PERFORMANCE_TIMEOUT_MS,
  sanitizeIntegerInput,
} from '../../lib/loadProfileMath';
import { t } from '../../i18n';

interface PerformanceNetworkSettingsCardProps {
  network: PerformanceNetworkOptions;
  durationSec: number;
  supportsIgnoreSslErrors: boolean;
  onChangeNetwork: (next: PerformanceNetworkOptions) => void;
}

/**
 * Shared Advanced Network Settings accordion for Load Test and Stress Test setups.
 */
export const PerformanceNetworkSettingsCard: React.FC<PerformanceNetworkSettingsCardProps> = ({
  network,
  durationSec,
  supportsIgnoreSslErrors,
  onChangeNetwork,
}) => {
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const maxTimeoutForDuration = Math.max(
    MIN_PERFORMANCE_TIMEOUT_MS,
    Math.min(300_000, durationSec * 1000)
  );
  const autoTimeoutMs = computeDefaultPerformanceTimeoutMs(durationSec);
  const displayTimeoutMs = clampPerformanceTimeoutMs(network.requestTimeoutMs, durationSec);

  const [timeoutInput, setTimeoutInput] = useState<string>(() => String(displayTimeoutMs));
  const lastCommittedTimeoutRef = useRef(displayTimeoutMs);

  useEffect(() => {
    if (displayTimeoutMs !== lastCommittedTimeoutRef.current) {
      lastCommittedTimeoutRef.current = displayTimeoutMs;
      setTimeoutInput(String(displayTimeoutMs));
    }
  }, [displayTimeoutMs]);

  return (
    <div className="rounded-xl border border-line bg-card">
      <button
        type="button"
        onClick={() => setAdvancedOpen((prev) => !prev)}
        className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-semibold text-tx-secondary hover:bg-hover transition rounded-xl"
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
              <div className="text-[11px] text-tx-muted">
                {t('runner.network.timeoutHelp', {
                  autoTimeoutMs: autoTimeoutMs.toLocaleString(),
                  maxTimeoutMs: maxTimeoutForDuration.toLocaleString(),
                })}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {network.requestTimeoutAuto === false && (
                <button
                  type="button"
                  onClick={() => {
                    lastCommittedTimeoutRef.current = autoTimeoutMs;
                    setTimeoutInput(String(autoTimeoutMs));
                    onChangeNetwork({
                      ...network,
                      requestTimeoutAuto: true,
                      requestTimeoutMs: autoTimeoutMs,
                    });
                  }}
                  className="rounded border border-sky-500/30 bg-sky-500/10 px-2 py-1 text-[10px] font-semibold text-sky-600 dark:text-sky-300 hover:bg-sky-500/20"
                  title={t('runner.network.autoTitle')}
                >
                  {t('runner.network.autoButton')}
                </button>
              )}
              <input
                type="text"
                inputMode="numeric"
                value={timeoutInput}
                onChange={(e) => {
                  const cleaned = sanitizeIntegerInput(e.target.value);
                  if (cleaned === '') {
                    setTimeoutInput('');
                    return;
                  }
                  const parsed = Number(cleaned);
                  const clampedMax = Math.min(maxTimeoutForDuration, parsed);
                  setTimeoutInput(String(clampedMax));
                  if (clampedMax >= MIN_PERFORMANCE_TIMEOUT_MS) {
                    lastCommittedTimeoutRef.current = clampedMax;
                    onChangeNetwork({
                      ...network,
                      requestTimeoutAuto: false,
                      requestTimeoutMs: clampedMax,
                    });
                  }
                }}
                onBlur={() => {
                  const fallback =
                    timeoutInput === ''
                      ? displayTimeoutMs
                      : clampPerformanceTimeoutMs(Number(timeoutInput), durationSec);
                  lastCommittedTimeoutRef.current = fallback;
                  setTimeoutInput(String(fallback));
                  if (fallback !== network.requestTimeoutMs || network.requestTimeoutAuto !== false) {
                    onChangeNetwork({
                      ...network,
                      requestTimeoutAuto: false,
                      requestTimeoutMs: fallback,
                    });
                  }
                }}
                className="h-8 w-28 rounded-lg border border-line-strong bg-element px-2.5 font-mono text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="font-medium text-tx-primary">{t('runner.network.followRedirectsLabel')}</div>
              <div className="text-[11px] text-tx-muted">{t('runner.network.followRedirectsHelp')}</div>
            </div>
            <input
              type="checkbox"
              checked={network.followRedirects}
              onChange={(e) => onChangeNetwork({ ...network, followRedirects: e.target.checked })}
              className="h-4 w-4 accent-sky-500"
            />
          </label>

          <label
            className={`flex items-center justify-between gap-3 ${
              supportsIgnoreSslErrors ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'
            }`}
          >
            <div>
              <div className="font-medium text-tx-primary">{t('runner.network.ignoreSslLabel')}</div>
              <div className="text-[11px] text-tx-muted">
                {supportsIgnoreSslErrors
                  ? t('runner.network.ignoreSslHelpSupported')
                  : t('runner.network.ignoreSslHelpUnsupported')}
              </div>
            </div>
            <input
              type="checkbox"
              disabled={!supportsIgnoreSslErrors}
              checked={supportsIgnoreSslErrors && network.ignoreSslErrors}
              onChange={(e) => onChangeNetwork({ ...network, ignoreSslErrors: e.target.checked })}
              className="h-4 w-4 accent-sky-500"
            />
          </label>
        </div>
      )}
    </div>
  );
};
