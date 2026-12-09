package postgres

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// AuditLogFilter constrains queries against security_audit_logs.
type AuditLogFilter struct {
	Action     string
	TargetType string
	ActorID    *uuid.UUID
	TargetID   *uuid.UUID
	TeamID     *uuid.UUID
	ProjectID  *uuid.UUID
	Before     *time.Time
	Limit      int
}

// AuditLogRepository persists and queries append-only security audit events.
type AuditLogRepository struct {
	pool *pgxpool.Pool
}

// NewAuditLogRepository creates an AuditLogRepository backed by pool.
func NewAuditLogRepository(pool *pgxpool.Pool) *AuditLogRepository {
	return &AuditLogRepository{pool: pool}
}

// Record inserts an immutable audit log entry.
func (r *AuditLogRepository) Record(ctx context.Context, entry *domain.SecurityAuditLog) error {
	if r == nil || r.pool == nil || entry == nil {
		return nil
	}
	if entry.ID == uuid.Nil {
		entry.ID = uuid.New()
	}
	if entry.OccurredAt.IsZero() {
		entry.OccurredAt = time.Now().UTC()
	}
	meta := entry.Metadata
	if len(meta) == 0 {
		meta = json.RawMessage(`{}`)
	}

	var scopeTeamID, scopeProjectID *uuid.UUID
	if entry.Scope.Team != nil {
		id := entry.Scope.Team.ID
		scopeTeamID = &id
	}
	if entry.Scope.Project != nil {
		id := entry.Scope.Project.ID
		scopeProjectID = &id
	}

	_, err := r.pool.Exec(ctx, `
		INSERT INTO security_audit_logs (
			id, occurred_at, actor_id, actor_email, actor_role,
			action, target_type, target_id, scope_team_id, scope_project_id, metadata
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
	`,
		entry.ID,
		entry.OccurredAt.UTC(),
		entry.Actor.ID,
		entry.Actor.Email,
		entry.Actor.Role,
		entry.Action,
		entry.Target.Type,
		entry.Target.ID,
		scopeTeamID,
		scopeProjectID,
		string(meta),
	)
	if err != nil {
		return fmt.Errorf("failed to record security audit log: %w", err)
	}
	return nil
}

