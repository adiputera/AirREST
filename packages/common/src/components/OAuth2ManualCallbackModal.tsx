import React, { useEffect, useState } from 'react';
import { Copy, Check, ExternalLink, KeyRound, X } from 'lucide-react';
import { parseOAuth2CallbackInput } from '../lib/oauth2Client';
import { useBackHandler } from '../lib/backNavigation';
import { t } from '../i18n';
import { tRich } from '../i18n/rich';

export interface OAuth2ManualCallbackModalProps {
  isOpen: boolean;
  mode?: 'code' | 'implicit';
  authorizationUrl: string;
  expectedState?: string;
  onReopenUrl?: () => void;
  onSubmit: (rawCallbackInput: string) => void;
  onCancel: () => void;
}

export const OAuth2ManualCallbackModal: React.FC<OAuth2ManualCallbackModalProps> = ({
  isOpen,
  mode = 'code',
  authorizationUrl,
  expectedState,
  onReopenUrl,
  onSubmit,
  onCancel,
}) => {
  const isImplicit = mode === 'implicit';
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  useBackHandler(isOpen, onCancel);

  useEffect(() => {
    if (!isOpen) return;
    setInput('');
    setError(null);
    setCopiedUrl(false);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCopyAuthUrl = async () => {
    try {
      await navigator.clipboard?.writeText?.(authorizationUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) {
      setError(
        isImplicit
          ? t('auth.oauth2Callback.missingImplicitInput')
          : t('auth.oauth2Callback.missingCodeInput')
      );
      return;
    }
    try {
      const parsed = parseOAuth2CallbackInput(trimmed, expectedState, {
        grantType: isImplicit ? 'implicit' : 'authorization_code',
      });
      if (isImplicit) {
        if (!parsed.accessToken && !parsed.idToken) {
          setError(t('auth.oauth2Callback.missingImplicitToken'));
          return;
        }
      } else if (!parsed.code) {
        setError(t('auth.oauth2Callback.missingAuthCode'));
        return;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.oauth2Callback.invalidInput'));
      return;
    }
    setError(null);
    onSubmit(trimmed);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-line bg-surface shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5 bg-card/60">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-sky-500" />
            <h3 className="text-sm font-semibold text-tx-primary">{t('auth.oauth2Callback.title')}</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg p-1 text-tx-muted hover:bg-hover hover:text-tx-primary transition cursor-pointer"
            aria-label={t('auth.oauth2Callback.closeAriaLabel')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <p className="text-xs text-tx-secondary leading-relaxed">
            {isImplicit
              ? tRich('auth.oauth2Callback.implicitInstructions', undefined, {
                  code: (content) => <code className="font-mono text-sky-500">{content}</code>,
                })
              : tRich('auth.oauth2Callback.codeInstructions', undefined, {
                  code: (content) => <code className="font-mono text-sky-500">{content}</code>,
                })}
          </p>

          <div className="rounded-lg border border-line bg-card/70 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-tx-muted">{t('auth.oauth2Callback.authorizationUrlLabel')}</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopyAuthUrl}
                  className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-tx-secondary hover:bg-hover transition cursor-pointer"
                >
                  {copiedUrl ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedUrl ? t('auth.shared.copied') : t('auth.shared.copy')}</span>
                </button>
                {onReopenUrl && (
                  <button
                    type="button"
                    onClick={onReopenUrl}
                    className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-500/10 transition cursor-pointer"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>{t('auth.oauth2Callback.openBrowserButton')}</span>
                  </button>
                )}
              </div>
            </div>
            <div className="max-h-16 overflow-y-auto break-all font-mono text-[11px] text-tx-muted select-all">
              {authorizationUrl}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-tx-secondary">
              {isImplicit
                ? t('auth.oauth2Callback.implicitInputLabel')
                : t('auth.oauth2Callback.codeInputLabel')}
            </label>
            <textarea
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                if (error) setError(null);
              }}
              rows={3}
              autoFocus
              placeholder={
                isImplicit
                  ? 'https://localhost/callback#access_token=...&state=...'
                  : 'https://localhost/callback?code=...&state=...'
              }
              className="w-full rounded-lg border border-line bg-card px-3 py-2 font-mono text-xs text-tx-primary placeholder:text-tx-faint focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500/50 resize-y"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-line px-3.5 py-1.5 text-xs font-medium text-tx-secondary hover:bg-hover transition cursor-pointer"
            >
              {t('common.actions.cancel')}
            </button>
            <button
              type="submit"
              disabled={!input.trim()}
              className="rounded-lg bg-sky-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-50 transition cursor-pointer"
            >
              {isImplicit ? t('auth.oauth2Callback.saveTokenButton') : t('auth.oauth2Callback.exchangeCodeButton')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
