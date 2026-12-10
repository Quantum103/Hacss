package demodata

import (
	"testing"
	"time"
)

func TestBuildEventsIncludesUpcomingPastAndModerationSamples(t *testing.T) {
	now := time.Date(2026, time.December, 10, 12, 30, 0, 0, time.UTC)
	items := buildEvents(now)
	if len(items) != 10 {
		t.Fatalf("expected 10 demo events, got %d", len(items))
	}

	ids := make(map[string]struct{}, len(items))
	upcomingApproved := 0
	pastApproved := 0
	statuses := make(map[string]int)
	for _, item := range items {
		if _, exists := ids[item.id]; exists {
			t.Fatalf("duplicate demo event id %q", item.id)
		}
		ids[item.id] = struct{}{}
		if !item.endsAt.After(item.startsAt) {
			t.Fatalf("event %q ends before it starts", item.title)
		}
		statuses[item.status]++
		if item.status == "approved" && item.startsAt.After(now) {
			upcomingApproved++
		}
		if item.status == "approved" && item.endsAt.Before(now) {
			pastApproved++
		}
	}
	if upcomingApproved < 5 {
		t.Fatalf("expected at least five public upcoming events, got %d", upcomingApproved)
	}
	if pastApproved < 2 {
		t.Fatalf("expected at least two completed public events, got %d", pastApproved)
	}
	for _, status := range []string{"approved", "pending", "draft", "rejected"} {
		if statuses[status] == 0 {
			t.Fatalf("expected demo event with status %q", status)
		}
	}
}

func TestDemoPasswordMeetsAccountPasswordMinimum(t *testing.T) {
	if len([]rune(DemoPassword)) < 12 {
		t.Fatalf("demo password must contain at least 12 characters")
	}
}
