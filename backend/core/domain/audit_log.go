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
	AuditActionTeamMemberAdd       = "team.member_add"
	AuditActionTeamMemberRemove    = "team.member_remove"
	AuditActionProjectMemberAdd    = "project.member_add"
	AuditActionProjectMemberRemove = "project.member_remove"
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
