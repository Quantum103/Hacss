package studentactivity

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net/http"

	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Repository interface {
	GetCuratorStudentActivity(ctx context.Context, curatorID, studentID string, filter Filter) (StudentActivity, error)
	GetAdminStudentActivity(ctx context.Context, groupID, studentID string, filter Filter) (StudentActivity, error)
}

type PostgresRepository struct {
	pool *pgxpool.Pool
}

func NewPostgresRepository(pool *pgxpool.Pool) (*PostgresRepository, error) {
	if pool == nil {
		return nil, fmt.Errorf("student activity PostgreSQL pool is required")
	}
	return &PostgresRepository{pool: pool}, nil
}

// GetCuratorStudentActivity resolves the student's group from the database and
// requires that the authenticated curator is assigned to that group.
func (r *PostgresRepository) GetCuratorStudentActivity(ctx context.Context, curatorID, studentID string, filter Filter) (StudentActivity, error) {
	const query = "SELECT s.id::text,s.full_name,g.id::text,g.name " +
		"FROM users s " +
		"JOIN student_groups g ON g.id=s.student_group_id " +
		"WHERE s.id=$1 AND s.role='student' " +
		"AND EXISTS (SELECT 1 FROM curator_group_assignments a WHERE a.curator_id=$2 AND a.student_group_id=s.student_group_id)"
	return r.getActivity(ctx, query, studentID, curatorID, filter)
}

// GetAdminStudentActivity verifies both identifiers together. A valid student
// from another group is deliberately indistinguishable from a missing student.
func (r *PostgresRepository) GetAdminStudentActivity(ctx context.Context, groupID, studentID string, filter Filter) (StudentActivity, error) {
	const query = "SELECT s.id::text,s.full_name,g.id::text,g.name " +
		"FROM users s JOIN student_groups g ON g.id=s.student_group_id " +
		"WHERE s.id=$1 AND s.role='student' AND g.id=$2"
	return r.getActivity(ctx, query, studentID, groupID, filter)
}

func (r *PostgresRepository) getActivity(ctx context.Context, studentQuery, studentID, scopeID string, filter Filter) (StudentActivity, error) {
	var result StudentActivity
	result.History = make([]HistoryItem, 0)
	err := r.pool.QueryRow(ctx, studentQuery, studentID, scopeID).Scan(
		&result.Student.ID, &result.Student.FullName, &result.Group.ID, &result.Group.Name,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return StudentActivity{}, events.NewAPIError(http.StatusNotFound, "student_not_found", "The student does not belong to an accessible group.", nil)
	}
	if err != nil {
		return StudentActivity{}, fmt.Errorf("load authorized student profile: %w", err)
	}
	result.Student.GroupID = result.Group.ID

	const filterSQL = "r.student_id=$1 " +
		"AND ($2::timestamptz IS NULL OR e.starts_at >= $2) " +
		"AND ($3::timestamptz IS NULL OR e.starts_at < $3) " +
		"AND ($4::text IS NULL OR e.category=$4)"
	var category any
	if filter.Category != nil {
		category = string(*filter.Category)
	}

	var completedRegistrations, completedVisits int
	summaryQuery := "SELECT " +
		"COUNT(*) FILTER (WHERE r.status='active')::int, " +
		"COUNT(*) FILTER (WHERE r.status='active' AND r.attended)::int, " +
		"COUNT(*) FILTER (WHERE r.status='active' AND e.status='approved' AND e.ends_at<=clock_timestamp())::int, " +
		"COUNT(*) FILTER (WHERE r.status='active' AND r.attended AND e.status='approved' AND e.ends_at<=clock_timestamp())::int " +
		"FROM registrations r JOIN events e ON e.id=r.event_id WHERE " + filterSQL
	if err := r.pool.QueryRow(ctx, summaryQuery, studentID, filter.From, filter.ToExclusive, category).Scan(
		&result.Statistics.Registrations, &result.Statistics.Visits, &completedRegistrations, &completedVisits,
	); err != nil {
		return StudentActivity{}, fmt.Errorf("calculate student activity statistics: %w", err)
	}
	result.Statistics.AttendanceRate = attendanceRate(completedVisits, completedRegistrations)

	historyQuery := "SELECT r.id::text,e.id::text,e.title,e.category,e.starts_at,r.status,r.attended,r.created_at " +
		"FROM registrations r JOIN events e ON e.id=r.event_id WHERE " + filterSQL +
		" ORDER BY e.starts_at DESC,e.title,r.created_at DESC,r.id"
	rows, err := r.pool.Query(ctx, historyQuery, studentID, filter.From, filter.ToExclusive, category)
	if err != nil {
		return StudentActivity{}, fmt.Errorf("query student event history: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var item HistoryItem
		if err := rows.Scan(
			&item.ID, &item.EventID, &item.EventTitle, &item.Category, &item.EventStartsAt,
			&item.RegistrationStatus, &item.Attended, &item.RegisteredAt,
		); err != nil {
			return StudentActivity{}, fmt.Errorf("scan student event history: %w", err)
		}
		result.History = append(result.History, item)
	}
	if err := rows.Err(); err != nil {
		return StudentActivity{}, fmt.Errorf("iterate student event history: %w", err)
	}
	return result, nil
}

func attendanceRate(visits, completedRegistrations int) float64 {
	if completedRegistrations == 0 {
		return 0
	}
	return math.Round(float64(visits)*1000/float64(completedRegistrations)) / 10
}
