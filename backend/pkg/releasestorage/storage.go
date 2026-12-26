// Generic release artifact storage contracts, URL helpers, and pluggable provider registry.
//
// @author Yusuf F. Adiputera

package releasestorage

import (
	"errors"
	"fmt"
	"net/url"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	// ProviderAuto infers a storage provider from supplied configuration values.
	ProviderAuto = "auto"
	// ProviderNone disables release storage URL generation.
	ProviderNone = "none"
	// ProviderPublicURL resolves release assets directly against a public HTTPS base URL.
	ProviderPublicURL = "public"
	// ProviderAzureBlob selects the Azure Blob Storage private SAS URL provider.
	ProviderAzureBlob = "azure_blob"

	// DefaultSignedURLTTL is the default lifetime for short-lived signed download URLs.
	DefaultSignedURLTTL = 15 * time.Minute
	// MinSignedURLTTL bounds the minimum allowed signed URL lifetime.
	MinSignedURLTTL = 1 * time.Minute
	// MaxSignedURLTTL bounds the maximum allowed signed URL lifetime.
	MaxSignedURLTTL = 24 * time.Hour
)

var (
	// ErrInvalidStoragePath is returned when an asset storage path fails relative-path validation.
	ErrInvalidStoragePath = errors.New("storage_path must be a clean relative path")
	// ErrUnknownProvider is returned when a configured storage provider is not registered.
	ErrUnknownProvider = errors.New("unknown release storage provider")
)

// URLSigner generates short-lived HTTPS download URLs for private release storage objects.
type URLSigner interface {
	SignDownloadURL(storagePath string, now time.Time) (string, error)
}

// Provider abstracts a release artifact storage backend behind URL resolution and optional signing.
type Provider interface {
	Name() string
	BaseURL() string
	IsPrivate() bool
	ResolveDownloadURL(storagePath string, now time.Time) (string, error)
}

// IntegrityCapable may be implemented by storage providers to explicitly declare whether
// HTTP(S) HEAD/GET ETag and SHA-256 integrity checks are supported.
type IntegrityCapable interface {
	SupportsIntegrityCheck() bool
}

// SupportsIntegrityCheck reports whether provider supports HTTP(S) HEAD/GET integrity verification.
// Providers implementing IntegrityCapable decide explicitly; built-in public and azure_blob
// providers support integrity checks; other custom providers default to false.
func SupportsIntegrityCheck(provider Provider) bool {
	if provider == nil {
		return false
	}
	if capable, ok := provider.(IntegrityCapable); ok {
		return capable.SupportsIntegrityCheck()
	}
	name := NormalizeProviderName(provider.Name())
	return name == ProviderPublicURL || name == ProviderAzureBlob
}

// Config holds provider-agnostic configuration passed to registered storage factories.
type Config struct {
	Provider         string
	BaseURL          string
	ConnectionString string
	Container        string
	SignedURLTTL     time.Duration
	Options          map[string]string
}

// Factory constructs a Provider from Config.
type Factory func(cfg Config) (Provider, error)

// Registry manages named release storage provider factories.
type Registry struct {
	mu        sync.RWMutex
	factories map[string]Factory
}

// NewRegistry returns a Registry pre-populated with built-in generic providers (public).
func NewRegistry() *Registry {
	r := &Registry{
		factories: make(map[string]Factory),
	}
	_ = r.Register(ProviderPublicURL, newPublicURLProvider)
	return r
}

