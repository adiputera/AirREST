import {
  PlatformAdapter,
  TestTransport,
  CloudTransport,
  CookieEntry,
  CookieJarAdapter,
  ScriptExecutor,
  ApiResponse,
  FileOptions,
  runScriptInSandbox,
  resetSandboxIframe,
  hasHostPermission,
  requestHostPermission,
  categorizeNetworkError,
  getChromiumNetworkError,
  readBrowserFiles,
} from '@airrest/common/platform';

function pickBrowserFiles(options?: FileOptions, multiple = false): Promise<File[]> {
  if (typeof document === 'undefined') return Promise.resolve([]);
  return new Promise<File[]>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = multiple;
    if (options?.filters?.length) {
      const exts = options.filters.flatMap((f) =>
        f.extensions.map((ext) => (ext.startsWith('.') ? ext : `.${ext}`))
      );
      input.accept = exts.join(',');
    }
    input.style.display = 'none';
    document.body.appendChild(input);

    let settled = false;
    const cleanup = () => {
      if (!settled) {
        settled = true;
        input.remove();
      }
    };

    input.onchange = () => {
      const files = Array.from(input.files || []);
      cleanup();
      resolve(files);
    };

    input.oncancel = () => {
      cleanup();
      resolve([]);
    };

    input.click();
  });
}

export const chromeTransport: TestTransport = {
  fetch: async (url, init, options) => {
    return fetch(url, {
      ...init,
      credentials: options?.sendCookies === false ? 'omit' : 'include',
      redirect: options?.followRedirects === false ? 'manual' : 'follow',
      cache: 'no-store',
    });
  },
  classifyError: async (error, url) => {
    const errorMsg = error instanceof Error ? error.message : String(error);
    let netErrorCode: string | null = null;
    if (url) {
      netErrorCode = await getChromiumNetworkError(url);
    }
    const category = categorizeNetworkError(netErrorCode || errorMsg);
    return {
      category,
      code: netErrorCode || undefined,
      detail: errorMsg,
    };
  },
};

export const chromeCloudTransport: CloudTransport = {
  supportsCredentials: true,
  fetch: async (url, init) => {
    return fetch(url, {
      ...init,
      redirect: 'manual',
      cache: 'no-store',
    });
  },
};

export const chromeScriptExecutor: ScriptExecutor = {
  execute: async (input, options) => {
    return runScriptInSandbox(
      input.script,
      input.response as ApiResponse | undefined,
      input.environment,
      input.variables,
      {
        ...options,
        request: input.request,
        iterationData: input.iterationData,
        collectionVariables: input.collectionVariables,
      }
    );
  },
  dispose: () => {
    resetSandboxIframe();
  },
};

function mapChromeSameSite(raw?: string): CookieEntry['sameSite'] {
  if (raw === 'strict') return 'Strict';
  if (raw === 'lax') return 'Lax';
  if (raw === 'no_restriction') return 'None';
  return '';
}

function toChromeSameSite(val?: CookieEntry['sameSite']): string | undefined {
  if (val === 'Strict') return 'strict';
  if (val === 'Lax') return 'lax';
  if (val === 'None') return 'no_restriction';
  return undefined;
}

function mapChromeCookieToEntry(raw: any): CookieEntry {
  const now = Date.now();
  return {
    id: `ext_${raw.domain || ''}_${raw.path || '/'}_${raw.name || ''}`,
    name: String(raw.name || ''),
    value: String(raw.value || ''),
    domain: String(raw.domain || '').replace(/^\.+/, '').toLowerCase(),
    path: String(raw.path || '/'),
    expires: typeof raw.expirationDate === 'number' ? Math.round(raw.expirationDate * 1000) : null,
    httpOnly: Boolean(raw.httpOnly),
    secure: Boolean(raw.secure),
    sameSite: mapChromeSameSite(raw.sameSite),
    hostOnly: Boolean(raw.hostOnly),
    createdAt: now,
    updatedAt: now,
  };
}

function resolveCookieSetUrl(cookie: Partial<CookieEntry>, requestUrl?: string): string {
  if (requestUrl) {
    try {
      const parsed = new URL(requestUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.toString();
      }
    } catch {
      // fall through
    }
  }
  const cleanDomain = String(cookie.domain || 'localhost').replace(/^\.+/, '').trim() || 'localhost';
  const proto = cookie.secure ? 'https' : 'http';
  const cleanPath = cookie.path && cookie.path.startsWith('/') ? cookie.path : '/';
  return `${proto}://${cleanDomain}${cleanPath}`;
}

