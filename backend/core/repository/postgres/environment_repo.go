package postgres

import (
	"context"
	"errors"
	"fmt"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrEnvironmentNotFound = errors.New("environment not found")
)

type EnvironmentRepository struct {
	pool *pgxpool.Pool
}

func NewEnvironmentRepository(pool *pgxpool.Pool) *EnvironmentRepository {
	return &EnvironmentRepository{pool: pool}
}

func (r *EnvironmentRepository) Create(ctx context.Context, env *domain.Environment) error {
	if env.CreatedBy == nil && env.LastModifiedBy != nil {
		id := *env.LastModifiedBy
		env.CreatedBy = &id
	}
	query := `
		INSERT INTO environments (id, workspace_id, project_id, name, variables, min_role, version, created_by, last_modified_by, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $8, clock_timestamp(), clock_timestamp())
		RETURNING created_at, updated_at
	`
	if env.ID == uuid.Nil {
		env.ID = uuid.New()
	}
	if env.MinRole == "" {
		env.MinRole = domain.ProjectRoleReader
	}
	env.Version = 1

	err := r.pool.QueryRow(ctx, query, env.ID, env.WorkspaceID, env.ProjectID, env.Name, env.Variables, env.MinRole, env.CreatedBy, env.LastModifiedBy).Scan(&env.CreatedAt, &env.UpdatedAt)
	if err != nil {
		return fmt.Errorf("failed to create environment: %w", err)
	}
	env.CreatedAt = env.CreatedAt.UTC()
	env.UpdatedAt = env.UpdatedAt.UTC()
	return nil
}

func (r *EnvironmentRepository) GetByID(ctx context.Context, id uuid.UUID) (*domain.Environment, error) {
	query := fmt.Sprintf(`
		SELECT e.id, e.workspace_id, e.project_id, e.name, e.variables, e.min_role, e.version,
		       e.created_by, e.last_modified_by, e.created_at, e.updated_at, e.deleted_at, e.deleted_by,
		       %s
		FROM environments e
		%s
		WHERE e.id = $1
	`, actorJoinSelectSQL, actorUsersJoinSQL("e"))
	var env domain.Environment
	err := r.pool.QueryRow(ctx, query, id).Scan(
		&env.ID, &env.WorkspaceID, &env.ProjectID, &env.Name, &env.Variables, &env.MinRole,
		&env.Version, &env.CreatedBy, &env.LastModifiedBy, &env.CreatedAt, &env.UpdatedAt, &env.DeletedAt, &env.DeletedBy,
		&env.CreatedByName, &env.CreatedByEmail, &env.CreatedByInactive,
		&env.LastModifiedByName, &env.LastModifiedByEmail, &env.LastModifiedByInactive,
		&env.DeletedByName, &env.DeletedByEmail, &env.DeletedByInactive,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrEnvironmentNotFound
		}
		return nil, fmt.Errorf("failed to get environment: %w", err)
	}
	return &env, nil
}

func (r *EnvironmentRepository) List(ctx context.Context, workspaceID, projectID *uuid.UUID) ([]*domain.Environment, error) {
	var query string
	var rows pgx.Rows
	var err error

	if workspaceID != nil {
		query = fmt.Sprintf(`
			SELECT e.id, e.workspace_id, e.project_id, e.name, e.variables, e.min_role, e.version,
			       e.created_by, e.last_modified_by, e.created_at, e.updated_at, e.deleted_at, e.deleted_by,
			       %s
			FROM environments e
			%s
			WHERE e.workspace_id = $1 AND e.deleted_at IS NULL
			ORDER BY e.created_at ASC
		`, actorJoinSelectSQL, actorUsersJoinSQL("e"))
		rows, err = r.pool.Query(ctx, query, *workspaceID)
	} else if projectID != nil {
		query = fmt.Sprintf(`
			SELECT e.id, e.workspace_id, e.project_id, e.name, e.variables, e.min_role, e.version,
			       e.created_by, e.last_modified_by, e.created_at, e.updated_at, e.deleted_at, e.deleted_by,
			       %s
			FROM environments e
			%s
			WHERE e.project_id = $1 AND e.deleted_at IS NULL
			ORDER BY e.created_at ASC
		`, actorJoinSelectSQL, actorUsersJoinSQL("e"))
		rows, err = r.pool.Query(ctx, query, *projectID)
	} else {
		return nil, errors.New("must specify workspace_id or project_id")
	}

	if err != nil {
		return nil, fmt.Errorf("failed to list environments: %w", err)
	}
	defer rows.Close()

	envs := make([]*domain.Environment, 0)
	for rows.Next() {
		var env domain.Environment
		if err := rows.Scan(
			&env.ID, &env.WorkspaceID, &env.ProjectID, &env.Name, &env.Variables, &env.MinRole,
			&env.Version, &env.CreatedBy, &env.LastModifiedBy, &env.CreatedAt, &env.UpdatedAt, &env.DeletedAt, &env.DeletedBy,
			&env.CreatedByName, &env.CreatedByEmail, &env.CreatedByInactive,
			&env.LastModifiedByName, &env.LastModifiedByEmail, &env.LastModifiedByInactive,
			&env.DeletedByName, &env.DeletedByEmail, &env.DeletedByInactive,
		); err != nil {
			return nil, fmt.Errorf("failed to scan environment: %w", err)
		}
		envs = append(envs, &env)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed to iterate environments: %w", err)
	}
	return envs, nil
}

func (r *EnvironmentRepository) Update(ctx context.Context, env *domain.Environment, baseVersion int64) error {
	query := `
		UPDATE environments
		SET name = $1, variables = $2, min_role = $3, version = version + 1, last_modified_by = $4, updated_at = clock_timestamp()
		WHERE id = $5 AND version = $6 AND deleted_at IS NULL
		RETURNING updated_at
	`
	if env.MinRole == "" {
		env.MinRole = domain.ProjectRoleReader
	}
	err := r.pool.QueryRow(ctx, query, env.Name, env.Variables, env.MinRole, env.LastModifiedBy, env.ID, baseVersion).Scan(&env.UpdatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrVersionConflict
		}
		return fmt.Errorf("failed to update environment: %w", err)
	}
	env.Version = baseVersion + 1
	env.UpdatedAt = env.UpdatedAt.UTC()
	return nil
}

func (r *EnvironmentRepository) SoftDelete(ctx context.Context, id uuid.UUID, modifiedBy uuid.UUID) error {
	query := `
		UPDATE environments
		SET deleted_at = clock_timestamp(), deleted_by = $1, updated_at = clock_timestamp(), last_modified_by = $1, version = version + 1
		WHERE id = $2 AND deleted_at IS NULL
	`
	result, err := r.pool.Exec(ctx, query, modifiedBy, id)
	if err != nil {
		return fmt.Errorf("failed to soft delete environment: %w", err)
	}
	if result.RowsAffected() == 0 {
		return ErrEnvironmentNotFound
	}
	return nil
}
