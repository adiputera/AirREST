import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { isJwtExpired, SESSION_EXPIRED_MESSAGE } from '@airrest/common/cloud';
import { bootstrapLastOnlineVerifiedAt } from '@airrest/common/session-lease';
import { User, FeaturePolicy, ServerCapabilities, SessionPolicy, SessionPolicyStatus } from '../types';
import { resolveAuthorizedTab } from '../lib/permissions';
import { hubExtensions } from '../extensions/hubExtensions';
import {
  ALLOW_CUSTOM_API_URL,
  DEFAULT_API_URL,
  validateHubApiUrl,
  registerHubTokenRefresh,
  registerHubAuthEvicted,
  registerHubTokenProvider,
  registerHubOnlineVerified,
  invalidateHubSession,
} from '../lib/api';

export type HubTab = 'teams' | 'projects' | 'users' | 'feature-policy' | 'audit' | 'trash' | (string & {});

function normalizeTabForUser(
  tab: HubTab,
  user: User | null,
  serverCapabilities?: ServerCapabilities | null,
): HubTab {
  return resolveAuthorizedTab(tab, user, hubExtensions.extraTabs, serverCapabilities) as HubTab;
}

const signedOutState = {
  user: null,
  token: null,
  refreshToken: null,
  tokenExpiresAt: null,
  activeTab: 'teams' as HubTab,
  selectedTeamId: null,
  selectedProjectId: null,
  featurePolicy: null,
  featurePolicyFetchedAt: null,
  lastOnlineVerifiedAt: null,
  maxSeenTimestamp: null,
  lastKnownSessionPolicy: null,
  sessionPolicyStatus: 'unknown' as SessionPolicyStatus,
  verifiedThisBoot: false,
};

interface HubStoreState {
  apiUrl: string;
  token: string | null;
  refreshToken: string | null;
  tokenExpiresAt: string | null;
  user: User | null;

  activeTab: HubTab;
  selectedTeamId: string | null;
  selectedProjectId: string | null;

  featurePolicy: FeaturePolicy | null;
  featurePolicyFetchedAt: number | null;
  lastOnlineVerifiedAt: number | null;
  maxSeenTimestamp: number | null;
  lastKnownSessionPolicy: SessionPolicy | null;
  sessionPolicyStatus: SessionPolicyStatus;
  verifiedThisBoot: boolean;
  authNotice: string | null;

  setApiUrl: (url: string) => void;
  setAuth: (user: User, token: string, refreshToken: string, expiresAt: string) => void;
  applyAuthSession: (user: User, token: string, refreshToken: string, expiresAt: string) => void;
  updateUser: (user: User) => void;
  updateTokens: (token: string, refreshToken: string, expiresAt: string) => void;
  logout: (notice?: string | null) => void;
  setAuthNotice: (notice: string | null) => void;
  setActiveTab: (tab: HubTab) => void;
  setSelectedTeamId: (teamId: string | null) => void;
  setSelectedProjectId: (projectId: string | null) => void;
  setFeaturePolicy: (policy: FeaturePolicy | null, fetchedAt?: number) => void;
  recordOnlineVerification: (verifiedAtMs?: number) => void;
  recordTimestampWatermark: (timestampMs?: number) => void;
}

