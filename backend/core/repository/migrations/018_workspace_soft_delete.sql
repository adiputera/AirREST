-- 018_workspace_soft_delete.sql:
-- Soft delete & modifier/deletion audit metadata for personal workspaces

ALTER TABLE workspaces
    ADD COLUMN IF NOT EXISTS last_modified_by UUID REFERENCES users(id),
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES users(id);

CREATE INDEX IF NOT EXISTS idx_workspaces_active_owner
    ON workspaces (owner_id, is_default DESC, created_at ASC)
    WHERE deleted_at IS NULL;
