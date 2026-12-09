package events

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestParsePublicFilterCombinesSupportedParameters(t *testing.T) {
	request := httptest.NewRequest(http.MethodGet,
		"/api/v1/events?page=2&pageSize=15&q=campus&category=educational&dateFrom=2026-12-10T09:00:00%2B03:00&dateTo=2026-12-20T18:00:00%2B03:00&sort=createdAt&order=desc",
		nil,
	)
	filter, err := ParseFilter(request, ScopePublic)
	if err != nil {
		t.Fatal(err)
	}
	if filter.Page != 2 || filter.PageSize != 15 || filter.Query != "campus" ||
		filter.Category != "educational" || filter.Sort != "createdAt" || filter.Order != "desc" {
		t.Fatalf("unexpected parsed filter: %+v", filter)
	}
	if filter.DateFrom == nil || filter.DateTo == nil || filter.DateFrom.After(*filter.DateTo) {
		t.Fatalf("date bounds were not parsed correctly: %+v", filter)
	}
}

func TestParseAdminFilterDefaultsToPendingAndCreatedAscending(t *testing.T) {
	request := httptest.NewRequest(http.MethodGet, "/api/v1/admin/events", nil)
	filter, err := ParseFilter(request, ScopeAdmin)
	if err != nil {
		t.Fatal(err)
	}
	if filter.Status != "pending" || filter.Sort != "createdAt" || filter.Order != "asc" {
		t.Fatalf("unexpected admin defaults: %+v", filter)
	}
}

func TestParseFilterRejectsInvalidRangesAndUnsupportedPublicStatus(t *testing.T) {
	cases := []string{
		"/api/v1/events?page=0",
		"/api/v1/events?pageSize=101",
		"/api/v1/events?category=unknown",
		"/api/v1/events?status=draft",
		"/api/v1/events?dateFrom=2026-12-20T00:00:00Z&dateTo=2026-12-10T00:00:00Z",
		"/api/v1/events?sort=organizerId",
		"/api/v1/events?order=sideways",
	}
	for _, target := range cases {
		t.Run(target, func(t *testing.T) {
			request := httptest.NewRequest(http.MethodGet, target, nil)
			if _, err := ParseFilter(request, ScopePublic); err == nil {
				t.Fatalf("expected invalid query to be rejected: %s", target)
			}
		})
	}
}

func TestDecodePatchAllowsExplicitNullCapacityAndRejectsManagedFields(t *testing.T) {
	request := httptest.NewRequest(http.MethodPatch, "/api/v1/organizer/events/00000000-0000-4000-8000-000000000001",
		strings.NewReader("{\"title\":\"Updated\",\"capacity\":null}"))
	request.Header.Set("Content-Type", "application/json")
	patch, err := DecodePatch(httptest.NewRecorder(), request)
	if err != nil {
		t.Fatal(err)
	}
	if patch.Title == nil || *patch.Title != "Updated" || !patch.CapacitySet || patch.Capacity != nil {
		t.Fatalf("explicit null capacity must clear the limit: %+v", patch)
	}

	unsafe := httptest.NewRequest(http.MethodPatch, "/api/v1/organizer/events/id",
		strings.NewReader("{\"status\":\"approved\"}"))
	unsafe.Header.Set("Content-Type", "application/json")
	if _, err := DecodePatch(httptest.NewRecorder(), unsafe); err == nil {
		t.Fatal("client must not be allowed to set event status")
	}

	trailing := httptest.NewRequest(http.MethodPatch, "/api/v1/organizer/events/id",
		strings.NewReader("{\"title\":\"Updated\"}{\"status\":\"approved\"}"))
	trailing.Header.Set("Content-Type", "application/json")
	if _, err := DecodePatch(httptest.NewRecorder(), trailing); err == nil {
		t.Fatal("PATCH must reject a second trailing JSON value")
	}
}
