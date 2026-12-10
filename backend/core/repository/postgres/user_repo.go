package postgres

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrCredentialsChanged  = errors.New("credentials changed; sign in again")
	ErrUserNotFound        = errors.New("user not found")
	ErrUserAlreadyExists   = errors.New("user with this email already exists")
	ErrUserAlreadyActive   = errors.New("user account is already active")
	ErrTargetRoleForbidden = errors.New("insufficient permissions for target user role")
)

type UserRepository struct {
	pool *pgxpool.Pool
}

func NewUserRepository(pool *pgxpool.Pool) *UserRepository {
	return &UserRepository{pool: pool}
}

// Create inserts a new user
func (r *UserRepository) Create(ctx context.Context, u *domain.User) error {
	query := `
		INSERT INTO users (id, email, password_hash, name, avatar_url, role, created_by, last_modified_by, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
	`
	if u.ID == uuid.Nil {
		u.ID = uuid.New()
	}
	if u.CreatedBy == nil {
		id := u.ID
		u.CreatedBy = &id
	}
	if u.LastModifiedBy == nil {
		id := *u.CreatedBy
		u.LastModifiedBy = &id
	}
	now := time.Now().UTC()
	u.CreatedAt = now
	u.UpdatedAt = now

	_, err := r.pool.Exec(ctx, query, u.ID, u.Email, u.PasswordHash, u.Name, u.AvatarURL, string(u.Role), u.CreatedBy, u.LastModifiedBy, u.CreatedAt, u.UpdatedAt)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return ErrUserAlreadyExists
		}
		return fmt.Errorf("failed to insert user: %w", err)
	}

	return nil
}

// CreateWithDefaultWorkspace atomically creates a user and their initial private workspace in one transaction.
func (r *UserRepository) CreateWithDefaultWorkspace(ctx context.Context, u *domain.User, workspaceName string) (*domain.Workspace, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("failed to begin user creation transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	if u.ID == uuid.Nil {
		u.ID = uuid.New()
	}
	if u.CreatedBy == nil {
		id := u.ID
		u.CreatedBy = &id
	}
	if u.LastModifiedBy == nil {
		id := *u.CreatedBy
		u.LastModifiedBy = &id
	}
	now := time.Now().UTC()
	u.CreatedAt = now
	u.UpdatedAt = now

	_, err = tx.Exec(ctx, `
		INSERT INTO users (id, email, password_hash, name, avatar_url, role, created_by, last_modified_by, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
	`, u.ID, u.Email, u.PasswordHash, u.Name, u.AvatarURL, string(u.Role), u.CreatedBy, u.LastModifiedBy, u.CreatedAt, u.UpdatedAt)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return nil, ErrUserAlreadyExists
		}
		return nil, fmt.Errorf("failed to insert user: %w", err)
	}

	ws := &domain.Workspace{
		ID:             uuid.New(),
		OwnerID:        u.ID,
		Name:           workspaceName,
		IsDefault:      true,
		LastModifiedBy: u.LastModifiedBy,
		CreatedAt:      now,
		UpdatedAt:      now,
	}
	if err := tx.QueryRow(ctx, `
		INSERT INTO workspaces (id, owner_id, name, is_default, last_modified_by, created_at, updated_at)
		VALUES ($1, $2, $3, TRUE, $4, $5, $6)
		RETURNING id, owner_id, name, description, is_default, last_modified_by, created_at, updated_at
	`, ws.ID, ws.OwnerID, ws.Name, ws.LastModifiedBy, now, now).Scan(
		&ws.ID, &ws.OwnerID, &ws.Name, &ws.Description, &ws.IsDefault, &ws.LastModifiedBy, &ws.CreatedAt, &ws.UpdatedAt,
	); err != nil {
		return nil, fmt.Errorf("failed to create default workspace: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("failed to commit user creation: %w", err)
	}
	return ws, nil
}

