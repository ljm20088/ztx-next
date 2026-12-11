# ZTX-next 原型代码与工程结构审计

> 审计对象：`feat/issue-4-document-runtime` 当前分支。
>
> 本文区分“确认未使用”“当前未接入但属于设计能力”和“有实际调用链”。未引用不自动等于死代码；反射、资源发现、路由注册和元数据驱动调用均纳入判断。

## 1. 已实施的清理与修正

### 后端

- `Main.main` 启动时加载一次 `MetadataRegistry`，并将同一实例传给 `createRouter`，避免路由创建时再次扫描和解析全部 Metadata。
- 删除没有调用者的 `SchemaSynchronizer.plan` 转发方法。真正生成 SQL 计划的 `SchemaPlanner.plan` 保留，并有单元测试。
- `PgDocumentStore` 改为必须显式注入 `MetadataRegistry`，不再在构造参数默认值中偷偷重新加载全部元数据。
- 保留 `SchemaSynchronizer` 的历史快照校验和 `MetadataSchemaEvolutionValidator`；它们在同步过程中真实调用，不能删除。

### 前端

- 从 `ztx` 迁入 ERP Web 工作区、导航、路由、工作区 Tab、页面、API Client、设计 Token、ZTX UI 和 Playwright 测试。
- 保留实际使用的 Workspace 包：`api-client`、`design-tokens`、`ui`。
- 删除空壳且无消费者的 `business`、`test-utils` 包，以及未被应用使用、且与应用内 Metadata 适配模型重复的 `metadata-renderer` 包。
- 删除没有应用消费者的 `ZStack`、`ZDropdownMenu`、`ZTabs` 组件及其导出。实际使用的 `ZTooltip`、`ZDataGrid`、`ZTable` 等保留。
- 将 CI 的 Playwright 安装命令改为从 `@ztx/erp-web` 工作区执行，并修正视觉截图工件目录。

## 2. 明确保留：不是死代码

| 能力 | 证据与调用关系 | 结论 |
|---|---|---|
| `DocumentStore.exists` | `DocumentRuntime.validateReferences` 检查本地 Link 引用时调用 | 保留 |
| `DocumentDefinition.field` | Metadata 校验展示字段和视图字段引用时调用 | 保留 |
| `DocumentDefinition.listFields` | 解析列表/表单视图字段，并在 Metadata 验证阶段检查字段引用 | 保留；目前主要用于发布前校验 |
| `displayField` | `PgDocumentStore.addLinkDisplays` 读取关联 DocType 的显示字段 | 保留 |
| `MetadataSchemaEvolutionValidator` | `SchemaSynchronizer.synchronize` 比较上次快照和新 Metadata | 保留 |
| `SchemaPlanner.plan` | 生成可审阅的 SQL 计划，并由 `SchemaPlannerTest` 验证 | 保留 |
| `ExternalReferenceProvider` | `DocumentRuntime` 通过 Provider 校验 Currency、Unit 等外部引用 | 保留 |
| `DocumentRuleEngine` | 解释 JSON Metadata 中的通用规则；采购订单规则和单元测试均使用 | 保留 |

## 3. 当前存在，但尚未接入完整业务流程的能力

这些内容不应误报为死代码，但也不能宣称已完成生产级集成：

