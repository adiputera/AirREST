package service

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/repository/postgres"
	"github.com/google/uuid"
)

type ProjectService struct {
	projectRepo *postgres.ProjectRepository
	teamRepo    *postgres.TeamRepository
	teamService *TeamService
	auditRepo   *postgres.AuditLogRepository
}

func NewProjectService(
	projectRepo *postgres.ProjectRepository,
	teamRepo *postgres.TeamRepository,
	teamService *TeamService,
) *ProjectService {
	return &ProjectService{
		projectRepo: projectRepo,
		teamRepo:    teamRepo,
		teamService: teamService,
	}
}

// SetAuditLogRepository attaches an append-only audit repository for project membership mutations.
func (s *ProjectService) SetAuditLogRepository(auditRepo *postgres.AuditLogRepository) {
	s.auditRepo = auditRepo
}

// CreateProject creates a project in a team (allowed by Superadmin or Team Admin)
func (s *ProjectService) CreateProject(ctx context.Context, user *domain.User, teamID uuid.UUID, name, description string) (*domain.Project, error) {
	isTeamAdmin, err := s.teamService.CheckIfTeamAdmin(ctx, user, teamID)
	if err != nil {
		if errors.Is(err, postgres.ErrTeamNotFound) {
			return nil, err
		}
		return nil, ErrTeamAdminRequired
	}
	if !isTeamAdmin {
		return nil, ErrTeamAdminRequired
	}

	name = strings.TrimSpace(name)
	if err := ValidateName(name); err != nil {
		return nil, err
	}

	var desc *string
	if trimmedDesc := strings.TrimSpace(description); trimmedDesc != "" {
		desc = &trimmedDesc
	}

	project := &domain.Project{
		ID:          uuid.New(),
		TeamID:      teamID,
		Name:        name,
		Description: desc,
		CreatedBy:   user.ID,
	}
	setProjectCreatedActor(project, user)
	setProjectModifiedActor(project, user)

	autoJoined := true
	if user.HasCapability(domain.CapProjectsManageAll) && !user.HasCapability(domain.CapWorkspaceBypass) {
		autoJoined = false
		if err := s.projectRepo.Create(ctx, project); err != nil {
			return nil, err
		}
	} else {
		if err := s.projectRepo.CreateWithAdmin(ctx, project, user.ID); err != nil {
			return nil, err
		}
		role := domain.ProjectRoleAdmin
		project.UserRole = &role
		project.Permissions = domain.GetPermissionsForRole(role)
	}

	meta := map[string]any{
		"name":        project.Name,
		"auto_joined": autoJoined,
	}
	if s.teamRepo != nil {
		if team, teamErr := s.teamRepo.GetByID(ctx, project.TeamID); teamErr == nil && team != nil {
			meta["team_name"] = team.Name
		}
	}
	recordSecurityAudit(ctx, s.auditRepo, user, domain.AuditActionProjectCreate, "project", &project.ID, &project.TeamID, &project.ID, meta)
	return project, nil
}

// ListProjects lists projects visible to the user in a team.
// If the user has workspace:bypass or is explicit Team Admin: returns all projects in the team with admin access.
// If the user has projects:manage_all or projects:read_all: returns all projects in the team with explicit membership role (nil if not assigned).
// If regular member: returns ONLY projects explicitly assigned in project_members.
func (s *ProjectService) ListProjects(ctx context.Context, user *domain.User, teamID uuid.UUID) ([]*domain.Project, error) {
	if s.teamRepo != nil {
		if _, err := s.teamRepo.GetByID(ctx, teamID); err != nil {
			return nil, err
		}
	}
	isBypass := user.HasCapability(domain.CapWorkspaceBypass)
	hasGlobalVisibility := user.HasCapability(domain.CapProjectsManageAll) || user.HasCapability(domain.CapProjectsReadAll)
	if !isBypass && !hasGlobalVisibility {
		if _, err := s.teamRepo.GetMember(ctx, teamID, user.ID); err != nil {
			return nil, ErrForbidden
		}
	}
	isExplicitTeamAdmin, _ := s.teamService.CheckIfExplicitTeamAdmin(ctx, user, teamID)
	projects, err := s.projectRepo.ListForUserWithVisibility(ctx, teamID, user.ID, isBypass, hasGlobalVisibility, isExplicitTeamAdmin)
	if err != nil {
		return nil, err
	}
	if projects == nil {
		projects = make([]*domain.Project, 0)
	}
	return projects, nil
}

