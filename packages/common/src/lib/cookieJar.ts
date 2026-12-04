import type { CookieEntry, CookieMutation } from '../types/platform';

const DEFAULT_COOKIE_PORTION_LIMIT = 4096;

/**
 * Generates a lightweight unique ID for locally stored cookies.
 */
function generateCookieId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ck_${crypto.randomUUID()}`;
  }
  return `ck_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Normalizes a cookie domain string by stripping leading dots, whitespace, and lowercasing.
 */
export function normalizeCookieDomain(domain: string): string {
  return String(domain || '').trim().toLowerCase().replace(/^\.+/, '').replace(/:\d+$/, '');
}

/**
 * Computes RFC 6265 Section 5.1.4 default-path from a request URL pathname.
 */
export function getDefaultCookiePath(pathname: string): string {
  if (!pathname || !pathname.startsWith('/')) return '/';
  if (pathname === '/') return '/';
  const lastSlash = pathname.lastIndexOf('/');
  if (lastSlash <= 0) return '/';
  return pathname.slice(0, lastSlash);
}

/**
 * Checks whether a cookie domain is allowed for the request host (RFC 6265 Section 5.1.3 domain-match).
 */
export function isCookieDomainAllowed(requestHost: string, attributeDomain: string): boolean {
  const req = normalizeCookieDomain(requestHost);
  const attr = normalizeCookieDomain(attributeDomain);
  if (!req || !attr) return false;
  if (req === attr) return true;
  // IP literals cannot match parent subdomains
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(req) || req.includes(':')) {
    return false;
  }
  // Block naive public suffixes / single-label TLDs like "com", "org", "co.id" (when attr has no dot)
  if (!attr.includes('.')) return false;
  return req.endsWith(`.${attr}`);
}

/**
 * Checks RFC 6265 Section 5.1.4 path-match between cookie path and request pathname.
 */
export function isCookiePathMatch(requestPath: string, cookiePath: string): boolean {
  const req = requestPath && requestPath.startsWith('/') ? requestPath : '/';
  const cPath = cookiePath && cookiePath.startsWith('/') ? cookiePath : '/';
  if (req === cPath) return true;
  if (req.startsWith(cPath)) {
    if (cPath.endsWith('/')) return true;
    return req.charAt(cPath.length) === '/';
  }
  return false;
}

/**
 * Splits a potentially comma-concatenated Set-Cookie header string safely without breaking Expires dates.
 */
export function splitSetCookieHeaderValue(raw: string): string[] {
  if (!raw || typeof raw !== 'string') return [];
  const results: string[] = [];
  let current = '';
  let inExpires = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (!inExpires) {
      if (raw.slice(i, i + 8).toLowerCase() === 'expires=') {
        inExpires = true;
      }
      if (ch === ',') {
        const trimmed = current.trim();
        if (trimmed) results.push(trimmed);
        current = '';
        continue;
      }
    } else if (ch === ';') {
      inExpires = false;
    }
    current += ch;
  }
  const tail = current.trim();
  if (tail) results.push(tail);
  return results;
}

/**
 * Extracts all individual Set-Cookie header strings from a Fetch Headers instance or flat record.
 */
export function extractSetCookieHeaders(headers: Headers | Record<string, string> | Array<[string, string]> | undefined | null): string[] {
  if (!headers) return [];

  if (Array.isArray(headers)) {
    const out: string[] = [];
    for (const [k, v] of headers) {
      if (String(k || '').toLowerCase() === 'set-cookie' && v) {
        out.push(String(v));
      }
    }
    return out;
  }

  if (typeof (headers as Headers).getSetCookie === 'function') {
    const list = (headers as Headers).getSetCookie();
    if (Array.isArray(list) && list.length > 0) {
      return list;
    }
  }

  if (typeof (headers as Headers).get === 'function') {
    const raw = (headers as Headers).get('set-cookie');
    return raw ? splitSetCookieHeaderValue(raw) : [];
  }

  const record = headers as Record<string, string>;
  const out: string[] = [];
  for (const [key, val] of Object.entries(record)) {
    if (key.toLowerCase() === 'set-cookie' && typeof val === 'string' && val.trim()) {
      out.push(...splitSetCookieHeaderValue(val));
    }
  }
  return out;
}

/**
 * Parses a single Set-Cookie response header value against the request URL per RFC 6265.
 */
