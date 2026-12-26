// Release artifact integrity probing, ETag caching, and bounded background SHA-256 verification.
//
// @author Yusuf F. Adiputera

package service

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/google/uuid"
)

const (
	defaultIntegrityCacheTTL      = 60 * time.Second
	defaultIntegrityHeadTimeout   = 3 * time.Second
	defaultIntegrityStreamTimeout = 5 * time.Minute
	defaultIntegrityMaxConcurrent = 2
	defaultIntegrityMaxRedirects  = 3
	minIntegrityMaxRedirects      = 1
	maxIntegrityMaxRedirects      = 10
	maxVerificationErrorLen       = 500
)

// ReleaseIntegrityConfig configures publish/download ETag and SHA-256 checks for supported release storage providers.
type ReleaseIntegrityConfig struct {
	Enabled         bool
	CacheTTL        time.Duration
	HeadTimeout     time.Duration
	StreamTimeout   time.Duration
	MaxConcurrent   int
	FollowRedirects bool
	MaxRedirects    int
}

// BlobProbeOptions configures HTTP(S) HEAD/GET probing and optional safe redirect following.
type BlobProbeOptions struct {
	HeadTimeout     time.Duration
	StreamTimeout   time.Duration
	FollowRedirects bool
	MaxRedirects    int
	ResolveIP       func(ctx context.Context, host string) ([]net.IP, error)
}

// BlobHeadResult captures metadata returned from a lightweight storage HEAD or GET response.
type BlobHeadResult struct {
	ETag          string
	ContentLength int64
	StatusCode    int
}

// BlobProbe performs HEAD metadata probes and streaming GET reads against resolved release storage URLs.
type BlobProbe interface {
	Head(ctx context.Context, downloadURL string) (BlobHeadResult, error)
	Open(ctx context.Context, downloadURL string) (io.ReadCloser, BlobHeadResult, error)
}

// httpBlobProbe implements BlobProbe using net/http without following redirects.
type httpBlobProbe struct {
	headClient   *http.Client
	streamClient *http.Client
}

// NewHTTPBlobProbe constructs a no-redirect HTTP(S) BlobProbe with bounded HEAD and stream timeouts.
func NewHTTPBlobProbe(headTimeout, streamTimeout time.Duration) BlobProbe {
	return NewHTTPBlobProbeWithOptions(BlobProbeOptions{
		HeadTimeout:     headTimeout,
		StreamTimeout:   streamTimeout,
		FollowRedirects: false,
	})
}

// NewHTTPBlobProbeWithOptions constructs an HTTP(S) BlobProbe with configurable safe redirect handling.
// When FollowRedirects is true, redirects are strictly limited to HTTPS targets, non-credentialed URLs,
// bounded hop count, and globally routable public IPs (blocking loopback, private, link-local, and CGNAT).
func NewHTTPBlobProbeWithOptions(opts BlobProbeOptions) BlobProbe {
	headTimeout := opts.HeadTimeout
	if headTimeout <= 0 {
		headTimeout = defaultIntegrityHeadTimeout
	}
	streamTimeout := opts.StreamTimeout
	if streamTimeout <= 0 {
		streamTimeout = defaultIntegrityStreamTimeout
	}
	maxRedirects := clampMaxRedirects(opts.MaxRedirects)
	resolveIP := opts.ResolveIP
	if resolveIP == nil {
		resolveIP = defaultResolveIP
	}

	var checkRedirect func(*http.Request, []*http.Request) error
	if !opts.FollowRedirects {
		checkRedirect = func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		}
	} else {
		checkRedirect = func(req *http.Request, via []*http.Request) error {
			if len(via) > maxRedirects {
				return fmt.Errorf("storage redirect limit exceeded (max %d)", maxRedirects)
			}
			if req.URL == nil || !strings.EqualFold(req.URL.Scheme, "https") {
				return errors.New("storage redirect target must use HTTPS")
			}
			if req.URL.User != nil {
				return errors.New("storage redirect target must not contain credentials")
			}
			host := strings.TrimSpace(req.URL.Hostname())
			if host == "" {
				return errors.New("storage redirect target missing hostname")
			}
			if _, err := resolveAndValidatePublicIP(req.Context(), host, resolveIP); err != nil {
				return err
			}
			req.Header.Del("Authorization")
			req.Header.Del("Cookie")
			req.Header.Del("X-Release-Token")
			return nil
		}
	}

	buildTransport := func() http.RoundTripper {
		if !opts.FollowRedirects {
			return nil
		}
		base := http.DefaultTransport.(*http.Transport).Clone()
		dialer := &net.Dialer{Timeout: headTimeout, KeepAlive: 30 * time.Second}
		base.DialContext = func(ctx context.Context, network, addr string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(addr)
			if err != nil {
				return nil, err
			}
			// Keep direct loopback dev servers working when no redirect occurred;
			// enforce public-IP pinning on HTTPS targets that may be redirect hops.
			if isLoopbackHost(host) {
				return dialer.DialContext(ctx, network, addr)
			}
			ip, err := resolveAndValidatePublicIP(ctx, host, resolveIP)
			if err != nil {
				return nil, err
			}
			return dialer.DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
		}
		return base
	}

	return &httpBlobProbe{
		headClient: &http.Client{
			Timeout:       headTimeout,
			CheckRedirect: checkRedirect,
			Transport:     buildTransport(),
		},
		streamClient: &http.Client{
			Timeout:       streamTimeout,
			CheckRedirect: checkRedirect,
			Transport:     buildTransport(),
		},
	}
}

