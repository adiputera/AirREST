/**
 * Single consolidated tabbed installer downloader card for the Hub landing page.
 *
 * @author Yusuf F. Adiputera
 */

import React, { useRef } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Loader2,
  Monitor,
  Package,
  RefreshCw,
  Smartphone,
  Terminal,
} from 'lucide-react';
import { formatDateTimeOrFallback } from '@airrest/common/date';
import { t } from '@airrest/common/i18n';
import {
  ClientOS,
  OS_METADATA,
  OS_ORDER,
  formatBytes,
  formatInstallerButtonLabel,
} from '../../lib/releases';
import { PublicRelease, PublicReleaseAsset, ReleaseOSFamily } from '../../types';

export interface LandingDownloaderCardProps {
  release: PublicRelease | null;
  groupedAssets: Record<ReleaseOSFamily, PublicReleaseAsset[]>;
  availableOS: readonly ReleaseOSFamily[];
  detectedOS: ClientOS;
  selectedTabOS: ReleaseOSFamily;
  isLoading: boolean;
  errorMsg: string | null;
  copiedSha: string | null;
  onSelectTab: (os: ReleaseOSFamily) => void;
  onRetry: () => void;
  onCopySha: (asset: PublicReleaseAsset) => void;
}

/**
 * Renders an icon representing the given operating system family.
 */
function renderOSIcon(os: ReleaseOSFamily, sizeClass = 'h-4 w-4'): React.ReactNode {
  if (os === 'android') return <Smartphone className={`${sizeClass} text-emerald-400`} />;
  if (os === 'linux') return <Terminal className={`${sizeClass} text-amber-400`} />;
  return <Monitor className={`${sizeClass} text-sky-400`} />;
}

/**
 * Renders the unified OS-tabbed download card with explicit unavailable-platform messaging.
 */
