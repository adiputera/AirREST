/**
 * Release distribution and admin integrity verification API client helpers for AirREST Hub.
 *
 * @author Yusuf F. Adiputera
 */

import { extractCloudError, unwrapCloudData } from '@airrest/common/cloud';
import { AppRelease, PublicRelease } from '../types';
import { ApiError, DEFAULT_API_URL, sendHubJson, sendHubVoid } from './api';

/**
 * Fetches the currently active public release metadata and resolved download links.
 */
export async function apiGetLatestRelease(apiUrl: string): Promise<PublicRelease | null> {
  const baseUrl = apiUrl ? apiUrl.replace(/\/+$/, '') : DEFAULT_API_URL;
  const res = await fetch(`${baseUrl}/api/v1/releases/latest`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    redirect: 'manual',
  });
  if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
    throw new Error('Server redirected unexpectedly. Please verify the API base URL.');
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(extractCloudError(json, 'Failed to load latest release'), res.status, json?.code, json?.data);
  }
  const data = unwrapCloudData<{ release?: PublicRelease | null }>(json);
  return data?.release ?? null;
}

/**
 * Lists all registered releases for Superadmin management.
 */
export async function apiListAdminReleases(
  apiUrl: string,
  token: string,
  refreshToken?: string,
): Promise<AppRelease[]> {
  const data = await sendHubJson<{ releases?: AppRelease[] }>('/api/v1/admin/releases', {
    apiUrl,
    token,
    refreshToken,
    method: 'GET',
    fallbackError: 'Failed to load releases',
    structuredError: true,
  });
  return Array.isArray(data?.releases) ? data.releases : [];
}

/**
 * Atomically activates or rolls back to the specified release.
 */
export async function apiActivateRelease(
  apiUrl: string,
  token: string,
  releaseId: string,
  refreshToken?: string,
): Promise<AppRelease> {
  return sendHubJson<AppRelease>(`/api/v1/admin/releases/${encodeURIComponent(releaseId)}/activate`, {
    apiUrl,
    token,
    refreshToken,
    method: 'POST',
    fallbackError: 'Failed to activate release',
    structuredError: true,
  });
}

/**
 * Synchronously verifies SHA-256 digests and ETags for all assets belonging to a release.
 */
export async function apiVerifyRelease(
  apiUrl: string,
  token: string,
  releaseId: string,
  refreshToken?: string,
): Promise<AppRelease> {
  return sendHubJson<AppRelease>(`/api/v1/admin/releases/${encodeURIComponent(releaseId)}/verify`, {
    apiUrl,
    token,
    refreshToken,
    method: 'POST',
    fallbackError: 'Failed to verify release integrity',
    structuredError: true,
  });
}

/**
 * Updates the release notes for a registered release.
 */
export async function apiUpdateReleaseNotes(
  apiUrl: string,
  token: string,
  releaseId: string,
  notes: string,
  refreshToken?: string,
): Promise<AppRelease> {
  return sendHubJson<AppRelease>(`/api/v1/admin/releases/${encodeURIComponent(releaseId)}`, {
    apiUrl,
    token,
    refreshToken,
    method: 'PATCH',
    body: { notes },
    fallbackError: 'Failed to update release notes',
    structuredError: true,
  });
}

/**
 * Toggles whether a specific release asset is shown on the public download page.
 */
export async function apiUpdateReleaseAssetVisibility(
  apiUrl: string,
  token: string,
  releaseId: string,
  assetId: string,
  isDownloadVisible: boolean,
  refreshToken?: string,
): Promise<AppRelease> {
  return sendHubJson<AppRelease>(
    `/api/v1/admin/releases/${encodeURIComponent(releaseId)}/assets/${encodeURIComponent(assetId)}`,
    {
      apiUrl,
      token,
      refreshToken,
      method: 'PATCH',
      body: { is_download_visible: isDownloadVisible },
      fallbackError: 'Failed to update asset visibility',
      structuredError: true,
    },
  );
}

/**
 * Deletes an inactive or draft release record.
 */
export async function apiDeleteRelease(
  apiUrl: string,
  token: string,
  releaseId: string,
  refreshToken?: string,
): Promise<void> {
  return sendHubVoid(`/api/v1/admin/releases/${encodeURIComponent(releaseId)}`, {
    apiUrl,
    token,
    refreshToken,
    method: 'DELETE',
    fallbackError: 'Failed to delete release',
    structuredError: true,
  });
}
