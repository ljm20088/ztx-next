CREATE SCHEMA IF NOT EXISTS md;

CREATE TABLE md.supplier (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    name VARCHAR(64) NOT NULL,
    supplier_code VARCHAR(64) NOT NULL,
    supplier_name VARCHAR(200) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'Active',
    version BIGINT NOT NULL DEFAULT 1,
    created_by UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    modified_by UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    modified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_supplier_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_supplier_tenant_name UNIQUE (tenant_id, name),
    CONSTRAINT uq_supplier_tenant_code UNIQUE (tenant_id, supplier_code),
    CONSTRAINT ck_supplier_status CHECK (status IN ('Active', 'Disabled')),
    CONSTRAINT ck_supplier_version CHECK (version > 0)
);

CREATE TABLE md.item (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    name VARCHAR(64) NOT NULL,
    item_code VARCHAR(64) NOT NULL,
    item_name VARCHAR(200) NOT NULL,
    item_type VARCHAR(32) NOT NULL DEFAULT 'Raw Material',
    description VARCHAR(500),
    version BIGINT NOT NULL DEFAULT 1,
    created_by UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    modified_by UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    modified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_item_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT uq_item_tenant_name UNIQUE (tenant_id, name),
    CONSTRAINT uq_item_tenant_code UNIQUE (tenant_id, item_code),
    CONSTRAINT ck_item_type CHECK (item_type IN ('Raw Material', 'Component', 'Finished Good', 'Service')),
    CONSTRAINT ck_item_version CHECK (version > 0)
);

ALTER TABLE pur.purchase_order
    ADD CONSTRAINT fk_purchase_order_supplier
    FOREIGN KEY (tenant_id, supplier_id) REFERENCES md.supplier (tenant_id, id);

ALTER TABLE pur.purchase_order_line
    ADD CONSTRAINT fk_purchase_order_line_item
    FOREIGN KEY (tenant_id, item_id) REFERENCES md.item (tenant_id, id);
