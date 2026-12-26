package handler

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/repository/postgres"
	"github.com/adiputera/airrest-backend/core/service"
	"github.com/adiputera/airrest-backend/pkg/releasestorage"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

type handlerFakeReleaseStore struct {
	releases map[uuid.UUID]*domain.AppRelease
}

func (f *handlerFakeReleaseStore) UpsertAndMaybeActivate(_ context.Context, rel *domain.AppRelease, assets []domain.AppReleaseAsset, activate bool) (*domain.AppRelease, error) {
	id := uuid.New()
	saved := *rel
	saved.ID = id
	saved.IsActive = activate
	saved.Assets = make([]domain.AppReleaseAsset, len(assets))
	for i, a := range assets {
		a.ID = uuid.New()
		a.ReleaseID = id
		saved.Assets[i] = a
	}
	if activate {
		for _, r := range f.releases {
			r.IsActive = false
		}
	}
	f.releases[id] = &saved
	return &saved, nil
}
func (f *handlerFakeReleaseStore) GetByID(_ context.Context, id uuid.UUID) (*domain.AppRelease, error) {
	r, ok := f.releases[id]
	if !ok {
		return nil, postgres.ErrReleaseNotFound
	}
	return r, nil
}
func (f *handlerFakeReleaseStore) GetActive(_ context.Context) (*domain.AppRelease, error) {
	for _, r := range f.releases {
		if r.IsActive {
			return r, nil
		}
	}
	return nil, postgres.ErrReleaseNotFound
}
func (f *handlerFakeReleaseStore) List(_ context.Context) ([]*domain.AppRelease, error) {
	out := make([]*domain.AppRelease, 0, len(f.releases))
	for _, r := range f.releases {
		out = append(out, r)
	}
	return out, nil
}
func (f *handlerFakeReleaseStore) Activate(_ context.Context, id uuid.UUID) (*domain.AppRelease, error) {
	r, ok := f.releases[id]
	if !ok {
		return nil, postgres.ErrReleaseNotFound
	}
	for _, other := range f.releases {
		other.IsActive = other.ID == id
	}
	return r, nil
}
func (f *handlerFakeReleaseStore) UpdateNotes(_ context.Context, id uuid.UUID, notes string) (*domain.AppRelease, error) {
	r, ok := f.releases[id]
	if !ok {
		return nil, postgres.ErrReleaseNotFound
	}
	r.Notes = notes
	return r, nil
}
func (f *handlerFakeReleaseStore) UpdateAssetVerification(_ context.Context, _ uuid.UUID, _ domain.ReleaseAssetVerificationUpdate) error {
	return nil
}
func (f *handlerFakeReleaseStore) IncrementAssetDownloadCount(_ context.Context, assetID uuid.UUID) error {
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
func (f *handlerFakeReleaseStore) Delete(_ context.Context, id uuid.UUID) (*domain.AppRelease, error) {
	r, ok := f.releases[id]
	if !ok {
		return nil, postgres.ErrReleaseNotFound
	}
	if r.IsActive {
		return nil, postgres.ErrCannotDeleteActiveRelease
	}
	delete(f.releases, id)
	return r, nil
}

type handlerPrivateProvider struct {
	base string
}

func (p handlerPrivateProvider) Name() string    { return "mock_private" }
func (p handlerPrivateProvider) BaseURL() string { return p.base }
func (p handlerPrivateProvider) IsPrivate() bool { return true }
func (p handlerPrivateProvider) ResolveDownloadURL(storagePath string, _ time.Time) (string, error) {
	u, err := releasestorage.JoinBaseURL(p.base, storagePath)
	if err != nil {
		return "", err
	}
	return u + "?sig=fresh", nil
}

func TestReleaseHandlerLifecycleAndRedirect(t *testing.T) {
	store := &handlerFakeReleaseStore{releases: make(map[uuid.UUID]*domain.AppRelease)}
	svc := service.NewReleaseService(store, handlerPrivateProvider{base: "https://storage.example.com/releases"}, "https://hub.example.com")
	h := NewReleaseHandler(svc)

	r := chi.NewRouter()
	r.Get("/api/v1/releases/latest", h.GetPublicLatest)
	r.Get("/api/v1/releases/desktop/latest.json", h.GetDesktopLatestJSON)
	r.Get("/api/v1/releases/download/{version}/{fileName}", h.DownloadReleaseAsset)
	r.Post("/api/v1/internal/releases", h.PublishInternal)
	r.Get("/api/v1/admin/releases", h.ListAdmin)

	// Empty state returns 204 for desktop updater manifest
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/releases/desktop/latest.json", nil))
	if rec.Code != http.StatusNoContent {
		t.Fatalf("expected 204 when no release published, got %d", rec.Code)
	}

	// Publish release via internal handler
	sum := sha256.Sum256([]byte("apk"))
	body := `{
		"version":"1.25.1",
		"notes":"Initial release",
		"assets":[{
			"os_family":"android",
			"platform":"android-arm64",
			"installer_type":"apk",
			"arch_label":"ARM64",
			"file_name":"airrest-1.25.1-android-arm64.apk",
			"storage_path":"releases/v1.25.1/airrest-1.25.1-android-arm64.apk",
			"size_bytes":3,
			"sha256":"` + hex.EncodeToString(sum[:]) + `",
			"is_updater_artifact":false
		}]
	}`
	pubReq := httptest.NewRequest(http.MethodPost, "/api/v1/internal/releases", strings.NewReader(body))
	pubRec := httptest.NewRecorder()
	r.ServeHTTP(pubRec, pubReq)
	if pubRec.Code != http.StatusCreated {
		t.Fatalf("expected 201 on publish, got %d: %s", pubRec.Code, pubRec.Body.String())
	}

	// Public latest uses request origin for redirect URL
	latReq := httptest.NewRequest(http.MethodGet, "https://api.example.com/api/v1/releases/latest", nil)
	latReq.Host = "api.example.com"
	latRec := httptest.NewRecorder()
	r.ServeHTTP(latRec, latReq)
	if latRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on latest, got %d", latRec.Code)
	}
	var envelope struct {
		Data struct {
			Release domain.PublicRelease `json:"release"`
		} `json:"data"`
	}
	if err := json.Unmarshal(latRec.Body.Bytes(), &envelope); err != nil {
		t.Fatalf("decode latest response: %v", err)
	}
	if got := envelope.Data.Release.Assets[0].DownloadURL; got != "https://api.example.com/api/v1/releases/download/v1.25.1/airrest-1.25.1-android-arm64.apk" {
		t.Fatalf("unexpected public download URL: %q", got)
	}

	// Redirect endpoint issues 302 with signed target
	dlRec := httptest.NewRecorder()
	r.ServeHTTP(dlRec, httptest.NewRequest(http.MethodGet, "/api/v1/releases/download/v1.25.1/airrest-1.25.1-android-arm64.apk", nil))
	if dlRec.Code != http.StatusFound {
		t.Fatalf("expected 302 redirect, got %d", dlRec.Code)
	}
	if loc := dlRec.Header().Get("Location"); !strings.Contains(loc, "storage.example.com") || !strings.Contains(loc, "?sig=fresh") {
		t.Fatalf("unexpected redirect location: %q", loc)
	}
	if dlRec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("expected Cache-Control: no-store on redirect")
	}

	// Admin listing exposes per-asset download_count and aggregated total_download_count
	adminRec := httptest.NewRecorder()
	r.ServeHTTP(adminRec, httptest.NewRequest(http.MethodGet, "/api/v1/admin/releases", nil))
	if adminRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on admin list, got %d", adminRec.Code)
	}
	var adminEnvelope struct {
		Data struct {
			Releases []domain.AppRelease `json:"releases"`
		} `json:"data"`
	}
	if err := json.Unmarshal(adminRec.Body.Bytes(), &adminEnvelope); err != nil {
		t.Fatalf("decode admin list response: %v", err)
	}
	if len(adminEnvelope.Data.Releases) != 1 || adminEnvelope.Data.Releases[0].TotalDownloadCount != 1 || adminEnvelope.Data.Releases[0].Assets[0].DownloadCount != 1 {
		t.Fatalf("expected download_count=1 and total_download_count=1, got %+v", adminEnvelope.Data.Releases)
	}
}
