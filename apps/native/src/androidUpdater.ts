import { invoke } from '@tauri-apps/api/core';
import { t } from '@airrest/common/i18n';

export interface GitHubAsset {
  name: string;
  browser_download_url: string;
  size: number;
  digest?: string | null;
  platform?: string | null;
}

export interface GitHubRelease {
  tag_name: string;
  html_url: string;
  assets: GitHubAsset[];
}

export type AndroidReleaseAsset = GitHubAsset;
export type AndroidRelease = GitHubRelease;

export type SelfHostedReleaseParseResult =
  | { kind: 'empty' }
  | { kind: 'release'; release: AndroidRelease };

export interface AndroidExternalOpenResult {
  target: 'apk' | 'releasePage';
  url: string;
}

export const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
export const RELEASE_CACHE_KEY = 'airrest_android_release_cache';
export const DISMISSED_VERSION_KEY = 'airrest_android_dismissed_version';

export function isNewerVersion(remote: string, current: string): boolean {
  const parse = (value: string) => {
    const match = /^(?:(?:desktop-|android-)?v)?(\d+)\.(\d+)\.(\d+)$/.exec(value);
    return match ? match.slice(1).map(Number) : null;
  };
  const r = parse(remote);
  const c = parse(current);
  if (!r || !c) return false;
  for (let i = 0; i < 3; i++) {
    if (r[i] !== c[i]) return r[i] > c[i];
  }
  return false;
}

function parseSafeHttpsUrl(raw: unknown): URL | null {
  if (typeof raw !== 'string' || raw.length > 2048) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hash) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function normalizeSha256Digest(raw: unknown): string | null | undefined {
  if (raw == null || raw === '') return null;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (/^[a-f\d]{64}$/i.test(trimmed)) {
    return `sha256:${trimmed.toLowerCase()}`;
  }
  if (/^sha256:[a-f\d]{64}$/i.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  return undefined;
}

function isSafeApkFileName(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.length > 4 &&
    name.toLowerCase().endsWith('.apk') &&
    !name.includes('/') &&
    !name.includes('\\') &&
    !name.includes('..')
  );
}

function isValidApkDownloadUrl(rawUrl: string, url: URL, fileName: string): boolean {
  const rawPath = rawUrl.split('?')[0].split('#')[0];
  if (rawPath.split('/').includes('..') || url.pathname.split('/').includes('..')) return false;
  return url.pathname.toLowerCase().endsWith('.apk') && url.pathname.endsWith(`/${fileName}`);
}

function validateNormalizedAssets(
  rawAssets: unknown[],
  mode: 'github' | 'endpoint',
): AndroidReleaseAsset[] {
  const assets: AndroidReleaseAsset[] = [];
  for (const item of rawAssets) {
    if (!item || typeof item !== 'object') continue;
    const asset = item as Record<string, unknown>;
    if (
      !isSafeApkFileName(asset.name) ||
      typeof asset.browser_download_url !== 'string' ||
      typeof asset.size !== 'number' ||
      !Number.isSafeInteger(asset.size) ||
      asset.size <= 0
    ) {
      continue;
    }
    if (mode === 'github') {
      if (!asset.browser_download_url.startsWith('https://github.com/')) continue;
    } else {
      const parsedDownload = parseSafeHttpsUrl(asset.browser_download_url);
      if (!parsedDownload || !isValidApkDownloadUrl(asset.browser_download_url, parsedDownload, asset.name)) continue;
    }
    const digest = normalizeSha256Digest(asset.digest);
    if (digest === undefined) continue;
    const platform =
      mode === 'endpoint' && typeof asset.platform === 'string' && asset.platform.trim()
        ? asset.platform.trim().toLowerCase()
        : undefined;
    assets.push({
      name: asset.name,
      browser_download_url: asset.browser_download_url,
      size: asset.size,
      digest,
      ...(platform ? { platform } : {}),
    });
  }
  return assets;
}

export function parseRelease(value: unknown): GitHubRelease | null {
  if (!value || typeof value !== 'object') return null;
  const release = value as Record<string, unknown>;
  if (
    typeof release.tag_name !== 'string' ||
    typeof release.html_url !== 'string' ||
    !release.html_url.startsWith('https://github.com/') ||
    !Array.isArray(release.assets)
  ) {
    return null;
  }
  const assets = validateNormalizedAssets(release.assets, 'github');
  return assets.length ? { tag_name: release.tag_name, html_url: release.html_url, assets } : null;
}

