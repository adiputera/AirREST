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
	ErrTeamNotFound           = errors.New("team not found")
	ErrTeamMemberNotFound     = errors.New("team member not found")
	ErrLastTeamAdminProtected = errors.New("cannot remove or demote the last team admin")
)

type TeamRepository struct {
	pool *pgxpool.Pool
}

func NewTeamRepository(pool *pgxpool.Pool) *TeamRepository {
	return &TeamRepository{pool: pool}
}

func (r *TeamRepository) Create(ctx context.Context, t *domain.Team) error {
	query := `
		INSERT INTO teams (id, name, description, created_by, last_modified_by, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
	`
	if t.ID == uuid.Nil {
		t.ID = uuid.New()
	}
	if t.LastModifiedBy == nil {
		lm := t.CreatedBy
		t.LastModifiedBy = &lm
	}
	now := time.Now().UTC()
	t.CreatedAt = now
	t.UpdatedAt = now

	_, err := r.pool.Exec(ctx, query, t.ID, t.Name, t.Description, t.CreatedBy, t.LastModifiedBy, t.CreatedAt, t.UpdatedAt)
	if err != nil {
		return fmt.Errorf("failed to create team: %w", err)
	}
	return nil
}

// CreateWithAdmin atomically creates a team and adds its initial admin member in one transaction.
func (r *TeamRepository) CreateWithAdmin(ctx context.Context, t *domain.Team, adminUserID uuid.UUID) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("failed to begin team creation transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	if t.ID == uuid.Nil {
		t.ID = uuid.New()
	}
	if t.LastModifiedBy == nil {
		lm := t.CreatedBy
		t.LastModifiedBy = &lm
	}
	now := time.Now().UTC()
	t.CreatedAt = now
	t.UpdatedAt = now

	if _, err := tx.Exec(ctx, `
		INSERT INTO teams (id, name, description, created_by, last_modified_by, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
	`, t.ID, t.Name, t.Description, t.CreatedBy, t.LastModifiedBy, t.CreatedAt, t.UpdatedAt); err != nil {
		return fmt.Errorf("failed to create team: %w", err)
	}

	if _, err := tx.Exec(ctx, `
		INSERT INTO team_members (id, team_id, user_id, role, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6)
		ON CONFLICT (team_id, user_id) DO UPDATE SET role = EXCLUDED.role, updated_at = EXCLUDED.updated_at
	`, uuid.New(), t.ID, adminUserID, string(domain.TeamRoleAdmin), now, now); err != nil {
		return fmt.Errorf("failed to add initial team admin: %w", err)
	}

	return tx.Commit(ctx)
}

const teamSelectColumnsSQL = `t.id, t.name, t.description, t.created_by, t.last_modified_by, t.created_at, t.updated_at, t.deleted_at, t.deleted_by`

func teamScanDestNullable(t *domain.Team, roleStr **string) []any {
	dest := []any{
		&t.ID, &t.Name, &t.Description, &t.CreatedBy, &t.LastModifiedBy, &t.CreatedAt, &t.UpdatedAt, &t.DeletedAt, &t.DeletedBy,
	}
	if roleStr != nil {
		dest = append(dest, roleStr)
	}
	return append(dest,
		&t.CreatedByName, &t.CreatedByEmail, &t.CreatedByInactive,
		&t.LastModifiedByName, &t.LastModifiedByEmail, &t.LastModifiedByInactive,
		&t.DeletedByName, &t.DeletedByEmail, &t.DeletedByInactive,
	)
}

func (r *TeamRepository) ListForUser(ctx context.Context, userID uuid.UUID, isSuperadmin bool) ([]*domain.Team, error) {
	return r.ListForUserWithVisibility(ctx, userID, isSuperadmin, false)
}

// ListForUserWithVisibility returns teams visible to user according to global manage, global read-only, or explicit membership.
func (r *TeamRepository) ListForUserWithVisibility(ctx context.Context, userID uuid.UUID, manageAll, readAll bool) ([]*domain.Team, error) {
	var query string
	var rows pgx.Rows
	var err error

	switch {
	case manageAll:
		query = fmt.Sprintf(`
			SELECT %s, COALESCE(tm.role, 'admin'), %s
			FROM teams t
			LEFT JOIN team_members tm ON t.id = tm.team_id AND tm.user_id = $1
			%s
			WHERE t.deleted_at IS NULL
			ORDER BY t.name ASC
		`, teamSelectColumnsSQL, actorJoinSelectSQL, actorUsersJoinSQL("t"))
		rows, err = r.pool.Query(ctx, query, userID)
	case readAll:
		query = fmt.Sprintf(`
			SELECT %s, tm.role, %s
			FROM teams t
			LEFT JOIN team_members tm ON t.id = tm.team_id AND tm.user_id = $1
			%s
			WHERE t.deleted_at IS NULL
			ORDER BY t.name ASC
		`, teamSelectColumnsSQL, actorJoinSelectSQL, actorUsersJoinSQL("t"))
		rows, err = r.pool.Query(ctx, query, userID)
	default:
		query = fmt.Sprintf(`
			SELECT %s, tm.role, %s
			FROM teams t
			JOIN team_members tm ON t.id = tm.team_id
			%s
			WHERE tm.user_id = $1 AND t.deleted_at IS NULL
			ORDER BY t.name ASC
		`, teamSelectColumnsSQL, actorJoinSelectSQL, actorUsersJoinSQL("t"))
		rows, err = r.pool.Query(ctx, query, userID)
	}
	if err != nil {
		return nil, fmt.Errorf("failed to list teams: %w", err)
	}
	defer rows.Close()

	teams := make([]*domain.Team, 0)
	for rows.Next() {
		var t domain.Team
		var rolePtr *string
		if err := rows.Scan(teamScanDestNullable(&t, &rolePtr)...); err != nil {
			return nil, fmt.Errorf("failed to scan team: %w", err)
		}
		if rolePtr != nil {
			role := domain.TeamRole(*rolePtr)
			t.UserRole = &role
		}
		teams = append(teams, &t)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed to iterate teams: %w", err)
	}
	return teams, nil
}

