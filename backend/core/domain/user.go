package domain

import (
	"time"

	"github.com/google/uuid"
)

type SystemRole string

const (
	RoleSuperadmin SystemRole = "superadmin"
	RoleUser       SystemRole = "user"
)

type User struct {
	ID             uuid.UUID  `json:"id"`
	Email          string     `json:"email"`
	TokenVersion   int64      `json:"-"`
	PasswordHash   string     `json:"-"`
	Name           string     `json:"name"`
	AvatarURL      *string    `json:"avatar_url,omitempty"`
	Role           SystemRole `json:"role"`
	CreatedBy      *uuid.UUID `json:"created_by,omitempty"`
	LastModifiedBy *uuid.UUID `json:"last_modified_by,omitempty"`
	CreatedAt      time.Time  `json:"created_at"`
	UpdatedAt      time.Time  `json:"updated_at"`
	DeletedAt      *time.Time `json:"deleted_at,omitempty"`
	DeletedBy      *uuid.UUID `json:"deleted_by,omitempty"`
	DeletedByName  *string    `json:"deleted_by_name,omitempty"`
	DeletedByEmail *string    `json:"deleted_by_email,omitempty"`
}

func (u *User) IsSuperadmin() bool {
	return u.Role == RoleSuperadmin || string(u.Role) == "admin"
}