// List returns security audit log entries ordered newest-first with resolved actor, target, and scope names.
func (r *AuditLogRepository) List(ctx context.Context, filter AuditLogFilter) ([]*domain.SecurityAuditLog, error) {
	if r == nil || r.pool == nil {
		return []*domain.SecurityAuditLog{}, nil
	}
	limit := filter.Limit
	if limit <= 0 {
		limit = 50
	}
	if limit > 200 {
		limit = 200
	}

	var conditions []string
	var args []any
	argIdx := 1

	if action := strings.TrimSpace(filter.Action); action != "" {
		conditions = append(conditions, fmt.Sprintf("sal.action = $%d", argIdx))
		args = append(args, action)
		argIdx++
	}
	if targetType := strings.TrimSpace(filter.TargetType); targetType != "" {
		conditions = append(conditions, fmt.Sprintf("sal.target_type = $%d", argIdx))
		args = append(args, targetType)
		argIdx++
	}
	if filter.ActorID != nil {
		conditions = append(conditions, fmt.Sprintf("sal.actor_id = $%d", argIdx))
		args = append(args, *filter.ActorID)
		argIdx++
	}
	if filter.TargetID != nil {
		conditions = append(conditions, fmt.Sprintf("sal.target_id = $%d", argIdx))
		args = append(args, *filter.TargetID)
		argIdx++
	}
	if filter.TeamID != nil {
		conditions = append(conditions, fmt.Sprintf("sal.scope_team_id = $%d", argIdx))
		args = append(args, *filter.TeamID)
		argIdx++
	}
	if filter.ProjectID != nil {
		conditions = append(conditions, fmt.Sprintf("sal.scope_project_id = $%d", argIdx))
		args = append(args, *filter.ProjectID)
		argIdx++
	}
	if filter.Before != nil {
		conditions = append(conditions, fmt.Sprintf("sal.occurred_at < $%d", argIdx))
		args = append(args, filter.Before.UTC())
		argIdx++
	}

	whereSQL := ""
	if len(conditions) > 0 {
		whereSQL = "WHERE " + strings.Join(conditions, " AND ")
	}
	args = append(args, limit)

	query := fmt.Sprintf(`
		SELECT
			sal.id,
			sal.occurred_at,
			sal.actor_id,
			COALESCE(NULLIF(sal.actor_email, ''), au.email, '') AS actor_email,
			NULLIF(au.name, '') AS actor_name,
			sal.actor_role,
			(au.id IS NOT NULL AND au.deleted_at IS NOT NULL) AS actor_inactive,
			sal.action,
			sal.target_type,
			sal.target_id,
			CASE
				WHEN sal.target_type IN ('user', 'team_member', 'project_member') THEN NULLIF(tu.name, '')
				WHEN sal.target_type = 'team' THEN COALESCE(NULLIF(tt.name, ''), NULLIF(sal.metadata->>'name', ''))
				WHEN sal.target_type = 'project' THEN COALESCE(NULLIF(tp.name, ''), NULLIF(sal.metadata->>'name', ''))
				WHEN sal.target_type = 'collection' THEN COALESCE(NULLIF(tc.name, ''), NULLIF(sal.metadata->>'name', ''))
				WHEN sal.target_type = 'environment' THEN COALESCE(NULLIF(te.name, ''), NULLIF(sal.metadata->>'name', ''))
				ELSE NULL
			END AS target_name,
			CASE
				WHEN sal.target_type IN ('user', 'team_member', 'project_member') THEN COALESCE(NULLIF(tu.email, ''), NULLIF(sal.metadata->>'target_email', ''), NULLIF(sal.metadata->>'email', ''))
				ELSE NULL
			END AS target_email,
			CASE
				WHEN sal.target_type IN ('user', 'team_member', 'project_member') THEN (tu.id IS NOT NULL AND tu.deleted_at IS NOT NULL)
				WHEN sal.target_type = 'team' THEN (tt.id IS NOT NULL AND tt.deleted_at IS NOT NULL)
				WHEN sal.target_type = 'project' THEN (tp.id IS NOT NULL AND tp.deleted_at IS NOT NULL)
				WHEN sal.target_type = 'collection' THEN (tc.id IS NOT NULL AND tc.deleted_at IS NOT NULL)
				WHEN sal.target_type = 'environment' THEN (te.id IS NOT NULL AND te.deleted_at IS NOT NULL)
				ELSE FALSE
			END AS target_deleted,
			sal.scope_team_id,
			CASE
				WHEN sal.scope_team_id IS NOT NULL THEN COALESCE(
					NULLIF(st.name, ''),
					NULLIF(sal.metadata->>'team_name', ''),
					CASE WHEN sal.target_type = 'team' THEN NULLIF(sal.metadata->>'name', '') END
				)
				ELSE NULL
			END AS scope_team_name,
			(st.id IS NOT NULL AND st.deleted_at IS NOT NULL) AS scope_team_deleted,
			sal.scope_project_id,
			CASE
				WHEN sal.scope_project_id IS NOT NULL THEN COALESCE(
					NULLIF(sp.name, ''),
					NULLIF(sal.metadata->>'project_name', ''),
					CASE WHEN sal.target_type = 'project' THEN NULLIF(sal.metadata->>'name', '') END
				)
				ELSE NULL
			END AS scope_project_name,
			(sp.id IS NOT NULL AND sp.deleted_at IS NOT NULL) AS scope_project_deleted,
			sal.metadata
		FROM security_audit_logs sal
		LEFT JOIN users au ON au.id = sal.actor_id
		LEFT JOIN teams st ON st.id = sal.scope_team_id
		LEFT JOIN projects sp ON sp.id = sal.scope_project_id
		LEFT JOIN users tu ON sal.target_type IN ('user', 'team_member', 'project_member') AND tu.id = sal.target_id
		LEFT JOIN teams tt ON sal.target_type = 'team' AND tt.id = sal.target_id
		LEFT JOIN projects tp ON sal.target_type = 'project' AND tp.id = sal.target_id
		LEFT JOIN collections tc ON sal.target_type = 'collection' AND tc.id = sal.target_id
		LEFT JOIN environments te ON sal.target_type = 'environment' AND te.id = sal.target_id
		%s
		ORDER BY sal.occurred_at DESC, sal.id DESC
		LIMIT $%d
	`, whereSQL, argIdx)

	rows, err := r.pool.Query(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("failed to list security audit logs: %w", err)
	}
	defer rows.Close()

	logs := make([]*domain.SecurityAuditLog, 0)
	for rows.Next() {
		var item domain.SecurityAuditLog
		var scopeTeamID *uuid.UUID
		var scopeTeamName *string
		var scopeTeamDeleted bool
		var scopeProjectID *uuid.UUID
		var scopeProjectName *string
		var scopeProjectDeleted bool

		if err := rows.Scan(
			&item.ID,
			&item.OccurredAt,
			&item.Actor.ID,
			&item.Actor.Email,
			&item.Actor.Name,
			&item.Actor.Role,
			&item.Actor.Inactive,
			&item.Action,
			&item.Target.Type,
			&item.Target.ID,
			&item.Target.Name,
			&item.Target.Email,
			&item.Target.Deleted,
			&scopeTeamID,
			&scopeTeamName,
			&scopeTeamDeleted,
			&scopeProjectID,
			&scopeProjectName,
			&scopeProjectDeleted,
			&item.Metadata,
		); err != nil {
			return nil, fmt.Errorf("failed to scan security audit log: %w", err)
		}
		if scopeTeamID != nil {
			item.Scope.Team = &domain.AuditScopeRef{
				ID:      *scopeTeamID,
				Name:    scopeTeamName,
				Deleted: scopeTeamDeleted,
			}
		}
		if scopeProjectID != nil {
			item.Scope.Project = &domain.AuditScopeRef{
				ID:      *scopeProjectID,
				Name:    scopeProjectName,
				Deleted: scopeProjectDeleted,
			}
		}
		logs = append(logs, &item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed to iterate security audit logs: %w", err)
	}
	return logs, nil
}

// ListFilterOptions returns target types, actions, actors, teams, and projects that actually appear in security_audit_logs.
func (r *AuditLogRepository) ListFilterOptions(ctx context.Context) (*domain.AuditLogFilterOptions, error) {
	options := &domain.AuditLogFilterOptions{
		TargetTypes: make([]string, 0),
		Actions:     make([]string, 0),
		Actors:      make([]domain.AuditFilterActorOption, 0),
		Teams:       make([]domain.AuditFilterTeamOption, 0),
		Projects:    make([]domain.AuditFilterProjectOption, 0),
	}
	if r == nil || r.pool == nil {
		return options, nil
	}

	targetTypeRows, err := r.pool.Query(ctx, `
		SELECT DISTINCT target_type
		FROM security_audit_logs
		WHERE target_type <> ''
		ORDER BY target_type ASC
	`)
	if err != nil {
		return nil, fmt.Errorf("failed to list audit target type filter options: %w", err)
	}
	for targetTypeRows.Next() {
		var tt string
		if err := targetTypeRows.Scan(&tt); err != nil {
			targetTypeRows.Close()
			return nil, fmt.Errorf("failed to scan audit target type filter option: %w", err)
		}
		options.TargetTypes = append(options.TargetTypes, tt)
	}
	if err := targetTypeRows.Err(); err != nil {
		targetTypeRows.Close()
		return nil, fmt.Errorf("failed to iterate audit target type filter options: %w", err)
	}
	targetTypeRows.Close()

	actionRows, err := r.pool.Query(ctx, `
		SELECT DISTINCT action
		FROM security_audit_logs
		WHERE action <> ''
		ORDER BY action ASC
	`)
	if err != nil {
		return nil, fmt.Errorf("failed to list audit action filter options: %w", err)
	}
	for actionRows.Next() {
		var act string
		if err := actionRows.Scan(&act); err != nil {
			actionRows.Close()
			return nil, fmt.Errorf("failed to scan audit action filter option: %w", err)
		}
		options.Actions = append(options.Actions, act)
	}
	if err := actionRows.Err(); err != nil {
		actionRows.Close()
		return nil, fmt.Errorf("failed to iterate audit action filter options: %w", err)
	}
	actionRows.Close()

	actorRows, err := r.pool.Query(ctx, `
		SELECT id, email, name, role, inactive
		FROM (
			SELECT DISTINCT ON (sal.actor_id)
				sal.actor_id AS id,
				COALESCE(NULLIF(au.email, ''), NULLIF(sal.actor_email, ''), '') AS email,
				COALESCE(NULLIF(au.name, ''), '') AS name,
				COALESCE(NULLIF(au.role, ''), NULLIF(sal.actor_role, ''), '') AS role,
				(au.id IS NOT NULL AND au.deleted_at IS NOT NULL) AS inactive
			FROM security_audit_logs sal
			LEFT JOIN users au ON au.id = sal.actor_id
			WHERE sal.actor_id IS NOT NULL
			ORDER BY sal.actor_id, sal.occurred_at DESC, sal.id DESC
		) actors
		ORDER BY inactive ASC, LOWER(COALESCE(NULLIF(TRIM(name), ''), email)) ASC, LOWER(email) ASC
	`)
	if err != nil {
		return nil, fmt.Errorf("failed to list audit actor filter options: %w", err)
	}
	for actorRows.Next() {
		var opt domain.AuditFilterActorOption
		if err := actorRows.Scan(&opt.ID, &opt.Email, &opt.Name, &opt.Role, &opt.Inactive); err != nil {
			actorRows.Close()
			return nil, fmt.Errorf("failed to scan audit actor filter option: %w", err)
		}
		options.Actors = append(options.Actors, opt)
	}
	if err := actorRows.Err(); err != nil {
		actorRows.Close()
		return nil, fmt.Errorf("failed to iterate audit actor filter options: %w", err)
	}
	actorRows.Close()

	teamRows, err := r.pool.Query(ctx, `
		SELECT id, name, deleted
		FROM (
			SELECT DISTINCT ON (sal.scope_team_id)
				sal.scope_team_id AS id,
				COALESCE(
					NULLIF(t.name, ''),
					NULLIF(sal.metadata->>'team_name', ''),
					CASE WHEN sal.target_type = 'team' THEN NULLIF(sal.metadata->>'name', '') END,
					LEFT(sal.scope_team_id::text, 8) || '…'
				) AS name,
				(t.id IS NOT NULL AND t.deleted_at IS NOT NULL) AS deleted
			FROM security_audit_logs sal
			LEFT JOIN teams t ON t.id = sal.scope_team_id
			WHERE sal.scope_team_id IS NOT NULL
			ORDER BY sal.scope_team_id,
				(NULLIF(sal.metadata->>'team_name', '') IS NULL AND NOT (sal.target_type = 'team' AND NULLIF(sal.metadata->>'name', '') IS NOT NULL)) ASC,
				sal.occurred_at DESC,
				sal.id DESC
		) teams
		ORDER BY deleted ASC, LOWER(name) ASC
	`)
	if err != nil {
		return nil, fmt.Errorf("failed to list audit team filter options: %w", err)
	}
	for teamRows.Next() {
		var opt domain.AuditFilterTeamOption
		if err := teamRows.Scan(&opt.ID, &opt.Name, &opt.Deleted); err != nil {
			teamRows.Close()
			return nil, fmt.Errorf("failed to scan audit team filter option: %w", err)
		}
		options.Teams = append(options.Teams, opt)
	}
	if err := teamRows.Err(); err != nil {
		teamRows.Close()
		return nil, fmt.Errorf("failed to iterate audit team filter options: %w", err)
	}
	teamRows.Close()

	projectRows, err := r.pool.Query(ctx, `
		SELECT id, team_id, name, deleted
		FROM (
			SELECT DISTINCT ON (sal.scope_project_id)
				sal.scope_project_id AS id,
				COALESCE(p.team_id, sal.scope_team_id) AS team_id,
				COALESCE(
					NULLIF(p.name, ''),
					NULLIF(sal.metadata->>'project_name', ''),
					CASE WHEN sal.target_type = 'project' THEN NULLIF(sal.metadata->>'name', '') END,
					LEFT(sal.scope_project_id::text, 8) || '…'
				) AS name,
				(p.id IS NOT NULL AND p.deleted_at IS NOT NULL) AS deleted
			FROM security_audit_logs sal
			LEFT JOIN projects p ON p.id = sal.scope_project_id
			WHERE sal.scope_project_id IS NOT NULL
			ORDER BY sal.scope_project_id,
				(NULLIF(sal.metadata->>'project_name', '') IS NULL AND NOT (sal.target_type = 'project' AND NULLIF(sal.metadata->>'name', '') IS NOT NULL)) ASC,
				sal.occurred_at DESC,
				sal.id DESC
		) projects
		ORDER BY deleted ASC, LOWER(name) ASC
	`)
	if err != nil {
		return nil, fmt.Errorf("failed to list audit project filter options: %w", err)
	}
	for projectRows.Next() {
		var opt domain.AuditFilterProjectOption
		if err := projectRows.Scan(&opt.ID, &opt.TeamID, &opt.Name, &opt.Deleted); err != nil {
			projectRows.Close()
			return nil, fmt.Errorf("failed to scan audit project filter option: %w", err)
		}
		options.Projects = append(options.Projects, opt)
	}
	if err := projectRows.Err(); err != nil {
		projectRows.Close()
		return nil, fmt.Errorf("failed to iterate audit project filter options: %w", err)
	}
	projectRows.Close()

	return options, nil
}
