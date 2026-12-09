package auth

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Repository interface {
	CreateStudentWithSession(ctx context.Context, fullName, group, email, passwordHash string, session SessionToCreate) (User, error)
	FindUserByEmail(ctx context.Context, email string) (UserRecord, error)
	CreateSession(ctx context.Context, userID string, session SessionToCreate) error
	FindActiveSession(ctx context.Context, tokenHash []byte) (SessionRecord, error)
	RotateCSRF(ctx context.Context, sessionID string, csrfHash []byte) error
	GetCSRFHash(ctx context.Context, sessionID string) ([]byte, error)
	RevokeSession(ctx context.Context, sessionID string) error
	CreatePrivilegedUser(ctx context.Context, fullName, email, passwordHash string, role Role) error
}

type PostgresRepository struct{ pool *pgxpool.Pool }

func NewPostgresRepository(pool *pgxpool.Pool) *PostgresRepository {
	return &PostgresRepository{pool: pool}
}

func (r *PostgresRepository) CreateStudentWithSession(ctx context.Context, fullName, group, email, passwordHash string, session SessionToCreate) (User, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return User{}, fmt.Errorf("begin registration transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	// Keep the group registry in sync while preserving the existing registration
	// form contract. Group names are case-insensitive and the first stored spelling
	// becomes the canonical display value.
	if _, err := tx.Exec(ctx, "INSERT INTO student_groups (name) VALUES ($1) ON CONFLICT DO NOTHING", group); err != nil {
		return User{}, fmt.Errorf("ensure student group exists: %w", err)
	}

	var user User
	query := "INSERT INTO users (full_name, student_group, student_group_id, email, password_hash, role) " +
		"SELECT $1, g.name, g.id, $3, $4, 'student' FROM student_groups g WHERE lower(g.name)=lower($2) " +
		"RETURNING id::text, email, full_name, student_group, student_group_id::text, organization_id::text, role, created_at"
	err = tx.QueryRow(ctx, query, fullName, group, email, passwordHash).Scan(
		&user.ID, &user.Email, &user.FullName, &user.Group, &user.GroupID, &user.OrganizationID, &user.Role, &user.CreatedAt,
	)
	if err != nil {
		return User{}, translatePostgresError(err)
	}
	_, err = tx.Exec(ctx, "INSERT INTO sessions (user_id, token_hash, csrf_token_hash, expires_at) VALUES ($1,$2,$3,$4)", user.ID, session.TokenHash, session.CSRFHash, session.ExpiresAt)
	if err != nil {
		return User{}, fmt.Errorf("create registration session: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return User{}, fmt.Errorf("commit registration transaction: %w", err)
	}
	return user, nil
}

func (r *PostgresRepository) FindUserByEmail(ctx context.Context, email string) (UserRecord, error) {
	var record UserRecord
	query := "SELECT id::text,email,full_name,student_group,student_group_id::text,organization_id::text,role,created_at,password_hash FROM users WHERE email=$1"
	err := r.pool.QueryRow(ctx, query, email).Scan(
		&record.ID, &record.Email, &record.FullName, &record.Group, &record.GroupID, &record.OrganizationID,
		&record.Role, &record.CreatedAt, &record.PasswordHash,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return UserRecord{}, ErrNotFound
	}
	if err != nil {
		return UserRecord{}, fmt.Errorf("find user by email: %w", err)
	}
	return record, nil
}
func (r *PostgresRepository) CreateSession(ctx context.Context, userID string, session SessionToCreate) error {
	_, err := r.pool.Exec(ctx, "INSERT INTO sessions (user_id,token_hash,csrf_token_hash,expires_at) VALUES ($1,$2,$3,$4)", userID, session.TokenHash, session.CSRFHash, session.ExpiresAt)
	if err != nil {
		return fmt.Errorf("create session: %w", err)
	}
	return nil
}
func (r *PostgresRepository) FindActiveSession(ctx context.Context, tokenHash []byte) (SessionRecord, error) {
	var result SessionRecord
	query := "SELECT s.id::text,s.csrf_token_hash,u.id::text,u.email,u.full_name,u.student_group," +
		"u.student_group_id::text,u.organization_id::text,u.role,u.created_at " +
		"FROM sessions s JOIN users u ON u.id=s.user_id " +
		"WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()"
	err := r.pool.QueryRow(ctx, query, tokenHash).Scan(
		&result.SessionID, &result.CSRFHash, &result.User.ID, &result.User.Email, &result.User.FullName,
		&result.User.Group, &result.User.GroupID, &result.User.OrganizationID, &result.User.Role, &result.User.CreatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return SessionRecord{}, ErrInvalidSession
	}
	if err != nil {
		return SessionRecord{}, fmt.Errorf("find active session: %w", err)
	}
	return result, nil
}
func (r *PostgresRepository) RotateCSRF(ctx context.Context, sessionID string, csrfHash []byte) error {
	tag, err := r.pool.Exec(ctx, "UPDATE sessions SET csrf_token_hash=$2,last_seen_at=clock_timestamp() WHERE id=$1 AND revoked_at IS NULL AND expires_at>clock_timestamp()", sessionID, csrfHash)
	if err != nil {
		return fmt.Errorf("rotate csrf token: %w", err)
	}
	if tag.RowsAffected() != 1 {
		return ErrInvalidSession
	}
	return nil
}
func (r *PostgresRepository) GetCSRFHash(ctx context.Context, sessionID string) ([]byte, error) {
	var hash []byte
	err := r.pool.QueryRow(ctx, "SELECT csrf_token_hash FROM sessions WHERE id=$1 AND revoked_at IS NULL AND expires_at>clock_timestamp()", sessionID).Scan(&hash)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrInvalidSession
	}
	if err != nil {
		return nil, fmt.Errorf("read csrf hash: %w", err)
	}
	return hash, nil
}
func (r *PostgresRepository) RevokeSession(ctx context.Context, sessionID string) error {
	tag, err := r.pool.Exec(ctx, "UPDATE sessions SET revoked_at=clock_timestamp() WHERE id=$1 AND revoked_at IS NULL", sessionID)
	if err != nil {
		return fmt.Errorf("revoke session: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrInvalidSession
	}
	return nil
}
func (r *PostgresRepository) CreatePrivilegedUser(ctx context.Context, fullName, email, passwordHash string, role Role) error {
	_, err := r.pool.Exec(ctx, "INSERT INTO users (full_name,student_group,email,password_hash,role) VALUES ($1,NULL,$2,$3,$4)", fullName, email, passwordHash, role)
	if err != nil {
		return translatePostgresError(err)
	}
	return nil
}
func translatePostgresError(err error) error {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" && pgErr.ConstraintName == "users_email_unique" {
		return ErrEmailAlreadyExists
	}
	return err
}
