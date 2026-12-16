import React, { useEffect, useMemo, useState } from 'react';
import { Cookie, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { useApiStore } from '../store/useApiStore';
import { useStoreContext } from '../store/storeContext';
import { usePlatformAdapter } from '../context';
import { useBackHandler } from '../lib/backNavigation';
import { normalizeCookieDomain } from '../lib/cookieJar';
import type { CookieEntry } from '../types/platform';
import { t } from '../i18n';
import { tRich } from '../i18n/rich';

export interface CookieManagerModalProps {
  isOpen: boolean;
  initialUrl?: string;
  onClose: () => void;
}

function extractDomainFromUrl(rawUrl?: string): string {
  if (!rawUrl) return '';
  try {
    const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//i.test(rawUrl.trim())
      ? rawUrl.trim()
      : `https://${rawUrl.trim()}`;
    return normalizeCookieDomain(new URL(withScheme).hostname);
  } catch {
    return '';
  }
}

function formatExpiry(expires?: number | null): string {
  if (typeof expires !== 'number' || !expires) return t('account.cookies.session');
  try {
    return new Date(expires).toISOString().replace('T', ' ').slice(0, 19);
  } catch {
    return t('account.cookies.session');
  }
}

export const CookieManagerModal: React.FC<CookieManagerModalProps> = ({
  isOpen,
  initialUrl,
  onClose,
}) => {
  const contextStore = useStoreContext();
  const activeStore = contextStore || useApiStore;
  const adapter = usePlatformAdapter();

  const localCookies = activeStore((s) => s.localCookies);
  const cookieSettings = activeStore((s) => s.cookieSettings);
  const updateCookieSettings = activeStore((s) => s.updateCookieSettings);
  const refreshCookies = activeStore((s) => s.refreshCookies);
  const upsertCookie = activeStore((s) => s.upsertCookie);
  const deleteCookie = activeStore((s) => s.deleteCookie);
  const clearCookies = activeStore((s) => s.clearCookies);

  const [domainFilter, setDomainFilter] = useState('');
  const [selectedDomain, setSelectedDomain] = useState('');
  const [customDomainInput, setCustomDomainInput] = useState('');

  const [newName, setNewName] = useState('');
  const [newValue, setNewValue] = useState('');
  const [newPath, setNewPath] = useState('/');
  const [newSecure, setNewSecure] = useState(false);
  const [newHttpOnly, setNewHttpOnly] = useState(false);
  const [newSameSite, setNewSameSite] = useState<CookieEntry['sameSite']>('');
  const [formError, setFormError] = useState<string | null>(null);

  useBackHandler(isOpen, onClose);

  const domainGroups = useMemo(() => {
    const map = new Map<string, CookieEntry[]>();
    for (const c of localCookies || []) {
      const dom = normalizeCookieDomain(c.domain) || 'localhost';
      const arr = map.get(dom) || [];
      arr.push(c);
      map.set(dom, arr);
    }
    return map;
  }, [localCookies]);

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    void refreshCookies();
    const initialHost = extractDomainFromUrl(initialUrl);
    if (initialHost) {
      setSelectedDomain(initialHost);
    } else if (!selectedDomain) {
      const firstDom = Array.from(domainGroups.keys())[0] || '';
      setSelectedDomain(firstDom);
    }
  }, [isOpen, initialUrl]);

  if (!isOpen) return null;

  const isExtension = adapter?.platformId === 'extension';
  const sortedDomains = Array.from(
    new Set([...Array.from(domainGroups.keys()), ...(selectedDomain ? [selectedDomain] : [])])
  )
    .filter((d) => !domainFilter.trim() || d.toLowerCase().includes(domainFilter.trim().toLowerCase()))
    .sort((a, b) => a.localeCompare(b));

  const activeCookies = selectedDomain ? domainGroups.get(selectedDomain) || [] : [];

  const handleAddDomain = (e: React.FormEvent) => {
    e.preventDefault();
    const norm = normalizeCookieDomain(extractDomainFromUrl(customDomainInput) || customDomainInput);
    if (!norm) return;
    setSelectedDomain(norm);
    setCustomDomainInput('');
  };

  const handleAddCookie = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const targetDomain = normalizeCookieDomain(selectedDomain || customDomainInput);
    if (!targetDomain) {
      setFormError(t('account.cookies.selectDomainFirst'));
      return;
    }
    if (!newName.trim()) {
      setFormError(t('account.cookies.nameRequired'));
      return;
    }
    await upsertCookie(
      {
        name: newName.trim(),
        value: newValue,
        domain: targetDomain,
        path: newPath.trim() || '/',
        secure: newSecure,
        httpOnly: newHttpOnly,
        sameSite: newSameSite,
      },
      initialUrl
    );
    setNewName('');
    setNewValue('');
    setNewPath('/');
    setNewSecure(false);
    setNewHttpOnly(false);
    setNewSameSite('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('account.cookies.title')}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex flex-col w-full max-w-4xl h-[80vh] rounded-2xl border border-line bg-card shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-line bg-element/40">
          <div className="flex items-center gap-2.5">
            <Cookie className="h-4 w-4 text-amber-500" />
            <div>
              <h2 className="text-sm font-semibold text-tx-primary">{t('account.cookies.title')}</h2>
              <p className="text-[11px] text-tx-muted">
                {isExtension
                  ? t('account.cookies.subtitleExtension')
                  : t('account.cookies.subtitleLocal')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5 text-tx-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={cookieSettings?.sendCookies !== false}
                onChange={(e) => void updateCookieSettings({ sendCookies: e.target.checked })}
                className="rounded border-line cursor-pointer"
              />
              <span>{t('account.cookies.sendCookies')}</span>
            </label>
            <label className="flex items-center gap-1.5 text-tx-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={cookieSettings?.saveCookies !== false}
                onChange={(e) => void updateCookieSettings({ saveCookies: e.target.checked })}
                className="rounded border-line cursor-pointer"
              />
              <span>{t('account.cookies.captureSetCookie')}</span>
            </label>
            <button
              type="button"
              onClick={() => void refreshCookies()}
              className="rounded-lg p-1.5 text-tx-muted hover:text-tx-primary hover:bg-hover transition cursor-pointer"
              title={t('account.cookies.refreshTitle')}
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-tx-muted hover:text-tx-primary hover:bg-hover transition cursor-pointer"
              aria-label={t('account.cookies.closeAriaLabel')}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body Split */}
        <div className="flex flex-1 min-h-0">
          {/* Left Domains Pane */}
          <div className="w-60 shrink-0 border-r border-line flex flex-col bg-element/20">
            <div className="p-2.5 space-y-2 border-b border-line">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-tx-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={domainFilter}
                  onChange={(e) => setDomainFilter(e.target.value)}
                  placeholder={t('account.cookies.filterPlaceholder')}
                  className="w-full rounded-lg border border-line bg-card pl-8 pr-2.5 py-1 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                />
              </div>
              <form onSubmit={handleAddDomain} className="flex gap-1">
                <input
                  type="text"
                  value={customDomainInput}
                  onChange={(e) => setCustomDomainInput(e.target.value)}
                  placeholder={t('account.cookies.addDomainPlaceholder')}
                  className="flex-1 min-w-0 rounded-lg border border-line bg-card px-2 py-1 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg border border-line bg-card px-2 py-1 text-xs text-tx-secondary hover:bg-hover transition cursor-pointer"
                  title={t('account.cookies.addDomainTooltip')}
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </form>
            </div>

            <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
              {sortedDomains.length === 0 ? (
                <div className="p-3 text-center text-[11px] text-tx-muted">{t('account.cookies.noDomains')}</div>
              ) : (
                sortedDomains.map((dom) => {
                  const count = domainGroups.get(dom)?.length || 0;
                  const active = selectedDomain === dom;
                  return (
                    <button
                      key={dom}
                      type="button"
                      onClick={() => setSelectedDomain(dom)}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition cursor-pointer ${
                        active
                          ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400 font-medium'
                          : 'text-tx-secondary hover:bg-hover hover:text-tx-primary'
                      }`}
                    >
                      <span className="truncate font-mono text-[11px]">{dom}</span>
                      <span className="rounded-full bg-card border border-line px-1.5 py-0.2 text-[10px] text-tx-muted shrink-0">
                        {count}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="p-2 border-t border-line">
              <button
                type="button"
                onClick={() => void clearCookies()}
                disabled={(localCookies?.length || 0) === 0}
                className="w-full rounded-lg border border-rose-500/30 bg-rose-500/5 px-2.5 py-1.5 text-[11px] font-medium text-rose-500 hover:bg-rose-500/10 transition cursor-pointer disabled:opacity-40"
              >
                {t('account.cookies.clearAll')}
              </button>
            </div>
          </div>

          {/* Right Cookie Table + Add Cookie */}
          <div className="flex-1 flex flex-col min-w-0">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-line">
              <div className="text-xs font-semibold text-tx-primary font-mono truncate">
                {selectedDomain || t('account.cookies.selectDomainHeading')}
              </div>
              {selectedDomain && activeCookies.length > 0 && (
                <button
                  type="button"
                  onClick={() => void clearCookies(selectedDomain)}
                  className="text-[11px] text-rose-500 hover:underline cursor-pointer"
                >
                  {t('account.cookies.clearDomain')}
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {!selectedDomain ? (
                <div className="text-center text-xs text-tx-muted py-10">
                  {t('account.cookies.selectDomainPrompt')}
                </div>
              ) : activeCookies.length === 0 ? (
                <div className="rounded-xl border border-dashed border-line p-6 text-center text-xs text-tx-muted">
                  {tRich('account.cookies.noCookiesForDomain', { domain: selectedDomain })}
                </div>
              ) : (
                activeCookies.map((c) => (
                  <div
                    key={`${c.domain}:${c.path}:${c.name}`}
                    className="rounded-xl border border-line bg-element/25 px-3.5 py-2.5 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono font-semibold text-tx-primary truncate">{c.name}</span>
                        <span className="font-mono text-tx-muted">=</span>
                        <input
                          type="text"
                          value={c.value}
                          onChange={(e) => void upsertCookie({ ...c, value: e.target.value }, initialUrl)}
                          className="rounded border border-line bg-card px-2 py-0.5 font-mono text-[11px] text-tx-primary focus:border-sky-500 focus:outline-none min-w-[140px]"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => void deleteCookie({ id: c.id, name: c.name, domain: c.domain, path: c.path })}
                        className="rounded p-1 text-tx-muted hover:text-rose-500 hover:bg-rose-500/10 transition cursor-pointer shrink-0"
                        title={t('account.cookies.deleteCookieTitle')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[10px] text-tx-muted">
                      <span>{tRich('account.cookies.pathLabel', { path: c.path || '/' })}</span>
                      <span>{t('account.cookies.expiresLabel', { expires: formatExpiry(c.expires) })}</span>
                      {c.httpOnly && <span className="rounded bg-card border border-line px-1.5 py-0.2">{t('account.cookies.httpOnlyBadge')}</span>}
                      {c.secure && <span className="rounded bg-card border border-line px-1.5 py-0.2">{t('account.cookies.secureBadge')}</span>}
                      {c.sameSite && <span className="rounded bg-card border border-line px-1.5 py-0.2">{t('account.cookies.sameSiteBadge', { value: c.sameSite })}</span>}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Add Cookie Bar */}
            {selectedDomain && (
              <form onSubmit={handleAddCookie} className="border-t border-line bg-element/30 p-3.5 space-y-2">
                <div className="text-[11px] font-semibold text-tx-secondary">
                  {tRich('account.cookies.addCookieForDomain', { domain: selectedDomain })}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder={t('account.cookies.namePlaceholder')}
                    className="rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary font-mono focus:border-sky-500 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={newValue}
                    onChange={(e) => setNewValue(e.target.value)}
                    placeholder={t('account.cookies.valuePlaceholder')}
                    className="sm:col-span-2 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary font-mono focus:border-sky-500 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={newPath}
                    onChange={(e) => setNewPath(e.target.value)}
                    placeholder={t('account.cookies.pathPlaceholder')}
                    className="rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary font-mono focus:border-sky-500 focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-tx-secondary">
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input type="checkbox" checked={newHttpOnly} onChange={(e) => setNewHttpOnly(e.target.checked)} />
                      <span>HttpOnly</span>
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input type="checkbox" checked={newSecure} onChange={(e) => setNewSecure(e.target.checked)} />
                      <span>Secure</span>
                    </label>
                    <select
                      value={newSameSite}
                      onChange={(e) => setNewSameSite(e.target.value as CookieEntry['sameSite'])}
                      className="rounded border border-line bg-card px-2 py-0.5 text-[11px] text-tx-primary"
                    >
                      <option value="">{t('account.cookies.sameSiteDefault')}</option>
                      <option value="Lax">SameSite=Lax</option>
                      <option value="Strict">SameSite=Strict</option>
                      <option value="None">SameSite=None</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    className="flex items-center gap-1 rounded-lg bg-sky-600 hover:bg-sky-500 px-3 py-1 text-xs font-medium text-white transition cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('account.cookies.addCookieButton')}</span>
                  </button>
                </div>
                {formError && <div className="text-[11px] text-rose-500">{formError}</div>}
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
