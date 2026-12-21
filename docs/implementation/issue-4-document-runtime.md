# Issue #4：元数据驱动的 Document Runtime

## 1. 目标与架构原则

本 Issue 通过采购订单端到端原型验证 ZTX 的元数据驱动开发模型与统一 Document Runtime。

- JSON Metadata 是普通 DocType 的首选业务定义方式，负责字段、关系、子表、视图和字段级约束；不使用通用 rules 数组维护业务行为。
- Runtime 解释执行通用元数据，不写入采购订单等具体 DocType 的业务分支。
- 元数据无法合理表达的复杂业务，允许使用受信任的 Kotlin 扩展；不要求每个 DocType 都创建 Kotlin 文件。
- Kotlin 业务类由 Runtime 按 DocType 约定自动发现；生命周期方法遵循固定契约，普通方法自由命名，自定义 API 使用 @ZRoute 显式声明。
- 跨模块扩展采用组合，必要时通过 @ZOverride 继承替换；只建设最小化的 Behavior / Route 发现能力，不引入 ServiceLoader、DI 容器或插件市场。
- 每个 DocType 初期最多一个可选的主服务端业务文件；采购订单仍只使用一个 PurchaseOrder.kt，不拆分。

## 2. DocType 文件组织

采购订单及其子表定义放在同一个 DocType 目录：

```text
apps/purchase/purchase_order/
├── purchase_order.json
├── purchase_order_item.json
├── PurchaseOrder.kt
├── purchase_order.ts
├── PurchaseOrderBusinessLogicTest.kt
├── PurchaseOrderRuntimeTest.kt
├── PurchaseOrderApiTest.kt
└── PurchaseOrderExtensionsTest.kt  # 测试扩展夹具与注册验收
```

- `purchase_order.json` 与 `purchase_order_item.json` 是两个独立的 Metadata 定义；Work Order Task 和 Maintenance Request Task 同样使用独立文件。
- 子表定义与父单据聚合在同一目录，不代表子表拥有独立业务 CRUD。
- 子表使用独立 JSON Metadata，不配置 `isChild`；Registry 根据父 DocType 的 Table.target 推断子 DocType 身份，并由父单据统一负责校验、保存、事务和生命周期。
- DocType 专属测试与业务文件、元数据放在同一目录，不创建 `tests/` 子目录；平台通用测试和共享夹具留在 `src/test/kotlin/`。
- Gradle 将业务目录中的 `*Test.kt` 仅编译到 test source set，并从生产源码集中排除。
- 不创建空的 Rules、Services 或 DSL 目录。

## 3. JSON Metadata 与通用 Runtime

当前实现的普通业务定义继续以 JSON Metadata 为主：

- 字段类型、必填、只读、Link、Table。
- 父子 DocType 发现和关系验证。
- 通用 Runtime 执行字段级校验、Link 存在性检查、乐观锁和 Store 调用；不解析通用 JSON rules 数组。
- 采购订单默认值、数量和单价校验、金额计算及草稿状态限制由 PurchaseOrder.kt 统一维护。
- Route 不持有数据库连接；查询直接返回 JSON，不强制 DTO / Entity / Repository 分层。

DocType JSON 不配置通用 rules 数组，也不建设独立业务规则解释器。Metadata 负责字段级约束；采购订单业务默认值、数量/单价验证、金额计算和状态限制统一由 PurchaseOrder.kt 维护。

## 4. 普通 Kotlin 函数承接复杂业务

当前架构决策：采用普通 Kotlin，不采用自定义 DSL。

- 采购订单复杂业务统一放在 `apps/purchase/purchase_order/PurchaseOrder.kt`。
- 同一个文件内使用普通函数和私有辅助函数按业务职责组织。
- 不创建 DSL 作用域类、Builder、Rule AST 或规则注册机制。
- 不把字段类型、required、readOnly、options、Link/Table 关系等字段级约束重复写入 Kotlin。
- 业务默认值、数量/单价校验、金额计算和状态限制由 Kotlin 生命周期方法负责；跨字段、跨明细、跨单据业务也由同一业务文件中的普通函数表达。
- DocType 专属测试与业务文件同目录，不创建 `tests/` 子目录；测试文件不计入 DocType 生产业务代码文件数量。

