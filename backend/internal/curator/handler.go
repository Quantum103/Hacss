package curator

import (
	"net/http"

	"github.com/Quantum103/Hacss/backend/internal/auth"
	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/go-chi/chi/v5"
)

type Handler struct {
	repository Repository
}

func NewHandler(repository Repository) (*Handler, error) {
	if repository == nil {
		return nil, events.NewAPIError(
			http.StatusInternalServerError,
			"internal_error",
			"Curator repository is required.",
			nil,
		)
	}
	return &Handler{repository: repository}, nil
}

func (h *Handler) MountRoutes(r chi.Router, authHandler *auth.Handler) {
	if authHandler == nil {
		return
	}

	r.Group(func(protected chi.Router) {
		protected.Use(authHandler.Authentication)
		protected.Use(authHandler.RequireRoles(auth.RoleCurator))
		protected.Get("/curator/dashboard", h.getDashboard)
	})
}

func (h *Handler) getDashboard(w http.ResponseWriter, r *http.Request) {
	principal, ok := auth.PrincipalFromContext(r.Context())
	if !ok || principal.ID == "" {
		events.WriteError(w, r, events.NewAPIError(
			http.StatusUnauthorized,
			"unauthorized",
			"Authentication is required.",
			nil,
		))
		return
	}
	if principal.Role != auth.RoleCurator {
		events.WriteError(w, r, events.NewAPIError(
			http.StatusForbidden,
			"forbidden",
			"You do not have permission to access the curator dashboard.",
			nil,
		))
		return
	}

	filter, err := events.ParseAnalyticsFilter(r, false)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	dashboard, err := h.repository.GetDashboard(r.Context(), principal.ID, filter)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}

	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Pragma", "no-cache")
	events.WriteJSON(w, http.StatusOK, map[string]any{"data": dashboard})
}
