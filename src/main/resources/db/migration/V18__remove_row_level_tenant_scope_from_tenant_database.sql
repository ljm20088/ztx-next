-- A tenant database is the isolation boundary. Row-level tenant_id columns are redundant.
-- Reconcile legacy prototype defaults before removing their tenant dimension.
DO $$
DECLARE
    prototype_tenant_id UUID := '00000000-0000-0000-0000-000000000001';
BEGIN
    -- Keep tenant-customized numbering rules instead of their prototype defaults.
    DELETE FROM platform.document_number_rule AS seed
    USING platform.document_number_rule AS current_rule
    WHERE seed.tenant_id = prototype_tenant_id
      AND current_rule.tenant_id <> prototype_tenant_id
      AND current_rule.doctype = seed.doctype;

    IF EXISTS (
        SELECT 1
        FROM platform.document_number_rule
        GROUP BY doctype
        HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION 'Cannot remove document_number_rule.tenant_id: duplicate DocType rules remain';
    END IF;

    -- Preserve tenant-customized currency and unit rows when they replace a prototype seed.
    DELETE FROM md.currency AS seed
    USING md.currency AS current_currency
    WHERE seed.tenant_id = prototype_tenant_id
      AND current_currency.tenant_id <> prototype_tenant_id
      AND current_currency.currency_code = seed.currency_code;

    DELETE FROM md.unit AS seed
    USING md.unit AS current_unit
    WHERE seed.tenant_id = prototype_tenant_id
      AND current_unit.tenant_id <> prototype_tenant_id
      AND current_unit.unit_code = seed.unit_code;

    IF EXISTS (SELECT 1 FROM md.currency GROUP BY currency_code HAVING COUNT(*) > 1) THEN
        RAISE EXCEPTION 'Cannot remove md.currency.tenant_id: duplicate currency codes remain';
    END IF;

    IF EXISTS (SELECT 1 FROM md.unit GROUP BY unit_code HAVING COUNT(*) > 1) THEN
        RAISE EXCEPTION 'Cannot remove md.unit.tenant_id: duplicate unit codes remain';
    END IF;

    -- A counter is monotonic. If legacy tenant scopes created duplicate keys, retain the highest value.
    WITH ranked AS (
        SELECT
            ctid,
            ROW_NUMBER() OVER (
                PARTITION BY doctype, period_key
                ORDER BY current_value DESC, tenant_id
            ) AS row_no
        FROM platform.document_number_counter
    )
    DELETE FROM platform.document_number_counter AS counter
    USING ranked
    WHERE counter.ctid = ranked.ctid
      AND ranked.row_no > 1;

    -- Dataset registrations must be unambiguous once their tenant dimension is removed.
    IF EXISTS (
        SELECT 1
        FROM platform.demo_dataset_record
        GROUP BY dataset_key, dataset_version, seed_key
        HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION 'Cannot remove demo_dataset_record.tenant_id: duplicate dataset seed keys require reconciliation';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM platform.demo_dataset_record
        GROUP BY dataset_key, dataset_version, doctype, document_id
        HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION 'Cannot remove demo_dataset_record.tenant_id: duplicate document registrations require reconciliation';
    END IF;
END $$;

-- Restore ordinary foreign keys after the old composite tenant-scoped keys were removed.
ALTER TABLE pur.purchase_order
    ADD CONSTRAINT fk_purchase_order_supplier
    FOREIGN KEY (supplier_id) REFERENCES md.supplier (id);

ALTER TABLE pur.purchase_order_line
    ADD CONSTRAINT fk_purchase_order_line_item
    FOREIGN KEY (item_id) REFERENCES md.item (id);

-- Purchase orders and their lines are scoped by this database.
ALTER TABLE pur.purchase_order
    DROP CONSTRAINT IF EXISTS uq_purchase_order_tenant_name;
DROP INDEX IF EXISTS pur.ix_purchase_order_tenant_created;
DROP INDEX IF EXISTS pur.ix_purchase_order_tenant_status;
ALTER TABLE pur.purchase_order DROP COLUMN tenant_id;
CREATE INDEX IF NOT EXISTS ix_purchase_order_status
    ON pur.purchase_order (status);

DROP INDEX IF EXISTS pur.ix_purchase_order_line_item;
DROP INDEX IF EXISTS pur.ix_purchase_order_line_tenant_parent_line_no;
ALTER TABLE pur.purchase_order_line DROP COLUMN tenant_id;
CREATE INDEX IF NOT EXISTS ix_purchase_order_line_item
    ON pur.purchase_order_line (item_id);

-- Master data and manufacturing documents are likewise database-local.
ALTER TABLE md.supplier
    DROP CONSTRAINT IF EXISTS uq_supplier_tenant_id,
    DROP CONSTRAINT IF EXISTS uq_supplier_tenant_name,
    DROP CONSTRAINT IF EXISTS uq_supplier_tenant_code;
ALTER TABLE md.supplier DROP COLUMN tenant_id;

ALTER TABLE md.item
    DROP CONSTRAINT IF EXISTS uq_item_tenant_id,
    DROP CONSTRAINT IF EXISTS uq_item_tenant_name,
    DROP CONSTRAINT IF EXISTS uq_item_tenant_code;
ALTER TABLE md.item DROP COLUMN tenant_id;

ALTER TABLE mfg.work_order
    DROP CONSTRAINT IF EXISTS uq_work_order_tenant_name;
DROP INDEX IF EXISTS mfg.ix_work_order_tenant_created;
ALTER TABLE mfg.work_order DROP COLUMN tenant_id;

DROP INDEX IF EXISTS mfg.ix_work_order_task_parent;
DROP INDEX IF EXISTS mfg.ix_work_order_task_tenant_parent_line_no;
ALTER TABLE mfg.work_order_task DROP COLUMN tenant_id;

-- External references are unique within the tenant database.
ALTER TABLE md.currency
    DROP CONSTRAINT IF EXISTS uq_currency_tenant_code;
ALTER TABLE md.currency DROP COLUMN tenant_id;
ALTER TABLE md.currency
    ADD CONSTRAINT uq_currency_code UNIQUE (currency_code);

ALTER TABLE md.unit
    DROP CONSTRAINT IF EXISTS uq_unit_tenant_code;
ALTER TABLE md.unit DROP COLUMN tenant_id;
ALTER TABLE md.unit
    ADD CONSTRAINT uq_unit_code UNIQUE (unit_code);

-- Option dictionaries already have database-local parent/value uniqueness from V16.
ALTER TABLE md.option_dictionary DROP COLUMN tenant_id;
ALTER TABLE md.option_dictionary_item DROP COLUMN tenant_id;

-- Demo seed registrations are local to this database.
ALTER TABLE platform.demo_dataset_record
    DROP CONSTRAINT IF EXISTS uq_demo_dataset_seed,
    DROP CONSTRAINT IF EXISTS uq_demo_dataset_document;
DROP INDEX IF EXISTS platform.ix_demo_dataset_record_scope;
ALTER TABLE platform.demo_dataset_record DROP COLUMN tenant_id;
ALTER TABLE platform.demo_dataset_record
    ADD CONSTRAINT uq_demo_dataset_seed
    UNIQUE (dataset_key, dataset_version, seed_key),
    ADD CONSTRAINT uq_demo_dataset_document
    UNIQUE (dataset_key, dataset_version, doctype, document_id);
CREATE INDEX ix_demo_dataset_record_scope
    ON platform.demo_dataset_record (dataset_key, dataset_version, doctype);

-- Numbering rules and counters are also local to this database.
ALTER TABLE platform.document_number_rule
    DROP CONSTRAINT IF EXISTS pk_document_number_rule;
ALTER TABLE platform.document_number_rule DROP COLUMN tenant_id;
ALTER TABLE platform.document_number_rule
    ADD CONSTRAINT pk_document_number_rule PRIMARY KEY (doctype);

ALTER TABLE platform.document_number_counter
    DROP CONSTRAINT IF EXISTS pk_document_number_counter;
ALTER TABLE platform.document_number_counter DROP COLUMN tenant_id;
ALTER TABLE platform.document_number_counter
    ADD CONSTRAINT pk_document_number_counter PRIMARY KEY (doctype, period_key);
