package service

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/repository/postgres"
	"github.com/adiputera/airrest-backend/pkg/releaseauth"
	"github.com/adiputera/airrest-backend/pkg/releasestorage"
	"github.com/google/uuid"
)

type fakeReleaseStore struct {
	mu       sync.Mutex
	releases map[uuid.UUID]*domain.AppRelease
}

func newFakeReleaseStore() *fakeReleaseStore {
	return &fakeReleaseStore{releases: make(map[uuid.UUID]*domain.AppRelease)}
}

func (f *fakeReleaseStore) UpsertAndMaybeActivate(_ context.Context, rel *domain.AppRelease, assets []domain.AppReleaseAsset, activate bool, mode string) (*domain.AppRelease, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if mode == "" {
		mode = domain.ReleasePublishModeUpsert
	}
	var existing *domain.AppRelease
	for _, r := range f.releases {
		if r.Version == rel.Version {
			existing = r
			break
		}
	}
	now := time.Now().UTC()
	if existing == nil {
		id := uuid.New()
		existing = &domain.AppRelease{ID: id, Version: rel.Version, CreatedAt: now}
		f.releases[id] = existing
	}
	if mode == domain.ReleasePublishModeReplace || rel.Notes != "" {
		existing.Notes = rel.Notes
	}
	existing.PubDate = rel.PubDate
	existing.PublishedBy = rel.PublishedBy
	existing.UpdatedAt = now
	byKey := make(map[string]domain.AppReleaseAsset, len(existing.Assets))
	for _, a := range existing.Assets {
		byKey[a.Platform+"::"+a.InstallerType] = a
	}
	if mode == domain.ReleasePublishModeReplace {
		replaced := make([]domain.AppReleaseAsset, 0, len(assets))
		for _, a := range assets {
			if prev, exists := byKey[a.Platform+"::"+a.InstallerType]; exists {
				a.ID = prev.ID
				a.ReleaseID = existing.ID
				a.CreatedAt = prev.CreatedAt
				if prev.SHA256 == a.SHA256 && prev.DownloadCount > a.DownloadCount {
					a.DownloadCount = prev.DownloadCount
				}
			} else {
				a.ID = uuid.New()
				a.ReleaseID = existing.ID
				a.CreatedAt = now
			}
			replaced = append(replaced, a)
		}
		existing.Assets = replaced
	} else {
		idxByKey := make(map[string]int, len(existing.Assets))
		for i, a := range existing.Assets {
			idxByKey[a.Platform+"::"+a.InstallerType] = i
		}
		for _, a := range assets {
			key := a.Platform + "::" + a.InstallerType
			if idx, exists := idxByKey[key]; exists {
				prev := existing.Assets[idx]
				a.ID = prev.ID
				a.ReleaseID = existing.ID
				a.CreatedAt = prev.CreatedAt
				if prev.SHA256 == a.SHA256 && prev.DownloadCount > a.DownloadCount {
					a.DownloadCount = prev.DownloadCount
				}
				existing.Assets[idx] = a
			} else {
				a.ID = uuid.New()
				a.ReleaseID = existing.ID
				a.CreatedAt = now
				existing.Assets = append(existing.Assets, a)
				idxByKey[key] = len(existing.Assets) - 1
			}
		}
	}
	if activate {
		for _, r := range f.releases {
			r.IsActive = r.ID == existing.ID
		}
	}
	existing.ComputeTotalDownloadCount()
	return cloneRelease(existing), nil
}

func (f *fakeReleaseStore) GetByID(_ context.Context, id uuid.UUID) (*domain.AppRelease, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	rel, ok := f.releases[id]
	if !ok {
		return nil, postgres.ErrReleaseNotFound
	}
	return cloneRelease(rel), nil
}

func (f *fakeReleaseStore) GetActive(_ context.Context) (*domain.AppRelease, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, r := range f.releases {
		if r.IsActive {
			return cloneRelease(r), nil
		}
	}
	return nil, postgres.ErrReleaseNotFound
}

func (f *fakeReleaseStore) List(_ context.Context) ([]*domain.AppRelease, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	out := make([]*domain.AppRelease, 0, len(f.releases))
	for _, r := range f.releases {
		out = append(out, cloneRelease(r))
	}
	return out, nil
}

