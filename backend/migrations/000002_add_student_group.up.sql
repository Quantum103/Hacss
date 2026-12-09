ALTER TABLE users
    ADD COLUMN student_group varchar(64);

ALTER TABLE users
    ADD CONSTRAINT users_student_group_length
    CHECK (student_group IS NULL OR char_length(btrim(student_group)) BETWEEN 1 AND 64);

-- NOT VALID preserves legacy rows without inventing a group, while PostgreSQL
-- enforces this rule for every newly inserted or updated student row.
ALTER TABLE users
    ADD CONSTRAINT users_student_group_required
    CHECK (role <> 'student' OR student_group IS NOT NULL) NOT VALID;
