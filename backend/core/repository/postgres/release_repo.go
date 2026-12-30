// PostgreSQL repository for self-hosted application releases and installer assets.
//
// @author Yusuf F. Adiputera

package postgres

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrReleaseNotFound           = errors.New("release not found")
	ErrCannotDeleteActiveRelease = errors.New("cannot delete an active release")
)

// ReleaseRepository persists and queries unified application releases and assets.
type ReleaseRepository struct {
	pool *pgxpool.Pool
}

// NewReleaseRepository constructs a ReleaseRepository backed by pool.
func NewReleaseRepository(pool *pgxpool.Pool) *ReleaseRepository {
	return &ReleaseRepository{pool: pool}
}

func rollbackReleaseTx(ctx context.Context, tx pgx.Tx, op string) {
	if err := tx.Rollback(ctx); err != nil && !errors.Is(err, pgx.ErrTxClosed) {
		slog.Error("release transaction rollback failed", "operation", op, "error", err)
	}
}

// UpsertAndMaybeActivate registers or updates a release by version, reconciles its assets
// according to mode ("upsert" merges by platform/installer_type; "replace" removes omitted assets),
// and optionally marks it active.
func (r *ReleaseRepository) UpsertAndMaybeActivate(
	ctx context.Context,
	release *domain.AppRelease,
	assets []domain.AppReleaseAsset,
	activate bool,
	mode string,
) (*domain.AppRelease, error) {
	if mode == "" {
		mode = domain.ReleasePublishModeUpsert
	}
	if mode != domain.ReleasePublishModeUpsert && mode != domain.ReleasePublishModeReplace {
		return nil, fmt.Errorf("invalid release publish mode %q", mode)
	}
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("begin release upsert: %w", err)
	}
	defer rollbackReleaseTx(ctx, tx, "upsert_release")

	pubDate := release.PubDate.UTC()
	if pubDate.IsZero() {
		pubDate = time.Now().UTC()
	}

	var stored domain.AppRelease
	var upsertSQL string
	if mode == domain.ReleasePublishModeReplace {
		upsertSQL = `
			INSERT INTO app_releases (version, notes, pub_date, is_active, published_by)
			VALUES ($1, $2, $3, FALSE, $4)
			ON CONFLICT (version) DO UPDATE SET
				notes = EXCLUDED.notes,
				pub_date = EXCLUDED.pub_date,
				published_by = EXCLUDED.published_by,
				updated_at = NOW()
			RETURNING id, version, notes, pub_date, is_active, published_by, created_at, updated_at
		`
	} else {
		upsertSQL = `
			INSERT INTO app_releases (version, notes, pub_date, is_active, published_by)
			VALUES ($1, $2, $3, FALSE, $4)
			ON CONFLICT (version) DO UPDATE SET
				notes = CASE WHEN EXCLUDED.notes <> '' THEN EXCLUDED.notes ELSE app_releases.notes END,
				pub_date = EXCLUDED.pub_date,
				published_by = EXCLUDED.published_by,
				updated_at = NOW()
			RETURNING id, version, notes, pub_date, is_active, published_by, created_at, updated_at
		`
	}
	err = tx.QueryRow(ctx, upsertSQL, release.Version, release.Notes, pubDate, release.PublishedBy).Scan(
		&stored.ID,
		&stored.Version,
		&stored.Notes,
		&stored.PubDate,
		&stored.IsActive,
		&stored.PublishedBy,
		&stored.CreatedAt,
		&stored.UpdatedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("upsert app_releases: %w", err)
	}

	if mode == domain.ReleasePublishModeReplace {
		assetKeys := make([]string, 0, len(assets))
		for _, asset := range assets {
			assetKeys = append(assetKeys, asset.Platform+"::"+asset.InstallerType)
		}
		if _, err := tx.Exec(ctx, `
			DELETE FROM app_release_assets
			WHERE release_id = $1
			  AND NOT ((platform || '::' || installer_type) = ANY($2::text[]))
		`, stored.ID, assetKeys); err != nil {
			return nil, fmt.Errorf("prune omitted release assets: %w", err)
		}
	}

	for _, asset := range assets {
		status := asset.VerificationStatus
		if status == "" {
			status = domain.ReleaseVerificationPending
		}
		if _, err = tx.Exec(ctx, `
			INSERT INTO app_release_assets (
				release_id, os_family, platform, installer_type, arch_label,
				file_name, storage_path, signature, size_bytes, sha256,
				is_updater_artifact, is_download_visible, download_count,
				verified_etag, verification_status, verified_at, verification_error, last_checked_at
			) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
			ON CONFLICT (release_id, platform, installer_type) DO UPDATE SET
				os_family = EXCLUDED.os_family,
				arch_label = EXCLUDED.arch_label,
				file_name = EXCLUDED.file_name,
				storage_path = EXCLUDED.storage_path,
				signature = EXCLUDED.signature,
				size_bytes = EXCLUDED.size_bytes,
				sha256 = EXCLUDED.sha256,
				is_updater_artifact = EXCLUDED.is_updater_artifact,
				is_download_visible = EXCLUDED.is_download_visible,
				download_count = CASE
					WHEN app_release_assets.sha256 = EXCLUDED.sha256
						THEN GREATEST(app_release_assets.download_count, EXCLUDED.download_count)
					ELSE EXCLUDED.download_count
				END,
				verified_etag = EXCLUDED.verified_etag,
				verification_status = EXCLUDED.verification_status,
				verified_at = EXCLUDED.verified_at,
				verification_error = EXCLUDED.verification_error,
				last_checked_at = EXCLUDED.last_checked_at
		`,
			stored.ID,
			asset.OSFamily,
			asset.Platform,
			asset.InstallerType,
			asset.ArchLabel,
			asset.FileName,
			asset.StoragePath,
			asset.Signature,
			asset.SizeBytes,
			asset.SHA256,
			asset.IsUpdaterArtifact,
			asset.IsDownloadVisible,
			asset.DownloadCount,
			asset.VerifiedETag,
			status,
			asset.VerifiedAt,
			asset.VerificationError,
			asset.LastCheckedAt,
		); err != nil {
			return nil, fmt.Errorf("upsert app_release_assets: %w", err)
		}
	}

	if activate {
		if err := setActiveReleaseTx(ctx, tx, stored.ID); err != nil {
			return nil, err
		}
		stored.IsActive = true
	}

	assetMap, err := r.listAssetsByReleaseIDs(ctx, tx, []uuid.UUID{stored.ID})
	if err != nil {
		return nil, err
	}
	stored.Assets = assetMap[stored.ID]
	if stored.Assets == nil {
		stored.Assets = []domain.AppReleaseAsset{}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit release upsert: %w", err)
	}
	stored.ComputeTotalDownloadCount()
	return &stored, nil
}

