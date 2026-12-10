package events

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Quantum103/Hacss/backend/internal/auth"
	"github.com/go-chi/chi/v5"
)

type Handler struct {
	service *Service
}

func NewHandler(service *Service) (*Handler, error) {
	if service == nil {
		return nil, fmt.Errorf("events service is required")
	}
	return &Handler{service: service}, nil
}

func (h *Handler) MountRoutes(r chi.Router, authHandler *auth.Handler) {
	r.Get("/events", h.publicList)
	r.Get("/events/{eventID}", h.publicGet)
	if authHandler == nil {
		return
	}
	r.Group(func(admin chi.Router) {
		admin.Use(authHandler.Authentication)
		admin.Use(authHandler.RequireRoles(auth.RoleAdmin))
		admin.Post("/admin/events", authHandler.RequireCSRF(http.HandlerFunc(h.create)).ServeHTTP)
	})
	r.Group(func(protected chi.Router) {
		protected.Use(authHandler.Authentication)
		protected.Use(authHandler.RequireRoles(auth.RoleOrganizer))
		protected.Use(authHandler.RequireAssignedOrganization)
		protected.Get("/organizer/events", h.organizerList)
		protected.Post("/organizer/events", authHandler.RequireCSRF(http.HandlerFunc(h.create)).ServeHTTP)
		protected.Get("/organizer/events/{eventID}", h.organizerGet)
		protected.Patch("/organizer/events/{eventID}", authHandler.RequireCSRF(http.HandlerFunc(h.organizerUpdate)).ServeHTTP)
		protected.Post("/organizer/events/{eventID}/submit", authHandler.RequireCSRF(http.HandlerFunc(h.organizerSubmit)).ServeHTTP)
	})
}

func (h *Handler) publicList(w http.ResponseWriter, r *http.Request) {
	filter, err := ParseFilter(r, ScopePublic)
	if err != nil {
		WriteError(w, r, err)
		return
	}
	result, total, err := h.service.ListPublic(r.Context(), filter)
	if err != nil {
		WriteError(w, r, err)
		return
	}
	writePage(w, http.StatusOK, result, filter, total)
}

func (h *Handler) publicGet(w http.ResponseWriter, r *http.Request) {
	eventID, err := eventIDFromRequest(r)
	if err != nil {
		WriteError(w, r, err)
		return
	}
	result, err := h.service.GetPublic(r.Context(), eventID)
	if err != nil {
		WriteError(w, r, err)
		return
	}
	writeData(w, http.StatusOK, result)
}

func (h *Handler) organizerList(w http.ResponseWriter, r *http.Request) {
	principal, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		WriteError(w, r, NewAPIError(http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil))
		return
	}
	filter, err := ParseFilter(r, ScopeOrganizer)
	if err != nil {
		WriteError(w, r, err)
		return
	}
	result, total, err := h.service.ListOrganizer(r.Context(), principal.ID, filter)
	if err != nil {
		WriteError(w, r, err)
		return
	}
	writePage(w, http.StatusOK, result, filter, total)
}

func (h *Handler) create(w http.ResponseWriter, r *http.Request) {
	principal, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		WriteError(w, r, NewAPIError(http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil))
		return
	}
	var body CreateEventRequest
	if err := DecodeJSON(w, r, &body); err != nil {
		WriteError(w, r, err)
		return
	}
	startsAt, startsErr := ParseTimestamp(body.StartsAt)
	endsAt, endsErr := ParseTimestamp(body.EndsAt)
	if startsErr != nil || endsErr != nil {
		fields := make(map[string]string)
		if strings.TrimSpace(body.StartsAt) == "" || startsErr != nil {
			fields["startsAt"] = "A valid RFC3339 timestamp with offset is required."
		}
		if strings.TrimSpace(body.EndsAt) == "" || endsErr != nil {
			fields["endsAt"] = "A valid RFC3339 timestamp with offset is required."
		}
		WriteError(w, r, ValidationError(fields))
		return
	}
	result, err := h.service.Create(r.Context(), principal.ID, CreateInput{
		Publish: principal.Role == auth.RoleAdmin,
		Title:   body.Title, Description: body.Description, Category: Category(body.Category),
		Location: body.Location, PosterKey: body.PosterKey, StartsAt: startsAt, EndsAt: endsAt, Capacity: body.Capacity,
	})
	if err != nil {
		WriteError(w, r, err)
		return
	}
	writeData(w, http.StatusCreated, result)
}

