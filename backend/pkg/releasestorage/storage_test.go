package releasestorage

import (
	"errors"
	"strings"
	"testing"
	"time"
)

type stubProvider struct {
	name    string
	baseURL string
	private bool
}

func (p *stubProvider) Name() string     { return p.name }
func (p *stubProvider) BaseURL() string  { return p.baseURL }
func (p *stubProvider) IsPrivate() bool  { return p.private }
func (p *stubProvider) ResolveDownloadURL(storagePath string, _ time.Time) (string, error) {
	return JoinBaseURL(p.baseURL, storagePath)
}

func TestRegistryResolveAndCustomProvider(t *testing.T) {
	reg := NewRegistry()
	if got := ResolveProviderName(Config{}); got != ProviderNone {
		t.Fatalf("expected none, got %q", got)
	}
	if got := ResolveProviderName(Config{BaseURL: "https://cdn.example.com/releases"}); got != ProviderPublicURL {
		t.Fatalf("expected public, got %q", got)
	}
	if got := ResolveProviderName(Config{ConnectionString: "AccountName=demo"}); got != ProviderAzureBlob {
		t.Fatalf("expected azure_blob, got %q", got)
	}
	if got := ResolveProviderName(Config{Provider: "s3", BaseURL: "https://bucket.example.com"}); got != "s3" {
		t.Fatalf("expected explicit s3, got %q", got)
	}

	// Built-in public provider works out of the box
	pub, err := reg.Build(Config{Provider: ProviderPublicURL, BaseURL: "https://cdn.example.com/releases/"})
	if err != nil {
		t.Fatalf("build public provider: %v", err)
	}
	if pub.IsPrivate() || pub.Name() != ProviderPublicURL {
		t.Fatalf("unexpected public provider metadata: name=%q private=%v", pub.Name(), pub.IsPrivate())
	}
	resolved, err := pub.ResolveDownloadURL("releases/v1.2.3/AirREST Setup.exe", time.Now())
	if err != nil {
		t.Fatalf("resolve public URL: %v", err)
	}
	if resolved != "https://cdn.example.com/releases/releases/v1.2.3/AirREST%20Setup.exe" {
		t.Fatalf("unexpected public URL: %q", resolved)
	}

	// Unknown provider returns ErrUnknownProvider
	if _, err := reg.Build(Config{Provider: "missing_backend"}); !errors.Is(err, ErrUnknownProvider) {
		t.Fatalf("expected ErrUnknownProvider, got %v", err)
	}

	// Register custom provider cleanly without modifying core package
	if err := reg.Register("s3", func(cfg Config) (Provider, error) {
		return &stubProvider{name: "s3", baseURL: cfg.BaseURL, private: true}, nil
	}); err != nil {
		t.Fatalf("register custom provider: %v", err)
	}
	custom, err := reg.Build(Config{Provider: "S3", BaseURL: "https://s3.example.com/airrest"})
	if err != nil {
		t.Fatalf("build custom s3 provider: %v", err)
	}
	if custom.Name() != "s3" || !custom.IsPrivate() {
		t.Fatalf("unexpected custom provider: name=%q private=%v", custom.Name(), custom.IsPrivate())
	}
	if !SupportsIntegrityCheck(pub) {
		t.Fatalf("expected built-in public provider to support integrity checks")
	}
	if SupportsIntegrityCheck(custom) {
		t.Fatalf("expected custom provider without IntegrityCapable to skip integrity checks")
	}
	if !SupportsIntegrityCheck(&stubIntegrityProvider{stubProvider: stubProvider{name: "custom_http"}, integrity: true}) {
		t.Fatalf("expected custom provider implementing IntegrityCapable(true) to support integrity checks")
	}
	if SupportsIntegrityCheck(nil) {
		t.Fatalf("expected nil provider not to support integrity checks")
	}
}

type stubIntegrityProvider struct {
	stubProvider
	integrity bool
}

func (p *stubIntegrityProvider) SupportsIntegrityCheck() bool { return p.integrity }

func TestSanitizePathAndValidateBaseURL(t *testing.T) {
	badPaths := []string{"", "/abs", "a\\b", "a/../b", "a/./b", "a//b", "a?x=1", "a#f", "https://example.com/a", "a\x00b"}
	for _, p := range badPaths {
		if _, err := SanitizePath(p); err == nil {
			t.Errorf("expected SanitizePath(%q) to fail", p)
		}
	}
	if got, err := SanitizePath("releases/v1.0.0/app.apk"); err != nil || got != "releases/v1.0.0/app.apk" {
		t.Fatalf("unexpected SanitizePath result: %q, %v", got, err)
	}

	if _, err := ValidateBaseURL("http://cdn.example.com/releases", true); err == nil || !strings.Contains(err.Error(), "HTTPS") {
		t.Fatalf("expected non-loopback HTTP rejection, got %v", err)
	}
	if got, err := ValidateBaseURL("http://localhost:9000/releases/", true); err != nil || got != "http://localhost:9000/releases" {
		t.Fatalf("expected loopback HTTP allowed, got %q, %v", got, err)
	}
	if _, err := ValidateBaseURL("http://localhost:9000/releases", false); err == nil {
		t.Fatal("expected HTTP rejected when allowLoopbackHTTP=false")
	}
}
