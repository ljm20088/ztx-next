# ZTX 通用列表与表单复用盘点 V0.1

日期：2026-12-22

## 1. 当前可直接复用的通用能力

当前业务 DocType 统一进入：

- 列表：`/developer/lists/:doctype`，由 `ListView.vue` 加载 Metadata。
- 表单：`/developer/documents/:doctype/:id?`，由 `FormView.vue` 加载 Metadata。
- 数据访问：`DocumentClient` → `DocumentRoutes` → `DocumentRuntime` → `PgDocumentStore`。
- 字段类型：Text、Link、Date、Select、Money、Quantity、Decimal、Table。
- 列表能力：Metadata 列、搜索字段、快速筛选、高级筛选、排序、分页、导出和关联跳转。
- 表单能力：分区、字段校验、Link 选择、Select、数字与日期编辑、Table 明细、计算字段、乐观锁和保存。
- 本轮补齐：通用单据删除，必须携带 version，服务端再次核对版本；危险操作经统一确认对话框。

现有通用列表 / 表单已经用于采购订单、供应商、物料、生产工单、维修申请。本轮新增的字典档案也直接使用该运行时，不另写字典 CRUD 页面。

## 2. 已适合使用通用列表 / 表单的资源

| 现有页面 / 资源 | 当前实现 | 建议 |
|---|---|---|
| 字典档案 / 字典项 | 本轮新增 DocType | **直接使用通用列表 + 通用表单**。字典项用 Table 明细；停用项保留显示名称，不可新选 |
| 供应商、物料 | 已是 DocType | 保持通用运行时，不再写专项列表 / 表单 |
| 企业信息 | `TenantOrganization.vue` 的 companies 字段集与专用 API | 迁移为独立 DocType；列表与基本资料维护走通用页面 |
| 账套 | `TenantOrganization.vue` 的 books 字段集与专用 API | 迁移为独立 DocType；企业关联使用 Link |
| 组织架构 / 部门 | `TenantOrganization.vue` 的 organizations 字段集 | 迁移为独立 DocType；上级组织使用 Link，层级树 / 移动组织等操作可保留专用命令 |
| 员工档案 | `TenantOrganization.vue` 的 employees 字段集 | 迁移为独立 DocType，普通档案字段由通用表单维护 |
| 员工任职 | `TenantOrganization.vue` 的 employments 字段集 | 迁移为独立 DocType；员工、组织、岗位等关系使用 Link；任职生效 / 失效等规则留在业务行为 |
| 岗位 | `TenantOrganization.vue` 的 positions 字段集 | 迁移为独立 DocType；岗位基本信息走通用表单 |
| 模块角色 | `TenantOrganization.vue` 的 roles 字段集 | 迁移为独立 DocType；功能 / 数据 / 字段权限规则不简化成普通文本 CRUD |
| 用户账号 | `TenantOrganization.vue` 的 users 字段集 | 账号资料可以 DocType 化；密码初始化、重置、禁用登录、MFA 等安全动作必须走专用 API / 命令，不把密码当普通可查询字段 |
| 集团基础档案 | `TenantOrganization.vue` 的 group-master | 基本档案可用通用列表 / 表单；保护字段、集团发布策略需要专用规则 |
| 企业集团档案 | `TenantOrganization.vue` 的 group-master-usage | 已启用档案与企业补充资料可用通用列表 / 表单；申请 / 启用动作保留专用命令 |
| 集团档案审批 | `TenantOrganization.vue` 的 group-master-requests | 列表可复用通用列表能力；批准 / 拒绝 / 重提属于审批动作，保留专用命令 |

以上是迁移目标清单，不代表这些资源当前已全部具备 Document Runtime 后端模型。迁移前必须核实真实表结构、租户范围、既有 API 与数据迁移方式；不得只把 Vue 页面改成通用 FormView，却没有对应的 Metadata、Schema、服务端校验和权限边界。

## 3. 应保留专用页面 / 专用动作的功能

