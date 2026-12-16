import React, { useState, useEffect, useRef, useLayoutEffect } from 'react';
import { useBackHandler } from '../lib/backNavigation';
import {
  Folder,
  FolderOpen,
  Clock,
  Trash2,
  ChevronRight,
  ChevronDown,
  Search,
  FileCode,
  FolderPlus,
  Layers,
  Download,
  FolderInput,
  Upload,
  ChevronsUpDown,
  ChevronsDownUp,
  MoreVertical,
  Pencil,
  Check,
  X,
  Lock,
  Shield,
  AlertTriangle,
  GripVertical,
  Copy,
  Flame,
  Link2,
  Play,
  Plus,
  Settings,
} from 'lucide-react';
import { useApiStore } from '../store/useApiStore';
import { CollectionItem, Collection, RunnerMode, SavedChain } from '../types/api';
import { ExportModal, ExportModalTarget } from './ExportModal';
import {
  getDisplayExampleSummaries,
  hasUnloadedCollectionExamples,
  makeCollectionTabId,
} from '../lib/examples';
import { ConfirmModal } from './ConfirmModal';
import { MoveCollectionModal } from './MoveCollectionModal';
import { CollectionPermissionModal } from './CollectionPermissionModal';
import { MoveRequestModal } from './MoveRequestModal';
import { MoveFolderModal } from './MoveFolderModal';
import { DuplicateCollectionModal } from './DuplicateCollectionModal';
import { DuplicateItemModal } from './DuplicateItemModal';
import { PendingDuplicateRecovery } from './PendingDuplicateRecovery';
import { ImportModal } from './ImportModal';
import { findRequestAncestorIds } from '../lib/treeHelper';
import {
  buildCollectionPerformanceLaunchConfig,
  buildFolderPerformanceLaunchConfig,
  buildSavedChainLaunchConfig,
  createDefaultChainedRunnerConfig,
} from '../lib/perfLaunch';
import { resolveEffectiveFolderAuth } from '../lib/authHeaders';
import { buildPerfScopeKey } from '../lib/perfStorage';
import { exportSavedChainJson, parseImportedChainJson } from '../lib/chainStorage';
import { canModifyCollection, hasScopePermission } from '../lib/jwt';

import { ScopeSwitcher } from './ScopeSwitcher';
import { UserMenu } from './UserMenu';
import { MobileThemeSegmentedControl } from './ThemeToggle';
import { ModeSelectorModal } from './ModeSelectorModal';
import { CloudAuthModal } from './CloudAuthModal';
import { usePlatformAdapter, useProductPolicy } from '../context';

import {
  calculateOpenUpward,
  filterCollectionItems,
  getAllFolderIds,
  getAllFolderIdsInCollection,
  type DraggedItemState,
} from './sidebar/sidebarUtils';
import { FolderItem } from './sidebar/FolderItem';
import { ChainsPanel } from './sidebar/ChainsPanel';
import { HistoryPanel } from './sidebar/HistoryPanel';
import { t } from '../i18n';
import { tRich } from '../i18n/rich';
export { calculateOpenUpward, type DraggedItemState };

export const DEFAULT_SIDEBAR_WIDTH = 288;
export const MIN_SIDEBAR_WIDTH = 220;
export const MAX_SIDEBAR_WIDTH = 800;

export function clampSidebarWidth(
  width: number,
  winWidth = typeof window !== 'undefined' ? window.innerWidth : 1200
): number {
  const maxAllowed = Math.min(MAX_SIDEBAR_WIDTH, Math.max(380, Math.floor(winWidth * 0.55)));
  return Math.max(MIN_SIDEBAR_WIDTH, Math.min(maxAllowed, Math.round(width)));
}


