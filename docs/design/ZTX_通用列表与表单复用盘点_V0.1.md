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

## 6. 前端页面逐页归类

| 页面 | 当前职责 | 通用化判断 |
|---|---|---|
| `TenantOrganization.vue` | 企业、账套、组织、员工、用户、任职、岗位、角色、集团档案与审批 | **最高优先级迁移候选**。普通档案拆成独立 DocType；审批、组织移动、岗位角色组合等保留领域动作 |
| `NumberingSettings.vue` | 选择 DocType / 编号字段，维护自动或手工编号规则 | **值得迁移为通用档案**。可建立编号规则 DocType，用通用列表 / 表单编辑规则字段；编号分配、并发流水、唯一性及格式校验仍由 Number Runtime / 服务端规则负责 |
| `TenantAccount.vue` | 修改当前账号密码 | 保留专用安全表单；可复用 ZTX 通用输入、表单字段、校验和通知，不允许通用 CRUD 暴露密码字段 |
| `TenantLogin.vue`、`PlatformLogin.vue` | 企业 / 平台身份认证与初始化 | 专用认证流程，不接入业务 Document CRUD |
| `PlatformAdmin.vue` | 平台管理员密码、MFA 绑定和验证 | 专用安全流程；不做普通档案 CRUD |
| `TenantManagement.vue` | 平台租户创建、启停、数据库 Provisioning / 重试 | 平台资源，不进入租户 Document Runtime；可以复用 ZDataGrid、分页、筛选和标准字段控件 |
| `PlatformAudit.vue` | 平台审计事件查询 | 只读列表；复用表格、搜索、筛选和分页，禁止通用表单编辑 / 删除 |
| `PlatformOperations.vue` | 健康检查、数据库 / Worker 状态 | 实时运维仪表板，保留专用视图；复用状态标签、卡片和表格组件 |
| `MetadataDesigner.vue` | DocType、字段、视图等结构化元数据设计 | 保留专用设计器；内部输入、选择、表格、抽屉等复用 ZTX UI，不能用普通业务 FormView 替代设计器行为 |
| `ReportView.vue` | 报表查询 / 指标展示 | 保留报表运行时；筛选、表格、导出可复用通用能力，报表 SQL / 聚合逻辑保持专用 |
| `WorkspaceHome.vue` | 工作台、待办和业务摘要 | 仪表板，不是档案 CRUD；可复用列表摘要和卡片组件 |
| `PlaceholderView.vue` | 尚未实现的数据页占位 | 暂不迁移；先建立真实业务对象、数据模型和 API，再按通用 DocType 实现 |
| `App.vue`、`WorkspaceLayout.vue`、`WorkspaceTabs.vue`、`GlobalOverlayHost.vue` | 应用壳层、导航、页签、全局弹层 | 平台基础设施，不属于业务档案；统一复用组件和交互约定即可 |

### 编号管理迁移补充

编号规则配置本身是数据，可建成普通档案，例如字段包含 DocType、编号字段、模式、格式、重置周期和创建后是否允许编辑。其列表与表单可复用通用页面。但以下行为必须保持专用后端逻辑：

- 生成编号时的并发安全、事务与唯一性；
- 按 DocType 和周期维护流水号；
- 自动编号格式校验及编号字段锁定；
- 已有编号规则变更时的兼容与保护。

因此迁移目标是“配置 UI 通用化、编号分配逻辑专用化”，不是把 Number Runtime 删除或改成普通字段赋值。

## 7. 当前边界

本盘点不把平台级资源强行放进租户 Document Runtime，不把审批、安全或编号等领域逻辑降级为纯字段 CRUD，也不要求一次性迁移所有旧页面。每一项迁移都应当是可独立验收的纵向切片，并同时覆盖 Metadata、后端校验、数据迁移、前端通用组件和 CI。

## 8. 死代码与重复实现清理审计（2026-12-22）

本节区分“已确认删除”“仍有消费者必须保留”和“尚未完成自动扫描”，避免仅凭文件名或代码看起来相似就删除。

### 8.1 当前已核对结果

