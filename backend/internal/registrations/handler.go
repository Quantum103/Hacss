package registrations

import (
	"bytes"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/Quantum103/Hacss/backend/internal/auth"
	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/go-chi/chi/v5"
)

type Handler struct {
	service *Service
}

func NewHandler(service *Service) (*Handler, error) {
	if service == nil {
		return nil, fmt.Errorf("registrations service is required")
	}
	return &Handler{service: service}, nil
}

func (h *Handler) MountRoutes(r chi.Router, authHandler *auth.Handler) {
	if authHandler == nil {
		return
	}

	r.Group(func(student chi.Router) {
		student.Use(authHandler.Authentication)
		student.Use(authHandler.RequireRoles(auth.RoleStudent))
		student.Post("/events/{eventID}/registrations",
			authHandler.RequireCSRF(http.HandlerFunc(h.register)).ServeHTTP)
		student.Post("/events/{eventID}/attendance/me",
			authHandler.RequireCSRF(http.HandlerFunc(h.markAttended)).ServeHTTP)
		student.Post("/events/{eventID}/reviews/me",
			authHandler.RequireCSRF(http.HandlerFunc(h.submitReview)).ServeHTTP)
		student.Delete("/events/{eventID}/registrations/me",
			authHandler.RequireCSRF(http.HandlerFunc(h.cancel)).ServeHTTP)
		student.Get("/events/{eventID}/registrations/me", h.getMineStatus)
		student.Get("/me/registrations", h.listMine)
	})

	r.Group(func(organizer chi.Router) {
		organizer.Use(authHandler.Authentication)
		organizer.Use(authHandler.RequireRoles(auth.RoleOrganizer))
		organizer.Use(authHandler.RequireAssignedOrganization)
		organizer.Get("/organizer/events/{eventID}/registrations", h.listOrganizerParticipants)
		organizer.Get("/organizer/events/{eventID}/registrations/export.csv", h.exportOrganizerParticipants)
	})

	r.Group(func(admin chi.Router) {
		admin.Use(authHandler.Authentication)
		admin.Use(authHandler.RequireRoles(auth.RoleAdmin))
		admin.Get("/admin/events/{eventID}/registrations", h.listAdminParticipants)
		admin.Get("/admin/events/{eventID}/registrations/export.csv", h.exportAdminParticipants)
	})
}

func (h *Handler) register(w http.ResponseWriter, r *http.Request) {
	principal, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		events.WriteError(w, r, events.NewAPIError(http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil))
		return
	}
	eventID, err := parseEventID(r)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	item, err := h.service.Register(r.Context(), eventID, principal.ID)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	events.WriteJSON(w, http.StatusCreated, map[string]any{"data": toRegistrationDTO(item)})
}

func (h *Handler) markAttended(w http.ResponseWriter, r *http.Request) {
	principal, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		events.WriteError(w, r, events.NewAPIError(http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil))
		return
	}
	eventID, err := parseEventID(r)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	item, err := h.service.MarkAttended(r.Context(), eventID, principal.ID)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	events.WriteJSON(w, http.StatusOK, map[string]any{"data": toRegistrationDTO(item)})
}

func (h *Handler) submitReview(w http.ResponseWriter, r *http.Request) {
	principal, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		events.WriteError(w, r, events.NewAPIError(http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil))
		return
	}
	eventID, err := parseEventID(r)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	var body ReviewInputRequest
	if err := events.DecodeJSON(w, r, &body); err != nil {
		events.WriteError(w, r, err)
		return
	}
	if err := h.service.SubmitReview(r.Context(), eventID, principal.ID, ReviewInput{
		Rating: body.Rating, Advantages: body.Advantages,
		Disadvantages: body.Disadvantages, Wishes: body.Wishes,
	}); err != nil {
		events.WriteError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	events.WriteJSON(w, http.StatusCreated, map[string]any{"data": map[string]bool{"submitted": true}})
}

func (h *Handler) cancel(w http.ResponseWriter, r *http.Request) {
	principal, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		events.WriteError(w, r, events.NewAPIError(http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil))
		return
	}
	eventID, err := parseEventID(r)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	item, err := h.service.Cancel(r.Context(), eventID, principal.ID)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	events.WriteJSON(w, http.StatusOK, map[string]any{"data": toRegistrationDTO(item)})
}

func (h *Handler) getMineStatus(w http.ResponseWriter, r *http.Request) {
	principal, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		events.WriteError(w, r, events.NewAPIError(http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil))
		return
	}
	eventID, err := parseEventID(r)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	item, err := h.service.GetMine(r.Context(), eventID, principal.ID)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	if item == nil {
		events.WriteJSON(w, http.StatusOK, map[string]any{"data": nil})
		return
	}
	events.WriteJSON(w, http.StatusOK, map[string]any{"data": toRegistrationDTO(*item)})
}

func (h *Handler) listMine(w http.ResponseWriter, r *http.Request) {
	principal, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		events.WriteError(w, r, events.NewAPIError(http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil))
		return
	}
	filter, err := parseFilter(r, "")
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	items, total, err := h.service.ListMine(r.Context(), principal.ID, filter)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	data := make([]MyRegistrationDTO, 0, len(items))
	for _, item := range items {
		data = append(data, toMyRegistrationDTO(item))
	}
	events.WriteJSON(w, http.StatusOK, map[string]any{
		"data":       data,
		"pagination": paginationFor(filter, total),
	})
}

