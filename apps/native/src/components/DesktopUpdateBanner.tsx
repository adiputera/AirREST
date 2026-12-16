import React, { useEffect, useState, useRef } from 'react';
import { check, type Update, type DownloadEvent } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { openUrl } from '@tauri-apps/plugin-opener';
import { t } from '@airrest/common/i18n';
import {
  clearSkippedUpdateVersion,
  dismissInstalledUpdate,
  isUpdateVersionSkipped,
  readAutoUpdateEnabled,
  readInstalledUpdate,
  readReleaseUrl,
  reconcileInstalledUpdate,
  rememberPendingUpdate,
  skipUpdateVersion,
  type DesktopUpdateRelease,
  type UpdateStorage,
} from '../desktopUpdateState';
import {
  publishDesktopUpdaterStatus,
  registerDesktopUpdateActionHandlers,
  subscribeDesktopAutoUpdateChange,
} from '../desktopUpdaterBridge';
import { nativeDistributionConfig } from '../distributionConfig';

export type UpdateState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'installing'
  | 'dismissed'
  | 'download_error'
  | 'error';

export interface CheckForUpdateOptions {
  autoDownload?: boolean;
  shouldSkipVersion?: (version: string) => boolean;
}

export type ControllerCheckResult =
  | { status: 'up_to_date' }
  | { status: 'skipped'; version: string }
  | { status: 'available'; version: string }
  | { status: 'ready'; version: string }
  | { status: 'download_error'; version: string; message: string }
  | { status: 'error'; message: string }
  | { status: 'cancelled' };

export type DesktopPlatform = 'macos' | 'windows' | 'linux';

/**
 * Detects the host desktop OS from a user-agent string.
 */
export function detectDesktopPlatform(userAgent: string): DesktopPlatform {
  const ua = userAgent.toLowerCase();
  if (ua.includes('windows')) return 'windows';
  if (ua.includes('macintosh') || ua.includes('mac os')) return 'macos';
  return 'linux';
}

export interface UpdaterControllerDeps {
  platform: DesktopPlatform;
  checkUpdate: () => Promise<Update | null>;
  relaunchApp: () => Promise<void>;
  allowedReleaseOrigins?: readonly string[];
  onStateChange: (state: UpdateState) => void;
  onVersionChange: (version: string) => void;
  onProgressChange: (percent: number) => void;
  onReleaseChange?: (release: { version: string; releaseUrl: string | null }) => void;
  onInstallStarting?: (release: DesktopUpdateRelease) => boolean | void;
}

/**
 * Core OS-aware update lifecycle controller.
 * - macOS: Downloads in background, then immediately stages to disk (`install()`) silently.
 * - Windows & Linux: Downloads in background (`download()`) without interrupting the user;
 *   applies installation either when user clicks "Restart Now" or when window closes.
 */