export interface SidebarProps {
  onClose?: () => void;
  onOpenSettings?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ onClose, onOpenSettings }) => {
  const runtimeAdapter = usePlatformAdapter();
  const productPolicy = useProductPolicy();
  const isOfflineOnly = !productPolicy.workspace.cloud;
  const requestDefaults = useApiStore((state) => state.requestDefaults);
  const isGlobalSslBypassed = Boolean(
    runtimeAdapter?.capabilities?.supportsIgnoreSslErrors && requestDefaults?.ignoreSslErrors
  );
  const sidebarTab = useApiStore((state) => state.sidebarTab);
  const setSidebarTab = useApiStore((state) => state.setSidebarTab);
  const collections = useApiStore((state) => state.collections);
  const history = useApiStore((state) => state.history);
  const activeTabId = useApiStore((state) => state.activeTabId);
  const activeOfflineWorkspaceId = useApiStore((state) => state.activeOfflineWorkspaceId);
  const deleteCollection = useApiStore((state) => state.deleteCollection);
  const renameCollection = useApiStore((state) => state.renameCollection);
  const createCollection = useApiStore((state) => state.createCollection);
  const createFolder = useApiStore((state) => state.createFolder);
  const createRequestInCollection = useApiStore((state) => state.createRequestInCollection);
  const deleteCollectionItem = useApiStore((state) => state.deleteCollectionItem);
  const clearHistory = useApiStore((state) => state.clearHistory);
  const openRequestInTab = useApiStore((state) => state.openRequestInTab);
  const workspaceMode = useApiStore((state) => state.workspaceMode);
  const cloudConfig = useApiStore((state) => state.cloudConfig);
  const featurePolicy = useApiStore((state) => state.featurePolicy);
  const featurePolicyStatus = useApiStore((state) => state.featurePolicyStatus);
  const refreshFeaturePolicy = useApiStore((state) => state.refreshFeaturePolicy);
  const pullCloudDelta = useApiStore((state) => state.pullCloudDelta);
  const loadCollectionDetails = useApiStore((state) => state.loadCollectionDetails);
  const selectedExample = useApiStore((state) => state.selectedExample);
  const selectSavedExample = useApiStore((state) => state.selectSavedExample);
  const openCollectionTab = useApiStore((state) => state.openCollectionTab);
  const openFolderTab = useApiStore((state) => state.openFolderTab);
  const selectedContainerTabId = useApiStore((state) => state.selectedContainerTabId);
  const loadItemExamples = useApiStore((state) => state.loadItemExamples);
  const hydrateCollectionExamples = useApiStore((state) => state.hydrateCollectionExamples);
  const renameSavedExample = useApiStore((state) => state.renameSavedExample);
  const deleteSavedExample = useApiStore((state) => state.deleteSavedExample);
  const openPerformanceTestTab = useApiStore((state) => state.openPerformanceTestTab);
  const savedChains = useApiStore((state) => state.savedChains);
  const refreshSavedChains = useApiStore((state) => state.refreshSavedChains);
  const upsertSavedChain = useApiStore((state) => state.upsertSavedChain);
  const removeSavedChain = useApiStore((state) => state.removeSavedChain);
  const duplicateSavedChain = useApiStore((state) => state.duplicateSavedChain);
  const syncStatus = useApiStore((state) => state.syncStatus);
  const lastDuplicateReveal = useApiStore((state) => state.lastDuplicateReveal);

  const canWriteScope = hasScopePermission(cloudConfig.activeScope, 'collection:write', workspaceMode, cloudConfig.user?.role);
  const canMoveScope = hasScopePermission(cloudConfig.activeScope, 'collection:move', workspaceMode, cloudConfig.user?.role);
  const canDeleteScope = hasScopePermission(cloudConfig.activeScope, 'collection:delete', workspaceMode, cloudConfig.user?.role);
  const isCloudPolicyReady = workspaceMode !== 'cloud' || featurePolicyStatus === 'ready';
  const policyUnavailableReason =
    featurePolicyStatus === 'loading'
      ? t('sidebar.policy.checking')
      : t('sidebar.policy.unavailable');
  const isMoveEnabled = workspaceMode !== 'cloud' || (isCloudPolicyReady && featurePolicy?.flags['collection.move'] === true);
  const isDeleteEnabled = workspaceMode !== 'cloud' || (isCloudPolicyReady && featurePolicy?.flags['collection.delete'] === true);
  const isExportEnabled = workspaceMode !== 'cloud' || (isCloudPolicyReady && featurePolicy?.flags['collection.export'] === true);
  const moveDisabledReason = isCloudPolicyReady ? t('sidebar.policy.moveDisabled') : policyUnavailableReason;
  const deleteDisabledReason = isCloudPolicyReady ? t('sidebar.policy.deleteDisabled') : policyUnavailableReason;
  const exportDisabledReason = isCloudPolicyReady ? t('sidebar.policy.exportDisabled') : policyUnavailableReason;
  const isProjectReadOnly = workspaceMode === 'cloud' && cloudConfig.activeScope?.type === 'project' && !canWriteScope;
  const isProjectScope = workspaceMode === 'cloud' && cloudConfig.activeScope?.type === 'project';
  const isProjectAdmin = hasScopePermission(cloudConfig.activeScope, '*', workspaceMode, cloudConfig.user?.role);
  const isProjectMaintainer = hasScopePermission(cloudConfig.activeScope, 'collection:delete', workspaceMode, cloudConfig.user?.role);
  const canManageCollectionPermission = isProjectScope && (isProjectAdmin || isProjectMaintainer);

  const [searchQuery, setSearchQuery] = useState('');
  const [isCreatingCol, setIsCreatingCol] = useState(false);
  const [newColTitle, setNewColTitle] = useState('');
  const [editingColId, setEditingColId] = useState<string | null>(null);
  const [editingColName, setEditingColName] = useState('');
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isModeSelectorOpen, setIsModeSelectorOpen] = useState(false);
  const [isCloudAuthOpen, setIsCloudAuthOpen] = useState(false);
  const [collectionToDelete, setCollectionToDelete] = useState<Collection | null>(null);
  const [collectionToMove, setCollectionToMove] = useState<Collection | null>(null);
  const [collectionToDuplicate, setCollectionToDuplicate] = useState<{
    collection: Collection;
    trigger?: HTMLElement | null;
  } | null>(null);
  const [collectionForPermission, setCollectionForPermission] = useState<Collection | null>(null);
  const [collectionActionError, setCollectionActionError] = useState<string | null>(null);
  const [isDeletingCollection, setIsDeletingCollection] = useState(false);
  const [showClearHistoryConfirm, setShowClearHistoryConfirm] = useState(false);
  const [isCreatingChain, setIsCreatingChain] = useState(false);
  const [newChainTitle, setNewChainTitle] = useState('');
  const [editingChainId, setEditingChainId] = useState<string | null>(null);
  const [editingChainName, setEditingChainName] = useState('');
  const [chainToDelete, setChainToDelete] = useState<SavedChain | null>(null);
  const [chainImportError, setChainImportError] = useState<string | null>(null);
  const chainImportInputRef = useRef<HTMLInputElement | null>(null);

  const chainScopeKey = buildPerfScopeKey({
    workspaceMode,
    activeOfflineWorkspaceId,
    cloudApiUrl: cloudConfig?.apiUrl,
    cloudUserId: cloudConfig?.user?.id,
    activeScopeType: cloudConfig?.activeScope?.type,
    activeScopeId: cloudConfig?.activeScope?.id,
  });

  useEffect(() => {
    void refreshSavedChains(chainScopeKey);
  }, [chainScopeKey, refreshSavedChains]);

  const handleCreateNewChain = async (rawName: string) => {
    const name = rawName.trim() || t('sidebar.defaults.untitledChain');
    const now = Date.now();
    const newChain: SavedChain = {
      id: `chain_${now}_${Math.random().toString(36).slice(2, 8)}`,
      name,
      version: 1,
      steps: [],
      config: createDefaultChainedRunnerConfig(),
      createdAt: now,
      updatedAt: now,
    };
    const saved = await upsertSavedChain(chainScopeKey, newChain);
    openPerformanceTestTab(buildSavedChainLaunchConfig(saved, runtimeAdapter?.platformId));
    setNewChainTitle('');
    setIsCreatingChain(false);
    onClose?.();
  };

  const handleOpenSavedChain = (chain: SavedChain) => {
    openPerformanceTestTab(buildSavedChainLaunchConfig(chain, runtimeAdapter?.platformId));
    onClose?.();
  };

  const handleExportSavedChain = async (chain: SavedChain) => {
    const content = exportSavedChainJson(chain);
    const slug = (chain.name || 'chain').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const filename = `${slug}.airrest-chain.json`;
    if (runtimeAdapter?.saveFile) {
      await runtimeAdapter.saveFile(filename, content, {
        filters: [{ name: t('sidebar.defaults.chainFileFilter'), extensions: ['json'] }],
        mimeType: 'application/json',
      });
      return;
    }
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportChainContent = async (rawText: string) => {
    setChainImportError(null);
    const parsed = parseImportedChainJson(rawText);
    if (!parsed.ok) {
      setChainImportError(parsed.error);
      return;
    }
    const saved = await upsertSavedChain(chainScopeKey, parsed.chain);
    openPerformanceTestTab(buildSavedChainLaunchConfig(saved, runtimeAdapter?.platformId));
    onClose?.();
  };

  const handleTriggerImportChain = async () => {
    setChainImportError(null);
    if (runtimeAdapter?.capabilities?.supportsNativeFileSystem && runtimeAdapter.openFile) {
      try {
        const picked = await runtimeAdapter.openFile({
          filters: [{ name: t('sidebar.defaults.chainFileFilter'), extensions: ['json'] }],
        });
        if (picked?.content) {
          await handleImportChainContent(picked.content);
        }
      } catch (err) {
        setChainImportError(err instanceof Error ? err.message : String(err));
      }
      return;
    }
    chainImportInputRef.current?.click();
  };
  const [collapsedCollections, setCollapsedCollections] = useState<Record<string, boolean>>({});
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>({});
  const [expandedExampleItems, setExpandedExampleItems] = useState<Record<string, boolean>>({});
  const [exportModalTarget, setExportModalTarget] = useState<ExportModalTarget | null>(null);
  const [exampleToDelete, setExampleToDelete] = useState<{
    collectionId: string;
    itemId: string;
    exampleId: string;
    name: string;
  } | null>(null);
  const lastRevealedPath = useRef<string | null>(null);
  const lastRevealedDuplicateRevision = useRef<number>(0);
  const workspaceKey = JSON.stringify(workspaceMode === 'offline'
    ? [workspaceMode, activeOfflineWorkspaceId]
    : [workspaceMode, cloudConfig.apiUrl, cloudConfig.user?.id,
      cloudConfig.activeScope?.type, cloudConfig.activeScope?.id]);

  useEffect(() => {
    setCollectionToMove(null);
    setRequestToMove(null);
    setFolderToMove(null);
    setExpandedExampleItems({});
    setExampleToDelete(null);
  }, [workspaceKey]);

  useEffect(() => {
    if (!selectedExample?.itemId) return;
    setExpandedExampleItems((prev) =>
      prev[selectedExample.itemId] ? prev : { ...prev, [selectedExample.itemId]: true },
    );
  }, [selectedExample?.itemId]);

  useEffect(() => {
    const [collectionId, ...folderIds] = findRequestAncestorIds(collections, activeTabId);
    const pathKey = JSON.stringify([workspaceKey, activeTabId, collectionId, folderIds]);
    // Edits and background sync must preserve manual expansion when the path is unchanged.
    if (lastRevealedPath.current === pathKey) return;
    lastRevealedPath.current = pathKey;
    setCollapsedCollections(collectionId ? { [collectionId]: false } : {});
    setOpenFolders(Object.fromEntries(folderIds.map((id) => [id, true])));
  }, [collections, activeTabId, workspaceKey]);

  useEffect(() => {
    if (!lastDuplicateReveal || lastDuplicateReveal.pathIds.length === 0) return;
    if (lastRevealedDuplicateRevision.current === lastDuplicateReveal.revision) return;
    lastRevealedDuplicateRevision.current = lastDuplicateReveal.revision;
    const [collectionId, ...folderIds] = lastDuplicateReveal.pathIds;
    if (collectionId) {
      setCollapsedCollections((prev) => ({ ...prev, [collectionId]: false }));
    }
    if (folderIds.length > 0) {
      setOpenFolders((prev) => ({
        ...prev,
        ...Object.fromEntries(folderIds.map((id) => [id, true])),
      }));
    }
  }, [lastDuplicateReveal]);

  // Desktop Sidebar drag-to-resize (persisted in localStorage)
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('airrest:sidebar_width');
      if (saved) {
        const val = parseInt(saved, 10);
        if (!isNaN(val)) return clampSidebarWidth(val);
      }
    } catch {
      // ignore
    }
    return DEFAULT_SIDEBAR_WIDTH;
  });

  const [isResizing, setIsResizing] = useState(false);
  const isResizingSidebarRef = useRef(false);
  const startSidebarXRef = useRef(0);
  const startSidebarWidthRef = useRef(DEFAULT_SIDEBAR_WIDTH);
  const latestSidebarWidthRef = useRef(sidebarWidth);
  latestSidebarWidthRef.current = sidebarWidth;

  useEffect(() => {
    const handleResize = () => {
      const desktop = window.innerWidth >= 768;
      setIsDesktop(desktop);
      if (desktop) {
        setSidebarWidth((curr) => clampSidebarWidth(curr, window.innerWidth));
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    return () => {
      document.body.style.removeProperty('user-select');
      document.body.style.removeProperty('cursor');
    };
  }, []);

  const handleStartSidebarResize = (clientX: number) => {
    isResizingSidebarRef.current = true;
    startSidebarXRef.current = clientX;
    startSidebarWidthRef.current = latestSidebarWidthRef.current;
    setIsResizing(true);

    const onMouseMove = (e: MouseEvent) => {
      if (!isResizingSidebarRef.current) return;
      const deltaX = e.clientX - startSidebarXRef.current;
      const newWidth = clampSidebarWidth(startSidebarWidthRef.current + deltaX, window.innerWidth);
      latestSidebarWidthRef.current = newWidth;
      setSidebarWidth(newWidth);
    };

    const onMouseUp = () => {
      if (!isResizingSidebarRef.current) return;
      isResizingSidebarRef.current = false;
      setIsResizing(false);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      document.body.style.removeProperty('user-select');
      document.body.style.removeProperty('cursor');
      try {
        localStorage.setItem('airrest:sidebar_width', String(latestSidebarWidthRef.current));
      } catch {
        // ignore
      }
    };

    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const handleTouchStartSidebarResize = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    isResizingSidebarRef.current = true;
    startSidebarXRef.current = touch.clientX;
    startSidebarWidthRef.current = latestSidebarWidthRef.current;
    setIsResizing(true);

    const onTouchMove = (ev: TouchEvent) => {
      if (!isResizingSidebarRef.current) return;
      const moveTouch = ev.touches[0];
      if (!moveTouch) return;
      const deltaX = moveTouch.clientX - startSidebarXRef.current;
      const newWidth = clampSidebarWidth(startSidebarWidthRef.current + deltaX, window.innerWidth);
      latestSidebarWidthRef.current = newWidth;
      setSidebarWidth(newWidth);
    };

    const onTouchEnd = () => {
      if (!isResizingSidebarRef.current) return;
      isResizingSidebarRef.current = false;
      setIsResizing(false);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      document.body.style.removeProperty('user-select');
      document.body.style.removeProperty('cursor');
      try {
        localStorage.setItem('airrest:sidebar_width', String(latestSidebarWidthRef.current));
      } catch {
        // ignore
      }
    };

    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd);
  };

  const handleConfirmRenameCol = (colId: string) => {
    const trimmed = editingColName.trim();
    if (trimmed) {
      renameCollection(colId, trimmed);
    }
    setEditingColId(null);
  };

  const [activeAddMenuColId, setActiveAddMenuColId] = useState<string | null>(null);
  useBackHandler(Boolean(activeAddMenuColId), () => setActiveAddMenuColId(null), 15);
  const [colMenuOpenUpward, setColMenuOpenUpward] = useState(false);
  const colButtonRef = useRef<HTMLButtonElement>(null);
  const colMenuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (activeAddMenuColId && colButtonRef.current && colMenuRef.current) {
      const actualHeight = colMenuRef.current.offsetHeight;
      const upward = calculateOpenUpward(colButtonRef.current, actualHeight);
      if (upward !== colMenuOpenUpward) {
        setColMenuOpenUpward(upward);
      }
    }
  }, [activeAddMenuColId, colMenuOpenUpward]);
  const [creatingFolderInCol, setCreatingFolderInCol] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [requestToMove, setRequestToMove] = useState<{
    item: CollectionItem;
    collectionId: string;
  } | null>(null);
  const [folderToMove, setFolderToMove] = useState<{
    item: CollectionItem;
    collectionId: string;
  } | null>(null);
  const [itemToDuplicate, setItemToDuplicate] = useState<{
    item: CollectionItem;
    collectionId: string;
    trigger?: HTMLElement | null;
  } | null>(null);
  const [draggedItem, setDraggedItem] = useState<DraggedItemState | null>(null);
  const reorderItem = useApiStore((state) => state.reorderItem);
  const [itemToDelete, setItemToDelete] = useState<{
    collectionId: string;
    itemId: string;
    name: string;
    type: 'folder' | 'request';
  } | null>(null);

  const trimmedQuery = searchQuery.trim().toLowerCase();

  const handleToggleFolder = (folderId: string, currentItem: CollectionItem) => {
    const isCurrentlyOpen = !!openFolders[folderId];
    if (isCurrentlyOpen) {
      // Collapsing: collapse this folder and reset descendant folders
      const descendantIds = getAllFolderIds(currentItem);
      setOpenFolders((prev) => {
        const next = { ...prev };
        for (const id of descendantIds) {
          delete next[id];
        }
        return next;
      });
    } else {
      // Expanding: 1 level only (subfolders remain collapsed by default)
      setOpenFolders((prev) => ({
        ...prev,
        [folderId]: true,
      }));
    }
  };

  const handleOpenFolder = (folderId: string) => {
    setOpenFolders((prev) => ({
      ...prev,
      [folderId]: true,
    }));
  };

  const handleToggleExampleItem = (colId: string, item: CollectionItem) => {
    const isCurrentlyOpen = !!expandedExampleItems[item.id];
    setExpandedExampleItems((prev) => ({
      ...prev,
      [item.id]: !isCurrentlyOpen,
    }));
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
      for (const id of ids) {
        next[id] = true;
      }
      return next;
    });
  };

  const handleCollapseAllInFolder = (item: CollectionItem) => {
    const subfolderIds = (item.items || []).flatMap((child) => getAllFolderIds(child));
    setOpenFolders((prev) => {
      const next = { ...prev };
      if (subfolderIds.length > 0) {
        // Keep this folder open at level 1, but collapse all nested subfolders
        next[item.id] = true;
        for (const id of subfolderIds) {
          delete next[id];
        }
      } else {
        // No subfolders, collapse this folder itself
        delete next[item.id];
      }
      return next;
    });
  };

  const toggleCollectionCollapse = (col: Collection) => {
    const isCurrentlyCollapsed = !trimmedQuery && collapsedCollections[col.id] !== false;
    if (!isCurrentlyCollapsed) {
      // Currently open -> collapsing!
      // Reset all folders in this collection so next time it expands 1 level only
      const folderIds = getAllFolderIdsInCollection(col);
      setOpenFolders((prev) => {
        const next = { ...prev };
        for (const id of folderIds) {
          delete next[id];
        }
        return next;
      });
      setCollapsedCollections((prev) => ({
        ...prev,
        [col.id]: true,
      }));
    } else {
      // Expanding! Default is 1 level only (folders inside remain collapsed)
      setCollapsedCollections((prev) => ({
        ...prev,
        [col.id]: false,
      }));
    }
  };

  const handleExpandAllInCollection = (col: Collection) => {
    const folderIds = getAllFolderIdsInCollection(col);
    setOpenFolders((prev) => {
      const next = { ...prev };
      for (const id of folderIds) {
        next[id] = true;
      }
      return next;
    });
    setCollapsedCollections((prev) => ({
      ...prev,
      [col.id]: false,
    }));
  };

  const handleCollapseAllInCollection = (col: Collection) => {
    const folderIds = getAllFolderIdsInCollection(col);
    setOpenFolders((prev) => {
      const next = { ...prev };
      for (const id of folderIds) {
        delete next[id];
      }
      return next;
    });
    // Ensure collection stays open at 1 level
    setCollapsedCollections((prev) => ({
      ...prev,
      [col.id]: false,
    }));
  };

  const queryTokens = trimmedQuery.split(/\s+/).filter(Boolean);

  const filteredCollections = !trimmedQuery
    ? (collections || [])
    : (collections || [])
        .map((col) => {
          if (!col) return null;
          const colText = `${col.name || ''} ${col.description || ''}`.toLowerCase();
          const nameMatches = queryTokens.length > 0 && queryTokens.every((token) => colText.includes(token));
          const matchedItems = filterCollectionItems(col.items || [], trimmedQuery);
          if (nameMatches || matchedItems.length > 0) {
            return {
              ...col,
              items: matchedItems.length > 0 ? matchedItems : col.items,
            };
          }
          return null;
        })
        .filter((col): col is Collection => col !== null);

  const filteredHistory = !trimmedQuery
    ? (history || [])
    : (history || []).filter((h) => {
        if (!h || !h.request) return false;
        const fullText = `${h.request.name || ''} ${h.request.method || ''} ${h.request.url || ''}`.toLowerCase();
        return queryTokens.every((token) => fullText.includes(token));
      });

  const resolveUnprunedCollection = (colId: string, fallback: Collection): Collection =>
    (collections || []).find((c) => c.id === colId) || fallback;

  const findUnprunedCollectionItem = (
    items: CollectionItem[],
    itemId: string
  ): CollectionItem | null => {
    for (const it of items) {
      if (it.id === itemId) return it;
      if (it.type === 'folder' && it.items) {
        const found = findUnprunedCollectionItem(it.items, itemId);
        if (found) return found;
      }
    }
    return null;
  };

  const resolveUnprunedItem = (
    colId: string,
    fallback: CollectionItem
  ): CollectionItem => {
    const fullCol = (collections || []).find((c) => c.id === colId);
    if (!fullCol) return fallback;
    return findUnprunedCollectionItem(fullCol.items || [], fallback.id) || fallback;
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
              : t('sidebar.policy.exportCollectionUnverified')
          );
          return;
        }
      }
      let exportTarget = resolveUnprunedCollection(col.id, col);
      if (exportTarget.isPartial) {
        if (workspaceMode === 'cloud') {
          const detailResult = await loadCollectionDetails(exportTarget.id);
          if (!detailResult.success || !detailResult.collection) {
            setCollectionActionError(
              detailResult.error || t('sidebar.errors.exportColDetailsFailed')
            );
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
          setCollectionActionError(
            hydrated.error || t('sidebar.errors.exportColExamplesFailed')
          );
          return;
        }
        exportTarget = hydrated.collection;
      }
      setExportModalTarget({ kind: 'collection', collection: exportTarget });
    } catch (err) {
      console.error('Failed to export collection', err);
      setCollectionActionError(
        err instanceof Error ? err.message : t('sidebar.errors.exportColFailed')
      );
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
              : t('sidebar.policy.exportCollectionUnverified')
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
            setCollectionActionError(
              detailResult.error || t('sidebar.errors.exportItemDetailsFailed')
            );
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
        setExportModalTarget({
          kind: 'folder',
          folder: resolvedItem,
          collection: exportCol,
        });
      } else if (resolvedItem.request) {
        setExportModalTarget({
          kind: 'request',
          request: resolvedItem.request,
          itemName: resolvedItem.name,
        });
      }
    } catch (err) {
      console.error('Failed to prepare item export', err);
      setCollectionActionError(
        err instanceof Error ? err.message : t('sidebar.errors.exportItemFailed')
      );
    }
  };

  const handleRunPerformanceCollection = async (
    e: React.MouseEvent,
    col: Collection,
    runnerMode: RunnerMode = 'performance'
  ) => {
    e.stopPropagation();
    try {
      let targetCol = resolveUnprunedCollection(col.id, col);
      if (targetCol.isPartial && workspaceMode === 'cloud') {
        const detailResult = await loadCollectionDetails(targetCol.id);
        if (!detailResult.success || !detailResult.collection) {
          setCollectionActionError(
            detailResult.error || t('sidebar.errors.runnerDetailsFailed')
          );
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
      setCollectionActionError(
        err instanceof Error ? err.message : t('sidebar.errors.openColRunnerFailed')
      );
    }
  };

  const handleRunPerformanceFolder = async (
    folder: CollectionItem,
    collectionId: string,
    runnerMode: RunnerMode = 'performance'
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
        folderInheritedAuth
      );
      if (config.items.length === 0) {
        setCollectionActionError(t('sidebar.errors.folderNoRequests'));
        return;
      }
      openPerformanceTestTab(config);
      onClose?.();
    } catch (err) {
      setCollectionActionError(
        err instanceof Error ? err.message : t('sidebar.errors.openFolderRunnerFailed')
      );
    }
  };

  return (
    <aside
      className={`relative flex h-full ${
        isDesktop ? 'shrink-0' : 'w-80 max-w-[85vw]'
      } flex-col border-r border-line bg-surface select-none`}
      style={{
        width: isDesktop ? `${sidebarWidth}px` : undefined,
      }}
    >
      {/* Workspace Switcher, Settings & Account Section (Mobile only) */}
      <div className="md:hidden border-b border-line p-2 pt-[max(env(safe-area-inset-top),10px)] bg-surface/90 space-y-2">
        {/* Row 1: Workspace Switcher + Close */}
        <div className="flex items-center gap-1.5 w-full">
          <div className="flex-1 min-w-0">
            <ScopeSwitcher
              onOpenModeSelector={() => setIsModeSelectorOpen(true)}
              onOpenCloudAuth={() => setIsCloudAuthOpen(true)}
            />
          </div>

          {onClose && (
            <button
              type="button"
              aria-label={t('header.sidebar.closeAria')}
              onClick={onClose}
              className="rounded-lg p-1.5 text-tx-muted hover:text-tx-primary hover:bg-hover transition shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Row 2: Settings + Account */}
        <div className="flex items-center justify-between gap-2 w-full min-w-0">
          <button
            type="button"
            onClick={() => {
              onClose?.();
              if (onOpenSettings) {
                onOpenSettings();
              } else {
                window.dispatchEvent(new CustomEvent('airrest:open-settings'));
              }
            }}
            aria-label={t('header.settings.openAria')}
            className={`relative flex items-center justify-center gap-1.5 rounded-lg border border-line bg-card/90 px-2.5 py-1.5 text-xs font-medium text-tx-secondary hover:text-tx-primary hover:bg-hover transition shrink-0 cursor-pointer ${
              isOfflineOnly ? 'w-full' : ''
            }`}
          >
            <Settings className="h-3.5 w-3.5 text-tx-muted shrink-0" />
            <span>{t('sidebar.header.settings')}</span>
            {isGlobalSslBypassed && (
              <span
                className="h-2 w-2 rounded-full bg-amber-500 shrink-0"
                title={t('sidebar.header.sslBypassTitle')}
              />
            )}
          </button>

          {!isOfflineOnly && (
            <div className="min-w-0 flex-1 flex justify-end">
              <UserMenu showMobileLabel onOpenLogin={() => setIsCloudAuthOpen(true)} />
            </div>
          )}
        </div>
      </div>

      {/* Mobile Theme Segmented Control Row */}
      <MobileThemeSegmentedControl />

      {/* Switcher Tabs */}
      <div className="@container border-b border-line p-1.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSidebarTab('collections')}
            title={t('sidebar.tabs.collectionsTitle', { count: collections.length })}
            className={`flex flex-auto min-w-0 items-center justify-center gap-0.5 @[260px]:gap-1 rounded-lg px-1.5 @[260px]:px-2 py-1.5 text-[11px] font-semibold whitespace-nowrap transition ${
              sidebarTab === 'collections'
                ? 'bg-card text-tx-primary shadow-xs'
                : 'text-tx-muted hover:bg-hover hover:text-tx-primary'
            }`}
          >
            <Layers className="hidden @[296px]:inline-block h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{t('sidebar.tabs.collections')}</span>
            <span className="rounded-full bg-element px-1 text-[10px] tabular-nums text-tx-secondary shrink-0">
              {collections.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSidebarTab('chains')}
            title={t('sidebar.tabs.chainsTitle', { count: (savedChains || []).length })}
            className={`flex flex-auto min-w-0 items-center justify-center gap-0.5 @[260px]:gap-1 rounded-lg px-1.5 @[260px]:px-2 py-1.5 text-[11px] font-semibold whitespace-nowrap transition ${
              sidebarTab === 'chains'
                ? 'bg-card text-violet-600 dark:text-violet-300 shadow-xs'
                : 'text-tx-muted hover:bg-hover hover:text-tx-primary'
            }`}
          >
            <Link2 className="hidden @[296px]:inline-block h-3.5 w-3.5 shrink-0 text-violet-500" />
            <span className="truncate">{t('sidebar.tabs.chains')}</span>
            <span className="rounded-full bg-element px-1 text-[10px] tabular-nums text-tx-secondary shrink-0">
              {(savedChains || []).length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSidebarTab('history')}
            title={t('sidebar.tabs.historyTitle', { count: history.length })}
            className={`flex flex-auto min-w-0 items-center justify-center gap-0.5 @[260px]:gap-1 rounded-lg px-1.5 @[260px]:px-2 py-1.5 text-[11px] font-semibold whitespace-nowrap transition ${
              sidebarTab === 'history'
                ? 'bg-card text-tx-primary shadow-xs'
                : 'text-tx-muted hover:bg-hover hover:text-tx-primary'
            }`}
          >
            <Clock className="hidden @[296px]:inline-block h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{t('sidebar.tabs.history')}</span>
            <span className="rounded-full bg-element px-1 text-[10px] tabular-nums text-tx-secondary shrink-0">
              {history.length}
            </span>
          </button>
        </div>
      </div>

      {/* Search Input and Add Collection Bar */}
      <div className="p-2 border-b border-line space-y-1.5">
        <div className="relative flex items-center">
          <Search className="absolute left-2.5 h-3.5 w-3.5 text-tx-muted pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && searchQuery) {
                setSearchQuery('');
              }
            }}
            placeholder={
              sidebarTab === 'collections'
                ? t('sidebar.search.collectionsPlaceholder')
                : sidebarTab === 'chains'
                  ? t('sidebar.search.chainsPlaceholder')
                  : t('sidebar.search.historyPlaceholder')
            }
            className="w-full rounded-lg border border-line bg-card/90 py-1.5 pl-8 pr-7 text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 text-tx-muted hover:text-tx-primary transition p-0.5 rounded"
              title={t('sidebar.search.clear')}
              aria-label={t('sidebar.search.clear')}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {sidebarTab === 'collections' && (
          <div className="space-y-1.5">
            {isProjectReadOnly ? (
              <div className="flex items-center justify-center gap-1.5 rounded-lg border border-line bg-card/50 py-1.5 px-2 text-[11px] text-tx-muted select-none">
                <Lock className="h-3 w-3 text-tx-muted shrink-0" />
                <span>{t('sidebar.scope.readOnlyBadge')}</span>
              </div>
            ) : (
              <>
                {isCreatingCol ? (
                  <div className="flex items-center gap-1.5 pt-0.5">
                    <input
                      type="text"
                      value={newColTitle}
                      onChange={(e) => setNewColTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && newColTitle.trim()) {
                          createCollection(newColTitle.trim());
                          setNewColTitle('');
                          setIsCreatingCol(false);
                        } else if (e.key === 'Escape') {
                          setIsCreatingCol(false);
                        }
                      }}
                      placeholder={t('sidebar.inputs.collectionPlaceholder')}
                      autoFocus
                      className="flex-1 rounded-md border border-sky-500/50 bg-card px-2 py-1 text-xs text-tx-primary placeholder-tx-faint focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (newColTitle.trim()) {
                          createCollection(newColTitle.trim());
                          setNewColTitle('');
                        }
                        setIsCreatingCol(false);
                      }}
                      className="rounded-md bg-sky-500/20 px-2 py-1 text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-500/30"
                    >
                      {t('sidebar.actions.addCollection')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsCreatingCol(false)}
                      className="rounded-md px-1.5 py-1 text-[11px] text-tx-muted hover:text-tx-primary"
                    >
                      ✕
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsCreatingCol(true)}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-line py-1 text-[11px] text-tx-muted hover:border-line-strong hover:text-tx-primary transition"
                  >
                    <FolderPlus className="h-3 w-3 text-sky-500 dark:text-sky-400" />
                    <span>{t('sidebar.actions.newCollection')}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsImportOpen(true)}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-line py-1 text-[11px] text-tx-muted hover:border-line-strong hover:text-tx-primary transition"
                  title={t('header.import.title')}
                >
                  <Upload className="h-3 w-3 text-emerald-500 dark:text-emerald-400" />
                  <span>{t('header.import.label')}</span>
                </button>
              </>
            )}
          </div>
        )}

        {sidebarTab === 'chains' && (
          <div className="space-y-1.5">
            <input
              ref={chainImportInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                try {
                  const text = await file.text();
                  await handleImportChainContent(text);
                } catch (err) {
                  setChainImportError(err instanceof Error ? err.message : String(err));
                }
              }}
            />
            {isCreatingChain ? (
              <div className="flex items-center gap-1.5 pt-0.5">
                <input
                  type="text"
                  autoFocus
                  value={newChainTitle}
                  onChange={(e) => setNewChainTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newChainTitle.trim()) {
                      void handleCreateNewChain(newChainTitle);
                    } else if (e.key === 'Escape') {
                      setNewChainTitle('');
                      setIsCreatingChain(false);
                    }
                  }}
                  placeholder={t('sidebar.inputs.chainPlaceholder')}
                  className="w-full rounded-lg border border-violet-500 bg-card px-2 py-1 text-xs text-tx-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleCreateNewChain(newChainTitle)}
                  className="rounded-lg bg-violet-600 p-1 text-white hover:bg-violet-500"
                  title={t('sidebar.actions.createChain')}
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewChainTitle('');
                    setIsCreatingChain(false);
                  }}
                  className="rounded-lg p-1 text-tx-muted hover:bg-hover hover:text-tx-primary"
                  title={t('common.actions.cancel')}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsCreatingChain(true)}
                  className="flex items-center justify-center gap-1 rounded-lg border border-violet-500/35 bg-violet-500/10 py-1 text-[11px] font-semibold text-violet-700 dark:text-violet-300 hover:bg-violet-500/20 transition"
                >
                  <Plus className="h-3 w-3" />
                  <span>{t('sidebar.actions.newChain')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleTriggerImportChain()}
                  className="flex items-center justify-center gap-1 rounded-lg border border-dashed border-line py-1 text-[11px] text-tx-muted hover:border-line-strong hover:text-tx-primary transition"
                >
                  <Upload className="h-3 w-3 text-emerald-500 dark:text-emerald-400" />
                  <span>{t('sidebar.actions.importJson')}</span>
                </button>
              </div>
            )}
            {chainImportError && (
              <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-2 py-1 text-[10px] text-rose-600 dark:text-rose-300">
                {chainImportError}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Pending Duplicate Recovery Banner */}
      <PendingDuplicateRecovery />

      {/* Content Area */}
      <div className="flex-1 overflow-y-auto p-2 space-y-2">
        {sidebarTab === 'collections' ? (
          <div>
            {collections.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-card text-tx-muted border border-line">
                  <FolderPlus className="h-5 w-5" />
                </div>
                <h3 className="mt-3 text-xs font-semibold text-tx-secondary">{t('sidebar.collections.emptyTitle')}</h3>
                <p className="mt-1 text-[11px] text-tx-muted leading-relaxed">
                  {t('sidebar.collections.emptySubtitle')}
                </p>
                <button
                  type="button"
                  onClick={() => setIsImportOpen(true)}
                  className="mt-3 flex items-center gap-1.5 rounded-lg border border-line-strong bg-card px-3 py-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:bg-hover hover:border-emerald-500/30 transition shadow-xs"
                >
                  <Upload className="h-3 w-3" />
                  <span>{t('header.import.label')}</span>
                </button>
              </div>
            ) : filteredCollections.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 px-4 text-center">
                <Search className="h-6 w-6 text-tx-faint" />
                <h4 className="mt-2 text-xs font-semibold text-tx-secondary">{t('sidebar.collections.noMatchTitle')}</h4>
                <p className="mt-1 text-[11px] text-tx-muted">
                  {t('sidebar.collections.noMatchSubtitle', { query: searchQuery })}
                </p>
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="mt-2 text-[11px] text-sky-500 dark:text-sky-400 hover:underline"
                  >
                    {t('sidebar.search.clear')}
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {filteredCollections.map((col) => {
                  const isCollapsed = !trimmedQuery && collapsedCollections[col.id] !== false;
                  const canEditCol = !col.isPartial && canModifyCollection(col.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role);

                  return (
                    <div key={col.id} className="rounded-lg border border-line bg-card/40 p-1.5 transition">
                      {editingColId === col.id ? (
                        <div
                          className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-card border border-sky-500/40 my-0.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Folder className="h-4 w-4 text-amber-500 dark:text-amber-400 shrink-0" />
                          <input
                            type="text"
                            autoFocus
                            value={editingColName}
                            onChange={(e) => setEditingColName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleConfirmRenameCol(col.id);
                              else if (e.key === 'Escape') setEditingColId(null);
                            }}
                            className="flex-1 min-w-0 rounded bg-card border border-sky-500/50 px-1.5 py-0.5 text-xs text-tx-primary focus:outline-none focus:ring-1 focus:ring-sky-400"
                          />
                          <button
                            type="button"
                            onClick={() => handleConfirmRenameCol(col.id)}
                            className="p-1 text-emerald-500 dark:text-emerald-400 hover:text-emerald-600 dark:hover:text-emerald-300 transition"
                            title={t('sidebar.actions.saveName')}
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingColId(null)}
                            className="p-1 text-tx-muted hover:text-tx-primary transition"
                            title={t('common.actions.cancel')}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div
                          onClick={() => {
                            if (isCollapsed) {
                              setCollapsedCollections((prev) => ({
                                ...prev,
                                [col.id]: false,
                              }));
                            }
                            openCollectionTab(col.id);
                            onClose?.();
                          }}
                          className={`flex items-center justify-between px-2 py-1 rounded-md cursor-pointer transition select-none group ${
                            selectedContainerTabId === makeCollectionTabId(col.id)
                              ? 'bg-sky-500/15 ring-1 ring-sky-500/30'
                              : 'hover:bg-hover'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0 flex-1 mr-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleCollectionCollapse(col);
                              }}
                              aria-label={
                                isCollapsed
                                  ? t('sidebar.collections.expandAria', { name: col.name })
                                  : t('sidebar.collections.collapseAria', { name: col.name })
                              }
                              title={isCollapsed ? t('sidebar.collections.expandTitle') : t('sidebar.collections.collapseTitle')}
                              className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-tx-muted hover:bg-element hover:text-tx-primary transition cursor-pointer"
                            >
                              {isCollapsed ? (
                                <ChevronRight className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" />
                              )}
                            </button>
                            {isCollapsed ? (
                              <Folder className="h-4 w-4 text-amber-500 dark:text-amber-400 shrink-0" />
                            ) : (
                              <FolderOpen className="h-4 w-4 text-amber-500 dark:text-amber-400 shrink-0" />
                            )}
                            <span
                              className="text-xs font-bold text-tx-primary truncate"
                              title={canEditCol ? t('sidebar.collections.doubleClickRename', { name: col.name }) : col.name}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                if (!canEditCol) return;
                                setEditingColId(col.id);
                                setEditingColName(col.name);
                              }}
                            >
                              {col.name}
                            </span>
                            {!canEditCol && (
                              <span title={t('sidebar.collections.readOnlyTitle')}>
                                <Lock className="h-3 w-3 text-tx-muted shrink-0" />
                              </span>
                            )}
                            {col.isPartial && (
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void pullCloudDelta();
                                }}
                                disabled={syncStatus === 'syncing'}
                                className="inline-flex shrink-0 items-center text-amber-500 dark:text-amber-400 hover:text-amber-600 dark:hover:text-amber-300 disabled:cursor-wait disabled:opacity-60"
                                title={t('sidebar.collections.partialTitle')}
                                aria-label={t('sidebar.collections.partialAria', { name: col.name })}
                              >
                                <AlertTriangle className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {col._syncStatus === 'pending' && !col.isPartial && (
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void pullCloudDelta();
                                }}
                                disabled={syncStatus === 'syncing'}
                                className="inline-flex shrink-0 items-center text-amber-500 dark:text-amber-400 hover:text-amber-600 dark:hover:text-amber-300 disabled:cursor-wait disabled:opacity-60"
                                title={t('sidebar.collections.pendingSyncTitle')}
                                aria-label={t('sidebar.collections.pendingSyncAria', { name: col.name })}
                              >
                                <Upload className="h-3.5 w-3.5 animate-pulse" />
                              </button>
                            )}
                            <span className="text-[10px] text-tx-muted shrink-0 font-mono">
                              {(col.items || []).length}
                            </span>
                          </div>
                          <div
                            className={`items-center gap-0.5 shrink-0 ml-1 ${
                              activeAddMenuColId === col.id
                                ? 'flex'
                                : 'hidden max-md:flex group-hover:flex group-focus-within:flex'
                            }`}
                          >
                            {/* Collection Options 3-Dots Button */}
                            <div className="relative">
                              <button
                                ref={activeAddMenuColId === col.id ? colButtonRef : undefined}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (activeAddMenuColId === col.id) {
                                    setActiveAddMenuColId(null);
                                  } else {
                                    setColMenuOpenUpward(calculateOpenUpward(e.currentTarget, 220));
                                    setActiveAddMenuColId(col.id);
                                  }
                                }}
                                className="rounded p-1 text-tx-muted hover:text-sky-500 dark:hover:text-sky-400 hover:bg-hover transition"
                                title={t('sidebar.collections.optionsTitle')}
                              >
                                <MoreVertical className="h-3.5 w-3.5" />
                              </button>

                              {activeAddMenuColId === col.id && (
                                <>
                                  <div
                                    className="fixed inset-0 z-40"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setActiveAddMenuColId(null);
                                    }}
                                  />
                                  <div
                                    ref={colMenuRef}
                                    onClick={(e) => e.stopPropagation()}
                                    className={`absolute right-0 ${
                                      colMenuOpenUpward ? 'bottom-full mb-1 origin-bottom-right' : 'top-full mt-1 origin-top-right'
                                    } z-50 w-48 rounded-lg border border-line bg-surface p-1 shadow-xl animate-in fade-in zoom-in-95 duration-100`}
                                  >
                                    {canEditCol && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setActiveAddMenuColId(null);
                                            setEditingColId(col.id);
                                            setEditingColName(col.name);
                                          }}
                                          className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-sky-500 dark:hover:text-sky-400 transition"
                                        >
                                          <Pencil className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                                          <span>{t('sidebar.menu.renameCollection')}</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setActiveAddMenuColId(null);
                                            setCollapsedCollections((prev) => ({ ...prev, [col.id]: false }));
                                            createRequestInCollection(col.id, null, t('sidebar.defaults.newRequest'));
                                          }}
                                          className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-sky-500 dark:hover:text-sky-400 transition"
                                        >
                                          <FileCode className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                                          <span>{t('sidebar.menu.newRequest')}</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setActiveAddMenuColId(null);
                                            setCollapsedCollections((prev) => ({ ...prev, [col.id]: false }));
                                            setCreatingFolderInCol(col.id);
                                            setNewFolderName('');
                                          }}
                                          className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-amber-500 dark:hover:text-amber-400 transition"
                                        >
                                          <FolderPlus className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
                                          <span>{t('sidebar.menu.newFolder')}</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const trigger = colButtonRef.current;
                                            setActiveAddMenuColId(null);
                                            setCollectionToDuplicate({
                                              collection: resolveUnprunedCollection(col.id, col),
                                              trigger,
                                            });
                                          }}
                                          className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-sky-500 dark:hover:text-sky-400 transition"
                                        >
                                          <Copy className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                                          <span>{t('sidebar.menu.duplicateCollection')}</span>
                                        </button>
                                        {canMoveScope && (
                                          <button
                                            type="button"
                                            disabled={!isMoveEnabled}
                                            onClick={() => {
                                              if (!isMoveEnabled) return;
                                              setActiveAddMenuColId(null);
                                              setCollectionToMove(col);
                                            }}
                                            title={!isMoveEnabled ? moveDisabledReason : undefined}
                                            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-amber-500 dark:hover:text-amber-400 transition disabled:cursor-not-allowed disabled:opacity-45"
                                          >
                                            <FolderInput className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
                                            <span>{t('sidebar.menu.moveCollection')}</span>
                                          </button>
                                        )}
                                        {canManageCollectionPermission && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setActiveAddMenuColId(null);
                                              setCollectionForPermission(col);
                                            }}
                                            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-sky-500 dark:hover:text-sky-400 transition"
                                          >
                                            <Shield className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                                            <span>{t('sidebar.menu.permission')}</span>
                                          </button>
                                        )}
                                      </>
                                    )}
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        setActiveAddMenuColId(null);
                                        void handleRunPerformanceCollection(e, col, 'functional');
                                      }}
                                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-emerald-500 dark:hover:text-emerald-400 transition"
                                    >
                                      <Play className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
                                      <span>{t('sidebar.menu.runCollection')}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        setActiveAddMenuColId(null);
                                        void handleRunPerformanceCollection(e, col, 'chained');
                                      }}
                                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-violet-500 dark:hover:text-violet-400 transition"
                                    >
                                      <Link2 className="h-3.5 w-3.5 text-violet-500 dark:text-violet-400" />
                                      <span>{t('sidebar.menu.chainedRun')}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        setActiveAddMenuColId(null);
                                        void handleRunPerformanceCollection(e, col, 'performance');
                                      }}
                                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-amber-500 dark:hover:text-amber-400 transition"
                                    >
                                      <Flame className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
                                      <span>{t('sidebar.menu.performanceTest')}</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={!isExportEnabled}
                                      onClick={(e) => {
                                        if (!isExportEnabled) return;
                                        setActiveAddMenuColId(null);
                                        handleExportCollection(e, col);
                                      }}
                                      title={!isExportEnabled ? exportDisabledReason : undefined}
                                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-sky-500 dark:hover:text-sky-400 transition disabled:cursor-not-allowed disabled:opacity-45"
                                    >
                                      <Download className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                                      <span>{t('sidebar.menu.exportCollection')}</span>
                                    </button>
                                    <div className="my-1 border-t border-line" />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveAddMenuColId(null);
                                        handleExpandAllInCollection(col);
                                      }}
                                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                                    >
                                      <ChevronsUpDown className="h-3.5 w-3.5 text-tx-muted" />
                                      <span>{t('sidebar.menu.expandAll')}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveAddMenuColId(null);
                                        handleCollapseAllInCollection(col);
                                      }}
                                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                                    >
                                      <ChevronsDownUp className="h-3.5 w-3.5 text-tx-muted" />
                                      <span>{t('sidebar.menu.collapseAll')}</span>
                                    </button>
                                    {canEditCol && canDeleteScope && (
                                      <>
                                        <div className="my-1 border-t border-line" />
                                        <button
                                          type="button"
                                          disabled={!isDeleteEnabled}
                                          onClick={() => {
                                            if (!isDeleteEnabled) return;
                                            setActiveAddMenuColId(null);
                                            setCollectionActionError(null);
                                            setCollectionToDelete(col);
                                          }}
                                          title={!isDeleteEnabled ? deleteDisabledReason : undefined}
                                          className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-rose-500 dark:text-rose-400 hover:bg-rose-500/10 transition disabled:cursor-not-allowed disabled:opacity-45"
                                        >
                                          <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                                          <span>{t('sidebar.menu.deleteCollection')}</span>
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      {!isCollapsed && (
                        <div className="mt-1 space-y-0.5 border-t border-line pt-1">
                          {/* Inline folder creation */}
                          {creatingFolderInCol === col.id && (
                            <div
                              className="flex items-center gap-1.5 py-1 px-2 border-l border-line ml-3.5 mb-1"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Folder className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400 shrink-0" />
                              <input
                                type="text"
                                autoFocus
                                value={newFolderName}
                                onChange={(e) => setNewFolderName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    const trimmed = newFolderName.trim() || t('sidebar.defaults.newFolder');
                                    createFolder(col.id, null, trimmed);
                                    setCreatingFolderInCol(null);
                                    setNewFolderName('');
                                  } else if (e.key === 'Escape') {
                                    setCreatingFolderInCol(null);
                                  }
                                }}
                                placeholder={t('sidebar.inputs.folderPlaceholder')}
                                className="w-full rounded bg-card border border-sky-500/50 px-2 py-0.5 text-xs text-tx-primary placeholder-tx-faint focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const trimmed = newFolderName.trim() || t('sidebar.defaults.newFolder');
                                  createFolder(col.id, null, trimmed);
                                  setCreatingFolderInCol(null);
                                  setNewFolderName('');
                                }}
                                className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-500/30"
                              >
                                {t('sidebar.actions.addCollection')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setCreatingFolderInCol(null)}
                                className="rounded px-1 py-0.5 text-[10px] text-tx-muted hover:text-tx-primary"
                              >
                                ✕
                              </button>
                            </div>
                          )}

                          {(col.items || []).length === 0 && creatingFolderInCol !== col.id ? (
                            <div className="px-2 py-1 text-[11px] text-tx-muted italic">
                              {t('sidebar.collections.emptyCollection')}
                            </div>
                          ) : (
                            (col.items || []).map((item) => (
                              <FolderItem
                                key={item.id}
                                item={item}
                                collectionId={col.id}
                                openFolders={openFolders}
                                onToggleFolder={handleToggleFolder}
                                onOpenFolder={handleOpenFolder}
                                onOpenFolderTab={(colId, fId) => {
                                  openFolderTab(colId, fId);
                                  onClose?.();
                                }}
                                selectedContainerTabId={selectedContainerTabId}
                                onExpandAllInFolder={handleExpandAllInFolder}
                                onCollapseAllInFolder={handleCollapseAllInFolder}
                                isSearching={!!trimmedQuery}
                                searchQuery={searchQuery}
                                expandedExampleItems={expandedExampleItems}
                                onToggleExampleItem={handleToggleExampleItem}
                                selectedExample={selectedExample}
                                onSelectExample={(selection) => {
                                  selectSavedExample(selection);
                                  onClose?.();
                                }}
                                onRenameExample={async (colId, itemId, exampleId, nextName) => {
                                  const res = await renameSavedExample({ collectionId: colId, itemId, exampleId, name: nextName });
                                  if (!res.success && !res.reconcilePending && res.error) {
                                    setCollectionActionError(res.error);
                                  }
                                }}
                                onDeleteExample={(colId, itemId, exampleId, name) =>
                                  setExampleToDelete({ collectionId: colId, itemId, exampleId, name })
                                }
                                onSelectRequest={openRequestInTab}
                                onRequestDelete={(targetItem) =>
                                  setItemToDelete({
                                    collectionId: col.id,
                                    itemId: targetItem.id,
                                    name: targetItem.name,
                                    type: targetItem.type,
                                  })
                                }
                                onRequestMove={(targetItem, colId) =>
                                  setRequestToMove({
                                    item: resolveUnprunedItem(colId, targetItem),
                                    collectionId: colId,
                                  })
                                }
                                onRequestMoveFolder={(targetItem, colId) =>
                                  setFolderToMove({
                                    item: resolveUnprunedItem(colId, targetItem),
                                    collectionId: colId,
                                  })
                                }
                                onRequestDuplicateItem={(targetItem, colId, trigger) =>
                                  setItemToDuplicate({
                                    item: resolveUnprunedItem(colId, targetItem),
                                    collectionId: colId,
                                    trigger,
                                  })
                                }
                                onRequestExportItem={(targetItem, colId) => {
                                  void handleExportItem(targetItem, colId);
                                }}
                                onRunPerformanceFolder={(targetFolder, colId, mode) => {
                                  void handleRunPerformanceFolder(targetFolder, colId, mode);
                                }}
                                draggedItem={draggedItem}
                                setDraggedItem={setDraggedItem}
                                onReorderItem={reorderItem}
                                canEdit={canEditCol}
                                canExport={isExportEnabled}
                                exportDisabledReason={exportDisabledReason}
                              />
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : sidebarTab === 'chains' ? (
          <ChainsPanel
            savedChains={savedChains}
            searchQuery={searchQuery}
            chainScopeKey={chainScopeKey}
            editingChainId={editingChainId}
            editingChainName={editingChainName}
            setEditingChainId={setEditingChainId}
            setEditingChainName={setEditingChainName}
            onUpsertSavedChain={upsertSavedChain}
            onDuplicateSavedChain={duplicateSavedChain}
            onOpenSavedChain={handleOpenSavedChain}
            onExportSavedChain={handleExportSavedChain}
            onRequestDeleteChain={setChainToDelete}
          />
        ) : (
          <HistoryPanel
            historyCount={history.length}
            filteredHistory={filteredHistory}
            searchQuery={searchQuery}
            onClearSearch={() => setSearchQuery('')}
            onRequestClearAll={() => setShowClearHistoryConfirm(true)}
            onOpenRequest={openRequestInTab}
          />
        )}
      </div>

      <ConfirmModal
        isOpen={!!collectionToDelete}
        onClose={() => {
          if (!isDeletingCollection) setCollectionToDelete(null);
        }}
        onConfirm={() => {
          if (!collectionToDelete) return;
          setIsDeletingCollection(true);
          void deleteCollection(collectionToDelete.id).then((result) => {
            if (result.success) {
              setCollectionToDelete(null);
              setCollectionActionError(null);
            } else {
              setCollectionActionError(result.error || t('sidebar.errors.deleteCollectionFailed'));
            }
          }).finally(() => {
            setIsDeletingCollection(false);
          });
        }}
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
        onConfirm={() => {
          if (chainToDelete) {
            void removeSavedChain(chainScopeKey, chainToDelete.id);
            setChainToDelete(null);
          }
        }}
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
        onConfirm={() => {
          clearHistory();
          setShowClearHistoryConfirm(false);
        }}
        title={t('sidebar.confirm.clearHistoryTitle')}
        message={t('sidebar.confirm.clearHistoryMessage')}
        confirmText={t('sidebar.confirm.clearHistoryConfirm')}
        variant="danger"
      />

      <ConfirmModal
        isOpen={!!itemToDelete}
        onClose={() => setItemToDelete(null)}
        onConfirm={() => {
          if (itemToDelete) {
            deleteCollectionItem(itemToDelete.collectionId, itemToDelete.itemId);
            setItemToDelete(null);
          }
        }}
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
              }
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
        onConfirm={async () => {
          if (!exampleToDelete) return;
          const target = exampleToDelete;
          setExampleToDelete(null);
          const res = await deleteSavedExample({
            collectionId: target.collectionId,
            itemId: target.itemId,
            exampleId: target.exampleId,
          });
          if (!res.success && !res.reconcilePending && res.error) {
            setCollectionActionError(res.error);
          }
        }}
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
          {productPolicy.workspace.offline !== false && (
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

      {/* Drag-to-resize handle (Desktop only) */}
      {isDesktop && (
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-valuenow={sidebarWidth}
          aria-valuemin={MIN_SIDEBAR_WIDTH}
          aria-valuemax={MAX_SIDEBAR_WIDTH}
          aria-label={t('sidebar.resize.ariaLabel')}
          title={t('sidebar.resize.title')}
          onMouseDown={(e) => {
            e.preventDefault();
            handleStartSidebarResize(e.clientX);
          }}
          onTouchStart={(e) => {
            handleTouchStartSidebarResize(e);
          }}
          onDoubleClick={() => {
            setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
            try {
              localStorage.setItem('airrest:sidebar_width', String(DEFAULT_SIDEBAR_WIDTH));
            } catch {
              // ignore
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') {
              e.preventDefault();
              setSidebarWidth((curr) => {
                const next = clampSidebarWidth(curr - 16);
                try {
                  localStorage.setItem('airrest:sidebar_width', String(next));
                } catch {
                  // ignore
                }
                return next;
              });
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              setSidebarWidth((curr) => {
                const next = clampSidebarWidth(curr + 16);
                try {
                  localStorage.setItem('airrest:sidebar_width', String(next));
                } catch {
                  // ignore
                }
                return next;
              });
            } else if (e.key === 'Enter' || e.key === ' ' || e.key === 'Home') {
              e.preventDefault();
              setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
              try {
                localStorage.setItem('airrest:sidebar_width', String(DEFAULT_SIDEBAR_WIDTH));
              } catch {
                // ignore
              }
            }
          }}
          className="absolute top-0 -right-1.5 bottom-0 w-3 cursor-col-resize z-20 group select-none flex items-center justify-center focus:outline-none focus-visible:ring-1 focus-visible:ring-sky-500"
        >
          <div
            className={`h-full w-[2px] transition-colors duration-150 ${
              isResizing ? 'bg-sky-500 shadow-[0_0_8px_rgba(14,165,233,0.5)]' : 'bg-transparent group-hover:bg-sky-400/70'
            }`}
          />
          {/* Tooltip badge while hovering or resizing */}
          <div
            className={`pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 z-40 items-center gap-1.5 rounded-md border border-line bg-card/95 px-2 py-1 text-[10px] font-mono text-tx-secondary shadow-lg backdrop-blur whitespace-nowrap transition-opacity duration-150 ${
              isResizing ? 'flex opacity-100' : 'hidden group-hover:flex'
            }`}
          >
            <GripVertical className="h-3 w-3 text-sky-400" />
            <span>{sidebarWidth}px</span>
          </div>
        </div>
      )}
    </aside>
  );
};
