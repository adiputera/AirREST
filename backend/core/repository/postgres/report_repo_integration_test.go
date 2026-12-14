package postgres

import (
	"context"
	"encoding/json"
	"fmt"
	"testing"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/google/uuid"
)

func TestReportRepository_RetentionPruneAndCollectionLifecycle(t *testing.T) {
	scopedURL := isolatedTestSchema(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	pool, err := ConnectWithPoolConfig(ctx, scopedURL, 25, 2, false)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()

	userID := uuid.New()
	wsID := uuid.New()
	teamID := uuid.New()
	projAID := uuid.New()
	projBID := uuid.New()
	wsColID := uuid.New()
	projColID := uuid.New()

	if _, err := pool.Exec(ctx, `INSERT INTO users (id, email, password_hash, name, role) VALUES ($1, $2, 'hash', 'Tester', 'user')`,
		userID, "rep-"+userID.String()+"@example.com"); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO workspaces (id, owner_id, name, is_default) VALUES ($1, $2, 'WS', TRUE)`, wsID, userID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO teams (id, name, created_by) VALUES ($1, 'Team', $2)`, teamID, userID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO projects (id, team_id, name, created_by) VALUES ($1, $2, 'ProjA', $3), ($4, $2, 'ProjB', $3)`,
		projAID, teamID, userID, projBID); err != nil {
		t.Fatal(err)
	}

	colRepo := NewCollectionRepository(pool)
	colRepo.SetMaxCloudReportsPerScope(2)
	repRepo := NewReportRepository(pool)

	if err := colRepo.CreateCollection(ctx, &domain.Collection{
		ID:          wsColID,
		WorkspaceID: &wsID,
		Name:        "WS Col",
		MinRole:     domain.ProjectRoleReader,
		CreatedBy:   userID,
	}); err != nil {
		t.Fatal(err)
	}
	if err := colRepo.CreateCollection(ctx, &domain.Collection{
		ID:        projColID,
		ProjectID: &projAID,
		Name:      "Proj Col",
		MinRole:   domain.ProjectRoleReader,
		CreatedBy: userID,
	}); err != nil {
		t.Fatal(err)
	}

	baseTime := time.Now().UTC().Add(-10 * time.Minute)
	// Insert 3 performance reports into ProjA with cap=2 -> oldest pruned
	for i := 1; i <= 3; i++ {
		clientID := fmt.Sprintf("perf-%d", i)
		_, created, err := repRepo.UpsertAndPrune(ctx, &domain.RunReportDetail{
			RunReportMeta: domain.RunReportMeta{
				ClientReportID:     clientID,
				ProjectID:          &projAID,
				ReportKind:         domain.ReportKindPerformance,
				SourceType:         domain.ReportSourceCollection,
				SourceID:           projColID.String(),
				SourceCollectionID: &projColID,
				Title:              fmt.Sprintf("Run %d", i),
				Status:             domain.ReportStatusCompleted,
				MinRole:            domain.ProjectRoleReader,
				StartedAt:          baseTime.Add(time.Duration(i) * time.Minute),
				DurationMs:         1000,
				PayloadBytes:       24,
				SummaryJSON:        json.RawMessage(`{"totalRequests":5}`),
				CreatedBy:          userID,
			},
			ReportJSON: json.RawMessage(`{"id":"` + clientID + `"}`),
		}, 2)
		if err != nil || !created {
			t.Fatalf("UpsertAndPrune(%d) failed: created=%v err=%v", i, created, err)
		}
	}

	listA, err := repRepo.ListByScope(ctx, ReportListFilter{ProjectID: &projAID, Kind: domain.ReportKindPerformance})
	if err != nil {
		t.Fatal(err)
	}
	if len(listA) != 2 || listA[0].ClientReportID != "perf-3" || listA[1].ClientReportID != "perf-2" {
		t.Fatalf("unexpected pruned list in ProjA: %+v", listA)
	}

	// Move ProjA collection -> ProjB: reports must move with collection
	expectedProjCol, err := colRepo.GetCollectionByID(ctx, projColID)
	if err != nil {
		t.Fatal(err)
	}
	if err := colRepo.MoveCollection(ctx, projColID, expectedProjCol, nil, &projBID, userID); err != nil {
		t.Fatalf("MoveCollection ProjA->ProjB failed: %v", err)
	}
	listAAfterMove, _ := repRepo.ListByScope(ctx, ReportListFilter{ProjectID: &projAID, Kind: domain.ReportKindPerformance})
	listBAfterMove, _ := repRepo.ListByScope(ctx, ReportListFilter{ProjectID: &projBID, Kind: domain.ReportKindPerformance})
	if len(listAAfterMove) != 0 || len(listBAfterMove) != 2 {
		t.Fatalf("expected reports moved ProjA(0)->ProjB(2), got A=%d B=%d", len(listAAfterMove), len(listBAfterMove))
	}

	// Soft-delete collection in ProjB -> bound reports deleted
	if err := colRepo.SoftDeleteCollection(ctx, projColID, userID); err != nil {
		t.Fatalf("SoftDeleteCollection failed: %v", err)
	}
	listBAfterDelete, _ := repRepo.ListByScope(ctx, ReportListFilter{ProjectID: &projBID, Kind: domain.ReportKindPerformance})
	if len(listBAfterDelete) != 0 {
		t.Fatalf("expected 0 reports after collection delete, got %d", len(listBAfterDelete))
	}

	// Private workspace report stays in Private Workspace when collection moves Private -> Project
	_, _, err = repRepo.UpsertAndPrune(ctx, &domain.RunReportDetail{
		RunReportMeta: domain.RunReportMeta{
			ClientReportID:     "ws-perf-1",
			WorkspaceID:        &wsID,
			ReportKind:         domain.ReportKindPerformance,
			SourceType:         domain.ReportSourceCollection,
			SourceID:           wsColID.String(),
			SourceCollectionID: &wsColID,
			Title:              "Private Run",
			Status:             domain.ReportStatusCompleted,
			MinRole:            domain.ProjectRoleReader,
			StartedAt:          baseTime,
			DurationMs:         500,
			PayloadBytes:       24,
			SummaryJSON:        json.RawMessage(`{}`),
			CreatedBy:          userID,
		},
		ReportJSON: json.RawMessage(`{"id":"ws-perf-1"}`),
	}, 2)
	if err != nil {
		t.Fatal(err)
	}

	expectedWsCol, _ := colRepo.GetCollectionByID(ctx, wsColID)
	if err := colRepo.MoveCollection(ctx, wsColID, expectedWsCol, nil, &projAID, userID); err != nil {
		t.Fatalf("MoveCollection WS->ProjA failed: %v", err)
	}
	wsList, _ := repRepo.ListByScope(ctx, ReportListFilter{WorkspaceID: &wsID, Kind: domain.ReportKindPerformance})
	projAList, _ := repRepo.ListByScope(ctx, ReportListFilter{ProjectID: &projAID, Kind: domain.ReportKindPerformance})
	if len(wsList) != 1 || len(projAList) != 0 {
		t.Fatalf("expected private report to stay in WS(1) and not leak to ProjA(0), got WS=%d ProjA=%d", len(wsList), len(projAList))
	}
}
