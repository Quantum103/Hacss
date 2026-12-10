package administration

import (
	"net/http"

	"github.com/Quantum103/Hacss/backend/internal/auth"
	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/go-chi/chi/v5"
)

type Handler struct {
	service *Service
}

func NewHandler(service *Service) (*Handler, error) {
	if service == nil {
		return nil, events.NewAPIError(http.StatusInternalServerError, "internal_error", "Administration service is required.", nil)
	}
	return &Handler{service: service}, nil
}

func (h *Handler) MountRoutes(r chi.Router, authHandler *auth.Handler) {
	r.Get("/groups", h.listPublicGroups) // Legacy endpoint retained for existing clients.
	r.Get("/curators", h.listPublicCurators)
	if authHandler == nil {
		return
	}
	r.Group(func(protected chi.Router) {
		protected.Use(authHandler.Authentication)
		protected.Use(authHandler.RequireRoles(auth.RoleAdmin))
		protected.Get("/admin/attendance", h.getAttendanceDashboard)
		protected.Get("/admin/organizations", h.listOrganizations)
		protected.Post("/admin/organizations", authHandler.RequireCSRF(http.HandlerFunc(h.createOrganization)).ServeHTTP)
		protected.Patch("/admin/organizations/{organizationID}", authHandler.RequireCSRF(http.HandlerFunc(h.updateOrganization)).ServeHTTP)
		protected.Get("/admin/groups", h.listGroups)
		protected.Post("/admin/groups", authHandler.RequireCSRF(http.HandlerFunc(h.createGroup)).ServeHTTP)
		protected.Patch("/admin/groups/{groupID}", authHandler.RequireCSRF(http.HandlerFunc(h.updateGroup)).ServeHTTP)
		protected.Get("/admin/curators", h.listCurators)
		protected.Post("/admin/curators", authHandler.RequireCSRF(http.HandlerFunc(h.createCurator)).ServeHTTP)
		protected.Put("/admin/groups/{groupID}/curator", authHandler.RequireCSRF(http.HandlerFunc(h.assignCurator)).ServeHTTP)
		protected.Delete("/admin/groups/{groupID}/curator", authHandler.RequireCSRF(http.HandlerFunc(h.removeCurator)).ServeHTTP)
		protected.Get("/admin/organizers", h.listOrganizers)
		protected.Put("/admin/organizers/{organizerID}/organization", authHandler.RequireCSRF(http.HandlerFunc(h.assignOrganizerOrganization)).ServeHTTP)
		protected.Get("/admin/organizer-invites", h.listOrganizerInvites)
		protected.Post("/admin/organizer-invites", authHandler.RequireCSRF(http.HandlerFunc(h.createOrganizerInvite)).ServeHTTP)
		protected.Delete("/admin/organizer-invites/{inviteID}", authHandler.RequireCSRF(http.HandlerFunc(h.revokeOrganizerInvite)).ServeHTTP)
	})
}

func (h *Handler) listPublicGroups(w http.ResponseWriter, r *http.Request) {
	items, err := h.service.ListPublicGroups(r.Context())
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	events.WriteJSON(w, http.StatusOK, map[string]any{"data": items})
}

func (h *Handler) listPublicCurators(w http.ResponseWriter, r *http.Request) {
	items, err := h.service.ListPublicCurators(r.Context())
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	events.WriteJSON(w, http.StatusOK, map[string]any{"data": items})
}

func (h *Handler) getAttendanceDashboard(w http.ResponseWriter, r *http.Request) {
	actorID, ok := adminID(w, r)
	if !ok {
		return
	}
	filter, err := events.ParseAnalyticsFilter(r, true)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	dashboard, err := h.service.GetAttendanceDashboard(r.Context(), actorID, filter)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Pragma", "no-cache")
	events.WriteJSON(w, http.StatusOK, map[string]any{"data": dashboard})
}

func (h *Handler) listOrganizations(w http.ResponseWriter, r *http.Request) {
	actorID, ok := adminID(w, r)
	if !ok {
		return
	}
	items, err := h.service.ListOrganizations(r.Context(), actorID)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	events.WriteJSON(w, http.StatusOK, map[string]any{"data": items})
}

