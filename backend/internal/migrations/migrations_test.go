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

func TestRoleFoundationMigrationDefinesOrganizationsGroupsAndInvites(t *testing.T) {
	upPath := filepath.Join("..", "..", "migrations", "000003_add_role_foundation.up.sql")
	up, err := os.ReadFile(upPath)
	if err != nil {
		t.Fatalf("read role foundation migration: %v", err)
	}
	for _, required := range []string{
		"'curator'", "CREATE TABLE organizations", "CREATE TABLE student_groups",
		"organization_id", "student_group_id", "CREATE TABLE curator_group_assignments",
		"curator_group_single_primary", "CREATE TABLE organizer_invites",
		"organizer_invites_token_hash_length", "organizer_invites_active_expiry_idx",
		"ON CONFLICT DO NOTHING",
	} {
		if !strings.Contains(string(up), required) {
			t.Errorf("role foundation migration is missing %q", required)
		}
	}

	downPath := filepath.Join("..", "..", "migrations", "000003_add_role_foundation.down.sql")
	down, err := os.ReadFile(downPath)
	if err != nil {
		t.Fatalf("read role foundation down migration: %v", err)
	}
	for _, required := range []string{
		"DROP TABLE IF EXISTS organizer_invites",
		"DROP TABLE IF EXISTS curator_group_assignments",
		"DROP TABLE IF EXISTS student_groups",
		"DROP TABLE IF EXISTS organizations",
		"DROP COLUMN IF EXISTS organization_id",
		"DROP COLUMN IF EXISTS student_group_id",
		"role IN ('student', 'organizer', 'admin')",
	} {
		if !strings.Contains(string(down), required) {
			t.Errorf("role foundation down migration is missing %q", required)
		}
	}
}

func TestEventAttendanceAndPrivateReviewsMigration(t *testing.T) {
	upPath := filepath.Join("..", "..", "migrations", "000005_event_attendance_reviews.up.sql")
	up, err := os.ReadFile(upPath)
	if err != nil {
		t.Fatalf("read event feedback migration: %v", err)
	}
	for _, required := range []string{
		"ADD COLUMN attended boolean NOT NULL DEFAULT false",
		"CREATE TABLE event_reviews",
		"registration_id uuid NOT NULL REFERENCES registrations(id)",
		"rating BETWEEN 1 AND 5",
		"advantages text NOT NULL DEFAULT ''",
		"disadvantages text NOT NULL DEFAULT ''",
		"wishes text NOT NULL DEFAULT ''",
		"event_reviews_registration_unique",
	} {
		if !strings.Contains(string(up), required) {
			t.Errorf("event feedback migration is missing %q", required)
		}
	}

	downPath := filepath.Join("..", "..", "migrations", "000005_event_attendance_reviews.down.sql")
	down, err := os.ReadFile(downPath)
	if err != nil {
		t.Fatalf("read event feedback down migration: %v", err)
	}
	for _, required := range []string{
		"DROP TABLE IF EXISTS event_reviews",
		"DROP COLUMN IF EXISTS attended",
	} {
		if !strings.Contains(string(down), required) {
			t.Errorf("event feedback down migration is missing %q", required)
		}
	}
}

func TestEventPosterMigrationAddsSafeBackfilledKeysAndCanBeReversed(t *testing.T) {
	upPath := filepath.Join("..", "..", "migrations", "000006_event_posters.up.sql")
	up, err := os.ReadFile(upPath)
	if err != nil {
		t.Fatalf("read event poster up migration: %v", err)
	}
	for _, required := range []string{
		"ADD COLUMN poster_key varchar(32) NOT NULL DEFAULT 'lab'",
		"WHEN 'sports' THEN 'court'", "WHEN 'cultural' THEN 'cinema'",
		"WHEN 'career' THEN 'career'", "events_poster_key_allowed",
		"'cinema', 'lab', 'court', 'career', 'photo', 'sensor', 'portfolio'",
	} {
		if !strings.Contains(string(up), required) {
			t.Errorf("poster up migration is missing %q", required)
		}
	}
	downPath := filepath.Join("..", "..", "migrations", "000006_event_posters.down.sql")
	down, err := os.ReadFile(downPath)
	if err != nil {
		t.Fatalf("read event poster down migration: %v", err)
	}
	for _, required := range []string{"DROP CONSTRAINT IF EXISTS events_poster_key_allowed", "DROP COLUMN IF EXISTS poster_key"} {
		if !strings.Contains(string(down), required) {
			t.Errorf("poster down migration is missing %q", required)
		}
	}
}
