package administration

import (
	"context"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/Quantum103/Hacss/backend/internal/events"
)

type Service struct {
	repository Repository
}

func NewService(repository Repository) (*Service, error) {
	if repository == nil {
		return nil, events.NewAPIError(http.StatusInternalServerError, "internal_error", "Administration repository is required.", nil)
	}
	return &Service{repository: repository}, nil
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
