package handler

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strings"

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
	Role     string `json:"role"` // 'superadmin' or 'user'
}

type AdminResetPasswordRequest struct {
	Password string `json:"password"`
}

type AdminUpdateUserRequest struct {
	Name      string  `json:"name"`
	AvatarURL *string `json:"avatar_url,omitempty"`
}

// ListUsers lists registered users in the platform filtered by status ("active", "inactive", or "all").
func (h *AdminHandler) ListUsers(w http.ResponseWriter, r *http.Request) {
	status := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("status")))
	switch status {
	case "", "active":
		status = "active"
	case "inactive", "all":
	default:
		response.Error(w, http.StatusBadRequest, "invalid status filter, must be active, inactive, or all", "VALIDATION_ERROR")
		return
	}

	users, err := h.authService.ListUsersByStatus(r.Context(), status)
	if err != nil {
		response.Error(w, http.StatusInternalServerError, "failed to list users", "SERVER_ERROR")
		return
	}

	response.JSON(w, http.StatusOK, users)
}

// CreateUser allows superadmin to provision new accounts with custom roles
func (h *AdminHandler) CreateUser(w http.ResponseWriter, r *http.Request) {
	var req AdminCreateUserRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.Error(w, http.StatusBadRequest, "invalid request body", "BAD_REQUEST")
		return
	}

	systemRole := domain.RoleUser
	switch req.Role {
	case "", string(domain.RoleUser):
		systemRole = domain.RoleUser
	case string(domain.RoleSuperadmin):
		systemRole = domain.RoleSuperadmin
	default:
		response.Error(w, http.StatusBadRequest, "invalid system role", "VALIDATION_ERROR")
		return
	}

	var actorID *uuid.UUID
	if adminID, ok := middleware.GetUserIDFromContext(r.Context()); ok {
		actorID = &adminID
	}

	user, err := h.authService.CreateUserByAdminWithActor(r.Context(), actorID, req.Email, req.Password, req.Name, systemRole)
	if err != nil {
		if errors.Is(err, service.ErrEmailAlreadyExists) {
			response.Error(w, http.StatusConflict, err.Error(), "EMAIL_EXISTS")
			return
		}
		if errors.Is(err, service.ErrInvalidEmail) ||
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

// ResetUserPassword allows superadmin to reset another user's password without knowing old password
func (h *AdminHandler) ResetUserPassword(w http.ResponseWriter, r *http.Request) {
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

	actorID := targetUserID
	if adminID, ok := middleware.GetUserIDFromContext(r.Context()); ok {
		actorID = adminID
	}

	if err := h.authService.ResetPasswordByAdminWithActor(r.Context(), actorID, targetUserID, req.Password); err != nil {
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

// UpdateUser allows superadmin to update a user's details (such as display name)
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

	actorID := targetUserID
	if adminID, ok := middleware.GetUserIDFromContext(r.Context()); ok {
		actorID = adminID
	}

	updatedUser, err := h.authService.UpdateProfileByAdmin(r.Context(), actorID, targetUserID, req.Name, req.AvatarURL)
	if err != nil {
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

// DeleteUser allows superadmin to deactivate (soft-delete) a user account
func (h *AdminHandler) DeleteUser(w http.ResponseWriter, r *http.Request) {
	adminID, ok := middleware.GetUserIDFromContext(r.Context())
	if !ok {
		response.Error(w, http.StatusUnauthorized, "unauthenticated", "UNAUTHORIZED")
		return
	}

	userIdStr := chi.URLParam(r, "userId")
	targetUserID, err := uuid.Parse(userIdStr)
	if err != nil {
		response.Error(w, http.StatusBadRequest, "invalid user id", "BAD_REQUEST")
		return
	}

	if err := h.authService.DeleteUserByAdmin(r.Context(), adminID, targetUserID); err != nil {
		if errors.Is(err, service.ErrCannotDeleteSelf) {
			response.Error(w, http.StatusBadRequest, err.Error(), "BAD_REQUEST")
			return
		}
		if errors.Is(err, service.ErrCannotDeleteLastAdmin) {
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

// ReactivateUser allows superadmin to restore a previously deactivated user account.
func (h *AdminHandler) ReactivateUser(w http.ResponseWriter, r *http.Request) {
	adminID, ok := middleware.GetUserIDFromContext(r.Context())
	if !ok {
		response.Error(w, http.StatusUnauthorized, "unauthenticated", "UNAUTHORIZED")
		return
	}

	userIdStr := chi.URLParam(r, "userId")
	targetUserID, err := uuid.Parse(userIdStr)
	if err != nil {
		response.Error(w, http.StatusBadRequest, "invalid user id", "BAD_REQUEST")
		return
	}

	user, err := h.authService.ReactivateUserByAdmin(r.Context(), adminID, targetUserID)
	if err != nil {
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

