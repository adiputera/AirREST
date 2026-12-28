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
	ErrProjectNotFound       = errors.New("project not found")
	ErrProjectMemberNotFound = errors.New("project member not found")
)

type ProjectRepository struct {
	pool *pgxpool.Pool
}

func NewProjectRepository(pool *pgxpool.Pool) *ProjectRepository {
	return &ProjectRepository{pool: pool}
}

func (r *ProjectRepository) Create(ctx context.Context, p *domain.Project) error {
	query := `
		INSERT INTO projects (id, team_id, name, description, created_by, last_modified_by, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
	`
	if p.ID == uuid.Nil {
		p.ID = uuid.New()
	}
	if p.LastModifiedBy == nil {
		lm := p.CreatedBy
		p.LastModifiedBy = &lm
	}
	now := time.Now().UTC()
	p.CreatedAt = now
	p.UpdatedAt = now

	_, err := r.pool.Exec(ctx, query, p.ID, p.TeamID, p.Name, p.Description, p.CreatedBy, p.LastModifiedBy, p.CreatedAt, p.UpdatedAt)
	if err != nil {
		return fmt.Errorf("failed to create project: %w", err)
	}
	return nil
}

// CreateWithAdmin atomically creates a project and adds its creator as initial admin member.
func (r *ProjectRepository) CreateWithAdmin(ctx context.Context, p *domain.Project, adminUserID uuid.UUID) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("failed to begin project creation transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	if p.ID == uuid.Nil {
		p.ID = uuid.New()
	}
	if p.LastModifiedBy == nil {
		lm := p.CreatedBy
		p.LastModifiedBy = &lm
	}
	now := time.Now().UTC()
	p.CreatedAt = now
	p.UpdatedAt = now

	if _, err := tx.Exec(ctx, `
		INSERT INTO projects (id, team_id, name, description, created_by, last_modified_by, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
	`, p.ID, p.TeamID, p.Name, p.Description, p.CreatedBy, p.LastModifiedBy, p.CreatedAt, p.UpdatedAt); err != nil {
		return fmt.Errorf("failed to create project: %w", err)
	}

	if _, err := tx.Exec(ctx, `
		INSERT INTO project_members (id, project_id, user_id, role, created_by, last_modified_by, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		ON CONFLICT (project_id, user_id) DO UPDATE SET
			role = EXCLUDED.role,
			last_modified_by = EXCLUDED.last_modified_by,
			updated_at = EXCLUDED.updated_at
		WHERE project_members.role IS DISTINCT FROM EXCLUDED.role
	`, uuid.New(), p.ID, adminUserID, string(domain.ProjectRoleAdmin), p.CreatedBy, p.CreatedBy, now, now); err != nil {
		return fmt.Errorf("failed to add initial project admin: %w", err)
	}

	return tx.Commit(ctx)
}

const projectSelectColumnsSQL = `p.id, p.team_id, p.name, p.description, p.created_by, p.last_modified_by, p.created_at, p.updated_at, p.deleted_at, p.deleted_by`

func projectScanDestNullable(p *domain.Project, roleStr **string) []any {
	dest := []any{
		&p.ID, &p.TeamID, &p.Name, &p.Description, &p.CreatedBy, &p.LastModifiedBy, &p.CreatedAt, &p.UpdatedAt, &p.DeletedAt, &p.DeletedBy,
	}
	if roleStr != nil {
		dest = append(dest, roleStr)
	}
	return append(dest,
		&p.CreatedByName, &p.CreatedByEmail, &p.CreatedByInactive,
		&p.LastModifiedByName, &p.LastModifiedByEmail, &p.LastModifiedByInactive,
		&p.DeletedByName, &p.DeletedByEmail, &p.DeletedByInactive,
	)
}

// ListForUser returns projects in a team with strict visibility isolation:
// Superadmins and Team Admins see all projects.
// Regular members see ONLY projects where they are in project_members.
func (r *ProjectRepository) ListForUser(ctx context.Context, teamID, userID uuid.UUID, isSuperadmin, isTeamAdmin bool) ([]*domain.Project, error) {
	return r.ListForUserWithVisibility(ctx, teamID, userID, isSuperadmin, false, isTeamAdmin)
}