func (h *Handler) createOrganization(w http.ResponseWriter, r *http.Request) {
	actorID, ok := adminID(w, r)
	if !ok {
		return
	}
	var body nameRequest
	if err := events.DecodeJSON(w, r, &body); err != nil {
		events.WriteError(w, r, err)
		return
	}
	item, err := h.service.CreateOrganization(r.Context(), actorID, body.Name)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	events.WriteJSON(w, http.StatusCreated, map[string]any{"data": item})
}

func (h *Handler) updateOrganization(w http.ResponseWriter, r *http.Request) {
	actorID, ok := adminID(w, r)
	if !ok {
		return
	}
	organizationID := chi.URLParam(r, "organizationID")
	if !events.IsUUID(organizationID) {
		events.WriteError(w, r, events.NewAPIError(http.StatusBadRequest, "invalid_request", "organizationID must be a valid UUID.", nil))
		return
	}
	var body nameRequest
	if err := events.DecodeJSON(w, r, &body); err != nil {
		events.WriteError(w, r, err)
		return
	}
	item, err := h.service.UpdateOrganization(r.Context(), actorID, organizationID, body.Name)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	events.WriteJSON(w, http.StatusOK, map[string]any{"data": item})
}

func (h *Handler) listGroups(w http.ResponseWriter, r *http.Request) {
	actorID, ok := adminID(w, r)
	if !ok {
		return
	}
	items, err := h.service.ListGroups(r.Context(), actorID)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	events.WriteJSON(w, http.StatusOK, map[string]any{"data": items})
}

func (h *Handler) createGroup(w http.ResponseWriter, r *http.Request) {
	actorID, ok := adminID(w, r)
	if !ok {
		return
	}
	var body nameRequest
	if err := events.DecodeJSON(w, r, &body); err != nil {
		events.WriteError(w, r, err)
		return
	}
	item, err := h.service.CreateGroup(r.Context(), actorID, body.Name)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	events.WriteJSON(w, http.StatusCreated, map[string]any{"data": item})
}

func (h *Handler) updateGroup(w http.ResponseWriter, r *http.Request) {
	actorID, ok := adminID(w, r)
	if !ok {
		return
	}
	groupID := chi.URLParam(r, "groupID")
	if !events.IsUUID(groupID) {
		events.WriteError(w, r, events.NewAPIError(http.StatusBadRequest, "invalid_request", "groupID must be a valid UUID.", nil))
		return
	}
	var body nameRequest
	if err := events.DecodeJSON(w, r, &body); err != nil {
		events.WriteError(w, r, err)
		return
	}
	item, err := h.service.UpdateGroup(r.Context(), actorID, groupID, body.Name)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	events.WriteJSON(w, http.StatusOK, map[string]any{"data": item})
}

func (h *Handler) createCurator(w http.ResponseWriter, r *http.Request) {
	actorID, ok := adminID(w, r)
	if !ok {
		return
	}
	var body createCuratorRequest
	if err := events.DecodeJSON(w, r, &body); err != nil {
		events.WriteError(w, r, err)
		return
	}
	item, err := h.service.CreateCurator(r.Context(), actorID, body.FullName, body.GroupName, body.Password)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Pragma", "no-cache")
	events.WriteJSON(w, http.StatusCreated, map[string]any{"data": item})
}

func (h *Handler) listCurators(w http.ResponseWriter, r *http.Request) {
	actorID, ok := adminID(w, r)
	if !ok {
		return
	}
	items, err := h.service.ListCurators(r.Context(), actorID)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	events.WriteJSON(w, http.StatusOK, map[string]any{"data": items})
}

func (h *Handler) assignCurator(w http.ResponseWriter, r *http.Request) {
	actorID, ok := adminID(w, r)
	if !ok {
		return
	}
	groupID := chi.URLParam(r, "groupID")
	if !events.IsUUID(groupID) {
		events.WriteError(w, r, events.NewAPIError(http.StatusBadRequest, "invalid_request", "groupID must be a valid UUID.", nil))
		return
	}
	var body curatorRequest
	if err := events.DecodeJSON(w, r, &body); err != nil {
		events.WriteError(w, r, err)
		return
	}
	if !events.IsUUID(body.CuratorID) {
		events.WriteError(w, r, events.NewAPIError(http.StatusBadRequest, "invalid_request", "curatorId must be a valid UUID.", nil))
		return
	}
	item, err := h.service.AssignCurator(r.Context(), actorID, groupID, body.CuratorID)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	events.WriteJSON(w, http.StatusOK, map[string]any{"data": item})
}