func clampMaxRedirects(raw int) int {
	if raw <= 0 {
		return defaultIntegrityMaxRedirects
	}
	if raw < minIntegrityMaxRedirects {
		return minIntegrityMaxRedirects
	}
	if raw > maxIntegrityMaxRedirects {
		return maxIntegrityMaxRedirects
	}
	return raw
}

func defaultResolveIP(ctx context.Context, host string) ([]net.IP, error) {
	if parsed := net.ParseIP(host); parsed != nil {
		return []net.IP{parsed}, nil
	}
	return net.DefaultResolver.LookupIP(ctx, "ip", host)
}

var cgnatPrefix = netip.MustParsePrefix("100.64.0.0/10")

func isLoopbackHost(host string) bool {
	lower := strings.Trim(strings.ToLower(strings.TrimSpace(host)), "[]")
	if lower == "localhost" {
		return true
	}
	if addr, err := netip.ParseAddr(lower); err == nil {
		return addr.Unmap().IsLoopback()
	}
	return false
}

func isBlockedRedirectIP(ip net.IP) bool {
	if ip == nil {
		return true
	}
	addr, ok := netip.AddrFromSlice(ip)
	if !ok {
		return true
	}
	addr = addr.Unmap()
	if !addr.IsGlobalUnicast() || addr.IsPrivate() || addr.IsLoopback() || addr.IsLinkLocalUnicast() || addr.IsLinkLocalMulticast() || addr.IsMulticast() || addr.IsUnspecified() {
		return true
	}
	if cgnatPrefix.Contains(addr) {
		return true
	}
	return false
}

func resolveAndValidatePublicIP(ctx context.Context, host string, resolveIP func(context.Context, string) ([]net.IP, error)) (net.IP, error) {
	ips, err := resolveIP(ctx, host)
	if err != nil {
		return nil, fmt.Errorf("failed to resolve storage redirect host: %w", err)
	}
	if len(ips) == 0 {
		return nil, errors.New("storage redirect host resolved to no IP addresses")
	}
	for _, ip := range ips {
		if isBlockedRedirectIP(ip) {
			return nil, fmt.Errorf("storage redirect target resolved to blocked IP %s", ip.String())
		}
	}
	return ips[0], nil
}

// Head issues an HTTP HEAD request and returns normalized ETag, Content-Length, and status code.
func (p *httpBlobProbe) Head(ctx context.Context, downloadURL string) (BlobHeadResult, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodHead, downloadURL, nil)
	if err != nil {
		return BlobHeadResult{}, fmt.Errorf("create storage HEAD request: %w", err)
	}
	resp, err := p.headClient.Do(req)
	if err != nil {
		return BlobHeadResult{}, err
	}
	defer func() { _ = resp.Body.Close() }()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))

	return extractBlobHeadResult(resp), nil
}

// Open issues an HTTP GET request for streaming SHA-256 verification.
// Non-200 responses close the body and return a nil ReadCloser with StatusCode populated.
func (p *httpBlobProbe) Open(ctx context.Context, downloadURL string) (io.ReadCloser, BlobHeadResult, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, downloadURL, nil)
	if err != nil {
		return nil, BlobHeadResult{}, fmt.Errorf("create storage GET request: %w", err)
	}
	resp, err := p.streamClient.Do(req)
	if err != nil {
		return nil, BlobHeadResult{}, err
	}
	meta := extractBlobHeadResult(resp)
	if resp.StatusCode != http.StatusOK {
		_ = resp.Body.Close()
		return nil, meta, nil
	}
	return resp.Body, meta, nil
}

