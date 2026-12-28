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

var (
	ErrTeamAdminRequired  = errors.New("team admin access required")
	ErrForbidden          = errors.New("forbidden")
)

type TeamService struct {
	teamRepo  *postgres.TeamRepository
	userRepo  *postgres.UserRepository
	auditRepo *postgres.AuditLogRepository
}

func NewTeamService(teamRepo *postgres.TeamRepository, userRepo *postgres.UserRepository) *TeamService {
	return &TeamService{
		teamRepo: teamRepo,
		userRepo: userRepo,
	}
}

// SetAuditLogRepository attaches an append-only audit repository for team membership mutations.
func (s *TeamService) SetAuditLogRepository(auditRepo *postgres.AuditLogRepository) {
	s.auditRepo = auditRepo
}

// CreateTeam creates a new team and assigns the creator as team admin.
func (s *TeamService) CreateTeam(ctx context.Context, user *domain.User, name, description string) (*domain.Team, error) {
	if !user.HasCapability(domain.CapTeamsCreate) {
		return nil, fmt.Errorf("%w: system permission teams:create required", ErrForbidden)
	}

	name = strings.TrimSpace(name)
	if err := ValidateName(name); err != nil {
		return nil, err
	}

	var desc *string
	if trimmedDesc := strings.TrimSpace(description); trimmedDesc != "" {
		desc = &trimmedDesc
	}

	team := &domain.Team{
		ID:          uuid.New(),
		Name:        name,
		Description: desc,
		CreatedBy:   user.ID,
	}
	setTeamCreatedActor(team, user)
	setTeamModifiedActor(team, user)

	autoJoined := true
	if user.HasCapability(domain.CapTeamsManageAll) && !user.HasCapability(domain.CapWorkspaceBypass) {
		autoJoined = false
		if err := s.teamRepo.Create(ctx, team); err != nil {
			return nil, err
		}
	} else {
		if err := s.teamRepo.CreateWithAdmin(ctx, team, user.ID); err != nil {
			return nil, err
		}
		role := domain.TeamRoleAdmin
		team.UserRole = &role
	}

	recordSecurityAudit(ctx, s.auditRepo, user, domain.AuditActionTeamCreate, "team", &team.ID, &team.ID, nil, map[string]any{
		"name":        team.Name,
		"auto_joined": autoJoined,
	})
	return team, nil
}

// UpdateTeam updates team name and description (allowed for teams:manage_all or Team Admin).
func (s *TeamService) UpdateTeam(ctx context.Context, user *domain.User, id uuid.UUID, name, description string) (*domain.Team, error) {
	if !user.HasCapability(domain.CapTeamsManageAll) {
		isAdmin, err := s.CheckIfTeamAdmin(ctx, user, id)
		if err != nil {
			return nil, err
		}
		if !isAdmin {
			return nil, ErrTeamAdminRequired
		}
	}

	team, err := s.teamRepo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	previousName := team.Name

	name = strings.TrimSpace(name)
	if err := ValidateName(name); err != nil {
		return nil, err
	}
	team.Name = name

	descTrimmed := strings.TrimSpace(description)
	if descTrimmed != "" {
		team.Description = &descTrimmed
	} else {
		team.Description = nil
	}
	setTeamModifiedActor(team, user)

	if err := s.teamRepo.Update(ctx, team); err != nil {
		return nil, err
	}
	recordSecurityAudit(ctx, s.auditRepo, user, domain.AuditActionTeamUpdate, "team", &team.ID, &team.ID, nil, map[string]any{
		"previous_name": previousName,
		"name":          team.Name,
	})
	return team, nil
}

// DeleteTeam soft-deletes a team (allowed for teams:manage_all or teams:delete + Team Admin).
func (s *TeamService) DeleteTeam(ctx context.Context, user *domain.User, id uuid.UUID) error {
	if !user.HasCapability(domain.CapTeamsManageAll) {
		if !user.HasCapability(domain.CapTeamsDelete) {
			return fmt.Errorf("%w: system permission teams:delete required", ErrForbidden)
		}
		isAdmin, err := s.CheckIfTeamAdmin(ctx, user, id)
		if err != nil {
			return err
		}
		if !isAdmin {
			return ErrTeamAdminRequired
		}
	}
	team, err := s.teamRepo.GetByID(ctx, id)
	if err != nil {
		return err
	}
	if err := s.teamRepo.Delete(ctx, id, user.ID); err != nil {
		return err
	}
	recordSecurityAudit(ctx, s.auditRepo, user, domain.AuditActionTeamDelete, "team", &id, &id, nil, map[string]any{
		"name": team.Name,
	})
	return nil
}

