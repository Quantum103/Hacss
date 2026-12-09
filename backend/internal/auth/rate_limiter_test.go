package auth

import (
	"fmt"
	"net"
	"net/http/httptest"
	"sync"
	"testing"
	"time"
)

func TestRateLimiterAllowsOnlyConfiguredAttempts(t *testing.T) {
	limiter := NewRateLimiter(10)
	for i := 0; i < 3; i++ {
		if !limiter.Allow("login:127.0.0.1", 3, time.Minute) {
			t.Fatalf("attempt %d unexpectedly denied", i+1)
		}
	}
	if limiter.Allow("login:127.0.0.1", 3, time.Minute) {
		t.Fatal("fourth attempt should be limited")
	}
	if !limiter.Allow("login:127.0.0.2", 3, time.Minute) {
		t.Fatal("separate IP should have a separate bucket")
	}
}
func TestRateLimiterIsSafeForConcurrentRequests(t *testing.T) {
	limiter := NewRateLimiter(200)
	var wg sync.WaitGroup
	var mu sync.Mutex
	allowed := 0
	for i := 0; i < 100; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			if limiter.Allow("register:"+fmt.Sprint(i), 1, time.Hour) {
				mu.Lock()
				allowed++
				mu.Unlock()
			}
		}(i)
	}
	wg.Wait()
	if allowed != 100 {
		t.Fatalf("expected 100 distinct keys, got %d", allowed)
	}
}
func TestRateLimiterFailsClosedAtCapacity(t *testing.T) {
	limiter := NewRateLimiter(1)
	if !limiter.Allow("first", 1, time.Hour) {
		t.Fatal("first key should be accepted")
	}
	if limiter.Allow("second", 1, time.Hour) {
		t.Fatal("new key should fail closed at capacity")
	}
}

func TestRateLimitClientIPTrustsForwardedForOnlyFromTrustedProxy(t *testing.T) {
	trusted := []*net.IPNet{{IP: net.ParseIP("127.0.0.1"), Mask: net.CIDRMask(32, 32)}}
	req := httptest.NewRequest("GET", "/", nil)
	req.RemoteAddr = "127.0.0.1:8080"
	req.Header.Set("X-Forwarded-For", "203.0.113.7, 127.0.0.2")
	if got := remoteAddress(req, trusted); got != "127.0.0.2" {
		t.Fatalf("expected nearest untrusted client in chain, got %q", got)
	}
	req.RemoteAddr = "198.51.100.10:8080"
	req.Header.Set("X-Forwarded-For", "192.0.2.1")
	if got := remoteAddress(req, trusted); got != "198.51.100.10" {
		t.Fatalf("untrusted peer must not control X-Forwarded-For, got %q", got)
	}
}
