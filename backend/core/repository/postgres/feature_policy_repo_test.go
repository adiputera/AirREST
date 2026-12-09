package postgres

import (
	"testing"

	"github.com/adiputera/airrest-backend/core/domain"
)

func TestDecodeFeaturePoliciesJSON(t *testing.T) {
	flags, overrides, err := decodeFeaturePoliciesJSON([]byte(`{
		"collection.move": false,
		"collection.delete": true,
		"collection.export": false
	}`))
	if err != nil {
		t.Fatalf("unexpected decode error: %v", err)
	}
	if flags.CollectionMove || !flags.CollectionDelete || flags.CollectionExport {
		t.Fatalf("unexpected decoded flags: %+v", flags)
	}
	if overrides.OfflineGraceMinutes != nil || overrides.OfflineHardWipeHours != nil || overrides.RequireOnlineOnStartup != nil {
		t.Fatalf("expected nil session overrides when absent, got %+v", overrides)
	}

	flags, overrides, err = decodeFeaturePoliciesJSON([]byte(`{
		"collection.move": true,
		"collection.delete": true,
		"collection.export": true,
		"session.offline_grace_minutes": 0,
		"session.offline_hard_wipe_hours": 12,
		"session.require_online_on_startup": true
	}`))
	if err != nil {
		t.Fatalf("unexpected decode error: %v", err)
	}
	if overrides.OfflineGraceMinutes == nil || *overrides.OfflineGraceMinutes != 0 {
		t.Fatalf("expected OfflineGraceMinutes=0 override, got %+v", overrides.OfflineGraceMinutes)
	}
	if overrides.OfflineHardWipeHours == nil || *overrides.OfflineHardWipeHours != 12 {
		t.Fatalf("expected OfflineHardWipeHours=12 override, got %+v", overrides.OfflineHardWipeHours)
	}
	if overrides.RequireOnlineOnStartup == nil || !*overrides.RequireOnlineOnStartup {
		t.Fatalf("expected RequireOnlineOnStartup=true override, got %+v", overrides.RequireOnlineOnStartup)
	}

	// Empty JSON falls back to default feature flags
	flags, _, err = decodeFeaturePoliciesJSON([]byte(`{}`))
	if err != nil {
		t.Fatalf("unexpected decode error for empty object: %v", err)
	}
	if flags != domain.DefaultFeatureFlags() {
		t.Fatalf("expected default flags for empty JSON, got %+v", flags)
	}
}