func (r *TeamRepository) GetByID(ctx context.Context, id uuid.UUID) (*domain.Team, error) {
	query := fmt.Sprintf(`
		SELECT %s, %s
		FROM teams t
		%s
		WHERE t.id = $1 AND t.deleted_at IS NULL
	`, teamSelectColumnsSQL, actorJoinSelectSQL, actorUsersJoinSQL("t"))
	var t domain.Team
	err := r.pool.QueryRow(ctx, query, id).Scan(teamScanDestNullable(&t, nil)...)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrTeamNotFound
		}
		return nil, fmt.Errorf("failed to get team: %w", err)
	}
	return &t, nil
}

func (r *TeamRepository) Update(ctx context.Context, t *domain.Team) error {
	query := `UPDATE teams SET name = $1, description = $2, last_modified_by = $3, updated_at = $4 WHERE id = $5 AND deleted_at IS NULL`
	t.UpdatedAt = time.Now().UTC()
	result, err := r.pool.Exec(ctx, query, t.Name, t.Description, t.LastModifiedBy, t.UpdatedAt, t.ID)
	if err != nil {
		return fmt.Errorf("failed to update team: %w", err)
	}
	if result.RowsAffected() == 0 {
		return ErrTeamNotFound
	}
	return nil
}

func (r *TeamRepository) Delete(ctx context.Context, id, actorID uuid.UUID) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("failed to begin team soft delete transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	now := time.Now().UTC()
	var actorPtr *uuid.UUID
	if actorID != uuid.Nil {
		actorPtr = &actorID
	}

	result, err := tx.Exec(ctx, `
		UPDATE teams
		SET deleted_at = $1, deleted_by = $2, last_modified_by = $2, updated_at = $1
		WHERE id = $3 AND deleted_at IS NULL
	`, now, actorPtr, id)
	if err != nil {
		return fmt.Errorf("failed to delete team: %w", err)
	}
	if result.RowsAffected() == 0 {
		return ErrTeamNotFound
	}

	if _, err := tx.Exec(ctx, `
		UPDATE projects
		SET deleted_at = $1, deleted_by = $2, last_modified_by = $2, updated_at = $1
		WHERE team_id = $3 AND deleted_at IS NULL
	`, now, actorPtr, id); err != nil {
		return fmt.Errorf("failed to cascade delete team projects: %w", err)
	}

	return tx.Commit(ctx)
}

func lockTeamAdminsTx(ctx context.Context, tx pgx.Tx, teamID, targetUserID uuid.UUID) (adminCount int, targetIsAdmin bool, err error) {
	rows, err := tx.Query(ctx, `
		SELECT tm.user_id, tm.role
		FROM team_members tm
		JOIN users u ON u.id = tm.user_id
		WHERE tm.team_id = $1 AND u.deleted_at IS NULL
		FOR UPDATE OF tm
	`, teamID)
	if err != nil {
		return 0, false, fmt.Errorf("failed to inspect team admins: %w", err)
	}
	defer rows.Close()

	for rows.Next() {
		var uid uuid.UUID
		var roleStr string
		if err := rows.Scan(&uid, &roleStr); err != nil {
			return 0, false, fmt.Errorf("failed to scan team member: %w", err)
		}
		if roleStr == string(domain.TeamRoleAdmin) {
			adminCount++
			if uid == targetUserID {
				targetIsAdmin = true
			}
		}
	}
	if err := rows.Err(); err != nil {
		return 0, false, fmt.Errorf("failed to iterate team members: %w", err)
	}
	return adminCount, targetIsAdmin, nil
}

