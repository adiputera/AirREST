import type { StoredOAuth2Token } from '../../types/api';
import {
  deleteOAuth2Token as deleteOAuth2TokenStorage,
  deleteExpiredOAuth2Tokens as deleteExpiredOAuth2TokensStorage,
  listOAuth2Tokens as listOAuth2TokensStorage,
  saveOAuth2Token as saveOAuth2TokenStorage,
} from '../../lib/oauth2Storage';
import { buildPerfScopeKey } from '../../lib/perfStorage';
import type { ApiStoreState } from '../storeTypes';
import type { StoreSliceContext } from '../sliceContext';

export type OAuth2VaultSlice = Pick<
  ApiStoreState,
  | 'getActiveOAuth2ScopeKey'
  | 'refreshOAuth2Tokens'
  | 'saveOAuth2Token'
  | 'deleteOAuth2Token'
  | 'clearExpiredOAuth2Tokens'
>;

export function createOAuth2VaultSlice(ctx: StoreSliceContext): OAuth2VaultSlice {
  const { set, get } = ctx;

  return {
    getActiveOAuth2ScopeKey: () => {
      const s = get();
      return buildPerfScopeKey({
        workspaceMode: s.workspaceMode,
        activeOfflineWorkspaceId: s.activeOfflineWorkspaceId,
        cloudApiUrl: s.cloudConfig?.apiUrl,
        cloudUserId: s.cloudConfig?.user?.id,
        activeScopeType: s.cloudConfig?.activeScope?.type,
        activeScopeId: s.cloudConfig?.activeScope?.id,
      });
    },

    refreshOAuth2Tokens: async (scopeKey) => {
      const targetScope = scopeKey || get().getActiveOAuth2ScopeKey();
      const list = await listOAuth2TokensStorage(targetScope);
      if (!scopeKey || get().getActiveOAuth2ScopeKey() === targetScope) {
        const mapped: Record<string, StoredOAuth2Token> = {};
        for (const item of list) {
          mapped[item.id] = item;
        }
        set({ oauth2Tokens: mapped, oauth2TokensScopeKey: targetScope });
      }
      return list;
    },

    saveOAuth2Token: async (token, scopeKey) => {
      const targetScope = scopeKey || get().getActiveOAuth2ScopeKey();
      const saved = await saveOAuth2TokenStorage(targetScope, token);
      if (get().getActiveOAuth2ScopeKey() === targetScope) {
        set((state) => ({
          oauth2Tokens: {
            ...(state.oauth2Tokens || {}),
            [saved.id]: saved,
          },
          oauth2TokensScopeKey: targetScope,
        }));
      }
      return saved;
    },

    deleteOAuth2Token: async (tokenId, scopeKey) => {
      const targetScope = scopeKey || get().getActiveOAuth2ScopeKey();
      await deleteOAuth2TokenStorage(targetScope, tokenId);
      if (get().getActiveOAuth2ScopeKey() === targetScope) {
        set((state) => {
          const next = { ...(state.oauth2Tokens || {}) };
          delete next[tokenId];
          return { oauth2Tokens: next, oauth2TokensScopeKey: targetScope };
        });
      }
    },

    clearExpiredOAuth2Tokens: async (scopeKey) => {
      const targetScope = scopeKey || get().getActiveOAuth2ScopeKey();
      const removed = await deleteExpiredOAuth2TokensStorage(targetScope);
      await get().refreshOAuth2Tokens(targetScope);
      return removed;
    },
  };
}
