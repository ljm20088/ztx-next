# ZTX 采购订单端到端架构验证原型技术规格

**版本：** V0.1  
**文档性质：** 架构验证原型技术规格（讨论稿）  
**项目：** ZTX  
**验证对象：** 新一代低代码 ERP 平台  
**核心业务：** 采购订单  
**状态：** 待实施、待验证

---

## 1. 文档目的

本规格定义 ZTX 新一代低代码 ERP 平台的第一个端到端架构验证原型。

本原型不是正式采购模块的完整实现，也不是现有 ZTX 项目的简单重构，而是通过一个真实业务场景，验证平台架构是否成立。

核心问题是：

> 开发者能否主要通过业务元数据和少量业务代码，完成一个具有真实企业级业务约束的采购订单功能，而平台自动承担数据访问、权限、事务、生命周期、审计、前端渲染及测试等通用工作？

原型允许推翻或调整此前的架构设想。不能为了证明某个预设方案正确而强行实现。

## 2. 验证目标

### 2.1 核心目标

1. 验证元数据驱动的业务定义方式。
2. 验证 Kotlin 在低代码 ERP 中的扩展模式。
3. 验证统一 Server Runtime 的必要性和实现边界。
4. 验证统一 UI Runtime 能否自动生成可用的业务界面。
5. 验证采购订单明细、单据转换和数量追踪。
6. 验证权限、租户隔离、事务、乐观锁和审计等平台能力。
7. 验证 BDD 与 Playwright 能否覆盖业务和用户操作。
8. 验证这种开发模式是否真的比传统分层开发更简单。

### 2.2 非目标

本原型不要求：

- 实现完整采购管理模块。
- 实现完整 ERP 会计系统。
- 实现复杂审批流程设计器。
- 实现通用报表设计器。
- 实现完整移动端应用。
- 实现多数据库适配。
- 实现任意租户上传 Kotlin 字节码。
- 一开始就实现 JVM 字节码生成或自定义 DSL 编译器。

原型只实现足以验证架构的最小能力。

## 3. 架构原则

### 3.1 元数据优先

常规业务功能优先通过 JSON 元数据定义：

- 字段及数据类型
- 必填和默认值
- 字段关系
- 子表结构
- 列表和表单视图
- 生命周期能力
- 权限声明
- 数据约束
- 索引建议

只有元数据难以表达的复杂业务逻辑，才使用 Kotlin 扩展。

### 3.2 平台负责通用能力

业务开发者不应重复编写：

- Repository
- DAO
- Controller
- 基础 CRUD Service
- 权限检查
- 租户过滤
- 乐观锁
- 审计记录
- 事务控制
- 通用字段验证
- 标准列表和表单页面

这些能力由平台提供。

### 3.3 不追求抽象数量

不为了架构形式强制创建 Entity、Service、Repository、DTO 等成套类。

不为每个 DocType 创建一套传统分层结构。

查询操作允许直接返回适合前端消费的 JSON，不要求经过领域对象和 DTO 层层转换。

### 3.4 强类型与动态能力并存

Kotlin 强类型用于复杂业务逻辑和受控扩展。

元数据驱动的动态字段仍然可以通过动态 API 访问。

不能为了使用 Kotlin 而要求每个动态字段都提前编译成 Kotlin 属性。

### 3.5 前后端共同设计

采购订单原型必须包含真正可用的前端。

不能先实现后端 CRUD，再临时套一个表单页面。

Server Runtime 和 UI Runtime 必须围绕同一份元数据契约工作。

## 4. 原型总体架构

```text
                       ZTX Application
                              |
              +---------------+---------------+
              |                               |
         Server Runtime                  UI Runtime
              |                               |
      +-------+--------+             +--------+--------+
      |       |        |             |        |        |
   Metadata  Document  Security    Renderer Document Workspace
   Runtime   Runtime   Runtime     Engine   Client
      |       |        |             |        |
      +-------+--------+             +--------+
              |                               |
        Database API                    ZTX UI Components
              |                               |
          PostgreSQL                       Browser
              |
       Outbox / Audit
```

### 4.1 Server Runtime

负责：

- 元数据加载和验证
- 数据访问
- 租户隔离
- 权限验证
- 字段权限
- 参数校验
- 业务规则执行
- 事务管理
- 乐观锁
- 生命周期
- Hook
- 审计
- 事件发布

### 4.2 UI Runtime

负责：

- 元数据解析
- 表单自动渲染
- 列表自动渲染
- 子表编辑
- 文档加载和保存
- 字段错误定位
- 关联数据选择
- 筛选、排序和分页
- 用户交互扩展
- 工作区和多标签

### 4.3 数据访问层

提供简洁、统一的 DB API。

候选调用方式：

```kotlin
val order = db.get("PurchaseOrder", id)

val orders = db.list(
    "PurchaseOrder",
    filters = mapOf("status" to "Draft")
)

db.update("PurchaseOrder", id, changes)

val supplierName = db.getValue(
    "Supplier",
    supplierId,
    "supplier_name"
)
```

上述代码是 API 设计示例，不代表已经存在的实现。

业务扩展不得自行获取或管理数据库连接，不得绕过 Runtime 的租户、权限、审计和事务控制。

## 5. 原型项目结构

建议采用独立原型工程，避免被现有项目结构限制。

