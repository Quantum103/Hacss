package main

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"strings"

	"github.com/Quantum103/Hacss/backend/internal/auth"
	"github.com/Quantum103/Hacss/backend/internal/config"
	"github.com/Quantum103/Hacss/backend/internal/database"
)

func main() {
	if err := run(); err != nil {
		slog.Error("privileged user creation failed", "error", err)
		os.Exit(1)
	}
}
func run() error {
	role := auth.Role(strings.ToLower(strings.TrimSpace(os.Getenv("CAMPUS_CREATE_USER_ROLE"))))
	email := strings.TrimSpace(os.Getenv("CAMPUS_CREATE_USER_EMAIL"))
	fullName := strings.TrimSpace(os.Getenv("CAMPUS_CREATE_USER_FULL_NAME"))
	password, ok := os.LookupEnv("CAMPUS_CREATE_USER_PASSWORD")
	if !ok || password == "" {
		return fmt.Errorf("CAMPUS_CREATE_USER_PASSWORD must be supplied through a protected environment")
	}
	_ = os.Unsetenv("CAMPUS_CREATE_USER_PASSWORD")
	if role != auth.RoleOrganizer && role != auth.RoleCurator && role != auth.RoleAdmin {
		return fmt.Errorf("CAMPUS_CREATE_USER_ROLE must be organizer, curator, or admin")
	}
	if email == "" || fullName == "" {
		return fmt.Errorf("CAMPUS_CREATE_USER_EMAIL and CAMPUS_CREATE_USER_FULL_NAME are required")
	}
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), cfg.Database.ConnectTimeout)
	defer cancel()
	pool, err := database.NewPool(ctx, cfg.Database)
	if err != nil {
		return err
	}
	defer pool.Close()

	hasher := auth.Argon2idHasher{}
	repository := auth.NewPostgresRepository(pool.Raw())
	service, err := auth.NewService(repository, hasher)
	if err != nil {
		return err
	}
	err = service.CreatePrivilegedUser(ctx, fullName, email, password, role)
	password = ""
	if err != nil {
		return err
	}
	slog.Info("privileged user created", "role", role)
	return nil
}
