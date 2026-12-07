import type { AuthConfig } from '../types/api';

export const REDACTED_PLACEHOLDER = '<REDACTED>';

export interface SecretLeakFinding {
  field: string;
  reason: string;
}

const SENSITIVE_HEADER_NAMES = new Set([
  'authorization',
  'proxy-authorization',
  'x-api-key',
  'x-auth-token',
  'x-access-token',
  'cookie',
  'set-cookie',
]);

const SENSITIVE_ENV_KEY_RE =
  /(?:token|secret|password|passwd|pwd|api[-_]?key|private[-_]?key|client[-_]?secret|access[-_]?key|auth[-_]?key|credential)/i;

const LITERAL_SECRET_PATTERNS: ReadonlyArray<{ re: RegExp; label: string }> = [
  { re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}\b/, label: 'JWT token' },
  { re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/, label: 'AWS Access Key ID' },
  { re: /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/, label: 'PEM private key' },
  { re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/, label: 'GitHub token' },
  { re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/, label: 'GitHub fine-grained token' },
  { re: /\b(?:sk|rk)_(?:live|test)_[0-9a-zA-Z]{16,}\b/, label: 'API secret key' },
  { re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/, label: 'Slack token' },
  { re: /\bAIza[0-9A-Za-z_-]{35}\b/, label: 'Google API key' },
];

/**
 * Returns true when the value is strictly a `{{variable}}` template placeholder.
 */
export function isPureTemplateVariable(value: string | undefined | null): boolean {
  const trimmed = String(value ?? '').trim();
  return /^\{\{[^{}]+\}\}$/.test(trimmed);
}

function hasOnlyTemplateVariables(value: string): boolean {
  const stripped = value.replace(/\{\{[^{}]+\}\}/g, '').trim();
  return stripped === '' || /^(?:Bearer|Basic|Token|Digest)\s*$/i.test(stripped);
}

/**
 * Detects whether a raw text value contains hardcoded secret literals (not wrapped in `{{variable}}`).
 */
export function detectInlineSecretPatterns(value: string | undefined | null): string | null {
  const raw = String(value ?? '').trim();
  if (!raw || hasOnlyTemplateVariables(raw)) return null;
  const withoutTemplates = raw.replace(/\{\{[^{}]+\}\}/g, '');
  for (const pattern of LITERAL_SECRET_PATTERNS) {
    if (pattern.re.test(withoutTemplates)) {
      return pattern.label;
    }
  }
  return null;
}

/**
 * Checks whether an environment/collection variable key name indicates a secret.
 */
export function isSensitiveVariableKey(key: string | undefined | null): boolean {
  return SENSITIVE_ENV_KEY_RE.test(String(key ?? '').trim());
}

/**
 * Scans an AuthConfig for hardcoded credential literals (values not using `{{variable}}`).
 */