func extractBlobHeadResult(resp *http.Response) BlobHeadResult {
	contentLength := resp.ContentLength
	if rawLen := strings.TrimSpace(resp.Header.Get("Content-Length")); rawLen != "" {
		if parsed, err := strconv.ParseInt(rawLen, 10, 64); err == nil && parsed >= 0 {
			contentLength = parsed
		}
	}
	return BlobHeadResult{
		ETag:          normalizeETag(resp.Header.Get("ETag")),
		ContentLength: contentLength,
		StatusCode:    resp.StatusCode,
	}
}

func normalizeETag(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if len(trimmed) >= 2 && (strings.HasPrefix(trimmed, "W/") || strings.HasPrefix(trimmed, "w/")) {
		trimmed = strings.TrimSpace(trimmed[2:])
	}
	trimmed = strings.Trim(trimmed, "\"")
	return strings.TrimSpace(trimmed)
}

func computeStreamSHA256(reader io.Reader) (string, int64, error) {
	hasher := sha256.New()
	written, err := io.Copy(hasher, reader)
	if err != nil {
		return "", written, err
	}
	return hex.EncodeToString(hasher.Sum(nil)), written, nil
}

func truncateVerificationError(msg string) string {
	clean := strings.TrimSpace(msg)
	if len(clean) <= maxVerificationErrorLen {
		return clean
	}
	return clean[:maxVerificationErrorLen]
}

type integrityCacheEntry struct {
	etag      string
	sizeBytes int64
	expiresAt time.Time
}

type releaseIntegrityChecker struct {
	cfg   ReleaseIntegrityConfig
	probe BlobProbe

	cacheMu sync.RWMutex
	cache   map[string]integrityCacheEntry

	inFlightMu sync.Mutex
	inFlight   map[uuid.UUID]struct{}
	sem        chan struct{}

	bgCtx    context.Context
	bgCancel context.CancelFunc
	wg       sync.WaitGroup
}

func newReleaseIntegrityChecker(cfg ReleaseIntegrityConfig, probe BlobProbe) *releaseIntegrityChecker {
	if cfg.HeadTimeout <= 0 {
		cfg.HeadTimeout = defaultIntegrityHeadTimeout
	}
	if cfg.StreamTimeout <= 0 {
		cfg.StreamTimeout = defaultIntegrityStreamTimeout
	}
	if cfg.MaxConcurrent <= 0 {
		cfg.MaxConcurrent = defaultIntegrityMaxConcurrent
	}
	if cfg.CacheTTL < 0 {
		cfg.CacheTTL = defaultIntegrityCacheTTL
	}
	if probe == nil {
		probe = NewHTTPBlobProbeWithOptions(BlobProbeOptions{
			HeadTimeout:     cfg.HeadTimeout,
			StreamTimeout:   cfg.StreamTimeout,
			FollowRedirects: cfg.FollowRedirects,
			MaxRedirects:    cfg.MaxRedirects,
		})
	}
	bgCtx, bgCancel := context.WithCancel(context.Background())
	return &releaseIntegrityChecker{
		cfg:      cfg,
		probe:    probe,
		cache:    make(map[string]integrityCacheEntry),
		inFlight: make(map[uuid.UUID]struct{}),
		sem:      make(chan struct{}, cfg.MaxConcurrent),
		bgCtx:    bgCtx,
		bgCancel: bgCancel,
	}
}

func integrityCacheKey(version, fileName string) string {
	return version + "\x00" + fileName
}

func (c *releaseIntegrityChecker) getCached(version, fileName, expectedETag string, expectedSize int64, now time.Time) bool {
	if c == nil || c.cfg.CacheTTL <= 0 || expectedETag == "" {
		return false
	}
	key := integrityCacheKey(version, fileName)
	c.cacheMu.RLock()
	entry, ok := c.cache[key]
	c.cacheMu.RUnlock()
	if !ok || !now.Before(entry.expiresAt) {
		return false
	}
	return entry.etag == expectedETag && entry.sizeBytes == expectedSize
}

