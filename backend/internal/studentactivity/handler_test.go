package studentactivity

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/Quantum103/Hacss/backend/internal/auth"
	"github.com/Quantum103/Hacss/backend/internal/config"
	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/go-chi/chi/v5"
)

type fakeRepository struct {
	curatorID, groupID, studentID string
	curatorErr, adminErr          error
	result                        StudentActivity
}

func (f *fakeRepository) GetCuratorStudentActivity(_ context.Context, curatorID, studentID string, _ Filter) (StudentActivity, error) {
	f.curatorID, f.studentID = curatorID, studentID
	return f.result, f.curatorErr
}
func (f *fakeRepository) GetAdminStudentActivity(_ context.Context, groupID, studentID string, _ Filter) (StudentActivity, error) {
	f.groupID, f.studentID = groupID, studentID
	return f.result, f.adminErr
}

type authRepositoryStub struct{ user auth.User }

func (a authRepositoryStub) CreateStudentWithSession(context.Context, string, string, string, string, auth.SessionToCreate) (auth.User, error) {
	return auth.User{}, nil
}
func (a authRepositoryStub) UpdateStudentProfile(context.Context, string, string, string) (auth.User, error) {
	return auth.User{}, nil
}
func (a authRepositoryStub) FindUserByEmail(context.Context, string) (auth.UserRecord, error) {
	return auth.UserRecord{}, auth.ErrNotFound
}
func (a authRepositoryStub) FindCuratorByFullName(context.Context, string) (auth.UserRecord, error) {
	return auth.UserRecord{}, auth.ErrNotFound
}
func (a authRepositoryStub) CreateSession(context.Context, string, auth.SessionToCreate) error {
	return nil
}
func (a authRepositoryStub) FindActiveSession(context.Context, []byte) (auth.SessionRecord, error) {
	return auth.SessionRecord{SessionID: "session-1", User: a.user}, nil
}
func (a authRepositoryStub) RotateCSRF(context.Context, string, []byte) error    { return nil }
func (a authRepositoryStub) GetCSRFHash(context.Context, string) ([]byte, error) { return nil, nil }
func (a authRepositoryStub) RevokeSession(context.Context, string) error         { return nil }
func (a authRepositoryStub) CreatePrivilegedUser(context.Context, string, string, string, auth.Role) error {
	return nil
}
func (a authRepositoryStub) InspectOrganizerInvite(context.Context, []byte) (auth.OrganizerInvitePreview, error) {
	return auth.OrganizerInvitePreview{}, auth.ErrOrganizerInviteInvalid
}
func (a authRepositoryStub) CreateOrganizerWithInviteSession(context.Context, []byte, string, string, string, auth.SessionToCreate) (auth.User, error) {
	return auth.User{}, auth.ErrOrganizerInviteInvalid
}

type testHasher struct{}

func (testHasher) HashPassword(string) (string, error)         { return "unused", nil }
func (testHasher) VerifyPassword(string, string) (bool, error) { return false, nil }

func testRouter(t *testing.T, activity Repository, role auth.Role) http.Handler {
	t.Helper()
	service, err := auth.NewService(authRepositoryStub{user: auth.User{ID: "principal-1", Role: role}}, testHasher{})
	if err != nil {
		t.Fatal(err)
	}
	authHandler := auth.NewHandler(service, config.SecurityConfig{SessionCookieName: "campus_session"})
	handler, err := NewHandler(activity)
	if err != nil {
		t.Fatal(err)
	}
	router := chi.NewRouter()
	handler.MountRoutes(router, authHandler)
	return router
}
func authedRequest(router http.Handler, target string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodGet, target, nil)
	req.AddCookie(&http.Cookie{Name: "campus_session", Value: "test-session-token"})
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	return rec
}

