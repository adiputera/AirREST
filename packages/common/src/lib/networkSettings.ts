import type {
  ClientCertificateRule,
  CookieSettings,
  ProxySettings,
  RequestDefaultsSettings,
  ResolvedProxyConfig,
} from '../types/platform';

export const NETWORK_SETTINGS_STORAGE_KEY = 'airrest_network_settings_v1';
export const LOCAL_COOKIE_JAR_STORAGE_KEY = 'airrest_local_cookies_v1';
export const DESKTOP_PROXY_PASSWORD_KEYRING_SCOPE = '__airrest_desktop_proxy_password_v1__';

export const DEFAULT_PROXY_SETTINGS: ProxySettings = {
  enabled: false,
  protocol: 'http',
  host: '',
  port: 8080,
  authEnabled: false,
  username: '',
  bypassList: ['localhost', '127.0.0.1'],
};

export const DEFAULT_COOKIE_SETTINGS: CookieSettings = {
  sendCookies: true,
  saveCookies: true,
};

export const DEFAULT_REQUEST_DEFAULTS: RequestDefaultsSettings = {
  followRedirects: true,
  ignoreSslErrors: false,
};

/**
 * Sanitizes persisted or user-entered global RequestDefaultsSettings.
 */
export function sanitizeRequestDefaults(raw?: Partial<RequestDefaultsSettings> | null): RequestDefaultsSettings {
  const out: RequestDefaultsSettings = {
    followRedirects: raw?.followRedirects !== false,
    ignoreSslErrors: raw?.ignoreSslErrors === true,
  };
  if (typeof raw?.timeoutMs === 'number' && Number.isFinite(raw.timeoutMs)) {
    const truncated = Math.trunc(raw.timeoutMs);
    out.timeoutMs = truncated <= 0 ? 0 : Math.min(600_000, truncated);
  }
  return out;
}

export interface RuntimeNetworkSettingsSnapshot {
  proxy: ProxySettings;
  proxyPassword: string;
  clientCertificates: ClientCertificateRule[];
  cookieSettings: CookieSettings;
  requestDefaults: RequestDefaultsSettings;
}

let runtimeNetworkState: RuntimeNetworkSettingsSnapshot = {
  proxy: { ...DEFAULT_PROXY_SETTINGS, bypassList: [...DEFAULT_PROXY_SETTINGS.bypassList] },
  proxyPassword: '',
  clientCertificates: [],
  cookieSettings: { ...DEFAULT_COOKIE_SETTINGS },
  requestDefaults: { ...DEFAULT_REQUEST_DEFAULTS },
};

/**
 * Updates the in-memory runtime network settings cache used by platform transport adapters.
 */
export function setRuntimeNetworkSettings(partial: Partial<RuntimeNetworkSettingsSnapshot>): void {
  runtimeNetworkState = {
    proxy: partial.proxy
      ? {
          ...partial.proxy,
          bypassList: Array.isArray(partial.proxy.bypassList) ? [...partial.proxy.bypassList] : [],
        }
      : runtimeNetworkState.proxy,
    proxyPassword: partial.proxyPassword !== undefined ? partial.proxyPassword : runtimeNetworkState.proxyPassword,
    clientCertificates: partial.clientCertificates
      ? partial.clientCertificates.map((c) => ({ ...c }))
      : runtimeNetworkState.clientCertificates,
    cookieSettings: partial.cookieSettings
      ? { ...partial.cookieSettings }
      : runtimeNetworkState.cookieSettings,
    requestDefaults: partial.requestDefaults
      ? sanitizeRequestDefaults(partial.requestDefaults)
      : runtimeNetworkState.requestDefaults,
  };
}

/**
 * Returns the active runtime network settings snapshot (never serialized to cloud/collections).
 */
export function getRuntimeNetworkSettings(): RuntimeNetworkSettingsSnapshot {
  return {
    proxy: {
      ...runtimeNetworkState.proxy,
      bypassList: [...runtimeNetworkState.proxy.bypassList],
    },
    proxyPassword: runtimeNetworkState.proxyPassword,
    clientCertificates: runtimeNetworkState.clientCertificates.map((c) => ({ ...c })),
    cookieSettings: { ...runtimeNetworkState.cookieSettings },
    requestDefaults: { ...runtimeNetworkState.requestDefaults },
  };
}

/**
 * Validates user proxy settings and rejects unsupported protocols like SOCKS5 under zero-crate rustls.
 */
export function validateProxySettings(proxy: ProxySettings): { valid: boolean; error?: string } {
  if (!proxy.enabled) return { valid: true };
  const rawProtocol = String(proxy.protocol || '').trim().toLowerCase();
  if (rawProtocol.startsWith('socks')) {
    return {
      valid: false,
      error: 'SOCKS5 proxies are not supported in zero-crate Desktop builds; use http:// or https://.',
    };
  }
  if (rawProtocol !== 'http' && rawProtocol !== 'https') {
    return { valid: false, error: 'Proxy protocol must be http or https.' };
  }
  const host = String(proxy.host || '').trim();
  if (!host || /\s/.test(host) || host.includes('://')) {
    return { valid: false, error: 'Proxy host must be a valid hostname or IP address without a scheme.' };
  }
  const port = Number(proxy.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { valid: false, error: 'Proxy port must be an integer between 1 and 65535.' };
  }
  return { valid: true };
}

