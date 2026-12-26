// Azure Blob Storage SAS implementation of the generic releasestorage.Provider interface.
//
// @author Yusuf F. Adiputera

package azureblob

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"time"

	"github.com/adiputera/airrest-backend/pkg/releasestorage"
)

const (
	// ServiceSASVersion is the Azure Storage REST API version used for Blob Service SAS signatures.
	ServiceSASVersion = "2022-11-02"
	// ClockSkewBuffer shifts signedStart backwards to tolerate minor clock drift with Azure Storage.
	ClockSkewBuffer = 5 * time.Minute
)

// Register registers the azure_blob provider factory into registry.
func Register(registry *releasestorage.Registry) error {
	if registry == nil {
		return errors.New("release storage registry is nil")
	}
	return registry.Register(releasestorage.ProviderAzureBlob, NewFromConfig)
}

// NewFromConfig builds an Azure Blob SAS provider from generic releasestorage.Config.
func NewFromConfig(cfg releasestorage.Config) (releasestorage.Provider, error) {
	connStr := strings.TrimSpace(cfg.ConnectionString)
	if connStr == "" {
		return nil, errors.New("RELEASE_STORAGE_CONNECTION_STRING (or BLOB_CONNECTION_STRING) is required for azure_blob provider")
	}
	conn, err := ParseConnectionString(connStr)
	if err != nil {
		return nil, err
	}
	baseURL := strings.TrimRight(strings.TrimSpace(cfg.BaseURL), "/")
	if baseURL == "" {
		container := strings.TrimSpace(cfg.Container)
		if container == "" {
			return nil, errors.New("RELEASE_STORAGE_BASE_URL (or RELEASE_STORAGE_CONTAINER) is required for azure_blob provider")
		}
		derived, err := conn.DefaultBaseURL(container)
		if err != nil {
			return nil, fmt.Errorf("failed to derive release storage base URL: %w", err)
		}
		baseURL = derived
	}
	return NewSigner(connStr, baseURL, cfg.SignedURLTTL)
}

// ConnectionInfo holds parsed non-secret and key material from an Azure Storage connection string.
type ConnectionInfo struct {
	AccountName    string
	AccountKey     []byte
	EndpointSuffix string
	BlobEndpoint   string
}

// ParseConnectionString parses a standard Azure Storage connection string.
func ParseConnectionString(raw string) (*ConnectionInfo, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, errors.New("azure blob connection string is empty")
	}

	parts := strings.Split(trimmed, ";")
	values := make(map[string]string, len(parts))
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		k, v, ok := strings.Cut(part, "=")
		if !ok {
			return nil, errors.New("azure blob connection string contains malformed segment")
		}
		key := strings.ToLower(strings.TrimSpace(k))
		val := strings.TrimSpace(v)
		if key != "" {
			values[key] = val
		}
	}

	if proto := strings.ToLower(values["defaultendpointsprotocol"]); proto != "" && proto != "https" {
		return nil, errors.New("azure blob connection string must use https protocol")
	}

	accountName := values["accountname"]
	if accountName == "" {
		return nil, errors.New("azure blob connection string is missing AccountName")
	}
	rawKey := values["accountkey"]
	if rawKey == "" {
		return nil, errors.New("azure blob connection string is missing AccountKey")
	}
	decodedKey, err := base64.StdEncoding.DecodeString(rawKey)
	if err != nil || len(decodedKey) < 16 {
		return nil, errors.New("azure blob connection string has invalid base64 AccountKey")
	}

	endpointSuffix := values["endpointsuffix"]
	if endpointSuffix == "" {
		endpointSuffix = "core.windows.net"
	}

	blobEndpoint := strings.TrimRight(values["blobendpoint"], "/")
	if blobEndpoint != "" {
		if _, err := releasestorage.ValidateBaseURL(blobEndpoint, false); err != nil {
			return nil, fmt.Errorf("azure blob connection string has invalid BlobEndpoint: %w", err)
		}
	}

	return &ConnectionInfo{
		AccountName:    accountName,
		AccountKey:     decodedKey,
		EndpointSuffix: endpointSuffix,
		BlobEndpoint:   blobEndpoint,
	}, nil
}

// DefaultBaseURL returns the HTTPS container base URL derived from the connection string and container name.
func (c *ConnectionInfo) DefaultBaseURL(container string) (string, error) {
	cleanContainer := strings.Trim(strings.TrimSpace(container), "/")
	if cleanContainer == "" || strings.ContainsAny(cleanContainer, "/\\?# ") {
		return "", errors.New("azure blob container name is invalid")
	}
	if c.BlobEndpoint != "" {
		return c.BlobEndpoint + "/" + cleanContainer, nil
	}
	return fmt.Sprintf("https://%s.blob.%s/%s", c.AccountName, c.EndpointSuffix, cleanContainer), nil
}

