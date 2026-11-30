import type { Collection, CollectionItem, EnvironmentVariable } from '../types/api';

function fallbackGenerateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).substring(2, 11);
}

/**
 * Returns the active value for a dual-value variable:
 * non-empty currentValue takes precedence over initialValue/value.
 */
export function getEffectiveVariableValue(variable: Pick<EnvironmentVariable, 'value' | 'initialValue' | 'currentValue'>): string {
  if (variable.currentValue !== undefined && variable.currentValue !== null && variable.currentValue !== '') {
    return String(variable.currentValue);
  }
  return String(variable.initialValue ?? variable.value ?? '');
}

/**
 * Builds a flat key -> effectiveValue map from enabled variables (last-win for duplicate keys).
 */
export function buildVariableMap(variables?: readonly EnvironmentVariable[]): Record<string, string> {
  const map: Record<string, string> = {};
  if (!Array.isArray(variables)) return map;
  for (const v of variables) {
    if (!v || v.enabled === false) continue;
    const key = String(v.key ?? '').trim();
    if (!key) continue;
    map[key] = getEffectiveVariableValue(v);
  }
  return map;
}

/**
 * Resolves variables following standard Postman precedence:
 * Collection < Environment < Iteration Data < Local Script Variables.
 */
export function resolveEffectiveVariables(sources: {
  collectionVariables?: Record<string, string>;
  environmentVariables?: Record<string, string>;
  iterationData?: Record<string, string>;
  localVariables?: Record<string, string>;
}): Record<string, string> {
  return {
    ...(sources.collectionVariables || {}),
    ...(sources.environmentVariables || {}),
    ...(sources.iterationData || {}),
    ...(sources.localVariables || {}),
  };
}

function itemTreeContainsId(items: readonly CollectionItem[] | undefined, itemId: string, visited: Set<string>): boolean {
  if (!Array.isArray(items) || !itemId) return false;
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    if (item.id === itemId) return true;
    if (item.id) {
      if (visited.has(item.id)) continue;
      visited.add(item.id);
    }
    if (item.type === 'folder' && itemTreeContainsId(item.items, itemId, visited)) {
      return true;
    }
  }
  return false;
}

/**
 * Finds the owning Collection that contains a given request or folder ID.
 */
export function findCollectionContainingItem(
  collections: readonly Collection[] | undefined,
  itemId: string | null | undefined,
): Collection | null {
  if (!Array.isArray(collections) || !itemId) return null;
  for (const col of collections) {
    if (!col) continue;
    if (itemTreeContainsId(col.items, itemId, new Set<string>())) {
      return col;
    }
  }
  return null;
}

/**
 * Normalizes raw JSON/array variable payloads (cloud, Postman, or local) into dual-value EnvironmentVariable[].
 */
export function normalizeVariablesArray(
  raw: unknown,
  generateId: () => string = fallbackGenerateId,
): EnvironmentVariable[] {
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  const out: EnvironmentVariable[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    const initialVal = String(obj.initialValue ?? obj.initial_value ?? obj.value ?? '');
    const currentVal = String(obj.currentValue ?? obj.current_value ?? obj.value ?? initialVal);
    out.push({
      id: String(obj.id || generateId()),
      key: String(obj.key ?? ''),
      value: initialVal,
      initialValue: initialVal,
      currentValue: currentVal,
      enabled: obj.enabled !== false,
    });
  }
  return out;
}

/**
 * Strips client-local currentValue before syncing shared variable definitions upstream.
 */
export function sanitizeVariablesForUpstreamList(vars?: readonly EnvironmentVariable[]): Array<{
  id: string;
  key: string;
  value: string;
  initialValue: string;
  enabled: boolean;
}> {
  return (vars || []).map((v) => ({
    id: v.id,
    key: v.key,
    value: v.initialValue ?? v.value ?? '',
    initialValue: v.initialValue ?? v.value ?? '',
    enabled: v.enabled !== false,
  }));
}

/**
 * Preserves local currentValue overrides when merging remote variable definitions.
 */
export function mergeVariablesPreservingCurrentValues(
  remoteVariables?: readonly EnvironmentVariable[],
  localVariables?: readonly EnvironmentVariable[],
): EnvironmentVariable[] {
  const remoteList = Array.isArray(remoteVariables) ? remoteVariables : [];
  const localList = Array.isArray(localVariables) ? localVariables : [];
  if (localList.length === 0) return remoteList;
  return remoteList.map((variable) => {
    const varKey = String(variable.key ?? '').trim();
    const localVariable = localList.find(
      (candidate) =>
        (variable.id && candidate.id === variable.id) ||
        (varKey !== '' && String(candidate.key ?? '').trim() === varKey),
    );
    return localVariable && localVariable.currentValue !== undefined
      ? { ...variable, currentValue: localVariable.currentValue }
      : variable;
  });
}

/**
 * Applies script/runner variable updates and unsets to currentValue only,
 * preserving initialValue and returning the list of keys whose effective state changed.
 */
export function applyVariableUpdatesToCurrentValues(
  existingVariables: readonly EnvironmentVariable[] | undefined,
  updates: Record<string, string>,
  unsetKeys: readonly string[] = [],
  generateId: () => string = fallbackGenerateId,
): { variables: EnvironmentVariable[]; changedKeys: string[] } {
  const unsetSet = new Set(unsetKeys);
  const changedKeys: string[] = [];
  const nextVariables: EnvironmentVariable[] = [];

  for (const v of existingVariables || []) {
    const k = String(v.key ?? '').trim();
    if (k && unsetSet.has(k)) {
      changedKeys.push(k);
      continue;
    }
    nextVariables.push(v);
  }

  for (const [rawKey, rawVal] of Object.entries(updates || {})) {
    const key = rawKey.trim();
    if (!key) continue;
    const val = String(rawVal ?? '');
    const idx = nextVariables.findIndex((v) => String(v.key ?? '').trim() === key);
    if (idx >= 0) {
      if (nextVariables[idx].currentValue !== val) {
        changedKeys.push(key);
      }
      nextVariables[idx] = {
        ...nextVariables[idx],
        currentValue: val,
      };
    } else {
      changedKeys.push(key);
      nextVariables.push({
        id: generateId(),
        key,
        value: '',
        initialValue: '',
        currentValue: val,
        enabled: true,
      });
    }
  }

  return { variables: nextVariables, changedKeys };
}

/**
 * Computes updates & unsets between a before-snapshot and an after-snapshot of a variable map.
 */
export function diffVariableMapChanges(
  initialMap: Record<string, string>,
  finalMap: Record<string, string>,
): { updates: Record<string, string>; unsetKeys: string[] } {
  const updates: Record<string, string> = {};
  for (const [k, v] of Object.entries(finalMap || {})) {
    if (!Object.prototype.hasOwnProperty.call(initialMap, k) || initialMap[k] !== v) {
      updates[k] = v;
    }
  }
  const unsetKeys = Object.keys(initialMap || {}).filter(
    (k) => !Object.prototype.hasOwnProperty.call(finalMap || {}, k),
  );
  return { updates, unsetKeys };
}
