package administration

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net/http"
	"sort"
	"time"

	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Repository interface {
	ListPublicGroups(context.Context) ([]GroupOption, error)
	ListPublicCurators(context.Context) ([]GroupOption, error)
	ListOrganizations(context.Context, string) ([]Organization, error)
	CreateOrganization(context.Context, string, string) (Organization, error)
	UpdateOrganization(context.Context, string, string, string) (Organization, error)
	ListGroups(context.Context, string) ([]StudentGroup, error)
	CreateGroup(context.Context, string, string) (StudentGroup, error)
	UpdateGroup(context.Context, string, string, string) (StudentGroup, error)
	ListCurators(context.Context, string) ([]Curator, error)
	CreateCurator(context.Context, string, string, string, string) (Curator, error)
	AssignCurator(context.Context, string, string, string) (StudentGroup, error)
	RemoveCurator(context.Context, string, string) error
	ListOrganizers(context.Context, string) ([]Organizer, error)
	AssignOrganizerOrganization(context.Context, string, string, string) (Organizer, error)
	CreateOrganizerInvite(context.Context, string, string, []byte, time.Time) (OrganizerInvite, error)
	ListOrganizerInvites(context.Context, string) ([]OrganizerInvite, error)
	RevokeOrganizerInvite(context.Context, string, string) error
	GetAttendanceDashboard(context.Context, string, events.AnalyticsFilter) (AttendanceDashboard, error)
}

type PostgresRepository struct {
	pool *pgxpool.Pool
}

func NewPostgresRepository(pool *pgxpool.Pool) (*PostgresRepository, error) {
	if pool == nil {
		return nil, fmt.Errorf("administration PostgreSQL pool is required")
	}
	return &PostgresRepository{pool: pool}, nil
}

type rowQuerier interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func ensureAdmin(ctx context.Context, queryer rowQuerier, actorID string) error {
	var allowed bool
	if err := queryer.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM users WHERE id=$1 AND role='admin')", actorID).Scan(&allowed); err != nil {
		return fmt.Errorf("verify administrator: %w", err)
	}
	if !allowed {
		return events.NewAPIError(http.StatusForbidden, "forbidden", "Administrator access is required.", nil)
	}
	return nil
}

func beginAdminTx(ctx context.Context, pool *pgxpool.Pool, actorID string) (pgx.Tx, error) {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("begin administration transaction: %w", err)
	}
	if err := ensureAdmin(ctx, tx, actorID); err != nil {
		_ = tx.Rollback(ctx)
		return nil, err
	}
	return tx, nil
}

