package service

import (
	"context"
	"net"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"
)

func TestIsBlockedRedirectIP(t *testing.T) {
	blocked := []string{
		"0.0.0.0",
		"127.0.0.1",
		"10.0.0.1",
		"172.16.0.1",
		"192.168.1.10",
		"169.254.169.254",
		"100.64.0.1",
		"224.0.0.1",
		"::",
		"::1",
		"fc00::1",
		"fe80::1",
	}
	for _, raw := range blocked {
		ip := net.ParseIP(raw)
		if !isBlockedRedirectIP(ip) {
			t.Errorf("expected IP %s to be blocked", raw)
		}
	}

	allowed := []string{
		"140.82.114.4",
		"185.199.108.133",
		"2606:50c0:8000::153",
	}
	for _, raw := range allowed {
		ip := net.ParseIP(raw)
		if isBlockedRedirectIP(ip) {
			t.Errorf("expected public IP %s to be allowed", raw)
		}
	}
}

func TestHTTPBlobProbeRedirectPolicy(t *testing.T) {
	// Default probe must not follow redirects
	defaultProbe := NewHTTPBlobProbe(time.Second, time.Second).(*httpBlobProbe)
	u, _ := url.Parse("https://cdn.example.com/file")
	if err := defaultProbe.headClient.CheckRedirect(&http.Request{URL: u}, []*http.Request{{URL: u}}); err != http.ErrUseLastResponse {
		t.Fatalf("expected ErrUseLastResponse when FollowRedirects=false, got %v", err)
	}

	// Safe redirect probe enforces HTTPS, max hops, strips sensitive headers, and blocks private IPs
	safeProbe := NewHTTPBlobProbeWithOptions(BlobProbeOptions{
		HeadTimeout:     time.Second,
		StreamTimeout:   time.Second,
		FollowRedirects: true,
		MaxRedirects:    2,
		ResolveIP: func(_ context.Context, host string) ([]net.IP, error) {
			switch host {
			case "cdn.example.com":
				return []net.IP{net.ParseIP("185.199.108.133")}, nil
			case "internal.example.com":
				return []net.IP{net.ParseIP("169.254.169.254")}, nil
			default:
				return []net.IP{net.ParseIP("127.0.0.1")}, nil
			}
		},
	}).(*httpBlobProbe)

	// Allowed public HTTPS hop within limit strips sensitive headers
	pubURL, _ := url.Parse("https://cdn.example.com/asset")
	req := &http.Request{URL: pubURL, Header: http.Header{
		"Authorization":   []string{"Bearer secret"},
		"Cookie":          []string{"sid=abc"},
		"X-Release-Token": []string{"tok"},
	}}
	if err := safeProbe.headClient.CheckRedirect(req, []*http.Request{{URL: u}}); err != nil {
		t.Fatalf("expected public HTTPS redirect to succeed, got %v", err)
	}
	if req.Header.Get("Authorization") != "" || req.Header.Get("Cookie") != "" || req.Header.Get("X-Release-Token") != "" {
		t.Fatalf("expected sensitive headers stripped on redirect, got %v", req.Header)
	}

	// Exceeding MaxRedirects fails
	if err := safeProbe.headClient.CheckRedirect(&http.Request{URL: pubURL}, []*http.Request{{URL: u}, {URL: u}, {URL: u}}); err == nil || !strings.Contains(err.Error(), "limit exceeded") {
		t.Fatalf("expected redirect limit error, got %v", err)
	}

	// Non-HTTPS redirect target fails
	httpURL, _ := url.Parse("http://cdn.example.com/asset")
	if err := safeProbe.headClient.CheckRedirect(&http.Request{URL: httpURL}, []*http.Request{{URL: u}}); err == nil || !strings.Contains(err.Error(), "HTTPS") {
		t.Fatalf("expected HTTPS error, got %v", err)
	}

	// Metadata / private IP redirect target fails
	intURL, _ := url.Parse("https://internal.example.com/latest/meta-data/")
	if err := safeProbe.headClient.CheckRedirect(&http.Request{URL: intURL}, []*http.Request{{URL: u}}); err == nil || !strings.Contains(err.Error(), "blocked IP") {
		t.Fatalf("expected blocked IP error, got %v", err)
	}

	// Credentialed URL fails
	credURL, _ := url.Parse("https://user:pass@cdn.example.com/asset")
	if err := safeProbe.headClient.CheckRedirect(&http.Request{URL: credURL}, []*http.Request{{URL: u}}); err == nil || !strings.Contains(err.Error(), "credentials") {
		t.Fatalf("expected credentials error, got %v", err)
	}
}
