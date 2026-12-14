import type { SavedChain } from '../../types/api';
import {
  deleteSavedChain as deleteSavedChainStorage,
  listSavedChains as listSavedChainsStorage,
  saveSavedChain as saveSavedChainStorage,
} from '../../lib/chainStorage';
import type { ApiStoreState } from '../storeTypes';
import { generateId } from '../storeHelpers';
import type { StoreSliceContext } from '../sliceContext';

export type SavedChainsSlice = Pick<
  ApiStoreState,
  | 'refreshSavedChains'
  | 'upsertSavedChain'
  | 'removeSavedChain'
  | 'duplicateSavedChain'
>;

export function createSavedChainsSlice(ctx: StoreSliceContext): SavedChainsSlice {
  const { set, get } = ctx;

  return {
    refreshSavedChains: async (scopeKey) => {
      const list = await listSavedChainsStorage(scopeKey);
      set({ savedChains: list, savedChainsScopeKey: scopeKey });
      return list;
    },

    upsertSavedChain: async (scopeKey, chain) => {
      const saved = await saveSavedChainStorage(scopeKey, chain);
      const list = await listSavedChainsStorage(scopeKey);
      set((state) => ({
        savedChains: list,
        savedChainsScopeKey: scopeKey,
        openPerformanceTabs: (state.openPerformanceTabs || []).map((tab) =>
          tab.chainId === saved.id
            ? {
                ...tab,
                title: saved.name,
                chainDirty: false,
              }
            : tab
        ),
      }));
      return saved;
    },

    removeSavedChain: async (scopeKey, chainId) => {
      await deleteSavedChainStorage(chainId, scopeKey);
      const list = await listSavedChainsStorage(scopeKey);
      set((state) => ({
        savedChains: list,
        savedChainsScopeKey: scopeKey,
        openPerformanceTabs: (state.openPerformanceTabs || []).map((tab) =>
          tab.chainId === chainId
            ? {
                ...tab,
                chainId: undefined,
                chainDirty: true,
              }
            : tab
        ),
      }));
    },

    duplicateSavedChain: async (scopeKey, chainId) => {
      const existing = (get().savedChains || []).find((c) => c.id === chainId);
      if (!existing) return null;
      const now = Date.now();
      const copy: SavedChain = {
        ...existing,
        id: `chain_${generateId()}`,
        name: `${existing.name} (Copy)`,
        version: 1,
        steps: (existing.steps || []).map((s) => ({
          ...s,
          stepId: `step_${generateId()}`,
          extractors: (s.extractors || []).map((e) => ({ ...e, id: `ext_${generateId()}` })),
          ...(s.override ? { override: { ...s.override } } : {}),
          ...(s.condition
            ? {
                condition: {
                  ...s.condition,
                  rules: (s.condition.rules || []).map((r) => ({ ...r, id: `cond_${generateId()}` })),
                },
              }
            : {}),
          ...(s.retry
            ? {
                retry: {
                  ...s.retry,
                  ...(s.retry.pollUntil ? { pollUntil: { ...s.retry.pollUntil } } : {}),
                  ...(s.retry.failIf ? { failIf: { ...s.retry.failIf } } : {}),
                },
              }
            : {}),
        })),
        config: {
          ...existing.config,
          initialVariables: (existing.config?.initialVariables || []).map((v) => ({
            ...v,
            id: generateId(),
          })),
        },
        createdAt: now,
        updatedAt: now,
      };
      const saved = await saveSavedChainStorage(scopeKey, copy);
      const list = await listSavedChainsStorage(scopeKey);
      set({ savedChains: list, savedChainsScopeKey: scopeKey });
      return saved;
    },
  };
}