// GetByEmail retrieves an active user by email.
func (r *UserRepository) GetByEmail(ctx context.Context, email string) (*domain.User, error) {
	query := `
		SELECT id, email, password_hash, name, avatar_url, role, created_by, last_modified_by, created_at, updated_at, token_version
		FROM users
		WHERE email = $1 AND deleted_at IS NULL
	`
	var u domain.User
	var roleStr string
	err := r.pool.QueryRow(ctx, query, email).Scan(
		&u.ID,
		&u.Email,
		&u.PasswordHash,
		&u.Name,
		&u.AvatarURL,
		&roleStr,
		&u.CreatedBy,
		&u.LastModifiedBy,
		&u.CreatedAt,
		&u.UpdatedAt,
		&u.TokenVersion,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrUserNotFound
		}
		return nil, fmt.Errorf("failed to query user by email: %w", err)
	}
	u.Role = domain.SystemRole(roleStr)
	return &u, nil
}

// GetByID retrieves an active user by UUID.
func (r *UserRepository) GetByID(ctx context.Context, id uuid.UUID) (*domain.User, error) {
	query := `
		SELECT id, email, password_hash, name, avatar_url, role, created_by, last_modified_by, created_at, updated_at, token_version
		FROM users
		WHERE id = $1 AND deleted_at IS NULL
	`
	var u domain.User
	var roleStr string
	err := r.pool.QueryRow(ctx, query, id).Scan(
		&u.ID,
		&u.Email,
		&u.PasswordHash,
		&u.Name,
		&u.AvatarURL,
		&roleStr,
		&u.CreatedBy,
		&u.LastModifiedBy,
		&u.CreatedAt,
		&u.UpdatedAt,
		&u.TokenVersion,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrUserNotFound
		}
		return nil, fmt.Errorf("failed to query user by id: %w", err)
	}
	u.Role = domain.SystemRole(roleStr)
	return &u, nil
}

// GetByIDIncludeDeleted retrieves a user by UUID regardless of soft-delete status.
func (r *UserRepository) GetByIDIncludeDeleted(ctx context.Context, id uuid.UUID) (*domain.User, error) {
	query := `
		SELECT id, email, password_hash, name, avatar_url, role, created_by, last_modified_by, created_at, updated_at, token_version, deleted_at, deleted_by
		FROM users
		WHERE id = $1
	`
	var u domain.User
	var roleStr string
	err := r.pool.QueryRow(ctx, query, id).Scan(
		&u.ID,
		&u.Email,
		&u.PasswordHash,
		&u.Name,
		&u.AvatarURL,
		&roleStr,
		&u.CreatedBy,
		&u.LastModifiedBy,
		&u.CreatedAt,
		&u.UpdatedAt,
		&u.TokenVersion,
		&u.DeletedAt,
		&u.DeletedBy,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrUserNotFound
		}
		return nil, fmt.Errorf("failed to query user by id: %w", err)
	}
	u.Role = domain.SystemRole(roleStr)
	return &u, nil
}

// CountSuperadmins returns the number of active superadmin users in the system.
func (r *UserRepository) CountSuperadmins(ctx context.Context) (int, error) {
	query := `SELECT COUNT(*) FROM users WHERE role = 'superadmin' AND deleted_at IS NULL`
	var count int
	err := r.pool.QueryRow(ctx, query).Scan(&count)
	if err != nil {
		return 0, fmt.Errorf("failed to count superadmins: %w", err)
	}
	return count, nil
}

// ListAll returns all active users ordered by creation date.
func (r *UserRepository) ListAll(ctx context.Context) ([]*domain.User, error) {
	return r.ListByStatus(ctx, "active")
}

// ListByStatus returns users filtered by "active", "inactive", or "all".
func (r *UserRepository) ListByStatus(ctx context.Context, status string) ([]*domain.User, error) {
	return r.listUsersWithScope(ctx, status, nil)
}

// ListScopedForAdmin returns users visible to a team-scoped admin (self, users provisioned by self, and co-members of active teams).
func (r *UserRepository) ListScopedForAdmin(ctx context.Context, actorID uuid.UUID, status string) ([]*domain.User, error) {
	return r.listUsersWithScope(ctx, status, &actorID)
}

