package moderation

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Repository interface {
	Transition(ctx context.Context, eventID, actorID string, to events.Status, comment *string) (events.Event, error)
	ListLogs(ctx context.Context, eventID string, filter LogFilter) ([]ModerationLog, int, error)
}

type PostgresRepository struct {
	pool *pgxpool.Pool
}

func NewPostgresRepository(pool *pgxpool.Pool) (*PostgresRepository, error) {
	if pool == nil {
		return nil, fmt.Errorf("moderation PostgreSQL pool is required")
	}
	return &PostgresRepository{pool: pool}, nil
}

const moderationEventColumns = "id::text, title, description, category, location, poster_key, starts_at, ends_at, capacity, status, created_at, updated_at"

func scanModerationEvent(row interface{ Scan(...any) error }) (events.Event, error) {
	var event events.Event
	err := row.Scan(
		&event.ID, &event.Title, &event.Description, &event.Category, &event.Location, &event.PosterKey,
		&event.StartsAt, &event.EndsAt, &event.Capacity, &event.Status, &event.CreatedAt, &event.UpdatedAt,
	)
	return event, err
}

func (r *PostgresRepository) Transition(ctx context.Context, eventID, actorID string, to events.Status, comment *string) (events.Event, error) {
	if to != events.StatusApproved && to != events.StatusRejected {
		return events.Event{}, events.NewAPIError(http.StatusConflict, "invalid_event_transition", "The requested moderation transition is not allowed.", nil)
	}
	if to == events.StatusRejected && (comment == nil || strings.TrimSpace(*comment) == "") {
		return events.Event{}, events.ValidationError(map[string]string{"reason": "A rejection reason is required."})
	}

	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return events.Event{}, fmt.Errorf("begin moderation transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	current, err := scanModerationEvent(tx.QueryRow(ctx,
		"SELECT "+moderationEventColumns+" FROM events WHERE id=$1 FOR UPDATE", eventID,
	))
	if errors.Is(err, pgx.ErrNoRows) {
		return events.Event{}, events.NewAPIError(http.StatusNotFound, "not_found", "The requested event was not found.", nil)
	}
	if err != nil {
		return events.Event{}, fmt.Errorf("lock event for moderation: %w", err)
	}
	if current.Status != events.StatusPending {
		return events.Event{}, events.NewAPIError(http.StatusConflict, "invalid_event_transition", "Only pending events can be moderated.", nil)
	}

	updated, err := scanModerationEvent(tx.QueryRow(ctx,
		"UPDATE events SET status=$2, updated_at=clock_timestamp() WHERE id=$1 RETURNING "+moderationEventColumns,
		eventID, to,
	))
	if err != nil {
		return events.Event{}, fmt.Errorf("update moderated event: %w", err)
	}
	_, err = tx.Exec(ctx,
		"INSERT INTO moderation_logs (event_id,actor_user_id,actor_role,from_status,to_status,comment) "+
			"VALUES ($1,$2,'admin',$3,$4,$5)",
		eventID, actorID, current.Status, to, comment,
	)
	if err != nil {
		return events.Event{}, fmt.Errorf("insert moderation log: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return events.Event{}, fmt.Errorf("commit moderation transaction: %w", err)
	}
	return updated, nil
}

func (r *PostgresRepository) ListLogs(ctx context.Context, eventID string, filter LogFilter) ([]ModerationLog, int, error) {
	var exists bool
	if err := r.pool.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM events WHERE id=$1)", eventID).Scan(&exists); err != nil {
		return nil, 0, fmt.Errorf("check event before loading moderation logs: %w", err)
	}
	if !exists {
		return nil, 0, events.NewAPIError(http.StatusNotFound, "not_found", "The requested event was not found.", nil)
	}
	var total int
	if err := r.pool.QueryRow(ctx, "SELECT count(*) FROM moderation_logs WHERE event_id=$1", eventID).Scan(&total); err != nil {
		return nil, 0, fmt.Errorf("count moderation logs: %w", err)
	}

	order := strings.ToUpper(filter.Order)
	if order != "DESC" {
		order = "ASC"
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
	rows, err := r.pool.Query(ctx,
		"SELECT id::text,actor_user_id::text,actor_role,from_status,to_status,comment,created_at "+
			"FROM moderation_logs WHERE event_id=$1 ORDER BY created_at "+order+", id "+order+" LIMIT $2 OFFSET $3",
		eventID, pageSize, offset,
	)
	if err != nil {
		return nil, 0, fmt.Errorf("list moderation logs: %w", err)
	}
	defer rows.Close()
	result := make([]ModerationLog, 0)
	for rows.Next() {
		var item ModerationLog
		if err := rows.Scan(&item.ID, &item.ActorUserID, &item.ActorRole, &item.FromStatus, &item.ToStatus, &item.Comment, &item.CreatedAt); err != nil {
			return nil, 0, fmt.Errorf("scan moderation log: %w", err)
		}
		result = append(result, item)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, fmt.Errorf("iterate moderation logs: %w", err)
	}
	return result, total, nil
}
