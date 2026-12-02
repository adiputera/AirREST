ALTER TABLE collections
    ADD COLUMN IF NOT EXISTS auth JSONB NOT NULL DEFAULT '{"type":"none"}'::jsonb;
