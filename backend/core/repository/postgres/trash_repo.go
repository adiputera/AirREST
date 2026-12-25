package postgres

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// TrashListFilter configures a paginated Trash listing query.
type TrashListFilter struct {
	Query        string
	Status       domain.TrashStatusFilter
	PolicyCutoff time.Time
	FloorCutoff  time.Time
	Limit        int
	Offset       int
}

// TrashRepository queries soft-deleted records across the 6 Trash tables.
type TrashRepository struct {
	pool *pgxpool.Pool
}

// NewTrashRepository creates a TrashRepository backed by the given pool.
func NewTrashRepository(pool *pgxpool.Pool) *TrashRepository {
	return &TrashRepository{pool: pool}
}

// GetSummary returns flat total, policy-eligible, and floor-eligible counts per Trash table
// inside a single repeatable-read read-only transaction.
func (r *TrashRepository) GetSummary(ctx context.Context, policyCutoff, floorCutoff time.Time) (totals, eligiblePolicy, eligibleFloor domain.TrashTableCounts, err error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{
		IsoLevel:   pgx.RepeatableRead,
		AccessMode: pgx.ReadOnly,
	})
	if err != nil {
		return totals, eligiblePolicy, eligibleFloor, fmt.Errorf("failed to begin trash summary transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	specs := []struct {
		label       string
		table       string
		extraFilter string
		totalDest   *int64
		policyDest  *int64
		floorDest   *int64
	}{
		{"teams", "teams", "", &totals.Teams, &eligiblePolicy.Teams, &eligibleFloor.Teams},
		{"projects", "projects", "", &totals.Projects, &eligiblePolicy.Projects, &eligibleFloor.Projects},
		{"workspaces", "workspaces", " AND is_default = FALSE", &totals.Workspaces, &eligiblePolicy.Workspaces, &eligibleFloor.Workspaces},
		{"collections", "collections", "", &totals.Collections, &eligiblePolicy.Collections, &eligibleFloor.Collections},
		{"collection_items", "collection_items", "", &totals.CollectionItems, &eligiblePolicy.CollectionItems, &eligibleFloor.CollectionItems},
		{"environments", "environments", "", &totals.Environments, &eligiblePolicy.Environments, &eligibleFloor.Environments},
	}

	for _, spec := range specs {
		query := fmt.Sprintf(`
			SELECT
				COUNT(*),
				COUNT(*) FILTER (WHERE deleted_at < $1),
				COUNT(*) FILTER (WHERE deleted_at < $2)
			FROM %s
			WHERE deleted_at IS NOT NULL%s
		`, spec.table, spec.extraFilter)
		if err := tx.QueryRow(ctx, query, policyCutoff, floorCutoff).Scan(spec.totalDest, spec.policyDest, spec.floorDest); err != nil {
			return totals, eligiblePolicy, eligibleFloor, fmt.Errorf("failed to summarize trash %s: %w", spec.label, err)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return totals, eligiblePolicy, eligibleFloor, fmt.Errorf("failed to commit trash summary: %w", err)
	}
	return totals, eligiblePolicy, eligibleFloor, nil
}

type trashEntityQuerySpec struct {
	alias      string
	fromClause string
	baseWhere  string
	selectCols string
	nameExpr   string
}

func buildTrashEntitySpec(entity domain.TrashEntity) (trashEntityQuerySpec, error) {
	switch entity {
	case domain.TrashEntityTeams:
		return trashEntityQuerySpec{
			alias: "t",
			fromClause: `FROM teams t
				LEFT JOIN users du ON du.id = t.deleted_by`,
			baseWhere: "t.deleted_at IS NOT NULL",
			selectCols: `
				t.id, t.name,
				NULL::text AS item_type, NULL::text AS method,
				NULL::uuid AS parent_id, NULL::text AS parent_type, NULL::text AS parent_name,
				FALSE AS parent_deleted,
				NULL::text AS scope_type, NULL::text AS scope_name,
				t.deleted_at, t.deleted_by, du.name, du.email,
				(du.id IS NOT NULL AND du.deleted_at IS NOT NULL)`,
			nameExpr: "t.name",
		}, nil

	case domain.TrashEntityProjects:
		return trashEntityQuerySpec{
			alias: "p",
			fromClause: `FROM projects p
				LEFT JOIN teams t ON t.id = p.team_id
				LEFT JOIN users du ON du.id = p.deleted_by`,
			baseWhere: "p.deleted_at IS NOT NULL",
			selectCols: `
				p.id, p.name,
				NULL::text AS item_type, NULL::text AS method,
				p.team_id AS parent_id, 'team'::text AS parent_type, t.name AS parent_name,
				(t.id IS NOT NULL AND t.deleted_at IS NOT NULL) AS parent_deleted,
				'team'::text AS scope_type, t.name AS scope_name,
				p.deleted_at, p.deleted_by, du.name, du.email,
				(du.id IS NOT NULL AND du.deleted_at IS NOT NULL)`,
			nameExpr: "p.name",
		}, nil

	case domain.TrashEntityWorkspaces:
		return trashEntityQuerySpec{
			alias: "w",
			fromClause: `FROM workspaces w
				LEFT JOIN users ow ON ow.id = w.owner_id
				LEFT JOIN users du ON du.id = w.deleted_by`,
			baseWhere: "w.deleted_at IS NOT NULL AND w.is_default = FALSE",
			selectCols: `
				w.id, w.name,
				NULL::text AS item_type, NULL::text AS method,
				NULL::uuid AS parent_id, NULL::text AS parent_type, NULL::text AS parent_name,
				FALSE AS parent_deleted,
				'user'::text AS scope_type, COALESCE(NULLIF(ow.name, ''), ow.email) AS scope_name,
				w.deleted_at, w.deleted_by, du.name, du.email,
				(du.id IS NOT NULL AND du.deleted_at IS NOT NULL)`,
			nameExpr: "w.name",
		}, nil

	case domain.TrashEntityCollections:
		return trashEntityQuerySpec{
			alias: "c",
			fromClause: `FROM collections c
				LEFT JOIN projects p ON p.id = c.project_id
				LEFT JOIN teams t ON t.id = p.team_id
				LEFT JOIN workspaces w ON w.id = c.workspace_id
				LEFT JOIN users du ON du.id = c.deleted_by`,
			baseWhere: "c.deleted_at IS NOT NULL",
			selectCols: `
				c.id, c.name,
				NULL::text AS item_type, NULL::text AS method,
				COALESCE(c.project_id, c.workspace_id) AS parent_id,
				CASE WHEN c.project_id IS NOT NULL THEN 'project' ELSE 'workspace' END::text AS parent_type,
				COALESCE(p.name, w.name) AS parent_name,
				(
					(c.project_id IS NOT NULL AND (p.deleted_at IS NOT NULL OR t.deleted_at IS NOT NULL)) OR
					(c.workspace_id IS NOT NULL AND w.deleted_at IS NOT NULL)
				) AS parent_deleted,
				CASE WHEN c.project_id IS NOT NULL THEN 'project' ELSE 'workspace' END::text AS scope_type,
				COALESCE(p.name, w.name) AS scope_name,
				c.deleted_at, c.deleted_by, du.name, du.email,
				(du.id IS NOT NULL AND du.deleted_at IS NOT NULL)`,
			nameExpr: "c.name",
		}, nil

	case domain.TrashEntityCollectionItems:
		return trashEntityQuerySpec{
			alias: "ci",
			fromClause: `FROM collection_items ci
				JOIN collections c ON c.id = ci.collection_id
				LEFT JOIN collection_items pf ON pf.id = ci.parent_id
				LEFT JOIN projects p ON p.id = c.project_id
				LEFT JOIN teams t ON t.id = p.team_id
				LEFT JOIN workspaces w ON w.id = c.workspace_id
				LEFT JOIN users du ON du.id = ci.deleted_by`,
			baseWhere: "ci.deleted_at IS NOT NULL",
			selectCols: `
				ci.id, ci.name,
				ci.type AS item_type, ci.method AS method,
				ci.collection_id AS parent_id, 'collection'::text AS parent_type, c.name AS parent_name,
				(
					c.deleted_at IS NOT NULL OR
					(ci.parent_id IS NOT NULL AND pf.deleted_at IS NOT NULL) OR
					(c.project_id IS NOT NULL AND (p.deleted_at IS NOT NULL OR t.deleted_at IS NOT NULL)) OR
					(c.workspace_id IS NOT NULL AND w.deleted_at IS NOT NULL)
				) AS parent_deleted,
				CASE WHEN c.project_id IS NOT NULL THEN 'project' ELSE 'workspace' END::text AS scope_type,
				COALESCE(p.name, w.name) AS scope_name,
				ci.deleted_at, ci.deleted_by, du.name, du.email,
				(du.id IS NOT NULL AND du.deleted_at IS NOT NULL)`,
			nameExpr: "ci.name",
		}, nil

	case domain.TrashEntityEnvironments:
		return trashEntityQuerySpec{
			alias: "e",
			fromClause: `FROM environments e
				LEFT JOIN projects p ON p.id = e.project_id
				LEFT JOIN teams t ON t.id = p.team_id
				LEFT JOIN workspaces w ON w.id = e.workspace_id
				LEFT JOIN users du ON du.id = e.deleted_by`,
			baseWhere: "e.deleted_at IS NOT NULL",
			selectCols: `
				e.id, e.name,
				NULL::text AS item_type, NULL::text AS method,
				COALESCE(e.project_id, e.workspace_id) AS parent_id,
				CASE WHEN e.project_id IS NOT NULL THEN 'project' ELSE 'workspace' END::text AS parent_type,
				COALESCE(p.name, w.name) AS parent_name,
				(
					(e.project_id IS NOT NULL AND (p.deleted_at IS NOT NULL OR t.deleted_at IS NOT NULL)) OR
					(e.workspace_id IS NOT NULL AND w.deleted_at IS NOT NULL)
				) AS parent_deleted,
				CASE WHEN e.project_id IS NOT NULL THEN 'project' ELSE 'workspace' END::text AS scope_type,
				COALESCE(p.name, w.name) AS scope_name,
				e.deleted_at, e.deleted_by, du.name, du.email,
				(du.id IS NOT NULL AND du.deleted_at IS NOT NULL)`,
			nameExpr: "e.name",
		}, nil

	default:
		return trashEntityQuerySpec{}, fmt.Errorf("unsupported trash entity: %s", entity)
	}
}

func escapeLikePattern(raw string) string {
	replacer := strings.NewReplacer(
		`\`, `\\`,
		`%`, `\%`,
		`_`, `\_`,
	)
	return replacer.Replace(raw)
}

// ListItems returns paginated soft-deleted rows and total matching count for one Trash table.
func (r *TrashRepository) ListItems(ctx context.Context, entity domain.TrashEntity, filter TrashListFilter) ([]domain.TrashItem, int64, error) {
	spec, err := buildTrashEntitySpec(entity)
	if err != nil {
		return nil, 0, err
	}

	clauses := []string{spec.baseWhere}
	args := []any{}
	argIdx := 1

	switch filter.Status {
	case domain.TrashStatusEligiblePolicy:
		clauses = append(clauses, fmt.Sprintf("%s.deleted_at < $%d", spec.alias, argIdx))
		args = append(args, filter.PolicyCutoff)
		argIdx++
	case domain.TrashStatusEligibleFloor:
		clauses = append(clauses, fmt.Sprintf("%s.deleted_at < $%d", spec.alias, argIdx))
		args = append(args, filter.FloorCutoff)
		argIdx++
	case domain.TrashStatusProtected:
		clauses = append(clauses, fmt.Sprintf("%s.deleted_at >= $%d", spec.alias, argIdx))
		args = append(args, filter.FloorCutoff)
		argIdx++
	}

	q := strings.TrimSpace(filter.Query)
	if q != "" {
		if parsedID, parseErr := uuid.Parse(q); parseErr == nil {
			clauses = append(clauses, fmt.Sprintf("(%s.name ILIKE $%d ESCAPE '\\' OR %s.id = $%d)", spec.alias, argIdx, spec.alias, argIdx+1))
			args = append(args, "%"+escapeLikePattern(q)+"%", parsedID)
			argIdx += 2
		} else {
			clauses = append(clauses, fmt.Sprintf("%s ILIKE $%d ESCAPE '\\'", spec.nameExpr, argIdx))
			args = append(args, "%"+escapeLikePattern(q)+"%")
			argIdx++
		}
	}

	whereSQL := "WHERE " + strings.Join(clauses, " AND ")

	var total int64
	countQuery := fmt.Sprintf("SELECT COUNT(*) %s %s", spec.fromClause, whereSQL)
	if err := r.pool.QueryRow(ctx, countQuery, args...).Scan(&total); err != nil {
		return nil, 0, fmt.Errorf("failed to count trash %s: %w", entity, err)
	}

	listArgs := append(args, filter.Limit, filter.Offset)
	listQuery := fmt.Sprintf(`
		SELECT %s
		%s
		%s
		ORDER BY %s.deleted_at DESC, %s.id DESC
		LIMIT $%d OFFSET $%d
	`, spec.selectCols, spec.fromClause, whereSQL, spec.alias, spec.alias, argIdx, argIdx+1)

	rows, err := r.pool.Query(ctx, listQuery, listArgs...)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to list trash %s: %w", entity, err)
	}
	defer rows.Close()

	items := make([]domain.TrashItem, 0)
	for rows.Next() {
		var item domain.TrashItem
		item.Entity = entity
		if err := rows.Scan(
			&item.ID,
			&item.Name,
			&item.ItemType,
			&item.Method,
			&item.ParentID,
			&item.ParentType,
			&item.ParentName,
			&item.ParentDeleted,
			&item.ScopeType,
			&item.ScopeName,
			&item.DeletedAt,
			&item.DeletedBy,
			&item.DeletedByName,
			&item.DeletedByEmail,
			&item.DeletedByInactive,
		); err != nil {
			return nil, 0, fmt.Errorf("failed to scan trash %s row: %w", entity, err)
		}
		item.EligibleByPolicy = item.DeletedAt.Before(filter.PolicyCutoff)
		item.EligibleByFloor = item.DeletedAt.Before(filter.FloorCutoff)
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, fmt.Errorf("failed reading trash %s rows: %w", entity, err)
	}

	return items, total, nil
}
