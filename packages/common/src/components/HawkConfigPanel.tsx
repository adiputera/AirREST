import React, { useState } from 'react';
import { ChevronDown, ChevronRight, KeyRound, Sliders } from 'lucide-react';
import type { AuthConfig, HawkAlgorithm, HawkConfig } from '../types/api';
import { VariableInput } from './VariableInput';
import { t } from '../i18n';

export interface HawkConfigPanelProps {
  auth: AuthConfig;
  onChange: (updates: Partial<AuthConfig>) => void;
  maskResetKey: string;
  readOnly?: boolean;
}

export const HawkConfigPanel: React.FC<HawkConfigPanelProps> = ({
  auth,
  onChange,
  maskResetKey,
  readOnly = false,
}) => {
  const hawk: HawkConfig = auth?.hawk || {};
  const algorithm: HawkAlgorithm = hawk.algorithm === 'sha1' ? 'sha1' : 'sha256';

  const hasAdvancedConfigured = Boolean(
    hawk.user?.trim() ||
      hawk.nonce?.trim() ||
      hawk.timestamp?.trim() ||
      hawk.ext?.trim() ||
      hawk.app?.trim() ||
      hawk.dlg?.trim() ||
      hawk.includePayloadHash
  );
  const [showAdvanced, setShowAdvanced] = useState(hasAdvancedConfigured);

  const updateHawk = (patch: Partial<HawkConfig>) => {
    if (readOnly) return;
    onChange({
      hawk: {
        ...hawk,
        ...patch,
      },
    });
  };

  return (
    <div className={`space-y-3 pt-2 border-t border-line ${readOnly ? 'pointer-events-none opacity-75' : ''}`}>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1">
          <label className="flex items-center gap-1.5 text-[11px] font-medium text-tx-secondary">
            <KeyRound className="h-3 w-3 text-sky-500 dark:text-sky-400" />
            <span>{t('auth.hawk.authIdLabel')}</span>
          </label>
          <VariableInput
            value={hawk.authId || ''}
            onChange={(authId) => updateHawk({ authId })}
            placeholder={t('auth.hawk.authIdPlaceholder')}
          />
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">{t('auth.hawk.authKeyLabel')}</label>
          <VariableInput
            key={`${maskResetKey}:hawk:key`}
            type="password"
            maskResetKey={maskResetKey}
            value={hawk.authKey || ''}
            onChange={(authKey) => updateHawk({ authKey })}
            placeholder={t('auth.hawk.authKeyPlaceholder')}
            showPreview={true}
          />
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">{t('auth.shared.algorithmLabel')}</label>
          <select
            value={algorithm}
            disabled={readOnly}
            onChange={(e) => updateHawk({ algorithm: e.target.value === 'sha1' ? 'sha1' : 'sha256' })}
            className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
          >
            <option value="sha256">{t('auth.hawk.algSha256Option')}</option>
            <option value="sha1">{t('auth.hawk.algSha1Option')}</option>
          </select>
        </div>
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
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.hawk.userLabel')}</label>
                <VariableInput
                  value={hawk.user || ''}
                  onChange={(user) => updateHawk({ user })}
                  placeholder={t('auth.hawk.userPlaceholder')}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.shared.nonceLabel')}</label>
                <VariableInput
                  value={hawk.nonce || ''}
                  onChange={(nonce) => updateHawk({ nonce })}
                  placeholder={t('auth.hawk.noncePlaceholder')}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.shared.timestampLabel')}</label>
                <VariableInput
                  value={hawk.timestamp || ''}
                  onChange={(timestamp) => updateHawk({ timestamp })}
                  placeholder={t('auth.hawk.timestampPlaceholder')}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.hawk.extLabel')}</label>
                <VariableInput
                  value={hawk.ext || ''}
                  onChange={(ext) => updateHawk({ ext })}
                  placeholder={t('auth.hawk.extPlaceholder')}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.hawk.appLabel')}</label>
                <VariableInput
                  value={hawk.app || ''}
                  onChange={(app) => updateHawk({ app })}
                  placeholder={t('auth.hawk.appPlaceholder')}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.hawk.dlgLabel')}</label>
                <VariableInput
                  value={hawk.dlg || ''}
                  onChange={(dlg) => updateHawk({ dlg })}
                  placeholder={t('auth.hawk.dlgPlaceholder')}
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-1.5 text-[11px] text-tx-secondary cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(hawk.includePayloadHash)}
                disabled={readOnly}
                onChange={(e) => updateHawk({ includePayloadHash: e.target.checked })}
                className="rounded border-line text-sky-500 focus:ring-sky-500"
              />
              <span>{t('auth.hawk.includePayloadHash')}</span>
            </label>
          </div>
        )}
      </div>
    </div>
  );
};
