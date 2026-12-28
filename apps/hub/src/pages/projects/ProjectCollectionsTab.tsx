/**
 * Project collections tab renderer including recursive folder/request tree preview
 * and permission/move/delete controls.
 *
 * @author Yusuf F. Adiputera
 */

import React from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderInput,
  Loader2,
  Search,
  Shield,
  Trash2,
} from 'lucide-react';
import { t } from '@airrest/common/i18n';
import { tRich } from '@airrest/common/i18n/rich';
import { Collection, CollectionItem, ProjectRole } from '../../types';
import { AuditMetadataBanner } from '../../components/AuditMetadataBanner';
import { getMethodBadgeClass, getMinRoleBadge } from './projectViewHelpers';

/**
 * Renders a collection's folder/request hierarchy with cycle and depth protection.
 *
 * @param items Flat list of collection items referencing parent_id.
 * @return React node displaying the nested tree or empty/warning state.
 */
export function renderCollectionItems(items: CollectionItem[] = []): React.ReactNode {
  const activeItems = (items || []).filter((i) => !i?.deleted_at);
  if (activeItems.length === 0) {
    return (
      <div className="py-6 text-center text-xs text-zinc-500">
        {t('hub.projects.noRequestsInCollection')}
      </div>
    );
  }

  const sortByOrder = (list: CollectionItem[]) =>
    [...list].sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0));

  const rootItems = sortByOrder(activeItems.filter((i) => !i.parent_id));
  if (rootItems.length === 0 && activeItems.length > 0) {
    return (
      <div className="px-3 py-2 text-xs text-amber-400">
        {t('hub.projects.cycleHierarchyError')}
      </div>
    );
  }
  const childMap = new Map<string, CollectionItem[]>();
  for (const item of activeItems) {
    if (item.parent_id) {
      const list = childMap.get(item.parent_id) || [];
      list.push(item);
      childMap.set(item.parent_id, list);
    }
  }
  for (const [parentId, list] of childMap.entries()) {
    childMap.set(parentId, sortByOrder(list));
  }

  const renderItem = (item: CollectionItem, depth = 0, ancestors = new Set<string>()): React.ReactNode => {
    if (ancestors.has(item.id) || depth >= 32) {
      return <div key={item.id} className="px-3 py-2 text-xs text-amber-400">{t('hub.projects.cycleHierarchyError')}</div>;
    }
    const path = new Set(ancestors);
    path.add(item.id);
    const isFolder = item.type === 'folder';
    const children = childMap.get(item.id) || [];

    if (isFolder) {
      return (
        <div key={item.id} className="space-y-1">
          <div
            className="flex items-center gap-2 py-1.5 px-3 rounded-lg bg-zinc-950/40 text-xs font-semibold text-zinc-300 border border-zinc-800/60"
            style={{ marginLeft: `${depth * 16}px` }}
          >
            <Folder className="h-3.5 w-3.5 text-amber-400 shrink-0" />
            <span className="truncate">{item.name}</span>
            <span className="text-[10px] text-zinc-500 font-normal">
              {t('hub.projects.itemCount', {
                count: children.length,
                noun: t(children.length === 1 ? 'hub.projects.itemSingular' : 'hub.projects.itemPlural'),
              })}
            </span>
          </div>
          {children.length > 0 && (
            <div className="space-y-1">
              {children.map((child) => renderItem(child, depth + 1, path))}
            </div>
          )}
        </div>
      );
    }

    const method = (typeof item.method === 'string' && item.method ? item.method : 'GET').toUpperCase();
    const displayUrl = typeof item.url === 'string'
      ? item.url
      : (item.url && typeof item.url.raw === 'string' ? item.url.raw : '');
    return (
      <div
        key={item.id}
        className="flex items-center justify-between py-1.5 px-3 rounded-lg bg-zinc-900/60 border border-zinc-800/40 text-xs cursor-default select-none transition"
        style={{ marginLeft: `${depth * 16}px` }}
        title={item.name}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wider uppercase shrink-0 ${getMethodBadgeClass(
              method,
            )}`}
          >
            {method}
          </span>
          <span className="font-medium text-zinc-200 truncate">{item.name}</span>
        </div>
        {displayUrl ? (
          <span className="text-[10px] text-zinc-500 font-mono truncate max-w-xs ml-2 hidden sm:inline">
            {displayUrl}
          </span>
        ) : null}
      </div>
    );
  };

  return (
    <div className="p-3 space-y-1 bg-zinc-950/60 border-t border-zinc-800/80">
      {rootItems.length > 0
        ? rootItems.map((item) => renderItem(item, 0))
        : items.map((item) => renderItem(item, 0))}
    </div>
  );
}

/**
 * Props for rendering the project collections tab.
 */
export interface ProjectCollectionsTabProps {
  filteredCollections: Collection[];
  searchCollection: string;
  onSearchCollectionChange: (value: string) => void;
  collapsedCollections: Record<string, boolean>;
  onToggleCollapse: (collectionId: string) => void;
  isLoadingCollections: boolean;
  isPolicyFetchError: boolean;
  canModifyProjectData: boolean;
  canManagePermissions: boolean;
  canMoveCollection: boolean;
  canDeleteCollection: boolean;
  workspaceAccessRestricted: boolean;
  isGlobalProjectAdmin: boolean;
  onOpenPermModal: (type: 'collection' | 'environment', id: string, name: string, currentRole?: ProjectRole, version?: number) => void;
  onOpenMoveCollection: (col: { id: string; name: string; min_role?: ProjectRole }) => void;
  onRequestDeleteCollection: (col: Collection) => void;
  onRetryLoadCollection: (collectionId: string) => void;
}

/**
 * Renders the project collections tab with search, policy warnings, and item trees.
 *
 * @param props Tab state and callbacks.
 * @return React node representing the collections tab content.
 */
export function renderProjectCollectionsTab({
  filteredCollections,
  searchCollection,
  onSearchCollectionChange,
  collapsedCollections,
  onToggleCollapse,
  isLoadingCollections,
  isPolicyFetchError,
  canModifyProjectData,
  canManagePermissions,
  canMoveCollection,
  canDeleteCollection,
  workspaceAccessRestricted,
  isGlobalProjectAdmin,
  onOpenPermModal,
  onOpenMoveCollection,
  onRequestDeleteCollection,
  onRetryLoadCollection,
}: ProjectCollectionsTabProps): React.ReactNode {
  return (
    <div className="space-y-4" data-writer="adiputera">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
            <Folder className="h-4 w-4 text-amber-400" />
            <span>{t('hub.projects.collectionsHeading', { count: filteredCollections.length })}</span>
          </h3>
          <p className="text-xs text-zinc-400">
            {t('hub.projects.collectionsSubtitle')}
          </p>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
          <input
            type="text"
            placeholder={t('hub.projects.filterCollectionsPlaceholder')}
            value={searchCollection}
            onChange={(e) => onSearchCollectionChange(e.target.value)}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-8 pr-3 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
          />
        </div>
      </div>

      {isPolicyFetchError && canModifyProjectData && !workspaceAccessRestricted && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
          <span>{t('hub.projects.policyFetchWarning')}</span>
        </div>
      )}

      {isLoadingCollections ? (
        <div className="py-12 text-center text-xs text-zinc-500">
          <Loader2 className="h-5 w-5 animate-spin inline mr-2 text-sky-400" />
          {t('hub.projects.loadingCollections')}
        </div>
      ) : workspaceAccessRestricted ? (
        <div className="rounded-2xl border border-indigo-500/20 bg-indigo-500/5 p-8 text-center text-xs text-zinc-400">
          <Shield className="h-8 w-8 mx-auto text-indigo-400 mb-2" />
          <div className="font-semibold text-indigo-200 mb-1">
            {isGlobalProjectAdmin
              ? t('hub.teams.accessManagementOnly')
              : t('hub.projects.complianceViewTitle')}
          </div>
          <p className="max-w-md mx-auto text-zinc-400 leading-relaxed">
            {isGlobalProjectAdmin
              ? tRich('hub.projects.uamRestrictedNotice', undefined, {
                  role: (content) => <span className="font-semibold text-indigo-300">{content}</span>,
                })
              : tRich('hub.projects.auditorRestrictedNotice', undefined, {
                  role: (content) => <span className="font-semibold text-emerald-300">{content}</span>,
                })}
          </p>
        </div>
      ) : filteredCollections.length === 0 ? (
        <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/30 p-10 text-center text-xs text-zinc-500">
          <Folder className="h-8 w-8 mx-auto text-zinc-600 mb-2" />
          <div className="font-semibold text-zinc-400 mb-1">{t('hub.projects.noCollectionsTitle')}</div>
          <p className="max-w-xs mx-auto text-zinc-500">
            {t('hub.projects.noCollectionsDesc')}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredCollections.map((col) => {
            const isCollapsed = !!collapsedCollections[col.id];
            const minRole = col.min_role || 'reader';
            const roleBadge = getMinRoleBadge(minRole);
            const reqCount = (col.items || []).filter((i) => !i?.deleted_at && i.type === 'request').length;

            return (
              <div
                key={col.id}
                className="rounded-2xl border border-zinc-800 bg-zinc-900/40 overflow-hidden shadow-sm transition hover:border-zinc-700/80"
              >
                <div className="p-3 sm:p-4 space-y-3 bg-zinc-950/60">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onToggleCollapse(col.id)}
                      className="flex items-center gap-3 text-left min-w-0 flex-1 group"
                    >
                      <div className="text-zinc-500 group-hover:text-zinc-300 transition">
                        {isCollapsed ? (
                          <ChevronRight className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </div>
                      <Folder className="h-4 w-4 text-amber-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-xs text-zinc-100 group-hover:text-sky-300 transition truncate">
                            {col.name}
                          </span>
                          <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-400 font-semibold">
                            {t('hub.projects.countNoun', {
                              count: reqCount,
                              noun: t(
                                reqCount === 1
                                  ? 'hub.projects.requestSingular'
                                  : 'hub.projects.requestPlural',
                              ),
                            })}
                          </span>
                        </div>
                        {col.description && (
                          <p className="text-[11px] text-zinc-400 line-clamp-1 mt-0.5">
                            {col.description}
                          </p>
                        )}
                      </div>
                    </button>

                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0 self-start sm:self-auto">
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${roleBadge.badgeClass}`}
                        title={t('hub.projects.minRoleTooltip', { role: minRole })}
                      >
                        {roleBadge.label}
                      </span>

                      {canManagePermissions && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              onOpenPermModal('collection', col.id, col.name, minRole, col.version)
                            }
                            className="flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800/80 px-2.5 py-1 text-xs font-semibold text-zinc-300 hover:text-white hover:bg-zinc-700 transition"
                            title={t('hub.projects.changeCollectionPermTitle')}
                          >
                            <Shield className="h-3 w-3 text-sky-400" />
                            <span>{t('hub.projects.permissionButton')}</span>
                          </button>
                          {canMoveCollection && (
                            <button
                              type="button"
                              onClick={() => onOpenMoveCollection({ id: col.id, name: col.name, min_role: minRole })}
                              className="flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800/80 px-2.5 py-1 text-xs font-semibold text-zinc-300 hover:text-white hover:bg-zinc-700 transition"
                              title={t('hub.projects.moveCollectionTitle')}
                            >
                              <FolderInput className="h-3 w-3 text-amber-400" />
                              <span>{t('hub.projects.moveButton')}</span>
                            </button>
                          )}
                          {canDeleteCollection && (
                            <button
                              type="button"
                              disabled={col.detailsLoadFailed}
                              onClick={() => onRequestDeleteCollection(col)}
                              className="flex items-center gap-1 rounded-lg border border-red-500/20 bg-red-500/10 px-2.5 py-1 text-xs font-semibold text-red-400 hover:text-red-300 hover:bg-red-500/20 transition disabled:opacity-50"
                              title={
                                col.detailsLoadFailed
                                  ? t('hub.projects.deleteCollectionDisabledTitle')
                                  : t('hub.projects.deleteCollectionTitle')
                              }
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>{t('hub.projects.deleteButton')}</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  <AuditMetadataBanner
                    createdAt={col.created_at}
                    createdByName={col.created_by_name}
                    createdByEmail={col.created_by_email}
                    createdByInactive={col.created_by_inactive}
                    updatedAt={col.updated_at}
                    lastModifiedByName={col.last_modified_by_name}
                    lastModifiedByEmail={col.last_modified_by_email}
                    lastModifiedByInactive={col.last_modified_by_inactive}
                  />
                </div>

                {col.detailsLoadFailed ? (
                  <div className="flex items-center gap-2 p-3 text-xs text-amber-400 bg-amber-500/10 rounded-xl border border-amber-500/20 m-3">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{t('hub.projects.loadCollectionItemsFailed')}</span>
                    <button
                      type="button"
                      onClick={() => onRetryLoadCollection(col.id)}
                      className="ml-auto underline font-semibold hover:text-amber-300"
                    >
                      {t('hub.projects.retryButton')}
                    </button>
                  </div>
                ) : (
                  !isCollapsed && renderCollectionItems(col.items || [])
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