// ListForUserWithVisibility returns projects in a team according to workspace bypass,
// explicit Team Admin status, global management/compliance visibility, or explicit membership.
// Only workspaceBypass or explicit isTeamAdmin synthesizes 'admin' when no project_members row exists.
func (r *ProjectRepository) ListForUserWithVisibility(ctx context.Context, teamID, userID uuid.UUID, workspaceBypass, globalVisibility, isTeamAdmin bool) ([]*domain.Project, error) {
	var query string
	var rows pgx.Rows
	var err error

	switch {
	case workspaceBypass || isTeamAdmin:
		query = fmt.Sprintf(`
			SELECT %s, COALESCE(pm.role, 'admin'), %s
			FROM projects p
			JOIN teams t ON t.id = p.team_id
			LEFT JOIN project_members pm ON p.id = pm.project_id AND pm.user_id = $2
			%s
			WHERE p.team_id = $1 AND p.deleted_at IS NULL AND t.deleted_at IS NULL
			ORDER BY p.name ASC
		`, projectSelectColumnsSQL, actorJoinSelectSQL, actorUsersJoinSQL("p"))
		rows, err = r.pool.Query(ctx, query, teamID, userID)
	case globalVisibility:
		query = fmt.Sprintf(`
			SELECT %s, pm.role, %s
			FROM projects p
			JOIN teams t ON t.id = p.team_id
			LEFT JOIN project_members pm ON p.id = pm.project_id AND pm.user_id = $2
			%s
			WHERE p.team_id = $1 AND p.deleted_at IS NULL AND t.deleted_at IS NULL
			ORDER BY p.name ASC
		`, projectSelectColumnsSQL, actorJoinSelectSQL, actorUsersJoinSQL("p"))
		rows, err = r.pool.Query(ctx, query, teamID, userID)
	default:
		query = fmt.Sprintf(`
			SELECT %s, pm.role, %s
			FROM projects p
			JOIN teams t ON t.id = p.team_id
			JOIN project_members pm ON p.id = pm.project_id
			%s
			WHERE p.team_id = $1 AND pm.user_id = $2 AND p.deleted_at IS NULL AND t.deleted_at IS NULL
			ORDER BY p.name ASC
		`, projectSelectColumnsSQL, actorJoinSelectSQL, actorUsersJoinSQL("p"))
		rows, err = r.pool.Query(ctx, query, teamID, userID)
	}

	if err != nil {
		return nil, fmt.Errorf("failed to list projects: %w", err)
	}
	defer rows.Close()

	projects := make([]*domain.Project, 0)
	for rows.Next() {
		var p domain.Project
		var rolePtr *string
		if err := rows.Scan(projectScanDestNullable(&p, &rolePtr)...); err != nil {
			return nil, fmt.Errorf("failed to scan project: %w", err)
		}
		if rolePtr != nil {
			role := domain.ProjectRole(*rolePtr)
			p.UserRole = &role
			p.Permissions = domain.GetPermissionsForRole(role)
		} else {
			p.Permissions = []string{}
		}
		projects = append(projects, &p)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed to iterate projects: %w", err)
	}
	return projects, nil
}

func (r *ProjectRepository) GetByID(ctx context.Context, id uuid.UUID) (*domain.Project, error) {
	query := fmt.Sprintf(`
		SELECT %s, %s
		FROM projects p
		JOIN teams t ON t.id = p.team_id
		%s
		WHERE p.id = $1 AND p.deleted_at IS NULL AND t.deleted_at IS NULL
	`, projectSelectColumnsSQL, actorJoinSelectSQL, actorUsersJoinSQL("p"))
	var p domain.Project
	err := r.pool.QueryRow(ctx, query, id).Scan(projectScanDestNullable(&p, nil)...)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrProjectNotFound
		}
		return nil, fmt.Errorf("failed to get project: %w", err)
	}
	return &p, nil
}

func (r *ProjectRepository) Update(ctx context.Context, p *domain.Project) error {
	query := `UPDATE projects SET name = $1, description = $2, last_modified_by = $3, updated_at = $4 WHERE id = $5 AND deleted_at IS NULL`
	p.UpdatedAt = time.Now().UTC()
	result, err := r.pool.Exec(ctx, query, p.Name, p.Description, p.LastModifiedBy, p.UpdatedAt, p.ID)
	if err != nil {
		return fmt.Errorf("failed to update project: %w", err)
	}
	if result.RowsAffected() == 0 {
		return ErrProjectNotFound
	}
	return nil
}

func (r *ProjectRepository) Delete(ctx context.Context, id, actorID uuid.UUID) error {
	now := time.Now().UTC()
	var actorPtr *uuid.UUID
	if actorID != uuid.Nil {
		actorPtr = &actorID
	}
	query := `
		UPDATE projects
		SET deleted_at = $1, deleted_by = $2, last_modified_by = $2, updated_at = $1
		WHERE id = $3 AND deleted_at IS NULL
	`
	result, err := r.pool.Exec(ctx, query, now, actorPtr, id)
	if err != nil {
		return fmt.Errorf("failed to delete project: %w", err)
	}
	if result.RowsAffected() == 0 {
		return ErrProjectNotFound
	}
	return nil
}