// Register adds or replaces a provider factory under name (case-insensitive).
func (r *Registry) Register(name string, factory Factory) error {
	normalized := NormalizeProviderName(name)
	if normalized == "" || normalized == ProviderAuto || normalized == ProviderNone {
		return fmt.Errorf("invalid release storage provider name %q", name)
	}
	if factory == nil {
		return fmt.Errorf("release storage provider factory for %q cannot be nil", normalized)
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	r.factories[normalized] = factory
	return nil
}

// Names returns all registered provider names in sorted order.
func (r *Registry) Names() []string {
	r.mu.RLock()
	defer r.mu.RUnlock()
	names := make([]string, 0, len(r.factories))
	for name := range r.factories {
		names = append(names, name)
	}
	sort.Strings(names)
	return names
}

// ResolveProviderName selects the concrete provider name from explicit config or inferred hints.
func ResolveProviderName(cfg Config) string {
	explicit := NormalizeProviderName(cfg.Provider)
	if explicit != "" && explicit != ProviderAuto {
		return explicit
	}
	if strings.TrimSpace(cfg.ConnectionString) != "" {
		return ProviderAzureBlob
	}
	if strings.TrimSpace(cfg.BaseURL) != "" {
		return ProviderPublicURL
	}
	return ProviderNone
}

// Build resolves and constructs a Provider from cfg using the registered factories.
// Returns (nil, nil) when the resolved provider is ProviderNone.
func (r *Registry) Build(cfg Config) (Provider, error) {
	if r == nil {
		return nil, errors.New("release storage registry is nil")
	}
	name := ResolveProviderName(cfg)
	if name == ProviderNone {
		return nil, nil
	}
	r.mu.RLock()
	factory, ok := r.factories[name]
	r.mu.RUnlock()
	if !ok {
		return nil, fmt.Errorf("%w %q (available: %s)", ErrUnknownProvider, name, strings.Join(r.Names(), ", "))
	}
	cfg.Provider = name
	return factory(cfg)
}

// NormalizeProviderName lowercases and trims a provider identifier.
func NormalizeProviderName(raw string) string {
	return strings.ToLower(strings.TrimSpace(raw))
}

// ClampSignedURLTTL bounds a signed URL lifetime within [MinSignedURLTTL, MaxSignedURLTTL].
func ClampSignedURLTTL(ttl time.Duration) time.Duration {
	if ttl <= 0 {
		return DefaultSignedURLTTL
	}
	if ttl < MinSignedURLTTL {
		return MinSignedURLTTL
	}
	if ttl > MaxSignedURLTTL {
		return MaxSignedURLTTL
	}
	return ttl
}

// SanitizePath verifies that storagePath is a clean relative POSIX-style object path.
func SanitizePath(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" ||
		strings.HasPrefix(trimmed, "/") ||
		strings.Contains(trimmed, "\\") ||
		strings.ContainsAny(trimmed, "?#") ||
		strings.Contains(trimmed, "://") ||
		hasControlChars(trimmed) {
		return "", ErrInvalidStoragePath
	}
	segments := strings.Split(trimmed, "/")
	for _, seg := range segments {
		if seg == "" || seg == "." || seg == ".." {
			return "", fmt.Errorf("%w: invalid path segment", ErrInvalidStoragePath)
		}
	}
	return trimmed, nil
}

// EscapePathSegments validates and URL-escapes each segment of storagePath.
func EscapePathSegments(storagePath string) (string, error) {
	clean, err := SanitizePath(storagePath)
	if err != nil {
		return "", err
	}
	segments := strings.Split(clean, "/")
	escaped := make([]string, len(segments))
	for i, seg := range segments {
		escaped[i] = url.PathEscape(seg)
	}
	return strings.Join(escaped, "/"), nil
}

// JoinBaseURL joins a normalized base URL with an escaped relative storage path.
func JoinBaseURL(baseURL, storagePath string) (string, error) {
	trimmedBase := strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if trimmedBase == "" {
		return "", nil
	}
	escaped, err := EscapePathSegments(storagePath)
	if err != nil {
		return "", err
	}
	return trimmedBase + "/" + escaped, nil
}

// ValidateBaseURL verifies that an HTTP(S) storage base URL is safe (HTTPS outside loopback).
func ValidateBaseURL(raw string, allowLoopbackHTTP bool) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", errors.New("storage base URL is empty")
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Host == "" {
		return "", errors.New("storage base URL must be a valid HTTP(S) URL")
	}
	host := strings.ToLower(parsed.Hostname())
	isLoopback := host == "localhost" || host == "127.0.0.1" || host == "::1"
	if parsed.Scheme != "https" && !(allowLoopbackHTTP && isLoopback && parsed.Scheme == "http") {
		if allowLoopbackHTTP {
			return "", errors.New("storage base URL must use HTTPS outside loopback development")
		}
		return "", errors.New("storage base URL must use HTTPS")
	}
	if parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" {
		return "", errors.New("storage base URL cannot contain credentials, query parameters, or fragments")
	}
	return strings.TrimRight(parsed.String(), "/"), nil
}

func hasControlChars(s string) bool {
	for _, r := range s {
		if r < 0x20 || r == 0x7f {
			return true
		}
	}
	return false
}
