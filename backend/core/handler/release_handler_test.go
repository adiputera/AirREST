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

func (f *handlerFakeReleaseStore) UpsertAndMaybeActivate(_ context.Context, rel *domain.AppRelease, assets []domain.AppReleaseAsset, activate bool, mode string) (*domain.AppRelease, error) {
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
	if existing == nil {
		id := uuid.New()
		existing = &domain.AppRelease{ID: id, Version: rel.Version}
		f.releases[id] = existing
	}
	if mode == domain.ReleasePublishModeReplace || rel.Notes != "" {
		existing.Notes = rel.Notes
	}
	existing.PubDate = rel.PubDate
	existing.PublishedBy = rel.PublishedBy
	if mode == domain.ReleasePublishModeReplace {
		prevByKey := make(map[string]domain.AppReleaseAsset, len(existing.Assets))
		for _, a := range existing.Assets {
			prevByKey[a.Platform+"::"+a.InstallerType] = a
		}
		replaced := make([]domain.AppReleaseAsset, 0, len(assets))
		for _, a := range assets {
			if prev, exists := prevByKey[a.Platform+"::"+a.InstallerType]; exists {
				a.ID = prev.ID
				a.ReleaseID = existing.ID
				if prev.SHA256 == a.SHA256 && prev.DownloadCount > a.DownloadCount {
					a.DownloadCount = prev.DownloadCount
				}
			} else {
				a.ID = uuid.New()
				a.ReleaseID = existing.ID
			}
			replaced = append(replaced, a)
		}
		existing.Assets = replaced
	} else {
		byKey := make(map[string]int, len(existing.Assets))
		for i, a := range existing.Assets {
			byKey[a.Platform+"::"+a.InstallerType] = i
		}
		for _, a := range assets {
			key := a.Platform + "::" + a.InstallerType
			if idx, exists := byKey[key]; exists {
				prev := existing.Assets[idx]
				a.ID = prev.ID
				a.ReleaseID = existing.ID
				if prev.SHA256 == a.SHA256 && prev.DownloadCount > a.DownloadCount {
					a.DownloadCount = prev.DownloadCount
				}
				existing.Assets[idx] = a
			} else {
				a.ID = uuid.New()
				a.ReleaseID = existing.ID
				existing.Assets = append(existing.Assets, a)
				byKey[key] = len(existing.Assets) - 1
			}
		}
	}
	if activate {
		for _, r := range f.releases {
			r.IsActive = r.ID == existing.ID
		}
	}
	existing.ComputeTotalDownloadCount()
	return existing, nil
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
func (f *handlerFakeReleaseStore) UpdateAssetVisibility(_ context.Context, releaseID, assetID uuid.UUID, isDownloadVisible bool) (*domain.AppRelease, error) {
	r, ok := f.releases[releaseID]
	if !ok {
		return nil, postgres.ErrReleaseNotFound
	}
	for i := range r.Assets {
		if r.Assets[i].ID == assetID {
			r.Assets[i].IsDownloadVisible = isDownloadVisible
			return r, nil
		}
	}
	return nil, postgres.ErrReleaseNotFound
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
	r.Patch("/api/v1/admin/releases/{releaseId}/assets/{assetId}", h.UpdateAssetVisibilityAdmin)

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

	// Hide/show asset visibility rejects missing field and updates public feed when toggled
	relID := adminEnvelope.Data.Releases[0].ID.String()
	assetID := adminEnvelope.Data.Releases[0].Assets[0].ID.String()
	badVisRec := httptest.NewRecorder()
	r.ServeHTTP(badVisRec, httptest.NewRequest(http.MethodPatch, "/api/v1/admin/releases/"+relID+"/assets/"+assetID, strings.NewReader(`{}`)))
	if badVisRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when is_download_visible missing, got %d: %s", badVisRec.Code, badVisRec.Body.String())
	}

	missingVisRec := httptest.NewRecorder()
	r.ServeHTTP(missingVisRec, httptest.NewRequest(http.MethodPatch, "/api/v1/admin/releases/"+relID+"/assets/"+uuid.NewString(), strings.NewReader(`{"is_download_visible":false}`)))
	if missingVisRec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for unknown asset, got %d: %s", missingVisRec.Code, missingVisRec.Body.String())
	}

	hideRec := httptest.NewRecorder()
	r.ServeHTTP(hideRec, httptest.NewRequest(http.MethodPatch, "/api/v1/admin/releases/"+relID+"/assets/"+assetID, strings.NewReader(`{"is_download_visible":false}`)))
	if hideRec.Code != http.StatusOK {
		t.Fatalf("expected 200 hiding asset, got %d: %s", hideRec.Code, hideRec.Body.String())
	}
	var hiddenEnvelope struct {
		Data domain.AppRelease `json:"data"`
	}
	if err := json.Unmarshal(hideRec.Body.Bytes(), &hiddenEnvelope); err != nil {
		t.Fatalf("decode hide asset response: %v", err)
	}
	if hiddenEnvelope.Data.Assets[0].IsDownloadVisible {
		t.Fatalf("expected asset is_download_visible=false after hide")
	}

	// Public latest omits hidden assets
	latAfterHideRec := httptest.NewRecorder()
	r.ServeHTTP(latAfterHideRec, httptest.NewRequest(http.MethodGet, "https://api.example.com/api/v1/releases/latest", nil))
	if latAfterHideRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on latest after hide, got %d", latAfterHideRec.Code)
	}
	var hiddenLatest struct {
		Data struct {
			Release *domain.PublicRelease `json:"release"`
		} `json:"data"`
	}
	if err := json.Unmarshal(latAfterHideRec.Body.Bytes(), &hiddenLatest); err != nil {
		t.Fatalf("decode latest after hide: %v", err)
	}
	if hiddenLatest.Data.Release != nil {
		t.Fatalf("expected nil public release when all assets are hidden, got %+v", hiddenLatest.Data.Release)
	}

	// Re-show restores asset in public latest
	showRec := httptest.NewRecorder()
	r.ServeHTTP(showRec, httptest.NewRequest(http.MethodPatch, "/api/v1/admin/releases/"+relID+"/assets/"+assetID, strings.NewReader(`{"is_download_visible":true}`)))
	if showRec.Code != http.StatusOK {
		t.Fatalf("expected 200 showing asset, got %d: %s", showRec.Code, showRec.Body.String())
	}
	latAfterShowRec := httptest.NewRecorder()
	r.ServeHTTP(latAfterShowRec, httptest.NewRequest(http.MethodGet, "https://api.example.com/api/v1/releases/latest", nil))
	var shownLatest struct {
		Data struct {
			Release *domain.PublicRelease `json:"release"`
		} `json:"data"`
	}
	if err := json.Unmarshal(latAfterShowRec.Body.Bytes(), &shownLatest); err != nil {
		t.Fatalf("decode latest after show: %v", err)
	}
	if shownLatest.Data.Release == nil || len(shownLatest.Data.Release.Assets) != 1 {
		t.Fatalf("expected 1 visible asset after re-show, got %+v", shownLatest.Data.Release)
	}

	// Publishing a second platform asset for the same version merges instead of replacing
	winSum := sha256.Sum256([]byte("exe"))
	winBody := `{
		"version":"1.25.1",
		"assets":[{
			"os_family":"windows",
			"platform":"windows-x86_64",
			"installer_type":"nsis",
			"arch_label":"x64",
			"file_name":"AirREST_1.25.1_x64-setup.exe",
			"storage_path":"releases/v1.25.1/AirREST_1.25.1_x64-setup.exe",
			"size_bytes":3,
			"sha256":"` + hex.EncodeToString(winSum[:]) + `",
			"is_updater_artifact":false
		}]
	}`
	winRec := httptest.NewRecorder()
	r.ServeHTTP(winRec, httptest.NewRequest(http.MethodPost, "/api/v1/internal/releases", strings.NewReader(winBody)))
	if winRec.Code != http.StatusCreated {
		t.Fatalf("expected 201 on partial upsert, got %d: %s", winRec.Code, winRec.Body.String())
	}
	var mergedEnvelope struct {
		Data domain.AppRelease `json:"data"`
	}
	if err := json.Unmarshal(winRec.Body.Bytes(), &mergedEnvelope); err != nil {
		t.Fatalf("decode merged release response: %v", err)
	}
	if len(mergedEnvelope.Data.Assets) != 2 || mergedEnvelope.Data.Notes != "Initial release" || mergedEnvelope.Data.TotalDownloadCount != 1 {
		t.Fatalf("expected 2 merged assets with preserved notes and download count=1, got %+v", mergedEnvelope.Data)
	}

	// Invalid mode returns 400 BAD_REQUEST
	badModeRec := httptest.NewRecorder()
	r.ServeHTTP(badModeRec, httptest.NewRequest(http.MethodPost, "/api/v1/internal/releases", strings.NewReader(`{
		"version":"1.25.1",
		"mode":"unknown",
		"assets":[{
			"os_family":"windows",
			"platform":"windows-x86_64",
			"installer_type":"nsis",
			"file_name":"AirREST_1.25.1_x64-setup.exe",
			"storage_path":"releases/v1.25.1/AirREST_1.25.1_x64-setup.exe",
			"size_bytes":3,
			"sha256":"`+hex.EncodeToString(winSum[:])+`"
		}]
	}`)))
	if badModeRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid publish mode, got %d: %s", badModeRec.Code, badModeRec.Body.String())
	}

	// Explicit mode=replace removes omitted assets
	replaceRec := httptest.NewRecorder()
	r.ServeHTTP(replaceRec, httptest.NewRequest(http.MethodPost, "/api/v1/internal/releases", strings.NewReader(`{
		"version":"1.25.1",
		"mode":"replace",
		"notes":"Replaced release",
		"assets":[{
			"os_family":"windows",
			"platform":"windows-x86_64",
			"installer_type":"nsis",
			"file_name":"AirREST_1.25.1_x64-setup.exe",
			"storage_path":"releases/v1.25.1/AirREST_1.25.1_x64-setup.exe",
			"size_bytes":3,
			"sha256":"`+hex.EncodeToString(winSum[:])+`"
		}]
	}`)))
	if replaceRec.Code != http.StatusCreated {
		t.Fatalf("expected 201 for replace mode, got %d: %s", replaceRec.Code, replaceRec.Body.String())
	}
	var replacedEnvelope struct {
		Data domain.AppRelease `json:"data"`
	}
	if err := json.Unmarshal(replaceRec.Body.Bytes(), &replacedEnvelope); err != nil {
		t.Fatalf("decode replaced release response: %v", err)
	}
	if len(replacedEnvelope.Data.Assets) != 1 || replacedEnvelope.Data.Assets[0].Platform != "windows-x86_64" || replacedEnvelope.Data.Notes != "Replaced release" {
		t.Fatalf("expected only Windows asset after replace mode, got %+v", replacedEnvelope.Data)
	}
}
