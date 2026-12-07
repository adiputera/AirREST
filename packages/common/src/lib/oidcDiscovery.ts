import type { OAuth2Config, OAuth2PkceChallengeMethod } from '../types/api';
import type { PlatformAdapter } from '../types/platform';

export interface OidcDiscoveryDocument {
  issuer?: string;
  authorizationEndpoint?: string;
  tokenEndpoint?: string;
  deviceAuthorizationEndpoint?: string;
  scopesSupported: string[];
  codeChallengeMethodsSupported: OAuth2PkceChallengeMethod[];
}

export interface OidcAutoFillConflict {
  field: 'authUrl' | 'accessTokenUrl' | 'deviceAuthUrl' | 'scope' | 'pkceMethod';
  label: string;
  currentValue: string;
  discoveredValue: string;
}

export interface OidcAutoFillResult {
  patch: Partial<OAuth2Config>;
  appliedFields: string[];
  conflicts: OidcAutoFillConflict[];
  suggestedScopes: string[];
}

const DEFAULT_OIDC_SCOPES = ['openid', 'profile', 'email'] as const;

function asHttpUrlString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

/**
 * Normalizes an Issuer URL or full OIDC discovery URL into the target
 * `/.well-known/openid-configuration` endpoint URL.
 */
export function buildOidcDiscoveryUrl(rawIssuer: string): string {
  const trimmed = String(rawIssuer ?? '').trim();
  if (!trimmed) {
    throw new Error('Issuer URL is required for OIDC discovery.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Issuer URL must be a valid absolute HTTP/HTTPS URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Issuer URL must use http:// or https://.');
  }

  const lowerPath = parsed.pathname.toLowerCase();
  if (
    lowerPath.endsWith('/.well-known/openid-configuration') ||
    lowerPath.endsWith('/.well-known/oauth-authorization-server')
  ) {
    return parsed.toString();
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  parsed.pathname = `${cleanPath}/.well-known/openid-configuration`;
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString();
}

/**
 * Parses and validates an OpenID Connect Discovery JSON document.
 */
export function parseOidcDiscoveryDocument(payload: unknown): OidcDiscoveryDocument {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('OIDC discovery response must be a JSON object.');
  }
  const raw = payload as Record<string, unknown>;
  const authorizationEndpoint = asHttpUrlString(raw.authorization_endpoint);
  const tokenEndpoint = asHttpUrlString(raw.token_endpoint);
  const deviceAuthorizationEndpoint = asHttpUrlString(raw.device_authorization_endpoint);

  if (!authorizationEndpoint && !tokenEndpoint && !deviceAuthorizationEndpoint) {
    throw new Error(
      'Discovery document did not contain authorization_endpoint, token_endpoint, or device_authorization_endpoint.'
    );
  }

  const scopesSupported: string[] = [];
  const seenScopes = new Set<string>();
  if (Array.isArray(raw.scopes_supported)) {
    for (const s of raw.scopes_supported) {
      if (typeof s !== 'string') continue;
      const trimmed = s.trim();
      if (!trimmed || seenScopes.has(trimmed)) continue;
      seenScopes.add(trimmed);
      scopesSupported.push(trimmed);
    }
  }

  const codeChallengeMethodsSupported: OAuth2PkceChallengeMethod[] = [];
  if (Array.isArray(raw.code_challenge_methods_supported)) {
    for (const m of raw.code_challenge_methods_supported) {
      if (m === 'S256' || m === 'plain') {
        if (!codeChallengeMethodsSupported.includes(m)) {
          codeChallengeMethodsSupported.push(m);
        }
      }
    }
  }

  return {
    ...(typeof raw.issuer === 'string' && raw.issuer.trim() ? { issuer: raw.issuer.trim() } : {}),
    ...(authorizationEndpoint ? { authorizationEndpoint } : {}),
    ...(tokenEndpoint ? { tokenEndpoint } : {}),
    ...(deviceAuthorizationEndpoint ? { deviceAuthorizationEndpoint } : {}),
    scopesSupported,
    codeChallengeMethodsSupported,
  };
}

/**
 * Fetches an OpenID Connect Discovery document via the platform transport (or browser fetch fallback).
 */
