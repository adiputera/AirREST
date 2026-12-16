import React, { useState, useEffect, useMemo } from 'react';
import { Folder, FolderPlus, Loader2, RefreshCw } from 'lucide-react';
import { useApiStore } from '../store/useApiStore';
import { CollectionItem, PendingDuplicateIntent } from '../types/api';
import { findSavedFolderInCollections, findSavedRequestInCollections } from '../lib/requestDiff';
import {
  duplicateItemSubtree,
  getOwnedPendingDuplicateIntents,
  getPendingDuplicateOwnerKey,
  getTargetFolderDepth,
  resolveDuplicateName,
  validateDuplicateName,
} from '../lib/duplicate';
import { MethodBadge } from './MethodBadge';
import { canModifyCollection, hasScopePermission } from '../lib/jwt';
import { useProductPolicy } from '../context';
import { useDuplicateModalLifecycle } from './duplicate/useDuplicateModalLifecycle';
import {
  renderDuplicateModalShell,
  renderPendingRecoverySection,
  renderDuplicateAlert,
  renderRecoveryNoticeAlert,
} from './duplicate/DuplicateModalChrome';
import { t } from '../i18n';

interface DuplicateItemModalProps {
  isOpen: boolean;
  onClose: () => void;
  item: CollectionItem | null;
  sourceCollectionId: string;
  returnFocusTo?: HTMLElement | null;
}

