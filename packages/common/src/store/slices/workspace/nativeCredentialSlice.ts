/**
 * Native credential storage, cleanup queue, recovery, sign-out, and session eviction actions.
 *
 * @author Yusuf F. Adiputera
 */

import type {
  CloudConfig,
  FeaturePolicyStatus,
} from '../../../types/api';
import { appStorage, setItemInAllPersistenceCopies } from '../../../lib/storage';
import { normalizeCloudApiUrl } from '../../../lib/cloudApi';
import {
  cloudCacheOwnerKey,
} from '../../../workspace/cloudCacheArchive';
import { isCloudSessionActive } from '../../../workspace/cloudSession';
import {
  type ApiStoreState,
} from '../../storeTypes';
import {
  getNativeCredentialScope,
  sameNativeCredentialScope,
} from '../../storeHelpers';
import type { StoreSliceContext } from '../../sliceContext';
import type { NativeCredentialOperationState } from './workspaceSliceShared';

export type NativeCredentialSlice = Pick<
  ApiStoreState,
  | 'setCloudSession'
  | 'clearCloudCredentials'
  | 'setNativeCredentialState'
  | 'persistStoreState'
  | 'persistNativeCredentialState'
  | 'completePendingCredentialCleanup'
  | 'recoverNativeCredentials'
  | 'signOutCloud'
  | 'evictCloudSession'
>;

/**
 * Creates the `NativeCredentialSlice` store slice bound to the shared slice context.
 *
 * @param ctx Shared store context containing state accessors, clients, refs, and helpers.
 * @return Slice action handlers for this workspace sub-domain.
 */
