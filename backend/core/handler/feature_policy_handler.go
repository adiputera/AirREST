package handler

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/middleware"
	"github.com/adiputera/airrest-backend/core/service"
	"github.com/adiputera/airrest-backend/pkg/response"
)

type FeaturePolicyHandler struct {
	service            *service.FeaturePolicyService
	capabilityProvider domain.ServerCapabilityProvider
}

func NewFeaturePolicyHandler(service *service.FeaturePolicyService) *FeaturePolicyHandler {
	return &FeaturePolicyHandler{service: service}
}

// SetCapabilityProvider overrides the capabilities map returned in feature policy responses.
// When nil, domain.DefaultServerCapabilities() is used.
func (h *FeaturePolicyHandler) SetCapabilityProvider(provider domain.ServerCapabilityProvider) {
	if h != nil {
		h.capabilityProvider = provider
	}
}

func resolveCapabilities(provider domain.ServerCapabilityProvider) domain.FeaturePolicyCapabilities {
	if provider == nil {
		return domain.DefaultServerCapabilities()
	}
	raw := provider.Capabilities()
	caps := make(domain.FeaturePolicyCapabilities, len(raw))
	for key, enabled := range raw {
		if key == "" {
			continue
		}
		caps[key] = enabled
	}
	return caps
}

type updateSessionPolicyRequest struct {
	OfflineGraceMinutes    *int  `json:"offline_grace_minutes"`
	OfflineHardWipeHours   *int  `json:"offline_hard_wipe_hours"`
	RequireOnlineOnStartup *bool `json:"require_online_on_startup"`
}

type updateRetentionPolicyRequest struct {
	SoftDeleteDays *int `json:"soft_delete_days"`
	ReceiptDays    *int `json:"receipt_days"`
	AuditLogDays   *int `json:"audit_log_days"`
}

type updateFeaturePolicyRequest struct {
	BaseRevision int64 `json:"base_revision"`
	Flags        struct {
		CollectionMove   *bool `json:"collection.move"`
		CollectionDelete *bool `json:"collection.delete"`
		CollectionExport *bool `json:"collection.export"`
	} `json:"flags"`
	SessionPolicy   *updateSessionPolicyRequest   `json:"session_policy,omitempty"`
	RetentionPolicy *updateRetentionPolicyRequest `json:"retention_policy,omitempty"`
}

func (h *FeaturePolicyHandler) getPolicyResponse(w http.ResponseWriter, r *http.Request, includeAdminFields bool) {
	startedAt := time.Now()
	policy, err := h.service.Get(r.Context())
	if err != nil {
		slog.Error("get feature policy failed", "operation", "get_feature_policy", "duration_ms", time.Since(startedAt).Milliseconds(), "error", err)
		response.Error(w, http.StatusServiceUnavailable, "feature policy unavailable", "FEATURE_POLICY_UNAVAILABLE")
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	slog.Info("get feature policy succeeded", "operation", "get_feature_policy", "duration_ms", time.Since(startedAt).Milliseconds())
	caps := resolveCapabilities(h.capabilityProvider)
	policy.Capabilities = &caps
	if !includeAdminFields {
		policy.RetentionPolicy = nil
	}
	response.JSON(w, http.StatusOK, policy)
}

func (h *FeaturePolicyHandler) Get(w http.ResponseWriter, r *http.Request) {
	h.getPolicyResponse(w, r, false)
}

func (h *FeaturePolicyHandler) GetAdmin(w http.ResponseWriter, r *http.Request) {
	h.getPolicyResponse(w, r, true)
}

func (h *FeaturePolicyHandler) Update(w http.ResponseWriter, r *http.Request) {
	startedAt := time.Now()
	actor := middleware.GetUserFromContext(r.Context())
	if actor == nil {
		response.Error(w, http.StatusUnauthorized, "unauthenticated", "UNAUTHORIZED")
		return
	}

	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	var req updateFeaturePolicyRequest
	if err := decoder.Decode(&req); err != nil {
		response.Error(w, http.StatusBadRequest, "invalid feature policy request", "BAD_REQUEST")
		return
	}
	if req.BaseRevision < 1 || req.Flags.CollectionMove == nil || req.Flags.CollectionDelete == nil || req.Flags.CollectionExport == nil {
		response.Error(w, http.StatusBadRequest, "base_revision and all feature flags are required", "BAD_REQUEST")
		return
	}
	var sessionOverrides *domain.SessionPolicyOverrides
	if req.SessionPolicy != nil {
		if req.SessionPolicy.OfflineGraceMinutes == nil || req.SessionPolicy.OfflineHardWipeHours == nil || req.SessionPolicy.RequireOnlineOnStartup == nil {
			response.Error(w, http.StatusBadRequest, "all session_policy fields are required when session_policy is provided", "BAD_REQUEST")
			return
		}
		sessionOverrides = &domain.SessionPolicyOverrides{
			OfflineGraceMinutes:    req.SessionPolicy.OfflineGraceMinutes,
			OfflineHardWipeHours:   req.SessionPolicy.OfflineHardWipeHours,
			RequireOnlineOnStartup: req.SessionPolicy.RequireOnlineOnStartup,
		}
	}
	var retentionOverrides *domain.RetentionPolicyOverrides
	if req.RetentionPolicy != nil {
		if req.RetentionPolicy.SoftDeleteDays == nil || req.RetentionPolicy.ReceiptDays == nil || req.RetentionPolicy.AuditLogDays == nil {
			response.Error(w, http.StatusBadRequest, "all retention_policy fields are required when retention_policy is provided", "BAD_REQUEST")
			return
		}
		retentionOverrides = &domain.RetentionPolicyOverrides{
			SoftDeleteDays: req.RetentionPolicy.SoftDeleteDays,
			ReceiptDays:    req.RetentionPolicy.ReceiptDays,
			AuditLogDays:   req.RetentionPolicy.AuditLogDays,
		}
	}
	var extra any
	if err := decoder.Decode(&extra); !errors.Is(err, io.EOF) {
		response.Error(w, http.StatusBadRequest, "invalid feature policy request", "BAD_REQUEST")
		return
	}

	flags := domain.FeatureFlags{
		CollectionMove:   *req.Flags.CollectionMove,
		CollectionDelete: *req.Flags.CollectionDelete,
		CollectionExport: *req.Flags.CollectionExport,
	}
	policy, err := h.service.UpdateByActor(r.Context(), flags, sessionOverrides, retentionOverrides, req.BaseRevision, actor)
	if errors.Is(err, service.ErrFeaturePolicyConflict) {
		current, getErr := h.service.Get(r.Context())
		if getErr == nil {
			response.Conflict(w, "feature policy was changed by another administrator", current)
			return
		}
		response.Error(w, http.StatusConflict, "feature policy was changed by another administrator", "CONFLICT")
		return
	}
	if errors.Is(err, service.ErrInvalidFeaturePolicy) {
		response.Error(w, http.StatusBadRequest, err.Error(), "BAD_REQUEST")
		return
	}
	if err != nil {
		slog.Error("update feature policy failed", "operation", "update_feature_policy", "user_id", actor.ID, "duration_ms", time.Since(startedAt).Milliseconds(), "error", err)
		response.Error(w, http.StatusServiceUnavailable, "feature policy unavailable", "FEATURE_POLICY_UNAVAILABLE")
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	slog.Info("update feature policy succeeded", "operation", "update_feature_policy", "user_id", actor.ID, "revision", policy.Revision, "duration_ms", time.Since(startedAt).Milliseconds())
	response.JSON(w, http.StatusOK, policy)
}
