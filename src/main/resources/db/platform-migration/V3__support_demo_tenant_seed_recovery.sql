ALTER TABLE platform.demo_tenant_dataset
    ALTER COLUMN tenant_id DROP NOT NULL,
    ALTER COLUMN database_name DROP NOT NULL;

ALTER TABLE platform.demo_tenant_dataset
    ADD COLUMN status VARCHAR(16) NOT NULL DEFAULT 'READY',
    ADD CONSTRAINT ck_demo_tenant_dataset_status
        CHECK (status IN ('CREATING', 'READY'));
