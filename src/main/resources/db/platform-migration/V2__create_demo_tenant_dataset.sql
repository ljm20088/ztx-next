CREATE TABLE platform.demo_tenant_dataset (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    dataset_key VARCHAR(80) NOT NULL,
    dataset_version VARCHAR(32) NOT NULL,
    seed_key VARCHAR(80) NOT NULL,
    tenant_id UUID NOT NULL UNIQUE REFERENCES platform.tenant (id) ON DELETE CASCADE,
    database_name VARCHAR(63) NOT NULL UNIQUE,
    admin_username VARCHAR(80) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uq_demo_tenant_seed UNIQUE (dataset_key, dataset_version, seed_key),
    CONSTRAINT ck_demo_tenant_database_name CHECK (
        database_name ~ '^(ztx_[0-9a-f]{8}|ztx_t_[0-9a-f]{8})$'
    )
);

CREATE INDEX ix_demo_tenant_dataset_scope
    ON platform.demo_tenant_dataset (dataset_key, dataset_version);
