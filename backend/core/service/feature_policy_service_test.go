package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/repository/postgres"
	"github.com/google/uuid"
)

type fakeFeaturePolicyStore struct {
	policy *domain.FeaturePolicy
	err    error
}

func (s *fakeFeaturePolicyStore) Get(context.Context) (*domain.FeaturePolicy, error) {
	if s.err != nil {
		return nil, s.err
	}
	return s.policy, nil
}

func (s *fakeFeaturePolicyStore) Update(_ context.Context, flags domain.FeatureFlags, sessionOverrides *domain.SessionPolicyOverrides, baseRevision int64, actorID uuid.UUID) (*domain.FeaturePolicy, error) {
	if s.err != nil {
		return nil, s.err
	}
	if s.policy == nil || s.policy.Revision != baseRevision {
		return nil, postgres.ErrFeaturePolicyConflict
	}
	nextOverrides := s.policy.SessionPolicyOverrides
	if sessionOverrides != nil {
		if sessionOverrides.OfflineGraceMinutes != nil {
			v := *sessionOverrides.OfflineGraceMinutes
			nextOverrides.OfflineGraceMinutes = &v
		}
		if sessionOverrides.OfflineHardWipeHours != nil {
			v := *sessionOverrides.OfflineHardWipeHours
			nextOverrides.OfflineHardWipeHours = &v
		}
		if sessionOverrides.RequireOnlineOnStartup != nil {
			v := *sessionOverrides.RequireOnlineOnStartup
			nextOverrides.RequireOnlineOnStartup = &v
		}
	}
	s.policy = &domain.FeaturePolicy{
		Flags:                  flags,
		SessionPolicyOverrides: nextOverrides,
		Revision:               baseRevision + 1,
		UpdatedBy:              &actorID,
		UpdatedAt:              time.Now().UTC(),
	}
	return s.policy, nil
}

func TestFeaturePolicyServiceRequireEnabled(t *testing.T) {
	tests := []struct {
		name    string
		flags   domain.FeatureFlags
		feature string
		wantErr error
	}{
		{name: "allows enabled collection delete", flags: domain.DefaultFeatureFlags(), feature: domain.FeatureCollectionDelete},
		{name: "rejects disabled collection move", flags: domain.FeatureFlags{CollectionDelete: true, CollectionExport: true}, feature: domain.FeatureCollectionMove, wantErr: ErrFeatureDisabled},
		{name: "rejects unknown feature", flags: domain.DefaultFeatureFlags(), feature: "unknown", wantErr: ErrFeatureDisabled},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			store := &fakeFeaturePolicyStore{policy: &domain.FeaturePolicy{Flags: tt.flags, Revision: 1}}
			svc := NewFeaturePolicyService(store)

			err := svc.RequireEnabled(context.Background(), tt.feature)
			if !errors.Is(err, tt.wantErr) {
				t.Fatalf("RequireEnabled() error = %v, want %v", err, tt.wantErr)
			}
		})
	}
}

func TestFeaturePolicyServiceFailsClosedWhenStoreUnavailable(t *testing.T) {
	svc := NewFeaturePolicyService(&fakeFeaturePolicyStore{err: errors.New("database unavailable")})

	err := svc.RequireEnabled(context.Background(), domain.FeatureCollectionDelete)
	if !errors.Is(err, ErrFeaturePolicyUnavailable) {
		t.Fatalf("RequireEnabled() error = %v, want ErrFeaturePolicyUnavailable", err)
	}
}

func TestFeaturePolicyServiceSessionPolicyPrecedenceAndValidation(t *testing.T) {
	store := &fakeFeaturePolicyStore{
		policy: &domain.FeaturePolicy{
			Flags:    domain.DefaultFeatureFlags(),
			Revision: 1,
		},
	}
	svc := NewFeaturePolicyService(store)
	svc.SetDefaultSessionPolicy(domain.SessionPolicy{
		OfflineGraceMinutes:    45,
		OfflineHardWipeHours:   12,
		RequireOnlineOnStartup: false,
		RefreshExpirationDays:  3,
	})

	// 1. Without DB overrides, falls back to env default
	got, err := svc.Get(context.Background())
	if err != nil {
		t.Fatalf("Get() unexpected error: %v", err)
	}
	if got.SessionPolicy == nil || got.SessionPolicy.Source != domain.PolicySourceEnv ||
		got.SessionPolicy.OfflineGraceMinutes != 45 || got.SessionPolicy.OfflineHardWipeHours != 12 ||
		got.SessionPolicy.RefreshExpirationDays != 3 || got.SessionPolicy.RequireOnlineOnStartup {
		t.Fatalf("expected env default session policy, got %+v", got.SessionPolicy)
	}

	// 2. Rejects invalid session policy bounds / relationship
	badGrace := 120
	badWipe := 1
	badStartup := true
	_, err = svc.Update(context.Background(), domain.DefaultFeatureFlags(), &domain.SessionPolicyOverrides{
		OfflineGraceMinutes:    &badGrace,
		OfflineHardWipeHours:   &badWipe,
		RequireOnlineOnStartup: &badStartup,
	}, 1, uuid.New())
	if !errors.Is(err, ErrInvalidFeaturePolicy) {
		t.Fatalf("expected ErrInvalidFeaturePolicy for wipe*60 < grace, got %v", err)
	}

	// 3. DB override to 0 / true takes precedence over env default and allows wipe > refresh TTL (warn-only in UI)
	zeroGrace := 0
	wipe168 := 168
	startupTrue := true
	updated, err := svc.Update(context.Background(), domain.DefaultFeatureFlags(), &domain.SessionPolicyOverrides{
		OfflineGraceMinutes:    &zeroGrace,
		OfflineHardWipeHours:   &wipe168,
		RequireOnlineOnStartup: &startupTrue,
	}, 1, uuid.New())
	if err != nil {
		t.Fatalf("Update() unexpected error: %v", err)
	}
	if updated.SessionPolicy == nil || updated.SessionPolicy.Source != domain.PolicySourceDatabase ||
		updated.SessionPolicy.OfflineGraceMinutes != 0 || updated.SessionPolicy.OfflineHardWipeHours != 168 ||
		updated.SessionPolicy.RefreshExpirationDays != 3 || !updated.SessionPolicy.RequireOnlineOnStartup {
		t.Fatalf("expected DB override session policy, got %+v", updated.SessionPolicy)
	}

	// 4. Subsequent update without sessionOverrides preserves existing DB overrides
	updated2, err := svc.Update(context.Background(), domain.FeatureFlags{CollectionDelete: true}, nil, 2, uuid.New())
	if err != nil {
		t.Fatalf("Update() without sessionOverrides unexpected error: %v", err)
	}
	if updated2.SessionPolicy == nil || updated2.SessionPolicy.Source != domain.PolicySourceDatabase ||
		updated2.SessionPolicy.OfflineGraceMinutes != 0 || updated2.SessionPolicy.OfflineHardWipeHours != 168 ||
		updated2.SessionPolicy.RefreshExpirationDays != 3 || !updated2.SessionPolicy.RequireOnlineOnStartup {
		t.Fatalf("expected preserved DB override session policy, got %+v", updated2.SessionPolicy)
	}
}
