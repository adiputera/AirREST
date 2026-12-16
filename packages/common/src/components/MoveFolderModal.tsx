import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  FolderInput,
  Folder,
  X,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { useApiStore } from '../store/useApiStore';
import { CollectionItem } from '../types/api';
import { findSavedFolderInCollections } from '../lib/requestDiff';
import { isDescendantOf } from '../lib/treeHelper';
import { canModifyCollection } from '../lib/jwt';
import { useBackHandler } from '../lib/backNavigation';
import { t } from '../i18n';

interface MoveFolderModalProps {
  isOpen: boolean;
  onClose: () => void;
  item: CollectionItem | null;
  sourceCollectionId: string;
}

export const MoveFolderModal: React.FC<MoveFolderModalProps> = ({
  isOpen,
  onClose,
  item,
  sourceCollectionId,
}) => {
  const collections = useApiStore((state) => state.collections);
  const moveFolder = useApiStore((state) => state.moveFolder);
  const loadCollectionDetails = useApiStore((state) => state.loadCollectionDetails);
  const workspaceMode = useApiStore((state) => state.workspaceMode);
  const cloudConfig = useApiStore((state) => state.cloudConfig);

  const [selectedCollectionId, setSelectedCollectionId] = useState<string>(sourceCollectionId);
  const [selectedFolderId, setSelectedFolderId] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  const isMountedRef = useRef(true);
  const contextGenRef = useRef(0);
  useBackHandler(isOpen && Boolean(item), () => { if (!isSubmitting) onClose(); }, 20);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, isSubmitting, onClose]);

  // Retrieve current source collection & parent folder information
  const sourceCollection = useMemo(
    () => collections.find((c) => c.id === sourceCollectionId),
    [collections, sourceCollectionId]
  );

  const savedInfo = useMemo(() => {
    if (!item) return null;
    return findSavedFolderInCollections(collections, item.id);
  }, [collections, item]);

  const currentParentFolderId = savedInfo?.parentFolderId || null;

  // Extract human-readable path of the current parent folder
  const currentParentFolderName = useMemo(() => {
    if (!sourceCollection || !currentParentFolderId) return t('collections.moveItem.rootOfCollection');
    let found = '';
    const findFolder = (items: CollectionItem[], prefix = '') => {
      for (const it of items) {
        if (it.type === 'folder') {
          const full = prefix ? `${prefix} / ${it.name}` : it.name;
          if (it.id === currentParentFolderId) {
            found = full;
            return;
          }
          if (it.items) findFolder(it.items, full);
        }
      }
    };
    findFolder(sourceCollection.items || []);
    return found || t('collections.moveItem.folderFallback');
  }, [sourceCollection, currentParentFolderId]);

  // Reset state when modal opens
  useEffect(() => {
    contextGenRef.current += 1;
    if (isOpen && item) {
      setSelectedCollectionId(sourceCollectionId);
      const info = findSavedFolderInCollections(collections, item.id);
      setSelectedFolderId(info?.parentFolderId || '');
      setErrorMsg(null);
      setIsSubmitting(false);
      setIsLoadingDetails(false);
    } else if (!isOpen) {
      setIsSubmitting(false);
      setIsLoadingDetails(false);
      setErrorMsg(null);
    }
  }, [isOpen, item?.id, sourceCollectionId]);

  // Extract all nested folders from the currently selected target collection
  const targetCollection = useMemo(
    () => collections.find((c) => c.id === selectedCollectionId),
    [collections, selectedCollectionId]
  );

  const isSourcePartial = Boolean(sourceCollection?.isPartial);
  const isTargetPartial = Boolean(targetCollection?.isPartial);

  useEffect(() => {
    if (!isOpen || workspaceMode !== 'cloud') {
      setIsLoadingDetails(false);
      return;
    }
    const idsToLoad: string[] = [];
    if (sourceCollection?.isPartial) idsToLoad.push(sourceCollection.id);
    if (targetCollection?.isPartial && !idsToLoad.includes(targetCollection.id)) {
      idsToLoad.push(targetCollection.id);
    }
    if (idsToLoad.length === 0) {
      setIsLoadingDetails(false);
      return;
    }

    let cancelled = false;
    setIsLoadingDetails(true);
    Promise.all(idsToLoad.map((id) => loadCollectionDetails(id)))
      .then((results) => {
        if (cancelled) return;
        const failed = results.find((r) => !r.success);
        if (failed) {
          setErrorMsg(failed.error || t('collections.moveItem.loadDetailsFailed'));
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingDetails(false);
      });

    return () => {
      cancelled = true;
      setIsLoadingDetails(false);
    };
  }, [isOpen, workspaceMode, sourceCollection?.id, sourceCollection?.isPartial, targetCollection?.id, targetCollection?.isPartial, loadCollectionDetails]);

  const canEditSource = canModifyCollection(sourceCollection?.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role);
  const canEditTarget = canModifyCollection(targetCollection?.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role);

  const availableFolders = useMemo(() => {
    if (!targetCollection || !item) return [];
    const list: { id: string; name: string }[] = [];

    const extract = (items: CollectionItem[], prefix = '') => {
      for (const it of items) {
        if (it.type === 'folder') {
          // If within the same collection, exclude the folder itself and its descendants
          if (selectedCollectionId === sourceCollectionId) {
            if (it.id === item.id || isDescendantOf(sourceCollection?.items || [], item.id, it.id)) {
              continue;
            }
          }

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
  }, [targetCollection, selectedCollectionId, sourceCollectionId, sourceCollection?.items, item]);

  if (!isOpen || !item) return null;

  const isSameLocation =
    selectedCollectionId === sourceCollectionId &&
    (selectedFolderId || '') === (currentParentFolderId || '');

  const childCount = item.items?.length || 0;

  const handleMove = async () => {
    if (isSourcePartial || isTargetPartial || isLoadingDetails) {
      setErrorMsg(t('collections.moveItem.partialFolderMoveError'));
      return;
    }
    if (!canEditSource) {
      setErrorMsg(t('collections.moveItem.sourceFolderReadOnlyError'));
      return;
    }
    if (!canEditTarget) {
      setErrorMsg(t('collections.moveItem.targetFolderReadOnlyError'));
      return;
    }
    if (isSameLocation || isSubmitting) return;
    const submitGen = contextGenRef.current;
    setIsSubmitting(true);
    setErrorMsg(null);

    const res = await moveFolder(
      sourceCollectionId,
      item.id,
      selectedCollectionId,
      selectedFolderId ? selectedFolderId : null
    );
    if (!isMountedRef.current || contextGenRef.current !== submitGen) return;

    if (res && !res.success) {
      setErrorMsg(res.error || t('collections.moveItem.moveFolderFailed'));
      setIsSubmitting(false);
      return;
    }

    setIsSubmitting(false);
    onClose();
  };

  return (
    <div
      data-modal="true"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-line-strong bg-card p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/10 text-amber-500 dark:text-amber-400 border border-amber-500/20">
              <FolderInput className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-tx-primary">{t('collections.moveItem.moveFolderTitle')}</h2>
              <p className="text-xs text-tx-muted">{t('collections.moveItem.moveFolderSubtitle')}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isSubmitting}
            className="rounded-lg p-1.5 text-tx-muted hover:bg-hover hover:text-tx-primary transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Current Folder Info */}
        <div className="mt-4 rounded-xl border border-line bg-element/50 p-3 space-y-2">
          <div className="flex items-center gap-2">
            <Folder className="h-4 w-4 text-amber-500 dark:text-amber-400 shrink-0" />
            <span className="text-xs font-semibold text-tx-primary truncate flex-1" title={item.name}>
              {item.name}
            </span>
            <span className="text-[10px] text-tx-muted font-mono bg-element px-1.5 py-0.5 rounded border border-line">
              {childCount}{' '}
              {childCount === 1
                ? t('collections.duplicateItem.itemSingle')
                : t('collections.duplicateItem.itemPlural')}
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-tx-muted truncate">
            <Folder className="h-3 w-3 text-amber-400/80 shrink-0" />
            <span className="text-tx-muted">{t('collections.moveItem.currentLabel')}</span>
            <span className="text-tx-secondary truncate font-mono">
              {sourceCollection?.name || t('collections.duplicateItem.collectionFallback')} / {currentParentFolderName}
            </span>
          </div>
        </div>

        {/* Form Body */}
        <div className="mt-4 space-y-4">
          {/* Target Collection */}
          <div>
            <label className="block text-xs font-semibold text-tx-secondary mb-1.5">
              {t('collections.duplicateItem.targetCollectionLabel')}
            </label>
            <select
              value={selectedCollectionId}
              onChange={(e) => {
                setSelectedCollectionId(e.target.value);
                setSelectedFolderId('');
              }}
              disabled={isSubmitting}
              className="w-full rounded-xl border border-line bg-card p-2.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none cursor-pointer"
            >
              {collections.map((col) => {
                const isTargetEditable = canModifyCollection(col.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role);
                return (
                  <option key={col.id} value={col.id} disabled={!isTargetEditable}>
                    {col.name}{' '}
                    {col.id === sourceCollectionId ? t('collections.duplicateItem.currentCollectionTag') : ''}{' '}
                    {col.isPartial ? t('collections.moveItem.partiallyLoadedTag') : ''}{' '}
                    {!isTargetEditable ? t('collections.duplicateItem.readOnlyTag') : ''}
                  </option>
                );
              })}
            </select>
          </div>

          {/* Target Folder */}
          <div>
            <label className="block text-xs font-semibold text-tx-secondary mb-1.5">
              {t('collections.duplicateItem.targetFolderLabel')}
            </label>
            <select
              value={selectedFolderId}
              onChange={(e) => setSelectedFolderId(e.target.value)}
              disabled={isSubmitting}
              className="w-full rounded-xl border border-line bg-card p-2.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none cursor-pointer"
            >
              <option value="">{t('collections.duplicateItem.rootOfCollectionOption')}</option>
              {availableFolders.map((folder) => {
                const isCurrent =
                  selectedCollectionId === sourceCollectionId && folder.id === currentParentFolderId;
                return (
                  <option key={folder.id} value={folder.id}>
                    {folder.name} {isCurrent ? t('collections.moveItem.currentLocationTag') : ''}
                  </option>
                );
              })}
            </select>
          </div>

          {(isSourcePartial || isTargetPartial) && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-300 animate-in fade-in">
              {isLoadingDetails ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-amber-400" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
              )}
              <span>
                {isLoadingDetails
                  ? t('collections.moveItem.loadingFoldersBeforeMove')
                  : t('collections.moveItem.partiallyLoadedBanner')}
              </span>
            </div>
          )}

          {/* Read-Only Notice */}
          {!canEditSource && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/20 bg-rose-500/10 p-3 text-xs text-rose-300 animate-in fade-in">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>{t('collections.moveItem.readOnlyFolderNotice')}</span>
            </div>
          )}

          {/* Error Message */}
          {errorMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/20 bg-rose-500/10 p-3 text-xs text-rose-300 animate-in fade-in">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-line pt-4">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="rounded-xl border border-line px-4 py-2 text-xs font-medium text-tx-muted hover:bg-hover hover:text-tx-primary transition"
          >
            {t('common.actions.cancel')}
          </button>
          <button
            type="button"
            onClick={handleMove}
            disabled={isSubmitting || isSameLocation || !canEditSource || !canEditTarget || isSourcePartial || isTargetPartial || isLoadingDetails}
            className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-amber-500/20 hover:bg-amber-400 transition disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>{t('collections.moveCol.moving')}</span>
              </>
            ) : isSameLocation ? (
              <span>{t('collections.moveItem.alreadyInLocation')}</span>
            ) : (
              <>
                <FolderInput className="h-3.5 w-3.5" />
                <span>{t('collections.moveItem.moveFolderButton')}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
