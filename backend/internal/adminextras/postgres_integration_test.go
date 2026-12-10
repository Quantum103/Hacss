package adminextras_test

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Quantum103/Hacss/backend/internal/adminextras"
	"github.com/Quantum103/Hacss/backend/internal/auth"
	"github.com/Quantum103/Hacss/backend/internal/config"
	"github.com/Quantum103/Hacss/backend/internal/httpserver"
	"github.com/jackc/pgx/v5/pgxpool"
)

const extrasTestOrigin = "https://campus.example.test"

type attendanceResponseData struct {
	EventID        string    `json:"eventId"`
	RegistrationID string    `json:"registrationId"`
	Present        bool      `json:"present"`
	Attended       bool      `json:"attended"`
	UpdatedAt      time.Time `json:"updatedAt"`
}

type recommendationsResponse struct {
	Summary         string                        `json:"summary"`
	Findings        []recommendationFindingResult `json:"findings"`
	Evidence        []json.RawMessage             `json:"evidence"`
	Recommendations []json.RawMessage             `json:"recommendations"`
	Mode            string                        `json:"mode"`
	Model           string                        `json:"model"`
}

type recommendationFindingResult struct {
	Title    string            `json:"title"`
	Evidence []json.RawMessage `json:"evidence"`
}

type extrasTestPinger struct{ pool *pgxpool.Pool }

func (p extrasTestPinger) Ping(ctx context.Context) error { return p.pool.Ping(ctx) }

type extrasFixture struct {
	pool          *pgxpool.Pool
	handler       *adminextras.Handler
	router        http.Handler
	adminID       string
	studentID     string
	organizerID   string
	groupID       string
	adminCookie   string
	adminCSRF     string
	studentCookie string
}

func newExtrasFixture(t *testing.T) *extrasFixture {
	t.Helper()
	dsn := os.Getenv("CAMPUS_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set CAMPUS_TEST_DATABASE_URL to run admin extras PostgreSQL integration tests")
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
	schema := "campus_adminextras_test_" + hex.EncodeToString(random)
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
		"000001_initial_schema.up.sql",
		"000002_add_student_group.up.sql",
		"000003_add_role_foundation.up.sql",
		"000004_curator_accounts.up.sql",
		"000005_event_attendance_reviews.up.sql",
		"000007_qwen_review_reports.up.sql",
		"000009_registration_qr.up.sql",
	} {
		raw, err := os.ReadFile(filepath.Join("..", "..", "migrations", name))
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

	fixture := &extrasFixture{pool: pool}
	if err := pool.QueryRow(ctx, "INSERT INTO student_groups (name) VALUES ('CS-01') RETURNING id::text").Scan(&fixture.groupID); err != nil {
		t.Fatal(err)
	}
	insertUser := func(name, email, role string, student bool) string {
		t.Helper()
		var id string
		var groupLabel any
		var groupID any
		if student {
			groupLabel = "CS-01"
			groupID = fixture.groupID
		}
		err := pool.QueryRow(ctx,
			"INSERT INTO users (full_name,student_group,student_group_id,email,password_hash,role) "+
				"VALUES ($1,$2,$3,$4,'integration-test-hash',$5) RETURNING id::text",
			name, groupLabel, groupID, email, role,
		).Scan(&id)
		if err != nil {
			t.Fatalf("insert %s user: %v", role, err)
		}
		return id
	}
	fixture.adminID = insertUser("Administrator", "admin@example.test", "admin", false)
	fixture.organizerID = insertUser("Organizer", "organizer@example.test", "organizer", false)
	fixture.studentID = insertUser("Student", "student@example.test", "student", true)

	authService, err := auth.NewService(auth.NewPostgresRepository(pool), auth.Argon2idHasher{})
	if err != nil {
		t.Fatal(err)
	}
	authHandler := auth.NewHandler(authService, config.SecurityConfig{
		AllowedOrigins:    []string{extrasTestOrigin},
		SessionCookieName: "campus_session",
	})
	fixture.handler, err = adminextras.NewHandler(pool)
	if err != nil {
		t.Fatal(err)
	}
	fixture.router = httpserver.NewRouter(
		slog.New(slog.NewTextHandler(io.Discard, nil)),
		extrasTestPinger{pool: pool},
		time.Second,
		httpserver.RouterOptions{
			AllowedOrigins:     []string{extrasTestOrigin},
			AuthHandler:        authHandler,
			AdminExtrasHandler: fixture.handler,
		},
	)
	fixture.adminCookie, fixture.adminCSRF = extrasCreateSession(t, pool, fixture.adminID)
	fixture.studentCookie, _ = extrasCreateSession(t, pool, fixture.studentID)
	return fixture
}

