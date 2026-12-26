// Constant-time static token verifier for legacy X-Release-Token authentication.
//
// @author Yusuf F. Adiputera

package releaseauth

import (
	"crypto/subtle"
	"errors"
	"strings"
)

// StaticTokenVerifier validates X-Release-Token headers against a single configured secret.
type StaticTokenVerifier struct {
	expected []byte
}

// NewStaticTokenVerifier constructs a StaticTokenVerifier for a non-empty secret.
func NewStaticTokenVerifier(secret string) (*StaticTokenVerifier, error) {
	if strings.TrimSpace(secret) == "" {
		return nil, errors.New("RELEASE_PUBLISHER_TOKEN is required when RELEASE_PUBLISHER_AUTH_MODE=static")
	}
	return &StaticTokenVerifier{expected: []byte(secret)}, nil
}

// Mode returns ModeStatic.
func (v *StaticTokenVerifier) Mode() string {
	return ModeStatic
}

// Verify compares token against the configured static secret in constant time.
func (v *StaticTokenVerifier) Verify(token string) (AuthResult, error) {
	if v == nil || len(v.expected) == 0 || token == "" {
		return AuthResult{}, ErrInvalidToken
	}
	if subtle.ConstantTimeCompare([]byte(token), v.expected) != 1 {
		return AuthResult{}, ErrInvalidToken
	}
	return AuthResult{
		Actor:    DefaultActor,
		AuthMode: AuthModeStatic,
	}, nil
}
