// Public HTTPS base-URL release storage provider (CDNs, reverse proxies, static buckets).
//
// @author Yusuf F. Adiputera

package releasestorage

import (
	"errors"
	"time"
)

// PublicURLProvider resolves release asset paths directly against a public HTTP(S) base URL.
type PublicURLProvider struct {
	baseURL string
}

// NewPublicURLProvider constructs a PublicURLProvider with a validated base URL.
func NewPublicURLProvider(baseURL string) (*PublicURLProvider, error) {
	normalized, err := ValidateBaseURL(baseURL, true)
	if err != nil {
		return nil, err
	}
	return &PublicURLProvider{baseURL: normalized}, nil
}

func newPublicURLProvider(cfg Config) (Provider, error) {
	if cfg.BaseURL == "" {
		return nil, errors.New("RELEASE_STORAGE_BASE_URL is required when RELEASE_STORAGE_PROVIDER=public")
	}
	return NewPublicURLProvider(cfg.BaseURL)
}

// Name returns the canonical provider name.
func (p *PublicURLProvider) Name() string {
	return ProviderPublicURL
}

// BaseURL returns the normalized base URL.
func (p *PublicURLProvider) BaseURL() string {
	if p == nil {
		return ""
	}
	return p.baseURL
}

// IsPrivate reports false because objects are served directly from the public base URL.
func (p *PublicURLProvider) IsPrivate() bool {
	return false
}

// SupportsIntegrityCheck reports true because public HTTP(S) URLs support HEAD/ETag and SHA-256 checks.
func (p *PublicURLProvider) SupportsIntegrityCheck() bool {
	return true
}

// ResolveDownloadURL returns the escaped direct download URL for storagePath.
func (p *PublicURLProvider) ResolveDownloadURL(storagePath string, _ time.Time) (string, error) {
	if p == nil {
		return "", errors.New("public release storage provider is nil")
	}
	return JoinBaseURL(p.baseURL, storagePath)
}
