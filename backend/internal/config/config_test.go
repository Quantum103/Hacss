package config

import (
	"net"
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
		"APP_ENV": "test", "DB_HOST": "localhost", "DB_NAME": "campus_test", "DB_USER": "campus_test", "DB_PASSWORD": "test-password",
		"DB_PORT": "55432", "BACKEND_PORT": "8081", "DB_MAX_CONNS": "8", "DB_MIN_CONNS": "2",
		"FRONTEND_ORIGINS": "http://localhost:5173,https://campus.example.edu",
	}
	cfg, err := loadEnv(func(key string) (string, bool) { v, ok := values[key]; return v, ok })
	if err != nil {
		t.Fatalf("loadEnv returned error: %v", err)
	}
	if cfg.HTTP.Port != 8081 || cfg.Database.Port != 55432 {
		t.Fatalf("unexpected ports: %+v", cfg)
	}
	if cfg.Database.MaxConns != 8 || cfg.Database.MinConns != 2 {
		t.Fatalf("unexpected pool limits")
	}
	if cfg.Security.SessionCookieName != "campus_session" || cfg.Security.SecureCookies || len(cfg.Security.AllowedOrigins) != 2 {
		t.Fatalf("unexpected security config: %+v", cfg.Security)
	}
}
func TestLoadRejectsInvalidPoolLimits(t *testing.T) {
	values := map[string]string{"DB_HOST": "localhost", "DB_NAME": "campus", "DB_USER": "campus", "DB_PASSWORD": "secret", "DB_MAX_CONNS": "2", "DB_MIN_CONNS": "3"}
	_, err := loadEnv(func(k string) (string, bool) { v, ok := values[k]; return v, ok })
	if err == nil || !strings.Contains(err.Error(), "DB_MIN_CONNS") {
		t.Fatalf("expected DB_MIN_CONNS error, got %v", err)
	}
}
func TestProductionRequiresTLSAndExplicitOrigins(t *testing.T) {
	values := map[string]string{"APP_ENV": "production", "DB_HOST": "db.internal", "DB_NAME": "campus", "DB_USER": "campus", "DB_PASSWORD": "secret", "DB_SSLMODE": "disable"}
	_, err := loadEnv(func(k string) (string, bool) { v, ok := values[k]; return v, ok })
	if err == nil || !strings.Contains(err.Error(), "not allowed in production") {
		t.Fatalf("expected TLS error, got %v", err)
	}
	values["DB_SSLMODE"] = "require"
	_, err = loadEnv(func(k string) (string, bool) { v, ok := values[k]; return v, ok })
	if err == nil || !strings.Contains(err.Error(), "FRONTEND_ORIGINS is required") {
		t.Fatalf("expected origins error, got %v", err)
	}
}
func TestOriginsMustBeExact(t *testing.T) {
	for _, raw := range []string{"*", "https://example.com/", "https://example.com/path", "https://user@example.com", "https://example.com?x=1"} {
		_, err := originsValue(func(string) (string, bool) { return raw, true }, "production")
		if err == nil {
			t.Errorf("expected %q to be rejected", raw)
		}
	}
}
func TestProductionCookieSettings(t *testing.T) {
	values := map[string]string{"APP_ENV": "production", "DB_HOST": "localhost", "DB_NAME": "campus", "DB_USER": "campus", "DB_PASSWORD": "secret", "DB_SSLMODE": "require", "FRONTEND_ORIGINS": "https://campus.example.edu"}
	cfg, err := loadEnv(func(k string) (string, bool) { v, ok := values[k]; return v, ok })
	if err != nil {
		t.Fatal(err)
	}
	if !cfg.Security.SecureCookies || cfg.Security.SessionCookieName != "__Host-campus_session" {
		t.Fatalf("unexpected cookie config: %+v", cfg.Security)
	}
}

func TestTrustedProxyCIDRsAreParsed(t *testing.T) {
	networks, err := trustedProxyNetworks(func(string) (string, bool) { return "127.0.0.1/32,10.0.0.5", true })
	if err != nil {
		t.Fatal(err)
	}
	if len(networks) != 2 || !networks[0].Contains(net.ParseIP("127.0.0.1")) || !networks[1].Contains(net.ParseIP("10.0.0.5")) {
		t.Fatalf("unexpected trusted proxy networks: %v", networks)
	}
	_, err = trustedProxyNetworks(func(string) (string, bool) { return "not-a-cidr", true })
	if err == nil {
		t.Fatal("invalid trusted proxy address should be rejected")
	}
}

func TestProductionRejectsHTTPFrontendOrigin(t *testing.T) {
	_, err := originsValue(func(string) (string, bool) { return "http://campus.example.edu", true }, "production")
	if err == nil || !strings.Contains(err.Error(), "must use HTTPS") {
		t.Fatalf("expected production HTTP origin to be rejected, got %v", err)
	}
}
