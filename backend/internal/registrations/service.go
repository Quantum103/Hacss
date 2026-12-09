package registrations

import (
	"context"
	"fmt"
	"net/http"

	"github.com/Quantum103/Hacss/backend/internal/events"
)

type Repository interface {
	Register(ctx context.Context, eventID, studentID string) (Registration, error)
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
