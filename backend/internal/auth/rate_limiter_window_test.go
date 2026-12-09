package auth

import (
	"testing"
	"time"
)

func TestRateLimiterRejectsInvalidArguments(t *testing.T) {
	limiter := NewRateLimiter(10)
	var nilLimiter *RateLimiter

	if nilLimiter.Allow("client", 1, time.Minute) {
		t.Fatal("nil limiter must fail closed")
	}
	if limiter.Allow("", 1, time.Minute) {
		t.Fatal("empty keys must be rejected")
	}
	if limiter.Allow("client", 0, time.Minute) {
		t.Fatal("non-positive limits must be rejected")
	}
	if limiter.Allow("client", 1, 0) {
		t.Fatal("non-positive windows must be rejected")
	}
}

func TestRateLimiterStartsNewWindowAfterExpiry(t *testing.T) {
	limiter := NewRateLimiter(10)
	window := 10 * time.Millisecond

	if !limiter.Allow("login:127.0.0.1", 1, window) {
		t.Fatal("first attempt should be allowed")
	}
	if limiter.Allow("login:127.0.0.1", 1, window) {
		t.Fatal("second attempt within the same window should be denied")
	}

	time.Sleep(window + 10*time.Millisecond)
	if !limiter.Allow("login:127.0.0.1", 1, window) {
		t.Fatal("attempt should be allowed after the window expires")
	}
}
