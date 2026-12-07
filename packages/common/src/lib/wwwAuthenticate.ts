import type { AuthConfig, DigestAlgorithm, ItemAuthType } from '../types/api';
import { parseWwwAuthenticateDigest, type ParsedDigestChallenge } from './digestAuth';

export interface ParsedBearerChallenge {
  scheme: 'Bearer';
  realm?: string;
  scope?: string;
  error?: string;
  errorDescription?: string;
}

export interface ParsedBasicChallenge {
  scheme: 'Basic';
  realm?: string;
  charset?: string;
}

export type WwwAuthenticateChallenge =
  | ParsedDigestChallenge
  | ParsedBearerChallenge
  | ParsedBasicChallenge;

function parseAuthParamsSegment(segment: string): Record<string, string> {
  const params: Record<string, string> = {};
  const re = /([a-zA-Z0-9_-]+)\s*=\s*(?:"((?:\\.|[^"\\])*)"|([^,\s]+))/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(segment)) !== null) {
    const key = match[1].toLowerCase();
    const rawVal = match[2] !== undefined ? match[2].replace(/\\(.)/g, '$1') : (match[3] || '');
    params[key] = rawVal;
  }
  return params;
}

function splitSchemeSegments(headerValue: string): Array<{ scheme: string; rest: string }> {
  const schemeRe = /(?:^|,)\s*(Bearer|Basic|Digest)\b(?=\s|$|,)/gi;
  const matches: Array<{ scheme: string; start: number; afterScheme: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = schemeRe.exec(headerValue)) !== null) {
    const schemeStart = m.index + m[0].indexOf(m[1]);
    matches.push({
      scheme: m[1].toLowerCase(),
      start: schemeStart,
      afterScheme: schemeStart + m[1].length,
    });
  }

  const segments: Array<{ scheme: string; rest: string }> = [];
  for (let i = 0; i < matches.length; i += 1) {
    const cur = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].start : headerValue.length;
    const rest = headerValue.slice(cur.afterScheme, nextStart).replace(/,\s*$/, '').trim();
    segments.push({ scheme: cur.scheme, rest });
  }
  return segments;
}

/**
 * Parses `WWW-Authenticate` header challenges for `Digest`, `Bearer`, and `Basic`.
 */
export function parseWwwAuthenticateChallenges(
  headerValue: string | null | undefined
): WwwAuthenticateChallenge[] {
  const raw = String(headerValue ?? '').trim();
  if (!raw) return [];

  const challenges: WwwAuthenticateChallenge[] = [];
  const digestChallenges = parseWwwAuthenticateDigest(raw);
  challenges.push(...digestChallenges);

  for (const seg of splitSchemeSegments(raw)) {
    if (seg.scheme === 'bearer') {
      const params = parseAuthParamsSegment(seg.rest);
      challenges.push({
        scheme: 'Bearer',
        ...(params.realm !== undefined ? { realm: params.realm } : {}),
        ...(params.scope !== undefined ? { scope: params.scope } : {}),
        ...(params.error !== undefined ? { error: params.error } : {}),
        ...(params.error_description !== undefined ? { errorDescription: params.error_description } : {}),
      });
    } else if (seg.scheme === 'basic') {
      const params = parseAuthParamsSegment(seg.rest);
      challenges.push({
        scheme: 'Basic',
        ...(params.realm !== undefined ? { realm: params.realm } : {}),
        ...(params.charset !== undefined ? { charset: params.charset } : {}),
      });
    }
  }

  return challenges;
}

/**
 * Case-insensitive lookup for the `WWW-Authenticate` response header.
 */
export function findWwwAuthenticateHeader(headers: Record<string, string> | undefined | null): string | undefined {
  if (!headers || typeof headers !== 'object') return undefined;
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === 'www-authenticate' && typeof v === 'string' && v.trim()) {
      return v.trim();
    }
  }
  return undefined;
}

/**
 * Converts a parsed `WWW-Authenticate` challenge into an AirREST `AuthConfig` patch.
 */
export function buildAuthConfigFromChallenge(
  challenge: WwwAuthenticateChallenge,
  existingAuth?: AuthConfig
): Partial<AuthConfig> {
  if (challenge.scheme === 'Digest') {
    const preferredQop = challenge.qopOptions.includes('auth')
      ? 'auth'
      : challenge.qopOptions.includes('auth-int')
        ? 'auth-int'
        : existingAuth?.digest?.qop;
    return {
      type: 'digest',
      digest: {
        ...(existingAuth?.digest || {}),
        ...(challenge.realm ? { realm: challenge.realm } : {}),
        ...(challenge.nonce ? { nonce: challenge.nonce } : {}),
        ...(challenge.opaque ? { opaque: challenge.opaque } : {}),
        ...(challenge.algorithm ? { algorithm: challenge.algorithm as DigestAlgorithm } : {}),
        ...(preferredQop ? { qop: preferredQop } : {}),
      },
    };
  }
  if (challenge.scheme === 'Bearer') {
    return {
      type: 'bearer',
      bearerToken: existingAuth?.bearerToken || '',
    };
  }
  return {
    type: 'basic',
    basicUsername: existingAuth?.basicUsername || '',
    basicPassword: existingAuth?.basicPassword || '',
  };
}

function challengeMatchesAuthType(challenge: WwwAuthenticateChallenge, authType: ItemAuthType): boolean {
  if (challenge.scheme === 'Bearer') {
    return authType === 'bearer' || authType === 'oauth2' || authType === 'jwt' || authType === 'asap';
  }
  if (challenge.scheme === 'Basic') {
    return authType === 'basic';
  }
  return authType === 'digest';
}

/**
 * Returns suggested challenges to surface on HTTP 401 when effective auth is `none`
 * or does not match any of the server's advertised `WWW-Authenticate` schemes.
 */
export function select401AuthSuggestions(
  status: number | undefined,
  responseHeaders: Record<string, string> | undefined | null,
  effectiveAuthType: ItemAuthType = 'none'
): WwwAuthenticateChallenge[] {
  if (status !== 401) return [];
  const headerVal = findWwwAuthenticateHeader(responseHeaders);
  if (!headerVal) return [];
  const parsed = parseWwwAuthenticateChallenges(headerVal);
  if (parsed.length === 0) return [];

  if (effectiveAuthType !== 'none' && parsed.some((c) => challengeMatchesAuthType(c, effectiveAuthType))) {
    return [];
  }

  // Deduplicate by scheme keeping the richest challenge first (e.g. SHA-256 Digest over MD5)
  const seen = new Set<string>();
  const ordered: WwwAuthenticateChallenge[] = [];
  for (const c of parsed) {
    if (seen.has(c.scheme)) continue;
    seen.add(c.scheme);
    ordered.push(c);
  }
  return ordered;
}
