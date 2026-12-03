package service

import (
	"context"
	"errors"
	"fmt"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/repository/postgres"
	"github.com/google/uuid"
)

var (
	ErrFeatureDisabled          = errors.New("operation disabled by feature policy")
	ErrFeaturePolicyUnavailable = errors.New("feature policy unavailable")
	ErrFeaturePolicyConflict    = errors.New("feature policy revision conflict")
	ErrInvalidFeaturePolicy     = errors.New("invalid feature policy")
)

type featurePolicyStore interface {
	Get(ctx context.Context) (*domain.FeaturePolicy, error)
	Update(ctx context.Context, flags domain.FeatureFlags, baseRevision int64, actorID uuid.UUID) (*domain.FeaturePolicy, error)
}

type FeaturePolicyService struct {
	store     featurePolicyStore
	auditRepo *postgres.AuditLogRepository
}

func NewFeaturePolicyService(store featurePolicyStore) *FeaturePolicyService {
	return &FeaturePolicyService{store: store}
}

func (s *FeaturePolicyService) SetAuditLogRepository(auditRepo *postgres.AuditLogRepository) {
	if s != nil {
		s.auditRepo = auditRepo
	}
}

func (s *FeaturePolicyService) Get(ctx context.Context) (*domain.FeaturePolicy, error) {
	if s == nil || s.store == nil {
		return nil, ErrFeaturePolicyUnavailable
	}
	policy, err := s.store.Get(ctx)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrFeaturePolicyUnavailable, err)
	}
	return policy, nil
}

func (s *FeaturePolicyService) Update(ctx context.Context, flags domain.FeatureFlags, baseRevision int64, actorID uuid.UUID) (*domain.FeaturePolicy, error) {
	if baseRevision < 1 || actorID == uuid.Nil {
		return nil, ErrInvalidFeaturePolicy
	}
	if s == nil || s.store == nil {
		return nil, ErrFeaturePolicyUnavailable
	}
	policy, err := s.store.Update(ctx, flags, baseRevision, actorID)
	if errors.Is(err, postgres.ErrFeaturePolicyConflict) {
		return nil, ErrFeaturePolicyConflict
	}
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrFeaturePolicyUnavailable, err)
	}
	return policy, nil
}

// UpdateByActor atomically updates global feature flags and records a security audit event when configured.
func (s *FeaturePolicyService) UpdateByActor(ctx context.Context, flags domain.FeatureFlags, baseRevision int64, actor *domain.User) (*domain.FeaturePolicy, error) {
	if actor == nil {
		return nil, ErrInvalidFeaturePolicy
	}
	policy, err := s.Update(ctx, flags, baseRevision, actor.ID)
	if err != nil {
		return nil, err
	}
	recordSecurityAudit(ctx, s.auditRepo, actor, domain.AuditActionFeaturePolicyUpdate, "feature_policy", nil, nil, nil, map[string]any{
		"revision": policy.Revision,
		"flags": map[string]bool{
			domain.FeatureCollectionMove:   policy.Flags.CollectionMove,
			domain.FeatureCollectionDelete: policy.Flags.CollectionDelete,
			domain.FeatureCollectionExport: policy.Flags.CollectionExport,
		},
	})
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
