package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"sort"
	"strings"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/repository/postgres"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type SyncService struct {
	pool              *pgxpool.Pool
	collectionService *CollectionService
	envService        *EnvironmentService
}

func NewSyncService(
	pool *pgxpool.Pool,
	collectionService *CollectionService,
	envService *EnvironmentService,
) *SyncService {
	return &SyncService{
		pool:              pool,
		collectionService: collectionService,
		envService:        envService,
	}
}

type SyncDeltaResult struct {
	Collections  []*domain.Collection     `json:"collections"`
	Items        []*domain.CollectionItem `json:"items"`
	Environments []*domain.Environment    `json:"environments"`
	ServerTime   time.Time                `json:"server_time"`
}

// PullDelta fetches all changes (additions, updates, and tombstones) since a given timestamp
func (s *SyncService) PullDelta(
	ctx context.Context,
	user *domain.User,
	workspaceID, projectID *uuid.UUID,
	since time.Time,
) (*SyncDeltaResult, error) {
	userRole, err := s.collectionService.checkScopeRole(ctx, user, workspaceID, projectID, false)
	if err != nil {
		return nil, err
	}

	result := &SyncDeltaResult{
		Collections:  []*domain.Collection{},
		Items:        []*domain.CollectionItem{},
		Environments: []*domain.Environment{},
	}

	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{
		IsoLevel:   pgx.RepeatableRead,
		AccessMode: pgx.ReadOnly,
	})
	if err != nil {
		return nil, fmt.Errorf("failed to begin repeatable read delta transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	serverTime, err := readDeltaServerTime(ctx, tx)
	if err != nil {
		return nil, err
	}
	result.ServerTime = serverTime

	bypass := user.HasCapability(domain.CapWorkspaceBypass)

	cols, err := pullCollectionsDelta(ctx, tx, workspaceID, projectID, since, bypass, userRole)
	if err != nil {
		return nil, err
	}
	result.Collections = cols

	items, err := pullItemsDelta(ctx, tx, workspaceID, projectID, since, bypass, userRole)
	if err != nil {
		return nil, err
	}
	ApplySummaryModeToItems(items)
	result.Items = items

	envs, err := pullEnvironmentsDelta(ctx, tx, workspaceID, projectID, since, bypass, userRole)
	if err != nil {
		return nil, err
	}
	result.Environments = envs

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("failed to commit delta transaction: %w", err)
	}
	return result, nil
}

func readDeltaServerTime(ctx context.Context, tx pgx.Tx) (time.Time, error) {
	var serverTime time.Time
	if err := tx.QueryRow(ctx, `SELECT clock_timestamp()`).Scan(&serverTime); err != nil {
		return time.Time{}, fmt.Errorf("failed to read database clock for delta sync: %w", err)
	}
	serverTime = serverTime.UTC()

	// If any concurrent client write transaction is already active when our REPEATABLE READ snapshot
	// is established, clamp server_time slightly before its xact_start (bounded to 10s) so its
	// eventual commit will still satisfy updated_at > since on the client's next delta pull.
	var minActiveStart *time.Time
	if err := tx.QueryRow(ctx, `
		SELECT MIN(xact_start)
		FROM pg_stat_activity
		WHERE datname = current_database()
		  AND state = 'active'
		  AND backend_type = 'client backend'
		  AND pid <> pg_backend_pid()
	`).Scan(&minActiveStart); err == nil && minActiveStart != nil {
		candidate := minActiveStart.UTC().Add(-time.Millisecond)
		floor := serverTime.Add(-10 * time.Second)
		if candidate.Before(floor) {
			candidate = floor
		}
		if candidate.Before(serverTime) {
			serverTime = candidate
		}
	}
	return serverTime, nil
}

