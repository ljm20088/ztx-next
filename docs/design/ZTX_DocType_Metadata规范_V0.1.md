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
| `version` | Metadata 版本 | 默认 1；标准 DocType JSON 省略 |
| `module` | 所属业务模块 | 从 apps/{module}/... 路径推断；标准路径下不写入 JSON |
| `table` | 物理数据库表映射 | 必填；使用 schema.table |
| `label` | 用户界面显示名称 | 可选；用于本地化显示 |
| `fields` | 字段定义 | 普通字段和 Table 字段 |
| `rules` | 通用声明式规则 | 当前不配置；复杂业务由 Kotlin 业务方法承接 |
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
- `defaultValue`：可选；新建时字段未提交该值，Document Runtime 与通用表单使用此默认值；Table 子表字段同样适用。显式提交的值不被默认值覆盖。
- `target`：Link 或 Table 字段的目标。
- `options`：不需要用户维护的固定 Select 字段可在 Metadata 中声明稳定选项值。
- `dictionary`：可选；填写租户级“字典档案”的 `dictionary_code`，仅用于 Select 字段。配置字典后，不再在 Metadata 中重复维护 options；列表、表单、快速筛选与高级筛选从字典档案读取值和显示名称。

字典档案本身是普通 DocType（`Option Dictionary`），通过现有通用列表 / 通用表单维护；字典项为主档案中的 Table 明细（编码、显示名称、使用状态）。数据存储在租户数据库中，不放在前端 JSON 文件。业务单据保存稳定编码，API / 数据库 / 筛选条件均继续使用该编码。字典项停用后会显示原标签但不可新选；已有单据不因选项停用而无法读取或保存其他字段。未配置字典或未命中标签时，界面回退显示原始值。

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
  "table": "pur.purchase_order_line",
  "label": "采购订单明细",
  "fields": []
}
```

子表只需要声明：

- `table`：子表物理表。
- `fields`：子表自己的字段。

是否为子 DocType 不单独配置；Registry 根据父 DocType 的 Table.target 推断。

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
4. 被 Table.target 引用的 DocType 自动识别为子 DocType；不配置 isChild。子表不允许再包含 Table 字段；当前原型不支持嵌套子表。
5. 子表不作为普通顶层单据独立执行 CRUD。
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

文件放在同一目录是组织约定，不作为父子关系的判断依据。Metadata 发现仍以 apps 下 JSON 文件为准；module 通过 apps/{module}/ 路径段推断。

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
4. 对每个被 Table.target 指向的 DocType 统计父级引用数，必须恰好为一个；多个父级引用时拒绝注册。未被任何 Table.target 指向的 DocType 按普通根 DocType 处理。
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
- 更新测试，覆盖成功解析、目标不存在、Table.target 引用和重复父引用、嵌套子表拒绝；未被 Table.target 引用的 DocType 按普通根 DocType 处理。
- 保持父单据统一保存子表的 Runtime / Store 行为。



## 10. Document 身份、业务编号与子表行号规范（2026-12-21 修订）

### 10.1 记录身份与字段边界

| 字段 | 适用范围 | 规则 |
|---|---|---|
| **id** | 所有主表、子表 | 必须；UUIDv4；主键、关联和 Document 查询统一使用 id |
| **业务编号字段** | 需要业务编号的 DocType | 使用有明确业务含义的字段名，例如 purchase_order_no、sales_order_no、supplier_code、item_code；不设置通用 code 列 |
| **line_no** | 所有子表记录 | 后端维护的整数行号；用于明细顺序，不承担业务编号含义 |
| **数据库通用 name** | 所有业务记录表 | 不设置通用列 |
| **Metadata 根级 name** | DocType JSON | 不配置；内部技术标识由 doctype 推导 |
| **fields[].name** | Metadata 字段定义 | 保持现有结构和语义，不改名、不删除 |

业务名称继续使用具体字段，例如 supplier_name、item_name。业务编号也必须使用具体字段，例如采购订单的 purchase_order_no、销售订单的 sales_order_no、供应商的 supplier_code、物料的 item_code。没有业务编号需求的 DocType 不需要增加编号字段。

id 是唯一的内部记录身份。所有 Link、父子关系和 Document 查询继续通过 id 关联；业务编号仅供业务人员识别、查询和沟通，编号变更不得影响记录关系。

### 10.2 业务编号字段

- 主表不再预留通用 code 数据库列。
- 业务编号作为普通的、明确命名的 Metadata 字段声明，并由 Schema Planner 映射为对应的物理列。
- Metadata 只声明字段的业务名称、类型、必填等字段属性；不在字段 JSON 中声明编号前缀、流水格式、生成方式或编辑策略。
- 业务编号是否唯一由编号管理规则和数据库约束共同保障，作用范围为同一租户、同一 DocType。
- 不要求每个 DocType 都有编号字段；未配置编号字段的 DocType 不生成业务编号。
- 对需要业务编号的字段，字段类型应为文本类标量字段，编号管理配置必须指向该 DocType 中真实存在的字段。

示例字段语义：

| DocType | Metadata 字段 | 示例 |
|---|---|---|
| PurchaseOrder | purchase_order_no | PO260001 |
| SalesOrder | sales_order_no | SO260001 |
| Supplier | supplier_code | SUP001 |
| Item | item_code | ITEM001 |

### 10.3 子表使用 line_no 排序

- 每条子表记录仍必须有独立 UUIDv4 id。
- 子表不设置通用 code，也不使用 idx。
- Runtime 在保存父单据时，按提交明细数组的顺序重新分配整数 line_no：第一行为 1，第二行为 2，依此类推。
- 数据库按父记录范围保证 line_no 唯一；约束至少包含租户、父记录和 line_no。
- 查询子表明细统一按 line_no ASC 排序。
- 明细重排只更新 line_no，不改变仍然存在的明细 id；父子关系继续使用 id。
- line_no 是系统维护的排序字段，不由用户手工填写，也不作为业务编号或跨单据引用标识。

### 10.4 编号管理配置

编号生成规则属于独立的系统配置，不属于 Metadata 字段定义，也不由每个业务模块自行实现。

- 每个租户、每个 DocType 最多配置一条有效编号规则；不支持多个编号系列或创建时选择系列。
- 规则必须指定该 DocType 已声明的业务编号字段，例如 PurchaseOrder 对应 purchase_order_no。
- 第一版支持两种模式：AUTO（后端自动编号）和 MANUAL（用户手工输入）。
- 自动编号格式采用简单模板，例如 PO{YY}{SEQ:4}、SO{YY}{SEQ:4}；第一版只需支持固定前缀、两位年份和固定宽度流水号。
- 流水周期第一版支持 NEVER 和 YEARLY；当前原型的 YEARLY 暂按 UTC 自然年重置，待租户时区配置进入 RequestContext 后，再切换为租户自然年。
- 规则单独配置创建后是否允许编辑。允许编辑不代表所有人都能修改，仍须同时通过现有角色权限和字段写入权限；不允许编辑时，后端拒绝更新。
- AUTO 模式的编号由后端在首次成功保存新单据时生成，不由前端生成，也不因打开或关闭未保存表单而消耗流水号。客户端提交的伪造自动编号不得覆盖后端生成值。
- MANUAL 模式由用户提供编号，后端执行必填、格式（如有）及唯一性校验。
- 修改规则只影响后续新建单据，不批量改写历史编号。
- 编号流水由 PostgreSQL 原子分配，禁止使用 MAX(编号)+1；并发创建不得产生重复编号。流水号允许出现间隔，已使用编号不得因单据取消或删除而重新分配。

建议的配置数据边界：

| 配置 | 用途 |
|---|---|
| document_number_rule | 保存租户、DocType、编号字段、AUTO / MANUAL、格式、重置周期及创建后编辑策略；tenant_id + doctype 唯一 |
| document_number_counter | 保存自动编号流水；按 tenant_id + doctype + period_key 唯一 |

规则表只保存配置，流水表只保存计数状态。无需为每个 DocType 编写独立编号生成代码。

### 10.5 Supplier / Item 当前编号策略与物料其他识别号

当前业务默认策略：

- Supplier 主记录使用 `supplier_code` 作为供应商自身编号，编号模式配置为 MANUAL，由用户录入；第一阶段默认允许保存后修改，以保持当前表单行为。
- Item 主记录使用 `item_code` 作为企业内部物料编号，编号模式配置为 MANUAL，由用户录入；第一阶段默认允许保存后修改，以保持当前表单行为。
- Supplier / Item 的 MANUAL 表示编号由用户维护，不代表固定只读。实际修改由编号规则的允许编辑策略与角色 / 字段权限共同决定；当前原型默认 `allowEditAfterCreate = true`，授权中间件接入后再由角色权限进一步限制。
- 当前阶段不为 Supplier 或 Item 自动生成编号，不因保留 AUTO 能力而提前增加自动编码规则。

物料可能同时存在多种编号或外部识别号，必须区分“企业内部物料编号”与“外部主体使用的物料标识”：

| 识别号 | 归属 / 适用范围 | 用途 |
|---|---|---|
| `item_code` | 企业内部，一条 Item 一个主编号 | 内部采购、库存、销售、报表和业务关联展示 |
| `supplier_item_no` | Supplier + Item 关系 | 供应商目录中的物料号 / 订货号 |
| `manufacturer_part_no` | Manufacturer + Item 关系 | 制造商使用的零件号 / 型号 |
| `customer_item_no` | Customer + Item 关系 | 客户自己的物料号或参考号 |
| `barcode` | Item，可有多个 | 扫码识别；可按条码类型及包装单位区分 |

规则：

1. 一个 Item 只保留一个企业内部主编号 `item_code`；不同供应商、制造商或客户的外部编号不能覆盖或替代它。
2. 一个 Item 可以有多条供应商物料号映射；每条映射必须关联明确的 supplier id，并保存供应商原始编号。
3. 一个 Item 可以有多条制造商料号映射；每条映射必须关联明确的 manufacturer id，并保存制造商原始料号，可标记默认制造商。
4. 客户物料参考号必须关联明确的 customer 或 customer group；在 Customer 模块尚未实施前，不提前创建无目标的字段或假数据。
5. 一个 Item 可以有多个条码；条码可进一步关联条码类型和 UOM。条码不替代 `item_code`。
6. 外部编号 / 条码是带上下文的业务识别关系，不属于 Item 主编号生成规则；它们不使用 `document_number_rule`，也不参与 Document id 关联。
7. 不建立一个含义模糊的通用 `alternate_code` 字段来容纳所有外部编号。不同来源的识别号应使用明确字段和对应关系。
8. 第一阶段 Supplier 与 Item 主编号均保持 MANUAL。供应商物料号、制造商料号、客户物料参考号和多条码可以按采购、制造、销售、扫码等实际业务逐步增加；未有真实消费者前不提前实现全部子功能。

这些设计参考 ERPNext 的 Item Supplier、Item Manufacturer、Customer Items 和 Item Barcode 思路：内部 Item Code 保持稳定，外部编号按供应商、制造商或客户关系维护，而不是把多种编号混为一个主编号。参考：[Supplier's Item Code](https://docs.frappe.io/erpnext/maintaining-suppliers-part-no-in-item)、[Item](https://docs.frappe.io/erpnext/item)、[Manufacturer](https://docs.frappe.io/erpnext/manufacturer)。

### 10.5 迁移要求

- 不修改已经存在的 Flyway V1–V9 历史迁移；本次字段语义调整通过 V10 或更高版本的新迁移完成。
- 将当前通用主表 code 中已有的业务值迁移到对应的具体业务字段，例如 Supplier.code → supplier_code、Item.code → item_code；采购订单、销售订单等按各自 DocType 的明确编号字段迁移。
- 将当前子表 code 的排序顺序转换为整数 line_no；按原 code ASC 的顺序为每个父记录分配 1、2、3……，保留子表 id 和父记录关联。
- 数据迁移并验证完成后，删除主表和子表的通用 code 列；子表保留 line_no。
- 新增对应的业务编号字段级唯一约束，以及子表父记录范围内的 line_no 唯一约束。
- Schema Planner 的目标结构不得重新创建通用 code、通用 name 或 idx；子表必须包含系统维护的 line_no。
- 生产普通启动仍只读校验，不自动执行 Flyway 迁移或 DDL。

## 11. Metadata 精简与约定推断（2026-12-21 确认）

### 11.1 根级属性与文件路径约定

- doctype、table、fields 是基本定义；label、displayField、identifierField 按需声明。
- 根级 name 不写入 JSON，内部技术标识由 doctype 推导；fields[].name 是字段名，必须保留。
- version 默认 1，第一阶段省略，不在每个 DocType 重复写入。
- module 从资源路径 apps/{module}/... 推断；标准路径下不重复声明。非标准加载来源无法推断时，才允许显式提供。
- 子 DocType 不声明 isChild。Registry 根据父 DocType 的 Table.target 反向识别子 DocType；每个被引用的子 DocType 必须且只能被一个父 Table 字段引用。
- referenceTargets 只列外部 Provider 目标；Supplier、Item 等已有内部 DocType 不重复声明。

### 11.2 字段定义默认值

- fields[].name 与 fields[].type 必填；面向用户的中文标签应明确填写 label，未填写时 Runtime 使用字段名兜底。
- required、readOnly、unique 默认均为 false；只在为 true 时写入 JSON。
- Link / Table 字段保留 target；固定 Select 使用 options；需要租户维护的 Select 引用 Option Dictionary 的 dictionary_code；计算字段保留实际需要的 calculation。
- 不在每个 DocType 的 views.form 中维护状态标签映射，也不在前端 JSON 中集中维护业务字典。状态字段通过 dictionary 引用档案；form.statusField 与 editableValues 继续表达表单状态行为和可编辑值。
- 不声明没有业务需求的默认值、边界、精度等属性；只有业务规则确实依赖这些值时才配置。
- 不设通用业务 code 或通用数据库 name；业务编号使用明确字段名，例如 purchase_order_no、supplier_code、item_code。数据库记录关系始终使用 UUID id。

### 11.3 业务标识字段与 Link 展示字段

- displayField 只决定其他 DocType 的 Link 控件 / 列表单元格显示目标记录的哪个文本字段。
- 当前 DocType 的业务标识字段用于打开当前记录，与 displayField 是不同概念。
- 默认从字段定义推断业务标识：唯一 Text 字段且字段名以 _no 或 _code 结尾；只有恰好一个候选时才自动确定。
- 候选为零个时不产生当前记录的业务编号导航；候选多个时不猜测。只有确实存在歧义，才显式配置根级 identifierField 指定其中一个唯一 Text 字段。
- 列表只有业务标识字段可以打开当前单据；Link 字段打开 target 指向的关联记录。普通文本、金额、日期、状态等字段不导航。所有导航仍以记录 UUID id 为目标，业务编号不代替主键。

### 11.4 列表与表单视图默认值

- views.list.fields 省略时，默认使用全部非 Table 字段，保持 Metadata 字段定义顺序。
- 配置 views.list.fields 时只写字符串字段名数组；只有需要改变列顺序或排除部分字段时才配置。列宽、最小宽度、最大宽度不写入 DocType JSON。
- 默认 filters 为列表列字段；默认 sort 为列表列字段加 modified_at；默认 search 为列表列字段。只有业务白名单确实不同才显式配置。
- 默认排序为 modified_at desc；不写与默认一致的 defaultSort。只有需要改变默认排序时才显式配置。
- pinnedColumns 仅在确实需要冻结列时配置。
- quickFilters 表示要直接展示在列表顶部的快捷筛选字段；这是业务对常用查询入口的选择，不自动把所有字段都放到顶部。它只接受字段名字符串数组，例如 [supplier, status]。
- 快捷筛选的占位文字和可访问名称均使用字段自身的 label；不重复配置 label / placeholder。控件宽度根据字段类型和可用空间自适应，不写入 Metadata。
- views.form.sections 省略时，默认生成一个“基本信息”分区，包含当前 DocType 全部字段（包括 Table 字段）；只有确实需要特殊分组或分区标题时才显式配置。
- 列宽根据表头与当前页实际内容估算，并按类型设置上下限；长文本截断并可查看完整内容。用户拖动后的列宽沿用现有按用户和 DocType 隔离的本地记忆。

### 11.5 列表行号

- 所有 DocType 列表统一显示行号，顺序为：行号 → 复选框 → 业务列。行号固定在最左侧，不属于业务字段，不进入 Metadata 或数据库。
- 行号按当前服务端排序结果显示；跨页连续，计算规则为 (page - 1) × pageSize + 当前页行序号。筛选后重新从 1 开始。
- 冻结业务列的 sticky left 偏移必须同时考虑行号列和复选框列宽度。
- 行号、复选框均不触发单据导航。

### 11.6 简化后的 Metadata 示例

采购订单的关键声明可以简化为：

    doctype: Purchase Order
    table: pur.purchase_order
    label: 采购订单
    fields: [purchase_order_no, supplier, order_date, status, items]
    views.list.quickFilters: [supplier, status]

该示例省略了可按约定推断的字段、表单与列表默认配置。实际 Purchase Order 仍保留总金额计算、筛选白名单、搜索白名单、冻结列和其他已确认业务声明；示例不替代完整业务 Metadata。
