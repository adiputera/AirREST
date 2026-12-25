package domain

import (
	"time"

	"github.com/google/uuid"
)

const (
	FeatureCollectionMove   = "collection.move"
	FeatureCollectionDelete = "collection.delete"
	FeatureCollectionExport = "collection.export"

	PolicySessionOfflineGraceMinutes    = "session.offline_grace_minutes"
	PolicySessionOfflineHardWipeHours   = "session.offline_hard_wipe_hours"
	PolicySessionRequireOnlineOnStartup = "session.require_online_on_startup"

	PolicyRetentionSoftDeleteDays = "retention.soft_delete_days"
	PolicyRetentionReceiptDays    = "retention.receipt_days"
	PolicyRetentionAuditLogDays   = "retention.audit_log_days"

	PolicySourceEnv      = "env"
	PolicySourceDatabase = "database"

	CapabilitySavedExamples = "saved_examples"
)

type FeatureFlags struct {
	CollectionMove   bool `json:"collection.move"`
	CollectionDelete bool `json:"collection.delete"`
	CollectionExport bool `json:"collection.export"`
}

// FeaturePolicyCapabilities maps server-supported feature keys to enabled flags.
// Unknown or omitted keys must be treated as unsupported (fail-closed) by clients.
type FeaturePolicyCapabilities map[string]bool

// ServerCapabilityProvider resolves the server-supported capabilities map
// exposed to authenticated clients via feature policy endpoints.
type ServerCapabilityProvider interface {
	Capabilities() map[string]bool
}

// CapabilityFunc adapts a function into a ServerCapabilityProvider.
type CapabilityFunc func() map[string]bool

func (f CapabilityFunc) Capabilities() map[string]bool {
	if f == nil {
		return nil
	}
	return f()
}

// DefaultServerCapabilities returns a fresh copy of the baseline capabilities
// supported by this backend build.
func DefaultServerCapabilities() FeaturePolicyCapabilities {
	return FeaturePolicyCapabilities{
		CapabilitySavedExamples: true,
	}
}

// MergeServerCapabilities returns a fresh map combining base with overrides left-to-right.
func MergeServerCapabilities(base map[string]bool, overrides ...map[string]bool) FeaturePolicyCapabilities {
	merged := make(FeaturePolicyCapabilities, len(base))
	for key, enabled := range base {
		merged[key] = enabled
	}
	for _, override := range overrides {
		for key, enabled := range override {
			merged[key] = enabled
		}
	}
	return merged
}

type SessionPolicy struct {
	OfflineGraceMinutes    int    `json:"offline_grace_minutes"`
	OfflineHardWipeHours   int    `json:"offline_hard_wipe_hours"`
	RequireOnlineOnStartup bool   `json:"require_online_on_startup"`
	RefreshExpirationDays  int    `json:"refresh_expiration_days,omitempty"`
	Source                 string `json:"source,omitempty"`
}

type SessionPolicyOverrides struct {
	OfflineGraceMinutes    *int
	OfflineHardWipeHours   *int
	RequireOnlineOnStartup *bool
}

type RetentionPolicy struct {
	SoftDeleteDays int    `json:"soft_delete_days"`
	ReceiptDays    int    `json:"receipt_days"`
	AuditLogDays   int    `json:"audit_log_days"`
	Source         string `json:"source,omitempty"`
}

type RetentionPolicyOverrides struct {
	SoftDeleteDays *int
	ReceiptDays    *int
	AuditLogDays   *int
}

type FeaturePolicy struct {
	Flags                    FeatureFlags               `json:"flags"`
	SessionPolicy            *SessionPolicy             `json:"session_policy,omitempty"`
	SessionPolicyOverrides   SessionPolicyOverrides     `json:"-"`
	RetentionPolicy          *RetentionPolicy           `json:"retention_policy,omitempty"`
	RetentionPolicyOverrides RetentionPolicyOverrides   `json:"-"`
	Revision                 int64                      `json:"revision"`
	UpdatedBy                *uuid.UUID                 `json:"updated_by,omitempty"`
	UpdatedAt                time.Time                  `json:"updated_at"`
	Capabilities             *FeaturePolicyCapabilities `json:"capabilities,omitempty"`
}

func DefaultFeatureFlags() FeatureFlags {
	return FeatureFlags{
		CollectionMove:   true,
		CollectionDelete: true,
		CollectionExport: true,
	}
}

func DefaultSessionPolicy() SessionPolicy {
	return SessionPolicy{
		OfflineGraceMinutes:    60,
		OfflineHardWipeHours:   24,
		RequireOnlineOnStartup: false,
		RefreshExpirationDays:  7,
		Source:                 PolicySourceEnv,
	}
}

func DefaultRetentionPolicy() RetentionPolicy {
	return RetentionPolicy{
		SoftDeleteDays: 90,
		ReceiptDays:    30,
		AuditLogDays:   365,
		Source:         PolicySourceEnv,
	}
}

// EffectiveSoftDeleteFloorHours returns the minimum age in hours that soft-deleted
// data must reach before permanent purge so offline clients can safely receive tombstones.
func EffectiveSoftDeleteFloorHours(session SessionPolicy) int {
	if session.OfflineHardWipeHours > 0 {
		return session.OfflineHardWipeHours
	}
	refreshDays := session.RefreshExpirationDays
	if refreshDays <= 0 {
		refreshDays = DefaultSessionPolicy().RefreshExpirationDays
	}
	return refreshDays * 24
}

func (f FeatureFlags) IsEnabled(feature string) bool {
	switch feature {
	case FeatureCollectionMove:
		return f.CollectionMove
	case FeatureCollectionDelete:
		return f.CollectionDelete
	case FeatureCollectionExport:
		return f.CollectionExport
	default:
		return false
	}
}
