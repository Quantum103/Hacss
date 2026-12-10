package registrations

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/text/collate"
	"golang.org/x/text/language"
)

type PostgresRepository struct {
	pool *pgxpool.Pool
}

func NewPostgresRepository(pool *pgxpool.Pool) (*PostgresRepository, error) {
	if pool == nil {
		return nil, fmt.Errorf("registrations PostgreSQL pool is required")
	}
	return &PostgresRepository{pool: pool}, nil
}

const registrationColumns = "id::text, event_id::text, status, created_at, updated_at, cancelled_at, attended"

func scanRegistration(row interface{ Scan(...any) error }) (Registration, error) {
	var item Registration
	err := row.Scan(
		&item.ID, &item.EventID, &item.Status,
		&item.CreatedAt, &item.UpdatedAt, &item.CancelledAt, &item.Attended,
	)
	return item, err
}

func (r *PostgresRepository) Register(ctx context.Context, eventID, studentID string) (Registration, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return Registration{}, fmt.Errorf("begin registration transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var status string
	var startsAt time.Time
	var capacity *int
	err = tx.QueryRow(ctx,
		"SELECT status, starts_at, capacity FROM events WHERE id=$1 FOR UPDATE",
		eventID,
	).Scan(&status, &startsAt, &capacity)
	if errors.Is(err, pgx.ErrNoRows) {
		return Registration{}, events.NewAPIError(http.StatusNotFound, "not_found", "The requested event was not found.", nil)
	}
	if err != nil {
		return Registration{}, fmt.Errorf("lock event before registration: %w", err)
	}

	var databaseNow time.Time
	if err := tx.QueryRow(ctx, "SELECT clock_timestamp()").Scan(&databaseNow); err != nil {
		return Registration{}, fmt.Errorf("read database clock after event lock: %w", err)
	}
	if status != "approved" || !startsAt.After(databaseNow) {
		return Registration{}, events.NewAPIError(http.StatusConflict, "event_not_available", "Registration is not available for this event.", nil)
	}

	var alreadyRegistered bool
	if err := tx.QueryRow(ctx,
		"SELECT EXISTS(SELECT 1 FROM registrations WHERE event_id=$1 AND student_id=$2 AND status='active')",
		eventID, studentID,
	).Scan(&alreadyRegistered); err != nil {
		return Registration{}, fmt.Errorf("check active student registration: %w", err)
	}
	if alreadyRegistered {
		return Registration{}, events.NewAPIError(http.StatusConflict, "already_registered", "The student is already registered for this event.", nil)
	}

	var activeCount int
	if err := tx.QueryRow(ctx,
		"SELECT count(*) FROM registrations WHERE event_id=$1 AND status='active'",
		eventID,
	).Scan(&activeCount); err != nil {
		return Registration{}, fmt.Errorf("count active event registrations: %w", err)
	}
	if capacity != nil && activeCount >= *capacity {
		return Registration{}, events.NewAPIError(http.StatusConflict, "capacity_reached", "The event has reached its registration capacity.", nil)
	}

	var tokenBytes [32]byte
	if _, err := rand.Read(tokenBytes[:]); err != nil {
		return Registration{}, fmt.Errorf("generate registration QR token: %w", err)
	}
	item, err := scanRegistration(tx.QueryRow(ctx,
		"INSERT INTO registrations (event_id, student_id, status, qr_token) VALUES ($1,$2,'active',$3) RETURNING "+registrationColumns,
		eventID, studentID, hex.EncodeToString(tokenBytes[:]),
	))
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" && pgErr.ConstraintName == "registrations_one_active_per_event_student_idx" {
			return Registration{}, events.NewAPIError(http.StatusConflict, "already_registered", "The student is already registered for this event.", nil)
		}
		return Registration{}, fmt.Errorf("create event registration: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return Registration{}, fmt.Errorf("commit registration transaction: %w", err)
	}
	return item, nil
}