func (r *UserRepository) listUsersWithScope(ctx context.Context, status string, scopedActorID *uuid.UUID) ([]*domain.User, error) {
	var conditions []string
	orderClause := "ORDER BY u.created_at DESC"
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "inactive":
		conditions = append(conditions, "u.deleted_at IS NOT NULL")
		orderClause = "ORDER BY u.deleted_at DESC, u.created_at DESC"
	case "all":
		orderClause = "ORDER BY (u.deleted_at IS NOT NULL) ASC, u.created_at DESC"
	default:
		conditions = append(conditions, "u.deleted_at IS NULL")
	}

	var args []any
	if scopedActorID != nil {
		args = append(args, *scopedActorID)
		conditions = append(conditions, `(
			u.id = $1
			OR u.created_by = $1
			OR EXISTS (
				SELECT 1
				FROM team_members tm_actor
				JOIN team_members tm_target ON tm_target.team_id = tm_actor.team_id
				JOIN teams t ON t.id = tm_actor.team_id
				WHERE tm_actor.user_id = $1
				  AND tm_target.user_id = u.id
				  AND t.deleted_at IS NULL
			)
		)`)
	}

	whereClause := ""
	if len(conditions) > 0 {
		whereClause = "WHERE " + strings.Join(conditions, " AND ")
	}

	query := fmt.Sprintf(`
		SELECT u.id, u.email, u.password_hash, u.name, u.avatar_url, u.role,
		       u.created_by, u.last_modified_by, u.created_at, u.updated_at, u.token_version,
		       u.deleted_at, u.deleted_by, du.name, du.email,
		       u.last_login_at, u.last_token_refresh_at
		FROM users u
		LEFT JOIN users du ON du.id = u.deleted_by
		%s
		%s
	`, whereClause, orderClause)
	rows, err := r.pool.Query(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("failed to query users: %w", err)
	}
	defer rows.Close()

	users := make([]*domain.User, 0)
	for rows.Next() {
		var u domain.User
		var roleStr string
		err := rows.Scan(
			&u.ID,
			&u.Email,
			&u.PasswordHash,
			&u.Name,
			&u.AvatarURL,
			&roleStr,
			&u.CreatedBy,
			&u.LastModifiedBy,
			&u.CreatedAt,
			&u.UpdatedAt,
			&u.TokenVersion,
			&u.DeletedAt,
			&u.DeletedBy,
			&u.DeletedByName,
			&u.DeletedByEmail,
			&u.LastLoginAt,
			&u.LastTokenRefreshAt,
		)
		if err != nil {
			return nil, fmt.Errorf("failed to scan user: %w", err)
		}
		u.Role = domain.SystemRole(roleStr)
		users = append(users, &u)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed to iterate users: %w", err)
	}

	return users, nil
}

// CreateDefaultWorkspace creates the first private workspace for a user
func (r *UserRepository) CreateDefaultWorkspace(ctx context.Context, userID uuid.UUID, name string) (*domain.Workspace, error) {
	query := `
		INSERT INTO workspaces (id, owner_id, name, is_default, last_modified_by, created_at, updated_at)
		VALUES ($1, $2, $3, TRUE, $4, $5, $6)
		RETURNING id, owner_id, name, description, is_default, last_modified_by, created_at, updated_at
	`
	now := time.Now().UTC()
	wsID := uuid.New()
	var ws domain.Workspace
	err := r.pool.QueryRow(ctx, query, wsID, userID, name, userID, now, now).Scan(
		&ws.ID,
		&ws.OwnerID,
		&ws.Name,
		&ws.Description,
		&ws.IsDefault,
		&ws.LastModifiedBy,
		&ws.CreatedAt,
		&ws.UpdatedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("failed to create default workspace: %w", err)
	}
	return &ws, nil
}

// UpdateProfile updates the display name and avatar URL of an active user.
func (r *UserRepository) UpdateProfile(ctx context.Context, id uuid.UUID, name string, avatarURL *string) (*domain.User, error) {
	return r.UpdateProfileWithActor(ctx, id, id, name, avatarURL)
}

