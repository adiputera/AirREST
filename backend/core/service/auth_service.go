package service

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/mail"
	"strings"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/repository/postgres"
	"github.com/adiputera/airrest-backend/pkg/hasher"
	"github.com/adiputera/airrest-backend/pkg/token"
	"github.com/google/uuid"
)

var (
	ErrInvalidCredentials       = errors.New("invalid email or password")
	ErrEmailAlreadyExists       = errors.New("a user with this email already exists")
	ErrPasswordTooShort         = errors.New("password must be at least 8 characters long")
	ErrPasswordTooLong          = errors.New("password must not exceed 72 bytes")
	ErrInvalidEmail             = errors.New("invalid email address")
	ErrIncorrectCurrentPassword = errors.New("current password is incorrect")
	ErrNameRequired             = errors.New("name is required")
	ErrNameTooLong              = errors.New("name must not exceed 100 characters")
	ErrCannotDeleteSelf        = errors.New("cannot delete your own account")
	ErrCannotDeleteLastAdmin   = errors.New("cannot delete the last superadmin account")
	ErrCannotModifySelfRole    = errors.New("cannot change your own system role")
	ErrCannotDemoteLastAdmin   = errors.New("cannot demote the last superadmin account")
	ErrInvalidSystemRole       = errors.New("invalid system role")
)

func validateEmailAddress(raw string) (string, error) {
	email := strings.TrimSpace(strings.ToLower(raw))
	if email == "" || len(email) > 254 {
		return "", ErrInvalidEmail
	}
	address, err := mail.ParseAddress(email)
	if err != nil || address.Address != email {
		return "", ErrInvalidEmail
	}
	return email, nil
}

func validatePasswordStrength(password string) error {
	if len(password) < 8 {
		return ErrPasswordTooShort
	}
	if len(password) > 72 {
		return ErrPasswordTooLong
	}
	return nil
}

type authUserStore interface {
	GetByEmail(ctx context.Context, email string) (*domain.User, error)
	GetByID(ctx context.Context, id uuid.UUID) (*domain.User, error)
	TouchLastLogin(ctx context.Context, userID uuid.UUID, at time.Time) error
	TouchLastTokenRefresh(ctx context.Context, userID uuid.UUID, at time.Time) error
}

type AuthService struct {
	userRepo     *postgres.UserRepository
	authStore    authUserStore
	tokenManager *token.TokenManager
	auditRepo    *postgres.AuditLogRepository
}

func NewAuthService(userRepo *postgres.UserRepository, tokenManager *token.TokenManager) *AuthService {
	var store authUserStore
	if userRepo != nil {
		store = userRepo
	}
	return &AuthService{
		userRepo:     userRepo,
		authStore:    store,
		tokenManager: tokenManager,
	}
}

// SetAuditLogRepository attaches an append-only audit repository for administrative mutations.
func (s *AuthService) SetAuditLogRepository(auditRepo *postgres.AuditLogRepository) {
	s.auditRepo = auditRepo
}

type TokenPair struct {
	AccessToken  string    `json:"token"`
	RefreshToken string    `json:"refresh_token"`
	ExpiresAt    time.Time `json:"expires_at"`
}

func (s *AuthService) issueTokenPair(user *domain.User, tokenVersion int64) (*TokenPair, error) {
	accessToken, expiresAt, err := s.tokenManager.GenerateToken(user.ID, user.Email, string(user.Role), tokenVersion)
	if err != nil {
		return nil, fmt.Errorf("failed to generate access token: %w", err)
	}

	refreshToken, _, err := s.tokenManager.GenerateRefreshToken(user.ID, user.Email, string(user.Role), tokenVersion)
	if err != nil {
		return nil, fmt.Errorf("failed to generate refresh token: %w", err)
	}

	return &TokenPair{
		AccessToken:  accessToken,
		RefreshToken: refreshToken,
		ExpiresAt:    expiresAt,
	}, nil
}

