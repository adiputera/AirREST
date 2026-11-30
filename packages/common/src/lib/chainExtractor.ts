import type {
  ChainedExtractedOutputTrace,
  ChainedRunReport,
  ChainVariableExtractor,
} from '../types/api';
import { redactInlineSecrets, sanitizeUrlSecrets } from './reportShare';

export const REDACTED_SECRET_LABEL = '[REDACTED]';
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_REGEX_PATTERN_LENGTH = 512;
const MAX_REGEX_INPUT_LENGTH = 256 * 1024; // 256 KiB bound against pathological regex scans

const SENSITIVE_KEY_PATTERN =
  /(?:^|[_.\-\s])(token|access[_-]?token|refresh[_-]?token|id[_-]?token|jwt|secret|client[_-]?secret|password|passwd|pwd|passphrase|auth|authorization|bearer|api[_-]?key|apikey|cookie|set[_-]?cookie|session|session[_-]?id|credential|private[_-]?key|signature|x[_-]?api[_-]?key)(?:$|[_.\-\s])/i;

export function isForbiddenVariableName(key: string): boolean {
  const trimmed = String(key ?? '').trim();
  return !trimmed || FORBIDDEN_KEYS.has(trimmed);
}

export function isSensitiveVariableName(key: string): boolean {
  const trimmed = String(key ?? '').trim();
  if (!trimmed) return false;
  if (SENSITIVE_KEY_PATTERN.test(trimmed)) return true;
  return /(token|secret|password|passwd|authorization|apikey|api_key|privatekey|private_key|cookie|credential)/i.test(
    trimmed
  );
}

export function maskSecretValue(value: string, strict = true): string {
  if (strict) return REDACTED_SECRET_LABEL;
  if (!value) return '••••';
  return '••••••••';
}

type PathToken = { kind: 'prop'; key: string } | { kind: 'index'; index: number };

function parseJsonPathExpression(expression: string): { ok: true; tokens: PathToken[] } | { ok: false; error: string } {
  let raw = String(expression ?? '').trim();
  if (!raw) {
    return { ok: false, error: 'JSON path expression is empty.' };
  }

  if (raw === '$') {
    return { ok: true, tokens: [] };
  }
  if (raw.startsWith('$.')) {
    raw = raw.slice(2);
  } else if (raw.startsWith('$[')) {
    raw = raw.slice(1);
  } else if (raw.startsWith('$')) {
    return { ok: false, error: `Invalid JSON path "${expression}". Use "$.field" or "$[0]".` };
  }

  const tokens: PathToken[] = [];
  let i = 0;
  const len = raw.length;

  while (i < len) {
    const ch = raw[i];
    if (ch === '.') {
      i += 1;
      if (i >= len || raw[i] === '.') {
        return { ok: false, error: `Unexpected "." in JSON path "${expression}".` };
      }
      continue;
    }

    if (ch === '[') {
      i += 1;
      while (i < len && /\s/.test(raw[i])) i += 1;
      if (i >= len) {
        return { ok: false, error: `Unclosed "[" in JSON path "${expression}".` };
      }
      const quote = raw[i];
      if (quote === '"' || quote === "'") {
        i += 1;
        let key = '';
        let closed = false;
        while (i < len) {
          const c = raw[i];
          if (c === '\\' && i + 1 < len) {
            key += raw[i + 1];
            i += 2;
            continue;
          }
          if (c === quote) {
            closed = true;
            i += 1;
            break;
          }
          key += c;
          i += 1;
        }
        if (!closed) {
          return { ok: false, error: `Unclosed string key in JSON path "${expression}".` };
        }
        while (i < len && /\s/.test(raw[i])) i += 1;
        if (i >= len || raw[i] !== ']') {
          return { ok: false, error: `Expected "]" in JSON path "${expression}".` };
        }
        i += 1;
        if (FORBIDDEN_KEYS.has(key)) {
          return { ok: false, error: `Disallowed property "${key}" in JSON path.` };
        }
        tokens.push({ kind: 'prop', key });
        continue;
      }

      const closeIdx = raw.indexOf(']', i);
      if (closeIdx < 0) {
        return { ok: false, error: `Unclosed "[" in JSON path "${expression}".` };
      }
      const inner = raw.slice(i, closeIdx).trim();
      if (!/^\d+$/.test(inner)) {
        return { ok: false, error: `Invalid array index "[${inner}]" in JSON path "${expression}".` };
      }
      tokens.push({ kind: 'index', index: Number.parseInt(inner, 10) });
      i = closeIdx + 1;
      continue;
    }

    const start = i;
    while (i < len && raw[i] !== '.' && raw[i] !== '[') {
      i += 1;
    }
    const key = raw.slice(start, i).trim();
    if (!key) {
      return { ok: false, error: `Empty segment in JSON path "${expression}".` };
    }
    if (FORBIDDEN_KEYS.has(key)) {
      return { ok: false, error: `Disallowed property "${key}" in JSON path.` };
    }
    tokens.push({ kind: 'prop', key });
  }

  return { ok: true, tokens };
}

