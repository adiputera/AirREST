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

	PolicySourceEnv      = "env"
	PolicySourceDatabase = "database"
)

type FeatureFlags struct {
	CollectionMove   bool `json:"collection.move"`
	CollectionDelete bool `json:"collection.delete"`
	CollectionExport bool `json:"collection.export"`
}

type FeaturePolicyCapabilities struct {
	SavedExamples bool `json:"saved_examples"`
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

type FeaturePolicy struct {
	Flags                  FeatureFlags               `json:"flags"`
	SessionPolicy          *SessionPolicy             `json:"session_policy,omitempty"`
	SessionPolicyOverrides SessionPolicyOverrides     `json:"-"`
	Revision               int64                      `json:"revision"`
	UpdatedBy              *uuid.UUID                 `json:"updated_by,omitempty"`
	UpdatedAt              time.Time                  `json:"updated_at"`
	Capabilities           *FeaturePolicyCapabilities `json:"capabilities,omitempty"`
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
