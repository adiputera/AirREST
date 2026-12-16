import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  ShieldAlert,
  Sliders,
} from 'lucide-react';
import type { AuthConfig, JwtAlgorithm, JwtConfig } from '../types/api';
import { JWT_ALGORITHMS, isHmacJwtAlgorithm, signJwtToken } from '../lib/jwtSigner';
import { interpolateVariables } from '../lib/fetcher';
import {
  buildVariableMap,
  findCollectionContainingItem,
  resolveEffectiveVariables,
} from '../lib/variables';
import { useApiStore } from '../store/useApiStore';
import { useStoreContext } from '../store/storeContext';
import { VariableInput } from './VariableInput';
import { t } from '../i18n';
import { tRich } from '../i18n/rich';

export interface JwtConfigPanelProps {
  auth: AuthConfig;
  onChange: (updates: Partial<AuthConfig>) => void;
  maskResetKey: string;
  readOnly?: boolean;
}

const ALGORITHM_LABEL_KEYS: Record<JwtAlgorithm, 'auth.jwt.algHS256' | 'auth.jwt.algHS384' | 'auth.jwt.algHS512' | 'auth.jwt.algRS256' | 'auth.jwt.algRS384' | 'auth.jwt.algRS512' | 'auth.jwt.algES256' | 'auth.jwt.algES384' | 'auth.jwt.algES512' | 'auth.jwt.algPS256' | 'auth.jwt.algPS384' | 'auth.jwt.algPS512' | 'auth.jwt.algEdDSA'> = {
  HS256: 'auth.jwt.algHS256',
  HS384: 'auth.jwt.algHS384',
  HS512: 'auth.jwt.algHS512',
  RS256: 'auth.jwt.algRS256',
  RS384: 'auth.jwt.algRS384',
  RS512: 'auth.jwt.algRS512',
  ES256: 'auth.jwt.algES256',
  ES384: 'auth.jwt.algES384',
  ES512: 'auth.jwt.algES512',
  PS256: 'auth.jwt.algPS256',
  PS384: 'auth.jwt.algPS384',
  PS512: 'auth.jwt.algPS512',
  EdDSA: 'auth.jwt.algEdDSA',
};

function inspectJsonObjectInput(raw: string | undefined): {
  status: 'empty' | 'valid' | 'templated' | 'invalid';
  message?: string;
} {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return { status: 'empty' };
  try {
    const parsed = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { status: 'invalid', message: t('auth.jwt.jsonObjectError') };
    }
    return { status: 'valid' };
  } catch (err) {
    if (/\{\{[^{}]+\}\}/.test(trimmed)) {
      return {
        status: 'templated',
        message: t('auth.jwt.templatedJsonHint'),
      };
    }
    return {
      status: 'invalid',
      message: err instanceof Error ? err.message : t('auth.jwt.invalidJsonSyntax'),
    };
  }
}

