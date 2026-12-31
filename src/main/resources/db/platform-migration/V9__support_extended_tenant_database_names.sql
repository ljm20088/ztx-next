-- 新建租户数据库名使用 16 位十六进制后缀；继续兼容所有已登记的旧格式。
ALTER TABLE platform.tenant
    DROP CONSTRAINT IF EXISTS ck_platform_tenant_database_name,
    ADD CONSTRAINT ck_platform_tenant_database_name
        CHECK (database_name ~ '^(ztx_[0-9a-f]{8}|ztx_t_[0-9a-f]{8}|ztx_[0-9a-f]{16})$');

ALTER TABLE platform.demo_tenant_dataset
    DROP CONSTRAINT IF EXISTS ck_demo_tenant_database_name,
    ADD CONSTRAINT ck_demo_tenant_database_name
        CHECK (
            database_name IS NULL
            OR database_name ~ '^(ztx_[0-9a-f]{8}|ztx_t_[0-9a-f]{8}|ztx_[0-9a-f]{16})$'
        );
