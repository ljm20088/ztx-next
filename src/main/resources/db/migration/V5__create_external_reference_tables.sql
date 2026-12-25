CREATE TABLE md.currency (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    currency_code VARCHAR(3) NOT NULL,
    currency_name VARCHAR(100) NOT NULL,
    CONSTRAINT uq_currency_tenant_code UNIQUE (tenant_id, currency_code)
);

CREATE TABLE md.unit (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    unit_code VARCHAR(20) NOT NULL,
    unit_name VARCHAR(100) NOT NULL,
    CONSTRAINT uq_unit_tenant_code UNIQUE (tenant_id, unit_code)
);

INSERT INTO md.currency (id, currency_code, currency_name)
VALUES ('00000000-0000-0000-0000-000000000102', 'USD', 'US Dollar')
ON CONFLICT (id) DO NOTHING;

INSERT INTO md.unit (id, unit_code, unit_name)
VALUES ('00000000-0000-0000-0000-000000000104', 'EA', 'Each')
ON CONFLICT (id) DO NOTHING;
