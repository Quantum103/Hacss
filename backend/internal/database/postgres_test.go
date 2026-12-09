package database

import (
	"context"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/Quantum103/Hacss/backend/internal/config"
)

func TestConnectionStringEscapesCredentials(t *testing.T) {
	cfg := config.DatabaseConfig{
		Host: "localhost", Port: 5432, Name: "campus db", User: "campus user",
		Password: "p@ss/word?", SSLMode: "disable", ConnectTimeout: 5 * time.Second,
	}
	parsed, err := url.Parse(ConnectionString(cfg))
	if err != nil {
		t.Fatalf("parse generated connection string: %v", err)
	}
	password, ok := parsed.User.Password()
	if !ok || password != cfg.Password {
		t.Fatalf("password was not preserved by URL escaping")
	}
	if parsed.Path != "/campus db" {
		t.Fatalf("unexpected database path %q", parsed.Path)
	}
}

func TestNewPoolReturnsConnectionErrorWhenDatabaseIsUnavailable(t *testing.T) {
	cfg := config.DatabaseConfig{
		Host: "127.0.0.1", Port: 1, Name: "campus", User: "campus",
		Password: "test", SSLMode: "disable", ConnectTimeout: 250 * time.Millisecond,
		MaxConns: 1, MinConns: 0, MaxConnLifetime: time.Minute, MaxConnIdleTime: time.Minute,
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()

	pool, err := NewPool(ctx, cfg)
	if err == nil {
		pool.Close()
		t.Fatal("expected PostgreSQL connection error, got nil")
	}
	if !strings.Contains(err.Error(), "connect to PostgreSQL") {
		t.Fatalf("expected a clear PostgreSQL connection error, got %v", err)
	}
}
