package postgres

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	// ErrCleanupAlreadyRunning indicates another retention cleanup batch holds the advisory lock.
	ErrCleanupAlreadyRunning = errors.New("retention cleanup is already running")
)

const (
	retentionCleanupLockKey = "airrest_retention_cleanup"
	retentionLockTimeout    = "5s"
	retentionStmtTimeout    = "30s"
	maxContainerBatchSize   = 100
)

// RetentionCounts summarizes eligible or purged rows per table.
type RetentionCounts struct {
	Teams                       int64 `json:"teams"`
	Projects                    int64 `json:"projects"`
	Workspaces                  int64 `json:"workspaces"`
	Collections                 int64 `json:"collections"`
	CollectionItems             int64 `json:"collection_items"`
	Environments                int64 `json:"environments"`
	DuplicateOperations         int64 `json:"duplicate_operations"`
	ItemExampleOperations       int64 `json:"item_example_operations"`
	CollectionReplaceOperations int64 `json:"collection_replace_operations"`
	SecurityAuditLogs           int64 `json:"security_audit_logs"`
}

// Add accumulates batch counts into the receiver.
func (c *RetentionCounts) Add(other RetentionCounts) {
	c.Teams += other.Teams
	c.Projects += other.Projects
	c.Workspaces += other.Workspaces
	c.Collections += other.Collections
	c.CollectionItems += other.CollectionItems
	c.Environments += other.Environments
	c.DuplicateOperations += other.DuplicateOperations
	c.ItemExampleOperations += other.ItemExampleOperations
	c.CollectionReplaceOperations += other.CollectionReplaceOperations
	c.SecurityAuditLogs += other.SecurityAuditLogs
}

// Total returns the total row count across all tracked tables.
func (c RetentionCounts) Total() int64 {
	return c.Teams +
		c.Projects +
		c.Workspaces +
		c.Collections +
		c.CollectionItems +
		c.Environments +
		c.DuplicateOperations +
		c.ItemExampleOperations +
		c.CollectionReplaceOperations +
		c.SecurityAuditLogs
}

// RetentionRepository handles bounded retention inspections and permanent purges.
type RetentionRepository struct {
	pool *pgxpool.Pool
}

// NewRetentionRepository creates a RetentionRepository backed by the given pool.
func NewRetentionRepository(pool *pgxpool.Pool) *RetentionRepository {
	return &RetentionRepository{pool: pool}
}

type retentionInspectSpec struct {
	label  string
	query  string
	cutoff time.Time
	dest   *int64
}

type retentionPurgeStep struct {
	label     string
	table     string
	keyCol    string
	predicate string
	orderBy   string
	cutoff    time.Time
	limit     int
	dest      *int64
}

func trashInspectSpecs(softDeleteCutoff time.Time, counts *RetentionCounts) []retentionInspectSpec {
	return []retentionInspectSpec{
		{
			label:  "teams",
			query:  `SELECT COUNT(*) FROM teams WHERE deleted_at < $1`,
			cutoff: softDeleteCutoff,
			dest:   &counts.Teams,
		},
		{
			label: "projects",
			query: `
				SELECT COUNT(*)
				FROM projects p
				JOIN teams t ON t.id = p.team_id
				WHERE p.deleted_at < $1
				  AND (t.deleted_at IS NULL OR t.deleted_at >= $1)`,
			cutoff: softDeleteCutoff,
			dest:   &counts.Projects,
		},
		{
			label:  "workspaces",
			query:  `SELECT COUNT(*) FROM workspaces WHERE deleted_at < $1 AND is_default = FALSE`,
			cutoff: softDeleteCutoff,
			dest:   &counts.Workspaces,
		},
		{
			label: "collections",
			query: `
				SELECT COUNT(*)
				FROM collections c
				LEFT JOIN projects p ON p.id = c.project_id
				LEFT JOIN teams t ON t.id = p.team_id
				LEFT JOIN workspaces w ON w.id = c.workspace_id
				WHERE c.deleted_at < $1
				  AND (c.project_id IS NULL OR ((p.deleted_at IS NULL OR p.deleted_at >= $1) AND (t.deleted_at IS NULL OR t.deleted_at >= $1)))
				  AND (c.workspace_id IS NULL OR w.deleted_at IS NULL OR w.deleted_at >= $1 OR w.is_default = TRUE)`,
			cutoff: softDeleteCutoff,
			dest:   &counts.Collections,
		},
		{
			label: "collection items",
			query: `
				SELECT COUNT(*)
				FROM collection_items ci
				JOIN collections c ON c.id = ci.collection_id
				LEFT JOIN projects p ON p.id = c.project_id
				LEFT JOIN teams t ON t.id = p.team_id
				LEFT JOIN workspaces w ON w.id = c.workspace_id
				WHERE ci.deleted_at < $1
				  AND (c.deleted_at IS NULL OR c.deleted_at >= $1)
				  AND (c.project_id IS NULL OR ((p.deleted_at IS NULL OR p.deleted_at >= $1) AND (t.deleted_at IS NULL OR t.deleted_at >= $1)))
				  AND (c.workspace_id IS NULL OR w.deleted_at IS NULL OR w.deleted_at >= $1 OR w.is_default = TRUE)`,
			cutoff: softDeleteCutoff,
			dest:   &counts.CollectionItems,
		},
		{
			label: "environments",
			query: `
				SELECT COUNT(*)
				FROM environments e
				LEFT JOIN projects p ON p.id = e.project_id
				LEFT JOIN teams t ON t.id = p.team_id
				LEFT JOIN workspaces w ON w.id = e.workspace_id
				WHERE e.deleted_at < $1
				  AND (e.project_id IS NULL OR ((p.deleted_at IS NULL OR p.deleted_at >= $1) AND (t.deleted_at IS NULL OR t.deleted_at >= $1)))
				  AND (e.workspace_id IS NULL OR w.deleted_at IS NULL OR w.deleted_at >= $1 OR w.is_default = TRUE)`,
			cutoff: softDeleteCutoff,
			dest:   &counts.Environments,
		},
	}
}

