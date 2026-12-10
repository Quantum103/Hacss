package curator_test

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Quantum103/Hacss/backend/internal/curator"
	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/jackc/pgx/v5/pgxpool"
)

type curatorFixture struct {
	pool *pgxpool.Pool
}

func newCuratorFixture(t *testing.T) *curatorFixture {
	t.Helper()

	dsn := os.Getenv("CAMPUS_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set CAMPUS_TEST_DATABASE_URL to run PostgreSQL curator integration tests")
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

	schema := fmt.Sprintf("campus_curator_test_%d", time.Now().UnixNano())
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
		"000006_event_posters.up.sql",
	} {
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

	return &curatorFixture{pool: pool}
}

func (f *curatorFixture) addUser(t *testing.T, name, email, role, groupName string) string {
	t.Helper()

	var groupValue any
	if groupName != "" {
		groupValue = groupName
	}

	var id string
	err := f.pool.QueryRow(context.Background(),
		"INSERT INTO users (full_name,email,password_hash,role,student_group) "+
			"VALUES ($1,$2,'test-password-hash',$3,$4) RETURNING id::text",
		name, email, role, groupValue,
	).Scan(&id)
	if err != nil {
		t.Fatalf("insert %s user: %v", role, err)
	}
	return id
}

func (f *curatorFixture) addGroup(t *testing.T, name string) string {
	t.Helper()

	var id string
	if err := f.pool.QueryRow(context.Background(),
		"INSERT INTO student_groups (name) VALUES ($1) RETURNING id::text", name,
	).Scan(&id); err != nil {
		t.Fatalf("insert student group %s: %v", name, err)
	}
	return id
}

func (f *curatorFixture) addStudent(t *testing.T, name, email, groupName, groupID string) string {
	t.Helper()

	id := f.addUser(t, name, email, "student", groupName)
	if _, err := f.pool.Exec(context.Background(),
		"UPDATE users SET student_group_id=$2 WHERE id=$1", id, groupID,
	); err != nil {
		t.Fatalf("assign student %s to group: %v", name, err)
	}
	return id
}

func (f *curatorFixture) addEvent(t *testing.T, organizerID, title, status string, startsAt, endsAt time.Time) string {
	t.Helper()

	var id string
	err := f.pool.QueryRow(context.Background(),
		"INSERT INTO events (organizer_id,title,description,category,location,starts_at,ends_at,status) "+
			"VALUES ($1,$2,'Curator attendance test','educational','Campus',$3,$4,$5) RETURNING id::text",
		organizerID, title, startsAt, endsAt, status,
	).Scan(&id)
	if err != nil {
		t.Fatalf("insert event %s: %v", title, err)
	}
	return id
}

func (f *curatorFixture) addRegistration(t *testing.T, eventID, studentID, status string, attended bool) {
	t.Helper()

	_, err := f.pool.Exec(context.Background(),
		"INSERT INTO registrations (event_id,student_id,status,attended,cancelled_at) "+
			"VALUES ($1,$2,$3,$4,CASE WHEN $3::varchar='cancelled' THEN clock_timestamp() ELSE NULL END)",
		eventID, studentID, status, attended,
	)
	if err != nil {
		t.Fatalf("insert %s registration: %v", status, err)
	}
}

