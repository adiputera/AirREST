import React, { useMemo, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronRight, Eye, EyeOff, KeyRound, Sliders } from 'lucide-react';
import type { AsapAlgorithm, AsapConfig, AuthConfig } from '../types/api';
import { ASAP_ALGORITHMS } from '../lib/asapAuth';
import { VariableInput } from './VariableInput';
import { t } from '../i18n';

export interface AsapConfigPanelProps {
  auth: AuthConfig;
  onChange: (updates: Partial<AuthConfig>) => void;
  maskResetKey: string;
  readOnly?: boolean;
}

export const AsapConfigPanel: React.FC<AsapConfigPanelProps> = ({
  auth,
  onChange,
  maskResetKey,
  readOnly = false,
}) => {
  const asap: AsapConfig = auth?.asap || {};
  const algorithm: AsapAlgorithm = asap.algorithm || 'RS256';
  const hasAdvancedConfigured = Boolean(
    asap.subject?.trim() ||
      asap.claims?.trim() ||
      asap.privateKeyPassphrase?.trim() ||
      (typeof asap.expiresInSeconds === 'number' && asap.expiresInSeconds > 0 && asap.expiresInSeconds !== 300)
  );
  const [showAdvanced, setShowAdvanced] = useState(hasAdvancedConfigured);
  const [showPrivateKey, setShowPrivateKey] = useState(false);

  const claimsError = useMemo(() => {
    const trimmed = String(asap.claims ?? '').trim();
    if (!trimmed) return null;
    try {
      const parsed = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return t('auth.asap.claimsObjectError');
      }
      return null;
    } catch {
      if (/\{\{[^{}]+\}\}/.test(trimmed)) return null;
      return t('auth.asap.invalidClaimsJson');
    }
  }, [asap.claims]);

  const updateAsap = (patch: Partial<AsapConfig>) => {
    if (readOnly) return;
    onChange({
      asap: {
        ...asap,
        ...patch,
      },
    });
  };

  return (
    <div className={`space-y-3 pt-2 border-t border-line ${readOnly ? 'pointer-events-none opacity-75' : ''}`}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="flex items-center gap-1.5 text-[11px] font-medium text-tx-secondary">
            <KeyRound className="h-3 w-3 text-sky-500 dark:text-sky-400" />
            <span>{t('auth.shared.algorithmLabel')}</span>
          </label>
          <select
            value={algorithm}
            disabled={readOnly}
            onChange={(e) => updateAsap({ algorithm: e.target.value as AsapAlgorithm })}
            className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
          >
            {ASAP_ALGORITHMS.map((alg) => (
              <option key={alg} value={alg}>
                {alg}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">{t('auth.asap.kidLabel')}</label>
          <VariableInput
            value={asap.kid || ''}
            onChange={(kid) => updateAsap({ kid })}
            placeholder="service-id/key-id"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">{t('auth.asap.issuerLabel')}</label>
          <VariableInput
            value={asap.issuer || ''}
            onChange={(issuer) => updateAsap({ issuer })}
            placeholder={t('auth.asap.issuerPlaceholder')}
          />
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">{t('auth.asap.audienceLabel')}</label>
          <VariableInput
            value={asap.audience || ''}
            onChange={(audience) => updateAsap({ audience })}
            placeholder={t('auth.asap.audiencePlaceholder')}
          />
        </div>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-medium text-tx-secondary">
            {t('auth.asap.privateKeyLabel')}
          </label>
          <button
            type="button"
            onClick={() => setShowPrivateKey((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] text-tx-muted hover:text-tx-primary cursor-pointer"
          >
            {showPrivateKey ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
            <span>{showPrivateKey ? t('auth.shared.hide') : t('auth.shared.show')}</span>
          </button>
        </div>
        {showPrivateKey ? (
          <textarea
            rows={4}
            value={asap.privateKey || ''}
            onChange={(e) => updateAsap({ privateKey: e.target.value })}
            disabled={readOnly}
            placeholder={'-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\nor {{asap_private_key}}'}
            className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 font-mono text-[11px] text-tx-primary focus:border-sky-500 focus:outline-none resize-y"
          />
        ) : (
          <VariableInput
            key={`${maskResetKey}:asap:private-key`}
            type="password"
            maskResetKey={maskResetKey}
            value={asap.privateKey || ''}
            onChange={(privateKey) => updateAsap({ privateKey })}
            placeholder={t('auth.asap.pastePrivateKeyPlaceholder')}
            showPreview={true}
          />
        )}
      </div>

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
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.asap.subjectLabel')}</label>
                <VariableInput
                  value={asap.subject || ''}
                  onChange={(subject) => updateAsap({ subject })}
                  placeholder={t('auth.asap.subjectPlaceholder')}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.asap.expiryLabel')}</label>
                <input
                  type="number"
                  min={1}
                  max={3600}
                  value={asap.expiresInSeconds ?? ''}
                  disabled={readOnly}
                  onChange={(e) => {
                    const n = Number.parseInt(e.target.value, 10);
                    updateAsap({ expiresInSeconds: Number.isFinite(n) && n > 0 ? Math.min(3600, n) : undefined });
                  }}
                  placeholder="300"
                  className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.asap.passphraseLabel')}</label>
                <VariableInput
                  key={`${maskResetKey}:asap:passphrase`}
                  type="password"
                  maskResetKey={maskResetKey}
                  value={asap.privateKeyPassphrase || ''}
                  onChange={(privateKeyPassphrase) => updateAsap({ privateKeyPassphrase })}
                  placeholder={t('auth.asap.passphrasePlaceholder')}
                  showPreview={true}
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.asap.additionalClaimsLabel')}</label>
                {claimsError && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-rose-500">
                    <AlertCircle className="h-3 w-3" />
                    <span>{claimsError}</span>
                  </span>
                )}
              </div>
              <textarea
                rows={3}
                value={asap.claims || ''}
                onChange={(e) => updateAsap({ claims: e.target.value })}
                disabled={readOnly}
                placeholder={'{\n  "scope": "read:jira-work"\n}'}
                className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 font-mono text-xs text-tx-primary focus:border-sky-500 focus:outline-none resize-y"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