// Register registers a new regular user, generates their default private workspace and JWT pair
func (s *AuthService) Register(ctx context.Context, email, password, name string) (*domain.User, *TokenPair, error) {
	validEmail, err := validateEmailAddress(email)
	if err != nil {
		return nil, nil, err
	}
	email = validEmail
	name = strings.TrimSpace(name)

	if err := validatePasswordStrength(password); err != nil {
		return nil, nil, err
	}
	if name == "" {
		name = strings.Split(email, "@")[0]
	}
	if len([]rune(name)) > 100 {
		return nil, nil, ErrNameTooLong
	}

	// Check if user already exists
	existing, err := s.userRepo.GetByEmail(ctx, email)
	if err == nil && existing != nil {
		return nil, nil, ErrEmailAlreadyExists
	}

	// Hash password
	pwdHash, err := hasher.HashPassword(password)
	if err != nil {
		return nil, nil, fmt.Errorf("failed to hash password: %w", err)
	}

	newUser := &domain.User{
		ID:           uuid.New(),
		Email:        email,
		PasswordHash: pwdHash,
		Name:         name,
		Role:         domain.RoleUser,
	}

	if _, err := s.userRepo.CreateWithDefaultWorkspace(ctx, newUser, "Default Workspace"); err != nil {
		if errors.Is(err, postgres.ErrUserAlreadyExists) {
			return nil, nil, ErrEmailAlreadyExists
		}
		return nil, nil, fmt.Errorf("failed to create user: %w", err)
	}

	tokens, err := s.issueTokenPair(newUser, newUser.TokenVersion)
	if err != nil {
		return nil, nil, err
	}

	return newUser, tokens, nil
}

const dummyPasswordHash = "$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy"

// Login authenticates a user and returns a signed JWT pair
func (s *AuthService) Login(ctx context.Context, email, password string) (*domain.User, *TokenPair, error) {
	email = strings.TrimSpace(strings.ToLower(email))

	user, err := s.authStore.GetByEmail(ctx, email)
	if err != nil {
		if errors.Is(err, postgres.ErrUserNotFound) {
			_ = hasher.CheckPassword(password, dummyPasswordHash)
			return nil, nil, ErrInvalidCredentials
		}
		return nil, nil, fmt.Errorf("failed to look up user: %w", err)
	}

	if !hasher.CheckPassword(password, user.PasswordHash) {
		return nil, nil, ErrInvalidCredentials
	}

	tokens, err := s.issueTokenPair(user, user.TokenVersion)
	if err != nil {
		return nil, nil, err
	}

	now := time.Now().UTC()
	if err := s.authStore.TouchLastLogin(ctx, user.ID, now); err != nil {
		slog.Warn("failed to record last_login_at", "user_id", user.ID, "error", err)
	} else {
		user.LastLoginAt = &now
	}

	return user, tokens, nil
}

// RefreshToken validates a refresh token and generates a new access token and renewed refresh token
func (s *AuthService) RefreshToken(ctx context.Context, refreshTokenStr string) (*domain.User, *TokenPair, error) {
	claims, err := s.tokenManager.ValidateRefreshToken(refreshTokenStr)
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %v", token.ErrInvalidRefreshToken, err)
	}

	user, err := s.authStore.GetByID(ctx, claims.UserID)
	if err != nil {
		if errors.Is(err, postgres.ErrUserNotFound) {
			return nil, nil, fmt.Errorf("%w: user not found or deactivated", token.ErrInvalidRefreshToken)
		}
		return nil, nil, fmt.Errorf("failed to load user for refresh: %w", err)
	}
	if user == nil {
		return nil, nil, fmt.Errorf("%w: user not found or deactivated", token.ErrInvalidRefreshToken)
	}

	if claims.TokenVersion == nil || *claims.TokenVersion != user.TokenVersion {
		return nil, nil, token.ErrInvalidRefreshToken
	}

	tokens, err := s.issueTokenPair(user, user.TokenVersion)
	if err != nil {
		return nil, nil, err
	}

	now := time.Now().UTC()
	if err := s.authStore.TouchLastTokenRefresh(ctx, user.ID, now); err != nil {
		slog.Warn("failed to record last_token_refresh_at", "user_id", user.ID, "error", err)
	} else {
		user.LastTokenRefreshAt = &now
	}

	return user, tokens, nil
}

