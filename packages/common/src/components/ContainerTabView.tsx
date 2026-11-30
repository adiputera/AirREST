'use client';

import React, { useMemo, useState, useEffect } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Edit3,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Layers,
  List,
  Lock,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { useApiStore } from '../store/useApiStore';
import { canModifyCollection } from '../lib/jwt';
import { findCollectionItemById } from '../lib/examples';
import { findItemBreadcrumbPath } from '../lib/requestDiff';
import { extractDescriptionSnippet } from '../lib/markdownRenderer';
import { MethodBadge } from './MethodBadge';
import { MarkdownDescriptionPanel } from './MarkdownDescriptionPanel';
import type { CollectionItem } from '../types/api';

function countTreeItems(items: CollectionItem[] = []): { folders: number; requests: number } {
  let folders = 0;
  let requests = 0;
  const walk = (list: CollectionItem[]) => {
    for (const item of list) {
      if (!item) continue;
      if (item.type === 'folder') {
        folders += 1;
        if (Array.isArray(item.items)) walk(item.items);
      } else if (item.type === 'request') {
        requests += 1;
      }
    }
  };
  walk(items);
  return { folders, requests };
}

function filterTreeItems(items: CollectionItem[] = [], query: string): CollectionItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;

  const walk = (list: CollectionItem[]): CollectionItem[] => {
    const matched: CollectionItem[] = [];
    for (const item of list) {
      if (!item) continue;
      if (item.type === 'folder') {
        const nameMatch = item.name.toLowerCase().includes(q);
        const descMatch = (item.description || '').toLowerCase().includes(q);
        const filteredChildren = walk(item.items || []);
        if (nameMatch || descMatch || filteredChildren.length > 0) {
          matched.push({
            ...item,
            items: nameMatch || descMatch ? item.items || [] : filteredChildren,
          });
        }
      } else if (item.type === 'request') {
        const req = item.request;
        const haystack = [
          item.name,
          req?.name || '',
          req?.method || '',
          req?.url || '',
          req?.description || item.description || '',
        ]
          .join(' ')
          .toLowerCase();
        if (haystack.includes(q)) {
          matched.push(item);
        }
      }
    }
    return matched;
  };
  return walk(items);
}

