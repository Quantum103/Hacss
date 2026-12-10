package events_test

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Quantum103/Hacss/backend/internal/auth"
	"github.com/Quantum103/Hacss/backend/internal/config"
	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/Quantum103/Hacss/backend/internal/httpserver"
	"github.com/Quantum103/Hacss/backend/internal/moderation"
	"github.com/jackc/pgx/v5/pgxpool"
)

type fixture struct {
	pool       *pgxpool.Pool
	organizer  string
	other      string
	unassigned string
	admin      string
	student    string
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	dsn := os.Getenv("CAMPUS_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set CAMPUS_TEST_DATABASE_URL to run PostgreSQL integration tests")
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
		t.Fatal(err)
	}
	schema := "campus_events_test_" + fmt.Sprintf("%x", random)
	if _, err := adminPool.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		adminPool.Close()
		t.Fatal(err)
	}

	poolConfig, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	poolConfig.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		_, _ = adminPool.Exec(context.Background(), "DROP SCHEMA "+schema+" CASCADE")
		adminPool.Close()
		t.Fatal(err)
	}

	applyMigration := func(name string) {
		t.Helper()
		path := filepath.Join("..", "..", "migrations", name)
		raw, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		for _, statement := range strings.Split(string(raw), ";") {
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

	f := &fixture{pool: pool}
	f.organizer = f.addUser(t, "Owner", "organizer@example.test", "organizer")
	f.other = f.addUser(t, "Other", "other@example.test", "organizer")
	f.unassigned = f.addUser(t, "Unassigned", "unassigned@example.test", "organizer")
	f.admin = f.addUser(t, "Admin", "admin@example.test", "admin")
	f.student = f.addUser(t, "Student", "student@example.test", "student")
	var organizationID string
	if err := pool.QueryRow(context.Background(),
		"INSERT INTO organizations (name) VALUES ('Events integration organization') RETURNING id::text",
	).Scan(&organizationID); err != nil {
		t.Fatal(err)
	}
	// Both coordinators intentionally share one organization. Organization assignment
	// enables coordinator operations but must not broaden event ownership.
	for _, organizerID := range []string{f.organizer, f.other} {
		if _, err := pool.Exec(context.Background(), "UPDATE users SET organization_id=$2 WHERE id=$1", organizerID, organizationID); err != nil {
			t.Fatal(err)
		}
	}

	t.Cleanup(func() {
		pool.Close()
		_, _ = adminPool.Exec(context.Background(), "DROP SCHEMA "+schema+" CASCADE")
		adminPool.Close()
	})
	return f
}

func (f *fixture) addUser(t *testing.T, name, email, role string) string {
	t.Helper()
	group := any(nil)
	if role == "student" {
		group = "TEST-01"
	}
	var id string
	err := f.pool.QueryRow(context.Background(),
		"INSERT INTO users (full_name,student_group,email,password_hash,role) VALUES ($1,$2,$3,'test-hash',$4) RETURNING id::text",
		name, group, email, role,
	).Scan(&id)
	if err != nil {
		t.Fatalf("insert %s user: %v", role, err)
	}
	return id
}

func (f *fixture) addEvent(t *testing.T, owner, title, description, category, status string, startsAt, endsAt time.Time, capacity *int) string {
	t.Helper()
	var id string
	err := f.pool.QueryRow(context.Background(),
		"INSERT INTO events (organizer_id,title,description,category,location,starts_at,ends_at,capacity,status) "+
			"VALUES ($1,$2,$3,$4,'Main building',$5,$6,$7,$8) RETURNING id::text",
		owner, title, description, category, startsAt, endsAt, capacity, status,
	).Scan(&id)
	if err != nil {
		t.Fatalf("insert event %q: %v", title, err)
	}
	return id
}

func eventService(t *testing.T, f *fixture) *events.Service {
	t.Helper()
	repository, err := events.NewPostgresRepository(f.pool)
	if err != nil {
		t.Fatal(err)
	}
	service, err := events.NewService(repository)
	if err != nil {
		t.Fatal(err)
	}
	return service
}

func moderationService(t *testing.T, f *fixture, es *events.Service) *moderation.Service {
	t.Helper()
	repository, err := moderation.NewPostgresRepository(f.pool)
	if err != nil {
		t.Fatal(err)
	}
	service, err := moderation.NewService(repository, es)
	if err != nil {
		t.Fatal(err)
	}
	return service
}

func futureRange(offset time.Duration) (time.Time, time.Time) {
	start := time.Now().UTC().Add(offset).Truncate(time.Second)
	return start, start.Add(2 * time.Hour)
}

func TestPublicFeedFiltersSearchAndPaginationUseTheSameConditions(t *testing.T) {
	f := newFixture(t)
	service := eventService(t, f)
	start1, end1 := futureRange(48 * time.Hour)
	start2, end2 := futureRange(72 * time.Hour)
	start3, end3 := futureRange(96 * time.Hour)
	startPending, endPending := futureRange(24 * time.Hour)
	endedStart := time.Now().UTC().Add(-48 * time.Hour)
	endedEnd := time.Now().UTC().Add(-46 * time.Hour)

	f.addEvent(t, f.organizer, "Open day", "needle in description", "educational", "approved", start1, end1, nil)
	f.addEvent(t, f.organizer, "Needle title", "Second event description", "educational", "approved", start2, end2, nil)
	f.addEvent(t, f.organizer, "Sports day", "sports description", "sports", "approved", start3, end3, nil)
	f.addEvent(t, f.organizer, "Hidden needle", "not public", "educational", "pending", startPending, endPending, nil)
	f.addEvent(t, f.organizer, "Finished needle", "already finished", "educational", "approved", endedStart, endedEnd, nil)

	from := start1.Add(-time.Hour)
	to := start2.Add(time.Hour)
	filter := events.Filter{
		Page: 1, PageSize: 1, Query: "needle", Category: "educational",
		DateFrom: &from, DateTo: &to, Sort: "startsAt", Order: "asc",
	}
	items, total, err := service.ListPublic(context.Background(), filter)
	if err != nil {
		t.Fatal(err)
	}
	if total != 2 || len(items) != 1 {
		t.Fatalf("combined filters/pagination mismatch: total=%d pageItems=%d", total, len(items))
	}
	if items[0].Title != "Open day" {
		t.Fatalf("expected earliest matching event, got %q", items[0].Title)
	}
	filter.Page = 2
	secondPage, secondTotal, err := service.ListPublic(context.Background(), filter)
	if err != nil {
		t.Fatal(err)
	}
	if secondTotal != total || len(secondPage) != 1 || secondPage[0].Title != "Needle title" {
		t.Fatalf("page two mismatch: total=%d events=%+v", secondTotal, secondPage)
	}

	filter.Page, filter.PageSize, filter.Query = 1, 20, "needle in description"
	search, searchTotal, err := service.ListPublic(context.Background(), filter)
	if err != nil {
		t.Fatal(err)
	}
	if searchTotal != 1 || search[0].Title != "Open day" {
		t.Fatalf("description search failed: total=%d events=%+v", searchTotal, search)
	}
}

func TestPublicDetailsHideNonApprovedEvents(t *testing.T) {
	f := newFixture(t)
	service := eventService(t, f)
	start, end := futureRange(24 * time.Hour)
	pendingID := f.addEvent(t, f.organizer, "Hidden", "pending description", "educational", "pending", start, end, nil)
	_, err := service.GetPublic(context.Background(), pendingID)
	var apiErr *events.APIError
	if !errors.As(err, &apiErr) || apiErr.Status != http.StatusNotFound {
		t.Fatalf("non-public event detail must be hidden as 404, got %v", err)
	}
}

func TestOrganizerCreateOwnershipSubmitAndApprovedEditAreAtomic(t *testing.T) {
	f := newFixture(t)
	service := eventService(t, f)
	modService := moderationService(t, f, service)
	var apiErr *events.APIError
	start, end := futureRange(48 * time.Hour)
	created, err := service.Create(context.Background(), f.organizer, events.CreateInput{
		Title: "Draft event", Description: "Description", Category: events.CategoryEducational,
		Location: "Campus", StartsAt: start, EndsAt: end,
	})
	if err != nil {
		t.Fatal(err)
	}
	if created.Status != events.StatusDraft {
		t.Fatalf("new event must be draft, got %s", created.Status)
	}
	if _, err := service.GetOrganizer(context.Background(), f.other, created.ID); !errors.As(err, &apiErr) || apiErr.Status != http.StatusNotFound {
		t.Fatalf("other organizer must receive 404: %v", err)
	}
	hijackTitle := "Foreign event takeover"
	if _, err := service.Update(context.Background(), f.other, created.ID, events.Patch{Title: &hijackTitle}); !errors.As(err, &apiErr) || apiErr.Status != http.StatusNotFound {
		t.Fatalf("other organizer must not edit a foreign event and must receive 404: %v", err)
	}
	owned, ownedTotal, err := service.ListOrganizer(context.Background(), f.organizer, events.Filter{Page: 1, PageSize: 20, Sort: "createdAt", Order: "desc"})
	if err != nil {
		t.Fatal(err)
	}
	if ownedTotal != 1 || len(owned) != 1 || owned[0].ID != created.ID {
		t.Fatalf("organizer list must be owner-scoped: %+v", owned)
	}

	submitted, err := service.Submit(context.Background(), f.organizer, created.ID)
	if err != nil {
		t.Fatal(err)
	}
	if submitted.Status != events.StatusPending {
		t.Fatalf("submit must transition draft to pending, got %s", submitted.Status)
	}
	if _, err := service.Submit(context.Background(), f.organizer, created.ID); !errors.As(err, &apiErr) || apiErr.Status != http.StatusConflict {
		t.Fatalf("pending event cannot be submitted again: %v", err)
	}
	logs, logTotal, err := modService.ListLogs(context.Background(), created.ID, moderation.LogFilter{Page: 1, PageSize: 20, Order: "asc"})
	if err != nil {
		t.Fatal(err)
	}
	if logTotal != 1 || len(logs) != 1 || logs[0].FromStatus != "draft" || logs[0].ToStatus != "pending" {
		t.Fatalf("submit moderation log missing: %+v", logs)
	}

	approvedStart, approvedEnd := futureRange(96 * time.Hour)
	approvedID := f.addEvent(t, f.organizer, "Approved event", "Before edit", "educational", "approved", approvedStart, approvedEnd, nil)
	title := "Edited approved event"
	updated, err := service.Update(context.Background(), f.organizer, approvedID, events.Patch{Title: &title})
	if err != nil {
		t.Fatal(err)
	}
	if updated.Status != events.StatusPending || updated.Title != title {
		t.Fatalf("editing approved event must return it to pending: %+v", updated)
	}
	logs, logTotal, err = modService.ListLogs(context.Background(), approvedID, moderation.LogFilter{Page: 1, PageSize: 20, Order: "asc"})
	if err != nil {
		t.Fatal(err)
	}
	if logTotal != 1 || logs[0].FromStatus != "approved" || logs[0].ToStatus != "pending" {
		t.Fatalf("approved edit log missing: %+v", logs)
	}
}

func TestCapacityCannotBeLowerThanActiveRegistrations(t *testing.T) {
	f := newFixture(t)
	service := eventService(t, f)
	start, end := futureRange(36 * time.Hour)
	capacity := 2
	eventID := f.addEvent(t, f.organizer, "Limited event", "Capacity", "sports", "draft", start, end, &capacity)
	secondStudent := f.addUser(t, "Second student", "second-student@example.test", "student")
	for _, studentID := range []string{f.student, secondStudent} {
		_, err := f.pool.Exec(context.Background(),
			"INSERT INTO registrations (event_id,student_id,status) VALUES ($1,$2,'active')", eventID, studentID)
		if err != nil {
			t.Fatal(err)
		}
	}
	tooSmall := 1
	_, err := service.Update(context.Background(), f.organizer, eventID, events.Patch{CapacitySet: true, Capacity: &tooSmall})
	var apiErr *events.APIError
	if !errors.As(err, &apiErr) || apiErr.Status != http.StatusConflict || apiErr.Code != "capacity_below_active_registrations" {
		t.Fatalf("capacity reduction below active count must conflict, got %v", err)
	}
}

func TestModerationApproveRejectReasonAndInvalidTransitions(t *testing.T) {
	f := newFixture(t)
	es := eventService(t, f)
	ms := moderationService(t, f, es)
	start, end := futureRange(36 * time.Hour)
	approveID := f.addEvent(t, f.organizer, "Approve", "Desc", "educational", "pending", start, end, nil)

	approved, err := ms.Approve(context.Background(), approveID, f.admin, "Meets requirements")
	if err != nil {
		t.Fatal(err)
	}
	if approved.Status != events.StatusApproved {
		t.Fatalf("expected approved, got %s", approved.Status)
	}
	if _, err := ms.Approve(context.Background(), approveID, f.admin, ""); err == nil {
		t.Fatal("approved event cannot be approved a second time")
	} else {
		var apiErr *events.APIError
		if !errors.As(err, &apiErr) || apiErr.Code != "invalid_event_transition" {
			t.Fatalf("unexpected second approve error: %v", err)
		}
	}
	logs, total, err := ms.ListLogs(context.Background(), approveID, moderation.LogFilter{Page: 1, PageSize: 20, Order: "asc"})
	if err != nil {
		t.Fatal(err)
	}
	if total != 1 || logs[0].FromStatus != "pending" || logs[0].ToStatus != "approved" || logs[0].Comment == nil || *logs[0].Comment != "Meets requirements" {
		t.Fatalf("approve log mismatch: %+v", logs)
	}

	rejectID := f.addEvent(t, f.organizer, "Reject", "Desc", "career", "pending", start, end, nil)
	pendingID := f.addEvent(t, f.organizer, "Still queued", "Desc", "sports", "pending", start, end, nil)
	if _, err := ms.Reject(context.Background(), rejectID, f.admin, "  "); err == nil {
		t.Fatal("rejection without a reason must fail")
	} else {
		var apiErr *events.APIError
		if !errors.As(err, &apiErr) || apiErr.Status != http.StatusUnprocessableEntity {
			t.Fatalf("unexpected missing reason error: %v", err)
		}
	}
	rejected, err := ms.Reject(context.Background(), rejectID, f.admin, "Missing location")
	if err != nil {
		t.Fatal(err)
	}
	if rejected.Status != events.StatusRejected {
		t.Fatalf("expected rejected, got %s", rejected.Status)
	}
	logs, total, err = ms.ListLogs(context.Background(), rejectID, moderation.LogFilter{Page: 1, PageSize: 20, Order: "asc"})
	if err != nil {
		t.Fatal(err)
	}
	if total != 1 || logs[0].ToStatus != "rejected" || logs[0].Comment == nil || *logs[0].Comment != "Missing location" {
		t.Fatalf("reject log mismatch: %+v", logs)
	}

	items, count, err := ms.ListEvents(context.Background(), events.Filter{Page: 1, PageSize: 20, Status: "pending", Sort: "createdAt", Order: "asc"})
	if err != nil {
		t.Fatal(err)
	}
	if count != 1 || len(items) != 1 || items[0].ID != pendingID {
		t.Fatalf("admin pending filter must return only the event still queued: count=%d items=%+v", count, items)
	}
}

func TestModerationTransitionAndLogRollbackTogetherWhenLogInsertFails(t *testing.T) {
	f := newFixture(t)
	es := eventService(t, f)
	ms := moderationService(t, f, es)
	start, end := futureRange(48 * time.Hour)
	eventID := f.addEvent(t, f.organizer, "Atomic log", "Desc", "educational", "pending", start, end, nil)

	_, err := ms.Approve(context.Background(), eventID, "00000000-0000-4000-8000-000000000001", "Approved")
	if err == nil {
		t.Fatal("moderation log with a non-existent actor must fail")
	}
	var status string
	if err := f.pool.QueryRow(context.Background(), "SELECT status FROM events WHERE id=$1", eventID).Scan(&status); err != nil {
		t.Fatal(err)
	}
	if status != "pending" {
		t.Fatalf("event status update must roll back with failed log insert, got %s", status)
	}
	var logCount int
	if err := f.pool.QueryRow(context.Background(), "SELECT count(*) FROM moderation_logs WHERE event_id=$1", eventID).Scan(&logCount); err != nil {
		t.Fatal(err)
	}
	if logCount != 0 {
		t.Fatalf("failed moderation must not leave a log row, got %d", logCount)
	}
}

func TestConcurrentApproveAndRejectOnlyAllowOneTransition(t *testing.T) {
	f := newFixture(t)
	es := eventService(t, f)
	ms := moderationService(t, f, es)
	start, end := futureRange(48 * time.Hour)
	eventID := f.addEvent(t, f.organizer, "Concurrent moderation", "Desc", "sports", "pending", start, end, nil)

	var wg sync.WaitGroup
	errs := make(chan error, 2)
	wg.Add(2)
	go func() {
		defer wg.Done()
		_, err := ms.Approve(context.Background(), eventID, f.admin, "Approved")
		errs <- err
	}()
	go func() {
		defer wg.Done()
		_, err := ms.Reject(context.Background(), eventID, f.admin, "Rejected")
		errs <- err
	}()
	wg.Wait()
	close(errs)

	successes, conflicts := 0, 0
	for err := range errs {
		if err == nil {
			successes++
			continue
		}
		var apiErr *events.APIError
		if errors.As(err, &apiErr) && apiErr.Status == http.StatusConflict {
			conflicts++
			continue
		}
		t.Fatalf("unexpected concurrent moderation result: %v", err)
	}
	if successes != 1 || conflicts != 1 {
		t.Fatalf("event row lock must serialize status changes; success=%d conflicts=%d", successes, conflicts)
	}
	var logCount int
	if err := f.pool.QueryRow(context.Background(), "SELECT count(*) FROM moderation_logs WHERE event_id=$1", eventID).Scan(&logCount); err != nil {
		t.Fatal(err)
	}
	if logCount != 1 {
		t.Fatalf("exactly one moderation log expected, got %d", logCount)
	}
}

func TestOrganizerEditRacingWithApprovalRemainsConsistent(t *testing.T) {
	f := newFixture(t)
	es := eventService(t, f)
	ms := moderationService(t, f, es)
	start, end := futureRange(72 * time.Hour)
	eventID := f.addEvent(t, f.organizer, "Race edit", "Before", "educational", "pending", start, end, nil)
	title := "Concurrent edit"

	var wg sync.WaitGroup
	errs := make(chan error, 2)
	wg.Add(2)
	go func() {
		defer wg.Done()
		_, err := es.Update(context.Background(), f.organizer, eventID, events.Patch{Title: &title})
		errs <- err
	}()
	go func() {
		defer wg.Done()
		_, err := ms.Approve(context.Background(), eventID, f.admin, "Reviewed")
		errs <- err
	}()
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatalf("serialized edit/approval should both complete: %v", err)
		}
	}

	var status string
	if err := f.pool.QueryRow(context.Background(), "SELECT status FROM events WHERE id=$1", eventID).Scan(&status); err != nil {
		t.Fatal(err)
	}
	if status != "pending" && status != "approved" {
		t.Fatalf("unexpected final status %q", status)
	}
	var logCount int
	if err := f.pool.QueryRow(context.Background(), "SELECT count(*) FROM moderation_logs WHERE event_id=$1", eventID).Scan(&logCount); err != nil {
		t.Fatal(err)
	}
	if status == "approved" && logCount != 1 {
		t.Fatalf("approved final state must have one transition log, got %d", logCount)
	}
	if status == "pending" && logCount != 2 {
		t.Fatalf("approved-then-edited final state must have both logs, got %d", logCount)
	}
}

