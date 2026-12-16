import React, { useEffect, useRef, useState } from 'react';
import type { AndroidManualUpdateCheckResult } from '@airrest/common/platform';
import { t } from '@airrest/common/i18n';
import {
  CHECK_INTERVAL_MS,
  DISMISSED_VERSION_KEY,
  RELEASE_CACHE_KEY,
  isNewerVersion,
  nativeAndroidUpdater,
  parseRelease,
  parseSelfHostedRelease,
  readCachedRelease,
  updateError,
  type AndroidRelease,
} from '../androidUpdater';
import {
  publishAndroidUpdaterStatus,
  registerAndroidUpdateActionHandlers,
} from '../androidUpdaterBridge';

function clearStorageKey(key: string) {
  try {
    localStorage.removeItem?.(key);
  } catch {
    // Storage removal may be unavailable in restricted environments.
  }
}

async function downloadRelease(targetRelease: AndroidRelease): Promise<{ message: string }> {
  const result = await nativeAndroidUpdater.download(targetRelease);
  return {
    message:
      result.target === 'apk'
        ? t('updates.android.feedback.openedApk')
        : t('updates.android.feedback.noMatchingApk'),
  };
}

async function browseRelease(targetRelease: AndroidRelease): Promise<{ message: string }> {
  await nativeAndroidUpdater.browse(targetRelease);
  return {
    message: t('updates.android.feedback.openedReleasePage'),
  };
}

