package config

import (
	"fmt"
	"net"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Environment string
	HTTP        HTTPConfig
	Database    DatabaseConfig
	Migrations  MigrationsConfig
}

type HTTPConfig struct {
	Host            string
	Port            int
	ReadTimeout     time.Duration
	WriteTimeout    time.Duration
	IdleTimeout     time.Duration
	ShutdownTimeout time.Duration
}

type DatabaseConfig struct {
	Host            string
	Port            int
	Name            string
	User            string
	Password        string
	SSLMode         string
	ConnectTimeout  time.Duration
	MaxConns        int32
	MinConns        int32
	MaxConnLifetime time.Duration
	MaxConnIdleTime time.Duration
}

type MigrationsConfig struct {
	Directory string
}

type lookupEnv func(string) (string, bool)

func Load() (Config, error) {
	return loadEnv(os.LookupEnv)
}

func loadEnv(get lookupEnv) (Config, error) {
	var cfg Config
	var err error

	cfg.Environment = strings.ToLower(strings.TrimSpace(getOrDefault(get, "APP_ENV", "development")))
	switch cfg.Environment {
	case "development", "test", "production":
	default:
		return Config{}, fmt.Errorf("APP_ENV must be one of development, test, production")
	}

	cfg.HTTP.Host = strings.TrimSpace(getOrDefault(get, "BACKEND_HOST", "0.0.0.0"))
	if cfg.HTTP.Host == "" {
		return Config{}, fmt.Errorf("BACKEND_HOST must not be empty")
	}
	if net.ParseIP(cfg.HTTP.Host) == nil && strings.ContainsAny(cfg.HTTP.Host, " /\\") {
		return Config{}, fmt.Errorf("BACKEND_HOST is invalid")
	}
	if cfg.HTTP.Port, err = intValue(get, "BACKEND_PORT", "8080", 1, 65535); err != nil {
		return Config{}, err
	}
	if cfg.HTTP.ReadTimeout, err = durationValue(get, "BACKEND_READ_TIMEOUT", "5s"); err != nil {
		return Config{}, err
	}
	if cfg.HTTP.WriteTimeout, err = durationValue(get, "BACKEND_WRITE_TIMEOUT", "10s"); err != nil {
		return Config{}, err
	}
	if cfg.HTTP.IdleTimeout, err = durationValue(get, "BACKEND_IDLE_TIMEOUT", "60s"); err != nil {
		return Config{}, err
	}
	if cfg.HTTP.ShutdownTimeout, err = durationValue(get, "BACKEND_SHUTDOWN_TIMEOUT", "10s"); err != nil {
		return Config{}, err
	}

	if cfg.Database.Host, err = requiredValue(get, "DB_HOST"); err != nil {
		return Config{}, err
	}
	if cfg.Database.Port, err = intValue(get, "DB_PORT", "5432", 1, 65535); err != nil {
		return Config{}, err
	}
	if cfg.Database.Name, err = requiredValue(get, "DB_NAME"); err != nil {
		return Config{}, err
	}
	if cfg.Database.User, err = requiredValue(get, "DB_USER"); err != nil {
		return Config{}, err
	}
	if cfg.Database.Password, err = requiredValue(get, "DB_PASSWORD"); err != nil {
		return Config{}, err
	}

	cfg.Database.SSLMode = strings.ToLower(strings.TrimSpace(getOrDefault(get, "DB_SSLMODE", "disable")))
	switch cfg.Database.SSLMode {
	case "disable", "allow", "prefer", "require", "verify-ca", "verify-full":
	default:
		return Config{}, fmt.Errorf("DB_SSLMODE is invalid")
	}
	if cfg.Environment == "production" && cfg.Database.SSLMode == "disable" {
		return Config{}, fmt.Errorf("DB_SSLMODE=disable is not allowed in production")
	}
	if cfg.Database.ConnectTimeout, err = durationValue(get, "DB_CONNECT_TIMEOUT", "5s"); err != nil {
		return Config{}, err
	}
	maxConns, err := intValue(get, "DB_MAX_CONNS", "10", 1, 1000)
	if err != nil {
		return Config{}, err
	}
	minConns, err := intValue(get, "DB_MIN_CONNS", "1", 0, 1000)
	if err != nil {
		return Config{}, err
	}
	if minConns > maxConns {
		return Config{}, fmt.Errorf("DB_MIN_CONNS must not exceed DB_MAX_CONNS")
	}
	cfg.Database.MaxConns = int32(maxConns)
	cfg.Database.MinConns = int32(minConns)
	if cfg.Database.MaxConnLifetime, err = durationValue(get, "DB_MAX_CONN_LIFETIME", "1h"); err != nil {
		return Config{}, err
	}
	if cfg.Database.MaxConnIdleTime, err = durationValue(get, "DB_MAX_CONN_IDLE_TIME", "30m"); err != nil {
		return Config{}, err
	}

	cfg.Migrations.Directory = strings.TrimSpace(getOrDefault(get, "MIGRATIONS_DIR", "./migrations"))
	if cfg.Migrations.Directory == "" {
		return Config{}, fmt.Errorf("MIGRATIONS_DIR must not be empty")
	}

	return cfg, nil
}

func getOrDefault(get lookupEnv, key, fallback string) string {
	value, ok := get(key)
	if !ok || strings.TrimSpace(value) == "" {
		return fallback
	}
	return value
}

func requiredValue(get lookupEnv, key string) (string, error) {
	value, ok := get(key)
	value = strings.TrimSpace(value)
	if !ok || value == "" {
		return "", fmt.Errorf("required environment variable %s is missing", key)
	}
	return value, nil
}

func intValue(get lookupEnv, key, fallback string, min, max int) (int, error) {
	parsed, err := strconv.Atoi(getOrDefault(get, key, fallback))
	if err != nil || parsed < min || parsed > max {
		return 0, fmt.Errorf("%s must be an integer between %d and %d", key, min, max)
	}
	return parsed, nil
}

func durationValue(get lookupEnv, key, fallback string) (time.Duration, error) {
	parsed, err := time.ParseDuration(getOrDefault(get, key, fallback))
	if err != nil || parsed <= 0 {
		return 0, fmt.Errorf("%s must be a positive duration", key)
	}
	return parsed, nil
}
