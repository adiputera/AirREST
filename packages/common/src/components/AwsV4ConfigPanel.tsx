'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronRight, ShieldAlert, Sliders } from 'lucide-react';
import type { AuthConfig, AwsV4Config } from '../types/api';
import { VariableInput } from './VariableInput';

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
          <label className="text-[11px] font-medium text-tx-secondary">AccessKey</label>
          <VariableInput
            value={awsv4.accessKey || ''}
            onChange={(accessKey) => updateAwsV4({ accessKey })}
            placeholder="AKIA... or {{aws_access_key}}"
          />
        </div>
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">SecretKey</label>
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
          <label className="text-[11px] font-medium text-tx-secondary">Add authorization data to</label>
          <select
            value={addAuthDataToQuery ? 'query' : 'header'}
            onChange={(e) => {
              const nextQuery = e.target.value === 'query';
              updateAwsV4({ addAuthDataToQuery: nextQuery });
              if (nextQuery) setShowAdvanced(true);
            }}
            className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
          >
            <option value="header">Request Headers</option>
            <option value="query">Request URL (Query)</option>
          </select>
        </div>

        <p className="flex items-center gap-1.5 text-[11px] text-tx-muted leading-snug pb-1">
          <ShieldAlert className="h-3.5 w-3.5 text-amber-500 shrink-0" />
          <span>
            Tip: use variables like <code className="font-mono text-sky-500">{'{{aws_secret_key}}'}</code> so raw secrets stay in Environment Current Value.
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
          <span>Advanced Configuration</span>
        </button>

        {showAdvanced && (
          <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-line bg-card/40 p-3">
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-tx-secondary">AWS Region</label>
              <VariableInput
                value={awsv4.region || ''}
                onChange={(region) => updateAwsV4({ region })}
                placeholder="Auto-detect from URL or us-east-1"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-tx-secondary">Service Name</label>
              <VariableInput
                value={awsv4.service || ''}
                onChange={(service) => updateAwsV4({ service })}
                placeholder="Auto-detect (e.g. s3) or execute-api"
              />
            </div>

            <div className={addAuthDataToQuery ? 'space-y-1' : 'space-y-1 sm:col-span-2'}>
              <label className="text-[11px] font-medium text-tx-secondary">Session Token (Optional)</label>
              <VariableInput
                key={`${maskResetKey}:awsv4:session-token`}
                type="password"
                maskResetKey={maskResetKey}
                value={awsv4.sessionToken || ''}
                onChange={(sessionToken) => updateAwsV4({ sessionToken })}
                placeholder="Optional temporary STS {{aws_session_token}}"
                showPreview={true}
              />
            </div>

            {addAuthDataToQuery && (
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">
                  Signature Expiry (seconds)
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
                  placeholder="300 (1–604800)"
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
