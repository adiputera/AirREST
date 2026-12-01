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
	ErrSuperadminRequired = errors.New("superadmin access required")
	ErrTeamAdminRequired  = errors.New("team admin access required")
	ErrForbidden          = errors.New("forbidden")
)

type TeamService struct {
	teamRepo *postgres.TeamRepository
	userRepo *postgres.UserRepository
}

func NewTeamService(teamRepo *postgres.TeamRepository, userRepo *postgres.UserRepository) *TeamService {
	return &TeamService{
		teamRepo: teamRepo,
		userRepo: userRepo,
	}
}

// CreateTeam can only be executed by Superadmin
func (s *TeamService) CreateTeam(ctx context.Context, user *domain.User, name, description string) (*domain.Team, error) {
	if !user.IsSuperadmin() {
		return nil, ErrSuperadminRequired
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

	if err := s.teamRepo.CreateWithAdmin(ctx, team, user.ID); err != nil {
		return nil, err
	}

	return team, nil
}

// UpdateTeam can only be executed by Superadmin
func (s *TeamService) UpdateTeam(ctx context.Context, user *domain.User, id uuid.UUID, name, description string) (*domain.Team, error) {
	if !user.IsSuperadmin() {
		return nil, ErrSuperadminRequired
	}

	team, err := s.teamRepo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}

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
	return team, nil
}

// DeleteTeam can only be executed by Superadmin
func (s *TeamService) DeleteTeam(ctx context.Context, user *domain.User, id uuid.UUID) error {
	if !user.IsSuperadmin() {
		return ErrSuperadminRequired
	}
	return s.teamRepo.Delete(ctx, id, user.ID)
}

// ListTeams returns teams accessible to user
func (s *TeamService) ListTeams(ctx context.Context, user *domain.User) ([]*domain.Team, error) {
	teams, err := s.teamRepo.ListForUser(ctx, user.ID, user.IsSuperadmin())
	if err != nil {
		return nil, err
	}
	if teams == nil {
		teams = make([]*domain.Team, 0)
	}
	return teams, nil
}

// GetTeam returns team if user has access
func (s *TeamService) GetTeam(ctx context.Context, user *domain.User, id uuid.UUID) (*domain.Team, error) {
	team, err := s.teamRepo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if !user.IsSuperadmin() {
		// Check membership
		if _, err := s.teamRepo.GetMember(ctx, id, user.ID); err != nil {
			return nil, ErrForbidden
		}
	}
	return team, nil
}

// CheckIfTeamAdmin returns true if user is superadmin or team admin
func (s *TeamService) CheckIfTeamAdmin(ctx context.Context, user *domain.User, teamID uuid.UUID) (bool, error) {
	if s.teamRepo != nil {
		if _, err := s.teamRepo.GetByID(ctx, teamID); err != nil {
			return false, err
		}
	}
	if user.IsSuperadmin() {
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

	// Verify target user exists
	targetUser, err := s.userRepo.GetByID(ctx, targetUserID)
	if err != nil {
		return fmt.Errorf("target user lookup failed: %w", err)
	}

	if targetUser.IsSuperadmin() {
		return fmt.Errorf("%w: cannot modify superadmin role in team", ErrForbidden)
	}

	return s.teamRepo.AddMember(ctx, &domain.TeamMember{
		TeamID: teamID,
		UserID: targetUserID,
		Role:   role,
	})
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

	targetUser, err := s.userRepo.GetByID(ctx, targetUserID)
	if err == nil && targetUser.IsSuperadmin() {
		return fmt.Errorf("%w: cannot remove superadmin from team", ErrForbidden)
	}

	return s.teamRepo.RemoveMember(ctx, teamID, targetUserID)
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
	if !user.IsSuperadmin() {
		_, err := s.teamRepo.GetMember(ctx, teamID, user.ID)
		if err != nil {
			return nil, ErrForbidden
		}
	}
	return s.teamRepo.ListMembers(ctx, teamID)
}
