/**
 * Cloud online verification, workspace locking, cache recovery, and feature-policy actions.
 *
 * @author Yusuf F. Adiputera
 */

import type {
  CloudLockReason,
  Collection,
  FeatureFlags,
  FeaturePolicy,
  OfflineWorkspace,
} from '../../../types/api';
import { normalizeCloudApiUrl } from '../../../lib/cloudApi';
import { hasServerCapability, isServerCapabilityEnabled } from '../../../lib/serverCapabilities';
import {
  cloudCacheOwnerKey,
} from '../../../workspace/cloudCacheArchive';
import { importCloudCacheRecoveryBackup } from '../../../workspace/cloudCacheRecovery';
import { isCloudSessionActive } from '../../../workspace/cloudSession';
import { normalizeCloudCacheArchives, serializeCloudCacheArchives } from '../../../workspace/persistence';
import { restoreWorkspaceResources } from '../../../workspace/scopeSnapshot';
import {
  defaultOfflineWorkspace,
  type ApiStoreState,
} from '../../storeTypes';
import {
  cloneCollectionPreservingAttachments,
  cloneRequestPreservingAttachments,
  createInitialTab,
  ensureUniqueCollectionItemIds,
  FEATURE_POLICY_TTL_MS,
  generateId,
  normalizeCollectionAttachments,
  normalizeHistoryAttachments,
  normalizePersistedRequestAttachments,
  serializeCollectionAttachments,
  serializeHistoryAttachments,
  serializeRequestAttachments,
} from '../../storeHelpers';
import type { StoreSliceContext } from '../../sliceContext';

export type CloudPolicyLockSlice = Pick<
  ApiStoreState,
  | 'recordCloudOnlineVerification'
  | 'recordTimestampWatermark'
  | 'lockCloudWorkspace'
  | 'verifyCloudSessionOnline'
  | 'getCloudSessionGeneration'
  | 'getCloudCacheRecoveryCount'
  | 'getCloudCacheRecoveryBackup'
  | 'importCloudCacheRecoveryBackup'
  | 'recoverCloudCachesToOfflineWorkspaces'
  | 'refreshFeaturePolicy'
  | 'isFeatureEnabled'
  | 'isCapabilityEnabled'
  | 'ensureCapability'
>;

/**
 * Creates the `CloudPolicyLockSlice` store slice bound to the shared slice context.
 *
 * @param ctx Shared store context containing state accessors, clients, refs, and helpers.
 * @return Slice action handlers for this workspace sub-domain.
 */
