package config

import (
	"crypto/subtle"
	"errors"
	"fmt"
	"log/slog"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/adiputera/airrest-backend/pkg/releaseauth"
	"github.com/adiputera/airrest-backend/pkg/releasestorage"
	"github.com/adiputera/airrest-backend/pkg/releasestorage/azureblob"
	"github.com/joho/godotenv"
)

// Config holds runtime application configuration
type Config struct {
	Port                     string
	DatabaseURL              string
	JWTSecret                string
	JWTExpirationHours       int
	JWTRefreshExpirationDays int
	SuperadminEmail          string
	SuperadminPassword       string
	SuperadminName           string
	DBMaxConns               int
	DBMinConns               int
	SkipMigrations           bool
	AllowedOrigins           []string
	CORSAllowCredentials     bool
	IsServerless             bool
	MaxCloudReportsPerScope  int
	MaxCloudReportBytes      int64
	MaxCloudReportGzipBytes  int64
	RetentionDays                   int
	ReceiptRetentionDays            int
	AuditLogRetentionDays           int
	CronSecret                      string
	ReleaseStorageProvider          string
	ReleaseStorageBaseURL           string
	ReleaseStorageConnectionString  string
	ReleaseStorageContainer         string
	ReleaseStorageSignedURLTTL      time.Duration
	ReleaseIntegrityCheckEnabled    bool
	ReleaseIntegrityCacheTTL        time.Duration
	ReleaseIntegrityHeadTimeout     time.Duration
	ReleaseIntegrityFollowRedirects bool
	ReleaseIntegrityMaxRedirects    int
	ReleaseDownloadBaseURL          string
	ReleasePublicPageURL            string
	ReleasePublisherAuthMode        string
	ReleasePublisherToken           string
	ReleasePublisherJWTAlg          string
	ReleasePublisherJWTSecret       string
	ReleasePublisherJWTPublicKey    string
	ReleasePublisherJWTIssuer       string
	ReleasePublisherJWTAudience     string
	ReleasePublisherJWTMaxTTL       time.Duration
	SessionOfflineGraceMinutes      int
	SessionOfflineHardWipeHours     int
	SessionRequireOnlineOnStartup   bool
}

