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
import { t } from '../i18n';
import { tRich } from '../i18n/rich';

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
  return t(`auth.types.${type}`);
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
      ? t('auth.fields.inheritSourceFolder', {
          name: source.name || t('auth.fields.inheritSourceDefaultFolder'),
        })
      : isFromCollection
        ? t('auth.fields.inheritSourceCollection', {
            name: source.name || t('auth.fields.inheritSourceDefaultCollection'),
          })
        : t('auth.fields.inheritSourceParent');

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
                  ? t('auth.fields.inheritedFrom', { source: sourceContainerLabel })
                  : isFromFolder || isFromCollection
                    ? t('auth.fields.noAuthOnSource', { source: sourceContainerLabel })
                    : t('auth.fields.noParentAuth')}
              </span>
            </span>
          </div>

          {onOpenInheritSource && (isFromFolder || isFromCollection) && (
            <button
              type="button"
              onClick={onOpenInheritSource}
              className="inline-flex items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-500/20 transition cursor-pointer"
            >
              <span>{isFromFolder ? t('auth.fields.openFolderAuth') : t('auth.fields.openCollectionAuth')}</span>
              <ArrowUpRight className="h-3 w-3" />
            </button>
          )}
        </div>

        <p className="text-[11px] text-tx-muted leading-relaxed">
          {hasActiveAuth
            ? t('auth.fields.inheritActiveHint', {
                entityKind,
                effectiveLabel,
                source: sourceContainerLabel,
              })
            : t('auth.fields.inheritEmptyHint', { source: sourceContainerLabel })}
        </p>
      </div>
    );
  };

  return (
    <div className="rounded-xl border border-line bg-card/50 p-4 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="text-xs font-semibold text-tx-secondary">{t('auth.fields.typeLabel')}</label>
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
            {t('auth.shared.betaBadge')}
          </span>
          <span>
            {activeType === 'oauth2'
              ? t('auth.fields.betaOAuth2')
              : activeType === 'oauth1'
                ? t('auth.fields.betaOAuth1')
                : activeType === 'awsv4'
                  ? t('auth.fields.betaAwsV4')
                  : activeType === 'jwt'
                    ? t('auth.fields.betaJwt')
                    : activeType === 'hawk'
                      ? t('auth.fields.betaHawk')
                      : activeType === 'edgegrid'
                        ? t('auth.fields.betaEdgeGrid')
                        : activeType === 'asap'
                          ? t('auth.fields.betaAsap')
                          : activeType === 'ntlm'
                            ? t('auth.fields.betaNtlm')
                            : t('auth.fields.betaDigest')}
          </span>
        </div>
      )}

      {activeType === 'inherit' && (
        <div className="pt-2 border-t border-line">{renderInheritPanel()}</div>
      )}

      {activeType === 'none' && (
        <div className="pt-2 text-xs text-tx-muted">
          {entityKind === 'collection'
            ? t('auth.fields.noneCollection')
            : entityKind === 'folder'
              ? t('auth.fields.noneFolder')
              : t('auth.fields.noneRequest')}
        </div>
      )}

      {activeType === 'bearer' && (
        <div className={`space-y-1.5 pt-2 border-t border-line ${readOnly ? 'pointer-events-none opacity-75' : ''}`}>
          <label className="flex items-center gap-1.5 text-xs font-medium text-tx-secondary">
            <KeyRound className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
            <span>{t('auth.fields.bearerTokenLabel')}</span>
          </label>
          <VariableInput
            key={`${maskResetKey}:auth:bearer`}
            type="password"
            maskResetKey={maskResetKey}
            value={auth?.bearerToken || ''}
            onChange={(bearerToken) => {
              if (!readOnly) onChange({ bearerToken });
            }}
            placeholder={t('auth.fields.bearerTokenPlaceholder')}
            showPreview={true}
          />
        </div>
      )}

      {activeType === 'basic' && (
        <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-line ${readOnly ? 'pointer-events-none opacity-75' : ''}`}>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-tx-secondary">{t('auth.shared.usernameLabel')}</label>
            <VariableInput
              value={auth?.basicUsername || ''}
              onChange={(basicUsername) => {
                if (!readOnly) onChange({ basicUsername });
              }}
              placeholder={t('auth.fields.basicUsernamePlaceholder')}
              showPreview={true}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-tx-secondary">{t('auth.shared.passwordLabel')}</label>
            <VariableInput
              key={`${maskResetKey}:auth:basic-password`}
              type="password"
              maskResetKey={maskResetKey}
              value={auth?.basicPassword || ''}
              onChange={(basicPassword) => {
                if (!readOnly) onChange({ basicPassword });
              }}
              placeholder={t('auth.fields.basicPasswordPlaceholder')}
              showPreview={true}
            />
          </div>
        </div>
      )}

      {activeType === 'apikey' && (
        <div className={`space-y-3 pt-2 border-t border-line ${readOnly ? 'pointer-events-none opacity-75' : ''}`}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-tx-secondary">{t('auth.fields.apiKeyNameLabel')}</label>
              <VariableInput
                value={auth?.apiKeyKey || ''}
                onChange={(apiKeyKey) => {
                  if (!readOnly) onChange({ apiKeyKey });
                }}
                placeholder={t('auth.fields.apiKeyNamePlaceholder')}
                autocompleteMode={auth?.apiKeyIn !== 'query' ? 'header-name' : 'variable-only'}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-tx-secondary">{t('auth.fields.apiKeyValueLabel')}</label>
              <VariableInput
                key={`${maskResetKey}:auth:apikey-value`}
                type="password"
                maskResetKey={maskResetKey}
                value={auth?.apiKeyValue || ''}
                onChange={(apiKeyValue) => {
                  if (!readOnly) onChange({ apiKeyValue });
                }}
                placeholder={t('auth.fields.apiKeyValuePlaceholder')}
                showPreview={true}
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-tx-secondary">{t('auth.fields.apiKeyAddToLabel')}</label>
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
                {t('auth.fields.apiKeyHeader')}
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
                {t('auth.fields.apiKeyQueryParams')}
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
                ? t('auth.fields.secretLeakTeamTitle')
                : t('auth.fields.secretLeakTitle')}
            </div>
            <p className="leading-relaxed">
              {tRich(
                secretLeaks.length === 1
                  ? isTeamScope
                    ? 'auth.fields.secretLeakBodySingleTeam'
                    : 'auth.fields.secretLeakBodySingleLocal'
                  : isTeamScope
                    ? 'auth.fields.secretLeakBodyPluralTeam'
                    : 'auth.fields.secretLeakBodyPluralLocal',
                { fields: secretLeaks.map((l) => l.field).join(', ') },
                { code: (content) => <code className="font-mono">{content}</code> }
              )}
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
              <span>{t('auth.fields.healthInspectorTitle')}</span>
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
                        {jwt.ttlLabel || t('auth.fields.jwtNoExpClaim')}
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
