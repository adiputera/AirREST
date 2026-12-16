import React from 'react';
import { Calendar, ChevronDown, ChevronUp, Clock, GitCommit, Globe, Shield } from 'lucide-react';
import {
  resolveOverviewMetadata,
  type OverviewMetadataInput,
  type ResolvedActorInfo,
} from './overviewMetadata';
import { t } from '../i18n';

export interface OverviewMetadataCardProps extends OverviewMetadataInput {
  compact?: boolean;
  datesOnly?: boolean;
  collapsible?: boolean;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
}

const OverviewActorLine: React.FC<{ actor: ResolvedActorInfo }> = ({ actor }) => {
  if (!actor.label) return null;

  return (
    <div
      className={`flex flex-wrap items-baseline gap-x-1 text-[11px] leading-snug ${
        actor.inactive ? 'text-amber-600 dark:text-amber-400' : 'text-tx-muted'
      }`}
      title={actor.label}
    >
      {actor.name && (
        <span className="break-words">
          {actor.name === '[deleted user]' ? actor.name : t('collections.metadata.byActor', { name: actor.name })}
        </span>
      )}
      {!actor.name && actor.email && <span>{t('collections.metadata.byPrefix')}</span>}
      {actor.email && <span className="break-all">[{actor.email}]</span>}
      {actor.inactive && actor.name !== '[deleted user]' && <span>{t('collections.metadata.inactiveSuffix')}</span>}
    </div>
  );
};

export const OverviewMetadataCard: React.FC<OverviewMetadataCardProps> = ({
  compact = false,
  datesOnly = false,
  collapsible = false,
  isExpanded = true,
  onToggleExpand,
  ...input
}) => {
  const resolved = resolveOverviewMetadata(input);
  const showBody = !collapsible || isExpanded;

  return (
    <section
      aria-label={t('collections.metadata.overviewDetailsAria')}
      className={`@container shrink-0 rounded-xl border border-line bg-card/60 ${compact ? 'p-2.5 sm:p-3 mb-2.5' : 'p-3.5 mb-3'}`}
    >
      {collapsible && (
        <button
          type="button"
          onClick={onToggleExpand}
          aria-expanded={isExpanded}
          className="flex w-full items-center justify-between gap-2 text-left text-[11px] text-tx-muted hover:text-tx-primary transition"
        >
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            <Clock className="h-3 w-3 shrink-0 text-tx-faint" />
            <span className="font-semibold uppercase tracking-wider text-[10px] text-tx-faint shrink-0">
              {t('collections.metadata.lastModified')}
            </span>
            <span
              className="truncate text-xs font-medium text-tx-primary"
              title={resolved.updatedAt?.iso || undefined}
            >
              {resolved.updatedAt ? resolved.updatedAt.display : input.isUnsaved ? t('collections.metadata.notSavedYet') : '—'}
            </span>
          </span>
          <span className="flex items-center gap-1 shrink-0 text-[10px] font-medium text-tx-faint">
            <span>{isExpanded ? t('collections.metadata.hide') : t('collections.metadata.details')}</span>
            {isExpanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </span>
        </button>
      )}

      {showBody && (
        <div
          className={`${
            datesOnly
              ? 'grid grid-cols-1 gap-2.5 @md:grid-cols-2'
              : 'grid grid-cols-1 gap-3 @md:grid-cols-2 @4xl:grid-cols-4'
          }${collapsible ? ' mt-2 border-t border-line/80 pt-2.5' : ''}`}
        >
        {/* Created */}
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-tx-faint">
            <Calendar className="h-3 w-3 shrink-0" />
            <span>{t('collections.metadata.created')}</span>
          </div>
          <div
            className="text-xs font-medium text-tx-primary break-words"
            title={resolved.createdAt?.iso || undefined}
          >
            {resolved.createdAt ? resolved.createdAt.display : input.isUnsaved ? t('collections.metadata.notSavedYet') : '—'}
          </div>
          <OverviewActorLine actor={resolved.createdByActor} />
        </div>

        {/* Last Modified */}
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-tx-faint">
            <Clock className="h-3 w-3 shrink-0" />
            <span>{t('collections.metadata.lastModified')}</span>
          </div>
          <div
            className="text-xs font-medium text-tx-primary break-words"
            title={resolved.updatedAt?.iso || undefined}
          >
            {resolved.updatedAt ? resolved.updatedAt.display : input.isUnsaved ? t('collections.metadata.notSavedYet') : '—'}
          </div>
          <OverviewActorLine actor={resolved.lastModifiedByActor} />
        </div>

        {/* Scope */}
        {!datesOnly && (
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-tx-faint">
              <Globe className="h-3 w-3 shrink-0" />
              <span>{t('collections.metadata.scope')}</span>
            </div>
            <div className="text-xs font-medium text-tx-primary break-words">
              {resolved.scopeLabel}
            </div>
            {resolved.minRoleLabel && (
              <div className="flex items-center gap-1 text-[11px] text-tx-muted break-words" title={resolved.minRoleLabel}>
                <Shield className="h-3 w-3 shrink-0 text-sky-500/80" />
                <span>{t('collections.metadata.minRole', { role: resolved.minRoleLabel })}</span>
              </div>
            )}
          </div>
        )}

        {/* Version (Cloud only) or Storage Note */}
        {!datesOnly && (resolved.versionLabel ? (
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-tx-faint">
              <GitCommit className="h-3 w-3 shrink-0" />
              <span>{t('collections.metadata.version')}</span>
            </div>
            <div className="font-mono text-xs font-semibold text-tx-primary">
              {resolved.versionLabel}
            </div>
            <div className="text-[11px] text-tx-muted">
              {t('collections.metadata.cloudRevision')}
            </div>
          </div>
        ) : (
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-tx-faint">
              <GitCommit className="h-3 w-3 shrink-0" />
              <span>{t('collections.metadata.storage')}</span>
            </div>
            <div className="text-xs font-medium text-tx-primary">
              {input.isUnsaved ? t('collections.metadata.inMemoryTab') : t('collections.metadata.localStorage')}
            </div>
            <div className="text-[11px] text-tx-muted">
              {input.isUnsaved ? t('collections.metadata.saveToTrackHistory') : t('collections.metadata.syncedLocally')}
            </div>
          </div>
        ))}
        </div>
      )}
    </section>
  );
};