export function evaluateJsonPath(
  data: unknown,
  expression: string
): { found: boolean; value?: unknown; error?: string } {
  const parsed = parseJsonPathExpression(expression);
  if (!parsed.ok) {
    return { found: false, error: parsed.error };
  }

  let cursor: unknown = data;
  for (const token of parsed.tokens) {
    if (cursor === null || cursor === undefined) {
      return { found: false, error: `Path "${expression}" resolved through null/undefined.` };
    }
    if (token.kind === 'index') {
      if (!Array.isArray(cursor)) {
        return { found: false, error: `Path "${expression}" expected an array at [${token.index}].` };
      }
      if (token.index < 0 || token.index >= cursor.length) {
        return { found: false, error: `Array index [${token.index}] out of bounds in "${expression}".` };
      }
      cursor = cursor[token.index];
    } else {
      if (typeof cursor !== 'object' || Array.isArray(cursor)) {
        return { found: false, error: `Path "${expression}" expected an object for ".${token.key}".` };
      }
      const record = cursor as Record<string, unknown>;
      if (!Object.prototype.hasOwnProperty.call(record, token.key)) {
        return { found: false, error: `Property "${token.key}" not found in "${expression}".` };
      }
      cursor = record[token.key];
    }
  }

  if (cursor === undefined) {
    return { found: false, error: `Path "${expression}" resolved to undefined.` };
  }
  return { found: true, value: cursor };
}

function stringifyExtractedValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value === null) return 'null';
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export interface RunChainExtractorsResult {
  extractedVars: Record<string, string>;
  secretKeys: Set<string>;
  rawSecrets: Record<string, string>;
  envCommitKeys: Set<string>;
  traces: ChainedExtractedOutputTrace[];
  missingRequiredErrors: string[];
}

