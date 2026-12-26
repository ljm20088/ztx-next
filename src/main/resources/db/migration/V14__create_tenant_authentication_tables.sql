CREATE SCHEMA IF NOT EXISTS platform;

-- 企业身份属于当前客户数据库；tenant_id 仍是逻辑账套隔离键，不建立跨客户身份中心。
CREATE TABLE platform.tenant (
    id UUID PRIMARY KEY,
    code VARCHAR(40) NOT NULL,
    display_name VARCHAR(200) NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
    setup_token_hash VARCHAR(64),
    setup_expires_at TIMESTAMPTZ,
    setup_consumed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_tenant_code CHECK (code = lower(code) AND code ~ '^[a-z0-9][a-z0-9_-]{1,39}$'),
    CONSTRAINT ck_tenant_status CHECK (status IN ('ACTIVE', 'DISABLED')),
    CONSTRAINT ck_tenant_setup_state CHECK (
        (setup_token_hash IS NULL AND setup_expires_at IS NULL)
        OR (setup_token_hash IS NOT NULL AND setup_expires_at IS NOT NULL)
    )
);

CREATE UNIQUE INDEX uq_tenant_code_ci ON platform.tenant (lower(code));

CREATE TABLE platform.tenant_user (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES platform.tenant (id),
    username VARCHAR(80) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(32) NOT NULL DEFAULT 'TENANT_ADMIN',
    status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    modified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_tenant_user_username UNIQUE (tenant_id, username),
    CONSTRAINT uq_tenant_user_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT ck_tenant_user_role CHECK (role IN ('TENANT_ADMIN', 'TENANT_USER')),
    CONSTRAINT ck_tenant_user_status CHECK (status IN ('ACTIVE', 'DISABLED')),
    CONSTRAINT ck_tenant_user_username CHECK (length(trim(username)) BETWEEN 3 AND 80)
);

CREATE TABLE platform.tenant_session (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL,
    user_id UUID NOT NULL,
    token_hash VARCHAR(64) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT fk_tenant_session_user
        FOREIGN KEY (tenant_id, user_id)
        REFERENCES platform.tenant_user (tenant_id, id),
    CONSTRAINT uq_tenant_session_token_hash UNIQUE (token_hash)
);

CREATE INDEX ix_tenant_session_user_active
    ON platform.tenant_session (tenant_id, user_id, expires_at)
    WHERE revoked_at IS NULL;
