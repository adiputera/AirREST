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

type mockRetentionStore struct {
	inspectCounts postgres.RetentionCounts
	inspectErr    error

	batches []struct {
		counts   postgres.RetentionCounts
		hitLimit bool
		err      error
	}
	batchCallIdx        int
	lastSoftCutoff      time.Time
	lastReceiptCutoff   time.Time
	lastAuditLogCutoff  time.Time
	lastFloorCutoff     time.Time
	lastBatchSize       int
	inspectCalled       bool
	inspectTrashCalled  bool
	purgeCalledCounter  int
	purgeTrashCounter   int
}

func (m *mockRetentionStore) InspectExpired(_ context.Context, softDeleteCutoff, receiptCutoff, auditLogCutoff time.Time) (postgres.RetentionCounts, error) {
	m.inspectCalled = true
	m.lastSoftCutoff = softDeleteCutoff
	m.lastReceiptCutoff = receiptCutoff
	m.lastAuditLogCutoff = auditLogCutoff
	return m.inspectCounts, m.inspectErr
}

func (m *mockRetentionStore) PurgeExpiredBatch(_ context.Context, softDeleteCutoff, receiptCutoff, auditLogCutoff time.Time, batchSize int) (postgres.RetentionCounts, bool, error) {
	m.purgeCalledCounter++
	m.lastSoftCutoff = softDeleteCutoff
	m.lastReceiptCutoff = receiptCutoff
	m.lastAuditLogCutoff = auditLogCutoff
	m.lastBatchSize = batchSize
	if m.batchCallIdx >= len(m.batches) {
		return postgres.RetentionCounts{}, false, nil
	}
	b := m.batches[m.batchCallIdx]
	m.batchCallIdx++
	return b.counts, b.hitLimit, b.err
}

func (m *mockRetentionStore) InspectTrashExpired(_ context.Context, floorCutoff time.Time) (postgres.RetentionCounts, error) {
	m.inspectTrashCalled = true
	m.lastFloorCutoff = floorCutoff
	return m.inspectCounts, m.inspectErr
}

func (m *mockRetentionStore) PurgeTrashBatch(_ context.Context, floorCutoff time.Time, batchSize int) (postgres.RetentionCounts, bool, error) {
	m.purgeTrashCounter++
	m.lastFloorCutoff = floorCutoff
	m.lastBatchSize = batchSize
	if m.batchCallIdx >= len(m.batches) {
		return postgres.RetentionCounts{}, false, nil
	}
	b := m.batches[m.batchCallIdx]
	m.batchCallIdx++
	return b.counts, b.hitLimit, b.err
}

type stubTokenAuthenticator struct {
	users map[string]*domain.User
}

func (a *stubTokenAuthenticator) Authenticate(r *http.Request) (*domain.User, *middleware.AuthenticationError) {
	auth := r.Header.Get("Authorization")
	if auth == "" {
		return nil, &middleware.AuthenticationError{Status: http.StatusUnauthorized, Message: "missing authorization header", Code: "UNAUTHORIZED"}
	}
	if u, ok := a.users[auth]; ok {
		return u, nil
	}
	return nil, &middleware.AuthenticationError{Status: http.StatusUnauthorized, Message: "invalid token", Code: "TOKEN_EXPIRED"}
}

func setupRetentionTestRouter(store *mockRetentionStore, cronSecret string) chi.Router {
	svc := service.NewRetentionService(store, 90, 30, 365)
	h := NewRetentionHandler(svc)
	auth := &stubTokenAuthenticator{
		users: map[string]*domain.User{
			"Bearer super-token": {ID: uuid.New(), Role: domain.RoleSuperadmin},
			"Bearer user-token":  {ID: uuid.New(), Role: domain.RoleUser},
		},
	}

	r := chi.NewRouter()
	r.Route("/api/v1/admin", func(r chi.Router) {
		r.With(middleware.RequireSuperadminOrCronSecret(auth, cronSecret)).
			Post("/retention/cleanup", h.Cleanup)
	})
	return r
}

func TestRetentionHandler_AuthAndValidation(t *testing.T) {
	const cronSecret = "9b4f21a8c3d7e0516a2f4b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e"
	store := &mockRetentionStore{}
	router := setupRetentionTestRouter(store, cronSecret)

	// 1. Missing auth -> 401
	req := httptest.NewRequest(http.MethodPost, "/api/v1/admin/retention/cleanup", nil)
	rr := httptest.NewRecorder()
	router.ServeHTTP(rr, req)
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without auth, got %d: %s", rr.Code, rr.Body.String())
	}

	// 2. Wrong X-Cron-Secret -> 401 (even if Authorization header is also attached)
	req = httptest.NewRequest(http.MethodPost, "/api/v1/admin/retention/cleanup", nil)
	req.Header.Set("X-Cron-Secret", "wrong-secret")
	req.Header.Set("Authorization", "Bearer super-token")
	rr = httptest.NewRecorder()
	router.ServeHTTP(rr, req)
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for wrong X-Cron-Secret, got %d: %s", rr.Code, rr.Body.String())
	}

	// 3. X-Cron-Secret rejected when CRON_SECRET is disabled
	routerNoCron := setupRetentionTestRouter(store, "")
	req = httptest.NewRequest(http.MethodPost, "/api/v1/admin/retention/cleanup", nil)
	req.Header.Set("X-Cron-Secret", cronSecret)
	rr = httptest.NewRecorder()
	routerNoCron.ServeHTTP(rr, req)
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 when CRON_SECRET is unset, got %d", rr.Code)
	}

	// 4. Standard user JWT -> 403
	req = httptest.NewRequest(http.MethodPost, "/api/v1/admin/retention/cleanup", nil)
	req.Header.Set("Authorization", "Bearer user-token")
	rr = httptest.NewRecorder()
	router.ServeHTTP(rr, req)
	if rr.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-superadmin, got %d: %s", rr.Code, rr.Body.String())
	}

	// 5. Malformed JSON, unknown fields, and invalid bounds -> 400
	for _, body := range []string{
		`{invalid`,
		`{"retentionDays":90}`,
		`{"retention_days":0}`,
		`{"receipt_retention_days":-5}`,
		`{"audit_log_retention_days":3651}`,
		`{"batch_size":5001}`,
	} {
		req = httptest.NewRequest(http.MethodPost, "/api/v1/admin/retention/cleanup", bytes.NewBufferString(body))
		req.Header.Set("X-Cron-Secret", cronSecret)
		rr = httptest.NewRecorder()
		router.ServeHTTP(rr, req)
		if rr.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 for body %s, got %d: %s", body, rr.Code, rr.Body.String())
		}
	}
}

