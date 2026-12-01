-- 017_environment_duplicate_operations.sql:
-- Extend durable idempotency ledger for atomic environment duplicate operations.

ALTER TABLE duplicate_operations
    DROP CONSTRAINT IF EXISTS duplicate_operations_kind_check;

ALTER TABLE duplicate_operations
    ADD CONSTRAINT duplicate_operations_kind_check
    CHECK (kind IN ('collection', 'import_duplicate', 'item', 'environment', 'import_duplicate_env'));

ALTER TABLE duplicate_operations
    ADD COLUMN IF NOT EXISTS target_environment_id UUID;
