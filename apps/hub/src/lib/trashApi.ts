import { extractCloudError, unwrapCloudData } from '@airrest/common/cloud';
import { ApiError, fetchWithAuth } from './api';
import {
  TrashCleanupMode,
  TrashCleanupResult,
  TrashEntity,
  TrashListResponse,
  TrashStatusFilter,
  TrashSummary,
} from '../types';

export interface ListTrashParams {
  apiUrl: string;
  token: string;
  entity: TrashEntity;
  q?: string;
  status?: TrashStatusFilter;
  limit?: number;
  offset?: number;
  refreshToken?: string;
  signal?: AbortSignal;
}

export interface RunTrashCleanupParams {
  apiUrl: string;
  token: string;
  mode: TrashCleanupMode;
  dryRun?: boolean;
  batchSize?: number;
  refreshToken?: string;
  signal?: AbortSignal;
}

async function parseTrashJson<T>(res: Response, fallbackError: string): Promise<T> {
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = extractCloudError(json, fallbackError);
    throw new ApiError(message, res.status, json?.code, json?.data);
  }
  return unwrapCloudData<T>(json);
}

/**
 * Fetches soft-deleted counts across all 6 Trash tables and active retention cutoffs.
 */
export async function apiGetTrashSummary(
  apiUrl: string,
  token: string,
  refreshToken?: string,
  signal?: AbortSignal,
): Promise<TrashSummary> {
  const res = await fetchWithAuth('/api/v1/admin/trash/summary', {
    apiUrl,
    token,
    refreshToken,
    signal,
  });
  return parseTrashJson<TrashSummary>(res, 'Failed to load Trash summary');
}

/**
 * Fetches a paginated list of soft-deleted items for one Trash entity tab.
 */
export async function apiListTrashItems(params: ListTrashParams): Promise<TrashListResponse> {
  const search = new URLSearchParams();
  if (params.q && params.q.trim()) search.set('q', params.q.trim());
  if (params.status && params.status !== 'all') search.set('status', params.status);
  if (typeof params.limit === 'number' && params.limit > 0) search.set('limit', String(params.limit));
  if (typeof params.offset === 'number' && params.offset >= 0) search.set('offset', String(params.offset));
  const qs = search.toString();
  const endpoint = `/api/v1/admin/trash/${encodeURIComponent(params.entity)}${qs ? `?${qs}` : ''}`;

  const res = await fetchWithAuth(endpoint, {
    apiUrl: params.apiUrl,
    token: params.token,
    refreshToken: params.refreshToken,
    signal: params.signal,
  });
  return parseTrashJson<TrashListResponse>(res, 'Failed to load Trash records');
}

/**
 * Executes a dry-run preview or bounded cleanup batch for policy or safe clean-all mode.
 */
export async function apiRunTrashCleanup(params: RunTrashCleanupParams): Promise<TrashCleanupResult> {
  const body: { mode: TrashCleanupMode; dry_run: boolean; batch_size?: number } = {
    mode: params.mode,
    dry_run: Boolean(params.dryRun),
  };
  if (typeof params.batchSize === 'number' && params.batchSize > 0) {
    body.batch_size = params.batchSize;
  }

  const res = await fetchWithAuth('/api/v1/admin/trash/cleanup', {
    apiUrl: params.apiUrl,
    token: params.token,
    refreshToken: params.refreshToken,
    method: 'POST',
    body: JSON.stringify(body),
    signal: params.signal,
  });
  return parseTrashJson<TrashCleanupResult>(res, 'Failed to run Trash cleanup');
}

/**
 * Formats an effective floor duration in hours into a concise human-readable label (e.g. "24h" or "7d").
 */
export function formatFloorDuration(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return '24h';
  if (hours % 24 === 0) {
    return `${hours / 24}d`;
  }
  return `${hours}h`;
}

/**
 * Computes the effective soft-delete safety floor in hours from session policy fields.
 */
export function computeEffectiveFloorHours(
  offlineHardWipeHours: number,
  refreshExpirationDays?: number | null,
): number {
  if (offlineHardWipeHours > 0) return offlineHardWipeHours;
  const fallbackDays =
    typeof refreshExpirationDays === 'number' && Number.isInteger(refreshExpirationDays) && refreshExpirationDays > 0
      ? refreshExpirationDays
      : 7;
  return fallbackDays * 24;
}
