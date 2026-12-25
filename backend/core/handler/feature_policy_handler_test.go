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
	"github.com/adiputera/airrest-backend/core/service"
	"github.com/google/uuid"
)

type featurePolicyHandlerStore struct {
	policy *domain.FeaturePolicy
}

func (s *featurePolicyHandlerStore) Get(context.Context) (*domain.FeaturePolicy, error) {
	return s.policy, nil
}

func (s *featurePolicyHandlerStore) Update(_ context.Context, flags domain.FeatureFlags, sessionOverrides *domain.SessionPolicyOverrides, retentionOverrides *domain.RetentionPolicyOverrides, baseRevision int64, actorID uuid.UUID) (*domain.FeaturePolicy, error) {
	nextOverrides := domain.SessionPolicyOverrides{}
	nextRetention := domain.RetentionPolicyOverrides{}
	if s.policy != nil {
		nextOverrides = s.policy.SessionPolicyOverrides
		nextRetention = s.policy.RetentionPolicyOverrides
	}
	if sessionOverrides != nil {
		if sessionOverrides.OfflineGraceMinutes != nil {
			v := *sessionOverrides.OfflineGraceMinutes
			nextOverrides.OfflineGraceMinutes = &v
		}
		if sessionOverrides.OfflineHardWipeHours != nil {
			v := *sessionOverrides.OfflineHardWipeHours
			nextOverrides.OfflineHardWipeHours = &v
		}
		if sessionOverrides.RequireOnlineOnStartup != nil {
			v := *sessionOverrides.RequireOnlineOnStartup
			nextOverrides.RequireOnlineOnStartup = &v
		}
	}
	if retentionOverrides != nil {
		if retentionOverrides.SoftDeleteDays != nil {
			v := *retentionOverrides.SoftDeleteDays
			nextRetention.SoftDeleteDays = &v
		}
		if retentionOverrides.ReceiptDays != nil {
			v := *retentionOverrides.ReceiptDays
			nextRetention.ReceiptDays = &v
		}
		if retentionOverrides.AuditLogDays != nil {
			v := *retentionOverrides.AuditLogDays
			nextRetention.AuditLogDays = &v
		}
	}
	s.policy = &domain.FeaturePolicy{
		Flags:                    flags,
		SessionPolicyOverrides:   nextOverrides,
		RetentionPolicyOverrides: nextRetention,
		Revision:                 baseRevision + 1,
		UpdatedBy:                &actorID,
		UpdatedAt:                time.Now().UTC(),
	}
	return s.policy, nil
}

func TestFeaturePolicyUpdateAcceptsDisabledFlag(t *testing.T) {
	store := &featurePolicyHandlerStore{policy: &domain.FeaturePolicy{Flags: domain.DefaultFeatureFlags(), Revision: 1, UpdatedAt: time.Now().UTC()}}
	h := NewFeaturePolicyHandler(service.NewFeaturePolicyService(store))
	actor := &domain.User{ID: uuid.New(), Role: domain.RoleSuperadmin}
	req := httptest.NewRequest(http.MethodPut, "/api/v1/admin/feature-policy", bytes.NewBufferString(`{
		"base_revision": 1,
		"flags": {"collection.move": false, "collection.delete": true, "collection.export": true}
	}`))
	req = req.WithContext(context.WithValue(req.Context(), middleware.UserContextKey, actor))
	rr := httptest.NewRecorder()

	h.Update(rr, req)

	if rr.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d: %s", rr.Code, rr.Body.String())
	}
	if store.policy.Flags.CollectionMove {
		t.Fatal("collection.move should be persisted as disabled")
	}
}

