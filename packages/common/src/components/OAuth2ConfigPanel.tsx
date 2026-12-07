'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Check,
  Compass,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  AuthConfig,
  JwtAlgorithm,
  OAuth2ClientAuthMethod,
  OAuth2Config,
  OAuth2ExtraParam,
  OAuth2ExtraParamTarget,
  OAuth2GrantType,
  OAuth2JwtAssertionMode,
  OAuth2PkceChallengeMethod,
  OAuth2TokenSource,
  StoredOAuth2Token,
} from '../types/api';
import { useApiStore } from '../store/useApiStore';
import { useStoreContext } from '../store/storeContext';
import { usePlatformAdapter } from '../context';
import {
  buildOAuth2AuthorizationUrl,
  canAutoRefreshOAuth2,
  computePkceCodeChallenge,
  exchangeOAuth2Token,
  generateOAuth2State,
  generatePkceCodeVerifier,
  parseOAuth2CallbackInput,
  pollDeviceAccessToken,
  requestDeviceAuthorization,
} from '../lib/oauth2Client';
import {
  buildOidcDiscoveryUrl,
  computeOidcAutoFillPatch,
  fetchOidcDiscoveryDocument,
  type OidcDiscoveryDocument,
} from '../lib/oidcDiscovery';
import { JWT_ALGORITHMS, isHmacJwtAlgorithm } from '../lib/jwtSigner';
import { isOAuth2TokenExpired } from '../lib/oauth2Storage';
import { interpolateVariables } from '../lib/fetcher';
import {
  buildVariableMap,
  findCollectionContainingItem,
  resolveEffectiveVariables,
} from '../lib/variables';
import { VariableInput } from './VariableInput';
import { OAuth2ManageTokensModal } from './OAuth2ManageTokensModal';
import { OAuth2ManualCallbackModal } from './OAuth2ManualCallbackModal';

export interface OAuth2ConfigPanelProps {
  auth: AuthConfig;
  onChange: (updates: Partial<AuthConfig>) => void;
  maskResetKey: string;
  readOnly?: boolean;
}

const GRANT_TYPE_OPTIONS: ReadonlyArray<{ value: OAuth2GrantType; label: string }> = [
  { value: 'authorization_code_with_pkce', label: 'Authorization Code (with PKCE)' },
  { value: 'authorization_code', label: 'Authorization Code' },
  { value: 'implicit', label: 'Implicit' },
  { value: 'client_credentials', label: 'Client Credentials' },
  { value: 'password_credentials', label: 'Password Credentials' },
  { value: 'refresh_token', label: 'Refresh Token' },
  { value: 'device_code', label: 'Device Authorization (RFC 8628)' },
  { value: 'jwt_bearer', label: 'JWT Bearer (RFC 7523)' },
];

const EXTRA_PARAM_TARGETS: ReadonlyArray<{ value: OAuth2ExtraParamTarget; label: string }> = [
  { value: 'auth', label: 'Auth Request' },
  { value: 'token', label: 'Token Request' },
  { value: 'refresh', label: 'Refresh Request' },
];

