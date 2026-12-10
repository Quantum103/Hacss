package studentactivity

import (
	"net/http"
	"strings"
	"time"

	"github.com/Quantum103/Hacss/backend/internal/auth"
	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/go-chi/chi/v5"
)

type Handler struct{ repository Repository }

func NewHandler(repository Repository) (*Handler, error) {
	if repository == nil {
		return nil, events.NewAPIError(http.StatusInternalServerError, "internal_error", "Student activity repository is required.", nil)
	}
	return &Handler{repository: repository}, nil
}

func (h *Handler) MountRoutes(r chi.Router, authHandler *auth.Handler) {
	if authHandler == nil {
		return
	}
	r.Group(func(protected chi.Router) {
		protected.Use(authHandler.Authentication)
		protected.With(authHandler.RequireRoles(auth.RoleCurator)).Get("/curator/students/{studentID}/activity", h.curatorStudentActivity)
		protected.With(authHandler.RequireRoles(auth.RoleAdmin)).Get("/admin/groups/{groupID}/students/{studentID}/activity", h.adminStudentActivity)
	})
}

func (h *Handler) curatorStudentActivity(w http.ResponseWriter, r *http.Request) {
	principal, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		events.WriteError(w, r, events.NewAPIError(http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil))
		return
	}
	studentID := chi.URLParam(r, "studentID")
	if !events.IsUUID(studentID) {
		events.WriteError(w, r, events.NewAPIError(http.StatusBadRequest, "invalid_request", "studentID must be a valid UUID.", nil))
		return
	}
	filter, err := parseFilter(r)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	result, err := h.repository.GetCuratorStudentActivity(r.Context(), principal.ID, studentID, filter)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	writeActivity(w, result)
}

func (h *Handler) adminStudentActivity(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.PrincipalFromContext(r.Context()); !ok {
		events.WriteError(w, r, events.NewAPIError(http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil))
		return
	}
	groupID, studentID := chi.URLParam(r, "groupID"), chi.URLParam(r, "studentID")
	if !events.IsUUID(groupID) || !events.IsUUID(studentID) {
		events.WriteError(w, r, events.NewAPIError(http.StatusBadRequest, "invalid_request", "groupID and studentID must be valid UUIDs.", nil))
		return
	}
	filter, err := parseFilter(r)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	result, err := h.repository.GetAdminStudentActivity(r.Context(), groupID, studentID, filter)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	writeActivity(w, result)
}

func parseFilter(r *http.Request) (Filter, error) {
	query := r.URL.Query()
	allowed := map[string]bool{"dateFrom": true, "dateTo": true, "category": true}
	for key := range query {
		if !allowed[key] {
			return Filter{}, events.NewAPIError(http.StatusBadRequest, "invalid_request", "Only dateFrom, dateTo and category filters are supported.", nil)
		}
	}
	parseDate := func(key string, end bool) (*time.Time, error) {
		values, exists := query[key]
		if !exists {
			return nil, nil
		}
		if len(values) != 1 || strings.TrimSpace(values[0]) == "" {
			return nil, events.NewAPIError(http.StatusBadRequest, "invalid_request", key+" must be supplied once as YYYY-MM-DD.", nil)
		}
		parsed, err := time.Parse("2006-01-02", values[0])
		if err != nil || parsed.Format("2006-01-02") != values[0] {
			return nil, events.NewAPIError(http.StatusBadRequest, "invalid_request", key+" must be a valid YYYY-MM-DD date.", nil)
		}
		if end {
			parsed = parsed.AddDate(0, 0, 1)
		}
		return &parsed, nil
	}
	from, err := parseDate("dateFrom", false)
	if err != nil {
		return Filter{}, err
	}
	to, err := parseDate("dateTo", true)
	if err != nil {
		return Filter{}, err
	}
	if from != nil && to != nil && !from.Before(*to) {
		return Filter{}, events.NewAPIError(http.StatusBadRequest, "invalid_request", "dateFrom must not be later than dateTo.", nil)
	}
	if from != nil && to != nil && to.Sub(*from) > 366*24*time.Hour {
		return Filter{}, events.NewAPIError(http.StatusBadRequest, "invalid_request", "The selected period must not exceed 366 days.", nil)
	}
	filter := Filter{From: from, ToExclusive: to}
	if values, exists := query["category"]; exists {
		if len(values) != 1 {
			return Filter{}, events.NewAPIError(http.StatusBadRequest, "invalid_request", "category must be supplied once.", nil)
		}
		category := events.Category(values[0])
		switch category {
		case events.CategoryEducational, events.CategorySports, events.CategoryCultural, events.CategoryCareer:
			filter.Category = &category
		default:
			return Filter{}, events.NewAPIError(http.StatusBadRequest, "invalid_request", "category is invalid.", nil)
		}
	}
	return filter, nil
}

func writeActivity(w http.ResponseWriter, activity StudentActivity) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Pragma", "no-cache")
	events.WriteJSON(w, http.StatusOK, map[string]any{"data": activity})
}
