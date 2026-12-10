package studentdetails

import (
	"net/http"
	"time"

	"github.com/Quantum103/Hacss/backend/internal/auth"
	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Handler struct {
	pool *pgxpool.Pool
}

func NewHandler(pool *pgxpool.Pool) (*Handler, error) {
	if pool == nil {
		return nil, events.NewAPIError(http.StatusInternalServerError, "internal_error", "Student details database is required.", nil)
	}
	return &Handler{pool: pool}, nil
}

func (h *Handler) MountRoutes(r chi.Router, authHandler *auth.Handler) {
	if authHandler == nil {
		return
	}
	r.Group(func(protected chi.Router) {
		protected.Use(authHandler.Authentication)
		protected.Use(authHandler.RequireRoles(auth.RoleAdmin))
		protected.Get("/admin/groups/{groupID}/students/{studentID}", h.getAdminStudent)
	})
	r.Group(func(protected chi.Router) {
		protected.Use(authHandler.Authentication)
		protected.Use(authHandler.RequireRoles(auth.RoleCurator))
		protected.Get("/curator/groups/{groupID}/students/{studentID}", h.getCuratorStudent)
	})
}

type studentRecord struct {
	ID        string    `json:"id"`
	FullName  string    `json:"fullName"`
	GroupID   string    `json:"groupId"`
	CreatedAt time.Time `json:"createdAt"`
	GroupName string    `json:"groupName"`
}

type historyRecord struct {
	ID              string       `json:"id"`
	UserID          string       `json:"userId"`
	EventID         string       `json:"eventId"`
	CreatedAt       time.Time    `json:"createdAt"`
	Status          string       `json:"status"`
	Attended        bool         `json:"attended"`
	ReviewSubmitted bool         `json:"reviewSubmitted"`
	Event           historyEvent `json:"event"`
}

type historyEvent struct {
	ID          string    `json:"id"`
	Title       string    `json:"title"`
	Description string    `json:"description"`
	Category    string    `json:"category"`
	Location    string    `json:"location"`
	PosterKey   string    `json:"posterKey"`
	StartsAt    time.Time `json:"startsAt"`
	EndsAt      time.Time `json:"endsAt"`
	Status      string    `json:"status"`
}

type metricSummary struct {
	StudentCount          int      `json:"studentCount"`
	UniqueRegisteredCount int      `json:"uniqueRegisteredCount"`
	RegisteredCount       int      `json:"registeredCount"`
	AttendedCount         int      `json:"attendedCount"`
	EngagementRate        *float64 `json:"engagementRate"`
	AttendanceRate        *float64 `json:"attendanceRate"`
}

func (h *Handler) getAdminStudent(w http.ResponseWriter, r *http.Request) {
	h.getStudent(w, r, true)
}

func (h *Handler) getCuratorStudent(w http.ResponseWriter, r *http.Request) {
	h.getStudent(w, r, false)
}

func (h *Handler) getStudent(w http.ResponseWriter, r *http.Request, admin bool) {
	principal, ok := auth.PrincipalFromContext(r.Context())
	if !ok || principal.ID == "" {
		events.WriteError(w, r, events.NewAPIError(http.StatusUnauthorized, "unauthorized", "Authentication is required.", nil))
		return
	}
	groupID, studentID := chi.URLParam(r, "groupID"), chi.URLParam(r, "studentID")
	if !events.IsUUID(groupID) || !events.IsUUID(studentID) {
		events.WriteError(w, r, events.NewAPIError(http.StatusBadRequest, "invalid_request", "groupID and studentID must be valid UUIDs.", nil))
		return
	}
	filter, err := events.ParseAnalyticsFilter(r, false)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}

	// The group must match the student's current group. Curators additionally
	// need an active assignment to that exact group; unauthorized IDs are hidden.
	const studentQuery = `SELECT u.id::text,u.full_name,u.student_group_id::text,u.created_at,g.name
		FROM users u JOIN student_groups g ON g.id=u.student_group_id
		WHERE u.id=$1 AND u.student_group_id=$2 AND u.role='student'
		AND ($3::boolean OR EXISTS (
			SELECT 1 FROM curator_group_assignments a
			WHERE a.curator_id=$4 AND a.student_group_id=u.student_group_id
		))`
	var student studentRecord
	err = h.pool.QueryRow(r.Context(), studentQuery, studentID, groupID, admin, principal.ID).Scan(
		&student.ID, &student.FullName, &student.GroupID, &student.CreatedAt, &student.GroupName,
	)
	if err == pgx.ErrNoRows {
		events.WriteError(w, r, events.NewAPIError(http.StatusNotFound, "not_found", "The requested student was not found.", nil))
		return
	}
	if err != nil {
		events.WriteError(w, r, err)
		return
	}

	const historyQuery = `SELECT r.id::text,r.event_id::text,r.created_at,r.status,r.attended,
		EXISTS(SELECT 1 FROM event_reviews er WHERE er.registration_id=r.id),
		e.id::text,e.title,e.description,e.category,e.location,e.poster_key,e.starts_at,e.ends_at,e.status
		FROM registrations r JOIN events e ON e.id=r.event_id
		WHERE r.student_id=$1 ORDER BY e.starts_at DESC,r.created_at DESC,r.id DESC`
	rows, err := h.pool.Query(r.Context(), historyQuery, studentID)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	defer rows.Close()
	history := make([]historyRecord, 0)
	registered, attended, uniqueRegistered := 0, 0, 0
	for rows.Next() {
		var item historyRecord
		item.UserID = studentID
		if err := rows.Scan(
			&item.ID, &item.EventID, &item.CreatedAt, &item.Status, &item.Attended, &item.ReviewSubmitted,
			&item.Event.ID, &item.Event.Title, &item.Event.Description, &item.Event.Category,
			&item.Event.Location, &item.Event.PosterKey, &item.Event.StartsAt, &item.Event.EndsAt, &item.Event.Status,
		); err != nil {
			events.WriteError(w, r, err)
			return
		}
		history = append(history, item)
		inPeriod := (filter.DateFrom == nil || !item.Event.StartsAt.Before(*filter.DateFrom)) &&
			(filter.DateTo == nil || !item.Event.StartsAt.After(*filter.DateTo)) &&
			(filter.Category == "" || filter.Category == item.Event.Category)
		if inPeriod && item.Status == "active" && item.Event.Status == string(events.StatusApproved) && !item.Event.EndsAt.After(time.Now()) {
			registered++
			if item.Attended {
				attended++
			}
		}
	}
	if err := rows.Err(); err != nil {
		events.WriteError(w, r, err)
		return
	}
	if registered > 0 {
		uniqueRegistered = 1
	}
	engagement := float64(uniqueRegistered) * 100
	engagementRate := &engagement
	var attendanceRate *float64
	if registered > 0 {
		attendance := float64(attended) * 100 / float64(registered)
		attendanceRate = &attendance
	}
	activity := map[string]any{
		"period":  map[string]any{"from": filter.DateFrom, "to": filter.DateTo, "category": filter.Category},
		"metrics": metricSummary{StudentCount: 1, UniqueRegisteredCount: uniqueRegistered, RegisteredCount: registered, AttendedCount: attended, EngagementRate: engagementRate, AttendanceRate: attendanceRate},
		"trend":   []any{}, "categories": []any{}, "students": []any{},
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Pragma", "no-cache")
	events.WriteJSON(w, http.StatusOK, map[string]any{"data": map[string]any{
		"student":  map[string]any{"id": student.ID, "fullName": student.FullName, "groupId": student.GroupID},
		"group":    map[string]any{"id": student.GroupID, "name": student.GroupName, "program": ""},
		"activity": activity, "history": history,
	}})
}