// ListProjectsForWorkspace lists projects visible to the user as workspace scopes.
// Only workspace:bypass grants access without explicit team/project membership.
func (s *ProjectService) ListProjectsForWorkspace(ctx context.Context, user *domain.User, teamID uuid.UUID) ([]*domain.Project, error) {
	if s.teamRepo != nil {
		if _, err := s.teamRepo.GetByID(ctx, teamID); err != nil {
			return nil, err
		}
	}
	isBypass := user.HasCapability(domain.CapWorkspaceBypass)
	isActualTeamAdmin := false
	if !isBypass {
		member, err := s.teamRepo.GetMember(ctx, teamID, user.ID)
		if err != nil {
			return nil, ErrForbidden
		}
		isActualTeamAdmin = member.Role == domain.TeamRoleAdmin
	}
	projects, err := s.projectRepo.ListForUser(ctx, teamID, user.ID, isBypass, isActualTeamAdmin)
	if err != nil {
		return nil, err
	}
	if projects == nil {
		projects = make([]*domain.Project, 0)
	}
	return projects, nil
}

// GetProject returns project details if the user has visibility
func (s *ProjectService) GetProject(ctx context.Context, user *domain.User, projectID uuid.UUID) (*domain.Project, error) {
	project, role, err := s.resolveProjectAccess(ctx, user, projectID, user.HasCapability(domain.CapWorkspaceBypass))
	if err == nil {
		project.UserRole = &role
		project.Permissions = domain.GetPermissionsForRole(role)
		return project, nil
	}
	if errors.Is(err, ErrForbidden) && (user.HasCapability(domain.CapProjectsManageAll) || user.HasCapability(domain.CapProjectsReadAll)) {
		p, getErr := s.projectRepo.GetByID(ctx, projectID)
		if getErr != nil {
			return nil, getErr
		}
		p.Permissions = []string{}
		return p, nil
	}
	return nil, err
}

// UpdateProject updates project (allowed by projects:manage_all, Team Admin, or Project Admin)
func (s *ProjectService) UpdateProject(ctx context.Context, user *domain.User, projectID uuid.UUID, name, description string) (*domain.Project, error) {
	project, role, err := s.getProjectForManagement(ctx, user, projectID)
	if err != nil {
		return nil, err
	}

	if role != domain.ProjectRoleAdmin {
		return nil, fmt.Errorf("%w: admin access required to update project", ErrForbidden)
	}

	previousName := project.Name
	name = strings.TrimSpace(name)
	if err := ValidateName(name); err != nil {
		return nil, err
	}
	project.Name = name

	descTrimmed := strings.TrimSpace(description)
	if descTrimmed != "" {
		project.Description = &descTrimmed
	} else {
		project.Description = nil
	}
	setProjectModifiedActor(project, user)

	if err := s.projectRepo.Update(ctx, project); err != nil {
		return nil, err
	}
	project.UserRole = &role
	project.Permissions = domain.GetPermissionsForRole(role)
	meta := map[string]any{
		"previous_name": previousName,
		"name":          project.Name,
	}
	if s.teamRepo != nil {
		if team, teamErr := s.teamRepo.GetByID(ctx, project.TeamID); teamErr == nil && team != nil {
			meta["team_name"] = team.Name
		}
	}
	recordSecurityAudit(ctx, s.auditRepo, user, domain.AuditActionProjectUpdate, "project", &project.ID, &project.TeamID, &project.ID, meta)
	return project, nil
}

// DeleteProject deletes project (allowed by projects:manage_all, Team Admin, or Project Admin)
func (s *ProjectService) DeleteProject(ctx context.Context, user *domain.User, projectID uuid.UUID) error {
	project, role, err := s.getProjectForManagement(ctx, user, projectID)
	if err != nil {
		return err
	}

	if role != domain.ProjectRoleAdmin {
		return fmt.Errorf("%w: admin access required to delete project", ErrForbidden)
	}

	if err := s.projectRepo.Delete(ctx, projectID, user.ID); err != nil {
		return err
	}
	meta := map[string]any{
		"name": project.Name,
	}
	if s.teamRepo != nil {
		if team, teamErr := s.teamRepo.GetByID(ctx, project.TeamID); teamErr == nil && team != nil {
			meta["team_name"] = team.Name
		}
	}
	recordSecurityAudit(ctx, s.auditRepo, user, domain.AuditActionProjectDelete, "project", &project.ID, &project.TeamID, &project.ID, meta)
	return nil
}