```text
ztx-architecture-spike/
├── apps/
│   └── purchase/
│       └── purchase_order/
│           ├── purchase_order.json
│           ├── purchase_order_item.json
│           ├── PurchaseOrder.kt
│           ├── purchase_order.ts
│           ├── PurchaseOrderBusinessLogicTest.kt
│           ├── PurchaseOrderRuntimeTest.kt
│           ├── PurchaseOrderApiTest.kt
│           └── PurchaseOrderExtensionsTest.kt  # 测试扩展夹具与注册验收
│
├── platform/
│   ├── metadata/
│   ├── document/
│   ├── database/
│   ├── security/
│   ├── lifecycle/
│   ├── audit/
│   ├── events/
│   └── ui/
│
├── frontend/
│   ├── app-shell/
│   ├── runtime/
│   ├── components/
│   ├── extensions/
│   └── tests/
│       └── e2e/                       # Playwright 浏览器验收
│
├── database/
│   ├── platform/
│   └── purchase/
│
├── src/
│   └── test/
│       └── kotlin/                    # 平台通用测试和共享测试夹具
│
└── docs/
```

### 5.1 业务文件约定

| 文件或目录 | 必需性 | 职责 |
|---|---|---|
| purchase_order.json | 必需 | 采购订单元数据和视图定义 |
| purchase_order_item.json | 有子表时必需 | 独立子表元数据；与父订单放在同一 DocType 目录 |
| PurchaseOrder.kt | 可选 | 服务端特殊业务逻辑 |
| purchase_order.ts | 可选 | 前端特殊交互 |
| `*Test.kt` | 按需 | 采购订单专属单元、集成和并发测试；与业务文件同目录，由 Gradle 仅加入测试源码集 |
| `src/test/kotlin/` | 按需 | Runtime、数据库等平台通用测试和测试夹具 |

不要求创建空文件和空目录。

简单业务尽量只需要 JSON；只有需要验证业务行为时才增加同目录 Kotlin 测试文件。

当前原型的采购订单服务端业务代码只保留一个 `PurchaseOrder.kt`。通过普通 Kotlin 函数和私有辅助函数按业务职责组织；只有后续出现明确的代码规模、复用或协作需求时，才另行评估拆分。

## 6. 采购订单业务范围

### 6.1 采购订单主数据

至少包含：

- 单据编号
- 供应商
- 采购日期
- 要求交货日期
- 币种
- 采购组织
- 采购员
- 单据状态
- 订单总金额
- 创建人
- 创建时间
- 修改人
- 修改时间
- 版本号

### 6.2 采购订单明细

至少包含：

- 明细 ID
- 物料
- 物料描述快照
- 采购单位
- 采购数量
- 单价
- 税率
- 含税金额
- 交货日期
- 已收数量
- 剩余待收数量
- 来源采购申请明细

明细必须拥有稳定 ID。

采购订单明细不能简单地作为一个无身份的 JSON 数组保存，因为后续收货、退货、发票匹配和数量追踪都可能引用具体明细行。

### 6.3 采购订单状态

原型至少支持：

```text
Draft
  |
  v
Submitted
  |
  +------> Closed
  |
  +------> Cancelled
```

具体状态转换规则：

- Draft：允许编辑。
- Submitted：已经正式生效，普通字段不允许直接修改。
- Closed：业务关闭，不再允许正常收货。
- Cancelled：取消，必须处理已有业务关联。

不允许直接修改数据库字段绕过生命周期。

## 7. JSON 元数据契约

### 7.1 设计目标

JSON 应定义业务结构，而不是把所有业务逻辑写成配置表达式。

元数据必须可以被服务端和前端共同理解。

### 7.2 示例

以下是建议的概念结构，实际字段命名和 Schema 应在原型中进一步确定。

```json
{
  "doctype": "PurchaseOrder",
  "module": "purchase",
  "label": "采购订单",
  "table": "pur.purchase_order",

  "fields": [
    {
      "name": "supplier",
      "type": "Link",
      "target": "Supplier",
      "required": true
    },
    {
      "name": "order_date",
      "type": "Date",
      "required": true
    },
    {
      "name": "delivery_date",
      "type": "Date"
    },
    {
      "name": "currency",
      "type": "Link",
      "target": "Currency",
      "required": true
    },
    {
      "name": "lines",
      "type": "Table",
      "target": "PurchaseOrderItem",
      "required": true
    },
    {
      "name": "total_amount",
      "type": "Money",
      "readOnly": true
    }
  ],

  "views": {
    "list": {
      "fields": [
        "code",
        "supplier",
        "order_date",
        "delivery_date",
        "total_amount",
        "status"
      ]
    },
    "form": {
      "sections": [
        {
          "label": "基本信息",
          "fields": [
            "supplier",
            "order_date",
            "delivery_date",
            "currency"
          ]
        },
        {
          "label": "采购明细",
          "fields": ["lines"]
        },
        {
          "label": "金额信息",
          "fields": ["total_amount"]
        }
      ]
    }
  },

  "capabilities": {
    "lifecycle": true,
    "audit": true,
    "optimisticLock": true
  }
}
```

### 7.3 元数据验证

加载元数据时必须验证：

1. 字段名称是否合法。
2. 字段类型是否受支持。
3. Link 目标是否存在。
4. Table 目标结构是否正确。
5. 必填字段是否具有明确含义。
6. 视图是否引用有效字段。
7. 权限声明是否合法。
8. 数据库映射是否冲突。
9. 依赖关系是否存在循环或不合法引用。
10. 版本是否兼容。

元数据错误必须在发布阶段暴露，不能等用户打开页面才发现。

### 7.4 元数据与数据库

元数据负责描述业务结构。

数据库仍然使用正常的关系型表结构。

不采用所有 DocType 共用一张 JSONB 大表的方案。

JSONB 可以用于不常参与关联、筛选和约束的扩展属性，但不能代替稳定的业务关系。

## 8. Kotlin 服务端扩展

### 8.1 设计目标

Kotlin 是平台受信任业务扩展的主要语言。

它应提供：

- 编译期类型检查
- IDE 自动补全
- 安全重构
- 明确的业务接口
- 可测试的规则
- 可复用的业务能力

