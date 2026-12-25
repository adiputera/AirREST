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

func (s *fakeFeaturePolicyStore) Update(_ context.Context, flags domain.FeatureFlags, sessionOverrides *domain.SessionPolicyOverrides, retentionOverrides *domain.RetentionPolicyOverrides, baseRevision int64, actorID uuid.UUID) (*domain.FeaturePolicy, error) {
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
	nextRetentionOverrides := s.policy.RetentionPolicyOverrides
	if retentionOverrides != nil {
		if retentionOverrides.SoftDeleteDays != nil {
			v := *retentionOverrides.SoftDeleteDays
			nextRetentionOverrides.SoftDeleteDays = &v
		}
		if retentionOverrides.ReceiptDays != nil {
			v := *retentionOverrides.ReceiptDays
			nextRetentionOverrides.ReceiptDays = &v
		}
		if retentionOverrides.AuditLogDays != nil {
			v := *retentionOverrides.AuditLogDays
			nextRetentionOverrides.AuditLogDays = &v
		}
	}
	s.policy = &domain.FeaturePolicy{
		Flags:                    flags,
		SessionPolicyOverrides:   nextOverrides,
		RetentionPolicyOverrides: nextRetentionOverrides,
		Revision:                 baseRevision + 1,
		UpdatedBy:                &actorID,
		UpdatedAt:                time.Now().UTC(),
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
	}, nil, 1, uuid.New())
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
	}, nil, 1, uuid.New())
	if err != nil {
		t.Fatalf("Update() unexpected error: %v", err)
	}
	if updated.SessionPolicy == nil || updated.SessionPolicy.Source != domain.PolicySourceDatabase ||
		updated.SessionPolicy.OfflineGraceMinutes != 0 || updated.SessionPolicy.OfflineHardWipeHours != 168 ||
		updated.SessionPolicy.RefreshExpirationDays != 3 || !updated.SessionPolicy.RequireOnlineOnStartup {
		t.Fatalf("expected DB override session policy, got %+v", updated.SessionPolicy)
	}

	// 4. Subsequent update without sessionOverrides preserves existing DB overrides
	updated2, err := svc.Update(context.Background(), domain.FeatureFlags{CollectionDelete: true}, nil, nil, 2, uuid.New())
	if err != nil {
		t.Fatalf("Update() without sessionOverrides unexpected error: %v", err)
	}
	if updated2.SessionPolicy == nil || updated2.SessionPolicy.Source != domain.PolicySourceDatabase ||
		updated2.SessionPolicy.OfflineGraceMinutes != 0 || updated2.SessionPolicy.OfflineHardWipeHours != 168 ||
		updated2.SessionPolicy.RefreshExpirationDays != 3 || !updated2.SessionPolicy.RequireOnlineOnStartup {
		t.Fatalf("expected preserved DB override session policy, got %+v", updated2.SessionPolicy)
	}
}

