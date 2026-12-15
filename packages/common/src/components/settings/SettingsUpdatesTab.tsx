import React, { useState } from 'react';
import { AlertTriangle, Check, Info, RefreshCw } from 'lucide-react';
import type { DesktopUpdaterAdapter, DesktopUpdaterStatusSnapshot } from '../../types/platform';

export interface SettingsUpdatesTabProps {
  desktopUpdater: DesktopUpdaterAdapter;
  appVersionBadge: string | null;
  autoUpdateEnabled: boolean;
  updaterSnapshot: DesktopUpdaterStatusSnapshot;
  onAutoUpdateChange: (enabled: boolean) => void;
  onOpenExternalUrl?: (url: string) => Promise<void>;
}

interface UpdateFeedback {
  kind: 'info' | 'success' | 'error';
  text: string;
}

const ACTIVE_PHASES = new Set<DesktopUpdaterStatusSnapshot['phase']>([
  'available',
  'downloading',
  'ready',
  'installing',
  'download_error',
  'error',
]);

/**
 * Desktop-only Updates tab in Settings with automatic update preference,
 * manual update checks, live download progress, and inline update actions.
 */
export const SettingsUpdatesTab: React.FC<SettingsUpdatesTabProps> = ({
  desktopUpdater,
  appVersionBadge,
  autoUpdateEnabled,
  updaterSnapshot,
  onAutoUpdateChange,
  onOpenExternalUrl,
}) => {
  const [isCheckingUpdates, setIsCheckingUpdates] = useState(false);
  const [isRunningAction, setIsRunningAction] = useState(false);
  const [feedback, setFeedback] = useState<UpdateFeedback | null>(null);

  const phase = updaterSnapshot.phase;
  const isActiveUpdatePhase = ACTIVE_PHASES.has(phase);
  const versionSuffix = updaterSnapshot.version ? ` v${updaterSnapshot.version}` : '';
  const progress =
    typeof updaterSnapshot.progress === 'number' && Number.isFinite(updaterSnapshot.progress)
      ? Math.max(0, Math.min(100, Math.round(updaterSnapshot.progress)))
      : 0;
  const releaseUrl = updaterSnapshot.releaseUrl || null;

  const handleToggleAutoUpdate = (nextEnabled: boolean) => {
    desktopUpdater.setAutoUpdateEnabled(nextEnabled);
    onAutoUpdateChange(nextEnabled);
    setFeedback(null);
  };

  const runUpdaterAction = async (
    action: (() => Promise<void>) | undefined,
    fallbackError: string,
    afterFeedback?: UpdateFeedback,
  ) => {
    if (!action || isRunningAction) return;
    setIsRunningAction(true);
    setFeedback(null);
    try {
      await action();
      if (afterFeedback) {
        setFeedback(afterFeedback);
      }
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error && err.message ? err.message : fallbackError,
      });
    } finally {
      setIsRunningAction(false);
    }
  };

  const handleCheckForUpdates = async () => {
    if (isCheckingUpdates || isRunningAction) return;
    setIsCheckingUpdates(true);
    setFeedback(null);
    try {
      const result = await desktopUpdater.checkForUpdates();
      if (result.status === 'up_to_date') {
        setFeedback({
          kind: 'success',
          text: `You are running the latest version${appVersionBadge ? ` (${appVersionBadge})` : ''}.`,
        });
      } else if (result.status === 'error') {
        setFeedback({
          kind: 'error',
          text: result.message || 'Could not check for updates.',
        });
      }
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error && err.message ? err.message : 'Could not check for updates.',
      });
    } finally {
      setIsCheckingUpdates(false);
    }
  };

  const handleOpenRelease = async () => {
    if (!releaseUrl || !onOpenExternalUrl || isRunningAction) return;
    await runUpdaterAction(
      () => onOpenExternalUrl(releaseUrl),
      'Could not open the release page. Please try again.',
    );
  };

  const isErrorPhase = phase === 'download_error' || phase === 'error';
  const isReadyPhase = phase === 'ready';
  const showFeedbackBanner = Boolean(feedback && (!isActiveUpdatePhase || feedback.kind === 'error'));

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3 rounded-xl border border-line bg-element/40 p-3 text-xs text-tx-secondary">
        <div className="flex items-start gap-2">
          <Info className="h-4 w-4 text-sky-500 shrink-0 mt-0.5" />
          <div>
            <div className="font-medium text-tx-primary">
              Desktop Application Updates (Local Only)
            </div>
            <p className="text-[11px] text-tx-muted mt-0.5 leading-relaxed">
              Control how AirREST Desktop checks for, downloads, and applies updates on this device. Saved locally and never synced to Cloud.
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
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-0.5 max-w-md">
            <span id="auto-update-toggle-label" className="font-semibold text-tx-primary block">
              Automatic Updates
            </span>
            <p className="text-[11px] text-tx-muted leading-relaxed">
              {autoUpdateEnabled
                ? 'Enabled: AirREST automatically downloads updates in the background and installs them on restart or window close.'
                : 'Disabled: AirREST still checks for new versions at startup and asks before downloading (Download, Later, or Skip this version).'}
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={autoUpdateEnabled}
              aria-labelledby="auto-update-toggle-label"
              onClick={() => handleToggleAutoUpdate(!autoUpdateEnabled)}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                autoUpdateEnabled
                  ? 'border-sky-500 bg-sky-600'
                  : 'border-line-strong bg-element'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${
                  autoUpdateEnabled ? 'translate-x-4' : 'translate-x-0.5'
                }`}
              />
            </button>
            <span className="text-tx-secondary font-medium w-7">
              {autoUpdateEnabled ? 'On' : 'Off'}
            </span>
          </div>
        </div>

        <div className="border-t border-line pt-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 max-w-md">
            <span className="font-semibold text-tx-primary block">
              Manual Update Check
            </span>
            <p className="text-[11px] text-tx-muted">
              Check immediately for the latest Desktop release (includes any previously skipped version).
            </p>
          </div>
          <button
            type="button"
            disabled={
              isCheckingUpdates ||
              isRunningAction ||
              phase === 'checking' ||
              phase === 'downloading' ||
              phase === 'installing'
            }
            onClick={() => void handleCheckForUpdates()}
            className="inline-flex min-w-[148px] items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-tx-primary hover:bg-hover disabled:bg-element disabled:text-tx-muted disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-sky-500 ${
                isCheckingUpdates || phase === 'checking' ? 'animate-spin' : ''
              }`}
            />
            <span>
              {isCheckingUpdates || phase === 'checking'
                ? 'Checking...'
                : 'Check for Updates'}
            </span>
          </button>
        </div>

        {isActiveUpdatePhase && (
          <div
            className={`rounded-lg border px-3 py-2.5 text-xs ${
              isErrorPhase
                ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                : isReadyPhase
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300'
            }`}
          >
            <div className="flex items-start gap-2">
              {isErrorPhase ? (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              ) : isReadyPhase ? (
                <Check className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              ) : (
                <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              )}

              <div className="flex-1 min-w-0 space-y-2">
                <p className="leading-relaxed">
                  {phase === 'available'
                    ? `Update${versionSuffix} is available to download.`
                    : phase === 'downloading'
                      ? `Downloading update${versionSuffix}...${progress > 0 ? ` (${progress}%)` : ''}`
                      : phase === 'ready'
                        ? `Update${versionSuffix} is downloaded and ready to install. Restart now or continue working.`
                        : phase === 'installing'
                          ? `Installing update${versionSuffix} and restarting application...`
                          : phase === 'download_error'
                            ? 'Could not download or verify the update. You can retry or download it manually.'
                            : 'Could not apply the update. You can retry when ready.'}
                </p>

                {phase === 'downloading' && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-sky-500/20">
                    <div
                      className="h-full bg-sky-500 transition-all duration-200"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                )}

                {phase === 'available' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isRunningAction}
                      onClick={() =>
                        void runUpdaterAction(
                          desktopUpdater.downloadUpdate,
                          'Could not start update download.',
                        )
                      }
                      className="rounded-lg bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-medium text-white shadow-sm disabled:opacity-50 transition cursor-pointer"
                    >
                      Download
                    </button>
                    {releaseUrl && onOpenExternalUrl && (
                      <button
                        type="button"
                        disabled={isRunningAction}
                        onClick={() => void handleOpenRelease()}
                        className="px-2 py-1.5 text-xs font-medium text-sky-600 dark:text-sky-300 hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        View changelog
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isRunningAction}
                      onClick={() =>
                        void runUpdaterAction(
                          desktopUpdater.dismissUpdate,
                          'Could not dismiss update prompt.',
                          { kind: 'info', text: 'Update deferred for this session.' },
                        )
                      }
                      className="rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-tx-secondary hover:bg-hover disabled:opacity-50 transition cursor-pointer"
                    >
                      Later
                    </button>
                    <button
                      type="button"
                      disabled={isRunningAction}
                      onClick={() =>
                        void runUpdaterAction(
                          desktopUpdater.skipVersion,
                          'Could not skip this version.',
                          {
                            kind: 'info',
                            text: `Skipped${versionSuffix} for automatic checks. Run Check for Updates anytime to install it.`,
                          },
                        )
                      }
                      className="px-2 py-1.5 text-xs font-medium text-tx-muted hover:text-tx-primary disabled:opacity-50 transition cursor-pointer"
                    >
                      Skip this version
                    </button>
                  </div>
                )}

                {phase === 'ready' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isRunningAction}
                      onClick={() =>
                        void runUpdaterAction(
                          desktopUpdater.restartToUpdate,
                          'Could not restart to apply the update.',
                        )
                      }
                      className="rounded-lg bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-medium text-white shadow-sm disabled:opacity-50 transition cursor-pointer"
                    >
                      Restart Now
                    </button>
                    {releaseUrl && onOpenExternalUrl && (
                      <button
                        type="button"
                        disabled={isRunningAction}
                        onClick={() => void handleOpenRelease()}
                        className="px-2 py-1.5 text-xs font-medium text-sky-600 dark:text-sky-300 hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        View changelog
                      </button>
                    )}
                    {!updaterSnapshot.bannerDismissed && (
                      <button
                        type="button"
                        disabled={isRunningAction}
                        onClick={() =>
                          void runUpdaterAction(
                            desktopUpdater.dismissUpdate,
                            'Could not dismiss update banner.',
                          )
                        }
                        className="rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-tx-secondary hover:bg-hover disabled:opacity-50 transition cursor-pointer"
                      >
                        Later
                      </button>
                    )}
                  </div>
                )}

                {phase === 'download_error' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isRunningAction}
                      onClick={() =>
                        void runUpdaterAction(
                          desktopUpdater.retryDownload,
                          'Could not retry update download.',
                        )
                      }
                      className="rounded-lg bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-medium text-white shadow-sm disabled:opacity-50 transition cursor-pointer"
                    >
                      Retry download
                    </button>
                    {releaseUrl && onOpenExternalUrl && (
                      <button
                        type="button"
                        disabled={isRunningAction}
                        onClick={() => void handleOpenRelease()}
                        className="px-2 py-1.5 text-xs font-medium text-sky-600 dark:text-sky-300 hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        Open release
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isRunningAction}
                      onClick={() =>
                        void runUpdaterAction(
                          desktopUpdater.dismissUpdate,
                          'Could not dismiss update error.',
                        )
                      }
                      className="rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-tx-secondary hover:bg-hover disabled:opacity-50 transition cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                {phase === 'error' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isRunningAction}
                      onClick={() =>
                        void runUpdaterAction(
                          desktopUpdater.restartToUpdate,
                          'Could not restart to apply the update.',
                        )
                      }
                      className="rounded-lg bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-medium text-white shadow-sm disabled:opacity-50 transition cursor-pointer"
                    >
                      Retry restart
                    </button>
                    {releaseUrl && onOpenExternalUrl && (
                      <button
                        type="button"
                        disabled={isRunningAction}
                        onClick={() => void handleOpenRelease()}
                        className="px-2 py-1.5 text-xs font-medium text-sky-600 dark:text-sky-300 hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        View changelog
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {showFeedbackBanner && feedback && (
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
            <span>{feedback.text}</span>
          </div>
        )}
      </div>
    </div>
  );
};