不要求所有业务必须使用 Kotlin。

### 8.2 实现方式

复杂业务直接使用普通 Kotlin 函数表达，不引入自定义 Kotlin DSL、Builder、Rule AST 或专用规则注册机制。

例如，采购订单的服务端业务代码可以在同一个 `PurchaseOrder.kt` 文件中按职责组织：

```kotlin
fun validatePurchaseOrder(context: PurchaseOrderContext) {
    validateSupplierQualification(context)
    validateSourceQuantities(context)
    validatePurchaseLimits(context)
}
```

上例只表达代码组织方式，不代表当前已有同名平台 API。普通 Kotlin 的函数、条件、集合操作、数据类和异常机制已经足以表达跨字段、跨明细和跨单据的复杂逻辑。平台通过受控上下文提供数据库、用户、租户、文档和事务能力，业务函数不自行管理连接或事务。

采购订单常规字段校验、默认值和金额计算继续优先由 JSON Metadata 描述；只有元数据不适合表达的复杂业务才写入 `PurchaseOrder.kt`。

### 8.3 扩展执行边界

Kotlin 扩展只能通过受控上下文访问平台能力。

```kotlin
interface DocumentContext {
    val db: Database
    val user: UserContext
    val tenant: TenantContext
    val document: DocumentData
}
```

这是候选接口，不代表最终接口。

扩展不得：

- 自行开启不受控数据库连接。
- 绕过租户隔离。
- 绕过权限验证。
- 静默覆盖乐观锁冲突。
- 直接写入审计表。
- 在事务中直接执行不可回滚的外部副作用。

## 9. 前端 UI Runtime

### 9.1 前端定位

前端是本次端到端架构验证的一等组成部分。

UI Runtime 不只是动态表单渲染器，而是统一的业务交互运行时。

### 9.2 主要组成

| 组件 | 职责 |
|---|---|
| Metadata Renderer | 解析元数据并生成页面 |
| Document Client | 文档加载、保存、状态和版本管理 |
| Interaction Engine | 字段联动、交互规则 |
| Workspace | 多标签和工作区 |
| Extension Host | 加载受控 TypeScript 扩展 |
| Component Library | ZTX 自有基础组件 |

### 9.3 自动生成采购订单表单

必须支持：

- 根据字段类型选择组件。
- 必填标识。
- 字段校验。
- 只读字段。
- Link 关联选择。
- Table 明细编辑。
- 分区布局。
- 保存和提交。
- 字段级错误定位。
- 脏数据提示。
- 版本冲突提示。

### 9.4 自动生成采购订单列表

必须支持：

- 列配置。
- 筛选。
- 排序。
- 分页。
- 新建。
- 查看。
- 批量选择。
- 批量操作。
- 导出入口。
- 状态展示。
- 权限控制。

列表查询不能把全部数据加载到浏览器后再分页。

### 9.5 明细编辑器

采购订单明细应采用适合快速录入的表格交互。

至少支持：

- 新增行。
- 删除行。
- 单元格编辑。
- 键盘导航。
- 数量和金额输入。
- 行级校验。
- 错误定位。
- 行排序。
- 自动计算金额。

### 9.6 前端视觉方向

采用现代制造业企业软件风格：

- 信息密度适中偏高。
- 减少无意义留白。
- 操作紧凑。
- 视觉克制。
- 表格适合大量业务数据。
- 表单减少不必要的滚动。
- 统一 ZTX 自有组件规范。

不能将核心 UI 组件库绑定到某一个第三方组件库。

可以使用成熟 Headless 原语，但必须保留替换能力。

### 9.7 App Shell

原型实现最小工作区：

- 顶部多标签。
- 一级、二级导航。
- 三级菜单悬停弹出。
- 页面工作区。
- 右上角通知和用户入口。

不要求实现完整 ERP 菜单。

### 9.8 TypeScript 扩展示例

```typescript
import { form } from "@ztx/ui";

form("PurchaseOrder", ({ doc, ui }) => {
  ui.onChange("supplier", async () => {
    const supplier = await doc.getReference("supplier");

    if (supplier?.defaultCurrency) {
      ui.setValue(
        "currency",
        supplier.defaultCurrency
      );
    }
  });
});
```

TypeScript 负责改善用户交互。

它不能承担服务端权威业务校验、权限控制和数据一致性保证。

## 10. Document Client 与 API 契约

### 10.1 原则

前端业务页面不应自行拼接大量 HTTP 请求。

统一 Document Client 负责业务文档交互。

### 10.2 候选接口

```typescript
const doc = await doc.get(
  "PurchaseOrder",
  "PO-0001"
);

await doc.save();

await doc.submit();

const result = await list.query(
  "PurchaseOrder",
  {
    filters: {
      status: "Submitted"
    },
    page: 1,
    pageSize: 20
  }
);
```

接口必须覆盖：

- 文档读取。
- 文档创建。
- 文档更新。
- 文档保存。
- 文档提交。
- 文档取消。
- 文档关闭。
- 列表查询。
- 关联数据查询。
- 字段错误。
- 版本冲突。

### 10.3 错误响应

统一错误结构至少包含：

```json
{
  "code": "VALIDATION_ERROR",
  "message": "采购数量必须大于零",
  "fieldErrors": [
    {
      "field": "lines[0].quantity",
      "code": "INVALID_QUANTITY",
      "message": "采购数量必须大于零"
    }
  ],
  "traceId": "..."
}
```

前端应能够把错误定位到具体字段或明细行。

### 10.4 API 设计评审

原型不应为了 REST 形式而设计大量重复接口。

需要比较：

- 通用文档 API。
- 生命周期命令 API。
- 列表查询 API。
- 关联选择 API。

