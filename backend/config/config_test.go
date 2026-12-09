package config

import (
	"strings"
	"testing"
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
