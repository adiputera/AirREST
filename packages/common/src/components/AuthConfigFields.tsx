'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Folder,
  KeyRound,
  Layers,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import type { AuthConfig, ItemAuthType, KeyValuePair, StoredOAuth2Token } from '../types/api';
import { formatAuthTypeLabel, type ResolvedInheritedAuth } from '../lib/authHeaders';
import { evaluateAuthHealth } from '../lib/authHealth';
import { scanAuthForSecretLeaks } from '../lib/secretRedaction';
import { AsapConfigPanel } from './AsapConfigPanel';
import { AwsV4ConfigPanel } from './AwsV4ConfigPanel';
import { DigestConfigPanel } from './DigestConfigPanel';
import { EdgeGridConfigPanel } from './EdgeGridConfigPanel';
import { HawkConfigPanel } from './HawkConfigPanel';
import { JwtConfigPanel } from './JwtConfigPanel';
import { NtlmConfigPanel } from './NtlmConfigPanel';
import { OAuth1ConfigPanel } from './OAuth1ConfigPanel';
import { OAuth2ConfigPanel } from './OAuth2ConfigPanel';
import { VariableInput } from './VariableInput';

export interface AuthConfigFieldsProps {
  auth: AuthConfig;
  allowedTypes: readonly ItemAuthType[];
  disabledTypes?: readonly ItemAuthType[];
  disabledTypeReason?: string;
  onChange: (updates: Partial<AuthConfig>) => void;
  maskResetKey: string;
  readOnly?: boolean;
  entityKind: 'collection' | 'folder' | 'request';
  resolvedInherit?: ResolvedInheritedAuth;
  onOpenInheritSource?: () => void;
  detachedNotice?: string;
  effectiveVariables?: Record<string, string>;
  requestHeaders?: readonly KeyValuePair[];
  requestParams?: readonly KeyValuePair[];
  oauth2Tokens?: Record<string, StoredOAuth2Token>;
  isTeamScope?: boolean;
}

function authButtonLabel(type: ItemAuthType): string {
  switch (type) {
    case 'inherit':
      return 'Inherit from parent';
    case 'none':
      return 'No Auth';
    case 'bearer':
      return 'Bearer';
    case 'basic':
      return 'Basic';
    case 'apikey':
      return 'API Key';
    case 'oauth2':
      return 'OAuth 2.0';
    case 'oauth1':
      return 'OAuth 1.0';
    case 'awsv4':
      return 'AWS Signature';
    case 'jwt':
      return 'JWT Bearer';
    case 'digest':
      return 'Digest Auth';
    case 'hawk':
      return 'Hawk Auth';
    case 'edgegrid':
      return 'EdgeGrid';
    case 'asap':
      return 'Atlassian ASAP';
    case 'ntlm':
      return 'NTLM';
  }
}