// UpdateProfileWithActor updates the display name and avatar URL of an active user while recording the actor.
func (r *UserRepository) UpdateProfileWithActor(ctx context.Context, id, actorID uuid.UUID, name string, avatarURL *string) (*domain.User, error) {
	query := `
		UPDATE users
		SET name = $1, avatar_url = $2, last_modified_by = $3, updated_at = $4
		WHERE id = $5 AND deleted_at IS NULL
		RETURNING id, email, password_hash, name, avatar_url, role, created_by, last_modified_by, created_at, updated_at, token_version
	`
	now := time.Now().UTC()
	var u domain.User
	var roleStr string
	err := r.pool.QueryRow(ctx, query, name, avatarURL, actorID, now, id).Scan(
		&u.ID,
		&u.Email,
		&u.PasswordHash,
		&u.Name,
		&u.AvatarURL,
		&roleStr,
		&u.CreatedBy,
		&u.LastModifiedBy,
		&u.CreatedAt,
		&u.UpdatedAt,
		&u.TokenVersion,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrUserNotFound
		}
		return nil, fmt.Errorf("failed to update user profile: %w", err)
	}
	u.Role = domain.SystemRole(roleStr)
	return &u, nil
}

// UpdateProfileForActor atomically checks target-role boundaries under FOR UPDATE before updating profile.
func (r *UserRepository) UpdateProfileForActor(ctx context.Context, targetID uuid.UUID, actor *domain.User, name string, avatarURL *string) (*domain.User, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("failed to begin profile update transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	var currentRoleStr string
	if err := tx.QueryRow(ctx, `SELECT role FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, targetID).Scan(&currentRoleStr); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrUserNotFound
		}
		return nil, fmt.Errorf("failed to inspect user role: %w", err)
	}
	if !domain.CanActorManageTargetRole(actor, domain.SystemRole(currentRoleStr)) {
		return nil, ErrTargetRoleForbidden
	}

	now := time.Now().UTC()
	var u domain.User
	var roleStr string
	err = tx.QueryRow(ctx, `
		UPDATE users
		SET name = $1, avatar_url = $2, last_modified_by = $3, updated_at = $4
		WHERE id = $5 AND deleted_at IS NULL
		RETURNING id, email, password_hash, name, avatar_url, role, created_by, last_modified_by, created_at, updated_at, token_version
	`, name, avatarURL, actor.ID, now, targetID).Scan(
		&u.ID, &u.Email, &u.PasswordHash, &u.Name, &u.AvatarURL,
		&roleStr, &u.CreatedBy, &u.LastModifiedBy, &u.CreatedAt, &u.UpdatedAt, &u.TokenVersion,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrUserNotFound
		}
		return nil, fmt.Errorf("failed to update user profile: %w", err)
	}
	u.Role = domain.SystemRole(roleStr)
	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("failed to commit profile update: %w", err)
	}
	return &u, nil
}

// UpdatePassword updates the hashed password of an active user.
func (r *UserRepository) UpdatePassword(ctx context.Context, id uuid.UUID, newPasswordHash string, expectedVersion *int64) error {
	return r.UpdatePasswordWithActor(ctx, id, id, newPasswordHash, expectedVersion)
}

// UpdatePasswordWithActor updates the hashed password of an active user while recording the actor.
func (r *UserRepository) UpdatePasswordWithActor(ctx context.Context, id, actorID uuid.UUID, newPasswordHash string, expectedVersion *int64) error {
	query := `
		UPDATE users
		SET password_hash = $1, last_modified_by = $2, updated_at = $3, token_version = token_version + 1
		WHERE id = $4 AND deleted_at IS NULL AND ($5::bigint IS NULL OR token_version = $5)
	`
	now := time.Now().UTC()
	result, err := r.pool.Exec(ctx, query, newPasswordHash, actorID, now, id, expectedVersion)
	if err != nil {
		return fmt.Errorf("failed to update user password: %w", err)
	}
	if result.RowsAffected() == 0 {
		if expectedVersion == nil {
			return ErrUserNotFound
		}
		return ErrCredentialsChanged
	}
	return nil
}

// ResetPasswordForActor atomically checks target-role boundaries under FOR UPDATE and revokes target sessions.
func (r *UserRepository) ResetPasswordForActor(ctx context.Context, targetID uuid.UUID, actor *domain.User, newPasswordHash string) (domain.SystemRole, string, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return "", "", fmt.Errorf("failed to begin password reset transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	var currentRoleStr, targetEmail string
	if err := tx.QueryRow(ctx, `SELECT role, email FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, targetID).Scan(&currentRoleStr, &targetEmail); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", "", ErrUserNotFound
		}
		return "", "", fmt.Errorf("failed to inspect user role: %w", err)
	}
	targetRole := domain.SystemRole(currentRoleStr)
	if !domain.CanActorManageTargetRole(actor, targetRole) {
		return "", "", ErrTargetRoleForbidden
	}

	now := time.Now().UTC()
	res, err := tx.Exec(ctx, `
		UPDATE users
		SET password_hash = $1, last_modified_by = $2, updated_at = $3, token_version = token_version + 1
		WHERE id = $4 AND deleted_at IS NULL
	`, newPasswordHash, actor.ID, now, targetID)
	if err != nil {
		return "", "", fmt.Errorf("failed to reset user password: %w", err)
	}
	if res.RowsAffected() == 0 {
		return "", "", ErrUserNotFound
	}
	if err := tx.Commit(ctx); err != nil {
		return "", "", fmt.Errorf("failed to commit password reset: %w", err)
	}
	return targetRole, targetEmail, nil
}

