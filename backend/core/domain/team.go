package domain

import (
	"time"

	"github.com/google/uuid"
)

type TeamRole string

const (
	TeamRoleAdmin  TeamRole = "admin"
	TeamRoleMember TeamRole = "member"
)

type Team struct {
	ID                     uuid.UUID  `json:"id"`
	Name                   string     `json:"name"`
	Description            *string    `json:"description,omitempty"`
	CreatedBy              uuid.UUID  `json:"created_by"`
	CreatedByName          *string    `json:"created_by_name,omitempty"`
	CreatedByEmail         *string    `json:"created_by_email,omitempty"`
	CreatedByInactive      bool       `json:"created_by_inactive,omitempty"`
	LastModifiedBy         *uuid.UUID `json:"last_modified_by,omitempty"`
	LastModifiedByName     *string    `json:"last_modified_by_name,omitempty"`
	LastModifiedByEmail    *string    `json:"last_modified_by_email,omitempty"`
	LastModifiedByInactive bool       `json:"last_modified_by_inactive,omitempty"`
	CreatedAt              time.Time  `json:"created_at"`
	UpdatedAt              time.Time  `json:"updated_at"`
	DeletedAt              *time.Time `json:"deleted_at,omitempty"`
	DeletedBy              *uuid.UUID `json:"deleted_by,omitempty"`
	DeletedByName          *string    `json:"deleted_by_name,omitempty"`
	DeletedByEmail         *string    `json:"deleted_by_email,omitempty"`
	DeletedByInactive      bool       `json:"deleted_by_inactive,omitempty"`
	UserRole               *TeamRole  `json:"user_role,omitempty"`
}

type TeamMember struct {
	ID                     uuid.UUID  `json:"id"`
	TeamID                 uuid.UUID  `json:"team_id"`
	UserID                 uuid.UUID  `json:"user_id"`
	Role                   TeamRole   `json:"role"`
	CreatedBy              *uuid.UUID `json:"created_by,omitempty"`
	CreatedByName          *string    `json:"created_by_name,omitempty"`
	CreatedByEmail         *string    `json:"created_by_email,omitempty"`
	CreatedByInactive      bool       `json:"created_by_inactive,omitempty"`
	LastModifiedBy         *uuid.UUID `json:"last_modified_by,omitempty"`
	LastModifiedByName     *string    `json:"last_modified_by_name,omitempty"`
	LastModifiedByEmail    *string    `json:"last_modified_by_email,omitempty"`
	LastModifiedByInactive bool       `json:"last_modified_by_inactive,omitempty"`
	CreatedAt              time.Time  `json:"created_at"`
	UpdatedAt              time.Time  `json:"updated_at"`

	// Populated in queries
	User *User `json:"user,omitempty"`
}
