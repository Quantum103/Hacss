ALTER TABLE events DROP CONSTRAINT events_poster_key_allowed;
ALTER TABLE events ADD CONSTRAINT events_poster_key_allowed
    CHECK (poster_key IN ('cinema', 'lab', 'court', 'career', 'photo', 'sensor', 'portfolio', 'podcast', 'chess', 'garden', 'night-photo', 'game-jam', 'fencing', 'print', 'ux', 'language', 'synth'));