// GetByID returns a release and its assets by ID, or ErrReleaseNotFound.
func (r *ReleaseRepository) GetByID(ctx context.Context, releaseID uuid.UUID) (*domain.AppRelease, error) {
	var rel domain.AppRelease
	err := r.pool.QueryRow(ctx, `
		SELECT id, version, notes, pub_date, is_active, published_by, created_at, updated_at
		FROM app_releases
		WHERE id = $1
	`, releaseID).Scan(
		&rel.ID,
		&rel.Version,
		&rel.Notes,
		&rel.PubDate,
		&rel.IsActive,
		&rel.PublishedBy,
		&rel.CreatedAt,
		&rel.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrReleaseNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("query release by id: %w", err)
	}

	assets, err := r.listAssetsByReleaseIDs(ctx, r.pool, []uuid.UUID{rel.ID})
	if err != nil {
		return nil, err
	}
	rel.Assets = assets[rel.ID]
	if rel.Assets == nil {
		rel.Assets = []domain.AppReleaseAsset{}
	}
	rel.ComputeTotalDownloadCount()
	return &rel, nil
}

// UpdateAssetVerification persists integrity verification metadata for a single release asset.
func (r *ReleaseRepository) UpdateAssetVerification(ctx context.Context, assetID uuid.UUID, update domain.ReleaseAssetVerificationUpdate) error {
	status := update.VerificationStatus
	if status == "" {
		status = domain.ReleaseVerificationPending
	}
	checkedAt := update.LastCheckedAt.UTC()
	if checkedAt.IsZero() {
		checkedAt = time.Now().UTC()
	}
	var verifiedAt *time.Time
	if update.VerifiedAt != nil && !update.VerifiedAt.IsZero() {
		t := update.VerifiedAt.UTC()
		verifiedAt = &t
	}
	tag, err := r.pool.Exec(ctx, `
		UPDATE app_release_assets
		SET verified_etag = $2,
		    verification_status = $3,
		    verified_at = $4,
		    verification_error = $5,
		    last_checked_at = $6
		WHERE id = $1
	`,
		assetID,
		update.VerifiedETag,
		status,
		verifiedAt,
		update.VerificationError,
		checkedAt,
	)
	if err != nil {
		return fmt.Errorf("update release asset verification: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrReleaseNotFound
	}
	return nil
}

// IncrementAssetDownloadCount atomically increments download_count for a single release asset.
func (r *ReleaseRepository) IncrementAssetDownloadCount(ctx context.Context, assetID uuid.UUID) error {
	tag, err := r.pool.Exec(ctx, `
		UPDATE app_release_assets
		SET download_count = download_count + 1
		WHERE id = $1
	`, assetID)
	if err != nil {
		return fmt.Errorf("increment release asset download count: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrReleaseNotFound
	}
	return nil
}

// GetActive returns the currently active release and its assets, or ErrReleaseNotFound.
func (r *ReleaseRepository) GetActive(ctx context.Context) (*domain.AppRelease, error) {
	var rel domain.AppRelease
	err := r.pool.QueryRow(ctx, `
		SELECT id, version, notes, pub_date, is_active, published_by, created_at, updated_at
		FROM app_releases
		WHERE is_active = TRUE
		LIMIT 1
	`).Scan(
		&rel.ID,
		&rel.Version,
		&rel.Notes,
		&rel.PubDate,
		&rel.IsActive,
		&rel.PublishedBy,
		&rel.CreatedAt,
		&rel.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrReleaseNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("query active release: %w", err)
	}

	assets, err := r.listAssetsByReleaseIDs(ctx, r.pool, []uuid.UUID{rel.ID})
	if err != nil {
		return nil, err
	}
	rel.Assets = assets[rel.ID]
	if rel.Assets == nil {
		rel.Assets = []domain.AppReleaseAsset{}
	}
	rel.ComputeTotalDownloadCount()
	return &rel, nil
}

// List returns all releases ordered newest-first with their assets attached.
func (r *ReleaseRepository) List(ctx context.Context) ([]*domain.AppRelease, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, version, notes, pub_date, is_active, published_by, created_at, updated_at
		FROM app_releases
		ORDER BY pub_date DESC, created_at DESC
	`)
	if err != nil {
		return nil, fmt.Errorf("list releases: %w", err)
	}
	defer rows.Close()

	releases := make([]*domain.AppRelease, 0)
	releaseIDs := make([]uuid.UUID, 0)
	for rows.Next() {
		var rel domain.AppRelease
		if err := rows.Scan(
			&rel.ID,
			&rel.Version,
			&rel.Notes,
			&rel.PubDate,
			&rel.IsActive,
			&rel.PublishedBy,
			&rel.CreatedAt,
			&rel.UpdatedAt,
		); err != nil {
			return nil, fmt.Errorf("scan release: %w", err)
		}
		rel.Assets = []domain.AppReleaseAsset{}
		releases = append(releases, &rel)
		releaseIDs = append(releaseIDs, rel.ID)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate releases: %w", err)
	}
	if len(releaseIDs) == 0 {
		return releases, nil
	}

	assetMap, err := r.listAssetsByReleaseIDs(ctx, r.pool, releaseIDs)
	if err != nil {
		return nil, err
	}
	for _, rel := range releases {
		if list := assetMap[rel.ID]; list != nil {
			rel.Assets = list
		}
		rel.ComputeTotalDownloadCount()
	}
	return releases, nil
}

// Activate atomically marks releaseID as the sole active release.
func (r *ReleaseRepository) Activate(ctx context.Context, releaseID uuid.UUID) (*domain.AppRelease, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("begin activate release: %w", err)
	}
	defer rollbackReleaseTx(ctx, tx, "activate_release")

	var exists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM app_releases WHERE id = $1)`, releaseID).Scan(&exists); err != nil {
		return nil, fmt.Errorf("check release exists: %w", err)
	}
	if !exists {
		return nil, ErrReleaseNotFound
	}

	if err := setActiveReleaseTx(ctx, tx, releaseID); err != nil {
		return nil, err
	}

	rel, err := r.getByIDTx(ctx, tx, releaseID)
	if err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit activate release: %w", err)
	}
	return rel, nil
}

