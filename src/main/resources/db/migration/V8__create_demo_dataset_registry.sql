CREATE SCHEMA IF NOT EXISTS platform;

-- Demo ownership is tracked separately from business documents.
-- A seed key is stable across runs; document_id is the ID returned by DocumentRuntime.
CREATE TABLE platform.demo_dataset_record (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    dataset_key VARCHAR(80) NOT NULL,
    dataset_version VARCHAR(32) NOT NULL,
    seed_key VARCHAR(160) NOT NULL,
    tenant_id UUID NOT NULL,
    doctype VARCHAR(80) NOT NULL,
    document_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_demo_dataset_seed UNIQUE (dataset_key, dataset_version, tenant_id, seed_key),
    CONSTRAINT uq_demo_dataset_document UNIQUE (dataset_key, dataset_version, tenant_id, doctype, document_id)
);

CREATE INDEX ix_demo_dataset_record_scope
    ON platform.demo_dataset_record (dataset_key, dataset_version, tenant_id, doctype);