func TestPostgresCuratorDashboardAttendanceIsScopedAndCountsCompletedEvents(t *testing.T) {
	f := newCuratorFixture(t)
	ctx := context.Background()
	now := time.Now().UTC().Truncate(time.Microsecond)

	adminID := f.addUser(t, "Admin", "admin-curator-test@example.test", "admin", "")
	curatorID := f.addUser(t, "Group Curator", "curator-test@example.test", "curator", "")
	otherCuratorID := f.addUser(t, "Other Curator", "other-curator-test@example.test", "curator", "")
	organizerID := f.addUser(t, "Organizer", "organizer-curator-test@example.test", "organizer", "")

	assignedGroupID := f.addGroup(t, "ИС-21")
	otherGroupID := f.addGroup(t, "ИС-22")
	for _, assignment := range []struct {
		curatorID string
		groupID   string
	}{
		{curatorID: curatorID, groupID: assignedGroupID},
		{curatorID: otherCuratorID, groupID: otherGroupID},
	} {
		if _, err := f.pool.Exec(ctx,
			"INSERT INTO curator_group_assignments (curator_id,student_group_id,assigned_by_admin_id) "+
				"VALUES ($1,$2,$3)",
			assignment.curatorID, assignment.groupID, adminID,
		); err != nil {
			t.Fatal(err)
		}
	}

	firstStudentID := f.addStudent(t, "Student One", "student-one-curator-test@example.test", "ИС-21", assignedGroupID)
	secondStudentID := f.addStudent(t, "Student Two", "student-two-curator-test@example.test", "ИС-21", assignedGroupID)
	otherStudentID := f.addStudent(t, "Other Group Student", "student-other-curator-test@example.test", "ИС-22", otherGroupID)

	firstEventID := f.addEvent(t, organizerID, "Finished Event One", "approved",
		now.Add(-48*time.Hour), now.Add(-46*time.Hour))
	secondEventID := f.addEvent(t, organizerID, "Finished Event Two", "approved",
		now.Add(-24*time.Hour), now.Add(-22*time.Hour))
	cancelledEventID := f.addEvent(t, organizerID, "Cancelled Registration Event", "approved",
		now.Add(-12*time.Hour), now.Add(-10*time.Hour))
	futureEventID := f.addEvent(t, organizerID, "Future Event", "approved",
		now.Add(24*time.Hour), now.Add(26*time.Hour))
	pendingEventID := f.addEvent(t, organizerID, "Unapproved Event", "pending",
		now.Add(-72*time.Hour), now.Add(-70*time.Hour))

	f.addRegistration(t, firstEventID, firstStudentID, "active", true)
	f.addRegistration(t, firstEventID, secondStudentID, "active", false)
	f.addRegistration(t, secondEventID, firstStudentID, "active", true)
	f.addRegistration(t, cancelledEventID, secondStudentID, "cancelled", false)
	f.addRegistration(t, futureEventID, secondStudentID, "active", false)
	f.addRegistration(t, pendingEventID, secondStudentID, "active", false)
	f.addRegistration(t, firstEventID, otherStudentID, "active", true)

	repository, err := curator.NewPostgresRepository(f.pool)
	if err != nil {
		t.Fatal(err)
	}

	dashboard, err := repository.GetDashboard(ctx, curatorID, events.AnalyticsFilter{})
	if err != nil {
		t.Fatal(err)
	}

	if dashboard.Statistics.GroupCount != 1 || dashboard.Statistics.StudentCount != 2 {
		t.Fatalf("curator group/student counts = (%d, %d), want (1, 2)",
			dashboard.Statistics.GroupCount, dashboard.Statistics.StudentCount)
	}
	if dashboard.Statistics.RegisteredCount != 3 || dashboard.Statistics.AttendedCount != 2 {
		t.Fatalf("overall attendance = (%d registered, %d attended), want (3, 2)",
			dashboard.Statistics.RegisteredCount, dashboard.Statistics.AttendedCount)
	}
	if dashboard.Statistics.AttendanceRate == nil || *dashboard.Statistics.AttendanceRate != 66.7 || dashboard.Statistics.UniqueRegisteredCount != 2 || dashboard.Statistics.EngagementRate == nil || *dashboard.Statistics.EngagementRate != 100 {
		t.Fatalf("overall attendance rate = %v, want 66.7", dashboard.Statistics.AttendanceRate)
	}
	if len(dashboard.Groups) != 1 || dashboard.Groups[0].ID != assignedGroupID {
		t.Fatalf("dashboard contains a group outside the curator assignment: %+v", dashboard.Groups)
	}

	group := dashboard.Groups[0]
	if group.RegisteredCount != 3 || group.AttendedCount != 2 || group.AttendanceRate == nil || *group.AttendanceRate != 66.7 || group.UniqueRegisteredCount != 2 || group.EngagementRate == nil || *group.EngagementRate != 100 {
		t.Fatalf("group attendance statistics are incorrect: %+v", group)
	}
	if len(group.Events) != 2 {
		t.Fatalf("group should contain only two completed approved events, got %+v", group.Events)
	}

	eventCounts := make(map[string][2]int, len(group.Events))
	for _, event := range group.Events {
		eventCounts[event.EventID] = [2]int{event.RegisteredCount, event.AttendedCount}
	}
	if eventCounts[firstEventID] != [2]int{2, 1} {
		t.Fatalf("first event counts = %v, want [2 1]", eventCounts[firstEventID])
	}
	if eventCounts[secondEventID] != [2]int{1, 1} {
		t.Fatalf("second event counts = %v, want [1 1]", eventCounts[secondEventID])
	}
}

