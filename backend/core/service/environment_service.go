package service

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/repository/postgres"
	"github.com/google/uuid"
)

var (
	ErrEnvAccessDenied     = errors.New("insufficient project role to access this environment")
	ErrAdminRequiredForEnv = errors.New("admin role required to configure admin-restricted environment")
)

type EnvironmentService struct {
	envRepo           *postgres.EnvironmentRepository
	collectionService *CollectionService
	projectService    *ProjectService
	auditRepo         *postgres.AuditLogRepository
}

func NewEnvironmentService(
	envRepo *postgres.EnvironmentRepository,
	collectionService *CollectionService,
	projectService *ProjectService,
) *EnvironmentService {
	return &EnvironmentService{
		envRepo:           envRepo,
		collectionService: collectionService,
		projectService:    projectService,
	}
}

// SetAuditLogRepository configures optional append-only security audit logging.
func (s *EnvironmentService) SetAuditLogRepository(auditRepo *postgres.AuditLogRepository) {
	if s != nil {
		s.auditRepo = auditRepo
	}
}

// CanAccessEnv checks whether a user with a given project role meets the required min_role
func CanAccessEnv(userRole domain.ProjectRole, minRole domain.ProjectRole) bool {
	roleRank := map[domain.ProjectRole]int{
		domain.ProjectRoleAdmin:       4,
		domain.ProjectRoleMaintainer:  3,
		domain.ProjectRoleContributor: 2,
		domain.ProjectRoleReader:      1,
	}
	userRank := roleRank[userRole]
	minRank := roleRank[minRole]
	if minRank == 0 {
		minRank = 1 // default reader
	}
	return userRank >= minRank
}

func validateEnvironmentMinRole(minRole domain.ProjectRole) error {
	switch minRole {
	case domain.ProjectRoleAdmin, domain.ProjectRoleMaintainer, domain.ProjectRoleContributor, domain.ProjectRoleReader:
		return nil
	default:
		return newValidationError("min_role", "invalid min_role, must be admin, maintainer, contributor, or reader")
	}
}

// ValidateVariablesArray validates that an optional JSON payload is a JSON array of variable objects.
func ValidateVariablesArray(vars *json.RawMessage) error {
	if vars == nil {
		return nil
	}
	trimmed := bytes.TrimSpace(*vars)
	if len(trimmed) == 0 || !bytes.HasPrefix(trimmed, []byte("[")) {
		return newValidationError("variables", "variables must be a valid JSON array")
	}
	var varsList []json.RawMessage
	if err := json.Unmarshal(trimmed, &varsList); err != nil {
		return newValidationError("variables", "variables must be a valid JSON array")
	}
	for _, rawEl := range varsList {
		var obj map[string]any
		if err := json.Unmarshal(rawEl, &obj); err != nil || obj == nil {
			return newValidationError("variables", "variables must be an array of objects")
		}
	}
	return nil
}

func validateEnvironmentVariables(vars *json.RawMessage) error {
	return ValidateVariablesArray(vars)
}

// Create creates a new environment in a workspace or project
func (s *EnvironmentService) Create(ctx context.Context, user *domain.User, env *domain.Environment) error {
	if err := s.collectionService.CheckPermission(ctx, user, env.WorkspaceID, env.ProjectID, true); err != nil {
		return err
	}

	env.Name = strings.TrimSpace(env.Name)
	if err := ValidateName(env.Name); err != nil {
		return err
	}

	if env.MinRole == "" {
		env.MinRole = domain.ProjectRoleReader
	}

	if err := validateEnvironmentMinRole(env.MinRole); err != nil {
		return err
	}

	if err := validateEnvironmentVariables(env.Variables); err != nil {
		return err
	}

	if env.ProjectID != nil && !user.HasCapability(domain.CapWorkspaceBypass) {
		role, err := s.projectService.GetEffectiveRole(ctx, user, *env.ProjectID)
		if err != nil {
			return ErrForbidden
		}
		// Caller cannot create an environment with a min_role higher than their own role
		if !CanAccessEnv(role, env.MinRole) {
			return ErrEnvAccessDenied
		}
		if env.MinRole != domain.ProjectRoleReader && !CanModifyMinRole(role) {
			return ErrEnvAccessDenied
		}
	}

	setEnvCreatedActor(env, user)
	setEnvModifiedActor(env, user)
	return s.envRepo.Create(ctx, env)
}

// List lists all active environments for a workspace or project that the user has permission to see
func (s *EnvironmentService) List(ctx context.Context, user *domain.User, workspaceID, projectID *uuid.UUID) ([]*domain.Environment, error) {
	if err := s.collectionService.CheckPermission(ctx, user, workspaceID, projectID, false); err != nil {
		return nil, err
	}

	envs, err := s.envRepo.List(ctx, workspaceID, projectID)
	if err != nil {
		return nil, err
	}
	if envs == nil {
		envs = make([]*domain.Environment, 0)
	}

	// If project scoped and user lacks workspace:bypass, filter environments based on user's effective role
	if projectID != nil && !user.HasCapability(domain.CapWorkspaceBypass) {
		role, err := s.projectService.GetEffectiveRole(ctx, user, *projectID)
		if err != nil {
			return nil, ErrForbidden
		}

		filtered := make([]*domain.Environment, 0, len(envs))
		for _, env := range envs {
			if CanAccessEnv(role, env.MinRole) {
				filtered = append(filtered, env)
			}
		}
		return filtered, nil
	}

	return envs, nil
}

