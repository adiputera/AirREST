import type {
  ChainConditionOperator,
  ChainResponseMatchRule,
  ChainStepConditionConfig,
  ChainStepRetryConfig,
} from '../types/api';
import {
  evaluateJsonPath,
  isSensitiveVariableName,
  REDACTED_SECRET_LABEL,
} from './chainExtractor';
import { interpolateVariables } from './fetcher';

const MAX_REGEX_PATTERN_LENGTH = 512;
const MAX_REGEX_INPUT_LENGTH = 256 * 1024;

function normalizeVariableName(raw: string): string {
  const trimmed = String(raw ?? '').trim();
  const unwrapped = /^\{\{([^{}]+)\}\}$/.exec(trimmed);
  return unwrapped ? unwrapped[1].trim() : trimmed;
}

function formatSafeDisplayValue(value: string, isSecret: boolean): string {
  if (isSecret) return REDACTED_SECRET_LABEL;
  const trimmed = value.length > 60 ? `${value.slice(0, 60)}…` : value;
  return `"${trimmed}"`;
}

export function evaluateConditionOperator(
  actual: { found: boolean; value: string },
  operator: ChainConditionOperator,
  expectedValue?: string,
  options?: { maskActual?: boolean; maskExpected?: boolean }
): { matched: boolean; summary: string } {
  const expected = expectedValue ?? '';
  const actualDisp = actual.found
    ? formatSafeDisplayValue(actual.value, Boolean(options?.maskActual))
    : '(missing)';
  const expectedDisp = formatSafeDisplayValue(expected, Boolean(options?.maskExpected));

  switch (operator) {
    case 'exists': {
      const matched = actual.found && actual.value.length > 0;
      return { matched, summary: `${actualDisp} ${matched ? 'exists' : 'does not exist'}` };
    }
    case 'not_exists': {
      const matched = !actual.found || actual.value.length === 0;
      return { matched, summary: `${actualDisp} ${matched ? 'is missing/empty' : 'exists'}` };
    }
    case 'equals': {
      const matched = actual.found && actual.value === expected;
      return { matched, summary: `${actualDisp} ${matched ? '==' : '!='} ${expectedDisp}` };
    }
    case 'not_equals': {
      const matched = !actual.found || actual.value !== expected;
      return { matched, summary: `${actualDisp} ${matched ? '!=' : '=='} ${expectedDisp}` };
    }
    case 'contains': {
      const matched = actual.found && actual.value.includes(expected);
      return { matched, summary: `${actualDisp} ${matched ? 'contains' : 'does not contain'} ${expectedDisp}` };
    }
    case 'not_contains': {
      const matched = !actual.found || !actual.value.includes(expected);
      return { matched, summary: `${actualDisp} ${matched ? 'does not contain' : 'contains'} ${expectedDisp}` };
    }
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const aNum = actual.found && actual.value.trim() !== '' ? Number(actual.value) : Number.NaN;
      const eNum = expected.trim() !== '' ? Number(expected) : Number.NaN;
      if (!Number.isFinite(aNum) || !Number.isFinite(eNum)) {
        return {
          matched: false,
          summary: `${actualDisp} ${operator} ${expectedDisp} (non-numeric)`,
        };
      }
      const matched =
        operator === 'gt'
          ? aNum > eNum
          : operator === 'gte'
            ? aNum >= eNum
            : operator === 'lt'
              ? aNum < eNum
              : aNum <= eNum;
      const sym = operator === 'gt' ? '>' : operator === 'gte' ? '>=' : operator === 'lt' ? '<' : '<=';
      return { matched, summary: `${actualDisp} ${sym} ${expectedDisp}` };
    }
    case 'matches_regex': {
      if (!expected) {
        return { matched: false, summary: 'empty regex pattern' };
      }
      if (expected.length > MAX_REGEX_PATTERN_LENGTH) {
        return { matched: false, summary: `regex exceeds ${MAX_REGEX_PATTERN_LENGTH} char limit` };
      }
      if (!actual.found) {
        return { matched: false, summary: `(missing) !~ /${expected}/` };
      }
      try {
        const re = new RegExp(expected);
        const bounded =
          actual.value.length > MAX_REGEX_INPUT_LENGTH
            ? actual.value.slice(0, MAX_REGEX_INPUT_LENGTH)
            : actual.value;
        const matched = re.test(bounded);
        return {
          matched,
          summary: `${actualDisp} ${matched ? 'matches' : 'does not match'} /${options?.maskExpected ? REDACTED_SECRET_LABEL : expected}/`,
        };
      } catch {
        return { matched: false, summary: `invalid regex /${expected}/` };
      }
    }
  }
}