业务命令应明确表达意图，不能用普通更新接口绕过生命周期。

## 11. 数据库模型

### 11.1 Schema 设计

按业务模块划分 Schema。

表名不重复模块前缀。

例如：

```text
pur.purchase_order
pur.purchase_order_item
pur.purchase_application
pur.purchase_application_line
pur.purchase_receipt
pur.purchase_receipt_line
```

### 11.2 采购订单主表

```sql
CREATE TABLE pur.purchase_order (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL,
    code VARCHAR(140) NOT NULL,
    supplier_id UUID NOT NULL,
    order_date DATE NOT NULL,
    delivery_date DATE,
    currency_id UUID NOT NULL,
    status VARCHAR(32) NOT NULL,
    total_amount NUMERIC(20, 6) NOT NULL DEFAULT 0,
    version BIGINT NOT NULL DEFAULT 1,
    created_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    modified_by UUID NOT NULL,
    modified_at TIMESTAMPTZ NOT NULL
);
```

### 11.3 采购订单明细表

```sql
CREATE TABLE pur.purchase_order_item (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL,
    purchase_order_id UUID NOT NULL,
    code VARCHAR(140) NOT NULL,
    item_id UUID NOT NULL,
    description VARCHAR(500),
    unit_id UUID NOT NULL,
    quantity NUMERIC(20, 6) NOT NULL,
    unit_price NUMERIC(20, 6) NOT NULL,
    tax_rate NUMERIC(12, 6),
    amount NUMERIC(20, 6) NOT NULL,
    source_application_line_id UUID,
    created_at TIMESTAMPTZ NOT NULL,

    CONSTRAINT fk_purchase_order
        FOREIGN KEY (purchase_order_id)
        REFERENCES pur.purchase_order(id),

    CONSTRAINT uq_purchase_order_item
        UNIQUE (purchase_order_id, code)
);
```

上述 SQL 是原型示意，正式实现还需补充索引、约束、删除策略及租户安全策略。

### 11.4 数据一致性

必须验证：

- 主表和明细保存原子性。
- 明细删除和新增的一致性。
- 租户隔离。
- 外键引用。
- 唯一性约束。
- 并发更新。
- 数量精度。
- 金额精度。
- 版本控制。

金额不能使用浮点数。

Money 和 Quantity 应明确精度、舍入和单位语义。

## 12. Document Runtime

### 12.1 核心职责

Document Runtime 负责统一处理：

1. 接收业务请求。
2. 加载元数据。
3. 获取租户和用户上下文。
4. 检查权限。
5. 加载文档。
6. 检查版本。
7. 执行业务校验。
8. 执行生命周期。
9. 保存数据。
10. 写入审计。
11. 发布可靠事件。

### 12.2 执行流程

```text
Request
   |
   v
Load Metadata
   |
   v
Resolve Tenant / User
   |
   v
Permission Check
   |
   v
Load Document
   |
   v
Version Check
   |
   v
Business Validation
   |
   v
Lifecycle Hooks
   |
   v
Database Transaction
   |
   +---- Save Main Record
   |
   +---- Save Child Records
   |
   +---- Write Audit
   |
   +---- Write Outbox
   |
   v
Commit
   |
   v
Return Result
```

具体实现中，事务边界和 Hook 执行时机必须严格定义，不能简单照搬以上流程顺序。

### 12.3 Hook 设计

需要验证以下生命周期：

- beforeInsert
- afterInsert
- beforeUpdate
- afterUpdate
- beforeSubmit
- afterSubmit
- beforeCancel
- afterCancel
- beforeDelete
- afterDelete

Hook 必须明确：

- 执行顺序。
- 是否允许修改数据。
- 是否允许访问 DB。
- 是否处于事务内。
- 失败是否回滚。
- 超时如何处理。
- 是否允许异步任务。

不能允许不同入口通过不同方式绕过同一生命周期规则。

### 12.4 多入口统一执行

未来至少需要支持：

- 浏览器操作。
- 移动端操作。
- API 集成。
- 后台 Job。
- 系统内部业务调用。

所有入口必须经过统一的业务执行机制。

## 13. 权限和租户隔离

### 13.1 权限验证

至少验证：

- DocType 权限。
- 文档级权限。
- 字段级权限。
- 操作权限。
- 生命周期命令权限。

不能仅靠前端隐藏按钮实现权限控制。

### 13.2 租户隔离

所有业务数据访问必须受到租户上下文约束。

必须验证：

- 不能通过修改请求 ID 访问其他租户数据。
- 不能通过关联字段引用其他租户记录。
- 列表查询自动带租户范围。
- 子表数据不能脱离父文档绕过租户约束。
- 后台任务必须具有明确租户上下文。

数据库约束和 Runtime 校验应共同提供保护。

## 14. 乐观锁与并发控制

### 14.1 文档乐观锁

每次修改必须携带版本号。

例如：

```sql
UPDATE pur.purchase_order
SET
    status = $1,
    version = version + 1,
    modified_at = now()
WHERE
    id = $2
    AND tenant_id = $3
    AND version = $4;
```

更新行数为 0 时，应判断是否为版本冲突或记录不存在。

### 14.2 验收行为

用户 A 和用户 B 同时打开同一采购订单：

1. A 修改并保存成功。
2. B 使用旧版本保存。
3. 系统拒绝 B 的修改。
4. 明确提示数据已被其他用户修改。
5. 不允许静默覆盖 A 的修改。

### 14.3 数量并发控制

采购申请转采购订单时，必须防止并发超额转换。

仅在应用层先查询剩余数量再插入，不足以保证正确性。

需要通过事务、行锁或条件更新等机制确保并发安全。

## 15. 采购申请到采购订单的单据转换

这是本原型最重要的业务验证之一。

