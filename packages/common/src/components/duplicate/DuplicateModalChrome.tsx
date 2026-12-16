import React, { RefObject } from 'react';
import {
  Copy,
  X,
  Loader2,
  AlertCircle,
  AlertTriangle,
  Building2,
  User,
  Laptop,
  RefreshCw,
} from 'lucide-react';
import { ActiveScope, PendingDuplicateIntent } from '../../types/api';
import { DuplicateRecoveryNotice } from './useDuplicateModalLifecycle';
import { TargetOption } from './useDuplicateTargetScopes';
import { t } from '../../i18n';

interface RenderDuplicateAlertOptions {
  tone: 'amber' | 'rose';
  message: string;
  role?: 'status';
  alignStart?: boolean;
  spacingClass?: string;
}

/** Renders a status or validation alert banner inside duplicate modals. */
export function renderDuplicateAlert({
  tone,
  message,
  role,
  alignStart = false,
  spacingClass = 'mt-3',
}: RenderDuplicateAlertOptions) {
  const toneClass =
    tone === 'rose'
      ? 'border-rose-500/20 bg-rose-500/10 text-rose-500 dark:text-rose-400'
      : 'border-amber-500/20 bg-amber-500/10 text-amber-600 dark:text-amber-300';
  return (
    <div
      role={role}
      className={`${spacingClass} flex ${alignStart ? 'items-start' : 'items-center'} gap-2 rounded-xl border p-3 text-xs ${toneClass}`}
    >
      {tone === 'rose' ? (
        <AlertCircle className={`h-4 w-4 shrink-0 ${alignStart ? 'mt-0.5' : ''}`} />
      ) : (
        <AlertTriangle className={`h-4 w-4 shrink-0 ${alignStart ? 'mt-0.5' : ''}`} />
      )}
      <span>{message}</span>
    </div>
  );
}

/** Renders the shared `recoveryNotice` banner if present. */
export function renderRecoveryNoticeAlert(
  recoveryNotice: DuplicateRecoveryNotice | null,
  spacingClass = 'mt-3',
) {
  if (!recoveryNotice) return null;
  return renderDuplicateAlert({
    tone: recoveryNotice.kind === 'rejected' ? 'rose' : 'amber',
    role: 'status',
    alignStart: true,
    spacingClass,
    message: recoveryNotice.message,
  });
}

interface RenderPendingRecoverySectionOptions {
  ownedRecoveryIntents: PendingDuplicateIntent[];
  isBusy: boolean;
  resumingOpId: string | null;
  activeDuplicateOperationIds: Record<string, boolean>;
  clearPendingDuplicateIntent?: (operationId: string) => void;
  onResumeIntent: (intent: PendingDuplicateIntent) => void;
  getTargetLabel: (intent: PendingDuplicateIntent) => string;
}

