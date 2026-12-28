import React from 'react';
import { Calendar, Clock } from 'lucide-react';
import { t } from '@airrest/common/i18n';
import { formatAuditTimestamp, resolveAuditActor } from '../lib/audit';

export interface AuditMetadataBannerProps {
  createdAt?: string | null;
  createdByName?: string | null;
  createdByEmail?: string | null;
  createdByInactive?: boolean;
  updatedAt?: string | null;
  lastModifiedByName?: string | null;
  lastModifiedByEmail?: string | null;
  lastModifiedByInactive?: boolean;
  createdLabel?: string;
  updatedLabel?: string;
}

interface AuditEntryProps {
  label: string;
  icon: React.ReactNode;
  timestamp?: string | null;
  actorName?: string | null;
  actorEmail?: string | null;
  actorInactive?: boolean;
}

const AuditEntry: React.FC<AuditEntryProps> = ({
  label,
  icon,
  timestamp,
  actorName,
  actorEmail,
  actorInactive,
}) => {
  const formatted = formatAuditTimestamp(timestamp);
  const actor = resolveAuditActor({
    name: actorName,
    email: actorEmail,
    inactive: actorInactive,
  });

  if (!formatted && !actor) {
    return null;
  }

  return (
    <div className="min-w-0 space-y-0.5">
      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
        {icon}
        <span>{label}</span>
      </div>
      {formatted && (
        <div className="text-xs font-medium text-zinc-200 tabular-nums" title={formatted.iso}>
          {formatted.local}
        </div>
      )}
      {actor && (
        <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[11px] text-zinc-400">
          <span>{t('hub.auditBanner.byActor', { name: actor.name })}</span>
          {actor.email && <span className="break-all">[{actor.email}]</span>}
          {actor.inactive && (
            <span className="inline-flex items-center rounded border border-amber-500/25 bg-amber-500/10 px-1.5 py-0 text-[10px] font-medium text-amber-300">
              {t('hub.auditBanner.inactiveBadge')}
            </span>
          )}
        </div>
      )}
    </div>
  );
};

export const AuditMetadataBanner: React.FC<AuditMetadataBannerProps> = ({
  createdAt,
  createdByName,
  createdByEmail,
  createdByInactive,
  updatedAt,
  lastModifiedByName,
  lastModifiedByEmail,
  lastModifiedByInactive,
  createdLabel,
  updatedLabel,
}) => {
  const hasCreated = Boolean(formatAuditTimestamp(createdAt) || createdByName || createdByEmail);
  const hasUpdated = Boolean(formatAuditTimestamp(updatedAt) || lastModifiedByName || lastModifiedByEmail);

  if (!hasCreated && !hasUpdated) {
    return null;
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-6 border-t border-zinc-800/80 pt-3">
      <AuditEntry
        label={createdLabel ?? t('hub.auditBanner.created')}
        icon={<Calendar className="h-3 w-3 text-zinc-500" />}
        timestamp={createdAt}
        actorName={createdByName}
        actorEmail={createdByEmail}
        actorInactive={createdByInactive}
      />
      <AuditEntry
        label={updatedLabel ?? t('hub.auditBanner.lastModified')}
        icon={<Clock className="h-3 w-3 text-zinc-500" />}
        timestamp={updatedAt}
        actorName={lastModifiedByName}
        actorEmail={lastModifiedByEmail}
        actorInactive={lastModifiedByInactive}
      />
    </div>
  );
};
