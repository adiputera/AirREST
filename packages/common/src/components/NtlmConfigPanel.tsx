'use client';

import React from 'react';
import { AlertTriangle } from 'lucide-react';
import type { AuthConfig, NtlmConfig } from '../types/api';
import { getDefaultPlatformAdapter } from '../lib/fetcher';
import { VariableInput } from './VariableInput';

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
            Browser Extension / Web mode cannot control socket-level NTLM challenges directly (browsers only attempt OS SSO automatically on trusted intranet hosts). Run this request in <strong>AirREST Desktop</strong> for full NTLMv2 Type 1-&gt;2-&gt;3 challenge-response handshakes.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">Username</label>
          <VariableInput
            value={ntlm.username || ''}
            onChange={(username) => updateNtlm({ username })}
            placeholder="{{ntlm_username}} or jdoe"
          />
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">Password</label>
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
          <label className="text-[11px] font-medium text-tx-secondary">Domain (Optional)</label>
          <VariableInput
            value={ntlm.domain || ''}
            onChange={(domain) => updateNtlm({ domain })}
            placeholder="WORKGROUP or CORP"
          />
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">Workstation (Optional)</label>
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
