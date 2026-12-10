package studentactivity

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/jackc/pgx/v5/pgxpool"
)

func newActivityTestPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	dsn := os.Getenv("CAMPUS_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set CAMPUS_TEST_DATABASE_URL to run PostgreSQL student activity integration tests")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	adminConfig, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	adminPool, err := pgxpool.NewWithConfig(ctx, adminConfig)
	if err != nil {
		t.Fatal(err)
	}
	schema := fmt.Sprintf("campus_student_activity_test_%d", time.Now().UnixNano())
	if _, err := adminPool.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		adminPool.Close()
		t.Fatal(err)
	}
	poolConfig, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		_, _ = adminPool.Exec(context.Background(), "DROP SCHEMA "+schema+" CASCADE")
		adminPool.Close()
		t.Fatal(err)
	}
	poolConfig.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		_, _ = adminPool.Exec(context.Background(), "DROP SCHEMA "+schema+" CASCADE")
		adminPool.Close()
		t.Fatal(err)
	}
	t.Cleanup(func() {
		pool.Close()
		_, _ = adminPool.Exec(context.Background(), "DROP SCHEMA "+schema+" CASCADE")
		adminPool.Close()
	})
	for _, name := range []string{
		"000001_initial_schema.up.sql", "000002_add_student_group.up.sql",
		"000003_add_role_foundation.up.sql", "000004_curator_accounts.up.sql",
		"000005_event_attendance_reviews.up.sql", "000006_event_posters.up.sql",
	} {
		migration, err := os.ReadFile(filepath.Join("..", "..", "migrations", name))
		if err != nil {
			t.Fatal(err)
		}
		for _, statement := range strings.Split(string(migration), ";") {
			statement = strings.TrimSpace(statement)
			if statement == "" {
				continue
			}
			if _, err := pool.Exec(ctx, statement); err != nil {
				t.Fatalf("apply %s: %v", name, err)
			}
		}
	}
	return pool
}

func activityAddUser(t *testing.T, pool *pgxpool.Pool, name, email, role, groupName string) string {
	t.Helper()
	var id string
	if err := pool.QueryRow(context.Background(),
		"INSERT INTO users (full_name,email,password_hash,role,student_group) VALUES ($1,$2,'test-hash',$3,$4) RETURNING id::text",
		name, email, role, nullableGroup(groupName),
	).Scan(&id); err != nil {
		t.Fatalf("insert %s user: %v", role, err)
	}
	return id
}
func nullableGroup(value string) any {
	if value == "" {
		return nil
	}
	return value
}
func activityAddGroup(t *testing.T, pool *pgxpool.Pool, name string) string {
	t.Helper()
	var id string
	if err := pool.QueryRow(context.Background(), "INSERT INTO student_groups(name) VALUES($1) RETURNING id::text", name).Scan(&id); err != nil {
		t.Fatalf("insert group: %v", err)
	}
	return id
}
func activityAddStudent(t *testing.T, pool *pgxpool.Pool, name, email, groupName, groupID string) string {
	t.Helper()
	id := activityAddUser(t, pool, name, email, "student", groupName)
	if _, err := pool.Exec(context.Background(), "UPDATE users SET student_group_id=$2 WHERE id=$1", id, groupID); err != nil {
		t.Fatalf("assign student group: %v", err)
	}
	return id
}
func activityAddEvent(t *testing.T, pool *pgxpool.Pool, organizerID, title, category string, startsAt, endsAt time.Time) string {
	t.Helper()
	var id string
	if err := pool.QueryRow(context.Background(),
		"INSERT INTO events (organizer_id,title,description,category,location,starts_at,ends_at,status) "+
			"VALUES ($1,$2,'Student activity test',$3,'Campus',$4,$5,'approved') RETURNING id::text",
		organizerID, title, category, startsAt, endsAt,
	).Scan(&id); err != nil {
		t.Fatalf("insert event: %v", err)
	}
	return id
}
func activityAddRegistration(t *testing.T, pool *pgxpool.Pool, eventID, studentID, status string, attended bool) {
	t.Helper()
	if _, err := pool.Exec(context.Background(),
		"INSERT INTO registrations(event_id,student_id,status,attended,cancelled_at) "+
			"VALUES($1,$2,$3,$4,CASE WHEN $3::varchar='cancelled' THEN clock_timestamp() ELSE NULL END)",
		eventID, studentID, status, attended,
	); err != nil {
		t.Fatalf("insert registration: %v", err)
	}
}