func syncScopeColumn(alias string, workspaceID, projectID *uuid.UUID) (string, uuid.UUID, error) {
	switch {
	case workspaceID != nil:
		return alias + ".workspace_id", *workspaceID, nil
	case projectID != nil:
		return alias + ".project_id", *projectID, nil
	default:
		return "", uuid.Nil, errors.New("must specify workspace_id or project_id")
	}
}

func pullCollectionsDelta(
	ctx context.Context,
	tx pgx.Tx,
	workspaceID, projectID *uuid.UUID,
	since time.Time,
	bypass bool,
	userRole domain.ProjectRole,
) ([]*domain.Collection, error) {
	scopeCol, scopeID, err := syncScopeColumn("c", workspaceID, projectID)
	if err != nil {
		return nil, err
	}
	query := fmt.Sprintf(`
		SELECT %s
		FROM collections c
		%s
		WHERE %s = $1 AND c.updated_at > $2
	`, postgres.CollectionSelectColumns("c"), postgres.ActorUsersJoinSQL("c"), scopeCol)

	rows, err := tx.Query(ctx, query, scopeID, since)
	if err != nil {
		return nil, fmt.Errorf("failed to query collections delta: %w", err)
	}
	defer rows.Close()

	collections := make([]*domain.Collection, 0)
	for rows.Next() {
		c, err := postgres.ScanCollection(rows)
		if err != nil {
			return nil, fmt.Errorf("failed to scan collection delta: %w", err)
		}
		if projectID != nil && !bypass && !domain.CanAccessMinRole(userRole, c.MinRole) {
			continue // Do NOT send protected collection to unauthorized user
		}
		collections = append(collections, c)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed to read delta: %w", err)
	}
	return collections, nil
}

