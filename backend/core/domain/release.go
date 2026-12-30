// Domain models for self-hosted Desktop and Android application releases.
//
// @author Yusuf F. Adiputera

package domain

import (
	"time"

	"github.com/google/uuid"
)

// AppRelease represents a unified Desktop & Android application release entry.
type AppRelease struct {
	ID                 uuid.UUID         `json:"id"`
	Version            string            `json:"version"`
	Notes              string            `json:"notes"`
	PubDate            time.Time         `json:"pub_date"`
	IsActive           bool              `json:"is_active"`
	PublishedBy        string            `json:"published_by"`
	TotalDownloadCount int64             `json:"total_download_count"`
	CreatedAt          time.Time         `json:"created_at"`
	UpdatedAt          time.Time         `json:"updated_at"`
	Assets             []AppReleaseAsset `json:"assets"`
}

// ComputeTotalDownloadCount aggregates per-asset download counts onto the release version.
func (r *AppRelease) ComputeTotalDownloadCount() int64 {
	if r == nil {
		return 0
	}
	var total int64
	for _, asset := range r.Assets {
		total += asset.DownloadCount
	}
	r.TotalDownloadCount = total
	return total
}

// Release asset integrity verification status constants.
const (
	ReleaseVerificationPending  = "pending"
	ReleaseVerificationVerified = "verified"
	ReleaseVerificationMismatch = "mismatch"
	ReleaseVerificationError    = "error"
)

// Release publish asset reconciliation mode constants.
const (
	ReleasePublishModeUpsert  = "upsert"
	ReleasePublishModeReplace = "replace"
)

// AppReleaseAsset represents a single platform installer or updater bundle belonging to a release.
type AppReleaseAsset struct {
	ID                 uuid.UUID  `json:"id"`
	ReleaseID          uuid.UUID  `json:"release_id"`
	OSFamily           string     `json:"os_family"`
	Platform           string     `json:"platform"`
	InstallerType      string     `json:"installer_type"`
	ArchLabel          string     `json:"arch_label"`
	FileName           string     `json:"file_name"`
	StoragePath        string     `json:"storage_path"`
	DownloadURL        string     `json:"download_url,omitempty"`
	Signature          *string    `json:"signature,omitempty"`
	SizeBytes          int64      `json:"size_bytes"`
	SHA256             string     `json:"sha256"`
	IsUpdaterArtifact  bool       `json:"is_updater_artifact"`
	IsDownloadVisible  bool       `json:"is_download_visible"`
	DownloadCount      int64      `json:"download_count"`
	VerifiedETag       *string    `json:"verified_etag,omitempty"`
	VerificationStatus string     `json:"verification_status"`
	VerifiedAt         *time.Time `json:"verified_at,omitempty"`
	VerificationError  *string    `json:"verification_error,omitempty"`
	LastCheckedAt      *time.Time `json:"last_checked_at,omitempty"`
	CreatedAt          time.Time  `json:"created_at"`
}

// ReleaseAssetVerificationUpdate holds integrity verification metadata persisted for a single release asset.
type ReleaseAssetVerificationUpdate struct {
	VerifiedETag       *string
	VerificationStatus string
	VerifiedAt         *time.Time
	VerificationError  *string
	LastCheckedAt      time.Time
}

// PublicReleaseAsset is the public-facing download asset representation for Hub and Android updater.
type PublicReleaseAsset struct {
	OSFamily      string `json:"os_family"`
	Platform      string `json:"platform"`
	InstallerType string `json:"installer_type"`
	ArchLabel     string `json:"arch_label"`
	FileName      string `json:"file_name"`
	DownloadURL   string `json:"download_url"`
	SizeBytes     int64  `json:"size_bytes"`
	SHA256        string `json:"sha256"`
}

// PublicRelease is the public-facing active release payload returned by GET /api/v1/releases/latest.
type PublicRelease struct {
	Version    string               `json:"version"`
	Notes      string               `json:"notes"`
	PubDate    time.Time            `json:"pub_date"`
	ReleaseURL string               `json:"release_url,omitempty"`
	Assets     []PublicReleaseAsset `json:"assets"`
}

// DesktopUpdaterPlatformEntry represents one signed target entry inside Tauri v2 latest.json.
type DesktopUpdaterPlatformEntry struct {
	Signature string `json:"signature"`
	URL       string `json:"url"`
}

// DesktopUpdaterManifest represents the Tauri v2 updater manifest returned by GET /api/v1/releases/desktop/latest.json.
type DesktopUpdaterManifest struct {
	Version    string                                 `json:"version"`
	Notes      string                                 `json:"notes"`
	PubDate    string                                 `json:"pub_date"`
	ReleaseURL string                                 `json:"release_url,omitempty"`
	Platforms  map[string]DesktopUpdaterPlatformEntry `json:"platforms"`
}
