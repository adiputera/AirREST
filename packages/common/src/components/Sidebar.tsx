import React, { useState, useEffect, useRef, useLayoutEffect } from 'react';
import { useBackHandler } from '../lib/backNavigation';
import {
  Clock,
  Search,
  FolderPlus,
  Layers,
  Upload,
  Check,
  X,
  Lock,
  GripVertical,
  Link2,
  Plus,
} from 'lucide-react';
import { useApiStore } from '../store/useApiStore';
import { CollectionItem, Collection } from '../types/api';
import type { ExportModalTarget } from './ExportModal';
import { PendingDuplicateRecovery } from './PendingDuplicateRecovery';
import { findRequestAncestorIds } from '../lib/treeHelper';
import { buildPerfScopeKey } from '../lib/perfStorage';
import { canModifyCollection, hasScopePermission } from '../lib/jwt';
import { usePlatformAdapter, useProductPolicy } from '../context';
import {
  calculateOpenUpward,
  filterCollectionItems,
  type DraggedItemState,
} from './sidebar/sidebarUtils';
import { ChainsPanel } from './sidebar/ChainsPanel';
import { HistoryPanel } from './sidebar/HistoryPanel';
import { SidebarMobileHeader } from './sidebar/SidebarMobileHeader';
import { CollectionTreeCard } from './sidebar/CollectionTreeCard';
import { SidebarModals } from './sidebar/SidebarModals';
import { useSidebarResize } from './sidebar/useSidebarResize';
import { useSidebarChainActions } from './sidebar/useSidebarChainActions';
import { useSidebarCollectionActions } from './sidebar/useSidebarCollectionActions';
import { t } from '../i18n';

export { calculateOpenUpward, type DraggedItemState };

export const DEFAULT_SIDEBAR_WIDTH = 288;
export const MIN_SIDEBAR_WIDTH = 220;
export const MAX_SIDEBAR_WIDTH = 800;

