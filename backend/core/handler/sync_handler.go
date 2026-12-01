package handler

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/adiputera/airrest-backend/core/middleware"
	"github.com/adiputera/airrest-backend/core/service"
	"github.com/adiputera/airrest-backend/pkg/response"
	"github.com/google/uuid"
)

type SyncHandler struct {
	syncService *service.SyncService
}

func NewSyncHandler(syncService *service.SyncService) *SyncHandler {
	return &SyncHandler{syncService: syncService}
}

type BatchImportRequest struct {
	WorkspaceID *string                           `json:"workspace_id,omitempty"`
	ProjectID   *string                           `json:"project_id,omitempty"`
	Collections []service.ImportCollectionRequest `json:"collections"`
}

// Pull handles delta pull synchronization (Trigger 1: Open app, Trigger 4: Manual sync)
func (h *SyncHandler) Pull(w http.ResponseWriter, r *http.Request) {
	user := middleware.GetUserFromContext(r.Context())

	wsIDStr := r.URL.Query().Get("workspace_id")
	projIDStr := r.URL.Query().Get("project_id")
	sinceStr := r.URL.Query().Get("since")

	wsID, ok := parseOptionalQueryUUID(w, wsIDStr, "invalid workspace_id")
	if !ok {
		return
	}
	projID, ok := parseOptionalQueryUUID(w, projIDStr, "invalid project_id")
	if !ok {
		return
	}

	since := time.Unix(0, 0) // default to epoch if not provided
	if sinceStr != "" {
		if t, err := time.Parse(time.RFC3339Nano, sinceStr); err == nil {
			since = t
		} else if t, err := time.Parse(time.RFC3339, sinceStr); err == nil {
			since = t
		} else {
			response.Error(w, http.StatusBadRequest, "invalid since timestamp", "BAD_REQUEST")
			return
		}
	}

	delta, err := h.syncService.PullDelta(r.Context(), user, wsID, projID, since)
	if err != nil {
		writeSyncError(w, err)
		return
	}

	response.JSON(w, http.StatusOK, delta)
}

// Push handles batch push of mutations with OCC conflict detection
func (h *SyncHandler) Push(w http.ResponseWriter, r *http.Request) {
	user := middleware.GetUserFromContext(r.Context())

	var req service.SyncPushRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.Error(w, http.StatusBadRequest, "invalid request body", "BAD_REQUEST")
		return
	}

	result, err := h.syncService.PushChangeset(r.Context(), user, req)
	if err != nil {
		writeSyncError(w, err)
		return
	}

	response.JSON(w, http.StatusOK, result)
}

// ImportBatch handles claiming and migrating offline LocalStorage collections into user's private workspace or project
func (h *SyncHandler) ImportBatch(w http.ResponseWriter, r *http.Request) {
	user := middleware.GetUserFromContext(r.Context())

	var req BatchImportRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.Error(w, http.StatusBadRequest, "invalid request body", "BAD_REQUEST")
		return
	}

	var wsID, projID *uuid.UUID
	if req.WorkspaceID != nil && *req.WorkspaceID != "" {
		id, err := uuid.Parse(*req.WorkspaceID)
		if err != nil {
			response.Error(w, http.StatusBadRequest, "invalid workspace_id", "BAD_REQUEST")
			return
		}
		wsID = &id
	}
	if req.ProjectID != nil && *req.ProjectID != "" {
		id, err := uuid.Parse(*req.ProjectID)
		if err != nil {
			response.Error(w, http.StatusBadRequest, "invalid project_id", "BAD_REQUEST")
			return
		}
		projID = &id
	}

	if (wsID == nil) == (projID == nil) {
		response.Error(w, http.StatusBadRequest, "exactly one of workspace_id or project_id is required", "BAD_REQUEST")
		return
	}

	result, err := h.syncService.ImportBatchWithSummary(r.Context(), user, wsID, projID, req.Collections)
	if err != nil {
		writeSyncError(w, err)
		return
	}

	response.JSON(w, http.StatusOK, result)
}

func writeSyncError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, service.ErrInvalidItemPayload):
		response.Error(w, http.StatusBadRequest, err.Error(), "BAD_REQUEST")
	case errors.Is(err, service.ErrBatchLimit), errors.Is(err, service.ErrExampleLimitExceeded):
		response.Error(w, http.StatusRequestEntityTooLarge, err.Error(), "BATCH_LIMIT_EXCEEDED")
	case errors.Is(err, service.ErrInvalidScope):
		response.Error(w, http.StatusBadRequest, err.Error(), "BAD_REQUEST")
	case errors.Is(err, service.ErrImportConflict):
		response.Error(w, http.StatusConflict, err.Error(), "CONFLICT")
	case errors.Is(err, service.ErrForbidden), errors.Is(err, service.ErrReaderCannotModify):
		response.Error(w, http.StatusForbidden, err.Error(), "FORBIDDEN")
	case isNotFoundServiceError(err):
		response.Error(w, http.StatusNotFound, "resource not found", "NOT_FOUND")
	case errors.Is(err, context.DeadlineExceeded), errors.Is(err, context.Canceled):
		response.Error(w, http.StatusServiceUnavailable, "request deadline exceeded", "REQUEST_TIMEOUT")
	default:
		response.Error(w, http.StatusInternalServerError, "sync operation failed", "SERVER_ERROR")
	}
}