func (h *Handler) organizerGet(w http.ResponseWriter, r *http.Request) {
	principal, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		WriteError(w, r, NewAPIError(http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil))
		return
	}
	eventID, err := eventIDFromRequest(r)
	if err != nil {
		WriteError(w, r, err)
		return
	}
	result, err := h.service.GetOrganizer(r.Context(), principal.ID, eventID)
	if err != nil {
		WriteError(w, r, err)
		return
	}
	writeData(w, http.StatusOK, result)
}

func (h *Handler) organizerUpdate(w http.ResponseWriter, r *http.Request) {
	principal, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		WriteError(w, r, NewAPIError(http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil))
		return
	}
	eventID, err := eventIDFromRequest(r)
	if err != nil {
		WriteError(w, r, err)
		return
	}
	patch, err := DecodePatch(w, r)
	if err != nil {
		WriteError(w, r, err)
		return
	}
	result, err := h.service.Update(r.Context(), principal.ID, eventID, patch)
	if err != nil {
		WriteError(w, r, err)
		return
	}
	writeData(w, http.StatusOK, result)
}

func (h *Handler) organizerSubmit(w http.ResponseWriter, r *http.Request) {
	principal, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		WriteError(w, r, NewAPIError(http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil))
		return
	}
	eventID, err := eventIDFromRequest(r)
	if err != nil {
		WriteError(w, r, err)
		return
	}
	result, err := h.service.Submit(r.Context(), principal.ID, eventID)
	if err != nil {
		WriteError(w, r, err)
		return
	}
	writeData(w, http.StatusOK, result)
}

func ParseFilter(r *http.Request, scope Scope) (Filter, error) {
	values := r.URL.Query()
	filter := Filter{Page: 1, PageSize: 20, Order: "asc", Scope: "upcoming"}
	if scope == ScopePublic {
		filter.Sort = "startsAt"
	} else if scope == ScopeAdmin {
		filter.Sort = "createdAt"
	} else {
		filter.Sort = "createdAt"
		filter.Order = "desc"
	}

	if raw := values.Get("page"); raw != "" {
		value, err := strconv.Atoi(raw)
		if err != nil || value < 1 || value > 2147483647 {
			return Filter{}, invalidQuery("page must be a positive integer.")
		}
		filter.Page = value
	}
	if raw := values.Get("pageSize"); raw != "" {
		value, err := strconv.Atoi(raw)
		if err != nil || value < 1 || value > 100 {
			return Filter{}, invalidQuery("pageSize must be an integer between 1 and 100.")
		}
		filter.PageSize = value
	}
	if raw, exists := values["scope"]; exists {
		if scope != ScopePublic || len(raw) != 1 || (raw[0] != "upcoming" && raw[0] != "past") {
			return Filter{}, invalidQuery("scope must be upcoming or past and is supported only by the public event list.")
		}
		filter.Scope = raw[0]
	}
	if raw, exists := values["category"]; exists {
		if len(raw) != 1 || !validCategory(Category(raw[0])) {
			return Filter{}, invalidQuery("category is invalid.")
		}
		filter.Category = raw[0]
	}
	if raw, exists := values["dateFrom"]; exists {
		if len(raw) != 1 {
			return Filter{}, invalidQuery("dateFrom must be supplied once.")
		}
		value, err := ParseTimestamp(raw[0])
		if err != nil {
			return Filter{}, invalidQuery("dateFrom must be an RFC3339 timestamp with offset.")
		}
		filter.DateFrom = &value
	}
	if raw, exists := values["dateTo"]; exists {
		if len(raw) != 1 {
			return Filter{}, invalidQuery("dateTo must be supplied once.")
		}
		value, err := ParseTimestamp(raw[0])
		if err != nil {
			return Filter{}, invalidQuery("dateTo must be an RFC3339 timestamp with offset.")
		}
		filter.DateTo = &value
	}
	if filter.DateFrom != nil && filter.DateTo != nil && filter.DateFrom.After(*filter.DateTo) {
		return Filter{}, invalidQuery("dateFrom must not be later than dateTo.")
	}
	if raw, exists := values["q"]; exists {
		if scope != ScopePublic || len(raw) != 1 {
			return Filter{}, invalidQuery("q is supported only by the public event list.")
		}
		filter.Query = strings.TrimSpace(raw[0])
		if utf8.RuneCountInString(filter.Query) > 120 {
			return Filter{}, invalidQuery("q must contain at most 120 characters.")
		}
	}
	if raw, exists := values["status"]; exists {
		if scope == ScopePublic || len(raw) != 1 || !validStatus(Status(raw[0])) {
			return Filter{}, invalidQuery("status is not supported or invalid.")
		}
		filter.Status = raw[0]
	}
	if scope == ScopeAdmin && filter.Status == "" {
		filter.Status = string(StatusPending)
	}
	if raw := values.Get("sort"); raw != "" {
		filter.Sort = raw
	}
	if raw := values.Get("order"); raw != "" {
		filter.Order = raw
	}
	if filter.Order != "asc" && filter.Order != "desc" {
		return Filter{}, invalidQuery("order must be asc or desc.")
	}
	allowedSort := map[string]bool{"createdAt": true, "startsAt": true, "updatedAt": true}
	if scope == ScopePublic {
		allowedSort = map[string]bool{"startsAt": true, "createdAt": true}
	}
	if !allowedSort[filter.Sort] {
		return Filter{}, invalidQuery("sort is not supported.")
	}
	return filter, nil
}

