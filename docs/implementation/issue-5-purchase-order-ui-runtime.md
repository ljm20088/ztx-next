# Issue #5：采购订单 UI Runtime、工作区交互与真实 API 集成

## 状态

已实现，通用化调整与自动化回归进行中，待用户本地验收。本文记录 Issue #5 的 UI/API 契约、交互约定和可复现验证方式；最终验收状态以 PR 对应的 CI 和 Issue 勾选结果为准。

## 目标与边界

本阶段验证采购人员能否通过元数据驱动的 UI 完成日常采购订单录入、查询和修改，而不是只验证动态表单能否渲染。

本阶段实现基础 CRUD，不提前承诺完整 ERP 工作流：

- 支持读取元数据、列表、读取单据、创建和更新。
- 暂不实现 Submit / Cancel 命令及其生命周期；这依赖后续 Document Runtime 命令契约。
- 不承担最终服务端身份认证、授权和字段安全边界；当前原型沿用现有请求上下文。
- 金额在前端提供录入预览，最终金额仍由服务端 Kotlin BigDecimal 规则计算并持久化。

## Document Client

业务页面不再自行拼接单据 HTTP 请求。统一入口：

frontend/apps/erp-web/src/runtime/document-client.ts

当前公开操作：

| 操作 | 用途 |
|---|---|
| getMetadata(doctype) | 读取 DocType Metadata |
| list(doctype, query) | 服务端分页、搜索、筛选和排序 |
| get(doctype, id) | 读取单据及明细 |
| create(doctype, document) | 创建单据 |
| update(doctype, id, document) | 更新单据并携带版本号 |
| searchReferences(target, query) | 搜索 Link 选择项 |
| getReference(target, id) | 恢复已有 Link 值的显示文本 |

通用 HTTP、错误解析和字段错误结构仍由 @ztx/api-client 提供。

## 列表查询 API

GET /api/v1/documents/:doctype

支持参数：

- page、pageSize
- search
- filterField、filterValue
- sortField、sortDirection（asc / desc）

服务端按 DocType Metadata 中声明的列表字段校验筛选和排序字段；搜索字段只能来自该 DocType 的元数据字段。字段名通过元数据解析为受控 SQL 标识符，查询值使用 PostgreSQL 参数绑定。Link 字段搜索、筛选和排序使用目标 DocType 的 displayField，而不是 UUID。

列表返回 items、total、page 和 pageSize。前端不对当前页数据再做本地搜索、筛选或排序。

## Link 关联选择 API

- GET /api/v1/references/:target?q=关键词&limit=20：搜索候选项。
- GET /api/v1/references/:target?id=UUID：恢复已选项显示值。

内部 DocType（如 Supplier、Item）使用 Document Runtime 和目标元数据查询；外部参考数据（当前 Currency、Unit）由 ExternalReferenceProvider 在当前请求租户范围内查询。API 返回 { id, label, description? }，表单保存稳定 ID，不保存显示文本。

前端自有 ZLinkSelect 负责搜索、选择、清除及键盘操作，不向业务页面暴露第三方 Headless 组件 API。

## 元数据表单与明细

normalizeMetadata 将原始 DocType Metadata 映射为 UI Runtime 视图模型：

- 保留 views.form.sections 分区和字段顺序。
- 支持 Text、Date、Select、Link、Money、Quantity、Decimal、Table。
- 保留 required、readOnly、options、target 和子表字段元数据。
- Link 控件显示标签，提交时只提交关联 ID。
- 子表支持新增、删除、单元格编辑、Tab 导航、Enter/方向键导航。
- 受限的字段计算由 Metadata 声明，当前支持明细字段乘积和子表字段汇总；前端用于即时预览，保存时由服务端重新计算并校验。
- 只读字段不进入请求 payload；展示字段（如 supplier_display、item_display）不会回传给服务端。

## 错误与并发

API 错误结构中的 fieldErrors 会保留在 ApiRequestError.detail 中。表单按字段路径定位错误，例如 supplier、items[0].quantity。

版本冲突使用 HTTP 409 / VERSION_CONFLICT。表单显示冲突提示，并允许用户重新加载服务端最新版本；不自动覆盖他人的修改。

表单脏状态由 Workspace Tab 保存。离开或关闭有未保存修改的表单时，先要求用户确认；新建单据保存后，临时表单 Tab 原位迁移到持久化单据路由。

## 验证

前端常规验证：

    cd frontend
    pnpm install --frozen-lockfile
    pnpm --filter @ztx/erp-web lint
    pnpm --filter @ztx/erp-web typecheck
    pnpm --filter @ztx/erp-web test
    pnpm --filter @ztx/erp-web build
    pnpm --filter @ztx/erp-web test:e2e

真实 API 浏览器验收需要 Vert.x API 在 http://127.0.0.1:8080 可用：

    cd frontend
    pnpm --filter @ztx/erp-web test:e2e:live

真实 API Playwright 场景会创建独立 Supplier / Item，通过浏览器选择 Supplier、Currency、Item、Unit，录入明细，验证服务端字段错误定位、创建和保存、重新打开、列表搜索、乐观锁冲突、重新加载及再次保存。

CI 的后端验证 Job 启动 PostgreSQL 和 Vert.x，再执行真实 API Playwright 场景；普通前端 Playwright 场景继续验证 Mock API 下的 UI 交互。两者不能互相替代。

后端验证：

    ./gradlew test


## 自动化验收结果

2026-12-02，分支提交 95e8dc70a48344cba14da2b813b10fe9b64e3fb7 对应 CI Run #46830320155 全部通过。真实 API Playwright 1 个端到端场景通过；该场景覆盖关联选择、字段错误定位、金额预览、创建保存、重新打开、服务端搜索、版本冲突和冲突后重新保存。

PR #14 保持 Draft / Open / Unmerged，等待用户本地验收。Submit / Cancel 仍按 Document Runtime 后续生命周期命令阶段实施。

## 通用 UI Runtime 契约

列表交互由 UI Runtime 提供，不在通用页面或表格组件中识别具体 DocType：

- 当前 DocType 的唯一业务标识字段可以打开当前记录；默认从唯一 Text 字段名后缀 _no / _code 推断，歧义时由根级 identifierField 指定。
- Link 字段根据字段 Metadata 的 target 打开关联记录；导航使用 UUID id。普通字段不产生导航。
- views.list.pinnedColumns 声明需要冻结的列；通用表格只消费列 ID，不判断具体 DocType。
- views.list.fields 只使用字符串字段名；省略时默认显示全部非 Table 字段。列宽根据表头及当前页内容估算，并按字段类型限制上下限。
- 列表行号固定在复选框之前，跨服务端分页连续，不写入业务 Metadata 或数据库。
- quickFilters 仅声明字段名数组；字段 label 作为占位文字 / aria 名称，控件宽度自适应。
- 缺省模块从 apps/{module}/... 路径推断；子 DocType 从父级 Table.target 推断。默认简单表单使用一个“基本信息”分区。

采购订单仅在自己的 Metadata 中声明主链接字段、冻结列和金额计算；通用 `MetadataListView`、`ZDataGrid`、`DocumentFormView` 不包含采购订单或供应商字段特例。表单计算只执行白名单操作，不执行任意表达式或脚本。当前原型尚未接入真实登录身份，因此用户标识仍使用浏览器现有本地标识；身份认证接入后应替换为会话中的用户 ID。
