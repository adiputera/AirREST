package middleware

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/repository/postgres"
	"github.com/adiputera/airrest-backend/pkg/releaseauth"
	"github.com/adiputera/airrest-backend/pkg/token"
	"github.com/google/uuid"
)

type testUserResolver struct {
	user *domain.User
	err  error
}

func (r testUserResolver) GetUserByID(context.Context, uuid.UUID) (*domain.User, error) {
	return r.user, r.err
}

type testAuthenticator struct{ user *domain.User }

func (a testAuthenticator) Authenticate(*http.Request) (*domain.User, *AuthenticationError) {
	return a.user, nil
}

func TestPasswordAuthenticatorAndSubstitution(t *testing.T) {
	id := uuid.New()
	manager := token.NewTokenManager("test-signing-key-at-least-32-bytes-long", 1)
	valid, _, err := manager.GenerateToken(id, "tester@example.com", "superadmin", 4)
	if err != nil {
		t.Fatal(err)
	}
	user := &domain.User{ID: id, Role: domain.RoleUser, TokenVersion: 4}
	assertHandler := func(auth Authenticator, bearer string, status int, code string) {
		t.Helper()
		handler := AuthenticateWith(auth)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if got := GetUserFromContext(r.Context()); got == nil || got.Role != domain.RoleUser {
				t.Errorf("expected database user and role, got %#v", got)
			}
			w.WriteHeader(http.StatusNoContent)
		}))
		req := httptest.NewRequest(http.MethodGet, "/", nil)
		if bearer != "" {
			req.Header.Set("Authorization", bearer)
		}
		rr := httptest.NewRecorder()
		handler.ServeHTTP(rr, req)
		if rr.Code != status || (code != "" && !strings.Contains(rr.Body.String(), code)) {
			t.Errorf("status %d body %s", rr.Code, rr.Body.String())
		}
	}
	assertHandler(NewPasswordAuthenticator(manager, testUserResolver{user: user}), "Bearer "+valid, http.StatusNoContent, "")
	assertHandler(NewPasswordAuthenticator(manager, testUserResolver{user: &domain.User{ID: id, TokenVersion: 5}}), "Bearer "+valid, http.StatusUnauthorized, "SESSION_REVOKED")
	assertHandler(NewPasswordAuthenticator(manager, testUserResolver{err: postgres.ErrUserNotFound}), "Bearer "+valid, http.StatusUnauthorized, "UNAUTHORIZED")
	assertHandler(NewPasswordAuthenticator(manager, testUserResolver{err: errors.New("unavailable")}), "Bearer "+valid, http.StatusInternalServerError, "DATABASE_ERROR")
	assertHandler(NewPasswordAuthenticator(manager, testUserResolver{user: user}), "Bearer invalid", http.StatusUnauthorized, "TOKEN_EXPIRED")
	assertHandler(testAuthenticator{user: user}, "", http.StatusNoContent, "")
}

func TestRequireCapability(t *testing.T) {
	tests := []struct {
		name           string
		user           *domain.User
		cap            domain.SystemCapability
		expectedStatus int
	}{
		{
			name:           "admin allowed for users:read",
			user:           &domain.User{ID: uuid.New(), Role: domain.RoleAdmin},
			cap:            domain.CapUsersRead,
			expectedStatus: http.StatusOK,
		},
		{
			name:           "admin forbidden for users:manage_all",
			user:           &domain.User{ID: uuid.New(), Role: domain.RoleAdmin},
			cap:            domain.CapUsersManageAll,
			expectedStatus: http.StatusForbidden,
		},
		{
			name:           "admin forbidden for system:settings",
			user:           &domain.User{ID: uuid.New(), Role: domain.RoleAdmin},
			cap:            domain.CapSystemSettings,
			expectedStatus: http.StatusForbidden,
		},
		{
			name:           "access_manager allowed for users:manage_all",
			user:           &domain.User{ID: uuid.New(), Role: domain.RoleAccessManager},
			cap:            domain.CapUsersManageAll,
			expectedStatus: http.StatusOK,
		},
		{
			name:           "access_manager forbidden for system:settings",
			user:           &domain.User{ID: uuid.New(), Role: domain.RoleAccessManager},
			cap:            domain.CapSystemSettings,
			expectedStatus: http.StatusForbidden,
		},
		{
			name:           "superadmin allowed for users:manage_all",
			user:           &domain.User{ID: uuid.New(), Role: domain.RoleSuperadmin},
			cap:            domain.CapUsersManageAll,
			expectedStatus: http.StatusOK,
		},
		{
			name:           "user forbidden for users:read",
			user:           &domain.User{ID: uuid.New(), Role: domain.RoleUser},
			cap:            domain.CapUsersRead,
			expectedStatus: http.StatusForbidden,
		},
		{
			name:           "unauthenticated returns 401",
			user:           nil,
			cap:            domain.CapUsersRead,
			expectedStatus: http.StatusUnauthorized,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			handler := RequireCapability(tt.cap)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(http.StatusOK)
			}))

			req := httptest.NewRequest(http.MethodGet, "/api/v1/admin/users", nil)
			if tt.user != nil {
				ctx := context.WithValue(req.Context(), UserContextKey, tt.user)
				req = req.WithContext(ctx)
			}

			rr := httptest.NewRecorder()
			handler.ServeHTTP(rr, req)

			if rr.Code != tt.expectedStatus {
				t.Errorf("expected status %d, got %d", tt.expectedStatus, rr.Code)
			}
		})
	}
}