func TestFeaturePolicyUpdateAcceptsSessionPolicy(t *testing.T) {
	store := &featurePolicyHandlerStore{policy: &domain.FeaturePolicy{Flags: domain.DefaultFeatureFlags(), Revision: 1, UpdatedAt: time.Now().UTC()}}
	h := NewFeaturePolicyHandler(service.NewFeaturePolicyService(store))
	actor := &domain.User{ID: uuid.New(), Role: domain.RoleSuperadmin}
	req := httptest.NewRequest(http.MethodPut, "/api/v1/admin/feature-policy", bytes.NewBufferString(`{
		"base_revision": 1,
		"flags": {"collection.move": true, "collection.delete": true, "collection.export": true},
		"session_policy": {
			"offline_grace_minutes": 0,
			"offline_hard_wipe_hours": 12,
			"require_online_on_startup": true
		}
	}`))
	req = req.WithContext(context.WithValue(req.Context(), middleware.UserContextKey, actor))
	rr := httptest.NewRecorder()

	h.Update(rr, req)

	if rr.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d: %s", rr.Code, rr.Body.String())
	}
	var payload struct {
		Success bool                 `json:"success"`
		Data    domain.FeaturePolicy `json:"data"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if payload.Data.SessionPolicy == nil ||
		payload.Data.SessionPolicy.Source != domain.PolicySourceDatabase ||
		payload.Data.SessionPolicy.OfflineGraceMinutes != 0 ||
		payload.Data.SessionPolicy.OfflineHardWipeHours != 12 ||
		payload.Data.SessionPolicy.RefreshExpirationDays != 7 ||
		!payload.Data.SessionPolicy.RequireOnlineOnStartup {
		t.Fatalf("unexpected session_policy response: %+v", payload.Data.SessionPolicy)
	}
}

func TestFeaturePolicyUpdateRejectsPartialOrInvalidSessionPolicy(t *testing.T) {
	store := &featurePolicyHandlerStore{policy: &domain.FeaturePolicy{Flags: domain.DefaultFeatureFlags(), Revision: 1, UpdatedAt: time.Now().UTC()}}
	h := NewFeaturePolicyHandler(service.NewFeaturePolicyService(store))
	actor := &domain.User{ID: uuid.New(), Role: domain.RoleSuperadmin}

	for _, body := range []string{
		`{"base_revision":1,"flags":{"collection.move":true,"collection.delete":true,"collection.export":true},"session_policy":{"offline_grace_minutes":10}}`,
		`{"base_revision":1,"flags":{"collection.move":true,"collection.delete":true,"collection.export":true},"session_policy":{"offline_grace_minutes":120,"offline_hard_wipe_hours":1,"require_online_on_startup":true}}`,
	} {
		req := httptest.NewRequest(http.MethodPut, "/api/v1/admin/feature-policy", bytes.NewBufferString(body))
		req = req.WithContext(context.WithValue(req.Context(), middleware.UserContextKey, actor))
		rr := httptest.NewRecorder()

		h.Update(rr, req)
		if rr.Code != http.StatusBadRequest {
			t.Fatalf("expected status 400 for body %s, got %d: %s", body, rr.Code, rr.Body.String())
		}
	}
}

func TestFeaturePolicyUpdateRejectsMissingFlags(t *testing.T) {
	store := &featurePolicyHandlerStore{policy: &domain.FeaturePolicy{Flags: domain.DefaultFeatureFlags(), Revision: 1, UpdatedAt: time.Now().UTC()}}
	h := NewFeaturePolicyHandler(service.NewFeaturePolicyService(store))
	actor := &domain.User{ID: uuid.New(), Role: domain.RoleSuperadmin}
	req := httptest.NewRequest(http.MethodPut, "/api/v1/admin/feature-policy", bytes.NewBufferString(`{
		"base_revision": 1,
		"flags": {"collection.move": false}
	}`))
	req = req.WithContext(context.WithValue(req.Context(), middleware.UserContextKey, actor))
	rr := httptest.NewRecorder()

	h.Update(rr, req)

	if rr.Code != http.StatusBadRequest {
		t.Fatalf("expected status 400, got %d: %s", rr.Code, rr.Body.String())
	}
	var response struct {
		Code string `json:"code"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &response); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if response.Code != "BAD_REQUEST" {
		t.Fatalf("expected BAD_REQUEST, got %q", response.Code)
	}
}

