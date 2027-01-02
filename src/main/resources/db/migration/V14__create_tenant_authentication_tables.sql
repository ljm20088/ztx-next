-- 租户数据库只保存当前租户自身的身份与会话。
-- 租户注册、数据库路由和开通状态属于独立控制面数据库，不在此处重复建模。
CREATE SCHEMA IF NOT EXISTS iam;
CREATE SCHEMA IF NOT EXISTS audit;

CREATE TABLE platform.tenant_info (
    id UUID PRIMARY KEY,
    code VARCHAR(40) NOT NULL UNIQUE,
    name VARCHAR(160) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT ck_tenant_info_code CHECK (
        code = lower(code) AND code ~ '^[a-z][a-z0-9_-]{1,39}$'
    )
);

CREATE TABLE iam.tenant_user (
    id UUID PRIMARY KEY,
    username VARCHAR(80) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(32) NOT NULL DEFAULT 'TENANT_USER',
    status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    last_login_at TIMESTAMPTZ,
    disabled_at TIMESTAMPTZ,
    CONSTRAINT ck_tenant_user_role CHECK (role IN ('TENANT_ADMIN', 'TENANT_USER')),
    CONSTRAINT ck_tenant_user_status CHECK (status IN ('ACTIVE', 'DISABLED')),
    CONSTRAINT ck_tenant_user_username CHECK (
        username = trim(username) AND username ~ '^[A-Za-z0-9._-]{3,80}$'
    )
);

CREATE UNIQUE INDEX uq_tenant_user_username_ci ON iam.tenant_user (lower(username));

CREATE TABLE iam.tenant_admin_setup_token (
    id UUID PRIMARY KEY,
    token_hash CHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX ix_tenant_admin_setup_token_expiry
    ON iam.tenant_admin_setup_token (expires_at)
    WHERE consumed_at IS NULL;

CREATE TABLE iam.tenant_session (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES iam.tenant_user (id) ON DELETE CASCADE,
    token_hash CHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    user_agent VARCHAR(512),
    ip_address INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX ix_tenant_session_user_active
    ON iam.tenant_session (user_id, expires_at DESC)
    WHERE revoked_at IS NULL;

CREATE TABLE iam.tenant_login_attempt (
    key_hash CHAR(64) PRIMARY KEY,
    failed_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
    window_started_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    locked_until TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE audit.tenant_security_event (
    id UUID PRIMARY KEY,
    user_id UUID REFERENCES iam.tenant_user (id),
    event_type VARCHAR(48) NOT NULL,
    outcome VARCHAR(24) NOT NULL CHECK (outcome IN ('SUCCESS', 'FAILURE', 'DENIED')),
    source_ip INET,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX ix_tenant_security_event_time
    ON audit.tenant_security_event (occurred_at DESC);
