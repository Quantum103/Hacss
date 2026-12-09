package auth

import (
	"sync"
	"time"
)

type rateBucket struct {
	start  time.Time
	count  int
	window time.Duration
}
type RateLimiter struct {
	mu         sync.Mutex
	buckets    map[string]rateBucket
	maxEntries int
}

func NewRateLimiter(maxEntries int) *RateLimiter {
	if maxEntries < 1 {
		maxEntries = 10000
	}
	return &RateLimiter{buckets: make(map[string]rateBucket), maxEntries: maxEntries}
}
func (l *RateLimiter) Allow(key string, limit int, window time.Duration) bool {
	if l == nil || key == "" || limit < 1 || window <= 0 {
		return false
	}
	now := time.Now()
	l.mu.Lock()
	defer l.mu.Unlock()
	bucket, exists := l.buckets[key]
	if !exists && len(l.buckets) >= l.maxEntries {
		for existingKey, existing := range l.buckets {
			if now.Sub(existing.start) >= existing.window {
				delete(l.buckets, existingKey)
			}
		}
		if len(l.buckets) >= l.maxEntries {
			return false
		}
	}
	if !exists || now.Sub(bucket.start) >= bucket.window {
		l.buckets[key] = rateBucket{start: now, count: 1, window: window}
		return true
	}
	if bucket.count >= limit {
		return false
	}
	bucket.count++
	l.buckets[key] = bucket
	return true
}
