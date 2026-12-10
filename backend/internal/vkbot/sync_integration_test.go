package vkbot

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Quantum103/Hacss/backend/internal/auth"
	"github.com/Quantum103/Hacss/backend/internal/config"
	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/Quantum103/Hacss/backend/internal/httpserver"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestSiteAndVKReadTheSameEventAfterCreateUpdateAndDelete(t *testing.T) {
	pool := newCatalogTestPool(t)
	ctx := context.Background()
	const origin = "https://campus.example.test"
	var adminID string
	if err := pool.QueryRow(ctx, `INSERT INTO users (full_name,email,password_hash,role)
		VALUES ('Администратор','admin@example.test','test-hash','admin') RETURNING id::text`).Scan(&adminID); err != nil {
		t.Fatal(err)
	}
	session := base64.RawURLEncoding.EncodeToString(make([]byte, 32))
	csrf := base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{1}, 32))
	sessionHash, csrfHash := sha256.Sum256([]byte(session)), sha256.Sum256([]byte(csrf))
	if _, err := pool.Exec(ctx, `INSERT INTO sessions (user_id,token_hash,csrf_token_hash,expires_at)
		VALUES ($1,$2,$3,clock_timestamp()+interval '1 hour')`, adminID, sessionHash[:], csrfHash[:]); err != nil {
		t.Fatal(err)
	}

	repository, err := events.NewPostgresRepository(pool)
	if err != nil {
		t.Fatal(err)
	}
	catalog, err := events.NewService(repository)
	if err != nil {
		t.Fatal(err)
	}
	handler, err := events.NewHandler(catalog)
	if err != nil {
		t.Fatal(err)
	}
	authService, err := auth.NewService(auth.NewPostgresRepository(pool), auth.Argon2idHasher{})
	if err != nil {
		t.Fatal(err)
	}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	router := httpserver.NewRouter(logger, pool, time.Second, httpserver.RouterOptions{
		AllowedOrigins: []string{origin}, EventsHandler: handler,
		AuthHandler: auth.NewHandler(authService, config.SecurityConfig{
			AllowedOrigins: []string{origin}, SessionCookieName: "campus_session",
		}),
	})
	bot := New(config.VKConfig{PublicURL: origin, Token: "test-token", GroupID: 1}, catalog, logger)
	sent := make(chan string, 1)
	receiver := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/messages.send" || r.FormValue("access_token") != "test-token" {
			t.Error("unexpected VK call")
		}
		sent <- r.FormValue("message")
		var keyboard struct{ Buttons [][]button }
		if err := json.Unmarshal([]byte(r.FormValue("keyboard")), &keyboard); err != nil || len(keyboard.Buttons) > 6 {
			t.Error("invalid VK inline keyboard")
		}
		_, _ = io.WriteString(w, `{"response":42}`)
	}))
	defer receiver.Close()
	bot.transport.endpoint = receiver.URL + "/"
	sendCommand := func(cmd command) string {
		t.Helper()
		payload, err := json.Marshal(cmd)
		if err != nil {
			t.Fatal(err)
		}
		update := update{ID: "test-update", Type: "message_new"}
		update.Object.Message = incomingMessage{FromID: 9, PeerID: 9, Payload: string(payload)}
		if err := bot.handle(ctx, update); err != nil {
			t.Fatal(err)
		}
		return <-sent
	}

	start := time.Now().UTC().Add(48 * time.Hour)
	body, _ := json.Marshal(events.CreateEventRequest{
		Title: "Новая встреча", Description: "Описание", Category: "educational", Location: "Аудитория",
		StartsAt: start.Format(time.RFC3339), EndsAt: start.Add(time.Hour).Format(time.RFC3339),
	})
	request := httptest.NewRequest(http.MethodPost, "/api/v1/admin/events", strings.NewReader(string(body)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Origin", origin)
	request.Header.Set("X-CSRF-Token", csrf)
	request.AddCookie(&http.Cookie{Name: "campus_session", Value: session})
	created := httptest.NewRecorder()
	router.ServeHTTP(created, request)
	var event struct{ Data events.Event }
	if created.Code != http.StatusCreated || json.Unmarshal(created.Body.Bytes(), &event) != nil || event.Data.ID == "" {
		t.Fatalf("website event creation failed: %d %s", created.Code, created.Body.String())
	}
	eventPath := "/api/v1/events/" + event.Data.ID
	if got := sendCommand(command{Action: "list"}); !strings.Contains(got, "Новая встреча") {
		t.Fatalf("VK catalog did not show the website event: %q", got)
	}
	if _, err := pool.Exec(ctx, "UPDATE events SET title='Изменённая встреча', location='Аудитория 2' WHERE id=$1", event.Data.ID); err != nil {
		t.Fatal(err)
	}
	page := httptest.NewRecorder()
	router.ServeHTTP(page, httptest.NewRequest(http.MethodGet, eventPath, nil))
	reply := sendCommand(command{Action: "event", ID: event.Data.ID})
	for _, field := range []string{"Изменённая встреча", "Аудитория 2"} {
		if !strings.Contains(page.Body.String(), field) || !strings.Contains(reply, field) {
			t.Fatalf("website and VK detail are out of sync for %q", field)
		}
	}
	if _, err := pool.Exec(ctx, "DELETE FROM events WHERE id=$1", event.Data.ID); err != nil {
		t.Fatal(err)
	}
	page = httptest.NewRecorder()
	router.ServeHTTP(page, httptest.NewRequest(http.MethodGet, eventPath, nil))
	if page.Code != http.StatusNotFound ||
		!strings.Contains(sendCommand(command{Action: "event", ID: event.Data.ID}), "больше не доступно") ||
		strings.Contains(sendCommand(command{Action: "list"}), "Изменённая встреча") {
		t.Fatal("website and VK must stop showing the deleted event")
	}
}

func newCatalogTestPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	dsn := os.Getenv("CAMPUS_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set CAMPUS_TEST_DATABASE_URL for the PostgreSQL/VK integration test")
	}
	ctx := context.Background()
	control, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(control.Close)
	var random [8]byte
	if _, err := rand.Read(random[:]); err != nil {
		t.Fatal(err)
	}
	schema := "campus_vk_test_" + hex.EncodeToString(random[:])
	if _, err := control.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = control.Exec(ctx, "DROP SCHEMA "+schema+" CASCADE") })
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	migrationFiles, err := filepath.Glob(filepath.Join("..", "..", "migrations", "*.up.sql"))
	if err != nil || len(migrationFiles) == 0 {
		t.Fatal("migrations not found", err)
	}
	for _, filename := range migrationFiles {
		sql, err := os.ReadFile(filename)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, string(sql), pgx.QueryExecModeSimpleProtocol); err != nil {
			t.Fatal(err)
		}
	}
	return pool
}