func TestParseFilterSupportsPeriodAndCategory(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/activity?dateFrom=2026-01-01&dateTo=2026-01-31&category=educational", nil)
	filter, err := parseFilter(req)
	if err != nil {
		t.Fatal(err)
	}
	if filter.From == nil || filter.ToExclusive == nil || filter.Category == nil {
		t.Fatalf("filters were not parsed: %+v", filter)
	}
	if filter.ToExclusive.Sub(*filter.From) != 31*24*time.Hour || *filter.Category != events.CategoryEducational {
		t.Fatalf("unexpected filter values: %+v", filter)
	}
}
func TestParseFilterRejectsInvalidDatesCategoryAndUnknownParameters(t *testing.T) {
	for _, target := range []string{
		"/activity?dateFrom=2026-02-30",
		"/activity?dateFrom=2026-02-02&dateTo=2026-02-01",
		"/activity?category=unlisted",
		"/activity?groupId=other",
	} {
		t.Run(target, func(t *testing.T) {
			if _, err := parseFilter(httptest.NewRequest(http.MethodGet, target, nil)); err == nil {
				t.Fatalf("expected invalid filter to fail: %s", target)
			}
		})
	}
}
func TestAttendanceRateUsesCompletedRegistrations(t *testing.T) {
	if got := attendanceRate(2, 3); got != 66.7 {
		t.Fatalf("unexpected attendance rate: %v", got)
	}
	if got := attendanceRate(0, 0); got != 0 {
		t.Fatalf("zero denominator must return zero, got %v", got)
	}
}
func TestCuratorActivityUsesAuthenticatedCuratorAndNoClientGroup(t *testing.T) {
	stub := &fakeRepository{result: StudentActivity{Statistics: Statistics{Registrations: 3, Visits: 2, AttendanceRate: 66.7}}}
	router := testRouter(t, stub, auth.RoleCurator)
	studentID := "00000000-0000-4000-8000-000000000001"
	rec := authedRequest(router, "/curator/students/"+studentID+"/activity?dateFrom=2026-01-01")
	if rec.Code != http.StatusOK || stub.curatorID != "principal-1" || stub.studentID != studentID {
		t.Fatalf("curator scope was not taken from authenticated session: %d %s %+v", rec.Code, rec.Body.String(), stub)
	}
}
func TestAdminActivityPassesGroupForRepositoryMembershipCheck(t *testing.T) {
	stub := &fakeRepository{}
	router := testRouter(t, stub, auth.RoleAdmin)
	groupID := "00000000-0000-4000-8000-000000000002"
	studentID := "00000000-0000-4000-8000-000000000001"
	rec := authedRequest(router, "/admin/groups/"+groupID+"/students/"+studentID+"/activity")
	if rec.Code != http.StatusOK || stub.groupID != groupID || stub.studentID != studentID {
		t.Fatalf("admin endpoint did not pass selected group: %d %s", rec.Code, rec.Body.String())
	}
}
func TestCuratorCannotReadStudentOutsideAssignedGroups(t *testing.T) {
	stub := &fakeRepository{curatorErr: events.NewAPIError(http.StatusNotFound, "student_not_found", "not assigned", nil)}
	router := testRouter(t, stub, auth.RoleCurator)
	studentID := "00000000-0000-4000-8000-000000000001"
	rec := authedRequest(router, "/curator/students/"+studentID+"/activity")
	if rec.Code != http.StatusNotFound {
		t.Fatalf("unassigned student should not be exposed: %d %s", rec.Code, rec.Body.String())
	}
}
func TestAdminCannotReadStudentFromDifferentGroup(t *testing.T) {
	stub := &fakeRepository{adminErr: events.NewAPIError(http.StatusNotFound, "student_not_found", "group mismatch", nil)}
	router := testRouter(t, stub, auth.RoleAdmin)
	groupID := "00000000-0000-4000-8000-000000000002"
	studentID := "00000000-0000-4000-8000-000000000001"
	rec := authedRequest(router, "/admin/groups/"+groupID+"/students/"+studentID+"/activity")
	if rec.Code != http.StatusNotFound {
		t.Fatalf("wrong group must not expose the student: %d %s", rec.Code, rec.Body.String())
	}
}
func TestStudentActivityRoutesEnforceRoles(t *testing.T) {
	stub := &fakeRepository{}
	router := testRouter(t, stub, auth.RoleCurator)
	groupID := "00000000-0000-4000-8000-000000000002"
	studentID := "00000000-0000-4000-8000-000000000001"
	rec := authedRequest(router, "/admin/groups/"+groupID+"/students/"+studentID+"/activity")
	if rec.Code != http.StatusForbidden {
		t.Fatalf("curator must not access the admin endpoint, got %d", rec.Code)
	}
}