// Signer generates short-lived Azure Blob Service SAS read URLs for a single container/base URL.
type Signer struct {
	accountName    string
	accountKey     []byte
	storageBaseURL string
	container      string
	blobPrefix     string
	ttl            time.Duration
}

// NewSigner creates a Blob Service SAS signer bound to connectionString and storageBaseURL.
func NewSigner(connectionString, storageBaseURL string, ttl time.Duration) (*Signer, error) {
	conn, err := ParseConnectionString(connectionString)
	if err != nil {
		return nil, err
	}

	baseURL, err := releasestorage.ValidateBaseURL(storageBaseURL, false)
	if err != nil {
		return nil, fmt.Errorf("invalid azure blob storage base URL: %w", err)
	}
	parsed, err := url.Parse(baseURL)
	if err != nil {
		return nil, errors.New("storage base URL must be a valid HTTPS Azure Blob container URL")
	}

	cleanPath := strings.Trim(parsed.Path, "/")
	if cleanPath == "" {
		return nil, errors.New("storage base URL must include the Azure Blob container path segment")
	}
	container, blobPrefix, _ := strings.Cut(cleanPath, "/")
	if container == "" {
		return nil, errors.New("storage base URL must include a valid container name")
	}

	return &Signer{
		accountName:    conn.AccountName,
		accountKey:     conn.AccountKey,
		storageBaseURL: baseURL,
		container:      container,
		blobPrefix:     strings.Trim(blobPrefix, "/"),
		ttl:            releasestorage.ClampSignedURLTTL(ttl),
	}, nil
}

// Name returns the canonical provider name.
func (s *Signer) Name() string {
	return releasestorage.ProviderAzureBlob
}

// BaseURL returns the normalized container base URL bound to this signer.
func (s *Signer) BaseURL() string {
	if s == nil {
		return ""
	}
	return s.storageBaseURL
}

// IsPrivate reports true because Azure Blob SAS URLs are short-lived signed download links.
func (s *Signer) IsPrivate() bool {
	return true
}

// SupportsIntegrityCheck reports true because Azure Blob signed URLs support HEAD/ETag and SHA-256 checks.
func (s *Signer) SupportsIntegrityCheck() bool {
	return true
}

// ResolveDownloadURL returns a short-lived signed read URL for storagePath.
func (s *Signer) ResolveDownloadURL(storagePath string, now time.Time) (string, error) {
	return s.SignDownloadURL(storagePath, now)
}

// SignDownloadURL builds a read-only (sp=r, sr=b, spr=https) Azure Blob Service SAS URL for storagePath.
func (s *Signer) SignDownloadURL(storagePath string, now time.Time) (string, error) {
	if s == nil {
		return "", errors.New("azure blob SAS signer is not configured")
	}
	clean, err := releasestorage.SanitizePath(storagePath)
	if err != nil {
		return "", err
	}
	escaped, err := releasestorage.EscapePathSegments(clean)
	if err != nil {
		return "", err
	}

	blobName := clean
	if s.blobPrefix != "" {
		blobName = s.blobPrefix + "/" + clean
	}

	if now.IsZero() {
		now = time.Now().UTC()
	} else {
		now = now.UTC()
	}

	signedStart := now.Add(-ClockSkewBuffer).Format(time.RFC3339)
	signedExpiry := now.Add(s.ttl).Format(time.RFC3339)
	canonicalizedResource := fmt.Sprintf("/blob/%s/%s/%s", strings.ToLower(s.accountName), s.container, blobName)

	// Azure Blob Service SAS StringToSign (sv >= 2020-12-06): 16 fields separated by 15 newlines.
	stringToSign := strings.Join([]string{
		"r",                   // signedPermissions
		signedStart,           // signedStart
		signedExpiry,          // signedExpiry
		canonicalizedResource, // canonicalizedResource (URL-decoded)
		"",                    // signedIdentifier
		"",                    // signedIP
		"https",               // signedProtocol
		ServiceSASVersion,     // signedVersion
		"b",                   // signedResource (blob)
		"",                    // signedSnapshotTime
		"",                    // signedEncryptionScope
		"",                    // rscc
		"",                    // rscd
		"",                    // rsce
		"",                    // rscl
		"",                    // rsct
	}, "\n")

	mac := hmac.New(sha256.New, s.accountKey)
	mac.Write([]byte(stringToSign))
	sig := base64.StdEncoding.EncodeToString(mac.Sum(nil))

	query := url.Values{}
	query.Set("sv", ServiceSASVersion)
	query.Set("sr", "b")
	query.Set("sp", "r")
	query.Set("spr", "https")
	query.Set("st", signedStart)
	query.Set("se", signedExpiry)
	query.Set("sig", sig)

	return s.storageBaseURL + "/" + escaped + "?" + query.Encode(), nil
}
