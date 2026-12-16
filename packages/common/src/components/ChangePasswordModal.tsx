import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { KeyRound, Lock, Eye, EyeOff, AlertCircle, Loader2, X } from 'lucide-react';
import { useApiStore } from '../store/useApiStore';
import { isCloudSessionActive } from '../workspace/cloudSession';
import { changeUserPassword } from '../lib/cloudApi';
import { useBackHandler } from '../lib/backNavigation';
import { useCloudClient } from '../context';
import { useStoreContext } from '../store/storeContext';
import { t } from '../i18n';

interface ChangePasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({ isOpen, onClose }) => {
  const cloudClient = useCloudClient();
  const store = useStoreContext() || useApiStore;
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  useBackHandler(isOpen, () => { if (!isLoading) onClose(); }, 20);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cloudConfig = useApiStore((state) => state.cloudConfig);
  const setCloudSession = useApiStore((state) => state.setCloudSession);
  const setCloudConfig = useApiStore((state) => state.setCloudConfig);

  // Reset form when modal opens or closes
  useEffect(() => {
    if (isOpen) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowCurrent(false);
      setShowNew(false);
      setShowConfirm(false);
      setErrorMsg(null);
      setIsLoading(false);
    }
  }, [isOpen]);

  // Handle escape key
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoading) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isLoading, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    // Validation
    if (!currentPassword) {
      setErrorMsg(t('account.changePassword.currentRequired'));
      return;
    }

    if (newPassword.length < 8) {
      setErrorMsg(t('account.changePassword.minLengthError'));
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMsg(t('account.changePassword.mismatchError'));
      return;
    }

    if (currentPassword === newPassword) {
      setErrorMsg(t('account.changePassword.samePasswordError'));
      return;
    }

    if (!isCloudSessionActive(cloudConfig)) {
      setErrorMsg(t('account.auth.notAuthenticatedError'));
      return;
    }

    setIsLoading(true);
    const sessionGeneration = store.getState().getCloudSessionGeneration();

    try {
      const session = await (cloudClient?.changeUserPassword ?? changeUserPassword)(
        cloudConfig.apiUrl || 'http://localhost:8080',
        currentPassword,
        newPassword,
        cloudConfig.token,
        cloudConfig.refreshToken
      );

      if (store.getState().getCloudSessionGeneration() !== sessionGeneration) return;
      const sessionUpdate = {
        user: session.user,
        token: session.token,
        refreshToken: session.refresh_token,
        tokenExpiresAt: session.expires_at,
      };
      if (setCloudSession) await setCloudSession(sessionUpdate);
      else setCloudConfig(sessionUpdate);

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onClose();
    } catch (err: any) {
      const msg = err.message || t('account.changePassword.updateFailed');
      if (msg.toLowerCase().includes('current password') || msg.toLowerCase().includes('invalid_current_password')) {
        setErrorMsg(t('account.changePassword.incorrectCurrent'));
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setIsLoading(false);
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !isLoading) {
          onClose();
        }
      }}
      data-modal="true"
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-in fade-in duration-150"
    >
      <div className="relative w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-line-strong bg-card p-6 shadow-2xl shadow-black/90">
        {/* Close Button */}
        <button
          onClick={onClose}
          disabled={isLoading}
          className="absolute right-4 top-4 rounded-lg p-1.5 text-tx-muted hover:bg-hover hover:text-tx-primary transition disabled:opacity-50"
          title={t('account.cloudAuth.closeAriaLabel')}
        >
          <X className="h-4 w-4" />
        </button>

        {/* Header */}
        <div className="flex items-center gap-3 mb-5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-500/20 bg-sky-500/10 text-sky-400">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-tx-primary">{t('account.changePassword.title')}</h3>
            <p className="text-xs text-tx-muted">{t('account.changePassword.subtitle')}</p>
          </div>
        </div>

        {/* Error Alert */}
        {errorMsg && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300 animate-in fade-in">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
            <div className="flex-1">{errorMsg}</div>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Current Password */}
          <div>
            <label className="block text-xs font-medium text-tx-secondary mb-1.5">
              {t('account.changePassword.currentLabel')}
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-tx-muted">
                <Lock className="h-4 w-4" />
              </div>
              <input
                type={showCurrent ? 'text' : 'password'}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder={t('account.changePassword.currentPlaceholder')}
                disabled={isLoading}
                className="w-full rounded-xl border border-line bg-element pl-9 pr-10 py-2.5 text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 transition disabled:opacity-50"
                required
              />
              <button
                type="button"
                onClick={() => setShowCurrent(!showCurrent)}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-tx-muted hover:text-tx-primary"
                tabIndex={-1}
              >
                {showCurrent ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          {/* New Password */}
          <div>
            <label className="block text-xs font-medium text-tx-secondary mb-1.5">
              {t('account.changePassword.newLabel')}
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-tx-muted">
                <KeyRound className="h-4 w-4" />
              </div>
              <input
                type={showNew ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={t('account.cloudAuth.passwordPlaceholder')}
                minLength={8}
                disabled={isLoading}
                className="w-full rounded-xl border border-line bg-element pl-9 pr-10 py-2.5 text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 transition disabled:opacity-50"
                required
              />
              <button
                type="button"
                onClick={() => setShowNew(!showNew)}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-tx-muted hover:text-tx-primary"
                tabIndex={-1}
              >
                {showNew ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
            <p className="mt-1 text-[11px] text-tx-faint">{t('account.changePassword.minLengthHint')}</p>
          </div>

          {/* Confirm New Password */}
          <div>
            <label className="block text-xs font-medium text-tx-secondary mb-1.5">
              {t('account.changePassword.confirmLabel')}
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-tx-muted">
                <KeyRound className="h-4 w-4" />
              </div>
              <input
                type={showConfirm ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder={t('account.changePassword.confirmPlaceholder')}
                minLength={8}
                disabled={isLoading}
                className="w-full rounded-xl border border-line bg-element pl-9 pr-10 py-2.5 text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 transition disabled:opacity-50"
                required
              />
              <button
                type="button"
                onClick={() => setShowConfirm(!showConfirm)}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-tx-muted hover:text-tx-primary"
                tabIndex={-1}
              >
                {showConfirm ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
            {confirmPassword && newPassword !== confirmPassword && (
              <p className="mt-1 text-[11px] text-rose-400">{t('account.changePassword.passwordsDoNotMatch')}</p>
            )}
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-line">
            <button
              type="button"
              onClick={onClose}
              disabled={isLoading}
              className="rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition disabled:opacity-50"
            >
              {t('common.actions.cancel')}
            </button>
            <button
              type="submit"
              disabled={isLoading}
              className="flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-400 transition shadow-lg shadow-sky-500/20 disabled:opacity-50"
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{t('account.changePassword.updating')}</span>
                </>
              ) : (
                <span>{t('account.changePassword.updateButton')}</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