export const AuthConfigFields: React.FC<AuthConfigFieldsProps> = ({
  auth,
  allowedTypes,
  disabledTypes = [],
  disabledTypeReason,
  onChange,
  maskResetKey,
  readOnly = false,
  entityKind,
  resolvedInherit,
  onOpenInheritSource,
  detachedNotice,
  effectiveVariables,
  requestHeaders,
  requestParams,
  oauth2Tokens,
  isTeamScope = false,
}) => {
  const activeType: ItemAuthType = auth?.type || (entityKind === 'collection' ? 'none' : 'none');
  const disabledSet = new Set(disabledTypes);
  const [showHealthDetails, setShowHealthDetails] = useState(true);

  const effectiveAuthForDiagnostics: AuthConfig =
    activeType === 'inherit'
      ? resolvedInherit?.effectiveAuth ?? { type: 'none' }
      : auth || { type: 'none' };

  const healthReport = useMemo(
    () =>
      evaluateAuthHealth({
        effectiveAuth: effectiveAuthForDiagnostics,
        effectiveVariables,
        requestHeaders,
        requestParams,
        oauth2Tokens,
      }),
    [effectiveAuthForDiagnostics, effectiveVariables, requestHeaders, requestParams, oauth2Tokens]
  );

  const secretLeaks = useMemo(
    () => (activeType === 'inherit' ? [] : scanAuthForSecretLeaks(auth)),
    [activeType, auth]
  );

  const renderInheritPanel = () => {
    if (detachedNotice) {
      return (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
          {detachedNotice}
        </div>
      );
    }

    const effective = resolvedInherit?.effectiveAuth ?? { type: 'none' };
    const source = resolvedInherit?.source ?? { kind: 'none' };
    const effectiveLabel = formatAuthTypeLabel(effective.type);
    const hasActiveAuth = effective.type !== 'none';
    const isFromFolder = source.kind === 'folder';
    const isFromCollection = source.kind === 'collection';
    const sourceContainerLabel = isFromFolder
      ? `Folder "${source.name || 'Parent Folder'}"`
      : isFromCollection
        ? `Collection "${source.name || 'Parent Collection'}"`
        : 'parent';

    return (
      <div className="rounded-lg border border-line bg-surface/80 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium border ${
                hasActiveAuth
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : 'border-line bg-element text-tx-muted'
              }`}
            >
              {hasActiveAuth ? (
                <KeyRound className="h-3 w-3" />
              ) : (
                <ShieldOff className="h-3 w-3" />
              )}
              <span>{effectiveLabel}</span>
            </span>
            <span className="text-tx-secondary flex items-center gap-1">
              {isFromFolder && <Folder className="h-3.5 w-3.5 text-amber-500 shrink-0" />}
              {isFromCollection && <Layers className="h-3.5 w-3.5 text-sky-500 shrink-0" />}
              <span>
                {hasActiveAuth
                  ? `Inherited from ${sourceContainerLabel}`
                  : isFromFolder || isFromCollection
                    ? `No authorization configured on ${sourceContainerLabel}`
                    : 'No parent authorization configured'}
              </span>
            </span>
          </div>

          {onOpenInheritSource && (isFromFolder || isFromCollection) && (
            <button
              type="button"
              onClick={onOpenInheritSource}
              className="inline-flex items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-500/20 transition cursor-pointer"
            >
              <span>Open {isFromFolder ? 'Folder' : 'Collection'} Auth</span>
              <ArrowUpRight className="h-3 w-3" />
            </button>
          )}
        </div>

        <p className="text-[11px] text-tx-muted leading-relaxed">
          {hasActiveAuth
            ? `This ${entityKind} automatically uses the ${effectiveLabel} credentials defined on ${sourceContainerLabel}.`
            : `Configure authorization on ${sourceContainerLabel} to share credentials automatically across child requests, or pick a specific auth type above to override.`}
        </p>
      </div>
    );
  };

  return (
    <div className="rounded-xl border border-line bg-card/50 p-4 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="text-xs font-semibold text-tx-secondary">Type:</label>
        <div className="flex flex-wrap gap-2">
          {allowedTypes.map((type) => {
            const isSelected = activeType === type;
            const isDisabled = readOnly || disabledSet.has(type);
            return (
              <button
                key={type}
                type="button"
                disabled={isDisabled}
                title={disabledSet.has(type) ? disabledTypeReason : undefined}
                onClick={() => {
                  if (!isDisabled) onChange({ type });
                }}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                  isSelected
                    ? 'bg-sky-500/20 text-sky-600 dark:text-sky-400 border border-sky-500/30'
                    : 'border border-line text-tx-muted hover:bg-hover hover:text-tx-primary'
                } ${isDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
              >
                {authButtonLabel(type)}
              </button>
            );
          })}
        </div>
      </div>

      {(activeType === 'oauth2' ||
        activeType === 'awsv4' ||
        activeType === 'jwt' ||
        activeType === 'digest' ||
        activeType === 'oauth1' ||
        activeType === 'hawk' ||
        activeType === 'edgegrid' ||
        activeType === 'asap' ||
        activeType === 'ntlm') && (
        <div className="flex items-center gap-1.5 text-[11px] text-amber-600/90 dark:text-amber-400/90">
          <span className="inline-flex items-center rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.2 text-[10px] font-semibold uppercase tracking-wide shrink-0">
            Beta
          </span>
          <span>
            {activeType === 'oauth2'
              ? 'OAuth 2.0 support is currently in beta — verify token exchange, callbacks, and auto-refresh against your provider.'
              : activeType === 'oauth1'
                ? 'OAuth 1.0 support is currently in beta — verify signature method, realm, and parameter placement against your provider.'
                : activeType === 'awsv4'
                  ? 'AWS Signature v4 support is currently in beta — verify signed headers or query parameters against your AWS endpoint.'
                  : activeType === 'jwt'
                    ? 'JWT Bearer signing is currently in beta — verify algorithm, claims, and key encoding against your auth server.'
                    : activeType === 'hawk'
                      ? 'Hawk authentication is currently in beta — verify timestamp skew, nonce, and optional payload hash with your server.'
                      : activeType === 'edgegrid'
                        ? 'Akamai EdgeGrid authentication is currently in beta — verify tokens, max body size, and headersToSign against your API.'
                        : activeType === 'asap'
                          ? 'Atlassian ASAP authentication is currently in beta — verify issuer, audience, key ID, and private key.'
                          : activeType === 'ntlm'
                            ? 'NTLM authentication is currently in beta — native NTLMv2 Type 1->2->3 handshakes run on AirREST Desktop.'
                            : 'Digest Auth is currently in beta — verify challenge negotiation, algorithm, and qop compatibility against your target server.'}
          </span>
        </div>
      )}

      {activeType === 'inherit' && (
        <div className="pt-2 border-t border-line">{renderInheritPanel()}</div>
      )}

      {activeType === 'none' && (
        <div className="pt-2 text-xs text-tx-muted">
          {entityKind === 'collection'
            ? 'This collection does not set default authorization. Select Bearer, Basic, API Key, OAuth 2.0, AWS Signature, JWT Bearer, or Digest Auth above to share auth credentials with inheriting folders and requests.'
            : entityKind === 'folder'
              ? 'This folder explicitly disables authorization (blocking parent inheritance for child items set to Inherit).'
              : 'This request does not use authorization. Select Inherit from parent, Bearer, Basic, API Key, OAuth 2.0, AWS Signature, JWT Bearer, or Digest Auth above to configure auth credentials.'}
        </div>
      )}

      {activeType === 'bearer' && (
        <div className={`space-y-1.5 pt-2 border-t border-line ${readOnly ? 'pointer-events-none opacity-75' : ''}`}>
          <label className="flex items-center gap-1.5 text-xs font-medium text-tx-secondary">
            <KeyRound className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
            <span>Bearer Token</span>
          </label>
          <VariableInput
            key={`${maskResetKey}:auth:bearer`}
            type="password"
            maskResetKey={maskResetKey}
            value={auth?.bearerToken || ''}
            onChange={(bearerToken) => {
              if (!readOnly) onChange({ bearerToken });
            }}
            placeholder="Bearer token or {{token}}..."
            showPreview={true}
          />
        </div>
      )}

      {activeType === 'basic' && (
        <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-line ${readOnly ? 'pointer-events-none opacity-75' : ''}`}>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-tx-secondary">Username</label>
            <VariableInput
              value={auth?.basicUsername || ''}
              onChange={(basicUsername) => {
                if (!readOnly) onChange({ basicUsername });
              }}
              placeholder="Username or {{username}}"
              showPreview={true}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-tx-secondary">Password</label>
            <VariableInput
              key={`${maskResetKey}:auth:basic-password`}
              type="password"
              maskResetKey={maskResetKey}
              value={auth?.basicPassword || ''}
              onChange={(basicPassword) => {
                if (!readOnly) onChange({ basicPassword });
              }}
              placeholder="Password or {{password}}"
              showPreview={true}
            />
          </div>
        </div>
      )}

      {activeType === 'apikey' && (
        <div className={`space-y-3 pt-2 border-t border-line ${readOnly ? 'pointer-events-none opacity-75' : ''}`}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-tx-secondary">Key Name</label>
              <VariableInput
                value={auth?.apiKeyKey || ''}
                onChange={(apiKeyKey) => {
                  if (!readOnly) onChange({ apiKeyKey });
                }}
                placeholder="e.g. X-API-Key or api_key"
                autocompleteMode={auth?.apiKeyIn !== 'query' ? 'header-name' : 'variable-only'}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-tx-secondary">Key Value</label>
              <VariableInput
                key={`${maskResetKey}:auth:apikey-value`}
                type="password"
                maskResetKey={maskResetKey}
                value={auth?.apiKeyValue || ''}
                onChange={(apiKeyValue) => {
                  if (!readOnly) onChange({ apiKeyValue });
                }}
                placeholder="e.g. secret_value or {{apiKey}}"
                showPreview={true}
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-tx-secondary">Add to:</label>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={readOnly}
                onClick={() => {
                  if (!readOnly) onChange({ apiKeyIn: 'header' });
                }}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  auth?.apiKeyIn !== 'query'
                    ? 'bg-sky-500/20 text-sky-600 dark:text-sky-400 border border-sky-500/30'
                    : 'border border-line text-tx-muted hover:text-tx-primary'
                } ${readOnly ? 'cursor-not-allowed' : 'cursor-pointer'}`}
              >
                Header
              </button>
              <button
                type="button"
                disabled={readOnly}
                onClick={() => {
                  if (!readOnly) onChange({ apiKeyIn: 'query' });
                }}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  auth?.apiKeyIn === 'query'
                    ? 'bg-sky-500/20 text-sky-600 dark:text-sky-400 border border-sky-500/30'
                    : 'border border-line text-tx-muted hover:text-tx-primary'
                } ${readOnly ? 'cursor-not-allowed' : 'cursor-pointer'}`}
              >
                Query Params
              </button>
            </div>
          </div>
        </div>
      )}

      {activeType === 'oauth2' && (
        <OAuth2ConfigPanel
          auth={auth}
          onChange={onChange}
          maskResetKey={maskResetKey}
          readOnly={readOnly}
        />
      )}

      {activeType === 'oauth1' && (
        <OAuth1ConfigPanel
          auth={auth}
          onChange={onChange}
          maskResetKey={maskResetKey}
          readOnly={readOnly}
        />
      )}

      {activeType === 'awsv4' && (
        <AwsV4ConfigPanel
          auth={auth}
          onChange={onChange}
          maskResetKey={maskResetKey}
          readOnly={readOnly}
        />
      )}

      {activeType === 'jwt' && (
        <JwtConfigPanel
          auth={auth}
          onChange={onChange}
          maskResetKey={maskResetKey}
          readOnly={readOnly}
        />
      )}

      {activeType === 'digest' && (
        <DigestConfigPanel
          auth={auth}
          onChange={onChange}
          maskResetKey={maskResetKey}
          readOnly={readOnly}
        />
      )}

      {activeType === 'hawk' && (
        <HawkConfigPanel
          auth={auth}
          onChange={onChange}
          maskResetKey={maskResetKey}
          readOnly={readOnly}
        />
      )}

      {activeType === 'edgegrid' && (
        <EdgeGridConfigPanel
          auth={auth}
          onChange={onChange}
          maskResetKey={maskResetKey}
          readOnly={readOnly}
        />
      )}

      {activeType === 'asap' && (
        <AsapConfigPanel
          auth={auth}
          onChange={onChange}
          maskResetKey={maskResetKey}
          readOnly={readOnly}
        />
      )}

      {activeType === 'ntlm' && (
        <NtlmConfigPanel
          auth={auth}
          onChange={onChange}
          maskResetKey={maskResetKey}
          readOnly={readOnly}
        />
      )}

      {secretLeaks.length > 0 && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300 flex items-start gap-2">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-500" />
          <div className="space-y-0.5">
            <div className="font-semibold">
              {isTeamScope
                ? 'Secret Leak Guard (Team / Cloud Project)'
                : 'Secret Leak Guard'}
            </div>
            <p className="leading-relaxed">
              {secretLeaks.map((l) => l.field).join(', ')} contain{secretLeaks.length === 1 ? 's' : ''} a hardcoded literal value instead of a{' '}
              <code className="font-mono">{'{{variable}}'}</code> placeholder
              {isTeamScope
                ? ' — literal credentials in Team Projects are synced with collaborators.'
                : ' — consider storing secrets in local Environment current values.'}
            </p>
          </div>
        </div>
      )}

      {(healthReport.issues.length > 0 || healthReport.jwtInspections.length > 0) && (
        <div className="rounded-lg border border-line bg-surface/60 p-2.5 space-y-2">
          <button
            type="button"
            onClick={() => setShowHealthDetails((v) => !v)}
            className="w-full flex items-center justify-between gap-2 text-left text-[11px] font-semibold text-tx-secondary hover:text-tx-primary transition cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              {healthReport.hasAttention ? (
                <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
              )}
              <span>Pre-Flight Auth Health &amp; JWT Inspector</span>
              {healthReport.issues.length > 0 && (
                <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.2 text-[10px] text-amber-600 dark:text-amber-400">
                  {healthReport.issues.length}
                </span>
              )}
            </span>
            {showHealthDetails ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>

          {showHealthDetails && (
            <div className="space-y-2 pt-1 border-t border-line/60">
              {healthReport.issues.map((issue) => (
                <div
                  key={issue.id}
                  className={`rounded-md border px-2.5 py-1.5 text-[11px] leading-snug ${
                    issue.severity === 'error'
                      ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                      : issue.severity === 'warning'
                        ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                        : 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                  }`}
                >
                  <div className="font-semibold">{issue.title}</div>
                  <div className="opacity-90">{issue.detail}</div>
                </div>
              ))}

              {healthReport.jwtInspections.map((jwt, idx) => (
                <div
                  key={`${jwt.sourceLabel}:${idx}`}
                  className="rounded-md border border-line bg-card/60 px-2.5 py-2 text-[11px] space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-tx-primary">{jwt.sourceLabel}</span>
                    <div className="flex items-center gap-1.5">
                      {jwt.alg && (
                        <span className="rounded bg-element px-1.5 py-0.5 font-mono text-[10px] text-tx-secondary">
                          {jwt.alg}
                        </span>
                      )}
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                          jwt.status === 'expired'
                            ? 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                            : jwt.status === 'not_yet_valid'
                              ? 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                              : jwt.status === 'valid'
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                : 'border-line bg-element text-tx-muted'
                        }`}
                      >
                        {jwt.ttlLabel || 'No exp claim'}
                      </span>
                    </div>
                  </div>
                  {(jwt.iss || jwt.sub || jwt.aud || jwt.kid) && (
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px] text-tx-muted">
                      {jwt.iss && <span>iss={jwt.iss}</span>}
                      {jwt.sub && <span>sub={jwt.sub}</span>}
                      {jwt.aud && <span>aud={jwt.aud}</span>}
                      {jwt.kid && <span>kid={jwt.kid}</span>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