| 对象 | 核对结果 | 处理 |
|---|---|---|
| 前端 JSON 状态标签字典 | 旧的 `option-labels.zh-CN.json` 不在当前分支；旧的每 DocType `statusLabels` 配置已从当前 Metadata 类型与主要视图消费路径移除 | 保持动态 Option Dictionary，不恢复硬编码映射 |
| `option-dictionaries.ts` | 被 ListView / FormView 调用，包含字典预加载、缓存、失效和停用项处理 | 属于活跃运行时代码，不删除 |
| `ZPagination` | 已作为独立 UI 组件，供通用列表 / 表格分页复用 | 保留；继续检查是否有页面绕过统一分页 |
| `ZTable` | 仍有平台管理页面消费者；与功能更完整的 `ZDataGrid` 职责不同 | 当前不是死代码，不为统一而强行合并 |
| `PlaceholderView.vue` | 仍承接尚未实现的菜单路由 | 当前不是死代码；真实 DocType 上线后再移除对应占位路由 |
| `NumberingSettings.vue` | 仍有独立规则编辑界面 | 不是死代码；属于配置 UI 通用化候选，编号生成 Runtime 必须保留 |
| `TenantOrganization.vue` | 仍有独立资源字段集与专用操作 | 不是可直接删除的死代码；普通档案应按真实后端模型分批迁移，安全 / 审批 / 关联动作保留专用流程 |
| `PlatformAudit.vue` | 仍有只读审计列表 | 不是死代码；可复用统一表格、筛选和分页能力 |

### 8.2 自动扫描覆盖范围与人工审计边界

前端已接入 Knip 6.0.0，检查未使用文件、导出和依赖，并在 CI 中作为**阻断步骤**执行（提交 `7ff8503` 起移除 `continue-on-error`）。提交 `47599e0` 对应的扫描报告为 `{"issues":[]}`；`xlsx-export.test.ts` 已补入 Vitest 的 `.test.ts` 匹配范围，43 个测试文件 / 203 项测试通过。随后移除仅供模块内部使用的类型导出并删除临时 Knip 忽略配置；最新提交会再次通过无忽略配置的 Knip 门禁验证。Knip 是前端静态扫描，不代表全仓清理完成，也不覆盖下列全部问题。

仍需继续人工或专项审计：

- 未使用的 CSS class、Design Token 和 Tailwind utility：结合静态搜索、样式入口与生产构建产物检查，不能只依赖 Knip；
- 失效的路由、菜单项、Metadata 字段配置、历史兼容键及旧偏好键；
- 重复的列表 / 表单 / 分页 / 筛选实现：核对实际业务消费者后，逐项决定迁移到 ListView / FormView，专用业务动作继续保留；
- Kotlin 后端死代码与依赖：单独检查，不能以本次前端 Knip 结果代替。

工具报告只能作为候选清单。动态路由、自动注册组件、Metadata 文件、反射调用、测试夹具和构建入口必须人工复核；不能因为静态扫描没有找到引用就直接删除。当前提交的阻断式 Knip 配置仍需由该提交对应的完整 CI 验证。

### 8.3 首轮扫描报告与已确认清理（2026-12-22）

首轮 Knip 6.0.0 报告共列出 6 个文件级问题 / 导出候选，人工核对后分类如下：

| 扫描项 | 核对结果 | 处理 |
|---|---|---|
| `xlsx-export.test.ts` | 文件存在，但 Vitest 配置只匹配 `*.spec.ts`，该测试文件实际未被测试命令执行；Knip 因而也未将其识别为测试入口 | 修正 Vitest include，同时纳入 `*.test.ts`；让测试真正执行，而不是忽略该文件 |
| `reportApiError` | 全仓搜索只有定义，无调用方；与当前统一异常提示入口无实际连接 | 删除未使用函数及其专属依赖导入 |
| `ApiErrorDetail` | 全仓搜索只有导出定义，无引用 | 删除未使用类型别名；保留仍被多个页面使用的 `ApiRequestError` |
| `ErrorNotice`、`OverlayConfirmation`、`OverlayNotification`、DocumentClient 的查询 / 结果类型、导航菜单内部类型 | 在定义文件内部仍被状态结构、方法签名或导出数据结构使用，不需要由其他模块显式导入 | 保留类型定义但移除多余的 `export`；随后删除 `ignoreExportsUsedInFile` 配置，让 Knip 直接检查未使用导出 |
| 依赖项 | 首轮报告没有未使用依赖项 | 暂无依赖删除 |

