package events

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type PostgresRepository struct {
	pool *pgxpool.Pool
}

func NewPostgresRepository(pool *pgxpool.Pool) (*PostgresRepository, error) {
	if pool == nil {
		return nil, fmt.Errorf("events PostgreSQL pool is required")
	}
	return &PostgresRepository{pool: pool}, nil
}

const eventColumns = "id::text, title, description, category, location, poster_key, starts_at, ends_at, capacity, status, created_at, updated_at"
const publicEventColumns = "id::text, title, description, category, location, poster_key, starts_at, ends_at, capacity, CASE WHEN status = 'approved' AND ends_at <= clock_timestamp() THEN 'completed' ELSE status END, created_at, updated_at"

func scanEvent(row interface{ Scan(...any) error }) (Event, error) {
	var event Event
	err := row.Scan(
		&event.ID, &event.Title, &event.Description, &event.Category, &event.Location, &event.PosterKey,
		&event.StartsAt, &event.EndsAt, &event.Capacity, &event.Status, &event.CreatedAt, &event.UpdatedAt,
	)
	return event, err
}

func (r *PostgresRepository) List(ctx context.Context, scope Scope, ownerID string, filter Filter) ([]Event, int, error) {
	where := make([]string, 0, 7)
	args := make([]any, 0, 8)
	add := func(value any) string {
		args = append(args, value)
		return fmt.Sprintf("$%d", len(args))
	}

	switch scope {
	case ScopePublic:
		where = append(where, "status = 'approved'")
		if filter.Scope == "past" {
			where = append(where, "ends_at <= clock_timestamp()")
		} else {
			where = append(where, "ends_at > clock_timestamp()")
		}
	case ScopeOrganizer:
		where = append(where, "organizer_id = "+add(ownerID))
	case ScopeAdmin:
	default:
		return nil, 0, fmt.Errorf("unsupported event query scope")
	}
	if filter.Status != "" && scope != ScopePublic {
		where = append(where, "status = "+add(filter.Status))
	}
	if filter.Category != "" {
		where = append(where, "category = "+add(filter.Category))
	}
	if filter.DateFrom != nil {
		where = append(where, "starts_at >= "+add(*filter.DateFrom))
	}
	if filter.DateTo != nil {
		where = append(where, "starts_at <= "+add(*filter.DateTo))
	}
	if filter.Query != "" && scope == ScopePublic {
		placeholder := add(filter.Query)
		where = append(where, "(position(lower("+placeholder+") in lower(title)) > 0 OR position(lower("+placeholder+") in lower(description)) > 0)")
	}

	orderColumn := map[string]string{
		"startsAt":  "starts_at",
		"createdAt": "created_at",
		"updatedAt": "updated_at",
	}[filter.Sort]
	if orderColumn == "" {
		orderColumn = "starts_at"
	}
	order := strings.ToUpper(filter.Order)
	if order != "ASC" && order != "DESC" {
		order = "ASC"
	}
	whereSQL := strings.Join(where, " AND ")
	if whereSQL == "" {
		whereSQL = "TRUE"
	}

	var total int
	countQuery := "SELECT count(*) FROM events WHERE " + whereSQL
	if err := r.pool.QueryRow(ctx, countQuery, args...).Scan(&total); err != nil {
		return nil, 0, fmt.Errorf("count events: %w", err)
	}

	page := filter.Page
	if page < 1 {
		page = 1
	}
	pageSize := filter.PageSize
	if pageSize < 1 {
		pageSize = 20
	}
	offset := int64(page-1) * int64(pageSize)
	limitPlaceholder := add(pageSize)
	offsetPlaceholder := add(offset)
	query := "SELECT " + eventColumns + " FROM events WHERE " + whereSQL +
		" ORDER BY " + orderColumn + " " + order + ", id " + order +
		" LIMIT " + limitPlaceholder + " OFFSET " + offsetPlaceholder
	rows, err := r.pool.Query(ctx, query, args...)
	if err != nil {
		return nil, 0, fmt.Errorf("list events: %w", err)
	}
	defer rows.Close()

	result := make([]Event, 0)
	for rows.Next() {
		event, err := scanEvent(rows)
		if err != nil {
			return nil, 0, fmt.Errorf("scan event: %w", err)
		}
		if scope == ScopePublic && filter.Scope == "past" {
			event.Status = StatusCompleted
		}
		result = append(result, event)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, fmt.Errorf("iterate events: %w", err)
	}
	return result, total, nil
}

