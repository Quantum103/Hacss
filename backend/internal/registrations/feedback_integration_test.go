package registrations_test

import (
	"bytes"
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Quantum103/Hacss/backend/internal/auth"
	"github.com/Quantum103/Hacss/backend/internal/config"
	"github.com/Quantum103/Hacss/backend/internal/httpserver"
	"github.com/Quantum103/Hacss/backend/internal/registrations"
)

const feedbackTestOrigin = "https://campus.example.test"

func TestStudentAttendanceAndPrivateEventReviewWorkflow(t *testing.T) {
	f := newRegistrationFixture(t)
	service := newRegistrationService(t, f.pool)

	pastEventID := f.addEvent(t, f.organizerID, "Past feedback event", "approved", time.Now().UTC().Add(-4*time.Hour), nil)
	var studentRegistrationID string
	if err := f.pool.QueryRow(context.Background(),
		"INSERT INTO registrations (event_id,student_id,status) VALUES ($1,$2,'active') RETURNING id::text",
		pastEventID, f.studentID,
	).Scan(&studentRegistrationID); err != nil {
		t.Fatal(err)
	}

	before, err := service.GetMine(context.Background(), pastEventID, f.studentID)
	if err != nil {
		t.Fatal(err)
	}
	if before == nil || before.Attended {
		t.Fatalf("attendance must default to false: %+v", before)
	}

	if err := service.SubmitReview(context.Background(), pastEventID, f.studentID, registrations.ReviewInput{
		Rating: 4, Advantages: "", Disadvantages: "", Wishes: "",
	}); err == nil {
		t.Fatal("review must not be submitted before attendance is confirmed")
	} else {
		expectAPIError(t, err, http.StatusConflict, "attendance_required")
	}

	marked, err := service.MarkAttended(context.Background(), pastEventID, f.studentID)
	if err != nil {
		t.Fatal(err)
	}
	if !marked.Attended {
		t.Fatalf("attendance action must persist true: %+v", marked)
	}
	markedAgain, err := service.MarkAttended(context.Background(), pastEventID, f.studentID)
	if err != nil {
		t.Fatalf("marking attendance twice must be idempotent: %v", err)
	}
	if !markedAgain.Attended {
		t.Fatal("repeated attendance confirmation reset the attended flag")
	}

	if err := service.SubmitReview(context.Background(), pastEventID, f.studentID, registrations.ReviewInput{
		Rating: 4, Advantages: "", Disadvantages: "Плохая слышимость", Wishes: "",
	}); err != nil {
		t.Fatalf("empty optional review fields must be accepted: %v", err)
	}
	var rating int
	var advantages, disadvantages, wishes string
	if err := f.pool.QueryRow(context.Background(),
		"SELECT rating,advantages,disadvantages,wishes FROM event_reviews WHERE registration_id=$1",
		studentRegistrationID,
	).Scan(&rating, &advantages, &disadvantages, &wishes); err != nil {
		t.Fatal(err)
	}
	if rating != 4 || advantages != "" || disadvantages != "Плохая слышимость" || wishes != "" {
		t.Fatalf("review fields were not saved as supplied: rating=%d advantages=%q disadvantages=%q wishes=%q",
			rating, advantages, disadvantages, wishes)
	}
	if err := service.SubmitReview(context.Background(), pastEventID, f.studentID, registrations.ReviewInput{Rating: 5}); err == nil {
		t.Fatal("a second review for the same registration must be rejected")
	} else {
		expectAPIError(t, err, http.StatusConflict, "review_already_submitted")
	}
	// Leave the registration attended but without a review for the HTTP flow below.
	if _, err := f.pool.Exec(context.Background(), "DELETE FROM event_reviews WHERE registration_id=$1", studentRegistrationID); err != nil {
		t.Fatalf("reset review fixture before exercising HTTP submission: %v", err)
	}

	futureEventID := f.addEvent(t, f.organizerID, "Future feedback event", "approved", time.Now().UTC().Add(time.Hour), nil)
	if _, err := f.pool.Exec(context.Background(),
		"INSERT INTO registrations (event_id,student_id,status) VALUES ($1,$2,'active')",
		futureEventID, f.studentID,
	); err != nil {
		t.Fatal(err)
	}
	if _, err := service.MarkAttended(context.Background(), futureEventID, f.studentID); err == nil {
		t.Fatal("attendance must not be confirmable before an event has ended")
	} else {
		expectAPIError(t, err, http.StatusConflict, "event_not_finished")
	}
	if _, err := service.MarkAttended(context.Background(), pastEventID, f.otherStudentID); err == nil {
		t.Fatal("a student without an active registration must not mark attendance")
	} else {
		expectAPIError(t, err, http.StatusNotFound, "registration_not_found")
	}

	authService, err := auth.NewService(auth.NewPostgresRepository(f.pool), auth.Argon2idHasher{})
	if err != nil {
		t.Fatal(err)
	}
	security := config.SecurityConfig{
		AllowedOrigins:    []string{feedbackTestOrigin},
		SessionCookieName: "campus_session",
	}
	authHandler := auth.NewHandler(authService, security)
	registrationRepository, err := registrations.NewPostgresRepository(f.pool)
	if err != nil {
		t.Fatal(err)
	}
	registrationService, err := registrations.NewService(registrationRepository)
	if err != nil {
		t.Fatal(err)
	}
	registrationHandler, err := registrations.NewHandler(registrationService)
	if err != nil {
		t.Fatal(err)
	}
	router := httpserver.NewRouter(
		slog.New(slog.NewTextHandler(io.Discard, nil)),
		poolPinger{pool: f.pool},
		time.Second,
		httpserver.RouterOptions{AuthHandler: authHandler, RegistrationsHandler: registrationHandler},
	)

	studentCookie, studentCSRF := createTestSession(t, f, f.studentID)
	otherStudentCookie, otherStudentCSRF := createTestSession(t, f, f.otherStudentID)
	organizerCookie, organizerCSRF := createTestSession(t, f, f.organizerID)

	request := func(method, path, cookie, csrf, body string) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, path, bytes.NewBufferString(body))
		req.Header.Set("Content-Type", "application/json")
		if cookie != "" {
			req.AddCookie(&http.Cookie{Name: "campus_session", Value: cookie})
		}
		if csrf != "" {
			req.Header.Set("X-CSRF-Token", csrf)
			req.Header.Set("Origin", feedbackTestOrigin)
		}
		recorder := httptest.NewRecorder()
		router.ServeHTTP(recorder, req)
		return recorder
	}

	attendancePath := "/api/v1/events/" + pastEventID + "/attendance/me"
	if got := request(http.MethodPost, attendancePath, studentCookie, "", ""); got.Code != http.StatusForbidden {
		t.Fatalf("attendance confirmation must require CSRF: %d %s", got.Code, got.Body.String())
	}
	if got := request(http.MethodPost, attendancePath, organizerCookie, organizerCSRF, ""); got.Code != http.StatusForbidden {
		t.Fatalf("organizers must not mark student attendance: %d %s", got.Code, got.Body.String())
	}
	if got := request(http.MethodPost, attendancePath, studentCookie, studentCSRF, ""); got.Code != http.StatusOK ||
		!strings.Contains(got.Body.String(), `"attended":true`) {
		t.Fatalf("student attendance confirmation failed: %d %s", got.Code, got.Body.String())
	}

	reviewPath := "/api/v1/events/" + pastEventID + "/reviews/me"
	invalid := request(http.MethodPost, reviewPath, studentCookie, studentCSRF,
		`{"rating":0,"advantages":"","disadvantages":"","wishes":""}`)
	if invalid.Code != http.StatusUnprocessableEntity {
		t.Fatalf("rating outside 1..5 must be rejected: %d %s", invalid.Code, invalid.Body.String())
	}
	submitted := request(http.MethodPost, reviewPath, studentCookie, studentCSRF,
		`{"rating":5,"advantages":"","disadvantages":"Звук был тихим","wishes":""}`)
	if submitted.Code != http.StatusCreated || !strings.Contains(submitted.Body.String(), `"submitted":true`) {
		t.Fatalf("valid review with empty optional fields must be accepted: %d %s", submitted.Code, submitted.Body.String())
	}
	ownReview := request(http.MethodGet, reviewPath, studentCookie, "", "")
	if ownReview.Code != http.StatusOK || !strings.Contains(ownReview.Body.String(), `"rating":5`) {
		t.Fatalf("student must see their saved review: %d %s", ownReview.Code, ownReview.Body.String())
	}
	privateReview := request(http.MethodGet, reviewPath, otherStudentCookie, "", "")
	if privateReview.Code != http.StatusOK || !strings.Contains(privateReview.Body.String(), `"data":null`) {
		t.Fatalf("another student must not see the review: %d %s", privateReview.Code, privateReview.Body.String())
	}
	duplicate := request(http.MethodPost, reviewPath, studentCookie, studentCSRF,
		`{"rating":3,"advantages":"Ещё отзыв","disadvantages":"","wishes":""}`)
	if duplicate.Code != http.StatusConflict || !strings.Contains(duplicate.Body.String(), "review_already_submitted") {
		t.Fatalf("duplicate review must be rejected: %d %s", duplicate.Code, duplicate.Body.String())
	}
	other := request(http.MethodPost, reviewPath, otherStudentCookie, otherStudentCSRF,
		`{"rating":5,"advantages":"","disadvantages":"","wishes":""}`)
	if other.Code != http.StatusConflict || !strings.Contains(other.Body.String(), "attendance_required") {
		t.Fatalf("another student must not submit a review without their own attended registration: %d %s", other.Code, other.Body.String())
	}

	mine := request(http.MethodGet, "/api/v1/me/registrations", studentCookie, "", "")
	if mine.Code != http.StatusOK || !strings.Contains(mine.Body.String(), `"attended":true`) ||
		!strings.Contains(mine.Body.String(), `"reviewSubmitted":true`) {
		t.Fatalf("student registration list must expose only attendance and review completion status: %d %s", mine.Code, mine.Body.String())
	}
	if strings.Contains(mine.Body.String(), "Звук был тихим") || strings.Contains(mine.Body.String(), "advantages") {
		t.Fatal("the student registrations response must not expose stored review text")
	}
}
