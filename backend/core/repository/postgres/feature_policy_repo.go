package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrFeaturePolicyNotFound = errors.New("feature policy not found")
	ErrFeaturePolicyConflict = errors.New("feature policy revision conflict")
)

type FeaturePolicyRepository struct {
	pool *pgxpool.Pool
}

func NewFeaturePolicyRepository(pool *pgxpool.Pool) *FeaturePolicyRepository {
	return &FeaturePolicyRepository{pool: pool}
}

func decodeFeaturePoliciesJSON(raw []byte) (domain.FeatureFlags, domain.SessionPolicyOverrides, domain.RetentionPolicyOverrides, error) {
	flags := domain.DefaultFeatureFlags()
	var overrides domain.SessionPolicyOverrides
	var retentionOverrides domain.RetentionPolicyOverrides
	if len(raw) == 0 {
		return flags, overrides, retentionOverrides, nil
	}

	var entries map[string]json.RawMessage
	if err := json.Unmarshal(raw, &entries); err != nil {
		return flags, overrides, retentionOverrides, fmt.Errorf("decode feature policies json: %w", err)
	}

	if v, ok := entries[domain.FeatureCollectionMove]; ok {
		var b bool
		if err := json.Unmarshal(v, &b); err == nil {
			flags.CollectionMove = b
		}
	}
	if v, ok := entries[domain.FeatureCollectionDelete]; ok {
		var b bool
		if err := json.Unmarshal(v, &b); err == nil {
			flags.CollectionDelete = b
		}
	}
	if v, ok := entries[domain.FeatureCollectionExport]; ok {
		var b bool
		if err := json.Unmarshal(v, &b); err == nil {
			flags.CollectionExport = b
		}
	}
	if v, ok := entries[domain.PolicySessionOfflineGraceMinutes]; ok {
		var n int
		if err := json.Unmarshal(v, &n); err == nil {
			overrides.OfflineGraceMinutes = &n
		}
	}
	if v, ok := entries[domain.PolicySessionOfflineHardWipeHours]; ok {
		var n int
		if err := json.Unmarshal(v, &n); err == nil {
			overrides.OfflineHardWipeHours = &n
		}
	}
	if v, ok := entries[domain.PolicySessionRequireOnlineOnStartup]; ok {
		var b bool
		if err := json.Unmarshal(v, &b); err == nil {
			overrides.RequireOnlineOnStartup = &b
		}
	}
	if v, ok := entries[domain.PolicyRetentionSoftDeleteDays]; ok {
		var n int
		if err := json.Unmarshal(v, &n); err == nil {
			retentionOverrides.SoftDeleteDays = &n
		}
	}
	if v, ok := entries[domain.PolicyRetentionReceiptDays]; ok {
		var n int
		if err := json.Unmarshal(v, &n); err == nil {
			retentionOverrides.ReceiptDays = &n
		}
	}
	if v, ok := entries[domain.PolicyRetentionAuditLogDays]; ok {
		var n int
		if err := json.Unmarshal(v, &n); err == nil {
			retentionOverrides.AuditLogDays = &n
		}
	}

	return flags, overrides, retentionOverrides, nil
}

func (r *FeaturePolicyRepository) Get(ctx context.Context) (*domain.FeaturePolicy, error) {
	const query = `
		SELECT policies, revision, updated_by, updated_at
		FROM feature_policies
		WHERE singleton = TRUE
	`

	var rawPolicies []byte
	var policy domain.FeaturePolicy
	err := r.pool.QueryRow(ctx, query).Scan(
		&rawPolicies,
		&policy.Revision,
		&policy.UpdatedBy,
		&policy.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrFeaturePolicyNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("get feature policy: %w", err)
	}

	flags, overrides, retentionOverrides, err := decodeFeaturePoliciesJSON(rawPolicies)
	if err != nil {
		return nil, err
	}
	policy.Flags = flags
	policy.SessionPolicyOverrides = overrides
	policy.RetentionPolicyOverrides = retentionOverrides
	return &policy, nil
}

func (r *FeaturePolicyRepository) Update(ctx context.Context, flags domain.FeatureFlags, sessionOverrides *domain.SessionPolicyOverrides, retentionOverrides *domain.RetentionPolicyOverrides, baseRevision int64, actorID uuid.UUID) (*domain.FeaturePolicy, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("begin feature policy update: %w", err)
	}
	defer func() {
		if rollbackErr := tx.Rollback(ctx); rollbackErr != nil && !errors.Is(rollbackErr, pgx.ErrTxClosed) {
			slog.Error("feature policy update rollback failed", "operation", "update_feature_policy", "error", rollbackErr)
		}
	}()

	patch := map[string]any{
		domain.FeatureCollectionMove:   flags.CollectionMove,
		domain.FeatureCollectionDelete: flags.CollectionDelete,
		domain.FeatureCollectionExport: flags.CollectionExport,
	}
	if sessionOverrides != nil {
		if sessionOverrides.OfflineGraceMinutes != nil {
			patch[domain.PolicySessionOfflineGraceMinutes] = *sessionOverrides.OfflineGraceMinutes
		}
		if sessionOverrides.OfflineHardWipeHours != nil {
			patch[domain.PolicySessionOfflineHardWipeHours] = *sessionOverrides.OfflineHardWipeHours
		}
		if sessionOverrides.RequireOnlineOnStartup != nil {
			patch[domain.PolicySessionRequireOnlineOnStartup] = *sessionOverrides.RequireOnlineOnStartup
		}
	}
	if retentionOverrides != nil {
		if retentionOverrides.SoftDeleteDays != nil {
			patch[domain.PolicyRetentionSoftDeleteDays] = *retentionOverrides.SoftDeleteDays
		}
		if retentionOverrides.ReceiptDays != nil {
			patch[domain.PolicyRetentionReceiptDays] = *retentionOverrides.ReceiptDays
		}
		if retentionOverrides.AuditLogDays != nil {
			patch[domain.PolicyRetentionAuditLogDays] = *retentionOverrides.AuditLogDays
		}
	}

	patchJSON, err := json.Marshal(patch)
	if err != nil {
		return nil, fmt.Errorf("marshal feature policy patch: %w", err)
	}

	const updateQuery = `
		UPDATE feature_policies
		SET policies = policies || $1::jsonb,
		    revision = revision + 1,
		    updated_by = $2,
		    updated_at = $3
		WHERE singleton = TRUE AND revision = $4
		RETURNING policies, revision, updated_at
	`
	now := time.Now().UTC()
	var rawPolicies []byte
	policy := &domain.FeaturePolicy{
		UpdatedBy: &actorID,
	}
	err = tx.QueryRow(ctx, updateQuery,
		patchJSON,
		actorID,
		now,
		baseRevision,
	).Scan(&rawPolicies, &policy.Revision, &policy.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrFeaturePolicyConflict
	}
	if err != nil {
		return nil, fmt.Errorf("update feature policy: %w", err)
	}

	parsedFlags, parsedOverrides, parsedRetentionOverrides, err := decodeFeaturePoliciesJSON(rawPolicies)
	if err != nil {
		return nil, err
	}
	policy.Flags = parsedFlags
	policy.SessionPolicyOverrides = parsedOverrides
	policy.RetentionPolicyOverrides = parsedRetentionOverrides

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit feature policy update: %w", err)
	}
	return policy, nil
}