- `PurchaseOrder.kt` 的 `beforeCreate`、`beforeUpdate`、`validate` 和 `beforeSave` 已接入 Document Runtime create/update 生命周期；供应商资质、来源申请累计数量和组合信用敞口等跨单据纯函数仍由单元测试直接调用，尚未接入受控 DB 查询、事务内校验或并发预留。
- 不使用 `.feature` / Gherkin 文件。采购订单专属 Kotlin/JUnit 测试（业务规则、Runtime、元数据/API、扩展发现）放在 `apps/purchase/purchase_order/`；平台通用测试和共享夹具放在 `src/test/kotlin/`。
- `MetadataRegistry.listFields` 用于视图定义验证；当前 PostgreSQL 列表查询仍返回记录数据，由前端根据 Metadata 选择显示列。
- `DocumentStore.getValue` 的默认实现通过读取完整文档再取字段。它功能正确，但对于大字段按需加载不是最优实现，后续可在 PostgreSQL Store 中实现单字段查询。
- 前端 Metadata Designer 已调整为只读入口，展示当前五个已接入 DocType 并跳转动态列表；创建、修改、发布 Metadata 的 API 尚未实现。\n- 租户/平台认证、租户组织管理、平台管理和报表页面已迁入，但当前原型后端没有对应的完整 API；这些页面目前不能视为已完成端到端功能。相关 API 驱动的 Playwright 场景保留在仓库中，并在配置中明确排除，待后端 API 落地后再启用。
- 当前前端已接通 `GET /api/v1/metadata/:doctype`、单据分页列表、创建、读取、更新和字段按需读取接口。列表查询 API 只提供分页；前端搜索、筛选和排序只作用于当前已加载页，不是服务端完整查询能力。

## 4. 当前原型的边界与风险

- 当前后端只提供健康检查、单个 DocType Metadata 查询和通用单据 CRUD/字段读取路由；认证、授权、元数据设计器保存/发布、报表和单据生命周期 API 尚未实现。
- `PgDocumentStore` 和外部引用 Provider 使用固定的原型 tenant ID。它只用于当前验证环境，不代表已经实现真实租户隔离。
- 前端工作区目前以原型模式进入，不应被当作已经具备认证保护的生产应用。
- CI 的 ESLint 目前存在大量风格警告；当前门禁没有把 warning 设为 error。应分批修复可读性和格式问题，不应通过关闭规则来掩盖问题。

## 5. 工程结构建议

当前建议继续保持**单根 Gradle 工程 + pnpm Workspace**，暂不按 DocType 或每个业务模块拆成大量 Gradle 子项目。

建议结构边界：

- `apps/**`：业务 DocType JSON Metadata、可选 Kotlin 业务文件，以及与 DocType 同目录的 `*Test.kt` 专属测试；Gradle 只把这些测试文件编译进 test source set。
- `src/main/kotlin/com/ztx/erp/runtime`：与具体业务无关的通用 Document Runtime、Metadata 解析、Schema Planner/Synchronizer、PostgreSQL Store。
- `src/main/kotlin/com/ztx/erp`：应用启动、配置与依赖组装；保持为简洁的 Composition Root。
- `frontend/apps/erp-web`：Web 应用、页面、路由和工作区交互。
- `frontend/packages/api-client`：统一 HTTP 错误与请求处理。
- `frontend/packages/design-tokens`：语义化视觉 Token。
- `frontend/packages/ui`：ZTX 自有基础组件；只有被真实页面复用或明确承担基础控件职责的组件才保留。

下一阶段优先顺序：

1. 补齐前后端 API 契约矩阵，先实现元数据列表/单据 CRUD 的真实端到端调用。
2. 在需要服务端查询时再扩展分页、搜索、过滤和排序 API，避免把当前页本地筛选误当成完整查询。
3. 明确认证、权限和真实租户上下文后，再接通平台/企业管理页面。
4. 将 `App.vue` 的工作区壳层按稳定职责渐进拆分；不要为了文件短而机械拆成大量组件。
5. 评估 `getValue` 的单字段 SQL 实现和启动时 Vert.x/Pool 的优雅关闭。
6. 只有当 Runtime、PostgreSQL Store、应用启动之间需要独立构建/独立测试时，再考虑 Gradle 多模块或将 `src` 迁至 `backend/src`。

## 6. 本次审计结论

本次删除的是有证据的重复入口、无调用者的转发方法和未被使用的空壳包/组件；没有按“暂时没有 API 调用”删除 Runtime 关键扩展点。Issue #4 的 Schema 演进能力和完整安全能力仍需按各自验收项继续验证，不能因本次清理而标记为全部完成。