### 15.1 业务场景

采购申请可以生成采购订单。

支持：

- 一张申请生成多张订单。
- 多张申请生成一张订单。
- 只转换部分申请数量。
- 同一申请明细多次转换。
- 查询来源关系。
- 查询已转数量。
- 查询剩余数量。

### 15.2 数量定义

对于每条采购申请明细：

```text
申请数量 = 已转换有效数量 + 剩余可转换数量
```

取消采购订单后，应按照明确的反向业务规则恢复可转换数量。

不能简单删除原始转换记录。

### 15.3 转换关系

需要保留来源和目标之间的关系。

建议设计独立转换明细记录：

```text
source_doctype
source_document_id
source_line_id

target_doctype
target_document_id
target_line_id

converted_quantity
conversion_status
created_at
```

### 15.4 并发验收

两个用户同时将同一申请明细转换为订单：

- 两个请求同时读取剩余数量。
- 两个请求尝试转换。
- 系统必须保证最终有效转换总量不超过申请数量。
- 不能依赖前端禁用按钮实现。
- 不能只依赖普通应用层校验。

## 16. 采购收货数量追踪

### 16.1 收货业务

采购订单提交后，可以生成采购收货单。

支持部分收货和多次收货。

### 16.2 数量定义

```text
采购数量 = 已收有效数量 + 剩余待收数量
```

原型至少验证：

- 订单明细生成收货明细。
- 部分收货。
- 多次收货。
- 收货数量不能超出允许数量。
- 取消收货后的数量恢复。
- 关闭订单后的收货限制。

### 16.3 数据来源

不能通过修改采购订单明细中的一个数字来替代完整收货记录。

收货单必须作为独立业务记录保存。

订单的已收数量可以通过可靠的业务记录汇总或受控冗余维护。

## 17. 事务和事件机制

### 17.1 事务边界

一次采购订单保存必须保证：

- 主表成功。
- 子表成功。
- 审计记录成功。
- 相关 Outbox 记录成功。

其中任何必要步骤失败，整个事务必须回滚。

### 17.2 外部副作用

不能在数据库事务中直接执行不可回滚的外部操作。

例如：

- 发送邮件。
- 调用第三方服务。
- 推送消息。
- 调用外部审批系统。

应采用 Outbox 机制，在事务提交后由后台任务处理。

### 17.3 可靠性

需要验证：

- 重复消费。
- 失败重试。
- 幂等处理。
- 事件顺序。
- 消费记录。
- 死信或人工处理机制。

## 18. 元数据发布机制

### 18.1 设计目标

运行中的请求必须使用一致的元数据版本。

不能出现：

- 表单使用新字段定义。
- Server Runtime 使用旧字段定义。
- 数据库结构已经切换。
- 缓存仍然使用旧配置。

### 18.2 元数据处理

建议采用：

```text
Metadata Source
      |
      v
Parse
      |
      v
Schema Validation
      |
      v
Semantic Validation
      |
      v
Build Runtime Snapshot
      |
      v
Atomic Publish
      |
      v
Server Runtime / UI Runtime
```

初期所谓元数据编译，主要是解析、验证和构建不可变执行计划。

不要求生成 JVM 字节码。

### 18.3 版本管理

每次发布必须具有明确版本。

运行时需要能够识别：

- 当前发布版本。
- 文档创建时的元数据版本。
- 文档最后修改时的元数据版本。
- 兼容性状态。

元数据升级不得静默破坏历史文档。

## 19. BDD 与测试体系

### 19.1 测试分层

| 测试类型 | 主要目标 |
|---|---|
| Kotlin 单元测试 | 验证独立业务规则 |
| Runtime 集成测试 | 验证权限、事务和生命周期 |
| Kotlin/JUnit BDD 风格测试 | 验证完整业务行为 |
| Playwright | 验证真实浏览器交互 |
| 并发测试 | 验证数量和版本一致性 |

### 19.2 Kotlin/JUnit 中的 BDD 风格测试

业务场景直接使用 Kotlin/JUnit 表达，采用 Given-When-Then 中文注释组织测试准备、执行和结果断言。不维护独立的 Gherkin 文件，也不引入重复的 Step Definitions。

示例：

```kotlin
@Test
fun `同一采购申请明细累计采购数量不能超额`() {
    // Given：同一采购申请明细被两个订单行引用，合计数量超过剩余可转数量
    val context =
        validContext().copy(
            items =
                listOf(
                    PurchaseOrderBusinessItem("ELECTRICAL", BigDecimal("6"), "source-1"),
                    PurchaseOrderBusinessItem("MECHANICAL", BigDecimal("5"), "source-1"),
                ),
        )

    // When：执行采购订单跨单据业务校验
    val failure =
        assertThrows<PurchaseOrderBusinessViolation> {
            PurchaseOrderBusiness.validate(context)
        }

    // Then：按来源明细聚合数量后拒绝订单
    assertEquals("SOURCE_QUANTITY_EXCEEDED", failure.code)
}
```

采购订单专属测试放在 `apps/purchase/purchase_order/`，与 `PurchaseOrder.kt` 和元数据同目录；平台通用测试仍放在 `src/test/kotlin/`。DocType 目录中的 `*Test.kt` 由 Gradle 作为测试源码编译，不进入生产构建。

### 19.3 Playwright

至少覆盖：

1. 打开采购订单列表。
2. 筛选采购订单。
3. 新建采购订单。
4. 选择供应商。
5. 添加多条采购明细。
6. 修改数量和价格。
7. 验证金额计算。
8. 保存草稿。
9. 重新打开文档。
10. 提交订单。
11. 验证只读状态。
12. 显示字段错误。
13. 显示乐观锁冲突。
14. 验证不同用户的操作权限。

