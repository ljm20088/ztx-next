CREATE TABLE iam.platform_login_reservation (
    reservation_id UUID PRIMARY KEY,
    key_hash CHAR(64) NOT NULL REFERENCES iam.platform_login_attempt (key_hash) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX ix_platform_login_reservation_key_expiry
    ON iam.platform_login_reservation (key_hash, expires_at);

ALTER TABLE iam.platform_login_attempt
    DROP COLUMN in_flight_count;
