package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/pkg/hasher"
	"github.com/adiputera/airrest-backend/pkg/token"
	"github.com/google/uuid"
)

type stubAuthUserStore struct {
	user             *domain.User
	loginTouchCalls  int
	refreshTouchCall int
	lastLoginSet     *time.Time
	lastRefreshSet   *time.Time
	loginTouchErr    error
	refreshTouchErr  error
}

func (s *stubAuthUserStore) GetByEmail(ctx context.Context, email string) (*domain.User, error) {
	u := *s.user
	return &u, nil
}

func (s *stubAuthUserStore) GetByID(ctx context.Context, id uuid.UUID) (*domain.User, error) {
	u := *s.user
	return &u, nil
}

func (s *stubAuthUserStore) TouchLastLogin(ctx context.Context, userID uuid.UUID, at time.Time) error {
	s.loginTouchCalls++
	if s.loginTouchErr != nil {
		return s.loginTouchErr
	}
	t := at
	s.lastLoginSet = &t
	return nil
}

func (s *stubAuthUserStore) TouchLastTokenRefresh(ctx context.Context, userID uuid.UUID, at time.Time) error {
	s.refreshTouchCall++
	if s.refreshTouchErr != nil {
		return s.refreshTouchErr
	}
	t := at
	s.lastRefreshSet = &t
	return nil
}

func TestAuthServiceValidationRules(t *testing.T) {
	authService := NewAuthService(nil, nil)
	ctx := context.Background()

	t.Run("UpdateProfile requires non-empty name", func(t *testing.T) {
		_, err := authService.UpdateProfile(ctx, uuid.New(), "   ", nil)
		if err != ErrNameRequired {
			t.Fatalf("expected ErrNameRequired, got: %v", err)
		}
	})

	t.Run("ChangePassword requires minimum 8 characters", func(t *testing.T) {
		_, _, err := authService.ChangePassword(ctx, uuid.New(), "oldpassword123", "short")
		if err != ErrPasswordTooShort {
			t.Fatalf("expected ErrPasswordTooShort, got: %v", err)
		}
	})

	t.Run("SearchUsers with short or wildcard-only query returns empty list without error", func(t *testing.T) {
		for _, q := range []string{"a", "%%", "__", "%_\\"} {
			results, err := authService.SearchUsers(ctx, q)
			if err != nil {
				t.Fatalf("unexpected error on query %q: %v", q, err)
			}
			if len(results) != 0 {
				t.Fatalf("expected 0 results for query %q, got: %d", q, len(results))
			}
		}
	})

	t.Run("ResetPasswordByActor requires minimum 8 characters", func(t *testing.T) {
		actor := &domain.User{ID: uuid.New(), Role: domain.RoleSuperadmin}
		err := authService.ResetPasswordByActor(ctx, actor, uuid.New(), "short")
		if err != ErrPasswordTooShort {
			t.Fatalf("expected ErrPasswordTooShort, got: %v", err)
		}
	})
}

