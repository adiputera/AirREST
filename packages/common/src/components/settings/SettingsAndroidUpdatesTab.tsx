import React, { useState } from 'react';
import { AlertTriangle, Check, Info, RefreshCw } from 'lucide-react';
import { t } from '../../i18n';
import type { AndroidUpdaterAdapter, AndroidUpdaterStatusSnapshot } from '../../types/platform';

export interface SettingsAndroidUpdatesTabProps {
  androidUpdater: AndroidUpdaterAdapter;
  appVersionBadge: string | null;
  updaterSnapshot: AndroidUpdaterStatusSnapshot;
}

interface AndroidUpdateFeedback {
  kind: 'info' | 'success' | 'error';
  text: string;
}

function formatVersionLabel(version?: string): string {
  if (!version) return '';
  return /^v/i.test(version) ? ` ${version}` : ` v${version}`;
}

/**
 * Android-only Updates tab in Settings for manual update checks and
 * launching the APK download or release page in the external browser.
 */
export const SettingsAndroidUpdatesTab: React.FC<SettingsAndroidUpdatesTabProps> = ({
  androidUpdater,
  appVersionBadge,
  updaterSnapshot,
}) => {
  const [isChecking, setIsChecking] = useState(false);
  const [isRunningAction, setIsRunningAction] = useState(false);
  const [feedback, setFeedback] = useState<AndroidUpdateFeedback | null>(null);

  const isAvailable = updaterSnapshot.phase === 'available';
  const isCheckingPhase = isChecking || updaterSnapshot.phase === 'checking';
  const versionLabel = formatVersionLabel(updaterSnapshot.version);

  const handleCheckForUpdates = async () => {
    if (isChecking || isRunningAction) return;
    setIsChecking(true);
    setFeedback(null);
    try {
      const result = await androidUpdater.checkForUpdates();
      if (result.status === 'up_to_date') {
        setFeedback({
          kind: 'success',
          text: appVersionBadge
            ? t('updates.common.upToDateWithVersion', { version: appVersionBadge })
            : t('updates.common.upToDate'),
        });
      } else if (result.status === 'error') {
        setFeedback({
          kind: 'error',
          text: result.message || t('updates.common.checkFailed'),
        });
      }
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error && err.message ? err.message : t('updates.common.checkFailed'),
      });
    } finally {
      setIsChecking(false);
    }
  };

  const runAction = async (
    action: () => Promise<{ message: string }>,
    fallbackError: string,
  ) => {
    if (isRunningAction || isChecking) return;
    setIsRunningAction(true);
    setFeedback(null);
    try {
      const result = await action();
      setFeedback({
        kind: 'info',
        text: result.message,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error && err.message ? err.message : fallbackError,
      });
    } finally {
      setIsRunningAction(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3 rounded-xl border border-line bg-element/40 p-3 text-xs text-tx-secondary">
        <div className="flex items-start gap-2">
          <Info className="h-4 w-4 text-sky-500 shrink-0 mt-0.5" />
          <div>
            <div className="font-medium text-tx-primary">
              {t('updates.android.title')}
            </div>
            <p className="text-[11px] text-tx-muted mt-0.5 leading-relaxed">
              {t('updates.android.subtitle')}
            </p>
          </div>
        </div>
        {appVersionBadge && (
          <span className="shrink-0 rounded-full border border-line bg-card px-2 py-0.5 font-mono text-[10px] font-semibold text-tx-secondary">
            {appVersionBadge}
          </span>
        )}
      </div>

      <div className="rounded-xl border border-line bg-surface p-3.5 space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 max-w-md">
            <span className="font-semibold text-tx-primary block">
              {t('updates.android.manualCheck.label')}
            </span>
            <p className="text-[11px] text-tx-muted">
              {t('updates.android.manualCheck.help')}
            </p>
          </div>
          <button
            type="button"
            disabled={isCheckingPhase || isRunningAction}
            onClick={() => void handleCheckForUpdates()}
            className="inline-flex min-w-[148px] items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-tx-primary hover:bg-hover disabled:bg-element disabled:text-tx-muted disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-sky-500 ${isCheckingPhase ? 'animate-spin' : ''}`}
            />
            <span>
              {isCheckingPhase ? t('updates.common.checking') : t('updates.common.checkForUpdates')}
            </span>
          </button>
        </div>

        {isAvailable && (
          <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2.5 text-xs text-sky-700 dark:text-sky-300">
            <div className="flex items-start gap-2">
              <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0 space-y-2">
                <p className="leading-relaxed">
                  {t('updates.android.status.available', { versionLabel })}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isRunningAction || isCheckingPhase}
                    onClick={() =>
                      void runAction(
                        () => androidUpdater.downloadUpdate(),
                        t('updates.android.errors.openDownloadFailed'),
                      )
                    }
                    className="rounded-lg bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-medium text-white shadow-sm disabled:opacity-50 transition cursor-pointer"
                  >
                    {isRunningAction
                      ? t('updates.android.actions.opening')
                      : t('updates.android.actions.downloadApk')}
                  </button>
                  <button
                    type="button"
                    disabled={isRunningAction || isCheckingPhase}
                    onClick={() =>
                      void runAction(
                        () => androidUpdater.openReleasePage(),
                        t('updates.android.errors.openReleasePageFailed'),
                      )
                    }
                    className="rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-tx-secondary hover:bg-hover disabled:opacity-50 transition cursor-pointer"
                  >
                    {t('updates.android.actions.releasePage')}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {feedback && (
          <div
            className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
              feedback.kind === 'error'
                ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                : feedback.kind === 'success'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300'
            }`}
          >
            {feedback.kind === 'error' ? (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            ) : feedback.kind === 'success' ? (
              <Check className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            ) : (
              <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            )}
            <span className="break-words">{feedback.text}</span>
          </div>
        )}
      </div>
    </div>
  );
};
