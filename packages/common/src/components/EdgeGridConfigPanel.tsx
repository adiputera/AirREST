'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronRight, KeyRound, Sliders } from 'lucide-react';
import type { AuthConfig, EdgeGridConfig } from '../types/api';
import { VariableInput } from './VariableInput';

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
            <span>Access Token</span>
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
          <label className="text-[11px] font-medium text-tx-secondary">Client Token</label>
          <VariableInput
            value={edgegrid.clientToken || ''}
            onChange={(clientToken) => updateEdgeGrid({ clientToken })}
            placeholder="{{akamai_client_token}}"
          />
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">Client Secret</label>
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
          <span>Advanced Configuration</span>
        </button>

        {showAdvanced && (
          <div className="mt-2.5 space-y-3 rounded-lg border border-line bg-card/40 p-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">Headers to Sign</label>
                <VariableInput
                  value={edgegrid.headersToSign || ''}
                  onChange={(headersToSign) => updateEdgeGrid({ headersToSign })}
                  placeholder="Comma-separated header names (optional)"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">Base URL (Optional)</label>
                <VariableInput
                  value={edgegrid.baseURL || ''}
                  onChange={(baseURL) => updateEdgeGrid({ baseURL })}
                  placeholder="e.g. https://akab-xxxx.luna.akamaiapis.net"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">Timestamp</label>
                <VariableInput
                  value={edgegrid.timestamp || ''}
                  onChange={(timestamp) => updateEdgeGrid({ timestamp })}
                  placeholder="Auto (YYYYMMDDTHH:mm:ss+0000)"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">Nonce</label>
                <VariableInput
                  value={edgegrid.nonce || ''}
                  onChange={(nonce) => updateEdgeGrid({ nonce })}
                  placeholder="Auto-generated UUID if empty"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">Max Body Bytes</label>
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
                  placeholder="131072 (default 128 KiB)"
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
