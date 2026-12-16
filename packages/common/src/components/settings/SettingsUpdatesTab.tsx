import React, { useState } from 'react';
import { AlertTriangle, Check, Info, RefreshCw } from 'lucide-react';
import { t } from '../../i18n';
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
      setIsCheckingUpdates(false);
    }
  };

  const handleOpenRelease = async () => {
    if (!releaseUrl || !onOpenExternalUrl || isRunningAction) return;
    await runUpdaterAction(
      () => onOpenExternalUrl(releaseUrl),
      t('updates.desktop.errors.openReleaseFailed'),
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
              {t('updates.desktop.title')}
            </div>
            <p className="text-[11px] text-tx-muted mt-0.5 leading-relaxed">
              {t('updates.desktop.subtitle')}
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
              {t('updates.desktop.autoToggle.label')}
            </span>
            <p className="text-[11px] text-tx-muted leading-relaxed">
              {autoUpdateEnabled
                ? t('updates.desktop.autoToggle.enabledHelp')
                : t('updates.desktop.autoToggle.disabledHelp')}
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
              {autoUpdateEnabled
                ? t('updates.desktop.autoToggle.on')
                : t('updates.desktop.autoToggle.off')}
            </span>
          </div>
        </div>

        <div className="border-t border-line pt-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 max-w-md">
            <span className="font-semibold text-tx-primary block">
              {t('updates.desktop.manualCheck.label')}
            </span>
            <p className="text-[11px] text-tx-muted">
              {t('updates.desktop.manualCheck.help')}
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
                ? t('updates.common.checking')
                : t('updates.common.checkForUpdates')}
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
                    ? t('updates.desktop.status.available', { versionSuffix })
                    : phase === 'downloading'
                      ? t('updates.desktop.status.downloading', {
                          versionSuffix,
                          progressSuffix: progress > 0 ? ` (${progress}%)` : '',
                        })
                      : phase === 'ready'
                        ? t('updates.desktop.status.ready', { versionSuffix })
                        : phase === 'installing'
                          ? t('updates.desktop.status.installing', { versionSuffix })
                          : phase === 'download_error'
                            ? t('updates.desktop.status.downloadError')
                            : t('updates.desktop.status.applyError')}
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
                          t('updates.desktop.errors.downloadStartFailed'),
                        )
                      }
                      className="rounded-lg bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-medium text-white shadow-sm disabled:opacity-50 transition cursor-pointer"
                    >
                      {t('updates.desktop.actions.download')}
                    </button>
                    {releaseUrl && onOpenExternalUrl && (
                      <button
                        type="button"
                        disabled={isRunningAction}
                        onClick={() => void handleOpenRelease()}
                        className="px-2 py-1.5 text-xs font-medium text-sky-600 dark:text-sky-300 hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        {t('updates.desktop.actions.viewChangelog')}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isRunningAction}
                      onClick={() =>
                        void runUpdaterAction(
                          desktopUpdater.dismissUpdate,
                          t('updates.desktop.errors.dismissFailed'),
                          { kind: 'info', text: t('updates.desktop.status.deferred') },
                        )
                      }
                      className="rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-tx-secondary hover:bg-hover disabled:opacity-50 transition cursor-pointer"
                    >
                      {t('updates.desktop.actions.later')}
                    </button>
                    <button
                      type="button"
                      disabled={isRunningAction}
                      onClick={() =>
                        void runUpdaterAction(
                          desktopUpdater.skipVersion,
                          t('updates.desktop.errors.skipFailed'),
                          {
                            kind: 'info',
                            text: t('updates.desktop.status.skipped', { versionSuffix }),
                          },
                        )
                      }
                      className="px-2 py-1.5 text-xs font-medium text-tx-muted hover:text-tx-primary disabled:opacity-50 transition cursor-pointer"
                    >
                      {t('updates.desktop.actions.skipVersion')}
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
                          t('updates.desktop.errors.restartFailed'),
                        )
                      }
                      className="rounded-lg bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-medium text-white shadow-sm disabled:opacity-50 transition cursor-pointer"
                    >
                      {t('updates.desktop.actions.restartNow')}
                    </button>
                    {releaseUrl && onOpenExternalUrl && (
                      <button
                        type="button"
                        disabled={isRunningAction}
                        onClick={() => void handleOpenRelease()}
                        className="px-2 py-1.5 text-xs font-medium text-sky-600 dark:text-sky-300 hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        {t('updates.desktop.actions.viewChangelog')}
                      </button>
                    )}
                    {!updaterSnapshot.bannerDismissed && (
                      <button
                        type="button"
                        disabled={isRunningAction}
                        onClick={() =>
                          void runUpdaterAction(
                            desktopUpdater.dismissUpdate,
                            t('updates.desktop.errors.dismissBannerFailed'),
                          )
                        }
                        className="rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-tx-secondary hover:bg-hover disabled:opacity-50 transition cursor-pointer"
                      >
                        {t('updates.desktop.actions.later')}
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
                          t('updates.desktop.errors.retryDownloadFailed'),
                        )
                      }
                      className="rounded-lg bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-medium text-white shadow-sm disabled:opacity-50 transition cursor-pointer"
                    >
                      {t('updates.desktop.actions.retryDownload')}
                    </button>
                    {releaseUrl && onOpenExternalUrl && (
                      <button
                        type="button"
                        disabled={isRunningAction}
                        onClick={() => void handleOpenRelease()}
                        className="px-2 py-1.5 text-xs font-medium text-sky-600 dark:text-sky-300 hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        {t('updates.desktop.actions.openRelease')}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isRunningAction}
                      onClick={() =>
                        void runUpdaterAction(
                          desktopUpdater.dismissUpdate,
                          t('updates.desktop.errors.dismissErrorFailed'),
                        )
                      }
                      className="rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-tx-secondary hover:bg-hover disabled:opacity-50 transition cursor-pointer"
                    >
                      {t('updates.desktop.actions.dismiss')}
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
                          t('updates.desktop.errors.restartFailed'),
                        )
                      }
                      className="rounded-lg bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-medium text-white shadow-sm disabled:opacity-50 transition cursor-pointer"
                    >
                      {t('updates.desktop.actions.retryRestart')}
                    </button>
                    {releaseUrl && onOpenExternalUrl && (
                      <button
                        type="button"
                        disabled={isRunningAction}
                        onClick={() => void handleOpenRelease()}
                        className="px-2 py-1.5 text-xs font-medium text-sky-600 dark:text-sky-300 hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        {t('updates.desktop.actions.viewChangelog')}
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
