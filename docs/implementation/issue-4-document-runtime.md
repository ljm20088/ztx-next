# Issue #4：元数据驱动的 Document Runtime

## 1. 目标与架构原则

本 Issue 通过采购订单端到端原型验证 ZTX 的元数据驱动开发模型与统一 Document Runtime。

- JSON Metadata 是普通 DocType 的首选业务定义方式，负责字段、关系、子表、视图和常规声明式规则。
- Runtime 解释执行通用元数据，不写入采购订单等具体 DocType 的业务分支。
- 元数据无法合理表达的复杂业务，允许使用受信任的 Kotlin 扩展；不要求每个 DocType 都创建 Kotlin 文件。
- 当前已决定采用普通 Kotlin 函数，不使用自定义 Kotlin DSL、Builder、Rule AST 或专用规则注册机制。每个 DocType 初期只保留一个可选的服务端业务文件。
- 不建设通用 Behavior Registry、ServiceLoader 或复杂插件注册平台。

## 2. DocType 文件组织

采购订单及其子表定义放在同一个 DocType 目录：

```text
apps/purchase/purchase_order/
├── purchase_order.json
├── purchase_order_item.json
├── purchase_order.feature
├── PurchaseOrder.kt       # 可选：唯一的服务端业务代码文件
└── purchase_order.ts       # 可选：特殊前端交互
```

- `purchase_order.json` 与 `purchase_order_item.json` 是两个独立的 Metadata 定义；Work Order Task 和 Maintenance Request Task 同样使用独立文件。
- 子表定义与父单据聚合在同一目录，不代表子表拥有独立业务 CRUD。
- 子表使用独立 JSON Metadata，并通过 `isChild` 标记；父子关系只由父 DocType 的 Table 字段 `target` 声明。Registry 根据子 DocType 的技术标识解析关系；父单据统一负责校验、保存、事务和生命周期。
- 测试代码放在标准 `src/test` 测试源码目录，不放入业务 DocType 目录。
- 不创建空的 Rules、Services 或 DSL 目录。

## 3. JSON Metadata 与通用 Runtime

当前实现的普通业务定义继续以 JSON Metadata 为主：

- 字段类型、必填、只读、Link、Table。
- 父子 DocType 发现和关系验证。
- 有界声明式规则：`default`、`minRows`、`numberCompare`、`multiply`、`sumMultiply`、`currentValueEquals`。
- 通用 Runtime 执行规则、字段校验、Link 存在性检查、乐观锁和 Store 调用。
- Route 不持有数据库连接；查询直接返回 JSON，不强制 DTO / Entity / Repository 分层。

规则解释器只处理通用规则类型，不允许任意 Kotlin、JavaScript 或 SQL 表达式执行。元数据规则覆盖常见情况；复杂规则由业务模块内普通 Kotlin 函数表达。

## 4. 普通 Kotlin 函数承接复杂业务

当前架构决策：采用普通 Kotlin，不采用自定义 DSL。

- 采购订单复杂业务统一放在 `apps/purchase/purchase_order/PurchaseOrder.kt`。
- 同一个文件内使用普通函数和私有辅助函数按业务职责组织。
- 不创建 DSL 作用域类、Builder、Rule AST 或规则注册机制。
- 不把常规字段校验、默认值和简单金额计算从 JSON Metadata 重复搬到 Kotlin。
- 只有 JSON Metadata 不适合表达的跨字段、跨明细、跨单据业务才写入该 Kotlin 文件。
- 测试代码放在标准 `src/test` 测试源码目录，不计入 DocType 业务代码文件数量。

当前普通 Kotlin 样例覆盖：

1. 供应商启用状态和物料类别资质有效期组合判断。
2. 多个订单明细引用同一采购申请明细时，按来源明细聚合数量并检查剩余可转数量。
3. 将未结采购订单、未付发票和当前订单金额组合后检查供应商信用额度。

该样例使用预先准备的业务上下文快照，只验证普通 Kotlin 函数的业务表达与测试能力；不声称已经接入数据库查询、事务或并发数量预留。

## 5. DocType 代码组织边界

- 一个 DocType 初期最多一个可选的服务端 Kotlin 文件。
- 普通函数负责表达业务行为，私有函数负责拆分单文件内部的职责。
- 不强制创建 Rules、Services 等分层目录。
- 只有出现明确的代码规模、跨入口复用或团队协作需求时，才重新评估拆分。
- Runtime、Route、Store 不得出现采购订单专属判断。

## 6. Schema Planner / Synchronizer

Schema Planner 从已验证元数据生成关系型结构计划。Synchronizer 当前仍属于初版原型，不能声称完整 Schema 管理能力已经完成。

需要持续验证：

- 主表、子表、字段、公共列、主键和索引计划。
- 安全新增列与索引的幂等同步。
- 不兼容类型、删除、精度缩小和数据丢失风险的阻断。
- Schema State 与结构漂移检测。
- Flyway 历史迁移不可改写，且不能由 Flyway 与 Metadata Synchronizer 同时管理同一对象。
- 生产环境结构同步应有明确部署时机、dry-run / diff 审阅与失败恢复策略。

## 7. 本阶段验证范围

- 自动发现采购订单、采购订单明细及其他普通 DocType Metadata。
- 父子 Metadata 在同一目录中被发现，子表被挂接到父单据。
- 子表不支持独立 CRUD，父子数据在同一事务内保存。
- 现有 JSON Metadata 继续负责采购订单常规默认值、数量校验和金额计算；不新增通用业务 Rule Engine 或自定义 DSL。
- 普通 Kotlin 函数在单个 `PurchaseOrder.kt` 文件中表达供应商资格、跨明细来源数量聚合、组合信用敞口等复杂业务；对应单元测试覆盖有效与非法输入。
- 通用 Runtime / Route / Store 不包含 DocType 专属分支。
- 单元测试、BDD、PostgreSQL 集成测试和前端既有 CI 验证继续通过。

## 8. 不属于本阶段

- 完整权限、真实租户上下文、字段权限、审计、Outbox 和完整生命周期命令。
- 采购申请转换、采购收货和完整跨单据数量追踪。
- 任意表达式语言、任意租户 Kotlin 代码执行。
- 面向所有 DocType 的强制 Kotlin / TypeScript 文件。
- 通用插件市场或过度泛化的扩展注册平台。

## 9. 实施约束

- 继续在 PR #13 的 `feat/issue-4-document-runtime` 分支实施。
- PR 保持 Draft、Open、Unmerged，等待用户本地验收。
- 不修改 `.agents/skills/` 项目技能文件。
- 不以删除有效断言或降低业务行为要求的方式修复 CI。
- 只在本轮代码和 CI 证据通过后更新相应验收状态；用户本地验收项由用户完成。


## 10. Metadata 规范收敛（V0.1）

本原型统一采用《ZTX DocType Metadata 规范（原型阶段）》：

- 一个 DocType 一个 JSON 文件，包括所有子表 DocType。
- 父子关系只由父字段 `type: Table` 的 `target` 声明。
- `Table.target` 统一引用子 DocType 的技术标识 `name`。
- 子 DocType 不再配置 `parent`、`parentField`；这些关系由 Registry 从父 Table 字段推导。
- 不再使用父 Metadata 内嵌 `children` 的第二种定义形式。
- 子表独立定义不开放独立 CRUD，仍由父单据统一保存。