func (c *releaseIntegrityChecker) setCached(version, fileName, etag string, sizeBytes int64, now time.Time) {
	if c == nil || c.cfg.CacheTTL <= 0 || etag == "" {
		return
	}
	key := integrityCacheKey(version, fileName)
	c.cacheMu.Lock()
	c.cache[key] = integrityCacheEntry{
		etag:      etag,
		sizeBytes: sizeBytes,
		expiresAt: now.Add(c.cfg.CacheTTL),
	}
	c.cacheMu.Unlock()
}

func (c *releaseIntegrityChecker) invalidateRelease(version string) {
	if c == nil || version == "" {
		return
	}
	prefix := version + "\x00"
	c.cacheMu.Lock()
	for k := range c.cache {
		if strings.HasPrefix(k, prefix) {
			delete(c.cache, k)
		}
	}
	c.cacheMu.Unlock()
}

func (c *releaseIntegrityChecker) close() {
	if c == nil {
		return
	}
	c.bgCancel()
	c.wg.Wait()
}

// probeAssetHead checks existence, Content-Length, and captures the normalized ETag during publish.
func (s *ReleaseService) probeAssetHead(ctx context.Context, asset domain.AppReleaseAsset) (BlobHeadResult, error) {
	signedURL, err := s.storageProvider.ResolveDownloadURL(asset.StoragePath, s.now())
	if err != nil {
		return BlobHeadResult{}, fmt.Errorf("%w: failed to resolve storage URL: %v", ErrReleaseUnavailable, err)
	}
	headCtx, cancel := context.WithTimeout(ctx, s.integrity.cfg.HeadTimeout)
	defer cancel()

	meta, err := s.integrity.probe.Head(headCtx, signedURL)
	if err != nil {
		return BlobHeadResult{}, fmt.Errorf("%w: storage HEAD failed for %s: %v", ErrReleaseUnavailable, asset.FileName, err)
	}
	if meta.StatusCode == http.StatusNotFound {
		return meta, fmt.Errorf("%w: artifact not found in storage for %s", ErrInvalidReleaseInput, asset.FileName)
	}
	if meta.StatusCode < 200 || meta.StatusCode >= 300 {
		return meta, fmt.Errorf("%w: unexpected storage HEAD status %d for %s", ErrReleaseUnavailable, meta.StatusCode, asset.FileName)
	}
	if meta.ContentLength >= 0 && meta.ContentLength != asset.SizeBytes {
		return meta, fmt.Errorf("%w: size_bytes (%d) does not match storage Content-Length (%d) for %s", ErrInvalidReleaseInput, asset.SizeBytes, meta.ContentLength, asset.FileName)
	}
	meta.ETag = normalizeETag(meta.ETag)
	return meta, nil
}

func (s *ReleaseService) enqueueAssetVerification(releaseVersion string, asset domain.AppReleaseAsset, reason string) {
	checker := s.integrity
	if checker == nil || !checker.cfg.Enabled || !s.supportsIntegrityCheck() || asset.ID == uuid.Nil {
		return
	}
	checker.inFlightMu.Lock()
	if checker.bgCtx.Err() != nil {
		checker.inFlightMu.Unlock()
		return
	}
	if _, running := checker.inFlight[asset.ID]; running {
		checker.inFlightMu.Unlock()
		return
	}
	checker.inFlight[asset.ID] = struct{}{}
	checker.wg.Add(1)
	checker.inFlightMu.Unlock()

	go func() {
		defer checker.wg.Done()
		defer func() {
			checker.inFlightMu.Lock()
			delete(checker.inFlight, asset.ID)
			checker.inFlightMu.Unlock()
		}()

		select {
		case checker.sem <- struct{}{}:
			defer func() { <-checker.sem }()
		case <-checker.bgCtx.Done():
			return
		}

		jobCtx, cancel := context.WithTimeout(checker.bgCtx, checker.cfg.StreamTimeout)
		defer cancel()

		update := s.verifyAssetStream(jobCtx, releaseVersion, asset, reason)
		if checker.bgCtx.Err() != nil && update.VerificationStatus == domain.ReleaseVerificationError {
			return
		}
		if err := s.store.UpdateAssetVerification(jobCtx, asset.ID, update); err != nil {
			slog.Error("failed to persist background release asset verification",
				"operation", "verify_release_asset_async",
				"version", releaseVersion,
				"file_name", asset.FileName,
				"asset_id", asset.ID,
				"error", err,
			)
			return
		}
		if update.VerificationStatus == domain.ReleaseVerificationVerified && update.VerifiedETag != nil {
			checker.setCached(releaseVersion, asset.FileName, *update.VerifiedETag, asset.SizeBytes, s.now())
		} else {
			checker.invalidateRelease(releaseVersion)
		}
	}()
}

