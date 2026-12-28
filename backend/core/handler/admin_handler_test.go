package handler

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/middleware"
	"github.com/adiputera/airrest-backend/core/service"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

func withActorContext(req *http.Request, actor *domain.User) *http.Request {
	return req.WithContext(context.WithValue(req.Context(), middleware.UserContextKey, actor))
}

func TestAdminHandler_UpdateUser(t *testing.T) {
	authService := service.NewAuthService(nil, nil)
	adminHandler := NewAdminHandler(authService)
	superadmin := &domain.User{ID: uuid.New(), Role: domain.RoleSuperadmin}

	t.Run("Rejects invalid uuid", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPut, "/admin/users/invalid-uuid", bytes.NewBufferString(`{"name":"New Name"}`))
		rctx := chi.NewRouteContext()
		rctx.URLParams.Add("userId", "invalid-uuid")
		req = req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx))

		w := httptest.NewRecorder()
		adminHandler.UpdateUser(w, req)

		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected status 400, got %d", w.Code)
		}
	})

	t.Run("Rejects invalid JSON body", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPut, "/admin/users/00000000-0000-0000-0000-000000000001", bytes.NewBufferString(`{invalid`))
		rctx := chi.NewRouteContext()
		rctx.URLParams.Add("userId", "00000000-0000-0000-0000-000000000001")
		req = req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx))

		w := httptest.NewRecorder()
		adminHandler.UpdateUser(w, req)

		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected status 400, got %d", w.Code)
		}
	})

	t.Run("Rejects unauthenticated caller", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPut, "/admin/users/00000000-0000-0000-0000-000000000001", bytes.NewBufferString(`{"name":"New Name"}`))
		rctx := chi.NewRouteContext()
		rctx.URLParams.Add("userId", "00000000-0000-0000-0000-000000000001")
		req = req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx))

		w := httptest.NewRecorder()
		adminHandler.UpdateUser(w, req)

		if w.Code != http.StatusUnauthorized {
			t.Fatalf("expected status 401, got %d", w.Code)
		}
	})

	t.Run("Rejects empty name", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPut, "/admin/users/00000000-0000-0000-0000-000000000001", bytes.NewBufferString(`{"name":"   "}`))
		rctx := chi.NewRouteContext()
		rctx.URLParams.Add("userId", "00000000-0000-0000-0000-000000000001")
		req = withActorContext(req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx)), superadmin)

		w := httptest.NewRecorder()
		adminHandler.UpdateUser(w, req)

		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected status 400, got %d", w.Code)
		}
	})
}

