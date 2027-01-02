-- Business tables live in one database per tenant. Their uniqueness and
-- parent-child integrity must therefore be scoped to the database, not tenant_id.
-- Keep tenant_id columns for now: seed and numbering ownership are migrated separately.

-- Remove cross-tenant composite references before dropping the referenced
-- (tenant_id, id) uniqueness from master data.
ALTER TABLE pur.purchase_order DROP CONSTRAINT IF EXISTS fk_purchase_order_supplier;
ALTER TABLE pur.purchase_order_line DROP CONSTRAINT IF EXISTS fk_purchase_order_line_item;

-- Main-document business identifiers are unique within this tenant database.
ALTER TABLE pur.purchase_order DROP CONSTRAINT IF EXISTS ix_purchase_order_tenant_purchase_order_no;
ALTER TABLE pur.purchase_order
    ADD CONSTRAINT ix_purchase_order_unique_purchase_order_no UNIQUE (purchase_order_no);

ALTER TABLE md.supplier DROP CONSTRAINT IF EXISTS ix_supplier_tenant_supplier_code;
ALTER TABLE md.supplier
    ADD CONSTRAINT ix_supplier_unique_supplier_code UNIQUE (supplier_code);

ALTER TABLE md.item DROP CONSTRAINT IF EXISTS ix_item_tenant_item_code;
ALTER TABLE md.item
    ADD CONSTRAINT ix_item_unique_item_code UNIQUE (item_code);

ALTER TABLE mfg.work_order DROP CONSTRAINT IF EXISTS ix_work_order_tenant_work_order_no;
ALTER TABLE mfg.work_order
    ADD CONSTRAINT ix_work_order_unique_work_order_no UNIQUE (work_order_no);

-- Child line numbers are unique within their parent document.
ALTER TABLE pur.purchase_order_line DROP CONSTRAINT IF EXISTS ix_purchase_order_line_parent_line_no;
ALTER TABLE pur.purchase_order_line
    ADD CONSTRAINT ix_purchase_order_line_parent_line_no
    UNIQUE (purchase_order_id, line_no);
DROP INDEX IF EXISTS pur.ix_purchase_order_line_tenant_parent_line_no;
DROP INDEX IF EXISTS pur.ix_purchase_order_line_parent;

ALTER TABLE mfg.work_order_task DROP CONSTRAINT IF EXISTS ix_work_order_task_parent_line_no;
ALTER TABLE mfg.work_order_task
    ADD CONSTRAINT ix_work_order_task_parent_line_no
    UNIQUE (work_order_id, line_no);
DROP INDEX IF EXISTS mfg.ix_work_order_task_tenant_parent_line_no;

-- Runtime-created default indexes no longer include tenant_id.
DROP INDEX IF EXISTS pur.ix_purchase_order_tenant_created;
CREATE INDEX IF NOT EXISTS ix_purchase_order_created
    ON pur.purchase_order (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS ix_supplier_created
    ON md.supplier (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS ix_item_created
    ON md.item (created_at DESC, id DESC);

DROP INDEX IF EXISTS mfg.ix_work_order_tenant_created;
CREATE INDEX IF NOT EXISTS ix_work_order_created
    ON mfg.work_order (created_at DESC, id DESC);
