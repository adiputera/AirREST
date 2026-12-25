package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/middleware"
	"github.com/adiputera/airrest-backend/core/repository/postgres"
	"github.com/adiputera/airrest-backend/core/service"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

type mockTrashStore struct {
	totals         domain.TrashTableCounts
	eligiblePolicy domain.TrashTableCounts
	eligibleFloor  domain.TrashTableCounts
	items          []domain.TrashItem
	total          int64
	lastEntity     domain.TrashEntity
	lastFilter     postgres.TrashListFilter
}

func (m *mockTrashStore) GetSummary(_ context.Context, _, _ time.Time) (domain.TrashTableCounts, domain.TrashTableCounts, domain.TrashTableCounts, error) {
	return m.totals, m.eligiblePolicy, m.eligibleFloor, nil
}

func (m *mockTrashStore) ListItems(_ context.Context, entity domain.TrashEntity, filter postgres.TrashListFilter) ([]domain.TrashItem, int64, error) {
	m.lastEntity = entity
	m.lastFilter = filter
	return m.items, m.total, nil
}

type stubPolicyResolver struct {
	policy *domain.FeaturePolicy
}

func (s *stubPolicyResolver) Get(context.Context) (*domain.FeaturePolicy, error) {
	return s.policy, nil
}

func setupTrashTestRouter(t *testing.T, trashStore *mockTrashStore, retStore *mockRetentionStore, policy *domain.FeaturePolicy) chi.Router {
	t.Helper()
	resolver := &stubPolicyResolver{policy: policy}
	retSvc := service.NewRetentionService(retStore, 90, 30, 365)
	retSvc.SetPolicyResolver(resolver)
	trashSvc := service.NewTrashService(trashStore, resolver, retSvc, domain.DefaultRetentionPolicy(), domain.DefaultSessionPolicy())
	h := NewTrashHandler(trashSvc)

	auth := &stubTokenAuthenticator{
		users: map[string]*domain.User{
			"Bearer super-token":   {ID: uuid.New(), Role: domain.RoleSuperadmin},
			"Bearer auditor-token": {ID: uuid.New(), Role: domain.RoleAuditor},
			"Bearer am-token":      {ID: uuid.New(), Role: domain.RoleAccessManager},
			"Bearer admin-token":   {ID: uuid.New(), Role: domain.RoleAdmin},
			"Bearer user-token":    {ID: uuid.New(), Role: domain.RoleUser},
		},
	}

	r := chi.NewRouter()
	r.Route("/api/v1/admin", func(r chi.Router) {
		r.Use(middleware.AuthenticateWith(auth))
		r.With(middleware.RequireCapability(domain.CapTrashRead)).Get("/trash/summary", h.Summary)
		r.With(middleware.RequireCapability(domain.CapTrashRead)).Get("/trash/{entity}", h.List)
		r.With(middleware.RequireCapability(domain.CapSystemSettings)).Post("/trash/cleanup", h.Cleanup)
	})
	return r
}

