package service

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/repository/postgres"
	"github.com/google/uuid"
)

const maxReportSummaryBytes = 16 * 1024

var (
	ErrInvalidReportPayload  = errors.New("invalid cloud report payload")
	ErrReportPayloadTooLarge = errors.New("cloud report payload exceeds maximum allowed size")
)

type ReportStore interface {
	GetCollectionsScopeInfo(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]postgres.CollectionScopeInfo, error)
	UpsertAndPrune(ctx context.Context, report *domain.RunReportDetail, maxPerScope int) (*domain.RunReportMeta, bool, error)
	ListByScope(ctx context.Context, filter postgres.ReportListFilter) ([]*domain.RunReportMeta, error)
	GetByID(ctx context.Context, id uuid.UUID) (*domain.RunReportDetail, error)
	Delete(ctx context.Context, id uuid.UUID) error
}

type ReportWorkspaceReader interface {
	GetByID(ctx context.Context, id uuid.UUID) (*domain.Workspace, error)
}

type ReportProjectRoleResolver interface {
	GetEffectiveRole(ctx context.Context, user *domain.User, projectID uuid.UUID) (domain.ProjectRole, error)
}

type SyncReportInput struct {
	WorkspaceID        *uuid.UUID
	ProjectID          *uuid.UUID
	ClientReportID     string
	ReportKind         domain.ReportKind
	SourceType         domain.ReportSourceType
	SourceID           string
	SourceCollectionID *uuid.UUID
	ChainID            *string
	Title              string
	Status             domain.ReportStatus
	Imported           bool
	StartedAt          time.Time
	DurationMs         int64
	SummaryJSON        json.RawMessage
	ReportJSON         json.RawMessage
}

type ReportService struct {
	reportRepo         ReportStore
	workspaceRepo      ReportWorkspaceReader
	projectService     ReportProjectRoleResolver
	maxReportsPerScope int
	maxReportBytes     int64
}

func NewReportService(
	reportRepo ReportStore,
	workspaceRepo ReportWorkspaceReader,
	projectService ReportProjectRoleResolver,
	maxReportsPerScope int,
	maxReportBytes int64,
) *ReportService {
	if maxReportsPerScope < 1 {
		maxReportsPerScope = 50
	}
	if maxReportBytes < 1 {
		maxReportBytes = 4 << 20
	}
	return &ReportService{
		reportRepo:         reportRepo,
		workspaceRepo:      workspaceRepo,
		projectService:     projectService,
		maxReportsPerScope: maxReportsPerScope,
		maxReportBytes:     maxReportBytes,
	}
}

func (s *ReportService) checkScopeAccess(
	ctx context.Context,
	user *domain.User,
	workspaceID, projectID *uuid.UUID,
	requireWrite bool,
) (domain.ProjectRole, error) {
	if (workspaceID == nil) == (projectID == nil) {
		return "", ErrInvalidScope
	}
	if user == nil {
		return "", ErrForbidden
	}
	if user.HasCapability(domain.CapWorkspaceBypass) {
		if workspaceID != nil && s.workspaceRepo != nil {
			if _, err := s.workspaceRepo.GetByID(ctx, *workspaceID); err != nil {
				return "", err
			}
		}
		if projectID != nil && s.projectService != nil {
			if _, err := s.projectService.GetEffectiveRole(ctx, user, *projectID); err != nil {
				return "", err
			}
		}
		return domain.ProjectRoleAdmin, nil
	}

	if workspaceID != nil {
		if s.workspaceRepo == nil {
			return "", errors.New("workspace repository is not initialized")
		}
		ws, err := s.workspaceRepo.GetByID(ctx, *workspaceID)
		if err != nil {
			return "", err
		}
		if ws.OwnerID != user.ID {
			return "", ErrForbidden
		}
		return domain.ProjectRoleAdmin, nil
	}

	if s.projectService == nil {
		return "", errors.New("project service is not initialized")
	}
	role, err := s.projectService.GetEffectiveRole(ctx, user, *projectID)
	if err != nil {
		return "", ErrForbidden
	}
	if requireWrite && !domain.HasPermission(domain.GetPermissionsForRole(role), domain.PermissionCollectionWrite) {
		return "", ErrReaderCannotModify
	}
	return role, nil
}

