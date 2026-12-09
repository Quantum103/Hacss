package curator

import (
	"context"
	"fmt"
	"net/http"
	"time"

	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Repository interface {
	GetDashboard(ctx context.Context, curatorID string) (Dashboard, error)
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

// GetDashboard always scopes the query by the authenticated curator ID.
// The caller cannot select a different curator or supply arbitrary group IDs.
func (r *PostgresRepository) GetDashboard(ctx context.Context, curatorID string) (Dashboard, error) {
	const query = "SELECT c.id::text,c.full_name,CASE WHEN c.email LIKE '%@campus.invalid' THEN '' ELSE c.email END,c.created_at," +
		"g.id::text,g.name,s.id::text,s.full_name,s.created_at " +
		"FROM users c " +
		"LEFT JOIN curator_group_assignments a ON a.curator_id=c.id " +
		"LEFT JOIN student_groups g ON g.id=a.student_group_id " +
		"LEFT JOIN users s ON s.student_group_id=g.id AND s.role='student' " +
		"WHERE c.id=$1 AND c.role='curator' " +
		"ORDER BY lower(g.name),g.id,lower(s.full_name),s.id"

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

		if err := rows.Scan(
			&profile.ID,
			&profile.FullName,
			&profile.Email,
			&profile.CreatedAt,
			&groupID,
			&groupName,
			&studentID,
			&studentName,
			&studentCreatedAt,
		); err != nil {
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
			result.Groups = append(result.Groups, Group{
				ID:       *groupID,
				Name:     *groupName,
				Students: make([]Student, 0),
			})
		}

		if studentID != nil && studentName != nil && studentCreatedAt != nil {
			result.Groups[groupIndex].Students = append(
				result.Groups[groupIndex].Students,
				Student{
					ID:        *studentID,
					FullName:  *studentName,
					CreatedAt: *studentCreatedAt,
				},
			)
		}
	}

	if err := rows.Err(); err != nil {
		return Dashboard{}, fmt.Errorf("iterate curator dashboard rows: %w", err)
	}
	if !foundCurator {
		return Dashboard{}, events.NewAPIError(
			http.StatusNotFound,
			"not_found",
			"The curator account was not found.",
			nil,
		)
	}

	result.Statistics.GroupCount = len(result.Groups)
	for index := range result.Groups {
		result.Groups[index].StudentCount = len(result.Groups[index].Students)
		result.Statistics.StudentCount += result.Groups[index].StudentCount
	}

	return result, nil
}