type poolPinger struct{ pool *pgxpool.Pool }

func (p poolPinger) Ping(ctx context.Context) error { return p.pool.Ping(ctx) }

func TestHTTPAuthenticationRBACAndCSRFUseExistingAuthMiddleware(t *testing.T) {
	f := newFixture(t)
	authRepository := auth.NewPostgresRepository(f.pool)
	authService, err := auth.NewService(authRepository, auth.Argon2idHasher{})
	if err != nil {
		t.Fatal(err)
	}
	security := config.SecurityConfig{
		AllowedOrigins:    []string{"https://campus.example.test"},
		SessionCookieName: "campus_session",
	}
	authHandler := auth.NewHandler(authService, security)

	eventRepo, err := events.NewPostgresRepository(f.pool)
	if err != nil {
		t.Fatal(err)
	}
	eventService, err := events.NewService(eventRepo)
	if err != nil {
		t.Fatal(err)
	}
	eventHandler, err := events.NewHandler(eventService)
	if err != nil {
		t.Fatal(err)
	}
	modRepo, err := moderation.NewPostgresRepository(f.pool)
	if err != nil {
		t.Fatal(err)
	}
	modService, err := moderation.NewService(modRepo, eventService)
	if err != nil {
		t.Fatal(err)
	}
	modHandler, err := moderation.NewHandler(modService)
	if err != nil {
		t.Fatal(err)
	}

	router := httpserver.NewRouter(
		slog.New(slog.NewTextHandler(io.Discard, nil)),
		poolPinger{pool: f.pool},
		time.Second,
		httpserver.RouterOptions{
			AllowedOrigins:    security.AllowedOrigins,
			AuthHandler:       authHandler,
			EventsHandler:     eventHandler,
			ModerationHandler: modHandler,
		},
	)

	studentCookie, studentCSRF := createSession(t, f, f.student)
	organizerCookie, organizerCSRF := createSession(t, f, f.organizer)
	unassignedCookie, unassignedCSRF := createSession(t, f, f.unassigned)
	adminCookie, adminCSRF := createSession(t, f, f.admin)

	request := func(method, path string, body []byte, cookie, csrf string, withOrigin bool) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, path, bytes.NewReader(body))
		if len(body) > 0 {
			req.Header.Set("Content-Type", "application/json")
		}
		if cookie != "" {
			req.AddCookie(&http.Cookie{Name: "campus_session", Value: cookie})
		}
		if csrf != "" {
			req.Header.Set("X-CSRF-Token", csrf)
		}
		if withOrigin {
			req.Header.Set("Origin", security.AllowedOrigins[0])
		}
		recorder := httptest.NewRecorder()
		router.ServeHTTP(recorder, req)
		return recorder
	}

	if got := request(http.MethodGet, "/api/v1/events", nil, "", "", false); got.Code != http.StatusOK {
		t.Fatalf("public feed should not require auth, got %d: %s", got.Code, got.Body.String())
	}
	if got := request(http.MethodGet, "/api/v1/organizer/events", nil, studentCookie, "", false); got.Code != http.StatusForbidden {
		t.Fatalf("student must not access organizer endpoints, got %d", got.Code)
	}
	if got := request(http.MethodGet, "/api/v1/admin/events", nil, organizerCookie, "", false); got.Code != http.StatusForbidden {
		t.Fatalf("organizer must not access admin endpoints, got %d", got.Code)
	}

	start, end := futureRange(24 * time.Hour)
	body, _ := json.Marshal(map[string]any{
		"title": "HTTP event", "description": "Created over HTTP", "category": "educational",
		"location": "Campus", "startsAt": start.Format(time.RFC3339), "endsAt": end.Format(time.RFC3339), "capacity": nil,
	})
	if got := request(http.MethodPost, "/api/v1/organizer/events", body, studentCookie, studentCSRF, true); got.Code != http.StatusForbidden {
		t.Fatalf("student must not create organizer events, got %d", got.Code)
	}
	if got := request(http.MethodPost, "/api/v1/organizer/events", body, organizerCookie, "", true); got.Code != http.StatusForbidden {
		t.Fatalf("mutating organizer endpoint must require CSRF, got %d", got.Code)
	}
	created := request(http.MethodPost, "/api/v1/organizer/events", body, organizerCookie, organizerCSRF, true)
	if created.Code != http.StatusCreated {
		t.Fatalf("organizer should create event with valid session+CSRF, got %d: %s", created.Code, created.Body.String())
	}
	var createResponse map[string]any
	if err := json.Unmarshal(created.Body.Bytes(), &createResponse); err != nil {
		t.Fatal(err)
	}
	data := createResponse["data"].(map[string]any)
	eventID := data["id"].(string)
	status := data["status"].(string)
	if status != "draft" || !events.IsUUID(eventID) {
		t.Fatalf("unexpected create response: %+v", createResponse)
	}

	unassignedChecks := []struct {
		method string
		path   string
		body   []byte
		csrf   string
	}{
		{method: http.MethodGet, path: "/api/v1/organizer/events"},
		{method: http.MethodPost, path: "/api/v1/organizer/events", body: body, csrf: unassignedCSRF},
		{method: http.MethodGet, path: "/api/v1/organizer/events/" + eventID},
		{method: http.MethodPatch, path: "/api/v1/organizer/events/" + eventID, body: []byte(`{"title":"Unauthorized change"}`), csrf: unassignedCSRF},
		{method: http.MethodPost, path: "/api/v1/organizer/events/" + eventID + "/submit", csrf: unassignedCSRF},
	}
	for _, check := range unassignedChecks {
		if got := request(check.method, check.path, check.body, unassignedCookie, check.csrf, check.csrf != ""); got.Code != http.StatusForbidden ||
			!strings.Contains(got.Body.String(), "organization_required") {
			t.Errorf("unassigned coordinator %s %s must receive 403 organization_required, got %d: %s",
				check.method, check.path, got.Code, got.Body.String())
		}
	}

	unsafeBody := bytes.Replace(body, []byte("\"capacity\":null"), []byte("\"capacity\":null,\"status\":\"approved\",\"organizerId\":\"00000000-0000-4000-8000-000000000001\""), 1)
	if got := request(http.MethodPost, "/api/v1/organizer/events", unsafeBody, organizerCookie, organizerCSRF, true); got.Code != http.StatusBadRequest {
		t.Fatalf("client-supplied organizerId/status must be rejected, got %d", got.Code)
	}

	submitted := request(http.MethodPost, "/api/v1/organizer/events/"+eventID+"/submit", nil, organizerCookie, organizerCSRF, true)
	if submitted.Code != http.StatusOK {
		t.Fatalf("submit failed: %d %s", submitted.Code, submitted.Body.String())
	}
	if got := request(http.MethodPost, "/api/v1/admin/events/"+eventID+"/approve", nil, adminCookie, "", true); got.Code != http.StatusForbidden {
		t.Fatalf("admin moderation must require CSRF, got %d", got.Code)
	}
	if got := request(http.MethodPost, "/api/v1/admin/events/"+eventID+"/approve", nil, adminCookie, adminCSRF, true); got.Code != http.StatusOK {
		t.Fatalf("admin approve failed: %d %s", got.Code, got.Body.String())
	}
	if got := request(http.MethodGet, "/api/v1/organizer/events/"+eventID, nil, studentCookie, "", false); got.Code != http.StatusForbidden {
		t.Fatalf("student must not read organizer event endpoint, got %d", got.Code)
	}
}

