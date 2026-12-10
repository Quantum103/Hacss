package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"net/mail"
	"strings"
	"time"
	"unicode/utf8"
)

const SessionLifetime = 7 * 24 * time.Hour

type Service struct {
	repository Repository
	hasher     PasswordHasher
	dummyHash  string
}

func NewService(repository Repository, hasher PasswordHasher) (*Service, error) {
	if repository == nil || hasher == nil {
		return nil, fmt.Errorf("auth repository and password hasher are required")
	}
	dummyHash, err := hasher.HashPassword("campus-invalid-account-password")
	if err != nil {
		return nil, fmt.Errorf("initialize credential timing protection: %w", err)
	}
	return &Service{repository: repository, hasher: hasher, dummyHash: dummyHash}, nil
}

func (s *Service) Register(ctx context.Context, input RegisterInput) (SessionResult, error) {
	fullName := strings.TrimSpace(input.FullName)
	group := strings.TrimSpace(input.Group)
	email, emailErr := normalizeEmail(input.Email)
	fields := make(map[string]string)
	if n := utf8.RuneCountInString(fullName); n < 1 || n > 120 {
		fields["fullName"] = "Full name must contain 1–120 characters."
	}
	if n := utf8.RuneCountInString(group); n < 1 || n > 120 {
		fields["group"] = "Group name must contain 1–120 characters."
	}
	if emailErr != nil {
		fields["email"] = "Invalid email address."
	}
	if n := utf8.RuneCountInString(input.Password); n < 12 || n > 128 {
		fields["password"] = "Password must contain 12–128 characters."
	}
	if len(fields) > 0 {
		return SessionResult{}, &ValidationError{Fields: fields}
	}
	passwordHash, err := s.hasher.HashPassword(input.Password)
	if err != nil {
		return SessionResult{}, fmt.Errorf("hash registration password: %w", err)
	}
	session, rawToken, err := newSessionToCreate()
	if err != nil {
		return SessionResult{}, err
	}
	user, err := s.repository.CreateStudentWithSession(ctx, fullName, group, email, passwordHash, session)
	if errors.Is(err, ErrEmailAlreadyExists) {
		return SessionResult{}, ErrEmailAlreadyExists
	}
	if errors.Is(err, ErrStudentGroupNotFound) {
		return SessionResult{}, ErrStudentGroupNotFound
	}
	if err != nil {
		return SessionResult{}, fmt.Errorf("register student: %w", err)
	}
	return SessionResult{User: user, Token: rawToken}, nil
}

func (s *Service) InspectOrganizerInvite(ctx context.Context, rawToken string) (OrganizerInvitePreview, error) {
	hash, err := hashOrganizerInviteToken(rawToken)
	if err != nil {
		return OrganizerInvitePreview{}, ErrOrganizerInviteInvalid
	}
	return s.repository.InspectOrganizerInvite(ctx, hash)
}

func (s *Service) RegisterOrganizer(ctx context.Context, input OrganizerRegistrationInput) (SessionResult, error) {
	fullName := strings.TrimSpace(input.FullName)
	email, emailErr := normalizeEmail(input.Email)
	fields := make(map[string]string)
	if n := utf8.RuneCountInString(fullName); n < 1 || n > 120 {
		fields["fullName"] = "Full name must contain 1–120 characters."
	}
	if emailErr != nil {
		fields["email"] = "Invalid email address."
	}
	if n := utf8.RuneCountInString(input.Password); n < 12 || n > 128 {
		fields["password"] = "Password must contain 12–128 characters."
	}
	if _, err := hashOrganizerInviteToken(input.InviteToken); err != nil {
		fields["inviteToken"] = "The invitation link is invalid or expired."
	}
	if len(fields) > 0 {
		return SessionResult{}, &ValidationError{Fields: fields}
	}

	tokenHash, _ := hashOrganizerInviteToken(input.InviteToken)
	passwordHash, err := s.hasher.HashPassword(input.Password)
	if err != nil {
		return SessionResult{}, fmt.Errorf("hash organizer registration password: %w", err)
	}
	session, rawToken, err := newSessionToCreate()
	if err != nil {
		return SessionResult{}, err
	}
	user, err := s.repository.CreateOrganizerWithInviteSession(ctx, tokenHash, fullName, email, passwordHash, session)
	if errors.Is(err, ErrEmailAlreadyExists) {
		return SessionResult{}, ErrEmailAlreadyExists
	}
	if errors.Is(err, ErrOrganizerInviteInvalid) {
		return SessionResult{}, ErrOrganizerInviteInvalid
	}
	if err != nil {
		return SessionResult{}, fmt.Errorf("register organizer from invitation: %w", err)
	}
	return SessionResult{User: user, Token: rawToken}, nil
}

