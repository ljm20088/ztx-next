CREATE SCHEMA IF NOT EXISTS mfg;

CREATE TABLE mfg.work_order (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    name VARCHAR(64) NOT NULL,
    subject VARCHAR(200) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'Planned',
    planned_start_date DATE,
    version BIGINT NOT NULL DEFAULT 1,
    created_by UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    modified_by UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    modified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_work_order_tenant_name UNIQUE (tenant_id, name),
    CONSTRAINT ck_work_order_status CHECK (status IN ('Planned', 'Released', 'In Progress', 'Completed', 'Cancelled')),
    CONSTRAINT ck_work_order_version CHECK (version > 0)
);

CREATE INDEX ix_work_order_tenant_created
    ON mfg.work_order (tenant_id, created_at DESC, id DESC);

CREATE TABLE mfg.work_order_task (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    work_order_id UUID NOT NULL,
    line_no INTEGER NOT NULL,
    operation VARCHAR(200) NOT NULL,
    work_center VARCHAR(100),
    planned_hours NUMERIC(20, 6),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT fk_work_order_task_parent
        FOREIGN KEY (work_order_id) REFERENCES mfg.work_order(id) ON DELETE CASCADE,
    CONSTRAINT uq_work_order_task_line UNIQUE (work_order_id, line_no),
    CONSTRAINT ck_work_order_task_hours CHECK (planned_hours IS NULL OR planned_hours >= 0)
);

CREATE INDEX ix_work_order_task_parent
    ON mfg.work_order_task (tenant_id, work_order_id, line_no);
