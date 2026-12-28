package domain

import (
	"time"

	"github.com/google/uuid"
)

type ProjectRole string

const (
	ProjectRoleAdmin       ProjectRole = "admin"
	ProjectRoleMaintainer  ProjectRole = "maintainer"
	ProjectRoleContributor ProjectRole = "contributor"
	ProjectRoleReader      ProjectRole = "reader"
)

// ProjectRoleRank returns the ordinal privilege rank of a project role (admin=4 .. reader=1, unknown=0).
func ProjectRoleRank(role ProjectRole) int {
	switch role {
	case ProjectRoleAdmin:
		return 4
	case ProjectRoleMaintainer:
		return 3
	case ProjectRoleContributor:
		return 2
	case ProjectRoleReader:
		return 1
	default:
		return 0
	}
}

// CanAccessMinRole reports whether userRole satisfies the required minRole boundary (defaulting empty minRole to reader).
func CanAccessMinRole(userRole, minRole ProjectRole) bool {
	minRank := ProjectRoleRank(minRole)
	if minRank == 0 {
		minRank = 1
	}
	return ProjectRoleRank(userRole) >= minRank
}

const (
	PermissionWildcard         = "*"
	PermissionCollectionRead   = "collection:read"
	PermissionCollectionWrite  = "collection:write"
	PermissionCollectionDelete = "collection:delete"
	PermissionCollectionMove   = "collection:move"
	PermissionEnvRead          = "env:read"
	PermissionEnvWrite         = "env:write"
	PermissionEnvDelete        = "env:delete"
)

var RolePermissions = map[ProjectRole][]string{
	ProjectRoleAdmin: {
		PermissionWildcard,
	},
	ProjectRoleMaintainer: {
		PermissionCollectionRead,
		PermissionCollectionWrite,
		PermissionCollectionDelete,
		PermissionCollectionMove,
		PermissionEnvRead,
		PermissionEnvWrite,
		PermissionEnvDelete,
	},
	ProjectRoleContributor: {
		PermissionCollectionRead,
		PermissionCollectionWrite,
		PermissionEnvRead,
		PermissionEnvWrite,
	},
	ProjectRoleReader: {
		PermissionCollectionRead,
		PermissionEnvRead,
	},
}

func GetPermissionsForRole(role ProjectRole) []string {
	if perms, ok := RolePermissions[role]; ok {
		res := make([]string, len(perms))
		copy(res, perms)
		return res
	}
	return []string{}
}

func HasPermission(perms []string, targetPerm string) bool {
	for _, p := range perms {
		if p == PermissionWildcard || p == targetPerm {
			return true
		}
	}
	return false
}

type Project struct {
	ID                     uuid.UUID    `json:"id"`
	TeamID                 uuid.UUID    `json:"team_id"`
	Name                   string       `json:"name"`
	Description            *string      `json:"description,omitempty"`
	CreatedBy              uuid.UUID    `json:"created_by"`
	CreatedByName          *string      `json:"created_by_name,omitempty"`
	CreatedByEmail         *string      `json:"created_by_email,omitempty"`
	CreatedByInactive      bool         `json:"created_by_inactive,omitempty"`
	LastModifiedBy         *uuid.UUID   `json:"last_modified_by,omitempty"`
	LastModifiedByName     *string      `json:"last_modified_by_name,omitempty"`
	LastModifiedByEmail    *string      `json:"last_modified_by_email,omitempty"`
	LastModifiedByInactive bool         `json:"last_modified_by_inactive,omitempty"`
	CreatedAt              time.Time    `json:"created_at"`
	UpdatedAt              time.Time    `json:"updated_at"`
	DeletedAt              *time.Time   `json:"deleted_at,omitempty"`
	DeletedBy              *uuid.UUID   `json:"deleted_by,omitempty"`
	DeletedByName          *string      `json:"deleted_by_name,omitempty"`
	DeletedByEmail         *string      `json:"deleted_by_email,omitempty"`
	DeletedByInactive      bool         `json:"deleted_by_inactive,omitempty"`
	UserRole               *ProjectRole `json:"user_role,omitempty"`
	Permissions            []string     `json:"permissions,omitempty"`
}

type ProjectMember struct {
	ID                     uuid.UUID   `json:"id"`
	ProjectID              uuid.UUID   `json:"project_id"`
	UserID                 uuid.UUID   `json:"user_id"`
	Role                   ProjectRole `json:"role"`
	Permissions            []string    `json:"permissions,omitempty"`
	CreatedBy              *uuid.UUID  `json:"created_by,omitempty"`
	CreatedByName          *string     `json:"created_by_name,omitempty"`
	CreatedByEmail         *string     `json:"created_by_email,omitempty"`
	CreatedByInactive      bool        `json:"created_by_inactive,omitempty"`
	LastModifiedBy         *uuid.UUID  `json:"last_modified_by,omitempty"`
	LastModifiedByName     *string     `json:"last_modified_by_name,omitempty"`
	LastModifiedByEmail    *string     `json:"last_modified_by_email,omitempty"`
	LastModifiedByInactive bool        `json:"last_modified_by_inactive,omitempty"`
	CreatedAt              time.Time   `json:"created_at"`
	UpdatedAt              time.Time   `json:"updated_at"`

	// Populated in queries
	User *User `json:"user,omitempty"`
}