func TestFeaturePolicyServiceRetentionPolicyAndFloorValidation(t *testing.T) {
	store := &fakeFeaturePolicyStore{
		policy: &domain.FeaturePolicy{
			Flags:    domain.DefaultFeatureFlags(),
			Revision: 1,
		},
	}
	svc := NewFeaturePolicyService(store)
	svc.SetDefaultSessionPolicy(domain.SessionPolicy{
		OfflineGraceMinutes:    60,
		OfflineHardWipeHours:   72, // 3 days floor
		RequireOnlineOnStartup: false,
		RefreshExpirationDays:  7,
	})
	svc.SetDefaultRetentionPolicy(domain.RetentionPolicy{
		SoftDeleteDays: 90,
		ReceiptDays:    30,
		AuditLogDays:   365,
	})

	// 1. Defaults come from env
	got, err := svc.Get(context.Background())
	if err != nil {
		t.Fatalf("Get() error: %v", err)
	}
	if got.RetentionPolicy == nil || got.RetentionPolicy.Source != domain.PolicySourceEnv ||
		got.RetentionPolicy.SoftDeleteDays != 90 || got.RetentionPolicy.ReceiptDays != 30 || got.RetentionPolicy.AuditLogDays != 365 {
		t.Fatalf("unexpected default retention policy: %+v", got.RetentionPolicy)
	}

	// 2. Rejects soft_delete_days below offline_hard_wipe_hours floor (2d=48h < 72h)
	twoDays := 2
	receiptDays := 15
	auditDays := 180
	_, err = svc.Update(context.Background(), domain.DefaultFeatureFlags(), nil, &domain.RetentionPolicyOverrides{
		SoftDeleteDays: &twoDays,
		ReceiptDays:    &receiptDays,
		AuditLogDays:   &auditDays,
	}, 1, uuid.New())
	if !errors.Is(err, ErrInvalidFeaturePolicy) {
		t.Fatalf("expected ErrInvalidFeaturePolicy for soft_delete_days < wipe floor, got %v", err)
	}

	// 3. Accepts soft_delete_days equal to floor (3d=72h)
	threeDays := 3
	updated, err := svc.Update(context.Background(), domain.DefaultFeatureFlags(), nil, &domain.RetentionPolicyOverrides{
		SoftDeleteDays: &threeDays,
		ReceiptDays:    &receiptDays,
		AuditLogDays:   &auditDays,
	}, 1, uuid.New())
	if err != nil {
		t.Fatalf("Update() unexpected error: %v", err)
	}
	if updated.RetentionPolicy == nil || updated.RetentionPolicy.Source != domain.PolicySourceDatabase ||
		updated.RetentionPolicy.SoftDeleteDays != 3 || updated.RetentionPolicy.ReceiptDays != 15 || updated.RetentionPolicy.AuditLogDays != 180 {
		t.Fatalf("unexpected updated retention policy: %+v", updated.RetentionPolicy)
	}

	// 4. Rejects raising offline_hard_wipe_hours above existing DB soft_delete_days (96h > 3d*24h)
	zeroGrace := 0
	wipe96 := 96
	startup := false
	_, err = svc.Update(context.Background(), domain.DefaultFeatureFlags(), &domain.SessionPolicyOverrides{
		OfflineGraceMinutes:    &zeroGrace,
		OfflineHardWipeHours:   &wipe96,
		RequireOnlineOnStartup: &startup,
	}, nil, 2, uuid.New())
	if !errors.Is(err, ErrInvalidFeaturePolicy) {
		t.Fatalf("expected ErrInvalidFeaturePolicy when raising wipe hours above soft_delete_days, got %v", err)
	}

	// 5. Disabling hard wipe (0h) falls back to refresh_expiration_days (7d=168h), blocking existing 3d soft_delete_days
	wipeZero := 0
	_, err = svc.Update(context.Background(), domain.DefaultFeatureFlags(), &domain.SessionPolicyOverrides{
		OfflineGraceMinutes:    &zeroGrace,
		OfflineHardWipeHours:   &wipeZero,
		RequireOnlineOnStartup: &startup,
	}, nil, 2, uuid.New())
	if !errors.Is(err, ErrInvalidFeaturePolicy) {
		t.Fatalf("expected ErrInvalidFeaturePolicy when hard wipe=0 triggers refresh TTL floor > soft_delete_days, got %v", err)
	}

	// 6. Updating both hard wipe=0 and soft_delete_days=7 succeeds
	sevenDays := 7
	updated2, err := svc.Update(context.Background(), domain.DefaultFeatureFlags(), &domain.SessionPolicyOverrides{
		OfflineGraceMinutes:    &zeroGrace,
		OfflineHardWipeHours:   &wipeZero,
		RequireOnlineOnStartup: &startup,
	}, &domain.RetentionPolicyOverrides{
		SoftDeleteDays: &sevenDays,
		ReceiptDays:    &receiptDays,
		AuditLogDays:   &auditDays,
	}, 2, uuid.New())
	if err != nil {
		t.Fatalf("Update() with wipe=0 and soft_delete_days=7 unexpected error: %v", err)
	}
	if updated2.RetentionPolicy == nil || updated2.RetentionPolicy.SoftDeleteDays != 7 {
		t.Fatalf("expected soft_delete_days=7, got %+v", updated2.RetentionPolicy)
	}
}
