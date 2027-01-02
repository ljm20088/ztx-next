CREATE SCHEMA IF NOT EXISTS iam;
CREATE SCHEMA IF NOT EXISTS audit;

CREATE TABLE iam.platform_admin (
    id UUID PRIMARY KEY,
    username VARCHAR(80) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    mfa_secret_ciphertext TEXT,
    mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    last_login_at TIMESTAMPTZ,
    disabled_at TIMESTAMPTZ,
    CONSTRAINT ck_platform_admin_username CHECK (
        username = trim(username) AND username ~ '^[A-Za-z0-9._-]{3,80}$'
    )
);

CREATE UNIQUE INDEX uq_platform_admin_username_ci
    ON iam.platform_admin (lower(username));

CREATE TABLE iam.platform_admin_session (
    id UUID PRIMARY KEY,
    admin_id UUID NOT NULL REFERENCES iam.platform_admin (id) ON DELETE CASCADE,
    token_hash VARCHAR(128) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    user_agent VARCHAR(512),
    ip_address INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX ix_platform_admin_session_active
    ON iam.platform_admin_session (admin_id, expires_at DESC)
    WHERE revoked_at IS NULL;

CREATE TABLE iam.platform_login_attempt (
    key_hash CHAR(64) PRIMARY KEY,
    failed_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
    window_started_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    locked_until TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE audit.platform_security_event (
    id UUID PRIMARY KEY,
    admin_id UUID REFERENCES iam.platform_admin (id),
    event_type VARCHAR(48) NOT NULL,
    outcome VARCHAR(24) NOT NULL CHECK (outcome IN ('SUCCESS', 'FAILURE', 'DENIED')),
    source_ip INET,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX ix_platform_security_event_time
    ON audit.platform_security_event (occurred_at DESC);

CREATE TABLE platform.tenant (
    id UUID PRIMARY KEY,
    code VARCHAR(40) NOT NULL,
    name VARCHAR(160) NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    database_name VARCHAR(63) NOT NULL UNIQUE,
    last_error TEXT,
    provisioning_lease_until TIMESTAMPTZ,
    provisioned_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uq_platform_tenant_code UNIQUE (code),
    CONSTRAINT ck_platform_tenant_code CHECK (
        code = lower(code) AND code ~ '^[a-z][a-z0-9_-]{1,39}$'
    ),
    CONSTRAINT ck_platform_tenant_name CHECK (length(trim(name)) BETWEEN 2 AND 160),
    CONSTRAINT ck_platform_tenant_status CHECK (
        status IN ('PENDING', 'PROVISIONING', 'ACTIVE', 'INACTIVE', 'FAILED')
    ),
    CONSTRAINT ck_platform_tenant_database_name CHECK (
        database_name ~ '^(ztx_[0-9a-f]{8}|ztx_t_[0-9a-f]{8})$'
    )
);

CREATE INDEX ix_platform_tenant_status
    ON platform.tenant (status, updated_at DESC);

CREATE TABLE platform.tenant_provisioning_task (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES platform.tenant (id),
    status VARCHAR(16) NOT NULL,
    attempt INTEGER NOT NULL CHECK (attempt > 0),
    error_message TEXT,
    started_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    completed_at TIMESTAMPTZ,
    CONSTRAINT ck_platform_tenant_task_status CHECK (
        status IN ('RUNNING', 'SUCCEEDED', 'FAILED')
    )
);

CREATE INDEX ix_platform_tenant_task_tenant
    ON platform.tenant_provisioning_task (tenant_id, started_at DESC);

CREATE TABLE audit.tenant_event (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES platform.tenant (id),
    actor_admin_id UUID NOT NULL REFERENCES iam.platform_admin (id),
    action VARCHAR(48) NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX ix_platform_tenant_event_time
    ON audit.tenant_event (tenant_id, occurred_at DESC);
