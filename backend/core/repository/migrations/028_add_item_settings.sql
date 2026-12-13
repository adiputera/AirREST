-- Add per-request network settings JSONB column (followRedirects, timeoutMs)
ALTER TABLE collection_items
    ADD COLUMN IF NOT EXISTS settings JSONB NOT NULL DEFAULT '{}'::jsonb;