func (r *ProjectRepository) AddMember(ctx context.Context, m *domain.ProjectMember) error {
	query := `
		INSERT INTO project_members (id, project_id, user_id, role, created_by, last_modified_by, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		ON CONFLICT (project_id, user_id) DO UPDATE SET
			role = EXCLUDED.role,
			last_modified_by = EXCLUDED.last_modified_by,
			updated_at = EXCLUDED.updated_at
		WHERE project_members.role IS DISTINCT FROM EXCLUDED.role
	`
	if m.ID == uuid.Nil {
		m.ID = uuid.New()
	}
	if m.LastModifiedBy == nil {
		m.LastModifiedBy = m.CreatedBy
	}
	now := time.Now().UTC()
	m.CreatedAt = now
	m.UpdatedAt = now

	_, err := r.pool.Exec(ctx, query, m.ID, m.ProjectID, m.UserID, string(m.Role), m.CreatedBy, m.LastModifiedBy, m.CreatedAt, m.UpdatedAt)
	if err != nil {
		return fmt.Errorf("failed to add project member: %w", err)
	}
	return nil
}

func (r *ProjectRepository) RemoveMember(ctx context.Context, projectID, userID uuid.UUID) error {
	query := `DELETE FROM project_members WHERE project_id = $1 AND user_id = $2`
	result, err := r.pool.Exec(ctx, query, projectID, userID)
	if err != nil {
		return fmt.Errorf("failed to remove project member: %w", err)
	}
	if result.RowsAffected() == 0 {
		return ErrProjectMemberNotFound
	}
	return nil
}

func (r *ProjectRepository) GetMember(ctx context.Context, projectID, userID uuid.UUID) (*domain.ProjectMember, error) {
	query := fmt.Sprintf(`
		SELECT pm.id, pm.project_id, pm.user_id, pm.role, pm.created_by, pm.last_modified_by, pm.created_at, pm.updated_at, %s
		FROM project_members pm
		%s
		WHERE pm.project_id = $1 AND pm.user_id = $2
	`, CreatedModifiedJoinSelectSQL, CreatedModifiedUsersJoinSQL("pm"))
	var m domain.ProjectMember
	var roleStr string
	err := r.pool.QueryRow(ctx, query, projectID, userID).Scan(
		&m.ID, &m.ProjectID, &m.UserID, &roleStr, &m.CreatedBy, &m.LastModifiedBy, &m.CreatedAt, &m.UpdatedAt,
		&m.CreatedByName, &m.CreatedByEmail, &m.CreatedByInactive,
		&m.LastModifiedByName, &m.LastModifiedByEmail, &m.LastModifiedByInactive,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrProjectMemberNotFound
		}
		return nil, fmt.Errorf("failed to get project member: %w", err)
	}
	m.Role = domain.ProjectRole(roleStr)
	m.Permissions = domain.GetPermissionsForRole(m.Role)
	return &m, nil
}

func (r *ProjectRepository) ListMembers(ctx context.Context, projectID uuid.UUID) ([]*domain.ProjectMember, error) {
	query := fmt.Sprintf(`
		SELECT pm.id, pm.project_id, pm.user_id, pm.role, pm.created_by, pm.last_modified_by, pm.created_at, pm.updated_at, %s,
		       u.id, u.email, u.name, u.avatar_url, u.role
		FROM project_members pm
		JOIN users u ON pm.user_id = u.id
		%s
		WHERE pm.project_id = $1 AND u.deleted_at IS NULL
		ORDER BY
			CASE WHEN u.role = 'superadmin' THEN 0 ELSE 1 END ASC,
			CASE pm.role
				WHEN 'admin' THEN 1
				WHEN 'maintainer' THEN 2
				WHEN 'contributor' THEN 3
				WHEN 'reader' THEN 4
				ELSE 5
			END ASC,
			LOWER(COALESCE(NULLIF(TRIM(u.name), ''), u.email)) ASC,
			LOWER(u.email) ASC,
			pm.created_at ASC
	`, CreatedModifiedJoinSelectSQL, CreatedModifiedUsersJoinSQL("pm"))
	rows, err := r.pool.Query(ctx, query, projectID)
	if err != nil {
		return nil, fmt.Errorf("failed to list project members: %w", err)
	}
	defer rows.Close()

	members := make([]*domain.ProjectMember, 0)
	for rows.Next() {
		var m domain.ProjectMember
		var roleStr, userRoleStr string
		var u domain.User
		err := rows.Scan(
			&m.ID, &m.ProjectID, &m.UserID, &roleStr, &m.CreatedBy, &m.LastModifiedBy, &m.CreatedAt, &m.UpdatedAt,
			&m.CreatedByName, &m.CreatedByEmail, &m.CreatedByInactive,
			&m.LastModifiedByName, &m.LastModifiedByEmail, &m.LastModifiedByInactive,
			&u.ID, &u.Email, &u.Name, &u.AvatarURL, &userRoleStr,
		)
		if err != nil {
			return nil, fmt.Errorf("failed to scan project member: %w", err)
		}
		m.Role = domain.ProjectRole(roleStr)
		m.Permissions = domain.GetPermissionsForRole(m.Role)
		u.Role = domain.SystemRole(userRoleStr)
		m.User = &u
		members = append(members, &m)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed to iterate project members: %w", err)
	}
	return members, nil
}
