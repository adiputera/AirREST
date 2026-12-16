import React, { useState, useMemo } from 'react';
import { Folder } from 'lucide-react';
import { useApiStore } from '../store/useApiStore';
import { Collection, PendingDuplicateIntent } from '../types/api';
import { canModifyCollection } from '../lib/jwt';
import {
  resolveDuplicateName,
  inspectDuplicateAttachments,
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
import { t } from '../i18n';
import { tRich } from '../i18n/rich';

interface DuplicateCollectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  collection: Collection | null;
  returnFocusTo?: HTMLElement | null;
}

export const DuplicateCollectionModal: React.FC<DuplicateCollectionModalProps> = ({
  isOpen,
  onClose,
  collection,
  returnFocusTo,
}) => {
  const cloudClient = useCloudClient();
  const productPolicy = useProductPolicy();
  const isOfflineOnly = !productPolicy.workspace.cloud;
  const workspaceMode = useApiStore((state) => state.workspaceMode);
  const cloudConfig = useApiStore((state) => state.cloudConfig);
  const duplicateCollection = useApiStore((state) => state.duplicateCollection);
  const pendingDuplicateIntents = useApiStore((state) => state.pendingDuplicateIntents);
  const activeDuplicateOperationIds = useApiStore((state) => state.activeDuplicateOperationIds) || {};
  const retryPendingDuplicateIntent = useApiStore((state) => state.retryPendingDuplicateIntent);
  const clearPendingDuplicateIntent = useApiStore((state) => state.clearPendingDuplicateIntent);
  const offlineWorkspaces = useApiStore((state) => state.offlineWorkspaces) || [];
  const activeOfflineWorkspaceId = useApiStore((state) => state.activeOfflineWorkspaceId);

  const [reloadNonce, setReloadNonce] = useState(0);
  const currentOwnerKey = isOfflineOnly ? null : getPendingDuplicateOwnerKey(cloudConfig);
  const modalContextKey = `${Boolean(isOpen)}:${collection?.id || ''}:${currentOwnerKey || ''}`;

  const lifecycle = useDuplicateModalLifecycle({
    isOpen,
    hasEntity: Boolean(collection),
    modalContextKey,
    returnFocusTo,
    backPriority: 20,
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
    entityId: collection?.id,
    permission: 'collection:write',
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
  const canWriteSource = canModifyCollection(
    collection?.minRole,
    activeScope,
    workspaceMode,
    cloudConfig.user?.role,
  );

  const namePreview = useMemo(() => {
    if (!collection) return { name: '', error: null as string | null };
    try {
      return {
        name: resolveDuplicateName(collection.name, isSameContainer, t('collections.duplicateCol.nameSubject')),
        error: null as string | null,
      };
    } catch (err: unknown) {
      return {
        name: '',
        error: (err instanceof Error ? err.message : undefined) || t('collections.duplicateCol.invalidName'),
      };
    }
  }, [collection, isSameContainer]);

  const minRoleClampNotice = useMemo(
    () =>
      collection
        ? computeMinRoleClampNotice(
            collection.minRole,
            workspaceMode,
            selectedTargetScope,
            cloudConfig,
          )
        : null,
    [collection, workspaceMode, selectedTargetScope, cloudConfig],
  );

  const offlineToCloudAttachmentWarning = useMemo(() => {
    if (
      !collection ||
      workspaceMode !== 'offline' ||
      !selectedTargetScope ||
      selectedTargetScope.type === 'offline_workspace'
    ) {
      return null;
    }
    const summary = inspectDuplicateAttachments(collection.items);
    if (!summary.hasBinaryFile && !summary.hasFormDataFiles) return null;
    const parts: string[] = [];
    if (summary.hasFormDataFiles) {
      parts.push(
        t('collections.duplicateCol.formDataAttachmentWarning', { count: summary.formDataFileCount }),
      );
    }
    if (summary.hasBinaryFile) {
      parts.push(
        t('collections.duplicateCol.binaryAttachmentWarning', { count: summary.binaryFileCount }),
      );
    }
    return parts.join(' ');
  }, [collection, workspaceMode, selectedTargetScope]);

  const ownedRecoveryIntents = useMemo(() => {
    if (!collection) return [];
    return getOwnedPendingDuplicateIntents(pendingDuplicateIntents, cloudConfig, isOfflineOnly, {
      workspaceMode,
      activeScope: cloudConfig?.activeScope ?? null,
      activeOfflineWorkspaceId,
    }).filter(
      (intent) =>
        (intent.kind === 'collection' || intent.kind === 'import_duplicate') &&
        intent.sourceCollectionId === collection.id &&
        (!lifecycle.reconcilePending || intent.operationId !== lifecycle.pendingOpIdRef.current),
    );
  }, [
    collection,
    pendingDuplicateIntents,
    cloudConfig,
    isOfflineOnly,
    workspaceMode,
    activeOfflineWorkspaceId,
    lifecycle.reconcilePending,
    lifecycle.pendingOpIdRef,
  ]);

  if (!isOpen || !collection) return null;

  const handleResumeIntent = async (intent: PendingDuplicateIntent) => {
    if (lifecycle.isBusy || activeDuplicateOperationIds[intent.operationId]) return;
    const capturedContextGen = lifecycle.contextGenRef.current;
    lifecycle.setResumingOpId(intent.operationId);
    lifecycle.setErrorMsg(null);
    lifecycle.setRecoveryNotice(null);
    const result = retryPendingDuplicateIntent
      ? await retryPendingDuplicateIntent(intent.operationId)
      : intent.targetScope
        ? await duplicateCollection(intent.sourceCollectionId, intent.targetScope, {
            operationId: intent.operationId,
          })
        : { success: false, error: t('collections.duplicate.recoveryUnavailable') };
    if (lifecycle.contextGenRef.current !== capturedContextGen) return;
    lifecycle.setResumingOpId(null);
    lifecycle.reconcileDuplicateOutcome({
      result,
      entityName: collection.name,
      deletedEntityLabel: t('collections.duplicateCol.deletedLabel'),
      fallbackError: t('collections.duplicateCol.failed'),
      isResume: true,
    });
  };

  const handleConfirmDuplicate = async () => {
    if (!canWriteSource) {
      lifecycle.setErrorMsg(t('collections.duplicateCol.noWritePermSubmit'));
      return;
    }
    if (!selectedTargetScope || namePreview.error || lifecycle.isBusy) return;

    const capturedContextGen = lifecycle.contextGenRef.current;
    const opId = lifecycle.pendingOpIdRef.current || crypto.randomUUID();
    lifecycle.pendingOpIdRef.current = opId;
    lifecycle.setIsSubmitting(true);
    lifecycle.setErrorMsg(null);
    lifecycle.setRecoveryNotice(null);

    const result = await duplicateCollection(collection.id, selectedTargetScope, {
      operationId: opId,
    });
    if (lifecycle.contextGenRef.current !== capturedContextGen) return;
    lifecycle.setIsSubmitting(false);
    lifecycle.reconcileDuplicateOutcome({
      result,
      entityName: collection.name,
      deletedEntityLabel: t('collections.duplicateCol.deletedLabel'),
      fallbackError: t('collections.duplicateCol.failed'),
      isResume: false,
    });
  };

  return renderDuplicateModalShell({
    dialogRef: lifecycle.dialogRef,
    titleId: 'duplicate-collection-title',
    title: t('collections.duplicateCol.title'),
    subtitle: tRich(
      'collections.duplicateCol.subtitle',
      { name: collection.name },
      {
        strong: (chunks) => <span className="font-semibold text-tx-primary">{chunks}</span>,
      },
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
    submitLabel: t('collections.duplicateCol.title'),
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
          getTargetLabel: (intent) =>
            intent.targetScope?.name || t('collections.duplicate.cloudWorkspaceFallback'),
        })}

        <div className="mt-4 rounded-xl border border-line bg-card p-3">
          <div className="text-[11px] uppercase tracking-wider text-tx-muted font-semibold">
            {t('collections.duplicate.resultNamePreview')}
          </div>
          <div className="mt-1 flex items-center gap-2">
            <Folder className="h-4 w-4 text-sky-500 dark:text-sky-400 shrink-0" />
            <span className="text-xs font-bold text-tx-primary truncate">
              {namePreview.name || collection.name}
            </span>
          </div>
          {selectedTargetScope && (
            <div className="text-[11px] text-tx-muted mt-1 truncate">
              {t('collections.duplicate.destinationLabel')}{' '}
              <span className="text-tx-secondary font-medium">{selectedTargetScope.name}</span>
            </div>
          )}
        </div>

        {renderTargetScopePicker({
          isLoadingTargets,
          discoveryError,
          targetOptions,
          selectedTargetScope,
          isBusy: lifecycle.isBusy,
          emptyDescription: t('collections.duplicateCol.emptyTargetsDesc'),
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

        {offlineToCloudAttachmentWarning &&
          renderDuplicateAlert({
            tone: 'amber',
            message: offlineToCloudAttachmentWarning,
            alignStart: true,
          })}

        {!canWriteSource &&
          renderDuplicateAlert({
            tone: 'rose',
            message: t('collections.duplicateCol.noWriteAccessBanner'),
          })}

        {namePreview.error &&
          renderDuplicateAlert({ tone: 'rose', message: namePreview.error })}

        {renderRecoveryNoticeAlert(lifecycle.recoveryNotice)}

        {lifecycle.errorMsg && renderDuplicateAlert({ tone: 'rose', message: lifecycle.errorMsg })}
      </>
    ),
  });
};
