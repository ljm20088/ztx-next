-- Remove the prototype maintenance module from the active database schema.
-- V9-V11 are already part of migration history and remain immutable; this migration
-- cleans their maintenance-specific tables and seed data for existing databases.

DELETE FROM platform.document_number_counter
WHERE doctype = 'Maintenance Request';

DELETE FROM platform.document_number_rule
WHERE doctype = 'Maintenance Request';

-- The option dictionary item rows are deleted by the parent dictionary's ON DELETE CASCADE.
DELETE FROM md.option_dictionary
WHERE dictionary_code = 'maintenance_request_status';

DROP TABLE IF EXISTS mtn.maintenance_request_task;
DROP TABLE IF EXISTS mtn.maintenance_request;
DROP SCHEMA IF EXISTS mtn;
