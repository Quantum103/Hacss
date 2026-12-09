ALTER TABLE users DROP CONSTRAINT IF EXISTS users_student_group_required;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_student_group_length;
ALTER TABLE users DROP COLUMN IF EXISTS student_group;
