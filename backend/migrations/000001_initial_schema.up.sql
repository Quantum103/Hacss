CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email varchar(254) NOT NULL,
    password_hash text NOT NULL,
    full_name varchar(120) NOT NULL,
    role varchar(16) NOT NULL DEFAULT 'student',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT users_email_unique UNIQUE (email),
    CONSTRAINT users_email_normalized CHECK (email = lower(btrim(email))),
    CONSTRAINT users_full_name_length CHECK (char_length(full_name) BETWEEN 1 AND 120),
    CONSTRAINT users_role_allowed CHECK (role IN ('student', 'organizer', 'admin'))
);

CREATE TABLE sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash bytea NOT NULL UNIQUE,
    csrf_token_hash bytea NOT NULL,
    expires_at timestamptz NOT NULL,
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT sessions_token_hash_length CHECK (octet_length(token_hash) = 32),
    CONSTRAINT sessions_csrf_hash_length CHECK (octet_length(csrf_token_hash) = 32),
    CONSTRAINT sessions_expiry_after_creation CHECK (expires_at > created_at)
);

CREATE TABLE events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organizer_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    title varchar(160) NOT NULL,
    description text NOT NULL,
    category varchar(20) NOT NULL,
    location varchar(255) NOT NULL,
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    capacity integer,
    status varchar(16) NOT NULL DEFAULT 'draft',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT events_category_allowed CHECK (
        category IN ('educational', 'sports', 'cultural', 'career')
    ),
    CONSTRAINT events_status_allowed CHECK (
        status IN ('draft', 'pending', 'approved', 'rejected')
    ),
    CONSTRAINT events_capacity_positive CHECK (capacity IS NULL OR capacity > 0),
    CONSTRAINT events_time_order CHECK (ends_at > starts_at)
);

CREATE TABLE registrations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id uuid NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
    student_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    status varchar(16) NOT NULL DEFAULT 'active',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    cancelled_at timestamptz,
    CONSTRAINT registrations_status_allowed CHECK (status IN ('active', 'cancelled')),
    CONSTRAINT registrations_cancelled_consistent CHECK (
        (status = 'active' AND cancelled_at IS NULL)
        OR (status = 'cancelled' AND cancelled_at IS NOT NULL)
    )
);

CREATE TABLE moderation_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id uuid NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
    actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    actor_role varchar(16) NOT NULL,
    from_status varchar(16) NOT NULL,
    to_status varchar(16) NOT NULL,
    comment text,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT moderation_actor_role_allowed
        CHECK (actor_role IN ('organizer', 'admin')),
    CONSTRAINT moderation_from_status_allowed CHECK (
        from_status IN ('draft', 'pending', 'approved', 'rejected')
    ),
    CONSTRAINT moderation_to_status_allowed CHECK (
        to_status IN ('draft', 'pending', 'approved', 'rejected')
    ),
    CONSTRAINT moderation_status_changed CHECK (from_status <> to_status),
    CONSTRAINT moderation_rejection_reason_required CHECK (
        to_status <> 'rejected' OR length(btrim(coalesce(comment, ''))) > 0
    )
);

CREATE INDEX sessions_user_id_idx ON sessions(user_id);
CREATE INDEX sessions_active_expiry_idx ON sessions(expires_at)
    WHERE revoked_at IS NULL;

CREATE INDEX events_public_starts_at_idx ON events(starts_at, id)
    WHERE status = 'approved';
CREATE INDEX events_organizer_updated_at_idx
    ON events(organizer_id, updated_at DESC, id);
CREATE INDEX events_moderation_queue_idx ON events(created_at, id)
    WHERE status = 'pending';

CREATE INDEX registrations_student_created_at_idx
    ON registrations(student_id, created_at DESC, id);
CREATE UNIQUE INDEX registrations_one_active_per_event_student_idx
    ON registrations(event_id, student_id) WHERE status = 'active';

CREATE INDEX moderation_logs_event_created_at_idx
    ON moderation_logs(event_id, created_at DESC, id);
