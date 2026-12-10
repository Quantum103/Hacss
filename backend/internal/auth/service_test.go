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
	curatorUsers      []UserRecord
	curatorLookupErr  error
	createdSessions   int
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
	profileUser       User
	profileError      error
	profileDuplicate  bool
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
func (f *fakeRepository) UpdateStudentProfile(_ context.Context, userID, fullName, email string) (User, error) {
	if f.profileError != nil {
		return User{}, f.profileError
	}
	user := f.profileUser
	if user.ID == "" {
		user = f.user.User
	}
	if userID != user.ID || user.Role != RoleStudent {
		return User{}, ErrNotFound
	}
	if f.profileDuplicate && email != user.Email {
		return User{}, ErrEmailAlreadyExists
	}
	user.FullName = fullName
	user.Email = email
	f.profileUser = user
	return user, nil
}

func (f *fakeRepository) FindUserByEmail(_ context.Context, email string) (UserRecord, error) {
	if f.user.Role == RoleCurator || f.user.Email != email {
		return UserRecord{}, ErrNotFound
	}
	return f.user, nil
}
func (f *fakeRepository) FindCuratorByFullName(_ context.Context, fullName string) (UserRecord, error) {
	if f.curatorLookupErr != nil {
		return UserRecord{}, f.curatorLookupErr
	}
	var match UserRecord
	matches := 0
	for _, candidate := range f.curatorUsers {
		if candidate.Role == RoleCurator && strings.EqualFold(normalizeFullName(candidate.FullName), fullName) {
			match = candidate
			matches++
		}
	}
	if matches == 0 {
		return UserRecord{}, ErrNotFound
	}
	if matches > 1 {
		return UserRecord{}, ErrAmbiguousCuratorLogin
	}
	return match, nil
}
func (f *fakeRepository) CreateSession(context.Context, string, SessionToCreate) error {
	f.createdSessions++
	return nil
}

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
func TestUpdateStudentProfileValidatesAndPersistsNormalizedValues(t *testing.T) {
	repo := &fakeRepository{profileUser: User{ID: "student-1", Role: RoleStudent, FullName: "Old Name", Email: "old@example.edu"}}
	service := newTestService(t, repo)
	updated, err := service.UpdateStudentProfile(context.Background(), "student-1", ProfileUpdateInput{
		FullName: "  Иван   Иванов ", Email: " New@Example.edu ",
	})
	if err != nil {
		t.Fatal(err)
	}
	if updated.FullName != "Иван Иванов" || updated.Email != "new@example.edu" || updated.Role != RoleStudent {
		t.Fatalf("unexpected updated profile: %+v", updated)
	}
}

func TestUpdateStudentProfileRejectsInvalidEmail(t *testing.T) {
	service := newTestService(t, &fakeRepository{profileUser: User{ID: "student-1", Role: RoleStudent, Email: "old@example.edu"}})
	_, err := service.UpdateStudentProfile(context.Background(), "student-1", ProfileUpdateInput{FullName: "Student", Email: "not-an-email"})
	var validation *ValidationError
	if !errors.As(err, &validation) {
		t.Fatalf("expected validation error, got %v", err)
	}
	if _, ok := validation.Fields["email"]; !ok {
		t.Fatalf("email validation error is missing: %+v", validation.Fields)
	}
}

func TestUpdateStudentProfileRejectsDuplicateEmail(t *testing.T) {
	service := newTestService(t, &fakeRepository{
		profileUser:      User{ID: "student-1", Role: RoleStudent, Email: "old@example.edu"},
		profileDuplicate: true,
	})
	_, err := service.UpdateStudentProfile(context.Background(), "student-1", ProfileUpdateInput{FullName: "Student", Email: "taken@example.edu"})
	if !errors.Is(err, ErrEmailAlreadyExists) {
		t.Fatalf("expected duplicate email error, got %v", err)
	}
}

func TestUpdateStudentProfileCannotTargetAnotherUserOrNonStudent(t *testing.T) {
	service := newTestService(t, &fakeRepository{profileUser: User{ID: "student-1", Role: RoleStudent, Email: "old@example.edu"}})
	_, err := service.UpdateStudentProfile(context.Background(), "someone-else", ProfileUpdateInput{FullName: "Student", Email: "new@example.edu"})
	if !errors.Is(err, ErrProfileUnavailable) {
		t.Fatalf("unexpected cross-user update result: %v", err)
	}
}