export function scanAuthForSecretLeaks(auth: AuthConfig | undefined | null): SecretLeakFinding[] {
  if (!auth || auth.type === 'none' || auth.type === 'inherit') return [];
  const findings: SecretLeakFinding[] = [];

  const checkField = (fieldLabel: string, value: string | undefined) => {
    const trimmed = String(value ?? '').trim();
    if (!trimmed || hasOnlyTemplateVariables(trimmed)) return;
    const patternHit = detectInlineSecretPatterns(trimmed);
    findings.push({
      field: fieldLabel,
      reason: patternHit
        ? `Contains a hardcoded ${patternHit}. Consider using a {{variable}} placeholder.`
        : `Contains a hardcoded literal secret in ${fieldLabel}. Consider using a {{variable}} placeholder.`,
    });
  };

  switch (auth.type) {
    case 'bearer':
      checkField('Bearer Token', auth.bearerToken);
      break;
    case 'basic':
      checkField('Basic Password', auth.basicPassword);
      break;
    case 'apikey':
      checkField('API Key Value', auth.apiKeyValue);
      break;
    case 'oauth2':
      checkField('Client Secret', auth.oauth2?.clientSecret);
      checkField('Password', auth.oauth2?.password);
      checkField('Refresh Token', auth.oauth2?.refreshToken);
      checkField('JWT Assertion', auth.oauth2?.jwtAssertion);
      checkField('Assertion Signing Secret', auth.oauth2?.jwtAssertionSecret);
      checkField('Assertion Private Key', auth.oauth2?.jwtAssertionPrivateKey);
      checkField('Assertion Passphrase', auth.oauth2?.jwtAssertionPrivateKeyPassphrase);
      break;
    case 'oauth1':
      checkField('Consumer Secret', auth.oauth1?.consumerSecret);
      checkField('Token Secret', auth.oauth1?.tokenSecret);
      checkField('Private Key', auth.oauth1?.privateKey);
      break;
    case 'awsv4':
      checkField('AWS Access Key', auth.awsv4?.accessKey);
      checkField('AWS Secret Key', auth.awsv4?.secretKey);
      checkField('AWS Session Token', auth.awsv4?.sessionToken);
      break;
    case 'jwt':
      checkField('JWT Secret', auth.jwt?.secret);
      checkField('JWT Private Key', auth.jwt?.privateKey);
      checkField('Key Passphrase', auth.jwt?.privateKeyPassphrase);
      break;
    case 'digest':
      checkField('Digest Password', auth.digest?.password);
      break;
    case 'hawk':
      checkField('Hawk Key', auth.hawk?.authKey);
      break;
    case 'edgegrid':
      checkField('EdgeGrid Client Secret', auth.edgegrid?.clientSecret);
      checkField('EdgeGrid Access Token', auth.edgegrid?.accessToken);
      break;
    case 'asap':
      checkField('ASAP Private Key', auth.asap?.privateKey);
      checkField('Key Passphrase', auth.asap?.privateKeyPassphrase);
      break;
    case 'ntlm':
      checkField('NTLM Password', auth.ntlm?.password);
      break;
  }

  return findings;
}

/**
 * Scans a manual header or query row for hardcoded secret literals.
 */
export function scanKeyValueForSecretLeak(
  key: string | undefined | null,
  value: string | undefined | null
): string | null {
  const valStr = String(value ?? '').trim();
  if (!valStr || hasOnlyTemplateVariables(valStr)) return null;

  const patternHit = detectInlineSecretPatterns(valStr);
  if (patternHit) {
    return `Hardcoded ${patternHit} detected — consider moving to an Environment {{variable}}.`;
  }

  const normKey = String(key ?? '').trim().toLowerCase();
  if (SENSITIVE_HEADER_NAMES.has(normKey) || isSensitiveVariableKey(normKey)) {
    return `Hardcoded credential in "${String(key ?? '').trim()}" — consider using a {{variable}}.`;
  }
  return null;
}

/**
 * Redacts a literal value to `<REDACTED>` while preserving `{{variable}}` templates.
 */
export function redactLiteralSecret(value: string | undefined): string | undefined {
  if (value === undefined || value === '') return value;
  if (hasOnlyTemplateVariables(value)) return value;
  return REDACTED_PLACEHOLDER;
}

/**
 * Returns a copy of `AuthConfig` with literal secret fields replaced by `<REDACTED>`,
 * preserving non-secret configuration and `{{variable}}` templates.
 */
