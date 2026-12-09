package registrations_test

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/csv"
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
	"github.com/Quantum103/Hacss/backend/internal/registrations"
	"github.com/jackc/pgx/v5/pgxpool"
)

type registrationFixture struct {
	pool                  *pgxpool.Pool
	adminID               string
	organizerID           string
	otherOrganizerID      string
	unassignedOrganizerID string
	studentID             string
	otherStudentID        string
}

func newRegistrationFixture(t *testing.T) *registrationFixture {
	t.Helper()
	dsn := os.Getenv("CAMPUS_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set CAMPUS_TEST_DATABASE_URL to run PostgreSQL registrations integration tests")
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
	schema := "campus_registrations_test_" + strings.ToLower(base64.RawURLEncoding.EncodeToString(random))
	schema = strings.ReplaceAll(schema, "-", "a")
	schema = strings.ReplaceAll(schema, "_", "b")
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

	f := &registrationFixture{pool: pool}
	f.adminID = f.addUser(t, "Admin", "admin@example.test", "admin", "")
	f.organizerID = f.addUser(t, "Organizer", "organizer@example.test", "organizer", "")
	f.otherOrganizerID = f.addUser(t, "Other Organizer", "other-organizer@example.test", "organizer", "")
	f.unassignedOrganizerID = f.addUser(t, "Unassigned Organizer", "unassigned-organizer@example.test", "organizer", "")
	var organizationID string
	if err := pool.QueryRow(context.Background(),
		"INSERT INTO organizations (name) VALUES ('Registrations integration organization') RETURNING id::text",
	).Scan(&organizationID); err != nil {
		t.Fatal(err)
	}
	// Same-organization coordinators still have disjoint event ownership.
	for _, organizerID := range []string{f.organizerID, f.otherOrganizerID} {
		if _, err := pool.Exec(context.Background(), "UPDATE users SET organization_id=$2 WHERE id=$1", organizerID, organizationID); err != nil {
			t.Fatal(err)
		}
	}
	f.studentID = f.addUser(t, "Student One", "student-one@example.test", "student", "CS-01")
	f.otherStudentID = f.addUser(t, "Student Two", "student-two@example.test", "student", "CS-02")
	return f
}

func (f *registrationFixture) addUser(t *testing.T, name, email, role, group string) string {
	t.Helper()
	var groupValue any
	if group != "" {
		groupValue = group
	}
	var id string
	err := f.pool.QueryRow(context.Background(),
		"INSERT INTO users (full_name, student_group, email, password_hash, role) "+
			"VALUES ($1,$2,$3,'test-hash',$4) RETURNING id::text",
		name, groupValue, email, role,
	).Scan(&id)
	if err != nil {
		t.Fatalf("insert %s user: %v", role, err)
	}
	return id
}

func (f *registrationFixture) addEvent(t *testing.T, ownerID, title, status string, startsAt time.Time, capacity *int) string {
	t.Helper()
	var id string
	err := f.pool.QueryRow(context.Background(),
		"INSERT INTO events (organizer_id,title,description,category,location,starts_at,ends_at,capacity,status) "+
			"VALUES ($1,$2,'Registration test','educational','Campus',$3,$4,$5,$6) RETURNING id::text",
		ownerID, title, startsAt, startsAt.Add(2*time.Hour), capacity, status,
	).Scan(&id)
	if err != nil {
		t.Fatalf("insert %s event: %v", status, err)
	}
	return id
}

func newRegistrationService(t *testing.T, pool *pgxpool.Pool) *registrations.Service {
	t.Helper()
	repository, err := registrations.NewPostgresRepository(pool)
	if err != nil {
		t.Fatal(err)
	}
	service, err := registrations.NewService(repository)
	if err != nil {
		t.Fatal(err)
	}
	return service
}

func futureStart() time.Time {
	return time.Now().UTC().Add(48 * time.Hour).Truncate(time.Microsecond)
}

func expectAPIError(t *testing.T, err error, status int, code string) {
	t.Helper()
	var apiErr *events.APIError
	if !errors.As(err, &apiErr) {
		t.Fatalf("expected API error %s, got %v", code, err)
	}
	if apiErr.Status != status || apiErr.Code != code {
		t.Fatalf("API error = (%d, %s), want (%d, %s)", apiErr.Status, apiErr.Code, status, code)
	}
}