export const useHubStore = create<HubStoreState>()(
  persist(
    (set) => ({
      apiUrl: DEFAULT_API_URL,
      token: null,
      refreshToken: null,
      tokenExpiresAt: null,
      user: null,

      activeTab: 'teams',
      selectedTeamId: null,
      selectedProjectId: null,

      featurePolicy: null,
      featurePolicyFetchedAt: null,
      lastOnlineVerifiedAt: null,
      maxSeenTimestamp: null,
      lastKnownSessionPolicy: null,
      sessionPolicyStatus: 'unknown',
      verifiedThisBoot: false,
      authNotice: null,

      setApiUrl: (url) => set((state) => {
        const apiUrl = validateHubApiUrl(url);
        if (apiUrl === state.apiUrl) return state;
        invalidateHubSession();
        return { ...signedOutState, authNotice: null, apiUrl };
      }),
      setAuth: (user, token, refreshToken, tokenExpiresAt) => {
        invalidateHubSession();
        const now = Date.now();
        set({
          ...signedOutState,
          authNotice: null,
          user,
          token,
          refreshToken,
          tokenExpiresAt,
          lastOnlineVerifiedAt: now,
          maxSeenTimestamp: now,
          verifiedThisBoot: true,
        });
      },
      applyAuthSession: (user, token, refreshToken, tokenExpiresAt) => {
        invalidateHubSession();
        const now = Date.now();
        set((state) => ({
          authNotice: null,
          user,
          token,
          refreshToken,
          tokenExpiresAt,
          lastOnlineVerifiedAt: now,
          maxSeenTimestamp: Math.max(state.maxSeenTimestamp ?? 0, now),
          verifiedThisBoot: true,
          activeTab: normalizeTabForUser(state.activeTab, user, state.featurePolicy?.capabilities),
        }));
      },
      updateUser: (user) => set((state) => ({
        user,
        activeTab: normalizeTabForUser(state.activeTab, user, state.featurePolicy?.capabilities),
      })),
      updateTokens: (token, refreshToken, tokenExpiresAt) =>
        set({ token, refreshToken, tokenExpiresAt }),
      logout: (notice = null) => {
        invalidateHubSession();
        set({ ...signedOutState, authNotice: typeof notice === 'string' ? notice : null });
      },
      setAuthNotice: (authNotice) => set({ authNotice }),
      setActiveTab: (activeTab) => set((state) => ({
        activeTab: normalizeTabForUser(activeTab, state.user, state.featurePolicy?.capabilities),
      })),
      setSelectedTeamId: (selectedTeamId) => set({ selectedTeamId, selectedProjectId: null }),
      setSelectedProjectId: (selectedProjectId) => set({ selectedProjectId }),
      setFeaturePolicy: (featurePolicy, fetchedAt = Date.now()) =>
        set((state) => ({
          featurePolicy,
          featurePolicyFetchedAt: featurePolicy ? fetchedAt : null,
          activeTab: normalizeTabForUser(state.activeTab, state.user, featurePolicy?.capabilities),
          ...(featurePolicy
            ? {
                lastOnlineVerifiedAt: fetchedAt,
                maxSeenTimestamp: Math.max(state.maxSeenTimestamp ?? 0, fetchedAt),
                verifiedThisBoot: true,
                lastKnownSessionPolicy: featurePolicy.session_policy ?? null,
                sessionPolicyStatus: featurePolicy.session_policy ? 'loaded' : 'unsupported',
              }
            : {}),
        })),
      recordOnlineVerification: (verifiedAtMs = Date.now()) =>
        set((state) => {
          if (!state.token) return state;
          return {
            lastOnlineVerifiedAt: verifiedAtMs,
            maxSeenTimestamp: Math.max(state.maxSeenTimestamp ?? 0, verifiedAtMs),
            verifiedThisBoot: true,
          };
        }),
      recordTimestampWatermark: (timestampMs = Date.now()) =>
        set((state) => {
          if (!state.token) return state;
          if (state.maxSeenTimestamp !== null && timestampMs <= state.maxSeenTimestamp) return state;
          return { maxSeenTimestamp: timestampMs };
        }),
    }),
    {
      name: 'airrest-hub-storage-v1',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        apiUrl: state.apiUrl,
        token: state.token,
        refreshToken: state.refreshToken,
        tokenExpiresAt: state.tokenExpiresAt,
        user: state.user,
        selectedTeamId: state.selectedTeamId,
        selectedProjectId: state.selectedProjectId,
        featurePolicy: state.featurePolicy,
        featurePolicyFetchedAt: state.featurePolicyFetchedAt,
        lastOnlineVerifiedAt: state.lastOnlineVerifiedAt,
        maxSeenTimestamp: state.maxSeenTimestamp,
        lastKnownSessionPolicy: state.lastKnownSessionPolicy,
        sessionPolicyStatus: state.sessionPolicyStatus,
      }),
      merge: (persistedState: any, currentState) => {
        const merged = { ...currentState, ...(persistedState as object) };
        // If VITE_API_URL is configured and different from persisted apiUrl, or persisted apiUrl points to vercel while in local dev
        const isPersistedVercel = typeof persistedState?.apiUrl === 'string' && persistedState.apiUrl.includes('vercel.app');
        if (
          (import.meta.env.VITE_API_URL && persistedState?.apiUrl === 'http://localhost:8080' && DEFAULT_API_URL !== persistedState.apiUrl) ||
          (DEFAULT_API_URL === 'http://localhost:8080' && isPersistedVercel) ||
          (ALLOW_CUSTOM_API_URL === false && persistedState != null && (persistedState.apiUrl !== DEFAULT_API_URL || merged.apiUrl !== DEFAULT_API_URL))
        ) {
          invalidateHubSession();
          return { ...merged, ...signedOutState, apiUrl: DEFAULT_API_URL };
        }
        try {
          merged.apiUrl = validateHubApiUrl(merged.apiUrl);
        } catch {
          invalidateHubSession();
          return { ...merged, ...signedOutState, authNotice: null, apiUrl: DEFAULT_API_URL };
        }
        if (merged.token && merged.refreshToken && isJwtExpired(merged.refreshToken)) {
          invalidateHubSession();
          return { ...merged, ...signedOutState, authNotice: SESSION_EXPIRED_MESSAGE };
        }
        merged.verifiedThisBoot = false;
        if (!merged.sessionPolicyStatus) {
          merged.sessionPolicyStatus = merged.lastKnownSessionPolicy ? 'loaded' : 'unknown';
        }
        if (merged.token && merged.lastOnlineVerifiedAt == null) {
          merged.lastOnlineVerifiedAt = bootstrapLastOnlineVerifiedAt({
            lastOnlineVerifiedAt: merged.lastOnlineVerifiedAt,
            token: merged.token,
          });
        }
        return merged;
      },
    }
  )
);

// Register silent token refresh callback to persist renewed tokens
registerHubTokenRefresh((newTokens) => {
  if (useHubStore.getState().refreshToken !== newTokens.previousRefreshToken) return;
  useHubStore.getState().updateTokens(newTokens.token, newTokens.refreshToken, newTokens.expiresAt);
});

registerHubTokenProvider?.(() => {
  const { apiUrl, token, refreshToken } = useHubStore.getState();
  return { apiUrl, token, refreshToken };
});

registerHubOnlineVerified?.((verifiedAtMs) => {
  useHubStore.getState().recordOnlineVerification(verifiedAtMs);
});

// Register auth eviction callback to automatically log out if account is deleted/deactivated
registerHubAuthEvicted((evictedSession) => {
  const current = useHubStore.getState();
  if (evictedSession) {
    if (evictedSession.refreshToken && current.refreshToken && evictedSession.refreshToken !== current.refreshToken) {
      return;
    }
    if (evictedSession.token && current.token && evictedSession.token !== current.token) {
      return;
    }
  }
  useHubStore.getState().logout(evictedSession?.reason || null);
});