func (f *fakeReleaseStore) Activate(_ context.Context, id uuid.UUID) (*domain.AppRelease, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	target, ok := f.releases[id]
	if !ok {
		return nil, postgres.ErrReleaseNotFound
	}
	for _, r := range f.releases {
		r.IsActive = r.ID == id
	}
	return cloneRelease(target), nil
}

func (f *fakeReleaseStore) UpdateNotes(_ context.Context, id uuid.UUID, notes string) (*domain.AppRelease, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	target, ok := f.releases[id]
	if !ok {
		return nil, postgres.ErrReleaseNotFound
	}
	target.Notes = notes
	return cloneRelease(target), nil
}

func (f *fakeReleaseStore) UpdateAssetVisibility(_ context.Context, releaseID, assetID uuid.UUID, isDownloadVisible bool) (*domain.AppRelease, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	target, ok := f.releases[releaseID]
	if !ok {
		return nil, postgres.ErrReleaseNotFound
	}
	for i := range target.Assets {
		if target.Assets[i].ID == assetID {
			target.Assets[i].IsDownloadVisible = isDownloadVisible
			return cloneRelease(target), nil
		}
	}
	return nil, postgres.ErrReleaseNotFound
}

func (f *fakeReleaseStore) UpdateAssetVerification(_ context.Context, assetID uuid.UUID, update domain.ReleaseAssetVerificationUpdate) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, r := range f.releases {
		for i := range r.Assets {
			if r.Assets[i].ID == assetID {
				r.Assets[i].VerifiedETag = update.VerifiedETag
				r.Assets[i].VerificationStatus = update.VerificationStatus
				r.Assets[i].VerifiedAt = update.VerifiedAt
				r.Assets[i].VerificationError = update.VerificationError
				checkedAt := update.LastCheckedAt
				r.Assets[i].LastCheckedAt = &checkedAt
				return nil
			}
		}
	}
	return postgres.ErrReleaseNotFound
}

func (f *fakeReleaseStore) IncrementAssetDownloadCount(_ context.Context, assetID uuid.UUID) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, r := range f.releases {
		for i := range r.Assets {
			if r.Assets[i].ID == assetID {
				r.Assets[i].DownloadCount++
				r.ComputeTotalDownloadCount()
				return nil
			}
		}
	}
	return postgres.ErrReleaseNotFound
}

func (f *fakeReleaseStore) Delete(_ context.Context, id uuid.UUID) (*domain.AppRelease, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	target, ok := f.releases[id]
	if !ok {
		return nil, postgres.ErrReleaseNotFound
	}
	if target.IsActive {
		return nil, postgres.ErrCannotDeleteActiveRelease
	}
	delete(f.releases, id)
	return cloneRelease(target), nil
}

func cloneRelease(src *domain.AppRelease) *domain.AppRelease {
	cp := *src
	cp.Assets = append([]domain.AppReleaseAsset(nil), src.Assets...)
	return &cp
}

type fakePrivateStorageProvider struct {
	baseURL string
	token   string
}

func (p *fakePrivateStorageProvider) Name() string                  { return "fake_private" }
func (p *fakePrivateStorageProvider) BaseURL() string               { return p.baseURL }
func (p *fakePrivateStorageProvider) IsPrivate() bool               { return true }
func (p *fakePrivateStorageProvider) SupportsIntegrityCheck() bool  { return true }
func (p *fakePrivateStorageProvider) ResolveDownloadURL(storagePath string, _ time.Time) (string, error) {
	joined, err := releasestorage.JoinBaseURL(p.baseURL, storagePath)
	if err != nil {
		return "", err
	}
	return joined + "?sig=" + p.token, nil
}

type fakeCustomStorageProvider struct {
	baseURL string
}

func (p *fakeCustomStorageProvider) Name() string    { return "custom_portal" }
func (p *fakeCustomStorageProvider) BaseURL() string { return p.baseURL }
func (p *fakeCustomStorageProvider) IsPrivate() bool { return false }
func (p *fakeCustomStorageProvider) ResolveDownloadURL(storagePath string, _ time.Time) (string, error) {
	return releasestorage.JoinBaseURL(p.baseURL, storagePath)
}

type fakeBlobProbe struct {
	mu      sync.Mutex
	headRes map[string]BlobHeadResult
	headErr error
	data    map[string]string
	heads   int
}