func hashOrganizerInviteToken(rawToken string) ([]byte, error) {
	decoded, err := base64.RawURLEncoding.DecodeString(rawToken)
	if err != nil || len(decoded) != 32 || base64.RawURLEncoding.EncodeToString(decoded) != rawToken {
		return nil, fmt.Errorf("invalid organizer invitation token")
	}
	hash := sha256.Sum256([]byte(rawToken))
	return hash[:], nil
}

func (s *Service) Login(ctx context.Context, input LoginInput) (SessionResult, error) {
	identifier := strings.TrimSpace(input.Identifier)
	if identifier == "" {
		identifier = strings.TrimSpace(input.Email)
	}
	identifierLength := utf8.RuneCountInString(identifier)
	if identifierLength < 1 || identifierLength > 254 || strings.ContainsAny(identifier, "\r\n\t") ||
		input.Password == "" || utf8.RuneCountInString(input.Password) > 128 {
		return SessionResult{}, ErrInvalidCredentials
	}

	var record UserRecord
	var err error
	if email, emailErr := normalizeEmail(identifier); emailErr == nil {
		record, err = s.repository.FindUserByEmail(ctx, email)
	} else {
		fullName := normalizeFullName(identifier)
		if n := utf8.RuneCountInString(fullName); n < 1 || n > 120 {
			_, _ = s.hasher.VerifyPassword(input.Password, s.dummyHash)
			return SessionResult{}, ErrInvalidCredentials
		}
		record, err = s.repository.FindCuratorByFullName(ctx, fullName)
	}

	if errors.Is(err, ErrNotFound) {
		_, _ = s.hasher.VerifyPassword(input.Password, s.dummyHash)
		return SessionResult{}, ErrInvalidCredentials
	}
	if errors.Is(err, ErrAmbiguousCuratorLogin) {
		_, _ = s.hasher.VerifyPassword(input.Password, s.dummyHash)
		return SessionResult{}, ErrAmbiguousCuratorLogin
	}
	if err != nil {
		return SessionResult{}, fmt.Errorf("load login account: %w", err)
	}

	valid, verifyErr := s.hasher.VerifyPassword(input.Password, record.PasswordHash)
	if verifyErr != nil || !valid {
		return SessionResult{}, ErrInvalidCredentials
	}
	session, rawToken, err := newSessionToCreate()
	if err != nil {
		return SessionResult{}, err
	}
	if err := s.repository.CreateSession(ctx, record.ID, session); err != nil {
		return SessionResult{}, fmt.Errorf("create login session: %w", err)
	}
	return SessionResult{User: record.User, Token: rawToken}, nil
}

func normalizeFullName(raw string) string {
	return strings.Join(strings.Fields(raw), " ")
}

func (s *Service) Authenticate(ctx context.Context, rawToken string) (Principal, error) {
	if rawToken == "" || len(rawToken) > 128 {
		return Principal{}, ErrInvalidSession
	}
	hash := sha256.Sum256([]byte(rawToken))
	session, err := s.repository.FindActiveSession(ctx, hash[:])
	if err != nil {
		return Principal{}, err
	}
	return Principal{User: session.User, SessionID: session.SessionID}, nil
}

