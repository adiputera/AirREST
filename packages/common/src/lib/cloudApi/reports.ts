/**
 * Cloud report listing, retrieval, synchronization, and deletion endpoints.
 *
 * @author Yusuf F. Adiputera
 */

import {
  CloudReportDetail,
  CloudReportListItem,
  SyncCloudReportPayload,
} from '../../types/api';
import { ListCloudReportsOptions } from './types';
import {
  defaultCloudClientState,
  extractCloudError,
  isRecord,
  readSuccessfulJson,
  safeJson,
  unwrapCloudData,
} from './transport';
import { fetchWithAuth } from './authSession';

/**
 * Lists cloud-synced runner reports matching the provided scope and filter options.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param options Scope, report kind, and optional source/chain filters.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Array of report metadata summaries.
 */
export async function apiListCloudReports(
  apiUrl: string,
  token: string | undefined,
  options: ListCloudReportsOptions,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<CloudReportListItem[]> {
  const query = new URLSearchParams();
  if (options.scope.type === 'workspace') {
    query.set('workspace_id', options.scope.id);
  } else {
    query.set('project_id', options.scope.id);
  }
  query.set('kind', options.kind);
  if (options.sourceId) query.set('source_id', options.sourceId);
  if (options.chainId) query.set('chain_id', options.chainId);
  if (options.includeAll) query.set('include_all', 'true');

  const res = await fetchWithAuth(`/api/v1/reports?${query.toString()}`, {
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = res.ok ? await readSuccessfulJson(res) : await safeJson(res);
  if (!res.ok) {
    throw new Error(extractCloudError(json, 'Failed to list cloud reports', res.status));
  }
  const data = unwrapCloudData<unknown>(json);
  return Array.isArray(data) ? (data as CloudReportListItem[]) : [];
}

/**
 * Fetches a full cloud-synced runner report payload by identifier.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param reportId Report identifier.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Full CloudReportDetail payload.
 */
export async function apiGetCloudReport<T = CloudReportDetail['report_json']>(
  apiUrl: string,
  token: string | undefined,
  reportId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<CloudReportDetail<T>> {
  const res = await fetchWithAuth(`/api/v1/reports/${encodeURIComponent(reportId)}`, {
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  const json = res.ok ? await readSuccessfulJson(res) : await safeJson(res);
  if (!res.ok) {
    throw new Error(extractCloudError(json, 'Failed to load cloud report', res.status));
  }
  const data = unwrapCloudData<unknown>(json);
  if (!isRecord(data) || typeof data.id !== 'string' || !isRecord(data.report_json)) {
    throw new Error('Cloud response contains an invalid report payload.');
  }
  return data as unknown as CloudReportDetail<T>;
}

/**
 * Uploads or updates a cloud-synced runner report.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param payload Report sync payload.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 * @return Synced CloudReportListItem metadata.
 */
export async function apiSyncCloudReport(
  apiUrl: string,
  token: string | undefined,
  payload: SyncCloudReportPayload,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<CloudReportListItem> {
  const res = await fetchWithAuth('/api/v1/reports', {
    method: 'PUT',
    apiUrl,
    token,
    refreshToken,
    body: JSON.stringify(payload),
    signal,
  }, client);

  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractCloudError(json, 'Failed to sync report to cloud', res.status));
  }
  const data = unwrapCloudData<unknown>(json);
  if (!isRecord(data) || typeof data.id !== 'string') {
    throw new Error('Cloud response contains an invalid synced report metadata.');
  }
  return data as unknown as CloudReportListItem;
}

/**
 * Deletes a cloud-synced runner report by identifier. Treats HTTP 404 as already removed.
 *
 * @param apiUrl Cloud API base URL.
 * @param token Access token.
 * @param reportId Report identifier.
 * @param refreshToken Optional refresh token.
 * @param signal Optional abort signal.
 * @param client Target client state.
 */
export async function apiDeleteCloudReport(
  apiUrl: string,
  token: string | undefined,
  reportId: string,
  refreshToken?: string,
  signal?: AbortSignal,
  client = defaultCloudClientState,
): Promise<void> {
  const res = await fetchWithAuth(`/api/v1/reports/${encodeURIComponent(reportId)}`, {
    method: 'DELETE',
    apiUrl,
    token,
    refreshToken,
    signal,
  }, client);

  if (res.status === 404) {
    // Already removed on server (e.g., pruned or deleted by admin); safe for caller to finish local cleanup.
    return;
  }
  const json = await safeJson(res);
  if (!res.ok) {
    throw new Error(extractCloudError(json, 'Failed to delete cloud report', res.status));
  }
}
