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
  KeyRound,
  Layers,
  List,
  Lock,
  Plus,
  RotateCcw,
  Search,
  Sliders,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { useApiStore } from '../store/useApiStore';
import { canModifyCollection } from '../lib/jwt';
import { findCollectionItemById } from '../lib/examples';
import { findItemBreadcrumbPath } from '../lib/requestDiff';
import { extractDescriptionSnippet } from '../lib/markdownRenderer';
import { MethodBadge } from './MethodBadge';
import { MarkdownDescriptionPanel } from './MarkdownDescriptionPanel';
import { OverviewMetadataCard } from './OverviewMetadataCard';
import { AuthConfigFields } from './AuthConfigFields';
import { buildVariableMap, resolveEffectiveVariables } from '../lib/variables';
import {
  areAuthConfigsEqual,
  normalizeCollectionAuth,
  normalizeItemAuth,
  resolveEffectiveFolderAuth,
} from '../lib/authHeaders';
import { t } from '../i18n';
import { tRich } from '../i18n/rich';
import type { AuthConfig, CollectionItem } from '../types/api';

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
  const environments = useApiStore((state) => state.environments);
  const activeEnvironmentId = useApiStore((state) => state.activeEnvironmentId);
  const oauth2Tokens = useApiStore((state) => state.oauth2Tokens);
  const openContainerTabs = useApiStore((state) => state.openContainerTabs);
  const selectedContainerTabId = useApiStore((state) => state.selectedContainerTabId);
  const containerDescriptionDrafts = useApiStore((state) => state.containerDescriptionDrafts);
  const containerAuthDrafts = useApiStore((state) => state.containerAuthDrafts);
  const containerActiveSectionById = useApiStore((state) => state.containerActiveSectionById);
  const workspaceMode = useApiStore((state) => state.workspaceMode);
  const cloudConfig = useApiStore((state) => state.cloudConfig);

  const openCollectionTab = useApiStore((state) => state.openCollectionTab);
  const openFolderTab = useApiStore((state) => state.openFolderTab);
  const closeContainerTab = useApiStore((state) => state.closeContainerTab);
  const setContainerDescriptionDraft = useApiStore((state) => state.setContainerDescriptionDraft);
  const setContainerAuthDraft = useApiStore((state) => state.setContainerAuthDraft);
  const setContainerActiveSection = useApiStore((state) => state.setContainerActiveSection);
  const renameCollection = useApiStore((state) => state.renameCollection);
  const renameCollectionItem = useApiStore((state) => state.renameCollectionItem);
  const updateCollectionDescription = useApiStore((state) => state.updateCollectionDescription);
  const updateCollectionAuth = useApiStore((state) => state.updateCollectionAuth);
  const updateFolderAuth = useApiStore((state) => state.updateFolderAuth);
  const updateItemDescription = useApiStore((state) => state.updateItemDescription);
  const createFolder = useApiStore((state) => state.createFolder);
  const createRequestInCollection = useApiStore((state) => state.createRequestInCollection);
  const openRequestInTab = useApiStore((state) => state.openRequestInTab);
  const addCollectionVariable = useApiStore((state) => state.addCollectionVariable);
  const updateCollectionVariable = useApiStore((state) => state.updateCollectionVariable);
  const removeCollectionVariable = useApiStore((state) => state.removeCollectionVariable);
  const resetCollectionCurrentValues = useApiStore((state) => state.resetCollectionCurrentValues);
  const persistCollectionCurrentValues = useApiStore((state) => state.persistCollectionCurrentValues);

  const [isRenaming, setIsRenaming] = useState(false);
  const [renameInput, setRenameInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedFolderIds, setExpandedFolderIds] = useState<Record<string, boolean>>({});
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [draftKeys, setDraftKeys] = useState<Record<string, string>>({});
  const [draftInitialValues, setDraftInitialValues] = useState<Record<string, string>>({});
  const [varNotice, setVarNotice] = useState<string | null>(null);
  const [authSaveError, setAuthSaveError] = useState<string | null>(null);
  const [authSaveNotice, setAuthSaveNotice] = useState<string | null>(null);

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
    setDraftKeys({});
    setDraftInitialValues({});
    setVarNotice(null);
    setAuthSaveError(null);
    setAuthSaveNotice(null);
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
          {isFolder ? t('collections.container.folderMissingTitle') : t('collections.container.collectionMissingTitle')}
        </h2>
        <p className="mt-1 max-w-sm text-xs text-tx-muted">
          {t('collections.container.missingSubtitle')}
        </p>
        <button
          type="button"
          onClick={() => closeContainerTab(containerTab.id)}
          className="mt-4 rounded-md border border-line bg-card px-3 py-1.5 text-xs font-medium text-tx-primary hover:bg-hover transition cursor-pointer"
        >
          {t('collections.container.closeTab')}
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
  const isDescriptionDirty = hasDraft && currentDescription !== savedDescription;

  const savedAuth: AuthConfig = isFolder
    ? normalizeItemAuth(folderItem!.auth, 'inherit')
    : normalizeCollectionAuth(collection.auth);
  const hasAuthDraft = Object.prototype.hasOwnProperty.call(containerAuthDrafts || {}, containerTab.id);
  const currentAuth: AuthConfig = hasAuthDraft ? containerAuthDrafts[containerTab.id] : savedAuth;
  const isAuthDirty = hasAuthDraft && !areAuthConfigsEqual(currentAuth, savedAuth);
  const isDirty = isDescriptionDirty || isAuthDirty;

  const resolvedFolderAuth = isFolder && folderItem
    ? resolveEffectiveFolderAuth({ ...folderItem, auth: currentAuth }, collection)
    : undefined;
  const activeEnv = (environments || []).find((e) => e.id === activeEnvironmentId);
  const containerEffectiveVars = resolveEffectiveVariables({
    collectionVariables: buildVariableMap(collection.variables),
    environmentVariables: buildVariableMap(activeEnv?.variables),
  });
  const isTeamScope = workspaceMode === 'cloud' && cloudConfig.activeScope?.type === 'project';

  const rawSection = (containerActiveSectionById || {})[containerTab.id] || 'description';
  const activeSection: 'description' | 'requests' | 'variables' | 'auth' =
    isFolder && rawSection === 'variables' ? 'description' : rawSection;
  const collectionVariables = collection.variables || [];
  const canEditCurrentVars = !collection.isPartial && !collection._needsMoveReconciliation;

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
      setSaveError(res.error || t('collections.container.saveDescriptionFailed'));
      return false;
    }
    setSaveError(null);
    return true;
  };

  const handleCancelDescription = () => {
    setSaveError(null);
    setContainerDescriptionDraft(containerTab.id, undefined);
  };

  const handleAuthDraftChange = (updates: Partial<AuthConfig>) => {
    setAuthSaveError(null);
    setAuthSaveNotice(null);
    const nextAuth: AuthConfig = { ...currentAuth, ...updates };
    if (areAuthConfigsEqual(nextAuth, savedAuth)) {
      setContainerAuthDraft(containerTab.id, undefined);
    } else {
      setContainerAuthDraft(containerTab.id, nextAuth);
    }
  };

  const handleSaveAuth = () => {
    setAuthSaveError(null);
    const res = isFolder && folderItem
      ? updateFolderAuth(collection.id, folderItem.id, currentAuth)
      : updateCollectionAuth(collection.id, currentAuth);
    if (!res.success) {
      setAuthSaveError(res.error || t('collections.container.saveAuthFailed'));
      return;
    }
    setAuthSaveNotice(t('collections.container.authSavedNotice'));
  };

  const handleDiscardAuth = () => {
    setAuthSaveError(null);
    setAuthSaveNotice(null);
    setContainerAuthDraft(containerTab.id, undefined);
  };

  const handleCreateRequest = () => {
    if (!canEdit) return;
    createRequestInCollection(
      collection.id,
      isFolder && folderItem ? folderItem.id : null,
      t('sidebar.defaults.newRequest'),
    );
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
                aria-label={
                  isExpanded
                    ? t('sidebar.collections.collapseAria', { name: item.name })
                    : t('sidebar.collections.expandAria', { name: item.name })
                }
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
                      {subCounts.folders > 0
                        ? t('collections.container.subCountsFolder', {
                            requests: subCounts.requests,
                            folders: subCounts.folders,
                          })
                        : t('collections.container.subCountsReqOnly', { requests: subCounts.requests })}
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
                  <FileText
                    className="h-3 w-3 shrink-0 text-sky-500/70"
                    aria-label={t('collections.container.hasDescriptionAria')}
                  />
                )}
              </div>
              <div className="mt-0.5 flex items-center gap-2 text-[11px] text-tx-muted">
                <span className="truncate font-mono">{req.url || t('collections.container.noUrl')}</span>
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
          <nav aria-label={t('collections.container.breadcrumbAria')} className="mb-1.5 flex flex-wrap items-center gap-1 text-[11px] text-tx-muted">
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
                  aria-label={t('sidebar.actions.saveName')}
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsRenaming(false)}
                  className="rounded-md p-1 text-tx-muted hover:bg-hover hover:text-tx-primary transition cursor-pointer"
                  aria-label={t('collections.container.cancelRenameAria')}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex min-w-0 items-center gap-2">
                <h1
                  onDoubleClick={handleStartRename}
                  title={canEdit ? t('sidebar.collections.doubleClickRename', { name: entityName }) : entityName}
                  className="truncate text-base font-bold text-tx-primary select-text"
                >
                  {entityName}
                </h1>
                {canEdit && (
                  <button
                    type="button"
                    onClick={handleStartRename}
                    title={isFolder ? t('collections.container.renameFolderTitle') : t('collections.container.renameCollectionTitle')}
                    aria-label={isFolder ? t('collections.container.renameFolderTitle') : t('collections.container.renameCollectionTitle')}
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
                {t('collections.container.unsavedDraftBadge')}
              </span>
            )}
            {!canEdit && (
              <span className="inline-flex items-center gap-1 rounded-full border border-line bg-element px-2 py-0.5 text-tx-muted">
                <Lock className="h-3 w-3" />
                {t('collections.container.readOnlyBadge')}
              </span>
            )}
            <span className="rounded-full border border-line bg-card px-2 py-0.5 font-mono">
              {(() => {
                const requestNoun = counts.requests === 1
                  ? t('collections.container.requestSingular')
                  : t('collections.container.requestPlural');
                if (counts.folders > 0) {
                  const folderNoun = counts.folders === 1
                    ? t('collections.container.folderSingular')
                    : t('collections.container.folderPlural');
                  return t('collections.container.countsBadgeWithFolders', {
                    requests: counts.requests,
                    requestNoun,
                    folders: counts.folders,
                    folderNoun,
                  });
                }
                return t('collections.container.countsBadge', {
                  requests: counts.requests,
                  requestNoun,
                });
              })()}
            </span>
          </div>
        </div>

        {/* Inner Tabs: Overview | Requests */}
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
            <span>{t('collections.container.tabOverview')}</span>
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
            <span>{t('collections.container.tabRequests')}</span>
            <span className="rounded-full border border-sky-500/20 bg-sky-500/10 px-1.5 text-[10px] text-sky-600 dark:text-sky-400">
              {counts.requests}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setContainerActiveSection(containerTab.id, 'auth')}
            className={`flex items-center gap-1.5 border-b-2 pb-2 transition cursor-pointer ${
              activeSection === 'auth'
                ? 'border-emerald-500 font-semibold text-tx-primary'
                : 'border-transparent hover:text-tx-secondary'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>{t('collections.container.tabAuthorization')}</span>
            {currentAuth.type !== 'none' && currentAuth.type !== 'inherit' && (
              <span className="rounded-full border border-emerald-500/20 bg-emerald-500/10 px-1.5 text-[10px] text-emerald-600 dark:text-emerald-400">
                {currentAuth.type}
              </span>
            )}
            {isFolder && currentAuth.type === 'inherit' && resolvedFolderAuth && resolvedFolderAuth.effectiveAuth.type !== 'none' && (
              <span className="rounded-full border border-sky-500/20 bg-sky-500/10 px-1.5 text-[10px] text-sky-600 dark:text-sky-400">
                {t('collections.container.inheritAuthBadge', { authType: resolvedFolderAuth.effectiveAuth.type })}
              </span>
            )}
            {isAuthDirty && (
              <span
                className="h-1.5 w-1.5 rounded-full bg-amber-500"
                title={t('collections.container.unsavedAuthTitle')}
              />
            )}
          </button>

          {!isFolder && (
            <button
              type="button"
              onClick={() => setContainerActiveSection(containerTab.id, 'variables')}
              className={`flex items-center gap-1.5 border-b-2 pb-2 transition cursor-pointer ${
                activeSection === 'variables'
                  ? 'border-indigo-500 font-semibold text-tx-primary'
                  : 'border-transparent hover:text-tx-secondary'
              }`}
            >
              <Sliders className="h-3.5 w-3.5" />
              <span>{t('collections.container.tabVariables')}</span>
              {collectionVariables.length > 0 && (
                <span className="rounded-full border border-indigo-500/20 bg-indigo-500/10 px-1.5 text-[10px] text-indigo-600 dark:text-indigo-400">
                  {collectionVariables.length}
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Inner Tab Content */}
      <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
        {activeSection === 'auth' ? (
          <div className="mx-auto flex max-w-4xl flex-col gap-3">
            {authSaveError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300"
              >
                {authSaveError}
              </div>
            )}
            {authSaveNotice && !isAuthDirty && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-700 dark:text-emerald-300">
                {authSaveNotice}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-tx-muted">
                {isFolder
                  ? t('collections.container.folderAuthHint')
                  : t('collections.container.collectionAuthHint')}
              </p>
              {canEdit && (
                <div className="flex items-center gap-2 shrink-0">
                  {isAuthDirty && (
                    <button
                      type="button"
                      onClick={handleDiscardAuth}
                      className="rounded-md border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition cursor-pointer"
                    >
                      {t('collections.container.discardButton')}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!isAuthDirty}
                    onClick={handleSaveAuth}
                    className={`inline-flex items-center gap-1 rounded-md px-3 py-1 text-xs font-medium transition ${
                      isAuthDirty
                        ? 'bg-sky-500 text-white hover:bg-sky-600 cursor-pointer'
                        : 'border border-line bg-element text-tx-muted opacity-60 cursor-not-allowed'
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>{t('collections.container.saveAuthButton')}</span>
                  </button>
                </div>
              )}
            </div>

            <AuthConfigFields
              auth={currentAuth}
              allowedTypes={
                isFolder
                  ? [
                      'inherit', 'none', 'bearer', 'basic', 'apikey', 'oauth2', 'oauth1',
                      'awsv4', 'jwt', 'digest', 'hawk', 'edgegrid', 'asap', 'ntlm',
                    ]
                  : [
                      'none', 'bearer', 'basic', 'apikey', 'oauth2', 'oauth1',
                      'awsv4', 'jwt', 'digest', 'hawk', 'edgegrid', 'asap', 'ntlm',
                    ]
              }
              onChange={handleAuthDraftChange}
              maskResetKey={containerTab.id}
              readOnly={!canEdit}
              entityKind={isFolder ? 'folder' : 'collection'}
              resolvedInherit={resolvedFolderAuth}
              effectiveVariables={containerEffectiveVars}
              oauth2Tokens={oauth2Tokens}
              isTeamScope={isTeamScope}
              onOpenInheritSource={
                resolvedFolderAuth?.source.kind === 'folder' && resolvedFolderAuth.source.collectionId && resolvedFolderAuth.source.folderId
                  ? () => openFolderTab(resolvedFolderAuth.source.collectionId!, resolvedFolderAuth.source.folderId!, 'auth')
                  : resolvedFolderAuth?.source.kind === 'collection' && resolvedFolderAuth.source.collectionId
                    ? () => openCollectionTab(resolvedFolderAuth.source.collectionId!, 'auth')
                    : undefined
              }
            />
          </div>
        ) : activeSection === 'variables' && !isFolder ? (
          <div className="mx-auto flex max-w-5xl flex-col gap-3">
            {varNotice && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-700 dark:text-emerald-300">
                {varNotice}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-tx-muted">
                {tRich('collections.container.varsLegend', undefined, {
                  initial: (chunks) => <span className="font-semibold text-sky-600 dark:text-sky-300">{chunks}</span>,
                  current: (chunks) => <span className="font-semibold text-amber-600 dark:text-amber-300">{chunks}</span>,
                })}
              </p>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={!canEditCurrentVars || collectionVariables.length === 0}
                  onClick={() => {
                    setDraftKeys({});
                    setDraftInitialValues({});
                    resetCollectionCurrentValues(collection.id);
                    setVarNotice(t('collections.container.resetAllVarsNotice'));
                    setTimeout(() => setVarNotice(null), 2500);
                  }}
                  className="flex items-center gap-1 rounded-lg border border-line bg-card px-2 py-1 text-[11px] font-medium text-tx-muted hover:bg-hover hover:text-tx-primary disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                  title={t('collections.container.resetAllVarsTitle')}
                >
                  <RotateCcw className="h-3 w-3 text-sky-500 dark:text-sky-400" />
                  <span>{t('collections.container.resetAllButton')}</span>
                </button>
                <button
                  type="button"
                  disabled={!canEdit || collectionVariables.length === 0}
                  onClick={() => {
                    setDraftKeys({});
                    setDraftInitialValues({});
                    persistCollectionCurrentValues(collection.id);
                    setVarNotice(t('collections.container.persistAllVarsNotice'));
                    setTimeout(() => setVarNotice(null), 2500);
                  }}
                  className="flex items-center gap-1 rounded-lg border border-line bg-card px-2 py-1 text-[11px] font-medium text-tx-muted hover:bg-hover hover:text-tx-primary disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                  title={!canEdit ? t('collections.container.readOnlyCloudTitle') : t('collections.container.persistAllVarsTitle')}
                >
                  <UploadCloud className="h-3 w-3 text-emerald-500 dark:text-emerald-400" />
                  <span>{t('collections.container.persistAllButton')}</span>
                </button>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => addCollectionVariable(collection.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-1 text-xs font-semibold text-white shadow-xs hover:bg-indigo-400 transition cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('collections.container.addVariableButton')}</span>
                  </button>
                )}
              </div>
            </div>

            {collectionVariables.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line bg-card/20 px-6 py-10 text-center">
                <p className="text-xs font-medium text-tx-primary">{t('collections.container.noVarsTitle')}</p>
                <p className="mt-1 text-[11.5px] text-tx-muted">
                  {t('collections.container.noVarsSubtitle', { name: collection.name })}
                </p>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => addCollectionVariable(collection.id)}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400 transition cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('collections.container.addVariableButton')}</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-line bg-card/30">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-line bg-element text-tx-muted">
                    <tr>
                      <th className="w-10 px-3 py-2 text-center">{t('collections.container.colUse')}</th>
                      <th className="w-44 px-3 py-2 font-medium">{t('collections.container.colVariableName')}</th>
                      <th className="px-3 py-2 font-medium">
                        <div className="flex items-center gap-1.5">
                          <span>{t('collections.container.colInitialValue')}</span>
                          <span className="rounded border border-sky-500/20 bg-sky-500/10 px-1 py-0.5 text-[9px] font-normal text-sky-600 dark:text-sky-400">
                            {t('collections.container.syncedToCloudBadge')}
                          </span>
                        </div>
                      </th>
                      <th className="px-3 py-2 font-medium">
                        <div className="flex items-center gap-1.5">
                          <span>{t('collections.container.colCurrentValue')}</span>
                          <span className="rounded border border-amber-500/20 bg-amber-500/10 px-1 py-0.5 text-[9px] font-normal text-amber-600 dark:text-amber-300">
                            {t('collections.container.localSessionBadge')}
                          </span>
                        </div>
                      </th>
                      <th className="w-20 px-2 py-2 text-center font-medium">{t('collections.container.colActions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {collectionVariables.map((v) => {
                      const savedKey = v.key ?? '';
                      const savedInitial = v.initialValue ?? v.value ?? '';
                      const currentVal = v.currentValue !== undefined ? v.currentValue : savedInitial;
                      const draftKey = draftKeys[v.id];
                      const draftInitial = draftInitialValues[v.id];
                      const displayedKey = draftKey !== undefined ? draftKey : savedKey;
                      const displayedInitialVal = draftInitial !== undefined ? draftInitial : savedInitial;
                      const isKeyDirty = draftKey !== undefined && draftKey !== savedKey;
                      const isInitialDirty = draftInitial !== undefined && draftInitial !== savedInitial;
                      const isRowDirty = isKeyDirty || isInitialDirty;

                      const clearRowDrafts = () => {
                        setDraftKeys((prev) => {
                          const next = { ...prev };
                          delete next[v.id];
                          return next;
                        });
                        setDraftInitialValues((prev) => {
                          const next = { ...prev };
                          delete next[v.id];
                          return next;
                        });
                      };

                      const handleSaveRow = () => {
                        if (!canEdit || !isRowDirty) return;
                        const nextUpdates: Partial<typeof v> = {};
                        if (isKeyDirty) nextUpdates.key = displayedKey;
                        if (isInitialDirty) {
                          nextUpdates.initialValue = displayedInitialVal;
                          nextUpdates.value = displayedInitialVal;
                        }
                        clearRowDrafts();
                        updateCollectionVariable(collection.id, v.id, nextUpdates);
                      };

                      return (
                        <tr key={v.id} className="group hover:bg-hover transition">
                          <td className="px-3 py-1.5 text-center">
                            <input
                              type="checkbox"
                              checked={v.enabled !== false}
                              disabled={!canEdit}
                              onChange={(e) =>
                                updateCollectionVariable(collection.id, v.id, {
                                  enabled: e.target.checked,
                                })
                              }
                              className="h-3.5 w-3.5 rounded border-line bg-card text-indigo-500 accent-indigo-500 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={displayedKey}
                              disabled={!canEdit}
                              onChange={(e) =>
                                setDraftKeys((prev) => ({ ...prev, [v.id]: e.target.value }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveRow();
                                if (e.key === 'Escape') clearRowDrafts();
                              }}
                              placeholder={t('collections.container.varKeyPlaceholder')}
                              className="w-full rounded bg-transparent px-2 py-1 font-mono text-xs text-tx-primary placeholder-tx-faint focus:bg-card focus:outline-none focus:ring-1 focus:ring-indigo-500/50 disabled:cursor-not-allowed disabled:opacity-70"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                value={displayedInitialVal}
                                disabled={!canEdit}
                                onChange={(e) =>
                                  setDraftInitialValues((prev) => ({ ...prev, [v.id]: e.target.value }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSaveRow();
                                  if (e.key === 'Escape') clearRowDrafts();
                                }}
                                placeholder={t('collections.container.varInitialPlaceholder')}
                                className="min-w-0 flex-1 rounded bg-transparent px-2 py-1 font-mono text-xs text-sky-700 dark:text-sky-300 placeholder-tx-faint focus:bg-card focus:outline-none focus:ring-1 focus:ring-sky-500/50 disabled:cursor-not-allowed disabled:opacity-70"
                              />
                              <button
                                type="button"
                                disabled={!isRowDirty || !canEdit}
                                onClick={handleSaveRow}
                                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded transition ${
                                  isRowDirty
                                    ? 'bg-emerald-500/15 text-emerald-500 dark:text-emerald-400 hover:bg-emerald-500/25 border border-emerald-500/40 cursor-pointer shadow-xs'
                                    : 'text-tx-faint opacity-30 cursor-not-allowed'
                                }`}
                                title={
                                  isRowDirty
                                    ? t('collections.container.saveVarTitle')
                                    : t('collections.container.noUnsavedChangesTitle')
                                }
                                aria-label={t('collections.container.saveVarAria')}
                              >
                                <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                              </button>
                              <button
                                type="button"
                                disabled={!isRowDirty || !canEdit}
                                onClick={clearRowDrafts}
                                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded transition ${
                                  isRowDirty
                                    ? 'bg-rose-500/15 text-rose-500 dark:text-rose-400 hover:bg-rose-500/25 border border-rose-500/40 cursor-pointer shadow-xs'
                                    : 'text-tx-faint opacity-30 cursor-not-allowed'
                                }`}
                                title={
                                  isRowDirty
                                    ? t('collections.container.cancelChangesTitle')
                                    : t('collections.container.noUnsavedChangesTitle')
                                }
                                aria-label={t('collections.container.cancelChangesAria')}
                              >
                                <X className="h-3.5 w-3.5 stroke-[2.5]" />
                              </button>
                            </div>
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={currentVal}
                              disabled={!canEditCurrentVars}
                              onChange={(e) =>
                                updateCollectionVariable(collection.id, v.id, {
                                  currentValue: e.target.value,
                                })
                              }
                              placeholder={t('collections.container.varLocalPlaceholder')}
                              className="w-full rounded bg-transparent px-2 py-1 font-mono text-xs text-amber-600 dark:text-amber-300 placeholder-tx-faint focus:bg-card focus:outline-none focus:ring-1 focus:ring-amber-500/50 disabled:cursor-not-allowed disabled:opacity-70"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                disabled={!canEditCurrentVars}
                                onClick={() =>
                                  updateCollectionVariable(collection.id, v.id, {
                                    currentValue: savedInitial,
                                  })
                                }
                                className="rounded p-1 text-tx-muted hover:bg-hover hover:text-sky-500 disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer"
                                title={t('collections.container.resetCurrentTitle')}
                              >
                                <RotateCcw className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={!canEdit}
                                onClick={() => {
                                  clearRowDrafts();
                                  updateCollectionVariable(collection.id, v.id, {
                                    initialValue: currentVal,
                                    value: currentVal,
                                  });
                                }}
                                className="rounded p-1 text-tx-muted hover:bg-hover hover:text-emerald-500 disabled:opacity-20 disabled:cursor-not-allowed transition cursor-pointer"
                                title={
                                  !canEdit
                                    ? t('collections.container.readOnlyCloudTitle')
                                    : t('collections.container.persistCurrentTitle')
                                }
                              >
                                <UploadCloud className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={!canEdit}
                                onClick={() => {
                                  clearRowDrafts();
                                  removeCollectionVariable(collection.id, v.id);
                                }}
                                className="rounded p-1 text-tx-muted opacity-60 hover:bg-hover hover:text-rose-500 group-hover:opacity-100 disabled:opacity-20 disabled:cursor-not-allowed transition cursor-pointer"
                                title={
                                  !canEdit
                                    ? t('collections.container.readOnlyCloudTitle')
                                    : t('collections.container.deleteVarTitle')
                                }
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : activeSection === 'description' ? (
          <div className="w-full">
            {saveError && (
              <div
                role="alert"
                className="mb-3 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300"
              >
                {saveError}
              </div>
            )}
            <OverviewMetadataCard
              entityType={isFolder ? 'folder' : 'collection'}
              isOffline={workspaceMode !== 'cloud'}
              scopeType={workspaceMode !== 'cloud' ? 'offline' : (cloudConfig.activeScope?.type || 'workspace')}
              createdAt={isFolder ? folderItem?.createdAt : collection.createdAt}
              updatedAt={isFolder ? folderItem?.updatedAt : collection.updatedAt}
              version={isFolder ? folderItem?.version : collection.version}
              minRole={collection.minRole}
              actorMeta={isFolder ? folderItem : collection}
            />
            <MarkdownDescriptionPanel
              scopeKey={containerTab.id}
              value={currentDescription}
              canEdit={canEdit}
              saveMode="explicit"
              isDirty={isDescriptionDirty}
              onChange={handleDraftChange}
              onSave={handleSaveDescription}
              onCancel={handleCancelDescription}
              emptyPlaceholder={
                isFolder
                  ? t('collections.container.folderEmptyPlaceholder')
                  : t('collections.container.collectionEmptyPlaceholder')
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
                  placeholder={t('collections.container.filterPlaceholder')}
                  className="w-full rounded-lg border border-line bg-surface py-1.5 pl-8 pr-8 text-xs text-tx-primary placeholder:text-tx-faint focus:border-sky-500 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label={t('collections.container.clearFilterAria')}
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
                    <span>{t('collections.container.addFolderButton')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateRequest}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-sky-400 transition cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('collections.container.addRequestButton')}</span>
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
                  placeholder={t('collections.container.newFolderPlaceholder')}
                  autoFocus
                  className="min-w-0 flex-1 bg-transparent text-xs text-tx-primary placeholder:text-tx-faint focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!newFolderName.trim()}
                  className="rounded-md bg-sky-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-50 transition cursor-pointer"
                >
                  {t('collections.container.createButton')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsCreatingFolder(false);
                    setNewFolderName('');
                  }}
                  className="rounded-md p-1 text-tx-muted hover:bg-hover hover:text-tx-primary transition cursor-pointer"
                  aria-label={t('collections.container.cancelCreateFolderAria')}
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
                    ? t('collections.container.noMatchingItemsTitle')
                    : isFolder
                      ? t('collections.container.noItemsInFolderTitle')
                      : t('collections.container.noItemsInCollectionTitle')}
                </p>
                <p className="mt-1 text-[11.5px] text-tx-muted">
                  {searchQuery.trim()
                    ? t('collections.container.noMatchingItemsHint')
                    : canEdit
                      ? t('collections.container.emptyCreateHint')
                      : t('collections.container.emptyContainerReadOnlyHint')}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
