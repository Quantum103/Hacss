DROP TABLE IF EXISTS organizer_invites;
DROP TABLE IF EXISTS curator_group_assignments;
DROP INDEX IF EXISTS users_student_group_id_idx;
DROP INDEX IF EXISTS users_organization_id_idx;
ALTER TABLE users DROP COLUMN IF EXISTS student_group_id;
ALTER TABLE users DROP COLUMN IF EXISTS organization_id;
DROP TABLE IF EXISTS student_groups;
DROP TABLE IF EXISTS organizations;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_allowed;
ALTER TABLE users
    ADD CONSTRAINT users_role_allowed
    CHECK (role IN ('student', 'organizer', 'admin'));
