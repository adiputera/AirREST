import { formatDateTimeDisplay } from '@airrest/common/date';

export interface AuditActorInput {
  name?: string | null;
  email?: string | null;
  inactive?: boolean;
}

export interface AuditTimestamp {
  local: string;
  iso: string;
}

export interface AuditActorDisplay {
  name: string;
  email: string;
  inactive: boolean;
}

export function formatAuditTimestamp(value?: string | null): AuditTimestamp | null {
  if (!value) return null;
  const date = new Date(value);
  const local = formatDateTimeDisplay(date);
  if (!local) return null;
  return {
    local,
    iso: date.toISOString(),
  };
}

export function resolveAuditActor(actor: AuditActorInput): AuditActorDisplay | null {
  const name = actor.name?.trim() || '';
  const email = actor.email?.trim() || '';
  if (!name && !email) return null;
  return {
    name: name || email,
    email: name && email ? email : '',
    inactive: Boolean(actor.inactive),
  };
}

export interface AuditMetadataEntry {
  key: string;
  label: string;
  value: string;
  isComplex: boolean;
}

export function formatAuditMetadataEntries(metadata?: Record<string, unknown> | null): AuditMetadataEntry[] {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return [];
  }
  const entries: AuditMetadataEntry[] = [];
  for (const [key, raw] of Object.entries(metadata)) {
    if (raw === undefined || raw === null || raw === '') continue;
    const label = key.replace(/_/g, ' ');
    if (typeof raw === 'object') {
      entries.push({
        key,
        label,
        value: JSON.stringify(raw),
        isComplex: true,
      });
    } else {
      entries.push({
        key,
        label,
        value: String(raw),
        isComplex: false,
      });
    }
  }
  return entries;
}