func TestPostgresRegistrationLifecycleAvailabilityAndCapacity(t *testing.T) {
	f := newRegistrationFixture(t)
	service := newRegistrationService(t, f.pool)
	start := futureStart()
	capacity := 2
	eventID := f.addEvent(t, f.organizerID, "Lifecycle", "approved", start, &capacity)

	first, err := service.Register(context.Background(), eventID, f.studentID)
	if err != nil {
		t.Fatal(err)
	}
	if first.Status != registrations.StatusActive || first.CancelledAt != nil {
		t.Fatalf("unexpected first registration: %+v", first)
	}
	_, err = service.Register(context.Background(), eventID, f.studentID)
	expectAPIError(t, err, http.StatusConflict, "already_registered")

	cancelled, err := service.Cancel(context.Background(), eventID, f.studentID)
	if err != nil {
		t.Fatal(err)
	}
	if cancelled.Status != registrations.StatusCancelled || cancelled.CancelledAt == nil {
		t.Fatalf("cancellation did not preserve cancellation timestamp: %+v", cancelled)
	}
	_, err = service.Cancel(context.Background(), eventID, f.studentID)
	expectAPIError(t, err, http.StatusNotFound, "registration_not_found")

	second, err := service.Register(context.Background(), eventID, f.studentID)
	if err != nil {
		t.Fatal(err)
	}
	if second.ID == first.ID {
		t.Fatal("re-registration after cancellation must create a new history row")
	}
	var historyCount, activeCount, cancelledCount int
	if err := f.pool.QueryRow(context.Background(),
		"SELECT count(*), count(*) FILTER (WHERE status='active'), count(*) FILTER (WHERE status='cancelled') "+
			"FROM registrations WHERE event_id=$1 AND student_id=$2",
		eventID, f.studentID,
	).Scan(&historyCount, &activeCount, &cancelledCount); err != nil {
		t.Fatal(err)
	}
	if historyCount != 2 || activeCount != 1 || cancelledCount != 1 {
		t.Fatalf("unexpected registration history: total=%d active=%d cancelled=%d", historyCount, activeCount, cancelledCount)
	}

	for _, status := range []string{"pending", "rejected"} {
		id := f.addEvent(t, f.organizerID, "Unavailable "+status, status, start, nil)
		_, err := service.Register(context.Background(), id, f.otherStudentID)
		expectAPIError(t, err, http.StatusConflict, "event_not_available")
	}
	startedID := f.addEvent(t, f.organizerID, "Already started", "approved", time.Now().UTC().Add(-time.Hour), nil)
	_, err = service.Register(context.Background(), startedID, f.otherStudentID)
	expectAPIError(t, err, http.StatusConflict, "event_not_available")

	one := 1
	fullID := f.addEvent(t, f.organizerID, "Capacity one", "approved", start, &one)
	if _, err := service.Register(context.Background(), fullID, f.studentID); err != nil {
		t.Fatal(err)
	}
	_, err = service.Register(context.Background(), fullID, f.otherStudentID)
	expectAPIError(t, err, http.StatusConflict, "capacity_reached")

	cancelEventID := f.addEvent(t, f.organizerID, "Cancellation closes at start", "approved", start, nil)
	if _, err := service.Register(context.Background(), cancelEventID, f.studentID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(context.Background(),
		"UPDATE events SET starts_at=clock_timestamp()-interval '1 minute' WHERE id=$1", cancelEventID,
	); err != nil {
		t.Fatal(err)
	}
	_, err = service.Cancel(context.Background(), cancelEventID, f.studentID)
	expectAPIError(t, err, http.StatusConflict, "event_not_available")
}

func TestPostgresConcurrentRegistrationsNeverExceedCapacity(t *testing.T) {
	f := newRegistrationFixture(t)
	service := newRegistrationService(t, f.pool)
	capacity := 3
	eventID := f.addEvent(t, f.organizerID, "Concurrent", "approved", futureStart(), &capacity)

	const contenders = 12
	studentIDs := make([]string, 0, contenders)
	for i := 0; i < contenders; i++ {
		studentIDs = append(studentIDs, f.addUser(t,
			"Concurrent Student", strings.ToLower(strings.ReplaceAll(strings.ReplaceAll(base64.RawURLEncoding.EncodeToString([]byte{byte(i + 1), 0x7f, 0x22, 0x33}), "-", "a"), "_", "b"))+"@example.test",
			"student", "CS-99"))
	}

	var wait sync.WaitGroup
	results := make(chan error, contenders)
	for _, studentID := range studentIDs {
		wait.Add(1)
		go func(id string) {
			defer wait.Done()
			_, err := service.Register(context.Background(), eventID, id)
			results <- err
		}(studentID)
	}
	wait.Wait()
	close(results)

	successes, full := 0, 0
	for err := range results {
		if err == nil {
			successes++
			continue
		}
		var apiErr *events.APIError
		if errors.As(err, &apiErr) && apiErr.Status == http.StatusConflict && apiErr.Code == "capacity_reached" {
			full++
			continue
		}
		t.Fatalf("unexpected concurrent registration error: %v", err)
	}
	if successes != capacity || full != contenders-capacity {
		t.Fatalf("expected %d successful and %d full responses, got %d and %d", capacity, contenders-capacity, successes, full)
	}
	var activeCount int
	if err := f.pool.QueryRow(context.Background(),
		"SELECT count(*) FROM registrations WHERE event_id=$1 AND status='active'", eventID,
	).Scan(&activeCount); err != nil {
		t.Fatal(err)
	}
	if activeCount != capacity {
		t.Fatalf("active registrations exceeded or missed capacity: got %d, capacity %d", activeCount, capacity)
	}
}

func TestPostgresMineAndParticipantScopes(t *testing.T) {
	f := newRegistrationFixture(t)
	service := newRegistrationService(t, f.pool)
	eventA := f.addEvent(t, f.organizerID, "Owner A", "approved", futureStart(), nil)
	eventB := f.addEvent(t, f.otherOrganizerID, "Owner B", "approved", futureStart(), nil)

	if _, err := service.Register(context.Background(), eventA, f.studentID); err != nil {
		t.Fatal(err)
	}
	mine, total, err := service.ListMine(context.Background(), f.studentID, registrations.Filter{
		Page: 1, PageSize: 20, Order: "desc",
	})
	if err != nil {
		t.Fatal(err)
	}
	if total != 1 || len(mine) != 1 || mine[0].Registration.EventID != eventA {
		t.Fatalf("student should see only own event registration: total=%d data=%+v", total, mine)
	}
	otherMine, otherTotal, err := service.ListMine(context.Background(), f.otherStudentID, registrations.Filter{
		Page: 1, PageSize: 20, Order: "desc",
	})
	if err != nil {
		t.Fatal(err)
	}
	if otherTotal != 0 || len(otherMine) != 0 {
		t.Fatalf("another student must not see the first student's registrations: %+v", otherMine)
	}

	filter := registrations.Filter{Page: 1, PageSize: 20, Status: registrations.StatusActive, Order: "desc"}
	participants, count, err := service.ListParticipants(context.Background(), eventA, registrations.ScopeOrganizer, f.organizerID, filter)
	if err != nil {
		t.Fatal(err)
	}
	if count != 1 || len(participants) != 1 || participants[0].Student.ID != f.studentID {
		t.Fatalf("owner participant list mismatch: %+v", participants)
	}
	_, _, err = service.ListParticipants(context.Background(), eventA, registrations.ScopeOrganizer, f.otherOrganizerID, filter)
	expectAPIError(t, err, http.StatusNotFound, "not_found")

	adminParticipants, adminCount, err := service.ListParticipants(context.Background(), eventA, registrations.ScopeAdmin, f.adminID, filter)
	if err != nil {
		t.Fatal(err)
	}
	if adminCount != 1 || len(adminParticipants) != 1 {
		t.Fatalf("admin should see participants of any event: %+v", adminParticipants)
	}
	_, _, err = service.ListParticipants(context.Background(), eventB, registrations.ScopeAdmin, f.adminID, filter)
	if err != nil {
		t.Fatalf("admin should access another event even when it has no registrations: %v", err)
	}
}

type poolPinger struct {
	pool *pgxpool.Pool
}

func (p poolPinger) Ping(ctx context.Context) error {
	return p.pool.Ping(ctx)
}

func createTestSession(t *testing.T, f *registrationFixture, userID string) (string, string) {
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
		"INSERT INTO sessions (user_id,token_hash,csrf_token_hash,expires_at) "+
			"VALUES ($1,$2,$3,clock_timestamp()+interval '1 hour')",
		userID, tokenHash[:], csrfHash[:],
	)
	if err != nil {
		t.Fatal(err)
	}
	return token, csrf
}