export function parseSelfHostedRelease(value: unknown): SelfHostedReleaseParseResult | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const root = value as Record<string, unknown>;
  const data = root.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const dataRecord = data as Record<string, unknown>;
  if (dataRecord.release === null) {
    return { kind: 'empty' };
  }
  const rawRelease = dataRecord.release;
  if (!rawRelease || typeof rawRelease !== 'object' || Array.isArray(rawRelease)) return null;
  const release = rawRelease as Record<string, unknown>;
  if (typeof release.version !== 'string' || !release.version.trim()) return null;
  const rawVersion = release.version.trim();
  const tagName = /^\d+\.\d+\.\d+$/.test(rawVersion) ? `v${rawVersion}` : rawVersion;
  const parsedReleaseUrl = parseSafeHttpsUrl(release.release_url);
  if (!parsedReleaseUrl || !Array.isArray(release.assets)) return null;

  const assets: AndroidReleaseAsset[] = [];
  for (const item of release.assets) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const asset = item as Record<string, unknown>;
    if (asset.os_family != null && asset.os_family !== 'android') continue;
    if (asset.installer_type != null && asset.installer_type !== 'apk') continue;
    if (
      !isSafeApkFileName(asset.file_name) ||
      typeof asset.size_bytes !== 'number' ||
      !Number.isSafeInteger(asset.size_bytes) ||
      asset.size_bytes <= 0
    ) {
      continue;
    }
    const parsedDownload = parseSafeHttpsUrl(asset.download_url);
    if (!parsedDownload || typeof asset.download_url !== 'string' || !isValidApkDownloadUrl(asset.download_url, parsedDownload, asset.file_name)) {
      continue;
    }
    const digest = normalizeSha256Digest(asset.sha256);
    if (digest === undefined) continue;
    const platform =
      typeof asset.platform === 'string' && asset.platform.trim()
        ? asset.platform.trim().toLowerCase()
        : undefined;
    assets.push({
      name: asset.file_name,
      browser_download_url: parsedDownload.toString(),
      size: asset.size_bytes,
      digest,
      ...(platform ? { platform } : {}),
    });
  }
  return assets.length
    ? { kind: 'release', release: { tag_name: tagName, html_url: parsedReleaseUrl.toString(), assets } }
    : null;
}

function parseNormalizedEndpointRelease(value: unknown): AndroidRelease | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const release = value as Record<string, unknown>;
  if (typeof release.tag_name !== 'string' || !release.tag_name.trim()) return null;
  const parsedHtmlUrl = parseSafeHttpsUrl(release.html_url);
  if (!parsedHtmlUrl || !Array.isArray(release.assets)) return null;
  const assets = validateNormalizedAssets(release.assets, 'endpoint');
  return assets.length
    ? { tag_name: release.tag_name, html_url: parsedHtmlUrl.toString(), assets }
    : null;
}

export function readCachedRelease(
  raw: string | null,
  sourceKey: string,
  mode: 'github' | 'endpoint' = 'github',
): { checkedAt: number; release: GitHubRelease } | null {
  try {
    const cached: unknown = JSON.parse(raw || 'null');
    if (!cached || typeof cached !== 'object') return null;
    const data = cached as Record<string, unknown>;
    const matchesSource = data.sourceKey === sourceKey || (mode === 'github' && data.repo === sourceKey);
    const release = mode === 'endpoint'
      ? parseNormalizedEndpointRelease(data.release)
      : parseRelease(data.release);
    return matchesSource && typeof data.checkedAt === 'number' && Number.isFinite(data.checkedAt) && release
      ? { checkedAt: data.checkedAt, release }
      : null;
  } catch {
    return null; // Old or damaged cache must not prevent a fresh release check.
  }
}

export function updateError(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    return error.message;
  }
  return t('updates.android.errors.actionFailed');
}

export const nativeAndroidUpdater = {
  download: (release: GitHubRelease) =>
    invoke<AndroidExternalOpenResult>('plugin:android-update|download', {
      version: release.tag_name,
      htmlUrl: release.html_url,
      assets: release.assets,
    }),
  browse: (release: GitHubRelease) =>
    invoke<AndroidExternalOpenResult>('plugin:android-update|browse', {
      version: release.tag_name,
      url: release.html_url,
    }),
};