export function clampSidebarWidth(
  width: number,
  winWidth = typeof window !== 'undefined' ? window.innerWidth : 1200,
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
    runtimeAdapter?.capabilities?.supportsIgnoreSslErrors && requestDefaults?.ignoreSslErrors,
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
  const reorderItem = useApiStore((state) => state.reorderItem);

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
  const [activeAddMenuColId, setActiveAddMenuColId] = useState<string | null>(null);
  useBackHandler(Boolean(activeAddMenuColId), () => setActiveAddMenuColId(null), 15);
  const [colMenuOpenUpward, setColMenuOpenUpward] = useState(false);
  const colButtonRef = useRef<HTMLButtonElement>(null);
  const colMenuRef = useRef<HTMLDivElement>(null);
  const [creatingFolderInCol, setCreatingFolderInCol] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [requestToMove, setRequestToMove] = useState<{ item: CollectionItem; collectionId: string } | null>(null);
  const [folderToMove, setFolderToMove] = useState<{ item: CollectionItem; collectionId: string } | null>(null);
  const [itemToDuplicate, setItemToDuplicate] = useState<{
    item: CollectionItem;
    collectionId: string;
    trigger?: HTMLElement | null;
  } | null>(null);
  const [draggedItem, setDraggedItem] = useState<DraggedItemState | null>(null);
  const [itemToDelete, setItemToDelete] = useState<{
    collectionId: string;
    itemId: string;
    name: string;
    type: 'folder' | 'request';
  } | null>(null);

  const lastRevealedPath = useRef<string | null>(null);
  const lastRevealedDuplicateRevision = useRef<number>(0);

  const chainScopeKey = buildPerfScopeKey({
    workspaceMode,
    activeOfflineWorkspaceId,
    cloudApiUrl: cloudConfig?.apiUrl,
    cloudUserId: cloudConfig?.user?.id,
    activeScopeType: cloudConfig?.activeScope?.type,
    activeScopeId: cloudConfig?.activeScope?.id,
  });

  const workspaceKey = JSON.stringify(
    workspaceMode === 'offline'
      ? [workspaceMode, activeOfflineWorkspaceId]
      : [workspaceMode, cloudConfig.apiUrl, cloudConfig.user?.id, cloudConfig.activeScope?.type, cloudConfig.activeScope?.id],
  );

  const {
    isDesktop,
    sidebarWidth,
    isResizing,
    handleStartSidebarResize,
    handleTouchStartSidebarResize,
    resetSidebarWidth,
    stepSidebarWidth,
  } = useSidebarResize({
    defaultWidth: DEFAULT_SIDEBAR_WIDTH,
    clampWidth: clampSidebarWidth,
  });

  const chains = useSidebarChainActions({
    chainScopeKey,
    runtimeAdapter,
    refreshSavedChains,
    upsertSavedChain,
    openPerformanceTestTab,
    onClose,
  });

  const trimmedQuery = searchQuery.trim().toLowerCase();

  const colActions = useSidebarCollectionActions({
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
  });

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

  useLayoutEffect(() => {
    if (activeAddMenuColId && colButtonRef.current && colMenuRef.current) {
      const actualHeight = colMenuRef.current.offsetHeight;
      const upward = calculateOpenUpward(colButtonRef.current, actualHeight);
      if (upward !== colMenuOpenUpward) {
        setColMenuOpenUpward(upward);
      }
    }
  }, [activeAddMenuColId, colMenuOpenUpward]);

  const handleConfirmRenameCol = (colId: string) => {
    const trimmed = editingColName.trim();
    if (trimmed) {
      renameCollection(colId, trimmed);
    }
    setEditingColId(null);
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
            return { ...col, items: matchedItems.length > 0 ? matchedItems : col.items };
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

  return (
    <aside
      className={`relative flex h-full ${
        isDesktop ? 'shrink-0' : 'w-80 max-w-[85vw]'
      } flex-col border-r border-line bg-surface select-none`}
      style={{ width: isDesktop ? `${sidebarWidth}px` : undefined }}
    >
      <SidebarMobileHeader
        isOfflineOnly={isOfflineOnly}
        isGlobalSslBypassed={isGlobalSslBypassed}
        onClose={onClose}
        onOpenSettings={onOpenSettings}
        onOpenModeSelector={() => setIsModeSelectorOpen(true)}
        onOpenCloudAuth={() => setIsCloudAuthOpen(true)}
      />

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
              ref={chains.chainImportInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                try {
                  const text = await file.text();
                  await chains.handleImportChainContent(text);
                } catch (err) {
                  chains.setChainImportError(err instanceof Error ? err.message : String(err));
                }
              }}
            />
            {chains.isCreatingChain ? (
              <div className="flex items-center gap-1.5 pt-0.5">
                <input
                  type="text"
                  autoFocus
                  value={chains.newChainTitle}
                  onChange={(e) => chains.setNewChainTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && chains.newChainTitle.trim()) {
                      void chains.handleCreateNewChain(chains.newChainTitle);
                    } else if (e.key === 'Escape') {
                      chains.setNewChainTitle('');
                      chains.setIsCreatingChain(false);
                    }
                  }}
                  placeholder={t('sidebar.inputs.chainPlaceholder')}
                  className="w-full rounded-lg border border-violet-500 bg-card px-2 py-1 text-xs text-tx-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void chains.handleCreateNewChain(chains.newChainTitle)}
                  className="rounded-lg bg-violet-600 p-1 text-white hover:bg-violet-500"
                  title={t('sidebar.actions.createChain')}
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    chains.setNewChainTitle('');
                    chains.setIsCreatingChain(false);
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
                  onClick={() => chains.setIsCreatingChain(true)}
                  className="flex items-center justify-center gap-1 rounded-lg border border-violet-500/35 bg-violet-500/10 py-1 text-[11px] font-semibold text-violet-700 dark:text-violet-300 hover:bg-violet-500/20 transition"
                >
                  <Plus className="h-3 w-3" />
                  <span>{t('sidebar.actions.newChain')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void chains.handleTriggerImportChain()}
                  className="flex items-center justify-center gap-1 rounded-lg border border-dashed border-line py-1 text-[11px] text-tx-muted hover:border-line-strong hover:text-tx-primary transition"
                >
                  <Upload className="h-3 w-3 text-emerald-500 dark:text-emerald-400" />
                  <span>{t('sidebar.actions.importJson')}</span>
                </button>
              </div>
            )}
            {chains.chainImportError && (
              <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-2 py-1 text-[10px] text-rose-600 dark:text-rose-300">
                {chains.chainImportError}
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
                  const canEditCol =
                    !col.isPartial &&
                    canModifyCollection(col.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role);

                  return (
                    <CollectionTreeCard
                      key={col.id}
                      col={col}
                      isCollapsed={isCollapsed}
                      canEditCol={canEditCol}
                      canMoveScope={canMoveScope}
                      canDeleteScope={canDeleteScope}
                      canManageCollectionPermission={canManageCollectionPermission}
                      isMoveEnabled={isMoveEnabled}
                      isDeleteEnabled={isDeleteEnabled}
                      isExportEnabled={isExportEnabled}
                      moveDisabledReason={moveDisabledReason}
                      deleteDisabledReason={deleteDisabledReason}
                      exportDisabledReason={exportDisabledReason}
                      syncStatus={syncStatus}
                      selectedContainerTabId={selectedContainerTabId}
                      editingColId={editingColId}
                      editingColName={editingColName}
                      setEditingColId={setEditingColId}
                      setEditingColName={setEditingColName}
                      onConfirmRenameCol={handleConfirmRenameCol}
                      activeAddMenuColId={activeAddMenuColId}
                      setActiveAddMenuColId={setActiveAddMenuColId}
                      colMenuOpenUpward={colMenuOpenUpward}
                      setColMenuOpenUpward={setColMenuOpenUpward}
                      colButtonRef={colButtonRef}
                      colMenuRef={colMenuRef}
                      creatingFolderInCol={creatingFolderInCol}
                      setCreatingFolderInCol={setCreatingFolderInCol}
                      newFolderName={newFolderName}
                      setNewFolderName={setNewFolderName}
                      openFolders={openFolders}
                      expandedExampleItems={expandedExampleItems}
                      selectedExample={selectedExample}
                      isSearching={!!trimmedQuery}
                      searchQuery={searchQuery}
                      draggedItem={draggedItem}
                      setDraggedItem={setDraggedItem}
                      onExpandCollection={(colId) => setCollapsedCollections((prev) => ({ ...prev, [colId]: false }))}
                      onToggleCollectionCollapse={colActions.toggleCollectionCollapse}
                      onOpenCollectionTab={openCollectionTab}
                      onCloseDrawer={onClose}
                      onPullCloudDelta={pullCloudDelta}
                      onCreateRequestInCollection={createRequestInCollection}
                      onCreateFolder={createFolder}
                      onRequestDuplicateCollection={(targetCol, trigger) =>
                        setCollectionToDuplicate({
                          collection: colActions.resolveUnprunedCollection(targetCol.id, targetCol),
                          trigger,
                        })
                      }
                      onRequestMoveCollection={setCollectionToMove}
                      setCollectionForPermission={setCollectionForPermission}
                      onRequestDeleteCollection={(targetCol) => {
                        setCollectionActionError(null);
                        setCollectionToDelete(targetCol);
                      }}
                      onRunPerformanceCollection={(e, targetCol, mode) =>
                        void colActions.handleRunPerformanceCollection(e, targetCol, mode)
                      }
                      onExportCollection={(e, targetCol) => void colActions.handleExportCollection(e, targetCol)}
                      onExpandAllInCollection={colActions.handleExpandAllInCollection}
                      onCollapseAllInCollection={colActions.handleCollapseAllInCollection}
                      onToggleFolder={colActions.handleToggleFolder}
                      onOpenFolder={colActions.handleOpenFolder}
                      onOpenFolderTab={openFolderTab}
                      onExpandAllInFolder={colActions.handleExpandAllInFolder}
                      onCollapseAllInFolder={colActions.handleCollapseAllInFolder}
                      onToggleExampleItem={colActions.handleToggleExampleItem}
                      onSelectExample={selectSavedExample}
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
                      onRequestDeleteItem={(colId, targetItem) =>
                        setItemToDelete({
                          collectionId: colId,
                          itemId: targetItem.id,
                          name: targetItem.name,
                          type: targetItem.type,
                        })
                      }
                      onRequestMoveRequest={(targetItem, colId) =>
                        setRequestToMove({
                          item: colActions.resolveUnprunedItem(colId, targetItem),
                          collectionId: colId,
                        })
                      }
                      onRequestMoveFolder={(targetItem, colId) =>
                        setFolderToMove({
                          item: colActions.resolveUnprunedItem(colId, targetItem),
                          collectionId: colId,
                        })
                      }
                      onRequestDuplicateItem={(targetItem, colId, trigger) =>
                        setItemToDuplicate({
                          item: colActions.resolveUnprunedItem(colId, targetItem),
                          collectionId: colId,
                          trigger,
                        })
                      }
                      onRequestExportItem={(targetItem, colId) => void colActions.handleExportItem(targetItem, colId)}
                      onRunPerformanceFolder={(targetFolder, colId, mode) =>
                        void colActions.handleRunPerformanceFolder(targetFolder, colId, mode)
                      }
                      onReorderItem={reorderItem}
                    />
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
            editingChainId={chains.editingChainId}
            editingChainName={chains.editingChainName}
            setEditingChainId={chains.setEditingChainId}
            setEditingChainName={chains.setEditingChainName}
            onUpsertSavedChain={upsertSavedChain}
            onDuplicateSavedChain={duplicateSavedChain}
            onOpenSavedChain={chains.handleOpenSavedChain}
            onExportSavedChain={chains.handleExportSavedChain}
            onRequestDeleteChain={chains.setChainToDelete}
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

      <SidebarModals
        isOfflineOnly={isOfflineOnly}
        offlineEnabled={productPolicy.workspace.offline !== false}
        collectionToDelete={collectionToDelete}
        setCollectionToDelete={setCollectionToDelete}
        isDeletingCollection={isDeletingCollection}
        collectionActionError={collectionActionError}
        onConfirmDeleteCollection={() => {
          if (!collectionToDelete) return;
          setIsDeletingCollection(true);
          void deleteCollection(collectionToDelete.id)
            .then((result) => {
              if (result.success) {
                setCollectionToDelete(null);
                setCollectionActionError(null);
              } else {
                setCollectionActionError(result.error || t('sidebar.errors.deleteCollectionFailed'));
              }
            })
            .finally(() => {
              setIsDeletingCollection(false);
            });
        }}
        chainToDelete={chains.chainToDelete}
        setChainToDelete={chains.setChainToDelete}
        onConfirmDeleteChain={() => {
          if (chains.chainToDelete) {
            void removeSavedChain(chainScopeKey, chains.chainToDelete.id);
            chains.setChainToDelete(null);
          }
        }}
        showClearHistoryConfirm={showClearHistoryConfirm}
        setShowClearHistoryConfirm={setShowClearHistoryConfirm}
        onConfirmClearHistory={() => {
          clearHistory();
          setShowClearHistoryConfirm(false);
        }}
        itemToDelete={itemToDelete}
        setItemToDelete={setItemToDelete}
        onConfirmDeleteItem={() => {
          if (itemToDelete) {
            deleteCollectionItem(itemToDelete.collectionId, itemToDelete.itemId);
            setItemToDelete(null);
          }
        }}
        collectionToMove={collectionToMove}
        setCollectionToMove={setCollectionToMove}
        collectionForPermission={collectionForPermission}
        setCollectionForPermission={setCollectionForPermission}
        requestToMove={requestToMove}
        setRequestToMove={setRequestToMove}
        folderToMove={folderToMove}
        setFolderToMove={setFolderToMove}
        collectionToDuplicate={collectionToDuplicate}
        setCollectionToDuplicate={setCollectionToDuplicate}
        itemToDuplicate={itemToDuplicate}
        setItemToDuplicate={setItemToDuplicate}
        isImportOpen={isImportOpen}
        setIsImportOpen={setIsImportOpen}
        exportModalTarget={exportModalTarget}
        setExportModalTarget={setExportModalTarget}
        exampleToDelete={exampleToDelete}
        setExampleToDelete={setExampleToDelete}
        onConfirmDeleteExample={async () => {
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
        isModeSelectorOpen={isModeSelectorOpen}
        setIsModeSelectorOpen={setIsModeSelectorOpen}
        isCloudAuthOpen={isCloudAuthOpen}
        setIsCloudAuthOpen={setIsCloudAuthOpen}
      />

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
          onDoubleClick={resetSidebarWidth}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') {
              e.preventDefault();
              stepSidebarWidth(-16);
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              stepSidebarWidth(16);
            } else if (e.key === 'Enter' || e.key === ' ' || e.key === 'Home') {
              e.preventDefault();
              resetSidebarWidth();
            }
          }}
          className="absolute top-0 -right-1.5 bottom-0 w-3 cursor-col-resize z-20 group select-none flex items-center justify-center focus:outline-none focus-visible:ring-1 focus-visible:ring-sky-500"
        >
          <div
            className={`h-full w-[2px] transition-colors duration-150 ${
              isResizing ? 'bg-sky-500 shadow-[0_0_8px_rgba(14,165,233,0.5)]' : 'bg-transparent group-hover:bg-sky-400/70'
            }`}
          />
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
