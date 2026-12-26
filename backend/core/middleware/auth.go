package middleware

import (
	"context"
	"crypto/subtle"
	"errors"
	"log/slog"
	"net/http"
	"strings"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/repository/postgres"
	"github.com/adiputera/airrest-backend/pkg/releaseauth"
	"github.com/adiputera/airrest-backend/pkg/response"
	"github.com/adiputera/airrest-backend/pkg/token"
	"github.com/google/uuid"
)

type contextKey string

const (
	UserContextKey                 contextKey = "currentUser"
	ReleasePublisherAuthContextKey contextKey = "releasePublisherAuth"
)

// TokenVerifier validates an access credential. The password adapter retains JWT
// token-version checks after resolving the current user from the database.
type TokenVerifier interface {
	ValidateToken(string) (*token.CustomClaims, error)
}

type UserResolver interface {
	GetUserByID(context.Context, uuid.UUID) (*domain.User, error)
}

type AuthenticationError struct {
	Status  int
	Message string
	Code    string
}

// Authenticator may implement a different credential protocol while returning
// the application user used by the existing resource authorization checks.
type Authenticator interface {
	Authenticate(*http.Request) (*domain.User, *AuthenticationError)
}

type passwordAuthenticator struct {
	verifier TokenVerifier
	users    UserResolver
}

func NewPasswordAuthenticator(verifier TokenVerifier, users UserResolver) Authenticator {
	return &passwordAuthenticator{verifier: verifier, users: users}
}

func AuthenticateWith(authenticator Authenticator) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			user, authErr := authenticator.Authenticate(r)
			if authErr != nil {
				response.Error(w, authErr.Status, authErr.Message, authErr.Code)
				return
			}
			if user == nil {
				response.Error(w, http.StatusUnauthorized, "unauthenticated", "UNAUTHORIZED")
				return
			}
			ctx := context.WithValue(r.Context(), UserContextKey, user)
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

func (a *passwordAuthenticator) Authenticate(r *http.Request) (*domain.User, *AuthenticationError) {
	authHeader := r.Header.Get("Authorization")
	if authHeader == "" {
		return nil, &AuthenticationError{http.StatusUnauthorized, "missing authorization header", "UNAUTHORIZED"}
	}

	parts := strings.Split(authHeader, " ")
	if len(parts) != 2 || strings.ToLower(parts[0]) != "bearer" {
		return nil, &AuthenticationError{http.StatusUnauthorized, "invalid authorization header format, expected 'Bearer <token>'", "UNAUTHORIZED"}
	}

	tokenStr := parts[1]
	claims, err := a.verifier.ValidateToken(tokenStr)
	if err != nil || claims == nil {
		return nil, &AuthenticationError{http.StatusUnauthorized, "invalid or expired token", "TOKEN_EXPIRED"}
	}

	// Load user from database to ensure user still exists and hasn't changed roles
	user, err := a.users.GetUserByID(r.Context(), claims.UserID)
	if err != nil {
		slog.Error("auth middleware: failed to load user from database", "user_id", claims.UserID, "error", err)
		if errors.Is(err, postgres.ErrUserNotFound) {
			return nil, &AuthenticationError{http.StatusUnauthorized, "user account not found or deactivated", "UNAUTHORIZED"}
		}
		return nil, &AuthenticationError{http.StatusInternalServerError, "internal database error during authentication", "DATABASE_ERROR"}
	}

	if user == nil {
		return nil, &AuthenticationError{http.StatusUnauthorized, "user account not found or deactivated", "UNAUTHORIZED"}
	}
	if claims.TokenVersion == nil || *claims.TokenVersion != user.TokenVersion {
		return nil, &AuthenticationError{http.StatusUnauthorized, "session revoked; sign in again", "SESSION_REVOKED"}
	}
	return user, nil
}

// RequireCapability ensures the authenticated user holds the specified system capability.
func RequireCapability(cap domain.SystemCapability) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			user := GetUserFromContext(r.Context())
			if user == nil {
				response.Error(w, http.StatusUnauthorized, "unauthenticated", "UNAUTHORIZED")
				return
			}

			if !user.HasCapability(cap) {
				response.Error(w, http.StatusForbidden, "forbidden: insufficient system permissions", "FORBIDDEN")
				return
			}

			next.ServeHTTP(w, r)
		})
	}
}