function createFlowId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `oauthflow_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function defaultCallbackSuggestion(platformId?: string): string {
  if (platformId === 'desktop') return 'http://127.0.0.1/callback';
  return 'https://localhost/callback';
}

export const OAuth2ConfigPanel: React.FC<OAuth2ConfigPanelProps> = ({
  auth,
  onChange,
  maskResetKey,
  readOnly = false,
}) => {
  const activeStore = useStoreContext() || useApiStore;
  const runtimeAdapter = usePlatformAdapter();

  const environments = activeStore((s) => s.environments);
  const activeEnvironmentId = activeStore((s) => s.activeEnvironmentId);
  const collections = activeStore((s) => s.collections);
  const activeTabId = activeStore((s) => s.activeTabId);
  const selectedContainerTabId = activeStore((s) => s.selectedContainerTabId);
  const openContainerTabs = activeStore((s) => s.openContainerTabs);
  const oauth2Tokens = activeStore((s) => s.oauth2Tokens);
  const saveOAuth2Token = activeStore((s) => s.saveOAuth2Token);
  const deleteOAuth2Token = activeStore((s) => s.deleteOAuth2Token);
  const clearExpiredOAuth2Tokens = activeStore((s) => s.clearExpiredOAuth2Tokens);

  const oauth2: OAuth2Config = auth?.oauth2 || {};
  const grantType: OAuth2GrantType = oauth2.grantType || 'authorization_code_with_pkce';
  const addTokenTo = oauth2.addTokenTo === 'query' ? 'query' : 'header';
  const headerPrefix = oauth2.headerPrefix !== undefined ? oauth2.headerPrefix : 'Bearer';
  const queryParamKey = oauth2.queryParamKey ?? 'access_token';
  const tokenSource: OAuth2TokenSource = oauth2.tokenSource === 'id_token' ? 'id_token' : 'access_token';
  const autoRefresh = oauth2.autoRefresh !== false;
  const challengeMethod: OAuth2PkceChallengeMethod = oauth2.pkceMethod === 'plain' ? 'plain' : 'S256';
  const clientAuthentication: OAuth2ClientAuthMethod =
    oauth2.clientAuthentication === 'header' ? 'header' : 'body';

  const selectedToken = oauth2.selectedTokenId ? oauth2Tokens?.[oauth2.selectedTokenId] : undefined;
  const sortedSavedTokens = useMemo(
    () =>
      Object.values(oauth2Tokens || {}).sort(
        (a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0)
      ),
    [oauth2Tokens]
  );

  // Resolve owning collection + active environment variables for live token flows
  const effectiveVariables = useMemo(() => {
    const activeEnv = environments.find((e) => e.id === activeEnvironmentId);
    const activeContainer = (openContainerTabs || []).find((c) => c.id === selectedContainerTabId);
    const owningCol = activeContainer
      ? collections.find((c) => c.id === activeContainer.collectionId)
      : findCollectionContainingItem(collections, activeTabId);
    return resolveEffectiveVariables({
      collectionVariables: buildVariableMap(owningCol?.variables),
      environmentVariables: buildVariableMap(activeEnv?.variables),
    });
  }, [environments, activeEnvironmentId, openContainerTabs, selectedContainerTabId, collections, activeTabId]);

  const interpolate = (input: string) => interpolateVariables(input, effectiveVariables);

  const [showAdvanced, setShowAdvanced] = useState(
    () => Array.isArray(oauth2.extraParams) && oauth2.extraParams.length > 0
  );
  const [isObtaining, setIsObtaining] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [copiedCallback, setCopiedCallback] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [devicePrompt, setDevicePrompt] = useState<{
    userCode: string;
    verificationUri: string;
    verificationUriComplete?: string;
    expiresAt: number;
    intervalSeconds: number;
    attempts: number;
    lastErrorCode?: string;
  } | null>(null);
  const [deviceCountdownSec, setDeviceCountdownSec] = useState<number>(0);
  const [copiedUserCode, setCopiedUserCode] = useState(false);
  const [isManageOpen, setIsManageOpen] = useState(false);
  const [oidcIssuerInput, setOidcIssuerInput] = useState('');
  const [isDiscoveringOidc, setIsDiscoveringOidc] = useState(false);
  const [oidcStatus, setOidcStatus] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [oidcDiscoveredDoc, setOidcDiscoveredDoc] = useState<OidcDiscoveryDocument | null>(null);
  const [pendingOidcOverwrite, setPendingOidcOverwrite] = useState<{
    doc: OidcDiscoveryDocument;
    conflicts: Array<{ label: string; currentValue: string; discoveredValue: string }>;
  } | null>(null);
  const [manualModalState, setManualModalState] = useState<{
    isOpen: boolean;
    grantType: OAuth2GrantType;
    authorizationUrl: string;
    expectedState: string;
    effectiveCallbackUrl: string;
    codeVerifier?: string;
  } | null>(null);

  const flowAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      flowAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    setStatusMessage(null);
    setDevicePrompt(null);
    setOidcStatus(null);
    setPendingOidcOverwrite(null);
    setOidcDiscoveredDoc(null);
  }, [maskResetKey]);

  useEffect(() => {
    if (!devicePrompt) {
      setDeviceCountdownSec(0);
      return;
    }
    const updateRemaining = () => {
      setDeviceCountdownSec(Math.max(0, Math.ceil((devicePrompt.expiresAt - Date.now()) / 1000)));
    };
    updateRemaining();
    const timer = setInterval(updateRemaining, 1000);
    return () => clearInterval(timer);
  }, [devicePrompt]);

  const updateOAuth2 = (patch: Partial<OAuth2Config>) => {
    if (readOnly) return;
    onChange({
      oauth2: {
        ...oauth2,
        ...patch,
      },
    });
  };

  const usesAuthEndpoint =
    grantType === 'authorization_code' ||
    grantType === 'authorization_code_with_pkce' ||
    grantType === 'implicit';
  const usesTokenEndpoint = grantType !== 'implicit';

  const handleOidcDiscover = async () => {
    if (readOnly || isDiscoveringOidc) return;
    const resolvedIssuer = interpolate(oidcIssuerInput).trim();
    if (!resolvedIssuer) {
      setOidcStatus({ kind: 'error', text: 'Enter an OIDC Issuer URL or .well-known URL first.' });
      return;
    }
    setIsDiscoveringOidc(true);
    setOidcStatus(null);
    setPendingOidcOverwrite(null);
    try {
      const { discoveryUrl, document } = await fetchOidcDiscoveryDocument(resolvedIssuer, {
        adapter: runtimeAdapter || undefined,
      });
      setOidcDiscoveredDoc(document);
      const result = computeOidcAutoFillPatch(document, oauth2, { overwriteExisting: false });
      if (Object.keys(result.patch).length > 0) {
        updateOAuth2(result.patch);
      }
      if (result.conflicts.length > 0) {
        setPendingOidcOverwrite({
          doc: document,
          conflicts: result.conflicts.map((c) => ({
            label: c.label,
            currentValue: c.currentValue,
            discoveredValue: c.discoveredValue,
          })),
        });
      }
      const appliedText =
        result.appliedFields.length > 0
          ? `Populated ${result.appliedFields.join(', ')} from ${discoveryUrl}.`
          : `Discovered ${discoveryUrl} (existing fields kept).`;
      setOidcStatus({ kind: 'success', text: appliedText });
    } catch (err) {
      setOidcStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'OIDC discovery failed.',
      });
    } finally {
      setIsDiscoveringOidc(false);
    }
  };

  const handleApplyOidcOverwrite = () => {
    if (!pendingOidcOverwrite || readOnly) return;
    const result = computeOidcAutoFillPatch(pendingOidcOverwrite.doc, oauth2, {
      overwriteExisting: true,
    });
    if (Object.keys(result.patch).length > 0) {
      updateOAuth2(result.patch);
    }
    setPendingOidcOverwrite(null);
    setOidcStatus({ kind: 'success', text: 'Updated existing OAuth 2.0 fields from OIDC discovery.' });
  };

  const toggleSuggestedScope = (scopeName: string) => {
    if (readOnly) return;
    const currentTokens = String(oauth2.scope ?? '')
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const exists = currentTokens.includes(scopeName);
    const next = exists ? currentTokens.filter((s) => s !== scopeName) : [...currentTokens, scopeName];
    updateOAuth2({ scope: next.join(' ') });
  };

  const handleCopyCallback = async () => {
    const val = oauth2.callbackUrl?.trim() || defaultCallbackSuggestion(runtimeAdapter?.platformId);
    try {
      await navigator.clipboard?.writeText?.(val);
      setCopiedCallback(true);
      setTimeout(() => setCopiedCallback(false), 1800);
    } catch {
      // ignore
    }
  };

  const saveTokenAndSelect = async (params: {
    accessToken: string;
    tokenType?: string;
    refreshToken?: string;
    idToken?: string;
    scope?: string;
    expiresIn?: number;
    expiresAt?: number;
    targetGrantType: OAuth2GrantType;
  }) => {
    const saved = await saveOAuth2Token({
      name:
        oauth2.tokenName?.trim() ||
        `OAuth 2.0 (${GRANT_TYPE_OPTIONS.find((g) => g.value === params.targetGrantType)?.label || params.targetGrantType})`,
      accessToken: params.accessToken,
      tokenType: params.tokenType,
      refreshToken: params.refreshToken,
      idToken: params.idToken,
      scope: params.scope || oauth2.scope,
      expiresIn: params.expiresIn,
      expiresAt: params.expiresAt,
      grantType: params.targetGrantType,
      accessTokenUrl: usesTokenEndpoint ? interpolate(String(oauth2.accessTokenUrl ?? '')).trim() : undefined,
      clientId: interpolate(String(oauth2.clientId ?? '')).trim(),
    });
    updateOAuth2({ selectedTokenId: saved.id });
    setStatusMessage({ kind: 'success', text: `Obtained and selected "${saved.name}".` });
  };

  const completeCodeExchange = async (params: {
    code: string;
    callbackUrl: string;
    codeVerifier?: string;
    signal?: AbortSignal;
  }) => {
    const tokenRes = await exchangeOAuth2Token({
      config: oauth2,
      interpolate,
      code: params.code,
      codeVerifier: params.codeVerifier,
      callbackUrl: params.callbackUrl,
      adapter: runtimeAdapter || undefined,
      signal: params.signal,
    });
    await saveTokenAndSelect({
      accessToken: tokenRes.accessToken,
      tokenType: tokenRes.tokenType,
      refreshToken: tokenRes.refreshToken,
      idToken: tokenRes.idToken,
      scope: tokenRes.scope,
      expiresIn: tokenRes.expiresIn,
      expiresAt: tokenRes.expiresAt,
      targetGrantType: grantType,
    });
  };

  const completeImplicitCallback = async (rawCallbackInput: string, expectedState: string) => {
    const parsed = parseOAuth2CallbackInput(rawCallbackInput, expectedState, { grantType: 'implicit' });
    if (!parsed.accessToken && !parsed.idToken) {
      throw new Error('Callback did not include an access_token or id_token.');
    }
    const expiresAt =
      parsed.expiresIn !== undefined && parsed.expiresIn > 0
        ? Date.now() + parsed.expiresIn * 1000
        : undefined;
    await saveTokenAndSelect({
      accessToken: parsed.accessToken || parsed.idToken || '',
      tokenType: parsed.tokenType || 'Bearer',
      idToken: parsed.idToken,
      scope: parsed.scope,
      expiresIn: parsed.expiresIn,
      expiresAt,
      targetGrantType: 'implicit',
    });
  };

  const handleGetNewToken = async () => {
    if (readOnly || isObtaining) return;
    setStatusMessage(null);

    if (usesTokenEndpoint && !String(oauth2.accessTokenUrl ?? '').trim()) {
      setStatusMessage({ kind: 'error', text: 'Access Token URL is required.' });
      return;
    }

    const abortController = new AbortController();
    flowAbortRef.current = abortController;
    setIsObtaining(true);

    try {
      if (grantType === 'device_code') {
        const authRes = await requestDeviceAuthorization({
          config: oauth2,
          interpolate,
          adapter: runtimeAdapter || undefined,
          signal: abortController.signal,
        });
        if (abortController.signal.aborted) return;

        setDevicePrompt({
          userCode: authRes.userCode,
          verificationUri: authRes.verificationUri,
          verificationUriComplete: authRes.verificationUriComplete,
          expiresAt: authRes.expiresAt,
          intervalSeconds: authRes.interval,
          attempts: 0,
        });

        const tokenRes = await pollDeviceAccessToken({
          config: oauth2,
          deviceCode: authRes.deviceCode,
          intervalSeconds: authRes.interval,
          expiresAt: authRes.expiresAt,
          interpolate,
          adapter: runtimeAdapter || undefined,
          signal: abortController.signal,
          onPollTick: (tick) => {
            setDevicePrompt((prev) =>
              prev
                ? {
                    ...prev,
                    intervalSeconds: tick.intervalSeconds,
                    attempts: tick.attempts,
                    lastErrorCode: tick.lastErrorCode,
                  }
                : prev
            );
          },
        });
        if (abortController.signal.aborted) return;

        setDevicePrompt(null);
        await saveTokenAndSelect({
          accessToken: tokenRes.accessToken,
          tokenType: tokenRes.tokenType,
          refreshToken: tokenRes.refreshToken,
          idToken: tokenRes.idToken,
          scope: tokenRes.scope,
          expiresIn: tokenRes.expiresIn,
          expiresAt: tokenRes.expiresAt,
          targetGrantType: 'device_code',
        });
        return;
      }

      // Direct grants (no interactive browser step)
      if (!usesAuthEndpoint) {
        const tokenRes = await exchangeOAuth2Token({
          config: oauth2,
          interpolate,
          adapter: runtimeAdapter || undefined,
          signal: abortController.signal,
        });
        if (abortController.signal.aborted) return;
        await saveTokenAndSelect({
          accessToken: tokenRes.accessToken,
          tokenType: tokenRes.tokenType,
          refreshToken: tokenRes.refreshToken,
          idToken: tokenRes.idToken,
          scope: tokenRes.scope,
          expiresIn: tokenRes.expiresIn,
          expiresAt: tokenRes.expiresAt,
          targetGrantType: grantType,
        });
        return;
      }

      // Interactive Authorization Code / PKCE / Implicit flow
      if (!String(oauth2.authUrl ?? '').trim()) {
        setStatusMessage({
          kind: 'error',
          text:
            grantType === 'implicit'
              ? 'Auth URL is required for Implicit grant flow.'
              : 'Auth URL is required for Authorization Code flows.',
        });
        return;
      }

      const flowId = createFlowId();
      const rawCallback = interpolate(String(oauth2.callbackUrl ?? '')).trim();
      let effectiveCallback = rawCallback || defaultCallbackSuggestion(runtimeAdapter?.platformId);
      const isImplicitFlow = grantType === 'implicit';

      // On Desktop native, bind ephemeral loopback port before constructing authorization URL when port isn't fixed
      if (runtimeAdapter?.prepareOAuthLoopbackCallback) {
        try {
          const parsedCb = new URL(effectiveCallback);
          const isLoopback =
            parsedCb.protocol === 'http:' &&
            (parsedCb.hostname === '127.0.0.1' || parsedCb.hostname === 'localhost');
          if (isLoopback && !parsedCb.port) {
            const prepared = await runtimeAdapter.prepareOAuthLoopbackCallback({
              flowId,
              path: parsedCb.pathname || '/callback',
              captureFragment: isImplicitFlow,
            });
            if (prepared?.actualCallbackUrl) {
              effectiveCallback = prepared.actualCallbackUrl;
            }
          }
        } catch {
          // Non-URL or non-loopback falls back to configured callback URL
        }
      }

      const state = interpolate(String(oauth2.state ?? '')).trim() || generateOAuth2State();
      let codeVerifier: string | undefined;
      let codeChallenge: string | undefined;
      if (grantType === 'authorization_code_with_pkce') {
        codeVerifier = interpolate(String(oauth2.codeVerifier ?? '')).trim() || generatePkceCodeVerifier();
        codeChallenge = await computePkceCodeChallenge(codeVerifier, challengeMethod);
      }

      const authorizationUrl = buildOAuth2AuthorizationUrl(oauth2, interpolate, {
        state,
        callbackUrl: effectiveCallback,
        responseType: isImplicitFlow ? 'token' : 'code',
        codeChallenge,
        codeChallengeMethod: challengeMethod,
      });

      if (runtimeAdapter?.launchOAuthBrowserFlow) {
        const flowResult = await runtimeAdapter.launchOAuthBrowserFlow({
          flowId,
          authorizationUrl,
          callbackUrl: effectiveCallback,
          responseType: isImplicitFlow ? 'token' : 'code',
          timeoutMs: 300_000,
          signal: abortController.signal,
        });

        if (abortController.signal.aborted) return;

        if (flowResult.status === 'captured' && flowResult.callbackUrl) {
          if (isImplicitFlow) {
            await completeImplicitCallback(flowResult.callbackUrl, state);
            return;
          }
          const parsed = parseOAuth2CallbackInput(flowResult.callbackUrl, state, { grantType });
          if (!parsed.code) {
            setStatusMessage({ kind: 'error', text: 'Callback did not include an authorization code.' });
            return;
          }
          await completeCodeExchange({
            code: parsed.code,
            callbackUrl: effectiveCallback,
            codeVerifier,
            signal: abortController.signal,
          });
          return;
        }

        if (flowResult.status === 'manual_required') {
          setManualModalState({
            isOpen: true,
            grantType,
            authorizationUrl,
            expectedState: state,
            effectiveCallbackUrl: effectiveCallback,
            codeVerifier,
          });
          return;
        }

        setStatusMessage({
          kind: 'error',
          text: flowResult.error || 'OAuth 2.0 browser authorization was cancelled.',
        });
        return;
      }

      // Web fallback: open tab/popup & show Manual Callback Paste modal
      await runtimeAdapter?.openExternalUrl?.(authorizationUrl);
      if (typeof window !== 'undefined' && !runtimeAdapter?.openExternalUrl) {
        window.open(authorizationUrl, '_blank', 'noopener,noreferrer');
      }
      setManualModalState({
        isOpen: true,
        grantType,
        authorizationUrl,
        expectedState: state,
        effectiveCallbackUrl: effectiveCallback,
        codeVerifier,
      });
    } catch (err) {
      if (!abortController.signal.aborted) {
        setStatusMessage({
          kind: 'error',
          text: err instanceof Error ? err.message : 'Failed to obtain OAuth 2.0 access token.',
        });
      }
    } finally {
      flowAbortRef.current = null;
      setIsObtaining(false);
    }
  };

  const handleQuickRefresh = async (targetToken?: StoredOAuth2Token) => {
    if (readOnly || isRefreshing) return;
    const tok = targetToken || selectedToken;
    if (!canAutoRefreshOAuth2({ ...oauth2, autoRefresh: true }, tok)) {
      setStatusMessage({
        kind: 'error',
        text: 'This token cannot be refreshed (missing refresh token or Client Credentials settings).',
      });
      return;
    }
    setIsRefreshing(true);
    setStatusMessage(null);
    try {
      const refreshTok = tok?.refreshToken || interpolate(String(oauth2.refreshToken ?? '')).trim();
      const res = await exchangeOAuth2Token({
        config: oauth2,
        interpolate,
        grantTypeOverride: refreshTok ? 'refresh_token' : 'client_credentials',
        refreshTokenOverride: refreshTok || undefined,
        adapter: runtimeAdapter || undefined,
      });
      const saved = await saveOAuth2Token({
        id: tok?.id,
        name: tok?.name || oauth2.tokenName || 'OAuth 2.0 Token',
        accessToken: res.accessToken,
        tokenType: res.tokenType || tok?.tokenType,
        refreshToken: res.refreshToken || refreshTok || tok?.refreshToken,
        idToken: res.idToken || tok?.idToken,
        scope: res.scope || tok?.scope || oauth2.scope,
        expiresIn: res.expiresIn,
        expiresAt: res.expiresAt,
        grantType: tok?.grantType || grantType,
        accessTokenUrl: interpolate(String(oauth2.accessTokenUrl ?? '')).trim() || tok?.accessTokenUrl,
        clientId: interpolate(String(oauth2.clientId ?? '')).trim() || tok?.clientId,
        createdAt: tok?.createdAt,
      });
      updateOAuth2({ selectedTokenId: saved.id });
      setStatusMessage({ kind: 'success', text: `Refreshed "${saved.name}".` });
    } catch (err) {
      setStatusMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Token refresh failed.',
      });
      throw err;
    } finally {
      setIsRefreshing(false);
    }
  };

  const extraParams = Array.isArray(oauth2.extraParams) ? oauth2.extraParams : [];
  const updateExtraParam = (idx: number, patch: Partial<OAuth2ExtraParam>) => {
    const next = extraParams.map((item, i) => (i === idx ? { ...item, ...patch } : item));
    updateOAuth2({ extraParams: next });
  };
  const addExtraParam = () => {
    updateOAuth2({
      extraParams: [
        ...extraParams,
        { id: createFlowId(), key: '', value: '', sendIn: 'auth', enabled: true },
      ],
    });
  };
  const removeExtraParam = (idx: number) => {
    updateOAuth2({ extraParams: extraParams.filter((_, i) => i !== idx) });
  };

  const tokenExpired = selectedToken ? isOAuth2TokenExpired(selectedToken, 0) : false;

  return (
    <div className={`space-y-4 pt-2 border-t border-line ${readOnly ? 'pointer-events-none opacity-75' : ''}`}>
      {/* Current Token & Dispatch Settings */}
      <div className="rounded-xl border border-line bg-surface/60 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-3.5 w-3.5 text-sky-500" />
            <span className="text-xs font-semibold text-tx-primary">Current Token</span>
            {selectedToken ? (
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-medium border ${
                  tokenExpired
                    ? 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                    : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {tokenExpired ? 'Local · Expired' : 'Local · Active'}
              </span>
            ) : oauth2.accessToken ? (
              <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-600 dark:text-sky-400">
                Manual / Template
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {canAutoRefreshOAuth2({ ...oauth2, autoRefresh: true }, selectedToken) && (
              <button
                type="button"
                disabled={readOnly || isRefreshing}
                onClick={() => void handleQuickRefresh().catch(() => {})}
                className="inline-flex items-center gap-1 rounded-md border border-line bg-card px-2 py-1 text-[11px] font-medium text-tx-secondary hover:bg-hover hover:text-sky-500 disabled:opacity-50 transition cursor-pointer"
                title="Refresh active token now"
              >
                <RefreshCw className={`h-3 w-3 ${isRefreshing ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsManageOpen(true)}
              className="rounded-md border border-line bg-card px-2.5 py-1 text-[11px] font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition cursor-pointer"
            >
              Manage Tokens ({sortedSavedTokens.length})
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-tx-secondary">Token Selection</label>
            <div className="flex gap-1.5">
              <select
                value={oauth2.selectedTokenId || ''}
                onChange={(e) => updateOAuth2({ selectedTokenId: e.target.value || undefined })}
                className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
              >
                <option value="">Manual / Variable Token</option>
                {oauth2.selectedTokenId && !selectedToken && (
                  <option value={oauth2.selectedTokenId}>Unavailable Local Token ({oauth2.selectedTokenId.slice(0, 12)})</option>
                )}
                {sortedSavedTokens.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} {isOAuth2TokenExpired(t, 0) ? '(Expired)' : ''}
                  </option>
                ))}
              </select>
              {oauth2.selectedTokenId && (
                <button
                  type="button"
                  onClick={() => updateOAuth2({ selectedTokenId: undefined })}
                  className="shrink-0 rounded-lg border border-line bg-card px-2 py-1 text-[11px] text-tx-muted hover:text-tx-primary hover:bg-hover transition cursor-pointer"
                  title="Clear selected local token"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-tx-secondary">
              {selectedToken ? 'Manual Fallback Token' : 'Access Token / {{variable}}'}
            </label>
            <VariableInput
              key={`${maskResetKey}:oauth2:manual-access-token`}
              type="password"
              maskResetKey={maskResetKey}
              value={oauth2.accessToken || ''}
              onChange={(accessToken) => updateOAuth2({ accessToken })}
              placeholder={
                selectedToken
                  ? `Using local token "${selectedToken.name}"`
                  : 'Access token or {{oauth_token}}'
              }
              showPreview={true}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-tx-secondary">Add auth data to</label>
            <select
              value={addTokenTo}
              onChange={(e) =>
                updateOAuth2({ addTokenTo: e.target.value === 'query' ? 'query' : 'header' })
              }
              className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
            >
              <option value="header">Request Headers</option>
              <option value="query">Request URL (Query Params)</option>
            </select>
          </div>

          {addTokenTo === 'header' ? (
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-tx-secondary">Header Prefix</label>
              <VariableInput
                value={headerPrefix}
                onChange={(val) => updateOAuth2({ headerPrefix: val })}
                placeholder="Bearer (leave empty for raw token)"
              />
            </div>
          ) : (
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-tx-secondary">Query Param Key</label>
              <VariableInput
                value={queryParamKey}
                onChange={(val) => updateOAuth2({ queryParamKey: val })}
                placeholder="access_token"
              />
            </div>
          )}

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-tx-secondary">Token Source</label>
            <select
              value={tokenSource}
              onChange={(e) =>
                updateOAuth2({ tokenSource: e.target.value === 'id_token' ? 'id_token' : 'access_token' })
              }
              className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
            >
              <option value="access_token">Access Token (access_token)</option>
              <option value="id_token">ID Token (id_token / OIDC)</option>
            </select>
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-tx-secondary cursor-pointer select-none">
          <input
            type="checkbox"
            checked={autoRefresh}
            onChange={(e) => updateOAuth2({ autoRefresh: e.target.checked })}
            className="h-3.5 w-3.5 rounded border-line accent-sky-500"
          />
          <span>Auto-refresh expired token before Send &amp; retry once on HTTP 401</span>
        </label>
      </div>

      {/* Configure New Token */}
      <div className="rounded-xl border border-line bg-surface/40 p-3.5 space-y-3">
        <div className="flex items-center gap-2">
          <KeyRound className="h-3.5 w-3.5 text-amber-500" />
          <span className="text-xs font-semibold text-tx-primary">Configure New Token</span>
        </div>

        {/* OIDC Discovery Auto-Fill */}
        <div className="rounded-lg border border-line bg-card/50 p-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-tx-secondary">
              <Compass className="h-3.5 w-3.5 text-sky-500" />
              <span>OIDC Discovery Auto-Fill</span>
            </label>
            <span className="text-[10px] text-tx-muted font-mono">
              /.well-known/openid-configuration
            </span>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="flex-1 min-w-0">
              <VariableInput
                value={oidcIssuerInput}
                onChange={setOidcIssuerInput}
                placeholder="https://issuer.example.com or {{oidc_issuer}}"
              />
            </div>
            <button
              type="button"
              disabled={readOnly || isDiscoveringOidc}
              onClick={() => void handleOidcDiscover()}
              title={
                oidcIssuerInput.trim()
                  ? (() => {
                      try {
                        return `Fetch ${buildOidcDiscoveryUrl(interpolate(oidcIssuerInput))}`;
                      } catch {
                        return 'Fetch OIDC discovery document';
                      }
                    })()
                  : 'Fetch OIDC discovery document'
              }
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-500/20 disabled:opacity-50 disabled:cursor-not-allowed transition shrink-0 cursor-pointer"
            >
              {isDiscoveringOidc ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Compass className="h-3.5 w-3.5" />
              )}
              <span>{isDiscoveringOidc ? 'Discovering...' : 'Discover'}</span>
            </button>
          </div>
          {oidcStatus && (
            <div
              className={`text-[11px] leading-snug ${
                oidcStatus.kind === 'error'
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {oidcStatus.text}
            </div>
          )}
          {pendingOidcOverwrite && (
            <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-700 dark:text-amber-300 space-y-1.5">
              <div>
                Existing values differ for{' '}
                <span className="font-semibold">
                  {pendingOidcOverwrite.conflicts.map((c) => c.label).join(', ')}
                </span>
                . Overwrite with discovered values?
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleApplyOidcOverwrite}
                  className="rounded border border-amber-500/40 bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold hover:bg-amber-500/30 transition cursor-pointer"
                >
                  Overwrite Existing
                </button>
                <button
                  type="button"
                  onClick={() => setPendingOidcOverwrite(null)}
                  className="rounded border border-line bg-card px-2 py-0.5 text-[10px] text-tx-secondary hover:text-tx-primary transition cursor-pointer"
                >
                  Keep Existing
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-tx-secondary">Token Name</label>
            <VariableInput
              value={oauth2.tokenName || ''}
              onChange={(tokenName) => updateOAuth2({ tokenName })}
              placeholder="e.g. Staging API Token"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-tx-secondary">Grant Type</label>
            <select
              value={grantType}
              onChange={(e) => updateOAuth2({ grantType: e.target.value as OAuth2GrantType })}
              className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
            >
              {GRANT_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {usesAuthEndpoint && (
          <>
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-tx-secondary">Callback URL</label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      updateOAuth2({ callbackUrl: defaultCallbackSuggestion(runtimeAdapter?.platformId) })
                    }
                    className="rounded px-1.5 py-0.5 text-[10px] font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-500/10 transition cursor-pointer"
                  >
                    Use Default
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyCallback}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-tx-muted hover:bg-hover hover:text-tx-primary transition cursor-pointer"
                  >
                    {copiedCallback ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedCallback ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
              <VariableInput
                value={oauth2.callbackUrl || ''}
                onChange={(callbackUrl) => updateOAuth2({ callbackUrl })}
                placeholder={defaultCallbackSuggestion(runtimeAdapter?.platformId)}
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-tx-secondary">Auth URL</label>
              <VariableInput
                value={oauth2.authUrl || ''}
                onChange={(authUrl) => updateOAuth2({ authUrl })}
                placeholder="https://auth.example.com/oauth/authorize"
              />
            </div>
          </>
        )}

        {grantType === 'device_code' && (
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-tx-secondary">Device Authorization URL</label>
            <VariableInput
              value={oauth2.deviceAuthUrl || ''}
              onChange={(deviceAuthUrl) => updateOAuth2({ deviceAuthUrl })}
              placeholder="https://auth.example.com/oauth/device/code"
            />
          </div>
        )}

        {usesTokenEndpoint && (
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-tx-secondary">Access Token URL</label>
            <VariableInput
              value={oauth2.accessTokenUrl || ''}
              onChange={(accessTokenUrl) => updateOAuth2({ accessTokenUrl })}
              placeholder="https://auth.example.com/oauth/token"
            />
          </div>
        )}

        <div className={usesTokenEndpoint ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : 'space-y-1'}>
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-tx-secondary">Client ID</label>
            <VariableInput
              value={oauth2.clientId || ''}
              onChange={(clientId) => updateOAuth2({ clientId })}
              placeholder="{{client_id}}"
            />
          </div>
          {usesTokenEndpoint && (
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-tx-secondary">Client Secret</label>
              <VariableInput
                key={`${maskResetKey}:oauth2:client-secret`}
                type="password"
                maskResetKey={maskResetKey}
                value={oauth2.clientSecret || ''}
                onChange={(clientSecret) => updateOAuth2({ clientSecret })}
                placeholder="{{client_secret}} (optional for public PKCE)"
                showPreview={true}
              />
            </div>
          )}
        </div>

        {grantType === 'authorization_code_with_pkce' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-tx-secondary">Code Challenge Method</label>
              <select
                value={challengeMethod}
                onChange={(e) =>
                  updateOAuth2({ pkceMethod: e.target.value === 'plain' ? 'plain' : 'S256' })
                }
                className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
              >
                <option value="S256">SHA-256 (Recommended)</option>
                <option value="plain">Plain</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-tx-secondary">Code Verifier (Optional)</label>
              <VariableInput
                key={`${maskResetKey}:oauth2:code-verifier`}
                type="password"
                maskResetKey={maskResetKey}
                value={oauth2.codeVerifier || ''}
                onChange={(codeVerifier) => updateOAuth2({ codeVerifier })}
                placeholder="Auto-generated if empty"
                showPreview={true}
              />
            </div>
          </div>
        )}

        {grantType === 'password_credentials' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-tx-secondary">Username</label>
              <VariableInput
                value={oauth2.username || ''}
                onChange={(username) => updateOAuth2({ username })}
                placeholder="{{username}}"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-tx-secondary">Password</label>
              <VariableInput
                key={`${maskResetKey}:oauth2:password`}
                type="password"
                maskResetKey={maskResetKey}
                value={oauth2.password || ''}
                onChange={(password) => updateOAuth2({ password })}
                placeholder="{{password}}"
                showPreview={true}
              />
            </div>
          </div>
        )}

        {grantType === 'refresh_token' && (
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-tx-secondary">Refresh Token</label>
            <VariableInput
              key={`${maskResetKey}:oauth2:refresh-token`}
              type="password"
              maskResetKey={maskResetKey}
              value={oauth2.refreshToken || ''}
              onChange={(refreshToken) => updateOAuth2({ refreshToken })}
              placeholder="{{refresh_token}}"
              showPreview={true}
            />
          </div>
        )}

        {grantType === 'jwt_bearer' && (
          <div className="space-y-3 rounded-lg border border-line bg-card/40 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-tx-secondary">
                JWT Bearer Assertion (RFC 7523)
              </span>
              <div className="flex items-center gap-1.5">
                {(['sign', 'raw'] as OAuth2JwtAssertionMode[]).map((mode) => {
                  const active = (oauth2.jwtAssertionMode || 'sign') === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => updateOAuth2({ jwtAssertionMode: mode })}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                        active
                          ? 'bg-sky-500/20 text-sky-600 dark:text-sky-400 border border-sky-500/30'
                          : 'border border-line text-tx-muted hover:text-tx-primary'
                      }`}
                    >
                      {mode === 'sign' ? 'Auto-Sign Assertion' : 'Raw / Variable Assertion'}
                    </button>
                  );
                })}
              </div>
            </div>

            {(oauth2.jwtAssertionMode || 'sign') === 'raw' ? (
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">Signed JWT Assertion</label>
                <VariableInput
                  key={`${maskResetKey}:oauth2:jwt-assertion-raw`}
                  type="password"
                  maskResetKey={maskResetKey}
                  value={oauth2.jwtAssertion || ''}
                  onChange={(jwtAssertion) => updateOAuth2({ jwtAssertion })}
                  placeholder="eyJ... or {{jwt_assertion}}"
                  showPreview={true}
                />
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">Algorithm</label>
                    <select
                      value={oauth2.jwtAssertionAlgorithm || 'RS256'}
                      onChange={(e) =>
                        updateOAuth2({ jwtAssertionAlgorithm: e.target.value as JwtAlgorithm })
                      }
                      className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                    >
                      {JWT_ALGORITHMS.map((alg) => (
                        <option key={alg} value={alg}>
                          {alg}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">Assertion TTL (seconds)</label>
                    <input
                      type="number"
                      min={1}
                      max={86400}
                      value={oauth2.jwtAssertionExpiresInSeconds ?? 300}
                      onChange={(e) => {
                        const n = Number.parseInt(e.target.value, 10);
                        updateOAuth2({
                          jwtAssertionExpiresInSeconds: Number.isFinite(n) && n > 0 ? n : undefined,
                        });
                      }}
                      className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                </div>

                {isHmacJwtAlgorithm(oauth2.jwtAssertionAlgorithm || 'RS256') ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] font-medium text-tx-secondary">Signing Secret</label>
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-tx-muted cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(oauth2.jwtAssertionSecretBase64)}
                          onChange={(e) => updateOAuth2({ jwtAssertionSecretBase64: e.target.checked })}
                          className="h-3.5 w-3.5 rounded border-line accent-sky-500"
                        />
                        <span>Base64 encoded</span>
                      </label>
                    </div>
                    <VariableInput
                      key={`${maskResetKey}:oauth2:jwt-assertion-secret`}
                      type="password"
                      maskResetKey={maskResetKey}
                      value={oauth2.jwtAssertionSecret || ''}
                      onChange={(jwtAssertionSecret) => updateOAuth2({ jwtAssertionSecret })}
                      placeholder="{{jwt_secret}}"
                      showPreview={true}
                    />
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-tx-secondary">Private Key (PEM / Encrypted PEM)</label>
                      <textarea
                        rows={3}
                        value={oauth2.jwtAssertionPrivateKey || ''}
                        onChange={(e) => updateOAuth2({ jwtAssertionPrivateKey: e.target.value })}
                        placeholder="-----BEGIN PRIVATE KEY-----&#10;...&#10;-----END PRIVATE KEY-----"
                        className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 font-mono text-[11px] text-tx-primary focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-tx-secondary">Private Key Passphrase (Optional)</label>
                      <VariableInput
                        key={`${maskResetKey}:oauth2:jwt-assertion-passphrase`}
                        type="password"
                        maskResetKey={maskResetKey}
                        value={oauth2.jwtAssertionPrivateKeyPassphrase || ''}
                        onChange={(jwtAssertionPrivateKeyPassphrase) => updateOAuth2({ jwtAssertionPrivateKeyPassphrase })}
                        placeholder="Optional passphrase for encrypted PEM"
                        showPreview={true}
                      />
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">Claims Payload (JSON)</label>
                    <textarea
                      rows={3}
                      value={oauth2.jwtAssertionPayload || ''}
                      onChange={(e) => updateOAuth2({ jwtAssertionPayload: e.target.value })}
                      placeholder='{"iss":"{{client_id}}","sub":"{{user}}","aud":"https://auth.example.com/token"}'
                      className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 font-mono text-[11px] text-tx-primary focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">JOSE Headers (JSON, optional)</label>
                    <textarea
                      rows={3}
                      value={oauth2.jwtAssertionHeaders || ''}
                      onChange={(e) => updateOAuth2({ jwtAssertionHeaders: e.target.value })}
                      placeholder='{"kid":"key-1"}'
                      className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 font-mono text-[11px] text-tx-primary focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-tx-secondary">Scope</label>
            <VariableInput
              value={oauth2.scope || ''}
              onChange={(scope) => updateOAuth2({ scope })}
              placeholder="e.g. read write openid"
            />
            {oidcDiscoveredDoc && oidcDiscoveredDoc.scopesSupported.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1">
                {oidcDiscoveredDoc.scopesSupported.slice(0, 12).map((sc) => {
                  const active = String(oauth2.scope ?? '')
                    .split(/\s+/)
                    .includes(sc);
                  return (
                    <button
                      key={sc}
                      type="button"
                      disabled={readOnly}
                      onClick={() => toggleSuggestedScope(sc)}
                      className={`rounded-full border px-1.5 py-0.5 text-[10px] font-mono transition cursor-pointer ${
                        active
                          ? 'border-sky-500/40 bg-sky-500/15 text-sky-600 dark:text-sky-400'
                          : 'border-line bg-card text-tx-muted hover:text-tx-primary'
                      }`}
                    >
                      {active ? `✓ ${sc}` : `+ ${sc}`}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {usesAuthEndpoint && (
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-tx-secondary">State (Optional)</label>
              <VariableInput
                value={oauth2.state || ''}
                onChange={(state) => updateOAuth2({ state })}
                placeholder="Auto-generated CSRF state"
              />
            </div>
          )}

          {usesTokenEndpoint && (
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-tx-secondary">Client Authentication</label>
              <select
                value={clientAuthentication}
                onChange={(e) =>
                  updateOAuth2({ clientAuthentication: e.target.value === 'header' ? 'header' : 'body' })
                }
                className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
              >
                <option value="body">Send client credentials in body</option>
                <option value="header">Send as Basic Auth header</option>
              </select>
            </div>
          )}
        </div>

        {/* Collapsible Advanced Options (Extra Request Parameters) */}
        <div className="pt-1 border-t border-line/70">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="flex items-center gap-1.5 text-[11px] font-medium text-tx-secondary hover:text-tx-primary transition cursor-pointer"
          >
            {showAdvanced ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            <Sliders className="h-3 w-3 text-tx-muted" />
            <span>Advanced Options</span>
            {extraParams.length > 0 && (
              <span className="rounded-full bg-element px-1.5 py-0.2 text-[10px] font-mono text-tx-muted">
                {extraParams.length}
              </span>
            )}
          </button>

          {showAdvanced && (
            <div className="mt-2.5 space-y-2 rounded-lg border border-line bg-card/40 p-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-tx-muted">
                  Custom query/body parameters appended to Auth, Token, or Refresh requests (e.g.{' '}
                  <code className="font-mono text-sky-500">audience</code>,{' '}
                  <code className="font-mono text-sky-500">prompt</code>)
                </span>
                <button
                  type="button"
                  onClick={addExtraParam}
                  className="inline-flex items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-500/20 transition cursor-pointer shrink-0"
                >
                  <Plus className="h-3 w-3" />
                  <span>Add Param</span>
                </button>
              </div>

              {extraParams.length > 0 && (
                <div className="space-y-1.5">
                  {extraParams.map((param, idx) => (
                    <div key={idx} className="grid grid-cols-12 items-center gap-1.5">
                      <div className="col-span-1 flex justify-center">
                        <input
                          type="checkbox"
                          checked={param.enabled !== false}
                          onChange={(e) => updateExtraParam(idx, { enabled: e.target.checked })}
                          className="h-3.5 w-3.5 rounded border-line accent-sky-500"
                          title="Enable parameter"
                        />
                      </div>
                      <div className="col-span-3">
                        <VariableInput
                          value={param.key}
                          onChange={(key) => updateExtraParam(idx, { key })}
                          placeholder="Key"
                        />
                      </div>
                      <div className="col-span-4">
                        <VariableInput
                          value={param.value}
                          onChange={(value) => updateExtraParam(idx, { value })}
                          placeholder="Value or {{var}}"
                        />
                      </div>
                      <div className="col-span-3">
                        <select
                          value={param.sendIn || 'auth'}
                          onChange={(e) =>
                            updateExtraParam(idx, { sendIn: e.target.value as OAuth2ExtraParamTarget })
                          }
                          className="w-full rounded-lg border border-line bg-card px-2 py-1.5 text-[11px] text-tx-primary focus:border-sky-500 focus:outline-none"
                        >
                          {EXTRA_PARAM_TARGETS.map((t) => (
                            <option key={t.value} value={t.value}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => removeExtraParam(idx)}
                          className="rounded p-1 text-tx-muted hover:bg-hover hover:text-rose-500 transition cursor-pointer"
                          title="Remove parameter"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Action Buttons & Feedback */}
        <div className="flex flex-wrap items-center gap-2 pt-2">
          <button
            type="button"
            disabled={readOnly || isObtaining}
            onClick={() => void handleGetNewToken()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-amber-400 disabled:opacity-50 transition cursor-pointer"
          >
            {isObtaining ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" />}
            <span>
              {isObtaining
                ? grantType === 'device_code'
                  ? 'Waiting for Approval...'
                  : 'Authorizing...'
                : grantType === 'device_code'
                  ? 'Start Device Login'
                  : 'Get New Access Token'}
            </span>
          </button>

          {isObtaining && (
            <button
              type="button"
              onClick={() => {
                flowAbortRef.current?.abort();
                setDevicePrompt(null);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 transition cursor-pointer"
            >
              <XCircle className="h-3.5 w-3.5" />
              <span>Cancel</span>
            </button>
          )}
        </div>

        {devicePrompt && (
          <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3.5 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-sky-700 dark:text-sky-300">
                Complete Device Verification in Browser
              </span>
              <span className="font-mono text-[11px] text-tx-muted">
                Expires in {deviceCountdownSec}s · polling every {devicePrompt.intervalSeconds}s
                {devicePrompt.attempts > 0 ? ` (#${devicePrompt.attempts})` : ''}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="rounded-lg border border-line bg-card px-3 py-1.5 font-mono text-sm font-bold tracking-widest text-tx-primary">
                {devicePrompt.userCode}
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard?.writeText?.(devicePrompt.userCode);
                    setCopiedUserCode(true);
                    setTimeout(() => setCopiedUserCode(false), 1800);
                  } catch {
                    // ignore
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1.5 text-[11px] font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition cursor-pointer"
              >
                {copiedUserCode ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                <span>{copiedUserCode ? 'Copied Code' : 'Copy Code'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = devicePrompt.verificationUriComplete || devicePrompt.verificationUri;
                  if (runtimeAdapter?.openExternalUrl) {
                    void runtimeAdapter.openExternalUrl(target);
                  } else if (typeof window !== 'undefined') {
                    window.open(target, '_blank', 'noopener,noreferrer');
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-500 transition cursor-pointer"
              >
                <span>Open Verification Page</span>
              </button>
            </div>
            <div className="text-[11px] font-mono text-tx-muted break-all">
              {devicePrompt.verificationUri}
            </div>
          </div>
        )}

        {statusMessage && (
          <div
            className={`rounded-lg border px-3 py-2 text-xs ${
              statusMessage.kind === 'error'
                ? 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {statusMessage.text}
          </div>
        )}
      </div>

      <OAuth2ManageTokensModal
        isOpen={isManageOpen}
        tokens={oauth2Tokens || {}}
        selectedTokenId={oauth2.selectedTokenId}
        onSelectToken={(tokenId) => updateOAuth2({ selectedTokenId: tokenId })}
        onDeleteToken={async (tokenId) => {
          await deleteOAuth2Token(tokenId);
          if (oauth2.selectedTokenId === tokenId) {
            updateOAuth2({ selectedTokenId: undefined });
          }
        }}
        onClearExpired={() => clearExpiredOAuth2Tokens()}
        onRefreshToken={(tok) => handleQuickRefresh(tok)}
        onClose={() => setIsManageOpen(false)}
      />

      {manualModalState && (
        <OAuth2ManualCallbackModal
          isOpen={manualModalState.isOpen}
          mode={manualModalState.grantType === 'implicit' ? 'implicit' : 'code'}
          authorizationUrl={manualModalState.authorizationUrl}
          expectedState={manualModalState.expectedState}
          onReopenUrl={() => {
            if (runtimeAdapter?.openExternalUrl) {
              void runtimeAdapter.openExternalUrl(manualModalState.authorizationUrl);
            } else if (typeof window !== 'undefined') {
              window.open(manualModalState.authorizationUrl, '_blank', 'noopener,noreferrer');
            }
          }}
          onSubmit={async (rawInput) => {
            const snapshot = manualModalState;
            if (snapshot.grantType === 'implicit') {
              try {
                parseOAuth2CallbackInput(rawInput, snapshot.expectedState, { grantType: 'implicit' });
              } catch (err) {
                setStatusMessage({
                  kind: 'error',
                  text: err instanceof Error ? err.message : 'Invalid OAuth implicit callback input.',
                });
                return;
              }
              setManualModalState(null);
              setIsObtaining(true);
              setStatusMessage(null);
              try {
                await completeImplicitCallback(rawInput, snapshot.expectedState);
              } catch (err) {
                setStatusMessage({
                  kind: 'error',
                  text: err instanceof Error ? err.message : 'Failed to save OAuth implicit token.',
                });
              } finally {
                setIsObtaining(false);
              }
              return;
            }

            let parsedCode: string | undefined;
            try {
              parsedCode = parseOAuth2CallbackInput(rawInput, snapshot.expectedState, {
                grantType: snapshot.grantType,
              }).code;
            } catch (err) {
              setStatusMessage({
                kind: 'error',
                text: err instanceof Error ? err.message : 'Invalid OAuth callback input.',
              });
              return;
            }
            if (!parsedCode) return;
            setManualModalState(null);
            setIsObtaining(true);
            setStatusMessage(null);
            try {
              await completeCodeExchange({
                code: parsedCode,
                callbackUrl: snapshot.effectiveCallbackUrl,
                codeVerifier: snapshot.codeVerifier,
              });
            } catch (err) {
              setStatusMessage({
                kind: 'error',
                text: err instanceof Error ? err.message : 'Authorization code exchange failed.',
              });
            } finally {
              setIsObtaining(false);
            }
          }}
          onCancel={() => {
            setManualModalState(null);
            setStatusMessage({ kind: 'error', text: 'Manual OAuth 2.0 callback cancelled.' });
          }}
        />
      )}
    </div>
  );
};
