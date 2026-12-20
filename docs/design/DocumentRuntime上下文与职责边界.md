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
