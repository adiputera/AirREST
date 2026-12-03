package handler

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"

	"github.com/adiputera/airrest-backend/core/middleware"
	"github.com/adiputera/airrest-backend/core/service"
	"github.com/adiputera/airrest-backend/pkg/response"
)

// RetentionHandler exposes administrative retention cleanup endpoints.
type RetentionHandler struct {
	retentionService *service.RetentionService
}

// NewRetentionHandler creates a RetentionHandler backed by RetentionService.
func NewRetentionHandler(retentionService *service.RetentionService) *RetentionHandler {
	return &RetentionHandler{retentionService: retentionService}
}

// RetentionCleanupRequest represents optional tuning parameters for retention cleanup.
type RetentionCleanupRequest struct {
	RetentionDays         *int `json:"retention_days,omitempty"`
	ReceiptRetentionDays  *int `json:"receipt_retention_days,omitempty"`
	AuditLogRetentionDays *int `json:"audit_log_retention_days,omitempty"`
	BatchSize             *int `json:"batch_size,omitempty"`
	DryRun                bool `json:"dry_run,omitempty"`
}

// Cleanup purges expired soft-deleted entities (excluding users) and expired idempotency receipts.
func (h *RetentionHandler) Cleanup(w http.ResponseWriter, r *http.Request) {
	var req RetentionCleanupRequest
	if r.Body != nil {
		body, err := io.ReadAll(r.Body)
		if err != nil {
			response.Error(w, http.StatusBadRequest, "unable to read request body", "BAD_REQUEST")
			return
		}
		trimmed := bytes.TrimSpace(body)
		if len(trimmed) > 0 {
			if !json.Valid(trimmed) {
				response.Error(w, http.StatusBadRequest, "invalid request body", "BAD_REQUEST")
				return
			}
			dec := json.NewDecoder(bytes.NewReader(trimmed))
			dec.DisallowUnknownFields()
			if err := dec.Decode(&req); err != nil {
				response.Error(w, http.StatusBadRequest, "invalid request body", "BAD_REQUEST")
				return
			}
		}
	}

	res, err := h.retentionService.RunCleanup(r.Context(), service.RetentionCleanupInput{
		RetentionDays:         req.RetentionDays,
		ReceiptRetentionDays:  req.ReceiptRetentionDays,
		AuditLogRetentionDays: req.AuditLogRetentionDays,
		BatchSize:             req.BatchSize,
		DryRun:                req.DryRun,
	})
	if err != nil {
		writeMappedError(w, "retention cleanup", err, nil)
		return
	}

	authMode := "cron_secret"
	var actorID string
	actor := middleware.GetUserFromContext(r.Context())
	if actor != nil {
		authMode = "superadmin_jwt"
		actorID = actor.ID.String()
	}
	if !res.DryRun {
		h.retentionService.RecordCleanupAudit(r.Context(), actor, authMode, res)
	}

	slog.Info("retention cleanup completed",
		"operation", "retention_cleanup",
		"auth_mode", authMode,
		"actor_id", actorID,
		"dry_run", res.DryRun,
		"retention_days", res.RetentionDays,
		"receipt_retention_days", res.ReceiptRetentionDays,
		"audit_log_retention_days", res.AuditLogRetentionDays,
		"batch_size", res.BatchSize,
		"batches_executed", res.BatchesExecuted,
		"has_more", res.HasMore,
		"total_rows", res.Counts.Total(),
		"teams", res.Counts.Teams,
		"projects", res.Counts.Projects,
		"workspaces", res.Counts.Workspaces,
		"collections", res.Counts.Collections,
		"collection_items", res.Counts.CollectionItems,
		"environments", res.Counts.Environments,
		"duplicate_operations", res.Counts.DuplicateOperations,
		"item_example_operations", res.Counts.ItemExampleOperations,
		"collection_replace_operations", res.Counts.CollectionReplaceOperations,
		"security_audit_logs", res.Counts.SecurityAuditLogs,
		"duration_ms", res.DurationMs,
	)

	response.JSON(w, http.StatusOK, res)
}