// ListTeams returns teams accessible to user in management or read-only compliance scope.
func (s *TeamService) ListTeams(ctx context.Context, user *domain.User) ([]*domain.Team, error) {
	teams, err := s.teamRepo.ListForUserWithVisibility(
		ctx,
		user.ID,
		user.HasCapability(domain.CapWorkspaceBypass),
		user.HasCapability(domain.CapTeamsManageAll) || user.HasCapability(domain.CapTeamsReadAll),
	)
	if err != nil {
		return nil, err
	}
	if teams == nil {
		teams = make([]*domain.Team, 0)
	}
	return teams, nil
}

// ListTeamsForWorkspace returns teams accessible to user as workspace scopes (only teams with explicit membership unless workspace:bypass).
func (s *TeamService) ListTeamsForWorkspace(ctx context.Context, user *domain.User) ([]*domain.Team, error) {
	teams, err := s.teamRepo.ListForUser(ctx, user.ID, user.HasCapability(domain.CapWorkspaceBypass))
	if err != nil {
		return nil, err
	}
	if teams == nil {
		teams = make([]*domain.Team, 0)
	}
	return teams, nil
}

// GetTeam returns team if user has access, populating UserRole according to explicit membership or workspace bypass.
func (s *TeamService) GetTeam(ctx context.Context, user *domain.User, id uuid.UUID) (*domain.Team, error) {
	team, err := s.teamRepo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	member, memberErr := s.teamRepo.GetMember(ctx, id, user.ID)
	if memberErr == nil {
		role := member.Role
		team.UserRole = &role
		return team, nil
	}
	if user.HasCapability(domain.CapWorkspaceBypass) {
		role := domain.TeamRoleAdmin
		team.UserRole = &role
		return team, nil
	}
	if !user.HasCapability(domain.CapTeamsManageAll) && !user.HasCapability(domain.CapTeamsReadAll) {
		return nil, ErrForbidden
	}
	return team, nil
}

// CheckIfExplicitTeamAdmin reports whether user holds an explicit TeamRoleAdmin row in team_members.
func (s *TeamService) CheckIfExplicitTeamAdmin(ctx context.Context, user *domain.User, teamID uuid.UUID) (bool, error) {
	if s.teamRepo == nil || user == nil {
		return false, nil
	}
	member, err := s.teamRepo.GetMember(ctx, teamID, user.ID)
	if err != nil {
		return false, nil
	}
	return member.Role == domain.TeamRoleAdmin, nil
}

// CheckIfTeamAdmin returns true if user has global team management capability or is team admin
func (s *TeamService) CheckIfTeamAdmin(ctx context.Context, user *domain.User, teamID uuid.UUID) (bool, error) {
	if s.teamRepo == nil {
		if user.HasCapability(domain.CapTeamsManageAll) {
			return true, nil
		}
		return false, nil
	}
	if _, err := s.teamRepo.GetByID(ctx, teamID); err != nil {
		return false, err
	}
	if user.HasCapability(domain.CapTeamsManageAll) {
		return true, nil
	}
	member, err := s.teamRepo.GetMember(ctx, teamID, user.ID)
	if err != nil {
		return false, nil
	}
	return member.Role == domain.TeamRoleAdmin, nil
}

