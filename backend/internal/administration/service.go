package administration

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Quantum103/Hacss/backend/internal/auth"
	"github.com/Quantum103/Hacss/backend/internal/events"
)

type passwordHasher interface {
	HashPassword(password string) (string, error)
}

type Service struct {
	repository Repository
	hasher     passwordHasher
}

func NewService(repository Repository, hashers ...passwordHasher) (*Service, error) {
	if repository == nil {
		return nil, events.NewAPIError(http.StatusInternalServerError, "internal_error", "Administration repository is required.", nil)
	}
	var hasher passwordHasher = auth.Argon2idHasher{}
	if len(hashers) > 0 && hashers[0] != nil {
		hasher = hashers[0]
	}
	return &Service{repository: repository, hasher: hasher}, nil
}

func normalizeName(value string, maxRunes int, field string) (string, error) {
	value = strings.TrimSpace(value)
	length := utf8.RuneCountInString(value)
	if length < 1 || length > maxRunes {
		return "", events.NewAPIError(http.StatusUnprocessableEntity, "validation_error", "Request validation failed.", map[string]any{
			"fields": map[string]string{field: "Name must not be empty and must fit the maximum length."},
		})
	}
	return value, nil
}

func (s *Service) ListPublicGroups(ctx context.Context) ([]GroupOption, error) {
	return s.repository.ListPublicGroups(ctx)
}

func (s *Service) ListPublicCurators(ctx context.Context) ([]GroupOption, error) {
	return s.repository.ListPublicCurators(ctx)
}

func (s *Service) ListOrganizations(ctx context.Context, actorID string) ([]Organization, error) {
	return s.repository.ListOrganizations(ctx, actorID)
}

func (s *Service) CreateOrganization(ctx context.Context, actorID, name string) (Organization, error) {
	normalized, err := normalizeName(name, 160, "name")
	if err != nil {
		return Organization{}, err
	}
	return s.repository.CreateOrganization(ctx, actorID, normalized)
}

func (s *Service) UpdateOrganization(ctx context.Context, actorID, organizationID, name string) (Organization, error) {
	normalized, err := normalizeName(name, 160, "name")
	if err != nil {
		return Organization{}, err
	}
	return s.repository.UpdateOrganization(ctx, actorID, organizationID, normalized)
}

func (s *Service) ListGroups(ctx context.Context, actorID string) ([]StudentGroup, error) {
	return s.repository.ListGroups(ctx, actorID)
}

func (s *Service) CreateGroup(ctx context.Context, actorID, name string) (StudentGroup, error) {
	normalized, err := normalizeName(name, 64, "name")
	if err != nil {
		return StudentGroup{}, err
	}
	return s.repository.CreateGroup(ctx, actorID, normalized)
}

func (s *Service) UpdateGroup(ctx context.Context, actorID, groupID, name string) (StudentGroup, error) {
	normalized, err := normalizeName(name, 64, "name")
	if err != nil {
		return StudentGroup{}, err
	}
	return s.repository.UpdateGroup(ctx, actorID, groupID, normalized)
}

func (s *Service) ListCurators(ctx context.Context, actorID string) ([]Curator, error) {
	return s.repository.ListCurators(ctx, actorID)
}

func (s *Service) CreateCurator(ctx context.Context, actorID, fullName, groupName, password string) (Curator, error) {
	normalizedName, err := normalizeName(fullName, 120, "fullName")
	if err != nil {
		return Curator{}, err
	}
	normalizedName = strings.Join(strings.Fields(normalizedName), " ")
	normalizedGroupName, err := normalizeName(groupName, 120, "groupName")
	if err != nil {
		return Curator{}, err
	}
	passwordLength := utf8.RuneCountInString(password)
	if passwordLength < 12 || passwordLength > 128 {
		return Curator{}, events.NewAPIError(http.StatusUnprocessableEntity, "validation_error", "Request validation failed.", map[string]any{
			"fields": map[string]string{"password": "Password must contain 12–128 characters."},
		})
	}
	passwordHash, err := s.hasher.HashPassword(password)
	if err != nil {
		return Curator{}, fmt.Errorf("hash curator password: %w", err)
	}
	return s.repository.CreateCurator(ctx, actorID, normalizedName, normalizedGroupName, passwordHash)
}

func (s *Service) AssignCurator(ctx context.Context, actorID, groupID, curatorID string) (StudentGroup, error) {
	if curatorID == "" {
		return StudentGroup{}, events.NewAPIError(http.StatusUnprocessableEntity, "validation_error", "Request validation failed.", map[string]any{
			"fields": map[string]string{"curatorId": "A curatorId is required."},
		})
	}
	return s.repository.AssignCurator(ctx, actorID, groupID, curatorID)
}

func (s *Service) RemoveCurator(ctx context.Context, actorID, groupID string) error {
	return s.repository.RemoveCurator(ctx, actorID, groupID)
}

func (s *Service) ListOrganizers(ctx context.Context, actorID string) ([]Organizer, error) {
	return s.repository.ListOrganizers(ctx, actorID)
}

func (s *Service) AssignOrganizerOrganization(ctx context.Context, actorID, organizerID, organizationID string) (Organizer, error) {
	if organizationID == "" {
		return Organizer{}, events.NewAPIError(http.StatusUnprocessableEntity, "validation_error", "Request validation failed.", map[string]any{
			"fields": map[string]string{"organizationId": "An organizationId is required."},
		})
	}
	return s.repository.AssignOrganizerOrganization(ctx, actorID, organizerID, organizationID)
}

const (
	DefaultOrganizerInviteLifetime = 7 * 24 * time.Hour
	MaxOrganizerInviteLifetime     = 30 * 24 * time.Hour
)

func (s *Service) CreateOrganizerInvite(ctx context.Context, actorID, organizationID string, expiresInHours int) (CreatedOrganizerInvite, error) {
	if expiresInHours == 0 {
		expiresInHours = 24 * 7
	}
	if expiresInHours < 1 || expiresInHours > int(MaxOrganizerInviteLifetime/time.Hour) {
		return CreatedOrganizerInvite{}, events.NewAPIError(http.StatusUnprocessableEntity, "validation_error", "Request validation failed.", map[string]any{
			"fields": map[string]string{"expiresInHours": "Invitation lifetime must be between 1 and 720 hours."},
		})
	}
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return CreatedOrganizerInvite{}, fmt.Errorf("generate organizer invitation token: %w", err)
	}
	token := base64.RawURLEncoding.EncodeToString(raw)
	hash := sha256.Sum256([]byte(token))
	expiresAt := time.Now().UTC().Add(time.Duration(expiresInHours) * time.Hour)
	invite, err := s.repository.CreateOrganizerInvite(ctx, actorID, organizationID, hash[:], expiresAt)
	if err != nil {
		return CreatedOrganizerInvite{}, err
	}
	return CreatedOrganizerInvite{Invite: invite, Token: token}, nil
}

func (s *Service) ListOrganizerInvites(ctx context.Context, actorID string) ([]OrganizerInvite, error) {
	return s.repository.ListOrganizerInvites(ctx, actorID)
}

func (s *Service) RevokeOrganizerInvite(ctx context.Context, actorID, inviteID string) error {
	return s.repository.RevokeOrganizerInvite(ctx, actorID, inviteID)
}

func (s *Service) GetAttendanceDashboard(ctx context.Context, actorID string, filter events.AnalyticsFilter) (AttendanceDashboard, error) {
	return s.repository.GetAttendanceDashboard(ctx, actorID, filter)
}
