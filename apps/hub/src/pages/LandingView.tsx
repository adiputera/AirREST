/**
 * Public self-hosted Desktop & Android download landing page for AirREST Hub.
 *
 * @author Yusuf F. Adiputera
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  FileText,
  LogIn,
  Package,
  Sparkles,
} from 'lucide-react';
import { formatDateTimeOrFallback } from '@airrest/common/date';
import { t } from '@airrest/common/i18n';
import { LandingDownloaderCard } from '../components/landing/LandingDownloaderCard';
import { LandingFeaturesSection } from '../components/landing/LandingFeaturesSection';
import { HubLandingViewProps } from '../extensions/hubExtensions';
import { apiGetLatestRelease } from '../lib/releasesApi';
import {
  OS_METADATA,
  OS_ORDER,
  detectClientOS,
  groupAssetsByOS,
  parseReleaseNotesLines,
  resolveInitialTabOS,
} from '../lib/releases';
import { useHubStore } from '../store/useHubStore';
import { PublicRelease, PublicReleaseAsset, ReleaseOSFamily } from '../types';

/**
 * Renders the public landing page featuring a single tabbed downloader, release notes, and app overview.
 */
export const LandingView: React.FC<HubLandingViewProps> = ({
  isAuthenticated,
  onNavigateLogin,
  onNavigateApp,
  onNavigateDocs,
}) => {
  const apiUrl = useHubStore((state) => state.apiUrl);
  const user = useHubStore((state) => state.user);

  const [release, setRelease] = useState<PublicRelease | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedSha, setCopiedSha] = useState<string | null>(null);

  const detectedOS = useMemo(() => detectClientOS(), []);
  const [selectedTabOS, setSelectedTabOS] = useState<ReleaseOSFamily>(() =>
    resolveInitialTabOS(detectedOS, []),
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
    () => OS_ORDER.filter((os) => groupedAssets[os].length > 0),
    [groupedAssets],
  );

  // Only adjust the active tab when the OS was unknown; preserve detectedOS so missing builds stay explicit.
  useEffect(() => {
    if (detectedOS === 'unknown' && availableOS.length > 0 && !availableOS.includes(selectedTabOS)) {
      setSelectedTabOS(availableOS[0]);
    }
  }, [detectedOS, availableOS, selectedTabOS]);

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

  return (
    <div className="min-h-[100dvh] w-full bg-zinc-950 text-zinc-100">
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-48 left-1/4 h-96 w-96 rounded-full bg-sky-500/10 blur-3xl" />
        <div className="absolute -bottom-48 right-1/4 h-96 w-96 rounded-full bg-indigo-500/10 blur-3xl" />
      </div>

      <header className="relative z-10 border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3.5 sm:gap-4 sm:px-6">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <img
              src={`${import.meta.env.BASE_URL}icons/logo-square.png`}
              alt="AirREST Logo"
              className="h-9 w-9 shrink-0 rounded-xl border border-zinc-800 bg-zinc-900 object-cover"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold tracking-tight text-white">AirREST</span>
                {release?.version && (
                  <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-300 whitespace-nowrap">
                    v{release.version}
                  </span>
                )}
              </div>
              <p className="hidden sm:block text-[11px] text-zinc-400">
                {t('hub.landing.subtitle')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {onNavigateDocs && (
              <button
                type="button"
                onClick={onNavigateDocs}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-xs font-semibold text-zinc-300 whitespace-nowrap hover:border-zinc-700 hover:text-white transition"
              >
                <BookOpen className="h-3.5 w-3.5 text-sky-400" />
                <span>{t('hub.landing.docs')}</span>
              </button>
            )}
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
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 px-3.5 sm:px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shadow-lg shadow-sky-500/20 hover:from-sky-500 hover:to-indigo-500 transition"
                >
                  <span>{t('hub.landing.openHub')}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onNavigateLogin}
                className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 sm:px-4 py-2 text-xs font-semibold text-zinc-100 whitespace-nowrap hover:border-sky-500/50 hover:bg-zinc-800 transition"
              >
                <LogIn className="h-3.5 w-3.5 text-sky-400" />
                <span>{t('hub.landing.signInToHub')}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-14 space-y-10 sm:space-y-14">
        <section className="grid grid-cols-1 gap-6 sm:gap-8 lg:grid-cols-12 lg:items-start">
          <div className="min-w-0 lg:col-span-6 space-y-4 sm:space-y-5">
            <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-[11px] font-semibold text-indigo-300">
              <Package className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t('hub.landing.badge')}</span>
            </span>

            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white leading-tight text-balance">
              {t('hub.landing.heroTitle')}
            </h1>

            <p className="text-sm sm:text-base text-zinc-400 leading-relaxed text-pretty">
              {t('hub.landing.heroDesc')}
            </p>

            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 pt-1">
              <button
                type="button"
                onClick={isAuthenticated ? onNavigateApp : onNavigateLogin}
                className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-2 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 px-4 sm:px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-sky-500/25 hover:from-sky-500 hover:to-indigo-500 transition"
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
                href="#features"
                className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/80 px-4 py-2.5 text-xs font-semibold text-zinc-300 hover:border-zinc-700 hover:text-white transition"
              >
                <Sparkles className="h-3.5 w-3.5 text-sky-400" />
                <span>{t('hub.landing.exploreFeatures')}</span>
              </a>
              {onNavigateDocs && (
                <button
                  type="button"
                  onClick={onNavigateDocs}
                  className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/40 px-4 py-2.5 text-xs font-semibold text-zinc-300 hover:border-zinc-700 hover:text-white transition"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>{t('hub.landing.viewDocs')}</span>
                </button>
              )}
              {release && (
                <a
                  href="#release-notes"
                  className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/40 px-4 py-2.5 text-xs font-semibold text-zinc-400 hover:border-zinc-700 hover:text-zinc-200 transition"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>{t('hub.landing.viewReleaseNotes')}</span>
                </a>
              )}
            </div>
          </div>

          <LandingDownloaderCard
            release={release}
            groupedAssets={groupedAssets}
            availableOS={availableOS}
            detectedOS={detectedOS}
            selectedTabOS={selectedTabOS}
            isLoading={isLoading}
            errorMsg={errorMsg}
            copiedSha={copiedSha}
            onSelectTab={setSelectedTabOS}
            onRetry={() => void loadLatestRelease()}
            onCopySha={(asset) => void handleCopySha(asset)}
          />
        </section>

        {release && availableOS.length > 0 && (
          <section
            id="release-notes"
            data-made-by="yusuf"
            className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6 space-y-4 scroll-mt-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-sky-500/20 bg-sky-500/10 text-sky-400">
                  <FileText className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-zinc-100">
                    {t('hub.landing.releaseNotesTitle', { version: release.version })}
                  </h2>
                  <p className="text-[11px] text-zinc-400">
                    {t('hub.landing.releaseNotesSubtitle', {
                      date: formatDateTimeOrFallback(release.pub_date),
                    })}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {availableOS.map((os) => (
                  <span
                    key={os}
                    className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-medium text-emerald-300"
                  >
                    {OS_METADATA[os].label}
                  </span>
                ))}
              </div>
            </div>

            {notesBlocks.length === 0 ? (
              <p className="text-xs text-zinc-400">{t('hub.landing.noReleaseNotes')}</p>
            ) : (
              <div className="space-y-2 text-xs leading-relaxed text-zinc-300 max-h-96 overflow-y-auto pr-1">
                {notesBlocks.map((block, idx) => {
                  if (block.type === 'heading') {
                    return (
                      <h3 key={idx} className="pt-3 first:pt-0 text-xs font-bold uppercase tracking-wider text-sky-400">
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
          </section>
        )}

        <LandingFeaturesSection />
      </main>

      <footer className="relative z-10 border-t border-zinc-800/80 py-6 text-center text-[11px] text-zinc-500">
        {t('hub.landing.footer')}
      </footer>
    </div>
  );
};