Playwright 不替代后端 Kotlin/JUnit 业务测试。

## 20. 验收标准

原型必须逐项验收，不能只凭页面能够打开就认定完成。

| 编号 | 验收项目 | 通过标准 |
|---|---|---|
| A01 | 元数据解析 | 能正确解析采购订单定义 |
| A02 | 元数据验证 | 无效字段和引用在发布阶段被拒绝 |
| A03 | 自动表单 | 根据元数据生成表单 |
| A04 | 自动列表 | 根据元数据生成列表 |
| A05 | 明细编辑器 | 支持明细增删改及键盘录入 |
| A06 | Document Client | 统一管理文档加载、保存和状态 |
| A07 | Kotlin 扩展 | 能执行服务端业务规则 |
| A08 | TypeScript 扩展 | 能实现前端字段联动 |
| A09 | 权限 | 服务端能够拒绝未授权操作 |
| A10 | 租户隔离 | 无法读取或修改其他租户数据 |
| A11 | 乐观锁 | 旧版本保存被拒绝 |
| A12 | 事务 | 主表、子表、审计和 Outbox 保持一致 |
| A13 | 审计 | 关键业务操作可追踪 |
| A14 | 生命周期 | 草稿、提交、取消和关闭规则正确 |
| A15 | 部分转换 | 采购申请可部分转采购订单 |
| A16 | 并发数量 | 并发转换不发生超额 |
| A17 | 收货追踪 | 支持部分收货和数量追踪 |
| A18 | 浏览器验收 | Playwright 通过核心业务流程 |
| A19 | 元数据发布 | Runtime 使用一致的元数据快照 |
| A20 | 开发体验 | 常规功能不需要传统分层代码 |
| A21 | 可维护性 | 扩展代码可独立测试和定位问题 |
| A22 | 架构边界 | Route、Runtime、DB 职责清晰 |

每项验收必须有对应测试或可复现的验收记录。

## 21. 实施顺序

采用纵向切片，不先构建大量没有业务验证价值的基础设施。

### 阶段 S0：基础骨架

- 建立独立原型工程。
- 建立 PostgreSQL 数据库。
- 建立最小 Server Runtime。
- 建立元数据解析和验证。
- 建立最小前端 App Shell。
- 建立 Kotlin/JUnit 测试入口，使用 Given-When-Then 风格组织业务验收测试。

验收：服务端和前端能够启动，元数据可以加载。

### 阶段 S1：采购订单自动 CRUD

- 完成采购订单 JSON。
- 完成数据库主表和明细表。
- 完成 DB API。
- 完成 Document Runtime 基础能力。
- 完成自动表单。
- 完成自动列表。
- 完成明细编辑器。
- 完成保存和查询。
- 完成基础 Playwright 测试。

验收：不编写传统 Controller、Repository、DAO，也能完成采购订单基本操作。

### 阶段 S2：企业级通用能力

- 权限。
- 租户隔离。
- 字段权限。
- 乐观锁。
- 事务。
- 审计。
- 生命周期。
- Kotlin 扩展。
- TypeScript 扩展。
- Outbox。

验收：采购订单具备可靠的企业级基本行为。

### 阶段 S3：跨单据业务

- 采购申请。
- 采购订单转换。
- 部分转换。
- 转换关系。
- 并发数量控制。
- 采购收货。
- 已收和剩余数量追踪。
- 取消及反向处理。

验收：证明 Runtime 不仅能做 CRUD，还能支撑真实 ERP 业务。

### 阶段 S4：架构评审

- 评估普通 Kotlin 函数的可读性、类型安全、调试体验和维护成本。
- 评估元数据复杂度。
- 评估前端自动渲染能力。
- 评估业务代码量。
- 评估 Runtime 复杂度。
- 评估测试成本。
- 评估性能和并发。
- 决定正式架构方向。

## 22. 架构评审问题

原型完成后必须回答以下问题。

### 22.1 元数据

- JSON 是否足以表达大多数常规 ERP 业务？
- 是否存在过度配置化？
- 元数据是否容易理解和调试？
- Schema 变更是否容易管理？

### 22.2 Kotlin

- Kotlin 扩展是否真的减少代码？
- 普通 Kotlin 函数是否足够清晰，是否需要拆分业务函数？
- 是否可以自动获得 IDE 补全？
- 动态字段和强类型如何共存？
- 是否存在不必要的编译期耦合？

### 22.3 Runtime

- Runtime 是否承担了过多职责？
- 是否存在万能 Runtime？
- Route 是否完全不需要直接管理数据库连接？
- DB API 是否足够简单？
- 多入口是否使用一致的业务执行机制？

### 22.4 前端

- 自动生成页面是否真正可用？
- 明细编辑器是否适合真实采购录入？
- 前端是否过度依赖元数据？
- 特殊交互是否能通过 TypeScript 扩展完成？
- UI Runtime 是否具有独立演进能力？

### 22.5 数据模型

- Child Record 是否容易管理？
- 关系型结构是否合理？
- 是否出现过度通用化？
- 数量追踪是否可靠？
- 并发控制是否真正有效？

### 22.6 开发体验

最终应重点比较以下两种实现方式：

**传统方式：**

```text
Controller
Service
Repository
Entity
DTO
Mapper
Validator
Frontend Page
Frontend API
```

**ZTX 目标方式：**

```text
purchase_order.json
PurchaseOrder.kt
purchase_order.ts
PurchaseOrderBusinessLogicTest.kt
```

当前原型将采购订单业务代码收敛在一个可选的 `PurchaseOrder.kt` 文件中。采购订单专属测试与业务文件放在同一 DocType 目录，不创建 `tests/` 子目录；平台通用测试仍放在 `src/test/kotlin/`。Gradle 仅将业务目录中匹配 `*Test.kt` 的文件加入测试源码集。

