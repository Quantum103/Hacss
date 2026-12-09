package migrations

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestInitialMigrationContainsP00Schema(t *testing.T) {
	upPath := filepath.Join("..", "..", "migrations", "000001_initial_schema.up.sql")
	up, err := os.ReadFile(upPath)
	if err != nil {
		t.Fatalf("read up migration: %v", err)
	}
	content := string(up)
	for _, required := range []string{
		"CREATE TABLE users", "CREATE TABLE sessions", "CREATE TABLE events",
		"CREATE TABLE registrations", "CREATE TABLE moderation_logs",
		"users_email_unique", "registrations_one_active_per_event_student_idx",
		"REFERENCES users(id)", "REFERENCES events(id)", "timestamptz",
	} {
		if !strings.Contains(content, required) {
			t.Errorf("up migration is missing %q", required)
		}
	}
}

func TestInitialMigrationHasDownMigration(t *testing.T) {
	downPath := filepath.Join("..", "..", "migrations", "000001_initial_schema.down.sql")
	down, err := os.ReadFile(downPath)
	if err != nil {
		t.Fatalf("read down migration: %v", err)
	}
	content := string(down)
	for _, table := range []string{"moderation_logs", "registrations", "events", "sessions", "users"} {
		if !strings.Contains(content, "DROP TABLE IF EXISTS "+table) {
			t.Errorf("down migration is missing drop for %s", table)
		}
	}
}
