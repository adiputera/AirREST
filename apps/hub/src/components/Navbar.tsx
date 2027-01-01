import React, { useEffect, useRef, useState } from 'react';
import { Cloud, Server, LogOut, User as UserIcon, Menu, ChevronDown, Pencil, KeyRound, Home, BookOpen } from 'lucide-react';
import { t } from '@airrest/common/i18n';
import { useHubStore } from '../store/useHubStore';
import { ALLOW_CUSTOM_API_URL, DEFAULT_API_URL, validateHubApiUrl } from '../lib/api';
import { hubExtensions } from '../extensions/hubExtensions';
import { AccountModal, AccountModalTab } from './AccountModal';

export interface NavbarProps {
  onOpenSidebar?: () => void;
  onNavigateLanding?: () => void;
  onNavigateDocs?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ onOpenSidebar, onNavigateLanding, onNavigateDocs }) => {
  const user = useHubStore((state) => state.user);
  const apiUrl = useHubStore((state) => state.apiUrl);
  const setApiUrl = useHubStore((state) => state.setApiUrl);
  const logout = useHubStore((state) => state.logout);

  const allowCustomApiUrl = ALLOW_CUSTOM_API_URL !== false;
  const [isServerModalOpen, setIsServerModalOpen] = useState(false);
  const [tempUrl, setTempUrl] = useState(apiUrl);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [accountModalTab, setAccountModalTab] = useState<AccountModalTab>('profile');
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isUserMenuOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setIsUserMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsUserMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isUserMenuOpen]);

  const openAccountModal = (tab: AccountModalTab) => {
    setIsUserMenuOpen(false);
    setAccountModalTab(tab);
    setIsAccountModalOpen(true);
  };

  const handleSaveUrl = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const validated = validateHubApiUrl(tempUrl);
      setUrlError(null);
      setApiUrl(validated);
      setIsServerModalOpen(false);
    } catch (err) {
      setUrlError(err instanceof Error ? err.message : t('hub.navbar.invalidServerUrl'));
    }
  };

  return (
    <>
      <header className="relative z-30 flex h-14 sm:h-16 w-full items-center justify-between border-b border-zinc-800 bg-zinc-950/80 px-3 sm:px-6 backdrop-blur-md">
        {/* Brand */}
        <div className="flex items-center gap-2 sm:gap-3">
          {onOpenSidebar && (
            <button
              type="button"
              onClick={onOpenSidebar}
              aria-label={t('hub.navbar.openNavAria')}
              className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 lg:hidden transition"
            >
              <Menu className="h-5 w-5" />
            </button>
          )}

          <div className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-sky-600 to-indigo-600 text-white shadow-lg shadow-sky-500/20 shrink-0">
            <Cloud className="h-4 w-4 sm:h-5 sm:w-5" />
          </div>
          <div>
            <div className="flex items-center gap-1.5 sm:gap-2">
              <span className="text-sm sm:text-base font-bold tracking-tight text-zinc-100">{t('common.errorBoundary.appHub')}</span>
              <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[9px] sm:text-[10px] font-semibold text-indigo-400">
                {t('hub.navbar.managementBadge')}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 hidden sm:block">{t('hub.navbar.subtitle')}</p>
          </div>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2 sm:gap-3">
          {hubExtensions.LandingView && onNavigateLanding && (
            <button
              type="button"
              onClick={onNavigateLanding}
              className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/90 px-2 sm:px-2.5 py-1.5 text-xs text-zinc-300 hover:border-zinc-700 hover:text-white transition"
              title={t('hub.navbar.backToDownloads')}
              aria-label={t('hub.navbar.backToDownloads')}
            >
              <Home className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              <span className="hidden sm:inline">{t('hub.navbar.downloads')}</span>
            </button>
          )}

          {onNavigateDocs && (
            <button
              type="button"
              onClick={onNavigateDocs}
              className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/90 px-2 sm:px-2.5 py-1.5 text-xs text-zinc-300 hover:border-zinc-700 hover:text-white transition"
              title={t('hub.docs.title')}
              aria-label={t('hub.docs.title')}
            >
              <BookOpen className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              <span className="hidden sm:inline">{t('hub.landing.docs')}</span>
            </button>
          )}

          {/* Server Endpoint Indicator */}
          {allowCustomApiUrl ? (
            <button
              onClick={() => {
                setTempUrl(apiUrl);
                setUrlError(null);
                setIsServerModalOpen(true);
              }}
              className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/90 px-2 sm:px-2.5 py-1.5 text-xs text-zinc-300 hover:border-zinc-700 hover:text-white transition"
              title={t('hub.navbar.configureServer')}
              aria-label={t('hub.navbar.configureServer')}
            >
              <Server className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span className="hidden sm:inline font-mono text-[11px] max-w-[120px] md:max-w-[150px] truncate">{apiUrl}</span>
            </button>
          ) : (
            <div
              className="flex items-center gap-1.5 rounded-lg border border-zinc-800/80 bg-zinc-900/60 px-2 sm:px-2.5 py-1.5 text-xs text-zinc-400"
              title={t('hub.navbar.connectedServerTitle', { url: DEFAULT_API_URL })}
            >
              <Server className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span className="hidden sm:inline font-mono text-[11px] max-w-[120px] md:max-w-[150px] truncate">{DEFAULT_API_URL}</span>
            </div>
          )}

          {/* User Menu */}
          {user && (
            <div className="relative border-l border-zinc-800 pl-2 sm:pl-3" ref={userMenuRef}>
              <button
                type="button"
                onClick={() => setIsUserMenuOpen((prev) => !prev)}
                aria-expanded={isUserMenuOpen}
                aria-haspopup="menu"
                aria-label={t('hub.navbar.userMenuAria')}
                className="group flex items-center gap-1.5 sm:gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-1 pr-2 hover:border-zinc-700 hover:bg-zinc-900 transition focus:outline-none focus:ring-1 focus:ring-sky-500"
              >
                <div className="flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-lg bg-zinc-800 text-zinc-300 font-bold text-xs border border-zinc-700/60 shrink-0">
                  {user.name ? user.name[0].toUpperCase() : <UserIcon className="h-4 w-4" />}
                </div>
                <div className="hidden lg:block text-left">
                  <div className="text-xs font-semibold text-zinc-200 flex items-center gap-1">
                    <span className="max-w-[120px] truncate">{user.name}</span>
                    {user.role === 'superadmin' && (
                      <span className="rounded bg-amber-500/10 px-1 py-0.2 text-[9px] font-bold text-amber-400 border border-amber-500/20">
                        {t('hub.roles.superadmin')}
                      </span>
                    )}
                    {user.role === 'access_manager' && (
                      <span className="rounded bg-indigo-500/10 px-1 py-0.2 text-[9px] font-bold text-indigo-400 border border-indigo-500/20">
                        {t('hub.roles.accessManager')}
                      </span>
                    )}
                    {user.role === 'auditor' && (
                      <span className="rounded bg-emerald-500/10 px-1 py-0.2 text-[9px] font-bold text-emerald-400 border border-emerald-500/20">
                        {t('hub.roles.auditor')}
                      </span>
                    )}
                    {user.role === 'admin' && (
                      <span className="rounded bg-sky-500/10 px-1 py-0.2 text-[9px] font-bold text-sky-400 border border-sky-500/20">
                        {t('hub.roles.admin')}
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-zinc-400 truncate max-w-[150px]">{user.email}</div>
                </div>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-zinc-400 group-hover:text-zinc-200 transition-transform duration-150 ${
                    isUserMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {isUserMenuOpen && (
                <div
                  role="menu"
                  aria-label={t('hub.navbar.userMenuOptionsAria')}
                  className="absolute right-0 top-full mt-2 w-64 rounded-2xl border border-zinc-800 bg-zinc-950/95 backdrop-blur-xl p-2 shadow-2xl z-50 animate-in fade-in zoom-in-95 duration-100"
                >
                  {/* Profile Summary Header */}
                  <div className="flex items-center gap-3 p-2.5 rounded-xl bg-zinc-900/70 border border-zinc-800/80 mb-1.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-800 text-zinc-200 font-bold text-xs border border-zinc-700/60">
                      {user.name ? user.name[0].toUpperCase() : <UserIcon className="h-4 w-4" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-zinc-100">{user.name}</div>
                      <div className="truncate text-[11px] text-zinc-400">{user.email}</div>
                      <div className="mt-1">
                        <span
                          className={`inline-block rounded-full border px-2 py-0.2 text-[9px] font-semibold uppercase tracking-wider ${
                            user.role === 'superadmin'
                              ? 'border-amber-500/30 bg-amber-500/10 text-amber-400'
                              : user.role === 'access_manager'
                              ? 'border-indigo-500/30 bg-indigo-500/10 text-indigo-400'
                              : user.role === 'auditor'
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                              : user.role === 'admin'
                              ? 'border-sky-500/30 bg-sky-500/10 text-sky-400'
                              : 'border-zinc-700 bg-zinc-800 text-zinc-300'
                          }`}
                        >
                          {user.role === 'access_manager' ? t('hub.roles.accessManager') : user.role}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Menu Items */}
                  <div className="space-y-0.5">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => openAccountModal('profile')}
                      className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-900 hover:text-white transition group text-left"
                    >
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-sky-500/20 bg-sky-500/10 text-sky-400 group-hover:bg-sky-500/20 transition">
                        <Pencil className="h-3.5 w-3.5" />
                      </div>
                      <div className="flex-1">
                        <div className="font-medium text-zinc-100">{t('account.userMenu.editProfile')}</div>
                        <div className="text-[10px] text-zinc-400">{t('account.userMenu.editProfileSubtitle')}</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => openAccountModal('password')}
                      className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-900 hover:text-white transition group text-left"
                    >
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber-500/20 bg-amber-500/10 text-amber-400 group-hover:bg-amber-500/20 transition">
                        <KeyRound className="h-3.5 w-3.5" />
                      </div>
                      <div className="flex-1">
                        <div className="font-medium text-zinc-100">{t('account.userMenu.changePassword')}</div>
                        <div className="text-[10px] text-zinc-400">{t('hub.navbar.changePasswordSubtitle')}</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsUserMenuOpen(false);
                        logout();
                      }}
                      className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-rose-400 hover:bg-rose-500/10 transition group text-left"
                    >
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-rose-500/20 bg-rose-500/10 text-rose-400 group-hover:bg-rose-500/20 transition">
                        <LogOut className="h-3.5 w-3.5" />
                      </div>
                      <div className="flex-1">
                        <div className="font-medium text-rose-300">{t('account.userMenu.signOut')}</div>
                        <div className="text-[10px] text-rose-400/70">{t('hub.navbar.signOutSubtitle')}</div>
                      </div>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Account Settings Modal (Profile & Change Password) */}
      <AccountModal
        isOpen={isAccountModalOpen}
        initialTab={accountModalTab}
        onClose={() => setIsAccountModalOpen(false)}
      />

      {/* Server Configuration Modal */}
      {allowCustomApiUrl && isServerModalOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsServerModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150"
        >
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-950 p-5 sm:p-6 shadow-2xl">
            <h3 className="text-base font-bold text-zinc-100 mb-1">{t('hub.navbar.serverModalTitle')}</h3>
            <p className="text-xs text-zinc-400 mb-4">
              {t('hub.navbar.serverModalDesc')}
            </p>

            <form onSubmit={handleSaveUrl} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5">{t('hub.navbar.apiBaseUrl')}</label>
                <input
                  type="url"
                  required
                  value={tempUrl}
                  onChange={(e) => {
                    setTempUrl(e.target.value);
                    if (urlError) setUrlError(null);
                  }}
                  placeholder={DEFAULT_API_URL}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 font-mono focus:border-sky-500 focus:outline-none"
                />
                {urlError && (
                  <p className="mt-1.5 text-[11px] text-rose-400">{urlError}</p>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsServerModalOpen(false)}
                  className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900 hover:text-white transition"
                >
                  {t('common.actions.cancel')}
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-md"
                >
                  {t('hub.navbar.saveUrl')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