func TestLoginUsesSameCredentialFailureForUnknownAndWrongPassword(t *testing.T) {
	repo := &fakeRepository{user: UserRecord{User: User{ID: "u", Email: "known@example.edu", Role: RoleStudent}, PasswordHash: "hash:right-password"}}
	s := newTestService(t, repo)
	_, unknown := s.Login(context.Background(), LoginInput{Identifier: "unknown@example.edu", Password: "wrong-password"})
	_, wrong := s.Login(context.Background(), LoginInput{Identifier: "known@example.edu", Password: "wrong-password"})
	if !errors.Is(unknown, ErrInvalidCredentials) || !errors.Is(wrong, ErrInvalidCredentials) {
		t.Fatalf("credential failures differ: unknown=%v wrong=%v", unknown, wrong)
	}
}
func TestCuratorCanLoginUsingFullNameAndPassword(t *testing.T) {
	repo := &fakeRepository{curatorUsers: []UserRecord{{
		User:         User{ID: "curator-1", FullName: "Иван   Иванов", Role: RoleCurator},
		PasswordHash: "hash:curator-password",
	}}}
	s := newTestService(t, repo)
	result, err := s.Login(context.Background(), LoginInput{Identifier: "  иВАН   иВАНОВ  ", Password: "curator-password"})
	if err != nil {
		t.Fatal(err)
	}
	if result.User.Role != RoleCurator || result.User.FullName != "Иван   Иванов" || result.Token == "" {
		t.Fatalf("unexpected curator login result: %+v", result)
	}
	if repo.createdSessions != 1 {
		t.Fatalf("successful curator login must create one session, got %d", repo.createdSessions)
	}
}

func TestCuratorLoginRejectsWrongPasswordAndAmbiguousFullNames(t *testing.T) {
	candidate := UserRecord{
		User:         User{ID: "curator-1", FullName: "Иван Иванов", Role: RoleCurator},
		PasswordHash: "hash:correct-curator-password",
	}
	t.Run("wrong password", func(t *testing.T) {
		repo := &fakeRepository{curatorUsers: []UserRecord{candidate}}
		_, err := newTestService(t, repo).Login(context.Background(), LoginInput{
			Identifier: "Иван Иванов", Password: "wrong-curator-password",
		})
		if !errors.Is(err, ErrInvalidCredentials) {
			t.Fatalf("wrong password must fail as invalid credentials, got %v", err)
		}
		if repo.createdSessions != 0 {
			t.Fatal("wrong curator password must not create a session")
		}
	})
	t.Run("ambiguous normalized full name", func(t *testing.T) {
		duplicate := candidate
		duplicate.ID = "curator-2"
		duplicate.FullName = "Иван   Иванов"
		repo := &fakeRepository{curatorUsers: []UserRecord{candidate, duplicate}}
		_, err := newTestService(t, repo).Login(context.Background(), LoginInput{
			Identifier: "Иван Иванов", Password: "correct-curator-password",
		})
		if !errors.Is(err, ErrAmbiguousCuratorLogin) {
			t.Fatalf("duplicate normalized curator names must be rejected, got %v", err)
		}
		if repo.createdSessions != 0 {
			t.Fatal("ambiguous curator login must not create a session")
		}
	})
}

func TestEmailLoginRemainsAvailableForAllOtherRoles(t *testing.T) {
	for _, role := range []Role{RoleStudent, RoleAdmin, RoleOrganizer} {
		t.Run(string(role), func(t *testing.T) {
			repo := &fakeRepository{user: UserRecord{
				User:         User{ID: string(role) + "-1", Email: string(role) + "@example.edu", Role: role},
				PasswordHash: "hash:valid-password",
			}}
			result, err := newTestService(t, repo).Login(context.Background(), LoginInput{
				Identifier: repo.user.Email, Password: "valid-password",
			})
			if err != nil {
				t.Fatal(err)
			}
			if result.User.Role != role || result.Token == "" || repo.createdSessions != 1 {
				t.Fatalf("email login did not preserve role/session: result=%+v sessions=%d", result, repo.createdSessions)
			}
		})
	}
}

func TestCuratorCannotLoginUsingTechnicalEmail(t *testing.T) {
	repo := &fakeRepository{user: UserRecord{
		User:         User{ID: "curator-1", Email: "curator@campus.invalid", FullName: "Иван Иванов", Role: RoleCurator},
		PasswordHash: "hash:correct-curator-password",
	}}
	_, err := newTestService(t, repo).Login(context.Background(), LoginInput{
		Identifier: "curator@campus.invalid", Password: "correct-curator-password",
	})
	if !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("curator technical email must not be a login, got %v", err)
	}
	if repo.createdSessions != 0 {
		t.Fatal("technical curator email login must not create a session")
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
