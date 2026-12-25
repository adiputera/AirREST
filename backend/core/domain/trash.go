package domain

import (
	"time"

	"github.com/google/uuid"
)

// TrashEntity identifies one of the soft-deletable resource tables exposed in Hub Trash.
type TrashEntity string

const (
	TrashEntityTeams           TrashEntity = "teams"
	TrashEntityProjects        TrashEntity = "projects"
	TrashEntityWorkspaces      TrashEntity = "workspaces"
	TrashEntityCollections     TrashEntity = "collections"
	TrashEntityCollectionItems TrashEntity = "collection_items"
	TrashEntityEnvironments    TrashEntity = "environments"
)

// AllTrashEntities returns the ordered list of supported Trash tabs.
func AllTrashEntities() []TrashEntity {
	return []TrashEntity{
		TrashEntityTeams,
		TrashEntityProjects,
		TrashEntityWorkspaces,
		TrashEntityCollections,
		TrashEntityCollectionItems,
		TrashEntityEnvironments,
	}
}

// IsValidTrashEntity reports whether raw matches a supported TrashEntity.
func IsValidTrashEntity(raw string) bool {
	switch TrashEntity(raw) {
	case TrashEntityTeams,
		TrashEntityProjects,
		TrashEntityWorkspaces,
		TrashEntityCollections,
		TrashEntityCollectionItems,
		TrashEntityEnvironments:
		return true
	default:
		return false
	}
}

// TrashCleanupMode controls which rows and retention cutoff are used by Trash cleanup.
type TrashCleanupMode string

const (
	TrashCleanupModePolicy TrashCleanupMode = "policy"
	TrashCleanupModeAll    TrashCleanupMode = "all"
)

// IsValidTrashCleanupMode reports whether raw matches a supported TrashCleanupMode.
func IsValidTrashCleanupMode(raw string) bool {
	switch TrashCleanupMode(raw) {
	case TrashCleanupModePolicy, TrashCleanupModeAll:
		return true
	default:
		return false
	}
}

// TrashStatusFilter filters paginated Trash items by retention eligibility.
type TrashStatusFilter string

const (
	TrashStatusAll            TrashStatusFilter = "all"
	TrashStatusEligiblePolicy TrashStatusFilter = "eligible_policy"
	TrashStatusEligibleFloor  TrashStatusFilter = "eligible_floor"
	TrashStatusProtected      TrashStatusFilter = "protected"
)

// IsValidTrashStatusFilter reports whether raw matches a supported TrashStatusFilter.
func IsValidTrashStatusFilter(raw string) bool {
	switch TrashStatusFilter(raw) {
	case TrashStatusAll,
		TrashStatusEligiblePolicy,
		TrashStatusEligibleFloor,
		TrashStatusProtected:
		return true
	default:
		return false
	}
}

// TrashTableCounts holds flat soft-deleted row counts across the 6 Trash tables.
type TrashTableCounts struct {
	Teams           int64 `json:"teams"`
	Projects        int64 `json:"projects"`
	Workspaces      int64 `json:"workspaces"`
	Collections     int64 `json:"collections"`
	CollectionItems int64 `json:"collection_items"`
	Environments    int64 `json:"environments"`
}

// Total returns the sum of all 6 Trash table counts.
func (c TrashTableCounts) Total() int64 {
	return c.Teams +
		c.Projects +
		c.Workspaces +
		c.Collections +
		c.CollectionItems +
		c.Environments
}

// TrashSummary summarizes Trash volume, policy/floor eligibility, and active cutoffs.
type TrashSummary struct {
	Totals              TrashTableCounts `json:"totals"`
	EligibleByPolicy    TrashTableCounts `json:"eligible_by_policy"`
	EligibleByFloor     TrashTableCounts `json:"eligible_by_floor"`
	TotalItems          int64            `json:"total_items"`
	TotalEligiblePolicy int64            `json:"total_eligible_policy"`
	TotalEligibleFloor  int64            `json:"total_eligible_floor"`
	TotalProtected      int64            `json:"total_protected"`
	RetentionPolicy     RetentionPolicy  `json:"retention_policy"`
	EffectiveFloorHours int              `json:"effective_floor_hours"`
	PolicyCutoffAt      time.Time        `json:"policy_cutoff_at"`
	FloorCutoffAt       time.Time        `json:"floor_cutoff_at"`
}

// TrashItem represents a single soft-deleted record returned in a paginated Trash tab.
type TrashItem struct {
	ID                uuid.UUID   `json:"id"`
	Entity            TrashEntity `json:"entity"`
	Name              string      `json:"name"`
	ItemType          *string     `json:"item_type,omitempty"`
	Method            *string     `json:"method,omitempty"`
	ParentID          *uuid.UUID  `json:"parent_id,omitempty"`
	ParentType        *string     `json:"parent_type,omitempty"`
	ParentName        *string     `json:"parent_name,omitempty"`
	ParentDeleted     bool        `json:"parent_deleted"`
	ScopeType         *string     `json:"scope_type,omitempty"`
	ScopeName         *string     `json:"scope_name,omitempty"`
	DeletedAt         time.Time   `json:"deleted_at"`
	DeletedBy         *uuid.UUID  `json:"deleted_by,omitempty"`
	DeletedByName     *string     `json:"deleted_by_name,omitempty"`
	DeletedByEmail    *string     `json:"deleted_by_email,omitempty"`
	DeletedByInactive bool        `json:"deleted_by_inactive,omitempty"`
	EligibleByPolicy  bool        `json:"eligible_by_policy"`
	EligibleByFloor   bool        `json:"eligible_by_floor"`
	ExpiresAt         time.Time   `json:"expires_at"`
}

// TrashListResult wraps a paginated Trash tab listing.
type TrashListResult struct {
	Entity              TrashEntity `json:"entity"`
	Items               []TrashItem `json:"items"`
	Total               int64       `json:"total"`
	Limit               int         `json:"limit"`
	Offset              int         `json:"offset"`
	HasMore             bool        `json:"has_more"`
	EffectiveFloorHours int         `json:"effective_floor_hours"`
	PolicyCutoffAt      time.Time   `json:"policy_cutoff_at"`
	FloorCutoffAt       time.Time   `json:"floor_cutoff_at"`
}
