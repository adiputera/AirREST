/**
 * Consolidated modal host for Sidebar confirmations, moves, permissions,
 * duplicates, import/export, mode selection, and cloud authentication dialogs.
 *
 * @author Yusuf F. Adiputera
 */

import React from 'react';
import { t } from '../../i18n';
import { tRich } from '../../i18n/rich';
import type { Collection, CollectionItem, SavedChain } from '../../types/api';
import { ConfirmModal } from '../ConfirmModal';
import { MoveCollectionModal } from '../MoveCollectionModal';
import { CollectionPermissionModal } from '../CollectionPermissionModal';
import { MoveRequestModal } from '../MoveRequestModal';
import { MoveFolderModal } from '../MoveFolderModal';
import { DuplicateCollectionModal } from '../DuplicateCollectionModal';
import { DuplicateItemModal } from '../DuplicateItemModal';
import { ImportModal } from '../ImportModal';
import { ExportModal, type ExportModalTarget } from '../ExportModal';
import { ModeSelectorModal } from '../ModeSelectorModal';
import { CloudAuthModal } from '../CloudAuthModal';

/**
 * Props for `SidebarModals`.
 */
export interface SidebarModalsProps {
  isOfflineOnly: boolean;
  offlineEnabled: boolean;
  collectionToDelete: Collection | null;
  setCollectionToDelete: (col: Collection | null) => void;
  isDeletingCollection: boolean;
  collectionActionError: string | null;
  onConfirmDeleteCollection: () => void;
  chainToDelete: SavedChain | null;
  setChainToDelete: (chain: SavedChain | null) => void;
  onConfirmDeleteChain: () => void;
  showClearHistoryConfirm: boolean;
  setShowClearHistoryConfirm: (open: boolean) => void;
  onConfirmClearHistory: () => void;
  itemToDelete: { collectionId: string; itemId: string; name: string; type: 'folder' | 'request' } | null;
  setItemToDelete: (item: { collectionId: string; itemId: string; name: string; type: 'folder' | 'request' } | null) => void;
  onConfirmDeleteItem: () => void;
  collectionToMove: Collection | null;
  setCollectionToMove: (col: Collection | null) => void;
  collectionForPermission: Collection | null;
  setCollectionForPermission: (col: Collection | null) => void;
  requestToMove: { item: CollectionItem; collectionId: string } | null;
  setRequestToMove: (val: { item: CollectionItem; collectionId: string } | null) => void;
  folderToMove: { item: CollectionItem; collectionId: string } | null;
  setFolderToMove: (val: { item: CollectionItem; collectionId: string } | null) => void;
  collectionToDuplicate: { collection: Collection; trigger?: HTMLElement | null } | null;
  setCollectionToDuplicate: (val: { collection: Collection; trigger?: HTMLElement | null } | null) => void;
  itemToDuplicate: { item: CollectionItem; collectionId: string; trigger?: HTMLElement | null } | null;
  setItemToDuplicate: (val: { item: CollectionItem; collectionId: string; trigger?: HTMLElement | null } | null) => void;
  isImportOpen: boolean;
  setIsImportOpen: (open: boolean) => void;
  exportModalTarget: ExportModalTarget | null;
  setExportModalTarget: (target: ExportModalTarget | null) => void;
  exampleToDelete: { collectionId: string; itemId: string; exampleId: string; name: string } | null;
  setExampleToDelete: (val: { collectionId: string; itemId: string; exampleId: string; name: string } | null) => void;
  onConfirmDeleteExample: () => Promise<void> | void;
  isModeSelectorOpen: boolean;
  setIsModeSelectorOpen: (open: boolean) => void;
  isCloudAuthOpen: boolean;
  setIsCloudAuthOpen: (open: boolean) => void;
}

/**
 * Renders all dialogs and confirmation modals owned by the Sidebar component.
 *
 * @param props Visibility flags, targets, and confirmation callbacks.
 * @return Fragment containing all sidebar modals.
 */
