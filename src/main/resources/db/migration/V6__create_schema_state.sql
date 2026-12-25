CREATE TABLE IF NOT EXISTS platform.ztx_schema_state (
    doctype TEXT PRIMARY KEY,
    metadata_version INTEGER NOT NULL,
    metadata_hash CHAR(64) NOT NULL,
    synchronized_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
