package config

import (
	"strings"
	"testing"
)

func TestLoadRequiresDatabaseCredentials(t *testing.T) {
	_, err := loadEnv(func(string) (string, bool) { return "", false })
	if err == nil || !strings.Contains(err.Error(), "DB_HOST") {
		t.Fatalf("expected DB_HOST validation error, got %v", err)
	}
}

func TestLoadValidConfiguration(t *testing.T) {
	values := map[string]string{
		"APP_ENV": "test", "DB_HOST": "localhost", "DB_NAME": "campus_test",
		"DB_USER": "campus_test", "DB_PASSWORD": "test-password", "DB_PORT": "55432",
		"BACKEND_PORT": "8081", "DB_MAX_CONNS": "8", "DB_MIN_CONNS": "2",
	}
	cfg, err := loadEnv(func(key string) (string, bool) {
		value, ok := values[key]
		return value, ok
	})
	if err != nil {
		t.Fatalf("loadEnv returned error: %v", err)
	}
	if cfg.HTTP.Port != 8081 || cfg.Database.Port != 55432 {
		t.Fatalf("unexpected ports: http=%d db=%d", cfg.HTTP.Port, cfg.Database.Port)
	}
	if cfg.Database.MaxConns != 8 || cfg.Database.MinConns != 2 {
		t.Fatalf("unexpected pool limits: max=%d min=%d", cfg.Database.MaxConns, cfg.Database.MinConns)
	}
}

func TestLoadRejectsInvalidPoolLimits(t *testing.T) {
	values := map[string]string{
		"DB_HOST": "localhost", "DB_NAME": "campus", "DB_USER": "campus", "DB_PASSWORD": "secret",
		"DB_MAX_CONNS": "2", "DB_MIN_CONNS": "3",
	}
	_, err := loadEnv(func(key string) (string, bool) {
		value, ok := values[key]
		return value, ok
	})
	if err == nil || !strings.Contains(err.Error(), "DB_MIN_CONNS") {
		t.Fatalf("expected DB_MIN_CONNS validation error, got %v", err)
	}
}

func TestProductionRequiresDatabaseTLS(t *testing.T) {
	values := map[string]string{
		"APP_ENV": "production", "DB_HOST": "db.internal", "DB_NAME": "campus",
		"DB_USER": "campus", "DB_PASSWORD": "secret", "DB_SSLMODE": "disable",
	}
	_, err := loadEnv(func(key string) (string, bool) {
		value, ok := values[key]
		return value, ok
	})
	if err == nil || !strings.Contains(err.Error(), "not allowed in production") {
		t.Fatalf("expected production TLS validation error, got %v", err)
	}
}