| 页面 | 原因 | 复用原则 |
|---|---|---|
| 平台租户管理 | 平台数据库、独立租户数据库开通、迁移、重试等操作不是普通租户 DocType CRUD | 保留租户开通 / 启停 / 重试命令；列表外观尽量复用 DataGrid / 分页 / 空状态 |
| 平台安全审计 | 只读审计事件，不允许通用表单编辑或删除 | 可复用列表表格、搜索和分页，不接入可写 FormView |
| 平台运维 | 健康检查、数据库和 Worker 状态是监控面板 | 保留专用监控布局 |
| 编号管理 | 编号规则涉及唯一性、流水号、周期、保存后锁定，运行逻辑由后端专用规则执行 | 规则维护 UI 可评估复用通用表单控件；编号分配逻辑仍由专用 Runtime 服务处理 |
| 企业 / 平台管理员安全 | 修改密码、MFA 绑定和验证有敏感操作与安全流程 | 继续用专用流程；输入、表单字段、按钮和确认框复用 ZTX 组件 |
| Metadata 设计器 | 编辑 DocType、字段、视图和结构化配置，是元数据设计工作台，不是业务档案 | 保留专用设计器；内部控件复用 ZTX 基础组件 |
| 报表与工作台 | 报表查询、指标和工作台卡片不是普通档案 CRUD | 保留专用页面；表格 / 筛选 / 导出等成熟能力可复用 |
| Placeholder | 当前没有真实业务定义与数据源 | 不为填满菜单而造假 CRUD；业务对象具备真实 Metadata 后再接通用列表 / 表单 |

## 4. TenantOrganization 的拆分建议

不要继续让 `TenantOrganization.vue` 同时承担所有资源。后续按资源拆分为独立 DocType JSON，避免一个文件里的 `fieldSets`、`preferred` 列配置和条件表单无限增长。

**当前后端完整性说明：** 当前 `TenantOrganization.vue` 通过 `/api/v1/tenant/organization/:resource` 等路径加载与保存资源；检查当前服务端 `Main.createRouter` 的路由注册后，只看到 Metadata、Document Runtime 和已注册的 Kotlin `@ZRoute` 业务路由，没有发现这组 organization API 的服务端路由实现。因此这组页面不能被视为已经有正式的后端档案 CRUD；迁移应先建立真实的租户级数据模型、Schema、服务端路由 / 校验与测试，再接入通用列表 / 表单，而不是把现有 UI 路由简单替换。

推荐顺序：

1. 企业、账套、部门 / 组织、员工：普通主数据优先迁移。
2. 岗位、员工任职、模块角色：建立独立 DocType 与 Link 关系；岗位角色组合、任职岗位分配作为有明确业务语义的关联维护动作。
3. 用户账号：资料与状态进入通用档案；凭证、密码、MFA 和会话安全走专用 API。
4. 集团基础档案、企业使用关系和申请审批：先拆出普通档案列表 / 表单，再保留审批、保护字段和启用状态迁移动作。
5. 角色权限：权限规则可逐步建成独立记录 / 子表；有效权限计算、冲突处理、授权校验始终由服务端执行。

每次迁移都必须先有服务端 Document Runtime / 业务行为 / API 权限验证及迁移方案，再切换前端入口。不能只做前端假迁移。

## 5. 后续新增功能的默认规则

- 新的普通业务档案或单据：优先新增 DocType Metadata、数据库结构和必要的业务行为，直接进入通用 ListView / FormView。
- 新的明细：优先使用 Table 子 DocType，不另写重复明细 CRUD 页面。
- 新的固定选项：少量技术枚举可用 Metadata options；需要用户维护、跨页面复用的业务选项必须使用 Option Dictionary。
- 新的状态：稳定编码 + 显示标签；不要在每个页面、每个 DocType 或前端 JSON 中重复硬编码标签。
- 新的列表需求：优先扩充通用 ListView / ZDataGrid 的 Metadata 配置；不得为单一业务复制整套分页、搜索、筛选和空状态代码。
- 新的表单需求：优先扩充通用 FormView / ZTX UI 字段能力；只有复杂工作流、专用设计器或实时监控才创建专项页面。
- 专用页面如有必要，只实现不能通用化的业务动作；基础列表、字段输入、确认、通知和状态显示仍复用现有组件。

## 6. 当前边界

本盘点不把平台级资源强行放进租户 Document Runtime，不把审批、安全或编号等领域逻辑降级为纯字段 CRUD，也不要求一次性迁移所有旧页面。每一项迁移都应当是可独立验收的纵向切片，并同时覆盖 Metadata、后端校验、数据迁移、前端通用组件和 CI。
