package domain

import (
	"encoding/json"
	"time"

	"github.com/google/uuid"
)

type ReportKind string

const (
	ReportKindPerformance ReportKind = "performance"
	ReportKindFunctional  ReportKind = "functional"
	ReportKindChained     ReportKind = "chained"
)

type ReportSourceType string

const (
	ReportSourceCollection ReportSourceType = "collection"
	ReportSourceFolder     ReportSourceType = "folder"
	ReportSourceRequest    ReportSourceType = "request"
	ReportSourceChain      ReportSourceType = "chain"
)

type ReportStatus string

const (
	ReportStatusCompleted ReportStatus = "completed"
	ReportStatusStopped   ReportStatus = "stopped"
	ReportStatusFailed    ReportStatus = "failed"
)

// RunReportMeta holds lightweight metadata and summary metrics for a cloud-synced run report.
type RunReportMeta struct {
	ID                      uuid.UUID        `json:"id"`
	ClientReportID          string           `json:"client_report_id"`
	WorkspaceID             *uuid.UUID       `json:"workspace_id,omitempty"`
	ProjectID               *uuid.UUID       `json:"project_id,omitempty"`
	ReportKind              ReportKind       `json:"report_kind"`
	SourceType              ReportSourceType `json:"source_type"`
	SourceID                string           `json:"source_id"`
	SourceCollectionID      *uuid.UUID       `json:"source_collection_id,omitempty"`
	ReferencedCollectionIDs []uuid.UUID      `json:"-"`
	ChainID                 *string          `json:"chain_id,omitempty"`
	Title                   string           `json:"title"`
	Status                  ReportStatus     `json:"status"`
	Imported                bool             `json:"imported"`
	MinRole                 ProjectRole      `json:"min_role"`
	StartedAt               time.Time        `json:"started_at"`
	DurationMs              int64            `json:"duration_ms"`
	PayloadBytes            int              `json:"payload_bytes"`
	SummaryJSON             json.RawMessage  `json:"summary_json"`
	CreatedBy               uuid.UUID        `json:"created_by"`
	CreatedByName           string           `json:"created_by_name"`
	CreatedAt               time.Time        `json:"created_at"`
}

// RunReportDetail includes the full sanitized report JSON payload alongside its metadata.
type RunReportDetail struct {
	RunReportMeta
	ReportJSON json.RawMessage `json:"report_json"`
}

func ValidReportKind(kind ReportKind) bool {
	return kind == ReportKindPerformance || kind == ReportKindFunctional || kind == ReportKindChained
}

func ValidReportSourceType(sourceType ReportSourceType) bool {
	return sourceType == ReportSourceCollection ||
		sourceType == ReportSourceFolder ||
		sourceType == ReportSourceRequest ||
		sourceType == ReportSourceChain
}

func ValidReportStatus(status ReportStatus) bool {
	return status == ReportStatusCompleted || status == ReportStatusStopped || status == ReportStatusFailed
}

func ProjectRoleRank(role ProjectRole) int {
	switch role {
	case ProjectRoleAdmin:
		return 4
	case ProjectRoleMaintainer:
		return 3
	case ProjectRoleContributor:
		return 2
	case ProjectRoleReader:
		return 1
	default:
		return 0
	}
}

func ProjectRoleFromRank(rank int) ProjectRole {
	switch rank {
	case 4:
		return ProjectRoleAdmin
	case 3:
		return ProjectRoleMaintainer
	case 2:
		return ProjectRoleContributor
	default:
		return ProjectRoleReader
	}
}

func MaxProjectRole(roles ...ProjectRole) ProjectRole {
	best := ProjectRoleReader
	bestRank := ProjectRoleRank(best)
	for _, r := range roles {
		if rank := ProjectRoleRank(r); rank > bestRank {
			best = r
			bestRank = rank
		}
	}
	return best
}
