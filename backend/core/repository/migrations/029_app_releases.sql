-- 029_app_releases.sql: Self-hosted Desktop & Android release distribution registry and integrity metadata
CREATE TABLE IF NOT EXISTS app_releases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    version VARCHAR(64) NOT NULL UNIQUE,
    notes TEXT NOT NULL DEFAULT '',
    pub_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    is_active BOOLEAN NOT NULL DEFAULT FALSE,
    published_by VARCHAR(255) NOT NULL DEFAULT 'ci',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Guarantees at most one unified active release (Desktop + Android together) at any instant.
CREATE UNIQUE INDEX IF NOT EXISTS idx_app_releases_single_active
    ON app_releases (is_active)
    WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_app_releases_pub_date
    ON app_releases (pub_date DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS app_release_assets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    release_id UUID NOT NULL REFERENCES app_releases(id) ON DELETE CASCADE,
    os_family VARCHAR(32) NOT NULL,
    platform VARCHAR(64) NOT NULL,
    installer_type VARCHAR(32) NOT NULL,
    arch_label VARCHAR(32) NOT NULL DEFAULT '',
    file_name VARCHAR(255) NOT NULL,
    storage_path TEXT NOT NULL,
    signature TEXT,
    size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
    sha256 VARCHAR(64) NOT NULL,
    is_updater_artifact BOOLEAN NOT NULL DEFAULT FALSE,
    is_download_visible BOOLEAN NOT NULL DEFAULT TRUE,
    verified_etag TEXT,
    verification_status VARCHAR(32) NOT NULL DEFAULT 'pending',
    verified_at TIMESTAMPTZ,
    verification_error TEXT,
    last_checked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (release_id, platform, installer_type),
    CONSTRAINT chk_app_release_assets_verification_status
        CHECK (verification_status IN ('pending', 'verified', 'mismatch', 'error'))
);

CREATE INDEX IF NOT EXISTS idx_app_release_assets_release_id
    ON app_release_assets (release_id);
