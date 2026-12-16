import React from 'react';
import { AlertTriangle } from 'lucide-react';
import type { AuthConfig, NtlmConfig } from '../types/api';
import { getDefaultPlatformAdapter } from '../lib/fetcher';
import { VariableInput } from './VariableInput';
import { t } from '../i18n';
import { tRich } from '../i18n/rich';

export interface NtlmConfigPanelProps {
  auth: AuthConfig;
  onChange: (updates: Partial<AuthConfig>) => void;
  maskResetKey: string;
  readOnly?: boolean;
}

export const NtlmConfigPanel: React.FC<NtlmConfigPanelProps> = ({
  auth,
  onChange,
  maskResetKey,
  readOnly = false,
}) => {
  const ntlm: NtlmConfig = auth?.ntlm || {};
  const supportsNtlm = Boolean(getDefaultPlatformAdapter()?.capabilities?.supportsNtlm);

  const updateNtlm = (patch: Partial<NtlmConfig>) => {
    if (readOnly) return;
    onChange({
      ntlm: {
        ...ntlm,
        ...patch,
      },
    });
  };

  return (
    <div className={`space-y-3 pt-2 border-t border-line ${readOnly ? 'pointer-events-none opacity-75' : ''}`}>
      {!supportsNtlm && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300 leading-relaxed">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-500" />
          <span>
            {tRich('auth.ntlm.browserLimitation', undefined, {
              strong: (content) => <strong>{content}</strong>,
            })}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">{t('auth.shared.usernameLabel')}</label>
          <VariableInput
            value={ntlm.username || ''}
            onChange={(username) => updateNtlm({ username })}
            placeholder={t('auth.ntlm.usernamePlaceholder')}
          />
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">{t('auth.shared.passwordLabel')}</label>
          <VariableInput
            key={`${maskResetKey}:ntlm:password`}
            type="password"
            maskResetKey={maskResetKey}
            value={ntlm.password || ''}
            onChange={(password) => updateNtlm({ password })}
            placeholder="{{ntlm_password}}"
            showPreview={true}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">{t('auth.ntlm.domainLabel')}</label>
          <VariableInput
            value={ntlm.domain || ''}
            onChange={(domain) => updateNtlm({ domain })}
            placeholder="WORKGROUP or CORP"
          />
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">{t('auth.ntlm.workstationLabel')}</label>
          <VariableInput
            value={ntlm.workstation || ''}
            onChange={(workstation) => updateNtlm({ workstation })}
            placeholder="CLIENT-PC"
          />
        </div>
      </div>
    </div>
  );
};