// SearchUsers searches active non-superadmin users by email or name and returns minimal invite metadata.
func (r *UserRepository) SearchUsers(ctx context.Context, queryStr string, limit int) ([]*domain.UserSearchResult, error) {
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	trimmed := strings.TrimSpace(queryStr)
	nonWildcard := 0
	for _, ch := range trimmed {
		if ch != '%' && ch != '_' && ch != '\\' {
			nonWildcard++
		}
	}
	if nonWildcard < 2 {
		return []*domain.UserSearchResult{}, nil
	}
	escaped := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(trimmed)
	query := `
		SELECT id, email, name, avatar_url
		FROM users
		WHERE deleted_at IS NULL
		  AND role <> 'superadmin'
		  AND (email ILIKE '%' || $1 || '%' ESCAPE '\' OR name ILIKE '%' || $1 || '%' ESCAPE '\')
		ORDER BY name ASC, email ASC
		LIMIT $2
	`
	rows, err := r.pool.Query(ctx, query, escaped, limit)
	if err != nil {
		return nil, fmt.Errorf("failed to search users: %w", err)
	}
	defer rows.Close()

	users := make([]*domain.UserSearchResult, 0)
	for rows.Next() {
		var u domain.UserSearchResult
		if err := rows.Scan(&u.ID, &u.Email, &u.Name, &u.AvatarURL); err != nil {
			return nil, fmt.Errorf("failed to scan user: %w", err)
		}
		users = append(users, &u)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed to iterate searched users: %w", err)
	}
	return users, nil
}

// Delete soft-deletes a user, revokes active sessions and team/project memberships,
// and preserves personal workspaces and historical creator/modifier references.
func (r *UserRepository) Delete(ctx context.Context, targetUserID, actorID uuid.UUID) error {
	_, _, err := r.deleteInternal(ctx, targetUserID, actorID, nil)
	return err
}

// DeleteForActor atomically enforces target-role and last-superadmin guards under FOR UPDATE before soft-deleting.
func (r *UserRepository) DeleteForActor(ctx context.Context, targetUserID uuid.UUID, actor *domain.User) (domain.SystemRole, string, error) {
	return r.deleteInternal(ctx, targetUserID, actor.ID, actor)
}