func TestPostgresStudentActivityScopesStudentsAndComputesHistoryAndAttendance(t *testing.T) {
	pool := newActivityTestPool(t)
	ctx := context.Background()
	now := time.Now().UTC().Truncate(time.Microsecond)
	adminID := activityAddUser(t, pool, "Admin", "activity-admin@example.test", "admin", "")
	curatorID := activityAddUser(t, pool, "Curator A", "activity-curator-a@example.test", "curator", "")
	otherCuratorID := activityAddUser(t, pool, "Curator B", "activity-curator-b@example.test", "curator", "")
	organizerID := activityAddUser(t, pool, "Organizer", "activity-organizer@example.test", "organizer", "")
	groupA := activityAddGroup(t, pool, "ACTIVITY-A")
	groupB := activityAddGroup(t, pool, "ACTIVITY-B")
	for _, item := range []struct{ curator, group string }{{curatorID, groupA}, {otherCuratorID, groupB}} {
		if _, err := pool.Exec(ctx, "INSERT INTO curator_group_assignments(curator_id,student_group_id,assigned_by_admin_id) VALUES($1,$2,$3)", item.curator, item.group, adminID); err != nil {
			t.Fatal(err)
		}
	}
	studentA := activityAddStudent(t, pool, "Student A", "activity-student-a@example.test", "ACTIVITY-A", groupA)
	studentB := activityAddStudent(t, pool, "Student B", "activity-student-b@example.test", "ACTIVITY-B", groupB)

	eventEducational := activityAddEvent(t, pool, organizerID, "Finished educational", "educational", now.Add(-72*time.Hour), now.Add(-70*time.Hour))
	eventSports := activityAddEvent(t, pool, organizerID, "Finished sports", "sports", now.Add(-48*time.Hour), now.Add(-46*time.Hour))
	eventCancelled := activityAddEvent(t, pool, organizerID, "Cancelled signup", "educational", now.Add(-24*time.Hour), now.Add(-22*time.Hour))
	eventFuture := activityAddEvent(t, pool, organizerID, "Future signup", "educational", now.Add(24*time.Hour), now.Add(26*time.Hour))
	activityAddRegistration(t, pool, eventEducational, studentA, "active", true)
	activityAddRegistration(t, pool, eventSports, studentA, "active", false)
	activityAddRegistration(t, pool, eventCancelled, studentA, "cancelled", false)
	activityAddRegistration(t, pool, eventFuture, studentA, "active", false)
	activityAddRegistration(t, pool, eventEducational, studentB, "active", true)

	repository, err := NewPostgresRepository(pool)
	if err != nil {
		t.Fatal(err)
	}
	result, err := repository.GetCuratorStudentActivity(ctx, curatorID, studentA, Filter{})
	if err != nil {
		t.Fatal(err)
	}
	if result.Student.ID != studentA || result.Group.ID != groupA {
		t.Fatalf("wrong student or group returned: %+v", result)
	}
	if result.Statistics.Registrations != 3 || result.Statistics.Visits != 1 || result.Statistics.AttendanceRate != 50 {
		t.Fatalf("unexpected statistics (3 active, 1 visited of 2 completed): %+v", result.Statistics)
	}
	if len(result.History) != 4 {
		t.Fatalf("cancelled and future entries must be included in history; got %d", len(result.History))
	}
	foundCancelled := false
	for _, item := range result.History {
		if item.RegistrationStatus == "cancelled" {
			foundCancelled = true
		}
	}
	if !foundCancelled {
		t.Fatal("cancelled registration missing from history")
	}

	if _, err := repository.GetCuratorStudentActivity(ctx, curatorID, studentB, Filter{}); err == nil {
		t.Fatal("curator must not read a student outside assigned groups")
	} else {
		var apiErr *events.APIError
		if !errors.As(err, &apiErr) || apiErr.Status != http.StatusNotFound {
			t.Fatalf("unexpected cross-group error: %v", err)
		}
	}

	adminResult, err := repository.GetAdminStudentActivity(ctx, groupB, studentB, Filter{})
	if err != nil {
		t.Fatalf("admin should read student from another group: %v", err)
	}
	if adminResult.Student.ID != studentB || adminResult.Group.ID != groupB {
		t.Fatalf("admin received wrong student: %+v", adminResult)
	}
	if _, err := repository.GetAdminStudentActivity(ctx, groupB, studentA, Filter{}); err == nil {
		t.Fatal("admin endpoint must reject a student/group mismatch")
	} else {
		var apiErr *events.APIError
		if !errors.As(err, &apiErr) || apiErr.Status != http.StatusNotFound {
			t.Fatalf("unexpected group mismatch error: %v", err)
		}
	}

	category := events.CategoryEducational
	filtered, err := repository.GetCuratorStudentActivity(ctx, curatorID, studentA, Filter{Category: &category})
	if err != nil {
		t.Fatal(err)
	}
	if filtered.Statistics.Registrations != 2 || filtered.Statistics.Visits != 1 || len(filtered.History) != 3 {
		t.Fatalf("category filter returned unexpected results: %+v", filtered)
	}
}