func TestFeaturePolicyGetHidesRetentionPolicyFromClientEndpoint(t *testing.T) {
	store := &featurePolicyHandlerStore{policy: &domain.FeaturePolicy{Flags: domain.DefaultFeatureFlags(), Revision: 1, UpdatedAt: time.Now().UTC()}}
	h := NewFeaturePolicyHandler(service.NewFeaturePolicyService(store))

	reqPublic := httptest.NewRequest(http.MethodGet, "/api/v1/feature-policy", nil)
	rrPublic := httptest.NewRecorder()
	h.Get(rrPublic, reqPublic)
	if rrPublic.Code != http.StatusOK {
		t.Fatalf("expected 200 public, got %d", rrPublic.Code)
	}
	var pubResp struct {
		Data domain.FeaturePolicy `json:"data"`
	}
	if err := json.Unmarshal(rrPublic.Body.Bytes(), &pubResp); err != nil {
		t.Fatalf("decode public: %v", err)
	}
	if pubResp.Data.RetentionPolicy != nil {
		t.Fatalf("expected retention_policy omitted from client endpoint, got %+v", pubResp.Data.RetentionPolicy)
	}

	reqAdmin := httptest.NewRequest(http.MethodGet, "/api/v1/admin/feature-policy", nil)
	rrAdmin := httptest.NewRecorder()
	h.GetAdmin(rrAdmin, reqAdmin)
	if rrAdmin.Code != http.StatusOK {
		t.Fatalf("expected 200 admin, got %d", rrAdmin.Code)
	}
	var adminResp struct {
		Data domain.FeaturePolicy `json:"data"`
	}
	if err := json.Unmarshal(rrAdmin.Body.Bytes(), &adminResp); err != nil {
		t.Fatalf("decode admin: %v", err)
	}
	if adminResp.Data.RetentionPolicy == nil || adminResp.Data.RetentionPolicy.SoftDeleteDays != 90 {
		t.Fatalf("expected retention_policy in admin endpoint, got %+v", adminResp.Data.RetentionPolicy)
	}
}

func TestFeaturePolicyUpdateRetentionPolicy(t *testing.T) {
	store := &featurePolicyHandlerStore{policy: &domain.FeaturePolicy{Flags: domain.DefaultFeatureFlags(), Revision: 1, UpdatedAt: time.Now().UTC()}}
	h := NewFeaturePolicyHandler(service.NewFeaturePolicyService(store))
	actor := &domain.User{ID: uuid.New(), Role: domain.RoleSuperadmin}

	// Partial retention_policy rejected
	reqBad := httptest.NewRequest(http.MethodPut, "/api/v1/admin/feature-policy", bytes.NewBufferString(`{
		"base_revision": 1,
		"flags": {"collection.move": true, "collection.delete": true, "collection.export": true},
		"retention_policy": {"soft_delete_days": 30}
	}`))
	reqBad = reqBad.WithContext(context.WithValue(reqBad.Context(), middleware.UserContextKey, actor))
	rrBad := httptest.NewRecorder()
	h.Update(rrBad, reqBad)
	if rrBad.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for partial retention_policy, got %d: %s", rrBad.Code, rrBad.Body.String())
	}

	// Full valid retention_policy accepted
	reqOK := httptest.NewRequest(http.MethodPut, "/api/v1/admin/feature-policy", bytes.NewBufferString(`{
		"base_revision": 1,
		"flags": {"collection.move": true, "collection.delete": true, "collection.export": true},
		"retention_policy": {"soft_delete_days": 45, "receipt_days": 14, "audit_log_days": 180}
	}`))
	reqOK = reqOK.WithContext(context.WithValue(reqOK.Context(), middleware.UserContextKey, actor))
	rrOK := httptest.NewRecorder()
	h.Update(rrOK, reqOK)
	if rrOK.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rrOK.Code, rrOK.Body.String())
	}
	var okResp struct {
		Data domain.FeaturePolicy `json:"data"`
	}
	if err := json.Unmarshal(rrOK.Body.Bytes(), &okResp); err != nil {
		t.Fatalf("decode ok: %v", err)
	}
	if okResp.Data.RetentionPolicy == nil ||
		okResp.Data.RetentionPolicy.Source != domain.PolicySourceDatabase ||
		okResp.Data.RetentionPolicy.SoftDeleteDays != 45 ||
		okResp.Data.RetentionPolicy.ReceiptDays != 14 ||
		okResp.Data.RetentionPolicy.AuditLogDays != 180 {
		t.Fatalf("unexpected retention_policy response: %+v", okResp.Data.RetentionPolicy)
	}
}