export function createUpdaterController(deps: UpdaterControllerDeps) {
  let currentUpdate: Update | null = null;
  let isReady = false;
  let isInstalledOnDisk = false;
  let isInstalling = false;
  let isDisposed = false;
  let isInstallationRecorded = false;
  let updateRelease: { version: string; releaseUrl: string | null } | null = null;

  const rememberInstallation = () => {
    if (!isInstallationRecorded && updateRelease?.releaseUrl) {
      const persisted = deps.onInstallStarting?.({ version: updateRelease.version, releaseUrl: updateRelease.releaseUrl });
      isInstallationRecorded = persisted !== false;
    }
  };

  const trackProgress = () => {
    let downloaded = 0;
    let contentLength = 0;
    return (event: DownloadEvent) => {
      if (isDisposed) return;
      if (event.event === 'Started') {
        contentLength = event.data.contentLength ?? 0;
      } else if (event.event === 'Progress') {
        downloaded += event.data.chunkLength;
        if (contentLength > 0) {
          deps.onProgressChange(Math.min(100, Math.round((downloaded / contentLength) * 100)));
        }
      }
    };
  };

  const downloadCurrentUpdate = async (): Promise<boolean> => {
    if (isDisposed || !currentUpdate) return false;
    const activeUpdate = currentUpdate;
    deps.onStateChange('downloading');

    try {
      await activeUpdate.download(trackProgress());
    } catch (err) {
      console.error('Failed to download or verify update:', err);
      if (currentUpdate === activeUpdate) {
        currentUpdate = null;
      }
      await activeUpdate.close().catch(() => {});
      if (!isDisposed) {
        deps.onProgressChange(0);
        deps.onStateChange('download_error');
      }
      return false;
    }

    if (isDisposed) {
      if (currentUpdate === activeUpdate) {
        currentUpdate = null;
      }
      await activeUpdate.close().catch(() => {});
      return false;
    }

    if (deps.platform === 'macos') {
      // On macOS, atomic bundle replacement in /Applications is silent and non-disruptive.
      try {
        rememberInstallation();
        await activeUpdate.install();
        isInstalledOnDisk = true;
      } catch (err) {
        console.warn('macOS background staging deferred until explicit restart:', err);
      }
    }

    if (isDisposed) return false;
    isReady = true;
    deps.onStateChange('ready');
    return true;
  };

  const checkForUpdate = async (options: CheckForUpdateOptions = {}): Promise<ControllerCheckResult> => {
    if (isDisposed) return { status: 'cancelled' };
    try {
      if (currentUpdate && !isInstalledOnDisk && !isInstalling) {
        const previous = currentUpdate;
        currentUpdate = null;
        isReady = false;
        await previous.close().catch(() => {});
      }

      deps.onStateChange('checking');
      const update = await deps.checkUpdate();
      if (isDisposed) {
        if (update) await update.close().catch(() => {});
        return { status: 'cancelled' };
      }
      if (!update?.available) {
        deps.onStateChange('idle');
        return { status: 'up_to_date' };
      }

      if (options.shouldSkipVersion?.(update.version)) {
        await update.close().catch(() => {});
        deps.onStateChange('idle');
        return { status: 'skipped', version: update.version };
      }

      currentUpdate = update;
      isReady = false;
      isInstalledOnDisk = false;
      isInstallationRecorded = false;
      deps.onVersionChange(update.version);
      updateRelease = { version: update.version, releaseUrl: readReleaseUrl(update.rawJson, deps.allowedReleaseOrigins) };
      deps.onReleaseChange?.(updateRelease);

      if (options.autoDownload === false) {
        deps.onStateChange('available');
        return { status: 'available', version: update.version };
      }

      const ready = await downloadCurrentUpdate();
      if (isDisposed) return { status: 'cancelled' };
      return ready
        ? { status: 'ready', version: update.version }
        : {
            status: 'download_error',
            version: update.version,
            message: t('updates.desktop.errors.downloadVerifyFailed'),
          };
    } catch (err) {
      console.warn('Tauri auto-updater check error:', err);
      if (!isDisposed) deps.onStateChange('idle');
      const rawMessage =
        err instanceof Error
          ? err.message
          : err && typeof err === 'object' && 'message' in err
            ? String((err as { message?: unknown }).message ?? '')
            : typeof err === 'string'
              ? err
              : '';
      const message = rawMessage.trim() || t('updates.common.checkFailed');
      return { status: 'error', message };
    }
  };

  return {
    checkForUpdate,

    async start(): Promise<boolean> {
      const result = await checkForUpdate({ autoDownload: true });
      return result.status === 'ready';
    },

    async downloadAvailable(): Promise<boolean> {
      if (isDisposed || !currentUpdate || isReady || isInstalling) return false;
      return downloadCurrentUpdate();
    },

    async dismissPrompt(): Promise<void> {
      if (isReady) {
        if (!isDisposed) {
          deps.onStateChange('dismissed');
        }
        return;
      }
      if (currentUpdate && !isInstalledOnDisk && !isInstalling) {
        const toClose = currentUpdate;
        currentUpdate = null;
        await toClose.close().catch(() => {});
      }
      if (!isDisposed) {
        deps.onStateChange('dismissed');
      }
    },

    hasReadyUpdate(): boolean {
      return isReady;
    },

    async applyAndRestart(): Promise<void> {
      if (!isReady || isInstalling || !currentUpdate) return;
      isInstalling = true;
      isReady = false;
      deps.onStateChange('installing');

      try {
        rememberInstallation();
        if (deps.platform === 'windows') {
          // On Windows, install({ restartAfterInstall: true }) launches passive installer & restarts
          await currentUpdate.install({ restartAfterInstall: true });
        } else {
          // On macOS and Linux (.AppImage / .deb / .rpm), stage/install then relaunch
          if (!isInstalledOnDisk) {
            await currentUpdate.install();
            isInstalledOnDisk = true;
          }
          await deps.relaunchApp();
        }
      } catch (err) {
        isInstalling = false;
        isReady = true;
        console.error('Failed to apply update / restart:', err);
        deps.onStateChange('error');
      }
    },

    async applyOnWindowClose(): Promise<void> {
      if (!isReady || isInstalling || !currentUpdate || isInstalledOnDisk) return;
      isInstalling = true;
      isReady = false;

      try {
        rememberInstallation();
        if (deps.platform === 'windows') {
          // Install on close WITHOUT relaunching the app after the user explicitly closed it
          await currentUpdate.install({ restartAfterInstall: false });
        } else {
          await currentUpdate.install();
          isInstalledOnDisk = true;
        }
      } catch (err) {
        console.error('Install on window close failed:', err);
      }
    },

    needsCloseHook(): boolean {
      return isReady && !isInstalledOnDisk;
    },

    async dispose(): Promise<void> {
      isDisposed = true;
      if (currentUpdate && !isInstalledOnDisk && !isInstalling) {
        const toClose = currentUpdate;
        currentUpdate = null;
        await toClose.close().catch(() => {});
      }
    },
  };
}

