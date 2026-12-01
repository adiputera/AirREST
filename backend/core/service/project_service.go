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

	if err := s.projectRepo.CreateWithAdmin(ctx, project, user.ID); err != nil {
		return nil, err
	}

	role := domain.ProjectRoleAdmin
	project.UserRole = &role
	project.Permissions = domain.GetPermissionsForRole(role)

	return project, nil
}

// ListProjects lists projects visible to the user in a team.
// If the user is Superadmin or Team Admin: returns all projects in the team.
// If regular member: returns ONLY projects explicitly assigned in project_members.
func (s *ProjectService) ListProjects(ctx context.Context, user *domain.User, teamID uuid.UUID) ([]*domain.Project, error) {
	if s.teamRepo != nil {
		if _, err := s.teamRepo.GetByID(ctx, teamID); err != nil {
			return nil, err
		}
	}
	if !user.IsSuperadmin() {
		if _, err := s.teamRepo.GetMember(ctx, teamID, user.ID); err != nil {
			return nil, ErrForbidden
		}
	}
	isTeamAdmin, _ := s.teamService.CheckIfTeamAdmin(ctx, user, teamID)
	projects, err := s.projectRepo.ListForUser(ctx, teamID, user.ID, user.IsSuperadmin(), isTeamAdmin)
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
	project, role, err := s.getProjectAndEffectiveRole(ctx, user, projectID)
	if err != nil {
		return nil, err
	}
	project.UserRole = &role
	project.Permissions = domain.GetPermissionsForRole(role)
	return project, nil
}

// UpdateProject updates project (allowed by Superadmin, Team Admin, or Project Admin)
func (s *ProjectService) UpdateProject(ctx context.Context, user *domain.User, projectID uuid.UUID, name, description string) (*domain.Project, error) {
	project, role, err := s.getProjectAndEffectiveRole(ctx, user, projectID)
	if err != nil {
		return nil, err
	}

	if role != domain.ProjectRoleAdmin {
		return nil, fmt.Errorf("%w: admin access required to update project", ErrForbidden)
	}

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
	return project, nil
}

// DeleteProject deletes project (allowed by Superadmin, Team Admin, or Project Admin)
func (s *ProjectService) DeleteProject(ctx context.Context, user *domain.User, projectID uuid.UUID) error {
	_, role, err := s.getProjectAndEffectiveRole(ctx, user, projectID)
	if err != nil {
		return err
	}

	if role != domain.ProjectRoleAdmin {
		return fmt.Errorf("%w: admin access required to delete project", ErrForbidden)
	}

	return s.projectRepo.Delete(ctx, projectID, user.ID)
}

// AddProjectMember assigns a user to a project with a role (executed by Team Admin or Project Admin)
func (s *ProjectService) AddProjectMember(ctx context.Context, user *domain.User, projectID, targetUserID uuid.UUID, role domain.ProjectRole) error {
	project, effectiveRole, err := s.getProjectAndEffectiveRole(ctx, user, projectID)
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

	// Ensure target user is already a member of the team
	if _, err := s.teamRepo.GetMember(ctx, project.TeamID, targetUserID); err != nil && !user.IsSuperadmin() {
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

	return s.projectRepo.AddMember(ctx, &domain.ProjectMember{
		ProjectID: projectID,
		UserID:    targetUserID,
		Role:      role,
	})
}

// RemoveProjectMember unassigns a user from a project (making it invisible to them)
func (s *ProjectService) RemoveProjectMember(ctx context.Context, user *domain.User, projectID, targetUserID uuid.UUID) error {
	_, effectiveRole, err := s.getProjectAndEffectiveRole(ctx, user, projectID)
	if err != nil {
		return err
	}

	if effectiveRole != domain.ProjectRoleAdmin {
		return fmt.Errorf("%w: admin access required to remove project members", ErrForbidden)
	}

	targetUser, err := s.teamService.GetUserByID(ctx, targetUserID)
	if err == nil && targetUser.IsSuperadmin() {
		return fmt.Errorf("%w: cannot remove superadmin from project", ErrForbidden)
	}

	return s.projectRepo.RemoveMember(ctx, projectID, targetUserID)
}

// ListProjectMembers lists members assigned to project
func (s *ProjectService) ListProjectMembers(ctx context.Context, user *domain.User, projectID uuid.UUID) ([]*domain.ProjectMember, error) {
	project, _, err := s.getProjectAndEffectiveRole(ctx, user, projectID)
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

// GetEffectiveRole returns the user's role on the project (admin, contributor, reader)
func (s *ProjectService) GetEffectiveRole(ctx context.Context, user *domain.User, projectID uuid.UUID) (domain.ProjectRole, error) {
	_, role, err := s.getProjectAndEffectiveRole(ctx, user, projectID)
	return role, err
}

func (s *ProjectService) getProjectAndEffectiveRole(ctx context.Context, user *domain.User, projectID uuid.UUID) (*domain.Project, domain.ProjectRole, error) {
	project, err := s.projectRepo.GetByID(ctx, projectID)
	if err != nil {
		return nil, "", err
	}

	if user.IsSuperadmin() {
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
