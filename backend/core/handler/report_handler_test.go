package handler

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/middleware"
	"github.com/adiputera/airrest-backend/core/repository/postgres"
	"github.com/adiputera/airrest-backend/core/service"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

type mockReportStore struct {
	reports     map[uuid.UUID]*domain.RunReportDetail
	collections map[uuid.UUID]postgres.CollectionScopeInfo
	userNames   map[uuid.UUID]string
}

func newMockReportStore() *mockReportStore {
	return &mockReportStore{
		reports:     make(map[uuid.UUID]*domain.RunReportDetail),
		collections: make(map[uuid.UUID]postgres.CollectionScopeInfo),
		userNames:   make(map[uuid.UUID]string),
	}
}

func (m *mockReportStore) GetCollectionsScopeInfo(_ context.Context, ids []uuid.UUID) (map[uuid.UUID]postgres.CollectionScopeInfo, error) {
	out := make(map[uuid.UUID]postgres.CollectionScopeInfo, len(ids))
	for _, id := range ids {
		if info, ok := m.collections[id]; ok {
			out[id] = info
		}
	}
	return out, nil
}

func (m *mockReportStore) computeEffectiveMinRole(meta *domain.RunReportMeta) domain.ProjectRole {
	best := meta.MinRole
	if meta.SourceCollectionID != nil {
		if info, ok := m.collections[*meta.SourceCollectionID]; ok {
			best = domain.MaxProjectRole(best, info.MinRole)
		}
	}
	for _, id := range meta.ReferencedCollectionIDs {
		if info, ok := m.collections[id]; ok {
			best = domain.MaxProjectRole(best, info.MinRole)
		}
	}
	return best
}

func (m *mockReportStore) UpsertAndPrune(_ context.Context, report *domain.RunReportDetail, _ int) (*domain.RunReportMeta, bool, error) {
	for _, existing := range m.reports {
		sameScope := (report.WorkspaceID != nil && existing.WorkspaceID != nil && *report.WorkspaceID == *existing.WorkspaceID) ||
			(report.ProjectID != nil && existing.ProjectID != nil && *report.ProjectID == *existing.ProjectID)
		if sameScope && existing.ReportKind == report.ReportKind && existing.ClientReportID == report.ClientReportID {
			if existing.CreatedBy != report.CreatedBy {
				return nil, false, postgres.ErrReportConflict
			}
			meta := existing.RunReportMeta
			meta.MinRole = m.computeEffectiveMinRole(&meta)
			return &meta, false, nil
		}
	}
	cp := *report
	if cp.ID == uuid.Nil {
		cp.ID = uuid.New()
	}
	cp.CreatedAt = time.Now().UTC()
	cp.CreatedByName = m.userNames[cp.CreatedBy]
	m.reports[cp.ID] = &cp
	meta := cp.RunReportMeta
	return &meta, true, nil
}

func (m *mockReportStore) ListByScope(_ context.Context, filter postgres.ReportListFilter) ([]*domain.RunReportMeta, error) {
	out := make([]*domain.RunReportMeta, 0)
	for _, rep := range m.reports {
		if rep.ReportKind != filter.Kind {
			continue
		}
		if filter.WorkspaceID != nil && (rep.WorkspaceID == nil || *rep.WorkspaceID != *filter.WorkspaceID) {
			continue
		}
		if filter.ProjectID != nil && (rep.ProjectID == nil || *rep.ProjectID != *filter.ProjectID) {
			continue
		}
		if !filter.IncludeAll {
			if filter.Kind == domain.ReportKindChained {
				matchesChain := filter.ChainID != "" && rep.ChainID != nil && *rep.ChainID == filter.ChainID
				matchesSource := filter.SourceID != "" && rep.SourceID == filter.SourceID
				if (filter.ChainID != "" || filter.SourceID != "") && !matchesChain && !matchesSource {
					continue
				}
			} else if filter.SourceID != "" && rep.SourceID != filter.SourceID {
				continue
			}
		}
		meta := rep.RunReportMeta
		meta.MinRole = m.computeEffectiveMinRole(&meta)
		out = append(out, &meta)
	}
	return out, nil
}

