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
	ErrCredentialsChanged = errors.New("credentials changed; sign in again")
	ErrUserNotFound       = errors.New("user not found")
	ErrUserAlreadyExists  = errors.New("user with this email already exists")
	ErrUserAlreadyActive  = errors.New("user account is already active")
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
	whereClause := "WHERE u.deleted_at IS NULL"
	orderClause := "ORDER BY u.created_at DESC"
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "inactive":
		whereClause = "WHERE u.deleted_at IS NOT NULL"
		orderClause = "ORDER BY u.deleted_at DESC, u.created_at DESC"
	case "all":
		whereClause = ""
		orderClause = "ORDER BY (u.deleted_at IS NOT NULL) ASC, u.created_at DESC"
	}

	query := fmt.Sprintf(`
		SELECT u.id, u.email, u.password_hash, u.name, u.avatar_url, u.role,
		       u.created_by, u.last_modified_by, u.created_at, u.updated_at, u.token_version,
		       u.deleted_at, u.deleted_by, du.name, du.email
		FROM users u
		LEFT JOIN users du ON du.id = u.deleted_by
		%s
		%s
	`, whereClause, orderClause)
	rows, err := r.pool.Query(ctx, query)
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

// SearchUsers searches active users by email or name (limit bounded to max 50).
func (r *UserRepository) SearchUsers(ctx context.Context, queryStr string, limit int) ([]*domain.User, error) {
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
		return []*domain.User{}, nil
	}
	escaped := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(trimmed)
	query := `
		SELECT id, email, password_hash, name, avatar_url, role, created_by, last_modified_by, created_at, updated_at, token_version
		FROM users
		WHERE deleted_at IS NULL AND (email ILIKE '%' || $1 || '%' ESCAPE '\' OR name ILIKE '%' || $1 || '%' ESCAPE '\')
		ORDER BY name ASC, email ASC
		LIMIT $2
	`
	rows, err := r.pool.Query(ctx, query, escaped, limit)
	if err != nil {
		return nil, fmt.Errorf("failed to search users: %w", err)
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
		)
		if err != nil {
			return nil, fmt.Errorf("failed to scan user: %w", err)
		}
		u.Role = domain.SystemRole(roleStr)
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
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("failed to begin transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	if _, err := tx.Exec(ctx, `DELETE FROM team_members WHERE user_id = $1`, targetUserID); err != nil {
		return fmt.Errorf("failed to remove team memberships: %w", err)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM project_members WHERE user_id = $1`, targetUserID); err != nil {
		return fmt.Errorf("failed to remove project memberships: %w", err)
	}

	now := time.Now().UTC()
	res, err := tx.Exec(ctx, `
		UPDATE users
		SET deleted_at = $1, deleted_by = $2, last_modified_by = $2, updated_at = $1, token_version = token_version + 1
		WHERE id = $3 AND deleted_at IS NULL
	`, now, actorID, targetUserID)
	if err != nil {
		return fmt.Errorf("failed to deactivate user: %w", err)
	}
	if res.RowsAffected() == 0 {
		return ErrUserNotFound
	}

	return tx.Commit(ctx)
}

// Reactivate restores a soft-deleted user and ensures they have a default personal workspace.
func (r *UserRepository) Reactivate(ctx context.Context, targetUserID, actorID uuid.UUID, defaultWorkspaceName string) (*domain.User, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("failed to begin reactivation transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	var existingDeletedAt *time.Time
	err = tx.QueryRow(ctx, `SELECT deleted_at FROM users WHERE id = $1 FOR UPDATE`, targetUserID).Scan(&existingDeletedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrUserNotFound
		}
		return nil, fmt.Errorf("failed to inspect user for reactivation: %w", err)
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
