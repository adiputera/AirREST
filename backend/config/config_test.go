package config

import (
	"encoding/base64"
	"strings"
	"testing"
	"time"
)

func TestSigningKeyValidation(t *testing.T) {
	for _, secret := range []string{"", "short", strings.Repeat("a", 64), strings.Repeat("0123456789abcdef", 4), "super-secret-default-jwt-key-minimum-32-chars", "super-secret-jwt-key-change-in-production-minimum-32-chars"} {
		if ValidateJWTSecret(secret) == nil {
			t.Errorf("accepted weak/example key")
		}
	}
	if err := ValidateJWTSecret("c72f384ab68ed95f20813ac4697e5db0a4629e31bf50867c1d8ab73946f205ee"); err != nil {
		t.Fatal(err)
	}
}

func TestLoadRequiresExplicitKeyAndHasNoBootstrapDefaults(t *testing.T) {
	t.Chdir(t.TempDir())
	t.Setenv("JWT_SECRET", "")
	if _, err := Load(); err == nil {
		t.Fatal("missing key accepted")
	}
	t.Setenv("JWT_SECRET", "c72f384ab68ed95f20813ac4697e5db0a4629e31bf50867c1d8ab73946f205ee")
	t.Setenv("SUPERADMIN_EMAIL", "")
	t.Setenv("SUPERADMIN_PASSWORD", "")
	t.Setenv("DB_MAX_CONNS", "1")
	t.Setenv("DB_MIN_CONNS", "2")
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.SuperadminEmail != "" || cfg.SuperadminPassword != "" {
		t.Fatal("bootstrap defaults remain")
	}
	if cfg.DBMinConns > cfg.DBMaxConns {
		t.Fatal("invalid pool bounds")
	}
	if cfg.JWTExpirationHours != 1 {
		t.Fatalf("expected default JWTExpirationHours 1, got %d", cfg.JWTExpirationHours)
	}
	if cfg.JWTRefreshExpirationDays != 7 {
		t.Fatalf("expected default JWTRefreshExpirationDays 7, got %d", cfg.JWTRefreshExpirationDays)
	}
	if cfg.CORSAllowCredentials {
		t.Fatal("expected CORSAllowCredentials false by default without ALLOWED_ORIGINS")
	}

	t.Setenv("JWT_EXPIRATION_HOURS", "-5")
	t.Setenv("JWT_REFRESH_EXPIRATION_DAYS", "0")
	t.Setenv("ALLOWED_ORIGINS", "https://hub.example.com, https://app.example.com")
	cfgCustom, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfgCustom.JWTExpirationHours != 1 {
		t.Fatalf("expected non-positive JWTExpirationHours to fallback to 1, got %d", cfgCustom.JWTExpirationHours)
	}
	if cfgCustom.JWTRefreshExpirationDays != 7 {
		t.Fatalf("expected non-positive JWTRefreshExpirationDays to fallback to 7, got %d", cfgCustom.JWTRefreshExpirationDays)
	}
	if !cfgCustom.CORSAllowCredentials {
		t.Fatal("expected CORSAllowCredentials true when ALLOWED_ORIGINS is configured")
	}
	if len(cfgCustom.AllowedOrigins) != 2 || cfgCustom.AllowedOrigins[0] != "https://hub.example.com" || cfgCustom.AllowedOrigins[1] != "https://app.example.com" {
		t.Fatalf("unexpected AllowedOrigins: %#v", cfgCustom.AllowedOrigins)
	}
	if cfgCustom.MaxCloudReportsPerScope != 50 || cfgCustom.MaxCloudReportBytes != 4<<20 || cfgCustom.MaxCloudReportGzipBytes != 2<<20 {
		t.Fatalf("unexpected cloud report defaults: perScope=%d bytes=%d gzip=%d", cfgCustom.MaxCloudReportsPerScope, cfgCustom.MaxCloudReportBytes, cfgCustom.MaxCloudReportGzipBytes)
	}

	t.Setenv("MAX_CLOUD_REPORTS_PER_SCOPE", "120")
	t.Setenv("MAX_CLOUD_REPORT_BYTES", "1048576")
	t.Setenv("MAX_CLOUD_REPORT_GZIP_BYTES", "524288")
	cfgReports, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfgReports.MaxCloudReportsPerScope != 120 || cfgReports.MaxCloudReportBytes != 1048576 || cfgReports.MaxCloudReportGzipBytes != 524288 {
		t.Fatalf("unexpected custom cloud report config: %#v", cfgReports)
	}
	if cfgReports.RetentionDays != 90 || cfgReports.ReceiptRetentionDays != 30 || cfgReports.AuditLogRetentionDays != 365 || cfgReports.CronSecret != "" {
		t.Fatalf("unexpected retention defaults: %#v", cfgReports)
	}

	t.Setenv("RETENTION_DAYS", "120")
	t.Setenv("RECEIPT_RETENTION_DAYS", "45")
	t.Setenv("AUDIT_LOG_RETENTION_DAYS", "180")
	t.Setenv("CRON_SECRET", "short")
	if _, err := Load(); err == nil {
		t.Fatal("weak CRON_SECRET must fail Load()")
	}

	t.Setenv("CRON_SECRET", "9b4f21a8c3d7e0516a2f4b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e")
	cfgRetention, err := Load()
	if err != nil {
		t.Fatalf("unexpected error with valid CRON_SECRET: %v", err)
	}
	if cfgRetention.RetentionDays != 120 || cfgRetention.ReceiptRetentionDays != 45 || cfgRetention.AuditLogRetentionDays != 180 || cfgRetention.CronSecret == "" {
		t.Fatalf("unexpected custom retention config: %#v", cfgRetention)
	}
	if cfgRetention.SessionOfflineGraceMinutes != 60 || cfgRetention.SessionOfflineHardWipeHours != 24 || cfgRetention.SessionRequireOnlineOnStartup {
		t.Fatalf("unexpected default session policy config: %#v", cfgRetention)
	}

	t.Setenv("SESSION_OFFLINE_GRACE_MINUTES", "0")
	t.Setenv("SESSION_OFFLINE_HARD_WIPE_HOURS", "48")
	t.Setenv("SESSION_REQUIRE_ONLINE_ON_STARTUP", "true")
	cfgSession, err := Load()
	if err != nil {
		t.Fatalf("unexpected error with valid session policy config: %v", err)
	}
	if cfgSession.SessionOfflineGraceMinutes != 0 || cfgSession.SessionOfflineHardWipeHours != 48 || !cfgSession.SessionRequireOnlineOnStartup {
		t.Fatalf("unexpected custom session policy config: %#v", cfgSession)
	}

	t.Setenv("SESSION_OFFLINE_GRACE_MINUTES", "120")
	t.Setenv("SESSION_OFFLINE_HARD_WIPE_HOURS", "1")
	if _, err := Load(); err == nil {
		t.Fatal("hard wipe smaller than offline grace must fail Load()")
	}
}

