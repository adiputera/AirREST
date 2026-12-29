import React, { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../i18n';
import { AlertTriangle, HardDrive, Loader2, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { useAuthProvider, useBackendConfig, useProductPolicy } from '../context';
import { useStoreContext } from '../store/storeContext';
import { useApiStore } from '../store/useApiStore';
import { getCloudLockMessage } from '../workspace/sessionLease';
import {
  CHECK_SESSION_LEASE_EVENT,
  detectCloudPendingAndUnsavedChanges,
  formatHardWipeCountdown,
  getHardWipeTimerDelayMs,
  resolveHardWipeDeadlineMs,
  type HardWipeCountdownDisplay,
} from '../workspace/cloudLockSummary';
import { formatDateTimeOrFallback } from '../lib/dateFormat';
import { ConfirmModal } from './ConfirmModal';

function renderCountdownText(display: HardWipeCountdownDisplay): string {
  switch (display.key) {
    case 'dh':
      return t('account.cloudLock.countdown.dh', { days: display.days ?? 0, hours: display.hours ?? 0 });
    case 'hm':
      return t('account.cloudLock.countdown.hm', { hours: display.hours ?? 0, minutes: display.minutes ?? 0 });
    case 'h':
      return t('account.cloudLock.countdown.h', { hours: display.hours ?? 0 });
    case 'm':
      return t('account.cloudLock.countdown.m', { minutes: display.minutes ?? 0 });
    case 'ms':
      return t('account.cloudLock.countdown.ms', { minutes: display.minutes ?? 0, seconds: display.seconds ?? 0 });
    case 's':
      return t('account.cloudLock.countdown.s', { seconds: display.seconds ?? 0 });
  }
}

export const CloudLockOverlay: React.FC = () => {
  const contextStore = useStoreContext();
  const activeStore = contextStore || useApiStore;
  const productPolicy = useProductPolicy();
  const backendConfig = typeof useBackendConfig === 'function' ? useBackendConfig() : { allowCustomUrl: true };
  const authProvider = useAuthProvider();

  const cloudConfig = activeStore((state) => state.cloudConfig);
  const cloudLockState = activeStore((state) => state.cloudLockState);
  const lastOnlineVerifiedAt = activeStore((state) => state.lastOnlineVerifiedAt);
  const lastSyncedAt = activeStore((state) => state.lastSyncedAt);
  const lastKnownSessionPolicy = activeStore((state) => state.lastKnownSessionPolicy);
  const sessionPolicyStatus = activeStore((state) => state.sessionPolicyStatus);
  const workspaceMode = activeStore((state) => state.workspaceMode);
  const collections = activeStore((state) => state.collections);
  const environments = activeStore((state) => state.environments);
  const tabs = activeStore((state) => state.tabs);
  const openContainerTabs = activeStore((state) => state.openContainerTabs);
  const containerDescriptionDrafts = activeStore((state) => state.containerDescriptionDrafts);
  const containerAuthDrafts = activeStore((state) => state.containerAuthDrafts);
  const scopeCache = activeStore((state) => state.scopeCache);
  const verifyCloudSessionOnline = activeStore((state) => state.verifyCloudSessionOnline);
  const setWorkspaceMode = activeStore((state) => state.setWorkspaceMode);
  const signOutCloud = activeStore((state) => state.signOutCloud);

  const [isVerifying, setIsVerifying] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isSignOutConfirmOpen, setIsSignOutConfirmOpen] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const clearAtMs = useMemo(
    () =>
      resolveHardWipeDeadlineMs({
        lastOnlineVerifiedAt,
        lastSyncedAt,
        token: cloudConfig.token,
        refreshToken: cloudConfig.refreshToken,
        sessionKind: cloudConfig.sessionKind,
        lastKnownSessionPolicy,
        sessionPolicyStatus,
        cloudLockReason: cloudLockState?.reason,
      }),
    [
      lastOnlineVerifiedAt,
      lastSyncedAt,
      cloudConfig.token,
      cloudConfig.refreshToken,
      cloudConfig.sessionKind,
      lastKnownSessionPolicy,
      sessionPolicyStatus,
      cloudLockState?.reason,
    ],
  );

  const changeStatus = useMemo(
    () =>
      detectCloudPendingAndUnsavedChanges({
        workspaceMode,
        collections,
        environments,
        tabs,
        openContainerTabs,
        containerDescriptionDrafts,
        containerAuthDrafts,
        scopeCache,
      }),
    [
      workspaceMode,
      collections,
      environments,
      tabs,
      openContainerTabs,
      containerDescriptionDrafts,
      containerAuthDrafts,
      scopeCache,
    ],
  );

  const [remainingMs, setRemainingMs] = useState<number | null>(() =>
    clearAtMs !== null ? clearAtMs - Date.now() : null,
  );
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let didTriggerExpiry = false;
    let isCancelled = false;

    const clearTimer = () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const tick = () => {
      if (isCancelled) return;
      clearTimer();
      if (clearAtMs === null) {
        setRemainingMs(null);
        return;
      }
      const nextRemaining = clearAtMs - Date.now();
      setRemainingMs(nextRemaining);
      if (nextRemaining <= 0) {
        if (!didTriggerExpiry) {
          didTriggerExpiry = true;
          if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
            window.dispatchEvent(new CustomEvent(CHECK_SESSION_LEASE_EVENT, { detail: { store: activeStore } }));
          }
        }
        return;
      }
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        const delayMs = getHardWipeTimerDelayMs(nextRemaining);
        if (delayMs > 0) {
          timerRef.current = setTimeout(tick, delayMs);
        }
      }
    };

    tick();

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      if (document.visibilityState === 'hidden') {
        clearTimer();
      } else {
        tick();
      }
    };
    const handleWake = () => {
      tick();
    };

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('focus', handleWake);
      window.addEventListener('pageshow', handleWake);
    }

    return () => {
      isCancelled = true;
      clearTimer();
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('focus', handleWake);
        window.removeEventListener('pageshow', handleWake);
      }
    };
  }, [clearAtMs, activeStore]);

  const allowCustomServerUrl = backendConfig.allowCustomUrl !== false;
  const allowsOffline = productPolicy.workspace.offline !== false;
  const reasonMessage = getCloudLockMessage(cloudLockState?.reason);
  const lastVerifiedLabel = lastOnlineVerifiedAt
    ? formatDateTimeOrFallback(new Date(lastOnlineVerifiedAt).toISOString(), t('account.cloudLock.unknown'))
    : t('account.cloudLock.neverVerified');
  const countdown = clearAtMs !== null && remainingMs !== null ? formatHardWipeCountdown(remainingMs) : null;
  const clearAtLabel = clearAtMs !== null
    ? formatDateTimeOrFallback(new Date(clearAtMs).toISOString(), t('account.cloudLock.unknown'))
    : null;
  const countdownToneClass = countdown?.urgency === 'critical'
    ? 'text-rose-400'
    : countdown?.urgency === 'warning'
      ? 'text-amber-400'
      : 'text-tx-secondary';

  const hasChangesAtRisk = changeStatus.hasPendingSync || changeStatus.hasUnsavedChanges;
  const changesAtRiskMessage = changeStatus.hasPendingSync && changeStatus.hasUnsavedChanges
    ? t('account.cloudLock.changesPendingAndUnsaved')
    : changeStatus.hasPendingSync
      ? t('account.cloudLock.changesPendingOnly')
      : t('account.cloudLock.changesUnsavedOnly');

  const handleVerify = async () => {
    setIsVerifying(true);
    setVerifyError(null);
    try {
      const result = await verifyCloudSessionOnline();
      if (!result.verified) {
        setVerifyError(result.error || t('account.cloudLock.verifySessionError'));
      }
    } finally {
      setIsVerifying(false);
    }
  };

  const handleSwitchOffline = () => {
    if (!allowsOffline) return;
    setWorkspaceMode('offline');
  };

  const handleSignOutAndPurge = async () => {
    setIsSigningOut(true);
    setVerifyError(null);
    try {
      const res = await signOutCloud({ purgeArchives: true, authProvider });
      if (!res.success && res.error) {
        setVerifyError(res.error);
      }
    } finally {
      setIsSigningOut(false);
      setIsSignOutConfirmOpen(false);
    }
  };

  return (
    <div
      data-testid="cloud-lock-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cloud-lock-title"
      className="flex h-full w-full flex-1 items-center justify-center bg-app p-6"
    >
      <div className="w-full max-w-md rounded-2xl border border-amber-500/30 bg-surface p-6 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 id="cloud-lock-title" className="text-base font-bold text-tx-primary">
              {t('account.cloudLock.title')}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-tx-secondary">
              {reasonMessage}
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-1.5 rounded-xl border border-line bg-app/70 px-3.5 py-3 text-[11px] text-tx-muted">
          {cloudConfig.user?.email && (
            <div className="flex items-center justify-between gap-2">
              <span>{t('account.cloudLock.accountLabel')}</span>
              <span className="truncate font-mono text-tx-secondary">{cloudConfig.user.email}</span>
            </div>
          )}
          {allowCustomServerUrl && cloudConfig.apiUrl && (
            <div className="flex items-center justify-between gap-2">
              <span>{t('account.cloudLock.serverLabel')}</span>
              <span className="truncate font-mono text-tx-secondary">{cloudConfig.apiUrl}</span>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <span>{t('account.cloudLock.lastVerifiedLabel')}</span>
            <span className="truncate text-tx-secondary">{lastVerifiedLabel}</span>
          </div>
          {countdown && clearAtLabel && (
            <div className="flex items-start justify-between gap-2 border-t border-line/60 pt-1.5">
              <span className="shrink-0">{t('account.cloudLock.cacheClearsLabel')}</span>
              <div className="min-w-0 text-right">
                <div className={`font-semibold ${countdownToneClass}`}>
                  {renderCountdownText(countdown)}
                </div>
                <div className="truncate text-[10px] text-tx-faint">{clearAtLabel}</div>
              </div>
            </div>
          )}
        </div>

        {hasChangesAtRisk && (
          <div
            data-testid="cloud-lock-changes-warning"
            className="mt-3 flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-700 dark:text-amber-300"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" />
            <div className="min-w-0">
              <div className="font-semibold">{t('account.cloudLock.changesRiskTitle')}</div>
              <p className="mt-0.5 text-[11px] leading-relaxed opacity-90">{changesAtRiskMessage}</p>
            </div>
          </div>
        )}

        {verifyError && (
          <p className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {verifyError}
          </p>
        )}

        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => void handleVerify()}
            disabled={isVerifying || isSigningOut}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isVerifying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            {t('account.cloudLock.verifyConnectionRetry')}
          </button>

          {allowsOffline && (
            <button
              type="button"
              onClick={handleSwitchOffline}
              disabled={isVerifying || isSigningOut}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-line bg-card px-4 py-2.5 text-xs font-semibold text-tx-primary transition hover:border-sky-500/40 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <HardDrive className="h-3.5 w-3.5 text-tx-secondary" />
              {t('account.cloudLock.switchToOffline')}
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsSignOutConfirmOpen(true)}
            disabled={isVerifying || isSigningOut}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSigningOut ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogOut className="h-3.5 w-3.5" />}
            {t('account.cloudLock.signOutAndClearCache')}
          </button>
        </div>
      </div>

      <ConfirmModal
        isOpen={isSignOutConfirmOpen}
        onClose={() => setIsSignOutConfirmOpen(false)}
        onConfirm={() => void handleSignOutAndPurge()}
        title={t('account.cloudLock.signOutConfirmTitle')}
        message={
          <div className="space-y-2">
            <p>{t('account.cloudLock.signOutConfirmMessage')}</p>
            {hasChangesAtRisk && (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-700 dark:text-amber-300">
                {t('account.cloudLock.signOutConfirmWithChanges')}
              </p>
            )}
          </div>
        }
        confirmText={t('account.cloudLock.signOutConfirmAction')}
        variant="danger"
        isLoading={isSigningOut}
      />
    </div>
  );
};
