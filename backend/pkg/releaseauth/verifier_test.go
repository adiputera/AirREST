package releaseauth

import (
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

func generateEd25519KeyPair(t *testing.T) (ed25519.PublicKey, ed25519.PrivateKey) {
	t.Helper()
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("generate ed25519 keypair: %v", err)
	}
	return pub, priv
}

func encodeEd25519PublicPEM(t *testing.T, pub ed25519.PublicKey) string {
	t.Helper()
	der, err := x509.MarshalPKIXPublicKey(pub)
	if err != nil {
		t.Fatalf("marshal spki: %v", err)
	}
	return string(pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: der}))
}

func signToken(t *testing.T, method jwt.SigningMethod, key any, claims jwt.RegisteredClaims) string {
	t.Helper()
	tok := jwt.NewWithClaims(method, claims)
	signed, err := tok.SignedString(key)
	if err != nil {
		t.Fatalf("sign jwt: %v", err)
	}
	return signed
}

func TestStaticTokenVerifier(t *testing.T) {
	if _, err := NewStaticTokenVerifier("  "); err == nil {
		t.Fatal("expected error for empty static token")
	}
	v, err := NewStaticTokenVerifier("static-secret-value-1234567890abcdef")
	if err != nil {
		t.Fatalf("new static verifier: %v", err)
	}
	if v.Mode() != ModeStatic {
		t.Fatalf("expected mode=%q, got %q", ModeStatic, v.Mode())
	}
	res, err := v.Verify("static-secret-value-1234567890abcdef")
	if err != nil {
		t.Fatalf("expected valid static token, got %v", err)
	}
	if res.Actor != DefaultActor || res.AuthMode != AuthModeStatic {
		t.Fatalf("unexpected auth result: %+v", res)
	}
	if _, err := v.Verify("wrong"); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected ErrInvalidToken, got %v", err)
	}
	if _, err := v.Verify(""); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected ErrInvalidToken for empty token, got %v", err)
	}
}

func TestResolveMode(t *testing.T) {
	mode, warn, err := ResolveMode(Config{})
	if err != nil || mode != ModeDisabled || warn {
		t.Fatalf("expected disabled/no-warn, got mode=%q warn=%v err=%v", mode, warn, err)
	}
	mode, warn, err = ResolveMode(Config{StaticToken: "tok"})
	if err != nil || mode != ModeStatic || warn {
		t.Fatalf("expected static/no-warn, got mode=%q warn=%v err=%v", mode, warn, err)
	}
	mode, warn, err = ResolveMode(Config{StaticToken: "tok", JWTAlg: AlgHS256, JWTSecret: "sec"})
	if err != nil || mode != ModeJWT || !warn {
		t.Fatalf("expected jwt/warn when both set in auto mode, got mode=%q warn=%v err=%v", mode, warn, err)
	}
	if _, _, err := ResolveMode(Config{Mode: "invalid"}); err == nil {
		t.Fatal("expected error for invalid mode")
	}
}

