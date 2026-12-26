// Generic verifier contract and mode resolution for CI release publisher authentication.
//
// @author Yusuf F. Adiputera

package releaseauth

import (
	"errors"
	"fmt"
	"strings"
	"time"
)

const (
	// ModeAuto selects JWT when JWT config is present (with a warning if static token is also set),
	// static when only StaticToken is set, or disabled otherwise.
	ModeAuto = "auto"
	// ModeStatic verifies X-Release-Token using constant-time comparison against a static secret.
	ModeStatic = "static"
	// ModeJWT verifies X-Release-Token as a short-lived signed JWT (HS256 or EdDSA).
	ModeJWT = "jwt"
	// ModeDisabled disables X-Release-Token authentication (Superadmin Bearer JWT only).
	ModeDisabled = "disabled"

	// AlgHS256 selects HMAC-SHA256 symmetric JWT verification.
	AlgHS256 = "HS256"
	// AlgEdDSA selects Ed25519 (EdDSA) asymmetric JWT verification.
	AlgEdDSA = "EdDSA"

	// AuthModeStatic is recorded in security audit metadata for static X-Release-Token auth.
	AuthModeStatic = "static"
	// AuthModeJWTHS256 is recorded in security audit metadata for HS256 JWT auth.
	AuthModeJWTHS256 = "jwt_hs256"
	// AuthModeJWTEdDSA is recorded in security audit metadata for EdDSA JWT auth.
	AuthModeJWTEdDSA = "jwt_eddsa"

	// DefaultIssuer is the default required JWT `iss` claim for release publisher tokens.
	DefaultIssuer = "airrest-release-ci"
	// DefaultAudience is the default required JWT `aud` claim for release publisher tokens.
	DefaultAudience = "airrest-release-publisher"
	// DefaultActor is the fallback actor identifier when no JWT `sub` claim is supplied.
	DefaultActor = "ci@system"
	// DefaultMaxTTL is the default maximum allowed JWT lifetime (exp - iat).
	DefaultMaxTTL = 5 * time.Minute
	// MinMaxTTL is the lower bound for configurable max JWT lifetime.
	MinMaxTTL = 60 * time.Second
	// MaxMaxTTL is the upper bound for configurable max JWT lifetime.
	MaxMaxTTL = 15 * time.Minute
	// DefaultClockSkew is the tolerated clock skew for iat/nbf/exp validation.
	DefaultClockSkew = 30 * time.Second
)

var (
	// ErrInvalidToken indicates that a presented release publisher token is missing, malformed,
	// expired, exceeds max TTL, or fails signature/claim verification.
	ErrInvalidToken = errors.New("invalid release token")
)

// AuthResult describes the verified machine identity returned by a Verifier.
type AuthResult struct {
	Actor    string
	AuthMode string
}

// Verifier validates an X-Release-Token credential presented by a release publishing client.
type Verifier interface {
	Verify(token string) (AuthResult, error)
	Mode() string
}

// Config configures release publisher authentication independently from user login JWT auth.
type Config struct {
	Mode         string
	StaticToken  string
	JWTAlg       string
	JWTSecret    string
	JWTPublicKey string
	JWTIssuer    string
	JWTAudience  string
	JWTMaxTTL    time.Duration
	ClockSkew    time.Duration
	NowFn        func() time.Time
}

// NormalizeMode trims and lowercases a publisher auth mode value.
func NormalizeMode(raw string) string {
	return strings.ToLower(strings.TrimSpace(raw))
}

// NormalizeAlg normalizes supported JWT signing algorithm names to canonical casing.
func NormalizeAlg(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "hs256":
		return AlgHS256
	case "eddsa":
		return AlgEdDSA
	default:
		return strings.TrimSpace(raw)
	}
}

func hasJWTConfig(cfg Config) bool {
	return strings.TrimSpace(cfg.JWTAlg) != "" ||
		strings.TrimSpace(cfg.JWTSecret) != "" ||
		strings.TrimSpace(cfg.JWTPublicKey) != ""
}

// ResolveMode selects the effective authentication mode and reports whether auto mode
// encountered both JWT settings and a static token (in which case JWT takes precedence).
func ResolveMode(cfg Config) (string, bool, error) {
	mode := NormalizeMode(cfg.Mode)
	if mode == "" {
		mode = ModeAuto
	}
	hasStatic := strings.TrimSpace(cfg.StaticToken) != ""
	hasJWT := hasJWTConfig(cfg)

	switch mode {
	case ModeAuto:
		if hasJWT {
			return ModeJWT, hasStatic, nil
		}
		if hasStatic {
			return ModeStatic, false, nil
		}
		return ModeDisabled, false, nil
	case ModeStatic, ModeJWT, ModeDisabled:
		return mode, false, nil
	default:
		return "", false, fmt.Errorf("invalid RELEASE_PUBLISHER_AUTH_MODE %q (expected auto, static, jwt, or disabled)", cfg.Mode)
	}
}

// Build validates cfg and constructs the active Verifier.
// Returns (nil, nil) when the resolved mode is ModeDisabled.
func Build(cfg Config) (Verifier, error) {
	mode, _, err := ResolveMode(cfg)
	if err != nil {
		return nil, err
	}
	switch mode {
	case ModeDisabled:
		return nil, nil
	case ModeStatic:
		return NewStaticTokenVerifier(cfg.StaticToken)
	case ModeJWT:
		return NewJWTVerifier(cfg)
	default:
		return nil, fmt.Errorf("unsupported release publisher auth mode %q", mode)
	}
}