// BootstrapSuperadmin creates the initial Superadmin if no superadmin exists yet
func (s *AuthService) BootstrapSuperadmin(ctx context.Context, email, password, name string) error {
	count, err := s.userRepo.CountSuperadmins(ctx)
	if err != nil {
		return fmt.Errorf("failed to check superadmin count: %w", err)
	}

	if count > 0 {
		slog.Info("superadmin account already exists, skipping bootstrap")
		return nil
	}

	email = strings.TrimSpace(strings.ToLower(email))
	address, err := mail.ParseAddress(email)
	if err != nil || address.Address != email || len(password) < 12 || len(password) > 72 || password == "SuperadminSecurePassword123!" {
		return errors.New("initial administrator requires explicit valid SUPERADMIN_EMAIL and a unique SUPERADMIN_PASSWORD of 12 to 72 bytes")
	}
	slog.Info("bootstrapping initial superadmin account", "email", email)

	pwdHash, err := hasher.HashPassword(password)
	if err != nil {
		return fmt.Errorf("failed to hash superadmin password: %w", err)
	}

	superUser := &domain.User{
		ID:           uuid.New(),
		Email:        email,
		PasswordHash: pwdHash,
		Name:         name,
		Role:         domain.RoleSuperadmin,
	}

	if _, err := s.userRepo.CreateWithDefaultWorkspace(ctx, superUser, "Default Workspace"); err != nil {
		// Concurrent cold starts may race between the count check and the insert.
		// If another instance already created a superadmin, treat bootstrap as complete.
		if recount, countErr := s.userRepo.CountSuperadmins(ctx); countErr == nil && recount > 0 {
			slog.Info("superadmin account bootstrapped concurrently by another instance")
			return nil
		}
		return fmt.Errorf("failed to create superadmin user: %w", err)
	}

	slog.Info("superadmin account successfully bootstrapped")
	return nil
}

// CreateUserByAdmin creates a user directly by superadmin with specified role.
func (s *AuthService) CreateUserByAdmin(ctx context.Context, email, password, name string, role domain.SystemRole) (*domain.User, error) {
	return s.CreateUserByAdminWithActor(ctx, nil, email, password, name, role)
}

// CreateUserByAdminWithActor creates a user directly by superadmin and records the provisioning actor.
func (s *AuthService) CreateUserByAdminWithActor(ctx context.Context, actorID *uuid.UUID, email, password, name string, role domain.SystemRole) (*domain.User, error) {
	validEmail, err := validateEmailAddress(email)
	if err != nil {
		return nil, err
	}
	email = validEmail
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, ErrNameRequired
	}
	if len([]rune(name)) > 100 {
		return nil, ErrNameTooLong
	}

	existing, err := s.userRepo.GetByEmail(ctx, email)
	if err == nil && existing != nil {
		return nil, ErrEmailAlreadyExists
	} else if err != nil && !errors.Is(err, postgres.ErrUserNotFound) {
		return nil, fmt.Errorf("failed to check existing user: %w", err)
	}

	if err := validatePasswordStrength(password); err != nil {
		return nil, err
	}

	pwdHash, err := hasher.HashPassword(password)
	if err != nil {
		return nil, fmt.Errorf("failed to hash password: %w", err)
	}

	newUser := &domain.User{
		ID:             uuid.New(),
		Email:          email,
		PasswordHash:   pwdHash,
		Name:           name,
		Role:           role,
		CreatedBy:      actorID,
		LastModifiedBy: actorID,
	}

	if _, err := s.userRepo.CreateWithDefaultWorkspace(ctx, newUser, "Default Workspace"); err != nil {
		if errors.Is(err, postgres.ErrUserAlreadyExists) {
			return nil, ErrEmailAlreadyExists
		}
		return nil, fmt.Errorf("failed to create user: %w", err)
	}

	return newUser, nil
}

// ListUsers returns all active users in the system (for superadmin).
func (s *AuthService) ListUsers(ctx context.Context) ([]*domain.User, error) {
	return s.userRepo.ListByStatus(ctx, "active")
}

// ListUsersByStatus returns users filtered by "active", "inactive", or "all".
func (s *AuthService) ListUsersByStatus(ctx context.Context, status string) ([]*domain.User, error) {
	return s.userRepo.ListByStatus(ctx, status)
}

// ListUsersByStatusForActor returns users visible to actor according to their system capabilities.
func (s *AuthService) ListUsersByStatusForActor(ctx context.Context, actor *domain.User, status string) ([]*domain.User, error) {
	if actor == nil || !actor.HasCapability(domain.CapUsersRead) {
		return nil, ErrForbidden
	}
	if actor.HasCapability(domain.CapUsersManageAll) || actor.HasCapability(domain.CapUsersReadAll) {
		return s.userRepo.ListByStatus(ctx, status)
	}
	return s.userRepo.ListScopedForAdmin(ctx, actor.ID, status)
}