对应代码调整已提交：Vitest 测试匹配补齐、删除确认未使用的 API 错误报告函数和类型别名；首轮为避免误报临时加入的 `ignoreExportsUsedInFile` 已撤销，模块内部使用的类型改为非导出声明，避免以扫描忽略规则掩盖不必要的公共导出。

**复核结果：** 修正后的扫描报告已返回 `{"issues":[]}`，确认首轮候选均已处理或解释；XLSX 测试已纳入 Vitest 测试匹配。随后在提交 `7ff8503` 将 Knip 改为阻断式 CI 检查；该提交对应的完整 CI 仍须全部通过，才能确认正式门禁稳定。

### 8.3 清理执行顺序与验收

1. 先运行扫描并保存基线报告，逐项确认 false positive。
2. 删除明确无引用的文件、导出、依赖和旧实现；每批删除保持小范围。
3. 对仍有消费者但重复实现基础能力的页面，迁移到 ZDataGrid / ZPagination / ListView / FormView，不删除其专有业务动作。
4. 更新路由、Metadata、样式和文档，避免保留只为旧实现服务的兼容层；确需兼容的键必须有移除条件。
5. 每批执行 ESLint、TypeScript、Vitest、生产构建、后端测试和受影响的 Playwright；CI 通过后才勾选。
6. 最终报告列出删除文件 / 导出 / 依赖、保留原因、迁移页面和扫描盲区。

**当前结论：** 已确认清理旧的前端 JSON 状态标签映射；已核对的若干专用页面和组件仍有实际用途，不能误删。全仓自动死代码扫描与清理尚未完成，本节不将其标记为完成。


### 8.4 第二轮旧配置与页面复用核对（2026-12-22）

本轮按当前分支逐项检查工作区、Metadata Runtime、通用列表 / 表单、字典档案和两个专用配置页。结论如下：

| 对象 | 当前证据 | 结论 / 处理 |
|---|---|---|
| 旧全宽布局偏好键 | 本轮检查的 `WorkspaceLayout.vue` 只读取当前导航折叠键 `ztx-nav-collapsed`；未发现旧全宽偏好键的读取或迁移逻辑 | 当前检查范围内没有可删除的旧全宽键；不为不存在的键增加清理代码 |
| 导航折叠偏好 | `ztx-nav-collapsed` 同时用于读取和写入当前用户偏好 | 活跃配置，保留 |
| 工作区会话 | `workspace.ts` 使用 `ztx:workspace-session:v1` 保存标签与列表查询状态；未保存表单值和 dirty 标记不会写入 sessionStorage | 活跃会话恢复机制，保留 |
| 旧列表状态缺少 `pageSize` | `WorkspaceListState.pageSize` 为可选，`ListView` 读取时经 `normalizePageSize` 回退默认值 | 这是旧会话数据的安全兼容，不是失效布局偏好；保留，避免旧 session 导致列表状态恢复异常 |
| 旧状态标签映射 | 当前 `metadata.ts` 的 Runtime 类型与归一化结果只保留 `statusField` / `editableValues`，不再有 `statusLabels` | 不存在旧映射消费路径；保持 Option Dictionary 作为可维护业务选项来源 |
| 通用列表分页 | `ListView` 自己维护服务端分页状态并渲染 `ZPagination`，同时关闭 `ZDataGrid` 内置分页 | 分层职责明确，不是两套分页 UI；保留 |
| 字典档案 | `option_dictionary` 与子表通过 Metadata 定义；`dictionary-generic.spec.ts` 验证通用列表、通用表单的创建、编辑、停用和删除流程 | 已走通用 CRUD，不新增专用字典页面；保留现有档案与字典运行时缓存 |
| 企业组织与权限 | `TenantOrganization.vue` 当前使用 `/api/v1/tenant/organization/{resource}` 专用 API，页面还承载岗位角色组合、任职岗位组合、角色权限、有效权限检查、集团档案申请 / 审批等动作 | 不能只做路由替换或把页面整体改成通用 Document CRUD。未来可在后端模型与权限边界具备后，把普通基础档案逐项迁移；关联、权限和审批动作保留专用流程 |
| 编号管理 | `NumberingSettings.vue` 通过 `/api/v1/number-rules` 按 DocType 读取并保存规则；编号分配、流水及校验由后端 Runtime 负责 | 当前是规则配置专页而非重复的普通档案 CRUD，不删除；若以后将规则配置建模为 DocType，只迁移配置 UI，编号生成逻辑仍保留在 Runtime |