export function AndroidUpdateBanner({
  repo,
  endpoint,
  currentVersion = typeof __AIRREST_VERSION__ !== 'undefined' ? __AIRREST_VERSION__ : '0.0.0',
}: {
  repo?: string;
  endpoint?: string;
  currentVersion?: string;
}) {
  const [release, setRelease] = useState<AndroidRelease | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const busyRef = useRef(false);
  const releaseRef = useRef<AndroidRelease | null>(null);

  const activeEndpoint = endpoint?.trim() || undefined;
  const activeRepo = !activeEndpoint ? (repo?.trim() || undefined) : undefined;
  const sourceKey = activeEndpoint ?? activeRepo ?? '';
  const sourceMode: 'endpoint' | 'github' = activeEndpoint ? 'endpoint' : 'github';

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    const startupAbort = new AbortController();
    const manualAborts = new Set<AbortController>();
    const startupTimeout = setTimeout(() => startupAbort.abort(), 6000);

    const publishAvailableOrIdle = (
      candidate: AndroidRelease | null,
      idlePhase: 'idle' | 'up_to_date' = 'idle',
    ) => {
      if (candidate && isNewerVersion(candidate.tag_name, currentVersion)) {
        publishAndroidUpdaterStatus({
          phase: 'available',
          version: candidate.tag_name,
          releaseUrl: candidate.html_url,
        });
      } else {
        publishAndroidUpdaterStatus({ phase: idlePhase });
      }
    };

    const showRelease = (candidate: AndroidRelease, options: { manual?: boolean } = {}) => {
      if (!mounted) return false;
      const newer = isNewerVersion(candidate.tag_name, currentVersion);
      const nextRelease = newer ? candidate : null;
      releaseRef.current = nextRelease;
      setRelease(nextRelease);
      if (options.manual && newer) {
        clearStorageKey(DISMISSED_VERSION_KEY);
        setDismissed(false);
      } else {
        setDismissed(localStorage.getItem(DISMISSED_VERSION_KEY) === candidate.tag_name);
      }
      publishAvailableOrIdle(nextRelease, options.manual ? 'up_to_date' : 'idle');
      return newer;
    };

    const fetchAndApply = async (
      signal: AbortSignal,
      options: { manual: boolean },
    ): Promise<AndroidManualUpdateCheckResult> => {
      if (!sourceKey) {
        return { status: 'error', message: t('updates.android.sourceNotConfigured') };
      }

      if (sourceMode === 'endpoint' && activeEndpoint) {
        const response = await fetch(activeEndpoint, {
          signal,
          headers: { Accept: 'application/json' },
        });
        if (!response.ok) {
          if (options.manual) {
            return {
              status: 'error',
              message: t('updates.android.errors.httpCheckFailed', { status: response.status }),
            };
          }
          return { status: 'up_to_date' };
        }
        const parsed = parseSelfHostedRelease(await response.json());
        if (!mounted) return { status: 'up_to_date' };
        if (!parsed) {
          return options.manual
            ? { status: 'error', message: t('updates.android.errors.invalidManifest') }
            : { status: 'up_to_date' };
        }
        if (parsed.kind === 'empty') {
          releaseRef.current = null;
          setRelease(null);
          setDismissed(false);
          clearStorageKey(RELEASE_CACHE_KEY);
          publishAndroidUpdaterStatus({ phase: options.manual ? 'up_to_date' : 'idle' });
          return { status: 'up_to_date' };
        }
        const newer = showRelease(parsed.release, { manual: options.manual });
        localStorage.setItem(
          RELEASE_CACHE_KEY,
          JSON.stringify({ sourceKey, checkedAt: Date.now(), release: parsed.release }),
        );
        return newer
          ? { status: 'available', version: parsed.release.tag_name }
          : { status: 'up_to_date' };
      }

      const response = await fetch(`https://api.github.com/repos/${activeRepo}/releases/latest`, {
        signal,
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!response.ok) {
        // Offline/rate-limited startup checks leave the cached update available.
        return options.manual
          ? {
              status: 'error',
              message: t('updates.android.errors.httpCheckFailed', { status: response.status }),
            }
          : { status: 'up_to_date' };
      }
      const candidate = parseRelease(await response.json());
      if (!mounted) return { status: 'up_to_date' };
      if (!candidate) {
        return options.manual
          ? { status: 'error', message: t('updates.android.errors.noValidApkMetadata') }
          : { status: 'up_to_date' };
      }
      const newer = showRelease(candidate, { manual: options.manual });
      localStorage.setItem(
        RELEASE_CACHE_KEY,
        JSON.stringify({ repo: activeRepo, sourceKey, checkedAt: Date.now(), release: candidate }),
      );
      return newer
        ? { status: 'available', version: candidate.tag_name }
        : { status: 'up_to_date' };
    };

    const unregister = registerAndroidUpdateActionHandlers({
      checkForUpdates: async () => {
        if (!sourceKey) {
          return { status: 'error', message: t('updates.android.sourceNotConfigured') };
        }
        const abort = new AbortController();
        manualAborts.add(abort);
        const timeout = setTimeout(() => abort.abort(), 6000);
        publishAndroidUpdaterStatus({
          phase: 'checking',
          version: releaseRef.current?.tag_name,
          releaseUrl: releaseRef.current?.html_url,
        });
        try {
          const result = await fetchAndApply(abort.signal, { manual: true });
          if (result.status === 'error' && mounted) {
            publishAndroidUpdaterStatus({
              phase: releaseRef.current ? 'available' : 'error',
              version: releaseRef.current?.tag_name,
              releaseUrl: releaseRef.current?.html_url,
              message: result.message ?? null,
            });
          }
          return result;
        } catch (error) {
          const errMessage = abort.signal.aborted
            ? t('updates.android.errors.timeout')
            : updateError(error);
          if (mounted) {
            publishAndroidUpdaterStatus({
              phase: releaseRef.current ? 'available' : 'error',
              version: releaseRef.current?.tag_name,
              releaseUrl: releaseRef.current?.html_url,
              message: errMessage,
            });
          }
          return { status: 'error', message: errMessage };
        } finally {
          clearTimeout(timeout);
          manualAborts.delete(abort);
        }
      },
      downloadUpdate: async () => {
        if (!releaseRef.current) {
          throw new Error(t('updates.android.errors.noAvailableUpdate'));
        }
        return downloadRelease(releaseRef.current);
      },
      openReleasePage: async () => {
        if (!releaseRef.current) {
          throw new Error(t('updates.android.errors.noAvailableUpdate'));
        }
        return browseRelease(releaseRef.current);
      },
    });

    async function startupCheck() {
      if (!sourceKey) return;
      try {
        const cached = readCachedRelease(localStorage.getItem(RELEASE_CACHE_KEY), sourceKey, sourceMode);
        if (cached) {
          showRelease(cached.release);
          const age = Date.now() - cached.checkedAt;
          if (age >= 0 && age < CHECK_INTERVAL_MS) return;
        }
        await fetchAndApply(startupAbort.signal, { manual: false });
      } catch (error) {
        if (mounted && !startupAbort.signal.aborted) {
          // Keep the cached release visible; a failed background check must not disrupt the app.
          setMessage(
            t('updates.android.errors.backgroundCheckFailed', { reason: updateError(error) }),
          );
        }
      } finally {
        clearTimeout(startupTimeout);
      }
    }

    void startupCheck();
    return () => {
      mounted = false;
      startupAbort.abort();
      for (const abort of manualAborts) {
        abort.abort();
      }
      manualAborts.clear();
      clearTimeout(startupTimeout);
      unregister();
    };
  }, [sourceKey, sourceMode, activeEndpoint, activeRepo, currentVersion]);

  if (!release || dismissed) return null;

  async function runAction(action: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch (error) {
      if (mountedRef.current) {
        setMessage(updateError(error));
      }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) {
        setBusy(false);
      }
    }
  }

  function downloadInBrowser() {
    if (!release) return;
    void runAction(async () => {
      const result = await downloadRelease(release);
      if (!mountedRef.current) return;
      setMessage(result.message);
    });
  }

  function openReleasePage() {
    if (!release) return;
    void runAction(async () => {
      const result = await browseRelease(release);
      if (!mountedRef.current) return;
      setMessage(result.message);
    });
  }

  function dismiss() {
    if (release) localStorage.setItem(DISMISSED_VERSION_KEY, release.tag_name);
    setDismissed(true);
  }

  const buttonClass = 'rounded bg-cyan-600 px-2.5 py-1 font-medium text-white hover:bg-cyan-500 disabled:opacity-50';
  return (
    <aside
      role="status"
      aria-live="polite"
      className="sticky top-0 z-50 border-b border-cyan-800/40 bg-gradient-to-r from-cyan-950 via-slate-900 to-indigo-950 px-3 py-2 text-xs text-slate-100 shadow-md"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="font-semibold text-cyan-300">AirREST {release.tag_name}</span>
          <span className="ml-2">{t('updates.android.banner.available')}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={buttonClass} disabled={busy} onClick={downloadInBrowser}>
            {busy ? t('updates.android.actions.opening') : t('updates.android.actions.downloadApk')}
          </button>
          <button type="button" disabled={busy} onClick={openReleasePage} className="px-2 py-1 underline disabled:opacity-50">
            {t('updates.android.actions.releasePage')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={dismiss}
            aria-label={t('updates.android.banner.closeLabel')}
            className="px-2 py-1 disabled:opacity-50"
          >
            ✕
          </button>
        </div>
      </div>
      {message && <p className="mt-1 break-words text-amber-200">{message}</p>}
    </aside>
  );
}
