import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2, RotateCcw, Save, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { formatDateTimeOrFallback } from '@airrest/common/date';
import { useHubStore } from '../store/useHubStore';
import { apiGetFeaturePolicy, apiUpdateFeaturePolicy } from '../lib/api';
import { hasSystemCapability } from '../lib/permissions';
import { FeatureFlags, FeaturePolicy, SessionPolicy } from '../types';

export const FeaturePolicyView: React.FC = () => {
  const apiUrl = useHubStore((state) => state.apiUrl);
  const token = useHubStore((state) => state.token);
  const refreshToken = useHubStore((state) => state.refreshToken);
  const currentUser = useHubStore((state) => state.user);

  const setStoreFeaturePolicy = useHubStore((state) => state.setFeaturePolicy);

  const [featurePolicy, setFeaturePolicy] = useState<FeaturePolicy | null>(null);
  const [featureFlags, setFeatureFlags] = useState<FeatureFlags | null>(null);
  const [sessionPolicy, setSessionPolicy] = useState<SessionPolicy | null>(null);
  const [featurePolicyError, setFeaturePolicyError] = useState<string | null>(null);
  const [isLoadingFeaturePolicy, setIsLoadingFeaturePolicy] = useState(false);
  const [isSavingFeaturePolicy, setIsSavingFeaturePolicy] = useState(false);

  const sessionPolicyValidationError =
    sessionPolicy &&
    sessionPolicy.offline_hard_wipe_hours > 0 &&
    sessionPolicy.offline_hard_wipe_hours * 60 < sessionPolicy.offline_grace_minutes
      ? 'Offline hard wipe hours * 60 must be at least the offline grace period (minutes), or set hard wipe to 0 to disable.'
      : null;

  const refreshExpirationDays =
    typeof sessionPolicy?.refresh_expiration_days === 'number' &&
    Number.isInteger(sessionPolicy.refresh_expiration_days) &&
    sessionPolicy.refresh_expiration_days > 0
      ? sessionPolicy.refresh_expiration_days
      : typeof featurePolicy?.session_policy?.refresh_expiration_days === 'number' &&
          Number.isInteger(featurePolicy.session_policy.refresh_expiration_days) &&
          featurePolicy.session_policy.refresh_expiration_days > 0
        ? featurePolicy.session_policy.refresh_expiration_days
        : null;
  const refreshExpirationHours = refreshExpirationDays !== null ? refreshExpirationDays * 24 : null;
  const sessionPolicyRefreshWarning =
    sessionPolicy &&
    refreshExpirationHours !== null &&
    sessionPolicy.offline_hard_wipe_hours > refreshExpirationHours
      ? `Warning: Offline hard wipe (${sessionPolicy.offline_hard_wipe_hours}h) exceeds the server refresh token lifetime (${refreshExpirationDays}d / ${refreshExpirationHours}h). Password sessions will still expire and wipe local cloud data once the refresh token expires.`
      : null;

  const isAuthenticated = Boolean(token);
  const canReadFeaturePolicy = hasSystemCapability(currentUser, 'feature_policy:read');
  const canManageSystemSettings = hasSystemCapability(currentUser, 'system:settings');
  const policyLoadSeqRef = useRef(0);

  const loadFeaturePolicy = async (clearError = true) => {
    const seq = ++policyLoadSeqRef.current;
    const live = useHubStore.getState();
    if (!live.token || !hasSystemCapability(live.user, 'feature_policy:read')) return;
    setIsLoadingFeaturePolicy(true);
    if (clearError) setFeaturePolicyError(null);
    try {
      const policy = await apiGetFeaturePolicy(apiUrl, live.token, live.refreshToken || undefined);
      if (seq !== policyLoadSeqRef.current) return;
      setFeaturePolicy(policy);
      setFeatureFlags(policy.flags);
      setSessionPolicy(policy.session_policy ?? null);
      setStoreFeaturePolicy(policy);
    } catch (err: unknown) {
      if (seq !== policyLoadSeqRef.current) return;
      setFeaturePolicyError(err instanceof Error ? err.message : 'Failed to load feature controls');
    } finally {
      if (seq === policyLoadSeqRef.current) {
        setIsLoadingFeaturePolicy(false);
      }
    }
  };

  useEffect(() => {
    if (isAuthenticated && canReadFeaturePolicy) {
      void loadFeaturePolicy();
    }
  }, [apiUrl, isAuthenticated, currentUser?.id, currentUser?.role, canReadFeaturePolicy]);

  const saveFeaturePolicy = async () => {
    if (!token || !featurePolicy || !featureFlags || !canManageSystemSettings || sessionPolicyValidationError) return;
    setIsSavingFeaturePolicy(true);
    setFeaturePolicyError(null);
    try {
      const policy = await apiUpdateFeaturePolicy(
        apiUrl,
        token,
        featurePolicy.revision,
        featureFlags,
        refreshToken || undefined,
        sessionPolicy ?? undefined,
      );
      setFeaturePolicy(policy);
      setFeatureFlags(policy.flags);
      setSessionPolicy(policy.session_policy ?? null);
      setStoreFeaturePolicy(policy);
    } catch (err: any) {
      if (err?.status === 409 && err?.data) {
        setFeaturePolicy(err.data);
        if (err.data.flags) setFeatureFlags(err.data.flags);
        setSessionPolicy(err.data.session_policy ?? null);
        setStoreFeaturePolicy(err.data);
        setFeaturePolicyError('Conflict: Feature policy was modified by another administrator. Form refreshed with latest revision.');
      } else {
        setFeaturePolicyError(err instanceof Error ? err.message : 'Failed to save feature controls');
      }
    } finally {
      setIsSavingFeaturePolicy(false);
    }
  };

  if (!canReadFeaturePolicy) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-zinc-400">
        Access Denied: Superadmin or Auditor privileges required.
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8 bg-zinc-950">
      <div className="max-w-5xl mx-auto space-y-6 animate-in fade-in duration-150">
        {/* Header Banner */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-sky-500/30 bg-sky-500/5 p-4 sm:p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/10 text-sky-400 border border-sky-500/20 shrink-0">
              <SlidersHorizontal className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold text-zinc-100">Global Feature Controls</h1>
                {!canManageSystemSettings && (
                  <span className="rounded bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-400 border border-emerald-500/20">
                    Read-Only
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                Applies to every cloud workspace, team, and project. Role permissions still apply.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
            <button
              type="button"
              onClick={() => void loadFeaturePolicy()}
              disabled={isLoadingFeaturePolicy || isSavingFeaturePolicy}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-300 transition hover:border-zinc-700 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw className={`h-3.5 w-3.5 ${isLoadingFeaturePolicy ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            {canManageSystemSettings && (
              <button
                type="button"
                onClick={() => void saveFeaturePolicy()}
                disabled={!featurePolicy || !featureFlags || isLoadingFeaturePolicy || isSavingFeaturePolicy || Boolean(sessionPolicyValidationError)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSavingFeaturePolicy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                Save controls
              </button>
            )}
          </div>
        </div>

        {/* Policy Controls Card */}
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4 sm:p-6">
          {featurePolicyError && (
            <p className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
              {featurePolicyError}
            </p>
          )}

          {isLoadingFeaturePolicy ? (
            <p className="text-xs text-zinc-400">
              <Loader2 className="mr-2 inline h-3.5 w-3.5 animate-spin" />
              Loading feature controls…
            </p>
          ) : featureFlags ? (
            <div className="space-y-6">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {([
                  ['collection.move', 'Move Collection', 'Allow moving cloud collections between eligible scopes.'],
                  ['collection.delete', 'Delete Collection', 'Allow deleting cloud collections, including sync deletions.'],
                  ['collection.export', 'Export Collection', 'Allow supported clients to export cloud collections.'],
                ] as const).map(([key, label, description]) => (
                  <label
                    key={key}
                    className={`flex items-start justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5 ${
                      canManageSystemSettings ? 'cursor-pointer hover:border-zinc-700' : 'cursor-default opacity-80'
                    }`}
                  >
                    <span>
                      <span className="block text-xs font-semibold text-zinc-200">{label}</span>
                      <span className="mt-1 block text-[11px] leading-relaxed text-zinc-500">{description}</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={featureFlags[key]}
                      disabled={!canManageSystemSettings}
                      onChange={(event) =>
                        setFeatureFlags((current) =>
                          current ? { ...current, [key]: event.target.checked } : current
                        )
                      }
                      className="mt-0.5 h-4 w-4 accent-sky-500 disabled:cursor-not-allowed"
                    />
                  </label>
                ))}
              </div>

              {sessionPolicy && (
                <div className="border-t border-zinc-800 pt-5">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-sky-400" />
                      <h2 className="text-sm font-semibold text-zinc-100">Offline Session Security</h2>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider border ${
                        featurePolicy?.session_policy?.source === 'database'
                          ? 'border-sky-500/30 bg-sky-500/10 text-sky-300'
                          : 'border-zinc-700 bg-zinc-800/80 text-zinc-300'
                      }`}
                    >
                      {featurePolicy?.session_policy?.source === 'database' ? 'Database Override' : 'Environment Default'}
                    </span>
                  </div>

                  {sessionPolicyValidationError && (
                    <p className="mb-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                      {sessionPolicyValidationError}
                    </p>
                  )}

                  {sessionPolicyRefreshWarning && (
                    <div
                      role="alert"
                      className="mb-3 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-300"
                    >
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                      <span>{sessionPolicyRefreshWarning}</span>
                    </div>
                  )}

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <label className="flex flex-col justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5">
                      <span>
                        <span className="block text-xs font-semibold text-zinc-200">Offline Grace Period (minutes)</span>
                        <span className="mt-1 block text-[11px] leading-relaxed text-zinc-500">
                          Lock cloud workspace after this many minutes without backend verification (0 = strict).
                        </span>
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={43200}
                        value={sessionPolicy.offline_grace_minutes}
                        disabled={!canManageSystemSettings}
                        onChange={(event) => {
                          const parsed = Number.parseInt(event.target.value, 10);
                          const next = Number.isFinite(parsed) ? Math.max(0, Math.min(43200, parsed)) : 0;
                          setSessionPolicy((current) =>
                            current ? { ...current, offline_grace_minutes: next } : current
                          );
                        }}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-mono text-zinc-100 focus:border-sky-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                      />
                    </label>

                    <label className="flex flex-col justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5">
                      <span>
                        <span className="block text-xs font-semibold text-zinc-200">Offline Hard Wipe After (hours)</span>
                        <span className="mt-1 block text-[11px] leading-relaxed text-zinc-500">
                          Sign out and wipe cached cloud data after this many offline hours (0 = disabled).
                          {refreshExpirationHours !== null && (
                            <> Server refresh token lifetime: {refreshExpirationDays}d ({refreshExpirationHours}h).</>
                          )}
                        </span>
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={720}
                        value={sessionPolicy.offline_hard_wipe_hours}
                        disabled={!canManageSystemSettings}
                        onChange={(event) => {
                          const parsed = Number.parseInt(event.target.value, 10);
                          const next = Number.isFinite(parsed) ? Math.max(0, Math.min(720, parsed)) : 0;
                          setSessionPolicy((current) =>
                            current ? { ...current, offline_hard_wipe_hours: next } : current
                          );
                        }}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-mono text-zinc-100 focus:border-sky-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                      />
                    </label>

                    <label
                      className={`flex items-start justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5 ${
                        canManageSystemSettings ? 'cursor-pointer hover:border-zinc-700' : 'cursor-default opacity-80'
                      }`}
                    >
                      <span>
                        <span className="block text-xs font-semibold text-zinc-200">Require Online on Startup</span>
                        <span className="mt-1 block text-[11px] leading-relaxed text-zinc-500">
                          Lock cloud workspace on launch until backend verifies the session.
                        </span>
                      </span>
                      <input
                        type="checkbox"
                        checked={sessionPolicy.require_online_on_startup}
                        disabled={!canManageSystemSettings}
                        onChange={(event) =>
                          setSessionPolicy((current) =>
                            current ? { ...current, require_online_on_startup: event.target.checked } : current
                          )
                        }
                        className="mt-0.5 h-4 w-4 accent-sky-500 disabled:cursor-not-allowed"
                      />
                    </label>
                  </div>
                </div>
              )}
            </div>
          ) : null}

          {featurePolicy && (
            <p className="mt-4 text-[11px] text-zinc-500">
              Policy revision {featurePolicy.revision} · last updated {formatDateTimeOrFallback(featurePolicy.updated_at)}
            </p>
          )}
        </section>
      </div>
    </div>
  );
};