export const JwtConfigPanel: React.FC<JwtConfigPanelProps> = ({
  auth,
  onChange,
  maskResetKey,
  readOnly = false,
}) => {
  const activeStore = useStoreContext() || useApiStore;
  const environments = activeStore((s) => s.environments);
  const activeEnvironmentId = activeStore((s) => s.activeEnvironmentId);
  const collections = activeStore((s) => s.collections);
  const activeTabId = activeStore((s) => s.activeTabId);
  const selectedContainerTabId = activeStore((s) => s.selectedContainerTabId);
  const openContainerTabs = activeStore((s) => s.openContainerTabs);

  const jwt: JwtConfig = auth?.jwt || {};
  const algorithm: JwtAlgorithm = jwt.algorithm || 'HS256';
  const isHmac = isHmacJwtAlgorithm(algorithm);
  const addTokenTo = jwt.addTokenTo === 'query' ? 'query' : 'header';

  const hasAdvancedConfigured = Boolean(
    jwt.addTokenTo === 'query' ||
      (jwt.headerName && jwt.headerName !== 'Authorization') ||
      (jwt.headerPrefix !== undefined && jwt.headerPrefix !== 'Bearer') ||
      (jwt.queryParamKey && jwt.queryParamKey !== 'token') ||
      (jwt.headers && jwt.headers.trim() !== '') ||
      jwt.autoIat ||
      jwt.autoJti ||
      (typeof jwt.expiresInSeconds === 'number' && jwt.expiresInSeconds > 0)
  );
  const [showAdvanced, setShowAdvanced] = useState(hasAdvancedConfigured);
  const [showPrivateKey, setShowPrivateKey] = useState(false);
  const [previewToken, setPreviewToken] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [isGeneratingPreview, setIsGeneratingPreview] = useState(false);
  const [copiedPreview, setCopiedPreview] = useState(false);

  useEffect(() => {
    setShowPrivateKey(false);
    setPreviewToken(null);
    setPreviewError(null);
    setCopiedPreview(false);
  }, [maskResetKey]);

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

  const updateJwt = (patch: Partial<JwtConfig>) => {
    if (readOnly) return;
    onChange({
      jwt: {
        ...jwt,
        ...patch,
      },
    });
  };

  const payloadCheck = useMemo(() => inspectJsonObjectInput(jwt.payload), [jwt.payload]);
  const headerCheck = useMemo(() => inspectJsonObjectInput(jwt.headers), [jwt.headers]);

  const handleGeneratePreview = async () => {
    setIsGeneratingPreview(true);
    setPreviewError(null);
    setCopiedPreview(false);
    try {
      const { token } = await signJwtToken({
        config: jwt,
        resolveVariable: (input) => interpolateVariables(input, effectiveVariables),
      });
      setPreviewToken(token);
    } catch (err) {
      setPreviewToken(null);
      setPreviewError(err instanceof Error ? err.message : t('auth.jwt.previewSignFailed'));
    } finally {
      setIsGeneratingPreview(false);
    }
  };

  const handleCopyPreview = async () => {
    if (!previewToken) return;
    try {
      await navigator.clipboard.writeText(previewToken);
      setCopiedPreview(true);
      setTimeout(() => setCopiedPreview(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  return (
    <div className={`space-y-3 pt-2 border-t border-line ${readOnly ? 'pointer-events-none opacity-75' : ''}`}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">{t('auth.shared.algorithmLabel')}</label>
          <select
            value={algorithm}
            onChange={(e) => updateJwt({ algorithm: e.target.value as JwtAlgorithm })}
            className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
          >
            {JWT_ALGORITHMS.map((alg) => (
              <option key={alg} value={alg}>
                {t(ALGORITHM_LABEL_KEYS[alg])}
              </option>
            ))}
          </select>
        </div>

        {isHmac ? (
          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-tx-secondary">{t('auth.jwt.secretLabel')}</label>
            <VariableInput
              key={`${maskResetKey}:jwt:secret`}
              type="password"
              maskResetKey={maskResetKey}
              value={jwt.secret || ''}
              onChange={(secret) => updateJwt({ secret })}
              placeholder={t('auth.jwt.secretPlaceholder')}
              showPreview={true}
            />
            <label className="inline-flex items-center gap-1.5 text-[11px] text-tx-muted cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(jwt.isSecretBase64Encoded)}
                onChange={(e) => updateJwt({ isSecretBase64Encoded: e.target.checked })}
                className="rounded border-line text-sky-500 focus:ring-sky-500"
              />
              <span>{t('auth.jwt.secretBase64Label')}</span>
            </label>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-medium text-tx-secondary">
                  {t('auth.jwt.privateKeyLabel')}
                </label>
                <button
                  type="button"
                  onClick={() => setShowPrivateKey((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] text-tx-muted hover:text-tx-primary cursor-pointer"
                  title={showPrivateKey ? t('auth.jwt.maskPrivateKeyTitle') : t('auth.jwt.revealPrivateKeyTitle')}
                >
                  {showPrivateKey ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                  <span>{showPrivateKey ? t('auth.shared.hide') : t('auth.shared.show')}</span>
                </button>
              </div>
              {showPrivateKey ? (
                <textarea
                  rows={4}
                  value={jwt.privateKey || ''}
                  onChange={(e) => updateJwt({ privateKey: e.target.value })}
                  placeholder={'-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\nor {{jwt_private_key}}'}
                  className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 font-mono text-[11px] text-tx-primary focus:border-sky-500 focus:outline-none resize-y"
                />
              ) : (
                <VariableInput
                  key={`${maskResetKey}:jwt:private-key-masked`}
                  type="password"
                  maskResetKey={maskResetKey}
                  value={jwt.privateKey || ''}
                  onChange={(privateKey) => updateJwt({ privateKey })}
                  placeholder={t('auth.jwt.pastePrivateKeyPlaceholder')}
                  showPreview={true}
                />
              )}
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-tx-secondary">
                {t('auth.jwt.passphraseLabel')}
              </label>
              <VariableInput
                key={`${maskResetKey}:jwt:private-key-passphrase`}
                type="password"
                maskResetKey={maskResetKey}
                value={jwt.privateKeyPassphrase || ''}
                onChange={(privateKeyPassphrase) => updateJwt({ privateKeyPassphrase })}
                placeholder={t('auth.jwt.passphrasePlaceholder')}
                showPreview={true}
              />
            </div>
          </div>
        )}
      </div>

      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-[11px] font-medium text-tx-secondary">{t('auth.jwt.payloadJsonLabel')}</label>
          {payloadCheck.status === 'invalid' && (
            <span className="inline-flex items-center gap-1 text-[11px] text-rose-500">
              <AlertCircle className="h-3 w-3" />
              <span>{payloadCheck.message}</span>
            </span>
          )}
          {payloadCheck.status === 'templated' && (
            <span className="text-[11px] text-sky-500">{payloadCheck.message}</span>
          )}
        </div>
        <textarea
          rows={4}
          value={jwt.payload || ''}
          onChange={(e) => updateJwt({ payload: e.target.value })}
          placeholder={'{\n  "sub": "1234567890",\n  "name": "{{username}}"\n}'}
          className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 font-mono text-xs text-tx-primary focus:border-sky-500 focus:outline-none resize-y"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[11px] text-tx-muted leading-snug">
          <ShieldAlert className="h-3.5 w-3.5 text-amber-500 shrink-0" />
          <span>
            {tRich('auth.jwt.secretTip', undefined, {
              code: (content) => <code className="font-mono text-sky-500">{content}</code>,
            })}
          </span>
        </p>

        <button
          type="button"
          onClick={() => void handleGeneratePreview()}
          disabled={isGeneratingPreview}
          className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-500/20 transition cursor-pointer disabled:opacity-50"
        >
          <KeyRound className="h-3 w-3" />
          <span>{isGeneratingPreview ? t('auth.jwt.signingPreview') : t('auth.jwt.generatePreviewButton')}</span>
        </button>
      </div>

      {previewError && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
          {previewError}
        </div>
      )}

      {previewToken && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
              {t('auth.jwt.previewSignedHeading', { algorithm })}
            </span>
            <button
              type="button"
              onClick={() => void handleCopyPreview()}
              className="inline-flex items-center gap-1 rounded border border-line bg-card px-2 py-0.5 text-[11px] text-tx-secondary hover:text-tx-primary cursor-pointer"
            >
              {copiedPreview ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
              <span>{copiedPreview ? t('auth.shared.copied') : t('auth.shared.copy')}</span>
            </button>
          </div>
          <p className="break-all font-mono text-[11px] text-tx-primary select-all">{previewToken}</p>
        </div>
      )}

      <div className="pt-1 border-t border-line/70">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="flex items-center gap-1.5 text-[11px] font-medium text-tx-secondary hover:text-tx-primary transition cursor-pointer"
        >
          {showAdvanced ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          <Sliders className="h-3 w-3 text-tx-muted" />
          <span>{t('auth.shared.advancedConfig')}</span>
        </button>

        {showAdvanced && (
          <div className="mt-2.5 space-y-3 rounded-lg border border-line bg-card/40 p-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.jwt.addTokenToLabel')}</label>
                <select
                  value={addTokenTo}
                  onChange={(e) =>
                    updateJwt({ addTokenTo: e.target.value === 'query' ? 'query' : 'header' })
                  }
                  className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                >
                  <option value="header">{t('auth.shared.requestHeader')}</option>
                  <option value="query">{t('auth.shared.requestUrlQuery')}</option>
                </select>
              </div>

              {addTokenTo === 'header' ? (
                <>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">{t('auth.jwt.headerNameLabel')}</label>
                    <VariableInput
                      value={jwt.headerName ?? 'Authorization'}
                      onChange={(headerName) => updateJwt({ headerName })}
                      placeholder="Authorization"
                      autocompleteMode="header-name"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">{t('auth.jwt.headerPrefixLabel')}</label>
                    <VariableInput
                      value={jwt.headerPrefix !== undefined ? jwt.headerPrefix : 'Bearer'}
                      onChange={(headerPrefix) => updateJwt({ headerPrefix })}
                      placeholder={t('auth.jwt.headerPrefixPlaceholder')}
                    />
                  </div>
                </>
              ) : (
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-[11px] font-medium text-tx-secondary">{t('auth.jwt.queryParamKeyLabel')}</label>
                  <VariableInput
                    value={jwt.queryParamKey ?? 'token'}
                    onChange={(queryParamKey) => updateJwt({ queryParamKey })}
                    placeholder="token"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-tx-secondary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(jwt.autoIat)}
                  onChange={(e) => updateJwt({ autoIat: e.target.checked })}
                  className="rounded border-line text-sky-500 focus:ring-sky-500"
                />
                <span>
                  {tRich('auth.jwt.autoIatLabel', undefined, {
                    code: (content) => <code className="font-mono">{content}</code>,
                  })}
                </span>
              </label>

              <label className="inline-flex items-center gap-1.5 text-[11px] text-tx-secondary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(jwt.autoJti)}
                  onChange={(e) => updateJwt({ autoJti: e.target.checked })}
                  className="rounded border-line text-sky-500 focus:ring-sky-500"
                />
                <span>
                  {tRich('auth.jwt.autoJtiLabel', undefined, {
                    code: (content) => <code className="font-mono">{content}</code>,
                  })}
                </span>
              </label>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">
                  {tRich('auth.jwt.autoExpTtlLabel', undefined, {
                    code: (content) => <code className="font-mono">{content}</code>,
                  })}
                </label>
                <input
                  type="number"
                  min={1}
                  max={31536000}
                  value={jwt.expiresInSeconds ?? ''}
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    if (!raw) {
                      updateJwt({ expiresInSeconds: undefined });
                      return;
                    }
                    const parsed = Number(raw);
                    if (Number.isFinite(parsed) && parsed > 0) {
                      updateJwt({ expiresInSeconds: Math.trunc(parsed) });
                    }
                  }}
                  placeholder={t('auth.jwt.autoExpPlaceholder')}
                  className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-tx-secondary">
                  {tRich('auth.jwt.customHeadersLabel', undefined, {
                    kid: (content) => <code className="font-mono">{content}</code>,
                    typ: (content) => <code className="font-mono">{content}</code>,
                  })}
                </label>
                {headerCheck.status === 'invalid' && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-rose-500">
                    <AlertCircle className="h-3 w-3" />
                    <span>{headerCheck.message}</span>
                  </span>
                )}
                {headerCheck.status === 'templated' && (
                  <span className="text-[11px] text-sky-500">{headerCheck.message}</span>
                )}
              </div>
              <textarea
                rows={2}
                value={jwt.headers || ''}
                onChange={(e) => updateJwt({ headers: e.target.value })}
                placeholder={'{\n  "kid": "my-key-id"\n}'}
                className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 font-mono text-xs text-tx-primary focus:border-sky-500 focus:outline-none resize-y"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
