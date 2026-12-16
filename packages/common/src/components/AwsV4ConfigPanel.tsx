import React, { useState } from 'react';
import { ChevronDown, ChevronRight, ShieldAlert, Sliders } from 'lucide-react';
import type { AuthConfig, AwsV4Config } from '../types/api';
import { VariableInput } from './VariableInput';
import { t } from '../i18n';
import { tRich } from '../i18n/rich';

export interface AwsV4ConfigPanelProps {
  auth: AuthConfig;
  onChange: (updates: Partial<AuthConfig>) => void;
  maskResetKey: string;
  readOnly?: boolean;
}

export const AwsV4ConfigPanel: React.FC<AwsV4ConfigPanelProps> = ({
  auth,
  onChange,
  maskResetKey,
  readOnly = false,
}) => {
  const awsv4: AwsV4Config = auth?.awsv4 || {};
  const addAuthDataToQuery = awsv4.addAuthDataToQuery === true;

  const hasAdvancedConfigured = Boolean(
    awsv4.region ||
      awsv4.service ||
      awsv4.sessionToken ||
      (typeof awsv4.expires === 'number' && awsv4.expires !== 300)
  );
  const [showAdvanced, setShowAdvanced] = useState(hasAdvancedConfigured);

  const updateAwsV4 = (patch: Partial<AwsV4Config>) => {
    if (readOnly) return;
    onChange({
      awsv4: {
        ...awsv4,
        ...patch,
      },
    });
  };

  return (
    <div className={`space-y-3 pt-2 border-t border-line ${readOnly ? 'pointer-events-none opacity-75' : ''}`}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">{t('auth.awsv4.accessKeyLabel')}</label>
          <VariableInput
            value={awsv4.accessKey || ''}
            onChange={(accessKey) => updateAwsV4({ accessKey })}
            placeholder={t('auth.awsv4.accessKeyPlaceholder')}
          />
        </div>
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">{t('auth.awsv4.secretKeyLabel')}</label>
          <VariableInput
            key={`${maskResetKey}:awsv4:secret-key`}
            type="password"
            maskResetKey={maskResetKey}
            value={awsv4.secretKey || ''}
            onChange={(secretKey) => updateAwsV4({ secretKey })}
            placeholder="{{aws_secret_key}}"
            showPreview={true}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">{t('auth.awsv4.addAuthToLabel')}</label>
          <select
            value={addAuthDataToQuery ? 'query' : 'header'}
            onChange={(e) => {
              const nextQuery = e.target.value === 'query';
              updateAwsV4({ addAuthDataToQuery: nextQuery });
              if (nextQuery) setShowAdvanced(true);
            }}
            className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
          >
            <option value="header">{t('auth.shared.requestHeaders')}</option>
            <option value="query">{t('auth.shared.requestUrlQuery')}</option>
          </select>
        </div>

        <p className="flex items-center gap-1.5 text-[11px] text-tx-muted leading-snug pb-1">
          <ShieldAlert className="h-3.5 w-3.5 text-amber-500 shrink-0" />
          <span>
            {tRich('auth.awsv4.secretTip', undefined, {
              code: (content) => <code className="font-mono text-sky-500">{content}</code>,
            })}
          </span>
        </p>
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
          <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-line bg-card/40 p-3">
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-tx-secondary">{t('auth.awsv4.regionLabel')}</label>
              <VariableInput
                value={awsv4.region || ''}
                onChange={(region) => updateAwsV4({ region })}
                placeholder={t('auth.awsv4.regionPlaceholder')}
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-tx-secondary">{t('auth.awsv4.serviceNameLabel')}</label>
              <VariableInput
                value={awsv4.service || ''}
                onChange={(service) => updateAwsV4({ service })}
                placeholder={t('auth.awsv4.serviceNamePlaceholder')}
              />
            </div>

            <div className={addAuthDataToQuery ? 'space-y-1' : 'space-y-1 sm:col-span-2'}>
              <label className="text-[11px] font-medium text-tx-secondary">{t('auth.awsv4.sessionTokenLabel')}</label>
              <VariableInput
                key={`${maskResetKey}:awsv4:session-token`}
                type="password"
                maskResetKey={maskResetKey}
                value={awsv4.sessionToken || ''}
                onChange={(sessionToken) => updateAwsV4({ sessionToken })}
                placeholder={t('auth.awsv4.sessionTokenPlaceholder')}
                showPreview={true}
              />
            </div>

            {addAuthDataToQuery && (
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">
                  {t('auth.awsv4.signatureExpiryLabel')}
                </label>
                <input
                  type="number"
                  min={1}
                  max={604800}
                  value={awsv4.expires ?? ''}
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    if (!raw) {
                      updateAwsV4({ expires: undefined });
                      return;
                    }
                    const n = Number(raw);
                    if (Number.isFinite(n)) {
                      updateAwsV4({ expires: Math.max(1, Math.min(604800, Math.trunc(n))) });
                    }
                  }}
                  placeholder={t('auth.awsv4.signatureExpiryPlaceholder')}
                  className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary placeholder:text-tx-faint focus:border-sky-500 focus:outline-none"
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