func lockActiveSuperadminsCount(ctx context.Context, tx pgx.Tx) (int, error) {
	rows, err := tx.Query(ctx, `
		SELECT id FROM users
		WHERE role = 'superadmin' AND deleted_at IS NULL
		ORDER BY id ASC
		FOR UPDATE
	`)
	if err != nil {
		return 0, fmt.Errorf("failed to lock active superadmins: %w", err)
	}
	defer rows.Close()

	count := 0
	for rows.Next() {
		var id uuid.UUID
		if err := rows.Scan(&id); err != nil {
			return 0, fmt.Errorf("failed to scan active superadmin id: %w", err)
		}
		count++
	}
	if err := rows.Err(); err != nil {
		return 0, fmt.Errorf("failed to iterate active superadmins: %w", err)
	}
	return count, nil
}

func (r *UserRepository) deleteInternal(ctx context.Context, targetUserID, actorID uuid.UUID, actor *domain.User) (domain.SystemRole, string, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return "", "", fmt.Errorf("failed to begin transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	var initialRoleStr string
	if err := tx.QueryRow(ctx, `SELECT role FROM users WHERE id = $1 AND deleted_at IS NULL`, targetUserID).Scan(&initialRoleStr); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", "", ErrUserNotFound
		}
		return "", "", fmt.Errorf("failed to inspect user role: %w", err)
	}
	if domain.SystemRole(initialRoleStr) == domain.RoleSuperadmin {
		if _, err := lockActiveSuperadminsCount(ctx, tx); err != nil {
			return "", "", err
		}
	}

	var currentRoleStr, targetEmail string
	if err := tx.QueryRow(ctx, `SELECT role, email FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, targetUserID).Scan(&currentRoleStr, &targetEmail); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", "", ErrUserNotFound
		}
		return "", "", fmt.Errorf("failed to inspect user role: %w", err)
	}
	targetRole := domain.SystemRole(currentRoleStr)
	if actor != nil && !domain.CanActorManageTargetRole(actor, targetRole) {
		return "", "", ErrTargetRoleForbidden
	}
	if targetRole == domain.RoleSuperadmin {
		superCount, err := lockActiveSuperadminsCount(ctx, tx)
		if err != nil {
			return "", "", err
		}
		if superCount <= 1 {
			return "", "", ErrLastSuperadminProtected
		}
	}

	if _, err := tx.Exec(ctx, `DELETE FROM team_members WHERE user_id = $1`, targetUserID); err != nil {
		return "", "", fmt.Errorf("failed to remove team memberships: %w", err)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM project_members WHERE user_id = $1`, targetUserID); err != nil {
		return "", "", fmt.Errorf("failed to remove project memberships: %w", err)
	}

	now := time.Now().UTC()
	res, err := tx.Exec(ctx, `
		UPDATE users
		SET deleted_at = $1, deleted_by = $2, last_modified_by = $2, updated_at = $1, token_version = token_version + 1
		WHERE id = $3 AND deleted_at IS NULL
	`, now, actorID, targetUserID)
	if err != nil {
		return "", "", fmt.Errorf("failed to deactivate user: %w", err)
	}
	if res.RowsAffected() == 0 {
		return "", "", ErrUserNotFound
	}

	if err := tx.Commit(ctx); err != nil {
		return "", "", fmt.Errorf("failed to commit deactivation: %w", err)
	}
	return targetRole, targetEmail, nil
}

// Reactivate restores a soft-deleted user and ensures they have a default personal workspace.
func (r *UserRepository) Reactivate(ctx context.Context, targetUserID, actorID uuid.UUID, defaultWorkspaceName string) (*domain.User, error) {
	return r.reactivateInternal(ctx, targetUserID, actorID, nil, defaultWorkspaceName)
}

// ReactivateForActor atomically enforces target-role boundaries under FOR UPDATE before restoring a user.
func (r *UserRepository) ReactivateForActor(ctx context.Context, targetUserID uuid.UUID, actor *domain.User, defaultWorkspaceName string) (*domain.User, error) {
	return r.reactivateInternal(ctx, targetUserID, actor.ID, actor, defaultWorkspaceName)
}

