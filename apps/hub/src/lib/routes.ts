import type { HubExtraTab } from '../extensions/hubExtensions';

export const CORE_TAB_PATHS = {
  teams: '/teams',
  projects: '/projects',
  users: '/users',
  'feature-policy': '/feature-policy',
  audit: '/audit',
  trash: '/trash',
} as const;

const listeners = new Set<() => void>();

function readConfiguredBasePath(): string {
  const rawBase = import.meta.env?.BASE_URL ?? '/';
  const trimmed = String(rawBase).trim();
  if (!trimmed || trimmed === '/') return '';
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.replace(/\/+$/, '');
}

/**
 * Resolves the active deployment base prefix (supporting both Vite `VITE_BASE_PATH`
 * and Nginx `/hub/*` subpath ingress rewrites so `pushState` never drops `/hub`).
 */
export function resolveRuntimeBasePath(pathname?: string): string {
  const configured = readConfiguredBasePath();
  const currentPathname = pathname ?? (typeof window !== 'undefined' ? window.location.pathname : '/');
  if (configured) {
    if (currentPathname === configured || currentPathname.startsWith(`${configured}/`)) {
      return configured;
    }
    return configured;
  }
  if (currentPathname === '/hub' || currentPathname.startsWith('/hub/')) {
    return '/hub';
  }
  return '';
}

/**
 * Normalizes a logical SPA path (leading slash, collapsed slashes, no trailing slash except '/').
 */
export function normalizeLogicalPath(rawPath: string): string {
  const withoutOrigin = rawPath.split('?')[0].split('#')[0];
  const withLeading = withoutOrigin.startsWith('/') ? withoutOrigin : `/${withoutOrigin}`;
  const collapsed = withLeading.replace(/\/{2,}/g, '/');
  if (collapsed === '/') return '/';
  return collapsed.replace(/\/+$/, '') || '/';
}

/**
 * Converts a browser `location.pathname` into a normalized logical SPA path by stripping any base prefix.
 */
export function toLogicalPath(browserPathname?: string): string {
  const raw = browserPathname ?? (typeof window !== 'undefined' ? window.location.pathname : '/');
  const base = resolveRuntimeBasePath(raw);
  let stripped = raw;
  if (base && (raw === base || raw.startsWith(`${base}/`))) {
    stripped = raw.slice(base.length) || '/';
  }
  return normalizeLogicalPath(stripped);
}

/**
 * Formats a logical SPA path (with optional search/hash) into a full browser URL path preserving base prefix.
 */
export function toBrowserPath(logicalPath: string, currentBrowserPathname?: string): string {
  const match = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(logicalPath);
  const pathPart = normalizeLogicalPath(match?.[1] || '/');
  const searchPart = match?.[2] || '';
  const hashPart = match?.[3] || '';
  const base = resolveRuntimeBasePath(currentBrowserPathname);
  const fullPath = base
    ? (pathPart === '/' ? `${base}/` : `${base}${pathPart}`)
    : pathPart;
  return `${fullPath}${searchPart}${hashPart}`;
}

export function getCurrentLogicalPath(): string {
  if (typeof window === 'undefined') return '/';
  return toLogicalPath(window.location.pathname);
}

export function tabToPath(tab: string, extraTabs: readonly Pick<HubExtraTab, 'id' | 'path'>[] = []): string {
  if (Object.prototype.hasOwnProperty.call(CORE_TAB_PATHS, tab)) {
    return CORE_TAB_PATHS[tab as keyof typeof CORE_TAB_PATHS];
  }
  const extra = extraTabs.find((entry) => entry.id === tab);
  if (extra) {
    return normalizeLogicalPath(extra.path);
  }
  return CORE_TAB_PATHS.teams;
}

export function pathToTab(logicalPath: string, extraTabs: readonly Pick<HubExtraTab, 'id' | 'path'>[] = []): string | null {
  const normalized = normalizeLogicalPath(logicalPath);
  for (const [tabId, path] of Object.entries(CORE_TAB_PATHS)) {
    if (path === normalized) return tabId;
  }
  const extra = extraTabs.find((entry) => normalizeLogicalPath(entry.path) === normalized);
  return extra ? extra.id : null;
}

export interface NavigateOptions {
  replace?: boolean;
  preserveSearch?: boolean;
  preserveHash?: boolean;
}

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

export function navigateTo(targetPath: string, options: NavigateOptions = {}): void {
  if (typeof window === 'undefined' || !window.history) return;
  const match = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(targetPath);
  const pathPart = normalizeLogicalPath(match?.[1] || '/');
  const explicitSearch = match?.[2] || '';
  const explicitHash = match?.[3] || '';
  const search = explicitSearch || (options.preserveSearch ? window.location.search : '');
  const hash = explicitHash || (options.preserveHash ? window.location.hash : '');
  const nextUrl = toBrowserPath(`${pathPart}${search}${hash}`, window.location.pathname);
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextUrl === currentUrl) return;
  if (options.replace) {
    window.history.replaceState(null, '', nextUrl);
  } else {
    window.history.pushState(null, '', nextUrl);
  }
  notifyListeners();
}

export function subscribeLocation(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {
      listeners.delete(listener);
    };
  }
  const onLocationChange = () => listener();
  window.addEventListener('popstate', onLocationChange);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('popstate', onLocationChange);
  };
}
