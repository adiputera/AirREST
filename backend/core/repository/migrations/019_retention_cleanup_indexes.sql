-- 019_retention_cleanup_indexes.sql:
-- Partial indexes on soft-deleted rows for bounded retention cleanup scans.

CREATE INDEX IF NOT EXISTS idx_teams_deleted_at
    ON teams (deleted_at ASC)
    WHERE deleted_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_projects_deleted_at
    ON projects (deleted_at ASC)
    WHERE deleted_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_workspaces_deleted_at
    ON workspaces (deleted_at ASC)
    WHERE deleted_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_collections_deleted_at
    ON collections (deleted_at ASC)
    WHERE deleted_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_collection_items_deleted_at
    ON collection_items (deleted_at ASC)
    WHERE deleted_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_environments_deleted_at
    ON environments (deleted_at ASC)
    WHERE deleted_at IS NOT NULL;
