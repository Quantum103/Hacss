package registrations

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/Quantum103/Hacss/backend/internal/events"
)

type Repository interface {
	Register(ctx context.Context, eventID, studentID string) (Registration, error)
	MarkAttended(ctx context.Context, eventID, studentID string) (Registration, error)
	SubmitReview(ctx context.Context, eventID, studentID string, input ReviewInput) error
	Cancel(ctx context.Context, eventID, studentID string) (Registration, error)
	GetMine(ctx context.Context, eventID, studentID string) (*Registration, error)
	ListMine(ctx context.Context, studentID string, filter Filter) ([]MyRegistration, int, error)
	ListParticipants(ctx context.Context, eventID string, scope Scope, actorID string, filter Filter) ([]Participant, int, error)
	ExportParticipants(ctx context.Context, eventID string, scope Scope, actorID string, status Status) ([]CSVRecord, error)
}

type Service struct {
	repository Repository
}

func NewService(repository Repository) (*Service, error) {
	if repository == nil {
		return nil, fmt.Errorf("registrations repository is required")
	}
	return &Service{repository: repository}, nil
}

func (s *Service) Register(ctx context.Context, eventID, studentID string) (Registration, error) {
	return s.repository.Register(ctx, eventID, studentID)
}

func (s *Service) MarkAttended(ctx context.Context, eventID, studentID string) (Registration, error) {
	return s.repository.MarkAttended(ctx, eventID, studentID)
}

func (s *Service) SubmitReview(ctx context.Context, eventID, studentID string, input ReviewInput) error {
	fields := make(map[string]string)
	if input.Rating < 1 || input.Rating > 5 {
		fields["rating"] = "Choose a rating from 1 to 5 stars."
	}

	for _, field := range []struct {
		name  string
		value *string
	}{
		{name: "advantages", value: &input.Advantages},
		{name: "disadvantages", value: &input.Disadvantages},
		{name: "wishes", value: &input.Wishes},
	} {
		*field.value = strings.TrimSpace(*field.value)
		if utf8.RuneCountInString(*field.value) > 5000 {
			fields[field.name] = "Text must not exceed 5000 characters."
		}
	}
	if len(fields) > 0 {
		return events.ValidationError(fields)
	}
	return s.repository.SubmitReview(ctx, eventID, studentID, input)
}

func (s *Service) Cancel(ctx context.Context, eventID, studentID string) (Registration, error) {
	return s.repository.Cancel(ctx, eventID, studentID)
}

func (s *Service) GetMine(ctx context.Context, eventID, studentID string) (*Registration, error) {
	return s.repository.GetMine(ctx, eventID, studentID)
}

func (s *Service) ListMine(ctx context.Context, studentID string, filter Filter) ([]MyRegistration, int, error) {
	return s.repository.ListMine(ctx, studentID, filter)
}

func (s *Service) ListParticipants(ctx context.Context, eventID string, scope Scope, actorID string, filter Filter) ([]Participant, int, error) {
	if scope != ScopeOrganizer && scope != ScopeAdmin {
		return nil, 0, fmt.Errorf("unsupported participant access scope")
	}
	return s.repository.ListParticipants(ctx, eventID, scope, actorID, filter)
}

func (s *Service) ExportParticipants(ctx context.Context, eventID string, scope Scope, actorID string, status Status) ([]CSVRecord, error) {
	if scope != ScopeOrganizer && scope != ScopeAdmin {
		return nil, fmt.Errorf("unsupported participant export scope")
	}
	if status == "" {
		status = StatusActive
	}
	if status != StatusActive && status != StatusCancelled {
		return nil, events.NewAPIError(http.StatusBadRequest, "invalid_request", "status must be active or cancelled.", nil)
	}
	return s.repository.ExportParticipants(ctx, eventID, scope, actorID, status)
}
