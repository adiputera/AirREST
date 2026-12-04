'use client';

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

export interface JwtConfigPanelProps {
  auth: AuthConfig;
  onChange: (updates: Partial<AuthConfig>) => void;
  maskResetKey: string;
  readOnly?: boolean;
}

const ALGORITHM_LABELS: Record<JwtAlgorithm, string> = {
  HS256: 'HS256 — HMAC SHA-256',
  HS384: 'HS384 — HMAC SHA-384',
  HS512: 'HS512 — HMAC SHA-512',
  RS256: 'RS256 — RSA PKCS#1 v1.5 SHA-256',
  RS384: 'RS384 — RSA PKCS#1 v1.5 SHA-384',
  RS512: 'RS512 — RSA PKCS#1 v1.5 SHA-512',
  ES256: 'ES256 — ECDSA P-256 SHA-256',
  ES384: 'ES384 — ECDSA P-384 SHA-384',
  ES512: 'ES512 — ECDSA P-521 SHA-512',
  PS256: 'PS256 — RSA-PSS SHA-256',
  PS384: 'PS384 — RSA-PSS SHA-384',
  PS512: 'PS512 — RSA-PSS SHA-512',
  EdDSA: 'EdDSA — Ed25519 Curve',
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
      return { status: 'invalid', message: 'Must be a JSON object ({...}).' };
    }
    return { status: 'valid' };
  } catch (err) {
    if (/\{\{[^{}]+\}\}/.test(trimmed)) {
      return {
        status: 'templated',
        message: 'Contains {{variables}} — validated after variable interpolation on send.',
      };
    }
    return {
      status: 'invalid',
      message: err instanceof Error ? err.message : 'Invalid JSON syntax.',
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
      setPreviewError(err instanceof Error ? err.message : 'Failed to sign JWT preview.');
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
          <label className="text-[11px] font-medium text-tx-secondary">Algorithm</label>
          <select
            value={algorithm}
            onChange={(e) => updateJwt({ algorithm: e.target.value as JwtAlgorithm })}
            className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
          >
            {JWT_ALGORITHMS.map((alg) => (
              <option key={alg} value={alg}>
                {ALGORITHM_LABELS[alg]}
              </option>
            ))}
          </select>
        </div>

        {isHmac ? (
          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-tx-secondary">Secret</label>
            <VariableInput
              key={`${maskResetKey}:jwt:secret`}
              type="password"
              maskResetKey={maskResetKey}
              value={jwt.secret || ''}
              onChange={(secret) => updateJwt({ secret })}
              placeholder="{{jwt_secret}} or raw signing secret"
              showPreview={true}
            />
            <label className="inline-flex items-center gap-1.5 text-[11px] text-tx-muted cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(jwt.isSecretBase64Encoded)}
                onChange={(e) => updateJwt({ isSecretBase64Encoded: e.target.checked })}
                className="rounded border-line text-sky-500 focus:ring-sky-500"
              />
              <span>Secret is Base64 encoded</span>
            </label>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-medium text-tx-secondary">
                  Private Key (PEM — PKCS#8 / PKCS#1 / SEC1 / Encrypted)
                </label>
                <button
                  type="button"
                  onClick={() => setShowPrivateKey((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] text-tx-muted hover:text-tx-primary cursor-pointer"
                  title={showPrivateKey ? 'Mask private key' : 'Reveal private key'}
                >
                  {showPrivateKey ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                  <span>{showPrivateKey ? 'Hide' : 'Show'}</span>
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
                  placeholder="Paste PEM private key or {{jwt_private_key}}"
                  showPreview={true}
                />
              )}
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-tx-secondary">
                Private Key Passphrase (Optional, for Encrypted PEM)
              </label>
              <VariableInput
                key={`${maskResetKey}:jwt:private-key-passphrase`}
                type="password"
                maskResetKey={maskResetKey}
                value={jwt.privateKeyPassphrase || ''}
                onChange={(privateKeyPassphrase) => updateJwt({ privateKeyPassphrase })}
                placeholder="Passphrase if PEM is encrypted ({{jwt_key_passphrase}})"
                showPreview={true}
              />
            </div>
          </div>
        )}
      </div>

      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-[11px] font-medium text-tx-secondary">Payload (JSON)</label>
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
            Tip: use variables like <code className="font-mono text-sky-500">{'{{jwt_secret}}'}</code> so raw secrets stay in Environment Current Value.
          </span>
        </p>

        <button
          type="button"
          onClick={() => void handleGeneratePreview()}
          disabled={isGeneratingPreview}
          className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-500/20 transition cursor-pointer disabled:opacity-50"
        >
          <KeyRound className="h-3 w-3" />
          <span>{isGeneratingPreview ? 'Signing...' : 'Generate Preview JWT'}</span>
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
              Preview Signed JWT ({algorithm})
            </span>
            <button
              type="button"
              onClick={() => void handleCopyPreview()}
              className="inline-flex items-center gap-1 rounded border border-line bg-card px-2 py-0.5 text-[11px] text-tx-secondary hover:text-tx-primary cursor-pointer"
            >
              {copiedPreview ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
              <span>{copiedPreview ? 'Copied' : 'Copy'}</span>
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
          <span>Advanced Configuration</span>
        </button>

        {showAdvanced && (
          <div className="mt-2.5 space-y-3 rounded-lg border border-line bg-card/40 p-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">Add JWT token to</label>
                <select
                  value={addTokenTo}
                  onChange={(e) =>
                    updateJwt({ addTokenTo: e.target.value === 'query' ? 'query' : 'header' })
                  }
                  className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                >
                  <option value="header">Request Header</option>
                  <option value="query">Request URL (Query)</option>
                </select>
              </div>

              {addTokenTo === 'header' ? (
                <>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">Header Name</label>
                    <VariableInput
                      value={jwt.headerName ?? 'Authorization'}
                      onChange={(headerName) => updateJwt({ headerName })}
                      placeholder="Authorization"
                      autocompleteMode="header-name"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">Header Prefix</label>
                    <VariableInput
                      value={jwt.headerPrefix !== undefined ? jwt.headerPrefix : 'Bearer'}
                      onChange={(headerPrefix) => updateJwt({ headerPrefix })}
                      placeholder="Bearer (empty for none)"
                    />
                  </div>
                </>
              ) : (
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-[11px] font-medium text-tx-secondary">Query Param Key</label>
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
                <span>Auto-fill <code className="font-mono">iat</code> if missing</span>
              </label>

              <label className="inline-flex items-center gap-1.5 text-[11px] text-tx-secondary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(jwt.autoJti)}
                  onChange={(e) => updateJwt({ autoJti: e.target.checked })}
                  className="rounded border-line text-sky-500 focus:ring-sky-500"
                />
                <span>Auto-fill <code className="font-mono">jti</code> UUID if missing</span>
              </label>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">
                  Auto <code className="font-mono">exp</code> TTL (seconds)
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
                  placeholder="Optional (e.g. 3600)"
                  className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-tx-secondary">
                  Custom JWT Header (JSON — <code className="font-mono">kid</code>, <code className="font-mono">typ</code>, etc.)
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