当前普通 Kotlin 样例覆盖：

1. 供应商启用状态和物料类别资质有效期组合判断。
2. 多个订单明细引用同一采购申请明细时，按来源明细聚合数量并检查剩余可转数量。
3. 将未结采购订单、未付发票和当前订单金额组合后检查供应商信用额度。

这些跨单据辅助函数仍使用独立单元测试验证；当前 Runtime 生命周期自动调用采购订单的字段级业务校验和数据准备。它们不声称已经接入数据库查询、事务或并发数量预留。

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
- 采购订单 JSON 不再包含通用 rules 数组；字段级约束由 Metadata 负责，默认值、数量校验、金额计算和状态限制由 PurchaseOrder.kt 负责。
- 普通 Kotlin 函数在单个 `PurchaseOrder.kt` 文件中表达供应商资格、跨明细来源数量聚合、组合信用敞口等复杂业务；对应单元测试覆盖有效与非法输入。
- 通用 Runtime / Route / Store 不包含 DocType 专属分支。
- Kotlin/JUnit Given-When-Then 业务测试、Runtime/API 测试、PostgreSQL 集成测试和前端 CI 验证继续通过。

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
- 子 DocType 不再配置 `parent`、`parentField` 或 `isChild`；这些关系由 Registry 从父 Table 字段推导。
- 不再使用父 Metadata 内嵌 `children` 的第二种定义形式。
- 子表独立定义不开放独立 CRUD，仍由父单据统一保存。


## 11. Kotlin Behavior、跨模块扩展与自定义 API（本轮补充）

本节覆盖并替代前文中“业务 Kotlin 仅作为独立函数样例、暂不接入 Runtime”的旧描述。

### 11.1 主业务类自动发现

- DocType 主业务类由 `module`、`name` 和 DocType 名称推导；`module` 默认从 `apps/{module}/...` Metadata 路径推断。
- 约定包名：`com.ztx.erp.{module}.{name去掉下划线}.{PascalCase DocType}`。
- 采购订单对应 `com.ztx.erp.purchase.purchaseorder.PurchaseOrder`。
- 主业务类是无参构造的 Kotlin class，实现 `DocumentBehavior`；普通 DocType 没有 Kotlin 类时正常运行。
- 发现和实例化只在启动阶段执行，请求期间不扫描 classpath。

### 11.2 生命周期方法

当前原型已实现的 create / update 生命周期入口：

1. create：`beforeCreate` → `validate` → `beforeSave` → 字段/关联校验 → Store。
2. update：`beforeUpdate` → `validate` → `beforeSave` → 字段/关联校验 → Store。

生命周期方法由 `DocumentBehavior` 接口提供固定名称和签名；不需要的方法继承默认空实现。其他普通 Kotlin 方法不被 Runtime 自动调用。

生命周期行为在 Store 写入之前执行；校验失败时不调用 Store。当前上下文不提供任意 DB 连接，也不承诺跨单据并发预留。

### 11.3 自定义 HTTP API

- 只有标记 `@ZRoute(method, path)` 的方法会被注册。
- 方法签名固定为接收一个 `ApiContext`，返回 `Future<JsonObject>`。
- 路由启动时完成签名与冲突验证。
- API 方法不直接接收 Vert.x `RoutingContext`，使用平台创建的 `RequestContext`、路径参数、查询参数和 JSON 请求体。
- 普通 public 方法不会自动成为 HTTP API。

### 11.4 跨模块扩展与替换

- `@ZExtend` 类实现 `DocumentBehaviorExtension`，扩展同一个 DocType 的生命周期；多个扩展按 priority 升序、类名升序稳定执行。
- `@ZOverride` 类必须继承该 DocType 的默认业务类；同一个 DocType 只允许一个替换实现。
- 扩展和替换类从 `com.ztx.erp.extensions` 资源包路径自动发现。
- 当前原型只实现扩展机制和替换机制，不提供插件市场、热加载或任意租户 Kotlin 代码执行。

### 11.5 文件组织约束

采购订单所有主业务行为、普通辅助方法和自定义 API 继续放在一个 `PurchaseOrder.kt` 中。本轮不拆分该文件，不引入 Controller / Service / Repository 强制分层。
