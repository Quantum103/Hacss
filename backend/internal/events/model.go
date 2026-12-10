package events

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"time"

	"github.com/go-chi/chi/v5/middleware"
)

type Status string

const (
	StatusDraft    Status = "draft"
	StatusPending  Status = "pending"
	StatusApproved Status = "approved"
	StatusRejected Status = "rejected"
	// StatusCompleted is a public presentation status; moderation keeps "approved".
	StatusCompleted Status = "completed"
)

type Category string

const (
	CategoryEducational Category = "educational"
	CategorySports      Category = "sports"
	CategoryCultural    Category = "cultural"
	CategoryCareer      Category = "career"
)

type Scope uint8

const (
	ScopePublic Scope = iota + 1
	ScopeOrganizer
	ScopeAdmin
)

type Event struct {
	ID          string    `json:"id"`
	Title       string    `json:"title"`
	Description string    `json:"description"`
	Category    Category  `json:"category"`
	Location    string    `json:"location"`
	PosterKey   string    `json:"posterKey"`
	StartsAt    time.Time `json:"startsAt"`
	EndsAt      time.Time `json:"endsAt"`
	Capacity    *int      `json:"capacity"`
	Status      Status    `json:"status"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

type Pagination struct {
	Page       int `json:"page"`
	PageSize   int `json:"pageSize"`
	TotalItems int `json:"totalItems"`
	TotalPages int `json:"totalPages"`
}

type EventPage struct {
	Data       []Event    `json:"data"`
	Pagination Pagination `json:"pagination"`
}

type Filter struct {
	Page     int
	PageSize int
	Query    string
	Scope    string
	Category string
	DateFrom *time.Time
	DateTo   *time.Time
	Status   string
	Sort     string
	Order    string
}

type CreateInput struct {
	Publish     bool
	Title       string
	Description string
	Category    Category
	Location    string
	PosterKey   string
	StartsAt    time.Time
	EndsAt      time.Time
	Capacity    *int
}

type Patch struct {
	Title       *string
	Description *string
	Category    *Category
	Location    *string
	PosterKey   *string
	StartsAt    *time.Time
	EndsAt      *time.Time
	CapacitySet bool
	Capacity    *int
}

// AnalyticsFilter is shared by administrator and curator dashboards. GroupID is
// accepted only by administrator requests; curator group scope is server-derived.
type AnalyticsFilter struct {
	DateFrom *time.Time
	DateTo   *time.Time
	Category string
	GroupID  string
}

type APIError struct {
	Status  int
	Code    string
	Message string
	Details map[string]any
}

func (e *APIError) Error() string {
	return fmt.Sprintf("%s: %s", e.Code, e.Message)
}

var (
	ErrNotFound = errors.New("event not found")
	ErrConflict = errors.New("event transition conflict")
	uuidPattern = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)
)

func IsUUID(value string) bool {
	return uuidPattern.MatchString(value)
}

func NewAPIError(status int, code, message string, details map[string]any) *APIError {
	return &APIError{Status: status, Code: code, Message: message, Details: details}
}

func ValidationError(fields map[string]string) *APIError {
	return NewAPIError(http.StatusUnprocessableEntity, "validation_error", "Request validation failed.", map[string]any{"fields": fields})
}

func WriteError(w http.ResponseWriter, r *http.Request, err error) {
	var apiErr *APIError
	if errors.As(err, &apiErr) {
		payload := map[string]any{
			"code":      apiErr.Code,
			"message":   apiErr.Message,
			"requestId": middleware.GetReqID(r.Context()),
		}
		if apiErr.Details != nil {
			payload["details"] = apiErr.Details
		}
		WriteJSON(w, apiErr.Status, map[string]any{"error": payload})
		return
	}
	WriteJSON(w, http.StatusInternalServerError, map[string]any{"error": map[string]any{
		"code":      "internal_error",
		"message":   "An unexpected error occurred.",
		"requestId": middleware.GetReqID(r.Context()),
	}})
}

func WriteJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}
