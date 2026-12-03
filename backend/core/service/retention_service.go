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
	minRetentionDays       = 1
	maxRetentionDays       = 3650
	defaultBatchSize       = 500
	minRetentionBatchSize  = 1
	maxRetentionBatchSize  = 5000
	retentionTimeBudget    = 240 * time.Second
)

// RetentionStore defines persistence operations required by RetentionService.
type RetentionStore interface {
	InspectExpired(ctx context.Context, softDeleteCutoff, receiptCutoff, auditLogCutoff time.Time) (postgres.RetentionCounts, error)
	PurgeExpiredBatch(ctx context.Context, softDeleteCutoff, receiptCutoff, auditLogCutoff time.Time, batchSize int) (postgres.RetentionCounts, bool, error)
}

// RetentionCleanupInput configures a single retention cleanup execution.
type RetentionCleanupInput struct {
	RetentionDays         *int
	ReceiptRetentionDays  *int
	AuditLogRetentionDays *int
	BatchSize             *int
	DryRun                bool
}

// RetentionCleanupResult summarizes a retention cleanup or dry-run execution.
type RetentionCleanupResult struct {
	DryRun                bool                     `json:"dry_run"`
	RetentionDays         int                      `json:"retention_days"`
	ReceiptRetentionDays  int                      `json:"receipt_retention_days"`
	AuditLogRetentionDays int                      `json:"audit_log_retention_days"`
	BatchSize             int                      `json:"batch_size"`
	CutoffAt              time.Time                `json:"cutoff_at"`
	ReceiptCutoffAt       time.Time                `json:"receipt_cutoff_at"`
	AuditLogCutoffAt      time.Time                `json:"audit_log_cutoff_at"`
	BatchesExecuted       int                      `json:"batches_executed"`
	HasMore               bool                     `json:"has_more"`
	DurationMs            int64                    `json:"duration_ms"`
	Counts                postgres.RetentionCounts `json:"counts"`
}

// RetentionService coordinates validated, bounded retention purges.
type RetentionService struct {
	store                        RetentionStore
	auditRepo                    *postgres.AuditLogRepository
	defaultRetentionDays         int
	defaultReceiptRetentionDays  int
	defaultAuditLogRetentionDays int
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
	recordSecurityAudit(ctx, s.auditRepo, auditActor, domain.AuditActionRetentionCleanup, "retention", nil, nil, nil, map[string]any{
		"auth_mode":                authMode,
		"retention_days":           res.RetentionDays,
		"receipt_retention_days":   res.ReceiptRetentionDays,
		"audit_log_retention_days": res.AuditLogRetentionDays,
		"batches_executed":         res.BatchesExecuted,
		"has_more":                 res.HasMore,
		"counts":                   res.Counts,
	})
}

// RunCleanup validates inputs and runs either a dry-run inspection or a bounded batch purge loop.
func (s *RetentionService) RunCleanup(ctx context.Context, input RetentionCleanupInput) (*RetentionCleanupResult, error) {
	retentionDays, err := resolveBoundedOption(input.RetentionDays, s.defaultRetentionDays, minRetentionDays, maxRetentionDays, "retention_days")
	if err != nil {
		return nil, err
	}
	receiptDays, err := resolveBoundedOption(input.ReceiptRetentionDays, s.defaultReceiptRetentionDays, minRetentionDays, maxRetentionDays, "receipt_retention_days")
	if err != nil {
		return nil, err
	}
	auditLogDays, err := resolveBoundedOption(input.AuditLogRetentionDays, s.defaultAuditLogRetentionDays, minRetentionDays, maxRetentionDays, "audit_log_retention_days")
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
		DryRun:                input.DryRun,
		RetentionDays:         retentionDays,
		ReceiptRetentionDays:  receiptDays,
		AuditLogRetentionDays: auditLogDays,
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

	deadline := startedAt.Add(s.budget)
	for {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if res.BatchesExecuted > 0 && !s.nowFn().Before(deadline) {
			res.HasMore = true
			break
		}

		batchCounts, hitLimit, err := s.store.PurgeExpiredBatch(ctx, softDeleteCutoff, receiptCutoff, auditLogCutoff, batchSize)
		if err != nil {
			return nil, err
		}
		res.BatchesExecuted++
		res.Counts.Add(batchCounts)

		if !hitLimit {
			break
		}
	}

	res.DurationMs = s.nowFn().Sub(startedAt).Milliseconds()
	return res, nil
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