真正的验收标准是：常规业务开发是否显著减少重复代码，同时不牺牲可维护性、可测试性和业务正确性。

## 23. 关键风险与约束

### 风险一：万能 Runtime

如果 Runtime 包含所有业务逻辑，最终可能形成难以理解的庞大框架。

控制方式：Runtime 只处理通用执行机制，业务规则仍由业务模块拥有。

### 风险二：元数据过度复杂

如果所有规则都变成 JSON 配置，最终会形成一门难以调试的配置语言。

控制方式：复杂业务规则优先使用 Kotlin。

### 风险三：DSL 过度设计

为了让代码看起来像低代码而创造复杂 DSL，可能适得其反。

控制方式：与普通 Kotlin API 对比，不能证明价值就不采用。

### 风险四：前端只实现动态表单

只生成简单表单不能证明 UI Runtime 成立。

控制方式：必须包含列表、明细编辑、关联选择、错误定位、版本冲突和工作区。

### 风险五：数据模型过度通用化

所有数据都存储为 JSONB 会损害关系约束、查询能力和并发控制。

控制方式：稳定业务关系使用关系型结构，灵活扩展属性再考虑 JSONB。

### 风险六：平台能力重复实现

如果 API、后台任务和前端分别实现权限、生命周期等逻辑，会出现行为不一致。

控制方式：所有入口经过统一的 Server Runtime。

## 24. 技术选型评审

本规格不预先锁死全部技术版本。

应优先采用成熟、稳定、社区活跃的技术。

现有 ZTX 曾考虑 Kotlin、Vert.x、PostgreSQL 和 Web 前端技术，但本次原型应重新验证：

- Kotlin 是否适合服务端扩展。
- Vert.x 是否适合 Runtime 的异步执行模型。
- PostgreSQL 是否适合业务关系和事务。
- 前端框架是否适合实现元数据驱动 UI。
- BDD 工具是否能自然连接 Kotlin 和浏览器验收。

原型可以沿用已有技术，也可以在有充分证据时调整。

不应因为现有代码已经采用某种技术，就将其视为不可改变的架构前提。

## 25. 最终交付物

原型完成后至少交付：

1. 可运行的原型工程。
2. 采购订单元数据定义。
3. Kotlin 服务端扩展示例。
4. TypeScript 前端扩展示例。
5. Kotlin/JUnit 业务验收测试（采用 Given-When-Then 风格）。
6. 数据库迁移脚本。
7. Server Runtime 实现。
8. UI Runtime 实现。
9. 自动采购订单表单和列表。
10. 采购申请转换与采购收货流程。
11. Playwright 测试。
12. 并发测试。
13. A01–A22 验收记录。
14. 架构评审报告。
15. 正式架构设计建议。

## 26. 最终决策原则

本原型的目的不是证明预先设想的架构一定正确，而是通过真实业务验证，找出更简单、更可靠、更适合制造业 ERP 的实现方式。

必须坚持：

- 不照搬 ERPNext。
- 不为了 Kotlin 而 Kotlin。
- 不为了低代码而把所有逻辑配置化。
- 不为了 DDD 而引入大量业务类。
- 不把数据库访问和业务执行机制混为一谈。
- 不让前端承担服务端安全职责。
- 不让不同业务入口绕过统一 Runtime。
- 不以 CRUD 页面成功代替端到端验证。

**最终判断标准：开发者是否可以用更少、更清晰的业务代码，构建可靠、可扩展、可测试的制造业 ERP 功能。**

---

**文档结束**

**版本说明：** V0.1 为原型实施前的技术规格。本文中的 API 和数据结构均为候选设计；当前原型已决定采用普通 Kotlin 函数，不引入 Kotlin DSL。


## 27. Kotlin 业务行为、继承扩展与自定义 API（V0.1 补充）

本节作为本轮原型实施的补充约定，优先于前文中尚未明确的 Kotlin 扩展描述。

### 27.1 单 DocType 主业务文件

采购订单保持单个 `PurchaseOrder.kt`，不拆分 Pricing、Approval、Api 等文件。普通 DocType 不需要创建空 Kotlin 文件。Runtime 根据 DocType 的 module、由 `doctype` 推导的技术标识和类名约定发现主业务类。

### 27.2 生命周期与普通方法

主业务类实现 `DocumentBehavior`，生命周期方法名称和签名固定，当前 create / update 操作调用：

- `beforeCreate(document, context)`
- `beforeUpdate(document, current, context)`
- `validate(document, context)`
- `beforeSave(document, context)`

缺少某个可选方法时继承默认空实现。普通 Kotlin 方法可以自由命名，Runtime 不会自动调用它们。submit / cancel 命令尚未实现，因此不宣称相应生命周期已接入。

### 27.3 自定义 API

自定义 HTTP 方法必须显式标记 `@ZRoute(method, path)`，签名接收一个 `ApiContext` 并返回 `Future<JsonObject>`。只有标记的方法会注册路由。Runtime 启动时验证签名和冲突；请求统一经过框架路由处理。

### 27.4 跨模块扩展与替换

- `@ZExtend`：跨模块组合扩展，多个扩展按 priority 和类名确定性排序。
- `@ZOverride`：受控继承替换默认业务类；每个 DocType 最多一个替换类，且必须继承默认类。
- 不引入 ServiceLoader、DI 容器或插件市场；扩展类在启动时发现，不支持热加载。

### 27.5 Metadata 与业务规则的边界

DocType JSON 保留字段类型、required、readOnly、options、Link/Table 关系和视图等字段级元数据。不再使用通用 `rules` 数组表达采购订单业务校验、默认值、计算和状态限制；这些行为统一放在 PurchaseOrder.kt，避免两边重复维护。

