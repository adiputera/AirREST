import React, { useState, useEffect, useRef, useLayoutEffect } from 'react';
import { useBackHandler } from '../../lib/backNavigation';
import {
  Folder,
  FolderOpen,
  FileCode,
  ArrowUpRight,
  Play,
  Trash2,
  ChevronRight,
  ChevronDown,
  FolderPlus,
  Download,
  FolderInput,
  ChevronsUpDown,
  ChevronsDownUp,
  MoreVertical,
  Pencil,
  Check,
  X,
  Copy,
  BookOpen,
  Flame,
  Link2,
} from 'lucide-react';
import { useApiStore, type SelectedSavedExample } from '../../store/useApiStore';
import { CollectionItem, ApiRequest, RunnerMode } from '../../types/api';
import { MethodBadge } from '../MethodBadge';
import {
  getDisplayExampleSummaries,
  getItemExampleCount,
  makeFolderTabId,
  MAX_SAVED_EXAMPLE_NAME_RUNES,
  validateSavedExampleName,
} from '../../lib/examples';
import { t } from '../../i18n';
import { isDescendantOf } from '../../lib/treeHelper';
import { calculateOpenUpward, type DraggedItemState } from './sidebarUtils';

export interface FolderItemProps {
  item: CollectionItem;
  collectionId: string;
  level?: number;
  openFolders: Record<string, boolean>;
  onToggleFolder: (folderId: string, item: CollectionItem) => void;
  onOpenFolder: (folderId: string) => void;
  onOpenFolderTab?: (collectionId: string, folderId: string) => void;
  selectedContainerTabId?: string | null;
  onExpandAllInFolder: (item: CollectionItem) => void;
  onCollapseAllInFolder: (item: CollectionItem) => void;
  isSearching: boolean;
  searchQuery?: string;
  expandedExampleItems?: Record<string, boolean>;
  onToggleExampleItem?: (collectionId: string, item: CollectionItem) => void;
  selectedExample?: SelectedSavedExample | null;
  onSelectExample?: (selection: SelectedSavedExample) => void;
  onRenameExample?: (collectionId: string, itemId: string, exampleId: string, name: string) => Promise<void> | void;
  onDeleteExample?: (collectionId: string, itemId: string, exampleId: string, name: string) => void;
  onSelectRequest: (req: ApiRequest) => void;
  onRequestDelete: (item: CollectionItem) => void;
  onRequestMove: (item: CollectionItem, collectionId: string) => void;
  onRequestMoveFolder?: (item: CollectionItem, collectionId: string) => void;
  onRequestDuplicateItem?: (item: CollectionItem, collectionId: string, trigger?: HTMLElement | null) => void;
  onRequestExportItem?: (item: CollectionItem, collectionId: string) => void;
  onRunPerformanceFolder?: (folder: CollectionItem, collectionId: string, runnerMode?: RunnerMode) => void;
  draggedItem: DraggedItemState | null;
  setDraggedItem: (item: DraggedItemState | null) => void;
  onReorderItem: (
    collectionId: string,
    activeId: string,
    targetId: string,
    position: 'before' | 'after' | 'inside'
  ) => void;
  canEdit?: boolean;
  canExport?: boolean;
  exportDisabledReason?: string;
}