**本轮审查边界：** 上述结论来自当前分支所列文件与对应 E2E 用例的核对，不代表 CSS class / Tailwind utility、全部路由与 Metadata 文件或 Kotlin 后端已经完成全量扫描。后续仍需对这些范围单独审计，并将真正可迁移的普通档案按纵向切片迁移，不能为了减少页面文件而破坏现有 API、权限或领域动作。


### 8.5 平台审计列表复用核对（2026-12-23）

- `PlatformAudit.vue` 是只读平台审计页，保留独立 API、事件标签与只读业务语义；不迁入租户 Document Runtime，也不增加编辑 / 删除。
- 原页面自行编写原生 table、表头单元格间距和空结果文案；改为复用 `ZTable` 的统一表格容器 / 单元格样式、`ZEmptyState` 的加载 / 空结果状态，以及 `ZStatusTag` 的结果状态呈现。
- 补充明确 loading 状态，避免首次 API 请求尚未完成时短暂显示“暂无审计记录”。
- 此次属于基础 UI 复用，不改变 API、字段、排序、权限或只读行为。新增组件测试覆盖加载过程、成功数据和空结果；完成与否以当前提交 CI 为准。


### 8.6 CSS / Tailwind Token 第二轮消费者核对与首批清理（2026-12-23）

本轮对当前分支 145 个前端源码 / 配置文件进行 Token 名称检索，并对全部 53 个 Vue 文件和 82 个 TypeScript 文件核对 `@theme` 实际生成的常用 utility 名称。区分了直接 CSS 变量引用、Tailwind utility 消费和仅存在于定义 / 测试中的候选；没有把“存在于 `@theme` 映射”视为实际消费者。

**确认保留的动态 / 间接消费者：**

- 图标尺寸：`ZIcon` 根据 `size` 档位动态读取 `--ztx-icon-size-*`；`ZIconButton` 使用 md 尺寸。
- 品牌标记尺寸：`ZBrandMark` 使用 `size-ztx-brand-mark-sm/lg`。
- 图表系列色：`WorkspaceHome` 使用 `--ztx-chart-series-1/2`。
- 浮层层级：Workspace 与 ZTX 浮层组件直接引用 `--ztx-layer-*`。
- 内容宽度、常用字号、品牌字距、圆角、阴影、控件与表格尺寸均找到真实 utility / CSS 消费者，保留。

**首批确认无消费者并清理：**

- 删除无运行时引用的 `disabled-opacity`、`border-width`、`popover-overlap`。
- 删除未被源码使用的显式 `space-1..8` 与 `space-section` 别名及对应 Tailwind 映射；保留 `--ztx-space-unit: 4px`，由 Tailwind 默认 spacing utility 派生常用间距。
- 删除未使用的 `font-weight-ztx-regular/medium/bold/extrabold`、`tracking-ztx-normal/wide` 与 `text-ztx-brand` 映射及对应变量；保留页面 / 区块标题全局样式直接使用的 `--ztx-font-weight-semibold`，以及实际使用的 `tracking-ztx-brand`。
- 删除未找到运行时消费者的 rail、on-primary-soft、welcome-start/end、success-indicator、icon-muted、number-accent 颜色变量及映射；对比度测试同步移除仅为这两个无消费者颜色保留的历史组合，继续覆盖实际使用的 number-muted 和图表系列色。
- 更新主题测试：去掉对废弃 Token 的值断言，改为验证 4px 基础单位通过 Tailwind 全局 spacing 映射；禁用控件仍断言使用语义色并保持 opacity=1，不再保留无人消费的 opacity Token。

**验证边界：** 首批删除以源码直接引用与 utility 名称扫描结果为依据；生产 CSS 构建和完整 CI 仍需验证此次变更。K 工作包整体仍未完成，Kotlin 后端死代码审查、其他专用页面重复能力的逐项审查，以及当前提交的 CI 验收仍未完成。未据此勾选 K 的整体验收项。


### 8.7 孤立组件与 Kotlin 生产代码首轮审查（2026-12-23）

**保留的通用日期范围组件：**