func (r *TeamRepository) AddMember(ctx context.Context, m *domain.TeamMember) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("failed to begin team member update transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	if m.Role != domain.TeamRoleAdmin {
		adminCount, targetIsAdmin, err := lockTeamAdminsTx(ctx, tx, m.TeamID, m.UserID)
		if err != nil {
			return err
		}
		if targetIsAdmin && adminCount <= 1 {
			return ErrLastTeamAdminProtected
		}
	}

	query := `
		INSERT INTO team_members (id, team_id, user_id, role, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6)
		ON CONFLICT (team_id, user_id) DO UPDATE SET role = EXCLUDED.role, updated_at = EXCLUDED.updated_at
	`
	if m.ID == uuid.Nil {
		m.ID = uuid.New()
	}
	now := time.Now().UTC()
	m.CreatedAt = now
	m.UpdatedAt = now

	if _, err := tx.Exec(ctx, query, m.ID, m.TeamID, m.UserID, string(m.Role), m.CreatedAt, m.UpdatedAt); err != nil {
		return fmt.Errorf("failed to add team member: %w", err)
	}
	return tx.Commit(ctx)
}

func (r *TeamRepository) UpdateMemberRole(ctx context.Context, teamID, userID uuid.UUID, role domain.TeamRole) error {
	query := `UPDATE team_members SET role = $1, updated_at = $2 WHERE team_id = $3 AND user_id = $4`
	result, err := r.pool.Exec(ctx, query, string(role), time.Now().UTC(), teamID, userID)
	if err != nil {
		return fmt.Errorf("failed to update member role: %w", err)
	}
	if result.RowsAffected() == 0 {
		return ErrTeamMemberNotFound
	}
	return nil
}

func (r *TeamRepository) RemoveMember(ctx context.Context, teamID, userID uuid.UUID) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("failed to begin team member removal transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	adminCount, targetIsAdmin, err := lockTeamAdminsTx(ctx, tx, teamID, userID)
	if err != nil {
		return err
	}
	if targetIsAdmin && adminCount <= 1 {
		return ErrLastTeamAdminProtected
	}

	// Clean up any project assignments under this team for the user atomically
	cleanupProjectsQuery := `
		DELETE FROM project_members
		WHERE project_id IN (SELECT id FROM projects WHERE team_id = $1 AND deleted_at IS NULL)
		  AND user_id = $2
	`
	if _, err := tx.Exec(ctx, cleanupProjectsQuery, teamID, userID); err != nil {
		return fmt.Errorf("failed to clean up team project memberships: %w", err)
	}

	query := `DELETE FROM team_members WHERE team_id = $1 AND user_id = $2`
	result, err := tx.Exec(ctx, query, teamID, userID)
	if err != nil {
		return fmt.Errorf("failed to remove team member: %w", err)
	}
	if result.RowsAffected() == 0 {
		return ErrTeamMemberNotFound
	}
	return tx.Commit(ctx)
}

func (r *TeamRepository) GetMember(ctx context.Context, teamID, userID uuid.UUID) (*domain.TeamMember, error) {
	query := `
		SELECT id, team_id, user_id, role, created_at, updated_at
		FROM team_members
		WHERE team_id = $1 AND user_id = $2
	`
	var m domain.TeamMember
	var roleStr string
	err := r.pool.QueryRow(ctx, query, teamID, userID).Scan(&m.ID, &m.TeamID, &m.UserID, &roleStr, &m.CreatedAt, &m.UpdatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrTeamMemberNotFound
		}
		return nil, fmt.Errorf("failed to get team member: %w", err)
	}
	m.Role = domain.TeamRole(roleStr)
	return &m, nil
}

func (r *TeamRepository) ListMembers(ctx context.Context, teamID uuid.UUID) ([]*domain.TeamMember, error) {
	query := `
		SELECT tm.id, tm.team_id, tm.user_id, tm.role, tm.created_at, tm.updated_at,
		       u.id, u.email, u.name, u.avatar_url, u.role
		FROM team_members tm
		JOIN users u ON tm.user_id = u.id
		WHERE tm.team_id = $1 AND u.deleted_at IS NULL
		ORDER BY
			CASE WHEN u.role = 'superadmin' THEN 0 ELSE 1 END ASC,
			CASE tm.role
				WHEN 'admin' THEN 1
				ELSE 2
			END ASC,
			LOWER(COALESCE(NULLIF(TRIM(u.name), ''), u.email)) ASC,
			LOWER(u.email) ASC,
			tm.created_at ASC
	`
	rows, err := r.pool.Query(ctx, query, teamID)
	if err != nil {
		return nil, fmt.Errorf("failed to list team members: %w", err)
	}
	defer rows.Close()

	members := make([]*domain.TeamMember, 0)
	for rows.Next() {
		var m domain.TeamMember
		var roleStr, userRoleStr string
		var u domain.User
		err := rows.Scan(
			&m.ID, &m.TeamID, &m.UserID, &roleStr, &m.CreatedAt, &m.UpdatedAt,
			&u.ID, &u.Email, &u.Name, &u.AvatarURL, &userRoleStr,
		)
		if err != nil {
			return nil, fmt.Errorf("failed to scan team member: %w", err)
		}
		m.Role = domain.TeamRole(roleStr)
		u.Role = domain.SystemRole(userRoleStr)
		m.User = &u
		members = append(members, &m)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed to iterate team members: %w", err)
	}
	return members, nil
}
