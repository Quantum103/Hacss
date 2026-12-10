CREATE TABLE event_review_reports (
    event_id uuid PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
    report jsonb NOT NULL,
    generated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
