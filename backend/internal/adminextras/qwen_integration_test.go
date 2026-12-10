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

func TestQwenReportUsesLocalModelWithoutCloudCredentialsAndRemainsAvailableAfterFailure(t *testing.T) {
	fixture := newExtrasFixture(t)
	eventID := fixture.addEvent(t, "Completed event", "approved", time.Now().Add(-time.Hour))
	registrationID := fixture.addRegistration(t, eventID, fixture.studentID, "active", true)
	if _, err := fixture.pool.Exec(context.Background(),
		"INSERT INTO event_reviews (registration_id,rating,advantages,disadvantages,wishes) VALUES ($1,5,'Отличная практика','Например басы добавить','Басы')", registrationID); err != nil {
		t.Fatal(err)
	}
	providerStatus := http.StatusOK
	providerErrorBody := ""
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		requestBody := string(body)
		if r.URL.Path != "/chat/completions" || r.Header.Get("Authorization") != "" ||
			!strings.Contains(requestBody, "Отличная практика") ||
			!strings.Contains(requestBody, "Например басы добавить") ||
			!strings.Contains(requestBody, "Басы") ||
			!strings.Contains(requestBody, "qwen2.5:1.5b") ||
			!strings.Contains(requestBody, "НИКОГДА не выводи ход рассуждений") ||
			!strings.Contains(requestBody, "только один корректный JSON-объект") ||
			!strings.Contains(requestBody, "json_object") ||
			strings.Contains(requestBody, fixture.studentID) {
			t.Errorf("unexpected local Qwen request or missing no-reasoning JSON instructions")
		}
		if providerStatus != http.StatusOK {
			w.WriteHeader(providerStatus)
			_, _ = w.Write([]byte(providerErrorBody))
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"choices": []any{map[string]any{"message": map[string]string{
				"content": `{"sentiment":"положительная","themes":["практика"],"summary":"Студенту понравилась практика.","issues":[]}`,
			}}},
		})
	}))
	defer provider.Close()
	t.Setenv("DASHSCOPE_API_KEY", "")
	t.Setenv("QWEN_BASE_URL", provider.URL)
	t.Setenv("QWEN_MODEL", "qwen2.5:1.5b")
	path := "/events/" + eventID + "/review-report"
	organizerCookie, organizerCSRF := extrasCreateSession(t, fixture.pool, fixture.organizerID)
	for _, actor := range []struct{ cookie, csrf string }{
		{fixture.adminCookie, fixture.adminCSRF}, {organizerCookie, organizerCSRF},
	} {
		res := fixture.request(http.MethodPost, path, "", actor.cookie, actor.csrf)
		if res.Code != http.StatusOK || !strings.Contains(res.Body.String(), "Студенту понравилась практика.") ||
			!strings.Contains(res.Body.String(), "Пожелание участника: Басы") ||
			!strings.Contains(res.Body.String(), "Предложение по улучшению: Например басы добавить") {
			t.Fatalf("local report must preserve all concrete wishes and suggestions without an API key: %d %s", res.Code, res.Body.String())
		}
	}

	providerStatus = http.StatusNotFound
	providerErrorBody = `{"error":"model 'qwen2.5:1.5b' not found, try pulling it first"}`
	if res := fixture.request(http.MethodPost, path, "", organizerCookie, organizerCSRF); res.Code != http.StatusServiceUnavailable ||
		!strings.Contains(res.Body.String(), "qwen_model_not_found") ||
		!strings.Contains(res.Body.String(), "qwen-model-init") ||
		strings.Contains(res.Body.String(), "try pulling it first") {
		t.Fatalf("expected safe local-model-not-found error: %d %s", res.Code, res.Body.String())
	}
	providerStatus = http.StatusOK
	providerErrorBody = ""
	if res := fixture.request(http.MethodGet, path, "", organizerCookie, ""); res.Code != http.StatusOK ||
		!strings.Contains(res.Body.String(), "Студенту понравилась практика.") {
		t.Fatalf("saved report unavailable after local model failure: %d %s", res.Code, res.Body.String())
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
