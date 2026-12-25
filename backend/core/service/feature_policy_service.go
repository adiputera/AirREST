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
	Update(ctx context.Context, flags domain.FeatureFlags, sessionOverrides *domain.SessionPolicyOverrides, retentionOverrides *domain.RetentionPolicyOverrides, baseRevision int64, actorID uuid.UUID) (*domain.FeaturePolicy, error)
}

type FeaturePolicyService struct {
	store                  featurePolicyStore
	auditRepo              *postgres.AuditLogRepository
	defaultSessionPolicy   domain.SessionPolicy
	defaultRetentionPolicy domain.RetentionPolicy
}

func NewFeaturePolicyService(store featurePolicyStore) *FeaturePolicyService {
	return &FeaturePolicyService{
		store:                  store,
		defaultSessionPolicy:   domain.DefaultSessionPolicy(),
		defaultRetentionPolicy: domain.DefaultRetentionPolicy(),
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

func (s *FeaturePolicyService) SetDefaultRetentionPolicy(policy domain.RetentionPolicy) {
	if s == nil {
		return
	}
	policy.Source = domain.PolicySourceEnv
	if policy.SoftDeleteDays < minRetentionDays || policy.SoftDeleteDays > maxRetentionDays {
		policy.SoftDeleteDays = domain.DefaultRetentionPolicy().SoftDeleteDays
	}
	if policy.ReceiptDays < minRetentionDays || policy.ReceiptDays > maxRetentionDays {
		policy.ReceiptDays = domain.DefaultRetentionPolicy().ReceiptDays
	}
	if policy.AuditLogDays < minRetentionDays || policy.AuditLogDays > maxRetentionDays {
		policy.AuditLogDays = domain.DefaultRetentionPolicy().AuditLogDays
	}
	s.defaultRetentionPolicy = policy
}

func (s *FeaturePolicyService) resolvePolicies(policy *domain.FeaturePolicy) *domain.FeaturePolicy {
	if policy == nil {
		return nil
	}
	resolvedSession := s.defaultSessionPolicy
	resolvedSession.Source = domain.PolicySourceEnv

	ov := policy.SessionPolicyOverrides
	if ov.OfflineGraceMinutes != nil || ov.OfflineHardWipeHours != nil || ov.RequireOnlineOnStartup != nil {
		resolvedSession.Source = domain.PolicySourceDatabase
		if ov.OfflineGraceMinutes != nil {
			resolvedSession.OfflineGraceMinutes = *ov.OfflineGraceMinutes
		}
		if ov.OfflineHardWipeHours != nil {
			resolvedSession.OfflineHardWipeHours = *ov.OfflineHardWipeHours
		}
		if ov.RequireOnlineOnStartup != nil {
			resolvedSession.RequireOnlineOnStartup = *ov.RequireOnlineOnStartup
		}
	}

	resolvedRetention := s.defaultRetentionPolicy
	resolvedRetention.Source = domain.PolicySourceEnv

	rov := policy.RetentionPolicyOverrides
	if rov.SoftDeleteDays != nil || rov.ReceiptDays != nil || rov.AuditLogDays != nil {
		resolvedRetention.Source = domain.PolicySourceDatabase
		if rov.SoftDeleteDays != nil {
			resolvedRetention.SoftDeleteDays = *rov.SoftDeleteDays
		}
		if rov.ReceiptDays != nil {
			resolvedRetention.ReceiptDays = *rov.ReceiptDays
		}
		if rov.AuditLogDays != nil {
			resolvedRetention.AuditLogDays = *rov.AuditLogDays
		}
	}

	copyPolicy := *policy
	copyPolicy.SessionPolicy = &resolvedSession
	copyPolicy.RetentionPolicy = &resolvedRetention
	return &copyPolicy
}

func mergeSessionPolicy(base domain.SessionPolicy, existing domain.SessionPolicyOverrides, incoming *domain.SessionPolicyOverrides) domain.SessionPolicy {
	res := base
	if existing.OfflineGraceMinutes != nil {
		res.OfflineGraceMinutes = *existing.OfflineGraceMinutes
	}
	if existing.OfflineHardWipeHours != nil {
		res.OfflineHardWipeHours = *existing.OfflineHardWipeHours
	}
	if existing.RequireOnlineOnStartup != nil {
		res.RequireOnlineOnStartup = *existing.RequireOnlineOnStartup
	}
	if incoming != nil {
		if incoming.OfflineGraceMinutes != nil {
			res.OfflineGraceMinutes = *incoming.OfflineGraceMinutes
		}
		if incoming.OfflineHardWipeHours != nil {
			res.OfflineHardWipeHours = *incoming.OfflineHardWipeHours
		}
		if incoming.RequireOnlineOnStartup != nil {
			res.RequireOnlineOnStartup = *incoming.RequireOnlineOnStartup
		}
	}
	return res
}

func mergeRetentionPolicy(base domain.RetentionPolicy, existing domain.RetentionPolicyOverrides, incoming *domain.RetentionPolicyOverrides) domain.RetentionPolicy {
	res := base
	if existing.SoftDeleteDays != nil {
		res.SoftDeleteDays = *existing.SoftDeleteDays
	}
	if existing.ReceiptDays != nil {
		res.ReceiptDays = *existing.ReceiptDays
	}
	if existing.AuditLogDays != nil {
		res.AuditLogDays = *existing.AuditLogDays
	}
	if incoming != nil {
		if incoming.SoftDeleteDays != nil {
			res.SoftDeleteDays = *incoming.SoftDeleteDays
		}
		if incoming.ReceiptDays != nil {
			res.ReceiptDays = *incoming.ReceiptDays
		}
		if incoming.AuditLogDays != nil {
			res.AuditLogDays = *incoming.AuditLogDays
		}
	}
	return res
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

func (s *FeaturePolicyService) validateRetentionOverrides(ov *domain.RetentionPolicyOverrides) error {
	if ov == nil {
		return nil
	}
	check := func(ptr *int, field string) error {
		if ptr == nil {
			return nil
		}
		if *ptr < minRetentionDays || *ptr > maxRetentionDays {
			return fmt.Errorf("%w: %s must be between %d and %d", ErrInvalidFeaturePolicy, field, minRetentionDays, maxRetentionDays)
		}
		return nil
	}
	if err := check(ov.SoftDeleteDays, "soft_delete_days"); err != nil {
		return err
	}
	if err := check(ov.ReceiptDays, "receipt_days"); err != nil {
		return err
	}
	return check(ov.AuditLogDays, "audit_log_days")
}

func (s *FeaturePolicyService) Get(ctx context.Context) (*domain.FeaturePolicy, error) {
	if s == nil || s.store == nil {
		return nil, ErrFeaturePolicyUnavailable
	}
	policy, err := s.store.Get(ctx)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrFeaturePolicyUnavailable, err)
	}
	return s.resolvePolicies(policy), nil
}

func (s *FeaturePolicyService) Update(ctx context.Context, flags domain.FeatureFlags, sessionOverrides *domain.SessionPolicyOverrides, retentionOverrides *domain.RetentionPolicyOverrides, baseRevision int64, actorID uuid.UUID) (*domain.FeaturePolicy, error) {
	if baseRevision < 1 || actorID == uuid.Nil {
		return nil, ErrInvalidFeaturePolicy
	}
	if err := s.validateSessionOverrides(sessionOverrides); err != nil {
		return nil, err
	}
	if err := s.validateRetentionOverrides(retentionOverrides); err != nil {
		return nil, err
	}
	if s == nil || s.store == nil {
		return nil, ErrFeaturePolicyUnavailable
	}
	if sessionOverrides != nil || retentionOverrides != nil {
		current, err := s.store.Get(ctx)
		if err != nil {
			return nil, fmt.Errorf("%w: %v", ErrFeaturePolicyUnavailable, err)
		}
		effectiveSession := mergeSessionPolicy(s.defaultSessionPolicy, current.SessionPolicyOverrides, sessionOverrides)
		effectiveRetention := mergeRetentionPolicy(s.defaultRetentionPolicy, current.RetentionPolicyOverrides, retentionOverrides)
		floorHours := domain.EffectiveSoftDeleteFloorHours(effectiveSession)
		if effectiveRetention.SoftDeleteDays*24 < floorHours {
			return nil, fmt.Errorf("%w: retention soft_delete_days (%d days / %dh) must be at least %dh to satisfy offline session safety floor", ErrInvalidFeaturePolicy, effectiveRetention.SoftDeleteDays, effectiveRetention.SoftDeleteDays*24, floorHours)
		}
	}
	policy, err := s.store.Update(ctx, flags, sessionOverrides, retentionOverrides, baseRevision, actorID)
	if errors.Is(err, postgres.ErrFeaturePolicyConflict) {
		return nil, ErrFeaturePolicyConflict
	}
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrFeaturePolicyUnavailable, err)
	}
	return s.resolvePolicies(policy), nil
}

// UpdateByActor atomically updates global feature flags, session security policy, and retention policy, and records a security audit event when configured.
func (s *FeaturePolicyService) UpdateByActor(ctx context.Context, flags domain.FeatureFlags, sessionOverrides *domain.SessionPolicyOverrides, retentionOverrides *domain.RetentionPolicyOverrides, baseRevision int64, actor *domain.User) (*domain.FeaturePolicy, error) {
	if actor == nil {
		return nil, ErrInvalidFeaturePolicy
	}
	policy, err := s.Update(ctx, flags, sessionOverrides, retentionOverrides, baseRevision, actor.ID)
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
	if policy.RetentionPolicy != nil {
		metadata["retention_policy"] = map[string]any{
			"soft_delete_days": policy.RetentionPolicy.SoftDeleteDays,
			"receipt_days":     policy.RetentionPolicy.ReceiptDays,
			"audit_log_days":   policy.RetentionPolicy.AuditLogDays,
			"source":           policy.RetentionPolicy.Source,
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