func createSession(t *testing.T, f *fixture, userID string) (string, string) {
	t.Helper()
	tokenBytes := make([]byte, 32)
	csrfBytes := make([]byte, 32)
	if _, err := rand.Read(tokenBytes); err != nil {
		t.Fatal(err)
	}
	if _, err := rand.Read(csrfBytes); err != nil {
		t.Fatal(err)
	}
	token := base64.RawURLEncoding.EncodeToString(tokenBytes)
	csrf := base64.RawURLEncoding.EncodeToString(csrfBytes)
	tokenHash := sha256.Sum256([]byte(token))
	csrfHash := sha256.Sum256([]byte(csrf))
	_, err := f.pool.Exec(context.Background(),
		"INSERT INTO sessions (user_id,token_hash,csrf_token_hash,expires_at) VALUES ($1,$2,$3,clock_timestamp()+interval '1 hour')",
		userID, tokenHash[:], csrfHash[:],
	)
	if err != nil {
		t.Fatal(err)
	}
	return token, csrf
}

func TestPublicPastScopeReturnsOnlyCompletedApprovedEvents(t *testing.T) {
	f := newFixture(t)
	service := eventService(t, f)
	pastStart := time.Now().UTC().Add(-48 * time.Hour)
	pastEnd := pastStart.Add(2 * time.Hour)
	futureStart, futureEnd := futureRange(48 * time.Hour)
	pendingStart := pastStart.Add(-24 * time.Hour)
	pendingEnd := pendingStart.Add(2 * time.Hour)
	pastID := f.addEvent(t, f.organizer, "Finished public event", "Finished description", "educational", "approved", pastStart, pastEnd, nil)
	otherPastStart := pastStart.Add(24 * time.Hour)
	otherPastID := f.addEvent(t, f.organizer, "Another finished event", "Another description", "sports", "approved", otherPastStart, otherPastStart.Add(2*time.Hour), nil)
	f.addEvent(t, f.organizer, "Future public event", "Future description", "educational", "approved", futureStart, futureEnd, nil)
	f.addEvent(t, f.organizer, "Finished pending event", "Private description", "educational", "pending", pendingStart, pendingEnd, nil)

	items, total, err := service.ListPublic(context.Background(), events.Filter{Page: 1, PageSize: 20, Scope: "past", Category: "educational", Sort: "startsAt", Order: "desc"})
	if err != nil {
		t.Fatal(err)
	}
	if total != 1 || len(items) != 1 {
		t.Fatalf("past scope/category returned total=%d items=%d; want one published completed educational event", total, len(items))
	}
	firstPage, pageTotal, err := service.ListPublic(context.Background(), events.Filter{Page: 1, PageSize: 1, Scope: "past", Sort: "startsAt", Order: "desc"})
	if err != nil {
		t.Fatal(err)
	}
	secondPage, _, err := service.ListPublic(context.Background(), events.Filter{Page: 2, PageSize: 1, Scope: "past", Sort: "startsAt", Order: "desc"})
	if err != nil {
		t.Fatal(err)
	}
	if pageTotal != 2 || len(firstPage) != 1 || len(secondPage) != 1 || firstPage[0].ID != otherPastID || secondPage[0].ID != pastID {
		t.Fatalf("past event pagination mismatch: total=%d page1=%+v page2=%+v", pageTotal, firstPage, secondPage)
	}
	if items[0].ID != pastID || items[0].Status != events.StatusCompleted || items[0].PosterKey != "lab" {
		t.Fatalf("past event status or legacy poster fallback is wrong: %+v", items[0])
	}
	publicDetail, err := service.GetPublic(context.Background(), pastID)
	if err != nil {
		t.Fatal(err)
	}
	if publicDetail.Status != events.StatusCompleted {
		t.Fatalf("public detail status=%q, want completed", publicDetail.Status)
	}
	var persistedStatus string
	if err := f.pool.QueryRow(context.Background(), "SELECT status FROM events WHERE id=$1", pastID).Scan(&persistedStatus); err != nil {
		t.Fatal(err)
	}
	if persistedStatus != "approved" {
		t.Fatalf("public completion must not change moderation status in DB, got %q", persistedStatus)
	}
}