// ListAuditLogs returns immutable security audit events for audit:read actors.
func (s *AuthService) ListAuditLogs(ctx context.Context, actor *domain.User, filter postgres.AuditLogFilter) ([]*domain.SecurityAuditLog, error) {
	if actor == nil || !actor.HasCapability(domain.CapAuditRead) {
		return nil, ErrForbidden
	}
	if s.auditRepo == nil {
		return []*domain.SecurityAuditLog{}, nil
	}
	return s.auditRepo.List(ctx, filter)
}

// ListAuditLogFilterOptions returns actor, team, and project filter choices (including soft-deleted entities) for audit:read actors.
func (s *AuthService) ListAuditLogFilterOptions(ctx context.Context, actor *domain.User) (*domain.AuditLogFilterOptions, error) {
	if actor == nil || !actor.HasCapability(domain.CapAuditRead) {
		return nil, ErrForbidden
	}
	if s.auditRepo == nil {
		return &domain.AuditLogFilterOptions{
			TargetTypes: []string{},
			Actions:     []string{},
			Actors:      []domain.AuditFilterActorOption{},
			Teams:       []domain.AuditFilterTeamOption{},
			Projects:    []domain.AuditFilterProjectOption{},
		}, nil
	}
	return s.auditRepo.ListFilterOptions(ctx)
}

// GetUserByID returns user by ID
func (s *AuthService) GetUserByID(ctx context.Context, id uuid.UUID) (*domain.User, error) {
	return s.userRepo.GetByID(ctx, id)
}

// UpdateProfile updates the display name and avatar URL of a user
func (s *AuthService) UpdateProfile(ctx context.Context, userID uuid.UUID, name string, avatarURL *string) (*domain.User, error) {
	return s.UpdateProfileByAdmin(ctx, userID, userID, name, avatarURL)
}

// UpdateProfileByAdmin updates a target user's display name and avatar URL while recording the actor.
func (s *AuthService) UpdateProfileByAdmin(ctx context.Context, actorID, userID uuid.UUID, name string, avatarURL *string) (*domain.User, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, ErrNameRequired
	}
	if len([]rune(name)) > 100 {
		return nil, ErrNameTooLong
	}
	return s.userRepo.UpdateProfileWithActor(ctx, userID, actorID, name, avatarURL)
}

func canActorManageTargetRole(actor *domain.User, targetRole domain.SystemRole) bool {
	return domain.CanActorManageTargetRole(actor, targetRole)
}

// CreateUserByActor creates a new user while enforcing the actor's role provisioning boundaries.
func (s *AuthService) CreateUserByActor(ctx context.Context, actor *domain.User, email, password, name string, role domain.SystemRole) (*domain.User, error) {
	if actor == nil || !actor.HasCapability(domain.CapUsersCreate) {
		return nil, ErrForbidden
	}
	if !domain.IsValidSystemRole(role) {
		return nil, ErrInvalidSystemRole
	}
	if !canActorManageTargetRole(actor, role) {
		return nil, fmt.Errorf("%w: insufficient permissions to provision %s account", ErrForbidden, role)
	}
	created, err := s.CreateUserByAdminWithActor(ctx, &actor.ID, email, password, name, role)
	if err != nil {
		return nil, err
	}
	recordSecurityAudit(ctx, s.auditRepo, actor, domain.AuditActionUserCreate, "user", &created.ID, nil, nil, map[string]any{
		"email": created.Email,
		"role":  created.Role,
	})
	return created, nil
}

// UpdateProfileByActor updates a target user's profile after atomically verifying target-role management boundaries.
func (s *AuthService) UpdateProfileByActor(ctx context.Context, actor *domain.User, targetUserID uuid.UUID, name string, avatarURL *string) (*domain.User, error) {
	if actor == nil || !actor.HasCapability(domain.CapUsersUpdate) {
		return nil, ErrForbidden
	}
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, ErrNameRequired
	}
	if len([]rune(name)) > 100 {
		return nil, ErrNameTooLong
	}
	updated, err := s.userRepo.UpdateProfileForActor(ctx, targetUserID, actor, name, avatarURL)
	if err != nil {
		if errors.Is(err, postgres.ErrTargetRoleForbidden) {
			return nil, fmt.Errorf("%w: insufficient permissions to update target account", ErrForbidden)
		}
		return nil, err
	}
	recordSecurityAudit(ctx, s.auditRepo, actor, domain.AuditActionUserUpdate, "user", &targetUserID, nil, nil, map[string]any{
		"target_email": updated.Email,
		"target_role":  updated.Role,
	})
	return updated, nil
}

