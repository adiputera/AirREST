import type { Environment, EnvironmentVariable } from '../types/api';

function generateEnvId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function isPrimitiveEnvValue(val: unknown): boolean {
  return (
    val === null ||
    typeof val === 'string' ||
    typeof val === 'number' ||
    typeof val === 'boolean'
  );
}

/**
 * Returns true when the filename matches a JetBrains/VS Code private HTTP env file
 * (`http-client.private.env.json` or `*.private.env.json`), whose values stay local-only.
 */
export function isPrivateHttpEnvFilename(filename?: string): boolean {
  const lower = String(filename || '').trim().toLowerCase();
  return lower.endsWith('.private.env.json') || lower === 'private.env.json';
}

/**
 * Strictly checks whether raw JSON text represents an `http-client.env.json` /
 * `http-client.private.env.json` environment map (2-level `{ envName: { key: primitive } }`).
 */
export function isHttpClientEnvJson(rawText: string, filename?: string): boolean {
  if (typeof rawText !== 'string') return false;
  const trimmed = rawText.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return false;

  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (!isPlainObject(parsed)) return false;

    // Exclude Postman Collections, Postman Environments, and AirREST Reports
    if (
      parsed._postman_variable_scope === 'environment' ||
      isPlainObject(parsed.environment) ||
      (isPlainObject(parsed.info) && Array.isArray(parsed.item)) ||
      parsed.format === 'airrest-report-v1'
    ) {
      return false;
    }

    const entries = Object.entries(parsed);
    if (entries.length === 0) return false;

    const lowerFile = String(filename || '').trim().toLowerCase();
    const isNamedEnvFile =
      lowerFile.endsWith('http-client.env.json') ||
      lowerFile.endsWith('http-client.private.env.json') ||
      lowerFile.endsWith('rest-client.env.json');

    let envSectionCount = 0;
    for (const [envName, envBody] of entries) {
      if (!envName.trim() || !isPlainObject(envBody)) {
        return false;
      }
      const varEntries = Object.entries(envBody);
      // Every nested property in each environment map must be a primitive scalar (string/number/boolean/null)
      for (const [, v] of varEntries) {
        if (!isPrimitiveEnvValue(v)) {
          return false;
        }
      }
      if (envName !== '$shared') {
        envSectionCount += 1;
      }
    }

    return isNamedEnvFile ? entries.length > 0 : envSectionCount > 0;
  } catch {
    return false;
  }
}

/**
 * Imports one or more environments from JetBrains/VS Code `http-client.env.json`
 * or `http-client.private.env.json`.
 * - Inherits `$shared` variables into every named environment.
 * - For `.private.env.json`, populates `currentValue` only (`initialValue: ''`) so secrets never sync upstream.
 */
export function importHttpClientEnvironments(
  jsonString: string,
  options: { filename?: string; generateId?: () => string; now?: () => number } = {},
): Environment[] {
  const parsed = JSON.parse(jsonString) as unknown;
  if (!isPlainObject(parsed)) {
    throw new Error('Invalid HTTP environment JSON: root must be an object.');
  }

  const genId = options.generateId || generateEnvId;
  const nowMs = (options.now || Date.now)();
  const isPrivate = isPrivateHttpEnvFilename(options.filename);

  const sharedRaw = isPlainObject(parsed.$shared) ? parsed.$shared : {};
  const result: Environment[] = [];

  for (const [envName, rawVars] of Object.entries(parsed)) {
    if (envName === '$shared' || !envName.trim() || !isPlainObject(rawVars)) {
      continue;
    }

    const mergedRaw: Record<string, string> = {};
    for (const [k, v] of Object.entries(sharedRaw)) {
      if (k.trim() && isPrimitiveEnvValue(v)) {
        mergedRaw[k.trim()] = v === null ? '' : String(v);
      }
    }
    for (const [k, v] of Object.entries(rawVars)) {
      if (k.trim() && isPrimitiveEnvValue(v)) {
        mergedRaw[k.trim()] = v === null ? '' : String(v);
      }
    }

    const variables: EnvironmentVariable[] = Object.entries(mergedRaw).map(([key, strVal]) => ({
      id: genId(),
      key,
      value: isPrivate ? '' : strVal,
      initialValue: isPrivate ? '' : strVal,
      currentValue: strVal,
      enabled: true,
    }));

    result.push({
      id: genId(),
      name: envName.trim(),
      variables,
      createdAt: nowMs,
      updatedAt: nowMs,
    });
  }

  if (result.length === 0) {
    throw new Error('No environments found in HTTP environment JSON.');
  }

  return result;
}

import {
  REDACTED_PLACEHOLDER,
  detectInlineSecretPatterns,
  isSensitiveVariableKey,
} from './secretRedaction';

/**
 * Exports one or multiple AirREST environments to `http-client.env.json` format.
 * Security invariant: strictly exports `initialValue` (`value`) for enabled variables, NEVER `currentValue`.
 */
export function exportHttpClientEnvironments(
  environments: readonly Environment[],
  options?: { redactSecrets?: boolean }
): string {
  const redactSecrets = options?.redactSecrets === true;
  const out: Record<string, Record<string, string>> = {};
  for (const env of environments || []) {
    if (!env) continue;
    const baseName = String(env.name || 'environment').trim() || 'environment';
    let envKey = baseName;
    let suffix = 2;
    while (Object.prototype.hasOwnProperty.call(out, envKey)) {
      envKey = `${baseName} (${suffix++})`;
    }

    const varsMap: Record<string, string> = {};
    for (const v of env.variables || []) {
      if (!v || v.enabled === false) continue;
      const key = String(v.key ?? '').trim();
      if (!key) continue;
      // Never leak local session currentValue
      let val = String(v.initialValue ?? v.value ?? '');
      if (redactSecrets && val && (isSensitiveVariableKey(key) || detectInlineSecretPatterns(val))) {
        val = REDACTED_PLACEHOLDER;
      }
      varsMap[key] = val;
    }
    out[envKey] = varsMap;
  }

  return JSON.stringify(out, null, 2);
}
