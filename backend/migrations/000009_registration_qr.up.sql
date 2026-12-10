ALTER TABLE registrations
    ADD COLUMN qr_token text NOT NULL DEFAULT (
        replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
    ),
    ADD COLUMN qr_attended_at timestamptz,
    ADD CONSTRAINT registrations_qr_token_unique UNIQUE (qr_token),
    ADD CONSTRAINT registrations_qr_token_format CHECK (qr_token ~ '^[0-9a-f]{64}$'),
    ADD CONSTRAINT registrations_qr_requires_attendance CHECK (qr_attended_at IS NULL OR attended);