export function redactAuthConfig(auth: AuthConfig | undefined): AuthConfig | undefined {
  if (!auth) return auth;
  switch (auth.type) {
    case 'bearer':
      return { ...auth, bearerToken: redactLiteralSecret(auth.bearerToken) };
    case 'basic':
      return { ...auth, basicPassword: redactLiteralSecret(auth.basicPassword) };
    case 'apikey':
      return { ...auth, apiKeyValue: redactLiteralSecret(auth.apiKeyValue) };
    case 'oauth2':
      return auth.oauth2
        ? {
            ...auth,
            oauth2: {
              ...auth.oauth2,
              clientSecret: redactLiteralSecret(auth.oauth2.clientSecret),
              password: redactLiteralSecret(auth.oauth2.password),
              refreshToken: redactLiteralSecret(auth.oauth2.refreshToken),
              codeVerifier: redactLiteralSecret(auth.oauth2.codeVerifier),
              jwtAssertion: redactLiteralSecret(auth.oauth2.jwtAssertion),
              jwtAssertionSecret: redactLiteralSecret(auth.oauth2.jwtAssertionSecret),
              jwtAssertionPrivateKey: redactLiteralSecret(auth.oauth2.jwtAssertionPrivateKey),
              jwtAssertionPrivateKeyPassphrase: redactLiteralSecret(auth.oauth2.jwtAssertionPrivateKeyPassphrase),
            },
          }
        : auth;
    case 'oauth1':
      return auth.oauth1
        ? {
            ...auth,
            oauth1: {
              ...auth.oauth1,
              consumerSecret: redactLiteralSecret(auth.oauth1.consumerSecret),
              tokenSecret: redactLiteralSecret(auth.oauth1.tokenSecret),
              privateKey: redactLiteralSecret(auth.oauth1.privateKey),
            },
          }
        : auth;
    case 'awsv4':
      return auth.awsv4
        ? {
            ...auth,
            awsv4: {
              ...auth.awsv4,
              accessKey: redactLiteralSecret(auth.awsv4.accessKey),
              secretKey: redactLiteralSecret(auth.awsv4.secretKey),
              sessionToken: redactLiteralSecret(auth.awsv4.sessionToken),
            },
          }
        : auth;
    case 'jwt':
      return auth.jwt
        ? {
            ...auth,
            jwt: {
              ...auth.jwt,
              secret: redactLiteralSecret(auth.jwt.secret),
              privateKey: redactLiteralSecret(auth.jwt.privateKey),
              privateKeyPassphrase: redactLiteralSecret(auth.jwt.privateKeyPassphrase),
            },
          }
        : auth;
    case 'digest':
      return auth.digest
        ? { ...auth, digest: { ...auth.digest, password: redactLiteralSecret(auth.digest.password) } }
        : auth;
    case 'hawk':
      return auth.hawk
        ? { ...auth, hawk: { ...auth.hawk, authKey: redactLiteralSecret(auth.hawk.authKey) } }
        : auth;
    case 'edgegrid':
      return auth.edgegrid
        ? {
            ...auth,
            edgegrid: {
              ...auth.edgegrid,
              accessToken: redactLiteralSecret(auth.edgegrid.accessToken),
              clientSecret: redactLiteralSecret(auth.edgegrid.clientSecret),
            },
          }
        : auth;
    case 'asap':
      return auth.asap
        ? {
            ...auth,
            asap: {
              ...auth.asap,
              privateKey: redactLiteralSecret(auth.asap.privateKey),
              privateKeyPassphrase: redactLiteralSecret(auth.asap.privateKeyPassphrase),
            },
          }
        : auth;
    case 'ntlm':
      return auth.ntlm
        ? { ...auth, ntlm: { ...auth.ntlm, password: redactLiteralSecret(auth.ntlm.password) } }
        : auth;
    default:
      return auth;
  }
}

/**
 * Redacts a header value if its name is security-sensitive or its value contains an inline secret pattern,
 * preserving uninterpolated `{{variable}}` templates.
 */
export function redactHeaderValue(
  key: string,
  value: string,
  extraSensitiveHeaders: readonly string[] = []
): string {
  const norm = String(key ?? '').trim().toLowerCase();
  if (!value || hasOnlyTemplateVariables(value)) return value;
  const extraSet = new Set(extraSensitiveHeaders.map((h) => h.trim().toLowerCase()).filter(Boolean));
  if (SENSITIVE_HEADER_NAMES.has(norm) || extraSet.has(norm)) {
    const schemeMatch = /^(Bearer|Basic|Digest|Hawk|OAuth|AWS4-HMAC-SHA256|EG1-HMAC-SHA256)\s+/i.exec(value);
    if (schemeMatch) {
      return `${schemeMatch[1]} ${REDACTED_PLACEHOLDER}`;
    }
    return REDACTED_PLACEHOLDER;
  }
  if (detectInlineSecretPatterns(value)) {
    return REDACTED_PLACEHOLDER;
  }
  return value;
}

const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'access_token',
  'accesstoken',
  'refresh_token',
  'refreshtoken',
  'id_token',
  'idtoken',
  'api_key',
  'apikey',
  'x-api-key',
  'key',
  'secret',
  'client_secret',
  'clientsecret',
  'password',
  'passwd',
  'pwd',
  'pass',
  'code',
  'oauth_code',
  'auth_code',
  'access_code',
  'cookie',
  'auth',
  'authorization',
  'sig',
  'signature',
  'session',
  'session_id',
  'sessionid',
  'jwt',
  'bearer',
]);

