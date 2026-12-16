import React, { useEffect, useState } from 'react';
import { Check, Eye, EyeOff, KeyRound, RefreshCw, ShieldAlert, Trash2, X } from 'lucide-react';
import type { StoredOAuth2Token } from '../types/api';
import { isOAuth2TokenExpired } from '../lib/oauth2Storage';
import { useBackHandler } from '../lib/backNavigation';
import { t } from '../i18n';

export interface OAuth2ManageTokensModalProps {
  isOpen: boolean;
  tokens: Record<string, StoredOAuth2Token>;
  selectedTokenId?: string;
  onSelectToken: (tokenId: string) => void;
  onDeleteToken: (tokenId: string) => Promise<void>;
  onClearExpired: () => Promise<number>;
  onRefreshToken?: (token: StoredOAuth2Token) => Promise<void>;
  onClose: () => void;
}

function formatExpiryLabel(token: StoredOAuth2Token): { text: string; expired: boolean } {
  if (!token.expiresAt) {
    return { text: t('auth.oauth2Tokens.noExpiry'), expired: false };
  }
  const diffMs = token.expiresAt - Date.now();
  if (diffMs <= 0 || isOAuth2TokenExpired(token, 0)) {
    return { text: t('auth.oauth2Tokens.expired'), expired: true };
  }
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) {
    return { text: t('auth.oauth2Tokens.expiresMinutes', { minutes: Math.max(1, mins) }), expired: false };
  }
  const hours = Math.floor(mins / 60);
  if (hours < 48) {
    return { text: t('auth.oauth2Tokens.expiresHoursMinutes', { hours, minutes: mins % 60 }), expired: false };
  }
  const days = Math.floor(hours / 24);
  return { text: t('auth.oauth2Tokens.expiresDays', { days }), expired: false };
}

function maskTokenPreview(val: string): string {
  if (!val) return '—';
  if (val.length <= 12) return '••••••••';
  return `${val.slice(0, 6)}••••••${val.slice(-4)}`;
}