// AddProjectMember assigns a user to a project with a role (executed by projects:manage_all, Team Admin, or Project Admin)
func (s *ProjectService) AddProjectMember(ctx context.Context, user *domain.User, projectID, targetUserID uuid.UUID, role domain.ProjectRole) error {
	project, effectiveRole, err := s.getProjectForManagement(ctx, user, projectID)
	if err != nil {
		return err
	}

	if effectiveRole != domain.ProjectRoleAdmin {
		return fmt.Errorf("%w: admin access required to assign project members", ErrForbidden)
	}

	switch role {
	case domain.ProjectRoleAdmin, domain.ProjectRoleMaintainer, domain.ProjectRoleContributor, domain.ProjectRoleReader:
	default:
		return newValidationError("role", "invalid project role, must be admin, maintainer, contributor, or reader")
	}

	isNonBypassGlobalManager := user.HasCapability(domain.CapProjectsManageAll) && !user.HasCapability(domain.CapWorkspaceBypass)
	isExplicitProjectAdmin := false
	if isNonBypassGlobalManager {
		_, explicitRole, explicitErr := s.resolveProjectAccess(ctx, user, projectID, false)
		isExplicitProjectAdmin = explicitErr == nil && explicitRole == domain.ProjectRoleAdmin
		if !isExplicitProjectAdmin && targetUserID == user.ID {
			return fmt.Errorf("%w: access managers cannot self-assign to projects", ErrForbidden)
		}
	}

	// Ensure target user is already an active member of the parent team for all callers.
	if _, err := s.teamRepo.GetMember(ctx, project.TeamID, targetUserID); err != nil {
		if errors.Is(err, postgres.ErrTeamMemberNotFound) {
			return newValidationError("user_id", "user must be a member of the team before assignment to project")
		}
		return fmt.Errorf("failed to verify team membership: %w", err)
	}

	targetUser, err := s.teamService.GetUserByID(ctx, targetUserID)
	if err != nil {
		return err
	}
	if targetUser.IsSuperadmin() {
		return fmt.Errorf("%w: cannot modify superadmin role in project", ErrForbidden)
	}
	if isNonBypassGlobalManager && !isExplicitProjectAdmin && targetUser.Role == domain.RoleAccessManager {
		return fmt.Errorf("%w: access managers cannot assign peer access_manager accounts without explicit project admin access", ErrForbidden)
	}

	actorID := user.ID
	if err := s.projectRepo.AddMember(ctx, &domain.ProjectMember{
		ProjectID:      projectID,
		UserID:         targetUserID,
		Role:           role,
		CreatedBy:      &actorID,
		LastModifiedBy: &actorID,
	}); err != nil {
		return err
	}
	meta := map[string]any{
		"role":         role,
		"target_email": targetUser.Email,
		"project_name": project.Name,
	}
	if s.teamRepo != nil {
		if team, teamErr := s.teamRepo.GetByID(ctx, project.TeamID); teamErr == nil && team != nil {
			meta["team_name"] = team.Name
		}
	}
	recordSecurityAudit(ctx, s.auditRepo, user, domain.AuditActionProjectMemberAdd, "project_member", &targetUserID, &project.TeamID, &projectID, meta)
	return nil
}

// RemoveProjectMember unassigns a user from a project (making it invisible to them)
func (s *ProjectService) RemoveProjectMember(ctx context.Context, user *domain.User, projectID, targetUserID uuid.UUID) error {
	project, effectiveRole, err := s.getProjectForManagement(ctx, user, projectID)
	if err != nil {
		return err
	}

	if effectiveRole != domain.ProjectRoleAdmin {
		return fmt.Errorf("%w: admin access required to remove project members", ErrForbidden)
	}

	isNonBypassGlobalManager := user.HasCapability(domain.CapProjectsManageAll) && !user.HasCapability(domain.CapWorkspaceBypass)
	isExplicitProjectAdmin := false
	if isNonBypassGlobalManager {
		_, explicitRole, explicitErr := s.resolveProjectAccess(ctx, user, projectID, false)
		isExplicitProjectAdmin = explicitErr == nil && explicitRole == domain.ProjectRoleAdmin
		if !isExplicitProjectAdmin && targetUserID == user.ID {
			return fmt.Errorf("%w: access managers cannot unassign themselves from projects", ErrForbidden)
		}
	}

	targetUser, err := s.teamService.GetUserByID(ctx, targetUserID)
	if err == nil && targetUser.IsSuperadmin() {
		return fmt.Errorf("%w: cannot remove superadmin from project", ErrForbidden)
	}
	if isNonBypassGlobalManager && !isExplicitProjectAdmin && err == nil && targetUser != nil && targetUser.Role == domain.RoleAccessManager {
		return fmt.Errorf("%w: access managers cannot unassign peer access_manager accounts without explicit project admin access", ErrForbidden)
	}

	if err := s.projectRepo.RemoveMember(ctx, projectID, targetUserID); err != nil {
		return err
	}
	var targetEmail string
	if targetUser != nil {
		targetEmail = targetUser.Email
	}
	meta := map[string]any{
		"target_email": targetEmail,
		"project_name": project.Name,
	}
	if s.teamRepo != nil {
		if team, teamErr := s.teamRepo.GetByID(ctx, project.TeamID); teamErr == nil && team != nil {
			meta["team_name"] = team.Name
		}
	}
	recordSecurityAudit(ctx, s.auditRepo, user, domain.AuditActionProjectMemberRemove, "project_member", &targetUserID, &project.TeamID, &projectID, meta)
	return nil
}