export function createCloudPolicyLockSlice(ctx: StoreSliceContext): CloudPolicyLockSlice {
  const {
    set,
    get,
    persistCloudCredentials: _persistCloudCredentials,
    isOfflineOnly,
    allowsOfflineWorkspace,
    cloudClient,
    refs,
    collections,
  } = ctx;

  const {
    fetchFeaturePolicy: fetchFeaturePolicyForRuntime,
  } = cloudClient;

  const {
    sessionOperations,
  } = collections;

  
  let activeFeaturePolicyPromise: Promise<FeaturePolicy | null> | null = null;
  let activeFeaturePolicyKey: string | null = null;

  return {
    recordCloudOnlineVerification: (policy, verifiedAtMs = Date.now()) => {
      const state = get();
      if (!isCloudSessionActive(state.cloudConfig)) return;
      const nextMax = Math.max(state.maxSeenTimestamp ?? 0, verifiedAtMs);
      set({
        lastOnlineVerifiedAt: verifiedAtMs,
        maxSeenTimestamp: nextMax,
        verifiedThisBoot: true,
        cloudLockState: { locked: false, reason: null, lockedAt: null },
        ...(policy !== undefined
          ? {
              lastKnownSessionPolicy: policy ?? null,
              sessionPolicyStatus: policy ? 'loaded' : 'unsupported',
            }
          : {}),
      });
    },

    recordTimestampWatermark: (timestampMs = Date.now()) => {
      const state = get();
      if (!isCloudSessionActive(state.cloudConfig)) return;
      if (state.maxSeenTimestamp !== null && timestampMs <= state.maxSeenTimestamp) return;
      set({ maxSeenTimestamp: timestampMs });
    },

    lockCloudWorkspace: (reason: CloudLockReason) => {
      const state = get();
      if (!isCloudSessionActive(state.cloudConfig)) return;
      if (state.cloudLockState?.locked && state.cloudLockState.reason === reason) return;
      set({
        cloudLockState: {
          locked: true,
          reason,
          lockedAt: state.cloudLockState?.lockedAt ?? Date.now(),
        },
      });
    },

    verifyCloudSessionOnline: async () => {
      const state = get();
      if (!isCloudSessionActive(state.cloudConfig)) {
        return { verified: false, error: 'No active cloud session.' };
      }
      const policy = await get().refreshFeaturePolicy(true);
      const latest = get();
      if (policy && isCloudSessionActive(latest.cloudConfig)) {
        return { verified: true };
      }
      if (!isCloudSessionActive(latest.cloudConfig)) {
        return { verified: false, error: latest.authRequiredNotice || 'Your cloud session was revoked.' };
      }
      return {
        verified: false,
        error: 'Unable to reach the server. Make sure you have an active internet connection and can access the server, then try again.',
      };
    },

    getCloudSessionGeneration: () => refs.cloudSessionGeneration,

    getCloudCacheRecoveryCount: () => {
      const state = get();
      const currentOwner = cloudCacheOwnerKey(state.cloudConfig, normalizeCloudApiUrl);
      const owned = isCloudSessionActive(state.cloudConfig) && currentOwner && state.cloudCacheOwner === currentOwner
        ? state.cloudCacheArchives.owners[currentOwner]?.unscoped?.length || 0 : 0;
      return state.cloudCacheArchives.unclaimed.length + owned;
    },

    getCloudCacheRecoveryBackup: () => {
      const state = get();
      const currentOwner = cloudCacheOwnerKey(state.cloudConfig, normalizeCloudApiUrl);
      const owned = isCloudSessionActive(state.cloudConfig) && currentOwner && state.cloudCacheOwner === currentOwner
        ? state.cloudCacheArchives.owners[currentOwner]?.unscoped || [] : [];
      const safe = serializeCloudCacheArchives({
        version: 1,
        owners: {},
        unclaimed: [...state.cloudCacheArchives.unclaimed, ...(owned.length ? [{ scopeCache: {}, unscoped: owned }] : [])],
      }, {
        serializeRequest: serializeRequestAttachments,
        serializeCollection: serializeCollectionAttachments,
        serializeHistory: serializeHistoryAttachments,
      });
      return JSON.stringify({
        format: 'AirREST cloud cache recovery', version: 1, archives: safe.unclaimed,
        ...(state.cloudCacheArchives.unsupportedVersions?.length
          ? { unsupportedArchives: state.cloudCacheArchives.unsupportedVersions } : {}),
      }, null, 2);
    },

    importCloudCacheRecoveryBackup: (serialized) => {
      const imported = importCloudCacheRecoveryBackup(get().cloudCacheArchives, serialized);
      if (!imported.success) {
        return { success: false, archiveCount: 0, unsupportedArchiveCount: 0, error: imported.error };
      }
      set({
        cloudCacheArchives: normalizeCloudCacheArchives(imported.archives, {
          normalizeRequest: normalizePersistedRequestAttachments,
          normalizeCollections: (cols: Collection[]) => ensureUniqueCollectionItemIds(
            cols.map(normalizeCollectionAttachments),
          ),
          normalizeHistory: normalizeHistoryAttachments,
        })
      });
      return {
        success: true,
        archiveCount: imported.archiveCount,
        unsupportedArchiveCount: imported.unsupportedArchiveCount,
      };
    },

    recoverCloudCachesToOfflineWorkspaces: () => {
      if (!allowsOfflineWorkspace) return { success: false, workspaceCount: 0, error: 'Offline workspaces are disabled for this product.' };
      const state = get();
      const currentOwner = cloudCacheOwnerKey(state.cloudConfig, normalizeCloudApiUrl);
      const owned = isCloudSessionActive(state.cloudConfig) && currentOwner && state.cloudCacheOwner === currentOwner
        ? state.cloudCacheArchives.owners[currentOwner]?.unscoped || [] : [];
      const snapshots = [
        ...state.cloudCacheArchives.unclaimed.flatMap((archive) => [
          ...Object.values(archive.scopeCache), ...(archive.unscoped || []),
        ]),
        ...owned,
      ];
      if (!snapshots.length) return { success: false, workspaceCount: 0, error: 'No preserved workspace data is available.' };
      const now = Date.now();
      const recovered: OfflineWorkspace[] = [];
      const offlineScopeCache = { ...(state.offlineScopeCache || {}) };
      for (const [index, snapshot] of snapshots.entries()) {
        const id = `ws_recovered_${generateId()}`;
        recovered.push({ id, name: `Recovered workspace ${index + 1}`, createdAt: now, updatedAt: now });
        const restored = restoreWorkspaceResources(snapshot, createInitialTab);
        offlineScopeCache[id] = {
          ...restored,
          collections: restored.collections.map((collection) => ({
            ...cloneCollectionPreservingAttachments(collection), _origin: 'offline', _syncStatus: 'synced',
          })),
          environments: JSON.parse(JSON.stringify(restored.environments)),
          tabs: restored.tabs.map(cloneRequestPreservingAttachments),
          history: restored.history.map((entry) => ({
            ...entry,
            request: cloneRequestPreservingAttachments(entry.request),
            response: entry.response ? { ...entry.response } : undefined,
          })),
        };
      }
      set({ offlineWorkspaces: [...(state.offlineWorkspaces || [defaultOfflineWorkspace]), ...recovered], offlineScopeCache });
      return { success: true, workspaceCount: recovered.length };
    },

    refreshFeaturePolicy: async (force = false) => {
      if (isOfflineOnly) return null;
      const state = get();
      const { cloudConfig, featurePolicyFetchedAt, featurePolicyStatus } = state;
      if (!isCloudSessionActive(cloudConfig)) return null;
      const isFresh = featurePolicyFetchedAt !== null && Date.now() - featurePolicyFetchedAt < FEATURE_POLICY_TTL_MS;
      if (!force && isFresh && featurePolicyStatus === 'ready') return state.featurePolicy;

      const requestKey = `${refs.cloudSessionGeneration}:${cloudConfig.apiUrl}`;
      if (!force && activeFeaturePolicyPromise && activeFeaturePolicyKey === requestKey) {
        return activeFeaturePolicyPromise;
      }

      const operation = sessionOperations.begin();
      set({ featurePolicyStatus: 'loading' });
      const policyRef: { current: Promise<FeaturePolicy | null> | null } = { current: null };
      const fetchPromise = (async () => {
        try {
          const policy = await fetchFeaturePolicyForRuntime(cloudConfig.apiUrl, cloudConfig.token, cloudConfig.refreshToken, operation.controller.signal);
          if (!sessionOperations.isCurrent(operation)) return null;
          const now = Date.now();
          const prevMax = get().maxSeenTimestamp ?? 0;
          set({
            featurePolicy: policy,
            featurePolicyStatus: 'ready',
            featurePolicyFetchedAt: now,
            lastOnlineVerifiedAt: now,
            maxSeenTimestamp: Math.max(prevMax, now),
            verifiedThisBoot: true,
            cloudLockState: { locked: false, reason: null, lockedAt: null },
            lastKnownSessionPolicy: policy.session_policy ?? null,
            sessionPolicyStatus: policy.session_policy ? 'loaded' : 'unsupported',
          });
          return policy;
        } catch (err) {
          if (!sessionOperations.isCurrent(operation)) return null;
          console.error('Failed to refresh feature policy:', err);
          set({ featurePolicy: null, featurePolicyStatus: 'error', featurePolicyFetchedAt: null });
          return null;
        } finally {
          if (activeFeaturePolicyPromise === policyRef.current) {
            activeFeaturePolicyPromise = null;
            activeFeaturePolicyKey = null;
          }
          sessionOperations.complete(operation);
        }
      })();
      policyRef.current = fetchPromise;

      activeFeaturePolicyPromise = fetchPromise;
      activeFeaturePolicyKey = requestKey;
      return fetchPromise;
    },

    isFeatureEnabled: (feature: keyof FeatureFlags) => {
      const state = get();
      if (isOfflineOnly || state.workspaceMode === 'offline') return true;
      const isFresh = state.featurePolicyFetchedAt !== null && Date.now() - state.featurePolicyFetchedAt < FEATURE_POLICY_TTL_MS;
      return state.featurePolicyStatus === 'ready' && isFresh && state.featurePolicy?.flags[feature] === true;
    },

    isCapabilityEnabled: (capability: string) => {
      const state = get();
      if (isOfflineOnly || state.workspaceMode !== 'cloud') return false;
      return isServerCapabilityEnabled(state, capability, { ttlMs: FEATURE_POLICY_TTL_MS });
    },

    ensureCapability: async (capability: string, options?: { forceRefresh?: boolean }) => {
      const state = get();
      if (isOfflineOnly || state.workspaceMode !== 'cloud') return false;
      if (!isCloudSessionActive(state.cloudConfig)) return false;
      const forceRefresh = options?.forceRefresh === true;
      const isFresh =
        state.featurePolicyStatus === 'ready' &&
        state.featurePolicyFetchedAt !== null &&
        Date.now() - state.featurePolicyFetchedAt < FEATURE_POLICY_TTL_MS;
      let policy = state.featurePolicy;
      if (forceRefresh || !isFresh || !hasServerCapability(policy?.capabilities, capability)) {
        policy = await state.refreshFeaturePolicy(true);
      }
      return hasServerCapability(policy?.capabilities, capability);
    },
  };
}
