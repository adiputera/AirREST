package postgres

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// IsRetryableTxError reports whether err is a PostgreSQL deadlock (40P01) or serialization failure (40001).
func IsRetryableTxError(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && (pgErr.Code == "40P01" || pgErr.Code == "40001")
}

// ExecTxWithRetry runs fn inside a transaction and retries transient PostgreSQL deadlock/serialization errors.
func ExecTxWithRetry(ctx context.Context, pool *pgxpool.Pool, initialBackoff time.Duration, fn func(pgx.Tx) error) error {
	const maxAttempts = 3
	for attempt := 0; attempt < maxAttempts; attempt++ {
		tx, err := pool.Begin(ctx)
		if err != nil {
			return fmt.Errorf("failed to begin transaction: %w", err)
		}

		err = fn(tx)
		if err == nil {
			err = tx.Commit(ctx)
		} else {
			_ = tx.Rollback(ctx)
		}
		if err == nil {
			return nil
		}

		if IsRetryableTxError(err) && attempt < maxAttempts-1 {
			if initialBackoff <= 0 {
				if ctx.Err() != nil {
					return ctx.Err()
				}
				continue
			}
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(time.Duration(attempt+1) * initialBackoff):
				continue
			}
		}
		return err
	}
	return nil
}

// ScopeAuthErrors customizes domain errors returned by AuthorizeScopeInTx.
type ScopeAuthErrors struct {
	InvalidScopeErr    error
	NotFoundErr        error
	ProjectNotFoundErr error // optional override when projectID is missing; falls back to NotFoundErr
	ForbiddenErr       error
}

// AuthorizeScopeInTx locks and authorizes a workspace or project strictly on the transaction connection.
func AuthorizeScopeInTx(
	ctx context.Context,
	tx pgx.Tx,
	user *domain.User,
	workspaceID, projectID *uuid.UUID,
	requireWrite bool,
	requiredPermission string,
	errs ScopeAuthErrors,
) (domain.ProjectRole, error) {
	if (workspaceID == nil) == (projectID == nil) {
		return "", errs.InvalidScopeErr
	}
	if workspaceID != nil {
		var ownerID uuid.UUID
		err := tx.QueryRow(ctx, `SELECT owner_id FROM workspaces WHERE id = $1 AND deleted_at IS NULL FOR SHARE`, *workspaceID).Scan(&ownerID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return "", errs.NotFoundErr
			}
			return "", err
		}
		if !user.HasCapability(domain.CapWorkspaceBypass) && ownerID != user.ID {
			return "", errs.ForbiddenErr
		}
		return domain.ProjectRoleAdmin, nil
	}

	var teamID uuid.UUID
	err := tx.QueryRow(ctx, `
		SELECT p.team_id
		FROM projects p
		JOIN teams t ON t.id = p.team_id
		WHERE p.id = $1 AND p.deleted_at IS NULL AND t.deleted_at IS NULL
		FOR SHARE OF p
	`, *projectID).Scan(&teamID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			if errs.ProjectNotFoundErr != nil {
				return "", errs.ProjectNotFoundErr
			}
			return "", errs.NotFoundErr
		}
		return "", err
	}
	if user.HasCapability(domain.CapWorkspaceBypass) {
		return domain.ProjectRoleAdmin, nil
	}

	var teamRole string
	err = tx.QueryRow(ctx, `SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2 FOR SHARE`, teamID, user.ID).Scan(&teamRole)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", errs.ForbiddenErr
		}
		return "", err
	}
	if teamRole == "admin" {
		return domain.ProjectRoleAdmin, nil
	}

	var role domain.ProjectRole
	err = tx.QueryRow(ctx, `SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2 FOR SHARE`, *projectID, user.ID).Scan(&role)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", errs.ForbiddenErr
		}
		return "", err
	}
	if requireWrite && !domain.HasPermission(domain.GetPermissionsForRole(role), requiredPermission) {
		return "", errs.ForbiddenErr
	}
	return role, nil
}
