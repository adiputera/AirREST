package handler

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/middleware"
	"github.com/adiputera/airrest-backend/core/repository/postgres"
	"github.com/adiputera/airrest-backend/core/service"
	"github.com/adiputera/airrest-backend/pkg/response"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

type AdminHandler struct {
	authService *service.AuthService
}

func NewAdminHandler(authService *service.AuthService) *AdminHandler {
	return &AdminHandler{authService: authService}
}

type AdminCreateUserRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
	Name     string `json:"name"`
	Role     string `json:"role"` // 'superadmin', 'access_manager', 'admin', 'auditor', or 'user'
}

type AdminResetPasswordRequest struct {
	Password string `json:"password"`
}

type AdminUpdateUserRequest struct {
	Name      string  `json:"name"`
	AvatarURL *string `json:"avatar_url,omitempty"`
}

type AdminUpdateUserRoleRequest struct {
	Role string `json:"role"` // 'superadmin', 'access_manager', 'admin', 'auditor', or 'user'
}

// ListUsers lists registered users visible to the caller filtered by status ("active", "inactive", or "all").
func (h *AdminHandler) ListUsers(w http.ResponseWriter, r *http.Request) {
	actor := middleware.GetUserFromContext(r.Context())
	if actor == nil {
		response.Error(w, http.StatusUnauthorized, "unauthenticated", "UNAUTHORIZED")
		return
	}

	status := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("status")))
	switch status {
	case "", "active":
		status = "active"
	case "inactive", "all":
	default:
		response.Error(w, http.StatusBadRequest, "invalid status filter, must be active, inactive, or all", "VALIDATION_ERROR")
		return
	}

	users, err := h.authService.ListUsersByStatusForActor(r.Context(), actor, status)
	if err != nil {
		if errors.Is(err, service.ErrForbidden) {
			response.Error(w, http.StatusForbidden, err.Error(), "FORBIDDEN")
			return
		}
		response.Error(w, http.StatusInternalServerError, "failed to list users", "SERVER_ERROR")
		return
	}

	adminUsers := make([]*domain.AdminUser, 0, len(users))
	for _, u := range users {
		adminUsers = append(adminUsers, domain.NewAdminUser(u))
	}

	response.JSON(w, http.StatusOK, adminUsers)
}

// GetUserMemberships returns active team and project memberships for the target user visible to the caller,
// along with server-computed counts of memberships hidden by caller permissions.
func (h *AdminHandler) GetUserMemberships(w http.ResponseWriter, r *http.Request) {
	actor := middleware.GetUserFromContext(r.Context())
	if actor == nil {
		response.Error(w, http.StatusUnauthorized, "unauthenticated", "UNAUTHORIZED")
		return
	}

	targetUserID, err := uuid.Parse(chi.URLParam(r, "userId"))
	if err != nil {
		response.Error(w, http.StatusBadRequest, "invalid user id", "BAD_REQUEST")
		return
	}

	summary, err := h.authService.GetUserMembershipsForActor(r.Context(), actor, targetUserID)
	if err != nil {
		if errors.Is(err, service.ErrForbidden) {
			response.Error(w, http.StatusForbidden, err.Error(), "FORBIDDEN")
			return
		}
		if errors.Is(err, postgres.ErrUserNotFound) {
			response.Error(w, http.StatusNotFound, "user not found", "NOT_FOUND")
			return
		}
		slog.Error("failed to get user memberships", "user_id", targetUserID, "error", err)
		response.Error(w, http.StatusInternalServerError, "failed to load user memberships", "SERVER_ERROR")
		return
	}

	response.JSON(w, http.StatusOK, summary)
}