func TestAdminHandler_RoleAndProvisionBoundaries(t *testing.T) {
	authService := service.NewAuthService(nil, nil)
	adminHandler := NewAdminHandler(authService)
	adminActor := &domain.User{ID: uuid.New(), Role: domain.RoleAdmin}
	superActor := &domain.User{ID: uuid.New(), Role: domain.RoleSuperadmin}

	t.Run("Admin cannot provision admin, auditor, access_manager, or superadmin", func(t *testing.T) {
		for _, role := range []string{"admin", "auditor", "access_manager", "superadmin"} {
			body := `{"email":"new@example.com","password":"StrongPassword123!","name":"New","role":"` + role + `"}`
			req := withActorContext(httptest.NewRequest(http.MethodPost, "/admin/users", bytes.NewBufferString(body)), adminActor)
			w := httptest.NewRecorder()
			adminHandler.CreateUser(w, req)
			if w.Code != http.StatusForbidden {
				t.Fatalf("expected 403 when admin provisions %s, got %d (%s)", role, w.Code, w.Body.String())
			}
		}
	})

	t.Run("Access manager cannot provision superadmin/auditor or promote another user to superadmin/auditor", func(t *testing.T) {
		uamActor := &domain.User{ID: uuid.New(), Role: domain.RoleAccessManager}
		for _, forbiddenRole := range []string{"superadmin", "auditor"} {
			body := `{"email":"sup@example.com","password":"StrongPassword123!","name":"Sup","role":"` + forbiddenRole + `"}`
			req := withActorContext(httptest.NewRequest(http.MethodPost, "/admin/users", bytes.NewBufferString(body)), uamActor)
			w := httptest.NewRecorder()
			adminHandler.CreateUser(w, req)
			if w.Code != http.StatusForbidden {
				t.Fatalf("expected 403 when access_manager provisions %s, got %d (%s)", forbiddenRole, w.Code, w.Body.String())
			}

			otherID := uuid.New()
			rctx := chi.NewRouteContext()
			rctx.URLParams.Add("userId", otherID.String())
			reqRole := withActorContext(
				httptest.NewRequest(http.MethodPut, "/admin/users/"+otherID.String()+"/role", bytes.NewBufferString(`{"role":"`+forbiddenRole+`"}`)).
					WithContext(context.WithValue(context.Background(), chi.RouteCtxKey, rctx)),
				uamActor,
			)
			w = httptest.NewRecorder()
			adminHandler.UpdateUserRole(w, reqRole)
			if w.Code != http.StatusForbidden {
				t.Fatalf("expected 403 when access_manager promotes user to %s, got %d (%s)", forbiddenRole, w.Code, w.Body.String())
			}
		}
	})

	t.Run("Minimalist admin cannot update, reset password, delete, or reactivate users", func(t *testing.T) {
		targetID := uuid.New()
		rctx := chi.NewRouteContext()
		rctx.URLParams.Add("userId", targetID.String())

		reqUpdate := withActorContext(
			httptest.NewRequest(http.MethodPut, "/admin/users/"+targetID.String(), bytes.NewBufferString(`{"name":"Renamed"}`)).
				WithContext(context.WithValue(context.Background(), chi.RouteCtxKey, rctx)),
			adminActor,
		)
		w := httptest.NewRecorder()
		adminHandler.UpdateUser(w, reqUpdate)
		if w.Code != http.StatusForbidden {
			t.Fatalf("expected 403 for admin UpdateUser, got %d", w.Code)
		}

		reqReset := withActorContext(
			httptest.NewRequest(http.MethodPut, "/admin/users/"+targetID.String()+"/password", bytes.NewBufferString(`{"password":"StrongPassword123!"}`)).
				WithContext(context.WithValue(context.Background(), chi.RouteCtxKey, rctx)),
			adminActor,
		)
		w = httptest.NewRecorder()
		adminHandler.ResetUserPassword(w, reqReset)
		if w.Code != http.StatusForbidden {
			t.Fatalf("expected 403 for admin ResetUserPassword, got %d", w.Code)
		}

		reqDel := withActorContext(
			httptest.NewRequest(http.MethodDelete, "/admin/users/"+targetID.String(), nil).
				WithContext(context.WithValue(context.Background(), chi.RouteCtxKey, rctx)),
			adminActor,
		)
		w = httptest.NewRecorder()
		adminHandler.DeleteUser(w, reqDel)
		if w.Code != http.StatusForbidden {
			t.Fatalf("expected 403 for admin DeleteUser, got %d", w.Code)
		}

		reqReact := withActorContext(
			httptest.NewRequest(http.MethodPost, "/admin/users/"+targetID.String()+"/reactivate", nil).
				WithContext(context.WithValue(context.Background(), chi.RouteCtxKey, rctx)),
			adminActor,
		)
		w = httptest.NewRecorder()
		adminHandler.ReactivateUser(w, reqReact)
		if w.Code != http.StatusForbidden {
			t.Fatalf("expected 403 for admin ReactivateUser, got %d", w.Code)
		}
	})

	t.Run("UpdateUserRole rejects invalid role, self-modification, and non-manage_all actor", func(t *testing.T) {
		targetID := uuid.New()
		rctx := chi.NewRouteContext()
		rctx.URLParams.Add("userId", targetID.String())

		reqInvalid := withActorContext(
			httptest.NewRequest(http.MethodPut, "/admin/users/"+targetID.String()+"/role", bytes.NewBufferString(`{"role":"owner"}`)).
				WithContext(context.WithValue(context.Background(), chi.RouteCtxKey, rctx)),
			superActor,
		)
		w := httptest.NewRecorder()
		adminHandler.UpdateUserRole(w, reqInvalid)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 for invalid role, got %d", w.Code)
		}

		reqAdminForbidden := withActorContext(
			httptest.NewRequest(http.MethodPut, "/admin/users/"+targetID.String()+"/role", bytes.NewBufferString(`{"role":"admin"}`)).
				WithContext(context.WithValue(context.Background(), chi.RouteCtxKey, rctx)),
			adminActor,
		)
		w = httptest.NewRecorder()
		adminHandler.UpdateUserRole(w, reqAdminForbidden)
		if w.Code != http.StatusForbidden {
			t.Fatalf("expected 403 for admin actor changing role, got %d", w.Code)
		}

		selfCtx := chi.NewRouteContext()
		selfCtx.URLParams.Add("userId", superActor.ID.String())
		reqSelf := withActorContext(
			httptest.NewRequest(http.MethodPut, "/admin/users/"+superActor.ID.String()+"/role", bytes.NewBufferString(`{"role":"user"}`)).
				WithContext(context.WithValue(context.Background(), chi.RouteCtxKey, selfCtx)),
			superActor,
		)
		w = httptest.NewRecorder()
		adminHandler.UpdateUserRole(w, reqSelf)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 for self role change, got %d", w.Code)
		}

		uamActor := &domain.User{ID: uuid.New(), Role: domain.RoleAccessManager}
		uamSelfCtx := chi.NewRouteContext()
		uamSelfCtx.URLParams.Add("userId", uamActor.ID.String())
		reqUamSelf := withActorContext(
			httptest.NewRequest(http.MethodPut, "/admin/users/"+uamActor.ID.String()+"/role", bytes.NewBufferString(`{"role":"superadmin"}`)).
				WithContext(context.WithValue(context.Background(), chi.RouteCtxKey, uamSelfCtx)),
			uamActor,
		)
		w = httptest.NewRecorder()
		adminHandler.UpdateUserRole(w, reqUamSelf)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 for access_manager self role change, got %d", w.Code)
		}
	})
}

