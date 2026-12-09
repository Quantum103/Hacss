-- Curator accounts are provisioned by administrators. The legacy group relation
-- remains internal for existing student records, while each curator receives a
-- matching group so students can select the curator directly by full name.
ALTER TABLE users DROP CONSTRAINT users_student_group_length;
ALTER TABLE student_groups DROP CONSTRAINT student_groups_name_length;

ALTER TABLE users ALTER COLUMN student_group TYPE varchar(120);
ALTER TABLE student_groups ALTER COLUMN name TYPE varchar(120);

ALTER TABLE users
    ADD CONSTRAINT users_student_group_length
    CHECK (student_group IS NULL OR char_length(btrim(student_group)) BETWEEN 1 AND 120);
ALTER TABLE student_groups
    ADD CONSTRAINT student_groups_name_length
    CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 120);

CREATE UNIQUE INDEX users_curator_full_name_unique
    ON users (lower(btrim(full_name)))
    WHERE role = 'curator';

INSERT INTO student_groups (name)
SELECT btrim(full_name)
FROM users
WHERE role = 'curator'
ON CONFLICT DO NOTHING;

-- Existing installations may already have curator accounts. Attach each to its
-- same-name group when an administrator account is available for the audit FK.
INSERT INTO curator_group_assignments (curator_id, student_group_id, assigned_by_admin_id)
SELECT c.id, g.id, a.id
FROM users c
JOIN student_groups g ON lower(g.name) = lower(btrim(c.full_name))
CROSS JOIN LATERAL (
    SELECT id
    FROM users
    WHERE role = 'admin'
    ORDER BY created_at, id
    LIMIT 1
) a
WHERE c.role = 'curator'
ON CONFLICT DO NOTHING;