- `ZDateRangePicker.vue` 在当前应用 21 个 Vue 页面（包括通用 ListView、FormView、FilterBuilder）中暂无直接消费者；这只说明当前页面尚未接入，不代表组件本身没有长期价值。
- 该组件提供成对日期输入、区间先后校验、端点独立错误状态和可选清除能力，适用于报表、统计、库存 / 采购查询等未来需要“一个日期范围字段”的场景。
- 保留 `ZDateRangePicker.vue`、独立组件测试与 `@ztx/ui` 公开导出，作为通用组件库能力；当前 ListView 筛选继续按已确认的交互使用两个独立日期条件，不强制切换为组合式范围控件。
- `DateRange`、`DateRangePreset` 与 `getDateRangeForPreset` 继续保留，供组件及 FilterBuilder 的快捷预设分别使用。后续出现真实消费者时直接复用，不必重复实现日期范围校验。

**Kotlin 生产代码首轮审查：**

- 当前树包含 22 个 Kotlin 生产源码文件与 16 个 Kotlin 测试文件。
- 已核对主启动入口 `Main.kt` 对 Schema 同步、Metadata 加载 / 热更新、行为注册、外部引用、PostgreSQL Document Store、Document Routes 与 Business Routes 的装配。
- 已核实 `MetadataDirectoryLoader` 被开发模式 Metadata 加载与文件监听测试使用；`MetadataResourceLoader` 由 `MetadataRegistry` 负责 classpath / JAR 资源发现；`MetadataFileWatcher`、`MetadataRuntimeSnapshots`、`MetadataSnapshotCompatibility` 有真实运行时和专项测试；`DocumentNumberRule` 参与编号读写和校验；`DocumentBehaviorRegistry` 通过类路径扫描发现扩展和注解路由，不能仅凭普通静态引用次数判断是否使用。
- 这轮未发现有充分证据可安全删除的 Kotlin 生产文件。该结论仅为文件 / 启动链首轮审查；反射调用、扩展函数、私有方法与所有方法级死代码仍需继续人工核对，不将 Kotlin 编译 / 测试通过等同于死代码扫描完成。

本轮 Token 清理仍需以新 HEAD 的完整 CI 验证；日期范围组件保留，不计作死代码。K 工作包整体保持未完成，未勾选其余清理验收项。

### 8.8 Kotlin 方法级调用审计与解析入口收敛（2026-12-23）

本轮对当前 PR 分支的 38 个 Kotlin 生产 / 测试文件进行精确名称检索，并结合 Registry、Runtime、Loader 的实际调用链复核。

- `MetadataRegistry.parseMetadataResource` 仅有一处测试调用，没有生产调用者；其实现只是转发到 `MetadataResourceLoader.parse`，没有增加 Registry 行为或校验。
- 删除该内部转发方法，将“无效 JSON 元数据应报告资源路径”测试移动到 `MetadataResourceLoaderTest`，直接测试真正负责解析的 `MetadataResourceLoader.parse`；异常类型与资源路径断言保持不变。
- 反向核对后确认 `MetadataRegistry.externalReferenceTargets` 由 `DocumentRuntime` 初始化时用于检查缺失 Provider；`MetadataFileWatcher.start` 由应用启动入口调用、`pollNow` 由热更新测试触发；快照发布 / 兼容检查、编号规则、字典校验和行为注册均有运行时链路或测试覆盖，保留。
- 此次只清理一个职责重复的内部转发入口，不代表 Kotlin 全部方法已完成死代码审计；其他方法仍按“源码调用 + 测试 + 反射 / 约定入口”逐项判断。K 工作包不提前标记完成。

- 同一轮方法级审计还删除了未被任何业务流程调用的 `PurchaseOrder.calculateTotal()`：其金额计算与 `beforeSave()` 保存时的行金额 / 总金额计算重复，唯一引用只是用于验证“普通 public 方法不会自动成为 HTTP 路由”的测试路径。该路由安全测试已改为检查实际由 Runtime 调用、但未标注 `@ZRoute` 的 `beforeSave`；保留测试目的与保存逻辑，不再保留无消费者的第二套计算实现。

### 8.9 平台 / 租户 API 会话失效处理收敛（2026-12-23）

