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
	AuditActionFeaturePolicyUpdate = "system.feature_policy_update"
	AuditActionRetentionCleanup    = "system.retention_cleanup"
	AuditActionCollectionMinRole   = "collection.min_role_change"
	AuditActionCollectionMove      = "collection.move"
	AuditActionEnvironmentMinRole  = "environment.min_role_change"
)

// SecurityAuditLog represents an immutable administrative or membership security event.
type SecurityAuditLog struct {
	ID             uuid.UUID       `json:"id"`
	OccurredAt     time.Time       `json:"occurred_at"`
	ActorID        *uuid.UUID      `json:"actor_id,omitempty"`
	ActorEmail     string          `json:"actor_email"`
	ActorRole      string          `json:"actor_role"`
	Action         string          `json:"action"`
	TargetType     string          `json:"target_type"`
	TargetID       *uuid.UUID      `json:"target_id,omitempty"`
	ScopeTeamID    *uuid.UUID      `json:"scope_team_id,omitempty"`
	ScopeProjectID *uuid.UUID      `json:"scope_project_id,omitempty"`
	Metadata       json.RawMessage `json:"metadata"`
}
