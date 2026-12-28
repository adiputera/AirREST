// User membership visibility queries for Hub directory inspection.
// @author Yusuf F. Adiputera

package postgres

import (
	"context"
	"errors"
	"fmt"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// ExistsByID reports whether a user row with the given ID exists, including soft-deleted accounts.
func (r *UserRepository) ExistsByID(ctx context.Context, id uuid.UUID) (bool, error) {
	var exists bool
	if err := r.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users WHERE id = $1)`, id).Scan(&exists); err != nil {
		return false, fmt.Errorf("failed to check user existence: %w", err)
	}
	return exists, nil
}

// CanAdminInspectUser reports whether a scoped admin caller may inspect targetUserID
// using the same visibility predicate as ListScopedForAdmin.
// Returns (false, ErrUserNotFound) when targetUserID does not exist.
func (r *UserRepository) CanAdminInspectUser(ctx context.Context, actorID, targetUserID uuid.UUID) (bool, error) {
	var visible bool
	err := r.pool.QueryRow(ctx, `
		SELECT (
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
		)
		FROM users u
		WHERE u.id = $2
	`, actorID, targetUserID).Scan(&visible)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return false, ErrUserNotFound
		}
		return false, fmt.Errorf("failed to evaluate admin visibility for user: %w", err)
	}
	return visible, nil
}

// GetUserMembershipsForActor returns active team and project memberships for targetUserID
// filtered to what actorID may see, along with server-computed hidden counts.
func (r *UserRepository) GetUserMembershipsForActor(
	ctx context.Context,
	targetUserID, actorID uuid.UUID,
	globalVisibility bool,
) (*domain.UserMembershipsSummary, error) {
	summary := &domain.UserMembershipsSummary{
		UserID: targetUserID,
		Teams:  make([]domain.UserTeamMembership, 0),
	}

	teamRows, err := r.pool.Query(ctx, fmt.Sprintf(`
		SELECT t.id, t.name, tm.role, actor_tm.role,
		       tm.created_by, tm.last_modified_by, tm.created_at, tm.updated_at, %s
		FROM team_members tm
		JOIN teams t ON t.id = tm.team_id
		LEFT JOIN team_members actor_tm ON actor_tm.team_id = t.id AND actor_tm.user_id = $2
		%s
		WHERE tm.user_id = $1
		  AND t.deleted_at IS NULL
		ORDER BY LOWER(t.name) ASC, t.id ASC
	`, CreatedModifiedJoinSelectSQL, CreatedModifiedUsersJoinSQL("tm")), targetUserID, actorID)
	if err != nil {
		return nil, fmt.Errorf("failed to query target user team memberships: %w", err)
	}
	defer teamRows.Close()

	teamIndex := make(map[uuid.UUID]int)
	callerTeamRoles := make(map[uuid.UUID]string)

	for teamRows.Next() {
		var (
			tm            domain.UserTeamMembership
			targetRole    string
			actorRoleNull *string
		)
		if err := teamRows.Scan(
			&tm.TeamID, &tm.TeamName, &targetRole, &actorRoleNull,
			&tm.CreatedBy, &tm.LastModifiedBy, &tm.CreatedAt, &tm.UpdatedAt,
			&tm.CreatedByName, &tm.CreatedByEmail, &tm.CreatedByInactive,
			&tm.LastModifiedByName, &tm.LastModifiedByEmail, &tm.LastModifiedByInactive,
		); err != nil {
			return nil, fmt.Errorf("failed to scan target user team membership: %w", err)
		}

		isVisible := globalVisibility || actorRoleNull != nil
		if !isVisible {
			summary.HiddenTeamsCount++
			continue
		}

		if actorRoleNull != nil {
			callerTeamRoles[tm.TeamID] = *actorRoleNull
		}
		tm.Role = domain.TeamRole(targetRole)
		tm.Projects = make([]domain.UserProjectMembership, 0)
		teamIndex[tm.TeamID] = len(summary.Teams)
		summary.Teams = append(summary.Teams, tm)
	}
	if err := teamRows.Err(); err != nil {
		return nil, fmt.Errorf("failed to iterate target user team memberships: %w", err)
	}

	projectRows, err := r.pool.Query(ctx, fmt.Sprintf(`
		SELECT p.id, p.name, p.team_id, pm.role, actor_pm.role,
		       pm.created_by, pm.last_modified_by, pm.created_at, pm.updated_at, %s
		FROM project_members pm
		JOIN projects p ON p.id = pm.project_id
		JOIN teams t ON t.id = p.team_id
		LEFT JOIN project_members actor_pm ON actor_pm.project_id = p.id AND actor_pm.user_id = $2
		%s
		WHERE pm.user_id = $1
		  AND p.deleted_at IS NULL
		  AND t.deleted_at IS NULL
		ORDER BY LOWER(p.name) ASC, p.id ASC
	`, CreatedModifiedJoinSelectSQL, CreatedModifiedUsersJoinSQL("pm")), targetUserID, actorID)
	if err != nil {
		return nil, fmt.Errorf("failed to query target user project memberships: %w", err)
	}
	defer projectRows.Close()

	for projectRows.Next() {
		var (
			pm            domain.UserProjectMembership
			teamID        uuid.UUID
			targetRole    string
			actorRoleNull *string
		)
		if err := projectRows.Scan(
			&pm.ProjectID, &pm.ProjectName, &teamID, &targetRole, &actorRoleNull,
			&pm.CreatedBy, &pm.LastModifiedBy, &pm.CreatedAt, &pm.UpdatedAt,
			&pm.CreatedByName, &pm.CreatedByEmail, &pm.CreatedByInactive,
			&pm.LastModifiedByName, &pm.LastModifiedByEmail, &pm.LastModifiedByInactive,
		); err != nil {
			return nil, fmt.Errorf("failed to scan target user project membership: %w", err)
		}

		idx, teamVisible := teamIndex[teamID]
		if !teamVisible {
			if globalVisibility {
				continue
			}
			summary.HiddenTeamsProjectsCount++
			summary.HiddenProjectsCount++
			continue
		}

		callerIsTeamAdmin := callerTeamRoles[teamID] == string(domain.TeamRoleAdmin)
		if globalVisibility || callerIsTeamAdmin || actorRoleNull != nil {
			pm.Role = domain.ProjectRole(targetRole)
			summary.Teams[idx].Projects = append(summary.Teams[idx].Projects, pm)
			continue
		}

		summary.Teams[idx].HiddenProjectsCount++
		summary.HiddenProjectsCount++
	}
	if err := projectRows.Err(); err != nil {
		return nil, fmt.Errorf("failed to iterate target user project memberships: %w", err)
	}

	return summary, nil
}
