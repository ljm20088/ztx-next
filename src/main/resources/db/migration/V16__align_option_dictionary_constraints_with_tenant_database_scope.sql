-- Option dictionaries are ordinary tenant-database documents. Their keys and
-- child-row identities are scoped by the database and parent document, not tenant_id.

-- Preserve a tenant-customized dictionary when it replaces the prototype default.
DELETE FROM md.option_dictionary AS seed
USING md.option_dictionary AS customized
WHERE seed.tenant_id = '00000000-0000-0000-0000-000000000001'
  AND customized.tenant_id <> '00000000-0000-0000-0000-000000000001'
  AND customized.dictionary_code = seed.dictionary_code;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM md.option_dictionary
        GROUP BY dictionary_code
        HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION 'Cannot remove tenant scope from md.option_dictionary: duplicate dictionary_code values exist';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM md.option_dictionary_item
        GROUP BY option_dictionary_id, line_no
        HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION 'Cannot remove tenant scope from md.option_dictionary_item: duplicate parent line numbers exist';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM md.option_dictionary_item
        GROUP BY option_dictionary_id, value
        HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION 'Cannot remove tenant scope from md.option_dictionary_item: duplicate values exist within a dictionary';
    END IF;
END $$;

-- Dictionary code uniqueness is database-wide.
ALTER TABLE md.option_dictionary
    DROP CONSTRAINT IF EXISTS ix_option_dictionary_tenant_dictionary_code;
ALTER TABLE md.option_dictionary
    ADD CONSTRAINT ix_option_dictionary_unique_dictionary_code UNIQUE (dictionary_code);

DROP INDEX IF EXISTS md.ix_option_dictionary_tenant_created;
CREATE INDEX IF NOT EXISTS ix_option_dictionary_created
    ON md.option_dictionary (created_at DESC, id DESC);

-- Child line numbers and values are scoped to their parent dictionary.
ALTER TABLE md.option_dictionary_item
    DROP CONSTRAINT IF EXISTS ix_option_dictionary_item_parent_line_no;
ALTER TABLE md.option_dictionary_item
    ADD CONSTRAINT ix_option_dictionary_item_parent_line_no
    UNIQUE (option_dictionary_id, line_no);

ALTER TABLE md.option_dictionary_item
    DROP CONSTRAINT IF EXISTS uq_option_dictionary_item_value;
ALTER TABLE md.option_dictionary_item
    ADD CONSTRAINT uq_option_dictionary_item_value
    UNIQUE (option_dictionary_id, value);

DROP INDEX IF EXISTS md.ix_option_dictionary_item_tenant_parent_line_no;
CREATE INDEX IF NOT EXISTS ix_option_dictionary_item_parent_line_no
    ON md.option_dictionary_item (option_dictionary_id, line_no);
