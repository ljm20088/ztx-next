-- Track the last accepted TOTP time-step to prevent code replay.
ALTER TABLE iam.platform_admin
    ADD COLUMN mfa_last_counter BIGINT,
    ADD CONSTRAINT ck_platform_admin_mfa_last_counter_non_negative
        CHECK (mfa_last_counter IS NULL OR mfa_last_counter >= 0);
