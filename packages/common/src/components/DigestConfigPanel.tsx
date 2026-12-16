import React, { useState } from 'react';
import { ChevronDown, ChevronRight, KeyRound, Sliders } from 'lucide-react';
import type { AuthConfig, DigestAlgorithm, DigestAuthConfig, DigestQop } from '../types/api';
import { DIGEST_ALGORITHMS } from '../lib/digestAuth';
import { VariableInput } from './VariableInput';
import { t } from '../i18n';
import { tRich } from '../i18n/rich';

export interface DigestConfigPanelProps {
  auth: AuthConfig;
  onChange: (updates: Partial<AuthConfig>) => void;
  maskResetKey: string;
  readOnly?: boolean;
}

const ALGORITHM_LABEL_KEYS: Record<DigestAlgorithm, 'auth.digest.algMd5' | 'auth.digest.algMd5Sess' | 'auth.digest.algSha256' | 'auth.digest.algSha256Sess' | 'auth.digest.algSha512' | 'auth.digest.algSha512Sess'> = {
  MD5: 'auth.digest.algMd5',
  'MD5-sess': 'auth.digest.algMd5Sess',
  'SHA-256': 'auth.digest.algSha256',
  'SHA-256-sess': 'auth.digest.algSha256Sess',
  'SHA-512-256': 'auth.digest.algSha512',
  'SHA-512-256-sess': 'auth.digest.algSha512Sess',
};

export const DigestConfigPanel: React.FC<DigestConfigPanelProps> = ({
  auth,
  onChange,
  maskResetKey,
  readOnly = false,
}) => {
  const digest: DigestAuthConfig = auth?.digest || {};

  const hasAdvancedConfigured = Boolean(
    digest.realm?.trim() ||
      digest.nonce?.trim() ||
      digest.algorithm ||
      digest.qop ||
      digest.nonceCount?.trim() ||
      digest.clientNonce?.trim() ||
      digest.opaque?.trim() ||
      digest.disableRetryRequest
  );

  const [showAdvanced, setShowAdvanced] = useState(hasAdvancedConfigured);

  const updateDigest = (patch: Partial<DigestAuthConfig>) => {
    if (readOnly) return;
    onChange({
      digest: {
        ...digest,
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
            <span>{t('auth.shared.usernameLabel')}</span>
          </label>
          <VariableInput
            value={digest.username || ''}
            onChange={(username) => updateDigest({ username })}
            placeholder={t('auth.digest.usernamePlaceholder')}
          />
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">{t('auth.shared.passwordLabel')}</label>
          <VariableInput
            key={`${maskResetKey}:digest:password`}
            type="password"
            maskResetKey={maskResetKey}
            value={digest.password || ''}
            onChange={(password) => updateDigest({ password })}
            placeholder={t('auth.digest.passwordPlaceholder')}
            showPreview={true}
          />
        </div>
      </div>

      <p className="text-[11px] text-tx-muted leading-relaxed">
        {tRich('auth.digest.autoNegotiateHint', undefined, {
          realm: (content) => <code className="font-mono">{content}</code>,
          nonce: (content) => <code className="font-mono">{content}</code>,
          challenge: (content) => <code className="font-mono">{content}</code>,
        })}
      </p>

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
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.shared.realmLabel')}</label>
                <VariableInput
                  value={digest.realm || ''}
                  onChange={(realm) => updateDigest({ realm })}
                  placeholder={t('auth.digest.realmPlaceholder')}
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.shared.nonceLabel')}</label>
                <VariableInput
                  value={digest.nonce || ''}
                  onChange={(nonce) => updateDigest({ nonce })}
                  placeholder={t('auth.digest.noncePlaceholder')}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.shared.algorithmLabel')}</label>
                <select
                  value={digest.algorithm || ''}
                  onChange={(e) =>
                    updateDigest({
                      algorithm: e.target.value ? (e.target.value as DigestAlgorithm) : undefined,
                    })
                  }
                  className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                >
                  <option value="">{t('auth.digest.algorithmAuto')}</option>
                  {DIGEST_ALGORITHMS.map((alg) => (
                    <option key={alg} value={alg}>
                      {t(ALGORITHM_LABEL_KEYS[alg])}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.digest.qopLabel')}</label>
                <select
                  value={digest.qop || ''}
                  onChange={(e) =>
                    updateDigest({
                      qop: e.target.value ? (e.target.value as DigestQop) : undefined,
                    })
                  }
                  className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                >
                  <option value="">{t('auth.digest.qopAuto')}</option>
                  <option value="auth">auth</option>
                  <option value="auth-int">{t('auth.digest.qopAuthInt')}</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.digest.nonceCountLabel')}</label>
                <VariableInput
                  value={digest.nonceCount || ''}
                  onChange={(nonceCount) => updateDigest({ nonceCount })}
                  placeholder="00000001"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.digest.clientNonceLabel')}</label>
                <VariableInput
                  value={digest.clientNonce || ''}
                  onChange={(clientNonce) => updateDigest({ clientNonce })}
                  placeholder={t('auth.digest.clientNoncePlaceholder')}
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.digest.opaqueLabel')}</label>
                <VariableInput
                  value={digest.opaque || ''}
                  onChange={(opaque) => updateDigest({ opaque })}
                  placeholder={t('auth.digest.opaquePlaceholder')}
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-1.5 text-[11px] text-tx-secondary cursor-pointer select-none pt-1">
              <input
                type="checkbox"
                checked={Boolean(digest.disableRetryRequest)}
                onChange={(e) => updateDigest({ disableRetryRequest: e.target.checked })}
                className="rounded border-line text-sky-500 focus:ring-sky-500"
              />
              <span>{t('auth.digest.disableRetry')}</span>
            </label>
          </div>
        )}
      </div>
    </div>
  );
};
