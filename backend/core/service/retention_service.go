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
	// ErrInvalidRetentionConfig indicates invalid retention cleanup request parameters.
	ErrInvalidRetentionConfig = errors.New("invalid retention cleanup configuration")
)

const (
	minRetentionDays      = 1
	maxRetentionDays      = 3650
	defaultBatchSize      = 500
	minRetentionBatchSize = 1
	maxRetentionBatchSize = 5000
	retentionTimeBudget   = 240 * time.Second
)

// RetentionPolicyResolver supplies live policy defaults and offline safety floor parameters.
type RetentionPolicyResolver interface {
	Get(ctx context.Context) (*domain.FeaturePolicy, error)
}

// RetentionStore defines persistence operations required by RetentionService.
type RetentionStore interface {
	InspectExpired(ctx context.Context, softDeleteCutoff, receiptCutoff, auditLogCutoff time.Time) (postgres.RetentionCounts, error)
	PurgeExpiredBatch(ctx context.Context, softDeleteCutoff, receiptCutoff, auditLogCutoff time.Time, batchSize int) (postgres.RetentionCounts, bool, error)
	InspectTrashExpired(ctx context.Context, floorCutoff time.Time) (postgres.RetentionCounts, error)
	PurgeTrashBatch(ctx context.Context, floorCutoff time.Time, batchSize int) (postgres.RetentionCounts, bool, error)
}

// RetentionCleanupInput configures a single retention cleanup execution.
type RetentionCleanupInput struct {
	RetentionDays         *int
	ReceiptRetentionDays  *int
	AuditLogRetentionDays *int
	BatchSize             *int
	DryRun                bool
}

// TrashCleanupInput configures a Hub Trash cleanup execution.
type TrashCleanupInput struct {
	Mode      domain.TrashCleanupMode
	BatchSize *int
	DryRun    bool
}

// RetentionCleanupResult summarizes a retention cleanup or dry-run execution.
type RetentionCleanupResult struct {
	Mode                  domain.TrashCleanupMode  `json:"mode,omitempty"`
	DryRun                bool                     `json:"dry_run"`
	RetentionDays         int                      `json:"retention_days"`
	ReceiptRetentionDays  int                      `json:"receipt_retention_days"`
	AuditLogRetentionDays int                      `json:"audit_log_retention_days"`
	EffectiveFloorHours   int                      `json:"effective_floor_hours"`
	BatchSize             int                      `json:"batch_size"`
	CutoffAt              time.Time                `json:"cutoff_at"`
	ReceiptCutoffAt       time.Time                `json:"receipt_cutoff_at"`
	AuditLogCutoffAt      time.Time                `json:"audit_log_cutoff_at"`
	BatchesExecuted       int                      `json:"batches_executed"`
	HasMore               bool                     `json:"has_more"`
	DurationMs            int64                    `json:"duration_ms"`
	Counts                postgres.RetentionCounts `json:"counts"`
}

// RetentionService coordinates validated, bounded retention and Trash purges.
type RetentionService struct {
	store                        RetentionStore
	auditRepo                    *postgres.AuditLogRepository
	policyResolver               RetentionPolicyResolver
	defaultRetentionDays         int
	defaultReceiptRetentionDays  int
	defaultAuditLogRetentionDays int
	defaultSessionPolicy         domain.SessionPolicy
	nowFn                        func() time.Time
	budget                       time.Duration
}

// NewRetentionService constructs a RetentionService with configured retention defaults.
func NewRetentionService(store RetentionStore, defaultRetentionDays, defaultReceiptRetentionDays, defaultAuditLogRetentionDays int) *RetentionService {
	if defaultRetentionDays < minRetentionDays || defaultRetentionDays > maxRetentionDays {
		defaultRetentionDays = 90
	}
	if defaultReceiptRetentionDays < minRetentionDays || defaultReceiptRetentionDays > maxRetentionDays {
		defaultReceiptRetentionDays = 30
	}
	if defaultAuditLogRetentionDays < minRetentionDays || defaultAuditLogRetentionDays > maxRetentionDays {
		defaultAuditLogRetentionDays = 365
	}
	return &RetentionService{
		store:                        store,
		defaultRetentionDays:         defaultRetentionDays,
		defaultReceiptRetentionDays:  defaultReceiptRetentionDays,
		defaultAuditLogRetentionDays: defaultAuditLogRetentionDays,
		defaultSessionPolicy:         domain.DefaultSessionPolicy(),
		nowFn:                        func() time.Time { return time.Now().UTC() },
		budget:                       retentionTimeBudget,
	}
}

// SetAuditLogRepository configures optional append-only security audit logging.
func (s *RetentionService) SetAuditLogRepository(auditRepo *postgres.AuditLogRepository) {
	if s != nil {
		s.auditRepo = auditRepo
	}
}

