ALTER TABLE iam.platform_login_attempt
    ADD COLUMN in_flight_count INTEGER NOT NULL DEFAULT 0 CHECK (in_flight_count >= 0);