func extrasCreateSession(t *testing.T, pool *pgxpool.Pool, userID string) (string, string) {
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
	_, err := pool.Exec(context.Background(),
		"INSERT INTO sessions (user_id,token_hash,csrf_token_hash,expires_at) "+
			"VALUES ($1,$2,$3,clock_timestamp()+interval '1 hour')",
		userID, tokenHash[:], csrfHash[:],
	)
	if err != nil {
		t.Fatal(err)
	}
	return token, csrf
}

func (f *extrasFixture) request(method, path, body, cookie, csrf string) *httptest.ResponseRecorder {
	var reader io.Reader
	if body != "" {
		reader = bytes.NewBufferString(body)
	}
	req := httptest.NewRequest(method, "/api/v1"+path, reader)
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set("Origin", extrasTestOrigin)
	if cookie != "" {
		req.AddCookie(&http.Cookie{Name: "campus_session", Value: cookie})
	}
	if csrf != "" {
		req.Header.Set("X-CSRF-Token", csrf)
	}
	recorder := httptest.NewRecorder()
	f.router.ServeHTTP(recorder, req)
	return recorder
}

func (f *extrasFixture) addEvent(t *testing.T, title, status string, endsAt time.Time) string {
	t.Helper()
	startsAt := endsAt.Add(-2 * time.Hour)
	var id string
	err := f.pool.QueryRow(context.Background(),
		"INSERT INTO events (organizer_id,title,description,category,location,starts_at,ends_at,status) "+
			"VALUES ($1,$2,'test event','educational','Campus',$3,$4,$5) RETURNING id::text",
		f.organizerID, title, startsAt, endsAt, status,
	).Scan(&id)
	if err != nil {
		t.Fatalf("insert event: %v", err)
	}
	return id
}

func (f *extrasFixture) addRegistration(t *testing.T, eventID, studentID, status string, attended bool) string {
	t.Helper()
	var id string
	err := f.pool.QueryRow(context.Background(),
		"INSERT INTO registrations (event_id,student_id,status,cancelled_at,attended) "+
			"VALUES ($1,$2,$3,CASE WHEN $5='cancelled' THEN clock_timestamp() ELSE NULL END,$4) "+
			"RETURNING id::text",
		eventID, studentID, status, attended, status,
	).Scan(&id)
	if err != nil {
		t.Fatalf("insert registration: %v", err)
	}
	return id
}

