package moderation

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/Quantum103/Hacss/backend/internal/events"
)

func TestNewHandlerRequiresService(t *testing.T) {
	if _, err := NewHandler(nil); err == nil {
		t.Fatal("nil service must be rejected")
	}
	if _, err := NewHandler(&Service{}); err != nil {
		t.Fatalf("non-nil service should be accepted: %v", err)
	}
}

func TestParseLogFilterDefaultsAndValidates(t *testing.T) {
	request := httptest.NewRequest(http.MethodGet, "/api/v1/admin/events/id/moderation-logs", nil)
	filter, err := parseLogFilter(request)
	if err != nil {
		t.Fatal(err)
	}
	if filter.Page != 1 || filter.PageSize != 20 || filter.Order != "asc" {
		t.Fatalf("unexpected defaults: %+v", filter)
	}

	request = httptest.NewRequest(http.MethodGet, "/api/v1/admin/events/id/moderation-logs?page=3&pageSize=50&sort=createdAt&order=desc", nil)
	filter, err = parseLogFilter(request)
	if err != nil {
		t.Fatal(err)
	}
	if filter.Page != 3 || filter.PageSize != 50 || filter.Order != "desc" {
		t.Fatalf("unexpected parsed filter: %+v", filter)
	}

	for _, target := range []string{
		"/api/v1/admin/events/id/moderation-logs?page=0",
		"/api/v1/admin/events/id/moderation-logs?pageSize=101",
		"/api/v1/admin/events/id/moderation-logs?sort=eventId",
		"/api/v1/admin/events/id/moderation-logs?order=sideways",
	} {
		if _, err := parseLogFilter(httptest.NewRequest(http.MethodGet, target, nil)); err == nil {
			t.Errorf("invalid query must be rejected: %s", target)
		}
	}
}

func TestDecodeOptionalJSONAllowsEmptyBodyAndDecodesDTO(t *testing.T) {
	var empty ApproveRequest
	if err := decodeOptionalJSON(httptest.NewRecorder(), httptest.NewRequest(http.MethodPost, "/approve", nil), &empty); err != nil {
		t.Fatalf("empty approval body should be allowed: %v", err)
	}

	request := httptest.NewRequest(http.MethodPost, "/approve", strings.NewReader(`{"comment":"Reviewed"}`))
	request.Header.Set("Content-Type", "application/json")
	var body ApproveRequest
	if err := decodeOptionalJSON(httptest.NewRecorder(), request, &body); err != nil {
		t.Fatal(err)
	}
	if body.Comment != "Reviewed" {
		t.Fatalf("unexpected approval DTO: %+v", body)
	}
}

func TestDecodeOptionalJSONRejectsInvalidBodies(t *testing.T) {
	cases := []struct {
		name, contentType, body string
	}{
		{name: "wrong content type", contentType: "text/plain", body: `{"comment":"ok"}`},
		{name: "unknown field", contentType: "application/json", body: `{"status":"approved"}`},
		{name: "malformed JSON", contentType: "application/json", body: `{"comment":`},
		{name: "trailing JSON", contentType: "application/json", body: `{"comment":"ok"}{}`},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			request := httptest.NewRequest(http.MethodPost, "/approve", strings.NewReader(test.body))
			request.Header.Set("Content-Type", test.contentType)
			var body ApproveRequest
			if err := decodeOptionalJSON(httptest.NewRecorder(), request, &body); err == nil {
				t.Fatal("invalid JSON body must be rejected")
			}
		})
	}
}

func TestRejectDTORejectsClientManagedFields(t *testing.T) {
	request := httptest.NewRequest(http.MethodPost, "/reject", strings.NewReader(`{"reason":"Incomplete","organizerId":"other"}`))
	request.Header.Set("Content-Type", "application/json")
	var body RejectRequest
	if err := events.DecodeJSON(httptest.NewRecorder(), request, &body); err == nil {
		t.Fatal("unknown fields must be rejected")
	}
}