// verifyAssetStream downloads and computes the SHA-256 digest of a single release asset.
func (s *ReleaseService) verifyAssetStream(
	ctx context.Context,
	releaseVersion string,
	asset domain.AppReleaseAsset,
	reason string,
) domain.ReleaseAssetVerificationUpdate {
	now := s.now()
	update := domain.ReleaseAssetVerificationUpdate{
		VerifiedETag:       asset.VerifiedETag,
		VerificationStatus: domain.ReleaseVerificationError,
		LastCheckedAt:      now,
	}

	downloadURL, err := s.storageProvider.ResolveDownloadURL(asset.StoragePath, now)
	if err != nil {
		msg := truncateVerificationError("failed to resolve storage URL: " + err.Error())
		update.VerificationError = &msg
		return update
	}

	reader, meta, err := s.integrity.probe.Open(ctx, downloadURL)
	if err != nil {
		msg := truncateVerificationError("storage read failed: " + err.Error())
		update.VerificationError = &msg
		slog.Warn("release asset SHA-256 stream failed",
			"operation", "verify_release_asset",
			"reason", reason,
			"version", releaseVersion,
			"file_name", asset.FileName,
			"error", err,
		)
		return update
	}
	if reader == nil {
		status := domain.ReleaseVerificationError
		msg := fmt.Sprintf("storage returned HTTP %d", meta.StatusCode)
		if meta.StatusCode == http.StatusNotFound {
			status = domain.ReleaseVerificationMismatch
			msg = "artifact not found in storage"
		}
		cleanMsg := truncateVerificationError(msg)
		update.VerificationStatus = status
		update.VerificationError = &cleanMsg
		if status == domain.ReleaseVerificationMismatch {
			s.recordIntegrityMismatchAudit(ctx, releaseVersion, asset, reason, msg)
		}
		return update
	}
	defer func() { _ = reader.Close() }()

	if etag := normalizeETag(meta.ETag); etag != "" {
		update.VerifiedETag = &etag
	}

	digest, totalBytes, err := computeStreamSHA256(reader)
	if err != nil {
		msg := truncateVerificationError("storage stream interrupted: " + err.Error())
		update.VerificationError = &msg
		return update
	}

	if totalBytes != asset.SizeBytes {
		msg := truncateVerificationError(fmt.Sprintf("size mismatch: expected %d bytes, got %d bytes", asset.SizeBytes, totalBytes))
		update.VerificationStatus = domain.ReleaseVerificationMismatch
		update.VerificationError = &msg
		s.recordIntegrityMismatchAudit(ctx, releaseVersion, asset, reason, msg)
		return update
	}
	if !strings.EqualFold(digest, strings.TrimSpace(asset.SHA256)) {
		msg := truncateVerificationError(fmt.Sprintf("sha256 mismatch: expected %s, got %s", strings.ToLower(asset.SHA256), strings.ToLower(digest)))
		update.VerificationStatus = domain.ReleaseVerificationMismatch
		update.VerificationError = &msg
		s.recordIntegrityMismatchAudit(ctx, releaseVersion, asset, reason, msg)
		return update
	}

	update.VerificationStatus = domain.ReleaseVerificationVerified
	update.VerifiedAt = &now
	update.VerificationError = nil
	slog.Info("release asset SHA-256 verified",
		"operation", "verify_release_asset",
		"reason", reason,
		"version", releaseVersion,
		"file_name", asset.FileName,
		"size_bytes", totalBytes,
	)
	return update
}

func (s *ReleaseService) recordIntegrityMismatchAudit(
	ctx context.Context,
	releaseVersion string,
	asset domain.AppReleaseAsset,
	reason string,
	detail string,
) {
	slog.Error("release asset integrity mismatch detected",
		"operation", "release_integrity_mismatch",
		"reason", reason,
		"version", releaseVersion,
		"file_name", asset.FileName,
		"asset_id", asset.ID,
		"detail", detail,
	)
	s.recordReleaseAudit(ctx, nil, domain.AuditActionReleaseIntegrityMismatch, asset.ReleaseID, map[string]any{
		"version":   releaseVersion,
		"file_name": asset.FileName,
		"asset_id":  asset.ID.String(),
		"reason":    reason,
		"detail":    truncateVerificationError(detail),
	})
}

