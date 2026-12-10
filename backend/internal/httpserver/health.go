package httpserver

import (
	"context"
	"net/http"
	"time"
)

type pinger interface {
	Ping(context.Context) error
}

func liveHandler(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"data": map[string]string{"status": "ok"},
	})
}

func readyHandler(db pinger, timeout time.Duration) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), timeout)
		defer cancel()
		if err := db.Ping(ctx); err != nil {
			writeError(w, r, http.StatusServiceUnavailable, "dependency_unavailable", "A required dependency is unavailable.", map[string]any{"dependency": "postgres"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"data": map[string]any{
				"status":       "ready",
				"dependencies": map[string]string{"postgres": "ok"},
			},
		})
	}
}
