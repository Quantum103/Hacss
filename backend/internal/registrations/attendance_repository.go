package registrations

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/jackc/pgx/v5"
)

func (r *PostgresRepository) QRToken(ctx context.Context, eventID, studentID string) (string, error) {
	var token string
	err := r.pool.QueryRow(ctx, `
		SELECT r.qr_token FROM registrations r
		JOIN events e ON e.id = r.event_id
		WHERE r.event_id = $1 AND r.student_id = $2 AND r.status = 'active' AND e.status = 'approved'
	`, eventID, studentID).Scan(&token)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", events.NewAPIError(http.StatusNotFound, "qr_not_available", "QR-код доступен по действующей записи на опубликованное мероприятие.", nil)
	}
	if err != nil {
		return "", fmt.Errorf("load registration QR token: %w", err)
	}
	return token, nil
}

func (r *PostgresRepository) MarkAttendanceByQR(ctx context.Context, token string) (bool, error) {
	result, err := r.pool.Exec(ctx, `
		UPDATE registrations r
		SET attended = TRUE,
		    updated_at = CASE WHEN r.qr_attended_at IS NULL THEN statement_timestamp() ELSE r.updated_at END,
		    qr_attended_at = COALESCE(r.qr_attended_at, statement_timestamp())
		FROM events e
		WHERE r.qr_token = $1 AND r.status = 'active' AND e.id = r.event_id AND e.status = 'approved'
	`, token)
	if err != nil {
		return false, fmt.Errorf("mark attendance by QR token: %w", err)
	}
	return result.RowsAffected() == 1, nil
}

func (r *PostgresRepository) Certificate(ctx context.Context, eventID, studentID string) (Certificate, error) {
	var result Certificate
	var attendedByQR, ended bool
	err := r.pool.QueryRow(ctx, `
		SELECT u.full_name, e.title, e.starts_at,
		       r.attended AND r.qr_attended_at IS NOT NULL,
		       e.ends_at <= statement_timestamp()
		FROM registrations r JOIN events e ON e.id = r.event_id JOIN users u ON u.id = r.student_id
		WHERE r.event_id = $1 AND r.student_id = $2 AND r.status = 'active' AND e.status = 'approved'
	`, eventID, studentID).Scan(&result.StudentName, &result.EventTitle, &result.StartsAt, &attendedByQR, &ended)
	if errors.Is(err, pgx.ErrNoRows) {
		return Certificate{}, events.NewAPIError(http.StatusNotFound, "certificate_not_available", "Для сертификата нужна действующая запись на мероприятие.", nil)
	}
	if err != nil {
		return Certificate{}, fmt.Errorf("load event certificate data: %w", err)
	}
	if !ended {
		return Certificate{}, events.NewAPIError(http.StatusConflict, "event_not_finished", "Сертификат доступен после завершения мероприятия.", nil)
	}
	if !attendedByQR {
		return Certificate{}, events.NewAPIError(http.StatusConflict, "qr_attendance_required", "Для сертификата отметьте посещение по QR-коду.", nil)
	}
	return result, nil
}
