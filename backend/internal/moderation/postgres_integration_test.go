package moderation

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/jackc/pgx/v5/pgxpool"
)

type moderationPostgresFixture struct {
	pool    *pgxpool.Pool
	adminID string
	ownerID string
}

func newModerationPostgresFixture(t *testing.T) *moderationPostgresFixture {
	t.Helper()
	dsn := os.Getenv("CAMPUS_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set CAMPUS_TEST_DATABASE_URL to run PostgreSQL moderation integration tests")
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

	random := make([]byte, 8)
	if _, err := rand.Read(random); err != nil {
		adminPool.Close()
		t.Fatal(err)
	}
	schema := "campus_moderation_test_" + hex.EncodeToString(random)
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

	applyMigration := func(name string) {
		t.Helper()
		path := filepath.Join("..", "..", "migrations", name)
		contents, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		for _, statement := range strings.Split(string(contents), ";") {
			statement = strings.TrimSpace(statement)
			if statement == "" {
				continue
			}
			if _, err := pool.Exec(ctx, statement); err != nil {
				t.Fatalf("apply migration %s: %v", name, err)
			}
		}
	}
	applyMigration("000001_initial_schema.up.sql")
	applyMigration("000002_add_student_group.up.sql")
	applyMigration("000003_add_role_foundation.up.sql")
	applyMigration("000004_curator_accounts.up.sql")
	applyMigration("000005_event_attendance_reviews.up.sql")
	applyMigration("000006_event_posters.up.sql")

	fixture := &moderationPostgresFixture{pool: pool}
	fixture.ownerID = fixture.addUser(t, "Event owner", "owner@example.test", "organizer")
	fixture.adminID = fixture.addUser(t, "Moderator", "admin@example.test", "admin")
	return fixture
}

func (f *moderationPostgresFixture) addUser(t *testing.T, name, email, role string) string {
	t.Helper()
	var id string
	err := f.pool.QueryRow(context.Background(),
		"INSERT INTO users (full_name, student_group, email, password_hash, role) VALUES ($1, NULL, $2, 'test-hash', $3) RETURNING id::text",
		name, email, role,
	).Scan(&id)
	if err != nil {
		t.Fatalf("insert %s user: %v", role, err)
	}
	return id
}

func (f *moderationPostgresFixture) addPendingEvent(t *testing.T, title string) string {
	t.Helper()
	startsAt := time.Now().UTC().Add(48 * time.Hour)
	endsAt := startsAt.Add(2 * time.Hour)
	var id string
	err := f.pool.QueryRow(context.Background(),
		"INSERT INTO events (organizer_id, title, description, category, location, starts_at, ends_at, status) "+
			"VALUES ($1, $2, 'Moderation integration test', 'educational', 'Campus', $3, $4, 'pending') RETURNING id::text",
		f.ownerID, title, startsAt, endsAt,
	).Scan(&id)
	if err != nil {
		t.Fatalf("insert pending event: %v", err)
	}
	return id
}

func newModerationRepositoryForTest(t *testing.T, pool *pgxpool.Pool) *PostgresRepository {
	t.Helper()
	repository, err := NewPostgresRepository(pool)
	if err != nil {
		t.Fatal(err)
	}
	return repository
}