func (h *Handler) listOrganizerParticipants(w http.ResponseWriter, r *http.Request) {
	h.listParticipants(w, r, ScopeOrganizer)
}

func (h *Handler) listAdminParticipants(w http.ResponseWriter, r *http.Request) {
	h.listParticipants(w, r, ScopeAdmin)
}

func (h *Handler) listParticipants(w http.ResponseWriter, r *http.Request, scope Scope) {
	principal, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		events.WriteError(w, r, events.NewAPIError(http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil))
		return
	}
	eventID, err := parseEventID(r)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	filter, err := parseFilter(r, string(StatusActive))
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	items, total, err := h.service.ListParticipants(r.Context(), eventID, scope, principal.ID, filter)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	data := make([]ParticipantDTO, 0, len(items))
	for _, item := range items {
		data = append(data, toParticipantDTO(item))
	}
	events.WriteJSON(w, http.StatusOK, map[string]any{
		"data":       data,
		"pagination": paginationFor(filter, total),
	})
}

func (h *Handler) exportOrganizerParticipants(w http.ResponseWriter, r *http.Request) {
	h.exportParticipants(w, r, ScopeOrganizer)
}

func (h *Handler) exportAdminParticipants(w http.ResponseWriter, r *http.Request) {
	h.exportParticipants(w, r, ScopeAdmin)
}

func (h *Handler) exportParticipants(w http.ResponseWriter, r *http.Request, scope Scope) {
	principal, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		events.WriteError(w, r, events.NewAPIError(http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil))
		return
	}
	eventID, err := parseEventID(r)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	status, err := parseExportStatus(r)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	rows, err := h.service.ExportParticipants(r.Context(), eventID, scope, principal.ID, status)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}

	var output bytes.Buffer
	if err := writeCSV(&output, rows); err != nil {
		events.WriteError(w, r, fmt.Errorf("format participant CSV: %w", err))
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="campus-event-participants.csv"; filename*=UTF-8''campus-event-participants.csv`)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(output.Bytes())
}

func parseEventID(r *http.Request) (string, error) {
	id := chi.URLParam(r, "eventID")
	if !events.IsUUID(id) {
		return "", events.NewAPIError(http.StatusBadRequest, "invalid_request", "eventID must be a valid UUID.", nil)
	}
	return id, nil
}

func parseFilter(r *http.Request, defaultStatus string) (Filter, error) {
	values := r.URL.Query()
	filter := Filter{Page: 1, PageSize: 20, Order: "desc"}
	if defaultStatus != "" {
		filter.Status = Status(defaultStatus)
	}

	for key := range values {
		switch key {
		case "page", "pageSize", "status", "sort", "order":
		default:
			return Filter{}, invalidFilter("Unsupported query parameter: " + key + ".")
		}
	}

	if raw, exists := values["page"]; exists {
		if len(raw) != 1 {
			return Filter{}, invalidFilter("page must be supplied once.")
		}
		value, err := strconv.Atoi(raw[0])
		if err != nil || value < 1 || value > 2147483647 {
			return Filter{}, invalidFilter("page must be a positive integer.")
		}
		filter.Page = value
	}
	if raw, exists := values["pageSize"]; exists {
		if len(raw) != 1 {
			return Filter{}, invalidFilter("pageSize must be supplied once.")
		}
		value, err := strconv.Atoi(raw[0])
		if err != nil || value < 1 || value > 100 {
			return Filter{}, invalidFilter("pageSize must be between 1 and 100.")
		}
		filter.PageSize = value
	}
	if raw, exists := values["status"]; exists {
		if len(raw) != 1 || (raw[0] != string(StatusActive) && raw[0] != string(StatusCancelled)) {
			return Filter{}, invalidFilter("status must be active or cancelled.")
		}
		filter.Status = Status(raw[0])
	}
	if raw, exists := values["sort"]; exists {
		if len(raw) != 1 || raw[0] != "createdAt" {
			return Filter{}, invalidFilter("sort must be createdAt.")
		}
	}
	if raw, exists := values["order"]; exists {
		if len(raw) != 1 || (raw[0] != "asc" && raw[0] != "desc") {
			return Filter{}, invalidFilter("order must be asc or desc.")
		}
		filter.Order = raw[0]
	}
	return filter, nil
}

func parseExportStatus(r *http.Request) (Status, error) {
	values := r.URL.Query()
	for key := range values {
		if key != "status" {
			return "", invalidFilter("Only the status query parameter is supported for CSV export.")
		}
	}
	status := StatusActive
	if raw, exists := values["status"]; exists {
		if len(raw) != 1 || (raw[0] != string(StatusActive) && raw[0] != string(StatusCancelled)) {
			return "", invalidFilter("status must be active or cancelled.")
		}
		status = Status(raw[0])
	}
	return status, nil
}

type ReviewInputRequest struct {
	Rating        int    `json:"rating"`
	Advantages    string `json:"advantages"`
	Disadvantages string `json:"disadvantages"`
	Wishes        string `json:"wishes"`
}

func invalidFilter(message string) error {
	return events.NewAPIError(http.StatusBadRequest, "invalid_request", strings.TrimSpace(message), nil)
}
