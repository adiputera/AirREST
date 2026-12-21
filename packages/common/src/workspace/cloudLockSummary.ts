import type {
  ApiRequest,
  AuthConfig,
  CloudConfig,
  CloudLockReason,
  Collection,
  Environment,
  OpenContainerTab,
  SessionPolicy,
  SessionPolicyStatus,
  WorkspaceMode,
} from '../types/api';
import { areAuthConfigsEqual, normalizeCollectionAuth, normalizeItemAuth } from '../lib/authHeaders';
import { findCollectionItemById } from '../lib/examples';
import { isRequestModified } from '../lib/requestDiff';
import {
  DEFAULT_OFFLINE_SESSION_POLICY,
  bootstrapLastOnlineVerifiedAt,
  getJwtExpMs,
  isValidSessionPolicy,
} from './sessionLease';
import type { WorkspaceScopeSnapshot } from './scopeSnapshot';

const SECOND_MS = 1_000;
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const TIMER_BUFFER_MS = 50;

export const CHECK_SESSION_LEASE_EVENT = 'airrest:check-session-lease';

export type HardWipeUrgency = 'normal' | 'warning' | 'critical';

export interface HardWipeCountdownDisplay {
  key: 'dh' | 'hm' | 'h' | 'm' | 'ms' | 's';
  days?: number;
  hours?: number;
  minutes?: number;
  seconds?: number;
  urgency: HardWipeUrgency;
}

export interface ResolveHardWipeDeadlineInput {
  lastOnlineVerifiedAt?: number | null;
  lastSyncedAt?: number | null;
  token?: string | null;
  refreshToken?: string | null;
  sessionKind?: CloudConfig['sessionKind'];
  lastKnownSessionPolicy?: SessionPolicy | null;
  sessionPolicyStatus?: SessionPolicyStatus;
  cloudLockReason?: CloudLockReason | null;
}

export interface CloudPendingAndUnsavedInput {
  workspaceMode: WorkspaceMode;
  collections?: Collection[];
  environments?: Environment[];
  tabs?: ApiRequest[];
  openContainerTabs?: OpenContainerTab[];
  containerDescriptionDrafts?: Record<string, string>;
  containerAuthDrafts?: Record<string, AuthConfig>;
  scopeCache?: Record<string, WorkspaceScopeSnapshot>;
}

export interface CloudPendingAndUnsavedStatus {
  hasPendingSync: boolean;
  hasUnsavedChanges: boolean;
}

/**
 * Resolves the earliest upcoming timestamp (ms) when local cloud data will be
 * cleared automatically, combining the offline hard-wipe policy window and
 * password refresh-token expiration. Returns null when no deadline applies or
 * when the system clock is untrusted (`clock_tampered`).
 */
export function resolveHardWipeDeadlineMs(input: ResolveHardWipeDeadlineInput): number | null {
  if (input.cloudLockReason === 'clock_tampered') {
    return null;
  }

  const candidates: number[] = [];

  if (input.sessionKind !== 'provider') {
    const refreshExpMs = getJwtExpMs(input.refreshToken);
    if (refreshExpMs !== null) {
      candidates.push(refreshExpMs);
    }
  }

  const status = input.sessionPolicyStatus ?? 'unknown';
  if (status !== 'unsupported') {
    const effectivePolicy =
      status === 'loaded' && isValidSessionPolicy(input.lastKnownSessionPolicy)
        ? input.lastKnownSessionPolicy
        : DEFAULT_OFFLINE_SESSION_POLICY;

    if (effectivePolicy.offline_hard_wipe_hours > 0) {
      const verifiedAt = bootstrapLastOnlineVerifiedAt({
        lastOnlineVerifiedAt: input.lastOnlineVerifiedAt,
        lastSyncedAt: input.lastSyncedAt,
        token: input.token,
      });
      if (verifiedAt !== null) {
        candidates.push(verifiedAt + effectivePolicy.offline_hard_wipe_hours * HOUR_MS);
      }
    }
  }

  if (candidates.length === 0) {
    return null;
  }
  return Math.min(...candidates);
}

/** Returns the urgency tone for a remaining wipe countdown duration. */
export function getHardWipeUrgency(remainingMs: number): HardWipeUrgency {
  if (remainingMs <= HOUR_MS) return 'critical';
  if (remainingMs <= DAY_MS) return 'warning';
  return 'normal';
}

/**
 * Computes the next adaptive `setTimeout` delay (ms) capped to the next tier
 * boundary so transitions happen on time without overshooting or spinning.
 */
export function getHardWipeTimerDelayMs(remainingMs: number): number {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return 0;
  }

  let intervalMs: number;
  let toBoundaryMs: number;

  if (remainingMs > DAY_MS) {
    intervalMs = 30 * MINUTE_MS;
    toBoundaryMs = remainingMs - DAY_MS + TIMER_BUFFER_MS;
  } else if (remainingMs > HOUR_MS) {
    intervalMs = 15 * MINUTE_MS;
    toBoundaryMs = remainingMs - HOUR_MS + TIMER_BUFFER_MS;
  } else if (remainingMs > 2 * MINUTE_MS) {
    intervalMs = MINUTE_MS;
    toBoundaryMs = remainingMs - 2 * MINUTE_MS + TIMER_BUFFER_MS;
  } else if (remainingMs > MINUTE_MS) {
    intervalMs = 5 * SECOND_MS;
    toBoundaryMs = remainingMs - MINUTE_MS + TIMER_BUFFER_MS;
  } else {
    intervalMs = SECOND_MS;
    toBoundaryMs = remainingMs + TIMER_BUFFER_MS;
  }

  return Math.max(TIMER_BUFFER_MS, Math.min(intervalMs, toBoundaryMs));
}

