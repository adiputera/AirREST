/**
 * Release OS detection, asset grouping, formatting, and release-notes parsing helpers.
 *
 * @author Yusuf F. Adiputera
 */

import { PublicReleaseAsset, ReleaseOSFamily } from '../types';

export type ClientOS = ReleaseOSFamily | 'unknown';

export interface ReleaseNotesBlock {
  type: 'heading' | 'bullet' | 'paragraph';
  text: string;
}

export const OS_ORDER: readonly ReleaseOSFamily[] = ['windows', 'macos', 'linux', 'android'];

/**
 * Selects the initial downloader tab without silently falling back to another OS when the
 * visitor's operating system was detected but has no build in the active release.
 */
export function resolveInitialTabOS(
  detectedOS: ClientOS,
  availableOS: readonly ReleaseOSFamily[],
): ReleaseOSFamily {
  if (detectedOS !== 'unknown') {
    return detectedOS;
  }
  return availableOS[0] ?? 'windows';
}

export const OS_METADATA: Record<
  ReleaseOSFamily,
  {
    label: string;
    shortLabel: string;
    installHintKey:
      | 'hub.landing.installHint.windows'
      | 'hub.landing.installHint.macos'
      | 'hub.landing.installHint.linux'
      | 'hub.landing.installHint.android';
  }
> = {
  windows: {
    label: 'Windows',
    shortLabel: 'Windows',
    installHintKey: 'hub.landing.installHint.windows',
  },
  macos: {
    label: 'macOS',
    shortLabel: 'macOS',
    installHintKey: 'hub.landing.installHint.macos',
  },
  linux: {
    label: 'Linux',
    shortLabel: 'Linux',
    installHintKey: 'hub.landing.installHint.linux',
  },
  android: {
    label: 'Android',
    shortLabel: 'Android',
    installHintKey: 'hub.landing.installHint.android',
  },
};

/**
 * Best-effort OS family detection from browser User-Agent / UA-CH platform without architecture guessing.
 */
export function detectClientOS(userAgent?: string, platformHint?: string): ClientOS {
  const hint = (
    platformHint ??
    (typeof navigator !== 'undefined'
      ? (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform
      : '') ??
    ''
  ).toLowerCase();
  const ua = (userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '') ?? '').toLowerCase();
  const combined = `${hint} ${ua}`;

  if (combined.includes('android')) return 'android';
  if (combined.includes('windows') || combined.includes('win32') || combined.includes('win64')) return 'windows';
  if (combined.includes('macintosh') || combined.includes('mac os') || combined.includes('macos') || combined.includes('darwin')) return 'macos';
  if (combined.includes('linux') || combined.includes('x11') || combined.includes('ubuntu') || combined.includes('debian') || combined.includes('fedora')) return 'linux';
  return 'unknown';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value >= 10 || idx === 0 ? Math.round(value) : value.toFixed(1)} ${units[idx]}`;
}

function assetSortWeight(asset: PublicReleaseAsset): number {
  switch (asset.os_family) {
    case 'windows':
      return asset.installer_type === 'nsis' ? 1 : 2;
    case 'macos': {
      const typeRank = asset.installer_type === 'dmg' ? 0 : 10;
      const archRank = asset.platform.includes('aarch64') ? 1 : 2;
      return typeRank + archRank;
    }
    case 'linux':
      if (asset.installer_type === 'appimage') return 1;
      if (asset.installer_type === 'deb') return 2;
      if (asset.installer_type === 'rpm') return 3;
      return 9;
    case 'android':
      return asset.platform.includes('arm64') ? 1 : 2;
    default:
      return 99;
  }
}

export function groupAssetsByOS(
  assets: readonly PublicReleaseAsset[],
): Record<ReleaseOSFamily, PublicReleaseAsset[]> {
  const grouped: Record<ReleaseOSFamily, PublicReleaseAsset[]> = {
    windows: [],
    macos: [],
    linux: [],
    android: [],
  };

  for (const asset of assets) {
    if (grouped[asset.os_family]) {
      grouped[asset.os_family].push(asset);
    }
  }

  for (const os of OS_ORDER) {
    grouped[os].sort((a, b) => assetSortWeight(a) - assetSortWeight(b));
  }

  return grouped;
}

export function formatInstallerButtonLabel(asset: PublicReleaseAsset): string {
  switch (asset.os_family) {
    case 'windows':
      return asset.installer_type === 'nsis' ? 'Download Installer (.exe)' : 'MSI Package (.msi)';
    case 'macos':
      if (asset.platform.includes('aarch64')) return `Apple Silicon (.${asset.installer_type === 'dmg' ? 'dmg' : 'app.tar.gz'})`;
      if (asset.platform.includes('x86_64')) return `Intel x64 (.${asset.installer_type === 'dmg' ? 'dmg' : 'app.tar.gz'})`;
      return asset.arch_label || asset.file_name;
    case 'linux':
      if (asset.installer_type === 'appimage') return 'AppImage (.AppImage)';
      if (asset.installer_type === 'deb') return 'Debian / Ubuntu (.deb)';
      if (asset.installer_type === 'rpm') return 'Fedora / RHEL (.rpm)';
      return asset.file_name;
    case 'android':
      return asset.platform.includes('arm64') ? 'Download APK (ARM64)' : `APK (${asset.arch_label || 'x86_64'})`;
    default:
      return asset.file_name;
  }
}

export function parseReleaseNotesLines(notes: string): ReleaseNotesBlock[] {
  if (!notes || !notes.trim()) return [];
  const blocks: ReleaseNotesBlock[] = [];
  for (const rawLine of notes.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (/^#{1,4}\s+/.test(trimmed)) {
      blocks.push({ type: 'heading', text: trimmed.replace(/^#{1,4}\s+/, '') });
    } else if (/^[-*]\s+/.test(trimmed)) {
      blocks.push({ type: 'bullet', text: trimmed.replace(/^[-*]\s+/, '').replace(/\*\*(.*?)\*\*/g, '$1') });
    } else {
      blocks.push({ type: 'paragraph', text: trimmed.replace(/\*\*(.*?)\*\*/g, '$1') });
    }
  }
  return blocks;
}
