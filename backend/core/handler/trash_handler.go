package handler

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"strings"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/middleware"
	"github.com/adiputera/airrest-backend/core/service"
	"github.com/adiputera/airrest-backend/pkg/response"
	"github.com/go-chi/chi/v5"
)

// TrashHandler exposes administrative Trash browsing and cleanup endpoints.
type TrashHandler struct {
	trashService *service.TrashService
}

// NewTrashHandler constructs a TrashHandler backed by TrashService.
func NewTrashHandler(trashService *service.TrashService) *TrashHandler {
	return &TrashHandler{trashService: trashService}
}

// TrashCleanupRequest configures a Hub Trash cleanup execution.
type TrashCleanupRequest struct {
	Mode      string `json:"mode"`
	BatchSize *int   `json:"batch_size,omitempty"`
	DryRun    bool   `json:"dry_run,omitempty"`
}

// Summary returns aggregate soft-deleted counts across the 6 Trash tables and active policy cutoffs.
func (h *TrashHandler) Summary(w http.ResponseWriter, r *http.Request) {
	summary, err := h.trashService.GetSummary(r.Context())
	if err != nil {
		writeMappedError(w, "trash summary", err, nil)
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	response.JSON(w, http.StatusOK, summary)
}

// List returns paginated soft-deleted rows for one Trash entity tab.
func (h *TrashHandler) List(w http.ResponseWriter, r *http.Request) {
	entity := strings.TrimSpace(chi.URLParam(r, "entity"))
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	status := strings.TrimSpace(r.URL.Query().Get("status"))

	limit := 0
	if rawLimit := strings.TrimSpace(r.URL.Query().Get("limit")); rawLimit != "" {
		parsed, err := strconv.Atoi(rawLimit)
		if err != nil || parsed < 1 {
			response.Error(w, http.StatusBadRequest, "invalid limit parameter", "BAD_REQUEST")
			return
		}
		limit = parsed
	}

	offset := 0
	if rawOffset := strings.TrimSpace(r.URL.Query().Get("offset")); rawOffset != "" {
		parsed, err := strconv.Atoi(rawOffset)
		if err != nil || parsed < 0 {
			response.Error(w, http.StatusBadRequest, "invalid offset parameter", "BAD_REQUEST")
			return
		}
		offset = parsed
	}

	res, err := h.trashService.ListItems(r.Context(), service.TrashListInput{
		Entity: entity,
		Query:  q,
		Status: status,
		Limit:  limit,
		Offset: offset,
	})
	if err != nil {
		writeMappedError(w, "trash list", err, nil)
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	response.JSON(w, http.StatusOK, res)
}

// Cleanup runs either policy-based retention cleanup or floor-guarded Trash cleanup.
func (h *TrashHandler) Cleanup(w http.ResponseWriter, r *http.Request) {
	actor := middleware.GetUserFromContext(r.Context())
	if actor == nil {
		response.Error(w, http.StatusUnauthorized, "unauthenticated", "UNAUTHORIZED")
		return
	}

	var req TrashCleanupRequest
	if r.Body == nil {
		response.Error(w, http.StatusBadRequest, "request body is required", "BAD_REQUEST")
		return
	}
	body, err := io.ReadAll(r.Body)
	if err != nil {
		response.Error(w, http.StatusBadRequest, "unable to read request body", "BAD_REQUEST")
		return
	}
	trimmed := bytes.TrimSpace(body)
	if len(trimmed) == 0 || !json.Valid(trimmed) {
		response.Error(w, http.StatusBadRequest, "invalid request body", "BAD_REQUEST")
		return
	}
	dec := json.NewDecoder(bytes.NewReader(trimmed))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&req); err != nil {
		response.Error(w, http.StatusBadRequest, "invalid request body", "BAD_REQUEST")
		return
	}

	res, err := h.trashService.Cleanup(r.Context(), actor, service.TrashCleanupInput{
		Mode:      domain.TrashCleanupMode(strings.TrimSpace(req.Mode)),
		BatchSize: req.BatchSize,
		DryRun:    req.DryRun,
	})
	if err != nil {
		writeMappedError(w, "trash cleanup", err, nil)
		return
	}

	slog.Info("trash cleanup completed",
		"operation", "trash_cleanup",
		"mode", res.Mode,
		"actor_id", actor.ID.String(),
		"dry_run", res.DryRun,
		"effective_floor_hours", res.EffectiveFloorHours,
		"batches_executed", res.BatchesExecuted,
		"has_more", res.HasMore,
		"total_rows", res.Counts.Total(),
		"duration_ms", res.DurationMs,
	)

	w.Header().Set("Cache-Control", "private, no-store")
	response.JSON(w, http.StatusOK, res)
}
