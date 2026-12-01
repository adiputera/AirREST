-- 016_team_project_audit_and_soft_delete.sql:
-- 1. Soft delete & modifier/deletion audit metadata for teams and projects
-- 2. Active composite partial indexes across teams, projects, collections, collection_items, environments, and users

ALTER TABLE teams
    ADD COLUMN IF NOT EXISTS last_modified_by UUID REFERENCES users(id),
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES users(id);

CREATE INDEX IF NOT EXISTS idx_teams_active_name
    ON teams (name ASC)
    WHERE deleted_at IS NULL;

ALTER TABLE projects
    ADD COLUMN IF NOT EXISTS last_modified_by UUID REFERENCES users(id),
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES users(id);

CREATE INDEX IF NOT EXISTS idx_projects_active_team_name
    ON projects (team_id, name ASC)
    WHERE deleted_at IS NULL;

-- Partial active-row indexes exclude soft-deleted tombstones from frequent list/read queries,
-- while preserving full idx_*_sync indexes in 001_initial_schema.sql for delta sync/pull tombstones.
CREATE INDEX IF NOT EXISTS idx_collections_active_workspace
    ON collections (workspace_id, created_at ASC)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_collections_active_project
    ON collections (project_id, created_at ASC)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_collection_items_active_collection_order
    ON collection_items (collection_id, sort_order ASC, created_at ASC, id ASC)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_environments_active_workspace
    ON environments (workspace_id, created_at ASC)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_environments_active_project
    ON environments (project_id, created_at ASC)
    WHERE deleted_at IS NULL;

-- Replace the full deleted_at index from 015 with targeted active/inactive user listing partial indexes.
DROP INDEX IF EXISTS idx_users_deleted_at;

CREATE INDEX IF NOT EXISTS idx_users_active_created_at
    ON users (created_at DESC)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_users_inactive_deleted_at
    ON users (deleted_at DESC, created_at DESC)
    WHERE deleted_at IS NOT NULL;
