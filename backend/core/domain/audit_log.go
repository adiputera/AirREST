package domain

import (
	"encoding/json"
	"time"

	"github.com/google/uuid"
)

const (
	AuditActionUserCreate          = "user.create"
	AuditActionUserUpdate          = "user.update"
	AuditActionUserPasswordReset   = "user.password_reset"
	AuditActionUserRoleChange      = "user.role_change"
	AuditActionUserDeactivate      = "user.deactivate"
	AuditActionUserReactivate      = "user.reactivate"
	AuditActionTeamCreate          = "team.create"
	AuditActionTeamUpdate          = "team.update"
	AuditActionTeamDelete          = "team.delete"
	AuditActionTeamMemberAdd       = "team.member_add"
	AuditActionTeamMemberRemove    = "team.member_remove"
	AuditActionProjectCreate       = "project.create"
	AuditActionProjectUpdate       = "project.update"
	AuditActionProjectDelete       = "project.delete"
	AuditActionProjectMemberAdd    = "project.member_add"
	AuditActionProjectMemberRemove = "project.member_remove"
	AuditActionFeaturePolicyUpdate      = "system.feature_policy_update"
	AuditActionRetentionCleanup         = "system.retention_cleanup"
	AuditActionReleasePublish           = "system.release_publish"
	AuditActionReleaseActivate          = "system.release_activate"
	AuditActionReleaseUpdate            = "system.release_update"
	AuditActionReleaseDelete            = "system.release_delete"
	AuditActionReleaseVerify            = "system.release_verify"
	AuditActionReleaseIntegrityMismatch = "system.release_integrity_mismatch"
	AuditActionCollectionMinRole   = "collection.min_role_change"
	AuditActionCollectionMove      = "collection.move"
	AuditActionEnvironmentMinRole  = "environment.min_role_change"
)

// AuditActor represents the resolved actor associated with a security audit event.
type AuditActor struct {
	ID       *uuid.UUID `json:"id,omitempty"`
	Email    string     `json:"email"`
	Name     *string    `json:"name,omitempty"`
	Role     string     `json:"role"`
	Inactive bool       `json:"inactive,omitempty"`
}

// AuditTarget represents the resolved target entity of a security audit event.
type AuditTarget struct {
	Type    string     `json:"type"`
	ID      *uuid.UUID `json:"id,omitempty"`
	Name    *string    `json:"name,omitempty"`
	Email   *string    `json:"email,omitempty"`
	Deleted bool       `json:"deleted,omitempty"`
}

// AuditScopeRef represents a resolved team or project scope reference.
type AuditScopeRef struct {
	ID      uuid.UUID `json:"id"`
	Name    *string   `json:"name,omitempty"`
	Deleted bool      `json:"deleted,omitempty"`
}

// AuditScope captures the optional team and project context for a security audit event.
type AuditScope struct {
	Team    *AuditScopeRef `json:"team,omitempty"`
	Project *AuditScopeRef `json:"project,omitempty"`
}

// SecurityAuditLog represents an immutable administrative or membership security event.
type SecurityAuditLog struct {
	ID         uuid.UUID       `json:"id"`
	OccurredAt time.Time       `json:"occurred_at"`
	Actor      AuditActor      `json:"actor"`
	Action     string          `json:"action"`
	Target     AuditTarget     `json:"target"`
	Scope      AuditScope      `json:"scope"`
	Metadata   json.RawMessage `json:"metadata"`
}

// AuditFilterActorOption represents an actor selectable in security audit log filters.
type AuditFilterActorOption struct {
	ID       uuid.UUID `json:"id"`
	Email    string    `json:"email"`
	Name     string    `json:"name"`
	Role     string    `json:"role"`
	Inactive bool      `json:"inactive,omitempty"`
}

// AuditFilterTeamOption represents a team selectable in security audit log filters.
type AuditFilterTeamOption struct {
	ID      uuid.UUID `json:"id"`
	Name    string    `json:"name"`
	Deleted bool      `json:"deleted,omitempty"`
}

// AuditFilterProjectOption represents a project selectable in security audit log filters.
type AuditFilterProjectOption struct {
	ID      uuid.UUID  `json:"id"`
	TeamID  *uuid.UUID `json:"team_id,omitempty"`
	Name    string     `json:"name"`
	Deleted bool       `json:"deleted,omitempty"`
}

// AuditLogFilterOptions bundles target types, actions, actors, teams, and projects that exist in security audit logs.
type AuditLogFilterOptions struct {
	TargetTypes []string                   `json:"target_types"`
	Actions     []string                   `json:"actions"`
	Actors      []AuditFilterActorOption   `json:"actors"`
	Teams       []AuditFilterTeamOption    `json:"teams"`
	Projects    []AuditFilterProjectOption `json:"projects"`
}