func TestCuratorDashboardFiltersCategoryAndPeriodWithoutLeakingOtherGroups(t *testing.T) {
	f := newCuratorFixture(t)
	ctx := context.Background()
	now := time.Now().UTC().Truncate(time.Second)
	adminID := f.addUser(t, "Admin", "admin-filter-curator@example.test", "admin", "")
	curatorID := f.addUser(t, "Assigned Curator", "assigned-filter-curator@example.test", "curator", "")
	otherCuratorID := f.addUser(t, "Other Curator", "other-filter-curator@example.test", "curator", "")
	organizerID := f.addUser(t, "Organizer", "organizer-filter-curator@example.test", "organizer", "")
	assignedGroup := f.addGroup(t, "FILTER-21")
	otherGroup := f.addGroup(t, "FILTER-22")
	for _, assignment := range []struct{ curatorID, groupID string }{{curatorID, assignedGroup}, {otherCuratorID, otherGroup}} {
		if _, err := f.pool.Exec(ctx, "INSERT INTO curator_group_assignments (curator_id,student_group_id,assigned_by_admin_id) VALUES ($1,$2,$3)", assignment.curatorID, assignment.groupID, adminID); err != nil {
			t.Fatal(err)
		}
	}
	student := f.addStudent(t, "Assigned Student", "assigned-filter-student@example.test", "FILTER-21", assignedGroup)
	otherStudent := f.addStudent(t, "Other Student", "other-filter-student@example.test", "FILTER-22", otherGroup)
	pastStart, pastEnd := now.Add(-48*time.Hour), now.Add(-46*time.Hour)
	assignedEvent := f.addEvent(t, organizerID, "Assigned completed", "approved", pastStart, pastEnd)
	otherEvent := f.addEvent(t, organizerID, "Other completed", "approved", pastStart, pastEnd)
	f.addRegistration(t, assignedEvent, student, "active", true)
	f.addRegistration(t, otherEvent, otherStudent, "active", true)
	repository, err := curator.NewPostgresRepository(f.pool)
	if err != nil {
		t.Fatal(err)
	}
	from, to := now.Add(-72*time.Hour), now.Add(-24*time.Hour)
	dashboard, err := repository.GetDashboard(ctx, curatorID, events.AnalyticsFilter{DateFrom: &from, DateTo: &to, Category: "career"})
	if err != nil {
		t.Fatal(err)
	}
	if len(dashboard.Groups) != 1 || dashboard.Groups[0].ID != assignedGroup || dashboard.Statistics.StudentCount != 1 || len(dashboard.Groups[0].Students) != 1 || dashboard.Groups[0].Students[0].ID != student {
		t.Fatalf("curator data escaped assigned group or group roster was lost: %+v", dashboard)
	}
	group := dashboard.Groups[0]
	if group.RegisteredCount != 0 || group.AttendedCount != 0 || group.AttendanceRate != nil || group.UniqueRegisteredCount != 0 || group.EngagementRate == nil || *group.EngagementRate != 0 {
		t.Fatalf("category filter should yield zero activity and a valid zero engagement percentage: %+v", group)
	}
}
