import type { StoreSliceContext } from '../sliceContext';
import { generateId } from '../storeHelpers';
import type {
  ClientCertificateRule,
  CookieEntry,
  CookieMutation,
  CookieSettings,
  ProxySettings,
  RequestDefaultsSettings,
} from '../../types/platform';
import {
  applyCookieMutationsToList,
  extractSetCookieHeaders,
  matchesCookieForUrl,
  normalizeCookieDomain,
  parseSetCookieString,
  selectMatchingCookiesForUrl,
  upsertCookieInList,
} from '../../lib/cookieJar';
import {
  DEFAULT_COOKIE_SETTINGS,
  DEFAULT_PROXY_SETTINGS,
  DEFAULT_REQUEST_DEFAULTS,
  LOCAL_COOKIE_JAR_STORAGE_KEY,
  NETWORK_SETTINGS_STORAGE_KEY,
  sanitizeRequestDefaults,
  setRuntimeNetworkSettings,
  validateCertificatePathFormat,
  validateProxySettings,
} from '../../lib/networkSettings';

interface PersistedNetworkSettingsPayload {
  proxySettings?: Partial<ProxySettings>;
  clientCertificates?: ClientCertificateRule[];
  cookieSettings?: Partial<CookieSettings>;
  requestDefaults?: Partial<RequestDefaultsSettings>;
}

const FALLBACK_NETWORK_KEY = NETWORK_SETTINGS_STORAGE_KEY || 'airrest_network_settings_v1';
const FALLBACK_COOKIES_KEY = LOCAL_COOKIE_JAR_STORAGE_KEY || 'airrest_local_cookies_v1';
const FALLBACK_BYPASS_LIST = DEFAULT_PROXY_SETTINGS?.bypassList ?? ['localhost', '127.0.0.1'];

function cloneDefaultProxy(): ProxySettings {
  const base = DEFAULT_PROXY_SETTINGS || {
    enabled: false,
    protocol: 'http' as const,
    host: '',
    port: 8080,
    authEnabled: false,
    username: '',
    bypassList: FALLBACK_BYPASS_LIST,
  };
  return {
    ...base,
    bypassList: Array.isArray(base.bypassList) ? [...base.bypassList] : [...FALLBACK_BYPASS_LIST],
  };
}

function cloneDefaultCookieSettings(): CookieSettings {
  return DEFAULT_COOKIE_SETTINGS
    ? { ...DEFAULT_COOKIE_SETTINGS }
    : { sendCookies: true, saveCookies: true };
}

function cloneDefaultRequestDefaults(): RequestDefaultsSettings {
  return DEFAULT_REQUEST_DEFAULTS
    ? { ...DEFAULT_REQUEST_DEFAULTS }
    : { followRedirects: true, ignoreSslErrors: false };
}

