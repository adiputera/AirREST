// Self-hosted Desktop and Android release management service backed by a pluggable storage provider.
//
// @author Yusuf F. Adiputera

package service

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/repository/postgres"
	"github.com/adiputera/airrest-backend/pkg/releaseauth"
	"github.com/adiputera/airrest-backend/pkg/releasestorage"
	"github.com/google/uuid"
)

type releasePublisherAuthCtxKey struct{}

// WithReleasePublisherAuth attaches verified machine publisher identity to ctx for audit logging.
func WithReleasePublisherAuth(ctx context.Context, auth releaseauth.AuthResult) context.Context {
	return context.WithValue(ctx, releasePublisherAuthCtxKey{}, auth)
}

func releasePublisherAuthFromContext(ctx context.Context) (releaseauth.AuthResult, bool) {
	if ctx == nil {
		return releaseauth.AuthResult{}, false
	}
	auth, ok := ctx.Value(releasePublisherAuthCtxKey{}).(releaseauth.AuthResult)
	return auth, ok
}

var (
	ErrInvalidReleaseInput            = errors.New("invalid release payload")
	ErrReleaseNotFound                = errors.New("release not found")
	ErrCannotDeleteActiveRelease      = errors.New("cannot delete an active release")
	ErrReleaseUnavailable             = errors.New("release registry unavailable")
	ErrReleaseIntegrityMismatch       = errors.New("release asset integrity verification failed")
	ErrReleaseVerificationUnavailable = errors.New("release verification requires a configured release storage provider")

	semverPattern   = regexp.MustCompile(`^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$`)
	platformPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9_.-]{0,63}$`)
	sha256Pattern   = regexp.MustCompile(`^[a-fA-F0-9]{64}$`)
)

// ReleaseStore defines persistence operations required by ReleaseService.
type ReleaseStore interface {
	UpsertAndMaybeActivate(ctx context.Context, release *domain.AppRelease, assets []domain.AppReleaseAsset, activate bool, mode string) (*domain.AppRelease, error)
	GetByID(ctx context.Context, releaseID uuid.UUID) (*domain.AppRelease, error)
	GetActive(ctx context.Context) (*domain.AppRelease, error)
	List(ctx context.Context) ([]*domain.AppRelease, error)
	Activate(ctx context.Context, releaseID uuid.UUID) (*domain.AppRelease, error)
	UpdateNotes(ctx context.Context, releaseID uuid.UUID, notes string) (*domain.AppRelease, error)
	UpdateAssetVisibility(ctx context.Context, releaseID, assetID uuid.UUID, isDownloadVisible bool) (*domain.AppRelease, error)
	UpdateAssetVerification(ctx context.Context, assetID uuid.UUID, update domain.ReleaseAssetVerificationUpdate) error
	IncrementAssetDownloadCount(ctx context.Context, assetID uuid.UUID) error
	Delete(ctx context.Context, releaseID uuid.UUID) (*domain.AppRelease, error)
}

// PublishReleaseAssetInput describes one installer or updater bundle supplied by CI.
type PublishReleaseAssetInput struct {
	OSFamily          string  `json:"os_family"`
	Platform          string  `json:"platform"`
	InstallerType     string  `json:"installer_type"`
	ArchLabel         string  `json:"arch_label"`
	FileName          string  `json:"file_name"`
	StoragePath       string  `json:"storage_path"`
	Signature         *string `json:"signature,omitempty"`
	SizeBytes         int64   `json:"size_bytes"`
	SHA256            string  `json:"sha256"`
	IsUpdaterArtifact bool    `json:"is_updater_artifact"`
	IsDownloadVisible *bool   `json:"is_download_visible,omitempty"`
}

// PublishReleaseInput describes the release registration request from CI or Superadmin.
type PublishReleaseInput struct {
	Version     string                     `json:"version"`
	Notes       string                     `json:"notes"`
	PubDate     *time.Time                 `json:"pub_date,omitempty"`
	PublishedBy string                     `json:"published_by,omitempty"`
	Activate    *bool                      `json:"activate,omitempty"`
	Mode        string                     `json:"mode,omitempty"`
	Assets      []PublishReleaseAssetInput `json:"assets"`
}

// ReleaseService manages self-hosted Desktop and Android release metadata and manifests.
type ReleaseService struct {
	store           ReleaseStore
	auditRepo       *postgres.AuditLogRepository
	storageProvider releasestorage.Provider
	publicPageURL   string
	downloadBaseURL string
	integrity       *releaseIntegrityChecker
	nowFn           func() time.Time
}

// NewReleaseService constructs a ReleaseService with a pluggable storage provider and optional landing URL.
func NewReleaseService(store ReleaseStore, storageProvider releasestorage.Provider, publicPageURL string) *ReleaseService {
	return &ReleaseService{
		store:           store,
		storageProvider: storageProvider,
		publicPageURL:   strings.TrimRight(strings.TrimSpace(publicPageURL), "/"),
		nowFn:           func() time.Time { return time.Now().UTC() },
	}
}

// SetDownloadBaseURL configures the optional public API origin used for 302 redirect download URLs
// when a private storage provider is active.
func (s *ReleaseService) SetDownloadBaseURL(downloadBaseURL string) {
	if s != nil {
		s.downloadBaseURL = strings.TrimRight(strings.TrimSpace(downloadBaseURL), "/")
	}
}

// SetStorageProvider swaps the active release storage provider (useful for DI and tests).
func (s *ReleaseService) SetStorageProvider(provider releasestorage.Provider, downloadBaseURL string) {
	if s != nil {
		s.storageProvider = provider
		s.downloadBaseURL = strings.TrimRight(strings.TrimSpace(downloadBaseURL), "/")
	}
}

// supportsIntegrityCheck reports whether the active storage provider supports HTTP(S) HEAD/GET integrity verification.
func (s *ReleaseService) supportsIntegrityCheck() bool {
	return s != nil && releasestorage.SupportsIntegrityCheck(s.storageProvider)
}

// SetIntegrityChecker configures ETag/SHA-256 verification settings for supported release storage providers.
// Even when cfg.Enabled is false (disabling automatic publish/download checks), the checker retains
// timeout, redirect, and probe settings so manual admin VerifyRelease requests honor them.
func (s *ReleaseService) SetIntegrityChecker(cfg ReleaseIntegrityConfig, probe BlobProbe) {
	if s == nil {
		return
	}
	if s.integrity != nil {
		s.integrity.close()
		s.integrity = nil
	}
	s.integrity = newReleaseIntegrityChecker(cfg, probe)
}

func (s *ReleaseService) hasIntegrityCheck() bool {
	return s != nil && s.supportsIntegrityCheck() && s.integrity != nil && s.integrity.cfg.Enabled
}

// Close cancels and waits for any background integrity verification goroutines.
func (s *ReleaseService) Close() {
	if s != nil && s.integrity != nil {
		s.integrity.close()
	}
}

// SetAuditLogRepository configures optional append-only security audit logging.
func (s *ReleaseService) SetAuditLogRepository(auditRepo *postgres.AuditLogRepository) {
	if s != nil {
		s.auditRepo = auditRepo
	}
}

// Publish validates and upserts a release along with its platform assets.
func (s *ReleaseService) Publish(ctx context.Context, input PublishReleaseInput, actor *domain.User) (*domain.AppRelease, error) {
	if s == nil || s.store == nil {
		return nil, ErrReleaseUnavailable
	}

	version := strings.TrimSpace(strings.TrimPrefix(input.Version, "v"))
	if len(version) == 0 || len(version) > 64 || !semverPattern.MatchString(version) {
		return nil, fmt.Errorf("%w: version must be a valid semantic version", ErrInvalidReleaseInput)
	}
	if len(input.Assets) == 0 {
		return nil, fmt.Errorf("%w: at least one release asset is required", ErrInvalidReleaseInput)
	}
	mode, err := normalizeReleasePublishMode(input.Mode)
	if err != nil {
		return nil, err
	}

	pubDate := s.now()
	if input.PubDate != nil && !input.PubDate.IsZero() {
		pubDate = input.PubDate.UTC()
	}

	publishedBy := strings.TrimSpace(input.PublishedBy)
	publisherAuth, hasPublisherAuth := releasePublisherAuthFromContext(ctx)
	if actor != nil && strings.TrimSpace(actor.Email) != "" {
		publishedBy = actor.Email
	} else if publishedBy == "" {
		if hasPublisherAuth && publisherAuth.Actor != "" && publisherAuth.Actor != releaseauth.DefaultActor {
			publishedBy = publisherAuth.Actor
		} else {
			publishedBy = "ci"
		}
	}

	seen := make(map[string]struct{}, len(input.Assets))
	assets := make([]domain.AppReleaseAsset, 0, len(input.Assets))
	for _, raw := range input.Assets {
		validated, err := validateReleaseAsset(raw)
		if err != nil {
			return nil, err
		}
		key := validated.Platform + "::" + validated.InstallerType
		if _, dup := seen[key]; dup {
			return nil, fmt.Errorf("%w: duplicate asset for %s (%s)", ErrInvalidReleaseInput, validated.Platform, validated.InstallerType)
		}
		seen[key] = struct{}{}
		validated.VerificationStatus = domain.ReleaseVerificationPending
		if s.hasIntegrityCheck() {
			meta, err := s.probeAssetHead(ctx, validated)
			if err != nil {
				return nil, err
			}
			now := s.now()
			validated.LastCheckedAt = &now
			if meta.ETag != "" {
				etag := meta.ETag
				validated.VerifiedETag = &etag
			}
		}
		assets = append(assets, validated)
	}

	activate := true
	if input.Activate != nil {
		activate = *input.Activate
	}

	rel := &domain.AppRelease{
		Version:     version,
		Notes:       strings.TrimSpace(input.Notes),
		PubDate:     pubDate,
		PublishedBy: publishedBy,
	}

	stored, err := s.store.UpsertAndMaybeActivate(ctx, rel, assets, activate, mode)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrReleaseUnavailable, err)
	}

	if s.integrity != nil {
		s.integrity.invalidateRelease(stored.Version)
		if s.hasIntegrityCheck() {
			for _, asset := range stored.Assets {
				key := asset.Platform + "::" + asset.InstallerType
				if _, submitted := seen[key]; !submitted {
					continue
				}
				s.enqueueAssetVerification(stored.Version, asset, "publish")
			}
		}
	}

	s.populateAssetURLs(stored)
	auditMeta := map[string]any{
		"version":              stored.Version,
		"mode":                 mode,
		"activate":             activate,
		"asset_count":          len(stored.Assets),
		"upserted_asset_count": len(assets),
	}
	if actor == nil && hasPublisherAuth && publisherAuth.AuthMode != "" {
		auditMeta["auth_mode"] = publisherAuth.AuthMode
	}
	s.recordReleaseAudit(ctx, actor, domain.AuditActionReleasePublish, stored.ID, auditMeta)
	return stored, nil
}

// GetDesktopUpdaterManifest builds the Tauri v2 updater manifest for the active release.
func (s *ReleaseService) GetDesktopUpdaterManifest(ctx context.Context) (*domain.DesktopUpdaterManifest, error) {
	return s.GetDesktopUpdaterManifestWithBaseURL(ctx, "")
}

// GetDesktopUpdaterManifestWithBaseURL builds the Tauri v2 updater manifest using apiBaseURL
// for 302 redirect links when a private storage provider is active.
func (s *ReleaseService) GetDesktopUpdaterManifestWithBaseURL(ctx context.Context, apiBaseURL string) (*domain.DesktopUpdaterManifest, error) {
	if s == nil || s.store == nil {
		return nil, ErrReleaseUnavailable
	}
	if s.storageProvider == nil {
		return nil, nil
	}

	rel, err := s.store.GetActive(ctx)
	if errors.Is(err, postgres.ErrReleaseNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrReleaseUnavailable, err)
	}

	platforms := make(map[string]domain.DesktopUpdaterPlatformEntry)
	bestRank := make(map[string]int)

	for _, asset := range rel.Assets {
		if !asset.IsUpdaterArtifact || asset.OSFamily == "android" {
			continue
		}
		if asset.Signature == nil || strings.TrimSpace(*asset.Signature) == "" {
			continue
		}
		downloadURL, err := s.resolveClientDownloadURL(rel.Version, asset, apiBaseURL)
		if err != nil || downloadURL == "" {
			continue
		}

		entry := domain.DesktopUpdaterPlatformEntry{
			Signature: strings.TrimSpace(*asset.Signature),
			URL:       downloadURL,
		}
		platforms[asset.Platform+"-"+asset.InstallerType] = entry

		rank := updaterInstallerPrecedence(asset.OSFamily, asset.InstallerType)
		if prevRank, exists := bestRank[asset.Platform]; !exists || rank < prevRank {
			bestRank[asset.Platform] = rank
			platforms[asset.Platform] = entry
		}
	}

	if len(platforms) == 0 {
		return nil, nil
	}

	return &domain.DesktopUpdaterManifest{
		Version:    rel.Version,
		Notes:      rel.Notes,
		PubDate:    rel.PubDate.UTC().Format(time.RFC3339),
		ReleaseURL: s.buildReleasePageURL(rel.Version),
		Platforms:  platforms,
	}, nil
}

// GetPublicLatest returns the active release formatted for the Hub Landing Page and Android updater.
func (s *ReleaseService) GetPublicLatest(ctx context.Context) (*domain.PublicRelease, error) {
	return s.GetPublicLatestWithBaseURL(ctx, "")
}

// GetPublicLatestWithBaseURL returns the active release using apiBaseURL for 302 redirect links
// when a private storage provider is active.
func (s *ReleaseService) GetPublicLatestWithBaseURL(ctx context.Context, apiBaseURL string) (*domain.PublicRelease, error) {
	if s == nil || s.store == nil {
		return nil, ErrReleaseUnavailable
	}
	if s.storageProvider == nil {
		return nil, nil
	}

	rel, err := s.store.GetActive(ctx)
	if errors.Is(err, postgres.ErrReleaseNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrReleaseUnavailable, err)
	}

	publicAssets := make([]domain.PublicReleaseAsset, 0, len(rel.Assets))
	for _, asset := range rel.Assets {
		if !asset.IsDownloadVisible {
			continue
		}
		downloadURL, err := s.resolveClientDownloadURL(rel.Version, asset, apiBaseURL)
		if err != nil || downloadURL == "" {
			continue
		}
		publicAssets = append(publicAssets, domain.PublicReleaseAsset{
			OSFamily:      asset.OSFamily,
			Platform:      asset.Platform,
			InstallerType: asset.InstallerType,
			ArchLabel:     asset.ArchLabel,
			FileName:      asset.FileName,
			DownloadURL:   downloadURL,
			SizeBytes:     asset.SizeBytes,
			SHA256:        asset.SHA256,
		})
	}

	if len(publicAssets) == 0 {
		return nil, nil
	}

	return &domain.PublicRelease{
		Version:    rel.Version,
		Notes:      rel.Notes,
		PubDate:    rel.PubDate.UTC(),
		ReleaseURL: s.buildReleasePageURL(rel.Version),
		Assets:     publicAssets,
	}, nil
}

// ResolveRedirectDownloadURL validates an active release asset and returns a fresh direct or signed download URL.
func (s *ReleaseService) ResolveRedirectDownloadURL(ctx context.Context, version, fileName string) (string, error) {
	if s == nil || s.store == nil {
		return "", ErrReleaseUnavailable
	}
	if s.storageProvider == nil {
		return "", ErrReleaseNotFound
	}

	cleanVersion := strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(version), "v"))
	cleanFile := strings.TrimSpace(fileName)
	if cleanVersion == "" || !semverPattern.MatchString(cleanVersion) {
		return "", ErrReleaseNotFound
	}
	if cleanFile == "" || len(cleanFile) > 255 || strings.ContainsAny(cleanFile, "/\\?#") || strings.Contains(cleanFile, "..") || hasControlChars(cleanFile) {
		return "", ErrReleaseNotFound
	}

	rel, err := s.store.GetActive(ctx)
	if errors.Is(err, postgres.ErrReleaseNotFound) {
		return "", ErrReleaseNotFound
	}
	if err != nil {
		return "", fmt.Errorf("%w: %v", ErrReleaseUnavailable, err)
	}
	if rel.Version != cleanVersion {
		return "", ErrReleaseNotFound
	}

	for _, asset := range rel.Assets {
		if asset.FileName != cleanFile {
			continue
		}
		if !asset.IsDownloadVisible && !asset.IsUpdaterArtifact {
			continue
		}
		if s.supportsIntegrityCheck() {
			if err := s.checkDownloadIntegrity(ctx, rel.Version, asset); err != nil {
				return "", err
			}
		}
		resolved, err := s.storageProvider.ResolveDownloadURL(asset.StoragePath, s.now())
		if err != nil {
			if s.storageProvider.IsPrivate() {
				return "", fmt.Errorf("%w: %v", ErrReleaseUnavailable, err)
			}
			return "", ErrReleaseNotFound
		}
		if resolved == "" {
			return "", ErrReleaseNotFound
		}
		if err := s.store.IncrementAssetDownloadCount(ctx, asset.ID); err != nil {
			slog.Warn("failed to increment release asset download count",
				"operation", "download_release_asset",
				"version", rel.Version,
				"file_name", asset.FileName,
				"asset_id", asset.ID,
				"error", err,
			)
		}
		return resolved, nil
	}
	return "", ErrReleaseNotFound
}

// ListAdmin returns all registered releases for Superadmin management.
func (s *ReleaseService) ListAdmin(ctx context.Context) ([]*domain.AppRelease, error) {
	if s == nil || s.store == nil {
		return nil, ErrReleaseUnavailable
	}
	releases, err := s.store.List(ctx)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrReleaseUnavailable, err)
	}
	for _, rel := range releases {
		s.populateAssetURLs(rel)
	}
	return releases, nil
}

// Activate switches the active release pointer atomically (publish draft or rollback).
func (s *ReleaseService) Activate(ctx context.Context, releaseID uuid.UUID, actor *domain.User) (*domain.AppRelease, error) {
	if s == nil || s.store == nil {
		return nil, ErrReleaseUnavailable
	}
	if releaseID == uuid.Nil {
		return nil, ErrReleaseNotFound
	}
	rel, err := s.store.Activate(ctx, releaseID)
	if errors.Is(err, postgres.ErrReleaseNotFound) {
		return nil, ErrReleaseNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrReleaseUnavailable, err)
	}
	if s.integrity != nil {
		s.integrity.invalidateRelease(rel.Version)
	}
	s.populateAssetURLs(rel)
	s.recordReleaseAudit(ctx, actor, domain.AuditActionReleaseActivate, rel.ID, map[string]any{
		"version": rel.Version,
	})
	return rel, nil
}

// VerifyRelease synchronously streams SHA-256 verification for all assets in a release and persists results.
func (s *ReleaseService) VerifyRelease(ctx context.Context, releaseID uuid.UUID, actor *domain.User) (*domain.AppRelease, error) {
	if s == nil || s.store == nil {
		return nil, ErrReleaseUnavailable
	}
	if s.storageProvider == nil {
		return nil, ErrReleaseVerificationUnavailable
	}
	if !s.supportsIntegrityCheck() {
		return nil, ErrReleaseVerificationUnavailable
	}
	if releaseID == uuid.Nil {
		return nil, ErrReleaseNotFound
	}
	rel, err := s.store.GetByID(ctx, releaseID)
	if errors.Is(err, postgres.ErrReleaseNotFound) {
		return nil, ErrReleaseNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrReleaseUnavailable, err)
	}

	checker := s.integrity
	if checker == nil {
		checker = newReleaseIntegrityChecker(ReleaseIntegrityConfig{Enabled: true}, nil)
		s.integrity = checker
	}

	verifiedCount := 0
	mismatchCount := 0
	errorCount := 0
	for i := range rel.Assets {
		asset := rel.Assets[i]
		update := s.verifyAssetStream(ctx, rel.Version, asset, "admin_verify")
		if err := s.store.UpdateAssetVerification(ctx, asset.ID, update); err != nil {
			return nil, fmt.Errorf("%w: %v", ErrReleaseUnavailable, err)
		}
		rel.Assets[i].VerifiedETag = update.VerifiedETag
		rel.Assets[i].VerificationStatus = update.VerificationStatus
		rel.Assets[i].VerifiedAt = update.VerifiedAt
		rel.Assets[i].VerificationError = update.VerificationError
		checkedAt := update.LastCheckedAt
		rel.Assets[i].LastCheckedAt = &checkedAt

		switch update.VerificationStatus {
		case domain.ReleaseVerificationVerified:
			verifiedCount++
		case domain.ReleaseVerificationMismatch:
			mismatchCount++
		default:
			errorCount++
		}
	}

	checker.invalidateRelease(rel.Version)
	s.populateAssetURLs(rel)
	s.recordReleaseAudit(ctx, actor, domain.AuditActionReleaseVerify, rel.ID, map[string]any{
		"version":        rel.Version,
		"asset_count":    len(rel.Assets),
		"verified_count": verifiedCount,
		"mismatch_count": mismatchCount,
		"error_count":    errorCount,
	})
	return rel, nil
}

// UpdateNotes edits the release notes of a registered release.
func (s *ReleaseService) UpdateNotes(ctx context.Context, releaseID uuid.UUID, notes string, actor *domain.User) (*domain.AppRelease, error) {
	if s == nil || s.store == nil {
		return nil, ErrReleaseUnavailable
	}
	if releaseID == uuid.Nil {
		return nil, ErrReleaseNotFound
	}
	rel, err := s.store.UpdateNotes(ctx, releaseID, strings.TrimSpace(notes))
	if errors.Is(err, postgres.ErrReleaseNotFound) {
		return nil, ErrReleaseNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrReleaseUnavailable, err)
	}
	s.populateAssetURLs(rel)
	s.recordReleaseAudit(ctx, actor, domain.AuditActionReleaseUpdate, rel.ID, map[string]any{
		"version": rel.Version,
	})
	return rel, nil
}

// UpdateAssetVisibility toggles whether a release asset is listed on the public download page.
// Updater artifact availability is unaffected when an updater bundle is hidden from public downloads.
func (s *ReleaseService) UpdateAssetVisibility(ctx context.Context, releaseID, assetID uuid.UUID, isDownloadVisible bool, actor *domain.User) (*domain.AppRelease, error) {
	if s == nil || s.store == nil {
		return nil, ErrReleaseUnavailable
	}
	if releaseID == uuid.Nil || assetID == uuid.Nil {
		return nil, ErrReleaseNotFound
	}
	rel, err := s.store.UpdateAssetVisibility(ctx, releaseID, assetID, isDownloadVisible)
	if errors.Is(err, postgres.ErrReleaseNotFound) {
		return nil, ErrReleaseNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrReleaseUnavailable, err)
	}
	s.populateAssetURLs(rel)
	var fileName string
	for _, asset := range rel.Assets {
		if asset.ID == assetID {
			fileName = asset.FileName
			break
		}
	}
	auditMeta := map[string]any{
		"version":             rel.Version,
		"asset_id":            assetID.String(),
		"is_download_visible": isDownloadVisible,
	}
	if fileName != "" {
		auditMeta["file_name"] = fileName
	}
	s.recordReleaseAudit(ctx, actor, domain.AuditActionReleaseUpdate, rel.ID, auditMeta)
	return rel, nil
}

// Delete removes an inactive or draft release. Active releases return ErrCannotDeleteActiveRelease.
func (s *ReleaseService) Delete(ctx context.Context, releaseID uuid.UUID, actor *domain.User) error {
	if s == nil || s.store == nil {
		return ErrReleaseUnavailable
	}
	if releaseID == uuid.Nil {
		return ErrReleaseNotFound
	}
	deleted, err := s.store.Delete(ctx, releaseID)
	if errors.Is(err, postgres.ErrReleaseNotFound) {
		return ErrReleaseNotFound
	}
	if errors.Is(err, postgres.ErrCannotDeleteActiveRelease) {
		return ErrCannotDeleteActiveRelease
	}
	if err != nil {
		return fmt.Errorf("%w: %v", ErrReleaseUnavailable, err)
	}
	if s.integrity != nil {
		s.integrity.invalidateRelease(deleted.Version)
	}
	s.recordReleaseAudit(ctx, actor, domain.AuditActionReleaseDelete, deleted.ID, map[string]any{
		"version": deleted.Version,
	})
	return nil
}

func (s *ReleaseService) buildReleasePageURL(version string) string {
	if s.publicPageURL == "" {
		return ""
	}
	return fmt.Sprintf("%s/?release=v%s", s.publicPageURL, url.QueryEscape(version))
}

func (s *ReleaseService) now() time.Time {
	if s != nil && s.nowFn != nil {
		return s.nowFn().UTC()
	}
	return time.Now().UTC()
}

func (s *ReleaseService) effectiveDownloadBaseURL(requestBaseURL string) string {
	if s != nil && s.downloadBaseURL != "" {
		return s.downloadBaseURL
	}
	return strings.TrimRight(strings.TrimSpace(requestBaseURL), "/")
}

func (s *ReleaseService) buildRedirectDownloadURL(baseURL, version, fileName string) string {
	return fmt.Sprintf(
		"%s/api/v1/releases/download/v%s/%s",
		strings.TrimRight(baseURL, "/"),
		url.PathEscape(version),
		url.PathEscape(fileName),
	)
}

func (s *ReleaseService) resolveClientDownloadURL(version string, asset domain.AppReleaseAsset, requestBaseURL string) (string, error) {
	if s.storageProvider == nil {
		return "", nil
	}
	if base := s.effectiveDownloadBaseURL(requestBaseURL); base != "" {
		return s.buildRedirectDownloadURL(base, version, asset.FileName), nil
	}
	return s.storageProvider.ResolveDownloadURL(asset.StoragePath, s.now())
}

func (s *ReleaseService) populateAssetURLs(rel *domain.AppRelease) {
	if rel == nil {
		return
	}
	rel.ComputeTotalDownloadCount()
	if s.storageProvider == nil {
		return
	}
	for i := range rel.Assets {
		if s.downloadBaseURL != "" {
			rel.Assets[i].DownloadURL = s.buildRedirectDownloadURL(s.downloadBaseURL, rel.Version, rel.Assets[i].FileName)
			continue
		}
		if resolved, err := s.storageProvider.ResolveDownloadURL(rel.Assets[i].StoragePath, s.now()); err == nil && resolved != "" {
			rel.Assets[i].DownloadURL = resolved
		}
	}
}

func (s *ReleaseService) recordReleaseAudit(ctx context.Context, actor *domain.User, action string, targetID uuid.UUID, metadata map[string]any) {
	if s == nil || s.auditRepo == nil {
		return
	}
	if actor != nil {
		recordSecurityAudit(ctx, s.auditRepo, actor, action, "app_release", &targetID, nil, nil, metadata)
		return
	}
	var metaRaw json.RawMessage
	if len(metadata) > 0 {
		if encoded, err := json.Marshal(metadata); err == nil {
			metaRaw = encoded
		}
	}
	actorEmail := releaseauth.DefaultActor
	if auth, ok := releasePublisherAuthFromContext(ctx); ok && strings.TrimSpace(auth.Actor) != "" {
		actorEmail = auth.Actor
	}
	if err := s.auditRepo.Record(ctx, &domain.SecurityAuditLog{
		Actor: domain.AuditActor{
			ID:    nil,
			Email: actorEmail,
			Role:  "ci_publisher",
		},
		Action: action,
		Target: domain.AuditTarget{
			Type: "app_release",
			ID:   &targetID,
		},
		Metadata: metaRaw,
	}); err != nil {
		slog.Error("failed to record release security audit log", "action", action, "error", err)
	}
}

func updaterInstallerPrecedence(osFamily, installerType string) int {
	switch osFamily {
	case "windows":
		switch installerType {
		case "nsis":
			return 1
		case "msi":
			return 2
		}
	case "linux":
		switch installerType {
		case "appimage":
			return 1
		case "deb":
			return 2
		case "rpm":
			return 3
		}
	case "macos":
		if installerType == "app" {
			return 1
		}
	}
	return 99
}

func normalizeReleasePublishMode(raw string) (string, error) {
	mode := strings.ToLower(strings.TrimSpace(raw))
	if mode == "" {
		return domain.ReleasePublishModeUpsert, nil
	}
	if mode == domain.ReleasePublishModeUpsert || mode == domain.ReleasePublishModeReplace {
		return mode, nil
	}
	return "", fmt.Errorf("%w: mode must be \"upsert\" or \"replace\"", ErrInvalidReleaseInput)
}

func validateReleaseAsset(raw PublishReleaseAssetInput) (domain.AppReleaseAsset, error) {
	osFamily := strings.ToLower(strings.TrimSpace(raw.OSFamily))
	installerType := strings.ToLower(strings.TrimSpace(raw.InstallerType))
	platform := strings.ToLower(strings.TrimSpace(raw.Platform))
	archLabel := strings.TrimSpace(raw.ArchLabel)
	fileName := strings.TrimSpace(raw.FileName)
	sha := strings.ToLower(strings.TrimSpace(raw.SHA256))

	if !isValidOSInstallerPair(osFamily, installerType) {
		return domain.AppReleaseAsset{}, fmt.Errorf("%w: unsupported os_family/installer_type (%s/%s)", ErrInvalidReleaseInput, raw.OSFamily, raw.InstallerType)
	}
	if !platformPattern.MatchString(platform) {
		return domain.AppReleaseAsset{}, fmt.Errorf("%w: invalid platform identifier", ErrInvalidReleaseInput)
	}
	if fileName == "" || len(fileName) > 255 || strings.ContainsAny(fileName, "/\\") || strings.Contains(fileName, "..") || hasControlChars(fileName) {
		return domain.AppReleaseAsset{}, fmt.Errorf("%w: invalid file_name", ErrInvalidReleaseInput)
	}
	storagePath, err := releasestorage.SanitizePath(raw.StoragePath)
	if err != nil {
		return domain.AppReleaseAsset{}, fmt.Errorf("%w: %v", ErrInvalidReleaseInput, err)
	}
	if raw.SizeBytes <= 0 {
		return domain.AppReleaseAsset{}, fmt.Errorf("%w: size_bytes must be positive", ErrInvalidReleaseInput)
	}
	if !sha256Pattern.MatchString(sha) {
		return domain.AppReleaseAsset{}, fmt.Errorf("%w: sha256 must be a 64-character hex digest", ErrInvalidReleaseInput)
	}

	var signature *string
	if raw.Signature != nil && strings.TrimSpace(*raw.Signature) != "" {
		trimmedSig := strings.TrimSpace(*raw.Signature)
		if err := validateTauriSignature(trimmedSig); err != nil {
			return domain.AppReleaseAsset{}, err
		}
		signature = &trimmedSig
	}
	if raw.IsUpdaterArtifact {
		if osFamily == "android" {
			return domain.AppReleaseAsset{}, fmt.Errorf("%w: android APK assets cannot be marked as desktop updater artifacts", ErrInvalidReleaseInput)
		}
		if signature == nil {
			return domain.AppReleaseAsset{}, fmt.Errorf("%w: signature is required for updater artifact %s", ErrInvalidReleaseInput, fileName)
		}
	}

	isVisible := true
	if raw.IsDownloadVisible != nil {
		isVisible = *raw.IsDownloadVisible
	}

	return domain.AppReleaseAsset{
		OSFamily:          osFamily,
		Platform:          platform,
		InstallerType:     installerType,
		ArchLabel:         archLabel,
		FileName:          fileName,
		StoragePath:       storagePath,
		Signature:         signature,
		SizeBytes:         raw.SizeBytes,
		SHA256:            sha,
		IsUpdaterArtifact: raw.IsUpdaterArtifact,
		IsDownloadVisible: isVisible,
	}, nil
}

func isValidOSInstallerPair(osFamily, installerType string) bool {
	switch osFamily {
	case "windows":
		return installerType == "nsis" || installerType == "msi"
	case "macos":
		return installerType == "app" || installerType == "dmg"
	case "linux":
		return installerType == "appimage" || installerType == "deb" || installerType == "rpm"
	case "android":
		return installerType == "apk"
	default:
		return false
	}
}

func hasControlChars(s string) bool {
	for _, r := range s {
		if r < 0x20 || r == 0x7f {
			return true
		}
	}
	return false
}

func validateTauriSignature(signature string) error {
	decoded, err := base64.StdEncoding.DecodeString(signature)
	if err != nil {
		return fmt.Errorf("%w: invalid base64 updater signature", ErrInvalidReleaseInput)
	}
	text := string(decoded)
	if !strings.HasPrefix(text, "untrusted comment: ") ||
		(!strings.Contains(text, "\ntrusted comment: ") && !strings.Contains(text, "\r\ntrusted comment: ")) {
		return fmt.Errorf("%w: invalid Tauri minisign signature format", ErrInvalidReleaseInput)
	}
	return nil
}