// SetPolicyResolver configures live policy resolution from FeaturePolicyService.
func (s *RetentionService) SetPolicyResolver(resolver RetentionPolicyResolver) {
	if s != nil {
		s.policyResolver = resolver
	}
}

// SetDefaultSessionPolicy configures the fallback session policy used when no policy resolver is attached.
func (s *RetentionService) SetDefaultSessionPolicy(policy domain.SessionPolicy) {
	if s != nil {
		s.defaultSessionPolicy = policy
	}
}

type resolvedEffectivePolicy struct {
	retention           domain.RetentionPolicy
	effectiveFloorHours int
}

func (s *RetentionService) resolveEffectivePolicy(ctx context.Context) (resolvedEffectivePolicy, error) {
	res := resolvedEffectivePolicy{
		retention: domain.RetentionPolicy{
			SoftDeleteDays: s.defaultRetentionDays,
			ReceiptDays:    s.defaultReceiptRetentionDays,
			AuditLogDays:   s.defaultAuditLogRetentionDays,
			Source:         domain.PolicySourceEnv,
		},
		effectiveFloorHours: domain.EffectiveSoftDeleteFloorHours(s.defaultSessionPolicy),
	}

	if s.policyResolver == nil {
		return res, nil
	}

	fp, err := s.policyResolver.Get(ctx)
	if err != nil {
		return res, fmt.Errorf("%w: %v", ErrFeaturePolicyUnavailable, err)
	}
	if fp != nil {
		if fp.RetentionPolicy != nil {
			res.retention = *fp.RetentionPolicy
		}
		if fp.SessionPolicy != nil {
			res.effectiveFloorHours = domain.EffectiveSoftDeleteFloorHours(*fp.SessionPolicy)
		}
	}
	return res, nil
}

// RecordCleanupAudit persists an immutable audit event for completed retention purge runs.
func (s *RetentionService) RecordCleanupAudit(ctx context.Context, actor *domain.User, authMode string, res *RetentionCleanupResult) {
	if s == nil || s.auditRepo == nil || res == nil || res.DryRun {
		return
	}
	auditActor := actor
	if auditActor == nil {
		auditActor = &domain.User{
			Email: "cron",
			Role:  domain.SystemRole("cron"),
		}
	}
	mode := res.Mode
	if mode == "" {
		mode = domain.TrashCleanupModePolicy
	}
	recordSecurityAudit(ctx, s.auditRepo, auditActor, domain.AuditActionRetentionCleanup, "retention", nil, nil, nil, map[string]any{
		"mode":                     string(mode),
		"auth_mode":                authMode,
		"retention_days":           res.RetentionDays,
		"receipt_retention_days":   res.ReceiptRetentionDays,
		"audit_log_retention_days": res.AuditLogRetentionDays,
		"effective_floor_hours":    res.EffectiveFloorHours,
		"batches_executed":         res.BatchesExecuted,
		"has_more":                 res.HasMore,
		"counts":                   res.Counts,
	})
}

// RunCleanup validates inputs against the live policy and effective offline safety floor,
// then runs either a dry-run inspection or a bounded batch purge loop across all retention targets.
func (s *RetentionService) RunCleanup(ctx context.Context, input RetentionCleanupInput) (*RetentionCleanupResult, error) {
	eff, err := s.resolveEffectivePolicy(ctx)
	if err != nil {
		return nil, err
	}

	retentionDays, err := resolveBoundedOption(input.RetentionDays, eff.retention.SoftDeleteDays, minRetentionDays, maxRetentionDays, "retention_days")
	if err != nil {
		return nil, err
	}
	if retentionDays*24 < eff.effectiveFloorHours {
		return nil, fmt.Errorf("%w: retention_days (%d days / %dh) must be at least %dh to satisfy offline session safety floor", ErrInvalidRetentionConfig, retentionDays, retentionDays*24, eff.effectiveFloorHours)
	}
	receiptDays, err := resolveBoundedOption(input.ReceiptRetentionDays, eff.retention.ReceiptDays, minRetentionDays, maxRetentionDays, "receipt_retention_days")
	if err != nil {
		return nil, err
	}
	auditLogDays, err := resolveBoundedOption(input.AuditLogRetentionDays, eff.retention.AuditLogDays, minRetentionDays, maxRetentionDays, "audit_log_retention_days")
	if err != nil {
		return nil, err
	}
	batchSize, err := resolveBoundedOption(input.BatchSize, defaultBatchSize, minRetentionBatchSize, maxRetentionBatchSize, "batch_size")
	if err != nil {
		return nil, err
	}

	startedAt := s.nowFn()
	softDeleteCutoff := startedAt.Add(-time.Duration(retentionDays) * 24 * time.Hour)
	receiptCutoff := startedAt.Add(-time.Duration(receiptDays) * 24 * time.Hour)
	auditLogCutoff := startedAt.Add(-time.Duration(auditLogDays) * 24 * time.Hour)

	res := &RetentionCleanupResult{
		Mode:                  domain.TrashCleanupModePolicy,
		DryRun:                input.DryRun,
		RetentionDays:         retentionDays,
		ReceiptRetentionDays:  receiptDays,
		AuditLogRetentionDays: auditLogDays,
		EffectiveFloorHours:   eff.effectiveFloorHours,
		BatchSize:             batchSize,
		CutoffAt:              softDeleteCutoff,
		ReceiptCutoffAt:       receiptCutoff,
		AuditLogCutoffAt:      auditLogCutoff,
	}

	if input.DryRun {
		counts, err := s.store.InspectExpired(ctx, softDeleteCutoff, receiptCutoff, auditLogCutoff)
		if err != nil {
			return nil, err
		}
		res.Counts = counts
		res.DurationMs = s.nowFn().Sub(startedAt).Milliseconds()
		return res, nil
	}

	if err := s.executeBatchLoop(ctx, startedAt, res, func() (postgres.RetentionCounts, bool, error) {
		return s.store.PurgeExpiredBatch(ctx, softDeleteCutoff, receiptCutoff, auditLogCutoff, batchSize)
	}); err != nil {
		return nil, err
	}
	return res, nil
}

