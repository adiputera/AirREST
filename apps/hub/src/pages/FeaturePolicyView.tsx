import React, { useEffect, useRef, useState } from 'react';
import { Loader2, RotateCcw, Save, SlidersHorizontal } from 'lucide-react';
import { formatDateTimeOrFallback } from '@airrest/common/date';
import { useHubStore } from '../store/useHubStore';
import { apiGetFeaturePolicy, apiUpdateFeaturePolicy } from '../lib/api';
import { hasSystemCapability } from '../lib/permissions';
import { FeatureFlags, FeaturePolicy } from '../types';

export const FeaturePolicyView: React.FC = () => {
  const apiUrl = useHubStore((state) => state.apiUrl);
  const token = useHubStore((state) => state.token);
  const refreshToken = useHubStore((state) => state.refreshToken);
  const currentUser = useHubStore((state) => state.user);

  const [featurePolicy, setFeaturePolicy] = useState<FeaturePolicy | null>(null);
  const [featureFlags, setFeatureFlags] = useState<FeatureFlags | null>(null);
  const [featurePolicyError, setFeaturePolicyError] = useState<string | null>(null);
  const [isLoadingFeaturePolicy, setIsLoadingFeaturePolicy] = useState(false);
  const [isSavingFeaturePolicy, setIsSavingFeaturePolicy] = useState(false);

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
    if (!token || !featurePolicy || !featureFlags || !canManageSystemSettings) return;
    setIsSavingFeaturePolicy(true);
    setFeaturePolicyError(null);
    try {
      const policy = await apiUpdateFeaturePolicy(apiUrl, token, featurePolicy.revision, featureFlags, refreshToken || undefined);
      setFeaturePolicy(policy);
      setFeatureFlags(policy.flags);
    } catch (err: any) {
      if (err?.status === 409 && err?.data) {
        setFeaturePolicy(err.data);
        if (err.data.flags) setFeatureFlags(err.data.flags);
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
                disabled={!featurePolicy || !featureFlags || isLoadingFeaturePolicy || isSavingFeaturePolicy}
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