// ParseAnalyticsFilter validates date/category filters and limits group selection
// to the administrator dashboard. Curator group scope is server-side only.
func ParseAnalyticsFilter(r *http.Request, allowGroup bool) (AnalyticsFilter, error) {
	values := r.URL.Query()
	filter := AnalyticsFilter{}
	parseDate := func(key string) (*time.Time, error) {
		raw, exists := values[key]
		if !exists {
			return nil, nil
		}
		if len(raw) != 1 {
			return nil, invalidQuery(key + " must be supplied once.")
		}
		value, err := ParseTimestamp(raw[0])
		if err != nil {
			return nil, invalidQuery(key + " must be an RFC3339 timestamp with offset.")
		}
		return &value, nil
	}
	var err error
	filter.DateFrom, err = parseDate("dateFrom")
	if err != nil {
		return AnalyticsFilter{}, err
	}
	filter.DateTo, err = parseDate("dateTo")
	if err != nil {
		return AnalyticsFilter{}, err
	}
	if filter.DateFrom != nil && filter.DateTo != nil && filter.DateFrom.After(*filter.DateTo) {
		return AnalyticsFilter{}, invalidQuery("dateFrom must not be later than dateTo.")
	}
	if raw, exists := values["category"]; exists {
		if len(raw) != 1 || !validCategory(Category(raw[0])) {
			return AnalyticsFilter{}, invalidQuery("category is invalid.")
		}
		filter.Category = raw[0]
	}
	if raw, exists := values["groupId"]; exists && allowGroup {
		if !allowGroup || len(raw) != 1 || !IsUUID(raw[0]) {
			return AnalyticsFilter{}, invalidQuery("groupId is supported only by the administrator dashboard and must be a UUID.")
		}
		filter.GroupID = raw[0]
	}
	return filter, nil
}

func validStatus(status Status) bool {
	switch status {
	case StatusDraft, StatusPending, StatusApproved, StatusRejected:
		return true
	default:
		return false
	}
}

func invalidQuery(message string) error {
	return NewAPIError(http.StatusBadRequest, "invalid_request", message, nil)
}

func eventIDFromRequest(r *http.Request) (string, error) {
	id := chi.URLParam(r, "eventID")
	if !IsUUID(id) {
		return "", NewAPIError(http.StatusBadRequest, "invalid_request", "eventID must be a valid UUID.", nil)
	}
	return id, nil
}

func writeData(w http.ResponseWriter, status int, value any) {
	WriteJSON(w, status, map[string]any{"data": value})
}

func writePage(w http.ResponseWriter, status int, result []Event, filter Filter, total int) {
	totalPages := 0
	if total > 0 {
		totalPages = (total + filter.PageSize - 1) / filter.PageSize
	}
	WriteJSON(w, status, map[string]any{
		"data":       result,
		"pagination": Pagination{Page: filter.Page, PageSize: filter.PageSize, TotalItems: total, TotalPages: totalPages},
	})
}

func ParseRFC3339Query(value string) (time.Time, error) {
	return time.Parse(time.RFC3339Nano, strings.TrimSpace(value))
}