export const ContainerTabView: React.FC = () => {
  const collections = useApiStore((state) => state.collections);
  const openContainerTabs = useApiStore((state) => state.openContainerTabs);
  const selectedContainerTabId = useApiStore((state) => state.selectedContainerTabId);
  const containerDescriptionDrafts = useApiStore((state) => state.containerDescriptionDrafts);
  const containerActiveSectionById = useApiStore((state) => state.containerActiveSectionById);
  const workspaceMode = useApiStore((state) => state.workspaceMode);
  const cloudConfig = useApiStore((state) => state.cloudConfig);

  const openCollectionTab = useApiStore((state) => state.openCollectionTab);
  const openFolderTab = useApiStore((state) => state.openFolderTab);
  const closeContainerTab = useApiStore((state) => state.closeContainerTab);
  const setContainerDescriptionDraft = useApiStore((state) => state.setContainerDescriptionDraft);
  const setContainerActiveSection = useApiStore((state) => state.setContainerActiveSection);
  const renameCollection = useApiStore((state) => state.renameCollection);
  const renameCollectionItem = useApiStore((state) => state.renameCollectionItem);
  const updateCollectionDescription = useApiStore((state) => state.updateCollectionDescription);
  const updateItemDescription = useApiStore((state) => state.updateItemDescription);
  const createFolder = useApiStore((state) => state.createFolder);
  const createRequestInCollection = useApiStore((state) => state.createRequestInCollection);
  const openRequestInTab = useApiStore((state) => state.openRequestInTab);

  const [isRenaming, setIsRenaming] = useState(false);
  const [renameInput, setRenameInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedFolderIds, setExpandedFolderIds] = useState<Record<string, boolean>>({});
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [saveError, setSaveError] = useState<string | null>(null);

  const containerTab = useMemo(
    () => (openContainerTabs || []).find((tab) => tab.id === selectedContainerTabId) || null,
    [openContainerTabs, selectedContainerTabId],
  );

  const collection = useMemo(
    () => (containerTab ? collections.find((c) => c.id === containerTab.collectionId) || null : null),
    [collections, containerTab],
  );

  const folderItem = useMemo(() => {
    if (!containerTab || containerTab.kind !== 'folder' || !containerTab.folderId || !collection) {
      return null;
    }
    const found = findCollectionItemById(collection.items, containerTab.folderId);
    return found && found.type === 'folder' ? found : null;
  }, [collection, containerTab]);

  // Reset transient inputs when switching container tabs
  useEffect(() => {
    setIsRenaming(false);
    setSearchQuery('');
    setIsCreatingFolder(false);
    setNewFolderName('');
    setSaveError(null);
  }, [selectedContainerTabId]);

  if (!containerTab) return null;

  const isFolder = containerTab.kind === 'folder';
  const targetExists = isFolder ? Boolean(collection && folderItem) : Boolean(collection);

  if (!targetExists || !collection) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-card text-tx-muted">
          {isFolder ? <Folder className="h-5 w-5" /> : <Layers className="h-5 w-5" />}
        </div>
        <h2 className="text-sm font-semibold text-tx-primary">
          {isFolder ? 'Folder no longer exists' : 'Collection no longer exists'}
        </h2>
        <p className="mt-1 max-w-sm text-xs text-tx-muted">
          This item may have been deleted or moved in another session.
        </p>
        <button
          type="button"
          onClick={() => closeContainerTab(containerTab.id)}
          className="mt-4 rounded-md border border-line bg-card px-3 py-1.5 text-xs font-medium text-tx-primary hover:bg-hover transition cursor-pointer"
        >
          Close Tab
        </button>
      </div>
    );
  }

  const canEdit =
    canModifyCollection(collection.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role) &&
    !collection.isPartial &&
    !collection._needsMoveReconciliation;

  const entityName = isFolder ? folderItem!.name : collection.name;
  const savedDescription = isFolder ? (folderItem!.description || '') : (collection.description || '');
  const hasDraft = Object.prototype.hasOwnProperty.call(containerDescriptionDrafts || {}, containerTab.id);
  const currentDescription = hasDraft ? containerDescriptionDrafts[containerTab.id] : savedDescription;
  const isDirty = hasDraft && currentDescription !== savedDescription;
  const activeSection: 'description' | 'requests' =
    (containerActiveSectionById || {})[containerTab.id] || 'description';

  const childItems = isFolder ? (folderItem!.items || []) : (collection.items || []);
  const counts = countTreeItems(childItems);
  const filteredItems = filterTreeItems(childItems, searchQuery);

  const breadcrumbs = isFolder && containerTab.folderId
    ? findItemBreadcrumbPath(collections, containerTab.folderId, {
        collectionId: collection.id,
        includeSelf: false,
      })
    : [];

  const handleStartRename = () => {
    if (!canEdit) return;
    setRenameInput(entityName);
    setIsRenaming(true);
  };

  const handleConfirmRename = () => {
    const trimmed = renameInput.trim();
    setIsRenaming(false);
    if (!trimmed || trimmed === entityName) return;
    if (isFolder && folderItem) {
      renameCollectionItem(collection.id, folderItem.id, trimmed);
    } else {
      renameCollection(collection.id, trimmed);
    }
  };

  const handleDraftChange = (nextVal: string) => {
    setSaveError(null);
    if (nextVal === savedDescription) {
      setContainerDescriptionDraft(containerTab.id, undefined);
    } else {
      setContainerDescriptionDraft(containerTab.id, nextVal);
    }
  };

  const handleSaveDescription = (): boolean => {
    const res = isFolder && folderItem
      ? updateItemDescription(collection.id, folderItem.id, currentDescription)
      : updateCollectionDescription(collection.id, currentDescription);
    if (!res.success) {
      setSaveError(res.error || 'Failed to save description.');
      return false;
    }
    setSaveError(null);
    return true;
  };

  const handleCancelDescription = () => {
    setSaveError(null);
    setContainerDescriptionDraft(containerTab.id, undefined);
  };

  const handleCreateRequest = () => {
    if (!canEdit) return;
    createRequestInCollection(collection.id, isFolder && folderItem ? folderItem.id : null, 'New Request');
  };

  const handleConfirmCreateFolder = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed || !canEdit) return;
    createFolder(collection.id, trimmed, isFolder && folderItem ? folderItem.id : undefined);
    setNewFolderName('');
    setIsCreatingFolder(false);
  };

  const toggleSubfolder = (folderId: string) => {
    setExpandedFolderIds((prev) => ({ ...prev, [folderId]: !prev[folderId] }));
  };

  const renderTreeRows = (items: CollectionItem[], depth = 0): React.ReactNode => {
    return items.map((item) => {
      if (item.type === 'folder') {
        const isSearching = searchQuery.trim().length > 0;
        const isExpanded = isSearching ? true : (expandedFolderIds[item.id] ?? depth === 0);
        const subCounts = countTreeItems(item.items || []);
        const snippet = extractDescriptionSnippet(item.description, 100);
        return (
          <div key={item.id}>
            <div
              className="group flex items-center gap-2 rounded-lg border border-transparent px-2.5 py-2 hover:border-line hover:bg-hover/60 transition"
              style={{ paddingLeft: `${depth * 20 + 10}px` }}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleSubfolder(item.id);
                }}
                aria-label={isExpanded ? `Collapse ${item.name}` : `Expand ${item.name}`}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-tx-muted hover:bg-element hover:text-tx-primary transition cursor-pointer"
              >
                {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => openFolderTab(collection.id, item.id)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
              >
                {isExpanded ? (
                  <FolderOpen className="h-4 w-4 shrink-0 text-sky-500 dark:text-sky-400" />
                ) : (
                  <Folder className="h-4 w-4 shrink-0 text-sky-500 dark:text-sky-400" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-xs font-semibold text-tx-primary group-hover:text-sky-500 dark:group-hover:text-sky-400 transition">
                      {item.name}
                    </span>
                    <span className="shrink-0 rounded-full border border-line bg-element px-1.5 py-0.5 font-mono text-[10px] text-tx-muted">
                      {subCounts.requests} req{subCounts.folders > 0 ? ` · ${subCounts.folders} dir` : ''}
                    </span>
                  </div>
                  {snippet && (
                    <p className="mt-0.5 truncate text-[11px] text-tx-muted">{snippet}</p>
                  )}
                </div>
              </button>
            </div>
            {isExpanded && item.items && item.items.length > 0 && (
              <div>{renderTreeRows(item.items, depth + 1)}</div>
            )}
          </div>
        );
      }

      if (item.type === 'request' && item.request) {
        const req = item.request;
        const snippet = extractDescriptionSnippet(req.description || item.description, 100);
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => openRequestInTab(req)}
            style={{ paddingLeft: `${depth * 20 + 36}px` }}
            className="group flex w-full items-center gap-2.5 rounded-lg border border-transparent px-2.5 py-2 text-left hover:border-line hover:bg-hover/60 transition cursor-pointer"
          >
            <MethodBadge method={req.method} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-xs font-medium text-tx-primary group-hover:text-sky-500 dark:group-hover:text-sky-400 transition">
                  {req.name || item.name}
                </span>
                {snippet && (
                  <FileText className="h-3 w-3 shrink-0 text-sky-500/70" aria-label="Has description" />
                )}
              </div>
              <div className="mt-0.5 flex items-center gap-2 text-[11px] text-tx-muted">
                <span className="truncate font-mono">{req.url || '(No URL)'}</span>
              </div>
              {snippet && (
                <p className="mt-0.5 truncate text-[11px] text-tx-faint">{snippet}</p>
              )}
            </div>
          </button>
        );
      }
      return null;
    });
  };

  return (
    <div className="flex flex-1 min-h-0 flex-col overflow-hidden bg-app">
      {/* Container Header */}
      <div className="shrink-0 border-b border-line bg-surface/60 px-5 pt-4 pb-0">
        {breadcrumbs.length > 0 && (
          <nav aria-label="Container breadcrumb" className="mb-1.5 flex flex-wrap items-center gap-1 text-[11px] text-tx-muted">
            {breadcrumbs.map((seg, idx) => (
              <React.Fragment key={`${seg.kind}-${seg.id}`}>
                {idx > 0 && <ChevronRight className="h-3 w-3 text-tx-faint" />}
                <button
                  type="button"
                  onClick={() => {
                    if (seg.kind === 'collection') openCollectionTab(seg.collectionId);
                    else openFolderTab(seg.collectionId, seg.id);
                  }}
                  className="inline-flex items-center gap-1 rounded px-1 py-0.5 hover:bg-hover hover:text-tx-primary transition cursor-pointer"
                >
                  {seg.kind === 'collection' ? (
                    <Layers className="h-3 w-3 text-amber-500/80" />
                  ) : (
                    <Folder className="h-3 w-3 text-sky-500/80" />
                  )}
                  <span className="max-w-[180px] truncate">{seg.name}</span>
                </button>
              </React.Fragment>
            ))}
            <ChevronRight className="h-3 w-3 text-tx-faint" />
            <span className="font-medium text-tx-secondary truncate max-w-[200px]">{entityName}</span>
          </nav>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <div
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                isFolder
                  ? 'border-sky-500/30 bg-sky-500/10 text-sky-500 dark:text-sky-400'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-500 dark:text-amber-400'
              }`}
            >
              {isFolder ? <FolderOpen className="h-4 w-4" /> : <Layers className="h-4 w-4" />}
            </div>

            {isRenaming ? (
              <div className="flex min-w-0 flex-1 max-w-md items-center gap-1.5">
                <input
                  type="text"
                  value={renameInput}
                  onChange={(e) => setRenameInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleConfirmRename();
                    if (e.key === 'Escape') setIsRenaming(false);
                  }}
                  autoFocus
                  className="w-full rounded-md border border-sky-500 bg-card px-2.5 py-1 text-sm font-semibold text-tx-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleConfirmRename}
                  className="rounded-md bg-sky-500 p-1 text-white hover:bg-sky-400 transition cursor-pointer"
                  aria-label="Save name"
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsRenaming(false)}
                  className="rounded-md p-1 text-tx-muted hover:bg-hover hover:text-tx-primary transition cursor-pointer"
                  aria-label="Cancel rename"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex min-w-0 items-center gap-2">
                <h1
                  onDoubleClick={handleStartRename}
                  title={canEdit ? `${entityName} (Double-click to rename)` : entityName}
                  className="truncate text-base font-bold text-tx-primary select-text"
                >
                  {entityName}
                </h1>
                {canEdit && (
                  <button
                    type="button"
                    onClick={handleStartRename}
                    title={`Rename ${isFolder ? 'folder' : 'collection'}`}
                    aria-label={`Rename ${isFolder ? 'folder' : 'collection'}`}
                    className="rounded p-1 text-tx-muted hover:bg-hover hover:text-tx-primary transition cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 text-[11px] text-tx-muted">
            {isDirty && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-medium text-amber-600 dark:text-amber-400">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                Unsaved draft
              </span>
            )}
            {!canEdit && (
              <span className="inline-flex items-center gap-1 rounded-full border border-line bg-element px-2 py-0.5 text-tx-muted">
                <Lock className="h-3 w-3" />
                Read-only
              </span>
            )}
            <span className="rounded-full border border-line bg-card px-2 py-0.5 font-mono">
              {counts.requests} {counts.requests === 1 ? 'request' : 'requests'}
              {counts.folders > 0 ? ` · ${counts.folders} ${counts.folders === 1 ? 'folder' : 'folders'}` : ''}
            </span>
          </div>
        </div>

        {/* Inner Tabs: Description | Requests */}
        <div className="mt-3 flex items-center gap-5 text-xs font-medium text-tx-muted">
          <button
            type="button"
            onClick={() => setContainerActiveSection(containerTab.id, 'description')}
            className={`flex items-center gap-1.5 border-b-2 pb-2 transition cursor-pointer ${
              activeSection === 'description'
                ? 'border-sky-500 font-semibold text-tx-primary'
                : 'border-transparent hover:text-tx-secondary'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>Description</span>
            {currentDescription.trim() && (
              <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setContainerActiveSection(containerTab.id, 'requests')}
            className={`flex items-center gap-1.5 border-b-2 pb-2 transition cursor-pointer ${
              activeSection === 'requests'
                ? 'border-sky-500 font-semibold text-tx-primary'
                : 'border-transparent hover:text-tx-secondary'
            }`}
          >
            <List className="h-3.5 w-3.5" />
            <span>Requests</span>
            <span className="rounded-full border border-sky-500/20 bg-sky-500/10 px-1.5 text-[10px] text-sky-600 dark:text-sky-400">
              {counts.requests}
            </span>
          </button>
        </div>
      </div>

      {/* Inner Tab Content */}
      <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
        {activeSection === 'description' ? (
          <div className="mx-auto max-w-4xl">
            {saveError && (
              <div
                role="alert"
                className="mb-3 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300"
              >
                {saveError}
              </div>
            )}
            <MarkdownDescriptionPanel
              scopeKey={containerTab.id}
              value={currentDescription}
              canEdit={canEdit}
              saveMode="explicit"
              isDirty={isDirty}
              onChange={handleDraftChange}
              onSave={handleSaveDescription}
              onCancel={handleCancelDescription}
              emptyPlaceholder={
                isFolder
                  ? 'Document this folder in Markdown — group purpose, shared headers/auth notes, or workflow steps.'
                  : 'Document this collection in Markdown — overview, base URLs, authentication flow, or environment setup.'
              }
            />
          </div>
        ) : (
          <div className="mx-auto flex max-w-4xl flex-col gap-3">
            {/* Search & Quick Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-tx-muted" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter folders and requests by name, method, URL, or description..."
                  className="w-full rounded-lg border border-line bg-surface py-1.5 pl-8 pr-8 text-xs text-tx-primary placeholder:text-tx-faint focus:border-sky-500 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear filter"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-tx-muted hover:text-tx-primary cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {canEdit && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsCreatingFolder((open) => !open)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-medium text-tx-secondary hover:border-sky-500/40 hover:bg-hover hover:text-tx-primary transition cursor-pointer"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                    <span>Add Folder</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateRequest}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-sky-400 transition cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Request</span>
                  </button>
                </div>
              )}
            </div>

            {isCreatingFolder && canEdit && (
              <form
                onSubmit={handleConfirmCreateFolder}
                className="flex items-center gap-2 rounded-lg border border-sky-500/40 bg-card p-2"
              >
                <FolderPlus className="h-4 w-4 shrink-0 text-sky-500" />
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="New folder name..."
                  autoFocus
                  className="min-w-0 flex-1 bg-transparent text-xs text-tx-primary placeholder:text-tx-faint focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!newFolderName.trim()}
                  className="rounded-md bg-sky-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-50 transition cursor-pointer"
                >
                  Create
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsCreatingFolder(false);
                    setNewFolderName('');
                  }}
                  className="rounded-md p-1 text-tx-muted hover:bg-hover hover:text-tx-primary transition cursor-pointer"
                  aria-label="Cancel create folder"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </form>
            )}

            {/* Hierarchical Item List */}
            {filteredItems.length > 0 ? (
              <div className="rounded-xl border border-line bg-card/30 p-2">
                {renderTreeRows(filteredItems, 0)}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line bg-card/20 px-6 py-10 text-center">
                <p className="text-xs font-medium text-tx-primary">
                  {searchQuery.trim()
                    ? 'No matching folders or requests'
                    : `No items inside this ${isFolder ? 'folder' : 'collection'} yet`}
                </p>
                <p className="mt-1 text-[11.5px] text-tx-muted">
                  {searchQuery.trim()
                    ? 'Try a different search keyword.'
                    : canEdit
                    ? 'Create a request or folder to start organizing your APIs.'
                    : 'This container is currently empty.'}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
