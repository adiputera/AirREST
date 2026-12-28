/**
 * Hook encapsulating sidebar collection/folder expand-collapse orchestration,
 * unpruned item lookup, export preparation, and runner launch handlers.
 *
 * @author Yusuf F. Adiputera
 */

import React from 'react';
import { t } from '../../i18n';
import type { Collection, CollectionItem, FeaturePolicy, RunnerMode } from '../../types/api';
import type { PlatformAdapter } from '../../types/platform';
import type { ExportModalTarget } from '../ExportModal';
import { getDisplayExampleSummaries, hasUnloadedCollectionExamples } from '../../lib/examples';
import {
  buildCollectionPerformanceLaunchConfig,
  buildFolderPerformanceLaunchConfig,
} from '../../lib/perfLaunch';
import { resolveEffectiveFolderAuth } from '../../lib/authHeaders';
import { getAllFolderIds, getAllFolderIdsInCollection } from './sidebarUtils';

/**
 * Finds an unpruned collection item recursively by identifier.
 *
 * @param items Item tree to search.
 * @param itemId Target item identifier.
 * @return Matching CollectionItem or null.
 */
export function findUnprunedCollectionItem(
  items: CollectionItem[],
  itemId: string,
): CollectionItem | null {
  for (const it of items) {
    if (it.id === itemId) return it;
    if (it.type === 'folder' && it.items) {
      const found = findUnprunedCollectionItem(it.items, itemId);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Parameters required by `useSidebarCollectionActions`.
 */
export interface UseSidebarCollectionActionsParams {
  collections: Collection[];
  workspaceMode: 'offline' | 'cloud';
  trimmedQuery: string;
  collapsedCollections: Record<string, boolean>;
  setCollapsedCollections: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  openFolders: Record<string, boolean>;
  setOpenFolders: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  expandedExampleItems: Record<string, boolean>;
  setExpandedExampleItems: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  setCollectionActionError: (err: string | null) => void;
  setExportModalTarget: (target: ExportModalTarget | null) => void;
  runtimeAdapter: PlatformAdapter | null | undefined;
  refreshFeaturePolicy: (force?: boolean) => Promise<FeaturePolicy | null>;
  loadCollectionDetails: (id: string) => Promise<{ success: boolean; collection?: Collection; error?: string }>;
  hydrateCollectionExamples: (id: string, opts?: { includeBody?: boolean }) => Promise<{ success: boolean; collection?: Collection; error?: string }>;
  loadItemExamples: (colId: string, itemId: string) => Promise<unknown> | void;
  openPerformanceTestTab: (config: ReturnType<typeof buildCollectionPerformanceLaunchConfig>) => void;
  onClose?: () => void;
}

/**
 * Provides tree toggle, export, and runner-launch callbacks for sidebar collections and folders.
 *
 * @param params Collections state, tree state setters, and store action dependencies.
 * @return Collection/folder lookup, expand/collapse, export, and runner handlers.
 */
export function useSidebarCollectionActions({
  collections,
  workspaceMode,
  trimmedQuery,
  collapsedCollections,
  setCollapsedCollections,
  openFolders,
  setOpenFolders,
  expandedExampleItems,
  setExpandedExampleItems,
  setCollectionActionError,
  setExportModalTarget,
  runtimeAdapter,
  refreshFeaturePolicy,
  loadCollectionDetails,
  hydrateCollectionExamples,
  loadItemExamples,
  openPerformanceTestTab,
  onClose,
}: UseSidebarCollectionActionsParams) {
  const resolveUnprunedCollection = (colId: string, fallback: Collection): Collection =>
    (collections || []).find((c) => c.id === colId) || fallback;

  const resolveUnprunedItem = (colId: string, fallback: CollectionItem): CollectionItem => {
    const fullCol = (collections || []).find((c) => c.id === colId);
    if (!fullCol) return fallback;
    return findUnprunedCollectionItem(fullCol.items || [], fallback.id) || fallback;
  };

  const handleToggleFolder = (folderId: string, currentItem: CollectionItem) => {
    const isCurrentlyOpen = !!openFolders[folderId];
    if (isCurrentlyOpen) {
      const descendantIds = getAllFolderIds(currentItem);
      setOpenFolders((prev) => {
        const next = { ...prev };
        for (const id of descendantIds) {
          delete next[id];
        }
        return next;
      });
    } else {
      setOpenFolders((prev) => ({ ...prev, [folderId]: true }));
    }
  };

  const handleOpenFolder = (folderId: string) => {
    setOpenFolders((prev) => ({ ...prev, [folderId]: true }));
  };

  const handleToggleExampleItem = (colId: string, item: CollectionItem) => {
    const isCurrentlyOpen = !!expandedExampleItems[item.id];
    setExpandedExampleItems((prev) => ({ ...prev, [item.id]: !isCurrentlyOpen }));
    if (
      !isCurrentlyOpen &&
      workspaceMode === 'cloud' &&
      (item.exampleSummariesTruncated || (item.examplesLoaded === false && getDisplayExampleSummaries(item).length === 0))
    ) {
      void loadItemExamples(colId, item.id);
    }
  };

  const handleExpandAllInFolder = (item: CollectionItem) => {
    const ids = getAllFolderIds(item);
    setOpenFolders((prev) => {
      const next = { ...prev };
      for (const id of ids) next[id] = true;
      return next;
    });
  };

  const handleCollapseAllInFolder = (item: CollectionItem) => {
    const subfolderIds = (item.items || []).flatMap((child) => getAllFolderIds(child));
    setOpenFolders((prev) => {
      const next = { ...prev };
      if (subfolderIds.length > 0) {
        next[item.id] = true;
        for (const id of subfolderIds) delete next[id];
      } else {
        delete next[item.id];
      }
      return next;
    });
  };

  const toggleCollectionCollapse = (col: Collection) => {
    const isCurrentlyCollapsed = !trimmedQuery && collapsedCollections[col.id] !== false;
    if (!isCurrentlyCollapsed) {
      const folderIds = getAllFolderIdsInCollection(col);
      setOpenFolders((prev) => {
        const next = { ...prev };
        for (const id of folderIds) delete next[id];
        return next;
      });
      setCollapsedCollections((prev) => ({ ...prev, [col.id]: true }));
    } else {
      setCollapsedCollections((prev) => ({ ...prev, [col.id]: false }));
    }
  };

  const handleExpandAllInCollection = (col: Collection) => {
    const folderIds = getAllFolderIdsInCollection(col);
    setOpenFolders((prev) => {
      const next = { ...prev };
      for (const id of folderIds) next[id] = true;
      return next;
    });
    setCollapsedCollections((prev) => ({ ...prev, [col.id]: false }));
  };

  const handleCollapseAllInCollection = (col: Collection) => {
    const folderIds = getAllFolderIdsInCollection(col);
    setOpenFolders((prev) => {
      const next = { ...prev };
      for (const id of folderIds) delete next[id];
      return next;
    });
    setCollapsedCollections((prev) => ({ ...prev, [col.id]: false }));
  };

  const handleExportCollection = async (e: React.MouseEvent, col: Collection) => {
    e.stopPropagation();
    try {
      if (workspaceMode === 'cloud') {
        const policy = await refreshFeaturePolicy(true);
        if (!policy?.flags['collection.export']) {
          setCollectionActionError(
            policy
              ? t('sidebar.policy.exportCollectionDisabled')
              : t('sidebar.policy.exportCollectionUnverified'),
          );
          return;
        }
      }
      let exportTarget = resolveUnprunedCollection(col.id, col);
      if (exportTarget.isPartial) {
        if (workspaceMode === 'cloud') {
          const detailResult = await loadCollectionDetails(exportTarget.id);
          if (!detailResult.success || !detailResult.collection) {
            setCollectionActionError(detailResult.error || t('sidebar.errors.exportColDetailsFailed'));
            return;
          }
          exportTarget = detailResult.collection;
        } else {
          setCollectionActionError(t('sidebar.errors.exportColPartial'));
          return;
        }
      }
      if (workspaceMode === 'cloud' && hasUnloadedCollectionExamples(exportTarget)) {
        const hydrated = await hydrateCollectionExamples(exportTarget.id, { includeBody: true });
        if (!hydrated.success || !hydrated.collection) {
          setCollectionActionError(hydrated.error || t('sidebar.errors.exportColExamplesFailed'));
          return;
        }
        exportTarget = hydrated.collection;
      }
      setExportModalTarget({ kind: 'collection', collection: exportTarget });
    } catch (err) {
      console.error('Failed to export collection', err);
      setCollectionActionError(err instanceof Error ? err.message : t('sidebar.errors.exportColFailed'));
    }
  };

  const handleExportItem = async (item: CollectionItem, collectionId: string) => {
    try {
      if (workspaceMode === 'cloud') {
        const policy = await refreshFeaturePolicy(true);
        if (!policy?.flags['collection.export']) {
          setCollectionActionError(
            policy
              ? t('sidebar.policy.exportCollectionDisabled')
              : t('sidebar.policy.exportCollectionUnverified'),
          );
          return;
        }
      }
      const fallbackCol = collections.find((c) => c.id === collectionId);
      let exportCol = fallbackCol ? resolveUnprunedCollection(collectionId, fallbackCol) : undefined;
      if (exportCol?.isPartial) {
        if (workspaceMode === 'cloud') {
          const detailResult = await loadCollectionDetails(exportCol.id);
          if (!detailResult.success || !detailResult.collection) {
            setCollectionActionError(detailResult.error || t('sidebar.errors.exportItemDetailsFailed'));
            return;
          }
          exportCol = detailResult.collection;
        } else {
          setCollectionActionError(t('sidebar.errors.exportItemPartial'));
          return;
        }
      }
      const resolvedItem =
        (exportCol ? findUnprunedCollectionItem(exportCol.items || [], item.id) : undefined) ||
        resolveUnprunedItem(collectionId, item);
      if (resolvedItem.type === 'folder') {
        setExportModalTarget({ kind: 'folder', folder: resolvedItem, collection: exportCol });
      } else if (resolvedItem.request) {
        setExportModalTarget({ kind: 'request', request: resolvedItem.request, itemName: resolvedItem.name });
      }
    } catch (err) {
      console.error('Failed to prepare item export', err);
      setCollectionActionError(err instanceof Error ? err.message : t('sidebar.errors.exportItemFailed'));
    }
  };

  const handleRunPerformanceCollection = async (
    e: React.MouseEvent,
    col: Collection,
    runnerMode: RunnerMode = 'performance',
  ) => {
    e.stopPropagation();
    try {
      let targetCol = resolveUnprunedCollection(col.id, col);
      if (targetCol.isPartial && workspaceMode === 'cloud') {
        const detailResult = await loadCollectionDetails(targetCol.id);
        if (!detailResult.success || !detailResult.collection) {
          setCollectionActionError(detailResult.error || t('sidebar.errors.runnerDetailsFailed'));
          return;
        }
        targetCol = detailResult.collection;
      }
      const config = buildCollectionPerformanceLaunchConfig(targetCol, runtimeAdapter?.platformId, runnerMode);
      if (config.items.length === 0) {
        setCollectionActionError(t('sidebar.errors.collectionNoRequests'));
        return;
      }
      openPerformanceTestTab(config);
      onClose?.();
    } catch (err) {
      setCollectionActionError(err instanceof Error ? err.message : t('sidebar.errors.openColRunnerFailed'));
    }
  };

  const handleRunPerformanceFolder = async (
    folder: CollectionItem,
    collectionId: string,
    runnerMode: RunnerMode = 'performance',
  ) => {
    try {
      let fullCol = (collections || []).find((c) => c.id === collectionId);
      if (fullCol?.isPartial && workspaceMode === 'cloud') {
        const detailResult = await loadCollectionDetails(fullCol.id);
        if (detailResult.success && detailResult.collection) {
          fullCol = detailResult.collection;
        }
      }
      const targetFolder = fullCol
        ? findUnprunedCollectionItem(fullCol.items || [], folder.id) || folder
        : folder;
      const folderInheritedAuth = fullCol
        ? resolveEffectiveFolderAuth(targetFolder, fullCol).effectiveAuth
        : undefined;
      const config = buildFolderPerformanceLaunchConfig(
        collectionId,
        targetFolder,
        runtimeAdapter?.platformId,
        runnerMode,
        folderInheritedAuth,
      );
      if (config.items.length === 0) {
        setCollectionActionError(t('sidebar.errors.folderNoRequests'));
        return;
      }
      openPerformanceTestTab(config);
      onClose?.();
    } catch (err) {
      setCollectionActionError(err instanceof Error ? err.message : t('sidebar.errors.openFolderRunnerFailed'));
    }
  };

  return {
    resolveUnprunedCollection,
    resolveUnprunedItem,
    handleToggleFolder,
    handleOpenFolder,
    handleToggleExampleItem,
    handleExpandAllInFolder,
    handleCollapseAllInFolder,
    toggleCollectionCollapse,
    handleExpandAllInCollection,
    handleCollapseAllInCollection,
    handleExportCollection,
    handleExportItem,
    handleRunPerformanceCollection,
    handleRunPerformanceFolder,
  };
}