func TestEventPosterKeyPersistsOnCreateAndUpdate(t *testing.T) {
	f := newFixture(t)
	service := eventService(t, f)
	start, end := futureRange(48 * time.Hour)
	created, err := service.Create(context.Background(), f.organizer, events.CreateInput{
		Title: "Poster persistence", Description: "A poster key is persisted with the event.",
		Category: events.CategoryEducational, Location: "Campus", PosterKey: "sensor", StartsAt: start, EndsAt: end,
	})
	if err != nil {
		t.Fatal(err)
	}
	if created.PosterKey != "sensor" {
		t.Fatalf("create returned poster key %q, want sensor", created.PosterKey)
	}
	updatedKey := "portfolio"
	updated, err := service.Update(context.Background(), f.organizer, created.ID, events.Patch{PosterKey: &updatedKey})
	if err != nil {
		t.Fatal(err)
	}
	if updated.PosterKey != updatedKey {
		t.Fatalf("update returned poster key %q, want %q", updated.PosterKey, updatedKey)
	}
	var stored string
	if err := f.pool.QueryRow(context.Background(), "SELECT poster_key FROM events WHERE id=$1", created.ID).Scan(&stored); err != nil {
		t.Fatal(err)
	}
	if stored != updatedKey {
		t.Fatalf("database poster key=%q, want %q", stored, updatedKey)
	}
}