// AddMember adds or updates member in team (executed by Superadmin or Team Admin)
func (s *TeamService) AddMember(ctx context.Context, user *domain.User, teamID, targetUserID uuid.UUID, role domain.TeamRole) error {
	isAdmin, err := s.CheckIfTeamAdmin(ctx, user, teamID)
	if err != nil {
		if errors.Is(err, postgres.ErrTeamNotFound) {
			return err
		}
		return ErrTeamAdminRequired
	}
	if !isAdmin {
		return ErrTeamAdminRequired
	}
	if role != domain.TeamRoleAdmin && role != domain.TeamRoleMember {
		return newValidationError("role", "invalid team role, must be admin or member")
	}

	isNonBypassGlobalManager := user.HasCapability(domain.CapTeamsManageAll) && !user.HasCapability(domain.CapWorkspaceBypass)
	isExplicitTeamAdmin := false
	if isNonBypassGlobalManager {
		isExplicitTeamAdmin, _ = s.CheckIfExplicitTeamAdmin(ctx, user, teamID)
		if !isExplicitTeamAdmin && targetUserID == user.ID {
			return fmt.Errorf("%w: access managers cannot self-assign to teams", ErrForbidden)
		}
	}

	// Verify target user exists
	targetUser, err := s.userRepo.GetByID(ctx, targetUserID)
	if err != nil {
		return fmt.Errorf("target user lookup failed: %w", err)
	}

	if targetUser.IsSuperadmin() {
		return fmt.Errorf("%w: cannot modify superadmin role in team", ErrForbidden)
	}
	if isNonBypassGlobalManager && !isExplicitTeamAdmin && targetUser.Role == domain.RoleAccessManager {
		return fmt.Errorf("%w: access managers cannot assign peer access_manager accounts without explicit team admin membership", ErrForbidden)
	}

	actorID := user.ID
	if err := s.teamRepo.AddMember(ctx, &domain.TeamMember{
		TeamID:         teamID,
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
	}
	if s.teamRepo != nil {
		if team, teamErr := s.teamRepo.GetByID(ctx, teamID); teamErr == nil && team != nil {
			meta["team_name"] = team.Name
		}
	}
	recordSecurityAudit(ctx, s.auditRepo, user, domain.AuditActionTeamMemberAdd, "team_member", &targetUserID, &teamID, nil, meta)
	return nil
}

// RemoveMember removes a member from team (executed by Superadmin or Team Admin)
func (s *TeamService) RemoveMember(ctx context.Context, user *domain.User, teamID, targetUserID uuid.UUID) error {
	isAdmin, err := s.CheckIfTeamAdmin(ctx, user, teamID)
	if err != nil {
		if errors.Is(err, postgres.ErrTeamNotFound) {
			return err
		}
		return ErrTeamAdminRequired
	}
	if !isAdmin {
		return ErrTeamAdminRequired
	}

	isNonBypassGlobalManager := user.HasCapability(domain.CapTeamsManageAll) && !user.HasCapability(domain.CapWorkspaceBypass)
	isExplicitTeamAdmin := false
	if isNonBypassGlobalManager {
		isExplicitTeamAdmin, _ = s.CheckIfExplicitTeamAdmin(ctx, user, teamID)
		if !isExplicitTeamAdmin && targetUserID == user.ID {
			return fmt.Errorf("%w: access managers cannot remove themselves from teams", ErrForbidden)
		}
	}

	targetUser, err := s.userRepo.GetByID(ctx, targetUserID)
	if err == nil && targetUser.IsSuperadmin() {
		return fmt.Errorf("%w: cannot remove superadmin from team", ErrForbidden)
	}
	if isNonBypassGlobalManager && !isExplicitTeamAdmin && err == nil && targetUser != nil && targetUser.Role == domain.RoleAccessManager {
		return fmt.Errorf("%w: access managers cannot remove peer access_manager accounts without explicit team admin membership", ErrForbidden)
	}

	if err := s.teamRepo.RemoveMember(ctx, teamID, targetUserID); err != nil {
		return err
	}
	var targetEmail string
	if targetUser != nil {
		targetEmail = targetUser.Email
	}
	meta := map[string]any{
		"target_email": targetEmail,
	}
	if s.teamRepo != nil {
		if team, teamErr := s.teamRepo.GetByID(ctx, teamID); teamErr == nil && team != nil {
			meta["team_name"] = team.Name
		}
	}
	recordSecurityAudit(ctx, s.auditRepo, user, domain.AuditActionTeamMemberRemove, "team_member", &targetUserID, &teamID, nil, meta)
	return nil
}

// GetUserByID retrieves a user by ID
func (s *TeamService) GetUserByID(ctx context.Context, userID uuid.UUID) (*domain.User, error) {
	return s.userRepo.GetByID(ctx, userID)
}

// ListMembers lists members in a team
func (s *TeamService) ListMembers(ctx context.Context, user *domain.User, teamID uuid.UUID) ([]*domain.TeamMember, error) {
	if s.teamRepo != nil {
		if _, err := s.teamRepo.GetByID(ctx, teamID); err != nil {
			return nil, err
		}
	}
	if !user.HasCapability(domain.CapTeamsManageAll) && !user.HasCapability(domain.CapTeamsReadAll) {
		_, err := s.teamRepo.GetMember(ctx, teamID, user.ID)
		if err != nil {
			return nil, ErrForbidden
		}
	}
	return s.teamRepo.ListMembers(ctx, teamID)
}
