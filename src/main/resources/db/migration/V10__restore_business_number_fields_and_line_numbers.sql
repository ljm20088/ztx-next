-- Replace the temporary common code column introduced by V9 with
-- explicit business-number fields and restore integer child line numbers.
-- V1-V9 remain immutable.

-- Main documents: preserve every existing visible number.
ALTER TABLE pur.purchase_order ADD COLUMN purchase_order_no VARCHAR(140);
UPDATE pur.purchase_order SET purchase_order_no = code;
ALTER TABLE pur.purchase_order ALTER COLUMN purchase_order_no SET NOT NULL;
ALTER TABLE pur.purchase_order DROP CONSTRAINT IF EXISTS ix_purchase_order_tenant_code;
ALTER TABLE pur.purchase_order DROP COLUMN code;
ALTER TABLE pur.purchase_order
    ADD CONSTRAINT ix_purchase_order_tenant_purchase_order_no UNIQUE (tenant_id, purchase_order_no);

ALTER TABLE md.supplier ADD COLUMN supplier_code VARCHAR(140);
UPDATE md.supplier SET supplier_code = code;
ALTER TABLE md.supplier ALTER COLUMN supplier_code SET NOT NULL;
ALTER TABLE md.supplier DROP CONSTRAINT IF EXISTS ix_supplier_tenant_code;
ALTER TABLE md.supplier DROP COLUMN code;
ALTER TABLE md.supplier
    ADD CONSTRAINT ix_supplier_tenant_supplier_code UNIQUE (tenant_id, supplier_code);

ALTER TABLE md.item ADD COLUMN item_code VARCHAR(140);
UPDATE md.item SET item_code = code;
ALTER TABLE md.item ALTER COLUMN item_code SET NOT NULL;
ALTER TABLE md.item DROP CONSTRAINT IF EXISTS ix_item_tenant_code;
ALTER TABLE md.item DROP COLUMN code;
ALTER TABLE md.item
    ADD CONSTRAINT ix_item_tenant_item_code UNIQUE (tenant_id, item_code);

ALTER TABLE mfg.work_order ADD COLUMN work_order_no VARCHAR(140);
UPDATE mfg.work_order SET work_order_no = code;
ALTER TABLE mfg.work_order ALTER COLUMN work_order_no SET NOT NULL;
ALTER TABLE mfg.work_order DROP CONSTRAINT IF EXISTS ix_work_order_tenant_code;
ALTER TABLE mfg.work_order DROP COLUMN code;
ALTER TABLE mfg.work_order
    ADD CONSTRAINT ix_work_order_tenant_work_order_no UNIQUE (tenant_id, work_order_no);

-- Child rows: preserve the previous code order, but store it as a semantic integer line number.
ALTER TABLE pur.purchase_order_line ADD COLUMN line_no INTEGER;
WITH ordered AS (
    SELECT id, row_number() OVER (PARTITION BY purchase_order_id ORDER BY code)::INTEGER AS line_no
    FROM pur.purchase_order_line
)
UPDATE pur.purchase_order_line target
SET line_no = ordered.line_no
FROM ordered
WHERE target.id = ordered.id;
ALTER TABLE pur.purchase_order_line ALTER COLUMN line_no SET NOT NULL;
ALTER TABLE pur.purchase_order_line DROP CONSTRAINT IF EXISTS ix_purchase_order_line_parent_code;
DROP INDEX IF EXISTS pur.ix_purchase_order_line_tenant_parent_code;
ALTER TABLE pur.purchase_order_line DROP COLUMN code;
ALTER TABLE pur.purchase_order_line
    ADD CONSTRAINT ix_purchase_order_line_parent_line_no
    UNIQUE (tenant_id, purchase_order_id, line_no);
CREATE INDEX ix_purchase_order_line_tenant_parent_line_no
    ON pur.purchase_order_line (tenant_id, purchase_order_id, line_no);

ALTER TABLE mfg.work_order_task ADD COLUMN line_no INTEGER;
WITH ordered AS (
    SELECT id, row_number() OVER (PARTITION BY work_order_id ORDER BY code)::INTEGER AS line_no
    FROM mfg.work_order_task
)
UPDATE mfg.work_order_task target
SET line_no = ordered.line_no
FROM ordered
WHERE target.id = ordered.id;
ALTER TABLE mfg.work_order_task ALTER COLUMN line_no SET NOT NULL;
ALTER TABLE mfg.work_order_task DROP CONSTRAINT IF EXISTS ix_work_order_task_parent_code;
DROP INDEX IF EXISTS mfg.ix_work_order_task_tenant_parent_code;
ALTER TABLE mfg.work_order_task DROP COLUMN code;
ALTER TABLE mfg.work_order_task
    ADD CONSTRAINT ix_work_order_task_parent_line_no
    UNIQUE (tenant_id, work_order_id, line_no);
CREATE INDEX ix_work_order_task_tenant_parent_line_no
    ON mfg.work_order_task (tenant_id, work_order_id, line_no);