// RunTrashCleanup executes Hub Trash cleanup in either "policy" mode (all 10 retention targets)
// or "all" mode (6 Trash tables older than the effective offline safety floor).
func (s *RetentionService) RunTrashCleanup(ctx context.Context, input TrashCleanupInput) (*RetentionCleanupResult, error) {
	if !domain.IsValidTrashCleanupMode(string(input.Mode)) {
		return nil, fmt.Errorf("%w: mode must be 'policy' or 'all'", ErrInvalidRetentionConfig)
	}
	if input.Mode == domain.TrashCleanupModePolicy {
		return s.RunCleanup(ctx, RetentionCleanupInput{
			BatchSize: input.BatchSize,
			DryRun:    input.DryRun,
		})
	}

	eff, err := s.resolveEffectivePolicy(ctx)
	if err != nil {
		return nil, err
	}
	batchSize, err := resolveBoundedOption(input.BatchSize, defaultBatchSize, minRetentionBatchSize, maxRetentionBatchSize, "batch_size")
	if err != nil {
		return nil, err
	}

	startedAt := s.nowFn()
	floorCutoff := startedAt.Add(-time.Duration(eff.effectiveFloorHours) * time.Hour)
	receiptCutoff := startedAt.Add(-time.Duration(eff.retention.ReceiptDays) * 24 * time.Hour)
	auditLogCutoff := startedAt.Add(-time.Duration(eff.retention.AuditLogDays) * 24 * time.Hour)

	res := &RetentionCleanupResult{
		Mode:                  domain.TrashCleanupModeAll,
		DryRun:                input.DryRun,
		RetentionDays:         eff.retention.SoftDeleteDays,
		ReceiptRetentionDays:  eff.retention.ReceiptDays,
		AuditLogRetentionDays: eff.retention.AuditLogDays,
		EffectiveFloorHours:   eff.effectiveFloorHours,
		BatchSize:             batchSize,
		CutoffAt:              floorCutoff,
		ReceiptCutoffAt:       receiptCutoff,
		AuditLogCutoffAt:      auditLogCutoff,
	}

	if input.DryRun {
		counts, err := s.store.InspectTrashExpired(ctx, floorCutoff)
		if err != nil {
			return nil, err
		}
		res.Counts = counts
		res.DurationMs = s.nowFn().Sub(startedAt).Milliseconds()
		return res, nil
	}

	if err := s.executeBatchLoop(ctx, startedAt, res, func() (postgres.RetentionCounts, bool, error) {
		return s.store.PurgeTrashBatch(ctx, floorCutoff, batchSize)
	}); err != nil {
		return nil, err
	}
	return res, nil
}

func (s *RetentionService) executeBatchLoop(
	ctx context.Context,
	startedAt time.Time,
	res *RetentionCleanupResult,
	runBatch func() (postgres.RetentionCounts, bool, error),
) error {
	deadline := startedAt.Add(s.budget)
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		if res.BatchesExecuted > 0 && !s.nowFn().Before(deadline) {
			res.HasMore = true
			break
		}

		batchCounts, hitLimit, err := runBatch()
		if err != nil {
			return err
		}
		res.BatchesExecuted++
		res.Counts.Add(batchCounts)

		if !hitLimit {
			break
		}
	}
	res.DurationMs = s.nowFn().Sub(startedAt).Milliseconds()
	return nil
}

func resolveBoundedOption(ptr *int, defaultVal, minVal, maxVal int, field string) (int, error) {
	if ptr == nil {
		return defaultVal, nil
	}
	val := *ptr
	if val < minVal || val > maxVal {
		return 0, fmt.Errorf("%w: %s must be between %d and %d", ErrInvalidRetentionConfig, field, minVal, maxVal)
	}
	return val, nil
}
