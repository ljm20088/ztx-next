# Document Runtime 上下文与职责边界

## 1. 目标

原型阶段保持单一 Gradle 工程，不按 DocType、业务模块或技术层过早拆分 Gradle 子模块。当前 Kotlin Runtime 代码集中放在 `com.ztx.erp.runtime` 包内；只有当独立部署、依赖隔离或团队协作确实需要时，再考虑模块化。

## 2. MetadataRegistry 职责

`MetadataResourceLoader` 只负责从 classpath 的 `apps/**.json` 发现和读取资源，不解释业务语义。

`MetadataRegistry` 负责：
- 解析 DocType JSON 为定义对象；
- 检查 DocType / 技术名称重复；
- 解析父 DocType 的 Table.target 与子 DocType 的 doctype 推导技术标识之间的关系；
- 确保每个子 DocType 恰好被一个父 Table 字段引用；
- 校验字段、Link、视图和数据库映射；
- 提供按 DocType、技术名称、字段名和子表 target 的索引查询。

父子关系只从父级 Table 字段推导。子 DocType JSON 不重复保存 parent / parentField。Registry 对外只暴露根 DocType；子表由父单据统一保存。

## 3. RequestContext

每次 Document 请求都携带一个不可变 `RequestContext`：

| 字段 | 用途 |
|---|---|
| `tenantId` | 租户数据隔离范围 |
| `userId` | 创建人、修改人和后续权限判断 |
| `requestId` | 请求追踪与错误响应 traceId |

调用链：

```text
HTTP RoutingContext
  -> DocumentRoutes 创建 RequestContext
  -> DocumentRuntime
  -> DocumentStore / ExternalReferenceProvider
  -> PostgreSQL
```

Vert.x 异步调用链必须显式传递上下文，不使用 ThreadLocal，也不依赖线程切换时隐式保存状态。

当前原型还没有认证和租户解析中间件，HTTP 入口暂时使用 `RequestContext.prototype()`。它仅用于单租户开发验证。正式环境必须由可信认证与租户解析层构造 RequestContext；不得从请求 Body、Query 或普通客户端 Header 直接信任 tenantId / userId。

## 4. PostgreSQL 写入边界

- 主表和子表保存使用同一个 `withTransaction`，任一子表写入失败时整体回滚。
- 更新 SQL 必须同时匹配 `id + tenant_id + version`，并在数据库中原子递增 version。
- Runtime 的读取和版本预检查用于返回友好错误；并发正确性最终由 PostgreSQL 的条件 UPDATE 保证。
- 子表更新目前采用事务内删除旧行并按输入重插：仅保留属于当前父单据的明细 ID；无 ID 或不属于当前父单据的 ID 会生成新 UUID；输入中省略的旧行视为删除。

## 5. 验证要求

PostgreSQL 集成验证应覆盖：
- 两个请求基于同一个版本并发更新同一主单据，结果必须恰好一个成功、另一个返回 409；
- 子表更新同时包含保留并修改旧行、新增新行、删除未提交的旧行；
- 更新后旧行 ID 被保留，新行获得新 ID，被删除的行不再存在；
- 主表版本递增与子表变化处于同一事务边界。

这些验证应使用真实 PostgreSQL，而不是只使用 FakeDocumentStore。
## 6. 业务编号与子表行号职责

编号生成属于 Document Runtime 的通用文档保存机制；业务模块不分别实现编号流水。

- Metadata 声明具体业务编号字段，例如 purchase_order_no、sales_order_no、supplier_code、item_code，不声明编号前缀、流水格式或自动生成脚本。
- 系统编号配置按租户 + DocType 管理，每个 DocType 最多一条规则，规则指定编号字段、AUTO / MANUAL 模式、格式、重置周期和创建后是否允许编辑。
- AUTO 编号由后端在首次成功保存时生成，使用 PostgreSQL 原子计数；前端不能生成或覆盖编号。MANUAL 编号由用户输入，后端验证必填和租户 / DocType 范围内唯一。
- 修改已保存编号时，必须同时满足编号规则允许编辑、当前用户具有字段写入权限；后端执行最终校验，不能只依赖前端只读状态。
- 流水分配使用 PostgreSQL 原子 UPSERT，不使用 MAX(编号)+1；编号分配与单据保存不是同一事务，保存失败可能产生流水间隔，允许间隔且已使用编号不回收。当前年度周期按 UTC 计算，租户时区接入后再切换为租户自然年。修改规则只影响新单据。
- 子表的 line_no 由 Runtime 在保存父文档时按输入数组顺序重新分配为 1、2、3……；查询按 line_no ASC。重新排序只更新 line_no，不改变子表 id 或 parent id。
- 所有业务关联仍使用 UUIDv4 id；业务编号和 line_no 均不是关联键。

- Supplier 与 Item 的初始主编号模式均为 MANUAL：分别写入 supplier_code 和 item_code，由用户录入；当前默认 allow_edit_after_create = TRUE，以保持既有可编辑行为。未来接入认证授权后，修改仍需同时通过编号规则和字段权限。
- Item 的 supplier_item_no、manufacturer_part_no、customer_item_no、barcode 是有来源上下文的外部识别信息，不是 Item 主编号规则。它们应分别关联 Supplier、Manufacturer、Customer / Customer Group 或条码单位信息；同一 Item 可拥有多条对应关系。不要用通用 alternate_code 混存，也不要由编号流水引擎生成。
- 只在相应采购、制造、销售或扫码流程真实需要时再实现对应映射子表；当前阶段不提前创建不存在的业务目标或无消费者数据。

## 7. Metadata Runtime Snapshot 与开发环境热更新

- DocType JSON 在应用启动时解析成不可变 \`MetadataRegistry\`；请求不会直接读取 JSON 文件。
- 开发环境启用文件内容指纹轮询，递归监控工作区 \`apps/**/*.json\`。文件变化后重新加载全部 JSON，并执行与启动阶段相同的完整 Metadata 校验。
- 每次发布以 \`MetadataRuntimeSnapshot\` 为整体，通过 \`AtomicReference\` 原子替换。快照包含 Metadata、DocumentRuntime、对应的 Store 与 Kotlin 行为注册表；单个请求取得一次快照后，全程使用同一版本。
- 新快照发布失败时保留当前快照，记录错误；不会因临时不完整 JSON 让运行中的服务失效。
- 热更新只允许运行时定义变化：字段标签、选项、只读状态、展示字段、列表 / 表单 / 搜索 / 筛选等配置。当前阶段不允许新增 / 删除 DocType、增删字段、改变字段类型 / 必填 / 唯一 / Link 目标、表映射、子表结构或业务 module。
- 结构性变化需要先停止服务，执行现有 Schema Plan / Schema Synchronizer 流程，再重新启动应用。文件监听器本身不执行数据库 DDL，也不更新数据库中的 Schema State。
- 生产环境不启动文件监听器，仍以部署产物中的 classpath JSON 和只读 Schema 校验为准。
- 服务端新请求立即使用新快照；已经打开的前端页面不会被强制替换定义。开发者刷新页面或重新打开 DocType 后读取新 Metadata，避免覆盖用户正在编辑的表单。