func TestAdminHandler_ListAndReactivateValidation(t *testing.T) {
	authService := service.NewAuthService(nil, nil)
	adminHandler := NewAdminHandler(authService)
	superadmin := &domain.User{ID: uuid.New(), Role: domain.RoleSuperadmin}

	t.Run("ListUsers rejects unauthenticated caller", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/admin/users", nil)
		w := httptest.NewRecorder()
		adminHandler.ListUsers(w, req)

		if w.Code != http.StatusUnauthorized {
			t.Fatalf("expected status 401, got %d", w.Code)
		}
	})

	t.Run("ListUsers rejects invalid status filter", func(t *testing.T) {
		req := withActorContext(httptest.NewRequest(http.MethodGet, "/admin/users?status=archived", nil), superadmin)
		w := httptest.NewRecorder()
		adminHandler.ListUsers(w, req)

		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected status 400, got %d", w.Code)
		}
	})

	t.Run("ListAuditLogs rejects invalid query params and non-audit-read actors, allows auditor", func(t *testing.T) {
		uamActor := &domain.User{ID: uuid.New(), Role: domain.RoleAccessManager}
		reqForbidden := withActorContext(httptest.NewRequest(http.MethodGet, "/admin/audit-logs", nil), uamActor)
		w := httptest.NewRecorder()
		adminHandler.ListAuditLogs(w, reqForbidden)
		if w.Code != http.StatusForbidden {
			t.Fatalf("expected status 403 for access_manager on audit logs, got %d", w.Code)
		}

		auditorActor := &domain.User{ID: uuid.New(), Role: domain.RoleAuditor}
		reqAuditor := withActorContext(httptest.NewRequest(http.MethodGet, "/admin/audit-logs", nil), auditorActor)
		w = httptest.NewRecorder()
		adminHandler.ListAuditLogs(w, reqAuditor)
		if w.Code != http.StatusOK {
			t.Fatalf("expected status 200 for auditor on audit logs (nil repo returns empty list), got %d", w.Code)
		}

		reqBadActorID := withActorContext(httptest.NewRequest(http.MethodGet, "/admin/audit-logs?actor_id=bad", nil), superadmin)
		w = httptest.NewRecorder()
		adminHandler.ListAuditLogs(w, reqBadActorID)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected status 400 for invalid actor_id, got %d", w.Code)
		}

		reqBadTeamID := withActorContext(httptest.NewRequest(http.MethodGet, "/admin/audit-logs?team_id=bad", nil), superadmin)
		w = httptest.NewRecorder()
		adminHandler.ListAuditLogs(w, reqBadTeamID)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected status 400 for invalid team_id, got %d", w.Code)
		}

		reqBadProjectID := withActorContext(httptest.NewRequest(http.MethodGet, "/admin/audit-logs?project_id=bad", nil), superadmin)
		w = httptest.NewRecorder()
		adminHandler.ListAuditLogs(w, reqBadProjectID)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected status 400 for invalid project_id, got %d", w.Code)
		}

		reqBadLimit := withActorContext(httptest.NewRequest(http.MethodGet, "/admin/audit-logs?limit=500", nil), superadmin)
		w = httptest.NewRecorder()
		adminHandler.ListAuditLogs(w, reqBadLimit)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected status 400 for out-of-range limit, got %d", w.Code)
		}
	})

	t.Run("ListAuditLogFilters rejects non-audit-read actors and allows auditor and superadmin", func(t *testing.T) {
		uamActor := &domain.User{ID: uuid.New(), Role: domain.RoleAccessManager}
		reqForbidden := withActorContext(httptest.NewRequest(http.MethodGet, "/admin/audit-logs/filters", nil), uamActor)
		w := httptest.NewRecorder()
		adminHandler.ListAuditLogFilters(w, reqForbidden)
		if w.Code != http.StatusForbidden {
			t.Fatalf("expected status 403 for access_manager on audit log filters, got %d", w.Code)
		}

		for _, allowedActor := range []*domain.User{
			{ID: uuid.New(), Role: domain.RoleAuditor},
			superadmin,
		} {
			reqAllowed := withActorContext(httptest.NewRequest(http.MethodGet, "/admin/audit-logs/filters", nil), allowedActor)
			w = httptest.NewRecorder()
			adminHandler.ListAuditLogFilters(w, reqAllowed)
			if w.Code != http.StatusOK {
				t.Fatalf("expected status 200 for %s on audit log filters, got %d", allowedActor.Role, w.Code)
			}
		}
	})

	t.Run("ReactivateUser rejects unauthenticated caller", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/admin/users/00000000-0000-0000-0000-000000000001/reactivate", nil)
		rctx := chi.NewRouteContext()
		rctx.URLParams.Add("userId", "00000000-0000-0000-0000-000000000001")
		req = req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx))

		w := httptest.NewRecorder()
		adminHandler.ReactivateUser(w, req)

		if w.Code != http.StatusUnauthorized {
			t.Fatalf("expected status 401, got %d", w.Code)
		}
	})

	t.Run("GetUserMemberships enforces auth, UUID validation, and users:read capability", func(t *testing.T) {
		rctx := chi.NewRouteContext()
		rctx.URLParams.Add("userId", "00000000-0000-0000-0000-000000000001")

		reqUnauth := httptest.NewRequest(http.MethodGet, "/admin/users/00000000-0000-0000-0000-000000000001/memberships", nil).
			WithContext(context.WithValue(context.Background(), chi.RouteCtxKey, rctx))
		w := httptest.NewRecorder()
		adminHandler.GetUserMemberships(w, reqUnauth)
		if w.Code != http.StatusUnauthorized {
			t.Fatalf("expected status 401 for unauthenticated caller, got %d", w.Code)
		}

		badCtx := chi.NewRouteContext()
		badCtx.URLParams.Add("userId", "not-a-uuid")
		reqBadUUID := withActorContext(
			httptest.NewRequest(http.MethodGet, "/admin/users/not-a-uuid/memberships", nil).
				WithContext(context.WithValue(context.Background(), chi.RouteCtxKey, badCtx)),
			superadmin,
		)
		w = httptest.NewRecorder()
		adminHandler.GetUserMemberships(w, reqBadUUID)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected status 400 for invalid UUID, got %d", w.Code)
		}

		stdUser := &domain.User{ID: uuid.New(), Role: domain.RoleUser}
		reqForbidden := withActorContext(
			httptest.NewRequest(http.MethodGet, "/admin/users/00000000-0000-0000-0000-000000000001/memberships", nil).
				WithContext(context.WithValue(context.Background(), chi.RouteCtxKey, rctx)),
			stdUser,
		)
		w = httptest.NewRecorder()
		adminHandler.GetUserMemberships(w, reqForbidden)
		if w.Code != http.StatusForbidden {
			t.Fatalf("expected status 403 for user without users:read, got %d", w.Code)
		}
	})
}