export const OAuth2ManageTokensModal: React.FC<OAuth2ManageTokensModalProps> = ({
  isOpen,
  tokens,
  selectedTokenId,
  onSelectToken,
  onDeleteToken,
  onClearExpired,
  onRefreshToken,
  onClose,
}) => {
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useBackHandler(isOpen, onClose);

  useEffect(() => {
    if (!isOpen) {
      setRevealedIds(new Set());
      setRefreshingId(null);
      setNotice(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const sortedTokens = Object.values(tokens || {}).sort(
    (a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0)
  );
  const expiredCount = sortedTokens.filter((tok) => isOAuth2TokenExpired(tok, 0)).length;

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl border border-line bg-surface shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5 bg-card/60 shrink-0">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-sky-500" />
            <h3 className="text-sm font-semibold text-tx-primary">{t('auth.oauth2Tokens.title')}</h3>
            <span className="rounded-full border border-line bg-element px-2 py-0.5 text-[10px] font-medium text-tx-muted">
              {sortedTokens.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-tx-muted hover:bg-hover hover:text-tx-primary transition cursor-pointer"
            aria-label={t('auth.oauth2Tokens.closeAriaLabel')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-line bg-amber-500/5 px-5 py-2 text-[11px] text-amber-700 dark:text-amber-300 flex items-center justify-between gap-3 shrink-0">
          <span>
            {t('auth.oauth2Tokens.localOnlyNotice')}
          </span>
          {expiredCount > 0 && (
            <button
              type="button"
              onClick={async () => {
                const count = await onClearExpired();
                setNotice(
                  count === 1
                    ? t('auth.oauth2Tokens.removedSingle', { count })
                    : t('auth.oauth2Tokens.removedPlural', { count })
                );
              }}
              className="shrink-0 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 transition cursor-pointer"
            >
              {t('auth.oauth2Tokens.clearExpiredButton', { count: expiredCount })}
            </button>
          )}
        </div>

        {notice && (
          <div className="mx-5 mt-3 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-xs text-sky-600 dark:text-sky-400 shrink-0">
            {notice}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
          {sortedTokens.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line bg-card/30 px-6 py-10 text-center">
              <ShieldAlert className="h-7 w-7 text-tx-faint mb-2" />
              <p className="text-xs font-medium text-tx-primary">{t('auth.oauth2Tokens.emptyTitle')}</p>
              <p className="mt-1 text-[11px] text-tx-muted">
                {t('auth.oauth2Tokens.emptySubtitle')}
              </p>
            </div>
          ) : (
            sortedTokens.map((tok) => {
              const expiry = formatExpiryLabel(tok);
              const isSelected = tok.id === selectedTokenId;
              const isRevealed = revealedIds.has(tok.id);
              const isRefreshing = refreshingId === tok.id;
              return (
                <div
                  key={tok.id}
                  className={`rounded-xl border p-3.5 transition ${
                    isSelected
                      ? 'border-sky-500/50 bg-sky-500/5'
                      : 'border-line bg-card/50 hover:bg-card/80'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-tx-primary truncate">
                          {tok.name || t('auth.oauth2.fallbackTokenName')}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-medium border ${
                            expiry.expired
                              ? 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {expiry.text}
                        </span>
                        {tok.grantType && (
                          <span className="rounded-md bg-element px-1.5 py-0.5 font-mono text-[10px] text-tx-muted">
                            {tok.grantType}
                          </span>
                        )}
                        {tok.refreshToken && (
                          <span className="rounded-md bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-600 dark:text-sky-400">
                            {t('auth.oauth2Tokens.refreshableBadge')}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 text-[11px] font-mono text-tx-secondary">
                        <span className="truncate">
                          {isRevealed ? tok.accessToken : maskTokenPreview(tok.accessToken)}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleReveal(tok.id)}
                          className="rounded p-0.5 text-tx-muted hover:bg-hover hover:text-tx-primary transition cursor-pointer"
                          title={isRevealed ? t('auth.oauth2Tokens.hideAccessTokenTitle') : t('auth.oauth2Tokens.revealAccessTokenTitle')}
                        >
                          {isRevealed ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                        </button>
                      </div>

                      {(tok.scope || tok.clientId) && (
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10.5px] text-tx-muted">
                          {tok.clientId && <span>{t('auth.oauth2Tokens.clientMeta', { clientId: tok.clientId })}</span>}
                          {tok.scope && <span>{t('auth.oauth2Tokens.scopeMeta', { scope: tok.scope })}</span>}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectToken(tok.id);
                          onClose();
                        }}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition cursor-pointer ${
                          isSelected
                            ? 'bg-sky-500 text-white'
                            : 'border border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400 hover:bg-sky-500/20'
                        }`}
                      >
                        <Check className="h-3 w-3" />
                        <span>{isSelected ? t('auth.oauth2Tokens.selectedButton') : t('auth.oauth2Tokens.useTokenButton')}</span>
                      </button>

                      {onRefreshToken && (tok.refreshToken || tok.grantType === 'client_credentials') && (
                        <button
                          type="button"
                          disabled={isRefreshing}
                          onClick={async () => {
                            setRefreshingId(tok.id);
                            setNotice(null);
                            try {
                              await onRefreshToken(tok);
                              setNotice(t('auth.oauth2.refreshedTokenNotice', { name: tok.name }));
                            } catch (err) {
                              setNotice(err instanceof Error ? err.message : t('auth.oauth2.refreshFailed'));
                            } finally {
                              setRefreshingId(null);
                            }
                          }}
                          className="rounded-lg border border-line p-1.5 text-tx-muted hover:bg-hover hover:text-sky-500 disabled:opacity-50 transition cursor-pointer"
                          title={t('auth.oauth2Tokens.refreshNowTitle')}
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteToken(tok.id);
                          setNotice(null);
                        }}
                        className="rounded-lg border border-line p-1.5 text-tx-muted hover:bg-hover hover:text-rose-500 transition cursor-pointer"
                        title={t('auth.oauth2Tokens.deleteTokenTitle')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="flex justify-end border-t border-line bg-card/40 px-5 py-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-line px-4 py-1.5 text-xs font-medium text-tx-secondary hover:bg-hover transition cursor-pointer"
          >
            {t('auth.oauth2Tokens.doneButton')}
          </button>
        </div>
      </div>
    </div>
  );
};
