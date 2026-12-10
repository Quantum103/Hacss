package events

import (
	"context"
	"fmt"
	"strings"
	"unicode/utf8"
)

type Repository interface {
	List(ctx context.Context, scope Scope, ownerID string, filter Filter) ([]Event, int, error)
	Get(ctx context.Context, scope Scope, ownerID, eventID string) (Event, error)
	Create(ctx context.Context, ownerID string, input CreateInput) (Event, error)
	Update(ctx context.Context, ownerID, eventID string, patch Patch) (Event, error)
	Submit(ctx context.Context, ownerID, eventID string) (Event, error)
}

type Service struct {
	repository Repository
}

func NewService(repository Repository) (*Service, error) {
	if repository == nil {
		return nil, fmt.Errorf("events repository is required")
	}
	return &Service{repository: repository}, nil
}

func (s *Service) ListPublic(ctx context.Context, filter Filter) ([]Event, int, error) {
	return s.repository.List(ctx, ScopePublic, "", filter)
}

func (s *Service) GetPublic(ctx context.Context, eventID string) (Event, error) {
	return s.repository.Get(ctx, ScopePublic, "", eventID)
}

func (s *Service) ListOrganizer(ctx context.Context, ownerID string, filter Filter) ([]Event, int, error) {
	return s.repository.List(ctx, ScopeOrganizer, ownerID, filter)
}

func (s *Service) GetOrganizer(ctx context.Context, ownerID, eventID string) (Event, error) {
	return s.repository.Get(ctx, ScopeOrganizer, ownerID, eventID)
}

func (s *Service) ListAdmin(ctx context.Context, filter Filter) ([]Event, int, error) {
	return s.repository.List(ctx, ScopeAdmin, "", filter)
}

func (s *Service) GetAdmin(ctx context.Context, eventID string) (Event, error) {
	return s.repository.Get(ctx, ScopeAdmin, "", eventID)
}

func (s *Service) Create(ctx context.Context, ownerID string, input CreateInput) (Event, error) {
	input.Title = strings.TrimSpace(input.Title)
	input.Description = strings.TrimSpace(input.Description)
	input.Location = strings.TrimSpace(input.Location)
	if input.PosterKey == "" {
		input.PosterKey = defaultPosterKey(input.Category)
	}
	fields := make(map[string]string)
	if n := utf8.RuneCountInString(input.Title); n < 1 || n > 160 {
		fields["title"] = "Title must contain 1–160 characters."
	}
	if n := utf8.RuneCountInString(input.Description); n < 1 || n > 10000 {
		fields["description"] = "Description must contain 1–10000 characters."
	}
	if !validCategory(input.Category) {
		fields["category"] = "Category is invalid."
	}
	if !validPosterKey(input.PosterKey) {
		fields["posterKey"] = "Poster key is invalid."
	}
	if n := utf8.RuneCountInString(input.Location); n < 1 || n > 255 {
		fields["location"] = "Location must contain 1–255 characters."
	}
	if input.EndsAt.IsZero() || input.StartsAt.IsZero() || !input.EndsAt.After(input.StartsAt) {
		fields["endsAt"] = "End time must be later than start time."
	}
	if input.Capacity != nil && *input.Capacity < 1 {
		fields["capacity"] = "Capacity must be a positive integer or null."
	}
	if len(fields) > 0 {
		return Event{}, ValidationError(fields)
	}
	return s.repository.Create(ctx, ownerID, input)
}

func (s *Service) Update(ctx context.Context, ownerID, eventID string, patch Patch) (Event, error) {
	fields := make(map[string]string)
	if patch.Title != nil {
		value := strings.TrimSpace(*patch.Title)
		patch.Title = &value
		if n := utf8.RuneCountInString(value); n < 1 || n > 160 {
			fields["title"] = "Title must contain 1–160 characters."
		}
	}
	if patch.Description != nil {
		value := strings.TrimSpace(*patch.Description)
		patch.Description = &value
		if n := utf8.RuneCountInString(value); n < 1 || n > 10000 {
			fields["description"] = "Description must contain 1–10000 characters."
		}
	}
	if patch.Category != nil && !validCategory(*patch.Category) {
		fields["category"] = "Category is invalid."
	}
	if patch.PosterKey != nil && !validPosterKey(*patch.PosterKey) {
		fields["posterKey"] = "Poster key is invalid."
	}
	if patch.Location != nil {
		value := strings.TrimSpace(*patch.Location)
		patch.Location = &value
		if n := utf8.RuneCountInString(value); n < 1 || n > 255 {
			fields["location"] = "Location must contain 1–255 characters."
		}
	}
	if patch.CapacitySet && patch.Capacity != nil && *patch.Capacity < 1 {
		fields["capacity"] = "Capacity must be a positive integer or null."
	}
	if patch.Title == nil && patch.Description == nil && patch.Category == nil && patch.Location == nil &&
		patch.StartsAt == nil && patch.EndsAt == nil && patch.PosterKey == nil && !patch.CapacitySet {
		fields["body"] = "At least one editable field is required."
	}
	if len(fields) > 0 {
		return Event{}, ValidationError(fields)
	}
	return s.repository.Update(ctx, ownerID, eventID, patch)
}

func (s *Service) Submit(ctx context.Context, ownerID, eventID string) (Event, error) {
	return s.repository.Submit(ctx, ownerID, eventID)
}

func defaultPosterKey(category Category) string {
	switch category {
	case CategorySports:
		return "court"
	case CategoryCultural:
		return "cinema"
	case CategoryCareer:
		return "career"
	default:
		return "lab"
	}
}

func validPosterKey(key string) bool {
	switch key {
	case "cinema", "lab", "court", "career", "photo", "sensor", "portfolio",
		"podcast", "chess", "garden", "night-photo", "game-jam", "fencing", "print", "ux", "language", "synth":
		return true
	default:
		return false
	}
}

func validCategory(category Category) bool {
	switch category {
	case CategoryEducational, CategorySports, CategoryCultural, CategoryCareer:
		return true
	default:
		return false
	}
}
