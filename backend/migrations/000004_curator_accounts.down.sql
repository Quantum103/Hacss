DROP INDEX IF EXISTS users_curator_full_name_unique;

ALTER TABLE users DROP CONSTRAINT users_student_group_length;
ALTER TABLE student_groups DROP CONSTRAINT student_groups_name_length;

ALTER TABLE users ALTER COLUMN student_group TYPE varchar(64);
ALTER TABLE student_groups ALTER COLUMN name TYPE varchar(64);

ALTER TABLE users
    ADD CONSTRAINT users_student_group_length
    CHECK (student_group IS NULL OR char_length(btrim(student_group)) BETWEEN 1 AND 64);
ALTER TABLE student_groups
    ADD CONSTRAINT student_groups_name_length
    CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 64);