export function runChainExtractors(
  extractors: ChainVariableExtractor[] | undefined,
  response: { status: number; headers: Record<string, string>; data: string }
): RunChainExtractorsResult {
  const extractedVars: Record<string, string> = {};
  const secretKeys = new Set<string>();
  const rawSecrets: Record<string, string> = {};
  const envCommitKeys = new Set<string>();
  const traces: ChainedExtractedOutputTrace[] = [];
  const missingRequiredErrors: string[] = [];

  const active = (extractors || []).filter((e) => e && e.enabled);
  if (active.length === 0) {
    return { extractedVars, secretKeys, rawSecrets, envCommitKeys, traces, missingRequiredErrors };
  }

  let parsedJsonCache: { parsed: boolean; ok: boolean; data?: unknown; error?: string } = {
    parsed: false,
    ok: false,
  };

  const getParsedJson = () => {
    if (!parsedJsonCache.parsed) {
      try {
        const data = JSON.parse(response.data || '');
        parsedJsonCache = { parsed: true, ok: true, data };
      } catch (err) {
        parsedJsonCache = {
          parsed: true,
          ok: false,
          error: err instanceof Error ? `Invalid JSON response: ${err.message}` : 'Response body is not valid JSON.',
        };
      }
    }
    return parsedJsonCache;
  };

  const normalizedHeaders = new Map<string, string>();
  for (const [k, v] of Object.entries(response.headers || {})) {
    normalizedHeaders.set(k.toLowerCase(), v);
  }

  for (const ext of active) {
    const targetVar = String(ext.targetVar || '').trim();
    const isSecret = Boolean(ext.isSecret || isSensitiveVariableName(targetVar));

    if (isForbiddenVariableName(targetVar)) {
      const errMsg = `Invalid target variable name "${ext.targetVar || ''}".`;
      traces.push({
        key: targetVar || '(unnamed)',
        value: '',
        isSecret,
        source: 'extractor',
        extractorId: ext.id,
        extractorSource: ext.source,
        expression: ext.expression,
        matched: false,
        required: ext.required,
        error: errMsg,
      });
      if (ext.required) missingRequiredErrors.push(errMsg);
      continue;
    }

    let matched = false;
    let rawValue = '';
    let error: string | undefined;

    if (ext.source === 'status') {
      matched = true;
      rawValue = String(response.status);
    } else if (ext.source === 'header') {
      const headerName = String(ext.expression || '').trim().toLowerCase();
      if (!headerName) {
        error = 'Header name expression is empty.';
      } else if (normalizedHeaders.has(headerName)) {
        matched = true;
        rawValue = normalizedHeaders.get(headerName) || '';
      } else {
        error = `Response header "${ext.expression}" not found.`;
      }
    } else if (ext.source === 'body_json') {
      const jsonState = getParsedJson();
      if (!jsonState.ok) {
        error = jsonState.error || 'Response body is not valid JSON.';
      } else {
        const evalRes = evaluateJsonPath(jsonState.data, ext.expression);
        if (evalRes.found) {
          matched = true;
          rawValue = stringifyExtractedValue(evalRes.value);
        } else {
          error = evalRes.error || `JSON path "${ext.expression}" not found.`;
        }
      }
    } else if (ext.source === 'regex') {
      const pattern = String(ext.expression || '');
      if (!pattern) {
        error = 'Regex pattern is empty.';
      } else if (pattern.length > MAX_REGEX_PATTERN_LENGTH) {
        error = `Regex pattern exceeds ${MAX_REGEX_PATTERN_LENGTH} character safety limit.`;
      } else {
        try {
          const regex = new RegExp(pattern);
          const boundedBody =
            (response.data || '').length > MAX_REGEX_INPUT_LENGTH
              ? (response.data || '').slice(0, MAX_REGEX_INPUT_LENGTH)
              : response.data || '';
          const match = regex.exec(boundedBody);
          if (match) {
            matched = true;
            rawValue = match[1] !== undefined ? match[1] : match[0];
          } else {
            error = `Regex /${pattern}/ did not match response body.`;
          }
        } catch (err) {
          error = err instanceof Error ? `Invalid regex: ${err.message}` : 'Invalid regex pattern.';
        }
      }
    }

    if (matched) {
      extractedVars[targetVar] = rawValue;
      if (isSecret) {
        secretKeys.add(targetVar);
        rawSecrets[targetVar] = rawValue;
      }
      if (ext.saveToEnvironment) {
        envCommitKeys.add(targetVar);
      }
      traces.push({
        key: targetVar,
        value: isSecret ? REDACTED_SECRET_LABEL : rawValue,
        isSecret,
        source: 'extractor',
        extractorId: ext.id,
        extractorSource: ext.source,
        expression: ext.expression,
        matched: true,
        required: ext.required,
      });
    } else {
      const errMsg = error || `Failed to extract "${targetVar}".`;
      traces.push({
        key: targetVar,
        value: '',
        isSecret,
        source: 'extractor',
        extractorId: ext.id,
        extractorSource: ext.source,
        expression: ext.expression,
        matched: false,
        required: ext.required,
        error: errMsg,
      });
      if (ext.required) {
        missingRequiredErrors.push(`Required extractor "${targetVar}" failed: ${errMsg}`);
      }
    }
  }

  return { extractedVars, secretKeys, rawSecrets, envCommitKeys, traces, missingRequiredErrors };
}

/**
 * Evaluates an optional expected HTTP status specification such as "200", "201,204", "2xx", or "200-299".
 * Returns null when no specification is configured.
 */
