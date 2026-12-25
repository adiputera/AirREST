import React from 'react';
import { ChevronLeft, ChevronRight, Loader2, Search } from 'lucide-react';
import { formatDateTimeOrFallback } from '@airrest/common/date';
import { t } from '@airrest/common/i18n';
import { TrashEntity, TrashItem, TrashStatusFilter, TrashTableCounts } from '../../types';
import { formatFloorDuration } from '../../lib/trashApi';

export const TRASH_TABS = [
  { id: 'teams', labelKey: 'hub.trash.tabTeams' },
  { id: 'projects', labelKey: 'hub.trash.tabProjects' },
  { id: 'workspaces', labelKey: 'hub.trash.tabWorkspaces' },
  { id: 'collections', labelKey: 'hub.trash.tabCollections' },
  { id: 'collection_items', labelKey: 'hub.trash.tabCollectionItems' },
  { id: 'environments', labelKey: 'hub.trash.tabEnvironments' },
] as const satisfies readonly { id: TrashEntity; labelKey: string }[];

export interface TrashTableProps {
  activeEntity: TrashEntity;
  totals: TrashTableCounts | null;
  items: TrashItem[];
  total: number;
  limit: number;
  offset: number;
  searchQuery: string;
  statusFilter: TrashStatusFilter;
  effectiveFloorHours: number;
  isLoading: boolean;
  error: string | null;
  onSelectEntity: (entity: TrashEntity) => void;
  onSearchChange: (value: string) => void;
  onStatusFilterChange: (status: TrashStatusFilter) => void;
  onPageChange: (nextOffset: number) => void;
}

export const TrashTable: React.FC<TrashTableProps> = ({
  activeEntity,
  totals,
  items,
  total,
  limit,
  offset,
  searchQuery,
  statusFilter,
  effectiveFloorHours,
  isLoading,
  error,
  onSelectEntity,
  onSearchChange,
  onStatusFilterChange,
  onPageChange,
}) => {
  const floorLabel = formatFloorDuration(effectiveFloorHours);
  const startIdx = total === 0 ? 0 : offset + 1;
  const endIdx = Math.min(offset + items.length, total);
  const canPrev = offset > 0;
  const canNext = offset + limit < total;

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/40 overflow-hidden">
      {/* Entity Tabs */}
      <div className="flex overflow-x-auto border-b border-zinc-800 px-3 pt-3 gap-1">
        {TRASH_TABS.map((tab) => {
          const isActive = tab.id === activeEntity;
          const count = totals ? totals[tab.id] : 0;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectEntity(tab.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-t-xl border-b-2 px-3.5 py-2.5 text-xs font-semibold transition ${
                isActive
                  ? 'border-sky-500 bg-zinc-950/70 text-white'
                  : 'border-transparent text-zinc-400 hover:bg-zinc-800/40 hover:text-zinc-200'
              }`}
            >
              <span>{t(tab.labelKey)}</span>
              <span
                className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                  isActive
                    ? 'bg-sky-500/20 text-sky-300'
                    : count > 0
                    ? 'bg-zinc-800 text-zinc-300'
                    : 'bg-zinc-900 text-zinc-500'
                }`}
              >
                {count.toLocaleString()}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-950/40 p-4">
        <div className="relative flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={t('hub.trash.searchPlaceholder')}
            className="w-full rounded-xl border border-zinc-800 bg-zinc-900 py-2 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none"
          />
        </div>

        <select
          aria-label={t('hub.trash.colStatus')}
          value={statusFilter}
          onChange={(event) => onStatusFilterChange(event.target.value as TrashStatusFilter)}
          className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-200 focus:border-sky-500 focus:outline-none"
        >
          <option value="all">{t('hub.trash.filterAll')}</option>
          <option value="eligible_policy">{t('hub.trash.filterEligiblePolicy')}</option>
          <option value="eligible_floor">{t('hub.trash.filterEligibleFloor', { window: floorLabel })}</option>
          <option value="protected">{t('hub.trash.filterProtected', { window: floorLabel })}</option>
        </select>
      </div>

      {error && (
        <div className="m-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-zinc-800 bg-zinc-950/60 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
              <th className="px-4 py-3">{t('hub.trash.colName')}</th>
              <th className="px-4 py-3">{t('hub.trash.colContext')}</th>
              <th className="px-4 py-3">{t('hub.trash.colDeletedBy')}</th>
              <th className="px-4 py-3">{t('hub.trash.colDeletedAt')}</th>
              <th className="px-4 py-3 text-right">{t('hub.trash.colStatus')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70">
            {isLoading ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-zinc-400">
                  <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
                  {t('hub.trash.loading')}
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-zinc-500">
                  {t('hub.trash.empty')}
                </td>
              </tr>
            ) : (
              items.map((item) => {
                const actorLabel =
                  item.deleted_by_name || item.deleted_by_email || t('hub.trash.unknownActor');
                const contextParts = [item.parent_name || item.scope_name].filter(Boolean);
                return (
                  <tr key={item.id} className="hover:bg-zinc-900/60 transition">
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.method && (
                          <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                            {item.method}
                          </span>
                        )}
                        {item.item_type === 'folder' && (
                          <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-300 uppercase">
                            folder
                          </span>
                        )}
                        <span className="font-semibold text-zinc-100">{item.name}</span>
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-zinc-500">{item.id}</div>
                    </td>

                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {contextParts.length > 0 ? (
                          <span className="text-zinc-300">
                            {item.parent_type || item.scope_type ? `${item.parent_type || item.scope_type}: ` : ''}
                            {contextParts.join(' / ')}
                          </span>
                        ) : (
                          <span className="text-zinc-500">—</span>
                        )}
                        {item.parent_deleted && (
                          <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                            {t('hub.trash.parentDeletedBadge')}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-3 text-zinc-300">
                      <span>{actorLabel}</span>
                      {item.deleted_by_inactive && (
                        <span className="ml-1 text-[10px] text-zinc-500">{t('hub.trash.inactiveActor')}</span>
                      )}
                    </td>

                    <td className="px-4 py-3 text-zinc-400 whitespace-nowrap">
                      {formatDateTimeOrFallback(item.deleted_at)}
                    </td>

                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {item.eligible_by_policy ? (
                        <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                          {t('hub.trash.statusEligiblePolicy')}
                        </span>
                      ) : item.eligible_by_floor ? (
                        <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                          {t('hub.trash.statusEligibleFloor')}
                        </span>
                      ) : (
                        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                          {t('hub.trash.statusProtected')}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="flex items-center justify-between border-t border-zinc-800 bg-zinc-950/40 px-4 py-3 text-xs text-zinc-400">
        <span>
          {total === 0
            ? t('hub.trash.showingZero')
            : t('hub.trash.showingRange', {
                start: startIdx,
                end: endIdx,
                total,
              })}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!canPrev || isLoading}
            onClick={() => onPageChange(Math.max(0, offset - limit))}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            {t('hub.trash.prevButton')}
          </button>
          <button
            type="button"
            disabled={!canNext || isLoading}
            onClick={() => onPageChange(offset + limit)}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {t('hub.trash.nextButton')}
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
};
