package service

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/repository/postgres"
)

var (
	// ErrInvalidTrashRequest indicates invalid Trash query or cleanup parameters.
	ErrInvalidTrashRequest = errors.New("invalid trash request")
)

const (
	defaultTrashLimit = 50
	maxTrashLimit     = 100
)

// TrashStore defines persistence operations required by TrashService.
type TrashStore interface {
	GetSummary(ctx context.Context, policyCutoff, floorCutoff time.Time) (totals, eligiblePolicy, eligibleFloor domain.TrashTableCounts, err error)
	ListItems(ctx context.Context, entity domain.TrashEntity, filter postgres.TrashListFilter) ([]domain.TrashItem, int64, error)
}

// TrashCleanupRunner executes policy-driven or floor-guarded Trash purges.
type TrashCleanupRunner interface {
	RunTrashCleanup(ctx context.Context, input TrashCleanupInput) (*RetentionCleanupResult, error)
	RecordCleanupAudit(ctx context.Context, actor *domain.User, authMode string, res *RetentionCleanupResult)
}

// TrashListInput holds query parameters for listing a Trash entity tab.
type TrashListInput struct {
	Entity string
	Query  string
	Status string
	Limit  int
	Offset int
}

// TrashService coordinates Trash inspection and delegates purge execution to RetentionService.
type TrashService struct {
	store                TrashStore
	policyResolver       RetentionPolicyResolver
	cleanupRunner        TrashCleanupRunner
	defaultRetention     domain.RetentionPolicy
	defaultSessionPolicy domain.SessionPolicy
	nowFn                func() time.Time
}

// NewTrashService constructs a TrashService.
func NewTrashService(
	store TrashStore,
	policyResolver RetentionPolicyResolver,
	cleanupRunner TrashCleanupRunner,
	defaultRetention domain.RetentionPolicy,
	defaultSessionPolicy domain.SessionPolicy,
) *TrashService {
	return &TrashService{
		store:                store,
		policyResolver:       policyResolver,
		cleanupRunner:        cleanupRunner,
		defaultRetention:     defaultRetention,
		defaultSessionPolicy: defaultSessionPolicy,
		nowFn:                func() time.Time { return time.Now().UTC() },
	}
}

func (s *TrashService) resolveCutoffs(ctx context.Context) (domain.RetentionPolicy, int, time.Time, time.Time, error) {
	retention := s.defaultRetention
	if retention.Source == "" {
		retention.Source = domain.PolicySourceEnv
	}
	floorHours := domain.EffectiveSoftDeleteFloorHours(s.defaultSessionPolicy)

	if s.policyResolver != nil {
		fp, err := s.policyResolver.Get(ctx)
		if err != nil {
			return retention, floorHours, time.Time{}, time.Time{}, fmt.Errorf("%w: %v", ErrFeaturePolicyUnavailable, err)
		}
		if fp != nil {
			if fp.RetentionPolicy != nil {
				retention = *fp.RetentionPolicy
			}
			if fp.SessionPolicy != nil {
				floorHours = domain.EffectiveSoftDeleteFloorHours(*fp.SessionPolicy)
			}
		}
	}

	now := s.nowFn()
	policyCutoff := now.Add(-time.Duration(retention.SoftDeleteDays) * 24 * time.Hour)
	floorCutoff := now.Add(-time.Duration(floorHours) * time.Hour)
	return retention, floorHours, policyCutoff, floorCutoff, nil
}

// GetSummary returns aggregate Trash counts across all 6 tables along with active policy cutoffs.
func (s *TrashService) GetSummary(ctx context.Context) (*domain.TrashSummary, error) {
	retention, floorHours, policyCutoff, floorCutoff, err := s.resolveCutoffs(ctx)
	if err != nil {
		return nil, err
	}
	totals, eligiblePolicy, eligibleFloor, err := s.store.GetSummary(ctx, policyCutoff, floorCutoff)
	if err != nil {
		return nil, err
	}
	totalItems := totals.Total()
	totalEligibleFloor := eligibleFloor.Total()
	protected := totalItems - totalEligibleFloor
	if protected < 0 {
		protected = 0
	}
	return &domain.TrashSummary{
		Totals:              totals,
		EligibleByPolicy:    eligiblePolicy,
		EligibleByFloor:     eligibleFloor,
		TotalItems:          totalItems,
		TotalEligiblePolicy: eligiblePolicy.Total(),
		TotalEligibleFloor:  totalEligibleFloor,
		TotalProtected:      protected,
		RetentionPolicy:     retention,
		EffectiveFloorHours: floorHours,
		PolicyCutoffAt:      policyCutoff,
		FloorCutoffAt:       floorCutoff,
	}, nil
}

// ListItems validates parameters and returns a paginated list for one Trash tab.
func (s *TrashService) ListItems(ctx context.Context, input TrashListInput) (*domain.TrashListResult, error) {
	if !domain.IsValidTrashEntity(input.Entity) {
		return nil, fmt.Errorf("%w: unsupported trash entity %q", ErrInvalidTrashRequest, input.Entity)
	}
	status := domain.TrashStatusFilter(input.Status)
	if status == "" {
		status = domain.TrashStatusAll
	}
	if !domain.IsValidTrashStatusFilter(string(status)) {
		return nil, fmt.Errorf("%w: invalid status filter %q", ErrInvalidTrashRequest, input.Status)
	}
	limit := input.Limit
	if limit <= 0 {
		limit = defaultTrashLimit
	}
	if limit > maxTrashLimit {
		limit = maxTrashLimit
	}
	offset := input.Offset
	if offset < 0 {
		return nil, fmt.Errorf("%w: offset must be >= 0", ErrInvalidTrashRequest)
	}

	retention, floorHours, policyCutoff, floorCutoff, err := s.resolveCutoffs(ctx)
	if err != nil {
		return nil, err
	}

	items, total, err := s.store.ListItems(ctx, domain.TrashEntity(input.Entity), postgres.TrashListFilter{
		Query:        input.Query,
		Status:       status,
		PolicyCutoff: policyCutoff,
		FloorCutoff:  floorCutoff,
		Limit:        limit,
		Offset:       offset,
	})
	if err != nil {
		return nil, err
	}

	retentionDur := time.Duration(retention.SoftDeleteDays) * 24 * time.Hour
	for i := range items {
		items[i].ExpiresAt = items[i].DeletedAt.Add(retentionDur)
	}

	return &domain.TrashListResult{
		Entity:              domain.TrashEntity(input.Entity),
		Items:               items,
		Total:               total,
		Limit:               limit,
		Offset:              offset,
		HasMore:             int64(offset+len(items)) < total,
		EffectiveFloorHours: floorHours,
		PolicyCutoffAt:      policyCutoff,
		FloorCutoffAt:       floorCutoff,
	}, nil
}

// Cleanup validates and executes a Trash cleanup run and records an immutable audit event when non-dry-run.
func (s *TrashService) Cleanup(ctx context.Context, actor *domain.User, input TrashCleanupInput) (*RetentionCleanupResult, error) {
	if s.cleanupRunner == nil {
		return nil, errors.New("trash cleanup runner is not configured")
	}
	res, err := s.cleanupRunner.RunTrashCleanup(ctx, input)
	if err != nil {
		return nil, err
	}
	if !res.DryRun {
		s.cleanupRunner.RecordCleanupAudit(ctx, actor, "superadmin_jwt", res)
	}
	return res, nil
}