// Load loads environment variables into Config
func Load() (*Config, error) {
	_ = godotenv.Load() // Ignore error if .env doesn't exist

	isServerless := os.Getenv("VERCEL") != "" || os.Getenv("SERVERLESS") == "true"

	port := getEnv("PORT", "8080")
	dbURL := getEnv("DATABASE_URL", "postgres://airrest:airrest_secret_password@localhost:5432/airrest_db?sslmode=disable")
	jwtSecret := os.Getenv("JWT_SECRET")
	if err := ValidateJWTSecret(jwtSecret); err != nil {
		return nil, err
	}

	expHoursStr := getEnv("JWT_EXPIRATION_HOURS", "1")
	expHours, err := strconv.Atoi(expHoursStr)
	if err != nil || expHours <= 0 {
		expHours = 1
	}

	expRefreshDaysStr := getEnv("JWT_REFRESH_EXPIRATION_DAYS", "7")
	expRefreshDays, err := strconv.Atoi(expRefreshDaysStr)
	if err != nil || expRefreshDays <= 0 {
		expRefreshDays = 7
	}

	superEmail := os.Getenv("SUPERADMIN_EMAIL")
	superPassword := os.Getenv("SUPERADMIN_PASSWORD")
	superName := getEnv("SUPERADMIN_NAME", "Super Administrator")

	// Serverless-friendly DB connection pooling
	defaultMaxConns := 25
	defaultMinConns := 2
	if isServerless {
		defaultMaxConns = 4
		defaultMinConns = 1
	}

	maxConns := defaultMaxConns
	if val := os.Getenv("DB_MAX_CONNS"); val != "" {
		if parsed, err := strconv.Atoi(val); err == nil && parsed > 0 {
			maxConns = parsed
		}
	}

	minConns := defaultMinConns
	if val := os.Getenv("DB_MIN_CONNS"); val != "" {
		if parsed, err := strconv.Atoi(val); err == nil && parsed >= 0 {
			minConns = parsed
		}
	}

	if minConns > maxConns {
		minConns = maxConns
	}
	skipMigrations := skipMigrationsFromEnv()
	allowedOrigins := []string{"http://localhost:*", "http://127.0.0.1:*", "https://*"}
	corsAllowCredentials := false
	if rawOrigins := strings.TrimSpace(os.Getenv("ALLOWED_ORIGINS")); rawOrigins != "" {
		var parsed []string
		for _, origin := range strings.Split(rawOrigins, ",") {
			if trimmed := strings.TrimSpace(origin); trimmed != "" {
				parsed = append(parsed, trimmed)
			}
		}
		if len(parsed) > 0 {
			allowedOrigins = parsed
			corsAllowCredentials = true
		}
	}
	if credEnv := strings.TrimSpace(os.Getenv("CORS_ALLOW_CREDENTIALS")); credEnv == "true" || credEnv == "1" {
		corsAllowCredentials = true
	} else if credEnv == "false" || credEnv == "0" {
		corsAllowCredentials = false
	}

	maxCloudReportsPerScope := parseBoundedIntEnv("MAX_CLOUD_REPORTS_PER_SCOPE", 50, 1, 500)
	maxCloudReportBytes := parseBoundedInt64Env("MAX_CLOUD_REPORT_BYTES", 4<<20, 64<<10, 16<<20)
	maxCloudReportGzipBytes := parseBoundedInt64Env("MAX_CLOUD_REPORT_GZIP_BYTES", 2<<20, 32<<10, 4<<20)
	retentionDays := parseBoundedIntEnv("RETENTION_DAYS", 90, 1, 3650)
	receiptRetentionDays := parseBoundedIntEnv("RECEIPT_RETENTION_DAYS", 30, 1, 3650)
	auditLogRetentionDays := parseBoundedIntEnv("AUDIT_LOG_RETENTION_DAYS", 365, 1, 3650)
	cronSecret := os.Getenv("CRON_SECRET")
	if cronSecret != "" {
		if err := ValidateCronSecret(cronSecret); err != nil {
			return nil, err
		}
	}

	releaseStorageProvider := releasestorage.NormalizeProviderName(getEnv("RELEASE_STORAGE_PROVIDER", releasestorage.ProviderAuto))
	if releaseStorageProvider == "" {
		releaseStorageProvider = releasestorage.ProviderAuto
	}
	releaseStorageBaseURL, err := parseOptionalBaseURL("RELEASE_STORAGE_BASE_URL", "AZURE_BLOB_BASE_URL")
	if err != nil {
		return nil, err
	}
	releaseStorageConnectionString := firstNonEmptyEnv("RELEASE_STORAGE_CONNECTION_STRING", "BLOB_CONNECTION_STRING")
	releaseStorageContainer := firstNonEmptyEnv("RELEASE_STORAGE_CONTAINER", "AZURE_STORAGE_CONTAINER")
	releaseStorageTTLMinutes := parseBoundedIntEnvWithFallback(
		[]string{"RELEASE_STORAGE_SIGNED_URL_TTL_MINUTES", "RELEASE_STORAGE_SAS_TTL_MINUTES"},
		15, 1, 1440,
	)
	releaseStorageSignedURLTTL := time.Duration(releaseStorageTTLMinutes) * time.Minute
	releaseIntegrityCheckEnabled := parseBoolEnv("RELEASE_INTEGRITY_CHECK_ENABLED", true)
	releaseIntegrityCacheTTLSeconds := parseBoundedIntEnv("RELEASE_INTEGRITY_CACHE_TTL_SECONDS", 60, 0, 3600)
	releaseIntegrityCacheTTL := time.Duration(releaseIntegrityCacheTTLSeconds) * time.Second
	releaseIntegrityHeadTimeoutMS := parseBoundedIntEnv("RELEASE_INTEGRITY_HEAD_TIMEOUT_MS", 3000, 250, 30000)
	releaseIntegrityHeadTimeout := time.Duration(releaseIntegrityHeadTimeoutMS) * time.Millisecond
	releaseIntegrityFollowRedirects := parseBoolEnv("RELEASE_INTEGRITY_FOLLOW_REDIRECTS", false)
	releaseIntegrityMaxRedirects := parseBoundedIntEnv("RELEASE_INTEGRITY_MAX_REDIRECTS", 3, 1, 10)

	// Validate built-in release storage provider configuration early.
	// Custom providers injected via app.Options.ReleaseStorageRegistry bypass this check only when registered.
	if builtProvider, err := DefaultReleaseStorageRegistry().Build(releasestorage.Config{
		Provider:         releaseStorageProvider,
		BaseURL:          releaseStorageBaseURL,
		ConnectionString: releaseStorageConnectionString,
		Container:        releaseStorageContainer,
		SignedURLTTL:     releaseStorageSignedURLTTL,
	}); err != nil {
		if !errors.Is(err, releasestorage.ErrUnknownProvider) {
			return nil, fmt.Errorf("invalid release storage configuration: %w", err)
		}
	} else if builtProvider != nil {
		releaseStorageBaseURL = builtProvider.BaseURL()
	}

	releaseDownloadBaseURL, err := parseOptionalBaseURL("RELEASE_DOWNLOAD_BASE_URL")
	if err != nil {
		return nil, err
	}
	releasePublicPageURL, err := parseOptionalBaseURL("RELEASE_PUBLIC_PAGE_URL")
	if err != nil {
		return nil, err
	}
	releasePublisherAuthMode := releaseauth.NormalizeMode(getEnv("RELEASE_PUBLISHER_AUTH_MODE", releaseauth.ModeAuto))
	if releasePublisherAuthMode == "" {
		releasePublisherAuthMode = releaseauth.ModeAuto
	}
	releasePublisherToken := os.Getenv("RELEASE_PUBLISHER_TOKEN")
	if releasePublisherToken != "" {
		if err := ValidateReleasePublisherToken(releasePublisherToken); err != nil {
			return nil, err
		}
	}
	releasePublisherJWTAlg := releaseauth.NormalizeAlg(os.Getenv("RELEASE_PUBLISHER_JWT_ALG"))
	releasePublisherJWTSecret := os.Getenv("RELEASE_PUBLISHER_JWT_SECRET")
	if releasePublisherJWTSecret != "" {
		if err := ValidateReleasePublisherJWTSecret(releasePublisherJWTSecret); err != nil {
			return nil, err
		}
		if subtle.ConstantTimeCompare([]byte(releasePublisherJWTSecret), []byte(jwtSecret)) == 1 {
			return nil, errors.New("RELEASE_PUBLISHER_JWT_SECRET must be separate from JWT_SECRET")
		}
	}
	releasePublisherJWTPublicKey := strings.TrimSpace(os.Getenv("RELEASE_PUBLISHER_JWT_PUBLIC_KEY"))
	releasePublisherJWTIssuer := getEnv("RELEASE_PUBLISHER_JWT_ISSUER", releaseauth.DefaultIssuer)
	releasePublisherJWTAudience := getEnv("RELEASE_PUBLISHER_JWT_AUDIENCE", releaseauth.DefaultAudience)
	releasePublisherJWTMaxTTLSeconds := parseBoundedIntEnv(
		"RELEASE_PUBLISHER_JWT_MAX_TTL_SECONDS",
		int(releaseauth.DefaultMaxTTL.Seconds()),
		int(releaseauth.MinMaxTTL.Seconds()),
		int(releaseauth.MaxMaxTTL.Seconds()),
	)
	releasePublisherJWTMaxTTL := time.Duration(releasePublisherJWTMaxTTLSeconds) * time.Second

	publisherAuthCfg := releaseauth.Config{
		Mode:         releasePublisherAuthMode,
		StaticToken:  releasePublisherToken,
		JWTAlg:       releasePublisherJWTAlg,
		JWTSecret:    releasePublisherJWTSecret,
		JWTPublicKey: releasePublisherJWTPublicKey,
		JWTIssuer:    releasePublisherJWTIssuer,
		JWTAudience:  releasePublisherJWTAudience,
		JWTMaxTTL:    releasePublisherJWTMaxTTL,
	}
	if _, ambiguous, err := releaseauth.ResolveMode(publisherAuthCfg); err != nil {
		return nil, err
	} else if ambiguous {
		slog.Warn("both release publisher JWT settings and RELEASE_PUBLISHER_TOKEN are configured in auto mode; prioritizing JWT verification")
	}
	if _, err := releaseauth.Build(publisherAuthCfg); err != nil {
		return nil, err
	}

	sessionOfflineGraceMinutes := parseBoundedIntEnv("SESSION_OFFLINE_GRACE_MINUTES", 60, 0, 43200)
	sessionOfflineHardWipeHours := parseBoundedIntEnv("SESSION_OFFLINE_HARD_WIPE_HOURS", 24, 0, 720)
	sessionRequireOnlineOnStartup := parseBoolEnv("SESSION_REQUIRE_ONLINE_ON_STARTUP", false)
	if sessionOfflineHardWipeHours > 0 && sessionOfflineHardWipeHours*60 < sessionOfflineGraceMinutes {
		return nil, errors.New("SESSION_OFFLINE_HARD_WIPE_HOURS * 60 must be >= SESSION_OFFLINE_GRACE_MINUTES when hard wipe is enabled")
	}

	return &Config{
		Port:                          port,
		DatabaseURL:                   dbURL,
		JWTSecret:                     jwtSecret,
		JWTExpirationHours:            expHours,
		JWTRefreshExpirationDays:      expRefreshDays,
		SuperadminEmail:               superEmail,
		SuperadminPassword:            superPassword,
		SuperadminName:                superName,
		DBMaxConns:                    maxConns,
		DBMinConns:                    minConns,
		SkipMigrations:                skipMigrations,
		AllowedOrigins:                allowedOrigins,
		CORSAllowCredentials:          corsAllowCredentials,
		IsServerless:                  isServerless,
		MaxCloudReportsPerScope:       maxCloudReportsPerScope,
		MaxCloudReportBytes:           maxCloudReportBytes,
		MaxCloudReportGzipBytes:       maxCloudReportGzipBytes,
		RetentionDays:                 retentionDays,
		ReceiptRetentionDays:          receiptRetentionDays,
		AuditLogRetentionDays:           auditLogRetentionDays,
		CronSecret:                      cronSecret,
		ReleaseStorageProvider:          releaseStorageProvider,
		ReleaseStorageBaseURL:           releaseStorageBaseURL,
		ReleaseStorageConnectionString:  releaseStorageConnectionString,
		ReleaseStorageContainer:         releaseStorageContainer,
		ReleaseStorageSignedURLTTL:      releaseStorageSignedURLTTL,
		ReleaseIntegrityCheckEnabled:    releaseIntegrityCheckEnabled,
		ReleaseIntegrityCacheTTL:        releaseIntegrityCacheTTL,
		ReleaseIntegrityHeadTimeout:     releaseIntegrityHeadTimeout,
		ReleaseIntegrityFollowRedirects: releaseIntegrityFollowRedirects,
		ReleaseIntegrityMaxRedirects:    releaseIntegrityMaxRedirects,
		ReleaseDownloadBaseURL:          releaseDownloadBaseURL,
		ReleasePublicPageURL:            releasePublicPageURL,
		ReleasePublisherAuthMode:        releasePublisherAuthMode,
		ReleasePublisherToken:           releasePublisherToken,
		ReleasePublisherJWTAlg:          releasePublisherJWTAlg,
		ReleasePublisherJWTSecret:       releasePublisherJWTSecret,
		ReleasePublisherJWTPublicKey:    releasePublisherJWTPublicKey,
		ReleasePublisherJWTIssuer:       releasePublisherJWTIssuer,
		ReleasePublisherJWTAudience:     releasePublisherJWTAudience,
		ReleasePublisherJWTMaxTTL:       releasePublisherJWTMaxTTL,
		SessionOfflineGraceMinutes:      sessionOfflineGraceMinutes,
		SessionOfflineHardWipeHours:   sessionOfflineHardWipeHours,
		SessionRequireOnlineOnStartup: sessionRequireOnlineOnStartup,
	}, nil
}

