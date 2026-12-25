package domain

import (
	"encoding/json"
	"time"

	"github.com/google/uuid"
)

type SystemRole string

const (
	RoleSuperadmin    SystemRole = "superadmin"
	RoleAccessManager SystemRole = "access_manager"
	RoleAdmin         SystemRole = "admin"
	RoleAuditor       SystemRole = "auditor"
	RoleUser          SystemRole = "user"
)

type SystemCapability string

const (
	CapUsersRead          SystemCapability = "users:read"
	CapUsersReadAll       SystemCapability = "users:read_all"
	CapUsersCreate        SystemCapability = "users:create"
	CapUsersUpdate        SystemCapability = "users:update"
	CapUsersDelete        SystemCapability = "users:delete"
	CapUsersManageAll     SystemCapability = "users:manage_all"
	CapTeamsCreate        SystemCapability = "teams:create"
	CapTeamsUpdate        SystemCapability = "teams:update"
	CapTeamsDelete        SystemCapability = "teams:delete"
	CapTeamsReadAll       SystemCapability = "teams:read_all"
	CapTeamsManageAll     SystemCapability = "teams:manage_all"
	CapProjectsCreate     SystemCapability = "projects:create"
	CapProjectsUpdate     SystemCapability = "projects:update"
	CapProjectsDelete     SystemCapability = "projects:delete"
	CapProjectsReadAll    SystemCapability = "projects:read_all"
	CapProjectsManageAll  SystemCapability = "projects:manage_all"
	CapAuditRead          SystemCapability = "audit:read"
	CapTrashRead          SystemCapability = "trash:read"
	CapFeaturePolicyRead  SystemCapability = "feature_policy:read"
	CapWorkspaceBypass    SystemCapability = "workspace:bypass"
	CapSystemSettings     SystemCapability = "system:settings"
)

type UserSearchResult struct {
	ID        uuid.UUID `json:"id"`
	Email     string    `json:"email"`
	Name      string    `json:"name"`
	AvatarURL *string   `json:"avatar_url,omitempty"`
}

type User struct {
	ID                 uuid.UUID  `json:"id"`
	Email              string     `json:"email"`
	TokenVersion       int64      `json:"-"`
	PasswordHash       string     `json:"-"`
	Name               string     `json:"name"`
	AvatarURL          *string    `json:"avatar_url,omitempty"`
	Role               SystemRole `json:"role"`
	Permissions        []string   `json:"permissions"`
	CreatedBy          *uuid.UUID `json:"created_by,omitempty"`
	LastModifiedBy     *uuid.UUID `json:"last_modified_by,omitempty"`
	CreatedAt          time.Time  `json:"created_at"`
	UpdatedAt          time.Time  `json:"updated_at"`
	DeletedAt          *time.Time `json:"deleted_at,omitempty"`
	DeletedBy          *uuid.UUID `json:"deleted_by,omitempty"`
	DeletedByName      *string    `json:"deleted_by_name,omitempty"`
	DeletedByEmail     *string    `json:"deleted_by_email,omitempty"`
	LastLoginAt        *time.Time `json:"-"`
	LastTokenRefreshAt *time.Time `json:"-"`
}

// AdminUser represents a user record returned by admin user directory endpoints,
// exposing authentication activity timestamps omitted from self-service responses.
type AdminUser struct {
	ID                 uuid.UUID  `json:"id"`
	Email              string     `json:"email"`
	Name               string     `json:"name"`
	AvatarURL          *string    `json:"avatar_url,omitempty"`
	Role               SystemRole `json:"role"`
	Permissions        []string   `json:"permissions"`
	CreatedBy          *uuid.UUID `json:"created_by,omitempty"`
	LastModifiedBy     *uuid.UUID `json:"last_modified_by,omitempty"`
	CreatedAt          time.Time  `json:"created_at"`
	UpdatedAt          time.Time  `json:"updated_at"`
	DeletedAt          *time.Time `json:"deleted_at,omitempty"`
	DeletedBy          *uuid.UUID `json:"deleted_by,omitempty"`
	DeletedByName      *string    `json:"deleted_by_name,omitempty"`
	DeletedByEmail     *string    `json:"deleted_by_email,omitempty"`
	LastLoginAt        *time.Time `json:"last_login_at,omitempty"`
	LastTokenRefreshAt *time.Time `json:"last_token_refresh_at,omitempty"`
}

