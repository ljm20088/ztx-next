CREATE SCHEMA IF NOT EXISTS pur;

CREATE TABLE pur.purchase_order (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    name VARCHAR(64) NOT NULL,
    supplier_id UUID NOT NULL,
    order_date DATE NOT NULL,
    delivery_date DATE,
    currency_id UUID NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'Draft',
    total_amount NUMERIC(20, 6) NOT NULL DEFAULT 0,
    version BIGINT NOT NULL DEFAULT 1,
    created_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    modified_by UUID NOT NULL,
    modified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_purchase_order_tenant_name UNIQUE (tenant_id, name),
    CONSTRAINT ck_purchase_order_status CHECK (status IN ('Draft', 'Submitted', 'Closed', 'Cancelled')),
    CONSTRAINT ck_purchase_order_total CHECK (total_amount >= 0),
    CONSTRAINT ck_purchase_order_version CHECK (version > 0)
);

CREATE INDEX ix_purchase_order_tenant_created
    ON pur.purchase_order (tenant_id, created_at DESC, id DESC);
CREATE INDEX ix_purchase_order_tenant_status
    ON pur.purchase_order (tenant_id, status);

CREATE TABLE pur.purchase_order_line (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    purchase_order_id UUID NOT NULL,
    line_no INTEGER NOT NULL,
    item_id UUID NOT NULL,
    description VARCHAR(500),
    unit_id UUID NOT NULL,
    quantity NUMERIC(20, 6) NOT NULL,
    unit_price NUMERIC(20, 6) NOT NULL,
    tax_rate NUMERIC(12, 6) NOT NULL DEFAULT 0,
    amount NUMERIC(20, 6) NOT NULL,
    delivery_date DATE,
    received_quantity NUMERIC(20, 6) NOT NULL DEFAULT 0,
    remaining_quantity NUMERIC(20, 6) NOT NULL,
    source_application_line_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT fk_purchase_order_line_parent
        FOREIGN KEY (purchase_order_id) REFERENCES pur.purchase_order(id) ON DELETE CASCADE,
    CONSTRAINT uq_purchase_order_line_number UNIQUE (purchase_order_id, line_no),
    CONSTRAINT ck_purchase_order_line_quantity CHECK (quantity > 0),
    CONSTRAINT ck_purchase_order_line_unit_price CHECK (unit_price >= 0),
    CONSTRAINT ck_purchase_order_line_amount CHECK (amount >= 0),
    CONSTRAINT ck_purchase_order_line_received CHECK (
        received_quantity >= 0 AND remaining_quantity >= 0 AND received_quantity <= quantity
    )
);

CREATE INDEX ix_purchase_order_line_parent
    ON pur.purchase_order_line (tenant_id, purchase_order_id, line_no);
CREATE INDEX ix_purchase_order_line_item
    ON pur.purchase_order_line (tenant_id, item_id);
