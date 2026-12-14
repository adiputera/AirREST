import React, { useState, useMemo } from 'react';
import { Layers } from 'lucide-react';
import { useApiStore } from '../store/useApiStore';
import { Environment, PendingDuplicateIntent, DuplicateActionResult } from '../types/api';
import { canModifyEnvironment } from '../lib/jwt';
import {
  resolveDuplicateEnvironmentName,
  getOwnedPendingDuplicateIntents,
  getPendingDuplicateOwnerKey,
} from '../lib/duplicate';
import { useCloudClient, useProductPolicy } from '../context';
import { useDuplicateModalLifecycle } from './duplicate/useDuplicateModalLifecycle';
import {
  useDuplicateTargetScopes,
  computeMinRoleClampNotice,
} from './duplicate/useDuplicateTargetScopes';
import {
  renderDuplicateModalShell,
  renderPendingRecoverySection,
  renderTargetScopePicker,
  renderDuplicateAlert,
  renderRecoveryNoticeAlert,
} from './duplicate/DuplicateModalChrome';

interface DuplicateEnvironmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  environment: Environment | null;
  returnFocusTo?: HTMLElement | null;
  onDuplicated?: (result: DuplicateActionResult) => void;
}

export const DuplicateEnvironmentModal: React.FC<DuplicateEnvironmentModalProps> = ({
  isOpen,
  onClose,
  environment,
  returnFocusTo,
  onDuplicated,
}) => {
  const cloudClient = useCloudClient();
  const productPolicy = useProductPolicy();
  const isOfflineOnly = !productPolicy.workspace.cloud;
  const workspaceMode = useApiStore((state) => state.workspaceMode);
  const cloudConfig = useApiStore((state) => state.cloudConfig);
  const duplicateEnvironment = useApiStore((state) => state.duplicateEnvironment);
  const pendingDuplicateIntents = useApiStore((state) => state.pendingDuplicateIntents);
  const activeDuplicateOperationIds = useApiStore((state) => state.activeDuplicateOperationIds) || {};
  const retryPendingDuplicateIntent = useApiStore((state) => state.retryPendingDuplicateIntent);
  const clearPendingDuplicateIntent = useApiStore((state) => state.clearPendingDuplicateIntent);
  const offlineWorkspaces = useApiStore((state) => state.offlineWorkspaces) || [];
  const activeOfflineWorkspaceId = useApiStore((state) => state.activeOfflineWorkspaceId);

  const [reloadNonce, setReloadNonce] = useState(0);
  const currentOwnerKey = isOfflineOnly ? null : getPendingDuplicateOwnerKey(cloudConfig);
  const modalContextKey = `${Boolean(isOpen)}:${environment?.id || ''}:${currentOwnerKey || ''}`;

  const lifecycle = useDuplicateModalLifecycle({
    isOpen,
    hasEntity: Boolean(environment),
    modalContextKey,
    returnFocusTo,
    backPriority: 30,
    onClose,
  });

  const {
    isLoadingTargets,
    discoveryError,
    targetOptions,
    selectedTargetScope,
    setSelectedTargetScope,
    isSameContainer,
  } = useDuplicateTargetScopes({
    isOpen,
    entityId: environment?.id,
    permission: 'env:write',
    cloudClient,
    productPolicy,
    isOfflineOnly,
    cloudConfig,
    workspaceMode,
    offlineWorkspaces,
    activeOfflineWorkspaceId,
    reloadNonce,
    onResetState: lifecycle.resetAllOnScopeChange,
  });

  const activeScope = cloudConfig.activeScope;
  const canWriteSource = canModifyEnvironment(
    environment?.minRole,
    activeScope,
    workspaceMode,
    cloudConfig.user?.role,
  );

  const namePreview = useMemo(() => {
    if (!environment) return { name: '', error: null as string | null };
    try {
      return {
        name: resolveDuplicateEnvironmentName(environment.name, isSameContainer),
        error: null as string | null,
      };
    } catch (err: unknown) {
      return {
        name: '',
        error: (err instanceof Error ? err.message : undefined) || 'Invalid environment name.',
      };
    }
  }, [environment, isSameContainer]);

  const minRoleClampNotice = useMemo(
    () =>
      environment
        ? computeMinRoleClampNotice(
            environment.minRole,
            workspaceMode,
            selectedTargetScope,
            cloudConfig,
          )
        : null,
    [environment, workspaceMode, selectedTargetScope, cloudConfig],
  );

  const ownedRecoveryIntents = useMemo(() => {
    if (!environment) return [];
    return getOwnedPendingDuplicateIntents(pendingDuplicateIntents, cloudConfig, isOfflineOnly, {
      workspaceMode,
      activeScope: cloudConfig?.activeScope ?? null,
      activeOfflineWorkspaceId,
    }).filter(
      (intent) =>
        (intent.kind === 'environment' || intent.kind === 'import_duplicate_env') &&
        (intent.sourceEnvironmentId === environment.id ||
          intent.sourceCollectionId === environment.id) &&
        (!lifecycle.reconcilePending || intent.operationId !== lifecycle.pendingOpIdRef.current),
    );
  }, [
    environment,
    pendingDuplicateIntents,
    cloudConfig,
    isOfflineOnly,
    workspaceMode,
    activeOfflineWorkspaceId,
    lifecycle.reconcilePending,
    lifecycle.pendingOpIdRef,
  ]);

  if (!isOpen || !environment) return null;

  const variableCount = Array.isArray(environment.variables) ? environment.variables.length : 0;

  const handleResumeIntent = async (intent: PendingDuplicateIntent) => {
    if (lifecycle.isBusy || activeDuplicateOperationIds[intent.operationId]) return;
    const capturedContextGen = lifecycle.contextGenRef.current;
    lifecycle.setResumingOpId(intent.operationId);
    lifecycle.setErrorMsg(null);
    lifecycle.setRecoveryNotice(null);
    const result = retryPendingDuplicateIntent
      ? await retryPendingDuplicateIntent(intent.operationId)
      : intent.targetScope
        ? await duplicateEnvironment(
            intent.sourceEnvironmentId || intent.sourceCollectionId || environment.id,
            intent.targetScope,
            { operationId: intent.operationId },
          )
        : { success: false, error: 'Recovery action unavailable.' };
    if (lifecycle.contextGenRef.current !== capturedContextGen) return;
    lifecycle.setResumingOpId(null);
    lifecycle.reconcileDuplicateOutcome({
      result,
      entityName: environment.name,
      deletedEntityLabel: 'environment',
      fallbackError: 'Failed to duplicate environment',
      isResume: true,
      onCommitted: onDuplicated,
    });
  };

  const handleConfirmDuplicate = async () => {
    if (!canWriteSource) {
      lifecycle.setErrorMsg('You do not have write permission to duplicate this environment.');
      return;
    }
    if (!selectedTargetScope || namePreview.error || lifecycle.isBusy) return;

    const capturedContextGen = lifecycle.contextGenRef.current;
    const opId = lifecycle.pendingOpIdRef.current || crypto.randomUUID();
    lifecycle.pendingOpIdRef.current = opId;
    lifecycle.setIsSubmitting(true);
    lifecycle.setErrorMsg(null);
    lifecycle.setRecoveryNotice(null);

    const result = await duplicateEnvironment(environment.id, selectedTargetScope, {
      operationId: opId,
    });
    if (lifecycle.contextGenRef.current !== capturedContextGen) return;
    lifecycle.setIsSubmitting(false);
    lifecycle.reconcileDuplicateOutcome({
      result,
      entityName: environment.name,
      deletedEntityLabel: 'environment',
      fallbackError: 'Failed to duplicate environment',
      isResume: false,
      onCommitted: onDuplicated,
    });
  };

  return renderDuplicateModalShell({
    overlayClassName:
      'fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150 select-none',
    dialogRef: lifecycle.dialogRef,
    titleId: 'duplicate-environment-title',
    title: 'Duplicate Environment',
    subtitle: (
      <>
        Copy <span className="font-semibold text-tx-primary">&ldquo;{environment.name}&rdquo;</span>{' '}
        ({variableCount} {variableCount === 1 ? 'variable' : 'variables'}) to a workspace or
        project.
      </>
    ),
    isBusy: lifecycle.isBusy,
    onClose: lifecycle.handleClose,
    submitDisabled:
      lifecycle.isBusy ||
      isLoadingTargets ||
      !canWriteSource ||
      !selectedTargetScope ||
      Boolean(namePreview.error),
    isSubmitting: lifecycle.isSubmitting,
    reconcilePending: lifecycle.reconcilePending,
    submitLabel: 'Duplicate Environment',
    onSubmit: handleConfirmDuplicate,
    children: (
      <>
        {renderPendingRecoverySection({
          ownedRecoveryIntents,
          isBusy: lifecycle.isBusy,
          resumingOpId: lifecycle.resumingOpId,
          activeDuplicateOperationIds,
          clearPendingDuplicateIntent,
          onResumeIntent: handleResumeIntent,
          getTargetLabel: (intent) => intent.targetScope?.name || 'Cloud workspace',
        })}

        <div className="mt-4 rounded-xl border border-line bg-card p-3">
          <div className="text-[11px] uppercase tracking-wider text-tx-muted font-semibold">
            Result Name Preview
          </div>
          <div className="mt-1 flex items-center gap-2">
            <Layers className="h-4 w-4 text-sky-500 dark:text-sky-400 shrink-0" />
            <span className="text-xs font-bold text-tx-primary truncate">
              {namePreview.name || environment.name}
            </span>
          </div>
          {selectedTargetScope && (
            <div className="text-[11px] text-tx-muted mt-1 truncate">
              Destination:{' '}
              <span className="text-tx-secondary font-medium">{selectedTargetScope.name}</span>
            </div>
          )}
          <div className="text-[11px] text-tx-muted mt-1">
            Current values will be reset to Initial values on the duplicated copy.
          </div>
        </div>

        {renderTargetScopePicker({
          isLoadingTargets,
          discoveryError,
          targetOptions,
          selectedTargetScope,
          isBusy: lifecycle.isBusy,
          emptyDescription:
            'You need write access on a destination workspace or project to duplicate this environment.',
          onRetry: () => setReloadNonce((n) => n + 1),
          onSelectTarget: (scope) => {
            lifecycle.resetFeedbackState(true);
            setSelectedTargetScope(scope);
          },
        })}

        {discoveryError &&
          targetOptions.length > 0 &&
          renderDuplicateAlert({ tone: 'amber', message: discoveryError })}

        {minRoleClampNotice &&
          renderDuplicateAlert({ tone: 'amber', message: minRoleClampNotice, alignStart: true })}

        {!canWriteSource &&
          renderDuplicateAlert({
            tone: 'rose',
            message: 'Write access to this environment is required to duplicate it.',
          })}

        {namePreview.error &&
          renderDuplicateAlert({ tone: 'rose', message: namePreview.error })}

        {renderRecoveryNoticeAlert(lifecycle.recoveryNotice)}

        {lifecycle.errorMsg && renderDuplicateAlert({ tone: 'rose', message: lifecycle.errorMsg })}
      </>
    ),
  });
};
