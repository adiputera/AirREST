'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronRight, KeyRound, Sliders } from 'lucide-react';
import type { AuthConfig, DigestAlgorithm, DigestAuthConfig, DigestQop } from '../types/api';
import { DIGEST_ALGORITHMS } from '../lib/digestAuth';
import { VariableInput } from './VariableInput';

export interface DigestConfigPanelProps {
  auth: AuthConfig;
  onChange: (updates: Partial<AuthConfig>) => void;
  maskResetKey: string;
  readOnly?: boolean;
}

const ALGORITHM_LABELS: Record<DigestAlgorithm, string> = {
  MD5: 'MD5 (RFC 2617 / 7616)',
  'MD5-sess': 'MD5-sess',
  'SHA-256': 'SHA-256 (RFC 7616)',
  'SHA-256-sess': 'SHA-256-sess',
  'SHA-512-256': 'SHA-512-256 (RFC 7616)',
  'SHA-512-256-sess': 'SHA-512-256-sess',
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
            <span>Username</span>
          </label>
          <VariableInput
            value={digest.username || ''}
            onChange={(username) => updateDigest({ username })}
            placeholder="{{digest_user}} or username"
          />
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">Password</label>
          <VariableInput
            key={`${maskResetKey}:digest:password`}
            type="password"
            maskResetKey={maskResetKey}
            value={digest.password || ''}
            onChange={(password) => updateDigest({ password })}
            placeholder="{{digest_password}} or password"
            showPreview={true}
          />
        </div>
      </div>

      <p className="text-[11px] text-tx-muted leading-relaxed">
        Leave <code className="font-mono">Realm</code> and <code className="font-mono">Nonce</code> empty to auto-negotiate from the server&apos;s{' '}
        <code className="font-mono">401 WWW-Authenticate</code> challenge and reuse cached session nonces automatically.
      </p>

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
                <label className="text-[11px] font-medium text-tx-secondary">Realm</label>
                <VariableInput
                  value={digest.realm || ''}
                  onChange={(realm) => updateDigest({ realm })}
                  placeholder="Optional (auto from 401 challenge)"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">Nonce</label>
                <VariableInput
                  value={digest.nonce || ''}
                  onChange={(nonce) => updateDigest({ nonce })}
                  placeholder="Optional (bypasses session cache)"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">Algorithm</label>
                <select
                  value={digest.algorithm || ''}
                  onChange={(e) =>
                    updateDigest({
                      algorithm: e.target.value ? (e.target.value as DigestAlgorithm) : undefined,
                    })
                  }
                  className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                >
                  <option value="">Auto (Prefer strongest server challenge)</option>
                  {DIGEST_ALGORITHMS.map((alg) => (
                    <option key={alg} value={alg}>
                      {ALGORITHM_LABELS[alg]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">qop (Quality of Protection)</label>
                <select
                  value={digest.qop || ''}
                  onChange={(e) =>
                    updateDigest({
                      qop: e.target.value ? (e.target.value as DigestQop) : undefined,
                    })
                  }
                  className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                >
                  <option value="">Auto (Server Challenge)</option>
                  <option value="auth">auth</option>
                  <option value="auth-int">auth-int (includes body hash)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">Nonce Count (nc)</label>
                <VariableInput
                  value={digest.nonceCount || ''}
                  onChange={(nonceCount) => updateDigest({ nonceCount })}
                  placeholder="00000001"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">Client Nonce (cnonce)</label>
                <VariableInput
                  value={digest.clientNonce || ''}
                  onChange={(clientNonce) => updateDigest({ clientNonce })}
                  placeholder="Auto-generated"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">Opaque</label>
                <VariableInput
                  value={digest.opaque || ''}
                  onChange={(opaque) => updateDigest({ opaque })}
                  placeholder="Optional"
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
              <span>Disable automatic retry on 401 challenge</span>
            </label>
          </div>
        )}
      </div>
    </div>
  );
};