func TestLoadReleaseStorageConfiguration(t *testing.T) {
	t.Chdir(t.TempDir())
	t.Setenv("JWT_SECRET", "c72f384ab68ed95f20813ac4697e5db0a4629e31bf50867c1d8ab73946f205ee")

	// Reject non-HTTPS RELEASE_STORAGE_BASE_URL outside loopback
	t.Setenv("RELEASE_STORAGE_BASE_URL", "http://storage.example.com/releases")
	if _, err := Load(); err == nil {
		t.Fatal("non-HTTPS RELEASE_STORAGE_BASE_URL outside loopback must fail Load()")
	}

	// Reject weak RELEASE_PUBLISHER_TOKEN
	t.Setenv("RELEASE_STORAGE_BASE_URL", "https://storage.example.com/releases/")
	t.Setenv("RELEASE_PUBLIC_PAGE_URL", "https://hub.example.com/")
	t.Setenv("RELEASE_PUBLISHER_TOKEN", "short")
	if _, err := Load(); err == nil {
		t.Fatal("weak RELEASE_PUBLISHER_TOKEN must fail Load()")
	}

	// Valid public provider configuration (auto-inferred from RELEASE_STORAGE_BASE_URL)
	t.Setenv("RELEASE_PUBLISHER_TOKEN", "f4e8c219a0b347d192837465afbcde0123456789abcdef0123456789abcdef12")
	cfgPublic, err := Load()
	if err != nil {
		t.Fatalf("unexpected error with valid public release config: %v", err)
	}
	if cfgPublic.ReleaseStorageBaseURL != "https://storage.example.com/releases" || cfgPublic.ReleasePublicPageURL != "https://hub.example.com" {
		t.Fatalf("unexpected normalized release URLs: storage=%q page=%q", cfgPublic.ReleaseStorageBaseURL, cfgPublic.ReleasePublicPageURL)
	}

	// Malformed Azure Blob connection string fails fast
	rawKey := base64.StdEncoding.EncodeToString([]byte("0123456789abcdef0123456789abcdef"))
	validConn := "DefaultEndpointsProtocol=https;AccountName=storagedemo;AccountKey=" + rawKey + ";EndpointSuffix=core.windows.net"
	t.Setenv("RELEASE_STORAGE_PROVIDER", "azure_blob")
	t.Setenv("RELEASE_STORAGE_CONNECTION_STRING", "AccountName=storagedemo")
	t.Setenv("RELEASE_STORAGE_BASE_URL", "")
	if _, err := Load(); err == nil || !strings.Contains(err.Error(), "release storage") {
		t.Fatalf("expected release storage error for malformed connection string, got %v", err)
	}

	// Valid azure_blob without base URL or container fails fast
	t.Setenv("RELEASE_STORAGE_CONNECTION_STRING", validConn)
	t.Setenv("RELEASE_STORAGE_CONTAINER", "")
	t.Setenv("AZURE_STORAGE_CONTAINER", "")
	if _, err := Load(); err == nil || !strings.Contains(err.Error(), "RELEASE_STORAGE_BASE_URL") {
		t.Fatalf("expected missing base URL/container error, got %v", err)
	}

	// Derives base URL from container name and parses signed URL TTL & integrity overrides
	t.Setenv("RELEASE_STORAGE_CONTAINER", "releases")
	t.Setenv("RELEASE_STORAGE_SIGNED_URL_TTL_MINUTES", "20")
	t.Setenv("RELEASE_DOWNLOAD_BASE_URL", "https://api.example.com/")
	t.Setenv("RELEASE_INTEGRITY_CHECK_ENABLED", "false")
	t.Setenv("RELEASE_INTEGRITY_CACHE_TTL_SECONDS", "120")
	t.Setenv("RELEASE_INTEGRITY_HEAD_TIMEOUT_MS", "5000")
	t.Setenv("RELEASE_INTEGRITY_FOLLOW_REDIRECTS", "true")
	t.Setenv("RELEASE_INTEGRITY_MAX_REDIRECTS", "5")
	cfgAzure, err := Load()
	if err != nil {
		t.Fatalf("expected azure_blob config to load, got %v", err)
	}
	if cfgAzure.ReleaseStorageBaseURL != "https://storagedemo.blob.core.windows.net/releases" {
		t.Fatalf("unexpected derived storage base URL: %q", cfgAzure.ReleaseStorageBaseURL)
	}
	if cfgAzure.ReleaseStorageSignedURLTTL != 20*time.Minute {
		t.Fatalf("expected 20m TTL, got %v", cfgAzure.ReleaseStorageSignedURLTTL)
	}
	if cfgAzure.ReleaseDownloadBaseURL != "https://api.example.com" {
		t.Fatalf("unexpected download base URL: %q", cfgAzure.ReleaseDownloadBaseURL)
	}
	if cfgAzure.ReleaseIntegrityCheckEnabled || cfgAzure.ReleaseIntegrityCacheTTL != 120*time.Second || cfgAzure.ReleaseIntegrityHeadTimeout != 5*time.Second {
		t.Fatalf("unexpected integrity overrides: enabled=%v ttl=%v timeout=%v", cfgAzure.ReleaseIntegrityCheckEnabled, cfgAzure.ReleaseIntegrityCacheTTL, cfgAzure.ReleaseIntegrityHeadTimeout)
	}
	if !cfgAzure.ReleaseIntegrityFollowRedirects || cfgAzure.ReleaseIntegrityMaxRedirects != 5 {
		t.Fatalf("unexpected redirect overrides: follow=%v max=%d", cfgAzure.ReleaseIntegrityFollowRedirects, cfgAzure.ReleaseIntegrityMaxRedirects)
	}

	// Custom unknown provider passes Load() so app.Options.ReleaseStorageRegistry can supply it
	t.Setenv("RELEASE_STORAGE_PROVIDER", "custom_s3")
	t.Setenv("RELEASE_STORAGE_CONNECTION_STRING", "")
	t.Setenv("RELEASE_STORAGE_BASE_URL", "https://s3.example.com/releases")
	cfgCustom, err := Load()
	if err != nil {
		t.Fatalf("expected custom provider config to defer to app registry, got %v", err)
	}
	if cfgCustom.ReleaseStorageProvider != "custom_s3" {
		t.Fatalf("expected provider custom_s3, got %q", cfgCustom.ReleaseStorageProvider)
	}
}

