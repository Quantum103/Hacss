package auth

import "errors"

var (
	ErrNotFound                     = errors.New("record not found")
	ErrEmailAlreadyExists           = errors.New("email already exists")
	ErrCuratorFullNameAlreadyExists = errors.New("curator full name already exists")
	ErrAmbiguousCuratorLogin        = errors.New("curator full name matches multiple accounts")
	ErrStudentGroupNotFound         = errors.New("student group not found")
	ErrOrganizerInviteInvalid       = errors.New("organizer invitation is invalid, expired, used, or revoked")
	ErrInvalidSession               = errors.New("session is invalid")
	ErrInvalidCSRF                  = errors.New("csrf token is invalid")
	ErrInvalidCredentials           = errors.New("credentials are invalid")
	ErrProfileUnavailable           = errors.New("student profile is unavailable")
)

type ValidationError struct{ Fields map[string]string }

func (e *ValidationError) Error() string { return "request validation failed" }