export const DuplicateItemModal: React.FC<DuplicateItemModalProps> = ({
  isOpen,
  onClose,
  item,
  sourceCollectionId,
  returnFocusTo,
}) => {
  const productPolicy = useProductPolicy();
  const isOfflineOnly = !productPolicy.workspace.cloud;
  const collections = useApiStore((state) => state.collections);
  const workspaceMode = useApiStore((state) => state.workspaceMode);
  const activeOfflineWorkspaceId = useApiStore((state) => state.activeOfflineWorkspaceId);
  const cloudConfig = useApiStore((state) => state.cloudConfig);
  const duplicateCollectionItem = useApiStore((state) => state.duplicateCollectionItem);
  const loadCollectionDetails = useApiStore((state) => state.loadCollectionDetails);
  const createCollectionAsync = useApiStore((state) => state.createCollectionAsync);
  const pendingDuplicateIntents = useApiStore((state) => state.pendingDuplicateIntents);
  const activeDuplicateOperationIds = useApiStore((state) => state.activeDuplicateOperationIds) || {};
  const retryPendingDuplicateIntent = useApiStore((state) => state.retryPendingDuplicateIntent);
  const clearPendingDuplicateIntent = useApiStore((state) => state.clearPendingDuplicateIntent);

  const [selectedCollectionId, setSelectedCollectionId] = useState<string>(sourceCollectionId);
  const [selectedFolderId, setSelectedFolderId] = useState<string>('');
  const [isCreatingCollection, setIsCreatingCollection] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [isLoadingFolders, setIsLoadingFolders] = useState(false);
  const [folderLoadError, setFolderLoadError] = useState<string | null>(null);
  const [folderReloadNonce, setFolderReloadNonce] = useState(0);

  const currentOwnerKey = getPendingDuplicateOwnerKey(cloudConfig);
  const modalContextKey = `${Boolean(isOpen)}:${sourceCollectionId}:${item?.id || ''}:${currentOwnerKey || ''}`;

  const lifecycle = useDuplicateModalLifecycle({
    isOpen,
    hasEntity: Boolean(item),
    modalContextKey,
    returnFocusTo,
    backPriority: 20,
    onClose,
  });
  const { resetAllOnScopeChange } = lifecycle;

  const sourceCollection = useMemo(
    () => collections.find((c) => c.id === sourceCollectionId),
    [collections, sourceCollectionId],
  );

  const currentParentFolderId = useMemo(() => {
    if (!item) return null;
    if (item.type === 'folder') {
      return findSavedFolderInCollections(collections, item.id)?.parentFolderId || null;
    }
    return findSavedRequestInCollections(collections, item.id || item.request?.id || '')?.folderId || null;
  }, [collections, item]);

  useEffect(() => {
    resetAllOnScopeChange();
    setFolderLoadError(null);
    if (!isOpen || !item) return;
    setSelectedCollectionId(sourceCollectionId);
    setSelectedFolderId(currentParentFolderId || '');
    setIsCreatingCollection(false);
    setNewCollectionName('');
  }, [
    isOpen,
    item?.id,
    sourceCollectionId,
    workspaceMode,
    cloudConfig.activeScope?.type,
    cloudConfig.activeScope?.id,
    currentOwnerKey,
    resetAllOnScopeChange,
  ]);

  const targetCollection = useMemo(
    () => collections.find((c) => c.id === selectedCollectionId),
    [collections, selectedCollectionId],
  );

  useEffect(() => {
    if (!isOpen || !item) {
      setIsLoadingFolders(false);
      return;
    }
    const idsToLoad: string[] = [];
    if (sourceCollection?.isPartial) {
      idsToLoad.push(sourceCollection.id);
    }
    if (!isCreatingCollection && targetCollection?.isPartial && !idsToLoad.includes(targetCollection.id)) {
      idsToLoad.push(targetCollection.id);
    }
    if (idsToLoad.length === 0) {
      setIsLoadingFolders(false);
      return;
    }
    let active = true;
    setIsLoadingFolders(true);
    setFolderLoadError(null);
    void Promise.all(idsToLoad.map((id) => loadCollectionDetails(id))).then((results) => {
      if (!active) return;
      setIsLoadingFolders(false);
      const failed = results.find((res) => !res.success);
      if (failed) {
        setFolderLoadError(failed.error || t('collections.duplicateItem.loadDetailsFailed'));
      }
    });
    return () => {
      active = false;
    };
  }, [
    isOpen,
    item?.id,
    isCreatingCollection,
    sourceCollection?.id,
    sourceCollection?.isPartial,
    targetCollection?.id,
    targetCollection?.isPartial,
    folderReloadNonce,
    loadCollectionDetails,
  ]);

  const canCreateInScope = hasScopePermission(
    cloudConfig.activeScope,
    'collection:write',
    workspaceMode,
    cloudConfig.user?.role,
  );
  const canEditSource = canModifyCollection(
    sourceCollection?.minRole,
    cloudConfig.activeScope,
    workspaceMode,
    cloudConfig.user?.role,
  );
  const canEditTarget = isCreatingCollection
    ? canCreateInScope
    : canModifyCollection(
        targetCollection?.minRole,
        cloudConfig.activeScope,
        workspaceMode,
        cloudConfig.user?.role,
      );

  const availableFolders = useMemo(() => {
    if (!targetCollection || targetCollection.isPartial) return [];
    const list: { id: string; name: string }[] = [];
    const extract = (items: CollectionItem[], prefix = '') => {
      for (const it of items) {
        if (it.type === 'folder') {
          const full = prefix ? `${prefix} / ${it.name}` : it.name;
          list.push({ id: it.id, name: full });
          if (it.items && it.items.length > 0) {
            extract(it.items, full);
          }
        }
      }
    };
    extract(targetCollection.items || []);
    return list;
  }, [targetCollection]);

  const validationPreview = useMemo(() => {
    if (!item) {
      return { name: '', error: null as string | null, requiresNewCollectionName: false };
    }

    const label =
      item.type === 'folder'
        ? t('collections.duplicateItem.folderNameSubject')
        : t('collections.duplicateItem.requestNameSubject');
    if (isCreatingCollection) {
      const trimmedColName = newCollectionName.trim();
      let previewName = item.name;
      try {
        previewName = resolveDuplicateName(item.name, false, label);
      } catch (err: unknown) {
        return {
          name: item.name,
          error: (err instanceof Error ? err.message : undefined) || t('collections.duplicateItem.invalidName'),
          requiresNewCollectionName: false,
        };
      }

      if (!trimmedColName) {
        return {
          name: previewName,
          error: newCollectionName.length > 0 ? t('collections.duplicateItem.colNameRequired') : null,
          requiresNewCollectionName: true,
        };
      }

      try {
        validateDuplicateName(trimmedColName, t('collections.duplicateCol.nameSubject'));
        duplicateItemSubtree(item, { sameCollection: false, targetParentDepth: 0 });
        return { name: previewName, error: null as string | null, requiresNewCollectionName: false };
      } catch (err: unknown) {
        return {
          name: previewName,
          error:
            (err instanceof Error ? err.message : undefined) ||
            t('collections.duplicateItem.invalidConfig'),
          requiresNewCollectionName: false,
        };
      }
    }

    if (!targetCollection || targetCollection.isPartial) {
      return { name: item?.name || '', error: null as string | null, requiresNewCollectionName: false };
    }
    const sameCollection = selectedCollectionId === sourceCollectionId;
    let previewName = item.name;
    try {
      previewName = resolveDuplicateName(item.name, sameCollection, label);
    } catch (err: unknown) {
      return {
        name: item.name,
        error: (err instanceof Error ? err.message : undefined) || t('collections.duplicateItem.invalidName'),
        requiresNewCollectionName: false,
      };
    }

    const parentDepth = getTargetFolderDepth(targetCollection.items || [], selectedFolderId || null);
    if (parentDepth === null) {
      return {
        name: previewName,
        error: t('collections.duplicateItem.targetFolderMissing'),
        requiresNewCollectionName: false,
      };
    }
    try {
      duplicateItemSubtree(item, { sameCollection, targetParentDepth: parentDepth });
      return { name: previewName, error: null as string | null, requiresNewCollectionName: false };
    } catch (err: unknown) {
      return {
        name: previewName,
        error:
          (err instanceof Error ? err.message : undefined) ||
          t('collections.duplicateItem.cannotDuplicateHere'),
        requiresNewCollectionName: false,
      };
    }
  }, [
    item,
    isCreatingCollection,
    newCollectionName,
    targetCollection,
    selectedCollectionId,
    sourceCollectionId,
    selectedFolderId,
  ]);

  const ownedRecoveryIntents = useMemo(() => {
    if (!item) return [];
    return getOwnedPendingDuplicateIntents(pendingDuplicateIntents, cloudConfig, isOfflineOnly, {
      workspaceMode,
      activeScope: cloudConfig?.activeScope ?? null,
      activeOfflineWorkspaceId,
    }).filter(
      (intent) =>
        intent.kind === 'item' &&
        intent.sourceCollectionId === sourceCollectionId &&
        intent.sourceItemId === item.id &&
        (!lifecycle.reconcilePending || intent.operationId !== lifecycle.pendingOpIdRef.current),
    );
  }, [
    item,
    sourceCollectionId,
    pendingDuplicateIntents,
    cloudConfig,
    isOfflineOnly,
    workspaceMode,
    activeOfflineWorkspaceId,
    lifecycle.reconcilePending,
    lifecycle.pendingOpIdRef,
  ]);

  if (!isOpen || !item) return null;

  const isFolder = item.type === 'folder';
  const childCount = item.items?.length || 0;

  const handleResumeIntent = async (intent: PendingDuplicateIntent) => {
    if (lifecycle.isBusy || activeDuplicateOperationIds[intent.operationId]) return;
    const capturedContextGen = lifecycle.contextGenRef.current;
    lifecycle.setResumingOpId(intent.operationId);
    lifecycle.setErrorMsg(null);
    lifecycle.setRecoveryNotice(null);
    const res = retryPendingDuplicateIntent
      ? await retryPendingDuplicateIntent(intent.operationId)
      : intent.targetCollectionId
        ? await duplicateCollectionItem(
            intent.sourceCollectionId,
            intent.sourceItemId || item.id,
            intent.targetCollectionId,
            intent.targetParentId ?? null,
            { operationId: intent.operationId },
          )
        : { success: false, error: t('collections.duplicate.recoveryUnavailable') };
    if (lifecycle.contextGenRef.current !== capturedContextGen) return;
    lifecycle.setResumingOpId(null);
    lifecycle.reconcileDuplicateOutcome({
      result: res,
      entityName: item.name,
      deletedEntityLabel: t('collections.duplicateCol.deletedLabel'),
      fallbackError: t('collections.duplicateItem.failed'),
      detailsUnavailableTargetWord: t('collections.duplicate.targetDetailsWord'),
      isResume: true,
    });
  };

  const isSourcePartial = Boolean(sourceCollection?.isPartial);
  const isTargetPartial = !isCreatingCollection && Boolean(targetCollection?.isPartial);
  const sourceNeedsMoveReconciliation = Boolean(sourceCollection?._needsMoveReconciliation);
  const targetNeedsMoveReconciliation =
    !isCreatingCollection && Boolean(targetCollection?._needsMoveReconciliation);
  const sourceHasPendingSync = workspaceMode === 'cloud' && sourceCollection?._syncStatus === 'pending';
  const targetHasPendingSync =
    workspaceMode === 'cloud' && !isCreatingCollection && targetCollection?._syncStatus === 'pending';
  const sourceReadinessError =
    sourceNeedsMoveReconciliation || targetNeedsMoveReconciliation
      ? t('collections.duplicateItem.syncMoveFirst')
      : sourceHasPendingSync || targetHasPendingSync
        ? t('collections.duplicateItem.syncPendingFirst')
        : null;

  const handleConfirmDuplicate = async () => {
    if (!canEditSource) {
      lifecycle.setErrorMsg(t('collections.duplicateItem.sourceReadOnly'));
      return;
    }
    if (!canEditTarget) {
      lifecycle.setErrorMsg(t('collections.duplicateItem.targetReadOnly'));
      return;
    }
    if (lifecycle.isBusy || validationPreview.error) return;
    if (sourceReadinessError) {
      lifecycle.setErrorMsg(sourceReadinessError);
      return;
    }
    if (isSourcePartial || isTargetPartial || isLoadingFolders) {
      lifecycle.setErrorMsg(t('collections.duplicateItem.loadBeforeDup'));
      return;
    }
    if (!isCreatingCollection && !targetCollection) return;
    if (isCreatingCollection && !newCollectionName.trim()) {
      lifecycle.setErrorMsg(t('collections.duplicateItem.colNameRequired'));
      return;
    }

    const capturedContextGen = lifecycle.contextGenRef.current;
    const opId = lifecycle.pendingOpIdRef.current || crypto.randomUUID();
    lifecycle.pendingOpIdRef.current = opId;
    lifecycle.setIsSubmitting(true);
    lifecycle.setErrorMsg(null);
    lifecycle.setRecoveryNotice(null);

    let effectiveTargetCollectionId = selectedCollectionId;
    let effectiveTargetFolderId: string | null = selectedFolderId ? selectedFolderId : null;

    if (isCreatingCollection) {
      if (!createCollectionAsync) {
        lifecycle.setIsSubmitting(false);
        lifecycle.setErrorMsg(t('collections.duplicateItem.createColUnavailable'));
        return;
      }
      const created = await createCollectionAsync(newCollectionName.trim());
      if (lifecycle.contextGenRef.current !== capturedContextGen) return;
      if (!created.success || !created.collectionId) {
        lifecycle.setIsSubmitting(false);
        lifecycle.setErrorMsg(created.error || t('collections.duplicateItem.createColFailed'));
        return;
      }
      effectiveTargetCollectionId = created.collectionId;
      effectiveTargetFolderId = null;
      setIsCreatingCollection(false);
      setSelectedCollectionId(created.collectionId);
      setSelectedFolderId('');
      setNewCollectionName('');
    }

    const res = await duplicateCollectionItem(
      sourceCollectionId,
      item.id,
      effectiveTargetCollectionId,
      effectiveTargetFolderId,
      { operationId: opId },
    );

    if (lifecycle.contextGenRef.current !== capturedContextGen) return;
    lifecycle.setIsSubmitting(false);
    lifecycle.reconcileDuplicateOutcome({
      result: res,
      entityName: item.name,
      deletedEntityLabel: t('collections.duplicateCol.deletedLabel'),
      fallbackError: t('collections.duplicateItem.failed'),
      detailsUnavailableTargetWord: t('collections.duplicate.targetDetailsWord'),
      isResume: false,
    });
  };

  return renderDuplicateModalShell({
    overlayClassName:
      'fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4',
    cardClassName:
      'w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-line-strong bg-card p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-150 focus:outline-none',
    cancelButtonClassName:
      'rounded-xl border border-line px-4 py-2 text-xs font-medium text-tx-muted hover:bg-hover hover:text-tx-primary transition',
    dialogRef: lifecycle.dialogRef,
    titleId: 'duplicate-item-title',
    title: isFolder ? t('collections.duplicateItem.titleFolder') : t('collections.duplicateItem.titleRequest'),
    subtitle: isFolder
      ? t('collections.duplicateItem.subtitleFolder')
      : t('collections.duplicateItem.subtitleRequest'),
    isBusy: lifecycle.isBusy,
    onClose: lifecycle.handleClose,
    submitDisabled:
      lifecycle.isBusy ||
      isLoadingFolders ||
      isSourcePartial ||
      isTargetPartial ||
      Boolean(sourceReadinessError) ||
      (isCreatingCollection && Boolean(validationPreview.requiresNewCollectionName)) ||
      !canEditSource ||
      !canEditTarget ||
      Boolean(validationPreview.error),
    isSubmitting: lifecycle.isSubmitting,
    reconcilePending: lifecycle.reconcilePending,
    submitLabel: isFolder ? t('collections.duplicateItem.titleFolder') : t('collections.duplicateItem.titleRequest'),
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
            intent.targetCollectionName ||
            intent.targetCollectionId ||
            t('collections.duplicateItem.collectionFallback'),
        })}

        <div className="mt-4 rounded-xl border border-line bg-element/50 p-3 space-y-2">
          <div className="flex items-center gap-2">
            {isFolder ? (
              <Folder className="h-4 w-4 text-amber-500 dark:text-amber-400 shrink-0" />
            ) : (
              item.request && <MethodBadge method={item.request.method} size="sm" />
            )}
            <span className="text-xs font-semibold text-tx-primary truncate flex-1" title={item.name}>
              {item.name}
            </span>
            {isFolder && (
              <span className="text-[10px] text-tx-muted font-mono bg-element px-1.5 py-0.5 rounded border border-line">
                {childCount}{' '}
                {childCount === 1
                  ? t('collections.duplicateItem.itemSingle')
                  : t('collections.duplicateItem.itemPlural')}
              </span>
            )}
          </div>
          <div className="text-[11px] text-tx-muted truncate">
            {t('collections.duplicateItem.resultNameLabel')}{' '}
            <span className="font-semibold text-tx-primary">{validationPreview.name}</span>
          </div>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor={
                  isCreatingCollection
                    ? 'duplicate-new-collection-name'
                    : 'duplicate-target-collection'
                }
                className="block text-xs font-semibold text-tx-secondary"
              >
                {t('collections.duplicateItem.targetCollectionLabel')}
              </label>
              {canCreateInScope && (
                <button
                  type="button"
                  disabled={lifecycle.isBusy}
                  onClick={() => {
                    lifecycle.resetFeedbackState(true);
                    setFolderLoadError(null);
                    setIsCreatingCollection((prev) => {
                      const next = !prev;
                      if (next) setSelectedFolderId('');
                      return next;
                    });
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-500 hover:text-sky-400 disabled:opacity-50"
                >
                  <FolderPlus className="h-3 w-3" />
                  <span>
                    {isCreatingCollection
                      ? t('collections.duplicateItem.selectExisting')
                      : t('collections.duplicateItem.newCollection')}
                  </span>
                </button>
              )}
            </div>
            {isCreatingCollection ? (
              <input
                id="duplicate-new-collection-name"
                type="text"
                value={newCollectionName}
                onChange={(e) => {
                  lifecycle.resetFeedbackState(true);
                  setNewCollectionName(e.target.value);
                }}
                placeholder={t('collections.duplicateItem.newCollectionPlaceholder')}
                disabled={lifecycle.isBusy}
                className="w-full rounded-xl border border-line bg-card p-2.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
              />
            ) : (
              <select
                id="duplicate-target-collection"
                value={selectedCollectionId}
                onChange={(e) => {
                  lifecycle.resetFeedbackState(true);
                  setSelectedCollectionId(e.target.value);
                  setSelectedFolderId('');
                }}
                disabled={lifecycle.isBusy}
                className="w-full rounded-xl border border-line bg-card p-2.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none cursor-pointer"
              >
                {collections.map((col) => {
                  const isTargetEditable = canModifyCollection(
                    col.minRole,
                    cloudConfig.activeScope,
                    workspaceMode,
                    cloudConfig.user?.role,
                  );
                  return (
                    <option key={col.id} value={col.id} disabled={!isTargetEditable}>
                      {col.name}{' '}
                      {col.id === sourceCollectionId
                        ? t('collections.duplicateItem.currentCollectionTag')
                        : ''}{' '}
                      {!isTargetEditable ? t('collections.duplicateItem.readOnlyTag') : ''}
                    </option>
                  );
                })}
              </select>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="duplicate-target-folder"
                className="block text-xs font-semibold text-tx-secondary"
              >
                {t('collections.duplicateItem.targetFolderLabel')}
              </label>
              {folderLoadError && (
                <button
                  type="button"
                  onClick={() => setFolderReloadNonce((n) => n + 1)}
                  disabled={isLoadingFolders || lifecycle.isSubmitting}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-500 hover:text-sky-400"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>{t('collections.duplicate.retryButton')}</span>
                </button>
              )}
            </div>

            {isCreatingCollection ? (
              <div className="rounded-xl border border-line bg-card/60 p-2.5 text-xs text-tx-muted">
                {t('collections.duplicateItem.rootOfNewCollection')}
              </div>
            ) : isLoadingFolders ? (
              <div className="flex items-center gap-2 rounded-xl border border-line bg-card p-2.5 text-xs text-tx-muted">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-500" />
                <span>{t('collections.duplicateItem.loadingFolders')}</span>
              </div>
            ) : (
              <select
                id="duplicate-target-folder"
                value={selectedFolderId}
                onChange={(e) => {
                  lifecycle.resetFeedbackState(true);
                  setSelectedFolderId(e.target.value);
                }}
                disabled={lifecycle.isBusy || Boolean(targetCollection?.isPartial)}
                className="w-full rounded-xl border border-line bg-card p-2.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none cursor-pointer"
              >
                <option value="">{t('collections.duplicateItem.rootOfCollectionOption')}</option>
                {availableFolders.map((folder) => {
                  const isCurrent =
                    selectedCollectionId === sourceCollectionId &&
                    folder.id === currentParentFolderId;
                  return (
                    <option key={folder.id} value={folder.id}>
                      {folder.name}{' '}
                      {isCurrent ? t('collections.duplicateItem.currentParentTag') : ''}
                    </option>
                  );
                })}
              </select>
            )}
          </div>

          {folderLoadError &&
            renderDuplicateAlert({ tone: 'rose', message: folderLoadError, spacingClass: '' })}

          {(!canEditSource || !canEditTarget) &&
            renderDuplicateAlert({
              tone: 'rose',
              message: t('collections.duplicateItem.writePermBoth'),
              spacingClass: '',
            })}

          {sourceReadinessError &&
            renderDuplicateAlert({ tone: 'rose', message: sourceReadinessError, spacingClass: '' })}

          {validationPreview.error &&
            renderDuplicateAlert({
              tone: 'rose',
              message: validationPreview.error,
              spacingClass: '',
            })}

          {renderRecoveryNoticeAlert(lifecycle.recoveryNotice, '')}

          {lifecycle.errorMsg &&
            renderDuplicateAlert({ tone: 'rose', message: lifecycle.errorMsg, spacingClass: '' })}
        </div>
      </>
    ),
  });
};