export const SidebarModals: React.FC<SidebarModalsProps> = ({
  isOfflineOnly,
  offlineEnabled,
  collectionToDelete,
  setCollectionToDelete,
  isDeletingCollection,
  collectionActionError,
  onConfirmDeleteCollection,
  chainToDelete,
  setChainToDelete,
  onConfirmDeleteChain,
  showClearHistoryConfirm,
  setShowClearHistoryConfirm,
  onConfirmClearHistory,
  itemToDelete,
  setItemToDelete,
  onConfirmDeleteItem,
  collectionToMove,
  setCollectionToMove,
  collectionForPermission,
  setCollectionForPermission,
  requestToMove,
  setRequestToMove,
  folderToMove,
  setFolderToMove,
  collectionToDuplicate,
  setCollectionToDuplicate,
  itemToDuplicate,
  setItemToDuplicate,
  isImportOpen,
  setIsImportOpen,
  exportModalTarget,
  setExportModalTarget,
  exampleToDelete,
  setExampleToDelete,
  onConfirmDeleteExample,
  isModeSelectorOpen,
  setIsModeSelectorOpen,
  isCloudAuthOpen,
  setIsCloudAuthOpen,
}) => {
  return (
    <>
      <ConfirmModal
        isOpen={!!collectionToDelete}
        onClose={() => {
          if (!isDeletingCollection) setCollectionToDelete(null);
        }}
        onConfirm={onConfirmDeleteCollection}
        title={t('sidebar.confirm.deleteCollectionTitle')}
        message={
          <span>
            {tRich('sidebar.confirm.deleteCollectionMessage', { name: collectionToDelete?.name || '' }, {
              strong: (chunks) => <strong className="text-tx-primary">{chunks}</strong>,
            })}
            {collectionActionError && <span className="mt-2 block text-rose-500 dark:text-rose-300">{collectionActionError}</span>}
          </span>
        }
        confirmText={t('sidebar.confirm.deleteCollectionTitle')}
        variant="danger"
        isLoading={isDeletingCollection}
      />

      <ConfirmModal
        isOpen={!!chainToDelete}
        onClose={() => setChainToDelete(null)}
        onConfirm={onConfirmDeleteChain}
        title={t('sidebar.confirm.deleteChainTitle')}
        message={
          <span>
            {tRich('sidebar.confirm.deleteChainMessage', { name: chainToDelete?.name || '' }, {
              strong: (chunks) => <strong className="text-tx-primary">{chunks}</strong>,
            })}
          </span>
        }
        confirmText={t('sidebar.confirm.deleteChainConfirm')}
        variant="danger"
      />

      <ConfirmModal
        isOpen={showClearHistoryConfirm}
        onClose={() => setShowClearHistoryConfirm(false)}
        onConfirm={onConfirmClearHistory}
        title={t('sidebar.confirm.clearHistoryTitle')}
        message={t('sidebar.confirm.clearHistoryMessage')}
        confirmText={t('sidebar.confirm.clearHistoryConfirm')}
        variant="danger"
      />

      <ConfirmModal
        isOpen={!!itemToDelete}
        onClose={() => setItemToDelete(null)}
        onConfirm={onConfirmDeleteItem}
        title={
          itemToDelete?.type === 'folder'
            ? t('sidebar.confirm.deleteFolderTitle')
            : t('sidebar.confirm.removeRequestTitle')
        }
        message={
          <span>
            {tRich(
              itemToDelete?.type === 'folder'
                ? 'sidebar.confirm.deleteFolderMessage'
                : 'sidebar.confirm.removeRequestMessage',
              { name: itemToDelete?.name || '' },
              {
                strong: (chunks) => <strong className="text-tx-primary">{chunks}</strong>,
              },
            )}
          </span>
        }
        confirmText={
          itemToDelete?.type === 'folder'
            ? t('sidebar.confirm.deleteFolderTitle')
            : t('sidebar.confirm.removeRequestTitle')
        }
        variant="danger"
      />

      <MoveCollectionModal
        isOpen={!!collectionToMove}
        onClose={() => setCollectionToMove(null)}
        collection={collectionToMove}
      />

      <CollectionPermissionModal
        isOpen={!!collectionForPermission}
        onClose={() => setCollectionForPermission(null)}
        collection={collectionForPermission}
      />

      <MoveRequestModal
        isOpen={!!requestToMove}
        onClose={() => setRequestToMove(null)}
        item={requestToMove?.item || null}
        sourceCollectionId={requestToMove?.collectionId || ''}
      />

      <MoveFolderModal
        isOpen={!!folderToMove}
        onClose={() => setFolderToMove(null)}
        item={folderToMove?.item || null}
        sourceCollectionId={folderToMove?.collectionId || ''}
      />

      <DuplicateCollectionModal
        isOpen={!!collectionToDuplicate}
        onClose={() => setCollectionToDuplicate(null)}
        collection={collectionToDuplicate?.collection || null}
        returnFocusTo={collectionToDuplicate?.trigger}
      />

      <DuplicateItemModal
        isOpen={!!itemToDuplicate}
        onClose={() => setItemToDuplicate(null)}
        item={itemToDuplicate?.item || null}
        sourceCollectionId={itemToDuplicate?.collectionId || ''}
        returnFocusTo={itemToDuplicate?.trigger}
      />

      <ImportModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
      />

      <ExportModal
        isOpen={Boolean(exportModalTarget)}
        onClose={() => setExportModalTarget(null)}
        target={exportModalTarget}
      />

      <ConfirmModal
        isOpen={!!exampleToDelete}
        onClose={() => setExampleToDelete(null)}
        onConfirm={() => void onConfirmDeleteExample()}
        title={t('sidebar.confirm.deleteExampleTitle')}
        message={
          exampleToDelete
            ? t('sidebar.confirm.deleteExampleMessage', { name: exampleToDelete.name })
            : ''
        }
        confirmText={t('sidebar.confirm.deleteButton')}
      />

      {!isOfflineOnly && (
        <>
          {offlineEnabled && (
            <ModeSelectorModal
              isOpen={isModeSelectorOpen}
              onClose={() => setIsModeSelectorOpen(false)}
              onSelectCloud={() => setIsCloudAuthOpen(true)}
            />
          )}
          <CloudAuthModal
            isOpen={isCloudAuthOpen}
            onClose={() => setIsCloudAuthOpen(false)}
          />
        </>
      )}
    </>
  );
};
