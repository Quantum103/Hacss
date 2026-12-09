package migrations

import (
	"context"
	"database/sql"
	"fmt"
	"net/url"
	"os"
	"path/filepath"

	"github.com/Quantum103/Hacss/backend/internal/config"
	"github.com/Quantum103/Hacss/backend/internal/database"
	"github.com/golang-migrate/migrate/v4"
	migratepostgres "github.com/golang-migrate/migrate/v4/database/postgres"
	_ "github.com/golang-migrate/migrate/v4/source/file"
)

// Run applies or rolls back migrations using a dedicated CLI process.
// The API process intentionally does not run schema changes on startup.
func Run(ctx context.Context, cfg config.Config, direction string, steps int) error {
	if direction != "up" && direction != "down" {
		return fmt.Errorf("migration direction must be up or down")
	}
	if steps < 0 {
		return fmt.Errorf("migration steps must not be negative")
	}

	absoluteDir, err := filepath.Abs(cfg.Migrations.Directory)
	if err != nil {
		return fmt.Errorf("resolve migrations directory: %w", err)
	}
	info, err := os.Stat(absoluteDir)
	if err != nil || !info.IsDir() {
		return fmt.Errorf("migrations directory %q does not exist or is not a directory", absoluteDir)
	}

	db, err := sql.Open("postgres", database.ConnectionString(cfg.Database))
	if err != nil {
		return fmt.Errorf("open migration database connection: %w", err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)

	pingCtx, cancel := context.WithTimeout(ctx, cfg.Database.ConnectTimeout)
	defer cancel()
	if err := db.PingContext(pingCtx); err != nil {
		return fmt.Errorf("connect to PostgreSQL for migrations: %w", err)
	}

	driver, err := migratepostgres.WithInstance(db, &migratepostgres.Config{})
	if err != nil {
		return fmt.Errorf("initialize PostgreSQL migration driver: %w", err)
	}

	sourceURL := (&url.URL{Scheme: "file", Path: filepath.ToSlash(absoluteDir)}).String()
	migration, err := migrate.NewWithDatabaseInstance(sourceURL, "postgres", driver)
	if err != nil {
		return fmt.Errorf("initialize migration engine: %w", err)
	}
	defer func() {
		_, _ = migration.Close()
	}()

	if steps > 0 {
		if direction == "down" {
			steps = -steps
		}
		err = migration.Steps(steps)
	} else if direction == "up" {
		err = migration.Up()
	} else {
		err = migration.Down()
	}
	if err != nil && err != migrate.ErrNoChange {
		return fmt.Errorf("apply %s migrations: %w", direction, err)
	}
	return nil
}
