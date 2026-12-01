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
