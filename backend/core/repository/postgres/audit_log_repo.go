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

	_, err := r.pool.Exec(ctx, `
		INSERT INTO security_audit_logs (
			id, occurred_at, actor_id, actor_email, actor_role,
			action, target_type, target_id, scope_team_id, scope_project_id, metadata
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
	`,
		entry.ID,
		entry.OccurredAt.UTC(),
		entry.ActorID,
		entry.ActorEmail,
		entry.ActorRole,
		entry.Action,
		entry.TargetType,
		entry.TargetID,
		entry.ScopeTeamID,
		entry.ScopeProjectID,
		string(meta),
	)
	if err != nil {
		return fmt.Errorf("failed to record security audit log: %w", err)
	}
	return nil
}

// List returns security audit log entries ordered newest-first.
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
		conditions = append(conditions, fmt.Sprintf("action = $%d", argIdx))
		args = append(args, action)
		argIdx++
	}
	if targetType := strings.TrimSpace(filter.TargetType); targetType != "" {
		conditions = append(conditions, fmt.Sprintf("target_type = $%d", argIdx))
		args = append(args, targetType)
		argIdx++
	}
	if filter.ActorID != nil {
		conditions = append(conditions, fmt.Sprintf("actor_id = $%d", argIdx))
		args = append(args, *filter.ActorID)
		argIdx++
	}
	if filter.TargetID != nil {
		conditions = append(conditions, fmt.Sprintf("target_id = $%d", argIdx))
		args = append(args, *filter.TargetID)
		argIdx++
	}
	if filter.TeamID != nil {
		conditions = append(conditions, fmt.Sprintf("scope_team_id = $%d", argIdx))
		args = append(args, *filter.TeamID)
		argIdx++
	}
	if filter.ProjectID != nil {
		conditions = append(conditions, fmt.Sprintf("scope_project_id = $%d", argIdx))
		args = append(args, *filter.ProjectID)
		argIdx++
	}
	if filter.Before != nil {
		conditions = append(conditions, fmt.Sprintf("occurred_at < $%d", argIdx))
		args = append(args, filter.Before.UTC())
		argIdx++
	}

	whereSQL := ""
	if len(conditions) > 0 {
		whereSQL = "WHERE " + strings.Join(conditions, " AND ")
	}
	args = append(args, limit)

	query := fmt.Sprintf(`
		SELECT id, occurred_at, actor_id, actor_email, actor_role,
		       action, target_type, target_id, scope_team_id, scope_project_id, metadata
		FROM security_audit_logs
		%s
		ORDER BY occurred_at DESC, id DESC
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
		if err := rows.Scan(
			&item.ID,
			&item.OccurredAt,
			&item.ActorID,
			&item.ActorEmail,
			&item.ActorRole,
			&item.Action,
			&item.TargetType,
			&item.TargetID,
			&item.ScopeTeamID,
			&item.ScopeProjectID,
			&item.Metadata,
		); err != nil {
			return nil, fmt.Errorf("failed to scan security audit log: %w", err)
		}
		logs = append(logs, &item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed to iterate security audit logs: %w", err)
	}
	return logs, nil
}
