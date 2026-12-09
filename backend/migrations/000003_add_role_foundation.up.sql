-- Role, organization, and curator foundations.
-- Existing student_group text values are preserved and backfilled into a registry.
-- Existing organizer accounts remain valid with a nullable organization_id so an
-- administrator can assign them during the organization rollout.

ALTER TABLE users DROP CONSTRAINT users_role_allowed;
ALTER TABLE users
    ADD CONSTRAINT users_role_allowed
    CHECK (role IN ('student', 'organizer', 'curator', 'admin'));

CREATE TABLE organizations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name varchar(160) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT organizations_name_length
        CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 160)
);
CREATE UNIQUE INDEX organizations_name_lower_unique ON organizations (lower(name));

CREATE TABLE student_groups (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name varchar(64) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT student_groups_name_length
        CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 64)
);
CREATE UNIQUE INDEX student_groups_name_lower_unique ON student_groups (lower(name));

ALTER TABLE users
    ADD COLUMN organization_id uuid REFERENCES organizations(id) ON DELETE RESTRICT,
    ADD COLUMN student_group_id uuid REFERENCES student_groups(id) ON DELETE RESTRICT;

INSERT INTO student_groups (name)
SELECT DISTINCT btrim(student_group)
FROM users
WHERE student_group IS NOT NULL AND btrim(student_group) <> ''
ON CONFLICT DO NOTHING;

UPDATE users AS u
SET student_group_id = g.id
FROM student_groups AS g
WHERE u.student_group IS NOT NULL
  AND lower(btrim(u.student_group)) = lower(g.name);

CREATE INDEX users_organization_id_idx ON users (organization_id)
    WHERE organization_id IS NOT NULL;
CREATE INDEX users_student_group_id_idx ON users (student_group_id)
    WHERE student_group_id IS NOT NULL;

-- A group can have only one primary curator. A curator may be assigned to
-- multiple groups. Role and actor checks are enforced by the service layer.
CREATE TABLE curator_group_assignments (
    curator_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    student_group_id uuid NOT NULL REFERENCES student_groups(id) ON DELETE RESTRICT,
    assigned_by_admin_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (curator_id, student_group_id),
    CONSTRAINT curator_group_single_primary UNIQUE (student_group_id)
);
CREATE INDEX curator_group_assignments_curator_idx
    ON curator_group_assignments (curator_id, created_at DESC);

-- Invitation tokens are random, one-use bearer secrets. Only SHA-256 hashes
-- are stored. Creation and consumption HTTP flows are introduced in later phases.
CREATE TABLE organizer_invites (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    token_hash bytea NOT NULL UNIQUE,
    created_by_admin_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    accepted_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
    revoked_at timestamptz,
    CONSTRAINT organizer_invites_token_hash_length CHECK (octet_length(token_hash) = 32),
    CONSTRAINT organizer_invites_expiry_after_creation CHECK (expires_at > created_at),
    CONSTRAINT organizer_invites_use_consistent CHECK (
        (used_at IS NULL AND accepted_by_user_id IS NULL)
        OR (used_at IS NOT NULL AND accepted_by_user_id IS NOT NULL)
    ),
    CONSTRAINT organizer_invites_used_or_revoked CHECK (used_at IS NULL OR revoked_at IS NULL)
);
CREATE INDEX organizer_invites_organization_created_idx
    ON organizer_invites (organization_id, created_at DESC);
CREATE INDEX organizer_invites_active_expiry_idx
    ON organizer_invites (expires_at)
    WHERE used_at IS NULL AND revoked_at IS NULL;
