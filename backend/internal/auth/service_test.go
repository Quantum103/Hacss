package auth

import (
	"bytes"
	"context"
	"errors"
	"strings"
	"testing"
	"time"
)

type testHasher struct{}

func (testHasher) HashPassword(password string) (string, error) { return "hash:" + password, nil }
func (testHasher) VerifyPassword(password, hash string) (bool, error) {
	return hash == "hash:"+password, nil
}

type fakeRepository struct {
	user              UserRecord
	session           SessionRecord
	emailExists       bool
	createdRole       Role
	createdGroup      string
	missingGroup      bool
	invitePreview     OrganizerInvitePreview
	inviteError       error
	inviteTokenHash   []byte
	inviteCreateError error
	createdOrganizer  User
	csrfHash          []byte
	revoked           bool
}

func (f *fakeRepository) CreateStudentWithSession(_ context.Context, fullName, group, email, passwordHash string, _ SessionToCreate) (User, error) {
	if f.missingGroup {
		return User{}, ErrStudentGroupNotFound
	}
	if f.emailExists {
		return User{}, ErrEmailAlreadyExists
	}
	f.emailExists = true
	f.createdGroup = group
	g := group
	return User{ID: "user-1", Email: email, FullName: fullName, Group: &g, Role: RoleStudent, CreatedAt: time.Now()}, nil
}
func (f *fakeRepository) FindUserByEmail(_ context.Context, email string) (UserRecord, error) {
	if f.user.Email != email && !(f.user.Role == RoleCurator && strings.EqualFold(f.user.FullName, email)) {
		return UserRecord{}, ErrNotFound
	}
	return f.user, nil
}
func (f *fakeRepository) CreateSession(context.Context, string, SessionToCreate) error { return nil }
func (f *fakeRepository) FindActiveSession(context.Context, []byte) (SessionRecord, error) {
	return f.session, nil
}
func (f *fakeRepository) RotateCSRF(_ context.Context, _ string, hash []byte) error {
	f.csrfHash = append([]byte(nil), hash...)
	return nil
}
func (f *fakeRepository) GetCSRFHash(context.Context, string) ([]byte, error) { return f.csrfHash, nil }
func (f *fakeRepository) RevokeSession(context.Context, string) error         { f.revoked = true; return nil }
func (f *fakeRepository) CreatePrivilegedUser(_ context.Context, _, _, _ string, role Role) error {
	f.createdRole = role
	return nil
}

func (f *fakeRepository) InspectOrganizerInvite(_ context.Context, tokenHash []byte) (OrganizerInvitePreview, error) {
	f.inviteTokenHash = append([]byte(nil), tokenHash...)
	if f.inviteError != nil {
		return OrganizerInvitePreview{}, f.inviteError
	}
	return f.invitePreview, nil
}

func (f *fakeRepository) CreateOrganizerWithInviteSession(_ context.Context, tokenHash []byte, fullName, email, passwordHash string, _ SessionToCreate) (User, error) {
	if f.inviteCreateError != nil {
		return User{}, f.inviteCreateError
	}
	if f.emailExists {
		return User{}, ErrEmailAlreadyExists
	}
	if len(f.inviteTokenHash) > 0 && !bytes.Equal(tokenHash, f.inviteTokenHash) {
		return User{}, ErrOrganizerInviteInvalid
	}
	f.emailExists = true
	f.createdRole = RoleOrganizer
	organizationID := f.invitePreview.OrganizationID
	f.createdOrganizer = User{ID: "organizer-1", Email: email, FullName: fullName, OrganizationID: &organizationID, Role: RoleOrganizer, CreatedAt: time.Now()}
	return f.createdOrganizer, nil
}