func TestHTTPRegistrationIsolationOrganizerOwnershipAdminAndCSV(t *testing.T) {
	f := newRegistrationFixture(t)
	maliciousStudent := f.addUser(t, `=HYPERLINK("https://bad.example";"click")`,
		"formula-student@example.test", "student", " @SUM(1+1)")
	eventID := f.addEvent(t, f.organizerID, "+CMD('bad')", "approved", futureStart(), nil)

	authService, err := auth.NewService(auth.NewPostgresRepository(f.pool), auth.Argon2idHasher{})
	if err != nil {
		t.Fatal(err)
	}
	security := config.SecurityConfig{
		AllowedOrigins:    []string{"https://campus.example.test"},
		SessionCookieName: "campus_session",
	}
	authHandler := auth.NewHandler(authService, security)
	registrationRepository, err := registrations.NewPostgresRepository(f.pool)
	if err != nil {
		t.Fatal(err)
	}
	registrationService, err := registrations.NewService(registrationRepository)
	if err != nil {
		t.Fatal(err)
	}
	registrationHandler, err := registrations.NewHandler(registrationService)
	if err != nil {
		t.Fatal(err)
	}
	router := httpserver.NewRouter(
		slog.New(slog.NewTextHandler(io.Discard, nil)),
		poolPinger{pool: f.pool},
		time.Second,
		httpserver.RouterOptions{
			AuthHandler:          authHandler,
			RegistrationsHandler: registrationHandler,
		},
	)

	studentCookie, studentCSRF := createTestSession(t, f, maliciousStudent)
	otherStudentCookie, _ := createTestSession(t, f, f.otherStudentID)
	organizerCookie, _ := createTestSession(t, f, f.organizerID)
	otherOrganizerCookie, _ := createTestSession(t, f, f.otherOrganizerID)
	unassignedOrganizerCookie, _ := createTestSession(t, f, f.unassignedOrganizerID)
	adminCookie, _ := createTestSession(t, f, f.adminID)

	request := func(method, path, cookie, csrf string) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, path, bytes.NewReader(nil))
		if cookie != "" {
			req.AddCookie(&http.Cookie{Name: "campus_session", Value: cookie})
		}
		if csrf != "" {
			req.Header.Set("X-CSRF-Token", csrf)
			req.Header.Set("Origin", security.AllowedOrigins[0])
		}
		recorder := httptest.NewRecorder()
		router.ServeHTTP(recorder, req)
		return recorder
	}

	created := request(http.MethodPost, "/api/v1/events/"+eventID+"/registrations", studentCookie, studentCSRF)
	if created.Code != http.StatusCreated {
		t.Fatalf("student registration failed: %d %s", created.Code, created.Body.String())
	}
	if got := request(http.MethodGet, "/api/v1/events/"+eventID+"/registrations/me", studentCookie, ""); got.Code != http.StatusOK || !strings.Contains(got.Body.String(), `"status":"active"`) {
		t.Fatalf("student should see own registration status: %d %s", got.Code, got.Body.String())
	}
	if got := request(http.MethodGet, "/api/v1/events/"+eventID+"/registrations/me", otherStudentCookie, ""); got.Code != http.StatusOK || !strings.Contains(got.Body.String(), `"data":null`) {
		t.Fatalf("student status endpoint must not reveal other participants: %d %s", got.Code, got.Body.String())
	}
	if got := request(http.MethodGet, "/api/v1/me/registrations", otherStudentCookie, ""); got.Code != http.StatusOK || !strings.Contains(got.Body.String(), `"totalItems":0`) {
		t.Fatalf("student list must be scoped to current student: %d %s", got.Code, got.Body.String())
	}

	ownerList := request(http.MethodGet, "/api/v1/organizer/events/"+eventID+"/registrations", organizerCookie, "")
	if ownerList.Code != http.StatusOK || !strings.Contains(ownerList.Body.String(), "formula-student@example.test") {
		t.Fatalf("event owner should see participant details: %d %s", ownerList.Code, ownerList.Body.String())
	}
	foreignList := request(http.MethodGet, "/api/v1/organizer/events/"+eventID+"/registrations", otherOrganizerCookie, "")
	if foreignList.Code != http.StatusNotFound {
		t.Fatalf("coordinator in the same organization must still receive 404 for another owner's event, got %d: %s", foreignList.Code, foreignList.Body.String())
	}
	foreignCSV := request(http.MethodGet, "/api/v1/organizer/events/"+eventID+"/registrations/export.csv", otherOrganizerCookie, "")
	if foreignCSV.Code != http.StatusNotFound {
		t.Fatalf("coordinator in the same organization must receive 404 for another owner's CSV, got %d: %s", foreignCSV.Code, foreignCSV.Body.String())
	}
	for _, path := range []string{
		"/api/v1/organizer/events/" + eventID + "/registrations",
		"/api/v1/organizer/events/" + eventID + "/registrations/export.csv",
	} {
		if got := request(http.MethodGet, path, unassignedOrganizerCookie, ""); got.Code != http.StatusForbidden ||
			!strings.Contains(got.Body.String(), "organization_required") {
			t.Errorf("unassigned coordinator %s must receive 403 organization_required, got %d: %s", path, got.Code, got.Body.String())
		}
	}
	if got := request(http.MethodGet, "/api/v1/admin/events/"+eventID+"/registrations", adminCookie, ""); got.Code != http.StatusOK || !strings.Contains(got.Body.String(), "formula-student@example.test") {
		t.Fatalf("admin should see participants for any event: %d %s", got.Code, got.Body.String())
	}
	if got := request(http.MethodGet, "/api/v1/admin/events/"+eventID+"/registrations", studentCookie, ""); got.Code != http.StatusForbidden {
		t.Fatalf("student must not access admin registrations: %d", got.Code)
	}
	if got := request(http.MethodGet, "/api/v1/organizer/events/"+eventID+"/registrations", studentCookie, ""); got.Code != http.StatusForbidden {
		t.Fatalf("student must not access organizer registrations: %d", got.Code)
	}

	for _, path := range []string{
		"/api/v1/organizer/events/" + eventID + "/registrations/export.csv",
		"/api/v1/admin/events/" + eventID + "/registrations/export.csv",
	} {
		cookie := organizerCookie
		if strings.Contains(path, "/admin/") {
			cookie = adminCookie
		}
		exported := request(http.MethodGet, path, cookie, "")
		if exported.Code != http.StatusOK {
			t.Fatalf("CSV export %s failed: %d %s", path, exported.Code, exported.Body.String())
		}
		if exported.Header().Get("Content-Type") != "text/csv; charset=utf-8" {
			t.Fatalf("unexpected CSV Content-Type: %q", exported.Header().Get("Content-Type"))
		}
		if !strings.Contains(exported.Header().Get("Content-Disposition"), "attachment;") {
			t.Fatalf("CSV must be downloaded as an attachment: %q", exported.Header().Get("Content-Disposition"))
		}
		body := exported.Body.Bytes()
		if !bytes.HasPrefix(body, []byte{0xEF, 0xBB, 0xBF}) || !bytes.Contains(body, []byte("sep=;\r\n")) {
			t.Fatalf("CSV BOM or Excel separator directive is missing: %q", body)
		}
		text := string(body)
		if !strings.Contains(text, "'=HYPERLINK") || !strings.Contains(text, "' @SUM") || !strings.Contains(text, "'+CMD") {
			t.Fatalf("CSV formula injection protection is missing: %q", text)
		}
		if strings.Contains(strings.ReplaceAll(text, "\r\n", ""), "\n") {
			t.Fatalf("CSV must use CRLF line endings: %q", text)
		}
	}
}