func (r *PostgresRepository) ListPublicGroups(ctx context.Context) ([]GroupOption, error) {
	rows, err := r.pool.Query(ctx, "SELECT id::text,name FROM student_groups ORDER BY lower(name),id")
	if err != nil {
		return nil, fmt.Errorf("list public student groups: %w", err)
	}
	defer rows.Close()
	items := make([]GroupOption, 0)
	for rows.Next() {
		var item GroupOption
		if err := rows.Scan(&item.ID, &item.Name); err != nil {
			return nil, fmt.Errorf("scan public student group: %w", err)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate public student groups: %w", err)
	}
	return items, nil
}

func (r *PostgresRepository) ListPublicCurators(ctx context.Context) ([]GroupOption, error) {
	rows, err := r.pool.Query(ctx,
		"SELECT g.id::text,c.full_name FROM student_groups g "+
			"JOIN curator_group_assignments a ON a.student_group_id=g.id "+
			"JOIN users c ON c.id=a.curator_id AND c.role='curator' "+
			"ORDER BY lower(c.full_name),c.id,g.id")
	if err != nil {
		return nil, fmt.Errorf("list public curators: %w", err)
	}
	defer rows.Close()
	items := make([]GroupOption, 0)
	for rows.Next() {
		var item GroupOption
		if err := rows.Scan(&item.ID, &item.Name); err != nil {
			return nil, fmt.Errorf("scan public curator: %w", err)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate public curators: %w", err)
	}
	return items, nil
}

func (r *PostgresRepository) ListOrganizations(ctx context.Context, actorID string) ([]Organization, error) {
	if err := ensureAdmin(ctx, r.pool, actorID); err != nil {
		return nil, err
	}
	rows, err := r.pool.Query(ctx,
		"SELECT o.id::text,o.name,COUNT(u.id) FILTER (WHERE u.role='organizer')::int,o.created_at,o.updated_at "+
			"FROM organizations o LEFT JOIN users u ON u.organization_id=o.id "+
			"GROUP BY o.id ORDER BY lower(o.name),o.id")
	if err != nil {
		return nil, fmt.Errorf("list organizations: %w", err)
	}
	defer rows.Close()
	items := make([]Organization, 0)
	for rows.Next() {
		var item Organization
		if err := rows.Scan(&item.ID, &item.Name, &item.OrganizerCount, &item.CreatedAt, &item.UpdatedAt); err != nil {
			return nil, fmt.Errorf("scan organization: %w", err)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate organizations: %w", err)
	}
	return items, nil
}

func (r *PostgresRepository) CreateOrganization(ctx context.Context, actorID, name string) (Organization, error) {
	tx, err := beginAdminTx(ctx, r.pool, actorID)
	if err != nil {
		return Organization{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var item Organization
	err = tx.QueryRow(ctx,
		"INSERT INTO organizations (name) VALUES ($1) RETURNING id::text,name,created_at,updated_at",
		name,
	).Scan(&item.ID, &item.Name, &item.CreatedAt, &item.UpdatedAt)
	if err != nil {
		return Organization{}, translateWriteError(err, "organizations_name_lower_unique", "organization_already_exists")
	}
	if err := tx.Commit(ctx); err != nil {
		return Organization{}, fmt.Errorf("commit organization creation: %w", err)
	}
	return item, nil
}

func (r *PostgresRepository) UpdateOrganization(ctx context.Context, actorID, organizationID, name string) (Organization, error) {
	tx, err := beginAdminTx(ctx, r.pool, actorID)
	if err != nil {
		return Organization{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var item Organization
	err = tx.QueryRow(ctx,
		"UPDATE organizations SET name=$2,updated_at=clock_timestamp() WHERE id=$1 "+
			"RETURNING id::text,name,created_at,updated_at",
		organizationID, name,
	).Scan(&item.ID, &item.Name, &item.CreatedAt, &item.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Organization{}, events.NewAPIError(http.StatusNotFound, "organization_not_found", "The requested organization was not found.", nil)
	}
	if err != nil {
		return Organization{}, translateWriteError(err, "organizations_name_lower_unique", "organization_already_exists")
	}
	if err := tx.QueryRow(ctx, "SELECT COUNT(*)::int FROM users WHERE organization_id=$1 AND role='organizer'", item.ID).Scan(&item.OrganizerCount); err != nil {
		return Organization{}, fmt.Errorf("count assigned organizers: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return Organization{}, fmt.Errorf("commit organization update: %w", err)
	}
	return item, nil
}

func (r *PostgresRepository) ListGroups(ctx context.Context, actorID string) ([]StudentGroup, error) {
	if err := ensureAdmin(ctx, r.pool, actorID); err != nil {
		return nil, err
	}
	rows, err := r.pool.Query(ctx,
		"SELECT g.id::text,g.name,COUNT(DISTINCT s.id)::int,"+
			"c.id::text,c.full_name,CASE WHEN c.email LIKE '%@campus.invalid' THEN '' ELSE c.email END,g.created_at,g.updated_at "+
			"FROM student_groups g "+
			"LEFT JOIN users s ON s.student_group_id=g.id AND s.role='student' "+
			"LEFT JOIN curator_group_assignments a ON a.student_group_id=g.id "+
			"LEFT JOIN users c ON c.id=a.curator_id AND c.role='curator' "+
			"GROUP BY g.id,c.id ORDER BY lower(g.name),g.id")
	if err != nil {
		return nil, fmt.Errorf("list student groups: %w", err)
	}
	defer rows.Close()
	items := make([]StudentGroup, 0)
	for rows.Next() {
		var item StudentGroup
		var curatorID, curatorName, curatorEmail *string
		if err := rows.Scan(&item.ID, &item.Name, &item.StudentCount, &curatorID, &curatorName, &curatorEmail, &item.CreatedAt, &item.UpdatedAt); err != nil {
			return nil, fmt.Errorf("scan student group: %w", err)
		}
		if curatorID != nil && curatorName != nil && curatorEmail != nil {
			item.Curator = &CuratorSummary{ID: *curatorID, FullName: *curatorName, Email: *curatorEmail}
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate student groups: %w", err)
	}
	return items, nil
}

func (r *PostgresRepository) CreateGroup(ctx context.Context, actorID, name string) (StudentGroup, error) {
	tx, err := beginAdminTx(ctx, r.pool, actorID)
	if err != nil {
		return StudentGroup{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var item StudentGroup
	err = tx.QueryRow(ctx,
		"INSERT INTO student_groups (name) VALUES ($1) RETURNING id::text,name,created_at,updated_at",
		name,
	).Scan(&item.ID, &item.Name, &item.CreatedAt, &item.UpdatedAt)
	if err != nil {
		return StudentGroup{}, translateWriteError(err, "student_groups_name_lower_unique", "group_already_exists")
	}
	if err := tx.Commit(ctx); err != nil {
		return StudentGroup{}, fmt.Errorf("commit group creation: %w", err)
	}
	return item, nil
}

func (r *PostgresRepository) UpdateGroup(ctx context.Context, actorID, groupID, name string) (StudentGroup, error) {
	tx, err := beginAdminTx(ctx, r.pool, actorID)
	if err != nil {
		return StudentGroup{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var item StudentGroup
	err = tx.QueryRow(ctx,
		"UPDATE student_groups SET name=$2,updated_at=clock_timestamp() WHERE id=$1 "+
			"RETURNING id::text,name,created_at,updated_at",
		groupID, name,
	).Scan(&item.ID, &item.Name, &item.CreatedAt, &item.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return StudentGroup{}, events.NewAPIError(http.StatusNotFound, "group_not_found", "The requested student group was not found.", nil)
	}
	if err != nil {
		return StudentGroup{}, translateWriteError(err, "student_groups_name_lower_unique", "group_already_exists")
	}
	if _, err := tx.Exec(ctx, "UPDATE users SET student_group=$2 WHERE student_group_id=$1", groupID, name); err != nil {
		return StudentGroup{}, fmt.Errorf("synchronize student group labels: %w", err)
	}
	item, err = scanGroupWithCurator(ctx, tx, groupID)
	if err != nil {
		return StudentGroup{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return StudentGroup{}, fmt.Errorf("commit group update: %w", err)
	}
	return item, nil
}

func (r *PostgresRepository) ListCurators(ctx context.Context, actorID string) ([]Curator, error) {
	if err := ensureAdmin(ctx, r.pool, actorID); err != nil {
		return nil, err
	}
	rows, err := r.pool.Query(ctx,
		"SELECT u.id::text,u.full_name,CASE WHEN u.email LIKE '%@campus.invalid' THEN '' ELSE u.email END,"+
			"COALESCE(string_agg(DISTINCT g.name, ', ' ORDER BY g.name), ''),COUNT(DISTINCT s.id)::int,u.created_at "+
			"FROM users u "+
			"LEFT JOIN curator_group_assignments a ON a.curator_id=u.id "+
			"LEFT JOIN student_groups g ON g.id=a.student_group_id "+
			"LEFT JOIN users s ON s.student_group_id=a.student_group_id AND s.role='student' "+
			"WHERE u.role='curator' GROUP BY u.id ORDER BY lower(u.full_name),u.id")
	if err != nil {
		return nil, fmt.Errorf("list curators: %w", err)
	}
	defer rows.Close()
	items := make([]Curator, 0)
	for rows.Next() {
		var item Curator
		if err := rows.Scan(&item.ID, &item.FullName, &item.Email, &item.GroupName, &item.StudentCount, &item.CreatedAt); err != nil {
			return nil, fmt.Errorf("scan curator: %w", err)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate curators: %w", err)
	}
	return items, nil
}

func (r *PostgresRepository) CreateCurator(ctx context.Context, actorID, fullName, groupName, passwordHash string) (Curator, error) {
	tx, err := beginAdminTx(ctx, r.pool, actorID)
	if err != nil {
		return Curator{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx,
		"SELECT pg_advisory_xact_lock(hashtextextended(lower(regexp_replace(btrim($1), '[[:space:]]+', ' ', 'g')), 0))",
		fullName,
	); err != nil {
		return Curator{}, fmt.Errorf("lock normalized curator name: %w", err)
	}

	var exists bool
	if err := tx.QueryRow(ctx,
		"SELECT EXISTS(SELECT 1 FROM users WHERE role='curator' "+
			"AND lower(regexp_replace(btrim(full_name), '[[:space:]]+', ' ', 'g'))=lower($1))",
		fullName,
	).Scan(&exists); err != nil {
		return Curator{}, fmt.Errorf("check existing curator name: %w", err)
	}
	if exists {
		return Curator{}, events.NewAPIError(http.StatusConflict, "curator_already_exists", "A curator with this full name already exists.", nil)
	}

	var item Curator
	err = tx.QueryRow(ctx,
		"INSERT INTO users (full_name,student_group,student_group_id,email,password_hash,role) "+
			"VALUES ($1,NULL,NULL,concat('curator+',gen_random_uuid()::text,'@campus.invalid'),$2,'curator') "+
			"RETURNING id::text,full_name,created_at",
		fullName, passwordHash,
	).Scan(&item.ID, &item.FullName, &item.CreatedAt)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" && pgErr.ConstraintName == "users_curator_full_name_unique" {
			return Curator{}, events.NewAPIError(http.StatusConflict, "curator_already_exists", "A curator with this full name already exists.", nil)
		}
		return Curator{}, fmt.Errorf("create curator account: %w", err)
	}

	// The administrator supplies the group label. Reuse an existing unassigned
	// group with the same case-insensitive name, or create it in this transaction.
	var groupID string
	err = tx.QueryRow(ctx,
		"INSERT INTO student_groups (name) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id::text",
		groupName,
	).Scan(&groupID)
	if errors.Is(err, pgx.ErrNoRows) {
		err = tx.QueryRow(ctx, "SELECT id::text FROM student_groups WHERE lower(name)=lower($1) FOR UPDATE", groupName).Scan(&groupID)
	}
	if err != nil {
		return Curator{}, fmt.Errorf("create or find curator group: %w", err)
	}

	if _, err := tx.Exec(ctx,
		"INSERT INTO curator_group_assignments (curator_id,student_group_id,assigned_by_admin_id) "+
			"VALUES ($1,$2,$3) ON CONFLICT (student_group_id) DO NOTHING",
		item.ID, groupID, actorID,
	); err != nil {
		return Curator{}, fmt.Errorf("assign curator to administrator-provided group: %w", err)
	}
	var assignedCuratorID string
	if err := tx.QueryRow(ctx,
		"SELECT curator_id::text FROM curator_group_assignments WHERE student_group_id=$1",
		groupID,
	).Scan(&assignedCuratorID); err != nil {
		return Curator{}, fmt.Errorf("verify curator group assignment: %w", err)
	}
	if assignedCuratorID != item.ID {
		return Curator{}, events.NewAPIError(http.StatusConflict, "curator_group_conflict", "A group with this name is already assigned to another curator.", nil)
	}

	item.GroupName = groupName
	item.StudentCount = 0
	if err := tx.Commit(ctx); err != nil {
		return Curator{}, fmt.Errorf("commit curator creation: %w", err)
	}
	return item, nil
}

func (r *PostgresRepository) AssignCurator(ctx context.Context, actorID, groupID, curatorID string) (StudentGroup, error) {
	tx, err := beginAdminTx(ctx, r.pool, actorID)
	if err != nil {
		return StudentGroup{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var groupName string
	err = tx.QueryRow(ctx, "SELECT name FROM student_groups WHERE id=$1 FOR UPDATE", groupID).Scan(&groupName)
	if errors.Is(err, pgx.ErrNoRows) {
		return StudentGroup{}, events.NewAPIError(http.StatusNotFound, "group_not_found", "The requested student group was not found.", nil)
	}
	if err != nil {
		return StudentGroup{}, fmt.Errorf("lock student group: %w", err)
	}
	var curatorRole string
	err = tx.QueryRow(ctx, "SELECT role FROM users WHERE id=$1 FOR UPDATE", curatorID).Scan(&curatorRole)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && curatorRole != "curator") {
		return StudentGroup{}, events.NewAPIError(http.StatusUnprocessableEntity, "invalid_curator", "The selected user is not an active curator account.", map[string]any{"fields": map[string]string{"curatorId": "Choose a user with the curator role."}})
	}
	if err != nil {
		return StudentGroup{}, fmt.Errorf("verify curator: %w", err)
	}
	_, err = tx.Exec(ctx,
		"INSERT INTO curator_group_assignments (curator_id,student_group_id,assigned_by_admin_id) VALUES ($1,$2,$3) "+
			"ON CONFLICT (student_group_id) DO UPDATE SET curator_id=EXCLUDED.curator_id,assigned_by_admin_id=EXCLUDED.assigned_by_admin_id,created_at=clock_timestamp()",
		curatorID, groupID, actorID,
	)
	if err != nil {
		return StudentGroup{}, fmt.Errorf("assign curator to group: %w", err)
	}
	item, err := scanGroupWithCurator(ctx, tx, groupID)
	if err != nil {
		return StudentGroup{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return StudentGroup{}, fmt.Errorf("commit curator assignment: %w", err)
	}
	return item, nil
}

func (r *PostgresRepository) RemoveCurator(ctx context.Context, actorID, groupID string) error {
	tx, err := beginAdminTx(ctx, r.pool, actorID)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var exists bool
	if err := tx.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM student_groups WHERE id=$1)", groupID).Scan(&exists); err != nil {
		return fmt.Errorf("verify student group: %w", err)
	}
	if !exists {
		return events.NewAPIError(http.StatusNotFound, "group_not_found", "The requested student group was not found.", nil)
	}
	if _, err := tx.Exec(ctx, "DELETE FROM curator_group_assignments WHERE student_group_id=$1", groupID); err != nil {
		return fmt.Errorf("remove curator assignment: %w", err)
	}
	return tx.Commit(ctx)
}

func scanGroupWithCurator(ctx context.Context, tx pgx.Tx, groupID string) (StudentGroup, error) {
	var item StudentGroup
	var curatorID, curatorName, curatorEmail *string
	err := tx.QueryRow(ctx,
		"SELECT g.id::text,g.name,COUNT(DISTINCT s.id)::int,c.id::text,c.full_name,CASE WHEN c.email LIKE '%@campus.invalid' THEN '' ELSE c.email END,g.created_at,g.updated_at "+
			"FROM student_groups g "+
			"LEFT JOIN users s ON s.student_group_id=g.id AND s.role='student' "+
			"LEFT JOIN curator_group_assignments a ON a.student_group_id=g.id "+
			"LEFT JOIN users c ON c.id=a.curator_id AND c.role='curator' "+
			"WHERE g.id=$1 GROUP BY g.id,c.id",
		groupID,
	).Scan(&item.ID, &item.Name, &item.StudentCount, &curatorID, &curatorName, &curatorEmail, &item.CreatedAt, &item.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return StudentGroup{}, events.NewAPIError(http.StatusNotFound, "group_not_found", "The requested student group was not found.", nil)
	}
	if err != nil {
		return StudentGroup{}, fmt.Errorf("read assigned student group: %w", err)
	}
	if curatorID != nil && curatorName != nil && curatorEmail != nil {
		item.Curator = &CuratorSummary{ID: *curatorID, FullName: *curatorName, Email: *curatorEmail}
	}
	return item, nil
}

func (r *PostgresRepository) ListOrganizers(ctx context.Context, actorID string) ([]Organizer, error) {
	if err := ensureAdmin(ctx, r.pool, actorID); err != nil {
		return nil, err
	}
	rows, err := r.pool.Query(ctx,
		"SELECT u.id::text,u.full_name,u.email,u.organization_id::text,o.name,u.created_at "+
			"FROM users u LEFT JOIN organizations o ON o.id=u.organization_id "+
			"WHERE u.role='organizer' ORDER BY lower(u.full_name),u.id")
	if err != nil {
		return nil, fmt.Errorf("list organizers: %w", err)
	}
	defer rows.Close()
	items := make([]Organizer, 0)
	for rows.Next() {
		var item Organizer
		if err := rows.Scan(&item.ID, &item.FullName, &item.Email, &item.OrganizationID, &item.OrganizationName, &item.CreatedAt); err != nil {
			return nil, fmt.Errorf("scan organizer: %w", err)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate organizers: %w", err)
	}
	return items, nil
}

func (r *PostgresRepository) AssignOrganizerOrganization(ctx context.Context, actorID, organizerID, organizationID string) (Organizer, error) {
	tx, err := beginAdminTx(ctx, r.pool, actorID)
	if err != nil {
		return Organizer{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var organizerRole string
	err = tx.QueryRow(ctx, "SELECT role FROM users WHERE id=$1 FOR UPDATE", organizerID).Scan(&organizerRole)
	if errors.Is(err, pgx.ErrNoRows) {
		return Organizer{}, events.NewAPIError(http.StatusNotFound, "organizer_not_found", "The requested organizer was not found.", nil)
	}
	if err != nil {
		return Organizer{}, fmt.Errorf("lock organizer account: %w", err)
	}
	if organizerRole != "organizer" {
		return Organizer{}, events.NewAPIError(http.StatusUnprocessableEntity, "invalid_organizer", "The selected user is not an organizer account.", map[string]any{"fields": map[string]string{"organizerId": "Choose a user with the organizer role."}})
	}
	var organizationName string
	err = tx.QueryRow(ctx, "SELECT name FROM organizations WHERE id=$1", organizationID).Scan(&organizationName)
	if errors.Is(err, pgx.ErrNoRows) {
		return Organizer{}, events.NewAPIError(http.StatusNotFound, "organization_not_found", "The requested organization was not found.", nil)
	}
	if err != nil {
		return Organizer{}, fmt.Errorf("verify organization: %w", err)
	}
	var item Organizer
	err = tx.QueryRow(ctx,
		"UPDATE users SET organization_id=$2 WHERE id=$1 "+
			"RETURNING id::text,full_name,email,organization_id::text,created_at",
		organizerID, organizationID,
	).Scan(&item.ID, &item.FullName, &item.Email, &item.OrganizationID, &item.CreatedAt)
	if err != nil {
		return Organizer{}, fmt.Errorf("assign organizer organization: %w", err)
	}
	item.OrganizationName = &organizationName
	if err := tx.Commit(ctx); err != nil {
		return Organizer{}, fmt.Errorf("commit organizer organization assignment: %w", err)
	}
	return item, nil
}

func (r *PostgresRepository) CreateOrganizerInvite(ctx context.Context, actorID, organizationID string, tokenHash []byte, expiresAt time.Time) (OrganizerInvite, error) {
	tx, err := beginAdminTx(ctx, r.pool, actorID)
	if err != nil {
		return OrganizerInvite{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var item OrganizerInvite
	err = tx.QueryRow(ctx,
		"INSERT INTO organizer_invites (organization_id,token_hash,created_by_admin_id,expires_at) "+
			"SELECT o.id,$3,$1,$4 FROM organizations o WHERE o.id=$2 "+
			"RETURNING id::text,organization_id::text,created_at,expires_at,used_at,accepted_by_user_id::text,revoked_at",
		actorID, organizationID, tokenHash, expiresAt,
	).Scan(&item.ID, &item.OrganizationID, &item.CreatedAt, &item.ExpiresAt, &item.UsedAt, &item.AcceptedByUserID, &item.RevokedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return OrganizerInvite{}, events.NewAPIError(http.StatusNotFound, "organization_not_found", "The requested organization was not found.", nil)
	}
	if err != nil {
		return OrganizerInvite{}, fmt.Errorf("create organizer invitation: %w", err)
	}
	if err := tx.QueryRow(ctx, "SELECT name FROM organizations WHERE id=$1", item.OrganizationID).Scan(&item.OrganizationName); err != nil {
		return OrganizerInvite{}, fmt.Errorf("load organizer invitation organization: %w", err)
	}
	item.Status = "active"
	if err := tx.Commit(ctx); err != nil {
		return OrganizerInvite{}, fmt.Errorf("commit organizer invitation: %w", err)
	}
	return item, nil
}

func (r *PostgresRepository) ListOrganizerInvites(ctx context.Context, actorID string) ([]OrganizerInvite, error) {
	if err := ensureAdmin(ctx, r.pool, actorID); err != nil {
		return nil, err
	}
	rows, err := r.pool.Query(ctx,
		"SELECT i.id::text,i.organization_id::text,o.name,i.created_at,i.expires_at,i.used_at,"+
			"i.accepted_by_user_id::text,i.revoked_at,"+
			"CASE WHEN i.revoked_at IS NOT NULL THEN 'revoked' "+
			"WHEN i.used_at IS NOT NULL THEN 'used' "+
			"WHEN i.expires_at<=clock_timestamp() THEN 'expired' ELSE 'active' END "+
			"FROM organizer_invites i JOIN organizations o ON o.id=i.organization_id "+
			"ORDER BY i.created_at DESC,i.id DESC")
	if err != nil {
		return nil, fmt.Errorf("list organizer invitations: %w", err)
	}
	defer rows.Close()
	items := make([]OrganizerInvite, 0)
	for rows.Next() {
		var item OrganizerInvite
		if err := rows.Scan(&item.ID, &item.OrganizationID, &item.OrganizationName, &item.CreatedAt, &item.ExpiresAt, &item.UsedAt, &item.AcceptedByUserID, &item.RevokedAt, &item.Status); err != nil {
			return nil, fmt.Errorf("scan organizer invitation: %w", err)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate organizer invitations: %w", err)
	}
	return items, nil
}

func (r *PostgresRepository) RevokeOrganizerInvite(ctx context.Context, actorID, inviteID string) error {
	tx, err := beginAdminTx(ctx, r.pool, actorID)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	tag, err := tx.Exec(ctx,
		"UPDATE organizer_invites SET revoked_at=clock_timestamp() "+
			"WHERE id=$1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at>clock_timestamp()",
		inviteID,
	)
	if err != nil {
		return fmt.Errorf("revoke organizer invitation: %w", err)
	}
	if tag.RowsAffected() == 0 {
		var exists bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM organizer_invites WHERE id=$1)", inviteID).Scan(&exists); err != nil {
			return fmt.Errorf("check organizer invitation: %w", err)
		}
		if !exists {
			return events.NewAPIError(http.StatusNotFound, "invite_not_found", "The requested invitation was not found.", nil)
		}
		return events.NewAPIError(http.StatusConflict, "invite_not_active", "Only an unused, unexpired invitation can be revoked.", nil)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit organizer invitation revocation: %w", err)
	}
	return nil
}

func translateWriteError(err error, constraint, code string) error {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" && pgErr.ConstraintName == constraint {
		return events.NewAPIError(http.StatusConflict, code, "A record with this name already exists.", nil)
	}
	return err
}

// GetAttendanceDashboard returns system-wide attendance totals and a breakdown
// by every registered student group. Students without a resolvable group are
// kept in a separate "Без группы" bucket so legacy accounts are not omitted.
// GetAttendanceDashboard scopes the population before calculating every metric.
// A selected group never broadens the authenticated administrator's rights; it
// only narrows the aggregate to that exact group.
func (r *PostgresRepository) GetAttendanceDashboard(ctx context.Context, actorID string, filter events.AnalyticsFilter) (AttendanceDashboard, error) {
	if err := ensureAdmin(ctx, r.pool, actorID); err != nil {
		return AttendanceDashboard{}, err
	}

	result := AttendanceDashboard{Groups: make([]AttendanceGroup, 0), Events: make([]AttendanceEvent, 0)}
	groupIndexes := make(map[string]int)

	groupRows, err := r.pool.Query(ctx,
		"SELECT g.id::text,g.name,COUNT(s.id)::int "+
			"FROM student_groups g LEFT JOIN users s ON s.student_group_id=g.id AND s.role='student' "+
			"WHERE ($1='' OR g.id::text=$1) GROUP BY g.id,g.name ORDER BY lower(g.name),g.id",
		filter.GroupID,
	)
	if err != nil {
		return AttendanceDashboard{}, fmt.Errorf("query administrator attendance groups: %w", err)
	}
	for groupRows.Next() {
		var item AttendanceGroup
		if err := groupRows.Scan(&item.ID, &item.Name, &item.StudentCount); err != nil {
			groupRows.Close()
			return AttendanceDashboard{}, fmt.Errorf("scan administrator attendance group: %w", err)
		}
		item.Events = make([]AttendanceEvent, 0)
		item.Students = make([]AttendanceStudent, 0)
		groupIndexes[item.ID] = len(result.Groups)
		result.Groups = append(result.Groups, item)
	}
	if err := groupRows.Err(); err != nil {
		groupRows.Close()
		return AttendanceDashboard{}, fmt.Errorf("iterate administrator attendance groups: %w", err)
	}
	groupRows.Close()

	if filter.GroupID == "" {
		var unassignedCount int
		if err := r.pool.QueryRow(ctx,
			"SELECT COUNT(*)::int FROM users s LEFT JOIN student_groups g ON g.id=s.student_group_id "+
				"WHERE s.role='student' AND g.id IS NULL",
		).Scan(&unassignedCount); err != nil {
			return AttendanceDashboard{}, fmt.Errorf("count students without a registered group: %w", err)
		}
		if unassignedCount > 0 {
			groupIndexes["unassigned"] = len(result.Groups)
			result.Groups = append(result.Groups, AttendanceGroup{ID: "unassigned", Name: "Без группы", StudentCount: unassignedCount,
				Events: make([]AttendanceEvent, 0), Students: make([]AttendanceStudent, 0)})
		}
	}

	// The LEFT JOINs retain students with no activity so the engagement
	// denominator is the full population of the selected group/college.
	studentRows, err := r.pool.Query(ctx,
		"SELECT COALESCE(g.id::text,'unassigned'),s.id::text,s.full_name,"+
			"COUNT(e.id)::int,COUNT(e.id) FILTER (WHERE r.attended)::int "+
			"FROM users s LEFT JOIN student_groups g ON g.id=s.student_group_id "+
			"LEFT JOIN registrations r ON r.student_id=s.id AND r.status='active' "+
			"LEFT JOIN events e ON e.id=r.event_id AND e.status='approved' AND e.ends_at<=clock_timestamp() "+
			"AND ($2::timestamptz IS NULL OR e.starts_at >= $2::timestamptz) "+
			"AND ($3::timestamptz IS NULL OR e.starts_at <= $3::timestamptz) "+
			"AND ($4='' OR e.category=$4) "+
			"WHERE s.role='student' AND ($1='' OR COALESCE(g.id::text,'unassigned')=$1) "+
			"GROUP BY COALESCE(g.id::text,'unassigned'),s.id,s.full_name "+
			"ORDER BY COALESCE(g.id::text,'unassigned'),lower(s.full_name),s.id",
		filter.GroupID, filter.DateFrom, filter.DateTo, filter.Category,
	)
	if err != nil {
		return AttendanceDashboard{}, fmt.Errorf("query administrator student activity: %w", err)
	}
	for studentRows.Next() {
		var groupID string
		var student AttendanceStudent
		if err := studentRows.Scan(&groupID, &student.ID, &student.FullName, &student.Registrations, &student.Visits); err != nil {
			studentRows.Close()
			return AttendanceDashboard{}, fmt.Errorf("scan administrator student activity: %w", err)
		}
		if groupIndex, ok := groupIndexes[groupID]; ok {
			result.Groups[groupIndex].Students = append(result.Groups[groupIndex].Students, student)
		}
	}
	if err := studentRows.Err(); err != nil {
		studentRows.Close()
		return AttendanceDashboard{}, fmt.Errorf("iterate administrator student activity: %w", err)
	}
	studentRows.Close()

	// Event-level data uses exactly the same active-registration, published,
	// completed, period and category predicates as the student-level aggregates.
	rows, err := r.pool.Query(ctx,
		"SELECT COALESCE(g.id::text,'unassigned'),e.id::text,e.title,e.category,e.starts_at,"+
			"COUNT(r.id)::int,COUNT(r.id) FILTER (WHERE r.attended)::int "+
			"FROM users s LEFT JOIN student_groups g ON g.id=s.student_group_id "+
			"JOIN registrations r ON r.student_id=s.id AND r.status='active' "+
			"JOIN events e ON e.id=r.event_id AND e.status='approved' AND e.ends_at<=clock_timestamp() "+
			"AND ($2::timestamptz IS NULL OR e.starts_at >= $2::timestamptz) "+
			"AND ($3::timestamptz IS NULL OR e.starts_at <= $3::timestamptz) "+
			"AND ($4='' OR e.category=$4) "+
			"WHERE s.role='student' AND ($1='' OR COALESCE(g.id::text,'unassigned')=$1) "+
			"GROUP BY COALESCE(g.id::text,'unassigned'),e.id,e.title,e.category,e.starts_at "+
			"ORDER BY e.starts_at DESC,e.title,e.id,COALESCE(g.id::text,'unassigned')",
		filter.GroupID, filter.DateFrom, filter.DateTo, filter.Category,
	)
	if err != nil {
		return AttendanceDashboard{}, fmt.Errorf("query administrator event attendance: %w", err)
	}
	defer rows.Close()
	globalEventIndexes := make(map[string]int)
	for rows.Next() {
		var groupID string
		var item AttendanceEvent
		if err := rows.Scan(&groupID, &item.EventID, &item.EventTitle, &item.Category, &item.EventStartsAt, &item.RegisteredCount, &item.AttendedCount); err != nil {
			return AttendanceDashboard{}, fmt.Errorf("scan administrator event attendance: %w", err)
		}
		item.AttendanceRate = adminAttendanceRate(item.AttendedCount, item.RegisteredCount)
		groupIndex, exists := groupIndexes[groupID]
		if !exists {
			continue
		}
		result.Groups[groupIndex].Events = append(result.Groups[groupIndex].Events, item)
		globalIndex, exists := globalEventIndexes[item.EventID]
		if !exists {
			globalIndex = len(result.Events)
			globalEventIndexes[item.EventID] = globalIndex
			result.Events = append(result.Events, AttendanceEvent{EventID: item.EventID, EventTitle: item.EventTitle, Category: item.Category, EventStartsAt: item.EventStartsAt})
		}
		result.Events[globalIndex].RegisteredCount += item.RegisteredCount
		result.Events[globalIndex].AttendedCount += item.AttendedCount
	}
	if err := rows.Err(); err != nil {
		return AttendanceDashboard{}, fmt.Errorf("iterate administrator event attendance: %w", err)
	}

	result.Statistics.GroupCount = len(result.Groups)
	for i := range result.Groups {
		group := &result.Groups[i]
		for _, student := range group.Students {
			group.RegisteredCount += student.Registrations
			group.AttendedCount += student.Visits
			if student.Registrations > 0 {
				group.UniqueRegisteredCount++
			}
		}
		group.EngagementRate = adminPercentage(group.UniqueRegisteredCount, group.StudentCount)
		group.AttendanceRate = adminPercentage(group.AttendedCount, group.RegisteredCount)
		result.Statistics.StudentCount += group.StudentCount
		result.Statistics.UniqueRegisteredCount += group.UniqueRegisteredCount
		result.Statistics.RegisteredCount += group.RegisteredCount
		result.Statistics.AttendedCount += group.AttendedCount
	}
	for i := range result.Events {
		event := &result.Events[i]
		event.AttendanceRate = adminPercentage(event.AttendedCount, event.RegisteredCount)
	}
	sort.Slice(result.Events, func(i, j int) bool {
		if result.Events[i].EventStartsAt.Equal(result.Events[j].EventStartsAt) {
			return result.Events[i].EventTitle < result.Events[j].EventTitle
		}
		return result.Events[i].EventStartsAt.After(result.Events[j].EventStartsAt)
	})
	result.Statistics.EngagementRate = adminPercentage(result.Statistics.UniqueRegisteredCount, result.Statistics.StudentCount)
	result.Statistics.AttendanceRate = adminPercentage(result.Statistics.AttendedCount, result.Statistics.RegisteredCount)
	return result, nil
}

func adminAttendanceRate(attended, registered int) *float64 {
	return adminPercentage(attended, registered)
}

func adminPercentage(numerator, denominator int) *float64 {
	if denominator <= 0 {
		return nil
	}
	value := math.Round(float64(numerator)*1000/float64(denominator)) / 10
	return &value
}
