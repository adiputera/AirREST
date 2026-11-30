package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrReportNotFound = errors.New("cloud report not found")
	ErrReportConflict = errors.New("cloud report with this id already exists for another user")
)

type ReportListFilter struct {
	WorkspaceID *uuid.UUID
	ProjectID   *uuid.UUID
	Kind        domain.ReportKind
	SourceID    string
	ChainID     string
	IncludeAll  bool
}

type CollectionScopeInfo struct {
	ID          uuid.UUID
	WorkspaceID *uuid.UUID
	ProjectID   *uuid.UUID
	MinRole     domain.ProjectRole
}

type ReportRepository struct {
	pool *pgxpool.Pool
}

func NewReportRepository(pool *pgxpool.Pool) *ReportRepository {
	return &ReportRepository{pool: pool}
}

func uuidSliceToStrings(ids []uuid.UUID) []string {
	out := make([]string, 0, len(ids))
	for _, id := range ids {
		if id != uuid.Nil {
			out = append(out, id.String())
		}
	}
	return out
}

func stringSliceToUUIDs(raw []string) []uuid.UUID {
	out := make([]uuid.UUID, 0, len(raw))
	for _, s := range raw {
		if id, err := uuid.Parse(strings.TrimSpace(s)); err == nil {
			out = append(out, id)
		}
	}
	return out
}

func (r *ReportRepository) GetCollectionsScopeInfo(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]CollectionScopeInfo, error) {
	result := make(map[uuid.UUID]CollectionScopeInfo, len(ids))
	idStrs := uuidSliceToStrings(ids)
	if len(idStrs) == 0 {
		return result, nil
	}
	rows, err := r.pool.Query(ctx, `
		SELECT id, workspace_id, project_id, min_role
		FROM collections
		WHERE id = ANY($1::text[]::uuid[]) AND deleted_at IS NULL
	`, idStrs)
	if err != nil {
		return nil, fmt.Errorf("failed to resolve referenced collections: %w", err)
	}
	defer rows.Close()

	for rows.Next() {
		var info CollectionScopeInfo
		if err := rows.Scan(&info.ID, &info.WorkspaceID, &info.ProjectID, &info.MinRole); err != nil {
			return nil, fmt.Errorf("failed to scan collection scope info: %w", err)
		}
		if info.MinRole == "" {
			info.MinRole = domain.ProjectRoleReader
		}
		result[info.ID] = info
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed iterating collection scope info: %w", err)
	}
	return result, nil
}

func (r *ReportRepository) UpsertAndPrune(ctx context.Context, report *domain.RunReportDetail, maxPerScope int) (*domain.RunReportMeta, bool, error) {
	if maxPerScope < 1 {
		maxPerScope = 50
	}
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, false, fmt.Errorf("failed to begin transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	var scopeUUID uuid.UUID
	if report.WorkspaceID != nil {
		scopeUUID = *report.WorkspaceID
	} else if report.ProjectID != nil {
		scopeUUID = *report.ProjectID
	} else {
		return nil, false, errors.New("missing scope on report")
	}

	lockKey := fmt.Sprintf("run_reports:%s:%s", scopeUUID.String(), string(report.ReportKind))
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, lockKey); err != nil {
		return nil, false, fmt.Errorf("failed to lock report scope: %w", err)
	}

	existing, err := findReportMetaByClientIDTx(ctx, tx, report.WorkspaceID, report.ProjectID, report.ReportKind, report.ClientReportID)
	if err != nil && !errors.Is(err, ErrReportNotFound) {
		return nil, false, err
	}
	if existing != nil {
		if existing.CreatedBy != report.CreatedBy {
			return nil, false, ErrReportConflict
		}
		if err := tx.Commit(ctx); err != nil {
			return nil, false, fmt.Errorf("failed to commit idempotent report lookup: %w", err)
		}
		return existing, false, nil
	}

	if report.ID == uuid.Nil {
		report.ID = uuid.New()
	}
	if report.MinRole == "" {
		report.MinRole = domain.ProjectRoleReader
	}
	if len(report.SummaryJSON) == 0 {
		report.SummaryJSON = json.RawMessage(`{}`)
	}
	refIDStrs := uuidSliceToStrings(report.ReferencedCollectionIDs)

	err = tx.QueryRow(ctx, `
		INSERT INTO run_reports (
			id, client_report_id, workspace_id, project_id, report_kind,
			source_type, source_id, source_collection_id, referenced_collection_ids,
			chain_id, title, status, imported, min_role, started_at,
			duration_ms, payload_bytes, summary_json, report_json, created_by
		)
		VALUES (
			$1, $2, $3, $4, $5,
			$6, $7, $8, $9::text[]::uuid[],
			$10, $11, $12, $13, $14, $15,
			$16, $17, $18, $19, $20
		)
		RETURNING created_at
	`,
		report.ID, report.ClientReportID, report.WorkspaceID, report.ProjectID, string(report.ReportKind),
		string(report.SourceType), report.SourceID, report.SourceCollectionID, refIDStrs,
		report.ChainID, report.Title, string(report.Status), report.Imported, string(report.MinRole), report.StartedAt.UTC(),
		report.DurationMs, report.PayloadBytes, report.SummaryJSON, report.ReportJSON, report.CreatedBy,
	).Scan(&report.CreatedAt)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return nil, false, ErrReportConflict
		}
		return nil, false, fmt.Errorf("failed to insert run report: %w", err)
	}
	report.CreatedAt = report.CreatedAt.UTC()
	report.StartedAt = report.StartedAt.UTC()

	_ = tx.QueryRow(ctx, `SELECT COALESCE(name, '') FROM users WHERE id = $1`, report.CreatedBy).Scan(&report.CreatedByName)

	if err := pruneScopeReportsTx(ctx, tx, report.WorkspaceID, report.ProjectID, report.ReportKind, maxPerScope); err != nil {
		return nil, false, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, false, fmt.Errorf("failed to commit run report: %w", err)
	}
	meta := report.RunReportMeta
	return &meta, true, nil
}

