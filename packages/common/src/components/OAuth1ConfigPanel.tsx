'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronRight, KeyRound, Sliders } from 'lucide-react';
import type { AuthConfig, OAuth1Config, OAuth1SignatureMethod } from '../types/api';
import { OAUTH1_SIGNATURE_METHODS } from '../lib/oauth1Signer';
import { VariableInput } from './VariableInput';

export interface OAuth1ConfigPanelProps {
  auth: AuthConfig;
  onChange: (updates: Partial<AuthConfig>) => void;
  maskResetKey: string;
  readOnly?: boolean;
}

export const OAuth1ConfigPanel: React.FC<OAuth1ConfigPanelProps> = ({
  auth,
  onChange,
  maskResetKey,
  readOnly = false,
}) => {
  const oauth1: OAuth1Config = auth?.oauth1 || {};
  const signatureMethod: OAuth1SignatureMethod = oauth1.signatureMethod || 'HMAC-SHA1';
  const isRsa = signatureMethod.startsWith('RSA-');
  const isPlaintext = signatureMethod === 'PLAINTEXT';
  const addParamsToHeader = oauth1.addParamsToHeader !== false;

  const hasAdvancedConfigured = Boolean(
    oauth1.callback?.trim() ||
      oauth1.verifier?.trim() ||
      oauth1.timestamp?.trim() ||
      oauth1.nonce?.trim() ||
      (oauth1.version !== undefined && oauth1.version !== '1.0') ||
      oauth1.realm?.trim() ||
      oauth1.addEmptyParamsToSign ||
      oauth1.includeBodyHash ||
      oauth1.encodeSignature === false
  );
  const [showAdvanced, setShowAdvanced] = useState(hasAdvancedConfigured);

  const updateOAuth1 = (patch: Partial<OAuth1Config>) => {
    if (readOnly) return;
    onChange({
      oauth1: {
        ...oauth1,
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
            <span>Signature Method</span>
          </label>
          <select
            value={signatureMethod}
            disabled={readOnly}
            onChange={(e) => updateOAuth1({ signatureMethod: e.target.value as OAuth1SignatureMethod })}
            className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
          >
            {OAUTH1_SIGNATURE_METHODS.map((method) => (
              <option key={method} value={method}>
                {method}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">Add Authorization Data to</label>
          <select
            value={addParamsToHeader ? 'header' : 'query'}
            disabled={readOnly}
            onChange={(e) => updateOAuth1({ addParamsToHeader: e.target.value !== 'query' })}
            className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
          >
            <option value="header">Request Headers (Authorization: OAuth)</option>
            <option value="query">Request URL / Form Body</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">Consumer Key</label>
          <VariableInput
            value={oauth1.consumerKey || ''}
            onChange={(consumerKey) => updateOAuth1({ consumerKey })}
            placeholder="{{oauth1_consumer_key}}"
          />
        </div>

        {!isRsa && (
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-tx-secondary">Consumer Secret</label>
            <VariableInput
              key={`${maskResetKey}:oauth1:consumer-secret`}
              type="password"
              maskResetKey={maskResetKey}
              value={oauth1.consumerSecret || ''}
              onChange={(consumerSecret) => updateOAuth1({ consumerSecret })}
              placeholder="{{oauth1_consumer_secret}}"
              showPreview={true}
            />
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">Access Token (Optional)</label>
          <VariableInput
            value={oauth1.token || ''}
            onChange={(token) => updateOAuth1({ token })}
            placeholder="{{oauth1_token}}"
          />
        </div>

        {!isRsa && (
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-tx-secondary">Token Secret (Optional)</label>
            <VariableInput
              key={`${maskResetKey}:oauth1:token-secret`}
              type="password"
              maskResetKey={maskResetKey}
              value={oauth1.tokenSecret || ''}
              onChange={(tokenSecret) => updateOAuth1({ tokenSecret })}
              placeholder="{{oauth1_token_secret}}"
              showPreview={true}
            />
          </div>
        )}
      </div>

      {isRsa && (
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-tx-secondary">RSA Private Key (PEM)</label>
          <textarea
            rows={4}
            value={oauth1.privateKey || ''}
            onChange={(e) => updateOAuth1({ privateKey: e.target.value })}
            disabled={readOnly}
            placeholder="-----BEGIN PRIVATE KEY-----&#10;...&#10;-----END PRIVATE KEY-----"
            className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 font-mono text-[11px] text-tx-primary focus:border-sky-500 focus:outline-none"
          />
        </div>
      )}

      {isPlaintext && (
        <p className="text-[11px] text-amber-600 dark:text-amber-400">
          PLAINTEXT transmits consumer and token secrets directly inside the signature; use HTTPS endpoints only.
        </p>
      )}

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
                <label className="text-[11px] font-medium text-tx-secondary">Callback URL</label>
                <VariableInput
                  value={oauth1.callback || ''}
                  onChange={(callback) => updateOAuth1({ callback })}
                  placeholder="Optional oauth_callback"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">Verifier</label>
                <VariableInput
                  value={oauth1.verifier || ''}
                  onChange={(verifier) => updateOAuth1({ verifier })}
                  placeholder="Optional oauth_verifier"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">Timestamp</label>
                <VariableInput
                  value={oauth1.timestamp || ''}
                  onChange={(timestamp) => updateOAuth1({ timestamp })}
                  placeholder="Auto UNIX seconds if empty"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">Nonce</label>
                <VariableInput
                  value={oauth1.nonce || ''}
                  onChange={(nonce) => updateOAuth1({ nonce })}
                  placeholder="Auto random string if empty"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">Version</label>
                <VariableInput
                  value={oauth1.version ?? '1.0'}
                  onChange={(version) => updateOAuth1({ version })}
                  placeholder="1.0"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-tx-secondary">Realm</label>
                <VariableInput
                  value={oauth1.realm || ''}
                  onChange={(realm) => updateOAuth1({ realm })}
                  placeholder="Optional realm (Header mode only)"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 pt-1">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-tx-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(oauth1.includeBodyHash)}
                  onChange={(e) => updateOAuth1({ includeBodyHash: e.target.checked })}
                  className="h-3.5 w-3.5 rounded border-line accent-sky-500"
                />
                <span>Include body hash (<code className="font-mono">oauth_body_hash</code>)</span>
              </label>

              <label className="inline-flex items-center gap-1.5 text-[11px] text-tx-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(oauth1.addEmptyParamsToSign)}
                  onChange={(e) => updateOAuth1({ addEmptyParamsToSign: e.target.checked })}
                  className="h-3.5 w-3.5 rounded border-line accent-sky-500"
                />
                <span>Add empty parameters to signature</span>
              </label>

              <label className="inline-flex items-center gap-1.5 text-[11px] text-tx-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={oauth1.encodeSignature !== false}
                  onChange={(e) => updateOAuth1({ encodeSignature: e.target.checked })}
                  className="h-3.5 w-3.5 rounded border-line accent-sky-500"
                />
                <span>Encode signature in header</span>
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
