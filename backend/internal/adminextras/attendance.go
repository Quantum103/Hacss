package adminextras

import (
	"net/http"
	"time"

	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

type attendanceRequest struct {
	Present *bool `json:"present"`
}

type attendanceResult struct {
	EventID        string    `json:"eventId"`
	RegistrationID string    `json:"registrationId"`
	Present        bool      `json:"present"`
	Attended       bool      `json:"attended"`
	UpdatedAt      time.Time `json:"updatedAt"`
}

func (h *Handler) updateAttendance(w http.ResponseWriter, r *http.Request) {
	eventID := chi.URLParam(r, "eventID")
	registrationID := chi.URLParam(r, "registrationID")
	if !events.IsUUID(eventID) || !events.IsUUID(registrationID) {
		events.WriteError(w, r, events.NewAPIError(http.StatusBadRequest, "invalid_request",
			"eventID and registrationID must be valid UUIDs.", nil))
		return
	}

	var body attendanceRequest
	if err := events.DecodeJSON(w, r, &body); err != nil {
		events.WriteError(w, r, err)
		return
	}
	if body.Present == nil {
		events.WriteError(w, r, events.NewAPIError(http.StatusBadRequest, "invalid_request",
			"present must be a boolean.", nil))
		return
	}

	result, err := h.setAttendance(r, eventID, registrationID, *body.Present)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeData(w, http.StatusOK, result)
}

func (h *Handler) setAttendance(r *http.Request, eventID, registrationID string, present bool) (attendanceResult, error) {
	ctx := r.Context()
	tx, err := h.pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.ReadCommitted})
	if err != nil {
		return attendanceResult{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var registrationStatus string
	var eventStatus string
	var endsAt time.Time
	err = tx.QueryRow(ctx,
		"SELECT r.status,e.status,e.ends_at "+
			"FROM registrations r JOIN events e ON e.id=r.event_id "+
			"WHERE r.id=$1 AND r.event_id=$2 FOR UPDATE OF r,e",
		registrationID, eventID,
	).Scan(&registrationStatus, &eventStatus, &endsAt)
	if err == pgx.ErrNoRows {
		return attendanceResult{}, events.NewAPIError(http.StatusNotFound, "registration_not_found",
			"The registration was not found for this event.", nil)
	}
	if err != nil {
		return attendanceResult{}, err
	}
	if registrationStatus != "active" {
		return attendanceResult{}, events.NewAPIError(http.StatusConflict, "registration_not_active",
			"Attendance can only be changed for an active registration.", nil)
	}
	if eventStatus != "approved" {
		return attendanceResult{}, events.NewAPIError(http.StatusConflict, "event_not_published",
			"Attendance can only be changed for a published event.", nil)
	}

	var databaseNow time.Time
	if err := tx.QueryRow(ctx, "SELECT clock_timestamp()").Scan(&databaseNow); err != nil {
		return attendanceResult{}, err
	}
	if endsAt.After(databaseNow) {
		return attendanceResult{}, events.NewAPIError(http.StatusConflict, "event_not_finished",
			"Attendance can only be changed after the event has finished.", nil)
	}

	result := attendanceResult{EventID: eventID, RegistrationID: registrationID}
	err = tx.QueryRow(ctx,
		"UPDATE registrations SET attended=$3, qr_attended_at=CASE WHEN $3 THEN qr_attended_at ELSE NULL END, "+
			"updated_at=CASE WHEN attended IS DISTINCT FROM $3 THEN clock_timestamp() ELSE updated_at END "+
			"WHERE id=$1 AND event_id=$2 AND status='active' "+
			"RETURNING attended,updated_at",
		registrationID, eventID, present,
	).Scan(&result.Attended, &result.UpdatedAt)
	if err != nil {
		return attendanceResult{}, err
	}
	result.Present = result.Attended
	if err := tx.Commit(ctx); err != nil {
		return attendanceResult{}, err
	}
	return result, nil
}
