import type { FeaturePolicyStatus, ServerCapabilities } from '../types/workspace';

export interface ServerCapabilityState {
  featurePolicy: { capabilities?: ServerCapabilities } | null;
  featurePolicyStatus: FeaturePolicyStatus;
  featurePolicyFetchedAt: number | null;
}

export interface ServerCapabilityCheckOptions {
  /** Cache freshness window in milliseconds when requireFresh is enabled. */
  ttlMs?: number;
  /** Clock override for deterministic testing. */
  now?: number;
  /** When true (default), unloaded or stale snapshots fail closed. */
  requireFresh?: boolean;
}

export interface ServerCapabilitySource {
  hasCapability: (capability: string) => boolean;
}

/**
 * Validates that a parsed value is a plain object mapping capability keys to booleans.
 */
export function isValidServerCapabilities(value: unknown): value is ServerCapabilities {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  for (const entry of Object.values(value as Record<string, unknown>)) {
    if (typeof entry !== 'boolean') return false;
  }
  return true;
}

/**
 * Checks a backend capabilities map in fail-closed mode.
 * Returns true only when the key is an own property strictly equal to true.
 */
export function hasServerCapability(
  capabilities: ServerCapabilities | null | undefined,
  capability: string,
): boolean {
  if (!capability || !capabilities || typeof capabilities !== 'object' || Array.isArray(capabilities)) {
    return false;
  }
  return (
    Object.prototype.hasOwnProperty.call(capabilities, capability) &&
    capabilities[capability] === true
  );
}

/**
 * Evaluates whether a server-advertised capability is enabled in store state.
 * Fails closed whenever policy is missing, not ready, stale, or omits the key.
 */
export function isServerCapabilityEnabled(
  state: ServerCapabilityState,
  capability: string,
  options: ServerCapabilityCheckOptions = {},
): boolean {
  const { ttlMs, now = Date.now(), requireFresh = true } = options;
  if (state.featurePolicyStatus !== 'ready') return false;
  if (requireFresh) {
    if (state.featurePolicyFetchedAt === null) return false;
    if (typeof ttlMs === 'number' && now - state.featurePolicyFetchedAt >= ttlMs) {
      return false;
    }
  }
  return hasServerCapability(state.featurePolicy?.capabilities, capability);
}

/**
 * Creates an overridable capability checker bound to a dynamic state getter.
 */
export function createServerCapabilitySource(
  getState: () => ServerCapabilityState,
  defaultOptions?: ServerCapabilityCheckOptions,
): ServerCapabilitySource {
  return {
    hasCapability: (capability: string) =>
      isServerCapabilityEnabled(getState(), capability, defaultOptions),
  };
}