func TestAttendanceEndpointRequiresAdminAndCSRF(t *testing.T) {
	f := newExtrasFixture(t)
	eventID := f.addEvent(t, "Completed event", "approved", time.Now().UTC().Add(-time.Hour))
	registrationID := f.addRegistration(t, eventID, f.studentID, "active", false)
	path := "/admin/events/" + eventID + "/registrations/" + registrationID + "/attendance"

	if response := f.request(http.MethodPut, path, `{"present":true}`, "", ""); response.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated request status = %d, want 401", response.Code)
	}
	if response := f.request(http.MethodPut, path, `{"present":true}`, f.studentCookie, ""); response.Code != http.StatusForbidden {
		t.Fatalf("student request status = %d, want 403", response.Code)
	}
	if response := f.request(http.MethodPut, path, `{"present":true}`, f.adminCookie, "invalid-csrf"); response.Code != http.StatusForbidden {
		t.Fatalf("invalid CSRF request status = %d, want 403", response.Code)
	}

	response := f.request(http.MethodPut, path, `{"present":true}`, f.adminCookie, f.adminCSRF)
	if response.Code != http.StatusOK {
		t.Fatalf("admin attendance update status = %d, body=%s", response.Code, response.Body.String())
	}
	var body struct {
		Data attendanceResponseData `json:"data"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if !body.Data.Present || !body.Data.Attended || body.Data.RegistrationID != registrationID {
		t.Fatalf("unexpected attendance response: %+v", body.Data)
	}
}

func TestAttendanceEndpointIsIdempotentAndCanClearMark(t *testing.T) {
	f := newExtrasFixture(t)
	eventID := f.addEvent(t, "Completed event", "approved", time.Now().UTC().Add(-time.Hour))
	registrationID := f.addRegistration(t, eventID, f.studentID, "active", false)
	path := "/admin/events/" + eventID + "/registrations/" + registrationID + "/attendance"

	first := f.request(http.MethodPut, path, `{"present":true}`, f.adminCookie, f.adminCSRF)
	second := f.request(http.MethodPut, path, `{"present":true}`, f.adminCookie, f.adminCSRF)
	if first.Code != http.StatusOK || second.Code != http.StatusOK {
		t.Fatalf("repeated attendance updates returned %d and %d", first.Code, second.Code)
	}
	firstData := readAttendanceResponse(t, first)
	secondData := readAttendanceResponse(t, second)
	if !firstData.Attended || !secondData.Attended || !firstData.UpdatedAt.Equal(secondData.UpdatedAt) {
		t.Fatalf("repeated marking must be idempotent: first=%+v second=%+v", firstData, secondData)
	}

	cleared := f.request(http.MethodPut, path, `{"present":false}`, f.adminCookie, f.adminCSRF)
	if cleared.Code != http.StatusOK || readAttendanceResponse(t, cleared).Attended {
		t.Fatalf("clearing attendance failed: %d %s", cleared.Code, cleared.Body.String())
	}
	var stored bool
	if err := f.pool.QueryRow(context.Background(), "SELECT attended FROM registrations WHERE id=$1", registrationID).Scan(&stored); err != nil {
		t.Fatal(err)
	}
	if stored {
		t.Fatal("attendance flag remained set after clearing it")
	}
}

func TestAttendanceEndpointRejectsWrongEventCancelledAndUnavailableEvents(t *testing.T) {
	f := newExtrasFixture(t)
	ended := time.Now().UTC().Add(-time.Hour)
	eventID := f.addEvent(t, "Completed event", "approved", ended)
	registrationID := f.addRegistration(t, eventID, f.studentID, "active", false)
	otherEventID := f.addEvent(t, "Other event", "approved", ended)
	if response := f.request(http.MethodPut, "/admin/events/"+otherEventID+"/registrations/"+registrationID+"/attendance",
		`{"present":true}`, f.adminCookie, f.adminCSRF); response.Code != http.StatusNotFound {
		t.Fatalf("registration from another event returned %d, want 404", response.Code)
	}

	cancelledID := f.addRegistration(t, eventID, f.studentID, "cancelled", false)
	if response := f.request(http.MethodPut, "/admin/events/"+eventID+"/registrations/"+cancelledID+"/attendance",
		`{"present":true}`, f.adminCookie, f.adminCSRF); response.Code != http.StatusConflict {
		t.Fatalf("cancelled registration returned %d, want 409", response.Code)
	}

	draftID := f.addEvent(t, "Draft event", "draft", ended)
	draftRegistration := f.addRegistration(t, draftID, f.studentID, "active", false)
	if response := f.request(http.MethodPut, "/admin/events/"+draftID+"/registrations/"+draftRegistration+"/attendance",
		`{"present":true}`, f.adminCookie, f.adminCSRF); response.Code != http.StatusConflict {
		t.Fatalf("unpublished event returned %d, want 409", response.Code)
	}

	futureID := f.addEvent(t, "Upcoming event", "approved", time.Now().UTC().Add(time.Hour))
	futureRegistration := f.addRegistration(t, futureID, f.studentID, "active", false)
	if response := f.request(http.MethodPut, "/admin/events/"+futureID+"/registrations/"+futureRegistration+"/attendance",
		`{"present":true}`, f.adminCookie, f.adminCSRF); response.Code != http.StatusConflict {
		t.Fatalf("unfinished event returned %d, want 409", response.Code)
	}
}

func readAttendanceResponse(t *testing.T, response *httptest.ResponseRecorder) attendanceResponseData {
	t.Helper()
	var body struct {
		Data attendanceResponseData `json:"data"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode attendance response: %v; body=%s", err, response.Body.String())
	}
	return body.Data
}