// Get gets an environment by ID if the user has permission to view it
func (s *EnvironmentService) Get(ctx context.Context, user *domain.User, id uuid.UUID) (*domain.Environment, error) {
	env, err := s.envRepo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if env.DeletedAt != nil {
		return nil, postgres.ErrEnvironmentNotFound
	}

	if err := s.collectionService.CheckPermission(ctx, user, env.WorkspaceID, env.ProjectID, false); err != nil {
		return nil, err
	}

	if env.ProjectID != nil && !user.HasCapability(domain.CapWorkspaceBypass) {
		role, err := s.projectService.GetEffectiveRole(ctx, user, *env.ProjectID)
		if err != nil {
			return nil, ErrForbidden
		}
		if !CanAccessEnv(role, env.MinRole) {
			return nil, ErrEnvAccessDenied
		}
	}

	return env, nil
}

// Update updates an environment with OCC base_version validation
func (s *EnvironmentService) Update(ctx context.Context, user *domain.User, env *domain.Environment, baseVersion int64) (*domain.Environment, error) {
	existing, err := s.envRepo.GetByID(ctx, env.ID)
	if err != nil {
		return nil, err
	}
	if existing.DeletedAt != nil {
		return nil, postgres.ErrEnvironmentNotFound
	}

	if err := s.collectionService.CheckPermission(ctx, user, existing.WorkspaceID, existing.ProjectID, true); err != nil {
		return nil, err
	}

	if existing.ProjectID != nil && !user.HasCapability(domain.CapWorkspaceBypass) {
		role, err := s.projectService.GetEffectiveRole(ctx, user, *existing.ProjectID)
		if err != nil {
			return nil, ErrForbidden
		}
		// Caller must be able to access existing environment
		if !CanAccessEnv(role, existing.MinRole) {
			return nil, ErrEnvAccessDenied
		}

		// Caller cannot set or escalate min_role higher than their own role
		if env.MinRole != "" && !CanAccessEnv(role, env.MinRole) {
			return nil, ErrEnvAccessDenied
		}

		// Modifying MinRole requires admin or maintainer role
		if env.MinRole != "" && env.MinRole != existing.MinRole {
			if !CanModifyMinRole(role) {
				return nil, ErrEnvAccessDenied
			}
		}
	}

	if strings.TrimSpace(env.Name) == "" {
		env.Name = existing.Name
	} else {
		env.Name = strings.TrimSpace(env.Name)
		if err := ValidateName(env.Name); err != nil {
			return nil, err
		}
	}
	if env.Variables == nil {
		env.Variables = existing.Variables
	} else if err := validateEnvironmentVariables(env.Variables); err != nil {
		return nil, err
	}
	if env.MinRole == "" {
		env.MinRole = existing.MinRole
	}
	if env.MinRole == "" {
		env.MinRole = domain.ProjectRoleReader
	}
	if err := validateEnvironmentMinRole(env.MinRole); err != nil {
		return nil, err
	}

	env.WorkspaceID = existing.WorkspaceID
	env.ProjectID = existing.ProjectID
	copyEnvCreatedActor(env, existing)
	env.CreatedAt = existing.CreatedAt
	setEnvModifiedActor(env, user)
	if baseVersion <= 0 {
		return existing, postgres.ErrVersionConflict
	}
	err = s.envRepo.Update(ctx, env, baseVersion)
	if err != nil {
		if errors.Is(err, postgres.ErrVersionConflict) {
			latest, _ := s.envRepo.GetByID(ctx, env.ID)
			return latest, err
		}
		return nil, err
	}

	prevMinRole := existing.MinRole
	if prevMinRole == "" {
		prevMinRole = domain.ProjectRoleReader
	}
	if env.MinRole != prevMinRole {
		var scopeTeamID *uuid.UUID
		meta := map[string]any{
			"name":              env.Name,
			"previous_min_role": prevMinRole,
			"new_min_role":      env.MinRole,
		}
		if existing.ProjectID != nil && s.collectionService != nil && s.collectionService.projectRepo != nil {
			if proj, projErr := s.collectionService.projectRepo.GetByID(ctx, *existing.ProjectID); projErr == nil {
				scopeTeamID = &proj.TeamID
				meta["project_name"] = proj.Name
				if s.collectionService.projectService != nil && s.collectionService.projectService.teamRepo != nil {
					if team, teamErr := s.collectionService.projectService.teamRepo.GetByID(ctx, proj.TeamID); teamErr == nil && team != nil {
						meta["team_name"] = team.Name
					}
				}
			}
		}
		recordSecurityAudit(ctx, s.auditRepo, user, domain.AuditActionEnvironmentMinRole, "environment", &env.ID, scopeTeamID, existing.ProjectID, meta)
	}

	return env, nil
}

// Delete soft deletes an environment (tombstone)
func (s *EnvironmentService) Delete(ctx context.Context, user *domain.User, id uuid.UUID) error {
	existing, err := s.envRepo.GetByID(ctx, id)
	if err != nil {
		return err
	}
	if existing.DeletedAt != nil {
		return postgres.ErrEnvironmentNotFound
	}

	if err := s.collectionService.CheckOperationPermission(ctx, user, existing.WorkspaceID, existing.ProjectID, domain.PermissionEnvDelete); err != nil {
		return err
	}

	if existing.ProjectID != nil && !user.HasCapability(domain.CapWorkspaceBypass) {
		role, err := s.projectService.GetEffectiveRole(ctx, user, *existing.ProjectID)
		if err != nil {
			return ErrForbidden
		}
		if !CanAccessEnv(role, existing.MinRole) {
			return ErrEnvAccessDenied
		}
	}

	return s.envRepo.SoftDelete(ctx, id, user.ID)
}
