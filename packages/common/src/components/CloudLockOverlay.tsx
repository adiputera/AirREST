import React, { useState } from 'react';
import { t } from '../i18n';
import { HardDrive, Loader2, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { useAuthProvider, useProductPolicy } from '../context';
import { useStoreContext } from '../store/storeContext';
import { useApiStore } from '../store/useApiStore';
import { getCloudLockMessage } from '../workspace/sessionLease';
import { formatDateTimeOrFallback } from '../lib/dateFormat';

export const CloudLockOverlay: React.FC = () => {
  const contextStore = useStoreContext();
  const activeStore = contextStore || useApiStore;
  const productPolicy = useProductPolicy();
  const authProvider = useAuthProvider();

  const cloudConfig = activeStore((state) => state.cloudConfig);
  const cloudLockState = activeStore((state) => state.cloudLockState);
  const lastOnlineVerifiedAt = activeStore((state) => state.lastOnlineVerifiedAt);
  const verifyCloudSessionOnline = activeStore((state) => state.verifyCloudSessionOnline);
  const setWorkspaceMode = activeStore((state) => state.setWorkspaceMode);
  const signOutCloud = activeStore((state) => state.signOutCloud);

  const [isVerifying, setIsVerifying] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const allowsOffline = productPolicy.workspace.offline !== false;
  const reasonMessage = getCloudLockMessage(cloudLockState?.reason);
  const lastVerifiedLabel = lastOnlineVerifiedAt
    ? formatDateTimeOrFallback(new Date(lastOnlineVerifiedAt).toISOString(), t('account.cloudLock.unknown'))
    : t('account.cloudLock.neverVerified');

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
          {cloudConfig.apiUrl && (
            <div className="flex items-center justify-between gap-2">
              <span>{t('account.cloudLock.serverLabel')}</span>
              <span className="truncate font-mono text-tx-secondary">{cloudConfig.apiUrl}</span>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <span>{t('account.cloudLock.lastVerifiedLabel')}</span>
            <span className="truncate text-tx-secondary">{lastVerifiedLabel}</span>
          </div>
        </div>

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
            onClick={() => void handleSignOutAndPurge()}
            disabled={isVerifying || isSigningOut}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSigningOut ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogOut className="h-3.5 w-3.5" />}
            {t('account.cloudLock.signOutAndClearCache')}
          </button>
        </div>
      </div>
    </div>
  );
};