func TestRecommendationsEndpointReturnsRealGroupAndCollegeAggregates(t *testing.T) {
	f := newExtrasFixture(t)
	now := time.Now().UTC()
	from := now.Add(-10 * 24 * time.Hour)
	to := now.Add(10 * 24 * time.Hour)
	pastEvent := f.addEvent(t, "Completed class", "approved", now.Add(-time.Hour))
	for i := 0; i < 5; i++ {
		studentID := f.studentID
		if i > 0 {
			var id string
			email := "group-student-" + string(rune('a'+i)) + "@example.test"
			err := f.pool.QueryRow(context.Background(),
				"INSERT INTO users (full_name,student_group,student_group_id,email,password_hash,role) "+
					"VALUES ($1,'CS-01',$2,$3,'integration-test-hash','student') RETURNING id::text",
				"Student "+string(rune('A'+i)), f.groupID, email,
			).Scan(&id)
			if err != nil {
				t.Fatal(err)
			}
			studentID = id
		}
		f.addRegistration(t, pastEvent, studentID, "active", i < 2)
	}
	body := `{"from":"` + from.Format(time.RFC3339Nano) + `","to":"` + to.Format(time.RFC3339Nano) + `","category":"educational","groupId":"` + f.groupID + `"}`
	response := f.request(http.MethodPost, "/admin/ai/recommendations", body, f.studentCookie, f.adminCSRF)
	if response.Code != http.StatusForbidden {
		t.Fatalf("student AI request status = %d, want 403", response.Code)
	}
	response = f.request(http.MethodPost, "/admin/ai/recommendations", body, f.adminCookie, "invalid-csrf")
	if response.Code != http.StatusForbidden {
		t.Fatalf("AI request with invalid CSRF status = %d, want 403", response.Code)
	}
	response = f.request(http.MethodPost, "/admin/ai/recommendations", body, f.adminCookie, f.adminCSRF)
	if response.Code != http.StatusOK {
		t.Fatalf("group AI request status = %d, body=%s", response.Code, response.Body.String())
	}
	var report recommendationsResponse
	var envelope struct {
		Data recommendationsResponse `json:"data"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &envelope); err != nil {
		t.Fatal(err)
	}
	report = envelope.Data
	if report.Mode != "rules_based_analytics" || report.Model != "campusflow-rules-v1" {
		t.Fatalf("unexpected analysis mode: %+v", report)
	}
	if len(report.Evidence) == 0 || len(report.Findings) == 0 {
		t.Fatalf("group report should include evidence from real rows: %+v", report)
	}
	hasFindingEvidence := false
	for _, finding := range report.Findings {
		if len(finding.Evidence) > 0 {
			hasFindingEvidence = true
			break
		}
	}
	if !hasFindingEvidence {
		t.Fatalf("each quantitative finding should reference its evidence: %+v", report.Findings)
	}
	if !strings.Contains(report.Summary, "CS-01") {
		t.Fatalf("group report does not name selected group: %s", report.Summary)
	}

	collegeBody := `{"from":"` + from.Format(time.RFC3339Nano) + `","to":"` + to.Format(time.RFC3339Nano) + `"}`
	collegeResponse := f.request(http.MethodPost, "/admin/ai/recommendations", collegeBody, f.adminCookie, f.adminCSRF)
	if collegeResponse.Code != http.StatusOK {
		t.Fatalf("college AI request status = %d, body=%s", collegeResponse.Code, collegeResponse.Body.String())
	}
}

func TestRecommendationsEndpointReturnsEmptyDataWithoutInventingFindings(t *testing.T) {
	f := newExtrasFixture(t)
	now := time.Now().UTC()
	body := `{"from":"` + now.Add(-30*24*time.Hour).Format(time.RFC3339) + `","to":"` + now.Add(-20*24*time.Hour).Format(time.RFC3339) + `"}`
	response := f.request(http.MethodPost, "/admin/ai/recommendations", body, f.adminCookie, f.adminCSRF)
	if response.Code != http.StatusOK {
		t.Fatalf("empty period AI request status = %d, body=%s", response.Code, response.Body.String())
	}
	var report recommendationsResponse
	var envelope struct {
		Data recommendationsResponse `json:"data"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &envelope); err != nil {
		t.Fatal(err)
	}
	report = envelope.Data
	if !strings.Contains(report.Summary, "не найдено") || len(report.Recommendations) != 0 {
		t.Fatalf("empty-period report invented findings or recommendations: %+v", report)
	}
}