function isSensitiveParamKey(normalizedKey: string, extraSet?: Set<string>): boolean {
  if (SENSITIVE_QUERY_KEYS.has(normalizedKey) || extraSet?.has(normalizedKey)) return true;
  return (
    /(?:^|[_-])(token|secret|password|passwd|pwd|cookie|oauth[_-]?code|auth[_-]?code|access[_-]?code|api[_-]?key|auth|signature|sig|session|jwt|bearer|credential|private[_-]?key)(?:$|[_-])/i.test(
      normalizedKey
    ) || /[_-]pass$/i.test(normalizedKey)
  );
}

function redactQueryStringParamsWithPlaceholder(
  queryPartRaw: string,
  placeholder: string,
  extraSet?: Set<string>
): string {
  if (!queryPartRaw) return queryPartRaw;
  return queryPartRaw
    .split('&')
    .map((pair) => {
      const eqIdx = pair.indexOf('=');
      if (eqIdx < 0) return pair;
      const rawKey = pair.slice(0, eqIdx);
      const rawVal = pair.slice(eqIdx + 1);
      let decodedKey = rawKey;
      try {
        decodedKey = decodeURIComponent(rawKey);
      } catch {
        // keep rawKey
      }
      const normalizedKey = decodedKey.trim().toLowerCase();
      if (/^(?:\{\{[^}]+\}\}|%7B%7B[^%]+%7D%7D)$/i.test(rawVal.trim())) {
        return pair;
      }
      if (isSensitiveParamKey(normalizedKey, extraSet)) {
        return `${rawKey}=${placeholder}`;
      }
      return pair;
    })
    .join('&');
}

function sanitizeUrlSecretsInternal(
  rawUrl: string,
  placeholder: string,
  extraSensitiveQueryKeys: readonly string[] = []
): string {
  if (!rawUrl || typeof rawUrl !== 'string') return rawUrl;
  const trimmed = rawUrl.trim();
  const extraSet =
    extraSensitiveQueryKeys.length > 0
      ? new Set(extraSensitiveQueryKeys.map((k) => k.trim().toLowerCase()).filter(Boolean))
      : undefined;

  const hashIdx = trimmed.indexOf('#');
  const hashRaw = hashIdx >= 0 ? trimmed.slice(hashIdx) : '';
  const withoutHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;

  const qIdx = withoutHash.indexOf('?');
  const basePartRaw = qIdx >= 0 ? withoutHash.slice(0, qIdx) : withoutHash;
  const queryPartRaw = qIdx >= 0 ? withoutHash.slice(qIdx + 1) : '';

  const basePart = basePartRaw.replace(
    /^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)([^/?#]+)(?=[/?#]|$)/,
    (_full, scheme: string, authority: string) => {
      const atIdx = authority.lastIndexOf('@');
      if (atIdx < 0) return `${scheme}${authority}`;
      return `${scheme}${placeholder}@${authority.slice(atIdx + 1)}`;
    }
  );

  let sanitizedHash = hashRaw;
  if (hashRaw.length > 1 && hashRaw.includes('=')) {
    const hashBody = hashRaw.slice(1);
    const hashQIdx = hashBody.indexOf('?');
    if (hashQIdx >= 0) {
      sanitizedHash = `#${hashBody.slice(0, hashQIdx + 1)}${redactQueryStringParamsWithPlaceholder(hashBody.slice(hashQIdx + 1), placeholder, extraSet)}`;
    } else {
      sanitizedHash = `#${redactQueryStringParamsWithPlaceholder(hashBody, placeholder, extraSet)}`;
    }
  }

  if (!queryPartRaw) {
    return basePart + sanitizedHash;
  }

  return `${basePart}?${redactQueryStringParamsWithPlaceholder(queryPartRaw, placeholder, extraSet)}${sanitizedHash}`;
}

/**
 * Redacts embedded authority credentials (`user:pass@host`) and sensitive query/fragment parameter values
 * using `[REDACTED]` while keeping non-sensitive params and `{{template}}` placeholders intact.
 */
export function sanitizeUrlSecrets(rawUrl: string): string {
  return sanitizeUrlSecretsInternal(rawUrl, '[REDACTED]');
}

/**
 * Redacts embedded credentials (`user:pass@`) and sensitive query params using `<REDACTED>`,
 * preserving `{{variable}}` templates.
 */
export function redactExportUrlSecrets(rawUrl: string, extraSensitiveQueryKeys: readonly string[] = []): string {
  return sanitizeUrlSecretsInternal(rawUrl, REDACTED_PLACEHOLDER, extraSensitiveQueryKeys);
}