func (s *ReleaseService) checkDownloadIntegrity(ctx context.Context, releaseVersion string, asset domain.AppReleaseAsset) error {
	checker := s.integrity
	if checker == nil || !checker.cfg.Enabled || !s.supportsIntegrityCheck() {
		return nil
	}

	if asset.VerificationStatus == domain.ReleaseVerificationMismatch {
		return ErrReleaseIntegrityMismatch
	}

	storedETag := ""
	if asset.VerifiedETag != nil {
		storedETag = normalizeETag(*asset.VerifiedETag)
	}
	if storedETag == "" {
		slog.Warn("release asset missing verified ETag; allowing redirect and queuing background verification",
			"operation", "download_release_asset",
			"version", releaseVersion,
			"file_name", asset.FileName,
		)
		s.enqueueAssetVerification(releaseVersion, asset, "legacy_unverified")
		return nil
	}

	if asset.VerificationStatus == "" || asset.VerificationStatus == domain.ReleaseVerificationPending {
		slog.Warn("release asset verification still pending; allowing redirect (fail-open)",
			"operation", "download_release_asset",
			"version", releaseVersion,
			"file_name", asset.FileName,
		)
		s.enqueueAssetVerification(releaseVersion, asset, "pending_retry")
		return nil
	}

	if asset.VerificationStatus == domain.ReleaseVerificationError {
		slog.Warn("release asset previous verification errored; allowing redirect and retrying in background",
			"operation", "download_release_asset",
			"version", releaseVersion,
			"file_name", asset.FileName,
		)
		s.enqueueAssetVerification(releaseVersion, asset, "error_retry")
		return nil
	}

	now := s.now()
	if checker.getCached(releaseVersion, asset.FileName, storedETag, asset.SizeBytes, now) {
		return nil
	}

	downloadURL, err := s.storageProvider.ResolveDownloadURL(asset.StoragePath, now)
	if err != nil {
		slog.Warn("failed to resolve storage URL for HEAD check; allowing redirect (fail-open)",
			"operation", "download_release_asset",
			"version", releaseVersion,
			"file_name", asset.FileName,
			"error", err,
		)
		return nil
	}

	headCtx, cancel := context.WithTimeout(ctx, checker.cfg.HeadTimeout)
	defer cancel()

	meta, err := checker.probe.Head(headCtx, downloadURL)
	if err != nil {
		if errors.Is(err, context.Canceled) {
			return nil
		}
		slog.Warn("storage HEAD check failed; allowing redirect (fail-open)",
			"operation", "download_release_asset",
			"version", releaseVersion,
			"file_name", asset.FileName,
			"error", err,
		)
		return nil
	}

	if meta.StatusCode == http.StatusNotFound {
		checker.invalidateRelease(releaseVersion)
		s.recordIntegrityMismatchAudit(ctx, releaseVersion, asset, "head_not_found", "artifact not found during download HEAD check")
		return ErrReleaseIntegrityMismatch
	}
	if meta.StatusCode >= 500 || meta.StatusCode == http.StatusTooManyRequests || meta.StatusCode < 200 || meta.StatusCode >= 300 {
		slog.Warn("storage HEAD returned unexpected status; allowing redirect (fail-open)",
			"operation", "download_release_asset",
			"version", releaseVersion,
			"file_name", asset.FileName,
			"status", meta.StatusCode,
		)
		return nil
	}

	liveETag := normalizeETag(meta.ETag)
	if meta.ContentLength >= 0 && meta.ContentLength != asset.SizeBytes {
		checker.invalidateRelease(releaseVersion)
		s.recordIntegrityMismatchAudit(ctx, releaseVersion, asset, "head_size_changed",
			fmt.Sprintf("Content-Length changed from %d to %d", asset.SizeBytes, meta.ContentLength))
		s.enqueueAssetVerification(releaseVersion, asset, "size_changed")
		return ErrReleaseIntegrityMismatch
	}
	if liveETag != "" && liveETag != storedETag {
		checker.invalidateRelease(releaseVersion)
		s.recordIntegrityMismatchAudit(ctx, releaseVersion, asset, "head_etag_changed",
			fmt.Sprintf("ETag changed from %s to %s", storedETag, liveETag))
		s.enqueueAssetVerification(releaseVersion, asset, "etag_changed")
		return ErrReleaseIntegrityMismatch
	}

	checker.setCached(releaseVersion, asset.FileName, storedETag, asset.SizeBytes, now)
	return nil
}