func (r *ReportRepository) ListByScope(ctx context.Context, filter ReportListFilter) ([]*domain.RunReportMeta, error) {
	var conditions []string
	var args []any

	if filter.WorkspaceID != nil {
		args = append(args, *filter.WorkspaceID)
		conditions = append(conditions, fmt.Sprintf("r.workspace_id = $%d", len(args)))
	} else if filter.ProjectID != nil {
		args = append(args, *filter.ProjectID)
		conditions = append(conditions, fmt.Sprintf("r.project_id = $%d", len(args)))
	} else {
		return nil, errors.New("must specify workspace_id or project_id")
	}

	args = append(args, string(filter.Kind))
	conditions = append(conditions, fmt.Sprintf("r.report_kind = $%d", len(args)))

	if !filter.IncludeAll {
		sourceID := strings.TrimSpace(filter.SourceID)
		chainID := strings.TrimSpace(filter.ChainID)
		if filter.Kind == domain.ReportKindChained {
			switch {
			case sourceID != "" && chainID != "":
				args = append(args, chainID, sourceID)
				conditions = append(conditions, fmt.Sprintf("(r.chain_id = $%d OR r.source_id = $%d)", len(args)-1, len(args)))
			case chainID != "":
				args = append(args, chainID)
				conditions = append(conditions, fmt.Sprintf("r.chain_id = $%d", len(args)))
			case sourceID != "":
				args = append(args, sourceID)
				conditions = append(conditions, fmt.Sprintf("r.source_id = $%d", len(args)))
			}
		} else if sourceID != "" {
			args = append(args, sourceID)
			conditions = append(conditions, fmt.Sprintf("r.source_id = $%d", len(args)))
		}
	}

	query := fmt.Sprintf(`
		SELECT r.id, r.client_report_id, r.workspace_id, r.project_id, r.report_kind,
		       r.source_type, r.source_id, r.source_collection_id, r.referenced_collection_ids::text[],
		       r.chain_id, r.title, r.status, r.imported, r.min_role, r.started_at,
		       r.duration_ms, r.payload_bytes, r.summary_json, r.created_by,
		       COALESCE(u.name, ''), r.created_at,
		       COALESCE((
		           SELECT MAX(CASE c.min_role
		               WHEN 'admin' THEN 4
		               WHEN 'maintainer' THEN 3
		               WHEN 'contributor' THEN 2
		               ELSE 1 END)
		           FROM collections c
		           WHERE c.deleted_at IS NULL
		             AND (c.id = r.source_collection_id OR c.id = ANY(r.referenced_collection_ids))
		             AND ((r.workspace_id IS NOT NULL AND c.workspace_id = r.workspace_id) OR (r.project_id IS NOT NULL AND c.project_id = r.project_id))
		       ), 1) AS live_min_role_rank
		FROM run_reports r
		LEFT JOIN users u ON u.id = r.created_by
		WHERE %s
		ORDER BY r.started_at DESC, r.created_at DESC, r.id DESC
	`, strings.Join(conditions, " AND "))

	rows, err := r.pool.Query(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("failed to list run reports: %w", err)
	}
	defer rows.Close()

	reports := make([]*domain.RunReportMeta, 0)
	for rows.Next() {
		var meta domain.RunReportMeta
		var refColStrs []string
		var liveRank int
		if err := rows.Scan(
			&meta.ID, &meta.ClientReportID, &meta.WorkspaceID, &meta.ProjectID, &meta.ReportKind,
			&meta.SourceType, &meta.SourceID, &meta.SourceCollectionID, &refColStrs,
			&meta.ChainID, &meta.Title, &meta.Status, &meta.Imported, &meta.MinRole, &meta.StartedAt,
			&meta.DurationMs, &meta.PayloadBytes, &meta.SummaryJSON, &meta.CreatedBy,
			&meta.CreatedByName, &meta.CreatedAt, &liveRank,
		); err != nil {
			return nil, fmt.Errorf("failed to scan run report metadata: %w", err)
		}
		meta.ReferencedCollectionIDs = stringSliceToUUIDs(refColStrs)
		meta.MinRole = domain.MaxProjectRole(meta.MinRole, domain.ProjectRoleFromRank(liveRank))
		meta.StartedAt = meta.StartedAt.UTC()
		meta.CreatedAt = meta.CreatedAt.UTC()
		reports = append(reports, &meta)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed iterating run reports: %w", err)
	}
	return reports, nil
}