func newTestService(t *testing.T, repo *fakeRepository) *Service {
	t.Helper()
	s, err := NewService(repo, testHasher{})
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestRegisterValidatesAndCreatesStudentWithGroup(t *testing.T) {
	repo := &fakeRepository{}
	s := newTestService(t, repo)
	result, err := s.Register(context.Background(), RegisterInput{FullName: "  Иван Иванов ", Group: " ИС-21 ", Email: " Student@Example.edu ", Password: "correct-horse-123"})
	if err != nil {
		t.Fatal(err)
	}
	if result.User.Role != RoleStudent || result.User.Group == nil || *result.User.Group != "ИС-21" || repo.createdGroup != "ИС-21" {
		t.Fatalf("unexpected student registration: %+v", result.User)
	}
	if result.Token == "" {
		t.Fatal("session token was not returned")
	}
}
func TestRegisterRejectsMissingGroupAndInvalidFields(t *testing.T) {
	s := newTestService(t, &fakeRepository{})
	_, err := s.Register(context.Background(), RegisterInput{FullName: "", Email: "bad", Password: "short"})
	var validation *ValidationError
	if !errors.As(err, &validation) {
		t.Fatalf("expected validation error, got %v", err)
	}
	for _, key := range []string{"fullName", "group", "email", "password"} {
		if _, ok := validation.Fields[key]; !ok {
			t.Errorf("missing validation error for %s", key)
		}
	}
}
func TestRegisterDuplicateEmail(t *testing.T) {
	s := newTestService(t, &fakeRepository{emailExists: true})
	_, err := s.Register(context.Background(), RegisterInput{FullName: "Иван", Group: "ИС-21", Email: "student@example.edu", Password: "long-enough-password"})
	if !errors.Is(err, ErrEmailAlreadyExists) {
		t.Fatalf("expected duplicate conflict, got %v", err)
	}
}
func TestLoginUsesSameCredentialFailureForUnknownAndWrongPassword(t *testing.T) {
	repo := &fakeRepository{user: UserRecord{User: User{ID: "u", Email: "known@example.edu", Role: RoleStudent}, PasswordHash: "hash:right-password"}}
	s := newTestService(t, repo)
	_, unknown := s.Login(context.Background(), LoginInput{Email: "unknown@example.edu", Password: "wrong-password"})
	_, wrong := s.Login(context.Background(), LoginInput{Email: "known@example.edu", Password: "wrong-password"})
	if !errors.Is(unknown, ErrInvalidCredentials) || !errors.Is(wrong, ErrInvalidCredentials) {
		t.Fatalf("credential failures differ: unknown=%v wrong=%v", unknown, wrong)
	}
}
func TestCuratorCanLoginUsingFullNameAndPassword(t *testing.T) {
	repo := &fakeRepository{user: UserRecord{
		User:         User{ID: "curator-1", FullName: "Иван Иванов", Role: RoleCurator},
		PasswordHash: "hash:curator-password",
	}}
	s := newTestService(t, repo)
	result, err := s.Login(context.Background(), LoginInput{Email: "  иВАН иВАНОВ ", Password: "curator-password"})
	if err != nil {
		t.Fatal(err)
	}
	if result.User.Role != RoleCurator || result.User.FullName != "Иван Иванов" || result.Token == "" {
		t.Fatalf("unexpected curator login result: %+v", result)
	}
}

func TestPrivilegedUserAllowsOrganizerCuratorOrAdmin(t *testing.T) {
	repo := &fakeRepository{}
	s := newTestService(t, repo)
	if err := s.CreatePrivilegedUser(context.Background(), "Admin", "admin@example.edu", "long-enough-password", RoleAdmin); err != nil {
		t.Fatal(err)
	}
	if repo.createdRole != RoleAdmin {
		t.Fatalf("unexpected role %q", repo.createdRole)
	}
	if err := s.CreatePrivilegedUser(context.Background(), "Curator", "curator@example.edu", "long-enough-password", RoleCurator); err != nil {
		t.Fatalf("curator role must be accepted by the privileged procedure: %v", err)
	}
	if repo.createdRole != RoleCurator {
		t.Fatalf("unexpected curator role %q", repo.createdRole)
	}
	if err := s.CreatePrivilegedUser(context.Background(), "Student", "student@example.edu", "long-enough-password", RoleStudent); err == nil {
		t.Fatal("student role must not be accepted by privileged procedure")
	}
}

func TestRegisterRejectsUnlistedStudentGroup(t *testing.T) {
	s := newTestService(t, &fakeRepository{missingGroup: true})
	_, err := s.Register(context.Background(), RegisterInput{
		FullName: "Student", Group: "UNKNOWN-99", Email: "student@example.edu", Password: "long-enough-password",
	})
	if !errors.Is(err, ErrStudentGroupNotFound) {
		t.Fatalf("expected unlisted group error, got %v", err)
	}
}

func TestOrganizerInviteInspectionAndRegistration(t *testing.T) {
	rawToken, err := randomToken()
	if err != nil {
		t.Fatal(err)
	}
	organizationID := "org-1"
	repo := &fakeRepository{invitePreview: OrganizerInvitePreview{
		OrganizationID: organizationID, OrganizationName: "College Union", ExpiresAt: time.Now().Add(time.Hour),
	}}
	s := newTestService(t, repo)
	preview, err := s.InspectOrganizerInvite(context.Background(), rawToken)
	if err != nil {
		t.Fatal(err)
	}
	if preview.OrganizationID != organizationID || preview.OrganizationName != "College Union" {
		t.Fatalf("unexpected invite preview: %+v", preview)
	}
	expectedHash := append([]byte(nil), repo.inviteTokenHash...)
	result, err := s.RegisterOrganizer(context.Background(), OrganizerRegistrationInput{
		InviteToken: rawToken, FullName: "  Organizer Name  ", Email: " Organizer@Example.edu ", Password: "strong-organizer-password",
	})
	if err != nil {
		t.Fatal(err)
	}
	if result.User.Role != RoleOrganizer || result.User.FullName != "Organizer Name" || result.User.Email != "organizer@example.edu" {
		t.Fatalf("unexpected organizer user: %+v", result.User)
	}
	if result.User.OrganizationID == nil || *result.User.OrganizationID != organizationID {
		t.Fatalf("organization was not inherited from the invitation: %+v", result.User)
	}
	if result.Token == "" {
		t.Fatal("organizer session token was not returned")
	}
	if !bytes.Equal(expectedHash, repo.inviteTokenHash) {
		t.Fatal("invitation token hash changed unexpectedly")
	}
}

func TestOrganizerInviteRegistrationRejectsMalformedAndInactiveInvites(t *testing.T) {
	s := newTestService(t, &fakeRepository{})
	_, err := s.RegisterOrganizer(context.Background(), OrganizerRegistrationInput{
		InviteToken: "not-a-token", FullName: "Organizer", Email: "organizer@example.edu", Password: "strong-organizer-password",
	})
	var validation *ValidationError
	if !errors.As(err, &validation) {
		t.Fatalf("malformed invite must return validation error, got %v", err)
	}
	if _, ok := validation.Fields["inviteToken"]; !ok {
		t.Fatalf("missing invite token field error: %+v", validation.Fields)
	}

	rawToken, tokenErr := randomToken()
	if tokenErr != nil {
		t.Fatal(tokenErr)
	}
	repo := &fakeRepository{inviteError: ErrOrganizerInviteInvalid, inviteCreateError: ErrOrganizerInviteInvalid}
	s = newTestService(t, repo)
	if _, err := s.InspectOrganizerInvite(context.Background(), rawToken); !errors.Is(err, ErrOrganizerInviteInvalid) {
		t.Fatalf("inactive invite inspection must fail: %v", err)
	}
	if _, err := s.RegisterOrganizer(context.Background(), OrganizerRegistrationInput{
		InviteToken: rawToken, FullName: "Organizer", Email: "organizer@example.edu", Password: "strong-organizer-password",
	}); !errors.Is(err, ErrOrganizerInviteInvalid) {
		t.Fatalf("inactive invite registration must fail: %v", err)
	}
}