func TestAuthServiceTracksLoginAndRefreshTimestampsBestEffort(t *testing.T) {
	pwdHash, err := hasher.HashPassword("StrongPassword123!")
	if err != nil {
		t.Fatal(err)
	}
	userID := uuid.New()
	tm := token.NewTokenManager("test-secret-with-at-least-32-characters", 1, 7)

	t.Run("Login updates last_login_at only, and invalid password updates neither", func(t *testing.T) {
		store := &stubAuthUserStore{
			user: &domain.User{
				ID:           userID,
				Email:        "user@example.com",
				PasswordHash: pwdHash,
				Name:         "Tester",
				Role:         domain.RoleUser,
				TokenVersion: 1,
			},
		}
		svc := &AuthService{authStore: store, tokenManager: tm}

		if _, _, err := svc.Login(context.Background(), "user@example.com", "wrong-password"); !errors.Is(err, ErrInvalidCredentials) {
			t.Fatalf("expected ErrInvalidCredentials, got %v", err)
		}
		if store.loginTouchCalls != 0 || store.refreshTouchCall != 0 {
			t.Fatalf("expected zero timestamp touches on invalid password, got login=%d refresh=%d", store.loginTouchCalls, store.refreshTouchCall)
		}

		user, tokens, err := svc.Login(context.Background(), "user@example.com", "StrongPassword123!")
		if err != nil {
			t.Fatalf("unexpected login error: %v", err)
		}
		if tokens == nil || tokens.RefreshToken == "" {
			t.Fatal("expected valid token pair on login")
		}
		if store.loginTouchCalls != 1 || store.refreshTouchCall != 0 {
			t.Fatalf("expected login=1, refresh=0; got login=%d refresh=%d", store.loginTouchCalls, store.refreshTouchCall)
		}
		if user.LastLoginAt == nil || store.lastLoginSet == nil {
			t.Fatal("expected LastLoginAt to be recorded on successful login")
		}
		if user.LastTokenRefreshAt != nil {
			t.Fatalf("expected LastTokenRefreshAt to remain nil on login, got %v", user.LastTokenRefreshAt)
		}
	})

	t.Run("RefreshToken updates last_token_refresh_at only", func(t *testing.T) {
		store := &stubAuthUserStore{
			user: &domain.User{
				ID:           userID,
				Email:        "user@example.com",
				PasswordHash: pwdHash,
				Name:         "Tester",
				Role:         domain.RoleUser,
				TokenVersion: 1,
			},
		}
		svc := &AuthService{authStore: store, tokenManager: tm}

		refreshStr, _, err := tm.GenerateRefreshToken(userID, "user@example.com", string(domain.RoleUser), 1)
		if err != nil {
			t.Fatal(err)
		}

		user, tokens, err := svc.RefreshToken(context.Background(), refreshStr)
		if err != nil {
			t.Fatalf("unexpected refresh error: %v", err)
		}
		if tokens == nil || tokens.AccessToken == "" {
			t.Fatal("expected valid token pair on refresh")
		}
		if store.refreshTouchCall != 1 || store.loginTouchCalls != 0 {
			t.Fatalf("expected refresh=1, login=0; got refresh=%d login=%d", store.refreshTouchCall, store.loginTouchCalls)
		}
		if user.LastTokenRefreshAt == nil || store.lastRefreshSet == nil {
			t.Fatal("expected LastTokenRefreshAt to be recorded on successful refresh")
		}
		if user.LastLoginAt != nil {
			t.Fatalf("expected LastLoginAt to remain untouched on refresh, got %v", user.LastLoginAt)
		}
	})

	t.Run("DB errors while recording timestamps are best-effort and do not fail auth", func(t *testing.T) {
		store := &stubAuthUserStore{
			user: &domain.User{
				ID:           userID,
				Email:        "user@example.com",
				PasswordHash: pwdHash,
				Name:         "Tester",
				Role:         domain.RoleUser,
				TokenVersion: 1,
			},
			loginTouchErr:   errors.New("db write timeout"),
			refreshTouchErr: errors.New("db write timeout"),
		}
		svc := &AuthService{authStore: store, tokenManager: tm}

		user, tokens, err := svc.Login(context.Background(), "user@example.com", "StrongPassword123!")
		if err != nil || tokens == nil {
			t.Fatalf("expected best-effort login to succeed, got user=%v tokens=%v err=%v", user, tokens, err)
		}
		if user.LastLoginAt != nil {
			t.Fatalf("expected LastLoginAt to stay nil when DB write failed, got %v", user.LastLoginAt)
		}

		user, tokens, err = svc.RefreshToken(context.Background(), tokens.RefreshToken)
		if err != nil || tokens == nil {
			t.Fatalf("expected best-effort refresh to succeed, got user=%v tokens=%v err=%v", user, tokens, err)
		}
		if user.LastTokenRefreshAt != nil {
			t.Fatalf("expected LastTokenRefreshAt to stay nil when DB write failed, got %v", user.LastTokenRefreshAt)
		}
	})
}
