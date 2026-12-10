package curator

import (
	"context"
	"fmt"
	"math"
	"net/http"
	"time"

	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Repository interface {
	GetDashboard(ctx context.Context, curatorID string, filter events.AnalyticsFilter) (Dashboard, error)
}

type PostgresRepository struct {
	pool *pgxpool.Pool
}

func NewPostgresRepository(pool *pgxpool.Pool) (*PostgresRepository, error) {
	if pool == nil {
		return nil, fmt.Errorf("curator PostgreSQL pool is required")
	}
	return &PostgresRepository{pool: pool}, nil
}

// GetDashboard always scopes every query by the authenticated curator ID.
// The caller cannot select a different curator or supply arbitrary group IDs.
// GetDashboard always scopes group and student data by the authenticated curator ID.
func (r *PostgresRepository) GetDashboard(ctx context.Context, curatorID string, filter events.AnalyticsFilter) (Dashboard, error) {
	const query = "SELECT c.id::text,c.full_name,CASE WHEN c.email LIKE '%@campus.invalid' THEN '' ELSE c.email END,c.created_at," +
		"g.id::text,g.name,s.id::text,s.full_name,s.created_at " +
		"FROM users c LEFT JOIN curator_group_assignments a ON a.curator_id=c.id " +
		"LEFT JOIN student_groups g ON g.id=a.student_group_id " +
		"LEFT JOIN users s ON s.student_group_id=g.id AND s.role='student' " +
		"WHERE c.id=$1 AND c.role='curator' ORDER BY lower(g.name),g.id,lower(s.full_name),s.id"
	rows, err := r.pool.Query(ctx, query, curatorID)
	if err != nil {
		return Dashboard{}, fmt.Errorf("query curator dashboard: %w", err)
	}
	defer rows.Close()
	result := Dashboard{Groups: make([]Group, 0)}
	groupIndexes := make(map[string]int)
	foundCurator := false
	for rows.Next() {
		var profile CuratorProfile
		var groupID, groupName, studentID, studentName *string
		var studentCreatedAt *time.Time
		if err := rows.Scan(&profile.ID, &profile.FullName, &profile.Email, &profile.CreatedAt, &groupID, &groupName, &studentID, &studentName, &studentCreatedAt); err != nil {
			return Dashboard{}, fmt.Errorf("scan curator dashboard row: %w", err)
		}
		if !foundCurator {
			result.Curator = profile
			foundCurator = true
		}
		if groupID == nil || groupName == nil {
			continue
		}
		groupIndex, exists := groupIndexes[*groupID]
		if !exists {
			groupIndex = len(result.Groups)
			groupIndexes[*groupID] = groupIndex
			result.Groups = append(result.Groups, Group{ID: *groupID, Name: *groupName, Events: make([]EventAttendance, 0), Students: make([]Student, 0)})
		}
		if studentID != nil && studentName != nil && studentCreatedAt != nil {
			result.Groups[groupIndex].Students = append(result.Groups[groupIndex].Students, Student{ID: *studentID, FullName: *studentName, CreatedAt: *studentCreatedAt})
		}
	}
	if err := rows.Err(); err != nil {
		return Dashboard{}, fmt.Errorf("iterate curator dashboard rows: %w", err)
	}
	if !foundCurator {
		return Dashboard{}, events.NewAPIError(http.StatusNotFound, "not_found", "The curator account was not found.", nil)
	}
	result.Statistics.GroupCount = len(result.Groups)
	for i := range result.Groups {
		result.Groups[i].StudentCount = len(result.Groups[i].Students)
		result.Statistics.StudentCount += result.Groups[i].StudentCount
	}
	if err := r.loadAttendance(ctx, curatorID, filter, groupIndexes, &result); err != nil {
		return Dashboard{}, err
	}
	return result, nil
}

// loadAttendance includes only active registrations for approved events that
// have finished. All records remain restricted to the curator's assignments.
func (r *PostgresRepository) loadAttendance(ctx context.Context, curatorID string, filter events.AnalyticsFilter, groupIndexes map[string]int, result *Dashboard) error {
	const eventQuery = "SELECT a.student_group_id::text,e.id::text,e.title,e.category,e.starts_at,COUNT(r.id)::int,COUNT(r.id) FILTER (WHERE r.attended)::int " +
		"FROM curator_group_assignments a JOIN users s ON s.student_group_id=a.student_group_id AND s.role='student' " +
		"JOIN registrations r ON r.student_id=s.id AND r.status='active' " +
		"JOIN events e ON e.id=r.event_id AND e.status='approved' AND e.ends_at<=clock_timestamp() " +
		"AND ($2::timestamptz IS NULL OR e.starts_at >= $2::timestamptz) AND ($3::timestamptz IS NULL OR e.starts_at <= $3::timestamptz) AND ($4='' OR e.category=$4) " +
		"WHERE a.curator_id=$1 GROUP BY a.student_group_id,e.id,e.title,e.category,e.starts_at ORDER BY a.student_group_id,e.starts_at DESC,e.title,e.id"
	rows, err := r.pool.Query(ctx, eventQuery, curatorID, filter.DateFrom, filter.DateTo, filter.Category)
	if err != nil {
		return fmt.Errorf("query curator event attendance: %w", err)
	}
	for rows.Next() {
		var groupID string
		var item EventAttendance
		if err := rows.Scan(&groupID, &item.EventID, &item.EventTitle, &item.Category, &item.EventStartsAt, &item.RegisteredCount, &item.AttendedCount); err != nil {
			rows.Close()
			return fmt.Errorf("scan curator event attendance: %w", err)
		}
		if groupIndex, ok := groupIndexes[groupID]; ok {
			item.AttendanceRate = curatorPercentage(item.AttendedCount, item.RegisteredCount)
			result.Groups[groupIndex].Events = append(result.Groups[groupIndex].Events, item)
		}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return fmt.Errorf("iterate curator event attendance: %w", err)
	}
	rows.Close()

	studentIndexes := make(map[string]map[string]int, len(result.Groups))
	for groupIndex := range result.Groups {
		studentIndexes[result.Groups[groupIndex].ID] = make(map[string]int, len(result.Groups[groupIndex].Students))
		for i, student := range result.Groups[groupIndex].Students {
			studentIndexes[result.Groups[groupIndex].ID][student.ID] = i
		}
	}
	const studentQuery = "SELECT a.student_group_id::text,s.id::text,COUNT(e.id)::int,COUNT(e.id) FILTER (WHERE r.attended)::int " +
		"FROM curator_group_assignments a JOIN users s ON s.student_group_id=a.student_group_id AND s.role='student' " +
		"LEFT JOIN registrations r ON r.student_id=s.id AND r.status='active' " +
		"LEFT JOIN events e ON e.id=r.event_id AND e.status='approved' AND e.ends_at<=clock_timestamp() " +
		"AND ($2::timestamptz IS NULL OR e.starts_at >= $2::timestamptz) AND ($3::timestamptz IS NULL OR e.starts_at <= $3::timestamptz) AND ($4='' OR e.category=$4) " +
		"WHERE a.curator_id=$1 GROUP BY a.student_group_id,s.id"
	studentRows, err := r.pool.Query(ctx, studentQuery, curatorID, filter.DateFrom, filter.DateTo, filter.Category)
	if err != nil {
		return fmt.Errorf("query curator student activity: %w", err)
	}
	for studentRows.Next() {
		var groupID, studentID string
		var registrations, visits int
		if err := studentRows.Scan(&groupID, &studentID, &registrations, &visits); err != nil {
			studentRows.Close()
			return fmt.Errorf("scan curator student activity: %w", err)
		}
		if indexes, ok := studentIndexes[groupID]; ok {
			if index, found := indexes[studentID]; found {
				student := &result.Groups[groupIndexes[groupID]].Students[index]
				student.Registrations = registrations
				student.Visits = visits
			}
		}
	}
	if err := studentRows.Err(); err != nil {
		studentRows.Close()
		return fmt.Errorf("iterate curator student activity: %w", err)
	}
	studentRows.Close()

	for i := range result.Groups {
		group := &result.Groups[i]
		for _, student := range group.Students {
			group.RegisteredCount += student.Registrations
			group.AttendedCount += student.Visits
			if student.Registrations > 0 {
				group.UniqueRegisteredCount++
			}
		}
		group.EngagementRate = curatorPercentage(group.UniqueRegisteredCount, group.StudentCount)
		group.AttendanceRate = curatorPercentage(group.AttendedCount, group.RegisteredCount)
		result.Statistics.UniqueRegisteredCount += group.UniqueRegisteredCount
		result.Statistics.RegisteredCount += group.RegisteredCount
		result.Statistics.AttendedCount += group.AttendedCount
	}
	result.Statistics.EngagementRate = curatorPercentage(result.Statistics.UniqueRegisteredCount, result.Statistics.StudentCount)
	result.Statistics.AttendanceRate = curatorPercentage(result.Statistics.AttendedCount, result.Statistics.RegisteredCount)
	return nil
}

func attendanceRate(attended, registered int) *float64 {
	return curatorPercentage(attended, registered)
}

func curatorPercentage(numerator, denominator int) *float64 {
	if denominator <= 0 {
		return nil
	}
	value := math.Round(float64(numerator)*1000/float64(denominator)) / 10
	return &value
}
