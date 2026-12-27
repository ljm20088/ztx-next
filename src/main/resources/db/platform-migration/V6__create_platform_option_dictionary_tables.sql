CREATE TABLE platform.option_dictionary (
    id UUID NOT NULL,
    version BIGINT NOT NULL DEFAULT 1,
    created_by UUID REFERENCES iam.platform_admin (id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    modified_by UUID REFERENCES iam.platform_admin (id),
    modified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    dictionary_code TEXT NOT NULL,
    dictionary_name TEXT NOT NULL,
    description TEXT,
    CONSTRAINT ix_platform_option_dictionary_pk PRIMARY KEY (id),
    CONSTRAINT ix_platform_option_dictionary_code UNIQUE (dictionary_code),
    CONSTRAINT ck_platform_option_dictionary_version CHECK (version > 0)
);

CREATE INDEX ix_platform_option_dictionary_created
    ON platform.option_dictionary (created_at DESC, id DESC);

CREATE TABLE platform.option_dictionary_item (
    id UUID NOT NULL,
    option_dictionary_id UUID NOT NULL,
    line_no INTEGER NOT NULL,
    value TEXT NOT NULL,
    label TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Active',
    CONSTRAINT ix_platform_option_dictionary_item_pk PRIMARY KEY (id),
    CONSTRAINT ix_platform_option_dictionary_item_parent_fk
        FOREIGN KEY (option_dictionary_id) REFERENCES platform.option_dictionary(id) ON DELETE CASCADE,
    CONSTRAINT ix_platform_option_dictionary_item_parent_line_no
        UNIQUE (option_dictionary_id, line_no),
    CONSTRAINT uq_platform_option_dictionary_item_value
        UNIQUE (option_dictionary_id, value),
    CONSTRAINT ck_platform_option_dictionary_item_status CHECK (status IN ('Active', 'Disabled'))
);

CREATE INDEX ix_platform_option_dictionary_item_parent_line_no
    ON platform.option_dictionary_item (option_dictionary_id, line_no);

INSERT INTO platform.option_dictionary
    (id, dictionary_code, dictionary_name, description)
VALUES
    ('30000000-0000-0000-0000-000000000001', 'platform_tenant_status', '平台租户状态', '平台租户生命周期状态');

INSERT INTO platform.option_dictionary_item
    (id, option_dictionary_id, line_no, value, label, status)
VALUES
    ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 1, 'PENDING', '待开通', 'Active'),
    ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', 2, 'PROVISIONING', '开通中', 'Active'),
    ('40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000001', 3, 'ACTIVE', '已启用', 'Active'),
    ('40000000-0000-0000-0000-000000000004', '30000000-0000-0000-0000-000000000001', 4, 'INACTIVE', '已停用', 'Active'),
    ('40000000-0000-0000-0000-000000000005', '30000000-0000-0000-0000-000000000001', 5, 'FAILED', '开通失败', 'Active');