func TestJWTVerifierHS256AndStrictChecks(t *testing.T) {
	now := time.Date(2026, 12, 26, 10, 0, 0, 0, time.UTC)
	secret := "release-hs256-secret-0123456789abcdef"
	v, err := NewJWTVerifier(Config{
		JWTAlg:      "hs256",
		JWTSecret:   secret,
		JWTIssuer:   DefaultIssuer,
		JWTAudience: DefaultAudience,
		JWTMaxTTL:   5 * time.Minute,
		ClockSkew:   30 * time.Second,
		NowFn:       func() time.Time { return now },
	})
	if err != nil {
		t.Fatalf("new HS256 verifier: %v", err)
	}

	validClaims := jwt.RegisteredClaims{
		Issuer:    DefaultIssuer,
		Audience:  jwt.ClaimStrings{DefaultAudience},
		Subject:   "release-bot@ci",
		IssuedAt:  jwt.NewNumericDate(now),
		ExpiresAt: jwt.NewNumericDate(now.Add(5 * time.Minute)),
	}
	validTok := signToken(t, jwt.SigningMethodHS256, []byte(secret), validClaims)
	res, err := v.Verify(validTok)
	if err != nil {
		t.Fatalf("verify valid HS256 token: %v", err)
	}
	if res.Actor != "release-bot@ci" || res.AuthMode != AuthModeJWTHS256 {
		t.Fatalf("unexpected auth result: %+v", res)
	}

	// Empty sub falls back to DefaultActor
	noSub := validClaims
	noSub.Subject = ""
	resNoSub, err := v.Verify(signToken(t, jwt.SigningMethodHS256, []byte(secret), noSub))
	if err != nil || resNoSub.Actor != DefaultActor {
		t.Fatalf("expected fallback actor %q, got %+v (err=%v)", DefaultActor, resNoSub, err)
	}

	// TTL > maxTTL must be rejected
	tooLong := validClaims
	tooLong.ExpiresAt = jwt.NewNumericDate(now.Add(5*time.Minute + time.Second))
	if _, err := v.Verify(signToken(t, jwt.SigningMethodHS256, []byte(secret), tooLong)); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected rejection for exp-iat > maxTTL, got %v", err)
	}

	// Missing iat must be rejected
	noIAT := validClaims
	noIAT.IssuedAt = nil
	if _, err := v.Verify(signToken(t, jwt.SigningMethodHS256, []byte(secret), noIAT)); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected rejection for missing iat, got %v", err)
	}

	// Wrong issuer / audience must be rejected
	wrongIss := validClaims
	wrongIss.Issuer = "other-issuer"
	if _, err := v.Verify(signToken(t, jwt.SigningMethodHS256, []byte(secret), wrongIss)); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected rejection for wrong issuer, got %v", err)
	}
	wrongAud := validClaims
	wrongAud.Audience = jwt.ClaimStrings{"other-aud"}
	if _, err := v.Verify(signToken(t, jwt.SigningMethodHS256, []byte(secret), wrongAud)); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected rejection for wrong audience, got %v", err)
	}

	// Expired past clock skew must be rejected; within skew allowed
	withinSkew := validClaims
	withinSkew.IssuedAt = jwt.NewNumericDate(now.Add(-5 * time.Minute))
	withinSkew.ExpiresAt = jwt.NewNumericDate(now.Add(-20 * time.Second))
	if _, err := v.Verify(signToken(t, jwt.SigningMethodHS256, []byte(secret), withinSkew)); err != nil {
		t.Fatalf("expected token within 30s clock skew to pass, got %v", err)
	}
	pastSkew := validClaims
	pastSkew.IssuedAt = jwt.NewNumericDate(now.Add(-6 * time.Minute))
	pastSkew.ExpiresAt = jwt.NewNumericDate(now.Add(-31 * time.Second))
	if _, err := v.Verify(signToken(t, jwt.SigningMethodHS256, []byte(secret), pastSkew)); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected token past clock skew to fail, got %v", err)
	}

	// alg: none must be rejected
	noneHeader := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"none","typ":"JWT"}`))
	nonePayload := base64.RawURLEncoding.EncodeToString([]byte(`{"iss":"airrest-release-ci","aud":"airrest-release-publisher"}`))
	if _, err := v.Verify(noneHeader + "." + nonePayload + "."); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected alg=none rejection, got %v", err)
	}

	// Algorithm mismatch (EdDSA signed token against HS256 verifier) must be rejected
	_, edPriv := generateEd25519KeyPair(t)
	edTok := signToken(t, jwt.SigningMethodEdDSA, edPriv, validClaims)
	if _, err := v.Verify(edTok); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("expected EdDSA token rejected by HS256 verifier, got %v", err)
	}
}

func TestJWTVerifierEdDSAAndKeyFormats(t *testing.T) {
	now := time.Date(2026, 12, 26, 10, 0, 0, 0, time.UTC)
	pub, priv := generateEd25519KeyPair(t)
	pemKey := encodeEd25519PublicPEM(t, pub)
	escapedPEM := strings.ReplaceAll(pemKey, "\n", `\n`)
	der, err := x509.MarshalPKIXPublicKey(pub)
	if err != nil {
		t.Fatalf("marshal spki: %v", err)
	}
	b64SPKI := base64.StdEncoding.EncodeToString(der)
	b64Raw := base64.StdEncoding.EncodeToString(pub)

	for name, encoded := range map[string]string{
		"pem":         pemKey,
		"escaped_pem": escapedPEM,
		"b64_spki":    b64SPKI,
		"b64_raw":     b64Raw,
	} {
		t.Run(name, func(t *testing.T) {
			v, err := NewJWTVerifier(Config{
				JWTAlg:       AlgEdDSA,
				JWTPublicKey: encoded,
				NowFn:        func() time.Time { return now },
			})
			if err != nil {
				t.Fatalf("new EdDSA verifier (%s): %v", name, err)
			}
			tok := signToken(t, jwt.SigningMethodEdDSA, priv, jwt.RegisteredClaims{
				Issuer:    DefaultIssuer,
				Audience:  jwt.ClaimStrings{DefaultAudience},
				Subject:   "github-actions",
				IssuedAt:  jwt.NewNumericDate(now),
				ExpiresAt: jwt.NewNumericDate(now.Add(4 * time.Minute)),
			})
			res, err := v.Verify(tok)
			if err != nil {
				t.Fatalf("verify EdDSA token (%s): %v", name, err)
			}
			if res.Actor != "github-actions" || res.AuthMode != AuthModeJWTEdDSA {
				t.Fatalf("unexpected auth result: %+v", res)
			}

			// HS256 token signed with public bytes must be rejected
			hsTok := signToken(t, jwt.SigningMethodHS256, []byte(pub), jwt.RegisteredClaims{
				Issuer:    DefaultIssuer,
				Audience:  jwt.ClaimStrings{DefaultAudience},
				IssuedAt:  jwt.NewNumericDate(now),
				ExpiresAt: jwt.NewNumericDate(now.Add(4 * time.Minute)),
			})
			if _, err := v.Verify(hsTok); !errors.Is(err, ErrInvalidToken) {
				t.Fatalf("expected HS256 token rejected by EdDSA verifier, got %v", err)
			}
		})
	}

	// Non-Ed25519 key must be rejected
	ecKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatalf("generate ecdsa key: %v", err)
	}
	ecDER, err := x509.MarshalPKIXPublicKey(&ecKey.PublicKey)
	if err != nil {
		t.Fatalf("marshal ecdsa spki: %v", err)
	}
	ecPEM := string(pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: ecDER}))
	if _, err := ParseEd25519PublicKey(ecPEM); err == nil {
		t.Fatal("expected non-Ed25519 key to be rejected")
	}
	if _, err := ParseEd25519PublicKey(base64.StdEncoding.EncodeToString([]byte("short-key"))); err == nil {
		t.Fatal("expected wrong-length raw key to be rejected")
	}
}
