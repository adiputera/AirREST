import type {
  CloudLockReason,
  SessionPolicy,
  SessionPolicyStatus,
} from '../types/api';

export const DEFAULT_OFFLINE_SESSION_POLICY: SessionPolicy = {
  offline_grace_minutes: 60,
  offline_hard_wipe_hours: 24,
  require_online_on_startup: false,
};

export const CLOCK_ROLLBACK_TOLERANCE_MS = 60_000;

export const OFFLINE_LOCK_EXPIRED_MESSAGE =
  'Offline grace period expired. Make sure you have an active internet connection and can reach the server to verify your session.';
export const STARTUP_VERIFICATION_REQUIRED_MESSAGE =
  'Online verification is required on startup. Make sure you have an active internet connection and can reach the server to verify your session.';
export const CLOCK_TAMPERED_MESSAGE =
  'System clock rollback detected. Make sure you have an active internet connection and can reach the server to re-verify your session.';
export const OFFLINE_HARD_WIPE_MESSAGE =
  'Your cloud session was cleared after exceeding the offline retention window. Please sign in again.';

function decodeJwtPayloadJson(token?: string | null): Record<string, unknown> | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) return null;
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let buffer = 0;
  let bits = 0;
  const bytes: number[] = [];
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (ch === '=') break;
    const value = alphabet.indexOf(ch);
    if (value === -1) return null;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  let percentEncoded = '';
  for (let i = 0; i < bytes.length; i++) {
    percentEncoded += '%' + bytes[i].toString(16).padStart(2, '0');
  }
  try {
    const decoded = JSON.parse(decodeURIComponent(percentEncoded));
    return decoded && typeof decoded === 'object' && !Array.isArray(decoded)
      ? (decoded as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Extracts the `iat` (issued-at) timestamp in milliseconds from a JWT, or null if absent. */
export function getJwtIssuedAtMs(token?: string | null): number | null {
  const payload = decodeJwtPayloadJson(token);
  if (!payload || typeof payload.iat !== 'number' || !Number.isFinite(payload.iat) || payload.iat <= 0) {
    return null;
  }
  return payload.iat * 1000;
}

/** Extracts the `exp` timestamp in milliseconds from a JWT, or null if absent. */
export function getJwtExpMs(token?: string | null): number | null {
  const payload = decodeJwtPayloadJson(token);
  if (!payload || typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= 0) {
    return null;
  }
  return payload.exp * 1000;
}

/**
 * Bootstraps `lastOnlineVerifiedAt` for existing signed-in users upgrading from
 * older builds that did not persist this field, avoiding an unearned grace window.
 */
export function bootstrapLastOnlineVerifiedAt(input: {
  lastOnlineVerifiedAt?: number | null;
  lastSyncedAt?: number | null;
  token?: string | null;
}): number | null {
  if (
    typeof input.lastOnlineVerifiedAt === 'number' &&
    Number.isFinite(input.lastOnlineVerifiedAt) &&
    input.lastOnlineVerifiedAt > 0
  ) {
    return input.lastOnlineVerifiedAt;
  }
  const candidates: number[] = [];
  if (typeof input.lastSyncedAt === 'number' && Number.isFinite(input.lastSyncedAt) && input.lastSyncedAt > 0) {
    candidates.push(input.lastSyncedAt);
  }
  const iatMs = getJwtIssuedAtMs(input.token);
  if (iatMs !== null) {
    candidates.push(iatMs);
  }
  if (candidates.length === 0) return null;
  return Math.max(...candidates);
}

export function getCloudLockMessage(reason: CloudLockReason | null | undefined): string {
  switch (reason) {
    case 'startup_verification_required':
      return STARTUP_VERIFICATION_REQUIRED_MESSAGE;
    case 'clock_tampered':
      return CLOCK_TAMPERED_MESSAGE;
    case 'offline_grace_expired':
    default:
      return OFFLINE_LOCK_EXPIRED_MESSAGE;
  }
}

export function isValidSessionPolicy(value: unknown): value is SessionPolicy {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.offline_grace_minutes === 'number' &&
    Number.isInteger(candidate.offline_grace_minutes) &&
    candidate.offline_grace_minutes >= 0 &&
    typeof candidate.offline_hard_wipe_hours === 'number' &&
    Number.isInteger(candidate.offline_hard_wipe_hours) &&
    candidate.offline_hard_wipe_hours >= 0 &&
    typeof candidate.require_online_on_startup === 'boolean'
  );
}

export interface EvaluateOfflineSessionLeaseInput {
  nowMs?: number;
  lastOnlineVerifiedAt?: number | null;
  maxSeenTimestamp?: number | null;
  lastKnownSessionPolicy?: SessionPolicy | null;
  sessionPolicyStatus?: SessionPolicyStatus;
  verifiedThisBoot: boolean;
  token?: string | null;
  lastSyncedAt?: number | null;
  startupCheckFailed?: boolean;
  networkUnavailable?: boolean;
}

export type OfflineSessionLeaseDecision =
  | { action: 'allow'; reason: null; effectivePolicy: SessionPolicy | null }
  | { action: 'soft_lock'; reason: CloudLockReason; effectivePolicy: SessionPolicy }
  | { action: 'hard_wipe'; reason: 'offline_hard_wipe_expired'; effectivePolicy: SessionPolicy };

/**
 * Evaluates whether an active cloud session may remain unlocked offline,
 * must enter Stage 1 Soft Lock, or must undergo Stage 2 Hard Wipe.
 */
export function evaluateOfflineSessionLease(
  input: EvaluateOfflineSessionLeaseInput,
): OfflineSessionLeaseDecision {
  const status = input.sessionPolicyStatus ?? 'unknown';
  if (status === 'unsupported') {
    return { action: 'allow', reason: null, effectivePolicy: null };
  }

  const effectivePolicy =
    status === 'loaded' && isValidSessionPolicy(input.lastKnownSessionPolicy)
      ? input.lastKnownSessionPolicy
      : DEFAULT_OFFLINE_SESSION_POLICY;

  const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();

  if (
    typeof input.maxSeenTimestamp === 'number' &&
    Number.isFinite(input.maxSeenTimestamp) &&
    nowMs + CLOCK_ROLLBACK_TOLERANCE_MS < input.maxSeenTimestamp
  ) {
    return { action: 'soft_lock', reason: 'clock_tampered', effectivePolicy };
  }

  const verifiedAt = bootstrapLastOnlineVerifiedAt({
    lastOnlineVerifiedAt: input.lastOnlineVerifiedAt,
    lastSyncedAt: input.lastSyncedAt,
    token: input.token,
  });

  if (
    effectivePolicy.offline_hard_wipe_hours > 0 &&
    verifiedAt !== null &&
    nowMs - verifiedAt >= effectivePolicy.offline_hard_wipe_hours * 3_600_000
  ) {
    return { action: 'hard_wipe', reason: 'offline_hard_wipe_expired', effectivePolicy };
  }

  if (
    effectivePolicy.require_online_on_startup &&
    !input.verifiedThisBoot &&
    (input.startupCheckFailed || input.networkUnavailable)
  ) {
    return { action: 'soft_lock', reason: 'startup_verification_required', effectivePolicy };
  }

  if (effectivePolicy.offline_grace_minutes === 0) {
    const tokenExpMs = getJwtExpMs(input.token);
    const accessTokenExpired = tokenExpMs !== null && nowMs >= tokenExpMs;
    if (input.networkUnavailable || accessTokenExpired) {
      return { action: 'soft_lock', reason: 'offline_grace_expired', effectivePolicy };
    }
    return { action: 'allow', reason: null, effectivePolicy };
  }

  const graceMs = Math.max(0, effectivePolicy.offline_grace_minutes) * 60_000;
  if (verifiedAt !== null && nowMs - verifiedAt >= graceMs) {
    return { action: 'soft_lock', reason: 'offline_grace_expired', effectivePolicy };
  }

  return { action: 'allow', reason: null, effectivePolicy };
}
