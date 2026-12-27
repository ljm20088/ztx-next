ALTER TABLE platform.tenant
    RENAME COLUMN code TO tenant_code;

ALTER TABLE platform.tenant
    RENAME COLUMN name TO tenant_name;

ALTER TABLE platform.tenant
    RENAME COLUMN updated_at TO modified_at;

ALTER TABLE platform.tenant
    ADD COLUMN version BIGINT NOT NULL DEFAULT 1,
    ADD COLUMN created_by UUID REFERENCES iam.platform_admin (id),
    ADD COLUMN modified_by UUID REFERENCES iam.platform_admin (id),
    ADD CONSTRAINT ck_platform_tenant_version CHECK (version > 0);

-- 既有租户必须补齐 Runtime 审计身份；租户只能由平台管理员创建。
UPDATE platform.tenant AS tenant
SET created_by = admin.id,
    modified_by = admin.id
FROM (
    SELECT id
    FROM iam.platform_admin
    ORDER BY created_at, id
    LIMIT 1
) AS admin
WHERE tenant.created_by IS NULL
   OR tenant.modified_by IS NULL;

ALTER TABLE platform.tenant
    ALTER COLUMN created_by SET NOT NULL,
    ALTER COLUMN modified_by SET NOT NULL;