export const FolderItem: React.FC<FolderItemProps> = ({
  item,
  collectionId,
  level = 0,
  openFolders,
  onToggleFolder,
  onOpenFolder,
  onOpenFolderTab,
  selectedContainerTabId,
  onExpandAllInFolder,
  onCollapseAllInFolder,
  isSearching,
  searchQuery = '',
  expandedExampleItems = {},
  onToggleExampleItem,
  selectedExample,
  onSelectExample,
  onRenameExample,
  onDeleteExample,
  onSelectRequest,
  onRequestDelete,
  onRequestMove,
  onRequestMoveFolder,
  onRequestDuplicateItem,
  onRequestExportItem,
  onRunPerformanceFolder,
  draggedItem,
  setDraggedItem,
  onReorderItem,
  canEdit = true,
  canExport = true,
  exportDisabledReason = t('sidebar.policy.exportGenericDisabled'),
}) => {
  const isOpen = isSearching ? true : !!openFolders[item.id];
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  useBackHandler(isMenuOpen, () => setIsMenuOpen(false), 15);
  const [openUpward, setOpenUpward] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [isCreatingSubfolder, setIsCreatingSubfolder] = useState(false);
  const [subfolderName, setSubfolderName] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [editingName, setEditingName] = useState(item.name);

  useLayoutEffect(() => {
    if (isMenuOpen && buttonRef.current && menuRef.current) {
      const actualHeight = menuRef.current.offsetHeight;
      const upward = calculateOpenUpward(buttonRef.current, actualHeight);
      if (upward !== openUpward) {
        setOpenUpward(upward);
      }
    }
  }, [isMenuOpen, openUpward]);

  const [dropPosition, setDropPosition] = useState<'before' | 'after' | 'inside' | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);

  const collections = useApiStore((state) => state.collections);
  const currentCol = collections.find((c) => c.id === collectionId);
  const collectionItems = currentCol?.items || [];

  const createFolder = useApiStore((state) => state.createFolder);
  const createRequestInCollection = useApiStore((state) => state.createRequestInCollection);
  const renameCollectionItem = useApiStore((state) => state.renameCollectionItem);
  const [editingExampleId, setEditingExampleId] = useState<string | null>(null);
  const [editingExampleName, setEditingExampleName] = useState('');

  const handleConfirmRenameExample = async (exampleId: string, originalName: string) => {
    const validation = validateSavedExampleName(editingExampleName);
    if (validation.valid && validation.name !== originalName && onRenameExample) {
      await onRenameExample(collectionId, item.id, exampleId, validation.name);
    }
    setEditingExampleId(null);
  };

  useEffect(() => {
    if (!isEditing) {
      setEditingName(item.name);
    }
  }, [item.name, isEditing]);

  const handleConfirmRename = () => {
    const trimmed = editingName.trim();
    if (trimmed && trimmed !== item.name) {
      renameCollectionItem(collectionId, item.id, trimmed);
    } else {
      setEditingName(item.name);
    }
    setIsEditing(false);
  };

  const isBeingDragged = draggedItem?.id === item.id;

  const handleDragStart = (e: React.DragEvent) => {
    if (!canEdit) return;
    e.stopPropagation();
    setDraggedItem({
      id: item.id,
      type: item.type,
      collectionId,
      name: item.name,
    });
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', item.id);
  };

  const handleDragEnd = () => {
    setDraggedItem(null);
    setDropPosition(null);
    setIsForbidden(false);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!canEdit || !draggedItem) return;
    e.stopPropagation();

    // 1. Cross-collection move via drag-and-drop is forbidden: pointer not allowed!
    if (draggedItem.collectionId !== collectionId) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'none';
      if (!isForbidden) setIsForbidden(true);
      if (dropPosition !== null) setDropPosition(null);
      return;
    }

    // 2. Self drop is forbidden
    if (draggedItem.id === item.id) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'none';
      if (!isForbidden) setIsForbidden(true);
      if (dropPosition !== null) setDropPosition(null);
      return;
    }

    // 3. Circular folder dependency is forbidden (cannot drop parent into child/descendant)
    if (
      draggedItem.type === 'folder' &&
      isDescendantOf(collectionItems, draggedItem.id, item.id)
    ) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'none';
      if (!isForbidden) setIsForbidden(true);
      if (dropPosition !== null) setDropPosition(null);
      return;
    }

    // Valid drop target!
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (isForbidden) setIsForbidden(false);

    const rect = e.currentTarget.getBoundingClientRect();
    const offsetY = e.clientY - rect.top;
    const height = rect.height;

    let pos: 'before' | 'after' | 'inside';
    if (item.type === 'folder') {
      if (offsetY < height * 0.28) {
        pos = 'before';
      } else if (offsetY > height * 0.72) {
        pos = 'after';
      } else {
        pos = 'inside';
      }
    } else {
      if (offsetY < height * 0.5) {
        pos = 'before';
      } else {
        pos = 'after';
      }
    }

    if (dropPosition !== pos) {
      setDropPosition(pos);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setDropPosition(null);
      setIsForbidden(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!draggedItem) {
      if (dropPosition !== null) setDropPosition(null);
      if (isForbidden) setIsForbidden(false);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (!canEdit) return;

    const currentPos = dropPosition;
    const forbidden = isForbidden;
    setDropPosition(null);
    setIsForbidden(false);

    if (forbidden || !currentPos) {
      return;
    }

    if (draggedItem.collectionId !== collectionId || draggedItem.id === item.id) {
      return;
    }

    if (currentPos === 'inside') {
      onOpenFolder(item.id);
    }

    onReorderItem(collectionId, draggedItem.id, item.id, currentPos);
    setDraggedItem(null);
  };

  const handleCreateRequest = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsMenuOpen(false);
    onOpenFolder(item.id);
    createRequestInCollection(collectionId, item.id, t('sidebar.defaults.newRequest'));
  };

  const handleStartCreateSubfolder = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsMenuOpen(false);
    onOpenFolder(item.id);
    setIsCreatingSubfolder(true);
    setSubfolderName('');
  };

  const handleConfirmCreateSubfolder = () => {
    const trimmed = subfolderName.trim() || t('sidebar.defaults.newFolder');
    createFolder(collectionId, item.id, trimmed);
    setIsCreatingSubfolder(false);
    setSubfolderName('');
  };

  if (item.type === 'folder') {
    return (
      <div className="select-none">
        {isEditing ? (
          <div
            className="flex items-center gap-1.5 py-1 px-2 rounded-md bg-card border border-sky-500/40 text-xs font-medium my-0.5"
            style={{ paddingLeft: `${Math.max(level * 12, 8)}px` }}
            onClick={(e) => e.stopPropagation()}
          >
            {isOpen ? (
              <FolderOpen className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400 shrink-0" />
            ) : (
              <Folder className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400 shrink-0" />
            )}
            <input
              type="text"
              autoFocus
              value={editingName}
              onChange={(e) => setEditingName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleConfirmRename();
                else if (e.key === 'Escape') {
                  setEditingName(item.name);
                  setIsEditing(false);
                }
              }}
              className="flex-1 min-w-0 rounded bg-element px-1.5 py-0.5 text-xs text-tx-primary focus:outline-none focus:ring-1 focus:ring-sky-400"
            />
            <button
              type="button"
              onClick={handleConfirmRename}
              className="p-1 text-emerald-500 dark:text-emerald-400 hover:text-emerald-600 dark:hover:text-emerald-300 transition"
              title={t('sidebar.actions.saveName')}
            >
              <Check className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingName(item.name);
                setIsEditing(false);
              }}
              className="p-1 text-tx-muted hover:text-tx-primary transition"
              title={t('common.actions.cancel')}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <div
            draggable={canEdit && !isCreatingSubfolder}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => {
              if (!isOpen) onOpenFolder(item.id);
              onOpenFolderTab?.(collectionId, item.id);
            }}
            className={`group relative flex items-center gap-1.5 py-1 px-2 rounded-md transition text-xs font-medium ${
              isForbidden
                ? 'cursor-not-allowed bg-rose-500/10 text-rose-500 dark:text-rose-300'
                : isBeingDragged
                ? 'opacity-40 bg-element cursor-grabbing'
                : dropPosition === 'inside'
                ? 'bg-sky-500/20 ring-1 ring-sky-400/60 text-tx-primary cursor-pointer'
                : selectedContainerTabId === makeFolderTabId(collectionId, item.id)
                ? 'bg-sky-500/15 text-tx-primary ring-1 ring-sky-500/30 cursor-pointer'
                : 'hover:bg-hover text-tx-secondary hover:text-tx-primary cursor-pointer'
            }`}
            style={{ paddingLeft: `${Math.max(level * 12, 8)}px` }}
          >
            {dropPosition === 'before' && !isForbidden && (
              <div className="absolute top-0 left-0 right-0 h-0.5 bg-sky-400 z-30 shadow-[0_0_8px_rgba(56,189,248,0.9)] pointer-events-none flex items-center">
                <div className="w-1.5 h-1.5 rounded-full bg-sky-400 -ml-0.5" />
              </div>
            )}
            {dropPosition === 'after' && !isForbidden && (
              <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-sky-400 z-30 shadow-[0_0_8px_rgba(56,189,248,0.9)] pointer-events-none flex items-center">
                <div className="w-1.5 h-1.5 rounded-full bg-sky-400 -ml-0.5" />
              </div>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFolder(item.id, item);
              }}
              aria-label={
                isOpen
                  ? t('sidebar.collections.collapseAria', { name: item.name })
                  : t('sidebar.collections.expandAria', { name: item.name })
              }
              title={isOpen ? t('sidebar.collections.collapseFolderTitle') : t('sidebar.collections.expandFolderTitle')}
              className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-tx-muted hover:bg-element hover:text-tx-primary transition cursor-pointer"
            >
              {isOpen ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0" />
              )}
            </button>
            {isOpen ? (
              <FolderOpen className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400 shrink-0" />
            ) : (
              <Folder className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400 shrink-0" />
            )}
            <span
              className="truncate flex-1 text-tx-primary"
              title={canEdit ? t('sidebar.collections.doubleClickRename', { name: item.name }) : item.name}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (!canEdit) return;
                setIsEditing(true);
                setEditingName(item.name);
              }}
            >
              {item.name}
            </span>
            <span className="text-[10px] text-tx-muted font-mono mr-1">
              {item.items?.length || 0}
            </span>

            <div
              className={`items-center gap-0.5 shrink-0 transition ${
                isMenuOpen ? 'flex' : 'hidden max-md:flex group-hover:flex group-focus-within:flex'
              }`}
            >
              {/* Folder Options 3-Dots Button */}
              <div className="relative">
                <button
                  ref={buttonRef}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!isMenuOpen) {
                      setOpenUpward(calculateOpenUpward(buttonRef.current, 200));
                    }
                    setIsMenuOpen(!isMenuOpen);
                  }}
                  className="rounded p-0.5 text-tx-muted hover:text-sky-500 hover:bg-hover transition"
                  title={t('sidebar.folder.optionsTitle')}
                >
                  <MoreVertical className="h-3.5 w-3.5" />
                </button>

                {isMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsMenuOpen(false);
                      }}
                    />
                    <div
                      ref={menuRef}
                      onClick={(e) => e.stopPropagation()}
                      className={`absolute right-0 ${
                        openUpward ? 'bottom-full mb-1 origin-bottom-right' : 'top-full mt-1 origin-top-right'
                      } z-50 w-44 rounded-lg border border-line bg-card p-1 shadow-xl animate-in fade-in zoom-in-95 duration-100`}
                    >
                      {canEdit && (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setIsMenuOpen(false);
                              setIsEditing(true);
                              setEditingName(item.name);
                            }}
                            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-sky-500 transition"
                          >
                            <Pencil className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                            <span>{t('sidebar.menu.renameFolder')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setIsMenuOpen(false);
                              onRequestMoveFolder?.(item, collectionId);
                            }}
                            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-amber-500 transition"
                          >
                            <FolderInput className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
                            <span>{t('sidebar.menu.moveFolder')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setIsMenuOpen(false);
                              onRequestDuplicateItem?.(item, collectionId, buttonRef.current);
                            }}
                            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-sky-500 transition"
                          >
                            <Copy className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                            <span>{t('sidebar.menu.duplicateFolder')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleCreateRequest}
                            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-sky-500 transition"
                          >
                            <FileCode className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                            <span>{t('sidebar.menu.newRequest')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleStartCreateSubfolder}
                            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-amber-500 transition"
                          >
                            <FolderPlus className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
                            <span>{t('sidebar.menu.newSubfolder')}</span>
                          </button>
                          <div className="my-1 border-t border-line" />
                        </>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsMenuOpen(false);
                          onRunPerformanceFolder?.(item, collectionId, 'functional');
                        }}
                        className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-emerald-500 transition"
                      >
                        <Play className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
                        <span>{t('sidebar.menu.runFolder')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsMenuOpen(false);
                          onRunPerformanceFolder?.(item, collectionId, 'chained');
                        }}
                        className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-violet-500 transition"
                      >
                        <Link2 className="h-3.5 w-3.5 text-violet-500 dark:text-violet-400" />
                        <span>{t('sidebar.menu.chainedRun')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsMenuOpen(false);
                          onRunPerformanceFolder?.(item, collectionId, 'performance');
                        }}
                        className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-amber-500 transition"
                      >
                        <Flame className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
                        <span>{t('sidebar.menu.performanceTest')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={!canExport}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!canExport) return;
                          setIsMenuOpen(false);
                          onRequestExportItem?.(item, collectionId);
                        }}
                        title={!canExport ? exportDisabledReason : undefined}
                        className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-sky-500 transition disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <Download className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                        <span>{t('sidebar.menu.exportFolder')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsMenuOpen(false);
                          onExpandAllInFolder(item);
                        }}
                        className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                      >
                        <ChevronsUpDown className="h-3.5 w-3.5 text-tx-muted" />
                        <span>{t('sidebar.menu.expandAll')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsMenuOpen(false);
                          onCollapseAllInFolder(item);
                        }}
                        className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                      >
                        <ChevronsDownUp className="h-3.5 w-3.5 text-tx-muted" />
                        <span>{t('sidebar.menu.collapseAll')}</span>
                      </button>
                      {canEdit && (
                        <>
                          <div className="my-1 border-t border-line" />
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setIsMenuOpen(false);
                              onRequestDelete(item);
                            }}
                            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-rose-500 dark:text-rose-400 hover:bg-rose-500/10 transition"
                          >
                            <Trash2 className="h-3.5 w-3.5 text-rose-500 dark:text-rose-400" />
                            <span>{t('sidebar.menu.deleteFolder')}</span>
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

        {/* Inline Subfolder creation */}
        {isOpen && isCreatingSubfolder && (
          <div
            className="flex items-center gap-1.5 py-1 px-2 border-l border-line ml-3.5 mt-0.5"
            style={{ paddingLeft: `${Math.max((level + 1) * 12, 8)}px` }}
            onClick={(e) => e.stopPropagation()}
          >
            <Folder className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400 shrink-0" />
            <input
              type="text"
              autoFocus
              value={subfolderName}
              onChange={(e) => setSubfolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleConfirmCreateSubfolder();
                else if (e.key === 'Escape') setIsCreatingSubfolder(false);
              }}
              placeholder={t('sidebar.inputs.folderPlaceholder')}
              className="w-full rounded bg-card border border-sky-500/50 px-2 py-0.5 text-xs text-tx-primary placeholder-tx-faint focus:outline-none"
            />
            <button
              type="button"
              onClick={handleConfirmCreateSubfolder}
              className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-500/30"
            >
              {t('sidebar.actions.addCollection')}
            </button>
            <button
              type="button"
              onClick={() => setIsCreatingSubfolder(false)}
              className="rounded px-1 py-0.5 text-[10px] text-tx-muted hover:text-tx-primary"
            >
              ✕
            </button>
          </div>
        )}

        {isOpen && (!item.items || item.items.length === 0) && !isCreatingSubfolder && (
          <div
            onDragOver={(e) => {
              if (!draggedItem) return;
              if (draggedItem.collectionId !== collectionId) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'none';
                return;
              }
              if (
                draggedItem.id === item.id ||
                (draggedItem.type === 'folder' && isDescendantOf(collectionItems, draggedItem.id, item.id))
              ) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'none';
                return;
              }
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
            }}
            onDrop={(e) => {
              if (!draggedItem) return;
              e.preventDefault();
              e.stopPropagation();
              if (draggedItem.collectionId !== collectionId || draggedItem.id === item.id) return;
              if (draggedItem.type === 'folder' && isDescendantOf(collectionItems, draggedItem.id, item.id)) return;
              onReorderItem(collectionId, draggedItem.id, item.id, 'inside');
              setDraggedItem(null);
            }}
            className="ml-3.5 mt-0.5 border-l border-line pl-3 py-1 text-[10px] text-tx-faint hover:text-sky-500 hover:bg-sky-500/10 rounded transition select-none"
          >
            {t('sidebar.collections.emptyFolderDropHere')}
          </div>
        )}

        {isOpen && item.items && item.items.length > 0 && (
          <div className="border-l border-line ml-3.5 mt-0.5">
            {item.items.map((child) => (
              <FolderItem
                key={child.id}
                item={child}
                collectionId={collectionId}
                level={level + 1}
                openFolders={openFolders}
                onToggleFolder={onToggleFolder}
                onOpenFolder={onOpenFolder}
                onOpenFolderTab={onOpenFolderTab}
                selectedContainerTabId={selectedContainerTabId}
                onExpandAllInFolder={onExpandAllInFolder}
                onCollapseAllInFolder={onCollapseAllInFolder}
                isSearching={isSearching}
                searchQuery={searchQuery}
                expandedExampleItems={expandedExampleItems}
                onToggleExampleItem={onToggleExampleItem}
                selectedExample={selectedExample}
                onSelectExample={onSelectExample}
                onRenameExample={onRenameExample}
                onDeleteExample={onDeleteExample}
                onSelectRequest={onSelectRequest}
                onRequestDelete={onRequestDelete}
                onRequestMove={onRequestMove}
                onRequestMoveFolder={onRequestMoveFolder}
                onRequestDuplicateItem={onRequestDuplicateItem}
                onRequestExportItem={onRequestExportItem}
                onRunPerformanceFolder={onRunPerformanceFolder}
                draggedItem={draggedItem}
                setDraggedItem={setDraggedItem}
                onReorderItem={onReorderItem}
                canEdit={canEdit}
                canExport={canExport}
                exportDisabledReason={exportDisabledReason}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  // Request item
  if (!item.request) return null;

  if (isEditing) {
    return (
      <div
        className="flex items-center gap-1.5 py-1 px-2 rounded-md bg-card border border-sky-500/40 text-xs font-medium my-0.5"
        style={{ paddingLeft: `${Math.max(level * 12, 8)}px` }}
        onClick={(e) => e.stopPropagation()}
      >
        <MethodBadge method={item.request.method} size="sm" />
        <input
          type="text"
          autoFocus
          value={editingName}
          onChange={(e) => setEditingName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleConfirmRename();
            else if (e.key === 'Escape') {
              setEditingName(item.name);
              setIsEditing(false);
            }
          }}
          className="flex-1 min-w-0 rounded bg-element px-1.5 py-0.5 text-xs text-tx-primary focus:outline-none focus:ring-1 focus:ring-sky-400"
        />
        <button
          type="button"
          onClick={handleConfirmRename}
          className="p-1 text-emerald-500 dark:text-emerald-400 hover:text-emerald-600 dark:hover:text-emerald-300 transition"
          title={t('sidebar.actions.saveName')}
        >
          <Check className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            setEditingName(item.name);
            setIsEditing(false);
          }}
          className="p-1 text-tx-muted hover:text-tx-primary transition"
          title={t('common.actions.cancel')}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  const exampleCount = getItemExampleCount(item);
  const displaySummaries = getDisplayExampleSummaries(item);
  const searchTokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hasMatchingExample =
    isSearching &&
    searchTokens.length > 0 &&
    displaySummaries.some((ex) => {
      const exText = `${ex.name || ''} ${ex.code} ${ex.status || ''}`.toLowerCase();
      return searchTokens.every((tok) => exText.includes(tok));
    });
  const isExamplesExpanded = exampleCount > 0 && (hasMatchingExample || !!expandedExampleItems[item.id]);

  return (
    <div className="select-none">
    <div
      draggable={canEdit}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={() => {
        const resolvedId = item.request?.id || item.id;
        onSelectRequest({
          ...item.request!,
          id: resolvedId,
          name: item.name || item.request?.name || t('sidebar.defaults.untitledRequest'),
        });
      }}
      className={`group relative flex items-center gap-1.5 py-1.5 px-2 rounded-md transition text-xs ${
        isForbidden
          ? 'cursor-not-allowed bg-rose-500/10 text-rose-500 dark:text-rose-300'
          : isBeingDragged
          ? 'opacity-40 bg-element cursor-grabbing'
          : 'hover:bg-hover text-tx-secondary hover:text-tx-primary cursor-pointer'
      }`}
      style={{ paddingLeft: `${Math.max(level * 12, 8)}px` }}
    >
      {dropPosition === 'before' && !isForbidden && (
        <div className="absolute top-0 left-0 right-0 h-0.5 bg-sky-400 z-30 shadow-[0_0_8px_rgba(56,189,248,0.9)] pointer-events-none flex items-center">
          <div className="w-1.5 h-1.5 rounded-full bg-sky-400 -ml-0.5" />
        </div>
      )}
      {dropPosition === 'after' && !isForbidden && (
        <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-sky-400 z-30 shadow-[0_0_8px_rgba(56,189,248,0.9)] pointer-events-none flex items-center">
          <div className="w-1.5 h-1.5 rounded-full bg-sky-400 -ml-0.5" />
        </div>
      )}
      {exampleCount > 0 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleExampleItem?.(collectionId, item);
          }}
          className="rounded p-0.5 text-tx-faint hover:bg-hover hover:text-tx-primary transition shrink-0"
          aria-label={isExamplesExpanded ? t('sidebar.examples.collapseAria') : t('sidebar.examples.expandAria')}
          title={t('sidebar.examples.countTitle', {
            count: exampleCount,
            noun: exampleCount === 1 ? t('sidebar.examples.exampleSingular') : t('sidebar.examples.examplePlural'),
          })}
        >
          {isExamplesExpanded ? (
            <ChevronDown className="h-3 w-3" />
          ) : (
            <ChevronRight className="h-3 w-3" />
          )}
        </button>
      )}
      <MethodBadge method={item.request.method} size="sm" />
      <span
        className="truncate flex-1 group-hover:text-tx-primary"
        title={canEdit ? t('sidebar.collections.doubleClickRename', { name: item.name }) : item.name}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (!canEdit) return;
          setIsEditing(true);
          setEditingName(item.name);
        }}
      >
        {item.name}
      </span>
      {(canEdit || canExport) && (
        <div
          className={`items-center gap-0.5 transition shrink-0 ${
            isMenuOpen ? 'flex' : 'hidden max-md:flex group-hover:flex group-focus-within:flex'
          }`}
        >
        <div className="relative">
          <button
            ref={buttonRef}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (!isMenuOpen) {
                setOpenUpward(calculateOpenUpward(buttonRef.current, 175));
              }
              setIsMenuOpen(!isMenuOpen);
            }}
            className="rounded p-0.5 text-tx-muted hover:text-sky-500 hover:bg-hover transition"
            title={t('sidebar.request.optionsTitle')}
          >
            <MoreVertical className="h-3 w-3" />
          </button>

          {isMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsMenuOpen(false);
                }}
              />
              <div
                ref={menuRef}
                onClick={(e) => e.stopPropagation()}
                className={`absolute right-0 ${
                  openUpward ? 'bottom-full mb-1 origin-bottom-right' : 'top-full mt-1 origin-top-right'
                } z-50 w-40 rounded-lg border border-line bg-card p-1 shadow-xl animate-in fade-in zoom-in-95 duration-100`}
              >
                {canEdit && (
                  <>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsMenuOpen(false);
                        setIsEditing(true);
                        setEditingName(item.name);
                      }}
                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-sky-500 transition"
                    >
                      <Pencil className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                      <span>{t('sidebar.menu.renameRequest')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsMenuOpen(false);
                        onRequestMove(item, collectionId);
                      }}
                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-amber-500 transition"
                    >
                      <FolderInput className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
                      <span>{t('sidebar.menu.moveRequest')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsMenuOpen(false);
                        onRequestDuplicateItem?.(item, collectionId, buttonRef.current);
                      }}
                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-sky-500 transition"
                    >
                      <Copy className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                      <span>{t('sidebar.menu.duplicateRequest')}</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  disabled={!canExport}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!canExport) return;
                    setIsMenuOpen(false);
                    onRequestExportItem?.(item, collectionId);
                  }}
                  title={!canExport ? exportDisabledReason : undefined}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-tx-secondary hover:bg-hover hover:text-sky-500 transition disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Download className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                  <span>{t('sidebar.menu.exportRequest')}</span>
                </button>
                {canEdit && (
                  <>
                    <div className="my-1 border-t border-line" />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsMenuOpen(false);
                        onRequestDelete(item);
                      }}
                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-rose-500 hover:bg-rose-500/10 transition"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                      <span>{t('sidebar.menu.deleteRequest')}</span>
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
        <ArrowUpRight className="h-3 w-3 text-tx-faint group-hover:text-tx-muted transition" />
      </div>
      )}
    </div>
    {isExamplesExpanded && (
      <div
        className="border-l border-line ml-4 mt-0.5 space-y-0.5"
        draggable={false}
        onDragStart={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {displaySummaries.length === 0 ? (
          <div className="px-2 py-1 text-[10px] text-tx-muted italic" style={{ paddingLeft: `${Math.max((level + 1) * 12, 12)}px` }}>
            {t('sidebar.examples.loading')}
          </div>
        ) : (
          displaySummaries.map((ex) => {
            const isSelected =
              selectedExample?.collectionId === collectionId &&
              selectedExample?.itemId === item.id &&
              selectedExample?.exampleId === ex.id;
            if (editingExampleId === ex.id) {
              return (
                <div
                  key={ex.id}
                  draggable={false}
                  onClick={(e) => e.stopPropagation()}
                  className="flex items-center gap-1 py-1 px-2 rounded bg-card border border-sky-500/40 text-[11px]"
                  style={{ paddingLeft: `${Math.max((level + 1) * 12, 10)}px` }}
                >
                  <BookOpen className="h-3 w-3 shrink-0 text-sky-500" />
                  <input
                    type="text"
                    autoFocus
                    maxLength={MAX_SAVED_EXAMPLE_NAME_RUNES}
                    value={editingExampleName}
                    onChange={(e) => setEditingExampleName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleConfirmRenameExample(ex.id, ex.name);
                      else if (e.key === 'Escape') setEditingExampleId(null);
                    }}
                    className="flex-1 min-w-0 rounded bg-element px-1.5 py-0.5 text-[11px] text-tx-primary focus:outline-none focus:ring-1 focus:ring-sky-400"
                  />
                  <button
                    type="button"
                    onClick={() => void handleConfirmRenameExample(ex.id, ex.name)}
                    className="p-0.5 text-emerald-500"
                    title={t('sidebar.actions.saveName')}
                  >
                    <Check className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingExampleId(null)}
                    className="p-0.5 text-tx-muted hover:text-tx-primary"
                    title={t('common.actions.cancel')}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            }
            return (
              <div
                key={ex.id}
                draggable={false}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectExample?.({
                    collectionId,
                    itemId: item.id,
                    exampleId: ex.id,
                  });
                }}
                className={`group/ex flex items-center gap-1.5 py-1 px-2 rounded-md text-[11px] cursor-pointer transition ${
                  isSelected
                    ? 'bg-sky-500/15 text-sky-600 dark:text-sky-300 font-medium'
                    : 'text-tx-muted hover:bg-hover hover:text-tx-primary'
                }`}
                style={{ paddingLeft: `${Math.max((level + 1) * 12, 10)}px` }}
                title={t('sidebar.examples.rowTitle', { code: ex.code, status: ex.status, name: ex.name })}
              >
                <BookOpen className="h-3 w-3 shrink-0 text-sky-500/80" />
                <span className="font-mono text-[10px] text-tx-faint shrink-0">{ex.code}</span>
                <span
                  className="truncate flex-1"
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (!canEdit) return;
                    setEditingExampleId(ex.id);
                    setEditingExampleName(ex.name);
                  }}
                >
                  {ex.name}
                </span>
                {canEdit && (
                  <div className="hidden group-hover/ex:flex max-md:flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingExampleId(ex.id);
                        setEditingExampleName(ex.name);
                      }}
                      className="rounded p-0.5 text-tx-muted hover:text-sky-500"
                      title={t('sidebar.examples.renameTitle')}
                    >
                      <Pencil className="h-2.5 w-2.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteExample?.(collectionId, item.id, ex.id, ex.name);
                      }}
                      className="rounded p-0.5 text-tx-muted hover:text-rose-500"
                      title={t('sidebar.examples.deleteTitle')}
                    >
                      <Trash2 className="h-2.5 w-2.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    )}
    </div>
  );
};