func (r *PostgresRepository) Get(ctx context.Context, scope Scope, ownerID, eventID string) (Event, error) {
	where := "id = $1"
	args := []any{eventID}
	switch scope {
	case ScopePublic:
		where += " AND status = 'approved'"
	case ScopeOrganizer:
		where += " AND organizer_id = $2"
		args = append(args, ownerID)
	case ScopeAdmin:
	default:
		return Event{}, fmt.Errorf("unsupported event query scope")
	}
	columns := eventColumns
	if scope == ScopePublic {
		columns = publicEventColumns
	}
	query := "SELECT " + columns + " FROM events WHERE " + where
	event, err := scanEvent(r.pool.QueryRow(ctx, query, args...))
	if errors.Is(err, pgx.ErrNoRows) {
		return Event{}, NewAPIError(http.StatusNotFound, "not_found", "The requested event was not found.", nil)
	}
	if err != nil {
		return Event{}, fmt.Errorf("get event: %w", err)
	}
	return event, nil
}

func (r *PostgresRepository) Create(ctx context.Context, ownerID string, input CreateInput) (Event, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return Event{}, fmt.Errorf("begin event creation transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var dbNow time.Time
	if err := tx.QueryRow(ctx, "SELECT clock_timestamp()").Scan(&dbNow); err != nil {
		return Event{}, fmt.Errorf("read database clock: %w", err)
	}
	if !input.StartsAt.After(dbNow) {
		return Event{}, ValidationError(map[string]string{"startsAt": "Event must start in the future."})
	}
	if !input.EndsAt.After(input.StartsAt) {
		return Event{}, ValidationError(map[string]string{"endsAt": "End time must be later than start time."})
	}

	status := StatusDraft
	if input.Publish {
		status = StatusApproved
	}
	event, err := scanEvent(tx.QueryRow(ctx,
		"INSERT INTO events (organizer_id, title, description, category, location, poster_key, starts_at, ends_at, capacity, status) "+
			"VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING "+eventColumns,
		ownerID, input.Title, input.Description, input.Category, input.Location, input.PosterKey, input.StartsAt, input.EndsAt, input.Capacity, status,
	))
	if err != nil {
		return Event{}, fmt.Errorf("insert event: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return Event{}, fmt.Errorf("commit event creation: %w", err)
	}
	return event, nil
}

func (r *PostgresRepository) Update(ctx context.Context, ownerID, eventID string, patch Patch) (Event, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return Event{}, fmt.Errorf("begin event update transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	current, err := scanEvent(tx.QueryRow(ctx, "SELECT "+eventColumns+" FROM events WHERE id=$1 FOR UPDATE", eventID))
	if errors.Is(err, pgx.ErrNoRows) {
		return Event{}, NewAPIError(http.StatusNotFound, "not_found", "The requested event was not found.", nil)
	}
	if err != nil {
		return Event{}, fmt.Errorf("lock event for update: %w", err)
	}
	var actualOwner string
	if err := tx.QueryRow(ctx, "SELECT organizer_id::text FROM events WHERE id=$1", eventID).Scan(&actualOwner); err != nil {
		return Event{}, fmt.Errorf("verify event owner: %w", err)
	}
	if actualOwner != ownerID {
		return Event{}, NewAPIError(http.StatusNotFound, "not_found", "The requested event was not found.", nil)
	}

	next := current
	if patch.Title != nil {
		next.Title = *patch.Title
	}
	if patch.Description != nil {
		next.Description = *patch.Description
	}
	if patch.Category != nil {
		next.Category = *patch.Category
	}
	if patch.Location != nil {
		next.Location = *patch.Location
	}
	if patch.PosterKey != nil {
		next.PosterKey = *patch.PosterKey
	}
	if patch.StartsAt != nil {
		next.StartsAt = *patch.StartsAt
	}
	if patch.EndsAt != nil {
		next.EndsAt = *patch.EndsAt
	}
	if patch.CapacitySet {
		next.Capacity = patch.Capacity
	}

	var dbNow time.Time
	if err := tx.QueryRow(ctx, "SELECT clock_timestamp()").Scan(&dbNow); err != nil {
		return Event{}, fmt.Errorf("read database clock after event lock: %w", err)
	}
	fields := make(map[string]string)
	if !next.StartsAt.After(dbNow) {
		fields["startsAt"] = "Event must start in the future."
	}
	if !next.EndsAt.After(next.StartsAt) {
		fields["endsAt"] = "End time must be later than start time."
	}
	if next.Capacity != nil && *next.Capacity < 1 {
		fields["capacity"] = "Capacity must be a positive integer or null."
	}
	if len(fields) > 0 {
		return Event{}, ValidationError(fields)
	}
	if sameEventContent(current, next) {
		if err := tx.Commit(ctx); err != nil {
			return Event{}, fmt.Errorf("commit unchanged event update: %w", err)
		}
		return current, nil
	}

	if patch.CapacitySet && !sameCapacity(current.Capacity, next.Capacity) && next.Capacity != nil {
		var active int
		if err := tx.QueryRow(ctx,
			"SELECT count(*) FROM registrations WHERE event_id=$1 AND status='active'", eventID,
		).Scan(&active); err != nil {
			return Event{}, fmt.Errorf("count active registrations for capacity update: %w", err)
		}
		if *next.Capacity < active {
			return Event{}, NewAPIError(http.StatusConflict, "capacity_below_active_registrations",
				"Capacity cannot be lower than the number of active registrations.", nil)
		}
	}

	fromStatus := current.Status
	if current.Status == StatusApproved {
		next.Status = StatusPending
	}
	updated, err := scanEvent(tx.QueryRow(ctx,
		"UPDATE events SET title=$2, description=$3, category=$4, location=$5, starts_at=$6, ends_at=$7, "+
			"capacity=$8, poster_key=$9, status=$10, updated_at=clock_timestamp() WHERE id=$1 RETURNING "+eventColumns,
		eventID, next.Title, next.Description, next.Category, next.Location, next.StartsAt, next.EndsAt,
		next.Capacity, next.PosterKey, next.Status,
	))
	if err != nil {
		return Event{}, fmt.Errorf("update event: %w", err)
	}
	if fromStatus == StatusApproved {
		if err := insertModerationLog(ctx, tx, eventID, ownerID, "organizer", string(fromStatus), string(StatusPending), nil); err != nil {
			return Event{}, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return Event{}, fmt.Errorf("commit event update: %w", err)
	}
	return updated, nil
}

func (r *PostgresRepository) Submit(ctx context.Context, ownerID, eventID string) (Event, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return Event{}, fmt.Errorf("begin event submission transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	current, err := scanEvent(tx.QueryRow(ctx, "SELECT "+eventColumns+" FROM events WHERE id=$1 FOR UPDATE", eventID))
	if errors.Is(err, pgx.ErrNoRows) {
		return Event{}, NewAPIError(http.StatusNotFound, "not_found", "The requested event was not found.", nil)
	}
	if err != nil {
		return Event{}, fmt.Errorf("lock event for submission: %w", err)
	}
	var actualOwner string
	if err := tx.QueryRow(ctx, "SELECT organizer_id::text FROM events WHERE id=$1", eventID).Scan(&actualOwner); err != nil {
		return Event{}, fmt.Errorf("verify event owner: %w", err)
	}
	if actualOwner != ownerID {
		return Event{}, NewAPIError(http.StatusNotFound, "not_found", "The requested event was not found.", nil)
	}
	if current.Status != StatusDraft && current.Status != StatusRejected {
		return Event{}, NewAPIError(http.StatusConflict, "invalid_event_transition", "Only draft or rejected events can be submitted.", nil)
	}
	var dbNow time.Time
	if err := tx.QueryRow(ctx, "SELECT clock_timestamp()").Scan(&dbNow); err != nil {
		return Event{}, fmt.Errorf("read database clock after event lock: %w", err)
	}
	if !current.StartsAt.After(dbNow) {
		return Event{}, NewAPIError(http.StatusConflict, "event_not_available", "An event that has already started cannot be submitted.", nil)
	}
	updated, err := scanEvent(tx.QueryRow(ctx,
		"UPDATE events SET status='pending', updated_at=clock_timestamp() WHERE id=$1 RETURNING "+eventColumns,
		eventID,
	))
	if err != nil {
		return Event{}, fmt.Errorf("submit event: %w", err)
	}
	if err := insertModerationLog(ctx, tx, eventID, ownerID, "organizer", string(current.Status), string(StatusPending), nil); err != nil {
		return Event{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Event{}, fmt.Errorf("commit event submission: %w", err)
	}
	return updated, nil
}

func insertModerationLog(ctx context.Context, tx pgx.Tx, eventID, actorID, actorRole, fromStatus, toStatus string, comment *string) error {
	_, err := tx.Exec(ctx,
		"INSERT INTO moderation_logs (event_id, actor_user_id, actor_role, from_status, to_status, comment) "+
			"VALUES ($1,$2,$3,$4,$5,$6)",
		eventID, actorID, actorRole, fromStatus, toStatus, comment,
	)
	if err != nil {
		return fmt.Errorf("insert moderation log: %w", err)
	}
	return nil
}

func sameCapacity(left, right *int) bool {
	if left == nil || right == nil {
		return left == nil && right == nil
	}
	return *left == *right
}

func sameEventContent(left, right Event) bool {
	return left.Title == right.Title &&
		left.Description == right.Description &&
		left.Category == right.Category &&
		left.Location == right.Location &&
		left.PosterKey == right.PosterKey &&
		left.StartsAt.Equal(right.StartsAt) &&
		left.EndsAt.Equal(right.EndsAt) &&
		sameCapacity(left.Capacity, right.Capacity)
}