export function matchesExpectedStatus(httpStatus: number, expectedSpec?: string): boolean | null {
  const raw = String(expectedSpec ?? '').trim();
  if (!raw) return null;
  const parts = raw
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  if (parts.length === 0) return null;

  for (const token of parts) {
    if (/^\d{3}$/.test(token)) {
      if (httpStatus === Number.parseInt(token, 10)) return true;
      continue;
    }
    const wildcard = /^([1-5])xx$/.exec(token);
    if (wildcard) {
      const century = Number.parseInt(wildcard[1], 10) * 100;
      if (httpStatus >= century && httpStatus < century + 100) return true;
      continue;
    }
    const range = /^(\d{3})\s*-\s*(\d{3})$/.exec(token);
    if (range) {
      const lo = Number.parseInt(range[1], 10);
      const hi = Number.parseInt(range[2], 10);
      if (httpStatus >= Math.min(lo, hi) && httpStatus <= Math.max(lo, hi)) return true;
    }
  }
  return false;
}

export function redactSensitiveUrlQueryParams(rawUrl: string): string {
  return sanitizeUrlSecrets(rawUrl);
}

export function sanitizeChainedReportForStorageOrExport(report: ChainedRunReport): ChainedRunReport {
  return {
    ...report,
    title: redactInlineSecrets(report.title) || report.title,
    ...(report.stopReason ? { stopReason: redactInlineSecrets(report.stopReason) } : {}),
    ...(report.earlyExitReason ? { earlyExitReason: redactInlineSecrets(report.earlyExitReason) } : {}),
    config: {
      ...report.config,
      initialVariables: (report.config?.initialVariables || []).map((v) =>
        isSensitiveVariableName(v.key) ? { ...v, value: REDACTED_SECRET_LABEL } : { ...v }
      ),
    },
    steps: (report.steps || []).map((step) => ({
      ...step,
      url: redactSensitiveUrlQueryParams(step.url),
      hasCapturedExchange: false,
      ...(step.skippedReason ? { skippedReason: redactInlineSecrets(step.skippedReason) } : {}),
      ...(step.errorMessage ? { errorMessage: redactInlineSecrets(step.errorMessage) } : {}),
      ...(step.warningMessage ? { warningMessage: redactInlineSecrets(step.warningMessage) } : {}),
      ...(step.scriptError ? { scriptError: redactInlineSecrets(step.scriptError) } : {}),
      ...(step.attemptHistory
        ? {
            attemptHistory: step.attemptHistory.map((attempt) => ({
              ...attempt,
              ...(attempt.reason ? { reason: redactInlineSecrets(attempt.reason) } : {}),
            })),
          }
        : {}),
      testResults: (step.testResults || []).map((t) => ({
        ...t,
        ...(t.error ? { error: redactInlineSecrets(t.error) } : {}),
      })),
      resolvedInputs: (step.resolvedInputs || []).map((inp) => {
        const secret = Boolean(inp.isSecret || isSensitiveVariableName(inp.key));
        return {
          ...inp,
          isSecret: secret,
          value: secret && !inp.unresolved ? REDACTED_SECRET_LABEL : redactInlineSecrets(inp.value) ?? inp.value,
        };
      }),
      extractedOutputs: (step.extractedOutputs || []).map((out) => {
        const secret = Boolean(out.isSecret || isSensitiveVariableName(out.key));
        return {
          ...out,
          isSecret: secret,
          value: secret && out.matched ? REDACTED_SECRET_LABEL : redactInlineSecrets(out.value) ?? out.value,
          ...(out.error ? { error: redactInlineSecrets(out.error) } : {}),
        };
      }),
    })),
  };
}

export function formatJsonPathSegments(segments: Array<string | number>): string {
  if (segments.length === 0) return '$';
  let out = '';
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (typeof seg === 'number') {
      out += `[${seg}]`;
    } else if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(seg)) {
      out += out ? `.${seg}` : seg;
    } else {
      const escaped = seg.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      out += `["${escaped}"]`;
    }
  }
  return out;
}

export function suggestVarNameFromJsonPath(expression: string): string {
  const parsed = parseJsonPathExpression(expression);
  if (parsed.ok) {
    for (let i = parsed.tokens.length - 1; i >= 0; i--) {
      const tok = parsed.tokens[i];
      if (tok.kind === 'prop') {
        const clean = tok.key.replace(/[^A-Za-z0-9_]/g, '_').replace(/^_+/, '');
        if (clean && !FORBIDDEN_KEYS.has(clean)) return clean;
      }
    }
  }
  return 'extracted_value';
}
