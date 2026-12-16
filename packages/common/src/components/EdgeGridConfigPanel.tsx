import React, { useState } from 'react';
import { ChevronDown, ChevronRight, KeyRound, Sliders } from 'lucide-react';
import type { AuthConfig, EdgeGridConfig } from '../types/api';
import { VariableInput } from './VariableInput';
import { t } from '../i18n';

export interface EdgeGridConfigPanelProps {
  auth: AuthConfig;
  onChange: (updates: Partial<AuthConfig>) => void;
  maskResetKey: string;
  readOnly?: boolean;
}

export const EdgeGridConfigPanel: React.FC<EdgeGridConfigPanelProps> = ({
  auth,
  onChange,
  maskResetKey,
  readOnly = false,
}) => {
  const edgegrid: EdgeGridConfig = auth?.edgegrid || {};
  const hasAdvancedConfigured = Boolean(
    edgegrid.nonce?.trim() ||
      edgegrid.timestamp?.trim() ||
      edgegrid.baseURL?.trim() ||
      edgegrid.headersToSign?.trim() ||
      (typeof edgegrid.maxBody === 'number' && edgegrid.maxBody > 0)
  );
  const [showAdvanced, setShowAdvanced] = useState(hasAdvancedConfigured);

  const updateEdgeGrid = (patch: Partial<EdgeGridConfig>) => {
    if (readOnly) return;
    onChange({
      edgegrid: {
        ...edgegrid,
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
            <span>{t('auth.edgegrid.accessTokenLabel')}</span>
          </label>
          <VariableInput
            key={`${maskResetKey}:edgegrid:access-token`}
            type="password"
            maskResetKey={maskResetKey}
            value={edgegrid.accessToken || ''}
            onChange={(accessToken) => updateEdgeGrid({ accessToken })}
            placeholder="{{akamai_access_token}}"
            showPreview={true}
          />
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">{t('auth.edgegrid.clientTokenLabel')}</label>
          <VariableInput
            value={edgegrid.clientToken || ''}
            onChange={(clientToken) => updateEdgeGrid({ clientToken })}
            placeholder="{{akamai_client_token}}"
          />
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">{t('auth.edgegrid.clientSecretLabel')}</label>
          <VariableInput
            key={`${maskResetKey}:edgegrid:client-secret`}
            type="password"
            maskResetKey={maskResetKey}
            value={edgegrid.clientSecret || ''}
            onChange={(clientSecret) => updateEdgeGrid({ clientSecret })}
            placeholder="{{akamai_client_secret}}"
            showPreview={true}
          />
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
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.edgegrid.headersToSignLabel')}</label>
                <VariableInput
                  value={edgegrid.headersToSign || ''}
                  onChange={(headersToSign) => updateEdgeGrid({ headersToSign })}
                  placeholder={t('auth.edgegrid.headersToSignPlaceholder')}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.edgegrid.baseUrlLabel')}</label>
                <VariableInput
                  value={edgegrid.baseURL || ''}
                  onChange={(baseURL) => updateEdgeGrid({ baseURL })}
                  placeholder={t('auth.edgegrid.baseUrlPlaceholder')}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.shared.timestampLabel')}</label>
                <VariableInput
                  value={edgegrid.timestamp || ''}
                  onChange={(timestamp) => updateEdgeGrid({ timestamp })}
                  placeholder={t('auth.edgegrid.timestampPlaceholder')}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.shared.nonceLabel')}</label>
                <VariableInput
                  value={edgegrid.nonce || ''}
                  onChange={(nonce) => updateEdgeGrid({ nonce })}
                  placeholder={t('auth.edgegrid.noncePlaceholder')}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">{t('auth.edgegrid.maxBodyLabel')}</label>
                <input
                  type="number"
                  min={1}
                  max={10485760}
                  value={edgegrid.maxBody ?? ''}
                  disabled={readOnly}
                  onChange={(e) => {
                    const n = Number.parseInt(e.target.value, 10);
                    updateEdgeGrid({ maxBody: Number.isFinite(n) && n > 0 ? n : undefined });
                  }}
                  placeholder={t('auth.edgegrid.maxBodyPlaceholder')}
                  className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
