package adminextras_test

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestQwenReportUsesEventReviewsAndRemainsAvailableAfterProviderFailure(t *testing.T) {
	fixture := newExtrasFixture(t)
	eventID := fixture.addEvent(t, "Completed event", "approved", time.Now().Add(-time.Hour))
	registrationID := fixture.addRegistration(t, eventID, fixture.studentID, "active", true)
	if _, err := fixture.pool.Exec(context.Background(),
		"INSERT INTO event_reviews (registration_id,rating,advantages) VALUES ($1,5,'Отличная практика')", registrationID); err != nil {
		t.Fatal(err)
	}
	providerStatus := http.StatusOK
	providerErrorBody := ""
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		if r.URL.Path != "/chat/completions" || r.Header.Get("Authorization") != "Bearer integration-test" ||
			!strings.Contains(string(body), "Отличная практика") || strings.Contains(string(body), fixture.studentID) {
			t.Errorf("unexpected outgoing review request")
		}
		if providerStatus != http.StatusOK {
			w.WriteHeader(providerStatus)
			_, _, _ = w.Write([]byte(providerErrorBody))
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"choices": []any{map[string]any{"message": map[string]string{
				"content": `{"sentiment":"положительная","themes":["практика"],"summary":"Студенту понравилась практика.","issues":[]}`,
			}}},
		})
	}))
	defer provider.Close()
	t.Setenv("DASHSCOPE_API_KEY", "integration-test")
	t.Setenv("QWEN_BASE_URL", provider.URL)
	path := "/events/" + eventID + "/review-report"
	organizerCookie, organizerCSRF := extrasCreateSession(t, fixture.pool, fixture.organizerID)
	for _, actor := range []struct{ cookie, csrf string }{
		{fixture.adminCookie, fixture.adminCSRF}, {organizerCookie, organizerCSRF},
	} {
		res := fixture.request(http.MethodPost, path, "", actor.cookie, actor.csrf)
		if res.Code != http.StatusOK || !strings.Contains(res.Body.String(), "Студенту понравилась практика.") {
			t.Fatalf("report generation failed: %d %s", res.Code, res.Body.String())
		}
	}
	t.Setenv("DASHSCOPE_API_KEY", "")
	if res := fixture.request(http.MethodPost, path, "", organizerCookie, organizerCSRF); res.Code != http.StatusServiceUnavailable ||
		!strings.Contains(res.Body.String(), "qwen_not_configured") ||
		!strings.Contains(res.Body.String(), "DASHSCOPE_API_KEY") {
		t.Fatalf("expected actionable missing-key error: %d %s", res.Code, res.Body.String())
	}

	t.Setenv("DASHSCOPE_API_KEY", "integration-test")
	providerStatus = http.StatusUnauthorized
	providerErrorBody = `{"error":{"code":"invalid_api_key","type":"authentication_error","message":"Incorrect API key provided."}}`
	if res := fixture.request(http.MethodPost, path, "", organizerCookie, organizerCSRF); res.Code != http.StatusServiceUnavailable ||
		!strings.Contains(res.Body.String(), "qwen_auth_failed") ||
		!strings.Contains(res.Body.String(), "одному региону") ||
		strings.Contains(res.Body.String(), "Incorrect API key provided") {
		t.Fatalf("expected safe region-specific authentication error: %d %s", res.Code, res.Body.String())
	}
	providerStatus = http.StatusOK
	providerErrorBody = ""
	if res := fixture.request(http.MethodGet, path, "", organizerCookie, ""); res.Code != http.StatusOK ||
		!strings.Contains(res.Body.String(), "Студенту понравилась практика.") {
		t.Fatalf("saved report unavailable: %d %s", res.Code, res.Body.String())
	}
	if res := fixture.request(http.MethodGet, path, "", fixture.studentCookie, ""); res.Code != http.StatusForbidden {
		t.Fatalf("student obtained report: %d", res.Code)
	}
	if _, err := fixture.pool.Exec(context.Background(), "UPDATE events SET organizer_id=$1 WHERE id=$2", fixture.adminID, eventID); err != nil {
		t.Fatal(err)
	}
	if res := fixture.request(http.MethodGet, path, "", organizerCookie, ""); res.Code != http.StatusNotFound {
		t.Fatalf("unrelated organizer obtained report: %d", res.Code)
	}
}
