package auth

import (
	"context"
	"errors"
	"net/http"
	"strings"
)

type contextKey uint8

const principalContextKey contextKey = 1

func PrincipalFromContext(ctx context.Context) (Principal, bool) {
	principal, ok := ctx.Value(principalContextKey).(Principal)
	return principal, ok
}

func (h *Handler) Authentication(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cookie, err := r.Cookie(h.cookieName)
		if err != nil || cookie.Value == "" {
			if err == nil {
				h.clearSessionCookie(w)
			}
			writeAuthError(w, r, http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil)
			return
		}
		principal, err := h.service.Authenticate(r.Context(), cookie.Value)
		if errors.Is(err, ErrInvalidSession) {
			h.clearSessionCookie(w)
			writeAuthError(w, r, http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil)
			return
		}
		if err != nil {
			writeAuthError(w, r, http.StatusInternalServerError, "internal_error", "An unexpected error occurred.", nil)
			return
		}
		ctx := context.WithValue(r.Context(), principalContextKey, principal)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func (h *Handler) RequireRoles(roles ...Role) func(http.Handler) http.Handler {
	allowed := make(map[Role]struct{}, len(roles))
	for _, role := range roles {
		allowed[role] = struct{}{}
	}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			principal, ok := PrincipalFromContext(r.Context())
			if !ok {
				writeAuthError(w, r, http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil)
				return
			}
			if _, ok := allowed[principal.Role]; !ok {
				writeAuthError(w, r, http.StatusForbidden, "forbidden", "You do not have permission to perform this action.", nil)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// RequireAssignedOrganization prevents coordinator accounts without an administrator-assigned
// organization from using coordinator event operations. It does not grant access to
// other coordinators' events; the event repositories still enforce organizer_id ownership.
func (h *Handler) RequireAssignedOrganization(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		principal, ok := PrincipalFromContext(r.Context())
		if !ok {
			writeAuthError(w, r, http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil)
			return
		}
		if principal.OrganizationID == nil || strings.TrimSpace(*principal.OrganizationID) == "" {
			writeAuthError(w, r, http.StatusForbidden, "organization_required", "An administrator-assigned organization is required for coordinator operations.", nil)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (h *Handler) RequireCSRF(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !h.originAllowed(r) {
			writeAuthError(w, r, http.StatusForbidden, "csrf_failed", "The request origin is not allowed.", nil)
			return
		}
		principal, ok := PrincipalFromContext(r.Context())
		if !ok {
			writeAuthError(w, r, http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil)
			return
		}
		valid, err := h.service.ValidateCSRF(r.Context(), principal.SessionID, r.Header.Get("X-CSRF-Token"))
		if errors.Is(err, ErrInvalidSession) {
			writeAuthError(w, r, http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil)
			return
		}
		if err != nil {
			writeAuthError(w, r, http.StatusInternalServerError, "internal_error", "An unexpected error occurred.", nil)
			return
		}
		if !valid {
			writeAuthError(w, r, http.StatusForbidden, "csrf_failed", "CSRF token is missing or invalid.", nil)
			return
		}
		next.ServeHTTP(w, r)
	})
}
