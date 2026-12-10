package auth

import "time"

type Role string

const (
	RoleStudent   Role = "student"
	RoleOrganizer Role = "organizer"
	RoleCurator   Role = "curator"
	RoleAdmin     Role = "admin"
)

type User struct {
	ID             string    `json:"id"`
	Email          string    `json:"email"`
	FullName       string    `json:"fullName"`
	Group          *string   `json:"group"`
	GroupID        *string   `json:"groupId"`
	OrganizationID *string   `json:"organizationId"`
	Role           Role      `json:"role"`
	CreatedAt      time.Time `json:"createdAt"`
}
type UserRecord struct {
	User
	PasswordHash string
}
type Principal struct {
	User
	SessionID string
}
type RegisterInput struct{ FullName, Group, Email, Password string }

type ProfileUpdateInput struct{ FullName, Email string }

// Email remains for source compatibility with older internal callers; Identifier takes precedence.
type LoginInput struct{ Identifier, Email, Password string }
type SessionToCreate struct {
	TokenHash, CSRFHash []byte
	ExpiresAt           time.Time
}
type SessionRecord struct {
	User      User
	SessionID string
	CSRFHash  []byte
}
type SessionResult struct {
	User  User
	Token string
}

type OrganizerInvitePreview struct {
	OrganizationID   string    `json:"organizationId"`
	OrganizationName string    `json:"organizationName"`
	ExpiresAt        time.Time `json:"expiresAt"`
}

type OrganizerRegistrationInput struct {
	InviteToken string
	FullName    string
	Email       string
	Password    string
}