func TestPostgresTransitionAndLogAreAtomic(t *testing.T) {
	fixture := newModerationPostgresFixture(t)
	repository := newModerationRepositoryForTest(t, fixture.pool)
	eventID := fixture.addPendingEvent(t, "Atomic approve")

	comment := "Reviewed and approved"
	updated, err := repository.Transition(context.Background(), eventID, fixture.adminID, events.StatusApproved, &comment)
	if err != nil {
		t.Fatal(err)
	}
	if updated.Status != events.StatusApproved {
		t.Fatalf("event status = %q, want approved", updated.Status)
	}

	logs, total, err := repository.ListLogs(context.Background(), eventID, LogFilter{Page: 1, PageSize: 10, Order: "asc"})
	if err != nil {
		t.Fatal(err)
	}
	if total != 1 || len(logs) != 1 || logs[0].FromStatus != "pending" || logs[0].ToStatus != "approved" || logs[0].Comment == nil || *logs[0].Comment != comment {
		t.Fatalf("moderation log does not match transition: total=%d logs=%+v", total, logs)
	}

	rollbackEventID := fixture.addPendingEvent(t, "Rollback approve")
	missingActorID := "00000000-0000-4000-8000-000000000001"
	if _, err := repository.Transition(context.Background(), rollbackEventID, missingActorID, events.StatusApproved, nil); err == nil {
		t.Fatal("transition with a missing actor must fail its foreign-key constraint")
	}
	var status string
	if err := fixture.pool.QueryRow(context.Background(), "SELECT status FROM events WHERE id=$1", rollbackEventID).Scan(&status); err != nil {
		t.Fatal(err)
	}
	if status != string(events.StatusPending) {
		t.Fatalf("failed log insert must roll back event status, got %q", status)
	}
	var count int
	if err := fixture.pool.QueryRow(context.Background(), "SELECT count(*) FROM moderation_logs WHERE event_id=$1", rollbackEventID).Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != 0 {
		t.Fatalf("failed moderation must not leave a log, got %d", count)
	}
}

func TestPostgresConcurrentTransitionsSerializeByEventLock(t *testing.T) {
	fixture := newModerationPostgresFixture(t)
	repository := newModerationRepositoryForTest(t, fixture.pool)
	eventID := fixture.addPendingEvent(t, "Concurrent moderation")

	var wait sync.WaitGroup
	results := make(chan error, 2)
	wait.Add(2)
	go func() {
		defer wait.Done()
		_, err := repository.Transition(context.Background(), eventID, fixture.adminID, events.StatusApproved, nil)
		results <- err
	}()
	go func() {
		defer wait.Done()
		reason := "Rejected by concurrent reviewer"
		_, err := repository.Transition(context.Background(), eventID, fixture.adminID, events.StatusRejected, &reason)
		results <- err
	}()
	wait.Wait()
	close(results)

	successes, conflicts := 0, 0
	for err := range results {
		if err == nil {
			successes++
			continue
		}
		var apiErr *events.APIError
		if errors.As(err, &apiErr) && apiErr.Status == http.StatusConflict {
			conflicts++
			continue
		}
		t.Fatalf("unexpected concurrent transition error: %v", err)
	}
	if successes != 1 || conflicts != 1 {
		t.Fatalf("expected one success and one conflict, got success=%d conflicts=%d", successes, conflicts)
	}

	var logCount int
	if err := fixture.pool.QueryRow(context.Background(), "SELECT count(*) FROM moderation_logs WHERE event_id=$1", eventID).Scan(&logCount); err != nil {
		t.Fatal(err)
	}
	if logCount != 1 {
		t.Fatalf("expected exactly one moderation log, got %d", logCount)
	}
}

func TestPostgresTransitionRejectsInvalidTargetAndNonPendingEvent(t *testing.T) {
	fixture := newModerationPostgresFixture(t)
	repository := newModerationRepositoryForTest(t, fixture.pool)
	eventID := fixture.addPendingEvent(t, "Single transition")

	if _, err := repository.Transition(context.Background(), eventID, fixture.adminID, events.StatusDraft, nil); err == nil {
		t.Fatal("unsupported transition target must be rejected")
	}
	if _, err := repository.Transition(context.Background(), eventID, fixture.adminID, events.StatusApproved, nil); err != nil {
		t.Fatal(err)
	}
	reason := "Too late"
	if _, err := repository.Transition(context.Background(), eventID, fixture.adminID, events.StatusRejected, &reason); err == nil {
		t.Fatal("non-pending event must not be moderated again")
	}
}

func TestPostgresListLogsReturnsNotFoundForMissingEvent(t *testing.T) {
	fixture := newModerationPostgresFixture(t)
	repository := newModerationRepositoryForTest(t, fixture.pool)
	_, _, err := repository.ListLogs(context.Background(), "00000000-0000-4000-8000-000000000001", LogFilter{Page: 1, PageSize: 10, Order: "asc"})
	var apiErr *events.APIError
	if !errors.As(err, &apiErr) || apiErr.Status != http.StatusNotFound {
		t.Fatalf("missing event should return 404, got %v", err)
	}
}
