/**
 * Detailed AirREST application feature showcase and platform capability overview for the landing page.
 *
 * @author Yusuf F. Adiputera
 */

import React from 'react';
import {
  CheckCircle2,
  FolderTree,
  Gauge,
  Globe,
  KeyRound,
  Layers,
  Monitor,
  Smartphone,
  Sparkles,
  Terminal,
  Users,
} from 'lucide-react';
import { t, type MessageKey, type MessageParams } from '@airrest/common/i18n';

type PlainMessageKey = {
  [K in MessageKey]: MessageParams<K> extends undefined ? K : never;
}[MessageKey];

interface FeatureGroup {
  id: string;
  icon: React.ComponentType<{ className?: string }>;
  accentClass: string;
  titleKey: PlainMessageKey;
  summaryKey: PlainMessageKey;
  itemKeys: readonly PlainMessageKey[];
}

interface PlatformCard {
  id: string;
  icon: React.ComponentType<{ className?: string }>;
  accentClass: string;
  titleKey: PlainMessageKey;
  badgeKey: PlainMessageKey;
  descKey: PlainMessageKey;
}

const FEATURE_GROUPS: readonly FeatureGroup[] = [
  {
    id: 'builder',
    icon: Layers,
    accentClass: 'border-sky-500/20 bg-sky-500/10 text-sky-400',
    titleKey: 'hub.landing.features.builder.title',
    summaryKey: 'hub.landing.features.builder.summary',
    itemKeys: [
      'hub.landing.features.builder.item1',
      'hub.landing.features.builder.item2',
      'hub.landing.features.builder.item3',
      'hub.landing.features.builder.item4',
    ],
  },
  {
    id: 'collections',
    icon: FolderTree,
    accentClass: 'border-indigo-500/20 bg-indigo-500/10 text-indigo-400',
    titleKey: 'hub.landing.features.collections.title',
    summaryKey: 'hub.landing.features.collections.summary',
    itemKeys: [
      'hub.landing.features.collections.item1',
      'hub.landing.features.collections.item2',
      'hub.landing.features.collections.item3',
      'hub.landing.features.collections.item4',
    ],
  },
  {
    id: 'auth',
    icon: KeyRound,
    accentClass: 'border-amber-500/20 bg-amber-500/10 text-amber-400',
    titleKey: 'hub.landing.features.auth.title',
    summaryKey: 'hub.landing.features.auth.summary',
    itemKeys: [
      'hub.landing.features.auth.item1',
      'hub.landing.features.auth.item2',
      'hub.landing.features.auth.item3',
      'hub.landing.features.auth.item4',
    ],
  },
  {
    id: 'scripting',
    icon: Terminal,
    accentClass: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-400',
    titleKey: 'hub.landing.features.scripting.title',
    summaryKey: 'hub.landing.features.scripting.summary',
    itemKeys: [
      'hub.landing.features.scripting.item1',
      'hub.landing.features.scripting.item2',
      'hub.landing.features.scripting.item3',
      'hub.landing.features.scripting.item4',
    ],
  },
  {
    id: 'runner',
    icon: Gauge,
    accentClass: 'border-rose-500/20 bg-rose-500/10 text-rose-400',
    titleKey: 'hub.landing.features.runner.title',
    summaryKey: 'hub.landing.features.runner.summary',
    itemKeys: [
      'hub.landing.features.runner.item1',
      'hub.landing.features.runner.item2',
      'hub.landing.features.runner.item3',
      'hub.landing.features.runner.item4',
    ],
  },
  {
    id: 'sync',
    icon: Users,
    accentClass: 'border-cyan-500/20 bg-cyan-500/10 text-cyan-400',
    titleKey: 'hub.landing.features.sync.title',
    summaryKey: 'hub.landing.features.sync.summary',
    itemKeys: [
      'hub.landing.features.sync.item1',
      'hub.landing.features.sync.item2',
      'hub.landing.features.sync.item3',
      'hub.landing.features.sync.item4',
    ],
  },
];

const PLATFORM_CARDS: readonly PlatformCard[] = [
  {
    id: 'desktop',
    icon: Monitor,
    accentClass: 'border-sky-500/20 bg-sky-500/10 text-sky-400',
    titleKey: 'hub.landing.platforms.desktop.title',
    badgeKey: 'hub.landing.platforms.desktop.badge',
    descKey: 'hub.landing.platforms.desktop.desc',
  },
  {
    id: 'android',
    icon: Smartphone,
    accentClass: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-400',
    titleKey: 'hub.landing.platforms.android.title',
    badgeKey: 'hub.landing.platforms.android.badge',
    descKey: 'hub.landing.platforms.android.desc',
  },
  {
    id: 'ios',
    icon: Smartphone,
    accentClass: 'border-amber-500/20 bg-amber-500/10 text-amber-400',
    titleKey: 'hub.landing.platforms.ios.title',
    badgeKey: 'hub.landing.platforms.ios.badge',
    descKey: 'hub.landing.platforms.ios.desc',
  },
  {
    id: 'browser',
    icon: Globe,
    accentClass: 'border-indigo-500/20 bg-indigo-500/10 text-indigo-400',
    titleKey: 'hub.landing.platforms.browser.title',
    badgeKey: 'hub.landing.platforms.browser.badge',
    descKey: 'hub.landing.platforms.browser.desc',
  },
];

/**
 * Renders the comprehensive AirREST app feature overview and runtime platform cards.
 */
export const LandingFeaturesSection: React.FC = () => {
  return (
    <section
      id="features"
      data-creator="adiputera"
      className="space-y-8 scroll-mt-6"
    >
      <div className="max-w-2xl space-y-3">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-[11px] font-semibold text-sky-300">
          <Sparkles className="h-3.5 w-3.5" />
          <span>{t('hub.landing.features.badge')}</span>
        </span>
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
          {t('hub.landing.features.title')}
        </h2>
        <p className="text-sm text-zinc-400 leading-relaxed">
          {t('hub.landing.features.subtitle')}
        </p>
      </div>

      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {FEATURE_GROUPS.map((group) => {
          const Icon = group.icon;
          return (
            <article
              key={group.id}
              className="flex flex-col rounded-2xl border border-zinc-800 bg-zinc-900/55 p-6 space-y-4 hover:border-zinc-700/90 transition-colors"
            >
              <div className="flex items-start gap-3">
                <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${group.accentClass}`}>
                  <Icon className="h-4 w-4" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-zinc-100">
                    {t(group.titleKey)}
                  </h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    {t(group.summaryKey)}
                  </p>
                </div>
              </div>

              <ul className="space-y-2.5 border-t border-zinc-800/80 pt-4 text-xs text-zinc-300 leading-relaxed">
                {group.itemKeys.map((itemKey) => (
                  <li key={itemKey} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400/90" />
                    <span>{t(itemKey)}</span>
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>

      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/45 p-6 space-y-5">
        <h3 className="text-base font-bold text-zinc-100">
          {t('hub.landing.platforms.title')}
        </h3>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {PLATFORM_CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.id}
                className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${card.accentClass}`}>
                      <Icon className="h-4 w-4" />
                    </div>
                    <h4 className="text-xs font-bold text-zinc-100">
                      {t(card.titleKey)}
                    </h4>
                  </div>
                  <span className="rounded-full border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] font-medium text-zinc-300 shrink-0">
                    {t(card.badgeKey)}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  {t(card.descKey)}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
