import type { ProjectRole } from './http';
import type { PerformanceRunReport } from './performance';
import type { ChainedRunReport, FunctionalRunReport } from './runner';

export interface CloudReportSyncMeta {
  cloudReportId?: string;
  syncedAt?: number;
  syncedByUserId?: string;
  syncedByName?: string;
}

export type CloudReportKind = 'performance' | 'functional' | 'chained';

export type CloudReportSourceType = 'collection' | 'folder' | 'request' | 'chain';

export type CloudReportStatus = 'completed' | 'stopped' | 'failed';

export interface CloudReportListItem {
  id: string;
  client_report_id: string;
  workspace_id?: string | null;
  project_id?: string | null;
  report_kind: CloudReportKind;
  source_type: CloudReportSourceType;
  source_id: string;
  source_collection_id?: string | null;
  chain_id?: string | null;
  title: string;
  status: CloudReportStatus;
  imported: boolean;
  min_role: ProjectRole;
  started_at: string;
  duration_ms: number;
  payload_bytes: number;
  summary_json: Record<string, number | string | boolean | null | undefined>;
  created_by: string;
  created_by_name: string;
  created_at: string;
}

export interface CloudReportDetail<T = PerformanceRunReport | FunctionalRunReport | ChainedRunReport>
  extends CloudReportListItem {
  report_json: T;
}

export interface SyncCloudReportPayload {
  workspace_id?: string;
  project_id?: string;
  client_report_id: string;
  report_kind: CloudReportKind;
  source_type: CloudReportSourceType;
  source_id: string;
  source_collection_id?: string;
  chain_id?: string;
  title: string;
  status: CloudReportStatus;
  imported: boolean;
  started_at: string;
  duration_ms: number;
  summary_json: Record<string, number | string | boolean | null | undefined>;
  report_json: PerformanceRunReport | FunctionalRunReport | ChainedRunReport;
}

export type MergedReportOrigin = 'local' | 'synced' | 'cloud';

export interface MergedReportHistoryItem<T extends { id: string; startedAt: number; title: string }> {
  key: string;
  clientReportId: string;
  cloudReportId?: string;
  origin: MergedReportOrigin;
  startedAt: number;
  title: string;
  status: string;
  imported: boolean;
  createdByUserId?: string;
  createdByName?: string;
  syncedAt?: number;
  localReport?: T;
  cloudMeta?: CloudReportListItem;
}
