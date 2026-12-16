import React, { useState, useEffect } from 'react';
import { Bookmark, X, Check, AlertCircle, AlertTriangle, Copy, RefreshCw } from 'lucide-react';
import { useApiStore } from '../store/useApiStore';
import type { SaveRequestToCollectionResult } from '../store/useApiStore';
import { ApiRequest, CollectionItem, HttpMethod } from '../types/api';
import {
  findSavedRequestInCollections,
  flattenCollectionRequests,
  generateCopyRequestName,
  FlattenedCollectionRequest,
} from '../lib/requestDiff';
import { canModifyCollection, hasScopePermission } from '../lib/jwt';
import { MethodBadge } from './MethodBadge';
import { useBackHandler } from '../lib/backNavigation';
import { t } from '../i18n';
import { tRich } from '../i18n/rich';

interface SaveToCollectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  request: ApiRequest;
  isSaveAs?: boolean;
  onSaveCommitted?: (result: SaveRequestToCollectionResult) => void;
  onSaved?: (result: SaveRequestToCollectionResult) => void;
}

interface RequestConflictState {
  existingRequest: FlattenedCollectionRequest;
  targetCollectionId: string;
  targetFolderId: string | null;
  targetRequest: ApiRequest;
  suggestedCopyName: string;
}

function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export const SaveToCollectionModal: React.FC<SaveToCollectionModalProps> = ({
  isOpen,
  onClose,
  request,
  isSaveAs = false,
  onSaveCommitted,
  onSaved,
}) => {
  const collections = useApiStore((state) => state.collections);
  const createCollection = useApiStore((state) => state.createCollection);
  const saveRequestToCollection = useApiStore((state) => state.saveRequestToCollection);
  const workspaceMode = useApiStore((state) => state.workspaceMode);
  const cloudConfig = useApiStore((state) => state.cloudConfig);

  const savedInfo = findSavedRequestInCollections(collections, request.id);

  const canWriteScope = hasScopePermission(cloudConfig.activeScope, 'collection:write', workspaceMode, cloudConfig.user?.role);

  const writableCollections = collections.filter((c) =>
    canModifyCollection(c.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)
  );

  const isSavedCollectionWritable = savedInfo
    ? canModifyCollection(savedInfo.collection.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)
    : false;

  const defaultCollectionId =
    (savedInfo && isSavedCollectionWritable)
      ? savedInfo.collection.id
      : (writableCollections[0]?.id || collections[0]?.id || '');

  const [requestName, setRequestName] = useState(request.name || t('collections.save.untitledRequest'));
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>(defaultCollectionId);
  const [selectedFolderId, setSelectedFolderId] = useState<string>(savedInfo?.folderId || '');
  const [isCreatingCollection, setIsCreatingCollection] = useState(
    canWriteScope && writableCollections.length === 0
  );
  const [newCollectionName, setNewCollectionName] = useState('');
  const [isSaved, setIsSaved] = useState(false);
  const [savedActionText, setSavedActionText] = useState<'saved' | 'copy' | 'replaced'>('saved');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [conflict, setConflict] = useState<RequestConflictState | null>(null);
  useBackHandler(isOpen, () => {
    if (conflict) setConflict(null);
    else onClose();
  }, 20);

  useEffect(() => {
    if (isOpen) {
      setRequestName(request.name || t('collections.save.untitledRequest'));
      setSelectedCollectionId(defaultCollectionId);
      setSelectedFolderId(savedInfo?.folderId || '');
      setIsCreatingCollection(canWriteScope && writableCollections.length === 0);
      setNewCollectionName('');
      setErrorMsg(null);
      setIsSaved(false);
      setSavedActionText('saved');
      setConflict(null);
    }
  }, [isOpen, request.id, request.name, defaultCollectionId, canWriteScope, writableCollections.length, savedInfo?.folderId]);

  if (!isOpen) return null;

  // Extract all folders from the selected collection
  const currentCollection = collections.find((c) => c.id === selectedCollectionId);
  const folders: { id: string; name: string }[] = [];

  const extractFolders = (items: CollectionItem[], prefix = '') => {
    for (const item of items) {
      if (item.type === 'folder') {
        const full = prefix ? `${prefix} / ${item.name}` : item.name;
        folders.push({ id: item.id, name: full });
        if (item.items) {
          extractFolders(item.items, full);
        }
      }
    }
  };

  if (currentCollection) {
    extractFolders(currentCollection.items || []);
  }

  const handleSave = () => {
    setErrorMsg(null);

    if (!canWriteScope) {
      setErrorMsg(t('collections.save.noScopePermSave'));
      return;
    }

    let targetCollectionId = selectedCollectionId;

    if (isCreatingCollection) {
      if (!hasScopePermission(cloudConfig.activeScope, 'collection:write', workspaceMode, cloudConfig.user?.role)) {
        setErrorMsg(t('collections.save.noScopePermCreate'));
        return;
      }
      const trimmedName = newCollectionName.trim() || t('collections.save.newCollectionDefault');
      targetCollectionId = createCollection(trimmedName);
    } else {
      if (currentCollection && !canModifyCollection(currentCollection.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role)) {
        setErrorMsg(t('collections.save.readOnlyColError', { name: currentCollection.name }));
        return;
      }
    }

    if (!targetCollectionId) {
      setErrorMsg(t('collections.save.noValidTargetCol'));
      return;
    }

    const finalName = requestName.trim() || t('collections.save.untitledRequest');
    const targetFolder = selectedFolderId ? selectedFolderId : null;
    const incomingMethod = (request.method || 'GET').toUpperCase();

    // Check duplicate HTTP method + name collision in the target collection
    const targetCol = isCreatingCollection
      ? null
      : collections.find((c) => c.id === targetCollectionId);

    if (targetCol) {
      const existingRequests = flattenCollectionRequests(targetCol.items || []);
      const conflicting = existingRequests.find((r) => {
        if (!isSaveAs && (r.id === request.id || r.request?.id === request.id)) {
          return false; // not a conflict with self during direct edit
        }
        return (
          r.name.trim().toLowerCase() === finalName.toLowerCase() &&
          (r.method || 'GET').toUpperCase() === incomingMethod
        );
      });

      if (conflicting) {
        const allExistingNames = existingRequests.map((r) => r.name);
        const suggestedCopyName = generateCopyRequestName(finalName, allExistingNames);
        setConflict({
          existingRequest: conflicting,
          targetCollectionId,
          targetFolderId: targetFolder,
          targetRequest: request,
          suggestedCopyName,
        });
        return;
      }
    }

    // Save As creates a new copy with a fresh unique ID, preserving the original request in its source collection
    const isTargetDifferentCollection = Boolean(savedInfo && savedInfo.collection.id !== targetCollectionId);
    const shouldCreateCopy = isSaveAs || !savedInfo || !isSavedCollectionWritable || isTargetDifferentCollection;
    const newId = generateUUID();

    const targetRequest: ApiRequest = shouldCreateCopy
      ? {
          ...request,
          id: newId,
          name: finalName,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        }
      : {
          ...request,
          name: finalName,
          updatedAt: Date.now(),
        };

    const result = saveRequestToCollection(
      targetCollectionId,
      targetFolder,
      targetRequest,
      request.id,
    );
    if (!result.success) {
      setErrorMsg(result.error || t('collections.save.saveFailed'));
      return;
    }

    onSaveCommitted?.(result);
    setIsSaved(true);
    setSavedActionText('saved');
    setTimeout(() => {
      setIsSaved(false);
      onSaved?.(result);
      onClose();
    }, 600);
  };

  const handleResolveCopy = () => {
    if (!conflict) return;
    const newId = generateUUID();
    const targetRequest: ApiRequest = {
      ...conflict.targetRequest,
      id: newId,
      name: conflict.suggestedCopyName,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    const result = saveRequestToCollection(
      conflict.targetCollectionId,
      conflict.targetFolderId,
      targetRequest,
      request.id,
    );
    if (!result.success) {
      setErrorMsg(result.error || t('collections.save.saveCopyFailed'));
      return;
    }

    onSaveCommitted?.(result);
    setIsSaved(true);
    setSavedActionText('copy');
    setTimeout(() => {
      setIsSaved(false);
      setConflict(null);
      onSaved?.(result);
      onClose();
    }, 600);
  };

  const handleResolveReplace = () => {
    if (!conflict) return;

    const targetRequest: ApiRequest = {
      ...conflict.targetRequest,
      id: conflict.existingRequest.id,
      name: conflict.existingRequest.name,
      updatedAt: Date.now(),
    };

    const savedExisting = findSavedRequestInCollections(collections, conflict.existingRequest.id);
    const resolvedFolderId = savedExisting ? savedExisting.folderId : conflict.targetFolderId;

    const result = saveRequestToCollection(
      conflict.targetCollectionId,
      resolvedFolderId,
      targetRequest,
      request.id,
    );
    if (!result.success) {
      setErrorMsg(result.error || t('collections.save.replaceFailed'));
      return;
    }

    onSaveCommitted?.(result);
    setIsSaved(true);
    setSavedActionText('replaced');
    setTimeout(() => {
      setIsSaved(false);
      setConflict(null);
      onSaved?.(result);
      onClose();
    }, 600);
  };

  return (
    <div data-modal="true" role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line pb-4">
          <div className="flex items-center gap-2.5">
            <div className={`flex h-9 w-9 items-center justify-center rounded-lg border ${
              conflict
                ? 'bg-amber-500/10 text-amber-500 dark:text-amber-400 border-amber-500/20'
                : 'bg-sky-500/10 text-sky-500 dark:text-sky-400 border-sky-500/20'
            }`}>
              {conflict ? <AlertTriangle className="h-5 w-5" /> : <Bookmark className="h-5 w-5" />}
            </div>
            <div>
              <h2 className="text-base font-semibold text-tx-primary">
                {conflict
                  ? t('collections.save.conflictTitle')
                  : isSaveAs
                  ? t('collections.save.saveAsTitle')
                  : t('collections.save.saveTitle')}
              </h2>
              <p className="text-xs text-tx-muted">
                {conflict
                  ? t('collections.save.conflictSubtitle')
                  : isSaveAs
                  ? t('collections.save.saveAsSubtitle')
                  : t('collections.save.saveSubtitle')}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-tx-muted hover:bg-hover hover:text-tx-primary transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Conflict Resolution View */}
        {conflict ? (
          <div className="mt-4 space-y-4">
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-700 dark:text-amber-300">
              <div className="flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 text-amber-500 dark:text-amber-400 shrink-0" />
                <span>{t('collections.save.alreadyExistsHeading')}</span>
              </div>
              <p className="mt-1 text-[11px] text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
                {t('collections.save.alreadyExistsDescription')}
              </p>
            </div>

            {/* Existing request card */}
            <div className="rounded-xl border border-line bg-card p-3">
              <div className="text-[10px] uppercase tracking-wider font-semibold text-tx-muted mb-1.5">
                {t('collections.save.existingRequestHeading')}
              </div>
              <div className="flex items-center gap-2.5">
                <MethodBadge method={conflict.existingRequest.method as HttpMethod} />
                <span className="font-mono text-xs font-medium text-tx-primary truncate">
                  {conflict.existingRequest.name}
                </span>
              </div>
              {conflict.existingRequest.path && (
                <div className="mt-1.5 text-[11px] text-tx-muted truncate">
                  {t('collections.save.locationPrefix', { path: conflict.existingRequest.path })}
                </div>
              )}
            </div>

            {/* Options explanation */}
            <div className="space-y-2 text-xs">
              <div className="rounded-xl border border-line bg-card/60 p-3 flex items-start gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/10 text-sky-500 dark:text-sky-400 shrink-0 mt-0.5">
                  <Copy className="h-3.5 w-3.5" />
                </div>
                <div>
                  <div className="font-semibold text-tx-primary">{t('collections.save.saveCopyTitle')}</div>
                  <div className="text-[11px] text-tx-muted mt-0.5">
                    {tRich(
                      'collections.save.saveCopyDesc',
                      { name: conflict.suggestedCopyName },
                      { strong: (chunks) => <span className="font-mono text-sky-600 dark:text-sky-300">{chunks}</span> },
                    )}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-line bg-card/60 p-3 flex items-start gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/10 text-amber-500 dark:text-amber-400 shrink-0 mt-0.5">
                  <RefreshCw className="h-3.5 w-3.5" />
                </div>
                <div>
                  <div className="font-semibold text-tx-primary">{t('collections.save.replaceTitle')}</div>
                  <div className="text-[11px] text-tx-muted mt-0.5">
                    {t('collections.save.replaceDesc')}
                  </div>
                </div>
              </div>
            </div>

            {/* Conflict Footer Actions */}
            <div className="mt-6 flex items-center justify-between pt-2 border-t border-line">
              <button
                type="button"
                onClick={() => setConflict(null)}
                className="rounded-xl px-3.5 py-2 text-xs font-medium text-tx-muted hover:bg-hover hover:text-tx-primary transition"
              >
                {t('import.conflict.backButton')}
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleResolveCopy}
                  disabled={isSaved}
                  className="flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3.5 py-2 text-xs font-semibold text-sky-600 dark:text-sky-300 hover:bg-sky-500/20 active:scale-95 transition disabled:opacity-50"
                >
                  {isSaved && savedActionText === 'copy' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                      <span>{t('collections.save.savedBadge')}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>{t('collections.save.saveCopyTitle')}</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleResolveReplace}
                  disabled={isSaved}
                  className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-600 to-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-amber-600/20 hover:from-amber-500 hover:to-rose-500 active:scale-95 transition disabled:opacity-50"
                >
                  {isSaved && savedActionText === 'replaced' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-white" />
                      <span>{t('collections.save.replacedBadge')}</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>{t('collections.save.replaceTitle')}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* Normal Form Body */
          <>
            <div className="mt-4 space-y-4">
              {!canWriteScope && (
                <div className="flex items-center gap-2 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-400">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{t('collections.save.readOnlyScopeBanner')}</span>
                </div>
              )}

              {/* Request Name */}
              <div>
                <label className="block text-xs font-semibold text-tx-secondary mb-1.5">
                  {t('collections.save.requestNameLabel')}
                </label>
                <input
                  type="text"
                  value={requestName}
                  onChange={(e) => setRequestName(e.target.value)}
                  placeholder={t('collections.save.requestNamePlaceholder')}
                  className="w-full rounded-xl border border-line bg-card p-2.5 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none"
                />
              </div>

              {/* Collection Picker / Create new */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-tx-secondary">
                    {t('collections.save.collectionLabel')}
                  </label>
                  {canWriteScope && collections.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setIsCreatingCollection(!isCreatingCollection)}
                      className="text-[11px] text-sky-500 dark:text-sky-400 hover:text-sky-600 dark:hover:text-sky-300 transition flex items-center gap-1"
                    >
                      {isCreatingCollection
                        ? t('collections.duplicateItem.selectExisting')
                        : t('collections.save.newCollectionToggle')}
                    </button>
                  )}
                </div>

                {isCreatingCollection ? (
                  <div className="relative">
                    <input
                      type="text"
                      value={newCollectionName}
                      onChange={(e) => setNewCollectionName(e.target.value)}
                      placeholder={t('collections.duplicateItem.newCollectionPlaceholder')}
                      autoFocus
                      className="w-full rounded-xl border border-line bg-card p-2.5 text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                ) : (
                  <select
                    value={selectedCollectionId}
                    onChange={(e) => {
                      setSelectedCollectionId(e.target.value);
                      setSelectedFolderId('');
                    }}
                    disabled={!canWriteScope}
                    className="w-full rounded-xl border border-line bg-card p-2.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {collections.map((col) => {
                      const isWritable = canModifyCollection(col.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role);
                      return (
                        <option key={col.id} value={col.id} disabled={!isWritable} className="bg-card text-tx-primary">
                          {col.name}{' '}
                          {isWritable
                            ? t('collections.save.colItemsCount', { count: (col.items || []).length })
                            : t('collections.duplicateItem.readOnlyTag')}
                        </option>
                      );
                    })}
                  </select>
                )}
              </div>

              {/* Folder Selection (if existing collection selected and has folders) */}
              {!isCreatingCollection && folders.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-tx-secondary mb-1.5">
                    {t('collections.save.targetFolderOptional')}
                  </label>
                  <select
                    value={selectedFolderId}
                    onChange={(e) => setSelectedFolderId(e.target.value)}
                    className="w-full rounded-xl border border-line bg-card p-2.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none cursor-pointer"
                  >
                    <option value="">{t('collections.save.rootNoFolderOption')}</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id} className="bg-card text-tx-primary">
                        📁 {f.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {errorMsg && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-500/20 bg-rose-500/10 p-3 text-xs text-rose-500 dark:text-rose-400">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl px-4 py-2 text-xs font-medium text-tx-muted hover:bg-hover hover:text-tx-primary transition"
              >
                {t('common.actions.cancel')}
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={!canWriteScope || (isCreatingCollection && !newCollectionName.trim()) || (!isCreatingCollection && !selectedCollectionId)}
                className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-5 py-2 text-xs font-semibold text-white shadow-lg shadow-sky-500/20 hover:from-sky-400 hover:to-blue-500 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed transition"
              >
                {isSaved ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-white" />
                    <span>{t('collections.save.savedBadge')}</span>
                  </>
                ) : (
                  <>
                    <Bookmark className="h-3.5 w-3.5" />
                    <span>{isSaveAs ? t('collections.save.saveCopyTitle') : t('collections.save.saveToCollectionButton')}</span>
                  </>
                )}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
