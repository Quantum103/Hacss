package administration_test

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
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Quantum103/Hacss/backend/internal/administration"
	"github.com/Quantum103/Hacss/backend/internal/auth"
	"github.com/Quantum103/Hacss/backend/internal/config"
	"github.com/Quantum103/Hacss/backend/internal/curator"
	"github.com/Quantum103/Hacss/backend/internal/httpserver"
	"github.com/jackc/pgx/v5/pgxpool"
)

const testOrigin = "https://campus.example.test"

type testPinger struct{ pool *pgxpool.Pool }

func (p testPinger) Ping(ctx context.Context) error { return p.pool.Ping(ctx) }

type testFixture struct {
	pool            *pgxpool.Pool
	router          http.Handler
	adminCookie     string
	adminCSRF       string
	studentCookie   string
	organizerCookie string
	curatorCookie   string
	studentID       string
	organizerID     string
	curatorID       string
	groupID         string
	adminID         string
}

func newTestFixture(t *testing.T) *testFixture {
	t.Helper()
	dsn := os.Getenv("CAMPUS_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set CAMPUS_TEST_DATABASE_URL to run administration PostgreSQL integration tests")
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
	schema := "campus_administration_test_" + hex.EncodeToString(random)
	if _, err := adminPool.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		adminPool.Close()
		t.Fatal(err)
	}
	testConfig, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		_, _ = adminPool.Exec(context.Background(), "DROP SCHEMA "+schema+" CASCADE")
		adminPool.Close()
		t.Fatal(err)
	}
	testConfig.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, testConfig)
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
		"000006_event_posters.up.sql",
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

	var groupID string
	if err := pool.QueryRow(ctx, "INSERT INTO student_groups (name) VALUES ('CS-01') RETURNING id::text").Scan(&groupID); err != nil {
		t.Fatal(err)
	}
	insertUser := func(name, email, role string, studentGroup *string) string {
		t.Helper()
		var id string
		var group any
		var groupIDValue any
		if studentGroup != nil {
			group = *studentGroup
			groupIDValue = groupID
		}
		err := pool.QueryRow(ctx,
			"INSERT INTO users (full_name,student_group,student_group_id,email,password_hash,role) "+
				"VALUES ($1,$2,$3,$4,'integration-test-hash',$5) RETURNING id::text",
			name, group, groupIDValue, email, role,
		).Scan(&id)
		if err != nil {
			t.Fatalf("insert %s user: %v", role, err)
		}
		return id
	}
	studentGroup := "CS-01"
	fixture := &testFixture{pool: pool, groupID: groupID}
	fixture.studentID = insertUser("Student", "student@example.test", "student", &studentGroup)
	fixture.organizerID = insertUser("Organizer", "organizer@example.test", "organizer", nil)
	fixture.curatorID = insertUser("Curator", "curator@example.test", "curator", nil)
	adminID := insertUser("Administrator", "admin@example.test", "admin", nil)
	fixture.adminID = adminID

	authService, err := auth.NewService(auth.NewPostgresRepository(pool), auth.Argon2idHasher{})
	if err != nil {
		t.Fatal(err)
	}
	authHandler := auth.NewHandler(authService, config.SecurityConfig{
		AllowedOrigins:    []string{testOrigin},
		SessionCookieName: "campus_session",
	})
	administrationRepository, err := administration.NewPostgresRepository(pool)
	if err != nil {
		t.Fatal(err)
	}
	administrationService, err := administration.NewService(administrationRepository)
	if err != nil {
		t.Fatal(err)
	}
	administrationHandler, err := administration.NewHandler(administrationService)
	if err != nil {
		t.Fatal(err)
	}

	curatorRepository, err := curator.NewPostgresRepository(pool)
	if err != nil {
		t.Fatal(err)
	}
	curatorHandler, err := curator.NewHandler(curatorRepository)
	if err != nil {
		t.Fatal(err)
	}
	fixture.router = httpserver.NewRouter(
		slog.New(slog.NewTextHandler(io.Discard, nil)),
		testPinger{pool: pool},
		time.Second,
		httpserver.RouterOptions{
			AllowedOrigins:        []string{testOrigin},
			AuthHandler:           authHandler,
			AdministrationHandler: administrationHandler,
			CuratorHandler:        curatorHandler,
		},
	)
	fixture.adminCookie, fixture.adminCSRF = createSession(t, pool, adminID)
	fixture.studentCookie, _ = createSession(t, pool, fixture.studentID)
	fixture.organizerCookie, _ = createSession(t, pool, fixture.organizerID)
	fixture.curatorCookie, _ = createSession(t, pool, fixture.curatorID)
	return fixture
}

func createSession(t *testing.T, pool *pgxpool.Pool, userID string) (string, string) {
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
		"INSERT INTO sessions (user_id,token_hash,csrf_token_hash,expires_at) VALUES ($1,$2,$3,clock_timestamp()+interval '1 hour')",
		userID, tokenHash[:], csrfHash[:],
	)
	if err != nil {
		t.Fatal(err)
	}
	return token, csrf
}