const (
	// StartupTimeout bounds application initialization when boot migrations are skipped.
	StartupTimeout = 20 * time.Second
	// StartupTimeoutWithMigrations bounds initialization when boot migrations may run.
	StartupTimeoutWithMigrations = 120 * time.Second
)

// skipMigrationsFromEnv reports whether SKIP_MIGRATIONS disables boot migrations.
func skipMigrationsFromEnv() bool {
	v := os.Getenv("SKIP_MIGRATIONS")
	return v == "true" || v == "1"
}

// InitTimeout returns the initialization deadline for the current environment.
// Migrations can hold DDL locks and run long, so they receive a wider deadline.
func InitTimeout() time.Duration {
	_ = godotenv.Load() // Ignore error if .env doesn't exist
	if skipMigrationsFromEnv() {
		return StartupTimeout
	}
	return StartupTimeoutWithMigrations
}

func getEnv(key, defaultVal string) string {
	if val := os.Getenv(key); val != "" {
		return val
	}
	return defaultVal
}

func parseBoolEnv(key string, defaultVal bool) bool {
	raw := strings.TrimSpace(strings.ToLower(os.Getenv(key)))
	switch raw {
	case "true", "1", "yes":
		return true
	case "false", "0", "no":
		return false
	default:
		return defaultVal
	}
}

