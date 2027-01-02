-- Child DocType foreign-key names are derived by SchemaPlanner from the
-- child table name and the parent_fk suffix. Keep the historical FK definitions,
-- but align their names so runtime validation recognizes the migrated schema.

ALTER TABLE pur.purchase_order_line
    RENAME CONSTRAINT fk_purchase_order_line_parent
    TO ix_purchase_order_line_parent_fk;

ALTER TABLE mfg.work_order_task
    RENAME CONSTRAINT fk_work_order_task_parent
    TO ix_work_order_task_parent_fk;