func (s *ReportService) SyncReport(ctx context.Context, user *domain.User, input SyncReportInput) (*domain.RunReportMeta, bool, error) {
	userRole, err := s.checkScopeAccess(ctx, user, input.WorkspaceID, input.ProjectID, true)
	if err != nil {
		return nil, false, err
	}

	clientReportID := strings.TrimSpace(input.ClientReportID)
	if clientReportID == "" || len(clientReportID) > 128 {
		return nil, false, fmt.Errorf("%w: client_report_id must be 1..128 characters", ErrInvalidReportPayload)
	}
	if !domain.ValidReportKind(input.ReportKind) {
		return nil, false, fmt.Errorf("%w: unsupported report_kind", ErrInvalidReportPayload)
	}
	if !domain.ValidReportSourceType(input.SourceType) {
		return nil, false, fmt.Errorf("%w: unsupported source_type", ErrInvalidReportPayload)
	}
	if input.SourceType == domain.ReportSourceChain && input.ReportKind != domain.ReportKindChained {
		return nil, false, fmt.Errorf("%w: source_type 'chain' is only valid for chained reports", ErrInvalidReportPayload)
	}
	sourceID := strings.TrimSpace(input.SourceID)
	if sourceID == "" || len(sourceID) > 128 {
		return nil, false, fmt.Errorf("%w: source_id must be 1..128 characters", ErrInvalidReportPayload)
	}
	title := strings.TrimSpace(input.Title)
	if title == "" {
		return nil, false, fmt.Errorf("%w: title is required", ErrInvalidReportPayload)
	}
	if len(title) > 255 {
		title = title[:255]
	}
	if !domain.ValidReportStatus(input.Status) {
		return nil, false, fmt.Errorf("%w: status must be completed, stopped, or failed", ErrInvalidReportPayload)
	}
	if input.StartedAt.IsZero() {
		return nil, false, fmt.Errorf("%w: started_at is required", ErrInvalidReportPayload)
	}
	if input.DurationMs < 0 {
		return nil, false, fmt.Errorf("%w: duration_ms cannot be negative", ErrInvalidReportPayload)
	}

	rawReport := bytes.TrimSpace(input.ReportJSON)
	if len(rawReport) == 0 {
		return nil, false, fmt.Errorf("%w: report_json is required", ErrInvalidReportPayload)
	}
	if int64(len(rawReport)) > s.maxReportBytes {
		return nil, false, ErrReportPayloadTooLarge
	}
	if !isJSONObject(rawReport) {
		return nil, false, fmt.Errorf("%w: report_json must be a JSON object", ErrInvalidReportPayload)
	}

	rawSummary := bytes.TrimSpace(input.SummaryJSON)
	if len(rawSummary) == 0 {
		rawSummary = json.RawMessage(`{}`)
	} else {
		if len(rawSummary) > maxReportSummaryBytes {
			return nil, false, fmt.Errorf("%w: summary_json exceeds 16 KiB limit", ErrInvalidReportPayload)
		}
		if !isJSONObject(rawSummary) {
			return nil, false, fmt.Errorf("%w: summary_json must be a JSON object", ErrInvalidReportPayload)
		}
	}

	var chainID *string
	if input.ChainID != nil {
		trimmed := strings.TrimSpace(*input.ChainID)
		if len(trimmed) > 128 {
			return nil, false, fmt.Errorf("%w: chain_id exceeds 128 characters", ErrInvalidReportPayload)
		}
		if trimmed != "" {
			chainID = &trimmed
		}
	}

	sourceColID := input.SourceCollectionID
	if input.SourceType == domain.ReportSourceCollection {
		parsedSourceColID, err := uuid.Parse(sourceID)
		if err != nil {
			return nil, false, fmt.Errorf("%w: source_id must be a valid collection UUID when source_type is collection", ErrInvalidReportPayload)
		}
		if sourceColID != nil && *sourceColID != parsedSourceColID {
			return nil, false, fmt.Errorf("%w: source_collection_id does not match source_id", ErrInvalidReportPayload)
		}
		sourceColID = &parsedSourceColID
	}

	candidateColIDs := collectReferencedCollectionIDs(sourceColID, input.ReportKind, rawReport)
	colInfoMap, err := s.reportRepo.GetCollectionsScopeInfo(ctx, candidateColIDs)
	if err != nil {
		return nil, false, err
	}

	if sourceColID != nil {
		if _, ok := colInfoMap[*sourceColID]; !ok {
			return nil, false, fmt.Errorf("%w: referenced source collection was not found", ErrInvalidReportPayload)
		}
	}

	derivedMinRole := domain.ProjectRoleReader
	verifiedRefIDs := make([]uuid.UUID, 0, len(candidateColIDs))
	for _, colID := range candidateColIDs {
		info, ok := colInfoMap[colID]
		if !ok {
			continue
		}
		if !sameOptionalScopeUUID(info.WorkspaceID, input.WorkspaceID) || !sameOptionalScopeUUID(info.ProjectID, input.ProjectID) {
			return nil, false, ErrForbidden
		}
		if input.ProjectID != nil && !user.HasCapability(domain.CapWorkspaceBypass) && !domain.CanAccessMinRole(userRole, info.MinRole) {
			return nil, false, ErrForbidden
		}
		derivedMinRole = domain.MaxProjectRole(derivedMinRole, info.MinRole)
		verifiedRefIDs = append(verifiedRefIDs, colID)
	}

	detail := &domain.RunReportDetail{
		RunReportMeta: domain.RunReportMeta{
			ClientReportID:          clientReportID,
			WorkspaceID:             input.WorkspaceID,
			ProjectID:               input.ProjectID,
			ReportKind:              input.ReportKind,
			SourceType:              input.SourceType,
			SourceID:                sourceID,
			SourceCollectionID:      sourceColID,
			ReferencedCollectionIDs: verifiedRefIDs,
			ChainID:                 chainID,
			Title:                   title,
			Status:                  input.Status,
			Imported:                input.Imported,
			MinRole:                 derivedMinRole,
			StartedAt:               input.StartedAt.UTC(),
			DurationMs:              input.DurationMs,
			PayloadBytes:            len(rawReport),
			SummaryJSON:             rawSummary,
			CreatedBy:               user.ID,
		},
		ReportJSON: rawReport,
	}

	return s.reportRepo.UpsertAndPrune(ctx, detail, s.maxReportsPerScope)
}

