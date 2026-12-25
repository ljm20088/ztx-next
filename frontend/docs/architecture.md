# ZTX 前端工程与工作区架构

## 当前工程结构

    frontend/
    ├── apps/
    │   └── erp-web/             # Vue 3 ERP Web 应用
    ├── packages/
    │   ├── api-client/          # 统一 HTTP 请求、错误规范化
    │   ├── design-tokens/       # CSS Variables 与视觉令牌
    │   └── ui/                  # ZTX 自有基础 UI 组件
    ├── docs/
    ├── package.json
    └── pnpm-workspace.yaml

依赖方向：

    erp-web
      ├── api-client
      ├── design-tokens
      └── ui
           ├── Reka UI（无样式交互原语）
           ├── TanStack Table（数据网格）
           └── Lucide（图标）

当前各包位于同一 pnpm Workspace，不单独发布或部署。只有出现真实消费者和稳定职责时才新增包；不保留只有占位导出的空业务包或测试工具包。

## 工作区布局与导航

- 顶部：品牌标识、工作区多标签；右侧仅全屏、通知和用户图标。
- 左侧第一级：ERP 业务模块。
- 左侧第二级：当前模块下的业务分类。
- 右侧浮层第三级：二级分类对应的具体功能入口。
- 主内容区：当前路由页面。
- 桌面端支持二级菜单悬停打开三级浮层；触屏端通过点击展开。
- Escape 和方向键用于菜单关闭、焦点返回和层级导航。
- 不提供第四级菜单。

## Metadata 与 Document Runtime 接口

ERP Web 直接消费当前原型的服务端 API：

- GET /api/v1/metadata/{doctype}：读取 DocType JSON Metadata。
- GET /api/v1/documents/{doctype}?page={page}&pageSize={pageSize}：读取分页列表。
- GET /api/v1/documents/{doctype}/{id}：读取单据。
- GET /api/v1/documents/{doctype}/{id}/values/{field}：读取字段值。
- POST /api/v1/documents/{doctype}：创建单据。
- PUT /api/v1/documents/{doctype}/{id}：按版本号更新单据。

apps/erp-web/src/runtime/metadata.ts 负责把服务端原始 Metadata 转换为列表和表单视图使用的字段结构。父单据的 Table 字段从响应中的 children 定义取得子表字段，子表仍由父单据统一保存。

当前列表分页由服务端执行；搜索、筛选和排序暂时只作用于已加载的当前页，界面会明确提示这一限制。后续需要服务端查询契约支持后，再迁移为全量查询。

## 尚未接入的能力

- 当前后端原型没有平台/企业身份认证 API。工作台默认以原型模式打开；账户菜单明确提示认证未接入。
- 登录、租户管理、组织管理、审计和报表页面保留为后续界面参考，不代表后端功能已实现，也不能作为生产环境的安全边界。
- 元数据设计器当前只提供只读入口。创建、修改和发布 Metadata 的服务端 API 尚未实现。
- 不得把演示数据或前端占位页面描述为真实业务数据或已交付业务能力。

## 视觉 Token

使用暖色中性色、低饱和铜棕色作为强调色，避免灰蓝主色。布局采用适度紧凑的信息密度，减少无意义留白，不以大面积卡片和阴影装饰页面。

设计草图作为视觉和布局方向参考；实际业务页面应逐步接入真实 Metadata 和 Document Runtime，不为演示页面制造虚假的业务数据。