func TestTrashHandler_RBACAndWorkflows(t *testing.T) {
	trashStore := &mockTrashStore{
		totals:         domain.TrashTableCounts{Teams: 2, CollectionItems: 5},
		eligiblePolicy: domain.TrashTableCounts{Teams: 1, CollectionItems: 2},
		eligibleFloor:  domain.TrashTableCounts{Teams: 2, CollectionItems: 3},
		items: []domain.TrashItem{
			{
				ID:        uuid.New(),
				Entity:    domain.TrashEntityCollections,
				Name:      "Deleted Col",
				DeletedAt: time.Now().UTC().Add(-48 * time.Hour),
			},
		},
		total: 1,
	}
	retStore := &mockRetentionStore{
		inspectCounts: postgres.RetentionCounts{Teams: 1, Collections: 2, SecurityAuditLogs: 4},
	}
	policy := &domain.FeaturePolicy{
		Flags: domain.DefaultFeatureFlags(),
		SessionPolicy: &domain.SessionPolicy{
			OfflineGraceMinutes:   60,
			OfflineHardWipeHours:  72, // 3 days floor
			RefreshExpirationDays: 7,
			Source:                domain.PolicySourceDatabase,
		},
		RetentionPolicy: &domain.RetentionPolicy{
			SoftDeleteDays: 60,
			ReceiptDays:    14,
			AuditLogDays:   180,
			Source:         domain.PolicySourceDatabase,
		},
	}

	router := setupTrashTestRouter(t, trashStore, retStore, policy)

	// 1. Unauthorized roles rejected on GET summary, GET list, POST cleanup
	for _, token := range []string{"Bearer am-token", "Bearer admin-token", "Bearer user-token"} {
		for _, tc := range []struct {
			method string
			path   string
			body   string
		}{
			{http.MethodGet, "/api/v1/admin/trash/summary", ""},
			{http.MethodGet, "/api/v1/admin/trash/teams", ""},
			{http.MethodPost, "/api/v1/admin/trash/cleanup", `{"mode":"policy","dry_run":true}`},
		} {
			req := httptest.NewRequest(tc.method, tc.path, bytes.NewBufferString(tc.body))
			req.Header.Set("Authorization", token)
			rr := httptest.NewRecorder()
			router.ServeHTTP(rr, req)
			if rr.Code != http.StatusForbidden {
				t.Fatalf("expected 403 for %s %s %s, got %d", token, tc.method, tc.path, rr.Code)
			}
		}
	}

	// 2. Auditor allowed GET summary & list, rejected POST cleanup
	reqSumAud := httptest.NewRequest(http.MethodGet, "/api/v1/admin/trash/summary", nil)
	reqSumAud.Header.Set("Authorization", "Bearer auditor-token")
	rrSumAud := httptest.NewRecorder()
	router.ServeHTTP(rrSumAud, reqSumAud)
	if rrSumAud.Code != http.StatusOK {
		t.Fatalf("expected 200 for auditor summary, got %d: %s", rrSumAud.Code, rrSumAud.Body.String())
	}
	var sumPayload struct {
		Data domain.TrashSummary `json:"data"`
	}
	if err := json.Unmarshal(rrSumAud.Body.Bytes(), &sumPayload); err != nil {
		t.Fatalf("decode summary: %v", err)
	}
	if sumPayload.Data.TotalItems != 7 || sumPayload.Data.TotalEligiblePolicy != 3 || sumPayload.Data.TotalEligibleFloor != 5 || sumPayload.Data.TotalProtected != 2 || sumPayload.Data.EffectiveFloorHours != 72 {
		t.Fatalf("unexpected summary payload: %+v", sumPayload.Data)
	}

	reqListAud := httptest.NewRequest(http.MethodGet, "/api/v1/admin/trash/collections?status=eligible_floor&limit=25&offset=0", nil)
	reqListAud.Header.Set("Authorization", "Bearer auditor-token")
	rrListAud := httptest.NewRecorder()
	router.ServeHTTP(rrListAud, reqListAud)
	if rrListAud.Code != http.StatusOK {
		t.Fatalf("expected 200 for auditor list, got %d: %s", rrListAud.Code, rrListAud.Body.String())
	}
	if trashStore.lastEntity != domain.TrashEntityCollections || trashStore.lastFilter.Limit != 25 || trashStore.lastFilter.Status != domain.TrashStatusEligibleFloor {
		t.Fatalf("unexpected list filter passed to store: entity=%s filter=%+v", trashStore.lastEntity, trashStore.lastFilter)
	}

	reqCleanAud := httptest.NewRequest(http.MethodPost, "/api/v1/admin/trash/cleanup", bytes.NewBufferString(`{"mode":"all","dry_run":true}`))
	reqCleanAud.Header.Set("Authorization", "Bearer auditor-token")
	rrCleanAud := httptest.NewRecorder()
	router.ServeHTTP(rrCleanAud, reqCleanAud)
	if rrCleanAud.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for auditor cleanup, got %d", rrCleanAud.Code)
	}

	// 3. Invalid entity / status rejected
	reqBadEntity := httptest.NewRequest(http.MethodGet, "/api/v1/admin/trash/users", nil)
	reqBadEntity.Header.Set("Authorization", "Bearer super-token")
	rrBadEntity := httptest.NewRecorder()
	router.ServeHTTP(rrBadEntity, reqBadEntity)
	if rrBadEntity.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for users entity, got %d", rrBadEntity.Code)
	}

	// 4. Superadmin dry-run policy cleanup calls InspectExpired
	reqDryPolicy := httptest.NewRequest(http.MethodPost, "/api/v1/admin/trash/cleanup", bytes.NewBufferString(`{"mode":"policy","dry_run":true}`))
	reqDryPolicy.Header.Set("Authorization", "Bearer super-token")
	rrDryPolicy := httptest.NewRecorder()
	router.ServeHTTP(rrDryPolicy, reqDryPolicy)
	if rrDryPolicy.Code != http.StatusOK || !retStore.inspectCalled {
		t.Fatalf("expected 200 and InspectExpired called, code=%d inspect=%v body=%s", rrDryPolicy.Code, retStore.inspectCalled, rrDryPolicy.Body.String())
	}

	// 5. Superadmin dry-run all cleanup calls InspectTrashExpired (6 tables only)
	reqDryAll := httptest.NewRequest(http.MethodPost, "/api/v1/admin/trash/cleanup", bytes.NewBufferString(`{"mode":"all","dry_run":true}`))
	reqDryAll.Header.Set("Authorization", "Bearer super-token")
	rrDryAll := httptest.NewRecorder()
	router.ServeHTTP(rrDryAll, reqDryAll)
	if rrDryAll.Code != http.StatusOK || !retStore.inspectTrashCalled {
		t.Fatalf("expected 200 and InspectTrashExpired called, code=%d inspectTrash=%v body=%s", rrDryAll.Code, retStore.inspectTrashCalled, rrDryAll.Body.String())
	}

	// 6. Superadmin execute all cleanup calls PurgeTrashBatch
	reqExecAll := httptest.NewRequest(http.MethodPost, "/api/v1/admin/trash/cleanup", bytes.NewBufferString(`{"mode":"all","dry_run":false}`))
	reqExecAll.Header.Set("Authorization", "Bearer super-token")
	rrExecAll := httptest.NewRecorder()
	router.ServeHTTP(rrExecAll, reqExecAll)
	if rrExecAll.Code != http.StatusOK || retStore.purgeTrashCounter != 1 {
		t.Fatalf("expected 200 and PurgeTrashBatch called once, code=%d counter=%d body=%s", rrExecAll.Code, retStore.purgeTrashCounter, rrExecAll.Body.String())
	}
	if retStore.purgeCalledCounter != 0 {
		t.Fatalf("expected PurgeExpiredBatch not called for mode=all, got %d", retStore.purgeCalledCounter)
	}

	// 7. Unknown field or bad mode rejected
	reqBadMode := httptest.NewRequest(http.MethodPost, "/api/v1/admin/trash/cleanup", bytes.NewBufferString(`{"mode":"force_everything"}`))
	reqBadMode.Header.Set("Authorization", "Bearer super-token")
	rrBadMode := httptest.NewRecorder()
	router.ServeHTTP(rrBadMode, reqBadMode)
	if rrBadMode.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid mode, got %d", rrBadMode.Code)
	}

	// 8. Lock conflict returns 409
	retStore.batches = []struct {
		counts   postgres.RetentionCounts
		hitLimit bool
		err      error
	}{{err: postgres.ErrCleanupAlreadyRunning}}
	reqConflict := httptest.NewRequest(http.MethodPost, "/api/v1/admin/trash/cleanup", bytes.NewBufferString(`{"mode":"all","dry_run":false}`))
	reqConflict.Header.Set("Authorization", "Bearer super-token")
	rrConflict := httptest.NewRecorder()
	router.ServeHTTP(rrConflict, reqConflict)
	if rrConflict.Code != http.StatusConflict {
		t.Fatalf("expected 409 for lock conflict, got %d: %s", rrConflict.Code, rrConflict.Body.String())
	}
}