func (r *ReportRepository) GetByID(ctx context.Context, id uuid.UUID) (*domain.RunReportDetail, error) {
	var detail domain.RunReportDetail
	var refColStrs []string
	var liveRank int
	err := r.pool.QueryRow(ctx, `
		SELECT r.id, r.client_report_id, r.workspace_id, r.project_id, r.report_kind,
		       r.source_type, r.source_id, r.source_collection_id, r.referenced_collection_ids::text[],
		       r.chain_id, r.title, r.status, r.imported, r.min_role, r.started_at,
		       r.duration_ms, r.payload_bytes, r.summary_json, r.report_json, r.created_by,
		       COALESCE(u.name, ''), r.created_at,
		       COALESCE((
		           SELECT MAX(CASE c.min_role
		               WHEN 'admin' THEN 4
		               WHEN 'maintainer' THEN 3
		               WHEN 'contributor' THEN 2
		               ELSE 1 END)
		           FROM collections c
		           WHERE c.deleted_at IS NULL
		             AND (c.id = r.source_collection_id OR c.id = ANY(r.referenced_collection_ids))
		             AND ((r.workspace_id IS NOT NULL AND c.workspace_id = r.workspace_id) OR (r.project_id IS NOT NULL AND c.project_id = r.project_id))
		       ), 1) AS live_min_role_rank
		FROM run_reports r
		LEFT JOIN users u ON u.id = r.created_by
		WHERE r.id = $1
	`, id).Scan(
		&detail.ID, &detail.ClientReportID, &detail.WorkspaceID, &detail.ProjectID, &detail.ReportKind,
		&detail.SourceType, &detail.SourceID, &detail.SourceCollectionID, &refColStrs,
		&detail.ChainID, &detail.Title, &detail.Status, &detail.Imported, &detail.MinRole, &detail.StartedAt,
		&detail.DurationMs, &detail.PayloadBytes, &detail.SummaryJSON, &detail.ReportJSON, &detail.CreatedBy,
		&detail.CreatedByName, &detail.CreatedAt, &liveRank,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrReportNotFound
		}
		return nil, fmt.Errorf("failed to get run report: %w", err)
	}
	detail.ReferencedCollectionIDs = stringSliceToUUIDs(refColStrs)
	detail.MinRole = domain.MaxProjectRole(detail.MinRole, domain.ProjectRoleFromRank(liveRank))
	detail.StartedAt = detail.StartedAt.UTC()
	detail.CreatedAt = detail.CreatedAt.UTC()
	return &detail, nil
}