export function createNativeCredentialSlice(ctx: StoreSliceContext, credState: NativeCredentialOperationState): NativeCredentialSlice {
  const {
    set,
    get,
    customStorage,
    credentialStorage,
    persistCloudCredentials: _persistCloudCredentials,
    isOfflineOnly,
    refs,
    helpers,
  } = ctx;

  
  
  const {
    invalidateAsyncOperations,
    getPersistOptions,
    flushStorePersistence,
  } = helpers;

  // shared credState.operation provided by composer
  let nativeCredentialQueue: Promise<void> = Promise.resolve();
  let cleanupInFlight: Promise<boolean> | null = null;
  let signOutInFlight: Promise<{ success: boolean; error?: string }> | null = null;

  function enqueueNativeCredentialOperation<T>(operation: () => Promise<T>): Promise<T> {
    const task = nativeCredentialQueue.then(operation, operation);
    nativeCredentialQueue = task.then(() => undefined, () => undefined);
    return task;
  }

  const nativeCredentialRecordMatches = (
    expected: { accessToken: string; refreshToken?: string; expiresAt?: string },
    actual: { accessToken: string; refreshToken?: string; expiresAt?: string } | null,
  ) => Boolean(actual && actual.accessToken === expected.accessToken &&
    actual.refreshToken === expected.refreshToken && actual.expiresAt === expected.expiresAt);

  return {
    setCloudSession: async (updates) => {
      if (isOfflineOnly) return;
      const current = get().cloudConfig;
      const next = { ...current, ...updates };
      const isProviderSession = next.sessionKind === 'provider';
      if (credentialStorage && !isProviderSession && next.token) {
        const scope = getNativeCredentialScope(next);
        if (!scope) throw new Error('Cannot save cloud credentials without a server and signed-in account.');
        const record = {
          accessToken: next.token,
          ...(next.refreshToken ? { refreshToken: next.refreshToken } : {}),
          ...(next.tokenExpiresAt ? { expiresAt: next.tokenExpiresAt } : {}),
        };
        const operation = ++credState.operation;
        await enqueueNativeCredentialOperation(async () => {
          if (operation !== credState.operation || refs.isStoreDisposed) return;
          await credentialStorage.write(scope, record);
          if (operation !== credState.operation || refs.isStoreDisposed) return;
          const confirmed = await credentialStorage.read(scope);
          if (!nativeCredentialRecordMatches(record, confirmed)) {
            throw new Error('Protected credential storage did not confirm the saved session.');
          }
          if (operation !== credState.operation || refs.isStoreDisposed) return;
          const cleanupPending = Boolean(
            get().nativeCredentialCleanupPending || get().nativeCredentialState?.phase === 'cleanup-pending',
          );
          get().setNativeCredentialState({
            version: 1,
            scope,
            phase: cleanupPending ? 'cleanup-pending' : 'ready',
          });
          get().setCloudConfig(updates);
          if (cleanupPending) {
            void get().completePendingCredentialCleanup().catch(() => undefined);
          }
        });
        return;
      }
      get().setCloudConfig(updates);
    },

    clearCloudCredentials: async (requestedScope) => {
      const scope = requestedScope || getNativeCredentialScope(get().cloudConfig);
      if (!credentialStorage || !scope) return;
      credState.operation += 1;
      await enqueueNativeCredentialOperation(async () => {
        await credentialStorage.remove(scope);
      });
    },

    setNativeCredentialState: (nativeCredentialState) => set({ nativeCredentialState }),

    persistStoreState: async () => {
      await flushStorePersistence();
    },

    persistNativeCredentialState: async () => {
      const options = getPersistOptions();
      const partialize = options.partialize;
      const persistedState = partialize ? partialize(get()) : get();
      const serialized = JSON.stringify({ state: persistedState, version: options.version ?? 0 });
      const name = options.name;
      if (!name) throw new Error('Application storage has no persistence key.');
      if (customStorage === appStorage) {
        await setItemInAllPersistenceCopies(name, serialized);
      } else {
        await customStorage.setItem(name, serialized);
      }
    },

    completePendingCredentialCleanup: async () => {
      if (!credentialStorage || refs.isStoreDisposed) return false;
      if (cleanupInFlight) return cleanupInFlight;
      const task = (async () => {
        const current = get();
        if (current.nativeCredentialState?.phase === 'legacy-pending') return false;
        if (!current.nativeCredentialCleanupPending && current.nativeCredentialState?.phase !== 'cleanup-pending') {
          return true;
        }
        if (!current.nativeCredentialCleanupPending) {
          set({ nativeCredentialCleanupPending: true });
        }
        await get().persistNativeCredentialState();
        if (refs.isStoreDisposed) return false;
        if (get().nativeCredentialState?.phase === 'legacy-pending') return false;
        set((state) => ({
          nativeCredentialCleanupPending: false,
          ...(state.nativeCredentialState?.phase === 'cleanup-pending'
            ? { nativeCredentialState: { ...state.nativeCredentialState, phase: 'ready' } }
            : {}),
        }));
        return true;
      })().finally(() => {
        cleanupInFlight = null;
      });
      cleanupInFlight = task;
      return task;
    },

    recoverNativeCredentials: async (options) => {
      const isCancelled = () => refs.isStoreDisposed || Boolean(options?.isCancelled?.());
      if (!credentialStorage || isCancelled() || isOfflineOnly) return;

      const initialConfig = get().cloudConfig;
      const scope = getNativeCredentialScope(initialConfig);
      if (!scope || initialConfig.sessionKind === 'provider') {
        if (
          (get().nativeCredentialCleanupPending || get().nativeCredentialState?.phase === 'cleanup-pending') &&
          get().nativeCredentialState?.phase !== 'legacy-pending'
        ) {
          await get().completePendingCredentialCleanup();
        }
        return;
      }

      const initialGeneration = refs.cloudSessionGeneration;
      const initialNativeState = get().nativeCredentialState;
      const operation = ++credState.operation;
      const hasCurrentScope = () =>
        !isCancelled() &&
        sameNativeCredentialScope(getNativeCredentialScope(get().cloudConfig), scope) &&
        sameNativeCredentialScope(get().nativeCredentialState?.scope, scope);
      const isCurrentRestore = () =>
        operation === credState.operation &&
        refs.cloudSessionGeneration === initialGeneration &&
        hasCurrentScope();

      const applyRestoredTokens = (record: {
        accessToken: string;
        refreshToken?: string;
        expiresAt?: string;
      }) => {
        const before = get();
        const currentConfig = before.cloudConfig;
        if (!sameNativeCredentialScope(getNativeCredentialScope(currentConfig), scope) || currentConfig.sessionKind === 'provider') {
          return;
        }
        const nextConfig: CloudConfig = {
          ...currentConfig,
          token: record.accessToken,
          refreshToken: record.refreshToken,
          tokenExpiresAt: record.expiresAt,
        };
        const nextOwner = isCloudSessionActive(nextConfig) ? cloudCacheOwnerKey(nextConfig, normalizeCloudApiUrl) : null;
        const preservesVerifiedOwner = Boolean(
          nextOwner &&
          before.cloudCacheOwner === nextOwner &&
          sameNativeCredentialScope(before.nativeCredentialState?.scope, scope),
        );
        if (!preservesVerifiedOwner) {
          get().setCloudConfig({
            token: record.accessToken,
            refreshToken: record.refreshToken,
            tokenExpiresAt: record.expiresAt,
          });
          return;
        }
        if (!currentConfig.token) {
          invalidateAsyncOperations({ session: true });
        }
        set((state) => ({
          cloudConfig: {
            ...state.cloudConfig,
            token: record.accessToken,
            refreshToken: record.refreshToken,
            tokenExpiresAt: record.expiresAt,
          },
          featurePolicy: null,
          featurePolicyStatus: 'idle' as FeaturePolicyStatus,
          featurePolicyFetchedAt: null,
        }));
        if (isCloudSessionActive(get().cloudConfig)) {
          void get().refreshFeaturePolicy(true);
        }
      };

      const restoreRecord = async (record: {
        accessToken: string;
        refreshToken?: string;
        expiresAt?: string;
      }) => {
        if (!isCurrentRestore()) return;
        const requiresCleanup =
          initialNativeState?.phase === 'legacy-pending' ||
          initialNativeState?.phase === 'cleanup-pending' ||
          Boolean(get().nativeCredentialCleanupPending);
        if (requiresCleanup) {
          set({
            nativeCredentialCleanupPending: true,
            nativeCredentialState: { version: 1, scope, phase: 'cleanup-pending' },
          });
        }
        applyRestoredTokens(record);
        if (!requiresCleanup) return;
        if (!hasCurrentScope() || operation !== credState.operation || get().cloudConfig.token !== record.accessToken) {
          return;
        }
        await get().completePendingCredentialCleanup();
      };

      await enqueueNativeCredentialOperation(async () => {
        if (!isCurrentRestore()) return;
        let vaulted: { accessToken: string; refreshToken?: string; expiresAt?: string } | null;
        try {
          vaulted = await credentialStorage.read(scope);
        } catch (error) {
          if (
            (get().nativeCredentialCleanupPending || get().nativeCredentialState?.phase === 'cleanup-pending') &&
            get().nativeCredentialState?.phase !== 'legacy-pending' &&
            !get().cloudConfig.token
          ) {
            await get().completePendingCredentialCleanup().catch(() => false);
          }
          throw error;
        }
        if (!isCurrentRestore()) return;

        if (vaulted) {
          await restoreRecord(vaulted);
          return;
        }

        const latestCurrent = get().cloudConfig;
        if (!latestCurrent.token) {
          if (
            (get().nativeCredentialCleanupPending || get().nativeCredentialState?.phase === 'cleanup-pending') &&
            get().nativeCredentialState?.phase !== 'legacy-pending'
          ) {
            await get().completePendingCredentialCleanup().catch(() => false);
          }
          if (!isCurrentRestore()) return;
          get().logoutCloud();
          return;
        }

        const legacyRecord = {
          accessToken: latestCurrent.token,
          ...(latestCurrent.refreshToken ? { refreshToken: latestCurrent.refreshToken } : {}),
          ...(latestCurrent.tokenExpiresAt ? { expiresAt: latestCurrent.tokenExpiresAt } : {}),
        };
        await credentialStorage.write(scope, legacyRecord);
        if (!isCurrentRestore()) return;
        const confirmed = await credentialStorage.read(scope);
        if (!isCurrentRestore()) return;
        if (!nativeCredentialRecordMatches(legacyRecord, confirmed)) {
          throw new Error('Protected credential storage did not confirm the migrated session.');
        }
        await restoreRecord(legacyRecord);
      });
    },

    signOutCloud: async (options) => {
      if (signOutInFlight) return signOutInFlight;
      const task = (async () => {
        const generation = get().getCloudSessionGeneration();
        const config = get().cloudConfig;
        const credentialScope = getNativeCredentialScope(config);
        try {
          await options?.authProvider?.signOut?.({
            apiUrl: config.apiUrl || '',
            user: config.user,
            accessToken: config.token,
            refreshToken: config.refreshToken,
          });
        } catch (error) {
          console.warn('Provider sign-out failed:', error);
        }
        if (refs.isStoreDisposed || get().getCloudSessionGeneration() !== generation || get().cloudConfig !== config) {
          return { success: false };
        }
        if (credentialScope && config.sessionKind !== 'provider') {
          try {
            await get().clearCloudCredentials(credentialScope);
          } catch (error) {
            console.warn('Sign-out could not clear protected credentials:', error);
            const message = 'Sign-out could not clear protected credentials. Please try again.';
            if (!refs.isStoreDisposed && get().getCloudSessionGeneration() === generation) {
              set({ syncStatus: 'error', syncError: message });
            }
            return { success: false, error: message };
          }
        }
        if (refs.isStoreDisposed || get().getCloudSessionGeneration() !== generation || get().cloudConfig !== config) {
          return { success: false };
        }
        get().logoutCloud({
          purgeArchives: options?.purgeArchives,
          purgeUnclaimed: options?.purgeUnclaimed,
        });
        return { success: true };
      })().finally(() => {
        signOutInFlight = null;
      });
      signOutInFlight = task;
      return task;
    },

    evictCloudSession: (requestedScope, options) => {
      const currentConfig = get().cloudConfig;
      const scope = requestedScope || getNativeCredentialScope(currentConfig);
      if (scope && currentConfig.sessionKind !== 'provider') {
        void get().clearCloudCredentials(scope).catch((error: unknown) => {
          console.warn('Could not remove expired credentials:', error);
        });
      }
      const purgeArchives = Boolean(options?.purgeArchives);
      const purgeUnclaimed = options?.purgeUnclaimed ?? purgeArchives;
      get().logoutCloud({ purgeArchives, purgeUnclaimed, dropMismatchedArchive: true });
    },

  };
}
