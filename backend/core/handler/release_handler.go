// HTTP handlers for public release feeds, internal CI publishing, and admin release management.
//
// @author Yusuf F. Adiputera

package handler

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/adiputera/airrest-backend/core/middleware"
	"github.com/adiputera/airrest-backend/core/service"
	"github.com/adiputera/airrest-backend/pkg/response"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

// ReleaseHandler serves public release manifests, CI publishing, and admin release controls.
type ReleaseHandler struct {
	service *service.ReleaseService
}

// NewReleaseHandler constructs a ReleaseHandler backed by service.
func NewReleaseHandler(service *service.ReleaseService) *ReleaseHandler {
	return &ReleaseHandler{service: service}
}

type updateReleaseNotesRequest struct {
	Notes string `json:"notes"`
}

type updateReleaseAssetVisibilityRequest struct {
	IsDownloadVisible *bool `json:"is_download_visible"`
}

// GetDesktopLatestJSON serves the raw Tauri v2 updater JSON manifest (or 204 No Content when none).
func (h *ReleaseHandler) GetDesktopLatestJSON(w http.ResponseWriter, r *http.Request) {
	startedAt := time.Now()
	manifest, err := h.service.GetDesktopUpdaterManifestWithBaseURL(r.Context(), requestOrigin(r))
	if err != nil {
		slog.Error("get desktop updater manifest failed", "operation", "get_desktop_latest_json", "duration_ms", time.Since(startedAt).Milliseconds(), "error", err)
		response.Error(w, http.StatusServiceUnavailable, "release registry unavailable", "RELEASE_UNAVAILABLE")
		return
	}
	if manifest == nil {
		w.Header().Set("Cache-Control", "no-cache, max-age=60")
		w.WriteHeader(http.StatusNoContent)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-cache, max-age=60")
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(manifest)
}

// GetPublicLatest returns the currently active release and download links for Hub Landing Page & Android.
func (h *ReleaseHandler) GetPublicLatest(w http.ResponseWriter, r *http.Request) {
	startedAt := time.Now()
	rel, err := h.service.GetPublicLatestWithBaseURL(r.Context(), requestOrigin(r))
	if err != nil {
		slog.Error("get public latest release failed", "operation", "get_public_latest_release", "duration_ms", time.Since(startedAt).Milliseconds(), "error", err)
		response.Error(w, http.StatusServiceUnavailable, "release registry unavailable", "RELEASE_UNAVAILABLE")
		return
	}
	w.Header().Set("Cache-Control", "no-cache, max-age=60")
	response.JSON(w, http.StatusOK, map[string]any{
		"release": rel,
	})
}

// DownloadReleaseAsset resolves an active release asset and responds with a 302 redirect to the resolved storage URL.
func (h *ReleaseHandler) DownloadReleaseAsset(w http.ResponseWriter, r *http.Request) {
	startedAt := time.Now()
	version := chi.URLParam(r, "version")
	fileName := chi.URLParam(r, "fileName")

	targetURL, err := h.service.ResolveRedirectDownloadURL(r.Context(), version, fileName)
	if errors.Is(err, service.ErrReleaseNotFound) {
		response.Error(w, http.StatusNotFound, "release asset not found", "NOT_FOUND")
		return
	}
	if errors.Is(err, service.ErrReleaseIntegrityMismatch) {
		w.Header().Set("Cache-Control", "no-store")
		response.Error(w, http.StatusConflict, "release asset integrity check failed", "RELEASE_INTEGRITY_MISMATCH")
		return
	}
	if err != nil {
		slog.Error("resolve release download redirect failed", "operation", "download_release_asset", "version", version, "file_name", fileName, "duration_ms", time.Since(startedAt).Milliseconds(), "error", err)
		response.Error(w, http.StatusServiceUnavailable, "release registry unavailable", "RELEASE_UNAVAILABLE")
		return
	}

	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	http.Redirect(w, r, targetURL, http.StatusFound)
}

func requestOrigin(r *http.Request) string {
	if r == nil {
		return ""
	}
	host := strings.TrimSpace(firstCSVHeaderValue(r.Header.Get("X-Forwarded-Host")))
	if host == "" {
		host = strings.TrimSpace(r.Host)
	}
	if host == "" || strings.ContainsAny(host, "/\\?# \t\r\n") {
		return ""
	}

	hostname := host
	if h, _, err := net.SplitHostPort(host); err == nil {
		hostname = h
	}
	hostname = strings.Trim(strings.ToLower(hostname), "[]")
	isLoopback := hostname == "localhost" || hostname == "127.0.0.1" || hostname == "::1"

	proto := strings.ToLower(strings.TrimSpace(firstCSVHeaderValue(r.Header.Get("X-Forwarded-Proto"))))
	scheme := "https"
	switch proto {
	case "https":
		scheme = "https"
	case "http":
		if isLoopback {
			scheme = "http"
		}
	default:
		if r.TLS == nil && isLoopback {
			scheme = "http"
		}
	}

	candidate := scheme + "://" + host
	parsed, err := url.Parse(candidate)
	if err != nil || parsed.Host == "" || parsed.User != nil || parsed.Path != "" || parsed.RawQuery != "" || parsed.Fragment != "" {
		return ""
	}
	return candidate
}

func firstCSVHeaderValue(raw string) string {
	if raw == "" {
		return ""
	}
	first, _, _ := strings.Cut(raw, ",")
	return first
}

// PublishInternal registers or updates a release from CI (X-Release-Token) or Superadmin JWT.
func (h *ReleaseHandler) PublishInternal(w http.ResponseWriter, r *http.Request) {
	startedAt := time.Now()
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	var req service.PublishReleaseInput
	if err := decoder.Decode(&req); err != nil {
		response.Error(w, http.StatusBadRequest, "invalid release payload", "BAD_REQUEST")
		return
	}
	var extra any
	if err := decoder.Decode(&extra); !errors.Is(err, io.EOF) {
		response.Error(w, http.StatusBadRequest, "invalid release payload", "BAD_REQUEST")
		return
	}

	actor := middleware.GetUserFromContext(r.Context())
	ctx := r.Context()
	if publisherAuth := middleware.GetReleasePublisherAuthFromContext(ctx); publisherAuth != nil {
		ctx = service.WithReleasePublisherAuth(ctx, *publisherAuth)
	}
	rel, err := h.service.Publish(ctx, req, actor)
	if errors.Is(err, service.ErrInvalidReleaseInput) {
		response.Error(w, http.StatusBadRequest, err.Error(), "BAD_REQUEST")
		return
	}
	if err != nil {
		slog.Error("publish release failed", "operation", "publish_release", "duration_ms", time.Since(startedAt).Milliseconds(), "error", err)
		response.Error(w, http.StatusServiceUnavailable, "release registry unavailable", "RELEASE_UNAVAILABLE")
		return
	}
	slog.Info("publish release succeeded", "operation", "publish_release", "version", rel.Version, "active", rel.IsActive, "duration_ms", time.Since(startedAt).Milliseconds())
	response.JSON(w, http.StatusCreated, rel)
}

// ListAdmin returns all registered releases for Superadmin management.
func (h *ReleaseHandler) ListAdmin(w http.ResponseWriter, r *http.Request) {
	startedAt := time.Now()
	releases, err := h.service.ListAdmin(r.Context())
	if err != nil {
		slog.Error("list admin releases failed", "operation", "list_admin_releases", "duration_ms", time.Since(startedAt).Milliseconds(), "error", err)
		response.Error(w, http.StatusServiceUnavailable, "release registry unavailable", "RELEASE_UNAVAILABLE")
		return
	}
	response.JSON(w, http.StatusOK, map[string]any{
		"releases": releases,
	})
}

// ActivateAdmin sets the specified release as active (publish draft or rollback).
func (h *ReleaseHandler) ActivateAdmin(w http.ResponseWriter, r *http.Request) {
	releaseID, err := uuid.Parse(chi.URLParam(r, "releaseId"))
	if err != nil {
		response.Error(w, http.StatusBadRequest, "invalid release id", "BAD_REQUEST")
		return
	}

	actor := middleware.GetUserFromContext(r.Context())
	rel, err := h.service.Activate(r.Context(), releaseID, actor)
	if errors.Is(err, service.ErrReleaseNotFound) {
		response.Error(w, http.StatusNotFound, "release not found", "NOT_FOUND")
		return
	}
	if err != nil {
		slog.Error("activate release failed", "operation", "activate_release", "release_id", releaseID, "error", err)
		response.Error(w, http.StatusServiceUnavailable, "release registry unavailable", "RELEASE_UNAVAILABLE")
		return
	}
	response.JSON(w, http.StatusOK, rel)
}

// UpdateNotesAdmin updates the release notes for a specific release.
func (h *ReleaseHandler) UpdateNotesAdmin(w http.ResponseWriter, r *http.Request) {
	releaseID, err := uuid.Parse(chi.URLParam(r, "releaseId"))
	if err != nil {
		response.Error(w, http.StatusBadRequest, "invalid release id", "BAD_REQUEST")
		return
	}

	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	var req updateReleaseNotesRequest
	if err := decoder.Decode(&req); err != nil {
		response.Error(w, http.StatusBadRequest, "invalid release notes payload", "BAD_REQUEST")
		return
	}
	var extra any
	if err := decoder.Decode(&extra); !errors.Is(err, io.EOF) {
		response.Error(w, http.StatusBadRequest, "invalid release notes payload", "BAD_REQUEST")
		return
	}

	actor := middleware.GetUserFromContext(r.Context())
	rel, err := h.service.UpdateNotes(r.Context(), releaseID, req.Notes, actor)
	if errors.Is(err, service.ErrReleaseNotFound) {
		response.Error(w, http.StatusNotFound, "release not found", "NOT_FOUND")
		return
	}
	if err != nil {
		slog.Error("update release notes failed", "operation", "update_release_notes", "release_id", releaseID, "error", err)
		response.Error(w, http.StatusServiceUnavailable, "release registry unavailable", "RELEASE_UNAVAILABLE")
		return
	}
	response.JSON(w, http.StatusOK, rel)
}

// UpdateAssetVisibilityAdmin toggles whether a specific release asset is shown on the public download page.
func (h *ReleaseHandler) UpdateAssetVisibilityAdmin(w http.ResponseWriter, r *http.Request) {
	releaseID, err := uuid.Parse(chi.URLParam(r, "releaseId"))
	if err != nil {
		response.Error(w, http.StatusBadRequest, "invalid release id", "BAD_REQUEST")
		return
	}
	assetID, err := uuid.Parse(chi.URLParam(r, "assetId"))
	if err != nil {
		response.Error(w, http.StatusBadRequest, "invalid asset id", "BAD_REQUEST")
		return
	}

	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	var req updateReleaseAssetVisibilityRequest
	if err := decoder.Decode(&req); err != nil {
		response.Error(w, http.StatusBadRequest, "invalid asset visibility payload", "BAD_REQUEST")
		return
	}
	var extra any
	if err := decoder.Decode(&extra); !errors.Is(err, io.EOF) {
		response.Error(w, http.StatusBadRequest, "invalid asset visibility payload", "BAD_REQUEST")
		return
	}
	if req.IsDownloadVisible == nil {
		response.Error(w, http.StatusBadRequest, "is_download_visible is required", "BAD_REQUEST")
		return
	}

	actor := middleware.GetUserFromContext(r.Context())
	rel, err := h.service.UpdateAssetVisibility(r.Context(), releaseID, assetID, *req.IsDownloadVisible, actor)
	if errors.Is(err, service.ErrReleaseNotFound) {
		response.Error(w, http.StatusNotFound, "release asset not found", "NOT_FOUND")
		return
	}
	if err != nil {
		slog.Error("update release asset visibility failed", "operation", "update_release_asset_visibility", "release_id", releaseID, "asset_id", assetID, "error", err)
		response.Error(w, http.StatusServiceUnavailable, "release registry unavailable", "RELEASE_UNAVAILABLE")
		return
	}
	response.JSON(w, http.StatusOK, rel)
}

// VerifyAdmin synchronously verifies SHA-256 checksums and ETags for all assets in a release.
func (h *ReleaseHandler) VerifyAdmin(w http.ResponseWriter, r *http.Request) {
	startedAt := time.Now()
	releaseID, err := uuid.Parse(chi.URLParam(r, "releaseId"))
	if err != nil {
		response.Error(w, http.StatusBadRequest, "invalid release id", "BAD_REQUEST")
		return
	}

	actor := middleware.GetUserFromContext(r.Context())
	rel, err := h.service.VerifyRelease(r.Context(), releaseID, actor)
	if errors.Is(err, service.ErrReleaseNotFound) {
		response.Error(w, http.StatusNotFound, "release not found", "NOT_FOUND")
		return
	}
	if errors.Is(err, service.ErrReleaseVerificationUnavailable) {
		response.Error(w, http.StatusServiceUnavailable, "release verification requires a release storage provider that supports integrity checks", "RELEASE_VERIFICATION_UNAVAILABLE")
		return
	}
	if err != nil {
		slog.Error("verify release failed", "operation", "verify_release", "release_id", releaseID, "duration_ms", time.Since(startedAt).Milliseconds(), "error", err)
		response.Error(w, http.StatusServiceUnavailable, "release registry unavailable", "RELEASE_UNAVAILABLE")
		return
	}
	slog.Info("verify release succeeded", "operation", "verify_release", "release_id", releaseID, "version", rel.Version, "duration_ms", time.Since(startedAt).Milliseconds())
	response.JSON(w, http.StatusOK, rel)
}

// DeleteAdmin deletes a non-active release.
func (h *ReleaseHandler) DeleteAdmin(w http.ResponseWriter, r *http.Request) {
	releaseID, err := uuid.Parse(chi.URLParam(r, "releaseId"))
	if err != nil {
		response.Error(w, http.StatusBadRequest, "invalid release id", "BAD_REQUEST")
		return
	}

	actor := middleware.GetUserFromContext(r.Context())
	err = h.service.Delete(r.Context(), releaseID, actor)
	if errors.Is(err, service.ErrReleaseNotFound) {
		response.Error(w, http.StatusNotFound, "release not found", "NOT_FOUND")
		return
	}
	if errors.Is(err, service.ErrCannotDeleteActiveRelease) {
		response.Error(w, http.StatusConflict, "cannot delete the currently active release", "CONFLICT")
		return
	}
	if err != nil {
		slog.Error("delete release failed", "operation", "delete_release", "release_id", releaseID, "error", err)
		response.Error(w, http.StatusServiceUnavailable, "release registry unavailable", "RELEASE_UNAVAILABLE")
		return
	}
	response.JSON(w, http.StatusOK, map[string]any{
		"deleted": true,
	})
}