func (p *fakeBlobProbe) Head(_ context.Context, downloadURL string) (BlobHeadResult, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.heads++
	if p.headErr != nil {
		return BlobHeadResult{}, p.headErr
	}
	for k, v := range p.headRes {
		if strings.Contains(downloadURL, k) {
			return v, nil
		}
	}
	return BlobHeadResult{StatusCode: http.StatusNotFound}, nil
}

func (p *fakeBlobProbe) Open(_ context.Context, downloadURL string) (io.ReadCloser, BlobHeadResult, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	for k, body := range p.data {
		if strings.Contains(downloadURL, k) {
			meta := p.headRes[k]
			if meta.StatusCode == 0 {
				meta.StatusCode = http.StatusOK
			}
			return io.NopCloser(strings.NewReader(body)), meta, nil
		}
	}
	return nil, BlobHeadResult{StatusCode: http.StatusNotFound}, nil
}

func validMinisignSig() string {
	raw := "untrusted comment: minisign signature\nRWQ123456\ntrusted comment: timestamp:1700000000\nsigdata=="
	return base64.StdEncoding.EncodeToString([]byte(raw))
}

func sha256Hex(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

func TestReleaseServicePublicAndPrivateProviders(t *testing.T) {
	ctx := context.Background()
	store := newFakeReleaseStore()
	pubProvider, err := releasestorage.NewPublicURLProvider("https://cdn.example.com/releases")
	if err != nil {
		t.Fatalf("new public provider: %v", err)
	}
	svc := NewReleaseService(store, pubProvider, "https://hub.example.com")
	defer svc.Close()

	sig := validMinisignSig()
	rel, err := svc.Publish(ctx, PublishReleaseInput{
		Version: "v1.25.1",
		Notes:   "Release notes",
		Assets: []PublishReleaseAssetInput{
			{
				OSFamily:          "windows",
				Platform:          "windows-x86_64",
				InstallerType:     "nsis",
				ArchLabel:         "x64",
				FileName:          "AirREST Setup.exe",
				StoragePath:       "releases/v1.25.1/AirREST Setup.exe",
				Signature:         &sig,
				SizeBytes:         9,
				SHA256:            sha256Hex("exe-bytes"),
				IsUpdaterArtifact: true,
			},
			{
				OSFamily:          "android",
				Platform:          "android-arm64",
				InstallerType:     "apk",
				ArchLabel:         "ARM64",
				FileName:          "airrest-1.25.1-android-arm64.apk",
				StoragePath:       "releases/v1.25.1/airrest-1.25.1-android-arm64.apk",
				SizeBytes:         9,
				SHA256:            sha256Hex("apk-bytes"),
				IsUpdaterArtifact: false,
			},
		},
	}, nil)
	if err != nil {
		t.Fatalf("publish release: %v", err)
	}
	if rel.Version != "1.25.1" || !rel.IsActive {
		t.Fatalf("unexpected published release: version=%s active=%v", rel.Version, rel.IsActive)
	}

	manifest, err := svc.GetDesktopUpdaterManifestWithBaseURL(ctx, "https://api.example.com")
	if err != nil || manifest == nil {
		t.Fatalf("get desktop manifest: %v (%v)", manifest, err)
	}
	entry, ok := manifest.Platforms["windows-x86_64"]
	if !ok || entry.URL != "https://api.example.com/api/v1/releases/download/v1.25.1/AirREST%20Setup.exe" {
		t.Fatalf("expected public provider manifest to route through backend redirect, got %+v", entry)
	}
	if manifest.ReleaseURL != "https://hub.example.com/?release=v1.25.1" {
		t.Fatalf("unexpected release URL: %q", manifest.ReleaseURL)
	}

	// Without a download/request base URL, public provider falls back to direct storage URL
	directManifest, err := svc.GetDesktopUpdaterManifest(ctx)
	if err != nil || directManifest == nil {
		t.Fatalf("get direct desktop manifest: %v (%v)", directManifest, err)
	}
	if directEntry := directManifest.Platforms["windows-x86_64"]; directEntry.URL != "https://cdn.example.com/releases/releases/v1.25.1/AirREST%20Setup.exe" {
		t.Fatalf("unexpected direct manifest platform entry: %+v", directEntry)
	}

	// Public provider runs integrity checks and tracks download counts on redirect
	pubProbe := &fakeBlobProbe{
		headRes: map[string]BlobHeadResult{
			"AirREST%20Setup.exe":              {ETag: `"pub-exe"`, ContentLength: 9, StatusCode: http.StatusOK},
			"airrest-1.25.1-android-arm64.apk": {ETag: `"pub-apk"`, ContentLength: 9, StatusCode: http.StatusOK},
		},
		data: map[string]string{
			"AirREST%20Setup.exe":              "exe-bytes",
			"airrest-1.25.1-android-arm64.apk": "apk-bytes",
		},
	}
	svc.SetIntegrityChecker(ReleaseIntegrityConfig{Enabled: true, CacheTTL: time.Minute, HeadTimeout: time.Second}, pubProbe)
	pubVerified, err := svc.VerifyRelease(ctx, rel.ID, nil)
	if err != nil {
		t.Fatalf("verify public release: %v", err)
	}
	if pubVerified.Assets[0].VerificationStatus != domain.ReleaseVerificationVerified {
		t.Fatalf("expected public asset to be verified, got %s", pubVerified.Assets[0].VerificationStatus)
	}
	pubTarget, err := svc.ResolveRedirectDownloadURL(ctx, "v1.25.1", "AirREST Setup.exe")
	if err != nil || pubTarget != "https://cdn.example.com/releases/releases/v1.25.1/AirREST%20Setup.exe" {
		t.Fatalf("expected public redirect URL, got %q (err=%v)", pubTarget, err)
	}

	// Swap to a private storage provider with integrity verification
	priv := &fakePrivateStorageProvider{baseURL: "https://private.example.com/releases", token: "tok-1"}
	probe := &fakeBlobProbe{
		headRes: map[string]BlobHeadResult{
			"AirREST%20Setup.exe":              {ETag: `"etag-exe"`, ContentLength: 9, StatusCode: http.StatusOK},
			"airrest-1.25.1-android-arm64.apk": {ETag: `"etag-apk"`, ContentLength: 9, StatusCode: http.StatusOK},
		},
		data: map[string]string{
			"AirREST%20Setup.exe":              "exe-bytes",
			"airrest-1.25.1-android-arm64.apk": "apk-bytes",
		},
	}
	svc.SetStorageProvider(priv, "https://api.example.com")
	svc.SetIntegrityChecker(ReleaseIntegrityConfig{Enabled: true, CacheTTL: time.Minute, HeadTimeout: time.Second}, probe)

	publicRel, err := svc.GetPublicLatestWithBaseURL(ctx, "https://ignored.example.com")
	if err != nil || publicRel == nil {
		t.Fatalf("get public latest: %v", err)
	}
	if !strings.HasPrefix(publicRel.Assets[0].DownloadURL, "https://api.example.com/api/v1/releases/download/v1.25.1/") {
		t.Fatalf("expected redirect download URL, got %q", publicRel.Assets[0].DownloadURL)
	}

	verified, err := svc.VerifyRelease(ctx, rel.ID, nil)
	if err != nil {
		t.Fatalf("verify release: %v", err)
	}
	for _, a := range verified.Assets {
		if a.VerificationStatus != domain.ReleaseVerificationVerified {
			t.Fatalf("expected verified asset %s, got %s (%v)", a.FileName, a.VerificationStatus, a.VerificationError)
		}
	}

	// Redirect resolves to signed URL when integrity matches and increments counter
	target, err := svc.ResolveRedirectDownloadURL(ctx, "v1.25.1", "airrest-1.25.1-android-arm64.apk")
	if err != nil || !strings.Contains(target, "?sig=tok-1") {
		t.Fatalf("expected signed URL redirect, got %q (err=%v)", target, err)
	}

	// Tampered ETag invalidates cache and rejects download redirect with ErrReleaseIntegrityMismatch
	svc.integrity.invalidateRelease("1.25.1")
	probe.mu.Lock()
	probe.headRes["airrest-1.25.1-android-arm64.apk"] = BlobHeadResult{ETag: `"etag-tampered"`, ContentLength: 9, StatusCode: http.StatusOK}
	probe.mu.Unlock()
	if _, err := svc.ResolveRedirectDownloadURL(ctx, "v1.25.1", "airrest-1.25.1-android-arm64.apk"); !errors.Is(err, ErrReleaseIntegrityMismatch) {
		t.Fatalf("expected ErrReleaseIntegrityMismatch, got %v", err)
	}

	// Custom provider without IntegrityCapable routes via backend redirect, skips integrity probe, and tracks downloads
	custom := &fakeCustomStorageProvider{baseURL: "https://custom.example.com/files"}
	svc.SetStorageProvider(custom, "https://api.example.com")
	if _, err := svc.VerifyRelease(ctx, rel.ID, nil); !errors.Is(err, ErrReleaseVerificationUnavailable) {
		t.Fatalf("expected ErrReleaseVerificationUnavailable for custom provider, got %v", err)
	}
	headsBefore := probe.heads
	customTarget, err := svc.ResolveRedirectDownloadURL(ctx, "v1.25.1", "airrest-1.25.1-android-arm64.apk")
	if err != nil || customTarget != "https://custom.example.com/files/releases/v1.25.1/airrest-1.25.1-android-arm64.apk" {
		t.Fatalf("expected custom redirect URL, got %q (err=%v)", customTarget, err)
	}
	if probe.heads != headsBefore {
		t.Fatalf("expected custom provider redirect to skip HEAD probe")
	}

	adminList, err := svc.ListAdmin(ctx)
	if err != nil || len(adminList) != 1 {
		t.Fatalf("list admin releases: %v (len=%d)", err, len(adminList))
	}
	if adminList[0].TotalDownloadCount != 3 {
		t.Fatalf("expected total_download_count=3 (1 public + 1 private + 1 custom), got %d", adminList[0].TotalDownloadCount)
	}
	svc.Close()
}

func TestReleaseServiceUsesPublisherAuthActor(t *testing.T) {
	store := newFakeReleaseStore()
	pubProvider, err := releasestorage.NewPublicURLProvider("https://cdn.example.com/releases")
	if err != nil {
		t.Fatalf("new public provider: %v", err)
	}
	svc := NewReleaseService(store, pubProvider, "https://hub.example.com")
	defer svc.Close()

	authCtx := WithReleasePublisherAuth(context.Background(), releaseauth.AuthResult{
		Actor:    "github-actions",
		AuthMode: releaseauth.AuthModeJWTEdDSA,
	})
	rel, err := svc.Publish(authCtx, PublishReleaseInput{
		Version: "1.26.2",
		Notes:   "Signed publish",
		Assets: []PublishReleaseAssetInput{
			{
				OSFamily:      "android",
				Platform:      "android-arm64",
				InstallerType: "apk",
				ArchLabel:     "ARM64",
				FileName:      "airrest-1.26.2-android-arm64.apk",
				StoragePath:   "releases/v1.26.2/airrest-1.26.2-android-arm64.apk",
				SizeBytes:     9,
				SHA256:        sha256Hex("apk-bytes"),
			},
		},
	}, nil)
	if err != nil {
		t.Fatalf("publish with publisher auth ctx: %v", err)
	}
	if rel.PublishedBy != "github-actions" {
		t.Fatalf("expected published_by=github-actions, got %q", rel.PublishedBy)
	}
}

func TestReleaseServicePartialUpsertPreservesAssetsAndScopesVerification(t *testing.T) {
	ctx := context.Background()
	store := newFakeReleaseStore()
	pubProvider, err := releasestorage.NewPublicURLProvider("https://cdn.example.com/releases")
	if err != nil {
		t.Fatalf("new public provider: %v", err)
	}
	probe := &fakeBlobProbe{
		headRes: map[string]BlobHeadResult{
			"airrest-1.30.0-android-arm64.apk": {ETag: `"apk-1"`, ContentLength: 9, StatusCode: http.StatusOK},
			"AirREST_1.30.0_x64-setup.exe":     {ETag: `"win-1"`, ContentLength: 9, StatusCode: http.StatusOK},
		},
		data: map[string]string{
			"airrest-1.30.0-android-arm64.apk": "apk-bytes",
			"AirREST_1.30.0_x64-setup.exe":     "exe-bytes",
		},
	}
	svc := NewReleaseService(store, pubProvider, "https://hub.example.com")
	svc.SetIntegrityChecker(ReleaseIntegrityConfig{Enabled: true, CacheTTL: time.Minute, HeadTimeout: time.Second}, probe)
	defer svc.Close()

	// Publish Android first
	rel1, err := svc.Publish(ctx, PublishReleaseInput{
		Version: "1.30.0",
		Notes:   "Initial release notes",
		Assets: []PublishReleaseAssetInput{
			{
				OSFamily:      "android",
				Platform:      "android-arm64",
				InstallerType: "apk",
				ArchLabel:     "ARM64",
				FileName:      "airrest-1.30.0-android-arm64.apk",
				StoragePath:   "releases/v1.30.0/airrest-1.30.0-android-arm64.apk",
				SizeBytes:     9,
				SHA256:        sha256Hex("apk-bytes"),
			},
		},
	}, nil)
	if err != nil {
		t.Fatalf("publish android: %v", err)
	}
	svc.integrity.wg.Wait()

	headsAfterFirst := probe.heads
	sig := validMinisignSig()
	// Publish Windows only later with empty notes
	rel2, err := svc.Publish(ctx, PublishReleaseInput{
		Version: "1.30.0",
		Notes:   "",
		Assets: []PublishReleaseAssetInput{
			{
				OSFamily:          "windows",
				Platform:          "windows-x86_64",
				InstallerType:     "nsis",
				ArchLabel:         "x64",
				FileName:          "AirREST_1.30.0_x64-setup.exe",
				StoragePath:       "releases/v1.30.0/AirREST_1.30.0_x64-setup.exe",
				Signature:         &sig,
				SizeBytes:         9,
				SHA256:            sha256Hex("exe-bytes"),
				IsUpdaterArtifact: true,
			},
		},
	}, nil)
	if err != nil {
		t.Fatalf("publish windows only: %v", err)
	}
	svc.integrity.wg.Wait()

	if rel2.ID != rel1.ID {
		t.Fatalf("expected same release ID on partial upsert")
	}
	if rel2.Notes != "Initial release notes" {
		t.Fatalf("expected existing notes to be preserved, got %q", rel2.Notes)
	}
	if len(rel2.Assets) != 2 {
		t.Fatalf("expected 2 merged assets, got %d", len(rel2.Assets))
	}
	if probe.heads-headsAfterFirst != 1 {
		t.Fatalf("expected HEAD probe only for the submitted Windows asset, got %d probes", probe.heads-headsAfterFirst)
	}

	// Invalid mode rejected
	if _, err := svc.Publish(ctx, PublishReleaseInput{
		Version: "1.30.0",
		Mode:    "merge_invalid",
		Assets: []PublishReleaseAssetInput{
			{
				OSFamily:      "android",
				Platform:      "android-arm64",
				InstallerType: "apk",
				ArchLabel:     "ARM64",
				FileName:      "airrest-1.30.0-android-arm64.apk",
				StoragePath:   "releases/v1.30.0/airrest-1.30.0-android-arm64.apk",
				SizeBytes:     9,
				SHA256:        sha256Hex("apk-bytes"),
			},
		},
	}, nil); !errors.Is(err, ErrInvalidReleaseInput) {
		t.Fatalf("expected ErrInvalidReleaseInput for invalid mode, got %v", err)
	}

	// Replace mode drops omitted Windows asset and updates notes even when empty
	rel3, err := svc.Publish(ctx, PublishReleaseInput{
		Version: "1.30.0",
		Mode:    "replace",
		Notes:   "",
		Assets: []PublishReleaseAssetInput{
			{
				OSFamily:      "android",
				Platform:      "android-arm64",
				InstallerType: "apk",
				ArchLabel:     "ARM64",
				FileName:      "airrest-1.30.0-android-arm64.apk",
				StoragePath:   "releases/v1.30.0/airrest-1.30.0-android-arm64.apk",
				SizeBytes:     9,
				SHA256:        sha256Hex("apk-bytes"),
			},
		},
	}, nil)
	if err != nil {
		t.Fatalf("publish replace mode: %v", err)
	}
	svc.integrity.wg.Wait()
	if len(rel3.Assets) != 1 || rel3.Assets[0].Platform != "android-arm64" || rel3.Notes != "" {
		t.Fatalf("expected replace mode to keep only android asset and clear notes, got %+v", rel3)
	}
}
