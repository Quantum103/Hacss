-- Persist the exact local CampusFlow poster selected for each event.
-- Keep existing rows on their former category-based cover for compatibility.
ALTER TABLE events ADD COLUMN poster_key varchar(32) NOT NULL DEFAULT 'lab';

UPDATE events
SET poster_key = CASE category
    WHEN 'sports' THEN 'court'
    WHEN 'cultural' THEN 'cinema'
    WHEN 'career' THEN 'career'
    ELSE 'lab'
END;

ALTER TABLE events
    ADD CONSTRAINT events_poster_key_allowed
    CHECK (poster_key IN ('cinema', 'lab', 'court', 'career', 'photo', 'sensor', 'portfolio'));
