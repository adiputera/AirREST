import type {
  ActiveScope,
  ChainedRunReport,
  CloudReportKind,
  CloudReportListItem,
  CloudReportSourceType,
  CloudReportStatus,
  Collection,
  FunctionalRunReport,
  MergedReportHistoryItem,
  PerformanceRunReport,
  ProjectRole,
  SyncCloudReportPayload,
} from '../types/api';
import { sanitizeChainedReportForStorageOrExport } from './chainExtractor';
import {
  buildSourceMetaFromContext,
  sanitizeFunctionalReportForShare,
  sanitizePerformanceReportForShare,
} from './reportShare';

export const MAX_CLOUD_REPORT_BYTES = 4 * 1024 * 1024; // 4 MiB uncompressed JSON
export const MAX_CLOUD_REPORT_GZIP_BYTES = 2 * 1024 * 1024; // 2 MiB gzipped payload

type AnyReport = PerformanceRunReport | FunctionalRunReport | ChainedRunReport;

export function stripLocalCloudSyncFields<T extends AnyReport>(report: T): T {
  const copy = { ...report };
  delete copy.cloudReportId;
  delete copy.syncedAt;
  delete copy.syncedByUserId;
  delete copy.syncedByName;
  return copy;
}

function findCollectionIdForSource(
  sourceType: CloudReportSourceType,
  sourceId: string,
  collections: Collection[]
): string | undefined {
  if (sourceType === 'chain' || !sourceId) return undefined;
  if (sourceType === 'collection') {
    return sourceId;
  }
  const visit = (items?: Collection['items']): boolean => {
    for (const item of items || []) {
      if (item.id === sourceId) return true;
      if (item.type === 'folder' && visit(item.items)) return true;
    }
    return false;
  };
  for (const col of collections || []) {
    if (visit(col.items)) return col.id;
  }
  return undefined;
}

function buildSummaryJson(
  kind: CloudReportKind,
  report: AnyReport
): Record<string, number | string | boolean | null | undefined> {
  if (kind === 'performance') {
    const perf = report as PerformanceRunReport;
    return {
      totalRequests: perf.summary?.totalRequests ?? 0,
      requestsPerSec: perf.summary?.requestsPerSec ?? 0,
      errorRatePct: perf.summary?.errorRatePct ?? 0,
      p95Ms: perf.summary?.p95Ms ?? 0,
      avgMs: perf.summary?.avgMs ?? 0,
      virtualUsers: perf.configSnapshot?.loadProfile?.virtualUsers ?? 0,
    };
  }
  if (kind === 'functional') {
    const func = report as FunctionalRunReport;
    return {
      totalRequestsExecuted: func.totalRequestsExecuted ?? 0,
      requestsPassed: func.requestsPassed ?? 0,
      requestsFailed: func.requestsFailed ?? 0,
      requestsErrored: func.requestsErrored ?? 0,
      totalTests: func.totalTests ?? 0,
      testsPassed: func.testsPassed ?? 0,
      testsFailed: func.testsFailed ?? 0,
    };
  }
  const chain = report as ChainedRunReport;
  return {
    totalStepsExecuted: chain.totalStepsExecuted ?? 0,
    stepsPassed: chain.stepsPassed ?? 0,
    stepsFailed: chain.stepsFailed ?? 0,
    stepsErrored: chain.stepsErrored ?? 0,
    totalTests: chain.totalTests ?? 0,
    testsPassed: chain.testsPassed ?? 0,
    testsFailed: chain.testsFailed ?? 0,
  };
}

export function formatByteSizeMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export type BuildCloudReportPayloadResult =
  | { ok: true; payload: SyncCloudReportPayload; byteLength: number }
  | { ok: false; error: string; byteLength?: number };

