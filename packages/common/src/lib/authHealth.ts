import type { AuthConfig, KeyValuePair, StoredOAuth2Token } from '../types/api';
import { deriveAuthHeaderPreviews, resolveEffectiveAuthQueryParam } from './authHeaders';
import { interpolateVariables } from './fetcher';
import { parseJwt, parseJwtHeader } from './jwt';

export type AuthHealthSeverity = 'warning' | 'error' | 'info';

export interface AuthHealthIssue {
  id: string;
  severity: AuthHealthSeverity;
  category: 'missing-variable' | 'header-override' | 'query-override' | 'token-expired' | 'token-not-yet-valid';
  title: string;
  detail: string;
}

export interface DecodedJwtSummary {
  sourceLabel: string;
  alg?: string;
  typ?: string;
  kid?: string;
  iss?: string;
  sub?: string;
  aud?: string;
  iat?: number;
  nbf?: number;
  exp?: number;
  status: 'valid' | 'expired' | 'not_yet_valid' | 'no_exp';
  ttlLabel?: string;
}

export interface AuthHealthReport {
  issues: AuthHealthIssue[];
  jwtInspections: DecodedJwtSummary[];
  hasAttention: boolean;
}

const BUILTIN_DYNAMIC_VARS = new Set(['$guid', '$timestamp', '$isoTimestamp', '$randomInt']);
const JWT_SHAPE_RE = /^[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*$/;

function formatDurationCompact(totalSeconds: number): string {
  const abs = Math.max(0, Math.round(Math.abs(totalSeconds)));
  if (abs < 60) return `${abs}s`;
  const mins = Math.floor(abs / 60);
  if (mins < 60) return `${mins}m ${abs % 60}s`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `${hours}h ${mins % 60}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

function asClaimString(val: unknown): string | undefined {
  if (typeof val === 'string' && val.trim()) return val.trim();
  if (Array.isArray(val)) {
    const strs = val.filter((v): v is string => typeof v === 'string' && v.trim() !== '');
    return strs.length > 0 ? strs.join(', ') : undefined;
  }
  return undefined;
}

function asEpochSeconds(val: unknown): number | undefined {
  return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}

/**
 * Decodes a JWT string (unverified) into a compact inspection summary with expiry status.
 */
export function inspectJwtToken(
  token: string | undefined | null,
  sourceLabel: string,
  nowMs: number = Date.now()
): DecodedJwtSummary | null {
  const trimmed = String(token ?? '').trim();
  if (!trimmed || trimmed.includes('{{') || !JWT_SHAPE_RE.test(trimmed)) {
    return null;
  }
  const payload = parseJwt(trimmed);
  if (!payload) return null;
  const header = parseJwtHeader(trimmed);

  const nowSec = Math.floor(nowMs / 1000);
  const exp = asEpochSeconds(payload.exp);
  const nbf = asEpochSeconds(payload.nbf);
  const iat = asEpochSeconds(payload.iat);

  let status: DecodedJwtSummary['status'] = 'no_exp';
  let ttlLabel: string | undefined;

  if (nbf !== undefined && nowSec < nbf) {
    status = 'not_yet_valid';
    ttlLabel = `active in ${formatDurationCompact(nbf - nowSec)}`;
  } else if (exp !== undefined) {
    const diff = exp - nowSec;
    if (diff <= 0) {
      status = 'expired';
      ttlLabel = `expired ${formatDurationCompact(-diff)} ago`;
    } else {
      status = 'valid';
      ttlLabel = `expires in ${formatDurationCompact(diff)}`;
    }
  }

  return {
    sourceLabel,
    alg: typeof header?.alg === 'string' ? header.alg : undefined,
    typ: typeof header?.typ === 'string' ? header.typ : undefined,
    kid: typeof header?.kid === 'string' ? header.kid : undefined,
    iss: asClaimString(payload.iss),
    sub: asClaimString(payload.sub),
    aud: asClaimString(payload.aud),
    iat,
    nbf,
    exp,
    status,
    ttlLabel,
  };
}

function extractPlaceholdersFromString(input: unknown, out: Set<string>): void {
  if (typeof input !== 'string' || !input) return;
  const re = /\{\{([^{}]+)\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(input)) !== null) {
    const name = match[1].trim();
    if (!name || BUILTIN_DYNAMIC_VARS.has(name)) continue;
    out.add(name);
  }
}

function collectRelevantStrings(auth: AuthConfig | undefined | null): string[] {
  if (!auth || auth.type === 'none' || auth.type === 'inherit') return [];
  switch (auth.type) {
    case 'bearer':
      return [auth.bearerToken || ''];
    case 'basic':
      return [auth.basicUsername || '', auth.basicPassword || ''];
    case 'apikey':
      return [auth.apiKeyKey || '', auth.apiKeyValue || ''];
    case 'oauth2':
      return [
        auth.oauth2?.authUrl || '',
        auth.oauth2?.accessTokenUrl || '',
        auth.oauth2?.deviceAuthUrl || '',
        auth.oauth2?.clientId || '',
        auth.oauth2?.clientSecret || '',
        auth.oauth2?.scope || '',
        auth.oauth2?.username || '',
        auth.oauth2?.password || '',
        auth.oauth2?.refreshToken || '',
        auth.oauth2?.jwtAssertion || '',
        auth.oauth2?.jwtAssertionSecret || '',
        auth.oauth2?.jwtAssertionPrivateKey || '',
        auth.oauth2?.jwtAssertionPrivateKeyPassphrase || '',
        auth.oauth2?.jwtAssertionPayload || '',
        auth.oauth2?.jwtAssertionHeaders || '',
      ];
    case 'oauth1':
      return [
        auth.oauth1?.consumerKey || '',
        auth.oauth1?.consumerSecret || '',
        auth.oauth1?.token || '',
        auth.oauth1?.tokenSecret || '',
        auth.oauth1?.privateKey || '',
        auth.oauth1?.realm || '',
      ];
    case 'awsv4':
      return [
        auth.awsv4?.accessKey || '',
        auth.awsv4?.secretKey || '',
        auth.awsv4?.sessionToken || '',
        auth.awsv4?.region || '',
        auth.awsv4?.service || '',
      ];
    case 'jwt':
      return [
        auth.jwt?.secret || '',
        auth.jwt?.privateKey || '',
        auth.jwt?.privateKeyPassphrase || '',
        auth.jwt?.payload || '',
        auth.jwt?.headers || '',
      ];
    case 'digest':
      return [auth.digest?.username || '', auth.digest?.password || '', auth.digest?.realm || ''];
    case 'hawk':
      return [auth.hawk?.authId || '', auth.hawk?.authKey || '', auth.hawk?.user || ''];
    case 'edgegrid':
      return [
        auth.edgegrid?.accessToken || '',
        auth.edgegrid?.clientToken || '',
        auth.edgegrid?.clientSecret || '',
      ];
    case 'asap':
      return [
        auth.asap?.issuer || '',
        auth.asap?.audience || '',
        auth.asap?.kid || '',
        auth.asap?.subject || '',
        auth.asap?.privateKey || '',
        auth.asap?.privateKeyPassphrase || '',
        auth.asap?.claims || '',
      ];
    case 'ntlm':
      return [
        auth.ntlm?.username || '',
        auth.ntlm?.password || '',
        auth.ntlm?.domain || '',
      ];
    default:
      return [];
  }
}

/**
 * Collects undefined or empty `{{variable}}` names referenced by an AuthConfig.
 */
export function findMissingAuthVariables(
  auth: AuthConfig | undefined | null,
  effectiveVariables: Record<string, string> = {}
): string[] {
  const refs = new Set<string>();
  for (const str of collectRelevantStrings(auth)) {
    extractPlaceholdersFromString(str, refs);
  }
  const missing: string[] = [];
  for (const name of refs) {
    const hasProp = Object.prototype.hasOwnProperty.call(effectiveVariables, name);
    const val = hasProp ? effectiveVariables[name] : undefined;
    if (!hasProp || val === undefined || val === '') {
      missing.push(name);
    }
  }
  return missing;
}

/**
 * Evaluates pre-flight auth health (missing variables, header/query collisions, and JWT payload expiry).
 */
export function evaluateAuthHealth(input: {
  effectiveAuth?: AuthConfig | null;
  effectiveVariables?: Record<string, string>;
  requestHeaders?: readonly KeyValuePair[];
  requestParams?: readonly KeyValuePair[];
  oauth2Tokens?: Record<string, StoredOAuth2Token>;
  nowMs?: number;
}): AuthHealthReport {
  const effectiveAuth = input.effectiveAuth;
  const effectiveVariables = input.effectiveVariables || {};
  const oauth2Tokens = input.oauth2Tokens || {};
  const nowMs = input.nowMs ?? Date.now();
  const resolveVar = (s: string) => interpolateVariables(s, effectiveVariables);

  const issues: AuthHealthIssue[] = [];
  const jwtInspections: DecodedJwtSummary[] = [];

  // 1. Missing {{variable}} references in active auth
  const missingVars = findMissingAuthVariables(effectiveAuth, effectiveVariables);
  if (missingVars.length > 0) {
    issues.push({
      id: 'missing-auth-vars',
      severity: 'warning',
      category: 'missing-variable',
      title: `Unresolved auth variable${missingVars.length > 1 ? 's' : ''}`,
      detail: `${missingVars.map((v) => `{{${v}}}`).join(', ')} ${missingVars.length > 1 ? 'are' : 'is'} missing or empty in the active scope.`,
    });
  }

  // 2. Manual header & query override collisions
  const authPreviews = deriveAuthHeaderPreviews(effectiveAuth, resolveVar, oauth2Tokens);
  const authHeaderMap = new Map(authPreviews.map((p) => [p.normalizedKey, p.displayKey]));

  for (const h of input.requestHeaders || []) {
    if (!h || h.enabled === false) continue;
    const resolvedKey = resolveVar(String(h.key ?? '').trim()).trim();
    if (!resolvedKey) continue;
    const norm = resolvedKey.toLowerCase();
    const authDisplayKey = authHeaderMap.get(norm);
    if (authDisplayKey && !(effectiveAuth?.type === 'awsv4' && norm === 'x-amz-content-sha256')) {
      issues.push({
        id: `header-override:${norm}`,
        severity: 'warning',
        category: 'header-override',
        title: `Manual "${resolvedKey}" header overrides Auth`,
        detail: `Enabled header "${resolvedKey}" takes precedence over the derived ${authDisplayKey} auth header.`,
      });
    }

    // Also inspect manual Authorization: Bearer <jwt>
    if (norm === 'authorization') {
      const resolvedVal = resolveVar(String(h.value ?? '')).trim();
      const bearerMatch = /^Bearer\s+(.+)$/i.exec(resolvedVal);
      if (bearerMatch) {
        const inspected = inspectJwtToken(bearerMatch[1], 'Manual Authorization header', nowMs);
        if (inspected) jwtInspections.push(inspected);
      }
    }
  }

  const authQuery = resolveEffectiveAuthQueryParam(effectiveAuth, resolveVar, oauth2Tokens);
  if (authQuery) {
    for (const p of input.requestParams || []) {
      if (!p || p.enabled === false) continue;
      const resolvedKey = resolveVar(String(p.key ?? '').trim()).trim();
      if (resolvedKey && resolvedKey === authQuery.key) {
        issues.push({
          id: `query-override:${resolvedKey}`,
          severity: 'warning',
          category: 'query-override',
          title: `Manual "${resolvedKey}" query param collides with Auth`,
          detail: `Enabled query parameter "${resolvedKey}" conflicts with the ${effectiveAuth?.type} auth query parameter.`,
        });
      }
    }
  }

  // 3. JWT inspection for Bearer / OAuth2 active tokens
  if (effectiveAuth?.type === 'bearer' && effectiveAuth.bearerToken) {
    const resolvedToken = resolveVar(effectiveAuth.bearerToken);
    const inspected = inspectJwtToken(resolvedToken, 'Bearer Token', nowMs);
    if (inspected) jwtInspections.push(inspected);
  } else if (effectiveAuth?.type === 'oauth2' && effectiveAuth.oauth2?.selectedTokenId) {
    const tok = oauth2Tokens[effectiveAuth.oauth2.selectedTokenId];
    if (tok) {
      const useId = effectiveAuth.oauth2.tokenSource === 'id_token';
      const rawToken = useId ? tok.idToken : tok.accessToken;
      const inspected = inspectJwtToken(
        rawToken,
        useId ? 'OAuth 2.0 ID Token' : 'OAuth 2.0 Access Token',
        nowMs
      );
      if (inspected) {
        jwtInspections.push(inspected);
      } else if (tok.expiresAt && tok.expiresAt <= nowMs) {
        issues.push({
          id: 'oauth2-token-expired',
          severity: effectiveAuth.oauth2.autoRefresh !== false && tok.refreshToken ? 'info' : 'error',
          category: 'token-expired',
          title: 'Selected OAuth 2.0 token is expired',
          detail:
            effectiveAuth.oauth2.autoRefresh !== false && tok.refreshToken
              ? 'Token will attempt auto-refresh before sending.'
              : 'Obtain a new token before sending.',
        });
      }
    }
  }

  for (const jwt of jwtInspections) {
    if (jwt.status === 'expired') {
      issues.push({
        id: `jwt-expired:${jwt.sourceLabel}`,
        severity: 'error',
        category: 'token-expired',
        title: `${jwt.sourceLabel} is expired`,
        detail: `${jwt.ttlLabel || 'Token exp claim is in the past'}.`,
      });
    } else if (jwt.status === 'not_yet_valid') {
      issues.push({
        id: `jwt-nbf:${jwt.sourceLabel}`,
        severity: 'warning',
        category: 'token-not-yet-valid',
        title: `${jwt.sourceLabel} is not yet valid (nbf)`,
        detail: `${jwt.ttlLabel || 'Token nbf claim is in the future'}.`,
      });
    }
  }

  const hasAttention = issues.some((i) => i.severity === 'error' || i.severity === 'warning');
  return { issues, jwtInspections, hasAttention };
}