### 27.6 自定义 API 的安全边界

普通 public Kotlin 方法不会自动暴露。自定义 API 只能通过显式路由声明注册，并且方法不能直接接收 Vert.x RoutingContext 或自行管理数据库连接。当前原型没有完整认证授权能力，不应将其视为生产级 API 安全边界。


## UI Runtime 实施补充（Issue #5）

采购订单列表、元数据表单、Document Client、Link 关联查询、服务端列表查询和真实 API 浏览器验收的实施契约见 [Issue #5 实施记录](../implementation/issue-5-purchase-order-ui-runtime.md)。本补充只记录 UI Runtime 的基础 CRUD，不扩展为 Submit / Cancel 工作流或最终权限安全边界。



### 11.5 Document 身份、业务编号与子表行号规范（2026-12-21 修订）

本节统一覆盖早期 SQL 示例中关于通用业务编号和子表排序的设计。后续实现以本节及《ZTX DocType Metadata 规范》第 10 节为准。

- 所有主表和子表以 UUIDv4 id 作为主键和唯一关联标识。
- 数据库不设置通用 code 列。业务编号使用有明确业务语义的字段，例如 purchase_order_no、sales_order_no、supplier_code、item_code；没有业务编号需求的 DocType 不创建编号字段。
- 数据库业务记录表不设置通用 name；Metadata JSON 不声明根级 name，内部技术标识由 doctype 推导；fields[].name 保持不变。
- 子表不设置通用 code 或 idx，使用 Runtime 维护的整数 line_no 排序。保存父单据时按明细数组顺序重新分配 1、2、3……；读取按 line_no ASC；重排不改变明细 id。
- 所有 Link 和父子关系仍使用 id。业务编号只用于业务识别，不承担主键或关联职责。

### 11.6 独立编号管理配置

编号规则由系统配置维护，Document Runtime 统一执行；Metadata 仅声明具体业务编号字段，不携带生成算法。

- 每个租户、每个 DocType 最多一条有效编号规则，并指定一个已在 Metadata 中声明的文本类业务编号字段。
- 第一版编号方式为 AUTO / MANUAL。AUTO 由后端生成，MANUAL 由用户输入；不支持多编号系列、用户选择系列、条件匹配或自定义脚本。
- 自动编号模板采用固定前缀 + 年份 + 固定宽度流水号，例如 PO{YY}{SEQ:4} 生成 PO260001，SO{YY}{SEQ:4} 生成 SO260001。
- 第一版流水周期支持不重置或每年重置；当前原型按 UTC 自然年计算，租户时区能力接入后再按租户时区计算。
- 编号规则独立配置创建后是否允许编辑。实际修改还必须通过现有角色权限及字段写入权限；后端执行强制校验，前端只负责呈现。
- AUTO 在首次成功保存新单据时分配，不在打开表单时分配；客户端不能指定或伪造自动生成值。MANUAL 在保存时校验必填和唯一性。
- 编号分配使用 PostgreSQL 原子计数，不使用 MAX(编号)+1；同一租户、同一 DocType 内唯一。已使用编号不回收，允许流水有间隔。修改规则仅影响新单据。
- 一条规则绑定一个 DocType 的一个编号字段；规则表按 tenant_id + doctype 唯一，自动流水按 tenant_id + doctype + period_key 唯一。

### 11.7 Supplier / Item 主编号与物料外部识别号

第一阶段业务配置默认值：

- Supplier 使用 `supplier_code`，编号模式为 MANUAL，当前默认 `allow_edit_after_create = TRUE`，保持既有可编辑行为。
- Item 使用企业内部 `item_code`，编号模式为 MANUAL，当前默认 `allow_edit_after_create = TRUE`，保持既有可编辑行为。
- MANUAL 表示新建时由用户录入；保存后是否允许修改由编号规则决定，并继续受角色 / 字段写入权限约束。当前原型尚无 RBAC 中间件，后续接入认证授权后完成权限联动。
- 当前不自动生成 Supplier / Item 主编号。

Item 可能有多个外部识别号，但它们不构成 Item 的多个主编号，也不构成多条 Item 编号生成规则：

- 供应商物料号：`supplier_item_no`，关联 supplier id；同一 Item 可对应多个 Supplier。
- 制造商料号：`manufacturer_part_no`，关联 manufacturer id；同一 Item 可有多个制造商标识，可设置默认项。
- 客户物料参考号：`customer_item_no`，关联 customer 或 customer group；待销售 / 客户模块具备真实使用场景后再实施。
- 条码：可有多个条码值，可按条码类型及 UOM 区分；扫码能力需要时再实施。

这些编号是带来源上下文的 Item 关联信息，不能替代内部 `item_code`，不能作为主键或 Link 目标，也不由 Document Number Runtime 生成。不要用通用 `alternate_code` 字段混存不同来源的编号。当前阶段只明确模型边界，不提前建设尚无业务消费者的完整子功能。

### 11.7 数据库迁移约定

V1–V9 历史迁移保持不变。通用 code 和子表排序字段的语义调整通过 V10 或更高版本迁移：

- 主表旧 code 值迁移至各 DocType 对应的业务字段；例如 Supplier → supplier_code、Item → item_code。
- 子表按旧 code ASC 转换为每个父记录内连续的整数 line_no，保留子表 id 与 parent id。
- 确认数据转换后删除主表 / 子表通用 code 列；子表保留 line_no。
- 为业务编号字段建立租户范围唯一约束，为子表建立父记录范围 line_no 唯一约束。
- Schema Planner 不再创建通用 code；子表由 Runtime 维护 line_no。生产普通启动仍只读校验，不自动执行迁移或 DDL。