// ListAuditLogs returns immutable security audit events for audit:read actors.
func (h *AdminHandler) ListAuditLogs(w http.ResponseWriter, r *http.Request) {
	actor := middleware.GetUserFromContext(r.Context())
	if actor == nil {
		response.Error(w, http.StatusUnauthorized, "unauthenticated", "UNAUTHORIZED")
		return
	}

	var filter postgres.AuditLogFilter
	filter.Action = strings.TrimSpace(r.URL.Query().Get("action"))
	filter.TargetType = strings.TrimSpace(r.URL.Query().Get("target_type"))

	if rawActorID := strings.TrimSpace(r.URL.Query().Get("actor_id")); rawActorID != "" {
		parsed, err := uuid.Parse(rawActorID)
		if err != nil {
			response.Error(w, http.StatusBadRequest, "invalid actor_id", "VALIDATION_ERROR")
			return
		}
		filter.ActorID = &parsed
	}
	if rawTargetID := strings.TrimSpace(r.URL.Query().Get("target_id")); rawTargetID != "" {
		parsed, err := uuid.Parse(rawTargetID)
		if err != nil {
			response.Error(w, http.StatusBadRequest, "invalid target_id", "VALIDATION_ERROR")
			return
		}
		filter.TargetID = &parsed
	}
	if rawTeamID := strings.TrimSpace(r.URL.Query().Get("team_id")); rawTeamID != "" {
		parsed, err := uuid.Parse(rawTeamID)
		if err != nil {
			response.Error(w, http.StatusBadRequest, "invalid team_id", "VALIDATION_ERROR")
			return
		}
		filter.TeamID = &parsed
	}
	if rawProjectID := strings.TrimSpace(r.URL.Query().Get("project_id")); rawProjectID != "" {
		parsed, err := uuid.Parse(rawProjectID)
		if err != nil {
			response.Error(w, http.StatusBadRequest, "invalid project_id", "VALIDATION_ERROR")
			return
		}
		filter.ProjectID = &parsed
	}
	if rawBefore := strings.TrimSpace(r.URL.Query().Get("before")); rawBefore != "" {
		if parsed, err := time.Parse(time.RFC3339Nano, rawBefore); err == nil {
			filter.Before = &parsed
		} else if parsed, err := time.Parse(time.RFC3339, rawBefore); err == nil {
			filter.Before = &parsed
		} else {
			response.Error(w, http.StatusBadRequest, "invalid before timestamp", "VALIDATION_ERROR")
			return
		}
	}
	if rawLimit := strings.TrimSpace(r.URL.Query().Get("limit")); rawLimit != "" {
		parsed, err := strconv.Atoi(rawLimit)
		if err != nil || parsed <= 0 || parsed > 200 {
			response.Error(w, http.StatusBadRequest, "limit must be between 1 and 200", "VALIDATION_ERROR")
			return
		}
		filter.Limit = parsed
	}

	logs, err := h.authService.ListAuditLogs(r.Context(), actor, filter)
	if err != nil {
		if errors.Is(err, service.ErrForbidden) {
			response.Error(w, http.StatusForbidden, err.Error(), "FORBIDDEN")
			return
		}
		slog.Error("failed to list security audit logs", "error", err)
		response.Error(w, http.StatusInternalServerError, "failed to list security audit logs", "SERVER_ERROR")
		return
	}
	response.JSON(w, http.StatusOK, logs)
}

// ListAuditLogFilters returns actor, team, and project filter options (including soft-deleted entities) for audit:read actors.
func (h *AdminHandler) ListAuditLogFilters(w http.ResponseWriter, r *http.Request) {
	actor := middleware.GetUserFromContext(r.Context())
	if actor == nil {
		response.Error(w, http.StatusUnauthorized, "unauthenticated", "UNAUTHORIZED")
		return
	}

	options, err := h.authService.ListAuditLogFilterOptions(r.Context(), actor)
	if err != nil {
		if errors.Is(err, service.ErrForbidden) {
			response.Error(w, http.StatusForbidden, err.Error(), "FORBIDDEN")
			return
		}
		slog.Error("failed to list security audit log filter options", "error", err)
		response.Error(w, http.StatusInternalServerError, "failed to list security audit log filter options", "SERVER_ERROR")
		return
	}
	response.JSON(w, http.StatusOK, options)
}

// CreateUser allows authorized administrators to provision new accounts within their role boundaries.
func (h *AdminHandler) CreateUser(w http.ResponseWriter, r *http.Request) {
	actor := middleware.GetUserFromContext(r.Context())
	if actor == nil {
		response.Error(w, http.StatusUnauthorized, "unauthenticated", "UNAUTHORIZED")
		return
	}

	var req AdminCreateUserRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.Error(w, http.StatusBadRequest, "invalid request body", "BAD_REQUEST")
		return
	}

	systemRole := domain.RoleUser
	switch req.Role {
	case "", string(domain.RoleUser):
		systemRole = domain.RoleUser
	case string(domain.RoleAccessManager):
		systemRole = domain.RoleAccessManager
	case string(domain.RoleAdmin):
		systemRole = domain.RoleAdmin
	case string(domain.RoleAuditor):
		systemRole = domain.RoleAuditor
	case string(domain.RoleSuperadmin):
		systemRole = domain.RoleSuperadmin
	default:
		response.Error(w, http.StatusBadRequest, "invalid system role", "VALIDATION_ERROR")
		return
	}

	user, err := h.authService.CreateUserByActor(r.Context(), actor, req.Email, req.Password, req.Name, systemRole)
	if err != nil {
		if errors.Is(err, service.ErrForbidden) {
			response.Error(w, http.StatusForbidden, err.Error(), "FORBIDDEN")
			return
		}
		if errors.Is(err, service.ErrEmailAlreadyExists) {
			response.Error(w, http.StatusConflict, err.Error(), "EMAIL_EXISTS")
			return
		}
		if errors.Is(err, service.ErrInvalidEmail) ||
			errors.Is(err, service.ErrInvalidSystemRole) ||
			errors.Is(err, service.ErrNameRequired) ||
			errors.Is(err, service.ErrNameTooLong) ||
			errors.Is(err, service.ErrPasswordTooShort) ||
			errors.Is(err, service.ErrPasswordTooLong) {
			response.Error(w, http.StatusBadRequest, err.Error(), "VALIDATION_ERROR")
			return
		}
		slog.Error("failed to provision user", "error", err)
		response.Error(w, http.StatusInternalServerError, "failed to provision user", "SERVER_ERROR")
		return
	}

	response.JSON(w, http.StatusCreated, user)
}

