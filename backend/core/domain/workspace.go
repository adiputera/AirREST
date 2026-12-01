package domain

import (
	"time"

	"github.com/google/uuid"
)

type Workspace struct {
	ID             uuid.UUID  `json:"id"`
	OwnerID        uuid.UUID  `json:"owner_id"`
	Name           string     `json:"name"`
	Description    *string    `json:"description,omitempty"`
	IsDefault      bool       `json:"is_default"`
	LastModifiedBy *uuid.UUID `json:"last_modified_by,omitempty"`
	CreatedAt      time.Time  `json:"created_at"`
	UpdatedAt      time.Time  `json:"updated_at"`
	DeletedAt      *time.Time `json:"deleted_at,omitempty"`
	DeletedBy      *uuid.UUID `json:"deleted_by,omitempty"`
}