func parseBoundedIntEnv(key string, defaultVal, minVal, maxVal int) int {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return defaultVal
	}
	parsed, err := strconv.Atoi(raw)
	if err != nil {
		return defaultVal
	}
	if parsed < minVal {
		return minVal
	}
	if parsed > maxVal {
		return maxVal
	}
	return parsed
}

func parseBoundedInt64Env(key string, defaultVal, minVal, maxVal int64) int64 {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return defaultVal
	}
	parsed, err := strconv.ParseInt(raw, 10, 64)
	if err != nil {
		return defaultVal
	}
	if parsed < minVal {
		return minVal
	}
	if parsed > maxVal {
		return maxVal
	}
	return parsed
}

// ValidateJWTSecret rejects absent, example, and obviously weak signing keys.
// Generate a random value (for example, openssl rand -hex 32); length alone is not entropy.
func ValidateJWTSecret(secret string) error {
	return validateHighEntropySecret("JWT_SECRET", secret)
}

// DefaultReleaseStorageRegistry returns the default pluggable release storage registry
// pre-registered with built-in providers (public, azure_blob).
func DefaultReleaseStorageRegistry() *releasestorage.Registry {
	reg := releasestorage.NewRegistry()
	_ = azureblob.Register(reg)
	return reg
}

// ReleaseStorageConfig converts release storage fields into generic releasestorage.Config.
func (c *Config) ReleaseStorageConfig() releasestorage.Config {
	if c == nil {
		return releasestorage.Config{}
	}
	return releasestorage.Config{
		Provider:         c.ReleaseStorageProvider,
		BaseURL:          c.ReleaseStorageBaseURL,
		ConnectionString: c.ReleaseStorageConnectionString,
		Container:        c.ReleaseStorageContainer,
		SignedURLTTL:     c.ReleaseStorageSignedURLTTL,
	}
}

