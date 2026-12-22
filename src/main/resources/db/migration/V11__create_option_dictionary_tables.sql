CREATE SCHEMA IF NOT EXISTS md;

CREATE TABLE md.option_dictionary (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    version BIGINT NOT NULL DEFAULT 1,
    created_by UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000002',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    modified_by UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000002',
    modified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    dictionary_code TEXT NOT NULL,
    dictionary_name TEXT NOT NULL,
    description TEXT,
    CONSTRAINT pk_option_dictionary PRIMARY KEY (id),
    CONSTRAINT uq_option_dictionary_tenant_code UNIQUE (tenant_id, dictionary_code),
    CONSTRAINT ck_option_dictionary_version CHECK (version > 0)
);

CREATE INDEX ix_option_dictionary_tenant_created
    ON md.option_dictionary (tenant_id, created_at DESC, id DESC);

CREATE TABLE md.option_dictionary_item (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    option_dictionary_id UUID NOT NULL,
    line_no INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    value TEXT NOT NULL,
    label TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT '启用',
    CONSTRAINT fk_option_dictionary_item_parent
        FOREIGN KEY (option_dictionary_id) REFERENCES md.option_dictionary(id) ON DELETE CASCADE,
    CONSTRAINT uq_option_dictionary_item_line
        UNIQUE (tenant_id, option_dictionary_id, line_no),
    CONSTRAINT uq_option_dictionary_item_value
        UNIQUE (tenant_id, option_dictionary_id, value),
    CONSTRAINT ck_option_dictionary_item_status CHECK (status IN ('启用', '停用'))
);

CREATE INDEX ix_option_dictionary_item_tenant_parent_line_no
    ON md.option_dictionary_item (tenant_id, option_dictionary_id, line_no);

-- 选项的维护权转移到字典档案；保留字段类型与业务状态值，不再限制数据库只能保存初始枚举。
ALTER TABLE pur.purchase_order DROP CONSTRAINT IF EXISTS ck_purchase_order_status;
ALTER TABLE mfg.work_order DROP CONSTRAINT IF EXISTS ck_work_order_status;
ALTER TABLE md.supplier DROP CONSTRAINT IF EXISTS ck_supplier_status;

-- 每个租户初始化通用字典档案。后续新增、编辑和停用全部通过通用单据页面维护。
INSERT INTO md.option_dictionary
    (id, tenant_id, dictionary_code, dictionary_name, description)
VALUES
    ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'purchase_order_status', '采购订单状态', '采购订单业务状态'),
    ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', 'work_order_status', '生产工单状态', '生产工单业务状态'),
    ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001', 'maintenance_request_status', '维修申请状态', '维修申请业务状态'),
    ('10000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000001', 'record_status', '档案状态', '基础档案的启用与停用状态');

INSERT INTO md.option_dictionary_item
    (id, tenant_id, option_dictionary_id, line_no, value, label, status)
VALUES
    ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 1, 'Draft', '草稿', '启用'),
    ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 2, 'Submitted', '已提交', '启用'),
    ('20000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 3, 'Closed', '已关闭', '启用'),
    ('20000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 4, 'Cancelled', '已取消', '启用'),
    ('20000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000002', 1, 'Planned', '计划中', '启用'),
    ('20000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000002', 2, 'Released', '已下达', '启用'),
    ('20000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-000000000002', 3, 'In Progress', '进行中', '启用'),
    ('20000000-0000-0000-0000-000000000008', '00000000-0000-0000-0000-000000000002', 4, 'Completed', '已完成', '启用'),
    ('20000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-000000000002', 5, 'Cancelled', '已取消', '启用'),
    ('20000000-0000-0000-0000-000000000010', '00000000-0000-0000-0000-000000000003', 1, 'Open', '待处理', '启用'),
    ('20000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000003', 2, 'Completed', '已完成', '启用'),
    ('20000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000003', 3, 'Cancelled', '已取消', '启用'),
    ('20000000-0000-0000-0000-000000000013', '00000000-0000-0000-0000-000000000004', 1, 'Active', '启用', '启用'),
    ('20000000-0000-0000-0000-000000000014', '00000000-0000-0000-0000-000000000004', 2, 'Disabled', '停用', '启用');