function sanitizeLocalRequestDefaults(raw?: Partial<RequestDefaultsSettings> | null): RequestDefaultsSettings {
  if (typeof sanitizeRequestDefaults === 'function') {
    return sanitizeRequestDefaults(raw);
  }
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

function sanitizeProxyForPersistence(raw?: Partial<ProxySettings>): ProxySettings {
  const protocol = raw?.protocol === 'https' ? 'https' : 'http';
  const port = Number.isInteger(Number(raw?.port)) && Number(raw?.port) >= 1 && Number(raw?.port) <= 65535
    ? Number(raw?.port)
    : 8080;
  return {
    enabled: Boolean(raw?.enabled),
    protocol,
    host: String(raw?.host || '').trim(),
    port,
    authEnabled: Boolean(raw?.authEnabled),
    username: String(raw?.username || ''),
    bypassList: Array.isArray(raw?.bypassList)
      ? raw.bypassList.map((v) => String(v).trim()).filter(Boolean)
      : [...FALLBACK_BYPASS_LIST],
  };
}

function sanitizeCertRulesForPersistence(rules?: ClientCertificateRule[]): ClientCertificateRule[] {
  if (!Array.isArray(rules)) return [];
  return rules
    .filter((r) => r && typeof r.id === 'string' && typeof r.host === 'string')
    .map((r) => ({
      id: r.id,
      host: String(r.host).trim(),
      ...(typeof r.port === 'number' && Number.isInteger(r.port) && r.port > 0 ? { port: r.port } : {}),
      enabled: r.enabled !== false,
      certPath: String(r.certPath || '').trim(),
      keyPath: String(r.keyPath || '').trim(),
      ...(r.caCertPath ? { caCertPath: String(r.caCertPath).trim() } : {}),
      ...(r.label ? { label: String(r.label).trim() } : {}),
      updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : Date.now(),
    }));
}

function syncRuntimeFromState(
  proxySettings: ProxySettings,
  proxyPassword: string,
  clientCertificates: ClientCertificateRule[],
  cookieSettings: CookieSettings,
  requestDefaults?: RequestDefaultsSettings
): void {
  if (typeof setRuntimeNetworkSettings === 'function') {
    setRuntimeNetworkSettings({
      proxy: proxySettings,
      proxyPassword,
      clientCertificates,
      cookieSettings,
      ...(requestDefaults ? { requestDefaults } : {}),
    });
  }
}

export function createNetworkCookieSlice(ctx: StoreSliceContext) {
  const { set, get, customStorage, boundAdapter, refs } = ctx;

  const persistNetworkSettings = async (): Promise<void> => {
    if (refs.isStoreDisposed) return;
    const s = get();
    const payload: PersistedNetworkSettingsPayload = {
      proxySettings: sanitizeProxyForPersistence(s.proxySettings),
      clientCertificates: sanitizeCertRulesForPersistence(s.clientCertificates),
      cookieSettings: {
        sendCookies: s.cookieSettings?.sendCookies !== false,
        saveCookies: s.cookieSettings?.saveCookies !== false,
      },
      requestDefaults: sanitizeLocalRequestDefaults(s.requestDefaults),
    };
    try {
      await customStorage.setItem(FALLBACK_NETWORK_KEY, JSON.stringify(payload));
    } catch {
      // ignore local storage write failures cleanly
    }
  };

  const persistLocalCookies = async (): Promise<void> => {
    if (refs.isStoreDisposed || boundAdapter?.cookieJar) return;
    const s = get();
    try {
      await customStorage.setItem(FALLBACK_COOKIES_KEY, JSON.stringify(s.localCookies || []));
    } catch {
      // ignore local storage write failures cleanly
    }
  };

  let inMemoryProxyPassword = '';

  return {
    proxySettings: cloneDefaultProxy(),
    hasProxyPassword: false,
    clientCertificates: [] as ClientCertificateRule[],
    cookieSettings: cloneDefaultCookieSettings(),
    requestDefaults: cloneDefaultRequestDefaults(),
    localCookies: [] as CookieEntry[],
    networkSettingsHydrated: false,

    hydrateNetworkCookieSettings: async () => {
      if (refs.isStoreDisposed) return;
      try {
        const rawSettings = await customStorage.getItem(FALLBACK_NETWORK_KEY);
        let parsedSettings: PersistedNetworkSettingsPayload | null = null;
        if (typeof rawSettings === 'string' && rawSettings.trim()) {
          parsedSettings = JSON.parse(rawSettings) as PersistedNetworkSettingsPayload;
        }
        const proxySettings = sanitizeProxyForPersistence(parsedSettings?.proxySettings);
        const clientCertificates = sanitizeCertRulesForPersistence(parsedSettings?.clientCertificates);
        const cookieSettings: CookieSettings = {
          sendCookies: parsedSettings?.cookieSettings?.sendCookies !== false,
          saveCookies: parsedSettings?.cookieSettings?.saveCookies !== false,
        };
        const requestDefaults = sanitizeLocalRequestDefaults(parsedSettings?.requestDefaults);

        let resolvedPw = '';
        if (typeof boundAdapter?.resolveProxyPassword === 'function') {
          resolvedPw = (await boundAdapter.resolveProxyPassword().catch(() => null)) || '';
        }
        inMemoryProxyPassword = resolvedPw;

        let loadedCookies: CookieEntry[] = [];
        if (boundAdapter?.cookieJar) {
          loadedCookies = await boundAdapter.cookieJar.list().catch(() => []);
        } else {
          const rawCookies = await customStorage.getItem(FALLBACK_COOKIES_KEY);
          if (typeof rawCookies === 'string' && rawCookies.trim()) {
            const arr = JSON.parse(rawCookies);
            if (Array.isArray(arr)) {
              loadedCookies = arr;
            }
          }
        }

        if (refs.isStoreDisposed) return;
        set({
          proxySettings,
          hasProxyPassword: Boolean(resolvedPw),
          clientCertificates,
          cookieSettings,
          requestDefaults,
          localCookies: loadedCookies,
          networkSettingsHydrated: true,
        });
        syncRuntimeFromState(proxySettings, inMemoryProxyPassword, clientCertificates, cookieSettings, requestDefaults);
      } catch {
        if (!refs.isStoreDisposed) {
          set({ networkSettingsHydrated: true });
        }
      }
    },

    updateProxySettings: async (
      updates: Partial<ProxySettings>,
      passwordUpdate?: { password?: string; clearPassword?: boolean }
    ): Promise<{ success: boolean; error?: string }> => {
      const current = get().proxySettings || cloneDefaultProxy();
      const candidate: ProxySettings = {
        ...current,
        ...updates,
        bypassList: Array.isArray(updates.bypassList)
          ? updates.bypassList.map((b) => String(b).trim()).filter(Boolean)
          : current.bypassList,
      };
      const check = validateProxySettings(candidate);
      if (!check.valid) {
        return { success: false, error: check.error };
      }
      const next = sanitizeProxyForPersistence(candidate);

      if (passwordUpdate?.clearPassword) {
        inMemoryProxyPassword = '';
        if (typeof boundAdapter?.clearProxyPassword === 'function') {
          await boundAdapter.clearProxyPassword().catch(() => {});
        }
      } else if (typeof passwordUpdate?.password === 'string') {
        inMemoryProxyPassword = passwordUpdate.password;
        if (passwordUpdate.password === '') {
          if (typeof boundAdapter?.clearProxyPassword === 'function') {
            await boundAdapter.clearProxyPassword().catch(() => {});
          }
        } else if (typeof boundAdapter?.saveProxyPassword === 'function') {
          await boundAdapter.saveProxyPassword(passwordUpdate.password);
        }
      }

      set({
        proxySettings: next,
        hasProxyPassword: Boolean(inMemoryProxyPassword),
      });
      syncRuntimeFromState(next, inMemoryProxyPassword, get().clientCertificates || [], get().cookieSettings || cloneDefaultCookieSettings(), get().requestDefaults);
      await persistNetworkSettings();
      return { success: true };
    },

    addClientCertificate: async (
      rule: Omit<ClientCertificateRule, 'id' | 'updatedAt'>
    ): Promise<{ success: boolean; id?: string; error?: string }> => {
      const host = String(rule.host || '').trim();
      if (!host) return { success: false, error: 'Host pattern is required.' };
      const certCheck = validateCertificatePathFormat(rule.certPath);
      if (!certCheck.valid) return { success: false, error: certCheck.error };
      const keyCheck = validateCertificatePathFormat(rule.keyPath);
      if (!keyCheck.valid) return { success: false, error: keyCheck.error };
      if (rule.caCertPath) {
        const caCheck = validateCertificatePathFormat(rule.caCertPath);
        if (!caCheck.valid) return { success: false, error: caCheck.error };
      }

      const id = generateId();
      const created: ClientCertificateRule = {
        id,
        host,
        ...(typeof rule.port === 'number' && Number.isInteger(rule.port) && rule.port > 0 ? { port: rule.port } : {}),
        enabled: rule.enabled !== false,
        certPath: rule.certPath.trim(),
        keyPath: rule.keyPath.trim(),
        ...(rule.caCertPath?.trim() ? { caCertPath: rule.caCertPath.trim() } : {}),
        ...(rule.label?.trim() ? { label: rule.label.trim() } : {}),
        updatedAt: Date.now(),
      };
      const next = [...(get().clientCertificates || []), created];
      set({ clientCertificates: next });
      syncRuntimeFromState(get().proxySettings, inMemoryProxyPassword, next, get().cookieSettings);
      await persistNetworkSettings();
      return { success: true, id };
    },

    updateClientCertificate: async (
      id: string,
      updates: Partial<ClientCertificateRule>
    ): Promise<{ success: boolean; error?: string }> => {
      const current = get().clientCertificates || [];
      const existing = current.find((c) => c.id === id);
      if (!existing) return { success: false, error: 'Certificate rule not found.' };

      const merged = { ...existing, ...updates, id, updatedAt: Date.now() };
      if (!merged.host?.trim()) return { success: false, error: 'Host pattern is required.' };
      const certCheck = validateCertificatePathFormat(merged.certPath);
      if (!certCheck.valid) return { success: false, error: certCheck.error };
      const keyCheck = validateCertificatePathFormat(merged.keyPath);
      if (!keyCheck.valid) return { success: false, error: keyCheck.error };
      if (merged.caCertPath) {
        const caCheck = validateCertificatePathFormat(merged.caCertPath);
        if (!caCheck.valid) return { success: false, error: caCheck.error };
      }

      const next = current.map((c) => (c.id === id ? merged : c));
      set({ clientCertificates: next });
      syncRuntimeFromState(get().proxySettings, inMemoryProxyPassword, next, get().cookieSettings);
      await persistNetworkSettings();
      return { success: true };
    },

    removeClientCertificate: async (id: string): Promise<void> => {
      const next = (get().clientCertificates || []).filter((c) => c.id !== id);
      set({ clientCertificates: next });
      syncRuntimeFromState(get().proxySettings, inMemoryProxyPassword, next, get().cookieSettings);
      await persistNetworkSettings();
    },

    updateCookieSettings: async (updates: Partial<CookieSettings>): Promise<void> => {
      const next: CookieSettings = {
        sendCookies: updates.sendCookies ?? get().cookieSettings?.sendCookies ?? true,
        saveCookies: updates.saveCookies ?? get().cookieSettings?.saveCookies ?? true,
      };
      set({ cookieSettings: next });
      syncRuntimeFromState(get().proxySettings, inMemoryProxyPassword, get().clientCertificates, next, get().requestDefaults);
      await persistNetworkSettings();
    },

    updateRequestDefaults: async (updates: Partial<RequestDefaultsSettings>): Promise<void> => {
      const current = get().requestDefaults || cloneDefaultRequestDefaults();
      const merged: Partial<RequestDefaultsSettings> = {
        ...current,
        ...updates,
      };
      if ('timeoutMs' in updates && updates.timeoutMs === undefined) {
        delete merged.timeoutMs;
      }
      const next = sanitizeLocalRequestDefaults(merged);
      set({ requestDefaults: next });
      syncRuntimeFromState(
        get().proxySettings,
        inMemoryProxyPassword,
        get().clientCertificates,
        get().cookieSettings || cloneDefaultCookieSettings(),
        next
      );
      await persistNetworkSettings();
    },

    refreshCookies: async (urlOrDomain?: string): Promise<CookieEntry[]> => {
      if (boundAdapter?.cookieJar) {
        const all = await boundAdapter.cookieJar.list(urlOrDomain).catch(() => []);
        if (!urlOrDomain && !refs.isStoreDisposed) {
          set({ localCookies: all });
        }
        return all;
      }
      const current = get().localCookies || [];
      if (!urlOrDomain) return current;
      if (urlOrDomain.includes('://')) {
        return selectMatchingCookiesForUrl(current, urlOrDomain);
      }
      const norm = normalizeCookieDomain(urlOrDomain);
      return current.filter((c) => normalizeCookieDomain(c.domain) === norm || normalizeCookieDomain(c.domain).endsWith(`.${norm}`));
    },

    upsertCookie: async (
      cookie: Partial<CookieEntry> & { name: string; value: string },
      requestUrl?: string
    ): Promise<CookieEntry | null> => {
      if (boundAdapter?.cookieJar) {
        const saved = await boundAdapter.cookieJar.upsert(cookie, requestUrl).catch(() => null);
        const all = await boundAdapter.cookieJar.list().catch(() => get().localCookies || []);
        if (!refs.isStoreDisposed) {
          set({ localCookies: all });
        }
        return saved;
      }

      const nowMs = Date.now();
      let domain = normalizeCookieDomain(cookie.domain || '');
      if (!domain && requestUrl) {
        try {
          domain = normalizeCookieDomain(new URL(requestUrl).hostname);
        } catch {
          domain = '';
        }
      }
      if (!domain || !cookie.name.trim()) return null;

      const entry: CookieEntry = {
        id: cookie.id || generateId(),
        name: cookie.name.trim(),
        value: String(cookie.value ?? ''),
        domain,
        path: cookie.path || '/',
        expires: cookie.expires ?? null,
        maxAge: cookie.maxAge ?? null,
        httpOnly: Boolean(cookie.httpOnly),
        secure: Boolean(cookie.secure),
        sameSite: cookie.sameSite || '',
        hostOnly: cookie.hostOnly ?? !cookie.domain,
        createdAt: cookie.createdAt || nowMs,
        updatedAt: nowMs,
      };
      const next = upsertCookieInList(get().localCookies || [], entry, nowMs);
      set({ localCookies: next });
      await persistLocalCookies();
      return entry;
    },

    deleteCookie: async (selector: { id?: string; name: string; domain?: string; path?: string; url?: string }): Promise<void> => {
      if (boundAdapter?.cookieJar) {
        await boundAdapter.cookieJar.remove(selector).catch(() => false);
        const all = await boundAdapter.cookieJar.list().catch(() => get().localCookies || []);
        if (!refs.isStoreDisposed) {
          set({ localCookies: all });
        }
        return;
      }

      const normDomain = selector.domain ? normalizeCookieDomain(selector.domain) : '';
      const next = (get().localCookies || []).filter((c) => {
        if (selector.id && c.id === selector.id) return false;
        if (
          !selector.id &&
          c.name === selector.name &&
          (!normDomain || normalizeCookieDomain(c.domain) === normDomain) &&
          (!selector.path || (c.path || '/') === selector.path)
        ) {
          return false;
        }
        return true;
      });
      set({ localCookies: next });
      await persistLocalCookies();
    },

    clearCookies: async (domain?: string): Promise<void> => {
      if (boundAdapter?.cookieJar) {
        await boundAdapter.cookieJar.clear(domain).catch(() => 0);
        const all = await boundAdapter.cookieJar.list().catch(() => []);
        if (!refs.isStoreDisposed) {
          set({ localCookies: all });
        }
        return;
      }

      if (!domain) {
        set({ localCookies: [] });
      } else {
        const norm = normalizeCookieDomain(domain);
        const next = (get().localCookies || []).filter((c) => normalizeCookieDomain(c.domain) !== norm);
        set({ localCookies: next });
      }
      await persistLocalCookies();
    },

    captureResponseSetCookies: async (
      requestUrl: string,
      headers: Headers | Record<string, string> | string[] | undefined | null
    ): Promise<void> => {
      if (get().cookieSettings?.saveCookies === false) return;
      if (boundAdapter?.cookieJar) {
        // Chrome Extension captures Set-Cookie via chrome.cookies natively when credentials === 'include'; refresh store cache
        const all = await boundAdapter.cookieJar.list().catch(() => null);
        if (all && !refs.isStoreDisposed) {
          set({ localCookies: all });
        }
        return;
      }

      const rawList = Array.isArray(headers)
        ? headers
        : typeof extractSetCookieHeaders === 'function'
          ? extractSetCookieHeaders(headers)
          : [];
      if (!rawList || rawList.length === 0) return;

      const nowMs = Date.now();
      let next = [...(get().localCookies || [])];
      let changed = false;
      for (const raw of rawList) {
        const parsed = typeof parseSetCookieString === 'function'
          ? parseSetCookieString(raw, requestUrl, nowMs)
          : null;
        if (parsed) {
          next = upsertCookieInList(next, parsed, nowMs);
          changed = true;
        }
      }
      if (changed) {
        set({ localCookies: next });
        await persistLocalCookies();
      }
    },

    applyCookieMutations: async (mutations: CookieMutation[] | undefined): Promise<void> => {
      if (!Array.isArray(mutations) || mutations.length === 0) return;

      if (boundAdapter?.cookieJar) {
        for (const m of mutations) {
          if (!m || typeof m !== 'object') continue;
          if (m.op === 'clear') {
            let targetDomain = m.domain;
            if (!targetDomain && m.url) {
              try {
                targetDomain = new URL(m.url).hostname;
              } catch {
                // ignore
              }
            }
            await boundAdapter.cookieJar.clear(targetDomain).catch(() => 0);
          } else if (m.op === 'unset' && (m.name || m.cookie?.name)) {
            await boundAdapter.cookieJar
              .remove({
                name: String(m.name || m.cookie?.name),
                domain: m.domain || m.cookie?.domain,
                path: m.cookie?.path,
                url: m.url,
              })
              .catch(() => false);
          } else if (m.op === 'set' && (m.cookie?.name || m.name)) {
            await boundAdapter.cookieJar
              .upsert(
                {
                  ...m.cookie,
                  name: String(m.cookie?.name || m.name),
                  value: String(m.cookie?.value ?? ''),
                },
                m.url
              )
              .catch(() => null);
          }
        }
        const all = await boundAdapter.cookieJar.list().catch(() => get().localCookies || []);
        if (!refs.isStoreDisposed) {
          set({ localCookies: all });
        }
        return;
      }

      if (typeof applyCookieMutationsToList !== 'function') return;
      const next = applyCookieMutationsToList(get().localCookies || [], mutations);
      set({ localCookies: next });
      await persistLocalCookies();
    },

    getCookiesForRequestUrl: async (urlStr: string): Promise<CookieEntry[]> => {
      if (boundAdapter?.cookieJar) {
        return await boundAdapter.cookieJar.list(urlStr).catch(() => []);
      }
      const list = get().localCookies || [];
      if (typeof matchesCookieForUrl !== 'function') return [];
      return list.filter((c) => matchesCookieForUrl(c, urlStr));
    },
  };
}
