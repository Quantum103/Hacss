package moderation

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"testing"

	"github.com/Quantum103/Hacss/backend/internal/events"
)

type repositoryStub struct {
	to      events.Status
	comment *string
	event   events.Event
	err     error
	logs    []ModerationLog
	total   int
	calls   int
}

func (s *repositoryStub) Transition(_ context.Context, _, _ string, to events.Status, comment *string) (events.Event, error) {
	s.to, s.comment = to, comment
	return s.event, s.err
}

func (s *repositoryStub) ListLogs(_ context.Context, _ string, _ LogFilter) ([]ModerationLog, int, error) {
	s.calls++
	return s.logs, s.total, s.err
}

type eventReaderStub struct {
	items []events.Event
	event events.Event
	total int
	err   error
}

func (s *eventReaderStub) ListAdmin(context.Context, events.Filter) ([]events.Event, int, error) {
	return s.items, s.total, s.err
}

func (s *eventReaderStub) GetAdmin(context.Context, string) (events.Event, error) {
	return s.event, s.err
}

func TestNewServiceRequiresDependencies(t *testing.T) {
	if _, err := NewService(nil, &eventReaderStub{}); err == nil {
		t.Fatal("nil repository must be rejected")
	}
	if _, err := NewService(&repositoryStub{}, nil); err == nil {
		t.Fatal("nil event reader must be rejected")
	}
}

func TestApproveNormalizesOptionalComment(t *testing.T) {
	repository := &repositoryStub{event: events.Event{ID: "event-1", Status: events.StatusApproved}}
	service, err := NewService(repository, &eventReaderStub{})
	if err != nil {
		t.Fatal(err)
	}

	got, err := service.Approve(context.Background(), "event-1", "admin-1", "  Looks good  ")
	if err != nil {
		t.Fatal(err)
	}
	if got.ID != "event-1" || repository.to != events.StatusApproved {
		t.Fatalf("unexpected approval: event=%+v target=%q", got, repository.to)
	}
	if repository.comment == nil || *repository.comment != "Looks good" {
		t.Fatalf("comment was not trimmed: %#v", repository.comment)
	}

	if _, err := service.Approve(context.Background(), "event-1", "admin-1", "  "); err != nil {
		t.Fatalf("empty approval comment should be allowed: %v", err)
	}
	if repository.comment != nil {
		t.Fatalf("empty approval comment must be stored as NULL, got %#v", repository.comment)
	}
}

func TestApproveRejectsOversizedComment(t *testing.T) {
	repository := &repositoryStub{}
	service, err := NewService(repository, &eventReaderStub{})
	if err != nil {
		t.Fatal(err)
	}
	_, err = service.Approve(context.Background(), "event-1", "admin-1", strings.Repeat("x", 2001))
	assertValidationError(t, err)
	if repository.to != "" {
		t.Fatal("invalid comment must not reach repository")
	}
}

func TestRejectRequiresAndTrimsReason(t *testing.T) {
	repository := &repositoryStub{event: events.Event{ID: "event-1", Status: events.StatusRejected}}
	service, err := NewService(repository, &eventReaderStub{})
	if err != nil {
		t.Fatal(err)
	}
	for _, reason := range []string{"", "   ", strings.Repeat("x", 2001)} {
		_, err := service.Reject(context.Background(), "event-1", "admin-1", reason)
		assertValidationError(t, err)
	}
	if repository.to != "" {
		t.Fatal("invalid reason must not reach repository")
	}

	got, err := service.Reject(context.Background(), "event-1", "admin-1", "  Missing location  ")
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != events.StatusRejected || repository.to != events.StatusRejected {
		t.Fatalf("unexpected rejection result: event=%+v target=%q", got, repository.to)
	}
	if repository.comment == nil || *repository.comment != "Missing location" {
		t.Fatalf("reason was not trimmed: %#v", repository.comment)
	}
}

func TestServiceReturnsRepositoryErrors(t *testing.T) {
	want := errors.New("database unavailable")
	repository := &repositoryStub{err: want}
	service, err := NewService(repository, &eventReaderStub{})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.Approve(context.Background(), "event-1", "admin-1", ""); !errors.Is(err, want) {
		t.Fatalf("got %v, want %v", err, want)
	}
}

func TestListEventsGetEventAndListLogsDelegate(t *testing.T) {
	wantEvent := events.Event{ID: "event-1", Status: events.StatusPending}
	reader := &eventReaderStub{items: []events.Event{wantEvent}, event: wantEvent, total: 1}
	repository := &repositoryStub{logs: []ModerationLog{{ID: "log-1"}}, total: 1}
	service, err := NewService(repository, reader)
	if err != nil {
		t.Fatal(err)
	}

	items, total, err := service.ListEvents(context.Background(), events.Filter{Page: 1, PageSize: 20})
	if err != nil || total != 1 || len(items) != 1 || items[0] != wantEvent {
		t.Fatalf("ListEvents returned (%+v, %d, %v)", items, total, err)
	}
	got, err := service.GetEvent(context.Background(), "event-1")
	if err != nil || got != wantEvent {
		t.Fatalf("GetEvent returned (%+v, %v)", got, err)
	}

	for _, filter := range []LogFilter{{Page: 0, PageSize: 20}, {Page: 1, PageSize: 0}, {Page: 1, PageSize: 101}} {
		_, _, err := service.ListLogs(context.Background(), "event-1", filter)
		var apiErr *events.APIError
		if !errors.As(err, &apiErr) || apiErr.Status != http.StatusBadRequest {
			t.Fatalf("invalid log pagination must return 400, got %v", err)
		}
	}
	logs, logTotal, err := service.ListLogs(context.Background(), "event-1", LogFilter{Page: 1, PageSize: 20, Order: "asc"})
	if err != nil || logTotal != 1 || len(logs) != 1 || logs[0].ID != "log-1" {
		t.Fatalf("ListLogs returned (%+v, %d, %v)", logs, logTotal, err)
	}
	if repository.calls != 1 {
		t.Fatalf("repository ListLogs calls = %d, want 1", repository.calls)
	}
}

func assertValidationError(t *testing.T, err error) {
	t.Helper()
	var apiErr *events.APIError
	if !errors.As(err, &apiErr) || apiErr.Status != http.StatusUnprocessableEntity || apiErr.Code != "validation_error" {
		t.Fatalf("expected validation_error, got %v", err)
	}
}