func TestLoadReleasePublisherJWTConfig(t *testing.T) {
	t.Chdir(t.TempDir())
	t.Setenv("DATABASE_URL", "postgres://postgres:postgres@localhost:5432/test?sslmode=disable")
	loginSecret := "c72f384ab68ed95f20813ac4697e5db0a4629e31bf50867c1d8ab73946f205ee"
	t.Setenv("JWT_SECRET", loginSecret)

	// HS256 secret must not match login JWT_SECRET
	t.Setenv("RELEASE_PUBLISHER_AUTH_MODE", "jwt")
	t.Setenv("RELEASE_PUBLISHER_JWT_ALG", "HS256")
	t.Setenv("RELEASE_PUBLISHER_JWT_SECRET", loginSecret)
	if _, err := Load(); err == nil || !strings.Contains(err.Error(), "separate from JWT_SECRET") {
		t.Fatalf("expected separation error when HS256 secret matches JWT_SECRET, got %v", err)
	}

	// Weak HS256 secret fails fast
	t.Setenv("RELEASE_PUBLISHER_JWT_SECRET", "short-secret")
	if _, err := Load(); err == nil {
		t.Fatal("expected weak RELEASE_PUBLISHER_JWT_SECRET to fail Load()")
	}

	// Valid HS256 JWT config succeeds with default issuer, audience, and 5m max TTL
	t.Setenv("RELEASE_PUBLISHER_JWT_SECRET", "a91f48cb2e7d63105948abcf0123456789fedcba9876543210abcdef01234567")
	cfgHS, err := Load()
	if err != nil {
		t.Fatalf("expected valid HS256 publisher JWT config, got %v", err)
	}
	if cfgHS.ReleasePublisherJWTAlg != "HS256" || cfgHS.ReleasePublisherJWTIssuer != "airrest-release-ci" || cfgHS.ReleasePublisherJWTAudience != "airrest-release-publisher" || cfgHS.ReleasePublisherJWTMaxTTL != 5*time.Minute {
		t.Fatalf("unexpected HS256 config defaults: %+v", cfgHS.ReleasePublisherAuthConfig())
	}

	// Auto mode prioritizes JWT over static token when both are present
	t.Setenv("RELEASE_PUBLISHER_AUTH_MODE", "auto")
	t.Setenv("RELEASE_PUBLISHER_TOKEN", "f4e8c219a0b347d192837465afbcde0123456789abcdef0123456789abcdef12")
	cfgAuto, err := Load()
	if err != nil {
		t.Fatalf("expected auto mode with both JWT and static token to succeed, got %v", err)
	}
	if cfgAuto.ReleasePublisherJWTAlg != "HS256" {
		t.Fatalf("expected JWT alg preserved in auto mode, got %q", cfgAuto.ReleasePublisherJWTAlg)
	}

	// Invalid EdDSA public key fails fast
	t.Setenv("RELEASE_PUBLISHER_AUTH_MODE", "jwt")
	t.Setenv("RELEASE_PUBLISHER_JWT_ALG", "EdDSA")
	t.Setenv("RELEASE_PUBLISHER_JWT_SECRET", "")
	t.Setenv("RELEASE_PUBLISHER_JWT_PUBLIC_KEY", "not-a-valid-key")
	if _, err := Load(); err == nil || !strings.Contains(err.Error(), "RELEASE_PUBLISHER_JWT_PUBLIC_KEY") {
		t.Fatalf("expected invalid EdDSA public key error, got %v", err)
	}

	// Disabled mode succeeds without requiring keys
	t.Setenv("RELEASE_PUBLISHER_AUTH_MODE", "disabled")
	t.Setenv("RELEASE_PUBLISHER_JWT_PUBLIC_KEY", "")
	t.Setenv("RELEASE_PUBLISHER_JWT_ALG", "")
	if _, err := Load(); err != nil {
		t.Fatalf("expected disabled mode to succeed, got %v", err)
	}
}
