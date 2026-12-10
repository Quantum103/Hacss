package moderation

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/Quantum103/Hacss/backend/internal/events"
)

type EventReader interface {
	ListAdmin(ctx context.Context, filter events.Filter) ([]events.Event, int, error)
	GetAdmin(ctx context.Context, eventID string) (events.Event, error)
}

type Service struct {
	repository Repository
	events     EventReader
}

func NewService(repository Repository, eventReader EventReader) (*Service, error) {
	if repository == nil || eventReader == nil {
		return nil, fmt.Errorf("moderation repository and events reader are required")
	}
	return &Service{repository: repository, events: eventReader}, nil
}

func (s *Service) ListEvents(ctx context.Context, filter events.Filter) ([]events.Event, int, error) {
	return s.events.ListAdmin(ctx, filter)
}

func (s *Service) GetEvent(ctx context.Context, eventID string) (events.Event, error) {
	return s.events.GetAdmin(ctx, eventID)
}

func (s *Service) Approve(ctx context.Context, eventID, actorID, comment string) (events.Event, error) {
	comment = strings.TrimSpace(comment)
	if utf8.RuneCountInString(comment) > 2000 {
		return events.Event{}, events.ValidationError(map[string]string{"comment": "Comment must contain at most 2000 characters."})
	}
	var value *string
	if comment != "" {
		value = &comment
	}
	return s.repository.Transition(ctx, eventID, actorID, events.StatusApproved, value)
}

func (s *Service) Reject(ctx context.Context, eventID, actorID, reason string) (events.Event, error) {
	reason = strings.TrimSpace(reason)
	if n := utf8.RuneCountInString(reason); n < 1 || n > 2000 {
		return events.Event{}, events.ValidationError(map[string]string{"reason": "A rejection reason of 1–2000 characters is required."})
	}
	return s.repository.Transition(ctx, eventID, actorID, events.StatusRejected, &reason)
}

func (s *Service) ListLogs(ctx context.Context, eventID string, filter LogFilter) ([]ModerationLog, int, error) {
	if filter.Page < 1 || filter.PageSize < 1 || filter.PageSize > 100 {
		return nil, 0, events.NewAPIError(http.StatusBadRequest, "invalid_request", "Invalid pagination parameters.", nil)
	}
	return s.repository.ListLogs(ctx, eventID, filter)
}