function browserStorage(): UpdateStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function getAllowedDesktopReleaseOrigins(): string[] {
  const candidates = [
    nativeDistributionConfig?.updates?.releasePageUrl,
    nativeDistributionConfig?.backend?.apiUrl,
  ];
  const origins: string[] = [];
  for (const raw of candidates) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'https:' && !origins.includes(parsed.origin)) {
        origins.push(parsed.origin);
      }
    } catch {
      // Ignore invalid origin candidate.
    }
  }
  return origins;
}

function readStartupUpdate(): DesktopUpdateRelease | null {
  const storage = browserStorage();
  if (!storage || typeof __AIRREST_VERSION__ === 'undefined') return null;
  const allowedOrigins = getAllowedDesktopReleaseOrigins();
  return (
    reconcileInstalledUpdate(__AIRREST_VERSION__, storage, allowedOrigins) ??
    readInstalledUpdate(__AIRREST_VERSION__, storage, allowedOrigins)
  );
}

export const DesktopUpdateBanner: React.FC = () => {
  const [state, setState] = useState<UpdateState>('idle');
  const [version, setVersion] = useState<string>('');
  const [progress, setProgress] = useState<number>(0);
  const [releaseUrl, setReleaseUrl] = useState<string | null>(null);
  const [installedUpdate, setInstalledUpdate] = useState<DesktopUpdateRelease | null>(readStartupUpdate);
  const [message, setMessage] = useState<string | null>(null);
  const controllerRef = useRef<ReturnType<typeof createUpdaterController> | null>(null);
  const retryDownloadRef = useRef<(() => Promise<void>) | null>(null);
  const downloadAvailableRef = useRef<(() => Promise<void>) | null>(null);
  const skipVersionRef = useRef<(() => Promise<void>) | null>(null);
  const stateRef = useRef<UpdateState>('idle');
  const versionRef = useRef<string>('');
  const progressRef = useRef<number>(0);
  const releaseUrlRef = useRef<string | null>(null);

  useEffect(() => {
    const platform = detectDesktopPlatform(
      typeof navigator !== 'undefined' ? navigator.userAgent : '',
    );

    let isMounted = true;
    let unlistenClose: (() => void) | undefined;
    const allowedOrigins = getAllowedDesktopReleaseOrigins();

    const syncBridgeStatus = (nextState: UpdateState, nextMessage?: string | null) => {
      const hasReady = Boolean(controllerRef.current?.hasReadyUpdate());
      const effectivePhase: UpdateState =
        nextState === 'dismissed' && hasReady ? 'ready' : nextState;
      publishDesktopUpdaterStatus({
        phase: effectivePhase,
        version: versionRef.current || undefined,
        progress: progressRef.current,
        releaseUrl: releaseUrlRef.current,
        bannerDismissed: nextState === 'dismissed' && hasReady,
        message: nextMessage ?? null,
      });
    };

    const detachCloseHook = () => {
      if (unlistenClose) {
        unlistenClose();
        unlistenClose = undefined;
      }
    };

    const attachCloseHookIfNeeded = async (controller: ReturnType<typeof createUpdaterController>) => {
      // On Windows & Linux (or if macOS background stage was deferred), hook window close
      if (controller.needsCloseHook() && !unlistenClose) {
        try {
          const currentWin = getCurrentWindow();
          unlistenClose = await currentWin.onCloseRequested(async () => {
            await controller.applyOnWindowClose();
          });
        } catch (err) {
          console.warn('Window close hook unavailable:', err);
        }
      }
    };

    const createController = () =>
      createUpdaterController({
        platform,
        checkUpdate: () => check(),
        relaunchApp: () => relaunch(),
        allowedReleaseOrigins: allowedOrigins,
        onStateChange: (next) => {
          stateRef.current = next;
          if (next === 'checking') {
            progressRef.current = 0;
            releaseUrlRef.current = null;
            if (isMounted) {
              setProgress(0);
              setReleaseUrl(null);
            }
          }
          if (isMounted) setState(next);
          syncBridgeStatus(next);
        },
        onVersionChange: (v) => {
          versionRef.current = v;
          if (isMounted) setVersion(v);
        },
        onProgressChange: (p) => {
          progressRef.current = p;
          if (isMounted) setProgress(p);
          if (stateRef.current === 'downloading') {
            syncBridgeStatus('downloading');
          }
        },
        onReleaseChange: (release) => {
          releaseUrlRef.current = release.releaseUrl;
          if (isMounted) setReleaseUrl(release.releaseUrl);
        },
        onInstallStarting: (release) => {
          const storage = browserStorage();
          return storage ? rememberPendingUpdate(release, storage, allowedOrigins) : false;
        },
      });

    let controller = createController();
    controllerRef.current = controller;
    let inFlightCheckPromise: Promise<ControllerCheckResult> | null = null;

    const runCheck = async (options: { autoDownload: boolean; bypassSkip: boolean }) => {
      if (!isMounted) return { status: 'cancelled' as const };
      if (isMounted) setMessage(null);
      const storage = browserStorage();
      const promise = controller.checkForUpdate({
        autoDownload: options.autoDownload,
        ...(options.bypassSkip
          ? {}
          : {
              shouldSkipVersion: (candidateVersion) => isUpdateVersionSkipped(candidateVersion, storage),
            }),
      });
      inFlightCheckPromise = promise;
      try {
        const result = await promise;
        if (!isMounted) return { status: 'cancelled' as const };
        if (result.status === 'ready') {
          await attachCloseHookIfNeeded(controller);
        }
        return result;
      } finally {
        if (inFlightCheckPromise === promise) {
          inFlightCheckPromise = null;
        }
      }
    };

    const runStart = async () => {
      const autoEnabled = readAutoUpdateEnabled(browserStorage());
      await runCheck({ autoDownload: autoEnabled, bypassSkip: false });
    };
    const handleRetryNow = async () => {
      const result = await runCheck({ autoDownload: true, bypassSkip: true });
      if (result.status === 'error') {
        throw new Error(result.message);
      }
    };
    retryDownloadRef.current = async () => {
      await handleRetryNow().catch((err) => {
        if (isMounted) {
          setMessage(err instanceof Error && err.message ? err.message : t('updates.common.checkFailed'));
        }
      });
    };

    const handleDownloadNow = async () => {
      if (!isMounted) return;
      setMessage(null);
      const storage = browserStorage();
      clearSkippedUpdateVersion(storage);
      const ready = await controller.downloadAvailable();
      if (!isMounted || !ready) return;
      await attachCloseHookIfNeeded(controller);
    };
    downloadAvailableRef.current = handleDownloadNow;

    const handleSkipCurrentVersion = async () => {
      const storage = browserStorage();
      if (storage && versionRef.current) {
        skipUpdateVersion(versionRef.current, storage);
      }
      await controller.dismissPrompt();
    };
    skipVersionRef.current = handleSkipCurrentVersion;

    const unsubscribeAutoUpdate = subscribeDesktopAutoUpdateChange((enabled) => {
      if (!isMounted) return;
      if (!enabled) {
        if (
          stateRef.current === 'checking' ||
          stateRef.current === 'downloading' ||
          (stateRef.current === 'ready' && controller.needsCloseHook())
        ) {
          detachCloseHook();
          void controller.dispose();
          controller = createController();
          controllerRef.current = controller;
          progressRef.current = 0;
          releaseUrlRef.current = null;
          stateRef.current = 'idle';
          setProgress(0);
          setReleaseUrl(null);
          setState('idle');
          syncBridgeStatus('idle');
        }
        return;
      }

      if (stateRef.current === 'available') {
        void handleDownloadNow();
      } else if (
        !controller.hasReadyUpdate() &&
        (stateRef.current === 'idle' ||
          stateRef.current === 'dismissed' ||
          stateRef.current === 'download_error')
      ) {
        void runCheck({ autoDownload: true, bypassSkip: false });
      }
    });

    const unregisterActionHandlers = registerDesktopUpdateActionHandlers({
      checkForUpdates: async () => {
        clearTimeout(timer);
        if (!isMounted) {
          return { status: 'error', message: t('updates.desktop.unavailable') };
        }
        if (stateRef.current === 'downloading') {
          return { status: 'downloading', version: versionRef.current || undefined };
        }
        if (stateRef.current === 'ready' || stateRef.current === 'installing' || controller.hasReadyUpdate()) {
          if (controller.hasReadyUpdate() && stateRef.current !== 'ready') {
            stateRef.current = 'ready';
            setState('ready');
            syncBridgeStatus('ready');
          }
          return { status: 'ready', version: versionRef.current || undefined };
        }

        const autoEnabled = readAutoUpdateEnabled(browserStorage());
        let result: ControllerCheckResult;
        if (inFlightCheckPromise) {
          const activeResult = await inFlightCheckPromise;
          if (activeResult.status === 'skipped' || activeResult.status === 'cancelled') {
            result = await runCheck({
              autoDownload: autoEnabled,
              bypassSkip: true,
            });
          } else {
            result = activeResult;
          }
        } else {
          result = await runCheck({
            autoDownload: autoEnabled,
            bypassSkip: true,
          });
        }

        if (result.status === 'ready') {
          return { status: 'ready', version: result.version };
        }
        if (result.status === 'available') {
          return { status: 'available', version: result.version };
        }
        if (result.status === 'up_to_date') {
          publishDesktopUpdaterStatus({ phase: 'up_to_date' });
          return { status: 'up_to_date' };
        }
        if (result.status === 'download_error') {
          return { status: 'error', version: result.version, message: result.message };
        }
        if (result.status === 'error') {
          publishDesktopUpdaterStatus({ phase: 'idle', message: result.message });
          return { status: 'error', message: result.message };
        }
        return { status: 'up_to_date' };
      },
      downloadUpdate: handleDownloadNow,
      retryDownload: handleRetryNow,
      restartToUpdate: async () => {
        await controller.applyAndRestart();
      },
      dismissUpdate: async () => {
        await controller.dismissPrompt();
      },
      skipVersion: handleSkipCurrentVersion,
    });

    const timer = setTimeout(() => {
      void runStart();
    }, 3500);

    return () => {
      isMounted = false;
      retryDownloadRef.current = null;
      downloadAvailableRef.current = null;
      skipVersionRef.current = null;
      clearTimeout(timer);
      unsubscribeAutoUpdate();
      unregisterActionHandlers();
      detachCloseHook();
      void controller.dispose();
    };
  }, []);

  const handleRestart = async () => {
    await controllerRef.current?.applyAndRestart();
  };

  const handleDownloadAvailable = async () => {
    await downloadAvailableRef.current?.();
  };

  const handleRetryDownload = async () => {
    await retryDownloadRef.current?.();
  };

  const handleDismiss = () => {
    void controllerRef.current?.dismissPrompt();
  };

  const handleSkipVersion = () => {
    void skipVersionRef.current?.();
  };

  const handleDismissInstalledUpdate = () => {
    const storage = browserStorage();
    if (storage && installedUpdate) dismissInstalledUpdate(installedUpdate.version, storage);
    setInstalledUpdate(null);
  };

  const handleViewChangelog = async (url: string) => {
    try {
      await openUrl(url);
    } catch {
      const hasCustomOrigins = getAllowedDesktopReleaseOrigins().length > 0;
      setMessage(
        hasCustomOrigins
          ? t('updates.desktop.errors.openReleaseFailed')
          : t('updates.desktop.errors.openGithubReleaseFailed'),
      );
    }
  };

  const isUpdateInProgress = state === 'available' || state === 'downloading' || state === 'ready' ||
    state === 'installing' || state === 'download_error' || state === 'error';
  if (!isUpdateInProgress && !installedUpdate) {
    return null;
  }

  const shownVersion = isUpdateInProgress ? version : installedUpdate?.version ?? '';
  const shownReleaseUrl = isUpdateInProgress ? releaseUrl : installedUpdate?.releaseUrl ?? null;
  const heading =
    installedUpdate && !isUpdateInProgress
      ? t('updates.desktop.banner.headingUpdated')
      : t('updates.desktop.banner.headingDefault');

  return (
    <aside
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 !h-auto !flex-none max-w-sm rounded-xl border border-sky-500/30 bg-slate-900/95 p-4 text-slate-100 shadow-2xl backdrop-blur-md transition-all animate-in fade-in slide-in-from-bottom-3 duration-300"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/10 text-sky-400">
          <svg className="h-4 w-4 animate-pulse" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
          </svg>
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-sky-400">
              {heading}
            </h4>
            <span className="text-[10px] font-mono text-slate-400 bg-slate-800 px-1.5 py-0.5 rounded">
              v{shownVersion}
            </span>
          </div>

          {state === 'available' && (
            <div className="mt-1.5">
              <p className="text-xs text-slate-300">
                {t('updates.desktop.banner.available')}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownloadAvailable()}
                  className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm hover:bg-sky-500 active:scale-95 transition-all"
                >
                  {t('updates.desktop.actions.download')}
                </button>
                {shownReleaseUrl && (
                  <button
                    type="button"
                    onClick={() => void handleViewChangelog(shownReleaseUrl)}
                    className="px-2 py-1.5 text-xs font-medium text-sky-300 hover:text-sky-200"
                  >
                    {t('updates.desktop.actions.viewChangelog')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700 active:scale-95 transition-all"
                >
                  {t('updates.desktop.actions.later')}
                </button>
                <button
                  type="button"
                  onClick={handleSkipVersion}
                  className="px-2 py-1.5 text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors"
                >
                  {t('updates.desktop.actions.skipVersion')}
                </button>
              </div>
            </div>
          )}

          {state === 'downloading' && (
            <div className="mt-1.5">
              <p className="text-xs text-slate-300">
                {t('updates.desktop.banner.downloading', {
                  progressSuffix: progress > 0 ? `(${progress}%)` : '',
                }).trim()}
              </p>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-sky-500 transition-all duration-200"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          {state === 'ready' && (
            <div className="mt-1.5">
              <p className="text-xs text-slate-300">
                {t('updates.desktop.banner.ready')}
              </p>
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRestart}
                  className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm hover:bg-sky-500 active:scale-95 transition-all"
                >
                  {t('updates.desktop.actions.restartNow')}
                </button>
                {shownReleaseUrl && (
                  <button
                    type="button"
                    onClick={() => void handleViewChangelog(shownReleaseUrl)}
                    className="px-2 py-1.5 text-xs font-medium text-sky-300 hover:text-sky-200"
                  >
                    {t('updates.desktop.actions.viewChangelog')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700 active:scale-95 transition-all"
                >
                  {t('updates.desktop.actions.later')}
                </button>
              </div>
            </div>
          )}

          {state === 'installing' && (
            <p className="mt-1.5 text-xs text-sky-300">
              {t('updates.desktop.banner.installing')}
            </p>
          )}

          {state === 'download_error' && (
            <div className="mt-1.5">
              <p className="text-xs text-amber-200">
                {t('updates.desktop.status.downloadError')}
              </p>
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleRetryDownload()}
                  className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm hover:bg-sky-500 active:scale-95 transition-all"
                >
                  {t('updates.desktop.actions.retryDownload')}
                </button>
                {shownReleaseUrl && (
                  <button
                    type="button"
                    onClick={() => void handleViewChangelog(shownReleaseUrl)}
                    className="px-2 py-1.5 text-xs font-medium text-sky-300 hover:text-sky-200"
                  >
                    {t('updates.desktop.actions.openRelease')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700 active:scale-95 transition-all"
                >
                  {t('updates.desktop.actions.dismiss')}
                </button>
              </div>
            </div>
          )}

          {state === 'error' && (
            <div className="mt-1.5">
              <p className="text-xs text-amber-200">{t('updates.desktop.status.applyError')}</p>
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRestart}
                  className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm hover:bg-sky-500 active:scale-95 transition-all"
                >
                  {t('updates.desktop.actions.retryRestart')}
                </button>
                {shownReleaseUrl && (
                  <button
                    type="button"
                    onClick={() => void handleViewChangelog(shownReleaseUrl)}
                    className="px-2 py-1.5 text-xs font-medium text-sky-300 hover:text-sky-200"
                  >
                    {t('updates.desktop.actions.viewChangelog')}
                  </button>
                )}
              </div>
            </div>
          )}

          {installedUpdate && !isUpdateInProgress && (
            <div className="mt-1.5">
              <p className="text-xs text-slate-300">{t('updates.desktop.banner.installedBody')}</p>
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleViewChangelog(installedUpdate.releaseUrl)}
                  className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm hover:bg-sky-500 active:scale-95 transition-all"
                >
                  {t('updates.desktop.actions.viewChangelog')}
                </button>
                <button
                  type="button"
                  onClick={handleDismissInstalledUpdate}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700 active:scale-95 transition-all"
                >
                  {t('updates.desktop.actions.dismiss')}
                </button>
              </div>
            </div>
          )}

          {message && <p className="mt-2 text-xs text-amber-200">{message}</p>}
        </div>
      </div>
    </aside>
  );
};
export default DesktopUpdateBanner;