/** Renders pending duplicate recovery controls isolated from target selection. */
export function renderPendingRecoverySection({
  ownedRecoveryIntents,
  isBusy,
  resumingOpId,
  activeDuplicateOperationIds,
  clearPendingDuplicateIntent,
  onResumeIntent,
  getTargetLabel,
}: RenderPendingRecoverySectionOptions) {
  if (ownedRecoveryIntents.length === 0) return null;
  return (
    <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{t('collections.duplicate.pendingSectionTitle')}</span>
        </div>
        <span className="text-[10px] font-medium text-amber-700/80 dark:text-amber-300/80">
          {t('collections.duplicate.uncertainBadge')}
        </span>
      </div>
      <div className="space-y-2">
        {ownedRecoveryIntents.map((intent) => {
          const opActive = isBusy || Boolean(activeDuplicateOperationIds[intent.operationId]);
          const isResuming =
            resumingOpId === intent.operationId || Boolean(activeDuplicateOperationIds[intent.operationId]);
          return (
            <div
              key={intent.operationId}
              className="rounded-lg border border-line bg-surface/90 p-2.5 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-tx-primary truncate">
                  {t('collections.duplicate.targetPrefix', { target: getTargetLabel(intent) })}
                </div>
                <div className="text-[10px] text-tx-muted truncate">
                  {intent.lastError || t('collections.duplicate.lostResponseHint')}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={opActive}
                  onClick={() => {
                    if (activeDuplicateOperationIds[intent.operationId]) return;
                    clearPendingDuplicateIntent?.(intent.operationId);
                  }}
                  className="rounded-lg px-2 py-1 text-[11px] font-medium text-tx-muted hover:bg-hover hover:text-tx-primary disabled:opacity-50 transition"
                >
                  {t('common.actions.dismiss')}
                </button>
                <button
                  type="button"
                  disabled={opActive}
                  onClick={() => void onResumeIntent(intent)}
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-400 disabled:opacity-50 transition"
                >
                  {isResuming ? (
                    <>
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>{t('collections.duplicate.resuming')}</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-3 w-3" />
                      <span>{t('collections.duplicate.resumePendingButton')}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-[10px] text-amber-700/90 dark:text-amber-300/90">
        {t('collections.duplicate.resumeHint')}
      </p>
    </div>
  );
}

interface RenderTargetScopePickerOptions {
  isLoadingTargets: boolean;
  discoveryError: string | null;
  targetOptions: TargetOption[];
  selectedTargetScope: ActiveScope | null;
  isBusy: boolean;
  emptyDescription: string;
  onRetry: () => void;
  onSelectTarget: (scope: ActiveScope) => void;
}

/** Renders eligible destination workspace/project choices for collection or environment duplication. */
export function renderTargetScopePicker({
  isLoadingTargets,
  discoveryError,
  targetOptions,
  selectedTargetScope,
  isBusy,
  emptyDescription,
  onRetry,
  onSelectTarget,
}: RenderTargetScopePickerOptions) {
  return (
    <div className="mt-4">
      <div className="flex items-center justify-between mb-2">
        <label className="block text-xs font-semibold text-tx-secondary">
          {t('collections.duplicate.selectDestination')}
        </label>
        {discoveryError && (
          <button
            type="button"
            onClick={onRetry}
            disabled={isLoadingTargets || isBusy}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-500 hover:text-sky-400"
          >
            <RefreshCw className="h-3 w-3" />
            <span>{t('collections.duplicate.retryButton')}</span>
          </button>
        )}
      </div>

      {isLoadingTargets ? (
        <div className="flex items-center justify-center py-8 text-tx-muted gap-2">
          <Loader2 className="h-4 w-4 animate-spin text-sky-500 dark:text-sky-400" />
          <span className="text-xs">{t('collections.duplicate.loadingDestinations')}</span>
        </div>
      ) : targetOptions.length === 0 ? (
        <div className="rounded-xl border border-line bg-card/30 p-4 text-center">
          <AlertCircle className="h-6 w-6 text-tx-muted mx-auto" />
          <div className="text-xs font-bold text-tx-secondary mt-2">
            {discoveryError
              ? t('collections.duplicate.loadDestinationsFailedTitle')
              : t('collections.duplicate.noEligibleDestinationsTitle')}
          </div>
          <p className="text-[11px] text-tx-muted mt-1 leading-relaxed">
            {discoveryError || emptyDescription}
          </p>
        </div>
      ) : (
        <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
          {targetOptions.map((opt) => {
            const isSelected =
              selectedTargetScope?.id === opt.scope.id &&
              selectedTargetScope?.type === opt.scope.type;
            const isOfflineTarget = opt.scope.type === 'offline_workspace';

            return (
              <button
                key={`${opt.scope.type}:${opt.scope.id}`}
                type="button"
                disabled={isBusy}
                onClick={() => {
                  if (isBusy) return;
                  onSelectTarget(opt.scope);
                }}
                className={`w-full text-left flex items-center justify-between p-2.5 rounded-xl border transition ${
                  isSelected
                    ? isOfflineTarget
                      ? 'border-amber-500/50 bg-amber-500/10 text-tx-primary'
                      : 'border-sky-500/50 bg-sky-500/10 text-tx-primary'
                    : 'border-line bg-card hover:bg-hover text-tx-secondary'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {isOfflineTarget ? (
                    <Laptop
                      className={`h-4 w-4 shrink-0 ${isSelected ? 'text-amber-500 dark:text-amber-400' : 'text-tx-muted'}`}
                    />
                  ) : opt.scope.type === 'workspace' ? (
                    <User
                      className={`h-4 w-4 shrink-0 ${isSelected ? 'text-sky-500 dark:text-sky-400' : 'text-tx-muted'}`}
                    />
                  ) : (
                    <Building2
                      className={`h-4 w-4 shrink-0 ${isSelected ? 'text-indigo-500 dark:text-indigo-400' : 'text-tx-muted'}`}
                    />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate text-tx-primary">{opt.label}</div>
                    {opt.subLabel && (
                      <div className="text-[10px] text-tx-muted truncate">{opt.subLabel}</div>
                    )}
                  </div>
                </div>
                {opt.role && (
                  <span className="text-[9px] font-bold px-2 py-0.5 rounded uppercase tracking-wider shrink-0 bg-element text-tx-muted">
                    {opt.role}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface RenderDuplicateModalShellOptions {
  overlayClassName?: string;
  cardClassName?: string;
  dialogRef: RefObject<HTMLDivElement | null>;
  titleId: string;
  title: React.ReactNode;
  subtitle: React.ReactNode;
  isBusy: boolean;
  onClose: () => void;
  submitDisabled: boolean;
  isSubmitting: boolean;
  reconcilePending: boolean;
  submitLabel: string;
  onSubmit: () => void;
  cancelButtonClassName?: string;
  children: React.ReactNode;
}

/** Renders the shared dialog overlay, header, body slot, and action footer for duplicate modals. */
export function renderDuplicateModalShell({
  overlayClassName = 'fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150 select-none',
  cardClassName = 'w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-line bg-surface p-6 shadow-2xl focus:outline-none',
  dialogRef,
  titleId,
  title,
  subtitle,
  isBusy,
  onClose,
  submitDisabled,
  isSubmitting,
  reconcilePending,
  submitLabel,
  onSubmit,
  cancelButtonClassName = 'rounded-xl px-4 py-2 text-xs font-medium text-tx-muted hover:bg-hover hover:text-tx-primary transition',
  children,
}: RenderDuplicateModalShellOptions) {
  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) onClose();
      }}
      data-modal="true"
      className={overlayClassName}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cardClassName}
      >
        <div className="flex items-start justify-between pb-4 border-b border-line">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-500/20 bg-sky-500/10 text-sky-500 dark:text-sky-400">
              <Copy className="h-5 w-5" />
            </div>
            <div>
              <h3 id={titleId} className="text-sm font-bold text-tx-primary">
                {title}
              </h3>
              <p className="text-xs text-tx-muted mt-0.5">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label={t('collections.duplicate.closeAriaLabel')}
            className="rounded-lg p-1 text-tx-muted hover:text-tx-primary hover:bg-hover disabled:opacity-40 transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {children}

        <div className="mt-6 flex items-center justify-end gap-2.5 pt-4 border-t border-line">
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            className={cancelButtonClassName}
          >
            {t('common.actions.cancel')}
          </button>
          <button
            type="button"
            onClick={onSubmit}
            disabled={submitDisabled}
            className="flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-sky-500/20 hover:bg-sky-400 disabled:opacity-40 disabled:pointer-events-none transition"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>{t('collections.duplicate.duplicating')}</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>{reconcilePending ? t('collections.duplicate.retryDuplicate') : submitLabel}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