func (r *ReportRepository) Delete(ctx context.Context, id uuid.UUID) error {
	result, err := r.pool.Exec(ctx, `DELETE FROM run_reports WHERE id = $1`, id)
	if err != nil {
		return fmt.Errorf("failed to delete run report: %w", err)
	}
	if result.RowsAffected() == 0 {
		return ErrReportNotFound
	}
	return nil
}

func findReportMetaByClientIDTx(
	ctx context.Context,
	tx pgx.Tx,
	workspaceID, projectID *uuid.UUID,
	kind domain.ReportKind,
	clientReportID string,
) (*domain.RunReportMeta, error) {
	var scopeClause string
	var scopeArg uuid.UUID
	if workspaceID != nil {
		scopeClause = "r.workspace_id = $1"
		scopeArg = *workspaceID
	} else {
		scopeClause = "r.project_id = $1"
		scopeArg = *projectID
	}

	var meta domain.RunReportMeta
	var refColStrs []string
	var liveRank int
	err := tx.QueryRow(ctx, fmt.Sprintf(`
		SELECT r.id, r.client_report_id, r.workspace_id, r.project_id, r.report_kind,
		       r.source_type, r.source_id, r.source_collection_id, r.referenced_collection_ids::text[],
		       r.chain_id, r.title, r.status, r.imported, r.min_role, r.started_at,
		       r.duration_ms, r.payload_bytes, r.summary_json, r.created_by,
		       COALESCE(u.name, ''), r.created_at,
		       COALESCE((
		           SELECT MAX(CASE c.min_role
		               WHEN 'admin' THEN 4
		               WHEN 'maintainer' THEN 3
		               WHEN 'contributor' THEN 2
		               ELSE 1 END)
		           FROM collections c
		           WHERE c.deleted_at IS NULL
		             AND (c.id = r.source_collection_id OR c.id = ANY(r.referenced_collection_ids))
		             AND ((r.workspace_id IS NOT NULL AND c.workspace_id = r.workspace_id) OR (r.project_id IS NOT NULL AND c.project_id = r.project_id))
		       ), 1) AS live_min_role_rank
		FROM run_reports r
		LEFT JOIN users u ON u.id = r.created_by
		WHERE %s AND r.report_kind = $2 AND r.client_report_id = $3
	`, scopeClause), scopeArg, string(kind), clientReportID).Scan(
		&meta.ID, &meta.ClientReportID, &meta.WorkspaceID, &meta.ProjectID, &meta.ReportKind,
		&meta.SourceType, &meta.SourceID, &meta.SourceCollectionID, &refColStrs,
		&meta.ChainID, &meta.Title, &meta.Status, &meta.Imported, &meta.MinRole, &meta.StartedAt,
		&meta.DurationMs, &meta.PayloadBytes, &meta.SummaryJSON, &meta.CreatedBy,
		&meta.CreatedByName, &meta.CreatedAt, &liveRank,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrReportNotFound
		}
		return nil, fmt.Errorf("failed to check existing run report: %w", err)
	}
	meta.ReferencedCollectionIDs = stringSliceToUUIDs(refColStrs)
	meta.MinRole = domain.MaxProjectRole(meta.MinRole, domain.ProjectRoleFromRank(liveRank))
	meta.StartedAt = meta.StartedAt.UTC()
	meta.CreatedAt = meta.CreatedAt.UTC()
	return &meta, nil
}

func pruneScopeReportsTx(
	ctx context.Context,
	tx pgx.Tx,
	workspaceID, projectID *uuid.UUID,
	kind domain.ReportKind,
	maxPerScope int,
) error {
	if maxPerScope < 1 {
		return nil
	}
	var scopeClause string
	var scopeArg uuid.UUID
	if workspaceID != nil {
		scopeClause = "workspace_id = $1"
		scopeArg = *workspaceID
	} else if projectID != nil {
		scopeClause = "project_id = $1"
		scopeArg = *projectID
	} else {
		return nil
	}

	_, err := tx.Exec(ctx, fmt.Sprintf(`
		DELETE FROM run_reports
		WHERE id IN (
			SELECT id FROM run_reports
			WHERE %s AND report_kind = $2
			ORDER BY started_at DESC, created_at DESC, id DESC
			OFFSET $3
		)
	`, scopeClause), scopeArg, string(kind), maxPerScope)
	if err != nil {
		return fmt.Errorf("failed to prune excess run reports: %w", err)
	}
	return nil
}