func TestHTTPRegistrationCancellationAndRoleRestrictions(t *testing.T) {
	f := newRegistrationFixture(t)
	service := newRegistrationService(t, f.pool)
	eventID := f.addEvent(t, f.organizerID, "Cancel endpoint", "approved", futureStart(), nil)
	authService, err := auth.NewService(auth.NewPostgresRepository(f.pool), auth.Argon2idHasher{})
	if err != nil {
		t.Fatal(err)
	}
	security := config.SecurityConfig{
		AllowedOrigins:    []string{"https://campus.example.test"},
		SessionCookieName: "campus_session",
	}
	authHandler := auth.NewHandler(authService, security)
	handler, err := registrations.NewHandler(service)
	if err != nil {
		t.Fatal(err)
	}
	router := httpserver.NewRouter(
		slog.New(slog.NewTextHandler(io.Discard, nil)),
		poolPinger{pool: f.pool},
		time.Second,
		httpserver.RouterOptions{AuthHandler: authHandler, RegistrationsHandler: handler},
	)
	studentCookie, studentCSRF := createTestSession(t, f, f.studentID)
	organizerCookie, organizerCSRF := createTestSession(t, f, f.organizerID)

	call := func(method, path, cookie, csrf string) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, path, nil)
		req.AddCookie(&http.Cookie{Name: "campus_session", Value: cookie})
		if csrf != "" {
			req.Header.Set("X-CSRF-Token", csrf)
			req.Header.Set("Origin", security.AllowedOrigins[0])
		}
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}
	if got := call(http.MethodPost, "/api/v1/events/"+eventID+"/registrations", organizerCookie, organizerCSRF); got.Code != http.StatusForbidden {
		t.Fatalf("organizer cannot register as a student: %d %s", got.Code, got.Body.String())
	}
	if got := call(http.MethodPost, "/api/v1/events/"+eventID+"/registrations", studentCookie, ""); got.Code != http.StatusForbidden {
		t.Fatalf("registration mutation must require CSRF: %d", got.Code)
	}
	if got := call(http.MethodPost, "/api/v1/events/"+eventID+"/registrations", studentCookie, studentCSRF); got.Code != http.StatusCreated {
		t.Fatalf("valid student registration failed: %d %s", got.Code, got.Body.String())
	}
	cancelled := call(http.MethodDelete, "/api/v1/events/"+eventID+"/registrations/me", studentCookie, studentCSRF)
	if cancelled.Code != http.StatusOK || !strings.Contains(cancelled.Body.String(), `"status":"cancelled"`) {
		t.Fatalf("student cancellation failed: %d %s", cancelled.Code, cancelled.Body.String())
	}
}