func TestEventPosterMigrationCanBeReversedAndReapplied(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()
	start, end := futureRange(48 * time.Hour)
	eventID := f.addEvent(t, f.organizer, "Legacy sports poster", "Compatibility test", "sports", "approved", start, end, nil)
	apply := func(name string) {
		t.Helper()
		contents, err := os.ReadFile(filepath.Join("..", "..", "migrations", name))
		if err != nil {
			t.Fatalf("read migration %s: %v", name, err)
		}
		for _, statement := range strings.Split(string(contents), ";") {
			statement = strings.TrimSpace(statement)
			if statement == "" {
				continue
			}
			if _, err := f.pool.Exec(ctx, statement); err != nil {
				t.Fatalf("execute migration %s: %v", name, err)
			}
		}
	}
	apply("000006_event_posters.down.sql")
	var exists bool
	if err := f.pool.QueryRow(ctx,
		"SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='events' AND column_name='poster_key')",
	).Scan(&exists); err != nil {
		t.Fatal(err)
	}
	if exists {
		t.Fatal("down migration did not remove poster_key")
	}
	apply("000006_event_posters.up.sql")
	var posterKey string
	if err := f.pool.QueryRow(ctx, "SELECT poster_key FROM events WHERE id=$1", eventID).Scan(&posterKey); err != nil {
		t.Fatal(err)
	}
	if posterKey != "court" {
		t.Fatalf("reapplied migration backfilled legacy sports poster as %q, want court", posterKey)
	}
}