- 复核 6 个平台 / 租户页面发现，它们重复判断 HTTP 401 并分别跳转登录页；平台页与租户页的目标路由不同，但识别会话失效的逻辑相同。
- 在 shared/api.ts 增加轻量 requestJsonWithAuthRedirect 包装：底层仍使用统一 @ztx/api-client 的 requestJson 和 ApiClientError；仅当状态码为 401 时调用页面提供的跳转回调，其他错误原样抛出。API Client 本身不依赖 Vue Router，也不包含平台 / 租户路由知识。
- TenantAccount、TenantOrganization、PlatformAudit、PlatformAdmin、PlatformOperations、TenantManagement 六个页面接入该入口，保留原有 /tenant/login 或 /platform/login 目标；不改变 API、表单数据、错误提示或业务动作。
- 新增共享 API 单元测试，覆盖 401 执行一次回调，以及 403 不触发登录跳转。

### 8.10 专用页面通用能力复用边界复核（2026-12-23）

| 页面 | 当前复用与职责 | 本轮结论 |
|---|---|---|
| TenantManagement.vue | 已使用 ZTable、ZStatusTag、ZEmptyState；创建租户会触发独立数据库 Provisioning，列表还有启用 / 停用 / 重试操作 | 平台控制面资源，不迁入租户 Document Runtime；目前没有重复的通用 CRUD 可替换 |
| TenantOrganization.vue | 已使用 ZDataGrid；页面包含企业、账套、组织、员工、用户、任职、岗位、角色等档案，同时承载岗位角色组合、任职岗位分配、权限维护 / 检查和集团档案审批 | 不能整体迁移；普通档案仍是 DocType 化候选，但当前专用 API 尚无对应服务端实现，必须先补齐真实数据模型、Schema、租户隔离、授权与纵向测试，再逐项迁移 |
| NumberingSettings.vue | 使用 ZFormField、ZSelect、ZInput 与专用 /api/v1/number-rules API；界面围绕 DocType 与编号字段编辑规则 | 保留当前专用配置入口；后续可把规则配置建模为独立 DocType 后复用 ListView / FormView，但流水分配、并发安全、唯一性和规则校验继续归 Number Runtime |
| PlatformOperations.vue | 聚合 /health/live、/health/ready 与 Worker 状态，提供刷新和服务状态摘要 | 运维仪表板，不是档案 CRUD；保留专用聚合查询，只在出现重复状态表格时复用 UI 组件 |
| PlatformAudit.vue | 只读审计事件；已用 ZTable、ZStatusTag、ZEmptyState | 保留只读语义和专用 API，不增加 Document Runtime 编辑 / 删除 |
| ReportView.vue | 当前未接入报表数据集 / 查询 API，使用明确的未配置空状态 | 不虚构通用筛选或结果表；待报表运行时具备真实查询定义后再复用 FilterBuilder / ZDataGrid 等能力 |

**结论：** 本轮不强行迁移 TenantOrganization 或 NumberingSettings，也不创建第二套 CRUD 引擎。K 工作包先完成已有页面横切重复逻辑的安全收敛；跨页面的普通档案迁移仍须按真实后端支持情况切成独立纵向工作包，不能把缺少 API 的 UI 当作已经具备可迁移的 CRUD。
- 另对当前 20 个应用 Vue 页面检查未闭合的 Tailwind 任意值 class；只发现 `TenantOrganization.vue` 新增表单容器的 `mb-[14px` 缺少右方括号，已修正为 `mb-[14px]`。未发现其他同类问题，不扩大为无证据的 CSS class 清理。

### 8.11 Gradle 版本目录未使用项清理（2026-12-23）

- 核对 `build.gradle.kts` 的实际依赖声明，以及 Kotlin / 测试代码和仓库资源引用后，确认 `testcontainers` 版本号没有对应 library alias、Gradle 依赖声明或容器测试入口。
- `slf4j-api` 与 `logback-classic` 仅在 `libs.versions.toml` 中定义别名；根构建没有引用这两个别名，当前生产 / 测试代码也没有显式 SLF4J / Logback API 调用或 Logback 配置文件。
- 删除孤立的 `testcontainers` 版本号、未使用的 `slf4j` / `logback` 版本号及两个未使用 library alias。此举只清理版本目录元数据，不改变当前实际依赖图；Vert.x、Flyway、PostgreSQL JDBC、SnakeYAML、JUnit 和 Vert.x Web Client 依赖均保留。
- 未来确实需要容器测试或独立日志后端时，再按实际使用场景加入依赖与版本，不预留无人引用的版本别名。
- 清理后必须由当前 HEAD 的 Gradle 配置 / 后端测试 CI 验证；K 工作包整体未完成，不提前勾选依赖清理验收项。

