-- 014_cloud_reports.sql: Store manually synced Performance, Functional, and Chained run reports

CREATE TABLE IF NOT EXISTS run_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_report_id VARCHAR(128) NOT NULL,
    workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
    project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
    report_kind VARCHAR(20) NOT NULL CHECK (report_kind IN ('performance', 'functional', 'chained')),
    source_type VARCHAR(20) NOT NULL CHECK (source_type IN ('collection', 'folder', 'request', 'chain')),
    source_id VARCHAR(128) NOT NULL,
    source_collection_id UUID REFERENCES collections(id) ON DELETE SET NULL,
    referenced_collection_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
    chain_id VARCHAR(128),
    title VARCHAR(255) NOT NULL,
    status VARCHAR(20) NOT NULL CHECK (status IN ('completed', 'stopped', 'failed')),
    imported BOOLEAN NOT NULL DEFAULT FALSE,
    min_role VARCHAR(20) NOT NULL DEFAULT 'reader' CHECK (min_role IN ('admin', 'maintainer', 'contributor', 'reader')),
    started_at TIMESTAMPTZ NOT NULL,
    duration_ms BIGINT NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
    payload_bytes INT NOT NULL DEFAULT 0 CHECK (payload_bytes >= 0),
    summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    report_json JSONB NOT NULL,
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_run_reports_scope CHECK (
        (workspace_id IS NOT NULL AND project_id IS NULL) OR
        (workspace_id IS NULL AND project_id IS NOT NULL)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_run_reports_workspace_client
    ON run_reports (workspace_id, report_kind, client_report_id)
    WHERE workspace_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_run_reports_project_client
    ON run_reports (project_id, report_kind, client_report_id)
    WHERE project_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_run_reports_workspace_kind_started
    ON run_reports (workspace_id, report_kind, started_at DESC, created_at DESC, id DESC)
    WHERE workspace_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_run_reports_project_kind_started
    ON run_reports (project_id, report_kind, started_at DESC, created_at DESC, id DESC)
    WHERE project_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_run_reports_source_collection
    ON run_reports (source_collection_id)
    WHERE source_collection_id IS NOT NULL;