// ResetUserPassword allows authorized administrators to reset a target user's password within role boundaries.
func (h *AdminHandler) ResetUserPassword(w http.ResponseWriter, r *http.Request) {
	actor := middleware.GetUserFromContext(r.Context())
	if actor == nil {
		response.Error(w, http.StatusUnauthorized, "unauthenticated", "UNAUTHORIZED")
		return
	}

	userIdStr := chi.URLParam(r, "userId")
	targetUserID, err := uuid.Parse(userIdStr)
	if err != nil {
		response.Error(w, http.StatusBadRequest, "invalid user id", "BAD_REQUEST")
		return
	}

	var req AdminResetPasswordRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.Error(w, http.StatusBadRequest, "invalid request body", "BAD_REQUEST")
		return
	}

	if err := h.authService.ResetPasswordByActor(r.Context(), actor, targetUserID, req.Password); err != nil {
		if errors.Is(err, service.ErrForbidden) {
			response.Error(w, http.StatusForbidden, err.Error(), "FORBIDDEN")
			return
		}
		if errors.Is(err, service.ErrPasswordTooShort) || errors.Is(err, service.ErrPasswordTooLong) {
			response.Error(w, http.StatusBadRequest, err.Error(), "VALIDATION_ERROR")
			return
		}
		if errors.Is(err, postgres.ErrUserNotFound) {
			response.Error(w, http.StatusNotFound, "user not found", "NOT_FOUND")
			return
		}
		slog.Error("failed to reset user password", "user_id", targetUserID, "error", err)
		response.Error(w, http.StatusInternalServerError, "failed to reset user password", "SERVER_ERROR")
		return
	}

	response.JSON(w, http.StatusOK, map[string]string{"message": "user password reset successfully"})
}

// UpdateUser allows authorized administrators to update a user's details within role boundaries.
func (h *AdminHandler) UpdateUser(w http.ResponseWriter, r *http.Request) {
	userIdStr := chi.URLParam(r, "userId")
	targetUserID, err := uuid.Parse(userIdStr)
	if err != nil {
		response.Error(w, http.StatusBadRequest, "invalid user id", "BAD_REQUEST")
		return
	}

	var req AdminUpdateUserRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.Error(w, http.StatusBadRequest, "invalid request body", "BAD_REQUEST")
		return
	}

	actor := middleware.GetUserFromContext(r.Context())
	if actor == nil {
		response.Error(w, http.StatusUnauthorized, "unauthenticated", "UNAUTHORIZED")
		return
	}

	updatedUser, err := h.authService.UpdateProfileByActor(r.Context(), actor, targetUserID, req.Name, req.AvatarURL)
	if err != nil {
		if errors.Is(err, service.ErrForbidden) {
			response.Error(w, http.StatusForbidden, err.Error(), "FORBIDDEN")
			return
		}
		if errors.Is(err, service.ErrNameRequired) || errors.Is(err, service.ErrNameTooLong) {
			response.Error(w, http.StatusBadRequest, err.Error(), "VALIDATION_ERROR")
			return
		}
		if errors.Is(err, postgres.ErrUserNotFound) {
			response.Error(w, http.StatusNotFound, "user not found", "NOT_FOUND")
			return
		}
		slog.Error("failed to update user", "user_id", targetUserID, "error", err)
		response.Error(w, http.StatusInternalServerError, "failed to update user", "SERVER_ERROR")
		return
	}

	response.JSON(w, http.StatusOK, updatedUser)
}