### 8.12 租户组织列表加载 / 空状态复用补齐（2026-12-23）

- 复核发现 TenantOrganization.vue 已有 loading 状态和统一 ZDataGrid，但未向 DataGrid 的空状态插槽提供加载 / 错误 / 空数据反馈；首次加载与空结果可能表现为没有记录行的空白表格。
- 为 ZDataGrid 的 empty-state 插槽增加只读 search 参数，值来自当前全局搜索框；不改变现有筛选、排序、选择、列宽和分页行为。调用方可以根据当前搜索词区分“暂无记录”和“没有匹配结果”。
- TenantOrganization.vue 复用现有 ZEmptyState，分别显示加载中、接口错误、搜索无匹配和真实空列表；已有顶部错误信息、刷新入口和领域操作保持不变。
- 新增 TenantOrganization 页面测试覆盖加载完成、空数据、搜索无结果和加载失败；新增 ZDataGrid 测试覆盖空状态插槽能收到当前搜索词。
- 本次不改变组织管理后端 API，不代表普通档案已迁移成 DocType CRUD；迁移仍需真实数据模型、Schema、租户隔离与授权边界齐备后纵向实施。


### 8.13 平台管理员身份加载反馈复用（2026-12-23）

- 复核发现 PlatformAdmin.vue 首次读取管理员身份时，页面仅在请求结束后渲染身份卡片；请求期间主内容区域为空白，首次请求失败后也没有页面内重试入口。
- 增加独立 loadingAdmin 状态和 loadAdmin()，复用现有 ZEmptyState 呈现读取中及读取失败；失败时保留原顶部 API 错误提示，并提供重试按钮。
- 管理员身份成功加载后，原身份信息、MFA 绑定 / 验证、密码修改功能及平台登录 401 跳转保持不变；不修改任何 API、权限或安全流程。
- 新增 PlatformAdmin 页面测试，覆盖等待请求时的加载反馈、成功后显示管理员身份，以及首次失败后通过重试恢复。

### 8.14 编号管理状态反馈与会话处理复用（2026-12-23）

- 复核发现 NumberingSettings.vue 在首次加载期间会渲染空的配置表单；请求失败后，列表为空又会被误显示为“当前没有声明唯一业务编号字段的 DocType”，无法区分加载、失败和真实空结果。
- 增加 loadFailed 状态并复用 ZEmptyState：首次读取显示加载中；读取失败显示错误状态和重试入口；成功但确实没有可配置编号字段时显示明确空状态。已有数据刷新失败时保留已加载配置，顶部错误提示仍可见。
- 编号规则读取与保存均接入 requestJsonWithAuthRedirect，会话失效时返回租户登录页；请求路径、方法、JSON 请求体和 API 契约不变。
- 新增 NumberingSettings 页面测试，覆盖加载中、成功显示规则、真实空结果、加载失败及重试恢复。
- 规则编辑控件、自动 / 手工编号模式、流水周期、创建后编辑策略保持专用配置界面；编号流水分配、并发安全和唯一性仍由后端 Number Runtime 负责，不迁移或简化领域逻辑。
### 8.15 JSON API 请求包装收敛（2026-12-23）

- PlatformAdmin、TenantManagement 与 TenantOrganization 各自维护了一份相同的 JSON 请求包装：默认 GET、按需设置 JSON Content-Type、序列化 payload，并在 401 时执行页面指定的登录跳转。
- 在 shared/api.ts 新增 createJsonRequesterWithAuthRedirect 工厂，统一请求方法 / 请求头 / 请求体序列化和 401 委托；三个页面分别提供平台或租户登录回调，不将路由依赖放入 API Client。
- 删除三个页面中的重复包装函数，原调用方式和业务 API 路径、方法、payload 保持不变。登录页仍用普通 requestJson，让用户名 / 密码错误继续留在登录表单，不触发会话跳转；其他不使用 JSON payload 的 GET 请求仍可直接使用 requestJsonWithAuthRedirect。
- 新增共享 API 测试验证 POST 方法、JSON Content-Type、payload 序列化和不触发未授权回调；已有 401 / 403 测试继续验证跳转条件。
- 此次是三处已确认重复实现的轻量收敛，不改平台 / 租户的身份边界，不改服务端 API 或认证流程。