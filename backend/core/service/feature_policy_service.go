package service

import (
	"context"
	"errors"
	"fmt"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/repository/postgres"
	"github.com/google/uuid"
)

const (
	maxOfflineGraceMinutes  = 43200
	maxOfflineHardWipeHours = 720
)

var (
	ErrFeatureDisabled          = errors.New("operation disabled by feature policy")
	ErrFeaturePolicyUnavailable = errors.New("feature policy unavailable")
	ErrFeaturePolicyConflict    = errors.New("feature policy revision conflict")
	ErrInvalidFeaturePolicy     = errors.New("invalid feature policy")
)

type featurePolicyStore interface {
	Get(ctx context.Context) (*domain.FeaturePolicy, error)
	Update(ctx context.Context, flags domain.FeatureFlags, sessionOverrides *domain.SessionPolicyOverrides, baseRevision int64, actorID uuid.UUID) (*domain.FeaturePolicy, error)
}

type FeaturePolicyService struct {
	store                featurePolicyStore
	auditRepo            *postgres.AuditLogRepository
	defaultSessionPolicy domain.SessionPolicy
}

func NewFeaturePolicyService(store featurePolicyStore) *FeaturePolicyService {
	return &FeaturePolicyService{
		store:                store,
		defaultSessionPolicy: domain.DefaultSessionPolicy(),
	}
}

func (s *FeaturePolicyService) SetAuditLogRepository(auditRepo *postgres.AuditLogRepository) {
	if s != nil {
		s.auditRepo = auditRepo
	}
}

func (s *FeaturePolicyService) SetDefaultSessionPolicy(policy domain.SessionPolicy) {
	if s == nil {
		return
	}
	policy.Source = domain.PolicySourceEnv
	if policy.RefreshExpirationDays <= 0 {
		policy.RefreshExpirationDays = s.defaultSessionPolicy.RefreshExpirationDays
	}
	s.defaultSessionPolicy = policy
}

func (s *FeaturePolicyService) resolveSessionPolicy(policy *domain.FeaturePolicy) *domain.FeaturePolicy {
	if policy == nil {
		return nil
	}
	resolved := s.defaultSessionPolicy
	resolved.Source = domain.PolicySourceEnv

	ov := policy.SessionPolicyOverrides
	if ov.OfflineGraceMinutes != nil || ov.OfflineHardWipeHours != nil || ov.RequireOnlineOnStartup != nil {
		resolved.Source = domain.PolicySourceDatabase
		if ov.OfflineGraceMinutes != nil {
			resolved.OfflineGraceMinutes = *ov.OfflineGraceMinutes
		}
		if ov.OfflineHardWipeHours != nil {
			resolved.OfflineHardWipeHours = *ov.OfflineHardWipeHours
		}
		if ov.RequireOnlineOnStartup != nil {
			resolved.RequireOnlineOnStartup = *ov.RequireOnlineOnStartup
		}
	}

	copyPolicy := *policy
	copyPolicy.SessionPolicy = &resolved
	return &copyPolicy
}

func (s *FeaturePolicyService) validateSessionOverrides(ov *domain.SessionPolicyOverrides) error {
	if ov == nil {
		return nil
	}
	grace := s.defaultSessionPolicy.OfflineGraceMinutes
	if ov.OfflineGraceMinutes != nil {
		grace = *ov.OfflineGraceMinutes
	}
	wipe := s.defaultSessionPolicy.OfflineHardWipeHours
	if ov.OfflineHardWipeHours != nil {
		wipe = *ov.OfflineHardWipeHours
	}
	if grace < 0 || grace > maxOfflineGraceMinutes {
		return fmt.Errorf("%w: offline_grace_minutes must be between 0 and %d", ErrInvalidFeaturePolicy, maxOfflineGraceMinutes)
	}
	if wipe < 0 || wipe > maxOfflineHardWipeHours {
		return fmt.Errorf("%w: offline_hard_wipe_hours must be between 0 and %d", ErrInvalidFeaturePolicy, maxOfflineHardWipeHours)
	}
	if wipe > 0 && wipe*60 < grace {
		return fmt.Errorf("%w: offline_hard_wipe_hours * 60 must be >= offline_grace_minutes", ErrInvalidFeaturePolicy)
	}
	return nil
}

func (s *FeaturePolicyService) Get(ctx context.Context) (*domain.FeaturePolicy, error) {
	if s == nil || s.store == nil {
		return nil, ErrFeaturePolicyUnavailable
	}
	policy, err := s.store.Get(ctx)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrFeaturePolicyUnavailable, err)
	}
	return s.resolveSessionPolicy(policy), nil
}

func (s *FeaturePolicyService) Update(ctx context.Context, flags domain.FeatureFlags, sessionOverrides *domain.SessionPolicyOverrides, baseRevision int64, actorID uuid.UUID) (*domain.FeaturePolicy, error) {
	if baseRevision < 1 || actorID == uuid.Nil {
		return nil, ErrInvalidFeaturePolicy
	}
	if err := s.validateSessionOverrides(sessionOverrides); err != nil {
		return nil, err
	}
	if s == nil || s.store == nil {
		return nil, ErrFeaturePolicyUnavailable
	}
	policy, err := s.store.Update(ctx, flags, sessionOverrides, baseRevision, actorID)
	if errors.Is(err, postgres.ErrFeaturePolicyConflict) {
		return nil, ErrFeaturePolicyConflict
	}
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrFeaturePolicyUnavailable, err)
	}
	return s.resolveSessionPolicy(policy), nil
}

// UpdateByActor atomically updates global feature flags and session security policy, and records a security audit event when configured.
func (s *FeaturePolicyService) UpdateByActor(ctx context.Context, flags domain.FeatureFlags, sessionOverrides *domain.SessionPolicyOverrides, baseRevision int64, actor *domain.User) (*domain.FeaturePolicy, error) {
	if actor == nil {
		return nil, ErrInvalidFeaturePolicy
	}
	policy, err := s.Update(ctx, flags, sessionOverrides, baseRevision, actor.ID)
	if err != nil {
		return nil, err
	}
	metadata := map[string]any{
		"revision": policy.Revision,
		"flags": map[string]bool{
			domain.FeatureCollectionMove:   policy.Flags.CollectionMove,
			domain.FeatureCollectionDelete: policy.Flags.CollectionDelete,
			domain.FeatureCollectionExport: policy.Flags.CollectionExport,
		},
	}
	if policy.SessionPolicy != nil {
		metadata["session_policy"] = map[string]any{
			"offline_grace_minutes":     policy.SessionPolicy.OfflineGraceMinutes,
			"offline_hard_wipe_hours":   policy.SessionPolicy.OfflineHardWipeHours,
			"require_online_on_startup": policy.SessionPolicy.RequireOnlineOnStartup,
			"source":                    policy.SessionPolicy.Source,
		}
	}
	recordSecurityAudit(ctx, s.auditRepo, actor, domain.AuditActionFeaturePolicyUpdate, "feature_policy", nil, nil, nil, metadata)
	return policy, nil
}

func (s *FeaturePolicyService) RequireEnabled(ctx context.Context, feature string) error {
	policy, err := s.Get(ctx)
	if err != nil {
		return err
	}
	if !policy.Flags.IsEnabled(feature) {
		return ErrFeatureDisabled
	}
	return nil
}
