-- 015_user_soft_delete_and_audit_trail.sql:
-- 1. Soft delete & audit metadata for users (keeping active email unique via partial index)
-- 2. Unified created_by / deleted_by tracking for collections, collection_items, and environments

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id),
    ADD COLUMN IF NOT EXISTS last_modified_by UUID REFERENCES users(id),
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES users(id);

DO $$
DECLARE
    email_constraint_name TEXT;
BEGIN
    SELECT c.conname INTO email_constraint_name
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.conrelid = 'users'::regclass
      AND c.contype = 'u'
      AND array_length(c.conkey, 1) = 1
      AND a.attname = 'email';

    IF email_constraint_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE users DROP CONSTRAINT %I', email_constraint_name);
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_active_email
    ON users (email)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_users_deleted_at
    ON users (deleted_at);

ALTER TABLE collections
    ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES users(id);

ALTER TABLE collection_items
    ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id),
    ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES users(id);

ALTER TABLE environments
    ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id),
    ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES users(id);