// ReleasePublisherAuthConfig returns the normalized configuration for CI release publisher verification.
func (c *Config) ReleasePublisherAuthConfig() releaseauth.Config {
	if c == nil {
		return releaseauth.Config{Mode: releaseauth.ModeDisabled}
	}
	return releaseauth.Config{
		Mode:         c.ReleasePublisherAuthMode,
		StaticToken:  c.ReleasePublisherToken,
		JWTAlg:       c.ReleasePublisherJWTAlg,
		JWTSecret:    c.ReleasePublisherJWTSecret,
		JWTPublicKey: c.ReleasePublisherJWTPublicKey,
		JWTIssuer:    c.ReleasePublisherJWTIssuer,
		JWTAudience:  c.ReleasePublisherJWTAudience,
		JWTMaxTTL:    c.ReleasePublisherJWTMaxTTL,
	}
}

// ValidateReleasePublisherToken validates an optional RELEASE_PUBLISHER_TOKEN using high-entropy rules.
func ValidateReleasePublisherToken(secret string) error {
	return validateHighEntropySecret("RELEASE_PUBLISHER_TOKEN", secret)
}

// ValidateReleasePublisherJWTSecret validates RELEASE_PUBLISHER_JWT_SECRET using high-entropy rules.
func ValidateReleasePublisherJWTSecret(secret string) error {
	return validateHighEntropySecret("RELEASE_PUBLISHER_JWT_SECRET", secret)
}