func decodeCSVExport(t *testing.T, body []byte) [][]string {
	t.Helper()
	if !bytes.HasPrefix(body, []byte{0xEF, 0xBB, 0xBF}) {
		t.Fatal("CSV response is missing UTF-8 BOM")
	}
	payload := string(body[3:])
	if !strings.HasPrefix(payload, "sep=;\r\n") {
		t.Fatalf("CSV response is missing the Excel separator directive: %q", payload[:min(len(payload), 20)])
	}
	payload = strings.TrimPrefix(payload, "sep=;\r\n")
	if strings.Contains(strings.ReplaceAll(payload, "\r\n", ""), "\n") {
		t.Fatal("CSV response contains non-CRLF line endings")
	}
	reader := csv.NewReader(strings.NewReader(payload))
	reader.Comma = ';'
	records, err := reader.ReadAll()
	if err != nil {
		t.Fatalf("parse exported CSV: %v", err)
	}
	for index, record := range records {
		if len(record) != 7 {
			t.Fatalf("CSV record %d has %d columns, want 7: %#v", index, len(record), record)
		}
	}
	return records
}

func TestHTTPCSVExportFiltersAllRecordsAndEnforcesAccess(t *testing.T) {
	f := newRegistrationFixture(t)
	eventTitle := "Проверка полного CSV-экспорта"
	eventID := f.addEvent(t, f.organizerID, eventTitle, "approved", futureStart(), nil)
	otherEventID := f.addEvent(t, f.otherOrganizerID, "Чужое мероприятие", "approved", futureStart(), nil)

	firstRegisteredAt := time.Date(2026, 12, 9, 10, 0, 0, 0, time.UTC)
	const activeParticipants = 105
	for index := 1; index <= activeParticipants; index++ {
		name := fmt.Sprintf("Участник %03d", index)
		group := fmt.Sprintf("ИС-%02d", index%10)
		email := fmt.Sprintf("csv-student-%03d@example.test", index)
		if index == 1 {
			name = "Иван Иванов"
			group = "ИС-21"
			email = "ivan-csv@example.test"
		}
		studentID := f.addUser(t, name, email, "student", group)
		registeredAt := firstRegisteredAt.Add(time.Duration(index-1) * time.Minute)
		if _, err := f.pool.Exec(context.Background(),
			"INSERT INTO registrations (event_id, student_id, status, created_at) VALUES ($1,$2,'active',$3)",
			eventID, studentID, registeredAt,
		); err != nil {
			t.Fatalf("insert active registration %d: %v", index, err)
		}
	}

	cancelledAt := time.Date(2026, 12, 9, 12, 0, 0, 0, time.UTC)
	cancelledRegisteredAt := time.Date(2026, 12, 9, 9, 0, 0, 0, time.UTC)
	for _, studentID := range []string{f.studentID, f.otherStudentID} {
		if _, err := f.pool.Exec(context.Background(),
			"INSERT INTO registrations (event_id, student_id, status, created_at, cancelled_at) VALUES ($1,$2,'cancelled',$3,$4)",
			eventID, studentID, cancelledRegisteredAt, cancelledAt,
		); err != nil {
			t.Fatalf("insert cancelled registration: %v", err)
		}
	}

	authService, err := auth.NewService(auth.NewPostgresRepository(f.pool), auth.Argon2idHasher{})
	if err != nil {
		t.Fatal(err)
	}
	security := config.SecurityConfig{
		AllowedOrigins:    []string{"https://campus.example.test"},
		SessionCookieName: "campus_session",
	}
	authHandler := auth.NewHandler(authService, security)
	registrationRepository, err := registrations.NewPostgresRepository(f.pool)
	if err != nil {
		t.Fatal(err)
	}
	registrationService, err := registrations.NewService(registrationRepository)
	if err != nil {
		t.Fatal(err)
	}
	registrationHandler, err := registrations.NewHandler(registrationService)
	if err != nil {
		t.Fatal(err)
	}
	router := httpserver.NewRouter(
		slog.New(slog.NewTextHandler(io.Discard, nil)),
		poolPinger{pool: f.pool},
		time.Second,
		httpserver.RouterOptions{
			AuthHandler:          authHandler,
			RegistrationsHandler: registrationHandler,
		},
	)

	ownerCookie, _ := createTestSession(t, f, f.organizerID)
	foreignOrganizerCookie, _ := createTestSession(t, f, f.otherOrganizerID)
	adminCookie, _ := createTestSession(t, f, f.adminID)
	studentCookie, _ := createTestSession(t, f, f.studentID)

	request := func(path, cookie string) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, path, nil)
		if cookie != "" {
			req.AddCookie(&http.Cookie{Name: "campus_session", Value: cookie})
		}
		recorder := httptest.NewRecorder()
		router.ServeHTTP(recorder, req)
		return recorder
	}

	organizerPath := "/api/v1/organizer/events/" + eventID + "/registrations/export.csv"
	adminPath := "/api/v1/admin/events/" + eventID + "/registrations/export.csv"
	if got := request(organizerPath, ""); got.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated organizer export must return 401, got %d", got.Code)
	}
	if got := request(organizerPath, studentCookie); got.Code != http.StatusForbidden {
		t.Fatalf("student organizer export must return 403, got %d", got.Code)
	}
	if got := request(adminPath, studentCookie); got.Code != http.StatusForbidden {
		t.Fatalf("student admin export must return 403, got %d", got.Code)
	}
	if got := request(organizerPath, foreignOrganizerCookie); got.Code != http.StatusNotFound {
		t.Fatalf("foreign organizer export must return 404, got %d", got.Code)
	}

	ownerResponse := request(organizerPath, ownerCookie)
	if ownerResponse.Code != http.StatusOK {
		t.Fatalf("owner export failed: %d %s", ownerResponse.Code, ownerResponse.Body.String())
	}
	if ownerResponse.Header().Get("Content-Type") != "text/csv; charset=utf-8" {
		t.Fatalf("unexpected CSV Content-Type: %q", ownerResponse.Header().Get("Content-Type"))
	}
	if !strings.Contains(ownerResponse.Header().Get("Content-Disposition"), "attachment;") {
		t.Fatalf("CSV must be an attachment: %q", ownerResponse.Header().Get("Content-Disposition"))
	}
	if ownerResponse.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("CSV must disable caching, got %q", ownerResponse.Header().Get("Cache-Control"))
	}
	activeRecords := decodeCSVExport(t, ownerResponse.Body.Bytes())
	if len(activeRecords) != activeParticipants+1 {
		t.Fatalf("default active export returned %d records, want header + %d participants", len(activeRecords), activeParticipants)
	}
	if strings.Join(activeRecords[0], "|") != "student_name|student_group|email|event_title|status|registered_at|cancelled_at" {
		t.Fatalf("unexpected CSV columns: %#v", activeRecords[0])
	}
	first := activeRecords[1]
	if first[0] != "Иван Иванов" || first[1] != "ИС-21" || first[2] != "ivan-csv@example.test" ||
		first[3] != eventTitle || first[4] != "active" || first[5] != firstRegisteredAt.Format(time.RFC3339) || first[6] != "" {
		t.Fatalf("CSV values do not match the PostgreSQL records: %#v", first)
	}
	if strings.Contains(string(ownerResponse.Body.Bytes()), "password_hash") ||
		strings.Contains(string(ownerResponse.Body.Bytes()), "token_hash") ||
		strings.Contains(string(ownerResponse.Body.Bytes()), "csrf_token_hash") {
		t.Fatal("CSV must not expose internal authentication data")
	}

	cancelledResponse := request(organizerPath+"?status=cancelled", ownerCookie)
	if cancelledResponse.Code != http.StatusOK {
		t.Fatalf("cancelled CSV export failed: %d %s", cancelledResponse.Code, cancelledResponse.Body.String())
	}
	cancelledRecords := decodeCSVExport(t, cancelledResponse.Body.Bytes())
	if len(cancelledRecords) != 3 {
		t.Fatalf("cancelled filter returned %d records, want header + 2 cancelled rows", len(cancelledRecords))
	}
	if cancelledRecords[1][4] != "cancelled" || cancelledRecords[1][5] != cancelledRegisteredAt.Format(time.RFC3339) ||
		cancelledRecords[1][6] != cancelledAt.Format(time.RFC3339) {
		t.Fatalf("cancelled registration fields are incorrect: %#v", cancelledRecords[1])
	}

	if got := request(organizerPath+"?status=unknown", ownerCookie); got.Code != http.StatusBadRequest {
		t.Fatalf("invalid status filter must return 400, got %d", got.Code)
	}
	if got := request("/api/v1/organizer/events/not-a-uuid/registrations/export.csv", ownerCookie); got.Code != http.StatusBadRequest {
		t.Fatalf("invalid event UUID must return 400, got %d", got.Code)
	}
	missingEventID := "00000000-0000-4000-8000-000000000001"
	if got := request("/api/v1/organizer/events/"+missingEventID+"/registrations/export.csv", ownerCookie); got.Code != http.StatusNotFound {
		t.Fatalf("missing event must return 404, got %d", got.Code)
	}

	adminResponse := request("/api/v1/admin/events/"+otherEventID+"/registrations/export.csv", adminCookie)
	if adminResponse.Code != http.StatusOK {
		t.Fatalf("admin must export another organizer's existing event: %d %s", adminResponse.Code, adminResponse.Body.String())
	}
	adminRecords := decodeCSVExport(t, adminResponse.Body.Bytes())
	if len(adminRecords) != 1 {
		t.Fatalf("empty event export must contain only the header, got %d records", len(adminRecords))
	}
}