export function buildCloudReportUploadPayload(params: {
  kind: CloudReportKind;
  report: AnyReport;
  collections: Collection[];
  scope: ActiveScope;
}): BuildCloudReportPayloadResult {
  const { kind, report, collections, scope } = params;
  if (!report || !report.id) {
    return { ok: false, error: 'Report is missing an identifier.' };
  }
  if (report.status === 'running') {
    return { ok: false, error: 'Wait for the run to finish before syncing to cloud.' };
  }

  let sanitized: AnyReport;
  let sourceCollectionId: string | undefined;
  let chainId: string | undefined;
  let imported = false;

  if (kind === 'performance') {
    const perf = stripLocalCloudSyncFields(report as PerformanceRunReport);
    const meta = buildSourceMetaFromContext(perf, collections);
    sanitized = sanitizePerformanceReportForShare(perf, meta);
    sourceCollectionId = meta.sourceCollectionId || findCollectionIdForSource(perf.sourceType, perf.sourceId, collections);
    imported = Boolean(perf.imported);
  } else if (kind === 'functional') {
    const func = stripLocalCloudSyncFields(report as FunctionalRunReport);
    const meta = buildSourceMetaFromContext(func, collections);
    sanitized = sanitizeFunctionalReportForShare(func, meta);
    sourceCollectionId = meta.sourceCollectionId || findCollectionIdForSource(func.sourceType, func.sourceId, collections);
    imported = Boolean(func.imported);
  } else {
    const chain = stripLocalCloudSyncFields(report as ChainedRunReport);
    sanitized = sanitizeChainedReportForStorageOrExport(chain);
    sourceCollectionId = findCollectionIdForSource(chain.sourceType, chain.sourceId, collections);
    chainId = chain.chainId || undefined;
    imported = Boolean(chain.imported);
  }

  const startedAtMs = typeof sanitized.startedAt === 'number' && Number.isFinite(sanitized.startedAt)
    ? sanitized.startedAt
    : Date.now();
  const payload: SyncCloudReportPayload = {
    ...(scope.type === 'workspace' ? { workspace_id: scope.id } : { project_id: scope.id }),
    client_report_id: sanitized.id,
    report_kind: kind,
    source_type: sanitized.sourceType as CloudReportSourceType,
    source_id: sanitized.sourceId,
    ...(sourceCollectionId ? { source_collection_id: sourceCollectionId } : {}),
    ...(chainId ? { chain_id: chainId } : {}),
    title: (sanitized.title || 'Run Report').slice(0, 255),
    status: sanitized.status as CloudReportStatus,
    imported,
    started_at: new Date(startedAtMs).toISOString(),
    duration_ms: Math.max(0, Math.round(sanitized.durationMs || 0)),
    summary_json: buildSummaryJson(kind, sanitized),
    report_json: sanitized,
  };

  const encodedBytes = new TextEncoder().encode(JSON.stringify(payload)).byteLength;
  if (encodedBytes > MAX_CLOUD_REPORT_BYTES) {
    return {
      ok: false,
      byteLength: encodedBytes,
      error: `Report is too large for Cloud Sync (${formatByteSizeMb(encodedBytes)} > ${formatByteSizeMb(MAX_CLOUD_REPORT_BYTES)} limit). Use Export file instead.`,
    };
  }

  return { ok: true, payload, byteLength: encodedBytes };
}

export function mergeLocalAndCloudReports<
  T extends {
    id: string;
    startedAt: number;
    title: string;
    status: string;
    imported?: boolean;
    cloudReportId?: string;
    syncedAt?: number;
    syncedByUserId?: string;
    syncedByName?: string;
  }
