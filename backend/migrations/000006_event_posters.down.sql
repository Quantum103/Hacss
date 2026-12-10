ALTER TABLE events DROP CONSTRAINT IF EXISTS events_poster_key_allowed;
ALTER TABLE events DROP COLUMN IF EXISTS poster_key;
