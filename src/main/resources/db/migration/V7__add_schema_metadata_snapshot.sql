ALTER TABLE platform.ztx_schema_state
    ADD COLUMN IF NOT EXISTS metadata_snapshot JSONB;

UPDATE platform.ztx_schema_state
SET metadata_snapshot = '{}'::jsonb
WHERE metadata_snapshot IS NULL;

ALTER TABLE platform.ztx_schema_state
    ALTER COLUMN metadata_snapshot SET NOT NULL;