>(localReports: T[], cloudItems: CloudReportListItem[]): MergedReportHistoryItem<T>[] {
  const byCloudId = new Map<string, CloudReportListItem>();
  const byClientId = new Map<string, CloudReportListItem>();
  for (const item of cloudItems || []) {
    byCloudId.set(item.id, item);
    byClientId.set(item.client_report_id, item);
  }

  const matchedCloudIds = new Set<string>();
  const merged: MergedReportHistoryItem<T>[] = [];

  for (const local of localReports || []) {
    const cloudMatch =
      (local.cloudReportId ? byCloudId.get(local.cloudReportId) : undefined) ||
      byClientId.get(local.id);
    if (cloudMatch) {
      matchedCloudIds.add(cloudMatch.id);
      merged.push({
        key: `synced:${cloudMatch.id}:${local.id}`,
        clientReportId: local.id,
        cloudReportId: cloudMatch.id,
        origin: 'synced',
        startedAt: local.startedAt,
        title: local.title,
        status: local.status,
        imported: Boolean(local.imported || cloudMatch.imported),
        createdByUserId: cloudMatch.created_by,
        createdByName: cloudMatch.created_by_name,
        syncedAt: local.syncedAt ?? Date.parse(cloudMatch.created_at),
        localReport: local,
        cloudMeta: cloudMatch,
      });
    } else {
      merged.push({
        key: `local:${local.id}`,
        clientReportId: local.id,
        origin: 'local',
        startedAt: local.startedAt,
        title: local.title,
        status: local.status,
        imported: Boolean(local.imported),
        localReport: local,
      });
    }
  }

  for (const cloud of cloudItems || []) {
    if (matchedCloudIds.has(cloud.id)) continue;
    const startedMs = Date.parse(cloud.started_at);
    merged.push({
      key: `cloud:${cloud.id}`,
      clientReportId: cloud.client_report_id,
      cloudReportId: cloud.id,
      origin: 'cloud',
      startedAt: Number.isFinite(startedMs) ? startedMs : Date.parse(cloud.created_at) || 0,
      title: cloud.title,
      status: cloud.status,
      imported: Boolean(cloud.imported),
      createdByUserId: cloud.created_by,
      createdByName: cloud.created_by_name,
      syncedAt: Date.parse(cloud.created_at) || undefined,
      cloudMeta: cloud,
    });
  }

  return merged.sort((a, b) => b.startedAt - a.startedAt);
}

export function findStaleLocalSyncedReportIds<
  T extends { id: string; cloudReportId?: string }
>(localReports: T[], cloudItems: CloudReportListItem[]): string[] {
  const cloudIds = new Set((cloudItems || []).map((c) => c.id));
  const clientIds = new Set((cloudItems || []).map((c) => c.client_report_id));
  const stale: string[] = [];
  for (const local of localReports || []) {
    if (!local.cloudReportId) continue;
    if (!cloudIds.has(local.cloudReportId) && !clientIds.has(local.id)) {
      stale.push(local.id);
    }
  }
  return stale;
}

export function canSyncReportToCloud(params: {
  cloudEnabled: boolean;
  workspaceMode: 'offline' | 'cloud';
  activeScope: ActiveScope | null | undefined;
  userRole?: ProjectRole | null;
  isSuperadmin?: boolean;
  status: string;
  isSessionOnlyImported?: boolean;
}): { allowed: boolean; reason?: string } {
  if (!params.cloudEnabled) {
    return { allowed: false, reason: 'Cloud report sync is unavailable in Offline Edition.' };
  }
  if (params.workspaceMode !== 'cloud' || !params.activeScope) {
    return { allowed: false, reason: 'Switch to Cloud Mode to sync reports.' };
  }
  if (params.isSessionOnlyImported) {
    return { allowed: false, reason: 'Attach this imported report to a collection before syncing to cloud.' };
  }
  if (params.status === 'running') {
    return { allowed: false, reason: 'Wait for the run to complete before syncing to cloud.' };
  }
  if (
    params.activeScope.type === 'project' &&
    !params.isSuperadmin &&
    params.userRole === 'reader'
  ) {
    return {
      allowed: false,
      reason: 'Reader role cannot upload reports to a shared project. Use Export instead.',
    };
  }
  return { allowed: true };
}

export function canDeleteCloudReport(params: {
  activeScope: ActiveScope | null | undefined;
  userId?: string | null;
  userRole?: ProjectRole | null;
  isSuperadmin?: boolean;
  createdByUserId?: string | null;
}): boolean {
  if (!params.activeScope) return false;
  if (params.activeScope.type === 'workspace' || params.isSuperadmin) return true;
  if (params.userRole === 'admin' || params.userRole === 'maintainer') return true;
  if (params.userRole === 'contributor') {
    return Boolean(params.userId && params.createdByUserId && params.userId === params.createdByUserId);
  }
  return false;
}