// NewAdminUser converts a domain User into an AdminUser directory response item.
func NewAdminUser(u *User) *AdminUser {
	if u == nil {
		return nil
	}
	perms := u.Permissions
	if perms == nil {
		perms = SystemPermissionsForRole(u.Role)
	}
	return &AdminUser{
		ID:                 u.ID,
		Email:              u.Email,
		Name:               u.Name,
		AvatarURL:          u.AvatarURL,
		Role:               u.Role,
		Permissions:        perms,
		CreatedBy:          u.CreatedBy,
		LastModifiedBy:     u.LastModifiedBy,
		CreatedAt:          u.CreatedAt,
		UpdatedAt:          u.UpdatedAt,
		DeletedAt:          u.DeletedAt,
		DeletedBy:          u.DeletedBy,
		DeletedByName:      u.DeletedByName,
		DeletedByEmail:     u.DeletedByEmail,
		LastLoginAt:        u.LastLoginAt,
		LastTokenRefreshAt: u.LastTokenRefreshAt,
	}
}

// MarshalJSON ensures computed system capabilities are always populated on serialized users.
func (u User) MarshalJSON() ([]byte, error) {
	type userAlias User
	alias := userAlias(u)
	if alias.Permissions == nil {
		alias.Permissions = SystemPermissionsForRole(u.Role)
	}
	return json.Marshal(alias)
}

// IsValidSystemRole reports whether role is a recognized system role.
func IsValidSystemRole(role SystemRole) bool {
	switch role {
	case RoleSuperadmin, RoleAccessManager, RoleAdmin, RoleAuditor, RoleUser:
		return true
	default:
		return false
	}
}

// SystemPermissionsForRole returns the deterministic list of system capabilities for a system role.
func SystemPermissionsForRole(role SystemRole) []string {
	switch role {
	case RoleSuperadmin:
		return []string{
			string(CapUsersRead),
			string(CapUsersReadAll),
			string(CapUsersCreate),
			string(CapUsersUpdate),
			string(CapUsersDelete),
			string(CapUsersManageAll),
			string(CapTeamsCreate),
			string(CapTeamsUpdate),
			string(CapTeamsDelete),
			string(CapTeamsReadAll),
			string(CapTeamsManageAll),
			string(CapProjectsCreate),
			string(CapProjectsUpdate),
			string(CapProjectsDelete),
			string(CapProjectsReadAll),
			string(CapProjectsManageAll),
			string(CapAuditRead),
			string(CapTrashRead),
			string(CapFeaturePolicyRead),
			string(CapWorkspaceBypass),
			string(CapSystemSettings),
		}
	case RoleAccessManager:
		return []string{
			string(CapUsersRead),
			string(CapUsersReadAll),
			string(CapUsersCreate),
			string(CapUsersUpdate),
			string(CapUsersDelete),
			string(CapUsersManageAll),
			string(CapTeamsCreate),
			string(CapTeamsUpdate),
			string(CapTeamsDelete),
			string(CapTeamsReadAll),
			string(CapTeamsManageAll),
			string(CapProjectsCreate),
			string(CapProjectsUpdate),
			string(CapProjectsDelete),
			string(CapProjectsReadAll),
			string(CapProjectsManageAll),
		}
	case RoleAdmin:
		return []string{
			string(CapUsersRead),
			string(CapUsersCreate),
			string(CapTeamsCreate),
			string(CapTeamsUpdate),
			string(CapTeamsDelete),
			string(CapProjectsCreate),
			string(CapProjectsUpdate),
			string(CapProjectsDelete),
		}
	case RoleAuditor:
		return []string{
			string(CapUsersRead),
			string(CapUsersReadAll),
			string(CapTeamsReadAll),
			string(CapProjectsReadAll),
			string(CapAuditRead),
			string(CapTrashRead),
			string(CapFeaturePolicyRead),
		}
	default:
		return []string{}
	}
}

func (u *User) IsSuperadmin() bool {
	return u != nil && u.Role == RoleSuperadmin
}

// CanManageTargetRole reports whether the actor may manage or assign targetRole.
// Only superadmin may create, modify, promote to, or demote superadmin or auditor accounts.
func CanActorManageTargetRole(actor *User, targetRole SystemRole) bool {
	if actor == nil || !IsValidSystemRole(targetRole) {
		return false
	}
	if actor.IsSuperadmin() {
		return true
	}
	if actor.HasCapability(CapUsersManageAll) {
		return targetRole != RoleSuperadmin && targetRole != RoleAuditor
	}
	if actor.HasCapability(CapUsersCreate) {
		return targetRole == RoleUser
	}
	return false
}

// HasCapability reports whether the user's system role grants the specified capability.
func (u *User) HasCapability(cap SystemCapability) bool {
	if u == nil {
		return false
	}
	for _, perm := range SystemPermissionsForRole(u.Role) {
		if perm == string(cap) {
			return true
		}
	}
	return false
}
