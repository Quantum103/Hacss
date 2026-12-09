package httpserver

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestRecovererReturnsSanitizedJSONError(t *testing.T) {
	handler := recoverer(testLogger())(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		panic("private database password and stack details")
	}))

	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/panic", nil))

	if recorder.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500, got %d", recorder.Code)
	}
	body := recorder.Body.String()
	if !strings.Contains(body, "internal_error") {
		t.Fatalf("expected contract error response, got %q", body)
	}
	if strings.Contains(body, "private database password") {
		t.Fatalf("panic details leaked to the client: %q", body)
	}
	if got := recorder.Header().Get("Content-Type"); got != "application/json; charset=utf-8" {
		t.Fatalf("unexpected content type %q", got)
	}
}

func TestMethodNotAllowedUsesJSONErrorEnvelope(t *testing.T) {
	router := NewRouter(testLogger(), fakePinger{}, 0)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodPost, "/health/live", nil))

	if recorder.Code != http.StatusMethodNotAllowed {
		t.Fatalf("expected 405, got %d", recorder.Code)
	}
	body := recorder.Body.String()
	if !strings.Contains(body, "method_not_allowed") || !strings.Contains(body, "error") {
		t.Fatalf("expected JSON method-not-allowed envelope, got %q", body)
	}
}
