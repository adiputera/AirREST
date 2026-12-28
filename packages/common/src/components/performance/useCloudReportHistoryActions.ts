/**
 * Hook managing local & cloud runner report history synchronization, stale flag
 * reconciliation, baseline JSON file loading, and cloud/local deletion flows.
 *
 * @author Yusuf F. Adiputera
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../../i18n';
import type {
  ActiveScope,
  ChainedRunReport,
  CloudReportKind,
  CloudReportListItem,
  Collection,
  FunctionalRunReport,
  MergedReportHistoryItem,
  OpenPerformanceTab,
  PerformanceRunReport,
  ProjectRole,
} from '../../types/api';
import type { PlatformAdapter } from '../../types/platform';
import type { CloudClient } from '../../lib/cloudApi';
import {
  apiDeleteCloudReport,
  apiGetCloudReport,
  apiListCloudReports,
  apiSyncCloudReport,
} from '../../lib/cloudApi';
import {
  buildCloudReportUploadPayload,
  canDeleteCloudReport,
  canSyncReportToCloud,
  findStaleLocalSyncedReportIds,
  mergeLocalAndCloudReports,
} from '../../lib/cloudReports';
import {
  deleteChainedReport,
  deleteFunctionalReport,
  deletePerfReport,
  listChainedReports,
  listFunctionalReports,
  listPerfReports,
  updateChainedReportCloudMeta,
  updateFunctionalReportCloudMeta,
  updatePerfReportCloudMeta,
} from '../../lib/perfStorage';
import { parseImportedPerformanceReport } from '../../lib/perfComparison';
import { MAX_IMPORT_FILE_BYTES } from '../../lib/importBatch';
import {
  CloudReportDeleteModal,
  type CloudReportViewSyncProps,
  type PendingCloudDeleteState,
} from './CloudReportSyncControls';

/**
 * Parameters required by `useCloudReportHistoryActions`.
 */
export interface UseCloudReportHistoryActionsParams {
  tab: OpenPerformanceTab | undefined;
  activeStore: {
    getState: () => {
      performanceReports?: Record<string, PerformanceRunReport>;
      functionalReports?: Record<string, FunctionalRunReport>;
      chainedReports?: Record<string, ChainedRunReport>;
    };
  };
  adapter: PlatformAdapter | null | undefined;
  cloudClient: CloudClient | null | undefined;
  cloudFeatureVisible: boolean;
  isCloudSession: boolean;
  workspaceMode: 'offline' | 'cloud' | string;
  cloudConfig?: {
    apiUrl?: string;
    token?: string;
    refreshToken?: string;
    user?: { id?: string; role?: string };
    activeScope?: ActiveScope;
  };
  userProjectRole?: ProjectRole;
  isSuperadmin: boolean;
  collections: Collection[];
  scopeKey: string;
  updatePerformanceTab: (tabId: string, patch: Partial<OpenPerformanceTab>) => void;
  setPerformanceReport: (report: PerformanceRunReport) => void;
  setFunctionalReport: (report: FunctionalRunReport) => void;
  setChainedReport: (report: ChainedRunReport) => void;
  removePerformanceReport?: (id: string) => void;
  removeFunctionalReport?: (id: string) => void;
  removeChainedReport?: (id: string) => void;
}

/**
 * Coordinates local saved report lists, cloud report sync/deletion, and baseline file picking.
 *
 * @param params Session context, active tab, and store mutators.
 * @return History lists, sync actions, baseline file refs, and delete modal element.
 */