func (r *UserRepository) reactivateInternal(ctx context.Context, targetUserID, actorID uuid.UUID, actor *domain.User, defaultWorkspaceName string) (*domain.User, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("failed to begin reactivation transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	var currentRoleStr string
	var existingDeletedAt *time.Time
	err = tx.QueryRow(ctx, `SELECT role, deleted_at FROM users WHERE id = $1 FOR UPDATE`, targetUserID).Scan(&currentRoleStr, &existingDeletedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrUserNotFound
		}
		return nil, fmt.Errorf("failed to inspect user for reactivation: %w", err)
	}
	if actor != nil && !domain.CanActorManageTargetRole(actor, domain.SystemRole(currentRoleStr)) {
		return nil, ErrTargetRoleForbidden
	}
	if existingDeletedAt == nil {
		return nil, ErrUserAlreadyActive
	}

	now := time.Now().UTC()
	var u domain.User
	var roleStr string
	err = tx.QueryRow(ctx, `
		UPDATE users
		SET deleted_at = NULL, deleted_by = NULL, last_modified_by = $1, updated_at = $2
		WHERE id = $3 AND deleted_at IS NOT NULL
		RETURNING id, email, password_hash, name, avatar_url, role, created_by, last_modified_by, created_at, updated_at, token_version
	`, actorID, now, targetUserID).Scan(
		&u.ID,
		&u.Email,
		&u.PasswordHash,
		&u.Name,
		&u.AvatarURL,
		&roleStr,
		&u.CreatedBy,
		&u.LastModifiedBy,
		&u.CreatedAt,
		&u.UpdatedAt,
		&u.TokenVersion,
	)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return nil, ErrUserAlreadyExists
		}
		return nil, fmt.Errorf("failed to reactivate user: %w", err)
	}
	u.Role = domain.SystemRole(roleStr)

	var wsCount int
	if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM workspaces WHERE owner_id = $1 AND deleted_at IS NULL`, targetUserID).Scan(&wsCount); err != nil {
		return nil, fmt.Errorf("failed to check user workspaces: %w", err)
	}
	if wsCount == 0 {
		if _, err := tx.Exec(ctx, `
			INSERT INTO workspaces (id, owner_id, name, is_default, last_modified_by, created_at, updated_at)
			VALUES ($1, $2, $3, TRUE, $4, $5, $6)
		`, uuid.New(), targetUserID, defaultWorkspaceName, actorID, now, now); err != nil {
			return nil, fmt.Errorf("failed to provision default workspace on reactivation: %w", err)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("failed to commit user reactivation: %w", err)
	}
	return &u, nil
}

// ErrLastSuperadminProtected indicates an attempt to demote or remove the last active superadmin.
var ErrLastSuperadminProtected = errors.New("cannot demote the last superadmin account")

// UpdateRoleWithActor updates an active user's system role atomically, increments token_version
// to revoke existing sessions when the role changes, and guards against demoting the last superadmin.
func (r *UserRepository) UpdateRoleWithActor(ctx context.Context, targetUserID, actorID uuid.UUID, newRole domain.SystemRole) (*domain.User, error) {
	u, _, err := r.updateRoleInternal(ctx, targetUserID, actorID, nil, newRole)
	return u, err
}

// UpdateRoleForActor atomically enforces actor target-role boundaries, last-superadmin guard, and session revocation.
func (r *UserRepository) UpdateRoleForActor(ctx context.Context, targetUserID uuid.UUID, actor *domain.User, newRole domain.SystemRole) (*domain.User, domain.SystemRole, error) {
	return r.updateRoleInternal(ctx, targetUserID, actor.ID, actor, newRole)
}

func (r *UserRepository) updateRoleInternal(ctx context.Context, targetUserID, actorID uuid.UUID, actor *domain.User, newRole domain.SystemRole) (*domain.User, domain.SystemRole, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, "", fmt.Errorf("failed to begin role update transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	var initialRoleStr string
	if err := tx.QueryRow(ctx, `SELECT role FROM users WHERE id = $1 AND deleted_at IS NULL`, targetUserID).Scan(&initialRoleStr); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, "", ErrUserNotFound
		}
		return nil, "", fmt.Errorf("failed to inspect user role: %w", err)
	}
	if domain.SystemRole(initialRoleStr) == domain.RoleSuperadmin && newRole != domain.RoleSuperadmin {
		if _, err := lockActiveSuperadminsCount(ctx, tx); err != nil {
			return nil, "", err
		}
	}

	var currentRoleStr string
	err = tx.QueryRow(ctx, `SELECT role FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, targetUserID).Scan(&currentRoleStr)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, "", ErrUserNotFound
		}
		return nil, "", fmt.Errorf("failed to inspect user role: %w", err)
	}

	currentRole := domain.SystemRole(currentRoleStr)
	if actor != nil {
		if !domain.CanActorManageTargetRole(actor, currentRole) || !domain.CanActorManageTargetRole(actor, newRole) {
			return nil, "", ErrTargetRoleForbidden
		}
	}
	if currentRole == domain.RoleSuperadmin && newRole != domain.RoleSuperadmin {
		superCount, err := lockActiveSuperadminsCount(ctx, tx)
		if err != nil {
			return nil, "", err
		}
		if superCount <= 1 {
			return nil, "", ErrLastSuperadminProtected
		}
	}

	var u domain.User
	var roleStr string
	if currentRole == newRole {
		err = tx.QueryRow(ctx, `
			SELECT id, email, password_hash, name, avatar_url, role, created_by, last_modified_by, created_at, updated_at, token_version
			FROM users
			WHERE id = $1 AND deleted_at IS NULL
		`, targetUserID).Scan(
			&u.ID, &u.Email, &u.PasswordHash, &u.Name, &u.AvatarURL,
			&roleStr, &u.CreatedBy, &u.LastModifiedBy, &u.CreatedAt, &u.UpdatedAt, &u.TokenVersion,
		)
	} else {
		now := time.Now().UTC()
		err = tx.QueryRow(ctx, `
			UPDATE users
			SET role = $1, last_modified_by = $2, updated_at = $3, token_version = token_version + 1
			WHERE id = $4 AND deleted_at IS NULL
			RETURNING id, email, password_hash, name, avatar_url, role, created_by, last_modified_by, created_at, updated_at, token_version
		`, string(newRole), actorID, now, targetUserID).Scan(
			&u.ID, &u.Email, &u.PasswordHash, &u.Name, &u.AvatarURL,
			&roleStr, &u.CreatedBy, &u.LastModifiedBy, &u.CreatedAt, &u.UpdatedAt, &u.TokenVersion,
		)
	}
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, "", ErrUserNotFound
		}
		return nil, "", fmt.Errorf("failed to update user role: %w", err)
	}
	u.Role = domain.SystemRole(roleStr)

	if err := tx.Commit(ctx); err != nil {
		return nil, "", fmt.Errorf("failed to commit role update: %w", err)
	}
	return &u, currentRole, nil
}