func firstNonEmptyEnv(keys ...string) string {
	for _, key := range keys {
		if val := strings.TrimSpace(os.Getenv(key)); val != "" {
			return val
		}
	}
	return ""
}

func parseBoundedIntEnvWithFallback(keys []string, defaultVal, minVal, maxVal int) int {
	for _, key := range keys {
		if strings.TrimSpace(os.Getenv(key)) != "" {
			return parseBoundedIntEnv(key, defaultVal, minVal, maxVal)
		}
	}
	return defaultVal
}

func parseOptionalBaseURL(envNames ...string) (string, error) {
	raw := ""
	usedEnv := envNames[0]
	for _, name := range envNames {
		if candidate := strings.TrimSpace(os.Getenv(name)); candidate != "" {
			raw = candidate
			usedEnv = name
			break
		}
	}
	if raw == "" {
		return "", nil
	}
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Host == "" {
		return "", fmt.Errorf("%s must be a valid HTTP(S) URL", usedEnv)
	}
	normalized, err := releasestorage.ValidateBaseURL(raw, true)
	if err != nil {
		return "", fmt.Errorf("%s invalid: %w", usedEnv, err)
	}
	return normalized, nil
}

// ValidateCronSecret validates an optional CRON_SECRET using the same entropy rules as JWT_SECRET.
func ValidateCronSecret(secret string) error {
	return validateHighEntropySecret("CRON_SECRET", secret)
}

func validateHighEntropySecret(envName, secret string) error {
	unique := make(map[rune]bool)
	for _, c := range secret {
		unique[c] = true
	}
	lower := strings.ToLower(secret)
	if len(secret) < 32 || len(unique) < 12 || strings.TrimSpace(secret) != secret {
		return errors.New(envName + " must be a randomly generated key of at least 32 characters")
	}
	for size := 1; size <= len(secret)/2; size++ {
		if len(secret)%size == 0 && strings.Repeat(secret[:size], len(secret)/size) == secret {
			return errors.New(envName + " must not be a repeating pattern")
		}
	}
	for _, example := range []string{"default", "example", "change-in-production", "change-me", "changeme", "super-secret"} {
		if strings.Contains(lower, example) {
			return errors.New(envName + " must not be an example key")
		}
	}
	return nil
}