// UpdateNotes updates the release notes for a release by ID.
func (r *ReleaseRepository) UpdateNotes(ctx context.Context, releaseID uuid.UUID, notes string) (*domain.AppRelease, error) {
	var rel domain.AppRelease
	err := r.pool.QueryRow(ctx, `
		UPDATE app_releases
		SET notes = $2, updated_at = NOW()
		WHERE id = $1
		RETURNING id, version, notes, pub_date, is_active, published_by, created_at, updated_at
	`, releaseID, notes).Scan(
		&rel.ID,
		&rel.Version,
		&rel.Notes,
		&rel.PubDate,
		&rel.IsActive,
		&rel.PublishedBy,
		&rel.CreatedAt,
		&rel.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrReleaseNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("update release notes: %w", err)
	}

	assets, err := r.listAssetsByReleaseIDs(ctx, r.pool, []uuid.UUID{rel.ID})
	if err != nil {
		return nil, err
	}
	rel.Assets = assets[rel.ID]
	if rel.Assets == nil {
		rel.Assets = []domain.AppReleaseAsset{}
	}
	rel.ComputeTotalDownloadCount()
	return &rel, nil
}

// UpdateAssetVisibility updates whether a release asset is shown on the public download page.
func (r *ReleaseRepository) UpdateAssetVisibility(ctx context.Context, releaseID, assetID uuid.UUID, isDownloadVisible bool) (*domain.AppRelease, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("begin update release asset visibility: %w", err)
	}
	defer rollbackReleaseTx(ctx, tx, "update_release_asset_visibility")

	tag, err := tx.Exec(ctx, `
		UPDATE app_release_assets
		SET is_download_visible = $3
		WHERE release_id = $1 AND id = $2
	`, releaseID, assetID, isDownloadVisible)
	if err != nil {
		return nil, fmt.Errorf("update release asset visibility: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return nil, ErrReleaseNotFound
	}

	if _, err := tx.Exec(ctx, `
		UPDATE app_releases
		SET updated_at = NOW()
		WHERE id = $1
	`, releaseID); err != nil {
		return nil, fmt.Errorf("touch release updated_at: %w", err)
	}

	rel, err := r.getByIDTx(ctx, tx, releaseID)
	if err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit update release asset visibility: %w", err)
	}
	return rel, nil
}

