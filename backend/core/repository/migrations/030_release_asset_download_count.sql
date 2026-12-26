-- 030_release_asset_download_count.sql: Track per-asset download redirect counts for self-hosted releases
ALTER TABLE app_release_assets
    ADD COLUMN IF NOT EXISTS download_count BIGINT NOT NULL DEFAULT 0;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'chk_app_release_assets_download_count_nonneg'
    ) THEN
        ALTER TABLE app_release_assets
            ADD CONSTRAINT chk_app_release_assets_download_count_nonneg
            CHECK (download_count >= 0);
    END IF;
END $$;