func pullItemsDelta(
	ctx context.Context,
	tx pgx.Tx,
	workspaceID, projectID *uuid.UUID,
	since time.Time,
	bypass bool,
	userRole domain.ProjectRole,
) ([]*domain.CollectionItem, error) {
	scopeCol, scopeID, err := syncScopeColumn("c", workspaceID, projectID)
	if err != nil {
		return nil, err
	}
	query := fmt.Sprintf(`
		SELECT %s, c.min_role
		FROM collection_items ci
		JOIN collections c ON ci.collection_id = c.id
		%s
		WHERE %s = $1 AND ci.updated_at > $2
	`, postgres.CollectionItemSelectColumns("ci"), postgres.ActorUsersJoinSQL("ci"), scopeCol)

	rows, err := tx.Query(ctx, query, scopeID, since)
	if err != nil {
		return nil, fmt.Errorf("failed to query item deltas: %w", err)
	}
	defer rows.Close()

	items := make([]*domain.CollectionItem, 0)
	for rows.Next() {
		var colMinRole domain.ProjectRole
		item, err := postgres.ScanCollectionItem(rows, &colMinRole)
		if err != nil {
			return nil, fmt.Errorf("failed to scan item delta: %w", err)
		}
		if projectID != nil && !bypass && !domain.CanAccessMinRole(userRole, colMinRole) {
			continue // Do NOT send item if collection is protected
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed to read delta: %w", err)
	}
	return items, nil
}

func pullEnvironmentsDelta(
	ctx context.Context,
	tx pgx.Tx,
	workspaceID, projectID *uuid.UUID,
	since time.Time,
	bypass bool,
	userRole domain.ProjectRole,
) ([]*domain.Environment, error) {
	scopeCol, scopeID, err := syncScopeColumn("e", workspaceID, projectID)
	if err != nil {
		return nil, err
	}
	query := fmt.Sprintf(`
		SELECT e.id, e.workspace_id, e.project_id, e.name, e.variables, e.min_role, e.version,
		       e.created_by, e.last_modified_by, e.created_at, e.updated_at, e.deleted_at, e.deleted_by,
		       %s
		FROM environments e
		%s
		WHERE %s = $1 AND e.updated_at > $2
	`, postgres.ActorJoinSelectSQL, postgres.ActorUsersJoinSQL("e"), scopeCol)

	rows, err := tx.Query(ctx, query, scopeID, since)
	if err != nil {
		return nil, fmt.Errorf("failed to query environments delta: %w", err)
	}
	defer rows.Close()

	envs := make([]*domain.Environment, 0)
	for rows.Next() {
		var env domain.Environment
		if err := rows.Scan(
			&env.ID, &env.WorkspaceID, &env.ProjectID, &env.Name, &env.Variables, &env.MinRole,
			&env.Version, &env.CreatedBy, &env.LastModifiedBy, &env.CreatedAt, &env.UpdatedAt, &env.DeletedAt, &env.DeletedBy,
			&env.CreatedByName, &env.CreatedByEmail, &env.CreatedByInactive,
			&env.LastModifiedByName, &env.LastModifiedByEmail, &env.LastModifiedByInactive,
			&env.DeletedByName, &env.DeletedByEmail, &env.DeletedByInactive,
		); err != nil {
			return nil, fmt.Errorf("failed to scan environment delta: %w", err)
		}
		if projectID != nil && !bypass && !domain.CanAccessMinRole(userRole, env.MinRole) {
			continue // Do NOT send protected env to unauthorized user!
		}
		envs = append(envs, &env)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed to read delta: %w", err)
	}
	return envs, nil
}

// Batch Push Request and Response Types
type SyncCollectionMutation struct {
	Action      string            `json:"action"` // "create", "update", "delete"
	Collection  domain.Collection `json:"collection"`
	BaseVersion int64             `json:"base_version"`
}

type SyncItemMutation struct {
	Action      string                `json:"action"` // "create", "update", "delete"
	Item        domain.CollectionItem `json:"item"`
	BaseVersion int64                 `json:"base_version"`
}

type SyncEnvironmentMutation struct {
	Action      string             `json:"action"` // "create", "update", "delete"
	Environment domain.Environment `json:"environment"`
	BaseVersion int64              `json:"base_version"`
}

type SyncPushRequest struct {
	WorkspaceID  *uuid.UUID                `json:"workspace_id,omitempty"`
	ProjectID    *uuid.UUID                `json:"project_id,omitempty"`
	Collections  []SyncCollectionMutation  `json:"collections,omitempty"`
	Items        []SyncItemMutation        `json:"items,omitempty"`
	Environments []SyncEnvironmentMutation `json:"environments,omitempty"`
}

type SyncConflictReport struct {
	ID         uuid.UUID `json:"id"`
	Type       string    `json:"type"` // "collection", "item", "environment"
	Message    string    `json:"message"`
	Code       string    `json:"code,omitempty"`
	ServerData any       `json:"server_data,omitempty"`
}

type SyncPushResponse struct {
	AppliedIDs []uuid.UUID          `json:"applied_ids"`
	Conflicts  []SyncConflictReport `json:"conflicts"`
	ServerTime time.Time            `json:"server_time"`
}

const (
	// Leave space for the newline added by response.JSON and for future envelope
	// fields while keeping the push result below the identity transfer limit.
	MaxSyncPushResponseBytes    = 4<<20 - 1024
	maxSyncConflictMessageBytes = 1024
)

type syncPushEnvelope struct {
	Success bool              `json:"success"`
	Data    *SyncPushResponse `json:"data"`
}

// boundSyncPushResponse guarantees that a completed changeset can report every
// applied ID without requiring a post-write oversized-response error. Remote
// conflict data is optional and is omitted first because the client can pull
// the authoritative item again.
func boundSyncPushResponse(result *SyncPushResponse) {
	for index := range result.Conflicts {
		result.Conflicts[index].Message = truncateUTF8(result.Conflicts[index].Message, maxSyncConflictMessageBytes)
	}
	if syncPushResponseSize(result) <= MaxSyncPushResponseBytes {
		return
	}
	for index := range result.Conflicts {
		result.Conflicts[index].ServerData = nil
		if syncPushResponseSize(result) <= MaxSyncPushResponseBytes {
			return
		}
	}
}

func syncPushResponseSize(result *SyncPushResponse) int {
	encoded, err := json.Marshal(syncPushEnvelope{Success: true, Data: result})
	if err != nil {
		return MaxSyncPushResponseBytes + 1
	}
	return len(encoded)
}

func truncateUTF8(value string, maxBytes int) string {
	if len(value) <= maxBytes {
		return value
	}
	end := maxBytes
	for end > 0 && value[end]&0xc0 == 0x80 {
		end--
	}
	return value[:end]
}

func isUniqueConstraintError(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

func sameSyncOptionalUUID(a, b *uuid.UUID) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

func handleSyncCreate(resp *SyncPushResponse, itemType string, id uuid.UUID, createErr error, fetchExisting func() (bool, any, error)) {
	if createErr == nil {
		resp.AppliedIDs = append(resp.AppliedIDs, id)
		return
	}
	if isUniqueConstraintError(createErr) && id != uuid.Nil {
		sameScope, existing, getErr := fetchExisting()
		if getErr == nil && sameScope {
			resp.AppliedIDs = append(resp.AppliedIDs, id)
			return
		}
		slog.Warn("sync push "+itemType+" create conflict", itemType+"_id", id, "error", createErr)
		resp.Conflicts = append(resp.Conflicts, SyncConflictReport{
			ID:         id,
			Type:       itemType,
			Message:    createErr.Error(),
			ServerData: existing,
		})
		return
	}
	slog.Warn("sync push "+itemType+" create failed", itemType+"_id", id, "error", createErr)
	resp.Conflicts = append(resp.Conflicts, SyncConflictReport{
		ID:      id,
		Type:    itemType,
		Message: createErr.Error(),
	})
}

func recordSyncMutationResult(resp *SyncPushResponse, itemType string, id uuid.UUID, err error, serverData any, logDeleteErr bool) {
	if err == nil {
		resp.AppliedIDs = append(resp.AppliedIDs, id)
		return
	}
	if logDeleteErr {
		slog.Warn("sync push "+itemType+" delete failed", itemType+"_id", id, "error", err)
	}
	conflict := SyncConflictReport{
		ID:         id,
		Type:       itemType,
		Message:    err.Error(),
		ServerData: serverData,
	}
	if errors.Is(err, ErrFeatureDisabled) {
		conflict.Code = "FEATURE_DISABLED"
	} else if errors.Is(err, ErrFeaturePolicyUnavailable) {
		conflict.Code = "FEATURE_POLICY_UNAVAILABLE"
	}
	resp.Conflicts = append(resp.Conflicts, conflict)
}

// PushChangeset processes a batch of offline mutations, applying non-conflicting mutations
// and returning detailed conflict reports for any stale updates.
func (s *SyncService) PushChangeset(ctx context.Context, user *domain.User, req SyncPushRequest) (*SyncPushResponse, error) {
	if len(req.Collections)+len(req.Items)+len(req.Environments) > MaxSyncMutations {
		return nil, ErrBatchLimit
	}
	if err := s.collectionService.CheckPermission(ctx, user, req.WorkspaceID, req.ProjectID, true); err != nil {
		return nil, err
	}

	resp := &SyncPushResponse{
		AppliedIDs: []uuid.UUID{},
		Conflicts:  []SyncConflictReport{},
		ServerTime: time.Now().UTC(),
	}

	// 1. Process Collection Mutations
	for _, m := range req.Collections {
		switch m.Action {
		case "create":
			col := m.Collection
			if req.WorkspaceID != nil {
				col.WorkspaceID = req.WorkspaceID
			}
			if req.ProjectID != nil {
				col.ProjectID = req.ProjectID
			}
			err := s.collectionService.CreateCollection(ctx, user, &col)
			handleSyncCreate(resp, "collection", col.ID, err, func() (bool, any, error) {
				existing, getErr := s.collectionService.GetCollection(ctx, user, col.ID)
				if getErr != nil {
					return false, nil, getErr
				}
				return sameSyncOptionalUUID(existing.WorkspaceID, col.WorkspaceID) &&
					sameSyncOptionalUUID(existing.ProjectID, col.ProjectID), existing, nil
			})
		case "update":
			col := m.Collection
			updated, err := s.collectionService.UpdateCollection(ctx, user, &col, m.BaseVersion)
			recordSyncMutationResult(resp, "collection", col.ID, err, updated, false)
		case "delete":
			err := s.collectionService.DeleteCollection(ctx, user, m.Collection.ID)
			recordSyncMutationResult(resp, "collection", m.Collection.ID, err, nil, false)
		}
	}

	// 2. Process Item Mutations
	for _, m := range req.Items {
		switch m.Action {
		case "create":
			item := m.Item
			err := s.collectionService.CreateItem(ctx, user, &item)
			handleSyncCreate(resp, "item", item.ID, err, func() (bool, any, error) {
				existing, getErr := s.collectionService.GetItem(ctx, user, item.ID)
				if getErr != nil {
					return false, nil, getErr
				}
				return existing.CollectionID == item.CollectionID, existing, nil
			})
		case "update":
			item := m.Item
			updated, err := s.collectionService.UpdateItem(ctx, user, &item, m.BaseVersion)
			recordSyncMutationResult(resp, "item", item.ID, err, updated, false)
		case "delete":
			err := s.collectionService.DeleteItem(ctx, user, m.Item.ID)
			recordSyncMutationResult(resp, "item", m.Item.ID, err, nil, true)
		}
	}

	// 3. Process Environment Mutations
	for _, m := range req.Environments {
		switch m.Action {
		case "create":
			env := m.Environment
			if req.WorkspaceID != nil {
				env.WorkspaceID = req.WorkspaceID
			}
			if req.ProjectID != nil {
				env.ProjectID = req.ProjectID
			}
			err := s.envService.Create(ctx, user, &env)
			handleSyncCreate(resp, "environment", env.ID, err, func() (bool, any, error) {
				existing, getErr := s.envService.Get(ctx, user, env.ID)
				if getErr != nil {
					return false, nil, getErr
				}
				return sameSyncOptionalUUID(existing.WorkspaceID, env.WorkspaceID) &&
					sameSyncOptionalUUID(existing.ProjectID, env.ProjectID), existing, nil
			})
		case "update":
			env := m.Environment
			updated, err := s.envService.Update(ctx, user, &env, m.BaseVersion)
			recordSyncMutationResult(resp, "environment", env.ID, err, updated, false)
		case "delete":
			err := s.envService.Delete(ctx, user, m.Environment.ID)
			recordSyncMutationResult(resp, "environment", m.Environment.ID, err, nil, true)
		}
	}

	boundSyncPushResponse(resp)
	return resp, nil
}

type ImportCollectionRequest struct {
	ID          string              `json:"id"`
	Name        string              `json:"name"`
	Description *string             `json:"description,omitempty"`
	Variables   *json.RawMessage    `json:"variables,omitempty"`
	Auth        *json.RawMessage    `json:"auth,omitempty"`
	Items       []ImportItemRequest `json:"items,omitempty"`
}

type ImportItemRequest struct {
	ID                 string                 `json:"id"`
	ParentID           *string                `json:"parent_id,omitempty"`
	Type               string                 `json:"type"`
	Name               string                 `json:"name"`
	Description        *string                `json:"description,omitempty"`
	SortOrder          int                    `json:"sort_order"`
	Method             *string                `json:"method,omitempty"`
	URL                *string                `json:"url,omitempty"`
	Params             *json.RawMessage       `json:"params,omitempty"`
	PathVariables      *json.RawMessage       `json:"path_variables,omitempty"`
	Headers            *json.RawMessage       `json:"headers,omitempty"`
	Auth               *json.RawMessage       `json:"auth,omitempty"`
	BodyType           *string                `json:"body_type,omitempty"`
	RawType            *string                `json:"raw_type,omitempty"`
	BodyContent        *string                `json:"body_content,omitempty"`
	GraphQLQuery       *string                `json:"graphql_query,omitempty"`
	GraphQLVariables   *string                `json:"graphql_variables,omitempty"`
	BodyFormData       *json.RawMessage       `json:"body_form_data,omitempty"`
	PreRequestScript   *string                `json:"pre_request_script,omitempty"`
	PostResponseScript *string                `json:"post_response_script,omitempty"`
	Settings           *json.RawMessage       `json:"settings,omitempty"`
	Examples           domain.OptionalRawJSON `json:"examples,omitzero"`
	Items              []ImportItemRequest    `json:"items,omitempty"`
}

type ImportBatchResult struct {
	Message          string           `json:"message"`
	ImportedExamples int              `json:"imported_examples"`
	ItemVersions     map[string]int64 `json:"item_versions"`
}

type lockedImportCollection struct {
	workspaceID *uuid.UUID
	projectID   *uuid.UUID
	minRole     domain.ProjectRole
	deletedAt   *time.Time
}

var importScopeAuthErrors = postgres.ScopeAuthErrors{
	InvalidScopeErr:    ErrInvalidScope,
	NotFoundErr:        postgres.ErrWorkspaceNotFound,
	ProjectNotFoundErr: postgres.ErrProjectNotFound,
	ForbiddenErr:       ErrForbidden,
}

// ImportBatchWithSummary claims and migrates offline collections and returns summary metadata.
func (s *SyncService) ImportBatchWithSummary(ctx context.Context, user *domain.User, workspaceID *uuid.UUID, projectID *uuid.UUID, collections []ImportCollectionRequest) (*ImportBatchResult, error) {
	if (workspaceID == nil) == (projectID == nil) {
		return nil, ErrInvalidScope
	}
	if err := validateImport(collections); err != nil {
		return nil, err
	}
	for i := range collections {
		if err := ValidateName(collections[i].Name); err != nil {
			return nil, err
		}
		if err := ValidateDescription(collections[i].Description); err != nil {
			return nil, err
		}
		if err := ValidateVariablesArray(collections[i].Variables); err != nil {
			return nil, err
		}
		if err := ValidateCollectionAuthConfig(collections[i].Auth); err != nil {
			return nil, err
		}
	}

	candidateIDMap := make(map[string]struct{}, len(collections))
	candidateIDs := make([]string, 0, len(collections))
	for _, colReq := range collections {
		if parsed, err := uuid.Parse(colReq.ID); err == nil && parsed != uuid.Nil {
			idStr := parsed.String()
			if _, ok := candidateIDMap[idStr]; !ok {
				candidateIDMap[idStr] = struct{}{}
				candidateIDs = append(candidateIDs, idStr)
			}
		}
	}
	sort.Strings(candidateIDs)

	var result *ImportBatchResult
	err := postgres.ExecTxWithRetry(ctx, s.pool, 0, func(tx pgx.Tx) error {
		res, err := s.importBatchTxAttempt(ctx, tx, user, workspaceID, projectID, collections, candidateIDs)
		if err != nil {
			return err
		}
		result = res
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

func (s *SyncService) importBatchTxAttempt(ctx context.Context, tx pgx.Tx, user *domain.User, workspaceID *uuid.UUID, projectID *uuid.UUID, collections []ImportCollectionRequest, candidateIDs []string) (*ImportBatchResult, error) {
	role, err := postgres.AuthorizeScopeInTx(ctx, tx, user, workspaceID, projectID, true, domain.PermissionCollectionWrite, importScopeAuthErrors)
	if err != nil {
		return nil, err
	}

	lockedCols := make(map[uuid.UUID]lockedImportCollection, len(candidateIDs))
	if len(candidateIDs) > 0 {
		rows, err := tx.Query(ctx, "SELECT id, workspace_id, project_id, min_role, deleted_at FROM collections WHERE id = ANY($1::text[]::uuid[]) ORDER BY id ASC FOR UPDATE", candidateIDs)
		if err != nil {
			return nil, fmt.Errorf("failed to inspect import collections: %w", err)
		}
		for rows.Next() {
			var id uuid.UUID
			var row lockedImportCollection
			if err := rows.Scan(&id, &row.workspaceID, &row.projectID, &row.minRole, &row.deletedAt); err != nil {
				rows.Close()
				return nil, fmt.Errorf("failed to scan import collection: %w", err)
			}
			lockedCols[id] = row
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return nil, fmt.Errorf("failed to iterate import collections: %w", err)
		}
		rows.Close()
	}

	result := &ImportBatchResult{
		Message:          "collections successfully imported into cloud scope",
		ImportedExamples: 0,
		ItemVersions:     make(map[string]int64),
	}
	var now time.Time
	if err := tx.QueryRow(ctx, `SELECT clock_timestamp()`).Scan(&now); err != nil {
		return nil, fmt.Errorf("failed to read database timestamp: %w", err)
	}
	now = now.UTC()

	seenColIDs := make(map[uuid.UUID]struct{}, len(collections))
	for _, colReq := range collections {
		colName := strings.TrimSpace(colReq.Name)
		colID, err := uuid.Parse(colReq.ID)
		exists := false
		if err != nil || colID == uuid.Nil {
			colID = uuid.New()
		} else if _, dup := seenColIDs[colID]; dup {
			colID = uuid.New()
		} else if existing, ok := lockedCols[colID]; ok {
			sameScope := (workspaceID != nil && existing.workspaceID != nil && *workspaceID == *existing.workspaceID) ||
				(projectID != nil && existing.projectID != nil && *projectID == *existing.projectID)
			if !sameScope {
				colID = uuid.New()
			} else {
				if existing.deletedAt != nil || !domain.CanAccessMinRole(role, existing.minRole) {
					return nil, ErrForbidden
				}
				exists = true
			}
		}
		seenColIDs[colID] = struct{}{}

		if exists {
			_, err = tx.Exec(ctx, `
				UPDATE collections
				SET name=$2, description=$3, variables=COALESCE($4, variables), auth=COALESCE($5, auth),
				    version=version+1, last_modified_by=$6, updated_at=$7
				WHERE id=$1`,
				colID, colName, colReq.Description, colReq.Variables, colReq.Auth, user.ID, now,
			)
		} else {
			varsArg := colReq.Variables
			if varsArg == nil {
				emptyVars := json.RawMessage("[]")
				varsArg = &emptyVars
			}
			authArg := colReq.Auth
			if authArg == nil {
				defaultAuth := json.RawMessage(`{"type":"none"}`)
				authArg = &defaultAuth
			}
			res, insertErr := tx.Exec(ctx, `INSERT INTO collections (id, workspace_id, project_id, name, description, variables, auth, min_role, version, created_by, last_modified_by, created_at, updated_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,'reader',1,$8,$8,$9,$9) ON CONFLICT (id) DO NOTHING`, colID, workspaceID, projectID, colName, colReq.Description, varsArg, authArg, user.ID, now)
			err = insertErr
			if err == nil && res.RowsAffected() != 1 {
				return nil, ErrImportConflict
			}
		}
		if err != nil {
			return nil, fmt.Errorf("failed to write imported collection: %w", err)
		}
		seenItemIDs := make(map[uuid.UUID]struct{})
		if err := s.insertImportItems(ctx, tx, colID, nil, colReq.Items, user.ID, now, result, seenItemIDs); err != nil {
			return nil, err
		}
	}
	return result, nil
}

func (s *SyncService) insertImportItems(
	ctx context.Context,
	tx pgx.Tx,
	colID uuid.UUID,
	parentID *uuid.UUID,
	items []ImportItemRequest,
	userID uuid.UUID,
	now time.Time,
	summary *ImportBatchResult,
	seenItemIDs map[uuid.UUID]struct{},
) error {
	insertItemQuery := fmt.Sprintf(`
		INSERT INTO collection_items (%s
		) VALUES (
			$1, $2, $3, $4, $5, $6, $7,
			$8, $9, $10, $11, $12, $13, $14, $15,
			$16, $17, $18, $19,
			$20, $21, COALESCE($22, '{}'::jsonb), $23::jsonb, 1, $24, $24,
			$25, $25
		)
		ON CONFLICT (id) DO UPDATE SET
			%s,
			examples = CASE WHEN $26 THEN EXCLUDED.examples ELSE collection_items.examples END
		WHERE collection_items.collection_id = EXCLUDED.collection_id
		RETURNING version
	`, postgres.CollectionItemInsertColumns, postgres.CollectionItemUpsertSetClause)

	for _, itemReq := range items {
		itemID, err := uuid.Parse(itemReq.ID)
		if err != nil || itemID == uuid.Nil {
			itemID = uuid.New()
		} else if _, dup := seenItemIDs[itemID]; dup {
			itemID = uuid.New()
		} else {
			// Check foreign collision without FOR UPDATE to avoid cross-collection lock contention.
			var existingColID uuid.UUID
			if err := tx.QueryRow(ctx, "SELECT collection_id FROM collection_items WHERE id = $1", itemID).Scan(&existingColID); err == nil {
				if existingColID != colID {
					itemID = uuid.New()
				}
			} else if !errors.Is(err, pgx.ErrNoRows) {
				return fmt.Errorf("failed to inspect import item: %w", err)
			}
		}
		for _, dup := seenItemIDs[itemID]; dup; _, dup = seenItemIDs[itemID] {
			itemID = uuid.New()
		}
		seenItemIDs[itemID] = struct{}{}

		itemType := itemReq.Type
		if itemType == "" {
			itemType = "request"
		}

		hasExplicitExamples := itemReq.Examples.Present && !itemReq.Examples.IsNull
		examplesArg := "[]"
		importedCountForItem := 0
		if hasExplicitExamples && itemType == "request" && len(itemReq.Examples.Raw) > 0 {
			examplesArg = string(itemReq.Examples.Raw)
			var list []domain.SavedExample
			if jsonErr := json.Unmarshal(itemReq.Examples.Raw, &list); jsonErr == nil {
				importedCountForItem = len(list)
			}
		}

		var savedVersion int64
		err = tx.QueryRow(ctx, insertItemQuery,
			itemID, colID, parentID, itemType, strings.TrimSpace(itemReq.Name), itemReq.Description, itemReq.SortOrder,
			itemReq.Method, itemReq.URL, itemReq.Params, itemReq.PathVariables, itemReq.Headers, itemReq.Auth,
			itemReq.BodyType, itemReq.RawType, itemReq.BodyContent, itemReq.GraphQLQuery,
			itemReq.GraphQLVariables, itemReq.BodyFormData, itemReq.PreRequestScript,
			itemReq.PostResponseScript, itemReq.Settings, examplesArg, userID, now, hasExplicitExamples,
		).Scan(&savedVersion)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrImportConflict
			}
			return fmt.Errorf("failed to import item %s: %w", itemReq.Name, err)
		}

		if summary != nil {
			summary.ImportedExamples += importedCountForItem
			summary.ItemVersions[itemID.String()] = savedVersion
		}
		if len(itemReq.Items) > 0 {
			if err := s.insertImportItems(ctx, tx, colID, &itemID, itemReq.Items, userID, now, summary, seenItemIDs); err != nil {
				return err
			}
		}
	}
	return nil
}