func (s *ReportService) ListReports(ctx context.Context, user *domain.User, filter postgres.ReportListFilter) ([]*domain.RunReportMeta, error) {
	if !domain.ValidReportKind(filter.Kind) {
		return nil, fmt.Errorf("%w: invalid report kind", ErrInvalidReportPayload)
	}
	userRole, err := s.checkScopeAccess(ctx, user, filter.WorkspaceID, filter.ProjectID, false)
	if err != nil {
		return nil, err
	}

	reports, err := s.reportRepo.ListByScope(ctx, filter)
	if err != nil {
		return nil, err
	}

	if filter.ProjectID != nil && !user.HasCapability(domain.CapWorkspaceBypass) {
		filtered := make([]*domain.RunReportMeta, 0, len(reports))
		for _, rep := range reports {
			if domain.CanAccessMinRole(userRole, rep.MinRole) {
				filtered = append(filtered, rep)
			}
		}
		return filtered, nil
	}
	return reports, nil
}

func (s *ReportService) GetReport(ctx context.Context, user *domain.User, id uuid.UUID) (*domain.RunReportDetail, error) {
	detail, err := s.reportRepo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	userRole, err := s.checkScopeAccess(ctx, user, detail.WorkspaceID, detail.ProjectID, false)
	if err != nil {
		return nil, err
	}
	if detail.ProjectID != nil && !user.HasCapability(domain.CapWorkspaceBypass) && !domain.CanAccessMinRole(userRole, detail.MinRole) {
		return nil, ErrForbidden
	}
	return detail, nil
}

func (s *ReportService) DeleteReport(ctx context.Context, user *domain.User, id uuid.UUID) error {
	detail, err := s.reportRepo.GetByID(ctx, id)
	if err != nil {
		return err
	}
	userRole, err := s.checkScopeAccess(ctx, user, detail.WorkspaceID, detail.ProjectID, true)
	if err != nil {
		return err
	}
	if detail.ProjectID != nil && !user.HasCapability(domain.CapWorkspaceBypass) {
		if !domain.CanAccessMinRole(userRole, detail.MinRole) {
			return ErrForbidden
		}
		if detail.CreatedBy != user.ID && userRole != domain.ProjectRoleMaintainer && userRole != domain.ProjectRoleAdmin {
			return ErrForbidden
		}
	}
	return s.reportRepo.Delete(ctx, id)
}

func isJSONObject(raw []byte) bool {
	var obj map[string]json.RawMessage
	if err := json.Unmarshal(raw, &obj); err != nil {
		return false
	}
	return obj != nil
}

func collectReferencedCollectionIDs(sourceColID *uuid.UUID, kind domain.ReportKind, rawReport []byte) []uuid.UUID {
	seen := make(map[uuid.UUID]struct{})
	add := func(id uuid.UUID) {
		if id != uuid.Nil {
			seen[id] = struct{}{}
		}
	}
	if sourceColID != nil {
		add(*sourceColID)
	}
	if kind == domain.ReportKindChained {
		var parsed struct {
			Steps []struct {
				CollectionID string `json:"collectionId"`
			} `json:"steps"`
		}
		if err := json.Unmarshal(rawReport, &parsed); err == nil {
			for _, step := range parsed.Steps {
				if id, err := uuid.Parse(strings.TrimSpace(step.CollectionID)); err == nil {
					add(id)
				}
			}
		}
	}
	out := make([]uuid.UUID, 0, len(seen))
	for id := range seen {
		out = append(out, id)
	}
	return out
}

func sameOptionalScopeUUID(a, b *uuid.UUID) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}