// ChangePassword verifies the current password, revokes other sessions, and returns a replacement token pair.
func (s *AuthService) ChangePassword(ctx context.Context, userID uuid.UUID, currentPassword, newPassword string) (*domain.User, *TokenPair, error) {
	if err := validatePasswordStrength(newPassword); err != nil {
		return nil, nil, err
	}

	user, err := s.userRepo.GetByID(ctx, userID)
	if err != nil {
		return nil, nil, err
	}

	if !hasher.CheckPassword(currentPassword, user.PasswordHash) {
		return nil, nil, ErrIncorrectCurrentPassword
	}

	newHash, err := hasher.HashPassword(newPassword)
	if err != nil {
		return nil, nil, fmt.Errorf("failed to hash new password: %w", err)
	}

	// Generate tokens for the exact version that the conditional update will install.
	// If another password change wins first, the update fails and these tokens are never returned.
	newVersion := user.TokenVersion + 1
	tokens, err := s.issueTokenPair(user, newVersion)
	if err != nil {
		return nil, nil, err
	}

	if err := s.userRepo.UpdatePassword(ctx, userID, newHash, &user.TokenVersion); err != nil {
		return nil, nil, err
	}
	user.TokenVersion = newVersion
	return user, tokens, nil
}

// ResetPasswordByAdmin allows superadmin to reset any user's password without requiring current password.
func (s *AuthService) ResetPasswordByAdmin(ctx context.Context, userID uuid.UUID, newPassword string) error {
	return s.ResetPasswordByAdminWithActor(ctx, userID, userID, newPassword)
}

// ResetPasswordByAdminWithActor resets a user's password while recording the admin actor.
func (s *AuthService) ResetPasswordByAdminWithActor(ctx context.Context, actorID, userID uuid.UUID, newPassword string) error {
	if err := validatePasswordStrength(newPassword); err != nil {
		return err
	}

	if _, err := s.userRepo.GetByID(ctx, userID); err != nil {
		return err
	}

	newHash, err := hasher.HashPassword(newPassword)
	if err != nil {
		return fmt.Errorf("failed to hash new password: %w", err)
	}

	return s.userRepo.UpdatePasswordWithActor(ctx, userID, actorID, newHash, nil)
}

// ResetPasswordByActor resets a target user's password after atomically enforcing target-role management boundaries.
func (s *AuthService) ResetPasswordByActor(ctx context.Context, actor *domain.User, targetUserID uuid.UUID, newPassword string) error {
	if actor == nil || !actor.HasCapability(domain.CapUsersUpdate) {
		return ErrForbidden
	}
	if err := validatePasswordStrength(newPassword); err != nil {
		return err
	}
	newHash, err := hasher.HashPassword(newPassword)
	if err != nil {
		return fmt.Errorf("failed to hash new password: %w", err)
	}
	targetRole, targetEmail, err := s.userRepo.ResetPasswordForActor(ctx, targetUserID, actor, newHash)
	if err != nil {
		if errors.Is(err, postgres.ErrTargetRoleForbidden) {
			return fmt.Errorf("%w: insufficient permissions to reset password for target account", ErrForbidden)
		}
		return err
	}
	recordSecurityAudit(ctx, s.auditRepo, actor, domain.AuditActionUserPasswordReset, "user", &targetUserID, nil, nil, map[string]any{
		"target_email": targetEmail,
		"target_role":  targetRole,
	})
	return nil
}

// SearchUsers searches non-superadmin users by email or name (minimum 2 non-wildcard characters query)
func (s *AuthService) SearchUsers(ctx context.Context, query string) ([]*domain.UserSearchResult, error) {
	query = strings.TrimSpace(query)
	nonWildcard := 0
	for _, r := range query {
		if r != '%' && r != '_' && r != '\\' {
			nonWildcard++
		}
	}
	if nonWildcard < 2 {
		return []*domain.UserSearchResult{}, nil
	}
	return s.userRepo.SearchUsers(ctx, query, 20)
}

// DeleteUserByAdmin soft-deletes a user from the platform while preserving audit history and personal workspaces.
func (s *AuthService) DeleteUserByAdmin(ctx context.Context, adminID, targetUserID uuid.UUID) error {
	if adminID == targetUserID {
		return ErrCannotDeleteSelf
	}

	targetUser, err := s.userRepo.GetByID(ctx, targetUserID)
	if err != nil {
		return err
	}

	if targetUser.IsSuperadmin() {
		count, err := s.userRepo.CountSuperadmins(ctx)
		if err != nil {
			return fmt.Errorf("failed to count superadmins: %w", err)
		}
		if count <= 1 {
			return ErrCannotDeleteLastAdmin
		}
	}

	return s.userRepo.Delete(ctx, targetUserID, adminID)
}

