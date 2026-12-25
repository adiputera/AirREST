import React, { useEffect, useRef, useState } from 'react';
import { t } from '@airrest/common/i18n';
import { useHubStore } from '../store/useHubStore';
import { hasSystemCapability } from '../lib/permissions';
import { navigateTo, tabToPath } from '../lib/routes';
import { apiGetTrashSummary, apiListTrashItems } from '../lib/trashApi';
import {
  TrashCleanupMode,
  TrashEntity,
  TrashItem,
  TrashStatusFilter,
  TrashSummary,
} from '../types';
import { TrashSummaryBanner } from '../components/trash/TrashSummaryBanner';
import { TrashTable } from '../components/trash/TrashTable';
import { TrashCleanupModal } from '../components/trash/TrashCleanupModal';

const PAGE_SIZE = 50;

export const TrashView: React.FC = () => {
  const apiUrl = useHubStore((state) => state.apiUrl);
  const token = useHubStore((state) => state.token);
  const refreshToken = useHubStore((state) => state.refreshToken);
  const currentUser = useHubStore((state) => state.user);
  const setActiveTab = useHubStore((state) => state.setActiveTab);

  const canReadTrash = hasSystemCapability(currentUser, 'trash:read');
  const canManageCleanup = hasSystemCapability(currentUser, 'system:settings');
  const canConfigurePolicy = hasSystemCapability(currentUser, 'feature_policy:read');

  const [summary, setSummary] = useState<TrashSummary | null>(null);
  const [isLoadingSummary, setIsLoadingSummary] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const [activeEntity, setActiveEntity] = useState<TrashEntity>('teams');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<TrashStatusFilter>('all');
  const [offset, setOffset] = useState(0);

  const [items, setItems] = useState<TrashItem[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  const [cleanupMode, setCleanupMode] = useState<TrashCleanupMode | null>(null);

  const summarySeqRef = useRef(0);
  const listSeqRef = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery);
      setOffset(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const loadSummary = async () => {
    const seq = ++summarySeqRef.current;
    const live = useHubStore.getState();
    if (!live.token || !hasSystemCapability(live.user, 'trash:read')) return;
    setIsLoadingSummary(true);
    setSummaryError(null);
    try {
      const data = await apiGetTrashSummary(apiUrl, live.token, live.refreshToken || undefined);
      if (seq === summarySeqRef.current) {
        setSummary(data);
      }
    } catch (err: unknown) {
      if (seq === summarySeqRef.current) {
        setSummaryError(err instanceof Error ? err.message : t('hub.trash.loadSummaryFailed'));
      }
    } finally {
      if (seq === summarySeqRef.current) {
        setIsLoadingSummary(false);
      }
    }
  };

  const loadList = async (entity: TrashEntity, q: string, status: TrashStatusFilter, nextOffset: number) => {
    const seq = ++listSeqRef.current;
    const live = useHubStore.getState();
    if (!live.token || !hasSystemCapability(live.user, 'trash:read')) return;
    setIsLoadingList(true);
    setListError(null);
    try {
      const data = await apiListTrashItems({
        apiUrl,
        token: live.token,
        refreshToken: live.refreshToken || undefined,
        entity,
        q,
        status,
        limit: PAGE_SIZE,
        offset: nextOffset,
      });
      if (seq === listSeqRef.current) {
        setItems(data.items);
        setTotal(data.total);
      }
    } catch (err: unknown) {
      if (seq === listSeqRef.current) {
        setListError(err instanceof Error ? err.message : t('hub.trash.loadListFailed'));
      }
    } finally {
      if (seq === listSeqRef.current) {
        setIsLoadingList(false);
      }
    }
  };

  useEffect(() => {
    if (token && canReadTrash) {
      void loadSummary();
    }
  }, [apiUrl, token, currentUser?.id, currentUser?.role, canReadTrash]);

  useEffect(() => {
    if (token && canReadTrash) {
      void loadList(activeEntity, debouncedQuery, statusFilter, offset);
    }
  }, [apiUrl, token, currentUser?.id, currentUser?.role, canReadTrash, activeEntity, debouncedQuery, statusFilter, offset]);

  const handleRefreshAll = () => {
    void loadSummary();
    void loadList(activeEntity, debouncedQuery, statusFilter, offset);
  };

  const handleConfigurePolicy = () => {
    setActiveTab('feature-policy');
    navigateTo(tabToPath('feature-policy'));
  };

  if (!canReadTrash) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-zinc-400">
        {t('hub.trash.accessDenied')}
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8 bg-zinc-950">
      <div className="max-w-6xl mx-auto space-y-6 animate-in fade-in duration-150">
        <TrashSummaryBanner
          summary={summary}
          isLoading={isLoadingSummary}
          canManageCleanup={canManageCleanup}
          canConfigurePolicy={canConfigurePolicy}
          onRefresh={handleRefreshAll}
          onConfigurePolicy={handleConfigurePolicy}
          onOpenCleanup={(mode) => setCleanupMode(mode)}
        />

        {summaryError && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
            {summaryError}
          </div>
        )}

        <TrashTable
          activeEntity={activeEntity}
          totals={summary?.totals ?? null}
          items={items}
          total={total}
          limit={PAGE_SIZE}
          offset={offset}
          searchQuery={searchQuery}
          statusFilter={statusFilter}
          effectiveFloorHours={summary?.effective_floor_hours ?? 24}
          isLoading={isLoadingList}
          error={listError}
          onSelectEntity={(entity) => {
            setActiveEntity(entity);
            setOffset(0);
          }}
          onSearchChange={setSearchQuery}
          onStatusFilterChange={(nextStatus) => {
            setStatusFilter(nextStatus);
            setOffset(0);
          }}
          onPageChange={setOffset}
        />

        {cleanupMode && summary && token && (
          <TrashCleanupModal
            mode={cleanupMode}
            summary={summary}
            apiUrl={apiUrl}
            token={token}
            refreshToken={refreshToken || undefined}
            onClose={() => setCleanupMode(null)}
            onFinished={handleRefreshAll}
          />
        )}
      </div>
    </div>
  );
};
