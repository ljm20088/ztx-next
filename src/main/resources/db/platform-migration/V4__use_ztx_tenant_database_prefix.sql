-- 新租户数据库使用 ztx_t_ 前缀；保留旧 ztx_ 格式以兼容已开通租户。
ALTER TABLE platform.tenant
    DROP CONSTRAINT IF EXISTS ck_platform_tenant_database_name,
    ADD CONSTRAINT ck_platform_tenant_database_name
        CHECK (database_name ~ '^(ztx_[0-9a-f]{8}|ztx_t_[0-9a-f]{8})$');

ALTER TABLE platform.demo_tenant_dataset
    DROP CONSTRAINT IF EXISTS ck_demo_tenant_database_name,
    ADD CONSTRAINT ck_demo_tenant_database_name
        CHECK (database_name IS NULL OR database_name ~ '^(ztx_[0-9a-f]{8}|ztx_t_[0-9a-f]{8})$');