export function useCloudReportHistoryActions({
  tab,
  activeStore,
  adapter,
  cloudClient,
  cloudFeatureVisible,
  isCloudSession,
  workspaceMode,
  cloudConfig,
  userProjectRole,
  isSuperadmin,
  collections,
  scopeKey,
  updatePerformanceTab,
  setPerformanceReport,
  setFunctionalReport,
  setChainedReport,
  removePerformanceReport,
  removeFunctionalReport,
  removeChainedReport,
}: UseCloudReportHistoryActionsParams) {
  const [recentReports, setRecentReports] = useState<PerformanceRunReport[]>([]);
  const [recentFunctionalReports, setRecentFunctionalReports] = useState<FunctionalRunReport[]>([]);
  const [recentChainedReports, setRecentChainedReports] = useState<ChainedRunReport[]>([]);
  const baselineFileInputRef = useRef<HTMLInputElement | null>(null);
  const baselineResolverRef = useRef<((res: { report?: PerformanceRunReport; error?: string } | null) => void) | null>(null);

  const scopeGenerationRef = useRef(0);
  const cloudSessionCacheRef = useRef<
    Map<string, PerformanceRunReport | FunctionalRunReport | ChainedRunReport>
  >(new Map());
  const [cloudPerfScopeItems, setCloudPerfScopeItems] = useState<CloudReportListItem[]>([]);
  const [cloudFuncItems, setCloudFuncItems] = useState<CloudReportListItem[]>([]);
  const [cloudChainItems, setCloudChainItems] = useState<CloudReportListItem[]>([]);
  const [cloudAllChainItems, setCloudAllChainItems] = useState<CloudReportListItem[]>([]);
  const [showAllCloudChains, setShowAllCloudChains] = useState(false);
  const [isLoadingCloudByKind, setIsLoadingCloudByKind] = useState<Record<CloudReportKind, boolean>>({
    performance: false,
    functional: false,
    chained: false,
  });
  const [isLoadingAllCloudChains, setIsLoadingAllCloudChains] = useState(false);
  const [cloudErrorByKind, setCloudErrorByKind] = useState<Record<CloudReportKind, string | null>>({
    performance: null,
    functional: null,
    chained: null,
  });
  const [loadingCloudReportId, setLoadingCloudReportId] = useState<string | null>(null);
  const [isSyncingByKind, setIsSyncingByKind] = useState<Record<CloudReportKind, boolean>>({
    performance: false,
    functional: false,
    chained: false,
  });
  const [syncErrorByKind, setSyncErrorByKind] = useState<Record<CloudReportKind, string | null>>({
    performance: null,
    functional: null,
    chained: null,
  });
  const [pendingCloudDelete, setPendingCloudDelete] = useState<PendingCloudDeleteState | null>(null);

  useEffect(() => {
    scopeGenerationRef.current += 1;
    cloudSessionCacheRef.current.clear();
    setCloudPerfScopeItems([]);
    setCloudFuncItems([]);
    setCloudChainItems([]);
    setCloudAllChainItems([]);
    setShowAllCloudChains(false);
    setPendingCloudDelete(null);
    setLoadingCloudReportId(null);
    setCloudErrorByKind({ performance: null, functional: null, chained: null });
    setSyncErrorByKind({ performance: null, functional: null, chained: null });
  }, [scopeKey, cloudConfig?.token]);

  const listCloudReportsForSession = async (
    kind: CloudReportKind,
    opts: { sourceId?: string; chainId?: string; includeAll?: boolean },
  ): Promise<CloudReportListItem[]> => {
    if (!isCloudSession || !cloudConfig?.apiUrl || !cloudConfig?.activeScope) return [];
    const scope = cloudConfig.activeScope;
    if (scope.type === 'offline_workspace') return [];
    return cloudClient
      ? cloudClient.listCloudReports(cloudConfig.apiUrl, cloudConfig.token, { scope, kind, ...opts }, cloudConfig.refreshToken)
      : apiListCloudReports(cloudConfig.apiUrl, cloudConfig.token, { scope, kind, ...opts }, cloudConfig.refreshToken);
  };

  const reconcileStaleLocalSyncedFlags = async (
    kind: CloudReportKind,
    localList: Array<PerformanceRunReport | FunctionalRunReport | ChainedRunReport>,
    cloudItems: CloudReportListItem[],
    capturedScopeKey: string,
    capturedGen: number,
  ) => {
    const staleIds = findStaleLocalSyncedReportIds(localList, cloudItems);
    if (staleIds.length === 0) return;

    for (const id of staleIds) {
      if (scopeGenerationRef.current !== capturedGen) return;
      if (kind === 'performance') {
        const updated = await updatePerfReportCloudMeta(capturedScopeKey, id, null);
        if (updated && scopeGenerationRef.current === capturedGen && activeStore.getState().performanceReports?.[id]) {
          setPerformanceReport(updated);
        }
      } else if (kind === 'functional') {
        const updated = await updateFunctionalReportCloudMeta(capturedScopeKey, id, null);
        if (updated && scopeGenerationRef.current === capturedGen && activeStore.getState().functionalReports?.[id]) {
          setFunctionalReport(updated);
        }
      } else {
        const updated = await updateChainedReportCloudMeta(capturedScopeKey, id, null);
        if (updated && scopeGenerationRef.current === capturedGen && activeStore.getState().chainedReports?.[id]) {
          setChainedReport(updated);
        }
      }
    }

    if (scopeGenerationRef.current !== capturedGen) return;
    if (kind === 'performance') {
      void listPerfReports(capturedScopeKey).then((list) => {
        if (scopeGenerationRef.current === capturedGen) setRecentReports(list);
      });
    } else if (kind === 'functional') {
      void listFunctionalReports(capturedScopeKey).then((list) => {
        if (scopeGenerationRef.current === capturedGen) setRecentFunctionalReports(list);
      });
    } else {
      void listChainedReports(capturedScopeKey).then((list) => {
        if (scopeGenerationRef.current === capturedGen) setRecentChainedReports(list);
      });
    }
  };

  const refreshCloudHistoryForTab = async (kind: CloudReportKind) => {
    if (!tab || tab.isSessionOnlyImported || tab.sourceType === 'imported' || !isCloudSession) return;
    const capturedGen = scopeGenerationRef.current;
    const capturedScopeKey = scopeKey;
    const capturedSourceId = tab.sourceId;
    const capturedChainId = tab.chainId;

    setIsLoadingCloudByKind((prev) => ({ ...prev, [kind]: true }));
    setCloudErrorByKind((prev) => ({ ...prev, [kind]: null }));

    try {
      if (kind === 'performance') {
        const allItems = await listCloudReportsForSession('performance', { includeAll: true });
        if (scopeGenerationRef.current !== capturedGen) return;
        setCloudPerfScopeItems(allItems);
        const tabCloudItems = allItems.filter((item) => item.source_id === capturedSourceId);
        const localFiltered = (await listPerfReports(capturedScopeKey)).filter((r) => r.sourceId === capturedSourceId);
        await reconcileStaleLocalSyncedFlags('performance', localFiltered, tabCloudItems, capturedScopeKey, capturedGen);
      } else if (kind === 'functional') {
        const items = await listCloudReportsForSession('functional', { sourceId: capturedSourceId });
        if (scopeGenerationRef.current !== capturedGen) return;
        setCloudFuncItems(items);
        const localFiltered = (await listFunctionalReports(capturedScopeKey)).filter((r) => r.sourceId === capturedSourceId);
        await reconcileStaleLocalSyncedFlags('functional', localFiltered, items, capturedScopeKey, capturedGen);
      } else {
        const items = await listCloudReportsForSession('chained', {
          sourceId: capturedSourceId,
          chainId: capturedChainId,
        });
        if (scopeGenerationRef.current !== capturedGen) return;
        setCloudChainItems(items);
        const localFiltered = (await listChainedReports(capturedScopeKey)).filter(
          (r) => (capturedChainId && r.chainId === capturedChainId) || r.sourceId === capturedSourceId,
        );
        await reconcileStaleLocalSyncedFlags('chained', localFiltered, items, capturedScopeKey, capturedGen);
      }
    } catch (err) {
      if (scopeGenerationRef.current !== capturedGen) return;
      setCloudErrorByKind((prev) => ({
        ...prev,
        [kind]: err instanceof Error ? err.message : t('runner.tab.loadCloudReportsFailed'),
      }));
    } finally {
      if (scopeGenerationRef.current === capturedGen) {
        setIsLoadingCloudByKind((prev) => ({ ...prev, [kind]: false }));
      }
    }
  };

  const refreshAllCloudChainItemsInScope = async () => {
    if (!isCloudSession) return;
    const capturedGen = scopeGenerationRef.current;
    setIsLoadingAllCloudChains(true);
    try {
      const items = await listCloudReportsForSession('chained', { includeAll: true });
      if (scopeGenerationRef.current !== capturedGen) return;
      setCloudAllChainItems(items);
    } catch (err) {
      if (scopeGenerationRef.current !== capturedGen) return;
      setCloudErrorByKind((prev) => ({
        ...prev,
        chained: err instanceof Error ? err.message : t('runner.tab.loadCloudChainReportsFailed'),
      }));
    } finally {
      if (scopeGenerationRef.current === capturedGen) {
        setIsLoadingAllCloudChains(false);
      }
    }
  };

  useEffect(() => {
    if (!tab || tab.isSessionOnlyImported || tab.sourceType === 'imported' || !isCloudSession) return;
    const activeKind: CloudReportKind =
      tab.runnerMode === 'functional' ? 'functional' : tab.runnerMode === 'chained' ? 'chained' : 'performance';
    void refreshCloudHistoryForTab(activeKind);
  }, [isCloudSession, scopeKey, tab?.id, tab?.runnerMode, tab?.sourceId, tab?.chainId, tab?.isSessionOnlyImported]);

  useEffect(() => {
    let cancelled = false;
    void listPerfReports(scopeKey).then((list) => {
      if (!cancelled) setRecentReports(list);
    });
    void listFunctionalReports(scopeKey).then((list) => {
      if (!cancelled) setRecentFunctionalReports(list);
    });
    void listChainedReports(scopeKey).then((list) => {
      if (!cancelled) setRecentChainedReports(list);
    });
    return () => {
      cancelled = true;
    };
  }, [scopeKey, tab?.viewingReportId, tab?.viewingFunctionalReportId, tab?.viewingChainedReportId]);

  const refreshSavedReports = () => {
    void listPerfReports(scopeKey).then(setRecentReports);
    void listFunctionalReports(scopeKey).then(setRecentFunctionalReports);
    void listChainedReports(scopeKey).then(setRecentChainedReports);
  };

  const tabRecentReports = useMemo(() => {
    if (!tab || tab.isSessionOnlyImported || tab.sourceType === 'imported') return [];
    return recentReports.filter((r) => r.sourceId === tab.sourceId);
  }, [recentReports, tab]);

  const tabRecentFunctionalReports = useMemo(() => {
    if (!tab || tab.isSessionOnlyImported || tab.sourceType === 'imported') return [];
    return recentFunctionalReports.filter((r) => r.sourceId === tab.sourceId);
  }, [recentFunctionalReports, tab]);

  const tabRecentChainedReports = useMemo(() => {
    if (!tab || tab.isSessionOnlyImported || tab.sourceType === 'imported') return [];
    return recentChainedReports.filter(
      (r) => (tab.chainId && r.chainId === tab.chainId) || r.sourceId === tab.sourceId,
    );
  }, [recentChainedReports, tab]);

  const tabCloudPerfItems = useMemo(() => {
    if (!tab || tab.isSessionOnlyImported || tab.sourceType === 'imported') return [];
    return cloudPerfScopeItems.filter((r) => r.source_id === tab.sourceId);
  }, [cloudPerfScopeItems, tab]);

  const mergedPerfHistoryItems = useMemo(
    () => (isCloudSession ? mergeLocalAndCloudReports(tabRecentReports, tabCloudPerfItems) : mergeLocalAndCloudReports(tabRecentReports, [])),
    [isCloudSession, tabRecentReports, tabCloudPerfItems],
  );

  const mergedCompareScopePerfItems = useMemo(
    () => (isCloudSession ? mergeLocalAndCloudReports(recentReports, cloudPerfScopeItems) : mergeLocalAndCloudReports(recentReports, [])),
    [isCloudSession, recentReports, cloudPerfScopeItems],
  );

  const mergedFuncHistoryItems = useMemo(
    () => (isCloudSession ? mergeLocalAndCloudReports(tabRecentFunctionalReports, cloudFuncItems) : mergeLocalAndCloudReports(tabRecentFunctionalReports, [])),
    [isCloudSession, tabRecentFunctionalReports, cloudFuncItems],
  );

  const mergedChainHistoryItems = useMemo(
    () => (isCloudSession ? mergeLocalAndCloudReports(tabRecentChainedReports, cloudChainItems) : mergeLocalAndCloudReports(tabRecentChainedReports, [])),
    [isCloudSession, tabRecentChainedReports, cloudChainItems],
  );

  const extraScopeChainHistoryItems = useMemo(() => {
    if (!isCloudSession) return [];
    const matchedIds = new Set(mergedChainHistoryItems.map((i) => i.cloudReportId || i.clientReportId));
    const unmatchedCloud = cloudAllChainItems.filter(
      (c) => !matchedIds.has(c.id) && !matchedIds.has(c.client_report_id),
    );
    return mergeLocalAndCloudReports<ChainedRunReport>([], unmatchedCloud);
  }, [isCloudSession, mergedChainHistoryItems, cloudAllChainItems]);

  const handleLoadBaselineJson = async (): Promise<{ report?: PerformanceRunReport; error?: string } | null> => {
    if (adapter?.capabilities?.supportsNativeFileSystem && adapter.openFile) {
      try {
        const picked = await adapter.openFile({
          filters: [{ name: t('runner.tab.filterPerfJson'), extensions: ['json'] }],
        });
        if (!picked) return null;
        return parseImportedPerformanceReport(picked.content);
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) };
      }
    }

    return new Promise((resolve) => {
      baselineResolverRef.current = resolve;
      baselineFileInputRef.current?.click();
    });
  };

  const handleBaselineInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const resolver = baselineResolverRef.current;
    baselineResolverRef.current = null;
    if (!resolver) return;
    if (!file) {
      resolver(null);
      return;
    }
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      resolver({ error: t('runner.tab.baselineFileTooLarge') });
      return;
    }
    try {
      const content = await file.text();
      resolver(parseImportedPerformanceReport(content));
    } catch (err) {
      resolver({ error: err instanceof Error ? err.message : String(err) });
    }
  };

  const fetchAndHydrateCloudReport = async <
    T extends PerformanceRunReport | FunctionalRunReport | ChainedRunReport,
  >(
    cloudId: string,
  ): Promise<T | null> => {
    if (!isCloudSession || !cloudConfig?.apiUrl) return null;
    const cached = cloudSessionCacheRef.current.get(cloudId);
    if (cached) return cached as T;

    const capturedGen = scopeGenerationRef.current;
    const detail = cloudClient
      ? await cloudClient.getCloudReport<T>(cloudConfig.apiUrl, cloudConfig.token, cloudId, cloudConfig.refreshToken)
      : await apiGetCloudReport<T>(cloudConfig.apiUrl, cloudConfig.token, cloudId, cloudConfig.refreshToken);

    if (scopeGenerationRef.current !== capturedGen) return null;
    const hydrated: T = {
      ...detail.report_json,
      cloudReportId: detail.id,
      syncedAt: Date.parse(detail.created_at) || Date.now(),
      syncedByUserId: detail.created_by,
      syncedByName: detail.created_by_name,
    };
    cloudSessionCacheRef.current.set(detail.id, hydrated);
    return hydrated;
  };

  const openReportFromHistoryItem = async (
    kind: CloudReportKind,
    item: MergedReportHistoryItem<PerformanceRunReport | FunctionalRunReport | ChainedRunReport>,
  ) => {
    if (!tab) return;
    if (item.localReport) {
      if (kind === 'performance') {
        setPerformanceReport(item.localReport as PerformanceRunReport);
        updatePerformanceTab(tab.id, { viewMode: 'report', viewingReportId: item.localReport.id, isSessionOnlyImported: false, sessionOnlyReason: '' });
      } else if (kind === 'functional') {
        setFunctionalReport(item.localReport as FunctionalRunReport);
        updatePerformanceTab(tab.id, { viewMode: 'report', viewingFunctionalReportId: item.localReport.id, isSessionOnlyImported: false, sessionOnlyReason: '' });
      } else {
        setChainedReport(item.localReport as ChainedRunReport);
        updatePerformanceTab(tab.id, { viewMode: 'report', viewingChainedReportId: item.localReport.id });
      }
      return;
    }

    if (!item.cloudReportId) return;
    const capturedGen = scopeGenerationRef.current;
    setLoadingCloudReportId(item.cloudReportId);
    setCloudErrorByKind((prev) => ({ ...prev, [kind]: null }));
    try {
      const hydrated = await fetchAndHydrateCloudReport(item.cloudReportId);
      if (!hydrated || scopeGenerationRef.current !== capturedGen) return;
      if (kind === 'performance') {
        setPerformanceReport(hydrated as PerformanceRunReport);
        updatePerformanceTab(tab.id, { viewMode: 'report', viewingReportId: hydrated.id, isSessionOnlyImported: false, sessionOnlyReason: '' });
      } else if (kind === 'functional') {
        setFunctionalReport(hydrated as FunctionalRunReport);
        updatePerformanceTab(tab.id, { viewMode: 'report', viewingFunctionalReportId: hydrated.id, isSessionOnlyImported: false, sessionOnlyReason: '' });
      } else {
        setChainedReport(hydrated as ChainedRunReport);
        updatePerformanceTab(tab.id, { viewMode: 'report', viewingChainedReportId: hydrated.id });
      }
    } catch (err) {
      if (scopeGenerationRef.current !== capturedGen) return;
      setCloudErrorByKind((prev) => ({
        ...prev,
        [kind]: err instanceof Error ? err.message : t('runner.tab.loadCloudReportFailed'),
      }));
    } finally {
      if (scopeGenerationRef.current === capturedGen) {
        setLoadingCloudReportId(null);
      }
    }
  };

  const handleSyncReportToCloud = async (
    kind: CloudReportKind,
    report: PerformanceRunReport | FunctionalRunReport | ChainedRunReport,
  ) => {
    if (!tab || !isCloudSession || !cloudConfig?.apiUrl || !cloudConfig?.activeScope) return;
    const scope = cloudConfig.activeScope;
    const check = canSyncReportToCloud({
      cloudEnabled: cloudFeatureVisible,
      workspaceMode: workspaceMode as 'offline' | 'cloud',
      activeScope: scope,
      userRole: userProjectRole,
      isSuperadmin,
      status: report.status,
      isSessionOnlyImported: Boolean(tab.isSessionOnlyImported),
    });
    if (!check.allowed) {
      setSyncErrorByKind((prev) => ({ ...prev, [kind]: check.reason || t('runner.tab.syncNotAllowed') }));
      return;
    }

    const built = buildCloudReportUploadPayload({ kind, report, collections, scope });
    if (!built.ok) {
      setSyncErrorByKind((prev) => ({ ...prev, [kind]: built.error }));
      return;
    }

    const capturedGen = scopeGenerationRef.current;
    const capturedScopeKey = scopeKey;
    setIsSyncingByKind((prev) => ({ ...prev, [kind]: true }));
    setSyncErrorByKind((prev) => ({ ...prev, [kind]: null }));
    try {
      const meta = cloudClient
        ? await cloudClient.syncCloudReport(cloudConfig.apiUrl, cloudConfig.token, built.payload, cloudConfig.refreshToken)
        : await apiSyncCloudReport(cloudConfig.apiUrl, cloudConfig.token, built.payload, cloudConfig.refreshToken);

      if (scopeGenerationRef.current !== capturedGen) return;

      const syncMeta = {
        cloudReportId: meta.id,
        syncedAt: Date.parse(meta.created_at) || Date.now(),
        syncedByUserId: meta.created_by,
        syncedByName: meta.created_by_name,
      };
      const updatedReport = { ...report, ...syncMeta };
      cloudSessionCacheRef.current.set(meta.id, updatedReport);

      if (kind === 'performance') {
        await updatePerfReportCloudMeta(capturedScopeKey, report.id, syncMeta);
        setPerformanceReport(updatedReport as PerformanceRunReport);
        void listPerfReports(capturedScopeKey).then((list) => {
          if (scopeGenerationRef.current === capturedGen) setRecentReports(list);
        });
        setCloudPerfScopeItems((prev) => [meta, ...prev.filter((i) => i.id !== meta.id)]);
      } else if (kind === 'functional') {
        await updateFunctionalReportCloudMeta(capturedScopeKey, report.id, syncMeta);
        setFunctionalReport(updatedReport as FunctionalRunReport);
        void listFunctionalReports(capturedScopeKey).then((list) => {
          if (scopeGenerationRef.current === capturedGen) setRecentFunctionalReports(list);
        });
        setCloudFuncItems((prev) => [meta, ...prev.filter((i) => i.id !== meta.id)]);
      } else {
        await updateChainedReportCloudMeta(capturedScopeKey, report.id, syncMeta);
        setChainedReport(updatedReport as ChainedRunReport);
        void listChainedReports(capturedScopeKey).then((list) => {
          if (scopeGenerationRef.current === capturedGen) setRecentChainedReports(list);
        });
        setCloudChainItems((prev) => [meta, ...prev.filter((i) => i.id !== meta.id)]);
      }
    } catch (err) {
      if (scopeGenerationRef.current !== capturedGen) return;
      setSyncErrorByKind((prev) => ({
        ...prev,
        [kind]: err instanceof Error ? err.message : t('runner.tab.syncFailed'),
      }));
    } finally {
      if (scopeGenerationRef.current === capturedGen) {
        setIsSyncingByKind((prev) => ({ ...prev, [kind]: false }));
      }
    }
  };

  const removeLocalReportCopy = async (kind: CloudReportKind, clientReportId: string, capturedScopeKey: string) => {
    if (kind === 'performance') {
      removePerformanceReport?.(clientReportId);
      await deletePerfReport(clientReportId, capturedScopeKey);
      setRecentReports(await listPerfReports(capturedScopeKey));
    } else if (kind === 'functional') {
      removeFunctionalReport?.(clientReportId);
      await deleteFunctionalReport(clientReportId, capturedScopeKey);
      setRecentFunctionalReports(await listFunctionalReports(capturedScopeKey));
    } else {
      removeChainedReport?.(clientReportId);
      await deleteChainedReport(clientReportId, capturedScopeKey);
      setRecentChainedReports(await listChainedReports(capturedScopeKey));
    }
  };

  const clearViewingIfDeleted = (
    kind: CloudReportKind,
    item: MergedReportHistoryItem<PerformanceRunReport | FunctionalRunReport | ChainedRunReport>,
  ) => {
    if (!tab) return;
    const matchesActive = (activeId?: string | null) =>
      Boolean(activeId && (activeId === item.clientReportId || (item.cloudReportId && activeId === item.cloudReportId)));
    if (kind === 'performance' && matchesActive(tab.viewingReportId)) {
      updatePerformanceTab(tab.id, { viewMode: 'setup', viewingReportId: undefined });
    } else if (kind === 'functional' && matchesActive(tab.viewingFunctionalReportId)) {
      updatePerformanceTab(tab.id, { viewMode: 'setup', viewingFunctionalReportId: undefined });
    } else if (kind === 'chained' && matchesActive(tab.viewingChainedReportId)) {
      updatePerformanceTab(tab.id, { viewMode: 'setup', viewingChainedReportId: undefined });
    }
  };

  const handleRequestDeleteHistoryItem = (
    kind: CloudReportKind,
    item: MergedReportHistoryItem<PerformanceRunReport | FunctionalRunReport | ChainedRunReport>,
  ) => {
    if (item.origin === 'local') {
      void removeLocalReportCopy(kind, item.clientReportId, scopeKey).then(() => {
        clearViewingIfDeleted(kind, item);
      });
      return;
    }
    const kindLabel =
      kind === 'performance'
        ? t('runner.tab.kindPerformance')
        : kind === 'functional'
          ? t('runner.tab.kindFunctional')
          : t('runner.tab.kindChained');
    setPendingCloudDelete({ item, kindLabel, isDeleting: false, error: null });
  };

  const handleConfirmDeleteCloudAndLocal = async () => {
    if (!pendingCloudDelete || !isCloudSession || !cloudConfig?.apiUrl) return;
    const { item } = pendingCloudDelete;
    const kind = (item.cloudMeta?.report_kind ||
      (pendingCloudDelete.kindLabel === t('runner.tab.kindPerformance')
        ? 'performance'
        : pendingCloudDelete.kindLabel === t('runner.tab.kindFunctional')
          ? 'functional'
          : 'chained')) as CloudReportKind;
    const cloudId = item.cloudReportId;
    if (!cloudId) return;

    const capturedGen = scopeGenerationRef.current;
    const capturedScopeKey = scopeKey;
    setPendingCloudDelete((prev) => (prev ? { ...prev, isDeleting: true, error: null } : null));

    try {
      if (cloudClient) {
        await cloudClient.deleteCloudReport(cloudConfig.apiUrl, cloudConfig.token, cloudId, cloudConfig.refreshToken);
      } else {
        await apiDeleteCloudReport(cloudConfig.apiUrl, cloudConfig.token, cloudId, cloudConfig.refreshToken);
      }
      if (scopeGenerationRef.current !== capturedGen) return;

      cloudSessionCacheRef.current.delete(cloudId);
      if (item.localReport) {
        await removeLocalReportCopy(kind, item.clientReportId, capturedScopeKey);
      }
      if (kind === 'performance') {
        setCloudPerfScopeItems((prev) => prev.filter((c) => c.id !== cloudId));
      } else if (kind === 'functional') {
        setCloudFuncItems((prev) => prev.filter((c) => c.id !== cloudId));
      } else {
        setCloudChainItems((prev) => prev.filter((c) => c.id !== cloudId));
        setCloudAllChainItems((prev) => prev.filter((c) => c.id !== cloudId));
      }
      clearViewingIfDeleted(kind, item);
      setPendingCloudDelete(null);
    } catch (err) {
      if (scopeGenerationRef.current !== capturedGen) return;
      setPendingCloudDelete((prev) =>
        prev
          ? {
              ...prev,
              isDeleting: false,
              error: err instanceof Error ? err.message : t('runner.tab.deleteCloudFailed'),
            }
          : null,
      );
    }
  };

  const handleDeleteLocalCopyOnlyFromModal = async () => {
    if (!pendingCloudDelete) return;
    const { item } = pendingCloudDelete;
    const kind = (item.cloudMeta?.report_kind ||
      (pendingCloudDelete.kindLabel === t('runner.tab.kindPerformance')
        ? 'performance'
        : pendingCloudDelete.kindLabel === t('runner.tab.kindFunctional')
          ? 'functional'
          : 'chained')) as CloudReportKind;
    await removeLocalReportCopy(kind, item.clientReportId, scopeKey);
    clearViewingIfDeleted(kind, item);
    setPendingCloudDelete(null);
  };

  const buildCloudSyncProps = <
    T extends PerformanceRunReport | FunctionalRunReport | ChainedRunReport,
  >(
    kind: CloudReportKind,
    report: T,
    historyItems: MergedReportHistoryItem<T>[],
  ): CloudReportViewSyncProps<T> => {
    const syncCheck = canSyncReportToCloud({
      cloudEnabled: cloudFeatureVisible,
      workspaceMode: workspaceMode as 'offline' | 'cloud',
      activeScope: cloudConfig?.activeScope,
      userRole: userProjectRole,
      isSuperadmin,
      status: report.status,
      isSessionOnlyImported: Boolean(tab?.isSessionOnlyImported),
    });
    const matchedItem = historyItems.find(
      (i) => i.clientReportId === report.id || (report.cloudReportId && i.cloudReportId === report.cloudReportId),
    );
    const isSynced = Boolean(report.cloudReportId || matchedItem?.cloudReportId);
    return {
      cloudFeatureVisible,
      cloudMode: isCloudSession,
      historyItems,
      isLoadingCloudHistory: isLoadingCloudByKind[kind],
      loadingCloudReportId,
      cloudHistoryError: cloudErrorByKind[kind],
      isSynced,
      isSyncing: isSyncingByKind[kind],
      canSync: syncCheck.allowed,
      syncDisabledReason: syncCheck.reason,
      syncError: syncErrorByKind[kind],
      onDismissSyncError: () => setSyncErrorByKind((prev) => ({ ...prev, [kind]: null })),
      syncedByName: report.syncedByName || matchedItem?.createdByName,
      syncedAt: report.syncedAt || matchedItem?.syncedAt,
      onSyncToCloud: () => void handleSyncReportToCloud(kind, report),
      onRefreshCloudHistory: () => void refreshCloudHistoryForTab(kind),
      onSelectHistoryItem: (item) => void openReportFromHistoryItem(kind, item),
      onDeleteHistoryItem: (item) => handleRequestDeleteHistoryItem(kind, item),
      canDeleteHistoryItem: (item) => {
        if (item.origin === 'local') return true;
        return canDeleteCloudReport({
          activeScope: cloudConfig?.activeScope,
          userId: cloudConfig?.user?.id,
          userRole: userProjectRole,
          isSuperadmin,
          createdByUserId: item.createdByUserId,
        });
      },
    };
  };

  const deleteModalElement = React.createElement(CloudReportDeleteModal, {
    pending: pendingCloudDelete,
    onCancel: () => setPendingCloudDelete(null),
    onConfirmDeleteCloudAndLocal: () => void handleConfirmDeleteCloudAndLocal(),
    onDeleteLocalOnly: () => void handleDeleteLocalCopyOnlyFromModal(),
  });

  return {
    recentReports,
    setRecentReports,
    recentFunctionalReports,
    setRecentFunctionalReports,
    recentChainedReports,
    setRecentChainedReports,
    tabRecentReports,
    tabRecentFunctionalReports,
    tabRecentChainedReports,
    mergedPerfHistoryItems,
    mergedCompareScopePerfItems,
    mergedFuncHistoryItems,
    mergedChainHistoryItems,
    extraScopeChainHistoryItems,
    showAllCloudChains,
    setShowAllCloudChains,
    isLoadingAllCloudChains,
    cloudErrorByKind,
    loadingCloudReportId,
    baselineFileInputRef,
    refreshSavedReports,
    refreshAllCloudChainItemsInScope,
    fetchAndHydrateCloudReport,
    openReportFromHistoryItem,
    buildCloudSyncProps,
    handleLoadBaselineJson,
    handleBaselineInputChange,
    deleteModalElement,
  };
}