func trashPurgeSteps(softDeleteCutoff time.Time, batchSize int, counts *RetentionCounts) []retentionPurgeStep {
	containerLimit := min(batchSize, maxContainerBatchSize)
	return []retentionPurgeStep{
		{"teams", "teams", "id", "deleted_at < $1", "ORDER BY deleted_at ASC", softDeleteCutoff, containerLimit, &counts.Teams},
		{"projects", "projects", "id", "deleted_at < $1", "ORDER BY deleted_at ASC", softDeleteCutoff, containerLimit, &counts.Projects},
		{"workspaces", "workspaces", "id", "deleted_at < $1 AND is_default = FALSE", "ORDER BY deleted_at ASC", softDeleteCutoff, containerLimit, &counts.Workspaces},
		{"collections", "collections", "id", "deleted_at < $1", "ORDER BY deleted_at ASC", softDeleteCutoff, batchSize, &counts.Collections},
		{"collection items", "collection_items", "id", "deleted_at < $1", "ORDER BY deleted_at ASC", softDeleteCutoff, batchSize, &counts.CollectionItems},
		{"environments", "environments", "id", "deleted_at < $1", "ORDER BY deleted_at ASC", softDeleteCutoff, batchSize, &counts.Environments},
	}
}

func (r *RetentionRepository) inspectSpecs(ctx context.Context, specs []retentionInspectSpec) error {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{
		IsoLevel:   pgx.RepeatableRead,
		AccessMode: pgx.ReadOnly,
	})
	if err != nil {
		return fmt.Errorf("failed to begin retention inspection transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	for _, spec := range specs {
		if err := tx.QueryRow(ctx, spec.query, spec.cutoff).Scan(spec.dest); err != nil {
			return fmt.Errorf("failed to count expired %s: %w", spec.label, err)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("failed to commit retention inspection: %w", err)
	}
	return nil
}

// InspectExpired counts rows eligible for retention cleanup without deleting them.
// Child rows whose parent container is already eligible for top-down cascade purge are excluded.
func (r *RetentionRepository) InspectExpired(ctx context.Context, softDeleteCutoff, receiptCutoff, auditLogCutoff time.Time) (RetentionCounts, error) {
	var counts RetentionCounts
	specs := append(trashInspectSpecs(softDeleteCutoff, &counts),
		retentionInspectSpec{
			label: "duplicate operations",
			query: `
				SELECT COUNT(*)
				FROM duplicate_operations
				WHERE (receipt_expires_at IS NOT NULL AND receipt_expires_at < $1)
				   OR (receipt_expires_at IS NULL AND created_at < $1)`,
			cutoff: receiptCutoff,
			dest:   &counts.DuplicateOperations,
		},
		retentionInspectSpec{
			label:  "item example operations",
			query:  `SELECT COUNT(*) FROM item_example_operations WHERE created_at < $1`,
			cutoff: receiptCutoff,
			dest:   &counts.ItemExampleOperations,
		},
		retentionInspectSpec{
			label:  "collection replace operations",
			query:  `SELECT COUNT(*) FROM collection_replace_operations WHERE created_at < $1`,
			cutoff: receiptCutoff,
			dest:   &counts.CollectionReplaceOperations,
		},
		retentionInspectSpec{
			label:  "security audit logs",
			query:  `SELECT COUNT(*) FROM security_audit_logs WHERE occurred_at < $1`,
			cutoff: auditLogCutoff,
			dest:   &counts.SecurityAuditLogs,
		},
	)
	if err := r.inspectSpecs(ctx, specs); err != nil {
		return counts, err
	}
	return counts, nil
}

// InspectTrashExpired counts soft-deleted rows across the 6 Trash tables eligible for purge
// without deleting them, excluding children whose parent container is also eligible.
func (r *RetentionRepository) InspectTrashExpired(ctx context.Context, floorCutoff time.Time) (RetentionCounts, error) {
	var counts RetentionCounts
	if err := r.inspectSpecs(ctx, trashInspectSpecs(floorCutoff, &counts)); err != nil {
		return counts, err
	}
	return counts, nil
}

func (r *RetentionRepository) runPurgeBatch(ctx context.Context, steps []retentionPurgeStep) (bool, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return false, fmt.Errorf("failed to begin retention cleanup transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	if _, err := tx.Exec(ctx, "SET LOCAL lock_timeout = '"+retentionLockTimeout+"'"); err != nil {
		return false, fmt.Errorf("failed to set retention lock timeout: %w", err)
	}
	if _, err := tx.Exec(ctx, "SET LOCAL statement_timeout = '"+retentionStmtTimeout+"'"); err != nil {
		return false, fmt.Errorf("failed to set retention statement timeout: %w", err)
	}

	var locked bool
	if err := tx.QueryRow(ctx, `SELECT pg_try_advisory_xact_lock(hashtext($1))`, retentionCleanupLockKey).Scan(&locked); err != nil {
		return false, fmt.Errorf("failed to acquire retention advisory lock: %w", err)
	}
	if !locked {
		return false, ErrCleanupAlreadyRunning
	}

	hitLimit := false
	for _, step := range steps {
		query := fmt.Sprintf(`
			WITH doomed AS (
				SELECT %s FROM %s
				WHERE %s
				%s
				LIMIT $2
			),
			deleted AS (
				DELETE FROM %s
				WHERE %s IN (SELECT %s FROM doomed) AND (%s)
				RETURNING 1
			)
			SELECT (SELECT COUNT(*) FROM doomed), (SELECT COUNT(*) FROM deleted)
		`, step.keyCol, step.table, step.predicate, step.orderBy, step.table, step.keyCol, step.keyCol, step.predicate)

		var selected, deleted int64
		if err := tx.QueryRow(ctx, query, step.cutoff, step.limit).Scan(&selected, &deleted); err != nil {
			return false, fmt.Errorf("failed to purge expired %s: %w", step.label, err)
		}
		if selected >= int64(step.limit) {
			hitLimit = true
		}
		*step.dest = deleted
	}

	if err := tx.Commit(ctx); err != nil {
		return false, fmt.Errorf("failed to commit retention cleanup batch: %w", err)
	}
	return hitLimit, nil
}

// PurgeExpiredBatch deletes one bounded batch of expired soft-deleted entities (excluding users),
// expired idempotency receipts, and expired security audit logs inside a single transaction guarded
// by a transaction-scoped advisory lock.
func (r *RetentionRepository) PurgeExpiredBatch(
	ctx context.Context,
	softDeleteCutoff, receiptCutoff, auditLogCutoff time.Time,
	batchSize int,
) (RetentionCounts, bool, error) {
	var counts RetentionCounts
	steps := append(trashPurgeSteps(softDeleteCutoff, batchSize, &counts),
		retentionPurgeStep{
			"duplicate operations",
			"duplicate_operations",
			"ctid",
			"(receipt_expires_at IS NOT NULL AND receipt_expires_at < $1) OR (receipt_expires_at IS NULL AND created_at < $1)",
			"",
			receiptCutoff,
			batchSize,
			&counts.DuplicateOperations,
		},
		retentionPurgeStep{"item example operations", "item_example_operations", "ctid", "created_at < $1", "ORDER BY created_at ASC", receiptCutoff, batchSize, &counts.ItemExampleOperations},
		retentionPurgeStep{"collection replace operations", "collection_replace_operations", "ctid", "created_at < $1", "ORDER BY created_at ASC", receiptCutoff, batchSize, &counts.CollectionReplaceOperations},
		retentionPurgeStep{"security audit logs", "security_audit_logs", "id", "occurred_at < $1", "ORDER BY occurred_at ASC, id ASC", auditLogCutoff, batchSize, &counts.SecurityAuditLogs},
	)
	hitLimit, err := r.runPurgeBatch(ctx, steps)
	return counts, hitLimit, err
}

// PurgeTrashBatch deletes one bounded batch of expired soft-deleted entities from the 6 Trash tables only.
// Users, idempotency receipts, and security audit logs are never touched.
func (r *RetentionRepository) PurgeTrashBatch(ctx context.Context, floorCutoff time.Time, batchSize int) (RetentionCounts, bool, error) {
	var counts RetentionCounts
	hitLimit, err := r.runPurgeBatch(ctx, trashPurgeSteps(floorCutoff, batchSize, &counts))
	return counts, hitLimit, err
}