export function hasActiveStepCondition(condition?: ChainStepConditionConfig): boolean {
  if (!condition || !condition.enabled) return false;
  return (condition.rules || []).some((r) => normalizeVariableName(r.variable).length > 0);
}

export interface EvaluateStepConditionResult {
  shouldRun: boolean;
  action?: 'skip_continue' | 'stop_cleanly';
  reason?: string;
}

export function evaluateStepCondition(
  condition: ChainStepConditionConfig | undefined,
  effectiveVars: Record<string, string>,
  secretKeys: ReadonlySet<string>
): EvaluateStepConditionResult {
  if (!condition || !condition.enabled) {
    return { shouldRun: true };
  }
  const activeRules = (condition.rules || []).filter((r) => normalizeVariableName(r.variable).length > 0);
  if (activeRules.length === 0) {
    return { shouldRun: true };
  }

  const evaluations = activeRules.map((rule) => {
    const varName = normalizeVariableName(rule.variable);
    const found = Object.prototype.hasOwnProperty.call(effectiveVars, varName);
    const actualValue = found ? effectiveVars[varName] ?? '' : '';
    const isVarSecret = secretKeys.has(varName) || isSensitiveVariableName(varName);

    const rawExpected = rule.expectedValue ?? '';
    const expectedRefsSecret = Array.from(rawExpected.matchAll(/\{\{([^{}]+)\}\}/g)).some((m) => {
      const ref = m[1].trim();
      return secretKeys.has(ref) || isSensitiveVariableName(ref);
    });
    const resolvedExpected = interpolateVariables(rawExpected, effectiveVars);

    const opRes = evaluateConditionOperator(
      { found, value: actualValue },
      rule.operator,
      resolvedExpected,
      { maskActual: isVarSecret, maskExpected: expectedRefsSecret }
    );
    return {
      varName,
      matched: opRes.matched,
      text: `${varName}: ${opRes.summary}`,
    };
  });

  const combinator = condition.combinator === 'any' ? 'any' : 'all';
  const rulesSatisfied =
    combinator === 'all' ? evaluations.every((e) => e.matched) : evaluations.some((e) => e.matched);

  const shouldRun = condition.mode === 'skip_if' ? !rulesSatisfied : rulesSatisfied;
  if (shouldRun) {
    return { shouldRun: true };
  }

  const action = condition.onNotRun === 'stop_cleanly' ? 'stop_cleanly' : 'skip_continue';
  const joined = evaluations.map((e) => e.text).join(combinator === 'all' ? ' AND ' : ' OR ');
  const prefix =
    condition.mode === 'skip_if'
      ? action === 'stop_cleanly'
        ? 'Early exit (Skip If matched)'
        : 'Skipped (Skip If matched)'
      : action === 'stop_cleanly'
        ? 'Early exit (Run If not met)'
        : 'Skipped (Run If not met)';

  return {
    shouldRun: false,
    action,
    reason: `${prefix}: ${joined}`,
  };
}

export function hasActiveStepRetry(retry?: ChainStepRetryConfig): boolean {
  if (!retry || !retry.enabled) return false;
  return Math.round(retry.maxAttempts || 1) > 1;
}