func (m *mockReportStore) GetByID(_ context.Context, id uuid.UUID) (*domain.RunReportDetail, error) {
	rep, ok := m.reports[id]
	if !ok {
		return nil, postgres.ErrReportNotFound
	}
	cp := *rep
	cp.MinRole = m.computeEffectiveMinRole(&cp.RunReportMeta)
	return &cp, nil
}

func (m *mockReportStore) Delete(_ context.Context, id uuid.UUID) error {
	if _, ok := m.reports[id]; !ok {
		return postgres.ErrReportNotFound
	}
	delete(m.reports, id)
	return nil
}

type mockWorkspaceReader struct {
	workspaces map[uuid.UUID]*domain.Workspace
}

func (m *mockWorkspaceReader) GetByID(_ context.Context, id uuid.UUID) (*domain.Workspace, error) {
	ws, ok := m.workspaces[id]
	if !ok {
		return nil, postgres.ErrWorkspaceNotFound
	}
	return ws, nil
}

type mockProjectRoleResolver struct {
	roles map[string]domain.ProjectRole
}

func (m *mockProjectRoleResolver) GetEffectiveRole(_ context.Context, user *domain.User, projectID uuid.UUID) (domain.ProjectRole, error) {
	key := projectID.String() + ":" + user.ID.String()
	role, ok := m.roles[key]
	if !ok {
		return "", postgres.ErrProjectMemberNotFound
	}
	return role, nil
}

func setupReportTestRouter(maxBytes int64) (chi.Router, *mockReportStore, *mockWorkspaceReader, *mockProjectRoleResolver) {
	store := newMockReportStore()
	wsReader := &mockWorkspaceReader{workspaces: make(map[uuid.UUID]*domain.Workspace)}
	projResolver := &mockProjectRoleResolver{roles: make(map[string]domain.ProjectRole)}
	svc := service.NewReportService(store, wsReader, projResolver, 50, maxBytes)
	h := NewReportHandler(svc)

	r := chi.NewRouter()
	r.Route("/api/v1/reports", func(r chi.Router) {
		r.With(middleware.GzipJSONResponse(middleware.MaxGzipResponseBytes, middleware.MaxIdentityResponseBytes)).Get("/", h.List)
		r.With(middleware.DecodeGzipRequest(2<<20, maxBytes), middleware.RequireSingleJSONDocument).Put("/", h.Upsert)
		r.With(middleware.GzipJSONResponse(middleware.MaxGzipResponseBytes, middleware.MaxIdentityResponseBytes)).Get("/{id}", h.Get)
		r.Delete("/{id}", h.Delete)
	})
	return r, store, wsReader, projResolver
}

