/**
 * Sidebar collection card component rendering the collection header, inline rename
 * controls, smart upward/downward 3-dots menu, inline folder creation, and items tree.
 *
 * @author Yusuf F. Adiputera
 */

import React from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Download,
  FileCode,
  Flame,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Link2,
  Lock,
  MoreVertical,
  Pencil,
  Play,
  Shield,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { t } from '../../i18n';
import type { ApiRequest, Collection, CollectionItem, RunnerMode, SavedExample } from '../../types/api';
import { makeCollectionTabId } from '../../lib/examples';
import { FolderItem } from './FolderItem';
import { calculateOpenUpward, type DraggedItemState } from './sidebarUtils';

/**
 * Props for `CollectionTreeCard`.
 */
export interface CollectionTreeCardProps {
  col: Collection;
  isCollapsed: boolean;
  canEditCol: boolean;
  canMoveScope: boolean;
  canDeleteScope: boolean;
  canManageCollectionPermission: boolean;
  isMoveEnabled: boolean;
  isDeleteEnabled: boolean;
  isExportEnabled: boolean;
  moveDisabledReason: string;
  deleteDisabledReason: string;
  exportDisabledReason: string;
  syncStatus: string;
  selectedContainerTabId: string | null;
  editingColId: string | null;
  editingColName: string;
  setEditingColId: (id: string | null) => void;
  setEditingColName: (name: string) => void;
  onConfirmRenameCol: (colId: string) => void;
  activeAddMenuColId: string | null;
  setActiveAddMenuColId: (id: string | null) => void;
  colMenuOpenUpward: boolean;
  setColMenuOpenUpward: (upward: boolean) => void;
  colButtonRef: React.RefObject<HTMLButtonElement | null>;
  colMenuRef: React.RefObject<HTMLDivElement | null>;
  creatingFolderInCol: string | null;
  setCreatingFolderInCol: (id: string | null) => void;
  newFolderName: string;
  setNewFolderName: (name: string) => void;
  openFolders: Record<string, boolean>;
  expandedExampleItems: Record<string, boolean>;
  selectedExample: { collectionId: string; itemId: string; exampleId: string } | null;
  isSearching: boolean;
  searchQuery: string;
  draggedItem: DraggedItemState | null;
  setDraggedItem: React.Dispatch<React.SetStateAction<DraggedItemState | null>>;
  onExpandCollection: (colId: string) => void;
  onToggleCollectionCollapse: (col: Collection) => void;
  onOpenCollectionTab: (colId: string) => void;
  onCloseDrawer?: () => void;
  onPullCloudDelta: () => Promise<unknown> | void;
  onCreateRequestInCollection: (colId: string, folderId: string | null, name: string) => void;
  onCreateFolder: (colId: string, parentFolderId: string | null, name: string) => void;
  onRequestDuplicateCollection: (col: Collection, trigger: HTMLElement | null) => void;
  onRequestMoveCollection: (col: Collection) => void;
  setCollectionForPermission: (col: Collection | null) => void;
  onRequestDeleteCollection: (col: Collection) => void;
  onRunPerformanceCollection: (e: React.MouseEvent, col: Collection, mode: RunnerMode) => void;
  onExportCollection: (e: React.MouseEvent, col: Collection) => void;
  onExpandAllInCollection: (col: Collection) => void;
  onCollapseAllInCollection: (col: Collection) => void;
  onToggleFolder: (folderId: string, item: CollectionItem) => void;
  onOpenFolder: (folderId: string) => void;
  onOpenFolderTab: (colId: string, folderId: string) => void;
  onExpandAllInFolder: (item: CollectionItem) => void;
  onCollapseAllInFolder: (item: CollectionItem) => void;
  onToggleExampleItem: (colId: string, item: CollectionItem) => void;
  onSelectExample: (selection: { collectionId: string; itemId: string; exampleId: string; example?: SavedExample }) => void;
  onRenameExample: (colId: string, itemId: string, exampleId: string, nextName: string) => Promise<void>;
  onDeleteExample: (colId: string, itemId: string, exampleId: string, name: string) => void;
  onSelectRequest: (req: ApiRequest) => void;
  onRequestDeleteItem: (colId: string, item: CollectionItem) => void;
  onRequestMoveRequest: (item: CollectionItem, colId: string) => void;
  onRequestMoveFolder: (item: CollectionItem, colId: string) => void;
  onRequestDuplicateItem: (item: CollectionItem, colId: string, trigger?: HTMLElement | null) => void;
  onRequestExportItem: (item: CollectionItem, colId: string) => void;
  onRunPerformanceFolder: (folder: CollectionItem, colId: string, mode?: RunnerMode) => void;
  onReorderItem: (collectionId: string, activeId: string, targetId: string, position: 'before' | 'after' | 'inside') => void;
}

/**
 * Renders a single collection card and its expandable folder/request hierarchy.
 *
 * @param props Collection state, permission flags, and tree interaction callbacks.
 * @return Collection card element.
 */
