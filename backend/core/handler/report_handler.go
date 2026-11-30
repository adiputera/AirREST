package handler

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/middleware"
	"github.com/adiputera/airrest-backend/core/repository/postgres"
	"github.com/adiputera/airrest-backend/core/service"
	"github.com/adiputera/airrest-backend/pkg/response"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

type ReportHandler struct {
	reportService *service.ReportService
}

func NewReportHandler(reportService *service.ReportService) *ReportHandler {
	return &ReportHandler{reportService: reportService}
}

type SyncCloudReportRequest struct {
	WorkspaceID        *string          `json:"workspace_id,omitempty"`
	ProjectID          *string          `json:"project_id,omitempty"`
	ClientReportID     string           `json:"client_report_id"`
	ReportKind         string           `json:"report_kind"`
	SourceType         string           `json:"source_type"`
	SourceID           string           `json:"source_id"`
	SourceCollectionID *string          `json:"source_collection_id,omitempty"`
	ChainID            *string          `json:"chain_id,omitempty"`
	Title              string           `json:"title"`
	Status             string           `json:"status"`
	Imported           bool             `json:"imported"`
	StartedAt          time.Time        `json:"started_at"`
	DurationMs         int64            `json:"duration_ms"`
	SummaryJSON        json.RawMessage  `json:"summary_json,omitempty"`
	ReportJSON         json.RawMessage  `json:"report_json"`
}

func (h *ReportHandler) List(w http.ResponseWriter, r *http.Request) {
	user := middleware.GetUserFromContext(r.Context())

	wsID, ok := parseOptionalQueryUUID(w, r.URL.Query().Get("workspace_id"), "invalid workspace_id")
	if !ok {
		return
	}
	projID, ok := parseOptionalQueryUUID(w, r.URL.Query().Get("project_id"), "invalid project_id")
	if !ok {
		return
	}

	kind := domain.ReportKind(strings.TrimSpace(r.URL.Query().Get("kind")))
	if !domain.ValidReportKind(kind) {
		response.Error(w, http.StatusBadRequest, "kind must be one of: performance, functional, chained", "BAD_REQUEST")
		return
	}

	filter := postgres.ReportListFilter{
		WorkspaceID: wsID,
		ProjectID:   projID,
		Kind:        kind,
		SourceID:    strings.TrimSpace(r.URL.Query().Get("source_id")),
		ChainID:     strings.TrimSpace(r.URL.Query().Get("chain_id")),
		IncludeAll:  r.URL.Query().Get("include_all") == "true",
	}

	reports, err := h.reportService.ListReports(r.Context(), user, filter)
	if err != nil {
		writeMappedError(w, "list cloud reports", err, nil)
		return
	}

	response.JSON(w, http.StatusOK, reports)
}

func (h *ReportHandler) Upsert(w http.ResponseWriter, r *http.Request) {
	user := middleware.GetUserFromContext(r.Context())

	var req SyncCloudReportRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.Error(w, http.StatusBadRequest, "invalid request body", "BAD_REQUEST")
		return
	}

	wsID, ok := parseOptionalQueryUUID(w, derefTrimmedString(req.WorkspaceID), "invalid workspace_id")
	if !ok {
		return
	}
	projID, ok := parseOptionalQueryUUID(w, derefTrimmedString(req.ProjectID), "invalid project_id")
	if !ok {
		return
	}
	sourceColID, ok := parseOptionalQueryUUID(w, derefTrimmedString(req.SourceCollectionID), "invalid source_collection_id")
	if !ok {
		return
	}

	meta, created, err := h.reportService.SyncReport(r.Context(), user, service.SyncReportInput{
		WorkspaceID:        wsID,
		ProjectID:          projID,
		ClientReportID:     req.ClientReportID,
		ReportKind:         domain.ReportKind(strings.TrimSpace(req.ReportKind)),
		SourceType:         domain.ReportSourceType(strings.TrimSpace(req.SourceType)),
		SourceID:           req.SourceID,
		SourceCollectionID: sourceColID,
		ChainID:            req.ChainID,
		Title:              req.Title,
		Status:             domain.ReportStatus(strings.TrimSpace(req.Status)),
		Imported:           req.Imported,
		StartedAt:          req.StartedAt,
		DurationMs:         req.DurationMs,
		SummaryJSON:        req.SummaryJSON,
		ReportJSON:         req.ReportJSON,
	})
	if err != nil {
		writeMappedError(w, "sync cloud report", err, nil)
		return
	}

	status := http.StatusOK
	if created {
		status = http.StatusCreated
	}
	response.JSON(w, status, meta)
}

func (h *ReportHandler) Get(w http.ResponseWriter, r *http.Request) {
	user := middleware.GetUserFromContext(r.Context())
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		response.Error(w, http.StatusBadRequest, "invalid report id", "BAD_REQUEST")
		return
	}

	detail, err := h.reportService.GetReport(r.Context(), user, id)
	if err != nil {
		writeMappedError(w, "get cloud report", err, nil)
		return
	}

	response.JSON(w, http.StatusOK, detail)
}

func (h *ReportHandler) Delete(w http.ResponseWriter, r *http.Request) {
	user := middleware.GetUserFromContext(r.Context())
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		response.Error(w, http.StatusBadRequest, "invalid report id", "BAD_REQUEST")
		return
	}

	if err := h.reportService.DeleteReport(r.Context(), user, id); err != nil {
		writeMappedError(w, "delete cloud report", err, nil)
		return
	}

	response.JSON(w, http.StatusOK, map[string]string{"message": "cloud report deleted successfully"})
}

func derefTrimmedString(s *string) string {
	if s == nil {
		return ""
	}
	return strings.TrimSpace(*s)
}
