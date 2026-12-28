/**
 * Mobile-only sidebar header displaying the scope switcher, drawer close button,
 * settings trigger, and cloud user menu.
 *
 * @author Yusuf F. Adiputera
 */

import React from 'react';
import { Settings, X } from 'lucide-react';
import { t } from '../../i18n';
import { ScopeSwitcher } from '../ScopeSwitcher';
import { UserMenu } from '../UserMenu';
import { MobileThemeSegmentedControl } from '../ThemeToggle';

/**
 * Props for `SidebarMobileHeader`.
 */
export interface SidebarMobileHeaderProps {
  isOfflineOnly: boolean;
  isGlobalSslBypassed: boolean;
  onClose?: () => void;
  onOpenSettings?: () => void;
  onOpenModeSelector: () => void;
  onOpenCloudAuth: () => void;
}

/**
 * Renders the mobile-only workspace switcher, settings button, account menu, and theme toggle.
 *
 * @param props Visibility flags and action callbacks.
 * @return Mobile header elements.
 */
export const SidebarMobileHeader: React.FC<SidebarMobileHeaderProps> = ({
  isOfflineOnly,
  isGlobalSslBypassed,
  onClose,
  onOpenSettings,
  onOpenModeSelector,
  onOpenCloudAuth,
}) => {
  return (
    <>
      <div className="md:hidden border-b border-line p-2 pt-[max(env(safe-area-inset-top),10px)] bg-surface/90 space-y-2">
        <div className="flex items-center gap-1.5 w-full">
          <div className="flex-1 min-w-0">
            <ScopeSwitcher
              onOpenModeSelector={onOpenModeSelector}
              onOpenCloudAuth={onOpenCloudAuth}
            />
          </div>

          {onClose && (
            <button
              type="button"
              aria-label={t('header.sidebar.closeAria')}
              onClick={onClose}
              className="rounded-lg p-1.5 text-tx-muted hover:text-tx-primary hover:bg-hover transition shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 w-full min-w-0">
          <button
            type="button"
            onClick={() => {
              onClose?.();
              if (onOpenSettings) {
                onOpenSettings();
              } else {
                window.dispatchEvent(new CustomEvent('airrest:open-settings'));
              }
            }}
            aria-label={t('header.settings.openAria')}
            className={`relative flex items-center justify-center gap-1.5 rounded-lg border border-line bg-card/90 px-2.5 py-1.5 text-xs font-medium text-tx-secondary hover:text-tx-primary hover:bg-hover transition shrink-0 cursor-pointer ${
              isOfflineOnly ? 'w-full' : ''
            }`}
          >
            <Settings className="h-3.5 w-3.5 text-tx-muted shrink-0" />
            <span>{t('sidebar.header.settings')}</span>
            {isGlobalSslBypassed && (
              <span
                className="h-2 w-2 rounded-full bg-amber-500 shrink-0"
                title={t('sidebar.header.sslBypassTitle')}
              />
            )}
          </button>

          {!isOfflineOnly && (
            <div className="min-w-0 flex-1 flex justify-end">
              <UserMenu showMobileLabel onOpenLogin={onOpenCloudAuth} />
            </div>
          )}
        </div>
      </div>

      <MobileThemeSegmentedControl />
    </>
  );
};