export const CollectionTreeCard: React.FC<CollectionTreeCardProps> = ({
  col,
  isCollapsed,
  canEditCol,
  canMoveScope,
  canDeleteScope,
  canManageCollectionPermission,
  isMoveEnabled,
  isDeleteEnabled,
  isExportEnabled,
  moveDisabledReason,
  deleteDisabledReason,
  exportDisabledReason,
  syncStatus,
  selectedContainerTabId,
  editingColId,
  editingColName,
  setEditingColId,
  setEditingColName,
  onConfirmRenameCol,
  activeAddMenuColId,
  setActiveAddMenuColId,
  colMenuOpenUpward,
  setColMenuOpenUpward,
  colButtonRef,
  colMenuRef,
  creatingFolderInCol,
  setCreatingFolderInCol,
  newFolderName,
  setNewFolderName,
  openFolders,
  expandedExampleItems,
  selectedExample,
  isSearching,
  searchQuery,
  draggedItem,
  setDraggedItem,
  onExpandCollection,
  onToggleCollectionCollapse,
  onOpenCollectionTab,
  onCloseDrawer,
  onPullCloudDelta,
  onCreateRequestInCollection,
  onCreateFolder,
  onRequestDuplicateCollection,
  onRequestMoveCollection,
  setCollectionForPermission,
  onRequestDeleteCollection,
  onRunPerformanceCollection,
  onExportCollection,
  onExpandAllInCollection,
  onCollapseAllInCollection,
  onToggleFolder,
  onOpenFolder,
  onOpenFolderTab,
  onExpandAllInFolder,
  onCollapseAllInFolder,
  onToggleExampleItem,
  onSelectExample,
  onRenameExample,
  onDeleteExample,
  onSelectRequest,
  onRequestDeleteItem,
  onRequestMoveRequest,
  onRequestMoveFolder,
  onRequestDuplicateItem,
  onRequestExportItem,
  onRunPerformanceFolder,
  onReorderItem,
}) => {
  return (
    <div className="rounded-lg border border-line bg-card/40 p-1.5 transition" data-writer="yusuf-adiputera">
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
              if (e.key === 'Enter') onConfirmRenameCol(col.id);
              else if (e.key === 'Escape') setEditingColId(null);
            }}
            className="flex-1 min-w-0 rounded bg-card border border-sky-500/50 px-1.5 py-0.5 text-xs text-tx-primary focus:outline-none focus:ring-1 focus:ring-sky-400"
          />
          <button
            type="button"
            onClick={() => onConfirmRenameCol(col.id)}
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
              onExpandCollection(col.id);
            }
            onOpenCollectionTab(col.id);
            onCloseDrawer?.();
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
                onToggleCollectionCollapse(col);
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
                  void onPullCloudDelta();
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
                  void onPullCloudDelta();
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
                            onExpandCollection(col.id);
                            onCreateRequestInCollection(col.id, null, t('sidebar.defaults.newRequest'));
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
                            onExpandCollection(col.id);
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
                            onRequestDuplicateCollection(col, trigger);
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
                              onRequestMoveCollection(col);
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
                        onRunPerformanceCollection(e, col, 'functional');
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
                        onRunPerformanceCollection(e, col, 'chained');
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
                        onRunPerformanceCollection(e, col, 'performance');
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
                        onExportCollection(e, col);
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
                        onExpandAllInCollection(col);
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
                        onCollapseAllInCollection(col);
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
                            onRequestDeleteCollection(col);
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
                    onCreateFolder(col.id, null, trimmed);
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
                  onCreateFolder(col.id, null, trimmed);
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
                onToggleFolder={onToggleFolder}
                onOpenFolder={onOpenFolder}
                onOpenFolderTab={(colId, fId) => {
                  onOpenFolderTab(colId, fId);
                  onCloseDrawer?.();
                }}
                selectedContainerTabId={selectedContainerTabId}
                onExpandAllInFolder={onExpandAllInFolder}
                onCollapseAllInFolder={onCollapseAllInFolder}
                isSearching={isSearching}
                searchQuery={searchQuery}
                expandedExampleItems={expandedExampleItems}
                onToggleExampleItem={onToggleExampleItem}
                selectedExample={selectedExample}
                onSelectExample={(selection) => {
                  onSelectExample(selection);
                  onCloseDrawer?.();
                }}
                onRenameExample={onRenameExample}
                onDeleteExample={onDeleteExample}
                onSelectRequest={onSelectRequest}
                onRequestDelete={(targetItem) => onRequestDeleteItem(col.id, targetItem)}
                onRequestMove={onRequestMoveRequest}
                onRequestMoveFolder={onRequestMoveFolder}
                onRequestDuplicateItem={onRequestDuplicateItem}
                onRequestExportItem={onRequestExportItem}
                onRunPerformanceFolder={onRunPerformanceFolder}
                draggedItem={draggedItem}
                setDraggedItem={setDraggedItem}
                onReorderItem={onReorderItem}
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
};