func execReportReq(r chi.Router, method, target string, user *domain.User, body []byte, gzipBody bool) *httptest.ResponseRecorder {
	var payload []byte
	if gzipBody && len(body) > 0 {
		var buf bytes.Buffer
		gw := gzip.NewWriter(&buf)
		_, _ = gw.Write(body)
		_ = gw.Close()
		payload = buf.Bytes()
	} else {
		payload = body
	}
	req := httptest.NewRequest(method, target, bytes.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	if gzipBody {
		req.Header.Set("Content-Encoding", "gzip")
	}
	req = req.WithContext(context.WithValue(req.Context(), middleware.UserContextKey, user))
	rr := httptest.NewRecorder()
	r.ServeHTTP(rr, req)
	return rr
}

func TestReportHandler_RBACMinRoleIdempotencyAndLimits(t *testing.T) {
	router, store, _, projResolver := setupReportTestRouter(1024)

	projID := uuid.New()
	otherProjID := uuid.New()
	openColID := uuid.New()
	secretColID := uuid.New()
	foreignColID := uuid.New()

	reader := &domain.User{ID: uuid.New(), Name: "Reader", Role: domain.RoleUser}
	contribA := &domain.User{ID: uuid.New(), Name: "ContribA", Role: domain.RoleUser}
	contribB := &domain.User{ID: uuid.New(), Name: "ContribB", Role: domain.RoleUser}
	maintainer := &domain.User{ID: uuid.New(), Name: "Maintainer", Role: domain.RoleUser}

	store.userNames[contribA.ID] = contribA.Name
	store.userNames[contribB.ID] = contribB.Name
	store.userNames[maintainer.ID] = maintainer.Name

	projResolver.roles[projID.String()+":"+reader.ID.String()] = domain.ProjectRoleReader
	projResolver.roles[projID.String()+":"+contribA.ID.String()] = domain.ProjectRoleContributor
	projResolver.roles[projID.String()+":"+contribB.ID.String()] = domain.ProjectRoleContributor
	projResolver.roles[projID.String()+":"+maintainer.ID.String()] = domain.ProjectRoleMaintainer

	store.collections[openColID] = postgres.CollectionScopeInfo{ID: openColID, ProjectID: &projID, MinRole: domain.ProjectRoleReader}
	store.collections[secretColID] = postgres.CollectionScopeInfo{ID: secretColID, ProjectID: &projID, MinRole: domain.ProjectRoleMaintainer}
	store.collections[foreignColID] = postgres.CollectionScopeInfo{ID: foreignColID, ProjectID: &otherProjID, MinRole: domain.ProjectRoleReader}

	makeSyncBody := func(clientID, kind, sourceType, sourceID string, sourceColID *uuid.UUID, status string, reportJSON string) []byte {
		reqMap := map[string]any{
			"project_id":       projID.String(),
			"client_report_id": clientID,
			"report_kind":      kind,
			"source_type":      sourceType,
			"source_id":        sourceID,
			"title":            "Smoke Run",
			"status":           status,
			"imported":         false,
			"started_at":       time.Now().UTC().Format(time.RFC3339),
			"duration_ms":      1234,
			"summary_json":     json.RawMessage(`{"totalRequests":10}`),
			"report_json":      json.RawMessage(reportJSON),
		}
		if sourceColID != nil {
			reqMap["source_collection_id"] = sourceColID.String()
		}
		b, _ := json.Marshal(reqMap)
		return b
	}

	// 1. Reader cannot upload
	rr := execReportReq(router, http.MethodPut, "/api/v1/reports", reader,
		makeSyncBody("rep-1", "performance", "collection", openColID.String(), &openColID, "completed", `{"id":"rep-1"}`), false)
	if rr.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for reader upload, got %d: %s", rr.Code, rr.Body.String())
	}

	// 2. Rejects running status
	rr = execReportReq(router, http.MethodPut, "/api/v1/reports", contribA,
		makeSyncBody("rep-running", "performance", "collection", openColID.String(), &openColID, "running", `{"id":"rep-running"}`), false)
	if rr.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for running status, got %d: %s", rr.Code, rr.Body.String())
	}

	// 3. Rejects oversize payload (maxBytes=1024)
	bigReport := `{"id":"rep-big","pad":"` + strings.Repeat("x", 1500) + `"}`
	rr = execReportReq(router, http.MethodPut, "/api/v1/reports", contribA,
		makeSyncBody("rep-big", "performance", "collection", openColID.String(), &openColID, "completed", bigReport), true)
	if rr.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413 for oversize report, got %d: %s", rr.Code, rr.Body.String())
	}

	// 4. Rejects cross-project collection reference
	rr = execReportReq(router, http.MethodPut, "/api/v1/reports", contribA,
		makeSyncBody("rep-foreign", "chained", "chain", "chain_1", nil, "completed", `{"id":"rep-foreign","steps":[{"collectionId":"`+foreignColID.String()+`"}]}`), false)
	if rr.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for foreign collection ref, got %d: %s", rr.Code, rr.Body.String())
	}

	// 5. ContribA syncs open report via gzip -> 201 Created, then idempotent replay -> 200 OK
	openBody := makeSyncBody("rep-open", "performance", "collection", openColID.String(), &openColID, "completed", `{"id":"rep-open"}`)
	rr = execReportReq(router, http.MethodPut, "/api/v1/reports", contribA, openBody, true)
	if rr.Code != http.StatusCreated {
		t.Fatalf("expected 201 on first upload, got %d: %s", rr.Code, rr.Body.String())
	}
	var createdEnv struct {
		Data domain.RunReportMeta `json:"data"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &createdEnv); err != nil {
		t.Fatal(err)
	}
	openReportID := createdEnv.Data.ID

	rr = execReportReq(router, http.MethodPut, "/api/v1/reports", contribA, openBody, true)
	if rr.Code != http.StatusOK {
		t.Fatalf("expected 200 on idempotent replay, got %d: %s", rr.Code, rr.Body.String())
	}

	// 6. ContribB with same client_report_id gets 409 Conflict
	rr = execReportReq(router, http.MethodPut, "/api/v1/reports", contribB, openBody, false)
	if rr.Code != http.StatusConflict {
		t.Fatalf("expected 409 on foreign client_report_id collision, got %d: %s", rr.Code, rr.Body.String())
	}

	// 7. Maintainer syncs chained report touching secretColID -> derived min_role = maintainer
	chainBody := makeSyncBody("rep-chain-secret", "chained", "chain", "chain_abc", nil, "failed",
		`{"id":"rep-chain-secret","steps":[{"collectionId":"`+openColID.String()+`"},{"collectionId":"`+secretColID.String()+`"}]}`)
	rr = execReportReq(router, http.MethodPut, "/api/v1/reports", maintainer, chainBody, true)
	if rr.Code != http.StatusCreated {
		t.Fatalf("expected 201 for maintainer chained upload, got %d: %s", rr.Code, rr.Body.String())
	}
	var chainEnv struct {
		Data domain.RunReportMeta `json:"data"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &chainEnv)
	if chainEnv.Data.MinRole != domain.ProjectRoleMaintainer {
		t.Fatalf("expected derived min_role maintainer, got %s", chainEnv.Data.MinRole)
	}

	// 8. ContribA cannot list or fetch maintainer-only chained report
	rr = execReportReq(router, http.MethodGet, "/api/v1/reports?project_id="+projID.String()+"&kind=chained&include_all=true", contribA, nil, false)
	if rr.Code != http.StatusOK {
		t.Fatalf("expected 200 list, got %d", rr.Code)
	}
	var listEnv struct {
		Data []domain.RunReportMeta `json:"data"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &listEnv)
	if len(listEnv.Data) != 0 {
		t.Fatalf("expected contributor not to see maintainer-only chained report, got %d items", len(listEnv.Data))
	}
	rr = execReportReq(router, http.MethodGet, "/api/v1/reports/"+chainEnv.Data.ID.String(), contribA, nil, false)
	if rr.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for contributor reading maintainer report, got %d", rr.Code)
	}

	// 9. Retroactive collection min_role upgrade protects previously synced open report
	store.collections[openColID] = postgres.CollectionScopeInfo{ID: openColID, ProjectID: &projID, MinRole: domain.ProjectRoleMaintainer}
	rr = execReportReq(router, http.MethodGet, "/api/v1/reports/"+openReportID.String(), reader, nil, false)
	if rr.Code != http.StatusForbidden {
		t.Fatalf("expected 403 after open collection min_role raised to maintainer, got %d", rr.Code)
	}
	store.collections[openColID] = postgres.CollectionScopeInfo{ID: openColID, ProjectID: &projID, MinRole: domain.ProjectRoleReader}

	// 10. Reader can view open report, cannot delete
	rr = execReportReq(router, http.MethodGet, "/api/v1/reports/"+openReportID.String(), reader, nil, false)
	if rr.Code != http.StatusOK {
		t.Fatalf("expected 200 for reader viewing open report, got %d: %s", rr.Code, rr.Body.String())
	}
	rr = execReportReq(router, http.MethodDelete, "/api/v1/reports/"+openReportID.String(), reader, nil, false)
	if rr.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for reader deleting report, got %d", rr.Code)
	}

	// 11. ContribB cannot delete ContribA's report, Maintainer can
	rr = execReportReq(router, http.MethodDelete, "/api/v1/reports/"+openReportID.String(), contribB, nil, false)
	if rr.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for contribB deleting contribA's report, got %d", rr.Code)
	}
	rr = execReportReq(router, http.MethodDelete, "/api/v1/reports/"+openReportID.String(), maintainer, nil, false)
	if rr.Code != http.StatusOK {
		t.Fatalf("expected 200 for maintainer deleting report, got %d: %s", rr.Code, rr.Body.String())
	}

	// 12. Superadmin accessing a missing/soft-deleted workspace returns 404
	superadmin := &domain.User{ID: uuid.New(), Role: domain.RoleSuperadmin}
	missingWsID := uuid.New()
	rr = execReportReq(router, http.MethodGet, "/api/v1/reports?workspace_id="+missingWsID.String()+"&kind=functional", superadmin, nil, false)
	if rr.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for superadmin listing missing/deleted workspace reports, got %d: %s", rr.Code, rr.Body.String())
	}
}