// Delete removes an inactive or draft release. Active releases cannot be deleted.
func (r *ReleaseRepository) Delete(ctx context.Context, releaseID uuid.UUID) (*domain.AppRelease, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("begin delete release: %w", err)
	}
	defer rollbackReleaseTx(ctx, tx, "delete_release")

	var rel domain.AppRelease
	err = tx.QueryRow(ctx, `
		SELECT id, version, notes, pub_date, is_active, published_by, created_at, updated_at
		FROM app_releases
		WHERE id = $1
		FOR UPDATE
	`, releaseID).Scan(
		&rel.ID,
		&rel.Version,
		&rel.Notes,
		&rel.PubDate,
		&rel.IsActive,
		&rel.PublishedBy,
		&rel.CreatedAt,
		&rel.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrReleaseNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("lock release for delete: %w", err)
	}
	if rel.IsActive {
		return nil, ErrCannotDeleteActiveRelease
	}

	if _, err := tx.Exec(ctx, `DELETE FROM app_releases WHERE id = $1`, releaseID); err != nil {
		return nil, fmt.Errorf("delete release: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit delete release: %w", err)
	}
	return &rel, nil
}

func setActiveReleaseTx(ctx context.Context, tx pgx.Tx, targetID uuid.UUID) error {
	if _, err := tx.Exec(ctx, `
		UPDATE app_releases
		SET is_active = FALSE, updated_at = NOW()
		WHERE is_active = TRUE AND id <> $1
	`, targetID); err != nil {
		return fmt.Errorf("deactivate previous active release: %w", err)
	}
	if _, err := tx.Exec(ctx, `
		UPDATE app_releases
		SET is_active = TRUE, updated_at = NOW()
		WHERE id = $1
	`, targetID); err != nil {
		return fmt.Errorf("activate target release: %w", err)
	}
	return nil
}

