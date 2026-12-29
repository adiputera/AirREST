/**
 * Admin release management, rollback, and integrity verification console for AirREST Hub.
 *
 * @author Yusuf F. Adiputera
 */

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Package,
  Pencil,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { formatDateTimeOrFallback } from '@airrest/common/date';
import { t } from '@airrest/common/i18n';
import { tRich } from '@airrest/common/i18n/rich';
import { ConfirmModal } from '../components/ConfirmModal';
import {
  apiActivateRelease,
  apiDeleteRelease,
  apiListAdminReleases,
  apiUpdateReleaseAssetVisibility,
  apiUpdateReleaseNotes,
  apiVerifyRelease,
} from '../lib/releasesApi';
import { hasSystemCapability } from '../lib/permissions';
import { formatBytes } from '../lib/releases';
import { useHubStore } from '../store/useHubStore';
import { AppRelease, AppReleaseAsset } from '../types';

function isSafeDownloadURL(raw?: string): raw is string {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function renderVerificationBadge(asset: AppReleaseAsset): React.ReactElement {
  const status = asset.verification_status ?? 'pending';
  if (status === 'verified') {
    const details = [
      asset.verified_at ? `Verified ${formatDateTimeOrFallback(asset.verified_at)}` : t('hub.releases.statusVerified'),
      asset.verified_etag ? `ETag: ${asset.verified_etag}` : null,
    ].filter(Boolean).join(' • ');
    return (
      <span
        title={details}
        className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300"
      >
        <ShieldCheck className="h-3 w-3" />
        <span>{t('hub.releases.statusVerified')}</span>
      </span>
    );
  }
  if (status === 'mismatch') {
    return (
      <span
        title={asset.verification_error || t('hub.releases.mismatchBadge')}
        className="inline-flex items-center gap-1 rounded border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-medium text-rose-300"
      >
        <ShieldAlert className="h-3 w-3" />
        <span>{t('hub.releases.statusMismatch')}</span>
      </span>
    );
  }
  if (status === 'error') {
    return (
      <span
        title={asset.verification_error || t('hub.releases.verifyErrorBadge')}
        className="inline-flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-300"
      >
        <AlertTriangle className="h-3 w-3" />
        <span>{t('hub.releases.statusError')}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800/80 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
      <Clock className="h-3 w-3" />
      <span>{t('hub.releases.statusPending')}</span>
    </span>
  );
}

export const ReleasesView: React.FC = () => {
  const apiUrl = useHubStore((state) => state.apiUrl);
  const token = useHubStore((state) => state.token);
  const refreshToken = useHubStore((state) => state.refreshToken);
  const currentUser = useHubStore((state) => state.user);

  const canManageReleases = hasSystemCapability(currentUser, 'system:settings');

  const [releases, setReleases] = useState<AppRelease[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [activatingRelease, setActivatingRelease] = useState<AppRelease | null>(null);
  const [isActivating, setIsActivating] = useState(false);
  const [activateError, setActivateError] = useState<string | null>(null);

  const [editingRelease, setEditingRelease] = useState<AppRelease | null>(null);
  const [editNotes, setEditNotes] = useState('');
  const [isSavingNotes, setIsSavingNotes] = useState(false);
  const [editNotesError, setEditNotesError] = useState<string | null>(null);

  const [deletingRelease, setDeletingRelease] = useState<AppRelease | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [verifyingReleaseId, setVerifyingReleaseId] = useState<string | null>(null);
  const [togglingAssetId, setTogglingAssetId] = useState<string | null>(null);
  const [visibilityTarget, setVisibilityTarget] = useState<{
    release: AppRelease;
    asset: AppReleaseAsset;
    nextVisible: boolean;
  } | null>(null);
  const [visibilityError, setVisibilityError] = useState<string | null>(null);

  const loadReleases = async () => {
    const live = useHubStore.getState();
    const activeToken = live.token || token;
    if (!activeToken || !canManageReleases) return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const list = await apiListAdminReleases(apiUrl, activeToken, live.refreshToken || refreshToken || undefined);
      setReleases(list);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load releases');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (token && canManageReleases) {
      void loadReleases();
    }
  }, [apiUrl, token, canManageReleases]);

  if (!canManageReleases) {
    return (
      <div className="flex-1 p-6">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-8 text-center space-y-2">
          <ShieldAlert className="mx-auto h-7 w-7 text-amber-400" />
          <p className="text-sm font-semibold text-zinc-100">{t('hub.releases.restrictedTitle')}</p>
          <p className="text-xs text-zinc-400">{t('hub.releases.restrictedDesc')}</p>
        </div>
      </div>
    );
  }

  const handleConfirmActivate = async () => {
    if (!activatingRelease || !token) return;
    setIsActivating(true);
    setActivateError(null);
    try {
      await apiActivateRelease(apiUrl, token, activatingRelease.id, refreshToken || undefined);
      setActivatingRelease(null);
      await loadReleases();
    } catch (err: unknown) {
      setActivateError(err instanceof Error ? err.message : 'Failed to activate release');
    } finally {
      setIsActivating(false);
    }
  };

  const handleSaveNotes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRelease || !token) return;
    setIsSavingNotes(true);
    setEditNotesError(null);
    try {
      const updated = await apiUpdateReleaseNotes(apiUrl, token, editingRelease.id, editNotes, refreshToken || undefined);
      setReleases((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setEditingRelease(null);
    } catch (err: unknown) {
      setEditNotesError(err instanceof Error ? err.message : 'Failed to update release notes');
    } finally {
      setIsSavingNotes(false);
    }
  };

  const handleVerifyRelease = async (release: AppRelease) => {
    const live = useHubStore.getState();
    const activeToken = live.token || token;
    if (!activeToken || verifyingReleaseId) return;
    setVerifyingReleaseId(release.id);
    setErrorMsg(null);
    try {
      const updated = await apiVerifyRelease(apiUrl, activeToken, release.id, live.refreshToken || refreshToken || undefined);
      setReleases((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setExpandedId(updated.id);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : `Failed to verify v${release.version}`);
    } finally {
      setVerifyingReleaseId(null);
    }
  };

  const handleConfirmToggleAssetVisibility = async () => {
    if (!visibilityTarget) return;
    const { release, asset, nextVisible } = visibilityTarget;
    const live = useHubStore.getState();
    const activeToken = live.token || token;
    if (!activeToken || togglingAssetId) return;
    setTogglingAssetId(asset.id);
    setVisibilityError(null);
    try {
      const updated = await apiUpdateReleaseAssetVisibility(
        apiUrl,
        activeToken,
        release.id,
        asset.id,
        nextVisible,
        live.refreshToken || refreshToken || undefined,
      );
      setReleases((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setVisibilityTarget(null);
    } catch (err: unknown) {
      setVisibilityError(err instanceof Error ? err.message : `Failed to update visibility for ${asset.file_name}`);
    } finally {
      setTogglingAssetId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingRelease || !token) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await apiDeleteRelease(apiUrl, token, deletingRelease.id, refreshToken || undefined);
      setReleases((prev) => prev.filter((r) => r.id !== deletingRelease.id));
      setDeletingRelease(null);
    } catch (err: unknown) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete release');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-500/20 bg-sky-500/10 text-sky-400">
            <Package className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-zinc-100">{t('hub.releases.title')}</h1>
            <p className="text-xs text-zinc-400 mt-0.5">{t('hub.releases.subtitle')}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadReleases()}
          disabled={isLoading}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-zinc-700 hover:text-white transition disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>{t('hub.common.refresh')}</span>
        </button>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 overflow-hidden">
        {isLoading && releases.length === 0 ? (
          <div className="flex items-center justify-center gap-2 p-12 text-xs text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
            <span>{t('hub.releases.loading')}</span>
          </div>
        ) : releases.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Package className="mx-auto h-8 w-8 text-zinc-500" />
            <p className="text-sm font-semibold text-zinc-200">{t('hub.releases.emptyTitle')}</p>
            <p className="text-xs text-zinc-400">{t('hub.releases.emptyDesc')}</p>
          </div>
        ) : (
          <div className="divide-y divide-zinc-800">
            {releases.map((rel) => {
              const isExpanded = expandedId === rel.id;
              const osFamilies = Array.from(new Set((rel.assets ?? []).map((a) => a.os_family)));
              const totalDownloads = rel.total_download_count
                ?? (rel.assets ?? []).reduce((sum, asset) => sum + (asset.download_count ?? 0), 0);
              const hasMismatch = (rel.assets ?? []).some((a) => a.verification_status === 'mismatch');
              const hasVerifyError = !hasMismatch && (rel.assets ?? []).some((a) => a.verification_status === 'error');
              const isVerifying = verifyingReleaseId === rel.id;

              return (
                <div key={rel.id} className="p-4 sm:p-5 space-y-3">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setExpandedId(isExpanded ? null : rel.id)}
                          className="inline-flex items-center gap-1.5 text-sm font-bold text-zinc-100 hover:text-sky-400 transition"
                        >
                          {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          <span>v{rel.version}</span>
                        </button>

                        {rel.is_active ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>{t('hub.releases.activeBadge')}</span>
                          </span>
                        ) : (
                          <span className="rounded-full border border-zinc-700 bg-zinc-800 px-2.5 py-0.5 text-[10px] font-semibold text-zinc-400">
                            {t('hub.releases.inactiveBadge')}
                          </span>
                        )}

                        {osFamilies.map((os) => (
                          <span
                            key={os}
                            className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[10px] font-medium uppercase text-zinc-400"
                          >
                            {os}
                          </span>
                        ))}

                        {hasMismatch && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-rose-300">
                            <ShieldAlert className="h-3 w-3" />
                            <span>{t('hub.releases.mismatchBadge')}</span>
                          </span>
                        )}

                        {hasVerifyError && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-amber-300">
                            <AlertTriangle className="h-3 w-3" />
                            <span>{t('hub.releases.verifyErrorBadge')}</span>
                          </span>
                        )}
                      </div>

                      <p className="text-[11px] text-zinc-400">
                        {tRich(
                          'hub.releases.publishedMeta',
                          {
                            date: formatDateTimeOrFallback(rel.pub_date),
                            author: rel.published_by,
                            count: rel.assets?.length ?? 0,
                            downloads: totalDownloads.toLocaleString(),
                          },
                          {
                            author: (children) => <span className="text-zinc-300">{children}</span>,
                          },
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!rel.is_active && (
                        <button
                          type="button"
                          onClick={() => {
                            setActivateError(null);
                            setActivatingRelease(rel);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 transition"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>{t('hub.releases.activateRollback')}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={Boolean(verifyingReleaseId)}
                        onClick={() => void handleVerifyRelease(rel)}
                        title={t('hub.releases.verifyTitle')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {isVerifying ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ShieldCheck className="h-3.5 w-3.5" />
                        )}
                        <span>{isVerifying ? t('hub.releases.verifying') : t('hub.releases.verify')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setEditNotes(rel.notes);
                          setEditNotesError(null);
                          setEditingRelease(rel);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>{t('hub.releases.editNotes')}</span>
                      </button>

                      {!rel.is_active && (
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteError(null);
                            setDeletingRelease(rel);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 transition"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>{t('hub.releases.delete')}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="pt-2 overflow-x-auto">
                      <table className="w-full text-left text-[11px] border-collapse">
                        <thead>
                          <tr className="border-b border-zinc-800 text-zinc-500 uppercase tracking-wider text-[10px]">
                            <th className="py-2 pr-3">{t('hub.releases.colAsset')}</th>
                            <th className="py-2 pr-3">{t('hub.releases.colPlatform')}</th>
                            <th className="py-2 pr-3">{t('hub.releases.colSize')}</th>
                            <th className="py-2 pr-3">{t('hub.releases.colDownloads')}</th>
                            <th className="py-2 pr-3">{t('hub.releases.colIntegrity')}</th>
                            <th className="py-2 pr-3">{t('hub.releases.colVisibility')}</th>
                            <th className="py-2 pr-3">{t('hub.releases.colUpdater')}</th>
                            <th className="py-2 pr-3">{t('hub.releases.colChecksum')}</th>
                            <th className="py-2 text-right">{t('hub.releases.colAction')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-800/70">
                          {(rel.assets ?? []).map((asset) => {
                            const hasSafeURL = isSafeDownloadURL(asset.download_url);
                            const canDownload = rel.is_active && hasSafeURL;
                            const isTogglingVisibility = togglingAssetId === asset.id;
                            const visibilityTitle = asset.is_download_visible
                              ? asset.is_updater_artifact
                                ? t('hub.releases.hideUpdaterAssetTitle')
                                : t('hub.releases.hideAssetTitle')
                              : t('hub.releases.showAssetTitle');
                            return (
                              <tr key={asset.id} className="text-zinc-300">
                                <td className="py-2 pr-3 font-mono">{asset.file_name}</td>
                                <td className="py-2 pr-3">{asset.platform} ({asset.installer_type})</td>
                                <td className="py-2 pr-3">{formatBytes(asset.size_bytes)}</td>
                                <td className="py-2 pr-3 font-mono text-zinc-200">{(asset.download_count ?? 0).toLocaleString()}</td>
                                <td className="py-2 pr-3">{renderVerificationBadge(asset)}</td>
                                <td className="py-2 pr-3">
                                  <button
                                    type="button"
                                    disabled={Boolean(togglingAssetId)}
                                    aria-pressed={asset.is_download_visible}
                                    title={visibilityTitle}
                                    onClick={() => {
                                      setVisibilityError(null);
                                      setVisibilityTarget({
                                        release: rel,
                                        asset,
                                        nextVisible: !asset.is_download_visible,
                                      });
                                    }}
                                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium transition disabled:opacity-50 disabled:cursor-not-allowed ${
                                      asset.is_download_visible
                                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                                        : 'border-zinc-700 bg-zinc-800/80 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                                    }`}
                                  >
                                    {isTogglingVisibility ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : asset.is_download_visible ? (
                                      <Eye className="h-3 w-3" />
                                    ) : (
                                      <EyeOff className="h-3 w-3" />
                                    )}
                                    <span>
                                      {asset.is_download_visible
                                        ? t('hub.releases.visibilityShown')
                                        : t('hub.releases.visibilityHidden')}
                                    </span>
                                  </button>
                                </td>
                                <td className="py-2 pr-3">{asset.is_updater_artifact ? 'Yes' : 'No'}</td>
                                <td className="py-2 pr-3 font-mono text-zinc-500">{asset.sha256.slice(0, 16)}…</td>
                                <td className="py-2 text-right">
                                  {canDownload ? (
                                    <a
                                      href={asset.download_url}
                                      download={asset.file_name}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[10px] font-semibold text-sky-300 hover:bg-sky-500/20 transition"
                                    >
                                      <Download className="h-3 w-3" />
                                      <span>{t('hub.releases.download')}</span>
                                    </a>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled
                                      title={rel.is_active ? t('hub.releases.downloadUnavailable') : t('hub.releases.downloadActiveOnly')}
                                      className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900/70 px-2.5 py-1 text-[10px] font-medium text-zinc-500 cursor-not-allowed"
                                    >
                                      <Download className="h-3 w-3" />
                                      <span>{t('hub.releases.download')}</span>
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmModal
        isOpen={Boolean(activatingRelease)}
        onClose={() => setActivatingRelease(null)}
        onConfirm={() => void handleConfirmActivate()}
        title={activatingRelease ? t('hub.releases.confirmActivateTitle', { version: activatingRelease.version }) : ''}
        variant="warning"
        confirmText={t('hub.releases.activateRollback')}
        isLoading={isActivating}
        error={activateError}
        message={
          activatingRelease && (
            <div className="space-y-2">
              <p>
                {tRich(
                  'hub.releases.confirmActivateBody',
                  { version: activatingRelease.version },
                  {
                    code: (children) => <code>{children}</code>,
                    strong: (children) => <strong>{children}</strong>,
                  },
                )}
              </p>
              <p className="text-amber-300/90">{t('hub.releases.confirmActivateNote')}</p>
            </div>
          )
        }
      />

      <ConfirmModal
        isOpen={Boolean(visibilityTarget)}
        onClose={() => {
          if (!togglingAssetId) {
            setVisibilityError(null);
            setVisibilityTarget(null);
          }
        }}
        onConfirm={() => void handleConfirmToggleAssetVisibility()}
        title={
          visibilityTarget
            ? t(
                visibilityTarget.nextVisible
                  ? 'hub.releases.confirmShowAssetTitle'
                  : 'hub.releases.confirmHideAssetTitle',
                { fileName: visibilityTarget.asset.file_name },
              )
            : ''
        }
        variant={visibilityTarget?.nextVisible ? 'info' : 'warning'}
        confirmText={
          visibilityTarget?.nextVisible
            ? t('hub.releases.confirmShowAssetButton')
            : t('hub.releases.confirmHideAssetButton')
        }
        isLoading={Boolean(togglingAssetId)}
        error={visibilityError}
        message={
          visibilityTarget && (
            <div className="space-y-2">
              <p>
                {tRich(
                  visibilityTarget.nextVisible
                    ? visibilityTarget.release.is_active
                      ? 'hub.releases.confirmShowAssetActiveBody'
                      : 'hub.releases.confirmShowAssetInactiveBody'
                    : visibilityTarget.release.is_active
                      ? 'hub.releases.confirmHideAssetActiveBody'
                      : 'hub.releases.confirmHideAssetInactiveBody',
                  {
                    fileName: visibilityTarget.asset.file_name,
                    version: visibilityTarget.release.version,
                  },
                  {
                    code: (children) => <code className="break-all">{children}</code>,
                    strong: (children) => <strong>{children}</strong>,
                  },
                )}
              </p>
              {!visibilityTarget.nextVisible && visibilityTarget.asset.is_updater_artifact && (
                <p className="text-amber-300/90">
                  {tRich(
                    'hub.releases.confirmHideUpdaterNote',
                    undefined,
                    {
                      code: (children) => <code>{children}</code>,
                    },
                  )}
                </p>
              )}
            </div>
          )
        }
      />

      <ConfirmModal
        isOpen={Boolean(deletingRelease)}
        onClose={() => setDeletingRelease(null)}
        onConfirm={() => void handleConfirmDelete()}
        title={deletingRelease ? t('hub.releases.confirmDeleteTitle', { version: deletingRelease.version }) : ''}
        variant="danger"
        confirmText={t('hub.releases.confirmDeleteButton')}
        isLoading={isDeleting}
        error={deleteError}
        message={
          deletingRelease && (
            <p>
              {tRich(
                'hub.releases.confirmDeleteBody',
                { version: deletingRelease.version },
                { strong: (children) => <strong>{children}</strong> },
              )}
            </p>
          )
        }
      />

      {editingRelease && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSavingNotes) setEditingRelease(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-950 p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-zinc-100">
                {t('hub.releases.editNotesModalTitle', { version: editingRelease.version })}
              </h3>
              <button
                type="button"
                disabled={isSavingNotes}
                onClick={() => setEditingRelease(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white transition"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {editNotesError && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
                <span>{editNotesError}</span>
              </div>
            )}

            <form onSubmit={handleSaveNotes} className="space-y-4">
              <textarea
                rows={8}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder={t('hub.releases.editNotesPlaceholder')}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900 p-3 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
              />

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isSavingNotes}
                  onClick={() => setEditingRelease(null)}
                  className="rounded-lg border border-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-400 hover:bg-zinc-900 hover:text-white transition"
                >
                  {t('hub.releases.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isSavingNotes}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 transition disabled:opacity-50"
                >
                  {isSavingNotes && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{t('hub.releases.saveNotes')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
