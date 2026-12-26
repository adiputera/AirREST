// Short-lived JWT verifier (HS256 and EdDSA/Ed25519) for CI release publisher authentication.
//
// @author Yusuf F. Adiputera

package releaseauth

import (
	"crypto/ed25519"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const maxActorLen = 128

// JWTVerifier verifies short-lived HS256 or EdDSA (Ed25519) release publisher JWTs.
type JWTVerifier struct {
	alg       string
	authMode  string
	key       any
	issuer    string
	audience  string
	maxTTL    time.Duration
	clockSkew time.Duration
	nowFn     func() time.Time
}

// NewJWTVerifier validates cfg and constructs a pinned-algorithm JWTVerifier.
func NewJWTVerifier(cfg Config) (*JWTVerifier, error) {
	alg := NormalizeAlg(cfg.JWTAlg)
	if alg == "" {
		return nil, errors.New("RELEASE_PUBLISHER_JWT_ALG is required for JWT release publisher auth (HS256 or EdDSA)")
	}

	var (
		key      any
		authMode string
		err      error
	)
	switch alg {
	case AlgHS256:
		if strings.TrimSpace(cfg.JWTSecret) == "" {
			return nil, errors.New("RELEASE_PUBLISHER_JWT_SECRET is required when RELEASE_PUBLISHER_JWT_ALG=HS256")
		}
		key = []byte(cfg.JWTSecret)
		authMode = AuthModeJWTHS256
	case AlgEdDSA:
		if strings.TrimSpace(cfg.JWTPublicKey) == "" {
			return nil, errors.New("RELEASE_PUBLISHER_JWT_PUBLIC_KEY is required when RELEASE_PUBLISHER_JWT_ALG=EdDSA")
		}
		key, err = ParseEd25519PublicKey(cfg.JWTPublicKey)
		if err != nil {
			return nil, fmt.Errorf("invalid RELEASE_PUBLISHER_JWT_PUBLIC_KEY: %w", err)
		}
		authMode = AuthModeJWTEdDSA
	default:
		return nil, fmt.Errorf("unsupported RELEASE_PUBLISHER_JWT_ALG %q (expected HS256 or EdDSA)", cfg.JWTAlg)
	}

	issuer := strings.TrimSpace(cfg.JWTIssuer)
	if issuer == "" {
		issuer = DefaultIssuer
	}
	audience := strings.TrimSpace(cfg.JWTAudience)
	if audience == "" {
		audience = DefaultAudience
	}
	maxTTL := cfg.JWTMaxTTL
	if maxTTL <= 0 {
		maxTTL = DefaultMaxTTL
	}
	if maxTTL < MinMaxTTL || maxTTL > MaxMaxTTL {
		return nil, fmt.Errorf("RELEASE_PUBLISHER_JWT_MAX_TTL_SECONDS must be between %d and %d", int(MinMaxTTL.Seconds()), int(MaxMaxTTL.Seconds()))
	}
	clockSkew := cfg.ClockSkew
	if clockSkew <= 0 {
		clockSkew = DefaultClockSkew
	}
	nowFn := cfg.NowFn
	if nowFn == nil {
		nowFn = func() time.Time { return time.Now().UTC() }
	}

	return &JWTVerifier{
		alg:       alg,
		authMode:  authMode,
		key:       key,
		issuer:    issuer,
		audience:  audience,
		maxTTL:    maxTTL,
		clockSkew: clockSkew,
		nowFn:     nowFn,
	}, nil
}

// Mode returns ModeJWT.
func (v *JWTVerifier) Mode() string {
	return ModeJWT
}

// Verify parses and validates token against the pinned algorithm, claims, and max TTL.
func (v *JWTVerifier) Verify(tokenString string) (AuthResult, error) {
	if v == nil || strings.TrimSpace(tokenString) == "" {
		return AuthResult{}, ErrInvalidToken
	}

	var claims jwt.RegisteredClaims
	parsed, err := jwt.ParseWithClaims(
		tokenString,
		&claims,
		func(tok *jwt.Token) (any, error) {
			if tok.Method == nil || tok.Method.Alg() != v.alg {
				return nil, ErrInvalidToken
			}
			return v.key, nil
		},
		jwt.WithValidMethods([]string{v.alg}),
		jwt.WithIssuer(v.issuer),
		jwt.WithAudience(v.audience),
		jwt.WithExpirationRequired(),
		jwt.WithIssuedAt(),
		jwt.WithLeeway(v.clockSkew),
		jwt.WithTimeFunc(v.nowFn),
	)
	if err != nil || parsed == nil || !parsed.Valid {
		return AuthResult{}, ErrInvalidToken
	}
	if claims.IssuedAt == nil || claims.ExpiresAt == nil {
		return AuthResult{}, ErrInvalidToken
	}

	lifetime := claims.ExpiresAt.Time.Sub(claims.IssuedAt.Time)
	if lifetime <= 0 || lifetime > v.maxTTL {
		return AuthResult{}, ErrInvalidToken
	}

	actor := sanitizeActor(claims.Subject)
	if actor == "" {
		actor = DefaultActor
	}
	return AuthResult{
		Actor:    actor,
		AuthMode: v.authMode,
	}, nil
}

// ParseEd25519PublicKey accepts:
//  1. PEM-encoded SPKI public key (literal newlines or escaped `\n`)
//  2. Base64-encoded SPKI DER public key
//  3. Base64-encoded raw 32-byte Ed25519 public key (standard or URL-safe, padded or unpadded)
func ParseEd25519PublicKey(raw string) (ed25519.PublicKey, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, errors.New("public key is empty")
	}

	normalized := strings.ReplaceAll(trimmed, "\\n", "\n")
	if strings.Contains(normalized, "-----BEGIN") {
		block, _ := pem.Decode([]byte(normalized))
		if block == nil {
			return nil, errors.New("failed to decode PEM public key block")
		}
		return parseEd25519SPKI(block.Bytes)
	}

	compact := strings.Join(strings.Fields(trimmed), "")
	decoded, err := decodeFlexibleBase64(compact)
	if err != nil {
		return nil, errors.New("public key must be PEM SPKI or base64-encoded Ed25519 key")
	}
	if len(decoded) == ed25519.PublicKeySize {
		return ed25519.PublicKey(decoded), nil
	}
	return parseEd25519SPKI(decoded)
}

func parseEd25519SPKI(der []byte) (ed25519.PublicKey, error) {
	parsed, err := x509.ParsePKIXPublicKey(der)
	if err != nil {
		return nil, fmt.Errorf("failed to parse SPKI public key: %w", err)
	}
	pub, ok := parsed.(ed25519.PublicKey)
	if !ok || len(pub) != ed25519.PublicKeySize {
		return nil, errors.New("public key is not an Ed25519 key")
	}
	return pub, nil
}

func decodeFlexibleBase64(value string) ([]byte, error) {
	encodings := []*base64.Encoding{
		base64.StdEncoding,
		base64.RawStdEncoding,
		base64.URLEncoding,
		base64.RawURLEncoding,
	}
	for _, enc := range encodings {
		if b, err := enc.DecodeString(value); err == nil {
			return b, nil
		}
	}
	return nil, errors.New("invalid base64")
}

func sanitizeActor(sub string) string {
	cleaned := strings.TrimSpace(sub)
	if cleaned == "" {
		return ""
	}
	cleaned = strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f {
			return -1
		}
		return r
	}, cleaned)
	cleaned = strings.TrimSpace(cleaned)
	if len(cleaned) > maxActorLen {
		return cleaned[:maxActorLen]
	}
	return cleaned
}