// UpdateUserRole allows users:manage_all actors to change another user's system role and revoke active sessions.
func (h *AdminHandler) UpdateUserRole(w http.ResponseWriter, r *http.Request) {
	actor := middleware.GetUserFromContext(r.Context())
	if actor == nil {
		response.Error(w, http.StatusUnauthorized, "unauthenticated", "UNAUTHORIZED")
		return
	}

	userIdStr := chi.URLParam(r, "userId")
	targetUserID, err := uuid.Parse(userIdStr)
	if err != nil {
		response.Error(w, http.StatusBadRequest, "invalid user id", "BAD_REQUEST")
		return
	}

	var req AdminUpdateUserRoleRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.Error(w, http.StatusBadRequest, "invalid request body", "BAD_REQUEST")
		return
	}

	newRole := domain.SystemRole(strings.TrimSpace(req.Role))
	if !domain.IsValidSystemRole(newRole) {
		response.Error(w, http.StatusBadRequest, "invalid system role", "VALIDATION_ERROR")
		return
	}

	updatedUser, err := h.authService.UpdateUserRoleByActor(r.Context(), actor, targetUserID, newRole)
	if err != nil {
		if errors.Is(err, service.ErrForbidden) {
			response.Error(w, http.StatusForbidden, err.Error(), "FORBIDDEN")
			return
		}
		if errors.Is(err, service.ErrInvalidSystemRole) {
			response.Error(w, http.StatusBadRequest, err.Error(), "VALIDATION_ERROR")
			return
		}
		if errors.Is(err, service.ErrCannotModifySelfRole) || errors.Is(err, service.ErrCannotDemoteLastAdmin) {
			response.Error(w, http.StatusBadRequest, err.Error(), "BAD_REQUEST")
			return
		}
		if errors.Is(err, postgres.ErrUserNotFound) {
			response.Error(w, http.StatusNotFound, "user not found", "NOT_FOUND")
			return
		}
		slog.Error("failed to update user role", "user_id", targetUserID, "error", err)
		response.Error(w, http.StatusInternalServerError, "failed to update user role", "SERVER_ERROR")
		return
	}

	response.JSON(w, http.StatusOK, updatedUser)
}

// DeleteUser allows authorized administrators to deactivate (soft-delete) a user account within role boundaries.
func (h *AdminHandler) DeleteUser(w http.ResponseWriter, r *http.Request) {
	actor := middleware.GetUserFromContext(r.Context())
	if actor == nil {
		response.Error(w, http.StatusUnauthorized, "unauthenticated", "UNAUTHORIZED")
		return
	}

	userIdStr := chi.URLParam(r, "userId")
	targetUserID, err := uuid.Parse(userIdStr)
	if err != nil {
		response.Error(w, http.StatusBadRequest, "invalid user id", "BAD_REQUEST")
		return
	}

	if err := h.authService.DeleteUserByActor(r.Context(), actor, targetUserID); err != nil {
		if errors.Is(err, service.ErrForbidden) {
			response.Error(w, http.StatusForbidden, err.Error(), "FORBIDDEN")
			return
		}
		if errors.Is(err, service.ErrCannotDeleteSelf) || errors.Is(err, service.ErrCannotDeleteLastAdmin) {
			response.Error(w, http.StatusBadRequest, err.Error(), "BAD_REQUEST")
			return
		}
		if errors.Is(err, postgres.ErrUserNotFound) {
			response.Error(w, http.StatusNotFound, "user not found", "NOT_FOUND")
			return
		}
		response.Error(w, http.StatusInternalServerError, "failed to deactivate user", "SERVER_ERROR")
		return
	}

	response.JSON(w, http.StatusOK, map[string]string{"message": "user deactivated successfully"})
}

// ReactivateUser allows authorized administrators to restore a previously deactivated user account within role boundaries.
func (h *AdminHandler) ReactivateUser(w http.ResponseWriter, r *http.Request) {
	actor := middleware.GetUserFromContext(r.Context())
	if actor == nil {
		response.Error(w, http.StatusUnauthorized, "unauthenticated", "UNAUTHORIZED")
		return
	}

	userIdStr := chi.URLParam(r, "userId")
	targetUserID, err := uuid.Parse(userIdStr)
	if err != nil {
		response.Error(w, http.StatusBadRequest, "invalid user id", "BAD_REQUEST")
		return
	}

	user, err := h.authService.ReactivateUserByActor(r.Context(), actor, targetUserID)
	if err != nil {
		if errors.Is(err, service.ErrForbidden) {
			response.Error(w, http.StatusForbidden, err.Error(), "FORBIDDEN")
			return
		}
		if errors.Is(err, postgres.ErrUserNotFound) {
			response.Error(w, http.StatusNotFound, "user not found", "NOT_FOUND")
			return
		}
		if errors.Is(err, postgres.ErrUserAlreadyActive) {
			response.Error(w, http.StatusBadRequest, err.Error(), "BAD_REQUEST")
			return
		}
		if errors.Is(err, service.ErrEmailAlreadyExists) {
			response.Error(w, http.StatusConflict, err.Error(), "EMAIL_EXISTS")
			return
		}
		slog.Error("failed to reactivate user", "user_id", targetUserID, "error", err)
		response.Error(w, http.StatusInternalServerError, "failed to reactivate user", "SERVER_ERROR")
		return
	}

	response.JSON(w, http.StatusOK, user)
}