func (r *PostgresRepository) MarkAttended(ctx context.Context, eventID, studentID string) (Registration, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return Registration{}, fmt.Errorf("begin attendance transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var eventStatus string
	var endsAt time.Time
	err = tx.QueryRow(ctx,
		"SELECT status,ends_at FROM events WHERE id=$1 FOR SHARE",
		eventID,
	).Scan(&eventStatus, &endsAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Registration{}, events.NewAPIError(http.StatusNotFound, "not_found", "The requested event was not found.", nil)
	}
	if err != nil {
		return Registration{}, fmt.Errorf("read event before marking attendance: %w", err)
	}
	var databaseNow time.Time
	if err := tx.QueryRow(ctx, "SELECT clock_timestamp()").Scan(&databaseNow); err != nil {
		return Registration{}, fmt.Errorf("read database clock for attendance: %w", err)
	}
	if eventStatus != "approved" || endsAt.After(databaseNow) {
		return Registration{}, events.NewAPIError(http.StatusConflict, "event_not_finished", "Attendance can be confirmed only after an approved event has finished.", nil)
	}

	item, err := scanRegistration(tx.QueryRow(ctx,
		"UPDATE registrations SET attended=TRUE,updated_at=clock_timestamp() "+
			"WHERE event_id=$1 AND student_id=$2 AND status='active' RETURNING "+registrationColumns,
		eventID, studentID,
	))
	if errors.Is(err, pgx.ErrNoRows) {
		return Registration{}, events.NewAPIError(http.StatusNotFound, "registration_not_found", "An active registration for this event was not found.", nil)
	}
	if err != nil {
		return Registration{}, fmt.Errorf("mark student attendance: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return Registration{}, fmt.Errorf("commit attendance transaction: %w", err)
	}
	return item, nil
}

func (r *PostgresRepository) GetReview(ctx context.Context, eventID, studentID string) (*ReviewInputRequest, error) {
	var review ReviewInputRequest
	err := r.pool.QueryRow(ctx, `SELECT er.rating, er.advantages, er.disadvantages, er.wishes
		FROM event_reviews er JOIN registrations reg ON reg.id=er.registration_id
		WHERE reg.event_id=$1 AND reg.student_id=$2`, eventID, studentID).
		Scan(&review.Rating, &review.Advantages, &review.Disadvantages, &review.Wishes)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("retrieve event review: %w", err)
	}
	return &review, nil
}

func (r *PostgresRepository) SubmitReview(ctx context.Context, eventID, studentID string, input ReviewInput) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin event review transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var registrationID string
	err = tx.QueryRow(ctx,
		"SELECT r.id::text FROM registrations r "+
			"JOIN events e ON e.id=r.event_id "+
			"WHERE r.event_id=$1 AND r.student_id=$2 AND r.status='active' "+
			"AND r.attended=TRUE AND e.status='approved' AND e.ends_at<=clock_timestamp() "+
			"FOR UPDATE OF r",
		eventID, studentID,
	).Scan(&registrationID)
	if errors.Is(err, pgx.ErrNoRows) {
		return events.NewAPIError(http.StatusConflict, "attendance_required", "Confirm attendance before submitting an event review.", nil)
	}
	if err != nil {
		return fmt.Errorf("verify student attendance before review: %w", err)
	}

	_, err = tx.Exec(ctx,
		"INSERT INTO event_reviews (registration_id,rating,advantages,disadvantages,wishes) VALUES ($1,$2,$3,$4,$5)",
		registrationID, input.Rating, input.Advantages, input.Disadvantages, input.Wishes,
	)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" && pgErr.ConstraintName == "event_reviews_registration_unique" {
			return events.NewAPIError(http.StatusConflict, "review_already_submitted", "A review has already been submitted for this event.", nil)
		}
		return fmt.Errorf("save event review: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit event review transaction: %w", err)
	}
	return nil
}