// RequireSuperadminOrCronSecret authorizes either a matching X-Cron-Secret header
// (when configured) or an authenticated session with system settings capability.
func RequireSuperadminOrCronSecret(authenticator Authenticator, cronSecret string) func(http.Handler) http.Handler {
	return requireSuperadminOrHeaderSecret(authenticator, "X-Cron-Secret", cronSecret, "invalid cron secret")
}

// RequireSuperadminOrReleaseToken authorizes either a matching static X-Release-Token header
// (when configured) or an authenticated session with system settings capability.
func RequireSuperadminOrReleaseToken(authenticator Authenticator, releaseToken string) func(http.Handler) http.Handler {
	var verifier releaseauth.Verifier
	if strings.TrimSpace(releaseToken) != "" {
		if v, err := releaseauth.NewStaticTokenVerifier(releaseToken); err == nil {
			verifier = v
		}
	}
	return RequireSuperadminOrReleaseVerifier(authenticator, verifier)
}

// RequireSuperadminOrReleaseVerifier authorizes either a valid X-Release-Token credential verified
// by verifier (static token or short-lived HS256/EdDSA JWT) or an authenticated Superadmin session.
// When X-Release-Token is present, failures immediately return 401 without falling back to Bearer auth.
func RequireSuperadminOrReleaseVerifier(authenticator Authenticator, verifier releaseauth.Verifier) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if provided := r.Header.Get("X-Release-Token"); provided != "" {
				if verifier == nil {
					response.Error(w, http.StatusUnauthorized, "invalid release token", "UNAUTHORIZED")
					return
				}
				authResult, err := verifier.Verify(provided)
				if err != nil {
					response.Error(w, http.StatusUnauthorized, "invalid release token", "UNAUTHORIZED")
					return
				}
				ctx := context.WithValue(r.Context(), ReleasePublisherAuthContextKey, &authResult)
				next.ServeHTTP(w, r.WithContext(ctx))
				return
			}

			authenticateSuperadmin(authenticator, next, w, r)
		})
	}
}

func requireSuperadminOrHeaderSecret(authenticator Authenticator, headerName, expectedSecret, invalidMsg string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if providedSecret := r.Header.Get(headerName); providedSecret != "" {
				if expectedSecret != "" && subtle.ConstantTimeCompare([]byte(providedSecret), []byte(expectedSecret)) == 1 {
					next.ServeHTTP(w, r)
					return
				}
				response.Error(w, http.StatusUnauthorized, invalidMsg, "UNAUTHORIZED")
				return
			}

			authenticateSuperadmin(authenticator, next, w, r)
		})
	}
}

func authenticateSuperadmin(authenticator Authenticator, next http.Handler, w http.ResponseWriter, r *http.Request) {
	user, authErr := authenticator.Authenticate(r)
	if authErr != nil {
		response.Error(w, authErr.Status, authErr.Message, authErr.Code)
		return
	}
	if user == nil {
		response.Error(w, http.StatusUnauthorized, "unauthenticated", "UNAUTHORIZED")
		return
	}
	if !user.HasCapability(domain.CapSystemSettings) {
		response.Error(w, http.StatusForbidden, "forbidden: superadmin access required", "FORBIDDEN")
		return
	}

	ctx := context.WithValue(r.Context(), UserContextKey, user)
	next.ServeHTTP(w, r.WithContext(ctx))
}

// GetReleasePublisherAuthFromContext extracts verified machine publisher metadata from context.
func GetReleasePublisherAuthFromContext(ctx context.Context) *releaseauth.AuthResult {
	if val := ctx.Value(ReleasePublisherAuthContextKey); val != nil {
		if result, ok := val.(*releaseauth.AuthResult); ok {
			return result
		}
	}
	return nil
}

// GetUserFromContext extracts the *domain.User from request context
func GetUserFromContext(ctx context.Context) *domain.User {
	if val := ctx.Value(UserContextKey); val != nil {
		if user, ok := val.(*domain.User); ok {
			return user
		}
	}
	return nil
}

// GetUserIDFromContext extracts the user UUID from request context
func GetUserIDFromContext(ctx context.Context) (uuid.UUID, bool) {
	user := GetUserFromContext(ctx)
	if user == nil {
		return uuid.Nil, false
	}
	return user.ID, true
}
