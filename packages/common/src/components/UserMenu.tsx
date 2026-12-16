import React, { useState, useRef, useEffect } from 'react';
import { useBackHandler } from '../lib/backNavigation';
import { User, KeyRound, LogOut, ChevronDown, Pencil } from 'lucide-react';
import { useApiStore } from '../store/useApiStore';
import { isCloudSessionActive } from '../workspace/cloudSession';
import { useAuthProvider, useProductPolicy } from '../context';
import { useStoreContext } from '../store/storeContext';
import { EditProfileModal } from './EditProfileModal';
import { ChangePasswordModal } from './ChangePasswordModal';
import { ConfirmModal } from './ConfirmModal';
import { t } from '../i18n';
import { CloudAuthModal } from './CloudAuthModal';

interface UserMenuProps {
  onOpenLogin?: () => void;
  showMobileLabel?: boolean;
}

export const UserMenu: React.FC<UserMenuProps> = ({ onOpenLogin, showMobileLabel = false }) => {
  const productPolicy = useProductPolicy();
  const authProvider = useAuthProvider();
  const store = useStoreContext() || useApiStore;
  const signingOut = useRef(false);
  const isOfflineOnly = !productPolicy.workspace.cloud;
  const [isOpen, setIsOpen] = useState(false);
  useBackHandler(isOpen, () => setIsOpen(false), 15);
  const [isInternalLoginOpen, setIsInternalLoginOpen] = useState(false);
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [isSignOutConfirmOpen, setIsSignOutConfirmOpen] = useState(false);
  const [avatarError, setAvatarError] = useState(false);

  const menuRef = useRef<HTMLDivElement>(null);

  const cloudConfig = useApiStore((state) => state.cloudConfig);
  const syncStatus = useApiStore((state) => state.syncStatus);
  const syncError = useApiStore((state) => state.syncError);
  const authRequiredNotice = useApiStore((state) => state.authRequiredNotice);
  const setAuthRequiredNotice = useApiStore((state) => state.setAuthRequiredNotice);

  const user = cloudConfig.user;
  useEffect(() => {
    const requireSignIn = (event: Event) => {
      const targetStore = (event as CustomEvent<{ store?: typeof store }>).detail?.store;
      if (targetStore && targetStore !== store) return;
      setIsEditProfileOpen(false);
      setIsChangePasswordOpen(false);
      if (!onOpenLogin) {
        setIsInternalLoginOpen(true);
      }
    };
    window.addEventListener('airrest:auth-required', requireSignIn);
    return () => window.removeEventListener('airrest:auth-required', requireSignIn);
  }, [store, onOpenLogin]);

  // Close dropdown on outside click or escape
  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  // Only render if not offline-only edition
  if (isOfflineOnly) {
    return null;
  }

  // If not logged in, render the user button configured for login
  if (!isCloudSessionActive(cloudConfig)) {
    return (
      <>
        <button
          onClick={() => {
            if (onOpenLogin) {
              onOpenLogin();
            } else {
              setIsInternalLoginOpen(true);
            }
          }}
          aria-label={t('account.userMenu.signInButton')}
          title={t('account.userMenu.signInTooltip')}
          className="group flex items-center gap-1.5 rounded-full border border-line bg-card p-1 pr-2.5 hover:border-sky-500/40 hover:bg-hover transition shadow-sm focus:outline-none focus:ring-1 focus:ring-sky-500"
        >
          {/* Guest / Disconnected Avatar Graphic */}
          <div className="relative flex h-7 w-7 items-center justify-center rounded-full overflow-hidden border border-line bg-element text-tx-muted group-hover:border-sky-500/40 group-hover:bg-sky-500/10 group-hover:text-sky-500 dark:group-hover:text-sky-300 transition shadow-inner">
            <User className="h-3.5 w-3.5" />
            {/* Offline / Unauthenticated dot indicator */}
            <span className="absolute bottom-0 right-0 h-2 w-2 rounded-full bg-zinc-500 ring-2 ring-card" />
          </div>

          <span
            className={`${
              showMobileLabel ? 'inline' : 'hidden lg:inline'
            } text-xs font-medium text-tx-secondary group-hover:text-tx-primary transition whitespace-nowrap`}
          >
            {t('account.userMenu.signInButton')}
          </span>
        </button>

        {!onOpenLogin && (
          <CloudAuthModal
            isOpen={isInternalLoginOpen}
            notice={authRequiredNotice}
            onClose={() => {
              setIsInternalLoginOpen(false);
              setAuthRequiredNotice?.(null);
            }}
          />
        )}
      </>
    );
  }

  const displayName = user?.name || user?.email?.split('@')[0] || 'User';
  const roleName = user?.role || 'member';
  const roleLabel = roleName === 'access_manager' ? t('account.userMenu.accessManagerRole') : roleName;

  const getRoleBadgeStyle = (role?: string | null) => {
    switch (String(role || 'member').toLowerCase()) {
      case 'superadmin':
        return 'border-purple-500/30 bg-purple-500/10 text-purple-700 dark:text-purple-400';
      case 'access_manager':
        return 'border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-400';
      case 'admin':
        return 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-400';
      default:
        return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400';
    }
  };

  return (
    <>
      <div className="relative max-w-full min-w-0" ref={menuRef}>
        {/* User Avatar Button (Top Right) */}
        <button
          onClick={() => setIsOpen(!isOpen)}
          aria-expanded={isOpen}
          aria-label={t('account.userMenu.menuAriaLabel')}
          title={displayName}
          className="group flex max-w-full min-w-0 items-center gap-1.5 rounded-full border border-line bg-card/90 p-1 pr-2 hover:border-line-strong hover:bg-hover transition shadow-sm focus:outline-none focus:ring-1 focus:ring-sky-500"
        >
          {/* Dummy Avatar Graphic or Real Avatar */}
          <div className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full overflow-hidden border border-line bg-gradient-to-tr from-sky-500/20 via-element to-indigo-500/20 text-sky-600 dark:text-sky-300 font-semibold text-[11px] shadow-inner">
            {user?.avatar_url && !avatarError ? (
              <img
                src={user.avatar_url}
                alt={displayName}
                onError={() => setAvatarError(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              /* Dummy user SVG illustration */
              <svg
                className="h-5 w-5 text-sky-600/80 dark:text-sky-300/80 group-hover:text-sky-500 transition"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 4c1.93 0 3.5 1.57 3.5 3.5S13.93 13 12 13s-3.5-1.57-3.5-3.5S10.07 6 12 6zm0 14c-2.03 0-4.43-.82-6.14-2.88C7.55 15.8 9.68 15 12 15s4.45.8 6.14 2.12C16.43 19.18 14.03 20 12 20z" />
              </svg>
            )}
            {/* Online Status Indicator */}
            <span className="absolute bottom-0 right-0 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-card" />
          </div>

          <span
            className={`${
              showMobileLabel ? 'inline-block min-w-0 flex-1' : 'hidden lg:inline-block max-w-[85px] xl:max-w-[120px]'
            } truncate text-xs font-medium text-tx-secondary group-hover:text-tx-primary transition`}
          >
            {displayName}
          </span>
          <ChevronDown
            className={`h-3 w-3 shrink-0 text-tx-muted group-hover:text-tx-primary transition-transform duration-150 ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {/* Dropdown Menu */}
        {isOpen && (
          <div
            className={`absolute right-0 top-full mt-2 w-64 ${
              showMobileLabel ? 'max-w-[min(16rem,calc(85vw-1rem))]' : ''
            } rounded-2xl border border-line bg-surface/95 backdrop-blur-xl p-2 shadow-2xl z-50 animate-in fade-in zoom-in-95 duration-100`}
          >
            {/* Profile Info Header */}
            <div className="flex items-center gap-3 p-2.5 rounded-xl bg-card border border-line mb-1.5">
              <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl overflow-hidden border border-line bg-gradient-to-tr from-sky-500/20 via-element to-indigo-500/20 text-sky-600 dark:text-sky-300 font-bold text-xs shadow-inner">
                {user?.avatar_url && !avatarError ? (
                  <img
                    src={user.avatar_url}
                    alt={displayName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <svg className="h-7 w-7 text-sky-500 dark:text-sky-400" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 4c1.93 0 3.5 1.57 3.5 3.5S13.93 13 12 13s-3.5-1.57-3.5-3.5S10.07 6 12 6zm0 14c-2.03 0-4.43-.82-6.14-2.88C7.55 15.8 9.68 15 12 15s4.45.8 6.14 2.12C16.43 19.18 14.03 20 12 20z" />
                  </svg>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-semibold text-tx-primary">
                    {displayName}
                  </span>
                </div>
                <div className="truncate text-[11px] text-tx-muted">{user?.email}</div>
                <div className="mt-1">
                  <span
                    className={`inline-block rounded-full border px-2 py-0.2 text-[9px] font-semibold uppercase tracking-wider ${getRoleBadgeStyle(
                      roleName
                    )}`}
                  >
                    {roleLabel}
                  </span>
                </div>
              </div>
            </div>

            {/* Menu Items */}
            {syncStatus === 'error' && syncError && (
              <div
                role="alert"
                className="mb-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-[11px] leading-snug text-rose-600 dark:text-rose-300"
              >
                {syncError}
              </div>
            )}
            <div className="space-y-0.5">
              {authProvider.capabilities.editableProfile && (
                <button
                  onClick={() => {
                    setIsOpen(false);
                    setIsEditProfileOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-tx-secondary hover:bg-hover hover:text-tx-primary transition group text-left"
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-sky-500/20 bg-sky-500/10 text-sky-500 dark:text-sky-400 group-hover:bg-sky-500/20 transition">
                    <Pencil className="h-3.5 w-3.5" />
                  </div>
                  <div className="flex-1">
                    <div className="font-medium text-tx-primary">
                      {t('account.userMenu.editProfile')}
                    </div>
                    <div className="text-[10px] text-tx-muted">{t('account.userMenu.editProfileSubtitle')}</div>
                  </div>
                </button>
              )}

              {authProvider.capabilities.passwordChange && (
                <button
                  onClick={() => {
                    setIsOpen(false);
                    setIsChangePasswordOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-tx-secondary hover:bg-hover hover:text-tx-primary transition group text-left"
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-sky-500/20 bg-sky-500/10 text-sky-500 dark:text-sky-400 group-hover:bg-sky-500/20 transition">
                    <KeyRound className="h-3.5 w-3.5" />
                  </div>
                  <div className="flex-1">
                    <div className="font-medium text-tx-primary">
                      {t('account.userMenu.changePassword')}
                    </div>
                    <div className="text-[10px] text-tx-muted">{t('account.userMenu.changePasswordSubtitle')}</div>
                  </div>
                </button>
              )}

              {/* Sign Out (Clear All Data) */}
              <button
                onClick={() => {
                  setIsOpen(false);
                  setIsSignOutConfirmOpen(true);
                }}
                className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-rose-500 dark:text-rose-400 hover:bg-rose-500/10 transition group text-left"
              >
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-rose-500/20 bg-rose-500/10 text-rose-500 dark:text-rose-400 group-hover:bg-rose-500/20 transition">
                  <LogOut className="h-3.5 w-3.5" />
                </div>
                <div className="flex-1">
                  <div className="font-medium text-rose-600 dark:text-rose-300">
                    {t('account.userMenu.signOut')}
                  </div>
                  <div className="text-[10px] text-rose-500/70 dark:text-rose-400/70">{t('account.userMenu.signOutSubtitle')}</div>
                </div>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Edit Profile Modal */}
      {authProvider.capabilities.editableProfile && (
        <EditProfileModal
          isOpen={isEditProfileOpen}
          onClose={() => setIsEditProfileOpen(false)}
        />
      )}

      {/* Change Password Modal */}
      {authProvider.capabilities.passwordChange && (
        <ChangePasswordModal
          isOpen={isChangePasswordOpen}
          onClose={() => setIsChangePasswordOpen(false)}
        />
      )}

      {/* Sign Out Confirmation Modal */}
      <ConfirmModal
        isOpen={isSignOutConfirmOpen}
        onClose={() => setIsSignOutConfirmOpen(false)}
        onConfirm={() => {
          setIsSignOutConfirmOpen(false);
          if (signingOut.current) return;
          signingOut.current = true;
          const runSignOut = async () => {
            const signOutCloud = store.getState().signOutCloud;
            if (signOutCloud) {
              await signOutCloud({ authProvider });
              return;
            }
            const generation = store.getState().getCloudSessionGeneration();
            const config = store.getState().cloudConfig;
            const credentialScope = config.apiUrl?.trim() && config.user?.id?.trim()
              ? { apiUrl: config.apiUrl.trim(), userId: config.user.id.trim() }
              : undefined;
            try {
              await authProvider.signOut?.({
                apiUrl: config.apiUrl || '',
                user: config.user,
                accessToken: config.token,
                refreshToken: config.refreshToken,
              });
            } catch (error) {
              console.warn('Provider sign-out failed:', error);
            }
            try {
              if (store.getState().getCloudSessionGeneration() !== generation || store.getState().cloudConfig !== config) return;
              const clearCloudCredentials = store.getState().clearCloudCredentials;
              if (clearCloudCredentials) await clearCloudCredentials(credentialScope || undefined);
              if (store.getState().getCloudSessionGeneration() === generation && store.getState().cloudConfig === config) {
                store.getState().logoutCloud();
              }
            } catch (error) {
              console.warn('Sign-out could not clear protected credentials:', error);
              if (store.getState().getCloudSessionGeneration() === generation) {
                store.setState({ syncStatus: 'error', syncError: t('account.userMenu.signOutCredentialError') });
              }
            }
          };
          void runSignOut()
            .catch((error) => console.warn('Unexpected sign-out failure:', error))
            .finally(() => {
              signingOut.current = false;
            });
        }}
        title={t('account.userMenu.signOutConfirmTitle')}
        message={t('account.userMenu.signOutConfirmMessage')}
        confirmText={t('account.userMenu.signOutConfirmAction')}
        variant="danger"
      />
    </>
  );
};