func TestFeaturePolicyGetSupportsCustomCapabilityProvider(t *testing.T) {
	store := &featurePolicyHandlerStore{policy: &domain.FeaturePolicy{Flags: domain.DefaultFeatureFlags(), Revision: 1, UpdatedAt: time.Now().UTC()}}
	h := NewFeaturePolicyHandler(service.NewFeaturePolicyService(store))
	shared := domain.MergeServerCapabilities(domain.DefaultServerCapabilities(), map[string]bool{
		"share": true,
		"":      true,
	})
	h.SetCapabilityProvider(domain.CapabilityFunc(func() map[string]bool {
		return shared
	}))

	reqClient := httptest.NewRequest(http.MethodGet, "/api/v1/feature-policy", nil)
	rrClient := httptest.NewRecorder()
	h.Get(rrClient, reqClient)
	if rrClient.Code != http.StatusOK {
		t.Fatalf("expected 200 client, got %d", rrClient.Code)
	}

	var clientResp struct {
		Data struct {
			Capabilities map[string]bool `json:"capabilities"`
		} `json:"data"`
	}
	if err := json.Unmarshal(rrClient.Body.Bytes(), &clientResp); err != nil {
		t.Fatalf("decode client response: %v", err)
	}
	if !clientResp.Data.Capabilities[domain.CapabilitySavedExamples] || !clientResp.Data.Capabilities["share"] {
		t.Fatalf("expected saved_examples and share capabilities, got %+v", clientResp.Data.Capabilities)
	}
	if _, exists := clientResp.Data.Capabilities[""]; exists {
		t.Fatalf("empty capability key must be omitted, got %+v", clientResp.Data.Capabilities)
	}
	if _, exists := clientResp.Data.Capabilities["unknown"]; exists {
		t.Fatalf("unexpected unknown capability key, got %+v", clientResp.Data.Capabilities)
	}

	// Ensure handler cloned the returned map before serialization.
	shared["share"] = false
	reqAdmin := httptest.NewRequest(http.MethodGet, "/api/v1/admin/feature-policy", nil)
	rrAdmin := httptest.NewRecorder()
	h.GetAdmin(rrAdmin, reqAdmin)
	if rrAdmin.Code != http.StatusOK {
		t.Fatalf("expected 200 admin, got %d", rrAdmin.Code)
	}
	var adminResp struct {
		Data struct {
			Capabilities map[string]bool `json:"capabilities"`
		} `json:"data"`
	}
	if err := json.Unmarshal(rrAdmin.Body.Bytes(), &adminResp); err != nil {
		t.Fatalf("decode admin response: %v", err)
	}
	if adminResp.Data.Capabilities["share"] {
		t.Fatalf("expected updated share=false from provider, got %+v", adminResp.Data.Capabilities)
	}

	// Nil provider falls back to default capabilities.
	h.SetCapabilityProvider(nil)
	reqFallback := httptest.NewRequest(http.MethodGet, "/api/v1/feature-policy", nil)
	rrFallback := httptest.NewRecorder()
	h.Get(rrFallback, reqFallback)
	var fallbackResp struct {
		Data struct {
			Capabilities map[string]bool `json:"capabilities"`
		} `json:"data"`
	}
	if err := json.Unmarshal(rrFallback.Body.Bytes(), &fallbackResp); err != nil {
		t.Fatalf("decode fallback response: %v", err)
	}
	if !fallbackResp.Data.Capabilities[domain.CapabilitySavedExamples] {
		t.Fatalf("expected saved_examples=true on fallback, got %+v", fallbackResp.Data.Capabilities)
	}
	if _, exists := fallbackResp.Data.Capabilities["share"]; exists {
		t.Fatalf("expected share omitted on fallback, got %+v", fallbackResp.Data.Capabilities)
	}
}