export async function fetchOidcDiscoveryDocument(
  rawIssuer: string,
  options?: { adapter?: PlatformAdapter; signal?: AbortSignal }
): Promise<{ discoveryUrl: string; document: OidcDiscoveryDocument }> {
  const discoveryUrl = buildOidcDiscoveryUrl(rawIssuer);
  const init: RequestInit = {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: options?.signal,
  };

  const response = options?.adapter?.transport?.fetch
    ? await options.adapter.transport.fetch(
        discoveryUrl,
        {
          method: init.method,
          headers: init.headers,
          signal: init.signal ?? new AbortController().signal,
        },
        { followRedirects: true }
      )
    : await fetch(discoveryUrl, init);

  if (!response.ok) {
    throw new Error(`OIDC discovery request failed (HTTP ${response.status}).`);
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new Error('OIDC discovery endpoint did not return valid JSON.');
  }

  return {
    discoveryUrl,
    document: parseOidcDiscoveryDocument(json),
  };
}

function chooseDefaultOidcScope(scopesSupported: readonly string[]): string {
  if (scopesSupported.length === 0) {
    return DEFAULT_OIDC_SCOPES.join(' ');
  }
  const preferred = DEFAULT_OIDC_SCOPES.filter((s) => scopesSupported.includes(s));
  if (preferred.length > 0) {
    return preferred.join(' ');
  }
  return scopesSupported.slice(0, 3).join(' ');
}

/**
 * Computes an OAuth2Config update patch from an OIDC discovery document,
 * filling empty fields by default and reporting conflicts when populated values differ.
 */
export function computeOidcAutoFillPatch(
  doc: OidcDiscoveryDocument,
  currentOAuth2: OAuth2Config = {},
  options?: { overwriteExisting?: boolean }
): OidcAutoFillResult {
  const overwriteExisting = options?.overwriteExisting === true;
  const patch: Partial<OAuth2Config> = {};
  const appliedFields: string[] = [];
  const conflicts: OidcAutoFillConflict[] = [];

  const desiredScope = chooseDefaultOidcScope(doc.scopesSupported);
  const desiredPkce: OAuth2PkceChallengeMethod | undefined = doc.codeChallengeMethodsSupported.includes('S256')
    ? 'S256'
    : doc.codeChallengeMethodsSupported.includes('plain')
      ? 'plain'
      : undefined;

  const stringFields: Array<{
    field: 'authUrl' | 'accessTokenUrl' | 'deviceAuthUrl' | 'scope';
    label: string;
    discovered?: string;
  }> = [
    { field: 'authUrl', label: 'Auth URL', discovered: doc.authorizationEndpoint },
    { field: 'accessTokenUrl', label: 'Access Token URL', discovered: doc.tokenEndpoint },
    { field: 'deviceAuthUrl', label: 'Device Authorization URL', discovered: doc.deviceAuthorizationEndpoint },
    { field: 'scope', label: 'Scope', discovered: desiredScope },
  ];

  for (const entry of stringFields) {
    if (!entry.discovered) continue;
    const current = String(currentOAuth2[entry.field] ?? '').trim();
    if (!current) {
      patch[entry.field] = entry.discovered;
      appliedFields.push(entry.label);
    } else if (current !== entry.discovered) {
      conflicts.push({
        field: entry.field,
        label: entry.label,
        currentValue: current,
        discoveredValue: entry.discovered,
      });
      if (overwriteExisting) {
        patch[entry.field] = entry.discovered;
        appliedFields.push(entry.label);
      }
    }
  }

  if (desiredPkce) {
    if (!currentOAuth2.pkceMethod) {
      patch.pkceMethod = desiredPkce;
      appliedFields.push('Code Challenge Method');
    } else if (currentOAuth2.pkceMethod !== desiredPkce) {
      conflicts.push({
        field: 'pkceMethod',
        label: 'Code Challenge Method',
        currentValue: currentOAuth2.pkceMethod,
        discoveredValue: desiredPkce,
      });
      if (overwriteExisting) {
        patch.pkceMethod = desiredPkce;
        appliedFields.push('Code Challenge Method');
      }
    }
  }

  return {
    patch,
    appliedFields,
    conflicts,
    suggestedScopes: [...doc.scopesSupported],
  };
}
