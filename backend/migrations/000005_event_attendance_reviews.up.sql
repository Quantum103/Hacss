-- Students can confirm attendance after an approved event has finished.
-- Reviews are stored privately and are linked to the exact registration that
-- was marked as attended. Each registration can have at most one review.
ALTER TABLE registrations
    ADD COLUMN attended boolean NOT NULL DEFAULT false;

CREATE TABLE event_reviews (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    registration_id uuid NOT NULL REFERENCES registrations(id) ON DELETE RESTRICT,
    rating smallint NOT NULL,
    advantages text NOT NULL DEFAULT '',
    disadvantages text NOT NULL DEFAULT '',
    wishes text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT event_reviews_rating_range CHECK (rating BETWEEN 1 AND 5),
    CONSTRAINT event_reviews_text_length CHECK (
        char_length(advantages) <= 5000
        AND char_length(disadvantages) <= 5000
        AND char_length(wishes) <= 5000
    ),
    CONSTRAINT event_reviews_registration_unique UNIQUE (registration_id)
);

CREATE INDEX event_reviews_created_at_idx
    ON event_reviews (created_at DESC, id);
