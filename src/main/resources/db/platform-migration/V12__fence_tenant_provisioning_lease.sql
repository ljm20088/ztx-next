ALTER TABLE platform.tenant
    ADD COLUMN provisioning_task_id UUID
        REFERENCES platform.tenant_provisioning_task (id)
        DEFERRABLE INITIALLY DEFERRED;

CREATE INDEX ix_platform_tenant_provisioning_task
    ON platform.tenant (provisioning_task_id)
    WHERE provisioning_task_id IS NOT NULL;