/**
 * Normalizes a host pattern by stripping protocol/path and lowercasing.
 */
export function normalizeCertificateHostPattern(host: string): string {
  return String(host || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '');
}

/**
 * Checks whether an enabled ClientCertificateRule matches the target URL's hostname and port.
 */
export function matchesClientCertificateHost(rule: ClientCertificateRule, targetUrl: string): boolean {
  if (!rule || !rule.enabled || !rule.certPath || !rule.keyPath) return false;
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(targetUrl);
  } catch {
    return false;
  }
  if (parsedUrl.protocol !== 'https:') return false;

  const targetHost = parsedUrl.hostname.toLowerCase();
  const targetPort = parsedUrl.port ? Number(parsedUrl.port) : 443;

  const pattern = normalizeCertificateHostPattern(rule.host);
  if (!pattern) return false;

  let hostMatch: boolean;
  if (pattern.startsWith('*.')) {
    const suffix = pattern.slice(2);
    hostMatch = Boolean(suffix) && targetHost.endsWith(`.${suffix}`) && targetHost.length > suffix.length + 1;
  } else {
    hostMatch = targetHost === pattern;
  }
  if (!hostMatch) return false;

  if (typeof rule.port === 'number' && Number.isInteger(rule.port) && rule.port > 0) {
    return targetPort === rule.port;
  }
  return true;
}

/**
 * Finds the first matching enabled ClientCertificateRule for the target HTTPS URL.
 */
export function findMatchingClientCertificate(
  rules: ClientCertificateRule[],
  targetUrl: string
): ClientCertificateRule | null {
  for (const rule of rules || []) {
    if (matchesClientCertificateHost(rule, targetUrl)) {
      return rule;
    }
  }
  return null;
}

/**
 * Checks whether a target URL should bypass the custom proxy based on NO_PROXY rules.
 */
export function matchesProxyBypass(targetUrl: string, bypassList: string[]): boolean {
  if (!Array.isArray(bypassList) || bypassList.length === 0) return false;
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return false;
  }

  const hostname = parsed.hostname.toLowerCase();
  const port = parsed.port || (parsed.protocol === 'https:' ? '443' : '80');

  for (const rawEntry of bypassList) {
    const entry = String(rawEntry || '').trim().toLowerCase();
    if (!entry) continue;
    if (entry === '*') return true;
    if (entry === '<local>' && !hostname.includes('.')) return true;

    const colonIdx = entry.lastIndexOf(':');
    let entryHost = entry;
    let entryPort: string | null = null;
    if (colonIdx > 0 && !entry.includes(']')) {
      entryHost = entry.slice(0, colonIdx);
      entryPort = entry.slice(colonIdx + 1) || null;
    }
    if (entryPort && entryPort !== port) continue;

    if (entryHost.startsWith('*.')) {
      const suffix = entryHost.slice(2);
      if (suffix && (hostname === suffix || hostname.endsWith(`.${suffix}`))) return true;
    } else if (entryHost.startsWith('.')) {
      const suffix = entryHost.slice(1);
      if (suffix && (hostname === suffix || hostname.endsWith(`.${suffix}`))) return true;
    } else if (hostname === entryHost) {
      return true;
    }
  }

  return false;
}

/**
 * Validates that a certificate file path looks like supported PEM and not unsupported PKCS#12 (.pfx/.p12).
 */
export function validateCertificatePathFormat(filePath: string): { valid: boolean; error?: string } {
  const clean = String(filePath || '').trim();
  if (!clean) return { valid: false, error: 'File path is required.' };
  const lower = clean.toLowerCase();
  if (lower.endsWith('.pfx') || lower.endsWith('.p12')) {
    return {
      valid: false,
      error: 'PKCS#12 (.pfx/.p12) files are not supported in zero-crate Desktop builds. Export to unencrypted PEM (.crt + .key) with openssl.',
    };
  }
  return { valid: true };
}

/**
 * Resolves the active ProxySettings plus in-memory password into a transport-ready object if enabled.
 */
export function buildResolvedProxyConfig(
  proxy: ProxySettings,
  password?: string
): ResolvedProxyConfig | undefined {
  if (!proxy?.enabled) return undefined;
  const check = validateProxySettings(proxy);
  if (!check.valid) return undefined;
  return {
    ...proxy,
    host: proxy.host.trim(),
    username: proxy.username.trim(),
    bypassList: (proxy.bypassList || []).map((b) => b.trim()).filter(Boolean),
    ...(proxy.authEnabled && password ? { password } : {}),
  };
}
