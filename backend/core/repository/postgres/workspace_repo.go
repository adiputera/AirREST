package postgres

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrWorkspaceNotFound            = errors.New("workspace not found")
	ErrCannotDeleteDefaultWorkspace = errors.New("cannot delete default private workspace")
)

type WorkspaceRepository struct {
	pool *pgxpool.Pool
}

func NewWorkspaceRepository(pool *pgxpool.Pool) *WorkspaceRepository {
	return &WorkspaceRepository{pool: pool}
}

func (r *WorkspaceRepository) Create(ctx context.Context, ws *domain.Workspace) error {
	query := `
		INSERT INTO workspaces (id, owner_id, name, description, is_default, last_modified_by, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
	`
	if ws.ID == uuid.Nil {
		ws.ID = uuid.New()
	}
	if ws.LastModifiedBy == nil && ws.OwnerID != uuid.Nil {
		lm := ws.OwnerID
		ws.LastModifiedBy = &lm
	}
	now := time.Now().UTC()
	ws.CreatedAt = now
	ws.UpdatedAt = now

	_, err := r.pool.Exec(ctx, query, ws.ID, ws.OwnerID, ws.Name, ws.Description, ws.IsDefault, ws.LastModifiedBy, ws.CreatedAt, ws.UpdatedAt)
	if err != nil {
		return fmt.Errorf("failed to insert workspace: %w", err)
	}
	return nil
}

func (r *WorkspaceRepository) ListByOwner(ctx context.Context, ownerID uuid.UUID) ([]*domain.Workspace, error) {
	query := `
		SELECT id, owner_id, name, description, is_default, last_modified_by, created_at, updated_at, deleted_at, deleted_by
		FROM workspaces
		WHERE owner_id = $1 AND deleted_at IS NULL
		ORDER BY is_default DESC, created_at ASC
	`
	rows, err := r.pool.Query(ctx, query, ownerID)
	if err != nil {
		return nil, fmt.Errorf("failed to query workspaces: %w", err)
	}
	defer rows.Close()

	workspaces := make([]*domain.Workspace, 0)
	for rows.Next() {
		var ws domain.Workspace
		if err := rows.Scan(
			&ws.ID,
			&ws.OwnerID,
			&ws.Name,
			&ws.Description,
			&ws.IsDefault,
			&ws.LastModifiedBy,
			&ws.CreatedAt,
			&ws.UpdatedAt,
			&ws.DeletedAt,
			&ws.DeletedBy,
		); err != nil {
			return nil, fmt.Errorf("failed to scan workspace: %w", err)
		}
		workspaces = append(workspaces, &ws)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed to iterate workspaces: %w", err)
	}
	return workspaces, nil
}

func (r *WorkspaceRepository) GetByID(ctx context.Context, id uuid.UUID) (*domain.Workspace, error) {
	query := `
		SELECT id, owner_id, name, description, is_default, last_modified_by, created_at, updated_at, deleted_at, deleted_by
		FROM workspaces
		WHERE id = $1 AND deleted_at IS NULL
	`
	var ws domain.Workspace
	err := r.pool.QueryRow(ctx, query, id).Scan(
		&ws.ID,
		&ws.OwnerID,
		&ws.Name,
		&ws.Description,
		&ws.IsDefault,
		&ws.LastModifiedBy,
		&ws.CreatedAt,
		&ws.UpdatedAt,
		&ws.DeletedAt,
		&ws.DeletedBy,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrWorkspaceNotFound
		}
		return nil, fmt.Errorf("failed to query workspace by id: %w", err)
	}
	return &ws, nil
}

func (r *WorkspaceRepository) Update(ctx context.Context, ws *domain.Workspace) error {
	query := `
		UPDATE workspaces
		SET name = $1, description = $2, last_modified_by = $3, updated_at = $4
		WHERE id = $5 AND owner_id = $6 AND deleted_at IS NULL
	`
	ws.UpdatedAt = time.Now().UTC()
	result, err := r.pool.Exec(ctx, query, ws.Name, ws.Description, ws.LastModifiedBy, ws.UpdatedAt, ws.ID, ws.OwnerID)
	if err != nil {
		return fmt.Errorf("failed to update workspace: %w", err)
	}
	if result.RowsAffected() == 0 {
		return ErrWorkspaceNotFound
	}
	return nil
}

// Delete soft-deletes a non-default workspace and atomically cascades tombstones to
// active collections, collection items, and environments within that workspace.
func (r *WorkspaceRepository) Delete(ctx context.Context, id, actorID uuid.UUID) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("failed to begin workspace soft delete transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	var now time.Time
	if err := tx.QueryRow(ctx, `SELECT clock_timestamp()`).Scan(&now); err != nil {
		return fmt.Errorf("failed to read database timestamp: %w", err)
	}
	now = now.UTC()

	var actorPtr *uuid.UUID
	if actorID != uuid.Nil {
		actorPtr = &actorID
	}

	var isDefault bool
	err = tx.QueryRow(ctx, `
		SELECT is_default
		FROM workspaces
		WHERE id = $1 AND deleted_at IS NULL
		FOR UPDATE
	`, id).Scan(&isDefault)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrWorkspaceNotFound
	}
	if err != nil {
		return fmt.Errorf("failed to lock workspace for deletion: %w", err)
	}
	if isDefault {
		return ErrCannotDeleteDefaultWorkspace
	}

	result, err := tx.Exec(ctx, `
		UPDATE workspaces
		SET deleted_at = $1, deleted_by = $2, last_modified_by = $2, updated_at = $1
		WHERE id = $3 AND deleted_at IS NULL AND is_default = FALSE
	`, now, actorPtr, id)
	if err != nil {
		return fmt.Errorf("failed to soft delete workspace: %w", err)
	}
	if result.RowsAffected() == 0 {
		return ErrWorkspaceNotFound
	}

	// Lock collections before collection_items to match SoftDeleteCollection lock ordering.
	if _, err := tx.Exec(ctx, `
		UPDATE collections
		SET deleted_at = $1, deleted_by = $2, updated_at = $1, last_modified_by = $2, version = version + 1
		WHERE workspace_id = $3 AND deleted_at IS NULL
	`, now, actorPtr, id); err != nil {
		return fmt.Errorf("failed to cascade soft delete workspace collections: %w", err)
	}

	if _, err := tx.Exec(ctx, `
		UPDATE collection_items
		SET deleted_at = $1, deleted_by = $2, updated_at = $1, last_modified_by = $2, version = version + 1
		WHERE deleted_at IS NULL
		  AND collection_id IN (SELECT id FROM collections WHERE workspace_id = $3)
	`, now, actorPtr, id); err != nil {
		return fmt.Errorf("failed to cascade soft delete workspace collection items: %w", err)
	}

	if _, err := tx.Exec(ctx, `
		UPDATE environments
		SET deleted_at = $1, deleted_by = $2, updated_at = $1, last_modified_by = $2, version = version + 1
		WHERE workspace_id = $3 AND deleted_at IS NULL
	`, now, actorPtr, id); err != nil {
		return fmt.Errorf("failed to cascade soft delete workspace environments: %w", err)
	}

	return tx.Commit(ctx)
}
