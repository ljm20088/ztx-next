-- Document identity is UUID id; code is the optional business identifier / child sort key.
-- Keep V1-V8 immutable: migrate existing business identifiers and child row order here.

-- Purchase orders used name as their public number.
ALTER TABLE pur.purchase_order ADD COLUMN code VARCHAR(140);
UPDATE pur.purchase_order SET code = name WHERE code IS NULL;
ALTER TABLE pur.purchase_order ALTER COLUMN code SET NOT NULL;
ALTER TABLE pur.purchase_order DROP CONSTRAINT IF EXISTS uq_purchase_order_tenant_name;
ALTER TABLE pur.purchase_order ADD CONSTRAINT ix_purchase_order_tenant_code UNIQUE (tenant_id, code);
ALTER TABLE pur.purchase_order DROP COLUMN name;

-- Master data already had business-specific code columns; move their values to the common code.
ALTER TABLE md.supplier ADD COLUMN code VARCHAR(140);
UPDATE md.supplier SET code = supplier_code WHERE code IS NULL;
ALTER TABLE md.supplier ALTER COLUMN code SET NOT NULL;
ALTER TABLE md.supplier DROP CONSTRAINT IF EXISTS uq_supplier_tenant_name;
ALTER TABLE md.supplier DROP CONSTRAINT IF EXISTS uq_supplier_tenant_code;
ALTER TABLE md.supplier ADD CONSTRAINT ix_supplier_tenant_code UNIQUE (tenant_id, code);
ALTER TABLE md.supplier DROP COLUMN name;
ALTER TABLE md.supplier DROP COLUMN supplier_code;

ALTER TABLE md.item ADD COLUMN code VARCHAR(140);
UPDATE md.item SET code = item_code WHERE code IS NULL;
ALTER TABLE md.item ALTER COLUMN code SET NOT NULL;
ALTER TABLE md.item DROP CONSTRAINT IF EXISTS uq_item_tenant_name;
ALTER TABLE md.item DROP CONSTRAINT IF EXISTS uq_item_tenant_code;
ALTER TABLE md.item ADD CONSTRAINT ix_item_tenant_code UNIQUE (tenant_id, code);
ALTER TABLE md.item DROP COLUMN name;
ALTER TABLE md.item DROP COLUMN item_code;

-- Work orders keep their old visible identifier as the new code.
ALTER TABLE mfg.work_order ADD COLUMN code VARCHAR(140);
UPDATE mfg.work_order SET code = name WHERE code IS NULL;
ALTER TABLE mfg.work_order ALTER COLUMN code SET NOT NULL;
ALTER TABLE mfg.work_order DROP CONSTRAINT IF EXISTS uq_work_order_tenant_name;
ALTER TABLE mfg.work_order ADD CONSTRAINT ix_work_order_tenant_code UNIQUE (tenant_id, code);
ALTER TABLE mfg.work_order DROP COLUMN name;

-- Child row numbers become sortable, parent-scoped codes (0010, 0020, ...).
ALTER TABLE pur.purchase_order_line ADD COLUMN code VARCHAR(140);
UPDATE pur.purchase_order_line
SET code = lpad((line_no * 10)::text, 6, '0')
WHERE code IS NULL;
ALTER TABLE pur.purchase_order_line ALTER COLUMN code SET NOT NULL;
ALTER TABLE pur.purchase_order_line DROP CONSTRAINT IF EXISTS uq_purchase_order_line_number;
DROP INDEX IF EXISTS pur.ix_purchase_order_line_parent;
ALTER TABLE pur.purchase_order_line DROP COLUMN line_no;
ALTER TABLE pur.purchase_order_line
    ADD CONSTRAINT ix_purchase_order_line_parent_code UNIQUE (purchase_order_id, code);
CREATE INDEX ix_purchase_order_line_tenant_parent_code
    ON pur.purchase_order_line (tenant_id, purchase_order_id, code);

ALTER TABLE mfg.work_order_task ADD COLUMN code VARCHAR(140);
UPDATE mfg.work_order_task
SET code = lpad((line_no * 10)::text, 6, '0')
WHERE code IS NULL;
ALTER TABLE mfg.work_order_task ALTER COLUMN code SET NOT NULL;
ALTER TABLE mfg.work_order_task DROP CONSTRAINT IF EXISTS uq_work_order_task_line;
DROP INDEX IF EXISTS mfg.ix_work_order_task_parent;
ALTER TABLE mfg.work_order_task DROP COLUMN line_no;
ALTER TABLE mfg.work_order_task
    ADD CONSTRAINT ix_work_order_task_parent_code UNIQUE (work_order_id, code);
CREATE INDEX ix_work_order_task_tenant_parent_code
    ON mfg.work_order_task (tenant_id, work_order_id, code);

-- These tables are created by Metadata Schema Synchronizer, not by the baseline migrations.
-- They may not exist in a fresh database yet, so migrate them only when present.
DO $$
BEGIN
    IF to_regclass('mtn.maintenance_request') IS NOT NULL THEN
        ALTER TABLE mtn.maintenance_request ADD COLUMN IF NOT EXISTS code VARCHAR(140);
        IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'mtn' AND table_name = 'maintenance_request' AND column_name = 'name'
        ) THEN
            UPDATE mtn.maintenance_request SET code = name WHERE code IS NULL;
        END IF;
        ALTER TABLE mtn.maintenance_request DROP CONSTRAINT IF EXISTS ix_maintenance_request_tenant_name;
        ALTER TABLE mtn.maintenance_request DROP COLUMN IF EXISTS name;
        ALTER TABLE mtn.maintenance_request ALTER COLUMN code SET NOT NULL;
        ALTER TABLE mtn.maintenance_request
            ADD CONSTRAINT ix_maintenance_request_tenant_code UNIQUE (tenant_id, code);
    END IF;

    IF to_regclass('mtn.maintenance_request_task') IS NOT NULL THEN
        ALTER TABLE mtn.maintenance_request_task ADD COLUMN IF NOT EXISTS code VARCHAR(140);
        IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'mtn' AND table_name = 'maintenance_request_task' AND column_name = 'line_no'
        ) THEN
            UPDATE mtn.maintenance_request_task
            SET code = lpad((line_no * 10)::text, 6, '0')
            WHERE code IS NULL;
        END IF;
        ALTER TABLE mtn.maintenance_request_task DROP CONSTRAINT IF EXISTS ix_maintenance_request_task_parent_line;
        DROP INDEX IF EXISTS mtn.ix_maintenance_request_task_tenant_parent_line;
        ALTER TABLE mtn.maintenance_request_task DROP COLUMN IF EXISTS line_no;
        ALTER TABLE mtn.maintenance_request_task ALTER COLUMN code SET NOT NULL;
        ALTER TABLE mtn.maintenance_request_task
            ADD CONSTRAINT ix_maintenance_request_task_parent_code UNIQUE (maintenance_request_id, code);
        CREATE INDEX ix_maintenance_request_task_tenant_parent_code
            ON mtn.maintenance_request_task (tenant_id, maintenance_request_id, code);
    END IF;
END $$;