export function parseSetCookieString(rawHeader: string, requestUrl: string, nowMs = Date.now()): CookieEntry | null {
  if (!rawHeader || typeof rawHeader !== 'string') return null;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(requestUrl);
  } catch {
    return null;
  }

  const segments = rawHeader.split(';');
  const firstSegment = segments[0]?.trim() ?? '';
  const eqIndex = firstSegment.indexOf('=');
  if (eqIndex <= 0) return null;

  const name = firstSegment.slice(0, eqIndex).trim();
  const value = firstSegment.slice(eqIndex + 1).trim();
  if (!name || name.length + value.length > DEFAULT_COOKIE_PORTION_LIMIT) return null;

  const reqHost = normalizeCookieDomain(parsedUrl.hostname);
  if (!reqHost) return null;

  let domain = reqHost;
  let hostOnly = true;
  let path = getDefaultCookiePath(parsedUrl.pathname);
  let expires: number | null = null;
  let maxAge: number | null = null;
  let hasMaxAge = false;
  let httpOnly = false;
  let secure = false;
  let sameSite: CookieEntry['sameSite'] = '';

  for (let i = 1; i < segments.length; i++) {
    const seg = segments[i]?.trim();
    if (!seg) continue;
    const sep = seg.indexOf('=');
    const attrName = (sep >= 0 ? seg.slice(0, sep) : seg).trim().toLowerCase();
    const attrVal = sep >= 0 ? seg.slice(sep + 1).trim() : '';

    if (attrName === 'domain' && attrVal) {
      const normalizedAttr = normalizeCookieDomain(attrVal);
      if (!isCookieDomainAllowed(reqHost, normalizedAttr)) {
        return null;
      }
      domain = normalizedAttr;
      hostOnly = false;
    } else if (attrName === 'path' && attrVal.startsWith('/')) {
      path = attrVal;
    } else if (attrName === 'max-age') {
      const secs = Number(attrVal);
      if (Number.isFinite(secs)) {
        hasMaxAge = true;
        maxAge = secs;
        expires = secs <= 0 ? 0 : nowMs + Math.floor(secs * 1000);
      }
    } else if (attrName === 'expires' && !hasMaxAge && attrVal) {
      const parsedDate = Date.parse(attrVal);
      if (!Number.isNaN(parsedDate)) {
        expires = parsedDate;
      }
    } else if (attrName === 'httponly') {
      httpOnly = true;
    } else if (attrName === 'secure') {
      secure = true;
    } else if (attrName === 'samesite') {
      const lower = attrVal.toLowerCase();
      if (lower === 'strict') sameSite = 'Strict';
      else if (lower === 'lax') sameSite = 'Lax';
      else if (lower === 'none') sameSite = 'None';
    }
  }

  return {
    id: generateCookieId(),
    name,
    value,
    domain,
    path,
    expires,
    maxAge,
    httpOnly,
    secure,
    sameSite,
    hostOnly,
    createdAt: nowMs,
    updatedAt: nowMs,
  };
}

/**
 * Checks whether a cookie entry matches the target request URL and is not expired.
 */
export function matchesCookieForUrl(cookie: CookieEntry, targetUrl: string, nowMs = Date.now()): boolean {
  if (!cookie || !cookie.name) return false;
  if (typeof cookie.expires === 'number' && cookie.expires <= nowMs) {
    return false;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(targetUrl);
  } catch {
    return false;
  }

  if (cookie.secure && parsedUrl.protocol !== 'https:') {
    return false;
  }

  const reqHost = normalizeCookieDomain(parsedUrl.hostname);
  const cookieDomain = normalizeCookieDomain(cookie.domain);
  if (!reqHost || !cookieDomain) return false;

  if (cookie.hostOnly) {
    if (reqHost !== cookieDomain) return false;
  } else if (!isCookieDomainAllowed(reqHost, cookieDomain)) {
    return false;
  }

  return isCookiePathMatch(parsedUrl.pathname || '/', cookie.path || '/');
}

/**
 * Returns non-expired jar cookies matching the target URL sorted per RFC 6265 precedence.
 */