func (s *Service) IssueCSRF(ctx context.Context, sessionID string) (string, error) {
	raw, err := randomToken()
	if err != nil {
		return "", err
	}
	hash := sha256.Sum256([]byte(raw))
	if err := s.repository.RotateCSRF(ctx, sessionID, hash[:]); err != nil {
		return "", err
	}
	return raw, nil
}
func (s *Service) ValidateCSRF(ctx context.Context, sessionID, rawToken string) (bool, error) {
	if rawToken == "" || len(rawToken) > 256 {
		return false, nil
	}
	expected, err := s.repository.GetCSRFHash(ctx, sessionID)
	if err != nil {
		return false, err
	}
	actual := sha256.Sum256([]byte(rawToken))
	if len(expected) != len(actual) {
		return false, nil
	}
	return subtle.ConstantTimeCompare(expected, actual[:]) == 1, nil
}
func (s *Service) RevokeSession(ctx context.Context, sessionID string) error {
	return s.repository.RevokeSession(ctx, sessionID)
}

func (s *Service) UpdateStudentProfile(ctx context.Context, userID string, input ProfileUpdateInput) (User, error) {
	fullName := normalizeFullName(input.FullName)
	email, emailErr := normalizeEmail(input.Email)
	fields := make(map[string]string)
	if n := utf8.RuneCountInString(fullName); n < 1 || n > 120 {
		fields["fullName"] = "Full name must contain 1–120 characters."
	}
	if emailErr != nil {
		fields["email"] = "Invalid email address."
	}
	if len(fields) > 0 {
		return User{}, &ValidationError{Fields: fields}
	}
	user, err := s.repository.UpdateStudentProfile(ctx, userID, fullName, email)
	if errors.Is(err, ErrEmailAlreadyExists) {
		return User{}, ErrEmailAlreadyExists
	}
	if errors.Is(err, ErrNotFound) {
		return User{}, ErrProfileUnavailable
	}
	if err != nil {
		return User{}, fmt.Errorf("update student profile: %w", err)
	}
	return user, nil
}

func (s *Service) CreatePrivilegedUser(ctx context.Context, fullName, email, password string, role Role) error {
	fullName = normalizeFullName(fullName)
	normalizedEmail, err := normalizeEmail(email)
	if err != nil {
		return fmt.Errorf("invalid privileged user email")
	}
	if n := utf8.RuneCountInString(fullName); n < 1 || n > 120 {
		return fmt.Errorf("full name must contain 1–120 characters")
	}
	if n := utf8.RuneCountInString(password); n < 12 || n > 128 {
		return fmt.Errorf("password must contain 12–128 characters")
	}
	if role != RoleOrganizer && role != RoleCurator && role != RoleAdmin {
		return fmt.Errorf("privileged role must be organizer, curator, or admin")
	}
	passwordHash, err := s.hasher.HashPassword(password)
	if err != nil {
		return fmt.Errorf("hash privileged account password: %w", err)
	}
	if err := s.repository.CreatePrivilegedUser(ctx, fullName, normalizedEmail, passwordHash, role); err != nil {
		return fmt.Errorf("create privileged user: %w", err)
	}
	return nil
}

func normalizeEmail(raw string) (string, error) {
	email := strings.ToLower(strings.TrimSpace(raw))
	if len(email) < 3 || len(email) > 254 || strings.ContainsAny(email, " \r\n\t") {
		return "", fmt.Errorf("invalid email")
	}
	parsed, err := mail.ParseAddress(email)
	if err != nil || parsed.Address != email || !strings.Contains(email, "@") {
		return "", fmt.Errorf("invalid email")
	}
	return email, nil
}

func newSessionToCreate() (SessionToCreate, string, error) {
	token, err := randomToken()
	if err != nil {
		return SessionToCreate{}, "", err
	}
	csrf, err := randomToken()
	if err != nil {
		return SessionToCreate{}, "", err
	}
	tokenHash := sha256.Sum256([]byte(token))
	csrfHash := sha256.Sum256([]byte(csrf))
	return SessionToCreate{TokenHash: tokenHash[:], CSRFHash: csrfHash[:], ExpiresAt: time.Now().UTC().Add(SessionLifetime)}, token, nil
}
func randomToken() (string, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", fmt.Errorf("generate cryptographic token: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(raw), nil
}