type stubReleaseVerifier struct {
	mode string
	res  releaseauth.AuthResult
	err  error
}

func (s stubReleaseVerifier) Mode() string { return s.mode }
func (s stubReleaseVerifier) Verify(token string) (releaseauth.AuthResult, error) {
	if s.err != nil {
		return releaseauth.AuthResult{}, s.err
	}
	if token == "valid-token" {
		return s.res, nil
	}
	return releaseauth.AuthResult{}, releaseauth.ErrInvalidToken
}

func TestRequireSuperadminOrReleaseVerifier(t *testing.T) {
	superadmin := &domain.User{ID: uuid.New(), Role: domain.RoleSuperadmin, Email: "admin@example.com"}
	verifier := stubReleaseVerifier{
		mode: releaseauth.ModeJWT,
		res:  releaseauth.AuthResult{Actor: "ci-bot", AuthMode: releaseauth.AuthModeJWTHS256},
	}

	var captured *releaseauth.AuthResult
	handler := RequireSuperadminOrReleaseVerifier(testAuthenticator{user: superadmin}, verifier)(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			captured = GetReleasePublisherAuthFromContext(r.Context())
			w.WriteHeader(http.StatusOK)
		}),
	)

	// Valid X-Release-Token attaches publisher auth context
	req := httptest.NewRequest(http.MethodPost, "/api/v1/internal/releases", nil)
	req.Header.Set("X-Release-Token", "valid-token")
	rr := httptest.NewRecorder()
	handler.ServeHTTP(rr, req)
	if rr.Code != http.StatusOK || captured == nil || captured.Actor != "ci-bot" || captured.AuthMode != releaseauth.AuthModeJWTHS256 {
		t.Fatalf("expected 200 with publisher auth metadata, got code=%d auth=%+v", rr.Code, captured)
	}

	// Invalid X-Release-Token returns 401 without falling back to Superadmin authenticator
	badReq := httptest.NewRequest(http.MethodPost, "/api/v1/internal/releases", nil)
	badReq.Header.Set("X-Release-Token", "expired-or-wrong")
	badRR := httptest.NewRecorder()
	handler.ServeHTTP(badRR, badReq)
	if badRR.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without fallback on invalid X-Release-Token, got %d", badRR.Code)
	}

	// Missing X-Release-Token falls through to Superadmin JWT
	captured = nil
	adminReq := httptest.NewRequest(http.MethodPost, "/api/v1/internal/releases", nil)
	adminRR := httptest.NewRecorder()
	handler.ServeHTTP(adminRR, adminReq)
	if adminRR.Code != http.StatusOK || captured != nil {
		t.Fatalf("expected 200 via Superadmin fallback without publisher auth metadata, got code=%d auth=%+v", adminRR.Code, captured)
	}

	// Nil verifier rejects presented X-Release-Token with 401
	disabledHandler := RequireSuperadminOrReleaseVerifier(testAuthenticator{user: superadmin}, nil)(
		http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusOK)
		}),
	)
	disReq := httptest.NewRequest(http.MethodPost, "/api/v1/internal/releases", nil)
	disReq.Header.Set("X-Release-Token", "anything")
	disRR := httptest.NewRecorder()
	disabledHandler.ServeHTTP(disRR, disReq)
	if disRR.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 when verifier disabled and X-Release-Token presented, got %d", disRR.Code)
	}
}