export function createChromeCookieJarAdapter(): CookieJarAdapter | undefined {
  const cookiesApi = (globalThis as any).chrome?.cookies;
  if (!cookiesApi) return undefined;

  return {
    list: async (urlOrDomain?: string) => {
      const details: Record<string, string> = {};
      if (urlOrDomain) {
        if (urlOrDomain.includes('://')) {
          details.url = urlOrDomain;
        } else {
          details.domain = urlOrDomain.replace(/^\.+/, '').toLowerCase();
        }
      }
      const rawList = await cookiesApi.getAll(details);
      return Array.isArray(rawList) ? rawList.map(mapChromeCookieToEntry) : [];
    },
    upsert: async (cookie, requestUrl) => {
      const url = resolveCookieSetUrl(cookie, requestUrl);
      const sameSite = toChromeSameSite(cookie.sameSite);
      const setPayload: Record<string, any> = {
        url,
        name: cookie.name,
        value: cookie.value,
        path: cookie.path || '/',
        secure: Boolean(cookie.secure),
        httpOnly: Boolean(cookie.httpOnly),
        ...(sameSite ? { sameSite } : {}),
        ...(typeof cookie.expires === 'number' && cookie.expires > 0
          ? { expirationDate: Math.floor(cookie.expires / 1000) }
          : {}),
      };
      if (cookie.domain && !cookie.hostOnly) {
        setPayload.domain = cookie.domain.replace(/^\.+/, '').toLowerCase();
      }
      const updated = await cookiesApi.set(setPayload);
      return updated ? mapChromeCookieToEntry(updated) : null;
    },
    remove: async (selector) => {
      const url = selector.url || resolveCookieSetUrl({ domain: selector.domain, path: selector.path });
      const res = await cookiesApi.remove({ url, name: selector.name });
      return Boolean(res);
    },
    clear: async (domain) => {
      const targetList = await cookiesApi.getAll(
        domain ? { domain: domain.replace(/^\.+/, '').toLowerCase() } : {}
      );
      if (!Array.isArray(targetList) || targetList.length === 0) return 0;
      let removed = 0;
      for (const c of targetList) {
        const proto = c.secure ? 'https' : 'http';
        const host = String(c.domain || '').replace(/^\.+/, '');
        if (!host) continue;
        const ok = await cookiesApi
          .remove({ url: `${proto}://${host}${c.path || '/'}`, name: c.name })
          .catch(() => null);
        if (ok) removed += 1;
      }
      return removed;
    },
  };
}

export const chromeAdapter: PlatformAdapter = {
  platformId: 'extension',
  capabilities: {
    supportsCustomForbiddenHeaders: false,
    supportsIgnoreSslErrors: false,
    supportsNativeFileSystem: false,
    supportsManualRedirectResponse: false,
    supportsClientCertificates: false,
    supportsCustomProxy: false,
    supportsRawCookies: false,
  },
  cookieJar: createChromeCookieJarAdapter(),
  transport: chromeTransport,
  cloudTransport: chromeCloudTransport,
  scriptExecutor: chromeScriptExecutor,
  saveFile: async (filename, content, options) => {
    const blob = content instanceof Uint8Array
      ? new Blob([content as unknown as BlobPart], { type: 'application/octet-stream' })
      : new Blob([content], { type: options?.mimeType || 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    if (a.style) a.style.display = 'none';
    document.body?.appendChild?.(a);
    a.click();
    a.remove?.();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return true;
  },
  openFile: async (options) => {
    const [file] = await pickBrowserFiles(options, false);
    if (!file) return null;
    const [result] = await readBrowserFiles([file]);
    if (!result) return null;
    if (result.error) {
      throw new Error(result.error);
    }
    return {
      filename: result.filename,
      content: result.content,
    };
  },
  openFiles: async (options) => {
    const files = await pickBrowserFiles(options, true);
    if (files.length === 0) return [];
    const allowedExtensions = options?.filters?.length
      ? Array.from(
          new Set(
            options.filters.flatMap((filter) =>
              filter.extensions.map((ext) => ext.replace(/^\./, '').toLowerCase()).filter(Boolean)
            )
          )
        )
      : [];
    if (allowedExtensions.length === 1 && allowedExtensions[0] === 'json') {
      return readBrowserFiles(files, { requireJsonExtension: true });
    }
    return readBrowserFiles(
      files,
      allowedExtensions.length > 0 ? { allowedExtensions } : undefined
    );
  },
  hasHostPermission,
  requestHostPermission,
  launchOAuthBrowserFlow: async (request) => {
    const chromeApi = (globalThis as any).chrome;
    if (!chromeApi?.runtime?.sendMessage) {
      return { status: 'manual_required' };
    }
    return await new Promise((resolve) => {
      let finished = false;
      const onAbort = () => {
        if (finished) return;
        finished = true;
        try {
          chromeApi.runtime.sendMessage({
            type: 'AIRREST_CANCEL_OAUTH_FLOW',
            flowId: request.flowId,
          });
        } catch {
          // ignore cleanup failure
        }
        resolve({ status: 'cancelled', error: 'Authorization flow cancelled.' });
      };

      if (request.signal?.aborted) {
        onAbort();
        return;
      }
      request.signal?.addEventListener('abort', onAbort, { once: true });

      try {
        chromeApi.runtime.sendMessage(
          {
            type: 'AIRREST_START_OAUTH_FLOW',
            flowId: request.flowId,
            authorizationUrl: request.authorizationUrl,
            callbackUrl: request.callbackUrl,
            responseType: request.responseType,
            timeoutMs: request.timeoutMs,
          },
          (response: any) => {
            request.signal?.removeEventListener('abort', onAbort);
            if (finished) return;
            finished = true;
            if (chromeApi.runtime?.lastError || !response) {
              resolve({ status: 'manual_required' });
              return;
            }
            resolve(response);
          }
        );
      } catch {
        request.signal?.removeEventListener('abort', onAbort);
        if (!finished) {
          finished = true;
          resolve({ status: 'manual_required' });
        }
      }
    });
  },
  openExternalUrl: async (url) => {
    if (typeof window !== 'undefined' && typeof window.open === 'function') {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  },
  dispose: () => {
    resetSandboxIframe();
  },
};
