package main

import (
	"context"
	"flag"
	"log/slog"
	"os"

	"github.com/Quantum103/Hacss/backend/internal/config"
	"github.com/Quantum103/Hacss/backend/internal/migrations"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	direction := flag.String("direction", "up", "Migration direction: up or down")
	steps := flag.Int("steps", 0, "Optional number of migrations to apply (0 means all)")
	flag.Parse()

	cfg, err := config.Load()
	if err != nil {
		logger.Error("invalid configuration", "error", err)
		os.Exit(2)
	}
	if err := migrations.Run(context.Background(), cfg, *direction, *steps); err != nil {
		logger.Error("migration command failed", "direction", *direction, "error", err)
		os.Exit(1)
	}
	logger.Info("database migrations completed", "direction", *direction, "steps", *steps)
}
