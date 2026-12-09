package config

import (
	"errors"
	"os"
	"strconv"
	"strings"
	"time"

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
	RetentionDays                 int
	ReceiptRetentionDays          int
	AuditLogRetentionDays         int
	CronSecret                    string
	SessionOfflineGraceMinutes    int
	SessionOfflineHardWipeHours   int
	SessionRequireOnlineOnStartup bool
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
		AuditLogRetentionDays:         auditLogRetentionDays,
		CronSecret:                    cronSecret,
		SessionOfflineGraceMinutes:    sessionOfflineGraceMinutes,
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