func (r *ReleaseRepository) getByIDTx(ctx context.Context, tx pgx.Tx, releaseID uuid.UUID) (*domain.AppRelease, error) {
	var rel domain.AppRelease
	err := tx.QueryRow(ctx, `
		SELECT id, version, notes, pub_date, is_active, published_by, created_at, updated_at
		FROM app_releases
		WHERE id = $1
	`, releaseID).Scan(
		&rel.ID,
		&rel.Version,
		&rel.Notes,
		&rel.PubDate,
		&rel.IsActive,
		&rel.PublishedBy,
		&rel.CreatedAt,
		&rel.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrReleaseNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("query release by id: %w", err)
	}

	assets, err := r.listAssetsByReleaseIDs(ctx, tx, []uuid.UUID{rel.ID})
	if err != nil {
		return nil, err
	}
	rel.Assets = assets[rel.ID]
	if rel.Assets == nil {
		rel.Assets = []domain.AppReleaseAsset{}
	}
	rel.ComputeTotalDownloadCount()
	return &rel, nil
}

type releaseAssetQuerier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}

func (r *ReleaseRepository) listAssetsByReleaseIDs(ctx context.Context, q releaseAssetQuerier, releaseIDs []uuid.UUID) (map[uuid.UUID][]domain.AppReleaseAsset, error) {
	idStrings := make([]string, len(releaseIDs))
	for i, id := range releaseIDs {
		idStrings[i] = id.String()
	}
	rows, err := q.Query(ctx, `
		SELECT id, release_id, os_family, platform, installer_type, arch_label,
		       file_name, storage_path, signature, size_bytes, sha256,
		       is_updater_artifact, is_download_visible, download_count,
		       verified_etag, verification_status, verified_at, verification_error, last_checked_at,
		       created_at
		FROM app_release_assets
		WHERE release_id = ANY($1::text[]::uuid[])
		ORDER BY os_family ASC, platform ASC, installer_type ASC
	`, idStrings)
	if err != nil {
		return nil, fmt.Errorf("query release assets: %w", err)
	}
	defer rows.Close()

	grouped := make(map[uuid.UUID][]domain.AppReleaseAsset, len(releaseIDs))
	for rows.Next() {
		var asset domain.AppReleaseAsset
		if err := rows.Scan(
			&asset.ID,
			&asset.ReleaseID,
			&asset.OSFamily,
			&asset.Platform,
			&asset.InstallerType,
			&asset.ArchLabel,
			&asset.FileName,
			&asset.StoragePath,
			&asset.Signature,
			&asset.SizeBytes,
			&asset.SHA256,
			&asset.IsUpdaterArtifact,
			&asset.IsDownloadVisible,
			&asset.DownloadCount,
			&asset.VerifiedETag,
			&asset.VerificationStatus,
			&asset.VerifiedAt,
			&asset.VerificationError,
			&asset.LastCheckedAt,
			&asset.CreatedAt,
		); err != nil {
			return nil, fmt.Errorf("scan release asset: %w", err)
		}
		grouped[asset.ReleaseID] = append(grouped[asset.ReleaseID], asset)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate release assets: %w", err)
	}
	return grouped, nil
}
