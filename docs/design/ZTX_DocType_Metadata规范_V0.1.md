# ZTX DocType Metadata 规范（原型阶段）

## 1. 目标

建立唯一、明确的 DocType Metadata 定义方式，避免父子关系和子表字段在多个位置重复维护。本文适用于当前采购订单端到端架构验证原型，后续可随原型验证结果演进。

核心原则：

- 一个 DocType 对应一个独立 JSON Metadata 文件。
- 普通 DocType 和子表 DocType 使用相同的文件发现、解析和校验机制。
- 父子关系只在父 DocType 的 Table 字段中声明。
- 子表字段和数据库表映射只在子 DocType 自己的 Metadata 中声明。
- 子表独立定义不代表子表拥有独立 CRUD；仍由父单据统一保存、事务管理和生命周期管理。
- Runtime 从全部已发现的 Metadata 中解析关系，不维护 DocType 专属分支。

## 2. Metadata 基本结构

普通 DocType 示例：

```json
{
  "doctype": "Purchase Order",
  "version": 1,
  "module": "purchase",
  "table": "pur.purchase_order",
  "label": "采购订单",
  "fields": [],
  "views": {}
}
```

字段含义：

| 属性 | 含义 | 规则 |
|---|---|---|
| `doctype` | DocType 业务名称 | 必填；用于业务类型识别和显示语义 |
| `version` | Metadata 版本 | 可选，默认 1 |
| `module` | 所属业务模块 | 可选 |
| `table` | 物理数据库表映射 | 必填；使用 schema.table |
| `label` | 用户界面显示名称 | 可选；用于本地化显示 |
| `fields` | 字段定义 | 普通字段和 Table 字段 |
| `rules` | 通用声明式规则 | 可选 |
| `views` | 列表和表单布局 | 可选 |
| `displayField` | Link 展示字段 | 可选 |
| `referenceTargets` | 外部 Link 目标声明 | 仅在确实需要声明外部引用目标时使用 |

`doctype` 是 DocType 的唯一声明名称，`label` 是界面显示名称。Runtime 根据 `doctype` 推导内部技术标识：将英文名称转为小写 snake_case，例如 `Purchase Order` 推导为 `purchase_order`。Metadata JSON 不再声明根级 `name`，避免重复维护。

## 3. 字段定义

字段至少包含：

- `name`：字段技术标识。
- `type`：字段类型。
- `label`：可选显示标签，缺省时使用 name。

按需声明：

- `required`：是否必填。
- `readOnly`：是否只读。
- `target`：Link 或 Table 字段的目标。
- `options`：Select 字段的选项。

Link 示例：

```json
{
  "name": "supplier",
  "label": "供应商",
  "type": "Link",
  "required": true,
  "target": "Supplier"
}
```

Link 的 `target` 指向目标 DocType 的业务名称（doctype）；外部引用目标可由 `referenceTargets` 声明并由外部 Provider 提供。

## 4. 子表定义与父子关系

子表是独立 DocType Metadata，使用独立 JSON 文件：

```json
{
  "doctype": "Purchase Order Item",
  "version": 1,
  "module": "purchase",
  "isChild": true,
  "table": "pur.purchase_order_line",
  "label": "采购订单明细",
  "fields": []
}
```

子表只需要声明：

- `isChild: true`：标记该 DocType 是子表。
- `table`：子表物理表。
- `fields`：子表自己的字段。

子表不再声明 `parent` 或 `parentField`。父子关系只由父 DocType 的 Table 字段声明：

```json
{
  "name": "items",
  "label": "采购明细",
  "type": "Table",
  "target": "purchase_order_item"
}
```

规则：

1. Table 的 `target` 使用目标子 DocType 的推导技术标识，例如 `Purchase Order Item` 对应 `purchase_order_item`；不得混用 doctype 显示名称、字段名或临时别名。
2. 每个子 DocType 必须且只能被一个父 DocType 的一个 Table 字段引用。
3. Table 字段的 `name` 就是父单据 JSON 中的集合字段名。
4. 子表不允许再包含 Table 字段；当前原型不支持嵌套子表。
5. 子表不允许作为普通顶层单据独立执行 CRUD。
6. 父子关系由 Registry 在加载所有 Metadata 后统一解析；解析后的内部 ChildDefinition 可包含父字段名、子表字段和物理表信息，但这些是派生数据，不是第二份配置。

## 5. 文件组织

一个业务 DocType 及其子表可放在同一业务目录，但每个 DocType 仍使用独立文件：

```text
apps/purchase/purchase_order/
├── purchase_order.json
├── purchase_order_item.json
├── PurchaseOrder.kt
├── purchase_order.ts
└── PurchaseOrderBusinessLogicTest.kt  # DocType 专属测试与业务文件同目录
```

文件放在同一目录是组织约定，不作为父子关系的判断依据。Metadata 发现仍以 apps 下 JSON 文件为准。

## 6. Table 与 Link 的区别

| 类型 | 用途 | target 指向 |
|---|---|---|
| Link | 引用另一个 DocType 的一条记录 | 目标 DocType 的 doctype 名称 |
| Table | 嵌入父单据的多行明细 | 子 DocType 根据 doctype 推导的技术标识 |

Table 与 Link 不应共用同一套目标解析语义。

## 7. 解析和校验

MetadataRegistry 加载全部 JSON 后：

