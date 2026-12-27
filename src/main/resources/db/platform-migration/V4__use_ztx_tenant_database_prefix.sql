-- 租户数据库统一使用 ztx_ 前缀；同时兼容已初始化的控制面数据库升级。
ALTER TABLE platform.tenant
    DROP CONSTRAINT IF EXISTS ck_platform_tenant_database_name,
    ADD CONSTRAINT ck_platform_tenant_database_name
        CHECK (database_name ~ '^ztx_[a-z0-9_]{1,48}$');

ALTER TABLE platform.demo_tenant_dataset
    DROP CONSTRAINT IF EXISTS ck_demo_tenant_database_name,
    ADD CONSTRAINT ck_demo_tenant_database_name
        CHECK (database_name IS NULL OR database_name ~ '^ztx_[a-z0-9_]{1,48}$');
