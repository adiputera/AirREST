package azureblob

import (
	"encoding/base64"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/adiputera/airrest-backend/pkg/releasestorage"
)

func testConnectionString() string {
	rawKey := base64.StdEncoding.EncodeToString([]byte("0123456789abcdef0123456789abcdef"))
	return "DefaultEndpointsProtocol=https;AccountName=storagedemo;AccountKey=" + rawKey + ";EndpointSuffix=core.windows.net"
}

func TestRegisterAndSignDownloadURL(t *testing.T) {
	reg := releasestorage.NewRegistry()
	if err := Register(reg); err != nil {
		t.Fatalf("register azure_blob: %v", err)
	}

	provider, err := reg.Build(releasestorage.Config{
		Provider:         releasestorage.ProviderAzureBlob,
		ConnectionString: testConnectionString(),
		Container:        "releases",
		SignedURLTTL:     20 * time.Minute,
	})
	if err != nil {
		t.Fatalf("build azure_blob provider: %v", err)
	}
	if provider.Name() != releasestorage.ProviderAzureBlob || !provider.IsPrivate() {
		t.Fatalf("unexpected provider metadata: name=%q private=%v", provider.Name(), provider.IsPrivate())
	}
	if provider.BaseURL() != "https://storagedemo.blob.core.windows.net/releases" {
		t.Fatalf("unexpected derived base URL: %q", provider.BaseURL())
	}

	now := time.Date(2026, 4, 1, 12, 0, 0, 0, time.UTC)
	signed, err := provider.ResolveDownloadURL("releases/v1.25.1/AirREST Setup.exe", now)
	if err != nil {
		t.Fatalf("sign download URL: %v", err)
	}
	parsed, err := url.Parse(signed)
	if err != nil {
		t.Fatalf("parse signed URL: %v", err)
	}
	if parsed.Scheme != "https" || parsed.Host != "storagedemo.blob.core.windows.net" {
		t.Fatalf("unexpected host/scheme: %s", signed)
	}
	if !strings.Contains(parsed.EscapedPath(), "/releases/releases/v1.25.1/AirREST%20Setup.exe") {
		t.Fatalf("unexpected escaped path: %s", parsed.EscapedPath())
	}
	q := parsed.Query()
	if q.Get("sp") != "r" || q.Get("sr") != "b" || q.Get("spr") != "https" || q.Get("sv") != ServiceSASVersion {
		t.Fatalf("unexpected SAS query params: %v", q)
	}
	if q.Get("st") != now.Add(-ClockSkewBuffer).Format(time.RFC3339) {
		t.Fatalf("unexpected signed start: %q", q.Get("st"))
	}
	if q.Get("se") != now.Add(20*time.Minute).Format(time.RFC3339) {
		t.Fatalf("unexpected signed expiry: %q", q.Get("se"))
	}
	if q.Get("sig") == "" {
		t.Fatal("expected non-empty SAS signature")
	}
}

func TestParseConnectionStringValidation(t *testing.T) {
	if _, err := ParseConnectionString(""); err == nil {
		t.Fatal("expected empty connection string to fail")
	}
	if _, err := ParseConnectionString("DefaultEndpointsProtocol=http;AccountName=demo;AccountKey=AAAA"); err == nil {
		t.Fatal("expected non-HTTPS protocol to fail")
	}
	if _, err := ParseConnectionString("AccountName=demo"); err == nil {
		t.Fatal("expected missing AccountKey to fail")
	}
	if _, err := NewSigner(testConnectionString(), "https://storagedemo.blob.core.windows.net/", 5*time.Minute); err == nil {
		t.Fatal("expected missing container segment to fail")
	}
	if _, err := NewSigner(testConnectionString(), "http://storagedemo.blob.core.windows.net/releases", 5*time.Minute); err == nil {
		t.Fatal("expected non-HTTPS base URL to fail")
	}
}
