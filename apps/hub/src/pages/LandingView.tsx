/**
 * Public self-hosted Desktop & Android download landing page for AirREST Hub.
 *
 * @author Yusuf F. Adiputera
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  Gauge,
  KeyRound,
  Layers,
  Loader2,
  LogIn,
  Monitor,
  Package,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Terminal,
} from 'lucide-react';
import { formatDateTimeOrFallback } from '@airrest/common/date';
import { t } from '@airrest/common/i18n';
import { HubLandingViewProps } from '../extensions/hubExtensions';
import { apiGetLatestRelease } from '../lib/releasesApi';
import {
  OS_METADATA,
  detectClientOS,
  formatBytes,
  formatInstallerButtonLabel,
  groupAssetsByOS,
  parseReleaseNotesLines,
} from '../lib/releases';
import { useHubStore } from '../store/useHubStore';
import { PublicRelease, PublicReleaseAsset, ReleaseOSFamily } from '../types';

const ALL_OS_TABS: readonly ReleaseOSFamily[] = ['windows', 'macos', 'linux', 'android'];

const FEATURE_HIGHLIGHTS = [
  { icon: Layers, titleKey: 'hub.landing.feature.syncTitle', descKey: 'hub.landing.feature.syncDesc' },
  { icon: Gauge, titleKey: 'hub.landing.feature.perfTitle', descKey: 'hub.landing.feature.perfDesc' },
  { icon: KeyRound, titleKey: 'hub.landing.feature.authTitle', descKey: 'hub.landing.feature.authDesc' },
  { icon: ShieldCheck, titleKey: 'hub.landing.feature.governanceTitle', descKey: 'hub.landing.feature.governanceDesc' },
] as const;

export const LandingView: React.FC<HubLandingViewProps> = ({
  isAuthenticated,
  onNavigateLogin,
  onNavigateApp,
}) => {
  const apiUrl = useHubStore((state) => state.apiUrl);
  const user = useHubStore((state) => state.user);

  const [release, setRelease] = useState<PublicRelease | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedSha, setCopiedSha] = useState<string | null>(null);

  const detectedOS = useMemo(() => detectClientOS(), []);
  const [selectedTabOS, setSelectedTabOS] = useState<ReleaseOSFamily>(() =>
    detectedOS === 'unknown' ? 'windows' : detectedOS,
  );

  const loadLatestRelease = async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const latest = await apiGetLatestRelease(apiUrl);
      setRelease(latest);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : t('hub.landing.loadErrorFallback'));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadLatestRelease();
  }, [apiUrl]);

  const groupedAssets = useMemo(() => groupAssetsByOS(release?.assets ?? []), [release]);
  const availableOS = useMemo(
    () => ALL_OS_TABS.filter((os) => groupedAssets[os].length > 0),
    [groupedAssets],
  );
  const primaryOS: ReleaseOSFamily = useMemo(() => {
    if (detectedOS !== 'unknown' && groupedAssets[detectedOS].length > 0) {
      return detectedOS;
    }
    return availableOS[0] ?? 'windows';
  }, [detectedOS, groupedAssets, availableOS]);

  useEffect(() => {
    if (availableOS.length > 0 && !availableOS.includes(selectedTabOS)) {
      setSelectedTabOS(primaryOS);
    }
  }, [availableOS, primaryOS, selectedTabOS]);

  const notesBlocks = useMemo(() => parseReleaseNotesLines(release?.notes ?? ''), [release?.notes]);

  const handleCopySha = async (asset: PublicReleaseAsset) => {
    try {
      await navigator.clipboard?.writeText(asset.sha256);
      setCopiedSha(asset.file_name);
      setTimeout(() => {
        setCopiedSha((prev) => (prev === asset.file_name ? null : prev));
      }, 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts.
    }
  };

  const primaryAssets = groupedAssets[primaryOS] ?? [];
  const activeTabAssets = groupedAssets[selectedTabOS] ?? [];

  const renderOSIcon = (os: ReleaseOSFamily) => {
    if (os === 'android') return <Smartphone className="h-4 w-4 text-emerald-400" />;
    if (os === 'linux') return <Terminal className="h-4 w-4 text-amber-400" />;
    return <Monitor className="h-4 w-4 text-sky-400" />;
  };

  return (
    <div className="min-h-[100dvh] w-full bg-zinc-950 text-zinc-100">
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-48 left-1/4 h-96 w-96 rounded-full bg-sky-500/10 blur-3xl" />
        <div className="absolute -bottom-48 right-1/4 h-96 w-96 rounded-full bg-indigo-500/10 blur-3xl" />
      </div>

      <header className="relative z-10 border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <img
              src={`${import.meta.env.BASE_URL}icons/logo-square.png`}
              alt="AirREST Logo"
              className="h-9 w-9 rounded-xl border border-zinc-800 bg-zinc-900 object-cover"
            />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold tracking-tight text-white">AirREST</span>
                {release?.version && (
                  <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                    v{release.version}
                  </span>
                )}
              </div>
              <p className="hidden sm:block text-[11px] text-zinc-400">
                {t('hub.landing.subtitle')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {isAuthenticated ? (
              <>
                {user?.name && (
                  <span className="hidden md:inline-block rounded-lg border border-zinc-800 bg-zinc-900/70 px-2.5 py-1 text-xs text-zinc-300">
                    {user.name}
                  </span>
                )}
                <button
                  type="button"
                  onClick={onNavigateApp}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-sky-500/20 hover:from-sky-500 hover:to-indigo-500 transition"
                >
                  <span>{t('hub.landing.openHub')}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onNavigateLogin}
                className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-100 hover:border-sky-500/50 hover:bg-zinc-800 transition"
              >
                <LogIn className="h-3.5 w-3.5 text-sky-400" />
                <span>{t('hub.landing.signInToHub')}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14 space-y-12">
        <section className="grid gap-8 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-6 space-y-5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-[11px] font-semibold text-indigo-300">
              <Package className="h-3.5 w-3.5" />
              <span>{t('hub.landing.badge')}</span>
            </span>

            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white leading-tight">
              {t('hub.landing.heroTitle')}
            </h1>

            <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
              {t('hub.landing.heroDesc')}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={isAuthenticated ? onNavigateApp : onNavigateLogin}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-sky-500/25 hover:from-sky-500 hover:to-indigo-500 transition"
              >
                {isAuthenticated ? (
                  <>
                    <span>{t('hub.landing.openHubWorkspace')}</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                ) : (
                  <>
                    <LogIn className="h-4 w-4" />
                    <span>{t('hub.landing.signInToHub')}</span>
                  </>
                )}
              </button>
              <a
                href="#all-platforms"
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/80 px-4 py-2.5 text-xs font-semibold text-zinc-300 hover:border-zinc-700 hover:text-white transition"
              >
                <Download className="h-3.5 w-3.5 text-sky-400" />
                <span>{t('hub.landing.viewAllPlatforms')}</span>
              </a>
            </div>
          </div>

          <div className="lg:col-span-6 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6 shadow-2xl backdrop-blur-xl">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-500/20 bg-sky-500/10">
                  {renderOSIcon(primaryOS)}
                </div>
                <div>
                  <h2 className="text-sm font-bold text-zinc-100">
                    {release
                      ? t('hub.landing.downloadFor', { os: OS_METADATA[primaryOS].label })
                      : t('hub.landing.downloadDefaultTitle')}
                  </h2>
                  <p className="text-[11px] text-zinc-400">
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
                onClick={() => void loadLatestRelease()}
                disabled={isLoading}
                className="rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-400 hover:text-white transition disabled:opacity-40"
                title={t('hub.landing.refreshAria')}
                aria-label={t('hub.landing.refreshAria')}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {isLoading ? (
              <div className="flex items-center justify-center gap-2 py-10 text-xs text-zinc-400">
                <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
                <span>{t('hub.landing.checkingLatest')}</span>
              </div>
            ) : errorMsg ? (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300 space-y-2">
                <p>{errorMsg}</p>
                <button
                  type="button"
                  onClick={() => void loadLatestRelease()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/20 transition"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>{t('hub.landing.retry')}</span>
                </button>
              </div>
            ) : !release || release.assets.length === 0 ? (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-6 text-center space-y-2">
                <Package className="mx-auto h-7 w-7 text-zinc-500" />
                <p className="text-xs font-semibold text-zinc-200">{t('hub.landing.emptyTitle')}</p>
                <p className="text-[11px] text-zinc-400">{t('hub.landing.emptyDesc')}</p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className={`grid gap-2.5 ${primaryAssets.length > 1 ? 'sm:grid-cols-2' : 'grid-cols-1'}`}>
                  {primaryAssets.map((asset, idx) => (
                    <a
                      key={`${asset.platform}-${asset.installer_type}`}
                      href={asset.download_url}
                      download={asset.file_name}
                      className={`flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-xs font-semibold transition ${
                        idx === 0
                          ? 'bg-gradient-to-r from-sky-600 to-indigo-600 text-white shadow-lg shadow-sky-500/20 hover:from-sky-500 hover:to-indigo-500'
                          : 'border border-zinc-700 bg-zinc-950 text-zinc-100 hover:border-sky-500/50 hover:bg-zinc-800'
                      }`}
                    >
                      <span className="truncate">{formatInstallerButtonLabel(asset)}</span>
                      <span className="flex items-center gap-1.5 shrink-0 text-[10px] opacity-85">
                        <span>{formatBytes(asset.size_bytes)}</span>
                        <Download className="h-3.5 w-3.5" />
                      </span>
                    </a>
                  ))}
                </div>
                <p className="text-[11px] text-zinc-400">
                  {t(OS_METADATA[primaryOS].installHintKey)}
                </p>
              </div>
            )}
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURE_HIGHLIGHTS.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.titleKey} className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-sky-500/20 bg-sky-500/10 text-sky-400">
                  <Icon className="h-4 w-4" />
                </div>
                <h3 className="text-xs font-bold text-zinc-100">{t(item.titleKey)}</h3>
                <p className="text-[11px] text-zinc-400 leading-relaxed">{t(item.descKey)}</p>
              </div>
            );
          })}
        </section>

        {release && availableOS.length > 0 && (
          <section id="all-platforms" className="grid gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="text-base font-bold text-zinc-100">
                  {t('hub.landing.allPlatformsTitle')}
                </h2>
                <div className="flex flex-wrap gap-1.5">
                  {availableOS.map((os) => {
                    const active = selectedTabOS === os;
                    return (
                      <button
                        key={os}
                        type="button"
                        onClick={() => setSelectedTabOS(os)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                          active
                            ? 'bg-sky-600 text-white'
                            : 'border border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {OS_METADATA[os].shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              <p className="text-[11px] text-zinc-400">
                {t(OS_METADATA[selectedTabOS].installHintKey)}
              </p>

              <div className="space-y-2.5">
                {activeTabAssets.map((asset) => (
                  <div
                    key={`${asset.platform}-${asset.installer_type}`}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-zinc-100">
                          {formatInstallerButtonLabel(asset)}
                        </span>
                        <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-mono text-zinc-300">
                          {formatBytes(asset.size_bytes)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[10px] text-zinc-500 font-mono truncate">
                        <span className="truncate">{asset.file_name}</span>
                        <span>•</span>
                        <button
                          type="button"
                          onClick={() => void handleCopySha(asset)}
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
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3.5 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 transition shrink-0"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{t('hub.landing.download')}</span>
                    </a>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-zinc-100">
                  {t('hub.landing.releaseNotesTitle', { version: release.version })}
                </h2>
                <span className="text-[11px] text-zinc-400">
                  {formatDateTimeOrFallback(release.pub_date)}
                </span>
              </div>

              {notesBlocks.length === 0 ? (
                <p className="text-xs text-zinc-400">{t('hub.landing.noReleaseNotes')}</p>
              ) : (
                <div className="space-y-2 text-xs leading-relaxed text-zinc-300 max-h-80 overflow-y-auto pr-1">
                  {notesBlocks.map((block, idx) => {
                    if (block.type === 'heading') {
                      return (
                        <h3 key={idx} className="pt-2 first:pt-0 text-xs font-bold uppercase tracking-wider text-sky-400">
                          {block.text}
                        </h3>
                      );
                    }
                    if (block.type === 'bullet') {
                      return (
                        <div key={idx} className="flex items-start gap-2">
                          <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-sky-400 shrink-0" />
                          <span>{block.text}</span>
                        </div>
                      );
                    }
                    return <p key={idx} className="text-zinc-300">{block.text}</p>;
                  })}
                </div>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
};
