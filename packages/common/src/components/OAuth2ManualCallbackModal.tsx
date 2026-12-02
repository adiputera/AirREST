'use client';

import React, { useEffect, useState } from 'react';
import { Copy, Check, ExternalLink, KeyRound, X } from 'lucide-react';
import { parseOAuth2CallbackInput } from '../lib/oauth2Client';
import { useBackHandler } from '../lib/backNavigation';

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
          ? 'Paste the redirected callback URL (containing #access_token=...) to continue.'
          : 'Paste the redirected callback URL (or authorization code) to continue.'
      );
      return;
    }
    try {
      const parsed = parseOAuth2CallbackInput(trimmed, expectedState, {
        grantType: isImplicit ? 'implicit' : 'authorization_code',
      });
      if (isImplicit) {
        if (!parsed.accessToken && !parsed.idToken) {
          setError('Could not find an access_token or id_token in the pasted input.');
          return;
        }
      } else if (!parsed.code) {
        setError('Could not find an authorization code in the pasted input.');
        return;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid callback input.');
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
            <h3 className="text-sm font-semibold text-tx-primary">Complete OAuth 2.0 Callback</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg p-1 text-tx-muted hover:bg-hover hover:text-tx-primary transition cursor-pointer"
            aria-label="Close callback dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <p className="text-xs text-tx-secondary leading-relaxed">
            {isImplicit ? (
              <>
                Sign in using the opened browser page. Once redirected, copy the full callback URL containing{' '}
                <code className="font-mono text-sky-500">#access_token=...</code> from the browser address bar and paste it
                below.
              </>
            ) : (
              <>
                Sign in using the opened browser page. Once redirected, copy the full callback URL from the browser
                address bar (or just the <code className="font-mono text-sky-500">code</code> value) and paste it below.
              </>
            )}
          </p>

          <div className="rounded-lg border border-line bg-card/70 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-tx-muted">Authorization URL</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopyAuthUrl}
                  className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-tx-secondary hover:bg-hover transition cursor-pointer"
                >
                  {copiedUrl ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedUrl ? 'Copied' : 'Copy'}</span>
                </button>
                {onReopenUrl && (
                  <button
                    type="button"
                    onClick={onReopenUrl}
                    className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-500/10 transition cursor-pointer"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>Open Browser</span>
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
                ? 'Redirected Callback URL (#access_token=...)'
                : 'Redirected Callback URL or Authorization Code'}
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
              Cancel
            </button>
            <button
              type="submit"
              disabled={!input.trim()}
              className="rounded-lg bg-sky-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-50 transition cursor-pointer"
            >
              {isImplicit ? 'Save Access Token' : 'Exchange Code for Token'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