func (h *Handler) removeCurator(w http.ResponseWriter, r *http.Request) {
	actorID, ok := adminID(w, r)
	if !ok {
		return
	}
	groupID := chi.URLParam(r, "groupID")
	if !events.IsUUID(groupID) {
		events.WriteError(w, r, events.NewAPIError(http.StatusBadRequest, "invalid_request", "groupID must be a valid UUID.", nil))
		return
	}
	if err := h.service.RemoveCurator(r.Context(), actorID, groupID); err != nil {
		events.WriteError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) listOrganizers(w http.ResponseWriter, r *http.Request) {
	actorID, ok := adminID(w, r)
	if !ok {
		return
	}
	items, err := h.service.ListOrganizers(r.Context(), actorID)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	events.WriteJSON(w, http.StatusOK, map[string]any{"data": items})
}

func (h *Handler) assignOrganizerOrganization(w http.ResponseWriter, r *http.Request) {
	actorID, ok := adminID(w, r)
	if !ok {
		return
	}
	organizerID := chi.URLParam(r, "organizerID")
	if !events.IsUUID(organizerID) {
		events.WriteError(w, r, events.NewAPIError(http.StatusBadRequest, "invalid_request", "organizerID must be a valid UUID.", nil))
		return
	}
	var body organizationAssignmentRequest
	if err := events.DecodeJSON(w, r, &body); err != nil {
		events.WriteError(w, r, err)
		return
	}
	if !events.IsUUID(body.OrganizationID) {
		events.WriteError(w, r, events.NewAPIError(http.StatusBadRequest, "invalid_request", "organizationId must be a valid UUID.", nil))
		return
	}
	item, err := h.service.AssignOrganizerOrganization(r.Context(), actorID, organizerID, body.OrganizationID)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	events.WriteJSON(w, http.StatusOK, map[string]any{"data": item})
}

func adminID(w http.ResponseWriter, r *http.Request) (string, bool) {
	principal, ok := auth.PrincipalFromContext(r.Context())
	if !ok || principal.ID == "" {
		events.WriteError(w, r, events.NewAPIError(http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil))
		return "", false
	}
	return principal.ID, true
}

type nameRequest struct {
	Name string `json:"name"`
}

type curatorRequest struct {
	CuratorID string `json:"curatorId"`
}

type createCuratorRequest struct {
	FullName  string `json:"fullName"`
	GroupName string `json:"groupName"`
	Password  string `json:"password"`
}

type organizationAssignmentRequest struct {
	OrganizationID string `json:"organizationId"`
}

type createOrganizerInviteRequest struct {
	OrganizationID string `json:"organizationId"`
	ExpiresInHours int    `json:"expiresInHours"`
}

func (h *Handler) createOrganizerInvite(w http.ResponseWriter, r *http.Request) {
	actorID, ok := adminID(w, r)
	if !ok {
		return
	}
	var body createOrganizerInviteRequest
	if err := events.DecodeJSON(w, r, &body); err != nil {
		events.WriteError(w, r, err)
		return
	}
	if !events.IsUUID(body.OrganizationID) {
		events.WriteError(w, r, events.NewAPIError(http.StatusBadRequest, "invalid_request", "organizationId must be a valid UUID.", nil))
		return
	}
	created, err := h.service.CreateOrganizerInvite(r.Context(), actorID, body.OrganizationID, body.ExpiresInHours)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Pragma", "no-cache")
	events.WriteJSON(w, http.StatusCreated, map[string]any{"data": created})
}

func (h *Handler) listOrganizerInvites(w http.ResponseWriter, r *http.Request) {
	actorID, ok := adminID(w, r)
	if !ok {
		return
	}
	items, err := h.service.ListOrganizerInvites(r.Context(), actorID)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	events.WriteJSON(w, http.StatusOK, map[string]any{"data": items})
}

func (h *Handler) revokeOrganizerInvite(w http.ResponseWriter, r *http.Request) {
	actorID, ok := adminID(w, r)
	if !ok {
		return
	}
	inviteID := chi.URLParam(r, "inviteID")
	if !events.IsUUID(inviteID) {
		events.WriteError(w, r, events.NewAPIError(http.StatusBadRequest, "invalid_request", "inviteID must be a valid UUID.", nil))
		return
	}
	if err := h.service.RevokeOrganizerInvite(r.Context(), actorID, inviteID); err != nil {
		events.WriteError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