/**
 * Converts a positive remaining duration into structured rounded-up display
 * parts for localized rendering via `t()`.
 */
export function formatHardWipeCountdown(remainingMs: number): HardWipeCountdownDisplay | null {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return null;
  }

  const urgency = getHardWipeUrgency(remainingMs);

  if (remainingMs > DAY_MS) {
    const totalHours = Math.ceil(remainingMs / HOUR_MS);
    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;
    return { key: 'dh', days, hours, urgency };
  }

  if (remainingMs > HOUR_MS) {
    const totalMinutes = Math.ceil(remainingMs / (15 * MINUTE_MS)) * 15;
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (minutes === 0) {
      return { key: 'h', hours, urgency };
    }
    return { key: 'hm', hours, minutes, urgency };
  }

  if (remainingMs > 2 * MINUTE_MS) {
    const minutes = Math.ceil(remainingMs / MINUTE_MS);
    return { key: 'm', minutes, urgency };
  }

  if (remainingMs > MINUTE_MS) {
    const totalSeconds = Math.ceil(remainingMs / SECOND_MS);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    if (seconds === 0) {
      return { key: 'm', minutes, urgency };
    }
    return { key: 'ms', minutes, seconds, urgency };
  }

  const seconds = Math.ceil(remainingMs / SECOND_MS);
  return { key: 's', seconds, urgency };
}

function hasPendingInScope(collections?: Collection[], environments?: Environment[]): boolean {
  if ((collections || []).some((col) => col._syncStatus === 'pending' || Boolean(col._needsMoveReconciliation))) {
    return true;
  }
  if ((environments || []).some((env) => env._syncStatus === 'pending')) {
    return true;
  }
  return false;
}

function hasUnsavedTabsInScope(tabs?: ApiRequest[], collections?: Collection[]): boolean {
  const safeCollections = collections || [];
  return (tabs || []).some((tab) => isRequestModified(tab, safeCollections));
}

function hasUnsavedContainerDrafts(
  openContainerTabs: OpenContainerTab[] | undefined,
  collections: Collection[] | undefined,
  descriptionDrafts: Record<string, string> | undefined,
  authDrafts: Record<string, AuthConfig> | undefined,
): boolean {
  const hasDescriptionMap = descriptionDrafts && Object.keys(descriptionDrafts).length > 0;
  const hasAuthMap = authDrafts && Object.keys(authDrafts).length > 0;
  if (!hasDescriptionMap && !hasAuthMap) {
    return false;
  }

  const safeCollections = collections || [];
  for (const containerTab of openContainerTabs || []) {
    const hasDescDraft = Boolean(
      descriptionDrafts && Object.prototype.hasOwnProperty.call(descriptionDrafts, containerTab.id),
    );
    const hasAuthDraft = Boolean(
      authDrafts && Object.prototype.hasOwnProperty.call(authDrafts, containerTab.id),
    );
    if (!hasDescDraft && !hasAuthDraft) continue;

    const collection = safeCollections.find((c) => c.id === containerTab.collectionId);
    if (!collection) continue;

    if (containerTab.kind === 'folder' && containerTab.folderId) {
      const folder = findCollectionItemById(collection.items, containerTab.folderId);
      if (!folder || folder.type !== 'folder') continue;
      if (hasDescDraft && descriptionDrafts![containerTab.id] !== (folder.description || '')) {
        return true;
      }
      if (hasAuthDraft) {
        const savedAuth = normalizeItemAuth(folder.auth, 'inherit');
        if (!areAuthConfigsEqual(authDrafts![containerTab.id], savedAuth)) {
          return true;
        }
      }
    } else {
      if (hasDescDraft && descriptionDrafts![containerTab.id] !== (collection.description || '')) {
        return true;
      }
      if (hasAuthDraft) {
        const savedAuth = normalizeCollectionAuth(collection.auth);
        if (!areAuthConfigsEqual(authDrafts![containerTab.id], savedAuth)) {
          return true;
        }
      }
    }
  }

  return false;
}

/**
 * Detects whether any cloud scope (active scope or cached cloud scopes) has
 * pending sync changes or unsaved local edits/drafts.
 */
export function detectCloudPendingAndUnsavedChanges(
  input: CloudPendingAndUnsavedInput,
): CloudPendingAndUnsavedStatus {
  let hasPendingSync = false;
  let hasUnsavedChanges = false;

  if (input.workspaceMode === 'cloud') {
    hasPendingSync = hasPendingInScope(input.collections, input.environments);
    hasUnsavedChanges =
      hasUnsavedTabsInScope(input.tabs, input.collections) ||
      hasUnsavedContainerDrafts(
        input.openContainerTabs,
        input.collections,
        input.containerDescriptionDrafts,
        input.containerAuthDrafts,
      );
  }

  if (hasPendingSync && hasUnsavedChanges) {
    return { hasPendingSync, hasUnsavedChanges };
  }

  for (const snapshot of Object.values(input.scopeCache || {})) {
    if (!hasPendingSync && hasPendingInScope(snapshot.collections, snapshot.environments)) {
      hasPendingSync = true;
    }
    if (!hasUnsavedChanges && hasUnsavedTabsInScope(snapshot.tabs, snapshot.collections)) {
      hasUnsavedChanges = true;
    }
    if (hasPendingSync && hasUnsavedChanges) {
      break;
    }
  }

  return { hasPendingSync, hasUnsavedChanges };
}