func (r *PostgresRepository) Cancel(ctx context.Context, eventID, studentID string) (Registration, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return Registration{}, fmt.Errorf("begin registration cancellation transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var startsAt time.Time
	err = tx.QueryRow(ctx,
		"SELECT starts_at FROM events WHERE id=$1 FOR UPDATE",
		eventID,
	).Scan(&startsAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Registration{}, events.NewAPIError(http.StatusNotFound, "not_found", "The requested event was not found.", nil)
	}
	if err != nil {
		return Registration{}, fmt.Errorf("lock event before registration cancellation: %w", err)
	}

	var databaseNow time.Time
	if err := tx.QueryRow(ctx, "SELECT clock_timestamp()").Scan(&databaseNow); err != nil {
		return Registration{}, fmt.Errorf("read database clock after event lock: %w", err)
	}
	if !startsAt.After(databaseNow) {
		return Registration{}, events.NewAPIError(http.StatusConflict, "event_not_available", "Registration can no longer be cancelled after the event starts.", nil)
	}

	item, err := scanRegistration(tx.QueryRow(ctx,
		"UPDATE registrations SET status='cancelled', cancelled_at=clock_timestamp(), updated_at=clock_timestamp() "+
			"WHERE event_id=$1 AND student_id=$2 AND status='active' RETURNING "+registrationColumns,
		eventID, studentID,
	))
	if errors.Is(err, pgx.ErrNoRows) {
		return Registration{}, events.NewAPIError(http.StatusNotFound, "registration_not_found", "An active registration for this event was not found.", nil)
	}
	if err != nil {
		return Registration{}, fmt.Errorf("cancel event registration: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return Registration{}, fmt.Errorf("commit registration cancellation: %w", err)
	}
	return item, nil
}

func (r *PostgresRepository) GetMine(ctx context.Context, eventID, studentID string) (*Registration, error) {
	item, err := scanRegistration(r.pool.QueryRow(ctx,
		"SELECT "+registrationColumns+" FROM registrations "+
			"WHERE event_id=$1 AND student_id=$2 ORDER BY created_at DESC, id DESC LIMIT 1",
		eventID, studentID,
	))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("get student's event registration: %w", err)
	}
	return &item, nil
}

func (r *PostgresRepository) ListMine(ctx context.Context, studentID string, filter Filter) ([]MyRegistration, int, error) {
	where := []string{"r.student_id=$1"}
	args := []any{studentID}
	if filter.Status != "" {
		args = append(args, filter.Status)
		where = append(where, fmt.Sprintf("r.status=$%d", len(args)))
	}
	whereSQL := strings.Join(where, " AND ")

	var total int
	if err := r.pool.QueryRow(ctx,
		"SELECT count(*) FROM registrations r WHERE "+whereSQL,
		args...,
	).Scan(&total); err != nil {
		return nil, 0, fmt.Errorf("count student's registrations: %w", err)
	}

	order := safeOrder(filter.Order)
	limitArg := len(args) + 1
	offsetArg := len(args) + 2
	args = append(args, filter.PageSize, int64(filter.Page-1)*int64(filter.PageSize))
	query := "SELECT " +
		"r.id::text, r.event_id::text, r.status, r.created_at, r.updated_at, r.cancelled_at, r.attended, r.qr_attended_at, " +
		"e.id::text, e.title, e.category, e.starts_at, e.ends_at, e.location, e.status, " +
		"EXISTS(SELECT 1 FROM event_reviews er WHERE er.registration_id=r.id) " +
		"FROM registrations r JOIN events e ON e.id=r.event_id WHERE " + whereSQL +
		fmt.Sprintf(" ORDER BY r.created_at %s, r.id %s LIMIT $%d OFFSET $%d", order, order, limitArg, offsetArg)
	rows, err := r.pool.Query(ctx, query, args...)
	if err != nil {
		return nil, 0, fmt.Errorf("list student's registrations: %w", err)
	}
	defer rows.Close()

	result := make([]MyRegistration, 0)
	for rows.Next() {
		var item MyRegistration
		if err := rows.Scan(
			&item.Registration.ID, &item.Registration.EventID, &item.Registration.Status,
			&item.Registration.CreatedAt, &item.Registration.UpdatedAt, &item.Registration.CancelledAt,
			&item.Registration.Attended, &item.QRAttendedAt,
			&item.Event.ID, &item.Event.Title, &item.Event.Category, &item.Event.StartsAt, &item.Event.EndsAt,
			&item.Event.Location, &item.Event.Status, &item.ReviewSubmitted,
		); err != nil {
			return nil, 0, fmt.Errorf("scan student's registration: %w", err)
		}
		result = append(result, item)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, fmt.Errorf("iterate student's registrations: %w", err)
	}
	return result, total, nil
}

func (r *PostgresRepository) ListParticipants(ctx context.Context, eventID string, scope Scope, actorID string, filter Filter) ([]Participant, int, error) {
	if err := r.ensureEventAccess(ctx, eventID, scope, actorID); err != nil {
		return nil, 0, err
	}

	where := []string{"r.event_id=$1", "r.status=$2"}
	args := []any{eventID, filter.Status}
	whereSQL := strings.Join(where, " AND ")

	var total int
	if err := r.pool.QueryRow(ctx,
		"SELECT count(*) FROM registrations r WHERE "+whereSQL,
		args...,
	).Scan(&total); err != nil {
		return nil, 0, fmt.Errorf("count event participants: %w", err)
	}

	order := safeOrder(filter.Order)
	args = append(args, filter.PageSize, int64(filter.Page-1)*int64(filter.PageSize))
	limitArg, offsetArg := len(args)-1, len(args)
	query := "SELECT " +
		"r.id::text, r.event_id::text, r.status, r.created_at, r.updated_at, r.cancelled_at, r.attended, " +
		"u.id::text, u.full_name, u.student_group, u.email " +
		"FROM registrations r JOIN users u ON u.id=r.student_id WHERE " + whereSQL +
		fmt.Sprintf(" ORDER BY r.created_at %s, r.id %s LIMIT $%d OFFSET $%d", order, order, limitArg, offsetArg)
	rows, err := r.pool.Query(ctx, query, args...)
	if err != nil {
		return nil, 0, fmt.Errorf("list event participants: %w", err)
	}
	defer rows.Close()

	result := make([]Participant, 0)
	for rows.Next() {
		var item Participant
		if err := rows.Scan(
			&item.Registration.ID, &item.Registration.EventID, &item.Registration.Status,
			&item.Registration.CreatedAt, &item.Registration.UpdatedAt, &item.Registration.CancelledAt,
			&item.Registration.Attended,
			&item.Student.ID, &item.Student.FullName, &item.Student.Group, &item.Student.Email,
		); err != nil {
			return nil, 0, fmt.Errorf("scan event participant: %w", err)
		}
		result = append(result, item)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, fmt.Errorf("iterate event participants: %w", err)
	}
	return result, total, nil
}

func (r *PostgresRepository) ExportParticipants(ctx context.Context, eventID string, scope Scope, actorID string, filter ExportFilter) ([]CSVRecord, error) {
	if err := r.ensureEventAccess(ctx, eventID, scope, actorID); err != nil {
		return nil, err
	}

	where := []string{"r.event_id=$1"}
	args := []any{eventID}
	if filter.Status != StatusAll {
		args = append(args, filter.Status)
		where = append(where, fmt.Sprintf("r.status=$%d", len(args)))
	}
	if filter.Search != "" {
		args = append(args, filter.Search)
		where = append(where, fmt.Sprintf("strpos(lower(u.full_name), lower($%d)) > 0", len(args)))
	}
	if filter.Group != "" {
		args = append(args, filter.Group)
		where = append(where, fmt.Sprintf("COALESCE(u.student_group, 'Без группы')=$%d", len(args)))
	}

	order := "r.status ASC, r.created_at ASC, r.id ASC"
	if filter.Sort == ExportSortDate {
		order = "r.created_at DESC, CASE WHEN r.status='active' THEN 0 ELSE 1 END ASC, r.id ASC"
	}
	query := "SELECT u.full_name, u.student_group, u.email, e.title, r.status, r.created_at, r.cancelled_at " +
		"FROM registrations r " +
		"JOIN users u ON u.id=r.student_id " +
		"JOIN events e ON e.id=r.event_id " +
		"WHERE " + strings.Join(where, " AND ") +
		" ORDER BY " + order
	rows, err := r.pool.Query(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("query event participants for CSV export: %w", err)
	}
	defer rows.Close()

	result := make([]CSVRecord, 0)
	for rows.Next() {
		var item CSVRecord
		if err := rows.Scan(
			&item.StudentName, &item.StudentGroup, &item.StudentEmail,
			&item.EventTitle, &item.Status, &item.RegisteredAt, &item.CancelledAt,
		); err != nil {
			return nil, fmt.Errorf("scan CSV participant: %w", err)
		}
		result = append(result, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate CSV participants: %w", err)
	}
	if filter.Sort == ExportSortName {
		russian := collate.New(language.Russian)
		sort.SliceStable(result, func(i, j int) bool {
			return russian.CompareString(result[i].StudentName, result[j].StudentName) < 0
		})
	}
	return result, nil
}

func (r *PostgresRepository) ensureEventAccess(ctx context.Context, eventID string, scope Scope, actorID string) error {
	var exists bool
	var err error
	switch scope {
	case ScopeOrganizer:
		err = r.pool.QueryRow(ctx,
			"SELECT EXISTS(SELECT 1 FROM events WHERE id=$1 AND organizer_id=$2)",
			eventID, actorID,
		).Scan(&exists)
	case ScopeAdmin:
		err = r.pool.QueryRow(ctx,
			"SELECT EXISTS(SELECT 1 FROM events WHERE id=$1)",
			eventID,
		).Scan(&exists)
	default:
		return fmt.Errorf("unsupported registration access scope")
	}
	if err != nil {
		return fmt.Errorf("verify event access for registrations: %w", err)
	}
	if !exists {
		return events.NewAPIError(http.StatusNotFound, "not_found", "The requested event was not found.", nil)
	}
	return nil
}

func safeOrder(order string) string {
	if order == "asc" {
		return "ASC"
	}
	return "DESC"
}