export function selectMatchingCookiesForUrl(cookies: CookieEntry[], targetUrl: string, nowMs = Date.now()): CookieEntry[] {
  return (cookies || [])
    .filter((c) => matchesCookieForUrl(c, targetUrl, nowMs))
    .sort((a, b) => {
      const pathDiff = (b.path || '/').length - (a.path || '/').length;
      if (pathDiff !== 0) return pathDiff;
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
}

/**
 * Parses a request Cookie header string into ordered name/value pairs.
 */
export function parseCookieHeaderPairs(rawCookieHeader: string): Array<{ name: string; value: string }> {
  if (!rawCookieHeader || typeof rawCookieHeader !== 'string') return [];
  const pairs: Array<{ name: string; value: string }> = [];
  for (const part of rawCookieHeader.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const name = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (name) pairs.push({ name, value });
  }
  return pairs;
}

/**
 * Merges matching Jar cookies with an optional explicit manual Cookie header (manual values win on name collision).
 */
export function buildCookieHeaderForUrl(
  cookies: CookieEntry[],
  targetUrl: string,
  manualCookieHeader?: string,
  nowMs = Date.now()
): string | undefined {
  const matched = selectMatchingCookiesForUrl(cookies, targetUrl, nowMs);
  const merged = new Map<string, string>();

  for (const c of matched) {
    if (!merged.has(c.name)) {
      merged.set(c.name, c.value);
    }
  }
  if (manualCookieHeader) {
    for (const pair of parseCookieHeaderPairs(manualCookieHeader)) {
      merged.set(pair.name, pair.value);
    }
  }

  if (merged.size === 0) return undefined;
  return Array.from(merged.entries())
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');
}

/**
 * Inserts, updates, or expires a cookie entry in an array copy per (name, domain, path) key.
 */
export function upsertCookieInList(
  list: CookieEntry[],
  incoming: CookieEntry,
  nowMs = Date.now()
): CookieEntry[] {
  const normDomain = normalizeCookieDomain(incoming.domain);
  const normPath = incoming.path || '/';
  const isExpired = typeof incoming.expires === 'number' && incoming.expires <= nowMs;

  const filtered = (list || []).filter(
    (c) =>
      !(
        c.name === incoming.name &&
        normalizeCookieDomain(c.domain) === normDomain &&
        (c.path || '/') === normPath
      )
  );

  if (isExpired) {
    return filtered;
  }

  return [
    ...filtered,
    {
      ...incoming,
      domain: normDomain,
      path: normPath,
      updatedAt: nowMs,
    },
  ];
}

/**
 * Applies a batch of script CookieMutations onto a local CookieEntry list cleanly.
 */
export function applyCookieMutationsToList(
  list: CookieEntry[],
  mutations: CookieMutation[] | undefined,
  nowMs = Date.now()
): CookieEntry[] {
  if (!Array.isArray(mutations) || mutations.length === 0) return list;
  let next = [...(list || [])];

  for (const m of mutations) {
    if (!m || typeof m !== 'object') continue;
    let fallbackHost = '';
    let fallbackPath = '/';
    if (m.url) {
      try {
        const u = new URL(m.url);
        fallbackHost = normalizeCookieDomain(u.hostname);
        fallbackPath = getDefaultCookiePath(u.pathname);
      } catch {
        // ignore invalid url
      }
    }

    const domain = normalizeCookieDomain(m.domain || m.cookie?.domain || fallbackHost);
    if (m.op === 'clear') {
      if (domain) {
        next = next.filter((c) => !isCookieDomainAllowed(domain, c.domain) && normalizeCookieDomain(c.domain) !== domain);
      } else {
        next = [];
      }
    } else if (m.op === 'unset') {
      const targetName = String(m.name || m.cookie?.name || '').trim();
      if (!targetName) continue;
      next = next.filter((c) => {
        if (c.name !== targetName) return true;
        if (domain && normalizeCookieDomain(c.domain) !== domain && !isCookieDomainAllowed(domain, c.domain)) {
          return true;
        }
        return false;
      });
    } else if (m.op === 'set') {
      const name = String(m.cookie?.name || m.name || '').trim();
      if (!name || !domain) continue;
      const entry: CookieEntry = {
        id: m.cookie?.id || generateCookieId(),
        name,
        value: String(m.cookie?.value ?? ''),
        domain,
        path: m.cookie?.path || fallbackPath || '/',
        expires: m.cookie?.expires ?? null,
        maxAge: m.cookie?.maxAge ?? null,
        httpOnly: Boolean(m.cookie?.httpOnly),
        secure: Boolean(m.cookie?.secure),
        sameSite: m.cookie?.sameSite || '',
        hostOnly: m.cookie?.hostOnly ?? !m.cookie?.domain,
        createdAt: m.cookie?.createdAt || nowMs,
        updatedAt: nowMs,
      };
      next = upsertCookieInList(next, entry, nowMs);
    }
  }

  return next;
}