export const LandingDownloaderCard: React.FC<LandingDownloaderCardProps> = ({
  release,
  groupedAssets,
  availableOS,
  detectedOS,
  selectedTabOS,
  isLoading,
  errorMsg,
  copiedSha,
  onSelectTab,
  onRetry,
  onCopySha,
}) => {
  const tabRefs = useRef<Partial<Record<ReleaseOSFamily, HTMLButtonElement | null>>>({});
  const selectedAssets = groupedAssets[selectedTabOS] ?? [];
  const hasSelectedAssets = selectedAssets.length > 0;
  const hasRelease = Boolean(release && release.assets.length > 0);

  /**
   * Moves tab focus and selection together using roving keyboard navigation.
   */
  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIndex = -1;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % OS_ORDER.length;
    else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + OS_ORDER.length) % OS_ORDER.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = OS_ORDER.length - 1;
    if (nextIndex === -1) return;

    event.preventDefault();
    const nextOS = OS_ORDER[nextIndex];
    onSelectTab(nextOS);
    const nextEl = tabRefs.current[nextOS];
    nextEl?.focus();
    nextEl?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };

  /**
   * Selects a tab and scrolls it into view within the horizontal tab strip on narrow screens.
   */
  const handleSelectOS = (os: ReleaseOSFamily) => {
    onSelectTab(os);
    tabRefs.current[os]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };

  const selectedTabId = `landing-os-tab-${selectedTabOS}`;

  return (
    <div
      data-author="yusuf-adiputera"
      className="lg:col-span-6 rounded-2xl border border-zinc-800 bg-zinc-900/75 p-6 shadow-2xl backdrop-blur-xl space-y-5"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-sky-500/20 bg-sky-500/10">
            {renderOSIcon(selectedTabOS)}
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-zinc-100 truncate">
              {hasRelease && hasSelectedAssets
                ? t('hub.landing.downloadFor', { os: OS_METADATA[selectedTabOS].label })
                : t('hub.landing.downloadDefaultTitle')}
            </h2>
            <p className="text-[11px] text-zinc-400 truncate">
              {release
                ? t('hub.landing.latestReleaseMeta', {
                    version: release.version,
                    date: formatDateTimeOrFallback(release.pub_date),
                  })
                : t('hub.landing.installersSubtitle')}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onRetry}
          disabled={isLoading}
          className="shrink-0 rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-400 hover:text-white transition disabled:opacity-40"
          title={t('hub.landing.refreshAria')}
          aria-label={t('hub.landing.refreshAria')}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-xs text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
          <span>{t('hub.landing.checkingLatest')}</span>
        </div>
      ) : errorMsg ? (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300 space-y-2">
          <p>{errorMsg}</p>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/20 transition"
          >
            <RefreshCw className="h-3 w-3" />
            <span>{t('hub.landing.retry')}</span>
          </button>
        </div>
      ) : !release || !hasRelease ? (
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-6 text-center space-y-2">
          <Package className="mx-auto h-7 w-7 text-zinc-500" />
          <p className="text-xs font-semibold text-zinc-200">{t('hub.landing.emptyTitle')}</p>
          <p className="text-[11px] text-zinc-400">{t('hub.landing.emptyDesc')}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Single-row accessible OS tablist with non-color underline active indicator */}
          <div
            role="tablist"
            aria-label={t('hub.landing.platformTabsAria')}
            className="flex flex-nowrap overflow-x-auto border-b border-zinc-800"
          >
            {OS_ORDER.map((os, index) => {
              const isSelected = selectedTabOS === os;
              const isAvailable = groupedAssets[os].length > 0;
              const isDetected = detectedOS === os;
              return (
                <button
                  key={os}
                  ref={(el) => {
                    tabRefs.current[os] = el;
                  }}
                  type="button"
                  id={`landing-os-tab-${os}`}
                  role="tab"
                  aria-selected={isSelected}
                  tabIndex={isSelected ? 0 : -1}
                  onClick={() => handleSelectOS(os)}
                  onKeyDown={(e) => handleTabKeyDown(e, index)}
                  className={`relative flex-none inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500 ${
                    isSelected
                      ? 'text-white after:content-[\'\'] after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-sky-400'
                      : isAvailable
                        ? 'text-zinc-400 hover:text-zinc-200'
                        : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                      isAvailable ? 'bg-emerald-400' : 'bg-zinc-600'
                    }`}
                    aria-hidden="true"
                  />
                  <span>{OS_METADATA[os].shortLabel}</span>
                  {!isAvailable && (
                    <span className="sr-only"> {t('hub.landing.platformUnavailableSuffix')}</span>
                  )}
                  {isDetected && (
                    <span className="rounded bg-zinc-800 px-1 py-0.5 text-[9px] font-medium text-zinc-300">
                      {t('hub.landing.detectedBadge')}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div
            role="tabpanel"
            aria-labelledby={selectedTabId}
            tabIndex={hasSelectedAssets ? undefined : 0}
          >
            {!hasSelectedAssets ? (
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-300">
                    <AlertCircle className="h-4 w-4" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-xs font-bold text-amber-200">
                      {t('hub.landing.unavailableTitle', {
                        os: OS_METADATA[selectedTabOS].label,
                        version: release.version,
                      })}
                    </h3>
                    <p className="text-[11px] text-zinc-300 leading-relaxed">
                      {t('hub.landing.unavailableDesc', {
                        os: OS_METADATA[selectedTabOS].label,
                      })}
                    </p>
                  </div>
                </div>

                {availableOS.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="text-[11px] text-zinc-400">
                      {t('hub.landing.availableOtherPlatforms')}
                    </span>
                    {availableOS.map((os) => (
                      <button
                        key={os}
                        type="button"
                        onClick={() => handleSelectOS(os)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-[11px] font-semibold text-zinc-200 hover:border-sky-500/50 hover:text-white transition"
                      >
                        {renderOSIcon(os, 'h-3.5 w-3.5')}
                        <span>{OS_METADATA[os].label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-2.5">
                  {selectedAssets.map((asset, idx) => (
                    <div
                      key={`${asset.platform}-${asset.installer_type}`}
                      className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border p-3.5 ${
                        idx === 0
                          ? 'border-sky-500/35 bg-sky-500/5'
                          : 'border-zinc-800 bg-zinc-950/70'
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-zinc-100">
                            {formatInstallerButtonLabel(asset)}
                          </span>
                          <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-mono text-zinc-300">
                            {formatBytes(asset.size_bytes)}
                          </span>
                          {idx === 0 && selectedAssets.length > 1 && (
                            <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                              {t('hub.landing.recommendedBadge')}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-[10px] text-zinc-500 font-mono truncate">
                          <span className="truncate">{asset.file_name}</span>
                          <span aria-hidden="true">•</span>
                          <button
                            type="button"
                            onClick={() => onCopySha(asset)}
                            className="inline-flex items-center gap-1 text-zinc-400 hover:text-sky-400 transition shrink-0"
                            title={`SHA-256: ${asset.sha256}`}
                          >
                            {copiedSha === asset.file_name ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-400" />
                                <span className="text-emerald-400">{t('hub.landing.shaCopied')}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>SHA-256: {asset.sha256.slice(0, 12)}…</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      <a
                        href={asset.download_url}
                        download={asset.file_name}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition shrink-0 ${
                          idx === 0
                            ? 'bg-gradient-to-r from-sky-600 to-indigo-600 text-white shadow-lg shadow-sky-500/20 hover:from-sky-500 hover:to-indigo-500'
                            : 'border border-sky-500/30 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20'
                        }`}
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>{t('hub.landing.download')}</span>
                      </a>
                    </div>
                  ))}
                </div>

                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  {t(OS_METADATA[selectedTabOS].installHintKey)}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
