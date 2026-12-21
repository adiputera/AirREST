import type { AsapAlgorithm, AsapConfig } from '../types/api';
import { signJwtToken } from './jwtSigner';

export const ASAP_ALGORITHMS: readonly AsapAlgorithm[] = [
  'RS256',
  'RS384',
  'RS512',
  'ES256',
  'ES384',
  'ES512',
  'PS256',
  'PS384',
  'PS512',
  'EdDSA',
] as const;

const ASAP_ALG_SET = new Set<string>(ASAP_ALGORITHMS);

export interface SignedAsapOutput {
  finalHeaders: Record<string, string>;
  token: string;
  signedAuthMeta: {
    mode: 'header';
    headers: Record<string, string>;
    signedUrl: string;
  };
}

/**
 * Generates an Atlassian ASAP JWT token reusing `signJwtToken` and attaches
 * `Authorization: Bearer <token>`.
 */
export async function signAsapRequest(params: {
  url: string;
  headers: Record<string, string>;
  config?: AsapConfig;
  resolveVariable?: (input: string) => string;
  now?: Date;
  jtiOverride?: string;
}): Promise<SignedAsapOutput> {
  const resolveVar = params.resolveVariable ?? ((s: string) => s);
  const cfg = params.config || {};

  const rawAlgInput = resolveVar(String(cfg.algorithm ?? 'RS256')).trim();
  const normalizedAlgKey = rawAlgInput.toUpperCase() === 'EDDSA' ? 'EdDSA' : rawAlgInput.toUpperCase();
  if (!ASAP_ALG_SET.has(normalizedAlgKey)) {
    throw new Error(`Unsupported Atlassian ASAP signing algorithm "${rawAlgInput || cfg.algorithm}".`);
  }
  const algorithm = normalizedAlgKey as AsapAlgorithm;

  const issuer = resolveVar(String(cfg.issuer ?? '')).trim();
  const audience = resolveVar(String(cfg.audience ?? '')).trim();
  const subject = resolveVar(String(cfg.subject ?? '')).trim();
  const kid = resolveVar(String(cfg.kid ?? '')).trim();
  const privateKey = resolveVar(String(cfg.privateKey ?? ''));
  const privateKeyPassphrase = resolveVar(String(cfg.privateKeyPassphrase ?? ''));

  if (!issuer || !audience || !kid) {
    throw new Error('Atlassian ASAP requires Issuer (iss), Audience (aud), and Key ID (kid).');
  }
  if (!privateKey.trim()) {
    throw new Error(`Atlassian ASAP algorithm ${algorithm} requires a PEM private key.`);
  }

  let customClaims: Record<string, unknown> = {};
  const claimsRaw = resolveVar(String(cfg.claims ?? '')).trim();
  if (claimsRaw) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(claimsRaw);
    } catch (err) {
      throw new Error(
        `Atlassian ASAP extra claims must be valid JSON (${err instanceof Error ? err.message : 'Invalid JSON'}).`,
        { cause: err }
      );
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Atlassian ASAP extra claims must be a JSON object.');
    }
    customClaims = { ...(parsed as Record<string, unknown>) };
  }

  const payloadObj: Record<string, unknown> = {
    ...customClaims,
    iss: issuer,
    aud: audience,
    ...(subject ? { sub: subject } : {}),
  };

  const expiresInSeconds =
    typeof cfg.expiresInSeconds === 'number' && Number.isFinite(cfg.expiresInSeconds) && cfg.expiresInSeconds > 0
      ? Math.min(3600, Math.max(1, Math.trunc(cfg.expiresInSeconds)))
      : 300;

  const { token } = await signJwtToken({
    config: {
      algorithm,
      privateKey,
      ...(privateKeyPassphrase ? { privateKeyPassphrase } : {}),
      headers: JSON.stringify({ typ: 'JWT', kid }),
      payload: JSON.stringify(payloadObj),
      autoIat: true,
      autoJti: true,
      expiresInSeconds,
    },
    now: params.now,
    jtiOverride: params.jtiOverride,
  });

  const authValue = `Bearer ${token}`;
  const nextHeaders: Record<string, string> = { ...params.headers };
  for (const existingKey of Object.keys(nextHeaders)) {
    if (existingKey.toLowerCase() === 'authorization') {
      delete nextHeaders[existingKey];
    }
  }
  nextHeaders['Authorization'] = authValue;

  return {
    finalHeaders: nextHeaders,
    token,
    signedAuthMeta: {
      mode: 'header',
      headers: { Authorization: authValue },
      signedUrl: params.url,
    },
  };
}