func TestRetentionHandler_ExecutionModes(t *testing.T) {
	const cronSecret = "9b4f21a8c3d7e0516a2f4b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e"

	t.Run("dry run inspects without deleting via superadmin JWT", func(t *testing.T) {
		store := &mockRetentionStore{
			inspectCounts: postgres.RetentionCounts{Workspaces: 2, Collections: 5, DuplicateOperations: 11},
		}
		router := setupRetentionTestRouter(store, cronSecret)

		req := httptest.NewRequest(http.MethodPost, "/api/v1/admin/retention/cleanup", bytes.NewBufferString(`{"dry_run":true}`))
		req.Header.Set("Authorization", "Bearer super-token")
		rr := httptest.NewRecorder()
		router.ServeHTTP(rr, req)
		if rr.Code != http.StatusOK {
			t.Fatalf("expected 200 for dry_run, got %d: %s", rr.Code, rr.Body.String())
		}
		if !store.inspectCalled || store.purgeCalledCounter != 0 {
			t.Fatalf("expected inspect only, got inspect=%v purgeCalls=%d", store.inspectCalled, store.purgeCalledCounter)
		}

		var envelope struct {
			Data service.RetentionCleanupResult `json:"data"`
		}
		if err := json.Unmarshal(rr.Body.Bytes(), &envelope); err != nil {
			t.Fatal(err)
		}
		if !envelope.Data.DryRun || envelope.Data.RetentionDays != 90 || envelope.Data.ReceiptRetentionDays != 30 || envelope.Data.AuditLogRetentionDays != 365 || envelope.Data.Counts.Total() != 18 {
			t.Fatalf("unexpected dry_run result: %+v", envelope.Data)
		}
	})

	t.Run("multi-batch purge aggregates counts with empty body via X-Cron-Secret", func(t *testing.T) {
		store := &mockRetentionStore{
			batches: []struct {
				counts   postgres.RetentionCounts
				hitLimit bool
				err      error
			}{
				{
					counts:   postgres.RetentionCounts{Teams: 1, Workspaces: 3, CollectionItems: 500},
					hitLimit: true,
				},
				{
					counts:   postgres.RetentionCounts{CollectionItems: 42, DuplicateOperations: 7},
					hitLimit: false,
				},
			},
		}
		router := setupRetentionTestRouter(store, cronSecret)

		req := httptest.NewRequest(http.MethodPost, "/api/v1/admin/retention/cleanup", nil)
		req.Header.Set("X-Cron-Secret", cronSecret)
		rr := httptest.NewRecorder()
		router.ServeHTTP(rr, req)
		if rr.Code != http.StatusOK {
			t.Fatalf("expected 200 for multi-batch cleanup, got %d: %s", rr.Code, rr.Body.String())
		}

		var envelope struct {
			Data service.RetentionCleanupResult `json:"data"`
		}
		if err := json.Unmarshal(rr.Body.Bytes(), &envelope); err != nil {
			t.Fatal(err)
		}
		if envelope.Data.BatchesExecuted != 2 || envelope.Data.HasMore || envelope.Data.Counts.CollectionItems != 542 || envelope.Data.Counts.Total() != 553 {
			t.Fatalf("unexpected multi-batch result: %+v", envelope.Data)
		}
	})

	t.Run("advisory lock contention returns 409 Conflict", func(t *testing.T) {
		store := &mockRetentionStore{
			batches: []struct {
				counts   postgres.RetentionCounts
				hitLimit bool
				err      error
			}{
				{err: postgres.ErrCleanupAlreadyRunning},
			},
		}
		router := setupRetentionTestRouter(store, cronSecret)

		req := httptest.NewRequest(http.MethodPost, "/api/v1/admin/retention/cleanup", bytes.NewBufferString(`{}`))
		req.Header.Set("X-Cron-Secret", cronSecret)
		rr := httptest.NewRecorder()
		router.ServeHTTP(rr, req)
		if rr.Code != http.StatusConflict {
			t.Fatalf("expected 409 Conflict on lock contention, got %d: %s", rr.Code, rr.Body.String())
		}
	})
}
