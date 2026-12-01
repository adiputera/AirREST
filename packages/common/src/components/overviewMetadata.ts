import type { AuditActorMetadata, ProjectRole } from '../types/api';
import { formatDateTimeDisplay } from '../lib/dateFormat';

export interface OverviewTimestampInfo {
  display: string;
  iso: string;
}

export interface OverviewMetadataInput {
  entityType: 'collection' | 'folder' | 'request' | 'environment';
  isOffline: boolean;
  scopeType: 'workspace' | 'project' | 'offline' | 'offline_workspace';
  isUnsaved?: boolean;
  createdAt?: number;
  updatedAt?: number;
  version?: number;
  minRole?: ProjectRole;
  actorMeta?: AuditActorMetadata | null;
}

export interface ResolvedActorInfo {
  label: string | null;
  name: string | null;
  email: string | null;
  inactive: boolean;
}

export interface ResolvedOverviewMetadata {
  createdAt: OverviewTimestampInfo | null;
  createdByLabel: string | null;
  createdByInactive: boolean;
  createdByActor: ResolvedActorInfo;
  updatedAt: OverviewTimestampInfo | null;
  lastModifiedByLabel: string | null;
  lastModifiedByInactive: boolean;
  lastModifiedByActor: ResolvedActorInfo;
  versionLabel: string | null;
  minRoleLabel: string | null;
  scopeLabel: string;
}

export function formatOverviewTimestamp(ts?: number | null): OverviewTimestampInfo | null {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) {
    return null;
  }
  const date = new Date(ts);
  const display = formatDateTimeDisplay(date);
  if (!display) {
    return null;
  }
  return {
    display,
    iso: date.toISOString(),
  };
}

export function formatOverviewActorLabel(params: {
  id?: string | null;
  name?: string | null;
  email?: string | null;
  inactive?: boolean;
  isOffline: boolean;
  isUnsaved?: boolean;
}): ResolvedActorInfo {
  const { id, name, email, inactive, isOffline, isUnsaved } = params;
  if (isOffline || isUnsaved) {
    return { label: null, name: null, email: null, inactive: false };
  }
  const trimmedName = typeof name === 'string' ? name.trim() : '';
  const trimmedEmail = typeof email === 'string' ? email.trim() : '';
  if (trimmedName) {
    const base = trimmedEmail ? `${trimmedName} [${trimmedEmail}]` : trimmedName;
    return {
      label: inactive ? `${base} (inactive)` : base,
      name: trimmedName,
      email: trimmedEmail || null,
      inactive: Boolean(inactive),
    };
  }
  if (trimmedEmail) {
    return {
      label: inactive ? `${trimmedEmail} (inactive)` : trimmedEmail,
      name: null,
      email: trimmedEmail,
      inactive: Boolean(inactive),
    };
  }
  // Legacy items created before created_by tracking have NULL UUID: omit actor label.
  if (!id) {
    return { label: null, name: null, email: null, inactive: false };
  }
  return { label: '[deleted user]', name: '[deleted user]', email: null, inactive: true };
}

function formatMinRoleLabel(minRole?: ProjectRole, entityType?: OverviewMetadataInput['entityType']): string | null {
  if (!minRole) return null;
  const labelMap: Record<ProjectRole, string> = {
    reader: 'Reader+',
    contributor: 'Contributor+',
    maintainer: 'Maintainer+',
    admin: 'Admin only',
  };
  const label = labelMap[minRole] || minRole;
  return entityType && entityType !== 'collection' && entityType !== 'environment'
    ? `${label} (inherited)`
    : label;
}

export function resolveOverviewMetadata(input: OverviewMetadataInput): ResolvedOverviewMetadata {
  const isOffline = Boolean(input.isOffline || input.scopeType === 'offline' || input.scopeType === 'offline_workspace');
  const isUnsaved = Boolean(input.isUnsaved);
  const meta = input.actorMeta || {};

  const createdActor = formatOverviewActorLabel({
    id: meta.createdBy,
    name: meta.createdByName,
    email: meta.createdByEmail,
    inactive: meta.createdByInactive,
    isOffline,
    isUnsaved,
  });

  const modifiedActor = formatOverviewActorLabel({
    id: meta.lastModifiedBy,
    name: meta.lastModifiedByName,
    email: meta.lastModifiedByEmail,
    inactive: meta.lastModifiedByInactive,
    isOffline,
    isUnsaved,
  });

  const scopeLabel = isUnsaved
    ? 'Unsaved Draft'
    : isOffline
      ? 'Local Offline'
      : input.scopeType === 'project'
        ? 'Team Project'
        : 'Personal Workspace';

  const versionLabel =
    !isOffline && !isUnsaved && typeof input.version === 'number' && input.version > 0
      ? `v${input.version}`
      : null;

  const minRoleLabel =
    !isOffline && !isUnsaved && input.scopeType === 'project'
      ? formatMinRoleLabel(input.minRole || 'reader', input.entityType)
      : null;

  return {
    createdAt: isUnsaved ? null : formatOverviewTimestamp(input.createdAt),
    createdByLabel: createdActor.label,
    createdByInactive: createdActor.inactive,
    createdByActor: createdActor,
    updatedAt: isUnsaved ? null : formatOverviewTimestamp(input.updatedAt),
    lastModifiedByLabel: modifiedActor.label,
    lastModifiedByInactive: modifiedActor.inactive,
    lastModifiedByActor: modifiedActor,
    versionLabel,
    minRoleLabel,
    scopeLabel,
  };
}