// TouchLastLogin records the user's latest credential login timestamp without modifying updated_at.
func (r *UserRepository) TouchLastLogin(ctx context.Context, userID uuid.UUID, at time.Time) error {
	return r.touchAuthTimestamp(ctx, "last_login_at", userID, at)
}

// TouchLastTokenRefresh records the user's latest token refresh timestamp without modifying updated_at.
func (r *UserRepository) TouchLastTokenRefresh(ctx context.Context, userID uuid.UUID, at time.Time) error {
	return r.touchAuthTimestamp(ctx, "last_token_refresh_at", userID, at)
}

func (r *UserRepository) touchAuthTimestamp(ctx context.Context, column string, userID uuid.UUID, at time.Time) error {
	var query string
	switch column {
	case "last_login_at":
		query = `UPDATE users SET last_login_at = $1 WHERE id = $2 AND deleted_at IS NULL`
	case "last_token_refresh_at":
		query = `UPDATE users SET last_token_refresh_at = $1 WHERE id = $2 AND deleted_at IS NULL`
	default:
		return fmt.Errorf("unsupported auth timestamp column: %s", column)
	}
	if _, err := r.pool.Exec(ctx, query, at.UTC(), userID); err != nil {
		return fmt.Errorf("failed to update %s: %w", column, err)
	}
	return nil
}
