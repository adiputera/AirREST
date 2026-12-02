package domain

import (
	"encoding/json"
	"time"

	"github.com/google/uuid"
)

type Collection struct {
	ID                     uuid.UUID        `json:"id"`
	WorkspaceID            *uuid.UUID       `json:"workspace_id,omitempty"`
	ProjectID              *uuid.UUID       `json:"project_id,omitempty"`
	Name                   string           `json:"name"`
	Description            *string          `json:"description,omitempty"`
	Variables              *json.RawMessage `json:"variables,omitempty"`
	Auth                   *json.RawMessage `json:"auth,omitempty"`
	MinRole                ProjectRole      `json:"min_role"`
	Version                int64            `json:"version"`
	CreatedBy              uuid.UUID        `json:"created_by"`
	CreatedByName          *string          `json:"created_by_name,omitempty"`
	CreatedByEmail         *string          `json:"created_by_email,omitempty"`
	CreatedByInactive      bool             `json:"created_by_inactive,omitempty"`
	LastModifiedBy         *uuid.UUID       `json:"last_modified_by,omitempty"`
	LastModifiedByName     *string          `json:"last_modified_by_name,omitempty"`
	LastModifiedByEmail    *string          `json:"last_modified_by_email,omitempty"`
	LastModifiedByInactive bool             `json:"last_modified_by_inactive,omitempty"`
	CreatedAt              time.Time        `json:"created_at"`
	UpdatedAt              time.Time        `json:"updated_at"`
	DeletedAt              *time.Time       `json:"deleted_at,omitempty"`
	DeletedBy              *uuid.UUID       `json:"deleted_by,omitempty"`
	DeletedByName          *string          `json:"deleted_by_name,omitempty"`
	DeletedByEmail         *string          `json:"deleted_by_email,omitempty"`
	DeletedByInactive      bool             `json:"deleted_by_inactive,omitempty"`

	// Populated for nested trees
	Items []*CollectionItem `json:"items,omitempty"`
}