func (f *testFixture) request(method, path, body, cookie, csrf string) *httptest.ResponseRecorder {
	var reader io.Reader
	if body != "" {
		reader = bytes.NewBufferString(body)
	}
	req := httptest.NewRequest(method, "/api/v1"+path, reader)
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set("Origin", testOrigin)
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

func readData[T any](t *testing.T, recorder *httptest.ResponseRecorder) T {
	t.Helper()
	var response struct {
		Data T `json:"data"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &response); err != nil {
		t.Fatalf("decode response: %v; body=%s", err, recorder.Body.String())
	}
	return response.Data
}

func TestAdminOrganizationGroupAndCuratorManagement(t *testing.T) {
	f := newTestFixture(t)

	if got := f.request(http.MethodGet, "/admin/groups", "", "", ""); got.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated admin request: expected 401, got %d", got.Code)
	}
	for _, cookie := range []string{f.studentCookie, f.organizerCookie, f.curatorCookie} {
		if got := f.request(http.MethodGet, "/admin/groups", "", cookie, ""); got.Code != http.StatusForbidden {
			t.Fatalf("non-admin account must not read admin groups, got %d", got.Code)
		}
	}
	if got := f.request(http.MethodPost, "/admin/groups", `{"name":"CS-02"}`, f.adminCookie, "invalid-csrf"); got.Code != http.StatusForbidden {
		t.Fatalf("admin write without valid CSRF must be rejected, got %d", got.Code)
	}

	createdGroup := f.request(http.MethodPost, "/admin/groups", `{"name":"  CS-02  "}`, f.adminCookie, f.adminCSRF)
	if createdGroup.Code != http.StatusCreated {
		t.Fatalf("create group: expected 201, got %d: %s", createdGroup.Code, createdGroup.Body.String())
	}
	group := readData[administration.StudentGroup](t, createdGroup)
	if group.Name != "CS-02" {
		t.Fatalf("group name was not normalized: %+v", group)
	}
	if _, err := f.pool.Exec(context.Background(), "UPDATE users SET student_group=$2,student_group_id=$3 WHERE id=$1", f.studentID, "CS-02", group.ID); err != nil {
		t.Fatal(err)
	}
	duplicateGroup := f.request(http.MethodPost, "/admin/groups", `{"name":"cs-02"}`, f.adminCookie, f.adminCSRF)
	if duplicateGroup.Code != http.StatusConflict {
		t.Fatalf("case-insensitive duplicate group must conflict, got %d", duplicateGroup.Code)
	}

	publicGroups := f.request(http.MethodGet, "/groups", "", "", "")
	if publicGroups.Code != http.StatusOK {
		t.Fatalf("public group list should be available without authentication, got %d", publicGroups.Code)
	}
	groupOptions := readData[[]administration.GroupOption](t, publicGroups)
	if len(groupOptions) != 2 || groupOptions[1].Name != "CS-02" {
		t.Fatalf("unexpected public group options: %+v", groupOptions)
	}

	createdOrganization := f.request(http.MethodPost, "/admin/organizations", `{"name":"College Union"}`, f.adminCookie, f.adminCSRF)
	if createdOrganization.Code != http.StatusCreated {
		t.Fatalf("create organization: expected 201, got %d: %s", createdOrganization.Code, createdOrganization.Body.String())
	}
	organization := readData[administration.Organization](t, createdOrganization)
	duplicateOrganization := f.request(http.MethodPost, "/admin/organizations", `{"name":"college union"}`, f.adminCookie, f.adminCSRF)
	if duplicateOrganization.Code != http.StatusConflict {
		t.Fatalf("case-insensitive duplicate organization must conflict, got %d", duplicateOrganization.Code)
	}

	assignedOrganizer := f.request(http.MethodPut, "/admin/organizers/"+f.organizerID+"/organization",
		`{"organizationId":"`+organization.ID+`"}`, f.adminCookie, f.adminCSRF)
	if assignedOrganizer.Code != http.StatusOK {
		t.Fatalf("assign organizer to organization: %d %s", assignedOrganizer.Code, assignedOrganizer.Body.String())
	}
	organizer := readData[administration.Organizer](t, assignedOrganizer)
	if organizer.OrganizationID == nil || *organizer.OrganizationID != organization.ID || organizer.OrganizationName == nil || *organizer.OrganizationName != organization.Name {
		t.Fatalf("organizer was not assigned to the selected organization: %+v", organizer)
	}
	organizationList := readData[[]administration.Organization](t, f.request(http.MethodGet, "/admin/organizations", "", f.adminCookie, ""))
	if len(organizationList) != 1 || organizationList[0].OrganizerCount != 1 {
		t.Fatalf("organization list must include assigned organizer count: %+v", organizationList)
	}

	assignedCurator := f.request(http.MethodPut, "/admin/groups/"+group.ID+"/curator",
		`{"curatorId":"`+f.curatorID+`"}`, f.adminCookie, f.adminCSRF)
	if assignedCurator.Code != http.StatusOK {
		t.Fatalf("assign curator: %d %s", assignedCurator.Code, assignedCurator.Body.String())
	}
	assignedGroup := readData[administration.StudentGroup](t, assignedCurator)
	if assignedGroup.Curator == nil || assignedGroup.Curator.ID != f.curatorID {
		t.Fatalf("group curator assignment is missing: %+v", assignedGroup)
	}
	curators := readData[[]administration.Curator](t, f.request(http.MethodGet, "/admin/curators", "", f.adminCookie, ""))
	if len(curators) != 1 || curators[0].StudentCount != 1 {
		t.Fatalf("curator list must show student counts: %+v", curators)
	}

	studentAsCurator := f.request(http.MethodPut, "/admin/groups/"+group.ID+"/curator",
		`{"curatorId":"`+f.studentID+`"}`, f.adminCookie, f.adminCSRF)
	if studentAsCurator.Code != http.StatusUnprocessableEntity {
		t.Fatalf("non-curator account must not be assigned as curator, got %d", studentAsCurator.Code)
	}

	renamedGroup := f.request(http.MethodPatch, "/admin/groups/"+group.ID, `{"name":"CS-22"}`, f.adminCookie, f.adminCSRF)
	if renamedGroup.Code != http.StatusOK {
		t.Fatalf("rename group: %d %s", renamedGroup.Code, renamedGroup.Body.String())
	}
	renamed := readData[administration.StudentGroup](t, renamedGroup)
	if renamed.Name != "CS-22" || renamed.Curator == nil || renamed.Curator.ID != f.curatorID {
		t.Fatalf("renaming group must preserve curator assignment and return current statistics: %+v", renamed)
	}
	var studentGroupLabel string
	if err := f.pool.QueryRow(context.Background(), "SELECT student_group FROM users WHERE id=$1", f.studentID).Scan(&studentGroupLabel); err != nil {
		t.Fatal(err)
	}
	if studentGroupLabel != "CS-22" {
		t.Fatalf("renaming group must synchronize existing student labels, got %q", studentGroupLabel)
	}

	renamedOrganization := f.request(http.MethodPatch, "/admin/organizations/"+organization.ID, `{"name":"College Organization"}`, f.adminCookie, f.adminCSRF)
	if renamedOrganization.Code != http.StatusOK {
		t.Fatalf("rename organization: %d %s", renamedOrganization.Code, renamedOrganization.Body.String())
	}
	renamedOrg := readData[administration.Organization](t, renamedOrganization)
	if renamedOrg.Name != "College Organization" || renamedOrg.OrganizerCount != 1 {
		t.Fatalf("organization rename must preserve assigned organizer count: %+v", renamedOrg)
	}

	removedCurator := f.request(http.MethodDelete, "/admin/groups/"+group.ID+"/curator", "", f.adminCookie, f.adminCSRF)
	if removedCurator.Code != http.StatusNoContent {
		t.Fatalf("remove curator: expected 204, got %d: %s", removedCurator.Code, removedCurator.Body.String())
	}
	groupList := readData[[]administration.StudentGroup](t, f.request(http.MethodGet, "/admin/groups", "", f.adminCookie, ""))
	var found bool
	for _, item := range groupList {
		if item.ID == group.ID {
			found = true
			if item.Curator != nil {
				t.Fatalf("curator assignment was not removed: %+v", item.Curator)
			}
			if item.StudentCount != 1 {
				t.Fatalf("group student count must use its FK relation: %+v", item)
			}
		}
	}
	if !found {
		t.Fatal("renamed group disappeared from admin list")
	}
	curators = readData[[]administration.Curator](t, f.request(http.MethodGet, "/admin/curators", "", f.adminCookie, ""))
	if len(curators) != 1 || curators[0].StudentCount != 0 {
		t.Fatalf("curator student count was not updated after removal: %+v", curators)
	}
}

func TestAdminCreatesCuratorAndStudentsRegisterByGroupNumber(t *testing.T) {
	f := newTestFixture(t)
	password := "curator-password-123"

	created := f.request(http.MethodPost, "/admin/curators",
		`{"fullName":"  Иванов Иван Иванович  ","groupName":"  ИС-21  ","password":"`+password+`"}`,
		f.adminCookie, f.adminCSRF)
	if created.Code != http.StatusCreated {
		t.Fatalf("create curator: expected 201, got %d: %s", created.Code, created.Body.String())
	}
	if strings.Contains(created.Body.String(), password) {
		t.Fatal("curator creation response must not expose the plaintext password")
	}
	item := readData[administration.Curator](t, created)
	if item.ID == "" || item.FullName != "Иванов Иван Иванович" || item.GroupName != "ИС-21" || item.StudentCount != 0 {
		t.Fatalf("unexpected curator account response: %+v", item)
	}

	var role, passwordHash, email string
	if err := f.pool.QueryRow(context.Background(),
		"SELECT role,password_hash,email FROM users WHERE id=$1", item.ID,
	).Scan(&role, &passwordHash, &email); err != nil {
		t.Fatal(err)
	}
	if role != "curator" || !strings.HasPrefix(passwordHash, "$argon2id$") || !strings.HasSuffix(email, "@campus.invalid") {
		t.Fatalf("curator credentials were not stored safely: role=%q hashPrefix=%q email=%q", role, passwordHash[:min(len(passwordHash), 12)], email)
	}

	var groupID string
	if err := f.pool.QueryRow(context.Background(),
		"SELECT id::text FROM student_groups WHERE lower(name)=lower($1)", item.GroupName,
	).Scan(&groupID); err != nil {
		t.Fatalf("administrator-provided group name must be created: %v", err)
	}
	var assignedCuratorID string
	if err := f.pool.QueryRow(context.Background(),
		"SELECT curator_id::text FROM curator_group_assignments WHERE student_group_id=$1", groupID,
	).Scan(&assignedCuratorID); err != nil {
		t.Fatalf("curator must be automatically assigned to the administrator-provided group: %v", err)
	}
	if assignedCuratorID != item.ID {
		t.Fatalf("wrong curator assigned to typed group: got %s want %s", assignedCuratorID, item.ID)
	}

	publicGroups := readData[[]administration.GroupOption](t, f.request(http.MethodGet, "/groups", "", "", ""))
	found := false
	for _, option := range publicGroups {
		if option.ID == groupID && option.Name == item.GroupName {
			found = true
		}
	}
	if !found {
		t.Fatalf("public group list must expose the administrator-entered group label: %+v", publicGroups)
	}

	wrongPassword := f.request(http.MethodPost, "/auth/login",
		"{\"identifier\":\"Иванов Иван Иванович\",\"password\":\"incorrect-curator-password\"}",
		"", "")
	if wrongPassword.Code != http.StatusUnauthorized {
		t.Fatalf("curator login with wrong password must return 401, got %d: %s", wrongPassword.Code, wrongPassword.Body.String())
	}

	login := f.request(http.MethodPost, "/auth/login",
		"{\"identifier\":\"  ИВАНОВ   ИВАН   ИВАНОВИЧ  \",\"password\":\""+password+"\"}",
		"", "")
	if login.Code != http.StatusOK {
		t.Fatalf("curator must sign in by normalized full name and admin-set password: %d %s", login.Code, login.Body.String())
	}
	loginData := readData[struct {
		User auth.User
	}](t, login)
	if loginData.User.ID != item.ID || loginData.User.Role != auth.RoleCurator {
		t.Fatalf("curator login must return the new curator identity and role: %+v", loginData.User)
	}
	var curatorCookie string
	for _, cookie := range login.Result().Cookies() {
		if cookie.Name == "campus_session" {
			curatorCookie = cookie.Value
		}
	}
	if curatorCookie == "" {
		t.Fatal("successful curator login must establish a session cookie")
	}
	dashboard := f.request(http.MethodGet, "/curator/dashboard", "", curatorCookie, "")
	if dashboard.Code != http.StatusOK {
		t.Fatalf("new curator session must open the curator dashboard: %d %s", dashboard.Code, dashboard.Body.String())
	}

	studentRegistration := f.request(http.MethodPost, "/auth/register",
		`{"fullName":"Новый студент","group":"`+item.GroupName+`","email":"new-curator-student@example.test","password":"student-password-123"}`,
		"", "")
	if studentRegistration.Code != http.StatusCreated {
		t.Fatalf("student must be able to register by entering the group number: %d %s", studentRegistration.Code, studentRegistration.Body.String())
	}
	registered := readData[struct {
		User auth.User `json:"user"`
	}](t, studentRegistration).User
	if registered.Group == nil || *registered.Group != item.GroupName || registered.GroupID == nil || *registered.GroupID != groupID {
		t.Fatalf("student response must expose the group label and group ID, not curator full name: %+v", registered)
	}
	var registeredCuratorID string
	if err := f.pool.QueryRow(context.Background(),
		"SELECT a.curator_id::text FROM users s JOIN curator_group_assignments a ON a.student_group_id=s.student_group_id WHERE s.id=$1",
		registered.ID,
	).Scan(&registeredCuratorID); err != nil {
		t.Fatalf("student must be internally linked to the curator assigned to the group: %v", err)
	}
	if registeredCuratorID != item.ID {
		t.Fatalf("wrong curator linked to registered student: got %s want %s", registeredCuratorID, item.ID)
	}
	dashboard = f.request(http.MethodGet, "/curator/dashboard", "", curatorCookie, "")
	if dashboard.Code != http.StatusOK {
		t.Fatalf("curator dashboard after student registration: %d %s", dashboard.Code, dashboard.Body.String())
	}
	dashboardData := readData[curator.Dashboard](t, dashboard)
	if dashboardData.Statistics.StudentCount != 1 || len(dashboardData.Groups) != 1 ||
		dashboardData.Groups[0].Name != "ИС-21" || len(dashboardData.Groups[0].Students) != 1 ||
		dashboardData.Groups[0].Students[0].FullName != "Новый студент" {
		t.Fatalf("student registered by group number must appear under this curator's group: %+v", dashboardData)
	}

	duplicate := f.request(http.MethodPost, "/admin/curators",
		`{"fullName":"Иванов   Иван   Иванович","groupName":"ИС-21","password":"another-curator-password"}`,
		f.adminCookie, f.adminCSRF)
	if duplicate.Code != http.StatusConflict {
		t.Fatalf("duplicate curator FIO must be rejected, got %d: %s", duplicate.Code, duplicate.Body.String())
	}
}

func TestEmailLoginRemainsAvailableForStudentAdminAndOrganizer(t *testing.T) {
	f := newTestFixture(t)
	password := "email-login-password"
	passwordHash, err := (auth.Argon2idHasher{}).HashPassword(password)
	if err != nil {
		t.Fatal(err)
	}
	accounts := []struct {
		id    string
		email string
		role  auth.Role
	}{
		{id: f.studentID, email: "student-login@example.test", role: auth.RoleStudent},
		{id: f.adminID, email: "admin-login@example.test", role: auth.RoleAdmin},
		{id: f.organizerID, email: "organizer-login@example.test", role: auth.RoleOrganizer},
	}
	for _, account := range accounts {
		if _, err := f.pool.Exec(context.Background(),
			"UPDATE users SET email=$2,password_hash=$3 WHERE id=$1",
			account.id, account.email, passwordHash,
		); err != nil {
			t.Fatal(err)
		}
		body := "{\"identifier\":\"" + account.email + "\",\"password\":\"" + password + "\"}"
		response := f.request(http.MethodPost, "/auth/login", body, "", "")
		if response.Code != http.StatusOK {
			t.Fatalf("%s email login should succeed, got %d: %s", account.role, response.Code, response.Body.String())
		}
		user := readData[struct {
			User auth.User
		}](t, response).User
		if user.Role != account.role || user.ID != account.id {
			t.Fatalf("%s email login returned the wrong identity: %+v", account.role, user)
		}
	}

	if _, err := f.pool.Exec(context.Background(),
		"UPDATE users SET email=$2,password_hash=$3 WHERE id=$1",
		f.curatorID, "curator-login@example.test", passwordHash,
	); err != nil {
		t.Fatal(err)
	}
	curatorEmailLogin := f.request(http.MethodPost, "/auth/login",
		"{\"identifier\":\"curator-login@example.test\",\"password\":\""+password+"\"}", "", "")
	if curatorEmailLogin.Code != http.StatusUnauthorized {
		t.Fatalf("curator account must not authenticate by email, got %d: %s", curatorEmailLogin.Code, curatorEmailLogin.Body.String())
	}
}

func TestAmbiguousLegacyCuratorNamesCannotAuthenticateRandomly(t *testing.T) {
	f := newTestFixture(t)
	passwordHash, err := (auth.Argon2idHasher{}).HashPassword("legacy-curator-password")
	if err != nil {
		t.Fatal(err)
	}
	var firstID, secondID string
	if err := f.pool.QueryRow(context.Background(),
		"INSERT INTO users (full_name,email,password_hash,role) VALUES ('Legacy  Curator','legacy-one@campus.invalid',$1,'curator') RETURNING id::text",
		passwordHash,
	).Scan(&firstID); err != nil {
		t.Fatal(err)
	}
	if err := f.pool.QueryRow(context.Background(),
		"INSERT INTO users (full_name,email,password_hash,role) VALUES ('Legacy Curator','legacy-two@campus.invalid',$1,'curator') RETURNING id::text",
		passwordHash,
	).Scan(&secondID); err != nil {
		t.Fatal(err)
	}
	response := f.request(http.MethodPost, "/auth/login",
		"{\"identifier\":\"Legacy Curator\",\"password\":\"legacy-curator-password\"}", "", "")
	if response.Code != http.StatusConflict || !strings.Contains(response.Body.String(), "ambiguous_curator_login") {
		t.Fatalf("ambiguous legacy curator names must return an explicit conflict, got %d: %s", response.Code, response.Body.String())
	}
	var sessions int
	if err := f.pool.QueryRow(context.Background(),
		"SELECT COUNT(*) FROM sessions WHERE user_id IN ($1,$2)", firstID, secondID,
	).Scan(&sessions); err != nil {
		t.Fatal(err)
	}
	if sessions != 0 {
		t.Fatalf("ambiguous curator lookup must not create a session, got %d", sessions)
	}
}

func TestPublicRegistrationRequiresCuratorAssignedStudentGroup(t *testing.T) {
	f := newTestFixture(t)
	unassigned := f.request(http.MethodPost, "/admin/groups", `{"name":"UNASSIGNED-99"}`, f.adminCookie, f.adminCSRF)
	if unassigned.Code != http.StatusCreated {
		t.Fatalf("create unassigned group fixture: %d %s", unassigned.Code, unassigned.Body.String())
	}
	request := httptest.NewRequest(http.MethodPost, "/api/v1/auth/register",
		bytes.NewBufferString(`{"fullName":"New Student","group":"UNASSIGNED-99","email":"new-student@example.test","password":"long-enough-password"}`))
	request.Header.Set("Origin", testOrigin)
	request.Header.Set("Content-Type", "application/json")
	recorder := httptest.NewRecorder()
	f.router.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusUnprocessableEntity || !strings.Contains(recorder.Body.String(), "invalid_group") {
		t.Fatalf("public signup must reject an unlisted group, got %d: %s", recorder.Code, recorder.Body.String())
	}
}

func TestOrganizerInvitationLifecycle(t *testing.T) {
	f := newTestFixture(t)

	denied := f.request(http.MethodPost, "/admin/organizer-invites", `{"organizationId":"00000000-0000-4000-8000-000000000001"}`, f.studentCookie, "")
	if denied.Code != http.StatusForbidden {
		t.Fatalf("student must not create invitations, got %d", denied.Code)
	}

	organizationResponse := f.request(http.MethodPost, "/admin/organizations", `{"name":"Invitation Organization"}`, f.adminCookie, f.adminCSRF)
	if organizationResponse.Code != http.StatusCreated {
		t.Fatalf("create invitation organization: %d %s", organizationResponse.Code, organizationResponse.Body.String())
	}
	organization := readData[administration.Organization](t, organizationResponse)

	createdResponse := f.request(http.MethodPost, "/admin/organizer-invites",
		`{"organizationId":"`+organization.ID+`","expiresInHours":72}`, f.adminCookie, f.adminCSRF)
	if createdResponse.Code != http.StatusCreated {
		t.Fatalf("create organizer invite: %d %s", createdResponse.Code, createdResponse.Body.String())
	}
	created := readData[administration.CreatedOrganizerInvite](t, createdResponse)
	if created.Token == "" || created.Invite.OrganizationID != organization.ID || created.Invite.Status != "active" {
		t.Fatalf("unexpected created invitation: %+v", created)
	}
	if len(created.Token) != 43 {
		t.Fatalf("unexpected token length %d", len(created.Token))
	}

	var storedHash []byte
	if err := f.pool.QueryRow(context.Background(), "SELECT token_hash FROM organizer_invites WHERE id=$1", created.Invite.ID).Scan(&storedHash); err != nil {
		t.Fatal(err)
	}
	expectedHash := sha256.Sum256([]byte(created.Token))
	if !bytes.Equal(storedHash, expectedHash[:]) || bytes.Equal(storedHash, []byte(created.Token)) {
		t.Fatal("database must store only SHA-256 token hash")
	}

	listResponse := f.request(http.MethodGet, "/admin/organizer-invites", "", f.adminCookie, "")
	if listResponse.Code != http.StatusOK {
		t.Fatalf("list organizer invites: %d %s", listResponse.Code, listResponse.Body.String())
	}
	if strings.Contains(listResponse.Body.String(), created.Token) {
		t.Fatal("invitation listing must never expose the raw token")
	}
	listed := readData[[]administration.OrganizerInvite](t, listResponse)
	if len(listed) != 1 || listed[0].Status != "active" {
		t.Fatalf("unexpected invitation listing: %+v", listed)
	}

	inspectBody := `{"inviteToken":"` + created.Token + `"}`
	previewResponse := f.request(http.MethodPost, "/auth/organizer-invites/inspect", inspectBody, "", "")
	if previewResponse.Code != http.StatusOK {
		t.Fatalf("inspect organizer invite: %d %s", previewResponse.Code, previewResponse.Body.String())
	}
	preview := readData[auth.OrganizerInvitePreview](t, previewResponse)
	if preview.OrganizationID != organization.ID || preview.OrganizationName != organization.Name {
		t.Fatalf("invite preview returned wrong organization: %+v", preview)
	}

	acceptBody := `{"inviteToken":"` + created.Token + `","fullName":"New Organizer","email":"new-organizer@example.test","password":"long-enough-password"}`
	acceptedResponse := f.request(http.MethodPost, "/auth/organizer-invites/accept", acceptBody, "", "")
	if acceptedResponse.Code != http.StatusCreated {
		t.Fatalf("accept organizer invite: %d %s", acceptedResponse.Code, acceptedResponse.Body.String())
	}
	var accepted struct {
		User auth.User `json:"user"`
	}
	accepted = readData[struct {
		User auth.User `json:"user"`
	}](t, acceptedResponse)
	if accepted.User.Role != auth.RoleOrganizer || accepted.User.OrganizationID == nil || *accepted.User.OrganizationID != organization.ID {
		t.Fatalf("organizer role and organization must be assigned by server: %+v", accepted.User)
	}
	var cookieValue string
	for _, cookie := range acceptedResponse.Result().Cookies() {
		if cookie.Name == "campus_session" {
			cookieValue = cookie.Value
		}
	}
	if cookieValue == "" {
		t.Fatal("successful invite acceptance must establish a session cookie")
	}
	meResponse := f.request(http.MethodGet, "/auth/me", "", cookieValue, "")
	if meResponse.Code != http.StatusOK {
		t.Fatalf("new organizer session must authenticate: %d %s", meResponse.Code, meResponse.Body.String())
	}

	replay := f.request(http.MethodPost, "/auth/organizer-invites/accept",
		`{"inviteToken":"`+created.Token+`","fullName":"Replay Account","email":"replay@example.test","password":"long-enough-password"}`, "", "")
	if replay.Code != http.StatusUnprocessableEntity || !strings.Contains(replay.Body.String(), "invalid_invite") {
		t.Fatalf("used invitation must not be reusable: %d %s", replay.Code, replay.Body.String())
	}
	usedList := readData[[]administration.OrganizerInvite](t, f.request(http.MethodGet, "/admin/organizer-invites", "", f.adminCookie, ""))
	if len(usedList) != 1 || usedList[0].Status != "used" || usedList[0].AcceptedByUserID == nil {
		t.Fatalf("used invitation status/audit data missing: %+v", usedList)
	}

	revokedResponse := f.request(http.MethodPost, "/admin/organizer-invites",
		`{"organizationId":"`+organization.ID+`","expiresInHours":24}`, f.adminCookie, f.adminCSRF)
	if revokedResponse.Code != http.StatusCreated {
		t.Fatalf("create revocation test invite: %d %s", revokedResponse.Code, revokedResponse.Body.String())
	}
	revokedInvite := readData[administration.CreatedOrganizerInvite](t, revokedResponse)
	revokeResponse := f.request(http.MethodDelete, "/admin/organizer-invites/"+revokedInvite.Invite.ID, "", f.adminCookie, f.adminCSRF)
	if revokeResponse.Code != http.StatusNoContent {
		t.Fatalf("revoke organizer invite: %d %s", revokeResponse.Code, revokeResponse.Body.String())
	}
	revokedInspect := f.request(http.MethodPost, "/auth/organizer-invites/inspect",
		`{"inviteToken":"`+revokedInvite.Token+`"}`, "", "")
	if revokedInspect.Code != http.StatusUnprocessableEntity || !strings.Contains(revokedInspect.Body.String(), "invalid_invite") {
		t.Fatalf("revoked invitation must not be inspectable: %d %s", revokedInspect.Code, revokedInspect.Body.String())
	}

	expiredResponse := f.request(http.MethodPost, "/admin/organizer-invites",
		`{"organizationId":"`+organization.ID+`","expiresInHours":1}`, f.adminCookie, f.adminCSRF)
	if expiredResponse.Code != http.StatusCreated {
		t.Fatalf("create expiry test invite: %d %s", expiredResponse.Code, expiredResponse.Body.String())
	}
	expiredInvite := readData[administration.CreatedOrganizerInvite](t, expiredResponse)
	if _, err := f.pool.Exec(context.Background(),
		"UPDATE organizer_invites SET created_at=clock_timestamp()-interval '2 hours', "+
			"expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
		expiredInvite.Invite.ID,
	); err != nil {
		t.Fatal(err)
	}
	expiredInspect := f.request(http.MethodPost, "/auth/organizer-invites/inspect",
		`{"inviteToken":"`+expiredInvite.Token+`"}`, "", "")
	if expiredInspect.Code != http.StatusUnprocessableEntity || !strings.Contains(expiredInspect.Body.String(), "invalid_invite") {
		t.Fatalf("expired invitation must not be inspectable: %d %s", expiredInspect.Code, expiredInspect.Body.String())
	}

	invalidLifetime := f.request(http.MethodPost, "/admin/organizer-invites",
		`{"organizationId":"`+organization.ID+`","expiresInHours":721}`, f.adminCookie, f.adminCSRF)
	if invalidLifetime.Code != http.StatusUnprocessableEntity {
		t.Fatalf("invitation lifetime above 30 days must be rejected, got %d", invalidLifetime.Code)
	}
}

func TestOrganizerInvitationConcurrentAcceptanceIsSingleUse(t *testing.T) {
	f := newTestFixture(t)

	organizationResponse := f.request(http.MethodPost, "/admin/organizations",
		`{"name":"Concurrent Invitation Organization"}`, f.adminCookie, f.adminCSRF)
	if organizationResponse.Code != http.StatusCreated {
		t.Fatalf("create organization: %d %s", organizationResponse.Code, organizationResponse.Body.String())
	}
	organization := readData[administration.Organization](t, organizationResponse)

	createdResponse := f.request(http.MethodPost, "/admin/organizer-invites",
		`{"organizationId":"`+organization.ID+`","expiresInHours":24}`, f.adminCookie, f.adminCSRF)
	if createdResponse.Code != http.StatusCreated {
		t.Fatalf("create organizer invite: %d %s", createdResponse.Code, createdResponse.Body.String())
	}
	created := readData[administration.CreatedOrganizerInvite](t, createdResponse)

	start := make(chan struct{})
	responses := make(chan *httptest.ResponseRecorder, 2)
	emails := []string{"concurrent-one@example.test", "concurrent-two@example.test"}
	for _, email := range emails {
		go func(email string) {
			<-start
			body := `{"inviteToken":"` + created.Token + `","fullName":"Concurrent Organizer","email":"` + email + `","password":"long-enough-password"}`
			responses <- f.request(http.MethodPost, "/auth/organizer-invites/accept", body, "", "")
		}(email)
	}
	close(start)

	successes, rejected := 0, 0
	for range 2 {
		response := <-responses
		switch response.Code {
		case http.StatusCreated:
			successes++
		case http.StatusUnprocessableEntity:
			if !strings.Contains(response.Body.String(), "invalid_invite") {
				t.Fatalf("losing concurrent request must receive invalid_invite, got %d: %s", response.Code, response.Body.String())
			}
			rejected++
		default:
			t.Fatalf("unexpected concurrent acceptance status %d: %s", response.Code, response.Body.String())
		}
	}
	if successes != 1 || rejected != 1 {
		t.Fatalf("one-use invite must allow exactly one concurrent winner, got successes=%d rejected=%d", successes, rejected)
	}

	var createdUsers int
	if err := f.pool.QueryRow(context.Background(),
		"SELECT COUNT(*) FROM users WHERE email IN ($1,$2)", emails[0], emails[1],
	).Scan(&createdUsers); err != nil {
		t.Fatal(err)
	}
	if createdUsers != 1 {
		t.Fatalf("concurrent acceptance must create exactly one organizer, got %d", createdUsers)
	}

	var acceptedByUserID string
	var usedAt *time.Time
	if err := f.pool.QueryRow(context.Background(),
		"SELECT accepted_by_user_id::text,used_at FROM organizer_invites WHERE id=$1", created.Invite.ID,
	).Scan(&acceptedByUserID, &usedAt); err != nil {
		t.Fatal(err)
	}
	if acceptedByUserID == "" || usedAt == nil {
		t.Fatal("winning registration must consume the invitation and record the accepted user")
	}

	var sessionCount int
	if err := f.pool.QueryRow(context.Background(),
		"SELECT COUNT(*) FROM sessions WHERE user_id=$1", acceptedByUserID,
	).Scan(&sessionCount); err != nil {
		t.Fatal(err)
	}
	if sessionCount != 1 {
		t.Fatalf("winning organizer must receive exactly one session, got %d", sessionCount)
	}
}

func TestCuratorDashboardIsScopedToAssignedGroups(t *testing.T) {
	f := newTestFixture(t)

	var otherGroupID string
	if err := f.pool.QueryRow(context.Background(),
		"INSERT INTO student_groups (name) VALUES ('CS-02') RETURNING id::text",
	).Scan(&otherGroupID); err != nil {
		t.Fatal(err)
	}

	var otherStudentID string
	if err := f.pool.QueryRow(context.Background(),
		"INSERT INTO users (full_name,student_group,student_group_id,email,password_hash,role) "+
			"VALUES ('Other Student','CS-02',$1,'other-student@example.test','integration-test-hash','student') RETURNING id::text",
		otherGroupID,
	).Scan(&otherStudentID); err != nil {
		t.Fatal(err)
	}

	var otherCuratorID, emptyCuratorID string
	if err := f.pool.QueryRow(context.Background(),
		"INSERT INTO users (full_name,email,password_hash,role) "+
			"VALUES ('Other Curator','other-curator@example.test','integration-test-hash','curator') RETURNING id::text",
	).Scan(&otherCuratorID); err != nil {
		t.Fatal(err)
	}
	if err := f.pool.QueryRow(context.Background(),
		"INSERT INTO users (full_name,email,password_hash,role) "+
			"VALUES ('Unassigned Curator','empty-curator@example.test','integration-test-hash','curator') RETURNING id::text",
	).Scan(&emptyCuratorID); err != nil {
		t.Fatal(err)
	}

	_, err := f.pool.Exec(context.Background(),
		"INSERT INTO curator_group_assignments (curator_id,student_group_id,assigned_by_admin_id) "+
			"VALUES ($1,$2,$3),($4,$5,$3)",
		f.curatorID, f.groupID, f.adminID, otherCuratorID, otherGroupID,
	)
	if err != nil {
		t.Fatal(err)
	}

	unauthenticated := f.request(http.MethodGet, "/curator/dashboard", "", "", "")
	if unauthenticated.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated curator dashboard request must return 401, got %d", unauthenticated.Code)
	}
	for role, cookie := range map[string]string{
		"student":   f.studentCookie,
		"organizer": f.organizerCookie,
		"admin":     f.adminCookie,
	} {
		response := f.request(http.MethodGet, "/curator/dashboard", "", cookie, "")
		if response.Code != http.StatusForbidden {
			t.Fatalf("%s must not access the curator dashboard, got %d: %s", role, response.Code, response.Body.String())
		}
	}

	response := f.request(http.MethodGet, "/curator/dashboard", "", f.curatorCookie, "")
	if response.Code != http.StatusOK {
		t.Fatalf("curator dashboard: expected 200, got %d: %s", response.Code, response.Body.String())
	}
	if response.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("curator dashboard response must not be cached")
	}
	dashboard := readData[curator.Dashboard](t, response)
	if dashboard.Curator.ID != f.curatorID || dashboard.Curator.FullName != "Curator" {
		t.Fatalf("dashboard must describe the authenticated curator: %+v", dashboard.Curator)
	}
	if dashboard.Statistics.GroupCount != 1 || dashboard.Statistics.StudentCount != 1 {
		t.Fatalf("statistics must include only the curator's assigned group: %+v", dashboard.Statistics)
	}
	if len(dashboard.Groups) != 1 || dashboard.Groups[0].ID != f.groupID || dashboard.Groups[0].Name != "CS-01" {
		t.Fatalf("dashboard returned a group not assigned to this curator: %+v", dashboard.Groups)
	}
	if dashboard.Groups[0].StudentCount != 1 || len(dashboard.Groups[0].Students) != 1 ||
		dashboard.Groups[0].Students[0].ID != f.studentID || dashboard.Groups[0].Students[0].FullName != "Student" {
		t.Fatalf("dashboard returned unexpected students: %+v", dashboard.Groups[0])
	}
	if strings.Contains(response.Body.String(), "other-student@example.test") || strings.Contains(response.Body.String(), otherStudentID) {
		t.Fatal("dashboard must not expose another curator's students or student email addresses")
	}

	emptyCookie, _ := createSession(t, f.pool, emptyCuratorID)
	emptyResponse := f.request(http.MethodGet, "/curator/dashboard", "", emptyCookie, "")
	if emptyResponse.Code != http.StatusOK {
		t.Fatalf("curator with no assigned groups must receive an empty dashboard, got %d: %s", emptyResponse.Code, emptyResponse.Body.String())
	}
	emptyDashboard := readData[curator.Dashboard](t, emptyResponse)
	if len(emptyDashboard.Groups) != 0 || emptyDashboard.Statistics.GroupCount != 0 || emptyDashboard.Statistics.StudentCount != 0 {
		t.Fatalf("unassigned curator must receive empty groups and zero counts: %+v", emptyDashboard)
	}
}

func TestAdminAttendanceDashboardAggregatesAllStudentGroups(t *testing.T) {
	f := newTestFixture(t)
	ctx := context.Background()
	now := time.Now().UTC().Truncate(time.Microsecond)

	for _, cookie := range []string{f.studentCookie, f.organizerCookie, f.curatorCookie} {
		if response := f.request(http.MethodGet, "/admin/attendance", "", cookie, ""); response.Code != http.StatusForbidden {
			t.Fatalf("non-admin account must not read global attendance, got %d: %s", response.Code, response.Body.String())
		}
	}
	if response := f.request(http.MethodGet, "/admin/attendance", "", "", ""); response.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated attendance request must return 401, got %d", response.Code)
	}

	var secondGroupID string
	if err := f.pool.QueryRow(ctx,
		"INSERT INTO student_groups (name) VALUES ('CS-02') RETURNING id::text",
	).Scan(&secondGroupID); err != nil {
		t.Fatal(err)
	}
	var secondStudentID string
	if err := f.pool.QueryRow(ctx,
		"INSERT INTO users (full_name,student_group,student_group_id,email,password_hash,role) "+
			"VALUES ('Second Student','CS-02',$1,'second-student@example.test','integration-test-hash','student') "+
			"RETURNING id::text",
		secondGroupID,
	).Scan(&secondStudentID); err != nil {
		t.Fatal(err)
	}

	addEvent := func(title, status string, startsAt, endsAt time.Time) string {
		t.Helper()
		var eventID string
		err := f.pool.QueryRow(ctx,
			"INSERT INTO events (organizer_id,title,description,category,location,starts_at,ends_at,status) "+
				"VALUES ($1,$2,'Attendance dashboard test','educational','Campus',$3,$4,$5) RETURNING id::text",
			f.organizerID, title, startsAt, endsAt, status,
		).Scan(&eventID)
		if err != nil {
			t.Fatalf("insert %s event: %v", title, err)
		}
		return eventID
	}
	addRegistration := func(eventID, studentID, status string, attended bool) {
		t.Helper()
		_, err := f.pool.Exec(ctx,
			"INSERT INTO registrations (event_id,student_id,status,attended,cancelled_at) "+
				"VALUES ($1,$2,$3,$4,CASE WHEN $3::varchar='cancelled' THEN clock_timestamp() ELSE NULL END)",
			eventID, studentID, status, attended,
		)
		if err != nil {
			t.Fatalf("insert %s registration: %v", status, err)
		}
	}

	firstEventID := addEvent("Global Event One", "approved", now.Add(-48*time.Hour), now.Add(-46*time.Hour))
	secondEventID := addEvent("Global Event Two", "approved", now.Add(-24*time.Hour), now.Add(-22*time.Hour))
	cancelledEventID := addEvent("Cancelled Registration Event", "approved", now.Add(-12*time.Hour), now.Add(-10*time.Hour))
	futureEventID := addEvent("Future Event", "approved", now.Add(24*time.Hour), now.Add(26*time.Hour))
	pendingEventID := addEvent("Pending Event", "pending", now.Add(-72*time.Hour), now.Add(-70*time.Hour))

	addRegistration(firstEventID, f.studentID, "active", true)
	addRegistration(firstEventID, secondStudentID, "active", false)
	addRegistration(secondEventID, secondStudentID, "active", true)
	addRegistration(cancelledEventID, f.studentID, "cancelled", false)
	addRegistration(futureEventID, f.studentID, "active", false)
	addRegistration(pendingEventID, f.studentID, "active", false)

	response := f.request(http.MethodGet, "/admin/attendance", "", f.adminCookie, "")
	if response.Code != http.StatusOK {
		t.Fatalf("administrator attendance dashboard: expected 200, got %d: %s", response.Code, response.Body.String())
	}
	if response.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("attendance response must not be cached, got Cache-Control=%q", response.Header().Get("Cache-Control"))
	}

	dashboard := readData[administration.AttendanceDashboard](t, response)
	stats := dashboard.Statistics
	if stats.GroupCount != 2 || stats.StudentCount != 2 {
		t.Fatalf("global group/student totals = (%d, %d), want (2, 2)", stats.GroupCount, stats.StudentCount)
	}
	if stats.RegisteredCount != 3 || stats.AttendedCount != 2 || stats.AttendanceRate == nil || *stats.AttendanceRate != 66.7 || stats.UniqueRegisteredCount != 2 || stats.EngagementRate == nil || *stats.EngagementRate != 100 {
		t.Fatalf("global attendance totals are incorrect: %+v", stats)
	}
	if len(dashboard.Groups) != 2 {
		t.Fatalf("expected every registered group in the report, got %d: %+v", len(dashboard.Groups), dashboard.Groups)
	}
	if len(dashboard.Events) != 2 {
		t.Fatalf("cancelled, future and pending event registrations must be excluded, got %d events: %+v", len(dashboard.Events), dashboard.Events)
	}

	groupsByName := make(map[string]administration.AttendanceGroup, len(dashboard.Groups))
	for _, group := range dashboard.Groups {
		groupsByName[group.Name] = group
	}
	firstGroup := groupsByName["CS-01"]
	if firstGroup.ID != f.groupID || firstGroup.StudentCount != 1 || firstGroup.RegisteredCount != 1 ||
		firstGroup.AttendedCount != 1 || firstGroup.AttendanceRate == nil || *firstGroup.AttendanceRate != 100 || firstGroup.UniqueRegisteredCount != 1 || firstGroup.EngagementRate == nil || *firstGroup.EngagementRate != 100 {
		t.Fatalf("first group attendance is incorrect: %+v", firstGroup)
	}
	secondGroup := groupsByName["CS-02"]
	if secondGroup.ID != secondGroupID || secondGroup.StudentCount != 1 ||
		secondGroup.RegisteredCount != 2 || secondGroup.AttendedCount != 1 || secondGroup.AttendanceRate == nil || *secondGroup.AttendanceRate != 50 || secondGroup.UniqueRegisteredCount != 1 {
		t.Fatalf("second group attendance is incorrect: %+v", secondGroup)
	}

	globalEventCounts := make(map[string][2]int, len(dashboard.Events))
	for _, item := range dashboard.Events {
		globalEventCounts[item.EventID] = [2]int{item.RegisteredCount, item.AttendedCount}
	}
	if globalEventCounts[firstEventID] != [2]int{2, 1} {
		t.Fatalf("first global event counts = %v, want [2 1]", globalEventCounts[firstEventID])
	}
	if globalEventCounts[secondEventID] != [2]int{1, 1} {
		t.Fatalf("second global event counts = %v, want [1 1]", globalEventCounts[secondEventID])
	}
}

func TestAdminAttendanceFiltersGroupDateAndCategoryAndReturnsNullWithoutData(t *testing.T) {
	f := newTestFixture(t)
	ctx := context.Background()
	now := time.Now().UTC().Truncate(time.Second)
	var eventID string
	if err := f.pool.QueryRow(ctx,
		"INSERT INTO events (organizer_id,title,description,category,location,starts_at,ends_at,status) VALUES ($1,'Filtered event','Analytics filter test','educational','Campus',$2,$3,'approved') RETURNING id::text",
		f.organizerID, now.Add(-48*time.Hour), now.Add(-46*time.Hour),
	).Scan(&eventID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, "INSERT INTO registrations (event_id,student_id,status,attended) VALUES ($1,$2,'active',true)", eventID, f.studentID); err != nil {
		t.Fatal(err)
	}
	otherCategoryID := ""
	if err := f.pool.QueryRow(ctx,
		"INSERT INTO events (organizer_id,title,description,category,location,starts_at,ends_at,status) VALUES ($1,'Other category event','Category filter test','sports','Campus',$2,$3,'approved') RETURNING id::text",
		f.organizerID, now.Add(-47*time.Hour), now.Add(-45*time.Hour),
	).Scan(&otherCategoryID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, "INSERT INTO registrations (event_id,student_id,status,attended) VALUES ($1,$2,'active',false)", otherCategoryID, f.studentID); err != nil {
		t.Fatal(err)
	}
	oldEventID := ""
	if err := f.pool.QueryRow(ctx,
		"INSERT INTO events (organizer_id,title,description,category,location,starts_at,ends_at,status) VALUES ($1,'Outside period event','Date filter test','educational','Campus',$2,$3,'approved') RETURNING id::text",
		f.organizerID, now.Add(-10*24*time.Hour), now.Add(-10*24*time.Hour+2*time.Hour),
	).Scan(&oldEventID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, "INSERT INTO registrations (event_id,student_id,status,attended) VALUES ($1,$2,'active',true)", oldEventID, f.studentID); err != nil {
		t.Fatal(err)
	}
	from := now.Add(-72 * time.Hour).Format(time.RFC3339)
	to := now.Add(-24 * time.Hour).Format(time.RFC3339)
	query := "/admin/attendance?groupId=" + f.groupID + "&dateFrom=" + url.QueryEscape(from) + "&dateTo=" + url.QueryEscape(to) + "&category=educational"
	response := f.request(http.MethodGet, query, "", f.adminCookie, "")
	if response.Code != http.StatusOK {
		t.Fatalf("filtered attendance request: %d %s", response.Code, response.Body.String())
	}
	dashboard := readData[administration.AttendanceDashboard](t, response)
	if len(dashboard.Groups) != 1 || dashboard.Groups[0].ID != f.groupID {
		t.Fatalf("selected group was not applied: %+v", dashboard.Groups)
	}
	group := dashboard.Groups[0]
	if group.StudentCount != 1 || group.UniqueRegisteredCount != 1 || group.RegisteredCount != 1 || group.AttendedCount != 1 || group.EngagementRate == nil || *group.EngagementRate != 100 || group.AttendanceRate == nil || *group.AttendanceRate != 100 || len(dashboard.Events) != 1 {
		t.Fatalf("filtered group aggregates mismatch: %+v", group)
	}

	var emptyGroup string
	if err := f.pool.QueryRow(ctx, "INSERT INTO student_groups (name) VALUES ('EMPTY-00') RETURNING id::text").Scan(&emptyGroup); err != nil {
		t.Fatal(err)
	}
	emptyResponse := f.request(http.MethodGet, "/admin/attendance?groupId="+emptyGroup, "", f.adminCookie, "")
	if emptyResponse.Code != http.StatusOK {
		t.Fatalf("empty group analytics: %d %s", emptyResponse.Code, emptyResponse.Body.String())
	}
	empty := readData[administration.AttendanceDashboard](t, emptyResponse)
	if len(empty.Groups) != 1 || empty.Groups[0].StudentCount != 0 || empty.Groups[0].EngagementRate != nil || empty.Groups[0].AttendanceRate != nil || empty.Statistics.EngagementRate != nil || empty.Statistics.AttendanceRate != nil {
		t.Fatalf("empty denominator must be null rather than a fabricated percentage: %+v", empty)
	}
}
