package moderation

import (
	"bytes"
	"encoding/json"
	"io"
	"fmt"
	"net/http"
	"mime"
	"strconv"

	"github.com/Quantum103/Hacss/backend/internal/auth"
	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/go-chi/chi/v5"
)

type Handler struct {
	service *Service
}

func NewHandler(service *Service) (*Handler, error) {
	if service == nil {
		return nil, fmt.Errorf("moderation service is required")
	}
	return &Handler{service: service}, nil
}

func (h *Handler) MountRoutes(r chi.Router, authHandler *auth.Handler) {
	if authHandler == nil {
		return
	}
	r.Group(func(protected chi.Router) {
		protected.Use(authHandler.Authentication)
		protected.Use(authHandler.RequireRoles(auth.RoleAdmin))
		protected.Get("/admin/events", h.listEvents)
		protected.Get("/admin/events/{eventID}", h.getEvent)
		protected.Post("/admin/events/{eventID}/approve", authHandler.RequireCSRF(http.HandlerFunc(h.approve)).ServeHTTP)
		protected.Post("/admin/events/{eventID}/reject", authHandler.RequireCSRF(http.HandlerFunc(h.reject)).ServeHTTP)
		protected.Get("/admin/events/{eventID}/moderation-logs", h.listLogs)
	})
}

func (h *Handler) listEvents(w http.ResponseWriter, r *http.Request) {
	filter, err := events.ParseFilter(r, events.ScopeAdmin)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	items, total, err := h.service.ListEvents(r.Context(), filter)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	totalPages := 0
	if total > 0 {
		totalPages = (total + filter.PageSize - 1) / filter.PageSize
	}
	events.WriteJSON(w, http.StatusOK, map[string]any{
		"data": items,
		"pagination": events.Pagination{Page: filter.Page, PageSize: filter.PageSize, TotalItems: total, TotalPages: totalPages},
	})
}

func (h *Handler) getEvent(w http.ResponseWriter, r *http.Request) {
	eventID, err := parseEventID(r)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	item, err := h.service.GetEvent(r.Context(), eventID)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	events.WriteJSON(w, http.StatusOK, map[string]any{"data": item})
}

func (h *Handler) approve(w http.ResponseWriter, r *http.Request) {
	eventID, err := parseEventID(r)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	principal, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		events.WriteError(w, r, events.NewAPIError(http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil))
		return
	}
	var body struct {
		Comment string `json:"comment"`
	}
	if r.ContentLength != 0 {
		if err := decodeOptionalJSON(w, r, &body); err != nil {
			events.WriteError(w, r, err)
			return
		}
	}
	item, err := h.service.Approve(r.Context(), eventID, principal.ID, body.Comment)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	events.WriteJSON(w, http.StatusOK, map[string]any{"data": item})
}

func (h *Handler) reject(w http.ResponseWriter, r *http.Request) {
	eventID, err := parseEventID(r)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	principal, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		events.WriteError(w, r, events.NewAPIError(http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil))
		return
	}
	var body struct {
		Reason string `json:"reason"`
	}
	if err := events.DecodeJSON(w, r, &body); err != nil {
		events.WriteError(w, r, err)
		return
	}
	item, err := h.service.Reject(r.Context(), eventID, principal.ID, body.Reason)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	events.WriteJSON(w, http.StatusOK, map[string]any{"data": item})
}

func (h *Handler) listLogs(w http.ResponseWriter, r *http.Request) {
	eventID, err := parseEventID(r)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	filter, err := parseLogFilter(r)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	items, total, err := h.service.ListLogs(r.Context(), eventID, filter)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	totalPages := 0
	if total > 0 {
		totalPages = (total + filter.PageSize - 1) / filter.PageSize
	}
	events.WriteJSON(w, http.StatusOK, map[string]any{
		"data": items,
		"pagination": Pagination{Page: filter.Page, PageSize: filter.PageSize, TotalItems: total, TotalPages: totalPages},
	})
}

func parseEventID(r *http.Request) (string, error) {
	id := chi.URLParam(r, "eventID")
	if !events.IsUUID(id) {
		return "", events.NewAPIError(http.StatusBadRequest, "invalid_request", "eventID must be a valid UUID.", nil)
	}
	return id, nil
}

func parseLogFilter(r *http.Request) (LogFilter, error) {
	values := r.URL.Query()
	filter := LogFilter{Page: 1, PageSize: 20, Order: "asc"}
	if raw := values.Get("page"); raw != "" {
		value, err := strconv.Atoi(raw)
		if err != nil || value < 1 || value > 2147483647 {
			return LogFilter{}, events.NewAPIError(http.StatusBadRequest, "invalid_request", "page must be a positive integer.", nil)
		}
		filter.Page = value
	}
	if raw := values.Get("pageSize"); raw != "" {
		value, err := strconv.Atoi(raw)
		if err != nil || value < 1 || value > 100 {
			return LogFilter{}, events.NewAPIError(http.StatusBadRequest, "invalid_request", "pageSize must be between 1 and 100.", nil)
		}
		filter.PageSize = value
	}
	if raw := values.Get("sort"); raw != "" && raw != "createdAt" {
		return LogFilter{}, events.NewAPIError(http.StatusBadRequest, "invalid_request", "sort must be createdAt.", nil)
	}
	if raw := values.Get("order"); raw != "" {
		if raw != "asc" && raw != "desc" {
			return LogFilter{}, events.NewAPIError(http.StatusBadRequest, "invalid_request", "order must be asc or desc.", nil)
		}
		filter.Order = raw
	}
	return filter, nil
}

func decodeOptionalJSON(w http.ResponseWriter, r *http.Request, target any) error {
	if r.Body == nil {
		return nil
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
	if err != nil {
		return events.NewAPIError(http.StatusBadRequest, "invalid_request", "Request body is invalid or too large.", nil)
	}
	if len(data) == 0 {
		return nil
	}
	mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || mediaType != "application/json" {
		return events.NewAPIError(http.StatusBadRequest, "invalid_request", "Content-Type must be application/json.", nil)
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		return events.NewAPIError(http.StatusBadRequest, "invalid_request", "Request body must contain valid JSON with supported fields.", nil)
	}
	var trailing any
	if err := decoder.Decode(&trailing); err != io.EOF {
		return events.NewAPIError(http.StatusBadRequest, "invalid_request", "Request body must contain exactly one JSON value.", nil)
	}
	return nil
}