function extractResponseValueForRule(
  rule: ChainResponseMatchRule,
  response: { status: number; headers: Record<string, string>; data: string }
): { found: boolean; value: string; error?: string } {
  if (rule.source === 'status') {
    return { found: true, value: String(response.status) };
  }
  if (rule.source === 'header') {
    const target = String(rule.expression || '').trim().toLowerCase();
    if (!target) return { found: false, value: '', error: 'empty header name' };
    for (const [k, v] of Object.entries(response.headers || {})) {
      if (k.toLowerCase() === target) {
        return { found: true, value: v };
      }
    }
    return { found: false, value: '' };
  }
  if (rule.source === 'body_json') {
    try {
      const parsed = JSON.parse(response.data || '');
      const evalRes = evaluateJsonPath(parsed, rule.expression);
      if (!evalRes.found) {
        return { found: false, value: '', error: evalRes.error };
      }
      const v = evalRes.value;
      const str =
        typeof v === 'string'
          ? v
          : typeof v === 'number' || typeof v === 'boolean'
            ? String(v)
            : v === null
              ? 'null'
              : JSON.stringify(v);
      return { found: true, value: str };
    } catch {
      return { found: false, value: '', error: 'invalid JSON body' };
    }
  }
  if (rule.source === 'regex') {
    const pattern = String(rule.expression || '');
    if (!pattern || pattern.length > MAX_REGEX_PATTERN_LENGTH) {
      return { found: false, value: '', error: 'invalid regex expression' };
    }
    try {
      const re = new RegExp(pattern);
      const bounded =
        (response.data || '').length > MAX_REGEX_INPUT_LENGTH
          ? (response.data || '').slice(0, MAX_REGEX_INPUT_LENGTH)
          : response.data || '';
      const m = re.exec(bounded);
      if (!m) return { found: false, value: '' };
      return { found: true, value: m[1] !== undefined ? m[1] : m[0] };
    } catch {
      return { found: false, value: '', error: 'invalid regex expression' };
    }
  }
  return { found: false, value: '' };
}

export function evaluateResponseMatchRule(
  rule: ChainResponseMatchRule,
  response: { status: number; headers: Record<string, string>; data: string },
  effectiveVars: Record<string, string>,
  secretKeys: ReadonlySet<string>
): { matched: boolean; detail: string } {
  const extracted = extractResponseValueForRule(rule, response);
  const rawExpected = rule.expectedValue ?? '';
  const expectedRefsSecret = Array.from(rawExpected.matchAll(/\{\{([^{}]+)\}\}/g)).some((m) => {
    const ref = m[1].trim();
    return secretKeys.has(ref) || isSensitiveVariableName(ref);
  });
  const maskActual = isSensitiveVariableName(rule.expression);
  const resolvedExpected = interpolateVariables(rawExpected, effectiveVars);

  const opRes = evaluateConditionOperator(
    { found: extracted.found, value: extracted.value },
    rule.operator,
    resolvedExpected,
    { maskActual, maskExpected: expectedRefsSecret }
  );
  const label = rule.source === 'status' ? 'http.status' : `${rule.source}(${rule.expression})`;
  return {
    matched: opRes.matched,
    detail: extracted.error && !extracted.found ? `${label}: ${extracted.error}` : `${label}: ${opRes.summary}`,
  };
}

export function computeRetryDelayMs(retry: ChainStepRetryConfig, completedAttempt: number): number {
  const base = Math.max(0, Math.min(60_000, Math.round(retry.intervalMs || 0)));
  if (retry.backoff !== 'exponential') {
    return base;
  }
  const cap = Math.max(base, Math.min(60_000, Math.round(retry.maxIntervalMs || 30_000)));
  const factor = Math.pow(2, Math.max(0, completedAttempt - 1));
  return Math.min(cap, Math.round(base * factor));
}
