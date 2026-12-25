package postgres

import (
	"context"
	"testing"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/google/uuid"
)

func TestTrashRepositoryAndRetentionTrashPurge(t *testing.T) {
	scopedURL := isolatedTestSchema(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	pool, err := ConnectWithPoolConfig(ctx, scopedURL, 25, 2, false)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()

	now := time.Now().UTC()
	oldTime := now.Add(-120 * 24 * time.Hour)    // Eligible by both policy (90d) and floor (24h)
	midTime := now.Add(-48 * time.Hour)          // Eligible by floor (24h) only
	recentTime := now.Add(-2 * time.Hour)        // Protected by floor (24h)
	policyCutoff := now.Add(-90 * 24 * time.Hour)
	floorCutoff := now.Add(-24 * time.Hour)

	userID := uuid.New()
	if _, err := pool.Exec(ctx, `
		INSERT INTO users (id, email, password_hash, name, role)
		VALUES ($1, $2, 'hash', 'Trash Tester', 'superadmin')
	`, userID, "trash-"+userID.String()+"@example.com"); err != nil {
		t.Fatal(err)
	}

	defaultWsID := uuid.New()
	deletedWsID := uuid.New()
	if _, err := pool.Exec(ctx, `
		INSERT INTO workspaces (id, owner_id, name, is_default, deleted_at, deleted_by)
		VALUES
			($1, $3, 'Default Deleted WS', TRUE, $4, $3),
			($2, $3, 'Custom Deleted WS', FALSE, $4, $3)
	`, defaultWsID, deletedWsID, userID, oldTime); err != nil {
		t.Fatal(err)
	}

	deletedTeamID := uuid.New()
	activeTeamID := uuid.New()
	if _, err := pool.Exec(ctx, `
		INSERT INTO teams (id, name, created_by, deleted_at, deleted_by)
		VALUES
			($1, 'Old Deleted Team', $3, $4, $3),
			($2, 'Active Team', $3, NULL, NULL)
	`, deletedTeamID, activeTeamID, userID, oldTime); err != nil {
		t.Fatal(err)
	}

	cascadedProjID := uuid.New()
	recentProjID := uuid.New()
	activeProjID := uuid.New()
	if _, err := pool.Exec(ctx, `
		INSERT INTO projects (id, team_id, name, created_by, deleted_at, deleted_by)
		VALUES
			($1, $4, 'Cascaded Project', $6, $7, $6),
			($2, $5, 'Recent Project', $6, $8, $6),
			($3, $5, 'Active Project', $6, NULL, NULL)
	`, cascadedProjID, recentProjID, activeProjID, deletedTeamID, activeTeamID, userID, midTime, recentTime); err != nil {
		t.Fatal(err)
	}

	oldColID := uuid.New()
	if _, err := pool.Exec(ctx, `
		INSERT INTO collections (id, project_id, name, created_by, deleted_at, deleted_by)
		VALUES ($1, $2, 'Old Collection', $3, $4, $3)
	`, oldColID, activeProjID, userID, oldTime); err != nil {
		t.Fatal(err)
	}

	oldItemID := uuid.New()
	recentItemID := uuid.New()
	if _, err := pool.Exec(ctx, `
		INSERT INTO collection_items (id, collection_id, type, name, method, deleted_at, deleted_by)
		VALUES
			($1, $3, 'request', 'Old Request', 'GET', $4, $5),
			($2, $3, 'request', 'Recent Request', 'POST', $6, $5)
	`, oldItemID, recentItemID, oldColID, midTime, userID, recentTime); err != nil {
		t.Fatal(err)
	}

	oldEnvID := uuid.New()
	if _, err := pool.Exec(ctx, `
		INSERT INTO environments (id, project_id, name, deleted_at, deleted_by)
		VALUES ($1, $2, 'Old Env', $3, $4)
	`, oldEnvID, activeProjID, midTime, userID); err != nil {
		t.Fatal(err)
	}

	// Seed an old security audit log and receipt that must survive PurgeTrashBatch
	auditLogID := uuid.New()
	if _, err := pool.Exec(ctx, `
		INSERT INTO security_audit_logs (id, occurred_at, actor_email, actor_role, action, target_type, metadata)
		VALUES ($1, $2, 'test@example.com', 'superadmin', 'system.retention_cleanup', 'retention', '{}'::jsonb)
	`, auditLogID, oldTime); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO item_example_operations (actor_id, operation_id, item_id, collection_id, op, fingerprint, item_version, response_json, created_at)
		VALUES ($1, $2, $3, $4, 'add', 'abc', 1, '{}'::jsonb, $5)
	`, userID, uuid.New(), oldItemID, oldColID, oldTime); err != nil {
		t.Fatal(err)
	}

	trashRepo := NewTrashRepository(pool)
	totals, eligiblePolicy, eligibleFloor, err := trashRepo.GetSummary(ctx, policyCutoff, floorCutoff)
	if err != nil {
		t.Fatalf("GetSummary failed: %v", err)
	}
	// defaultWs must be excluded from workspaces count
	if totals.Workspaces != 1 || totals.Teams != 1 || totals.Projects != 2 || totals.Collections != 1 || totals.CollectionItems != 2 || totals.Environments != 1 {
		t.Fatalf("unexpected totals: %+v", totals)
	}
	if eligiblePolicy.Teams != 1 || eligiblePolicy.Workspaces != 1 || eligiblePolicy.Collections != 1 || eligiblePolicy.Projects != 0 || eligiblePolicy.CollectionItems != 0 || eligiblePolicy.Environments != 0 {
		t.Fatalf("unexpected eligiblePolicy: %+v", eligiblePolicy)
	}
	if eligibleFloor.Teams != 1 || eligibleFloor.Workspaces != 1 || eligibleFloor.Collections != 1 || eligibleFloor.Projects != 1 || eligibleFloor.CollectionItems != 1 || eligibleFloor.Environments != 1 {
		t.Fatalf("unexpected eligibleFloor: %+v", eligibleFloor)
	}

	// Verify parent_deleted indicator on cascaded project
	projects, totalProjects, err := trashRepo.ListItems(ctx, domain.TrashEntityProjects, TrashListFilter{
		Status:       domain.TrashStatusAll,
		PolicyCutoff: policyCutoff,
		FloorCutoff:  floorCutoff,
		Limit:        10,
		Offset:       0,
	})
	if err != nil || totalProjects != 2 || len(projects) != 2 {
		t.Fatalf("ListItems projects failed: total=%d len=%d err=%v", totalProjects, len(projects), err)
	}
	var foundCascaded bool
	for _, p := range projects {
		if p.ID == cascadedProjID {
			foundCascaded = true
			if !p.ParentDeleted {
				t.Fatalf("expected cascaded project to have ParentDeleted=true, got %+v", p)
			}
		}
	}
	if !foundCascaded {
		t.Fatal("cascaded project not returned in ListItems")
	}

	// Verify protected filter returns only recent item
	protectedItems, totalProtected, err := trashRepo.ListItems(ctx, domain.TrashEntityCollectionItems, TrashListFilter{
		Status:       domain.TrashStatusProtected,
		PolicyCutoff: policyCutoff,
		FloorCutoff:  floorCutoff,
		Limit:        10,
		Offset:       0,
	})
	if err != nil || totalProtected != 1 || len(protectedItems) != 1 || protectedItems[0].ID != recentItemID {
		t.Fatalf("unexpected protected collection_items: total=%d items=%+v err=%v", totalProtected, protectedItems, err)
	}

	// Verify search with UUID and ILIKE works
	foundItems, foundTotal, err := trashRepo.ListItems(ctx, domain.TrashEntityCollectionItems, TrashListFilter{
		Query:        "Old Req",
		Status:       domain.TrashStatusAll,
		PolicyCutoff: policyCutoff,
		FloorCutoff:  floorCutoff,
		Limit:        10,
		Offset:       0,
	})
	if err != nil || foundTotal != 1 || foundItems[0].ID != oldItemID {
		t.Fatalf("search failed: total=%d items=%+v err=%v", foundTotal, foundItems, err)
	}

	// Verify PurgeTrashBatch removes floor-eligible trash while preserving defaultWs, users, receipts, and audit logs
	retRepo := NewRetentionRepository(pool)
	_, _, err = retRepo.PurgeTrashBatch(ctx, floorCutoff, 100)
	if err != nil {
		t.Fatalf("PurgeTrashBatch failed: %v", err)
	}

	var defaultWsExists, deletedWsExists, auditExists, receiptExists, recentProjExists bool
	_ = pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM workspaces WHERE id = $1)`, defaultWsID).Scan(&defaultWsExists)
	_ = pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM workspaces WHERE id = $1)`, deletedWsID).Scan(&deletedWsExists)
	_ = pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM security_audit_logs WHERE id = $1)`, auditLogID).Scan(&auditExists)
	_ = pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM item_example_operations WHERE item_id = $1)`, oldItemID).Scan(&receiptExists)
	_ = pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM projects WHERE id = $1)`, recentProjID).Scan(&recentProjExists)

	if !defaultWsExists {
		t.Fatal("default workspace must never be purged")
	}
	if deletedWsExists {
		t.Fatal("expired custom workspace should have been purged")
	}
	if !recentProjExists {
		t.Fatal("recent project within floor must remain protected")
	}
	if !auditExists {
		t.Fatal("security_audit_logs must never be purged by PurgeTrashBatch")
	}
	if !receiptExists {
		t.Fatal("item_example_operations must never be purged by PurgeTrashBatch")
	}
}