// ListProjectMembers lists members assigned to project
func (s *ProjectService) ListProjectMembers(ctx context.Context, user *domain.User, projectID uuid.UUID) ([]*domain.ProjectMember, error) {
	project, _, err := s.resolveProjectAccess(
		ctx,
		user,
		projectID,
		user.HasCapability(domain.CapProjectsManageAll) || user.HasCapability(domain.CapProjectsReadAll),
	)
	if err != nil {
		return nil, err
	}
	members, err := s.projectRepo.ListMembers(ctx, projectID)
	if err != nil {
		return nil, err
	}
	for _, m := range members {
		m.Permissions = domain.GetPermissionsForRole(m.Role)
	}

	// Automatically include any Superadmin members of the parent team as permanent project admins
	teamMembers, err := s.teamRepo.ListMembers(ctx, project.TeamID)
	if err == nil {
		for _, tm := range teamMembers {
			if tm.User != nil && tm.User.IsSuperadmin() {
				alreadyIn := false
				for _, m := range members {
					if m.UserID == tm.UserID {
						alreadyIn = true
						break
					}
				}
				if !alreadyIn {
					superMember := &domain.ProjectMember{
						ID:          uuid.New(),
						ProjectID:   projectID,
						UserID:      tm.UserID,
						Role:        domain.ProjectRoleAdmin,
						Permissions: domain.GetPermissionsForRole(domain.ProjectRoleAdmin),
						CreatedAt:   project.CreatedAt,
						UpdatedAt:   project.UpdatedAt,
						User:        tm.User,
					}
					members = append([]*domain.ProjectMember{superMember}, members...)
				}
			}
		}
	}

	return members, nil
}

// GetEffectiveRole returns the user's effective workspace/data role on the project.
// Only workspace:bypass grants universal data access without explicit team/project membership.
func (s *ProjectService) GetEffectiveRole(ctx context.Context, user *domain.User, projectID uuid.UUID) (domain.ProjectRole, error) {
	_, role, err := s.resolveProjectAccess(ctx, user, projectID, user.HasCapability(domain.CapWorkspaceBypass))
	return role, err
}

func (s *ProjectService) getProjectForManagement(ctx context.Context, user *domain.User, projectID uuid.UUID) (*domain.Project, domain.ProjectRole, error) {
	return s.resolveProjectAccess(ctx, user, projectID, user.HasCapability(domain.CapProjectsManageAll))
}

func (s *ProjectService) resolveProjectAccess(ctx context.Context, user *domain.User, projectID uuid.UUID, allowBypass bool) (*domain.Project, domain.ProjectRole, error) {
	project, err := s.projectRepo.GetByID(ctx, projectID)
	if err != nil {
		return nil, "", err
	}

	if allowBypass {
		return project, domain.ProjectRoleAdmin, nil
	}

	// Verify user is an active member of the parent team
	teamMember, err := s.teamRepo.GetMember(ctx, project.TeamID, user.ID)
	if err != nil {
		return nil, "", ErrForbidden
	}

	// If team admin, automatically project admin
	if teamMember.Role == domain.TeamRoleAdmin {
		return project, domain.ProjectRoleAdmin, nil
	}

	// Check explicit project membership
	member, err := s.projectRepo.GetMember(ctx, projectID, user.ID)
	if err != nil {
		return nil, "", ErrForbidden
	}

	return project, member.Role, nil
}
