package auth

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestPostgresAuthIntegration(t *testing.T) {
	dsn := os.Getenv("CAMPUS_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set CAMPUS_TEST_DATABASE_URL to run PostgreSQL integration tests")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	adminCfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	admin, err := pgxpool.NewWithConfig(ctx, adminCfg)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()

	randomName := make([]byte, 8)
	if _, err := rand.Read(randomName); err != nil {
		t.Fatal(err)
	}
	schema := "campus_auth_test_" + hex.EncodeToString(randomName)
	if _, err := admin.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	defer func() { _, _ = admin.Exec(context.Background(), "DROP SCHEMA "+schema+" CASCADE") }()

	testCfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	testCfg.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, testCfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()

	applyMigration := func(name string) {
		t.Helper()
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
	applyMigration("000001_initial_schema.up.sql")
	if _, err := pool.Exec(ctx, "INSERT INTO users (full_name,email,password_hash,role) VALUES ('Legacy Student','legacy@example.edu','test-hash','student')"); err != nil {
		t.Fatal(err)
	}
	applyMigration("000002_add_student_group.up.sql")
	if _, err := pool.Exec(ctx, "INSERT INTO users (full_name,student_group,email,password_hash,role) VALUES ('Existing Group Student','CS-00','existing-group@example.edu','test-hash','student')"); err != nil {
		t.Fatal(err)
	}
	applyMigration("000003_add_role_foundation.up.sql")
	if _, err := pool.Exec(ctx, "INSERT INTO student_groups (name) VALUES ('CS-01'),('CS-02'),('CS-03'),('CS-04')"); err != nil {
		t.Fatal(err)
	}
	var groupAdminID, groupCuratorID string
	if err := pool.QueryRow(ctx, "INSERT INTO users (full_name,email,password_hash,role) VALUES ('Group Test Admin','group-admin@example.edu','test-hash','admin') RETURNING id::text").Scan(&groupAdminID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, "INSERT INTO users (full_name,email,password_hash,role) VALUES ('Group Test Curator','group-curator@example.edu','test-hash','curator') RETURNING id::text").Scan(&groupCuratorID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx,
		"INSERT INTO curator_group_assignments (curator_id,student_group_id,assigned_by_admin_id) "+
			"SELECT $1,id,$2 FROM student_groups WHERE name IN ('CS-01','CS-02','CS-03')",
		groupCuratorID, groupAdminID,
	); err != nil {
		t.Fatal(err)
	}

	var legacyGroup *string
	if err := pool.QueryRow(ctx, "SELECT student_group FROM users WHERE email='legacy@example.edu'").Scan(&legacyGroup); err != nil {
		t.Fatal(err)
	}
	if legacyGroup != nil {
		t.Fatalf("migration must not invent a group for legacy users: %q", *legacyGroup)
	}
	var migratedGroupID *string
	if err := pool.QueryRow(ctx, "SELECT student_group_id::text FROM users WHERE email='existing-group@example.edu'").Scan(&migratedGroupID); err != nil {
		t.Fatal(err)
	}
	if migratedGroupID == nil {
		t.Fatal("migration must backfill the group registry link for existing students")
	}
	if _, err := pool.Exec(ctx, "INSERT INTO users (full_name,email,password_hash,role) VALUES ('Missing Group','missing@example.edu','test-hash','student')"); err == nil {
		t.Fatal("student row without group must be rejected after migration")
	}

	repository := NewPostgresRepository(pool)
	service, err := NewService(repository, testHasher{})
	if err != nil {
		t.Fatal(err)
	}

	if _, err := service.Register(ctx, RegisterInput{FullName: "Unlisted Student", Group: "UNKNOWN-99", Email: "unknown-group@example.edu", Password: "long-enough-password"}); !errors.Is(err, ErrStudentGroupNotFound) {
		t.Fatalf("registration must reject a group not created by an administrator: %v", err)
	}
	if _, err := service.Register(ctx, RegisterInput{FullName: "Unassigned Student", Group: "CS-04", Email: "unassigned-group@example.edu", Password: "long-enough-password"}); !errors.Is(err, ErrStudentGroupNotFound) {
		t.Fatalf("registration must reject an existing group without an assigned curator: %v", err)
	}

	var wg sync.WaitGroup
	errs := make(chan error, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := service.Register(ctx, RegisterInput{FullName: "Concurrent Student", Group: "CS-01", Email: "race@example.edu", Password: "long-enough-password"})
			errs <- err
		}()
	}
	wg.Wait()
	close(errs)
	successes, duplicates := 0, 0
	for err := range errs {
		if err == nil {
			successes++
		} else if errors.Is(err, ErrEmailAlreadyExists) {
			duplicates++
		} else {
			t.Fatalf("unexpected concurrent register error: %v", err)
		}
	}
	if successes != 1 || duplicates != 1 {
		t.Fatalf("expected one winner and one conflict, got success=%d conflicts=%d", successes, duplicates)
	}

	registration, err := service.Register(ctx, RegisterInput{FullName: "Session Student", Group: "CS-02", Email: "session@example.edu", Password: "long-enough-password"})
	if err != nil {
		t.Fatal(err)
	}
	updatedProfile, err := service.UpdateStudentProfile(ctx, registration.User.ID, ProfileUpdateInput{
		FullName: "Updated Session Student", Email: "session-updated@example.edu",
	})
	if err != nil {
		t.Fatalf("update student profile: %v", err)
	}
	if updatedProfile.FullName != "Updated Session Student" || updatedProfile.Email != "session-updated@example.edu" {
		t.Fatalf("updated profile was not persisted: %+v", updatedProfile)
	}
	currentPrincipal, err := service.Authenticate(ctx, registration.Token)
	if err != nil {
		t.Fatalf("session should remain valid after profile update: %v", err)
	}
	if currentPrincipal.FullName != "Updated Session Student" || currentPrincipal.Email != "session-updated@example.edu" {
		t.Fatalf("current session did not pick up changed profile values: %+v", currentPrincipal.User)
	}
	if _, err := service.UpdateStudentProfile(ctx, registration.User.ID, ProfileUpdateInput{
		FullName: "Updated Session Student", Email: "legacy@example.edu",
	}); !errors.Is(err, ErrEmailAlreadyExists) {
		t.Fatalf("duplicate profile email must be rejected: %v", err)
	}
	if registration.User.Role != RoleStudent || registration.User.Group == nil || *registration.User.Group != "CS-02" {
		t.Fatalf("student group not persisted: %+v", registration.User)
	}
	if registration.User.GroupID == nil || registration.User.OrganizationID != nil {
		t.Fatalf("student group/organization identifiers were not persisted correctly: %+v", registration.User)
	}
	var registeredCuratorID string
	if err := pool.QueryRow(ctx,
		"SELECT a.curator_id::text FROM users s JOIN curator_group_assignments a ON a.student_group_id=s.student_group_id WHERE s.id=$1 AND s.role='student'",
		registration.User.ID,
	).Scan(&registeredCuratorID); err != nil {
		t.Fatalf("registered student must resolve to the curator assigned to the entered group: %v", err)
	}
	if registeredCuratorID != groupCuratorID {
		t.Fatalf("student was linked to the wrong curator: got %s want %s", registeredCuratorID, groupCuratorID)
	}
	tokenHash := hashToken(registration.Token)
	var storedHash []byte
	var sessionID string
	if err := pool.QueryRow(ctx, "SELECT id::text,token_hash FROM sessions WHERE token_hash=$1", tokenHash).Scan(&sessionID, &storedHash); err != nil {
		t.Fatal(err)
	}
	if len(storedHash) != sha256.Size {
		t.Fatalf("session token hash must be 32 bytes, got %d", len(storedHash))
	}
	principal, err := service.Authenticate(ctx, registration.Token)
	if err != nil {
		t.Fatal(err)
	}
	csrf, err := service.IssueCSRF(ctx, principal.SessionID)
	if err != nil {
		t.Fatal(err)
	}
	valid, err := service.ValidateCSRF(ctx, principal.SessionID, csrf)
	if err != nil || !valid {
		t.Fatalf("valid CSRF token rejected: %v %v", valid, err)
	}
	storedCSRFHash, err := repository.GetCSRFHash(ctx, principal.SessionID)
	if err != nil {
		t.Fatal(err)
	}
	expectedCSRFHash := sha256.Sum256([]byte(csrf))
	if len(storedCSRFHash) != sha256.Size || !bytes.Equal(storedCSRFHash, expectedCSRFHash[:]) {
		t.Fatal("database must contain only the SHA-256 hash of the CSRF token")
	}
	if err := service.RevokeSession(ctx, principal.SessionID); err != nil {
		t.Fatal(err)
	}
	if _, err := service.Authenticate(ctx, registration.Token); !errors.Is(err, ErrInvalidSession) {
		t.Fatalf("revoked session was accepted: %v", err)
	}

	expired, err := service.Register(ctx, RegisterInput{FullName: "Expired Student", Group: "CS-03", Email: "expired@example.edu", Password: "long-enough-password"})
	if err != nil {
		t.Fatal(err)
	}
	expiredHash := hashToken(expired.Token)
	if _, err := pool.Exec(ctx, "UPDATE sessions SET created_at=clock_timestamp()-interval '2 seconds', expires_at=clock_timestamp()-interval '1 second' WHERE token_hash=$1", expiredHash); err != nil {
		t.Fatal(err)
	}
	if _, err := service.Authenticate(ctx, expired.Token); !errors.Is(err, ErrInvalidSession) {
		t.Fatalf("expired session was accepted: %v", err)
	}

	// Verify privileged account creation before rolling back the group migration.
	privilegedService, err := NewService(NewPostgresRepository(pool), testHasher{})
	if err != nil {
		t.Fatal(err)
	}
	if err := privilegedService.CreatePrivilegedUser(ctx, "Campus Organizer", "organizer@example.edu", "long-enough-password", RoleOrganizer); err != nil {
		t.Fatal(err)
	}
	if err := privilegedService.CreatePrivilegedUser(ctx, "Campus Curator", "curator@example.edu", "long-enough-password", RoleCurator); err != nil {
		t.Fatal(err)
	}
	if err := privilegedService.CreatePrivilegedUser(ctx, "Attempted Escalation", "organizer@example.edu", "different-long-password", RoleAdmin); !errors.Is(err, ErrEmailAlreadyExists) {
		t.Fatalf("existing privileged user's role must not be changed automatically: %v", err)
	}
	var organizerRole Role
	var organizerGroup *string
	if err := pool.QueryRow(ctx, "SELECT role, student_group FROM users WHERE email='organizer@example.edu'").Scan(&organizerRole, &organizerGroup); err != nil {
		t.Fatal(err)
	}
	if organizerRole != RoleOrganizer || organizerGroup != nil {
		t.Fatalf("unexpected privileged account values: role=%s group=%v", organizerRole, organizerGroup)
	}
	if _, err := pool.Exec(ctx, "DELETE FROM users WHERE email='curator@example.edu'"); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, "DELETE FROM users WHERE email='group-curator@example.edu'"); err != nil {
		t.Fatal(err)
	}

	roleFoundationDown, err := os.ReadFile(filepath.Join("..", "..", "migrations", "000003_add_role_foundation.down.sql"))
	if err != nil {
		t.Fatal(err)
	}
	for _, statement := range strings.Split(string(roleFoundationDown), ";") {
		statement = strings.TrimSpace(statement)
		if statement == "" {
			continue
		}
		if _, err := pool.Exec(ctx, statement); err != nil {
			t.Fatalf("roll back migration 000003: %v", err)
		}
	}

	downMigration, err := os.ReadFile(filepath.Join("..", "..", "migrations", "000002_add_student_group.down.sql"))
	if err != nil {
		t.Fatal(err)
	}
	for _, statement := range strings.Split(string(downMigration), ";") {
		statement = strings.TrimSpace(statement)
		if statement == "" {
			continue
		}
		if _, err := pool.Exec(ctx, statement); err != nil {
			t.Fatalf("roll back migration 000002: %v", err)
		}
	}
	var columnExists bool
	if err := pool.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=$1 AND table_name='users' AND column_name='student_group')", schema).Scan(&columnExists); err != nil {
		t.Fatal(err)
	}
	if columnExists {
		t.Fatal("student_group still exists after rolling back migration 000002")
	}

}

func hashToken(token string) []byte {
	hash := sha256.Sum256([]byte(token))
	return hash[:]
}
