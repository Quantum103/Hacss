ALTER TABLE events DROP CONSTRAINT events_poster_key_allowed;
UPDATE events SET poster_key=CASE category WHEN 'sports' THEN 'court' WHEN 'cultural' THEN 'cinema' WHEN 'career' THEN 'career' ELSE 'lab' END
WHERE poster_key NOT IN ('cinema', 'lab', 'court', 'career', 'photo', 'sensor', 'portfolio');
ALTER TABLE events ADD CONSTRAINT events_poster_key_allowed
    CHECK (poster_key IN ('cinema', 'lab', 'court', 'career', 'photo', 'sensor', 'portfolio'));