-- Metadata-created maintenance tables may not exist before Schema Synchronizer runs.
DO $$
BEGIN
    IF to_regclass('mtn.maintenance_request') IS NOT NULL THEN
        ALTER TABLE mtn.maintenance_request ADD COLUMN IF NOT EXISTS maintenance_request_no VARCHAR(140);
        UPDATE mtn.maintenance_request
        SET maintenance_request_no = code
        WHERE maintenance_request_no IS NULL;
        ALTER TABLE mtn.maintenance_request ALTER COLUMN maintenance_request_no SET NOT NULL;
        ALTER TABLE mtn.maintenance_request DROP CONSTRAINT IF EXISTS ix_maintenance_request_tenant_code;
        ALTER TABLE mtn.maintenance_request DROP COLUMN IF EXISTS code;
        ALTER TABLE mtn.maintenance_request
            ADD CONSTRAINT ix_maintenance_request_tenant_maintenance_request_no
            UNIQUE (tenant_id, maintenance_request_no);
    END IF;

    IF to_regclass('mtn.maintenance_request_task') IS NOT NULL THEN
        ALTER TABLE mtn.maintenance_request_task ADD COLUMN IF NOT EXISTS line_no INTEGER;
        IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'mtn' AND table_name = 'maintenance_request_task' AND column_name = 'code'
        ) THEN
            WITH ordered AS (
                SELECT id, row_number() OVER (
                    PARTITION BY maintenance_request_id ORDER BY code
                )::INTEGER AS line_no
                FROM mtn.maintenance_request_task
            )
            UPDATE mtn.maintenance_request_task target
            SET line_no = ordered.line_no
            FROM ordered
            WHERE target.id = ordered.id AND target.line_no IS NULL;
        END IF;
        ALTER TABLE mtn.maintenance_request_task ALTER COLUMN line_no SET NOT NULL;
        ALTER TABLE mtn.maintenance_request_task DROP CONSTRAINT IF EXISTS ix_maintenance_request_task_parent_code;
        DROP INDEX IF EXISTS mtn.ix_maintenance_request_task_tenant_parent_code;
        ALTER TABLE mtn.maintenance_request_task DROP COLUMN IF EXISTS code;
        ALTER TABLE mtn.maintenance_request_task
            ADD CONSTRAINT ix_maintenance_request_task_parent_line_no
            UNIQUE (tenant_id, maintenance_request_id, line_no);
        CREATE INDEX ix_maintenance_request_task_tenant_parent_line_no
            ON mtn.maintenance_request_task (tenant_id, maintenance_request_id, line_no);
    END IF;
END $$;

CREATE TABLE platform.document_number_rule (
    tenant_id UUID NOT NULL,
    doctype VARCHAR(80) NOT NULL,
    number_field VARCHAR(80) NOT NULL,
    mode VARCHAR(16) NOT NULL,
    pattern VARCHAR(160),
    reset_period VARCHAR(16) NOT NULL DEFAULT 'NEVER',
    allow_edit_after_create BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    modified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT pk_document_number_rule PRIMARY KEY (tenant_id, doctype),
    CONSTRAINT ck_document_number_rule_mode CHECK (mode IN ('AUTO', 'MANUAL')),
    CONSTRAINT ck_document_number_rule_reset CHECK (reset_period IN ('NEVER', 'YEARLY')),
    CONSTRAINT ck_document_number_rule_pattern CHECK (
        (mode = 'AUTO' AND pattern IS NOT NULL) OR (mode = 'MANUAL' AND pattern IS NULL)
    )
);

CREATE TABLE platform.document_number_counter (
    tenant_id UUID NOT NULL,
    doctype VARCHAR(80) NOT NULL,
    period_key VARCHAR(16) NOT NULL,
    current_value BIGINT NOT NULL DEFAULT 0,
    modified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT pk_document_number_counter PRIMARY KEY (tenant_id, doctype, period_key),
    CONSTRAINT ck_document_number_counter_value CHECK (current_value >= 0)
);

-- Prototype tenant defaults. Supplier and Item stay manually numbered.
INSERT INTO platform.document_number_rule
    (tenant_id, doctype, number_field, mode, pattern, reset_period, allow_edit_after_create)
VALUES
    ('00000000-0000-0000-0000-000000000001', 'Purchase Order', 'purchase_order_no', 'AUTO', 'PO{YY}{SEQ:4}', 'YEARLY', FALSE),
    ('00000000-0000-0000-0000-000000000001', 'Supplier', 'supplier_code', 'MANUAL', NULL, 'NEVER', FALSE),
    ('00000000-0000-0000-0000-000000000001', 'Item', 'item_code', 'MANUAL', NULL, 'NEVER', FALSE),
    ('00000000-0000-0000-0000-000000000001', 'Work Order', 'work_order_no', 'AUTO', 'WO{YY}{SEQ:4}', 'YEARLY', FALSE),
    ('00000000-0000-0000-0000-000000000001', 'Maintenance Request', 'maintenance_request_no', 'AUTO', 'MR{YY}{SEQ:4}', 'YEARLY', FALSE)
ON CONFLICT (tenant_id, doctype) DO NOTHING;