1. 检查 doctype 全局唯一，并检查推导后的技术标识不冲突。
2. 建立推导技术标识到 DocType 的内部索引。
3. 检查所有 Table.target 是否指向已声明的子 DocType。
4. 检查子 DocType 是否恰好被一个父 Table 字段引用。
5. 检查子 DocType 不包含 Table 字段。
6. 从父 Table 字段名推导父单据 JSON 集合字段名。
7. 将子 DocType 的字段和 table 映射组装成父 DocType 的运行时子表定义。
8. 校验 Link 目标、字段、视图、数据库表名和字段类型。

错误应在应用启动/Metadata 加载阶段明确报告来源 DocType 和字段路径，不应等到保存数据时才暴露。

## 8. referenceTargets 的边界

字段 Link.target 是具体字段的引用目标；referenceTargets 是允许由外部 Provider 解析的目标声明。二者不是同一层级：

- 内部 DocType 由 MetadataRegistry 解析，不需要重复列入 referenceTargets。
- 外部 DocType（例如 Currency、Unit）可以列入 referenceTargets。
- 只有确认 Runtime 不再需要该白名单机制后，才考虑移除 referenceTargets；不能仅因它与 Link.target 同时出现就删除。

## 9. 本次原型收敛要求

- Purchase Order Item、Work Order Task、Maintenance Request Task 全部采用独立子 DocType JSON。
- 删除父 Metadata 中嵌套 children 定义。
- 删除子 Metadata 中 parent、parentField 配置。
- 所有 Table.target 统一使用子 DocType 的推导技术标识；Metadata JSON 不声明根级 name。
- Registry 由父 Table.target 反向解析子表，不依赖目录结构。
- 更新测试，覆盖成功解析、目标不存在、非子 DocType 被引用、子 DocType 无父引用、重复父引用和嵌套子表拒绝。
- 保持父单据统一保存子表的 Runtime / Store 行为。


## 10. Document 通用字段规范（2026-12-20）

### 10.1 记录身份与通用字段

所有 DocType 主表和子表统一采用以下系统字段：

| 字段 | 适用范围 | 数据库规则 | 用途 |
|---|---|---|---|
| `id` | 所有主表、子表 | `UUID PRIMARY KEY NOT NULL` | 记录永久身份；使用 UUIDv4；所有 Link 和 Document 查询、关联均使用 id |
| `code` | 所有主表、子表 | `VARCHAR(140)`；主表可空，子表必填 | 业务编码、单据编号；子表同时作为行排序键 |
| `name` | 业务记录表 | 不设置通用列 | 不再承担记录身份、业务编号或业务名称用途 |
| `fields[].name` | Metadata JSON | 保持现有结构 | 字段技术名称；不改名、不删除 |

业务名称由具体 DocType 定义，例如 `supplier_name`、`item_name`；不同业务对象不强制使用同一个名称字段。Metadata JSON 根级不再声明 `name`，DocType 内部技术标识由 `doctype` 推导；字段定义中的 `fields[].name` 保持原样。

### 10.2 code 的使用规则

- 每张 DocType 主表都有通用 `code` 列，但允许为 NULL；只有确实需要业务编码/单据编号的 DocType 才在 `fields` 中声明 `name: "code"`。
- 主表 `code` 在同一租户、同一 DocType 内唯一；当前每个 DocType 对应独立物理表，数据库唯一约束为 `(tenant_id, code)`。PostgreSQL 的普通 UNIQUE 约束允许多条 NULL，因此不需要为无编码记录生成虚假编号。
- `code` 既可以由用户录入，也可以按字段定义选择由 Runtime 生成；未声明 `code` 字段的 DocType 不生成业务编码。
- `code` 不承担主键或关联职责。所有关联和 Document 查询继续使用 `id`；业务编码变更不得影响关联关系。

需要自动生成编码时，字段定义可选择声明 `autoGenerate: true`；该配置只允许用于 Text 类型的 `code` 字段，且自动生成字段必须为必填、只读。未声明该配置时，由正常字段规则决定是否录入和必填。

### 10.3 子表使用 code 排序，不再设置 idx / line_no

- 子表每行仍必须有独立 UUIDv4 `id`。
- 子表使用通用 `code` 作为所属父记录内的排序键，不再增加 `idx` 或 `line_no`。
- Runtime 按父单据传入的明细顺序生成固定宽度的递增字符串，例如 `000010`、`000020`、`000030`，并按 `code ASC` 读取；固定宽度保证字符串排序与数值顺序一致，步长为 10 便于后续插入。
- 子表 `code` 仅要求在同一父记录内唯一；不同父记录可以重复。子表保存仍由父单据在同一事务中完成。
- 更新明细顺序时，Runtime 根据提交数组的顺序重新分配行 `code`；明细关联身份始终由 `id` 保持。

### 10.4 迁移与兼容要求

- 不回写或修改已经发布的 Flyway 历史迁移；删除旧通用 `name`、旧业务编码列及 `line_no` 必须通过新增版本迁移完成。
- 迁移旧数据时，将原有业务编码迁入通用 `code`；原有明细 `line_no` 转为固定宽度 `code`，确认数据迁移后再删除旧列。
- Schema Synchronizer 的目标结构不得重新创建通用 `name` 或 `line_no`；生产普通启动仍只读校验，不自动执行迁移或 DDL。
