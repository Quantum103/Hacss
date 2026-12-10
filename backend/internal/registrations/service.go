package registrations

import (
	"context"
	"encoding/hex"
	"fmt"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/Quantum103/Hacss/backend/internal/events"
)

type Repository interface {
	Register(ctx context.Context, eventID, studentID string) (Registration, error)
	MarkAttended(ctx context.Context, eventID, studentID string) (Registration, error)
	GetReview(ctx context.Context, eventID, studentID string) (*ReviewInputRequest, error)
	SubmitReview(ctx context.Context, eventID, studentID string, input ReviewInput) error
	Cancel(ctx context.Context, eventID, studentID string) (Registration, error)
	GetMine(ctx context.Context, eventID, studentID string) (*Registration, error)
	QRToken(ctx context.Context, eventID, studentID string) (string, error)
	MarkAttendanceByQR(ctx context.Context, token string) (bool, error)
	Certificate(ctx context.Context, eventID, studentID string) (Certificate, error)
	ListMine(ctx context.Context, studentID string, filter Filter) ([]MyRegistration, int, error)
	ListParticipants(ctx context.Context, eventID string, scope Scope, actorID string, filter Filter) ([]Participant, int, error)
	ExportParticipants(ctx context.Context, eventID string, scope Scope, actorID string, filter ExportFilter) ([]CSVRecord, error)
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

func (s *Service) GetReview(ctx context.Context, eventID, studentID string) (*ReviewInputRequest, error) {
	return s.repository.GetReview(ctx, eventID, studentID)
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

func (s *Service) QRToken(ctx context.Context, eventID, studentID string) (string, error) {
	return s.repository.QRToken(ctx, eventID, studentID)
}

func (s *Service) MarkAttendanceByQR(ctx context.Context, token string) (bool, error) {
	if len(token) != 64 {
		return false, nil
	}
	if _, err := hex.DecodeString(token); err != nil {
		return false, nil
	}
	return s.repository.MarkAttendanceByQR(ctx, token)
}

func (s *Service) Certificate(ctx context.Context, eventID, studentID string) (Certificate, error) {
	return s.repository.Certificate(ctx, eventID, studentID)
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

func (s *Service) ExportParticipants(ctx context.Context, eventID string, scope Scope, actorID string, filter ExportFilter) ([]CSVRecord, error) {
	if scope != ScopeOrganizer && scope != ScopeAdmin {
		return nil, fmt.Errorf("unsupported participant export scope")
	}
	if filter.Status == "" {
		filter.Status = StatusActive
	}
	if filter.Status != StatusActive && filter.Status != StatusCancelled && filter.Status != StatusAll {
		return nil, events.NewAPIError(http.StatusBadRequest, "invalid_request", "status must be active, cancelled, or all.", nil)
	}
	if filter.Sort == "" {
		filter.Sort = ExportSortName
	}
	if filter.Sort != ExportSortName && filter.Sort != ExportSortDate {
		return nil, events.NewAPIError(http.StatusBadRequest, "invalid_request", "sort must be name or date.", nil)
	}
	if utf8.RuneCountInString(filter.Search) > 200 || utf8.RuneCountInString(filter.Group) > 200 {
		return nil, events.NewAPIError(http.StatusBadRequest, "invalid_request", "search and group must not exceed 200 characters.", nil)
	}
	return s.repository.ExportParticipants(ctx, eventID, scope, actorID, filter)
}