// DeleteUserByActor soft-deletes a target user after atomically enforcing target-role boundaries.
func (s *AuthService) DeleteUserByActor(ctx context.Context, actor *domain.User, targetUserID uuid.UUID) error {
	if actor == nil || !actor.HasCapability(domain.CapUsersDelete) {
		return ErrForbidden
	}
	if actor.ID == targetUserID {
		return ErrCannotDeleteSelf
	}
	targetRole, targetEmail, err := s.userRepo.DeleteForActor(ctx, targetUserID, actor)
	if err != nil {
		if errors.Is(err, postgres.ErrTargetRoleForbidden) {
			return fmt.Errorf("%w: insufficient permissions to deactivate target account", ErrForbidden)
		}
		if errors.Is(err, postgres.ErrLastSuperadminProtected) {
			return ErrCannotDeleteLastAdmin
		}
		return err
	}
	recordSecurityAudit(ctx, s.auditRepo, actor, domain.AuditActionUserDeactivate, "user", &targetUserID, nil, nil, map[string]any{
		"target_email": targetEmail,
		"target_role":  targetRole,
	})
	return nil
}

// ReactivateUserByAdmin restores a previously deactivated user account.
func (s *AuthService) ReactivateUserByAdmin(ctx context.Context, adminID, targetUserID uuid.UUID) (*domain.User, error) {
	u, err := s.userRepo.Reactivate(ctx, targetUserID, adminID, "Default Workspace")
	if err != nil {
		if errors.Is(err, postgres.ErrUserAlreadyExists) {
			return nil, ErrEmailAlreadyExists
		}
		return nil, err
	}
	return u, nil
}

// ReactivateUserByActor restores a deactivated user account after atomically enforcing target-role boundaries.
func (s *AuthService) ReactivateUserByActor(ctx context.Context, actor *domain.User, targetUserID uuid.UUID) (*domain.User, error) {
	if actor == nil || !actor.HasCapability(domain.CapUsersDelete) {
		return nil, ErrForbidden
	}
	u, err := s.userRepo.ReactivateForActor(ctx, targetUserID, actor, "Default Workspace")
	if err != nil {
		if errors.Is(err, postgres.ErrTargetRoleForbidden) {
			return nil, fmt.Errorf("%w: insufficient permissions to reactivate target account", ErrForbidden)
		}
		if errors.Is(err, postgres.ErrUserAlreadyExists) {
			return nil, ErrEmailAlreadyExists
		}
		return nil, err
	}
	recordSecurityAudit(ctx, s.auditRepo, actor, domain.AuditActionUserReactivate, "user", &targetUserID, nil, nil, map[string]any{
		"target_email": u.Email,
		"target_role":  u.Role,
	})
	return u, nil
}

// UpdateUserRoleByActor updates a user's system role (requires users:manage_all) and revokes existing sessions.
func (s *AuthService) UpdateUserRoleByActor(ctx context.Context, actor *domain.User, targetUserID uuid.UUID, newRole domain.SystemRole) (*domain.User, error) {
	if actor == nil || !actor.HasCapability(domain.CapUsersManageAll) {
		return nil, ErrForbidden
	}
	if !domain.IsValidSystemRole(newRole) {
		return nil, ErrInvalidSystemRole
	}
	if actor.ID == targetUserID {
		return nil, ErrCannotModifySelfRole
	}
	if !canActorManageTargetRole(actor, newRole) {
		return nil, fmt.Errorf("%w: insufficient permissions to assign %s role", ErrForbidden, newRole)
	}
	u, prevRole, err := s.userRepo.UpdateRoleForActor(ctx, targetUserID, actor, newRole)
	if err != nil {
		if errors.Is(err, postgres.ErrTargetRoleForbidden) {
			return nil, fmt.Errorf("%w: insufficient permissions to modify target account role", ErrForbidden)
		}
		if errors.Is(err, postgres.ErrLastSuperadminProtected) {
			return nil, ErrCannotDemoteLastAdmin
		}
		return nil, err
	}
	recordSecurityAudit(ctx, s.auditRepo, actor, domain.AuditActionUserRoleChange, "user", &targetUserID, nil, nil, map[string]any{
		"target_email":  u.Email,
		"previous_role": prevRole,
		"new_role":      newRole,
	})
	return u, nil
}
