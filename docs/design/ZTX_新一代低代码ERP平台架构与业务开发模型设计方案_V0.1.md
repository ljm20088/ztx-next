# ZTX 新一代低代码 ERP 平台

## 架构与业务功能开发模型设计方案（讨论稿 V0.1）

> **文档定位**：从产品目标和开发者体验出发，重新设计 ZTX
> 的平台架构与业务功能开发方式。本文不是现有代码的说明书，也不代表现有
> ZTX 分支已经实现这些 API。
>
> **核心目标**：开发人员能够通过少量、约定清晰的文件定义一个产品功能；平台负责元数据验证、数据库结构、API、界面、权限、事务、生命周期、审计、测试执行和发布。复杂业务仍可利用
> Kotlin 的类型系统和 JVM
> 生态实现，不把"低代码"误解为"所有业务都必须配置化"。

------------------------------------------------------------------------

## 1. 执行摘要

ZTX 应定位为：

**以元数据驱动为默认开发方式、以 Kotlin 强类型业务扩展为高级能力、以统一
Runtime 保证业务一致性的制造业低代码 ERP 平台。**

设计目标不是把 ERPNext 的 Python 换成
Kotlin，也不是建设一个通用表单工具，而是借鉴成熟 ERP 已验证的
DocType、Controller、Child
DocType、生命周期、单据映射和业务模块组织方式，再利用 Kotlin/JVM
的静态类型、编译工具链、DSL、测试生态和运行时能力重新组织平台。

建议采用"约定文件 + 可选扩展目录"的业务功能结构：

``` text
purchase_order/
├── purchase_order.json       # 必需：业务对象和界面/能力声明
├── purchase_order.kt         # 可选：服务端特殊业务逻辑
├── purchase_order.ts         # 可选：前端特殊交互
├── purchase_order.feature    # 必需：可执行业务验收场景
│
├── rules/                    # 可选：拆分后的业务规则
├── services/                 # 可选：可复用的采购业务能力
└── tests/                    # 可选：单元、集成、契约及辅助测试
```

这不是要求每个功能都创建全部文件和目录。简单功能只需要 JSON 和
Feature；出现特殊规则时增加 Kotlin；出现特殊交互时增加
TypeScript；规则复杂后再拆分 `rules/`；多个功能需要共享业务能力时再增加
`services/`；复杂测试需要辅助代码时再建立 `tests/`。

建议采用四个核心设计原则：

1.  **约定优于配置，配置优于代码**：先用平台已有能力，再用声明式元数据，最后才编写特殊业务代码。
2.  **业务定义与业务执行分离**：JSON 描述"是什么"，Runtime
    决定"如何安全执行"。
3.  **通用机制平台化，独特规则代码化**：权限、事务、审计、生命周期、单据映射、数量跟踪等常见能力不应在每张单据中重复实现。
4.  **可执行规格先行**：Feature
    文件表达业务行为，并成为持续回归的验收依据。

------------------------------------------------------------------------

## 2. 目标、非目标与设计边界

### 2.1 目标

-   让开发者不需要为普通业务对象重复编写
    Controller、Service、Repository、DTO 和 CRUD API。
-   让字段、关系、表单、列表、基础校验、权限声明等优先通过元数据定义。
-   让复杂业务可用 Kotlin 编写，并获得 IDE
    补全、静态检查、重构和测试能力。
-   让特殊前端交互可用 TypeScript 扩展，但前端脚本不能成为安全边界。
-   让业务规则、事务、权限、租户隔离、审计、并发控制由统一 Runtime
    强制执行。
-   让业务功能的定义、扩展和验收文件在一个目录内，方便理解、审查、版本管理和发布。
-   让平台同时适合标准 ERP 模块和企业自定义业务。

### 2.2 非目标

第一阶段不追求：

-   把所有业务都做成零代码。
-   用元数据表达所有复杂算法和制造业务。
-   为每个 DocType 自动生成一套庞大的
    Entity/Service/Repository/Controller。
-   过早拆分微服务。
-   允许任意租户脚本直接执行 JVM 任意代码。
-   让浏览器端 TypeScript 承担服务端业务规则或安全校验。
-   让所有动态字段都必须成为编译期 Kotlin 属性。
-   以"代码行数最少"作为唯一评价指标。

### 2.3 设计边界

标准 ERP
功能和租户自定义功能应共享平台核心能力，但不意味着所有能力都可以任意覆盖。

-   平台内部字段、租户边界、权限策略、审计、财务控制等属于受保护边界。
-   标准业务对象可开放明确的扩展点，例如自定义字段、视图、校验规则、工作流配置和受控
    Hook。
-   租户扩展不能通过普通脚本绕过 Runtime。
-   复杂业务允许使用受信任、经过构建和发布的 Kotlin 扩展。
-   规则表达式和前端脚本必须有明确的能力范围、资源限制和版本管理。

------------------------------------------------------------------------

## 3. 成熟实践：借鉴什么，不照搬什么

### 3.1 Frappe / ERPNext：值得借鉴的地方

Frappe 将 DocType 作为应用的基本构建单元。DocType
元数据描述字段、行为和视图，框架按约定提供数据库表、表单、列表和对象访问能力。Frappe
也强调模块化组织和 Controller 文件约定。

值得借鉴：

-   DocType / JSON 元数据作为业务对象的可读定义。
-   按模块组织 DocType 与 Controller。
-   自动提供常见 CRUD、表单、列表和 API。
-   Child DocType 表达有身份、有顺序、隶属于父单据的明细行。
-   Controller 生命周期钩子表达特殊业务行为。
-   单据映射、工作流、权限和自定义机制形成完整开发体验。

### 3.2 不应机械照搬的地方

-   不应要求每个业务对象都必须有 Controller 类。
-   不应让简单字段校验、默认值、基础计算都落入手写业务代码。
-   不应让复杂跨单据能力分散在各单据 Controller 中。
-   不应把动态灵活性理解为放弃类型、安全边界和编译检查。
-   不应把浏览器脚本当成权威业务规则。
-   不应为了模仿某个 ORM 的 API 而限制数据库模型。

### 3.3 Kotlin 应发挥的独特价值

Kotlin 的优势不只是语法简洁。它可以用于：

-   用类型系统表达金额、数量、标识符和业务状态，降低类型混用风险。
-   用 data class 表达不可变的数据快照和命令/结果模型。
-   用 sealed class/interface 表达有限状态和动作结果，配合穷尽式 `when`
    检查。
-   用 DSL 将复杂规则组织成贴近业务的代码。
-   用编译器插件或构建期代码生成，为标准元数据生成类型安全绑定。
-   用 JVM 工具链、成熟测试框架和静态分析工具支持长期维护。
-   在明确的异步边界内采用 Kotlin Coroutines，或继续使用统一的 Vert.x
    Future；避免无设计地混用多套异步模型。

**原则：Kotlin 应当降低复杂业务代码的风险，而不是让每个简单业务都必须写
Kotlin。**

------------------------------------------------------------------------

## 4. ZTX 的核心开发体验：四个约定入口文件

### 4.1 文件职责

  ---------------------------------------------------------------------------------------------------
  文件                       必需性                  主要职责
  -------------------------- ----------------------- ------------------------------------------------
  `purchase_order.json`      必需                    业务对象、字段、关系、界面、权限声明、能力声明

  `purchase_order.kt`        可选                    特殊服务端业务规则、复杂计算、跨单据处理

  `purchase_order.ts`        可选                    特殊前端交互、提示、快捷操作和局部体验

  `purchase_order.feature`   必需                    业务场景、验收条件和可执行规格
  ---------------------------------------------------------------------------------------------------

文件名与功能名一致，减少开发者寻找入口的成本。平台可根据文件是否存在决定是否加载扩展；不应强制创建空
Kotlin 或 TypeScript 文件。

### 4.2 为什么 Feature 文件应成为标准入口

Feature 不只是测试代码。它描述业务人员期望系统表现出的行为：

-   Given：业务前提。
-   When：发生的业务动作。
-   Then：可观察的业务结果。

场景应尽量描述业务，不描述点击哪个按钮、调用哪个类或执行哪条 SQL。UI
自动化测试可以另设 Playwright 测试，但不能把所有业务规则都写成脆弱的 UI
点击脚本。

Gherkin 的官方定义将 Feature
文件视为可执行规格、自动化测试和系统行为文档；Scenario 通常采用
Given/When/Then 结构。Step Definition 负责把业务步骤连接到测试驱动代码。

### 4.3 目录结构：入口稳定，复杂度按需展开

``` text
apps/
└── purchase/
    ├── module.json
    └── doctype/
        ├── purchase_order/
        │   ├── purchase_order.json
        │   ├── purchase_order.kt
        │   ├── purchase_order.ts
        │   ├── purchase_order.feature
        │   ├── rules/
        │   │   ├── supplier_qualification.kt
        │   │   ├── quantity_policy.kt
        │   │   └── source_quantity.kt
        │   ├── services/
        │   │   ├── purchase_order_submission.kt
        │   │   └── source_document_link.kt
        │   └── tests/
        │       ├── purchase_order_unit_test.kt
        │       ├── purchase_order_integration_test.kt
        │       └── fixtures/
        │
        ├── purchase_order_line/
        │   └── purchase_order_line.json
        └── purchase_receipt/
            ├── purchase_receipt.json
            └── purchase_receipt.feature
```

目录规则：

-   `rules/`：放置仅属于当前业务功能、但值得拆分命名的规则策略。简单规则留在主
    `.kt` 文件，不要为了形式拆文件。
-   `services/`：放置有明确业务语义、可被多个业务入口复用的能力。不是传统意义上每个
    DocType 必须有一个 Service。
-   `tests/`：放置 Kotlin
    单元测试、集成测试、测试夹具和复杂测试辅助代码。主要验收场景仍放在同级
    `.feature` 文件，方便开发者第一眼看到功能规格。
-   测试步骤定义可集中在模块级公共测试支持中，避免每个 Feature
    重复写一套 Given/When/Then glue code。
-   目录均按需创建，不创建空壳。

### 4.4 为什么不把所有东西放进一个文件

单文件入口对小功能非常友好，但复杂 ERP
功能可能包含多个规则、多个单据映射和多个测试维度。强行把所有代码放在一个
`.kt` 文件会导致文件膨胀、职责混杂和冲突频繁。

因此采用"入口文件 + 可选目录"：

-   入口文件是稳定约定。
-   子目录是复杂度增长后的组织工具。
-   拆分应由可读性、复用性和变更边界驱动，而不是规定每个功能都必须有相同数量的类和文件。

------------------------------------------------------------------------

## 5. 贯穿案例：采购订单

下面示例用于说明目标开发体验。所有 JSON 字段、Kotlin DSL、TypeScript API
均为**拟议设计**，不是现有 ZTX
API，也不是可直接编译运行的现成代码。真正实现时必须先定义并验证正式
Schema、DSL 和测试契约。

### 5.1 `purchase_order.json`：描述业务对象

``` json
{
  "doctype": "PurchaseOrder",
  "label": "采购订单",
  "table": {
    "schema": "pur",
    "name": "purchase_order"
  },
  "fields": [
    {
      "name": "supplier",
      "type": "reference",
      "target": "Supplier",
      "required": true
    },
    {
      "name": "order_date",
      "type": "date",
      "required": true
    },
    {
      "name": "delivery_date",
      "type": "date"
    },
    {
      "name": "currency",
      "type": "reference",
      "target": "Currency",
      "required": true
    },
    {
      "name": "lines",
      "type": "children",
      "target": "PurchaseOrderLine",
      "required": true
    },
    {
      "name": "total_amount",
      "type": "money",
      "readOnly": true,
      "calculation": "sum(lines.amount)"
    }
  ],
  "views": {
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
        }
      ]
    },
    "list": {
      "fields": [
        "supplier",
        "order_date",
        "delivery_date",
        "total_amount"
      ],
      "defaultSort": "-created_at"
    }
  },
  "document": {
    "numbering": "PUR-PO-.YYYY.-.#####",
    "lifecycle": ["draft", "submitted", "cancelled"],
    "capabilities": [
      "create",
      "read",
      "update",
      "submit",
      "cancel"
    ]
  }
}
```

设计说明：

-   JSON 只表达受支持的声明式配置，不允许嵌入任意
    SQL、Kotlin、JavaScript 或任意脚本。
-   字段类型必须由平台 Schema 定义，避免每个模块自行解释字段类型。
-   `children` 是逻辑关系声明，不能简单等同于 JSONB。
-   `calculation`
    应使用受限表达式语言或平台内置计算定义；示例中的表达式只是说明意图。
-   `views` 是视图配置，不应与物理数据库结构混为一谈。
-   权限可以引用平台角色/权限策略；具体授权仍由服务端 Runtime 执行。

### 5.2 明细行是有身份的业务对象

采购订单明细不应默认被设计成不可寻址的 JSON 数组。制造业 ERP
中，明细行可能被采购收货、退货、发票匹配、采购进度和质量检验引用。

建议提供真正的 Child Record / Child DocType 机制：

``` json
{
  "doctype": "PurchaseOrderLine",
  "kind": "child",
  "parent": "PurchaseOrder",
  "fields": [
    {
      "name": "item",
      "type": "reference",
      "target": "Item",
      "required": true
    },
    {
      "name": "quantity",
      "type": "quantity",
      "required": true
    },
    {
      "name": "unit_price",
      "type": "money",
      "required": true
    },
    {
      "name": "amount",
      "type": "money",
      "readOnly": true
    }
  ]
}
```

物理存储可采用关系型明细表，例如 `pur.purchase_order_line`，至少具有行
ID、父单据
ID、行序号、版本/审计字段和必要业务字段。平台需要统一处理父子保存、删除规则、行级权限、并发、引用完整性和事务。

是否所有 Child Record 都必须拥有独立全局 DocType
能力，需要按业务语义设计；但采购订单行这类会被其他单据引用的明细，必须有稳定身份。

### 5.3 `purchase_order.kt`：只写特殊业务逻辑

``` kotlin
document<PurchaseOrder>("PurchaseOrder") {

    validate {
        require(supplier.isActive) {
            "供应商已停用"
        }

        require(lines.isNotEmpty()) {
            "采购订单至少需要一条明细"
        }

        lines.forEach { line ->
            require(line.quantity > Quantity.zero) {
                "采购数量必须大于零"
            }
        }
    }

    beforeSubmit {
        supplier.requirePurchaseQualified()
        purchaseLimits.check(this)
        sourceQuantities.checkAvailable(this)
    }

    afterSubmit {
        sourceDocumentLinks.reserveOrderedQuantities(this)
    }
}
```

这里的 DSL 是设计方向，不是已存在 API。它希望表达：

-   `document<PurchaseOrder>` 将 Kotlin 业务扩展绑定到元数据定义。
-   `validate` 是服务端权威校验。
-   `beforeSubmit` 在提交事务中执行前置检查。
-   `afterSubmit`
    表示提交业务动作完成后的事务内逻辑；若失败，整个事务应回滚。
-   `sourceDocumentLinks` 是可复用业务能力，而不是采购订单自己拼 SQL
    更新来源单据。
-   扩展不直接获取连接、不自行开启事务、不绕过租户/权限/审计机制。

### 5.4 Kotlin 类型：避免金额、数量和 ID 混用

``` kotlin
@JvmInline
value class Quantity(val value: BigDecimal)

@JvmInline
value class Money(val value: BigDecimal)

@JvmInline
value class SupplierId(val value: UUID)

@JvmInline
value class PurchaseOrderId(val value: UUID)
```

在实际系统中，`Money`
还需要币种、精度、舍入规则和汇率语义；数量还需要计量单位、精度和单位换算。仅仅将
`BigDecimal` 包装成 value class
并不能自动解决这些业务问题，但它能建立更明确的类型边界。

标准 DocType 可以在构建阶段生成 Kotlin
类型绑定；租户动态字段仍然通过动态值 API
访问。不能承诺运行时新增的任意字段会自动变成已经编译的 Kotlin 属性。

### 5.5 `purchase_order.ts`：仅用于特殊交互

``` typescript
import { form } from "@ztx/ui";

form("PurchaseOrder", ({ doc, ui }) => {
  ui.onChange("supplier", async () => {
    const supplier = await doc.getReference("supplier");

    if (supplier?.defaultCurrency) {
      ui.setValue("currency", supplier.defaultCurrency);
    }
  });

  ui.onChange("delivery_date", () => {
    if (doc.deliveryDate < doc.orderDate) {
      ui.warning("交货日期不能早于订单日期");
    }
  });
});
```

前端扩展仅改善体验：

-   可以预填充字段、展示提示、控制局部交互。
-   不能作为数据正确性的唯一保证。
-   不能绕过服务端权限、字段权限和业务校验。
-   服务端必须重新读取并验证关键业务数据，不能信任浏览器传来的计算结果。
-   TypeScript API
    应限制可调用能力，避免把任意后端内部对象暴露给浏览器。

### 5.6 `purchase_order.feature`：可执行业务规格

``` gherkin
Feature: 采购订单

  Rule: 采购订单必须包含有效的供应商和采购明细

    Scenario: 创建有效采购订单
      Given 存在一个有效供应商
      And 存在一个可采购物料
      When 创建一张包含 100 件该物料的采购订单
      Then 采购订单应创建成功
      And 订单状态应为草稿

    Scenario: 不允许零数量采购
      Given 存在一个有效供应商
      When 创建采购订单并添加数量为 0 的明细
      Then 保存应被拒绝
      And 应提示 "采购数量必须大于零"

  Rule: 采购订单提交后必须保留业务一致性

    Scenario: 提交采购订单
      Given 存在一张有效的草稿采购订单
      When 提交采购订单
      Then 订单状态应为已提交
      And 应记录提交人和提交时间

    Scenario: 已提交订单不能直接修改供应商
      Given 存在一张已提交的采购订单
      When 修改订单供应商
      Then 修改应被拒绝
      And 原供应商应保持不变
```

Feature 的重点是业务行为，不是实现细节。真正运行时由共享的 step
definitions 将步骤映射到测试驱动 API。不要为每个 Feature
重复编写一套步骤绑定。

------------------------------------------------------------------------

## 6. 平台自动完成什么：低代码的真正价值

开发者写少量业务定义，平台应自动提供下列能力：

  平台能力               业务开发者需要做什么
  ---------------------- ------------------------------
  元数据 Schema 校验     编写合法 JSON
  数据库结构规划与迁移   声明字段和关系
  基础 CRUD API          无需重复编写
  表单和列表渲染         声明视图配置
  分页、排序、筛选       使用平台通用能力
  字段级基础校验         声明 required、范围、格式等
  租户隔离               不重复编写，Runtime 强制执行
  权限和字段权限         声明策略，Runtime 判定
  乐观锁与并发控制       Runtime 统一执行
  事务                   Runtime 统一管理
  生命周期               使用标准状态和受控扩展点
  审计                   Runtime 自动记录
  子表保存和行身份       声明 Child Record 关系
  单据转换               配置映射和转换策略
  来源单据数量跟踪       使用通用业务能力
  特殊业务规则           仅在必要时编写 Kotlin
  特殊前端交互           仅在必要时编写 TypeScript
  验收测试               编写 Feature 场景

这张表是目标能力，不是声称所有能力在第一版就已经具备。必须通过分阶段实现和测试逐项兑现。

------------------------------------------------------------------------

## 7. 统一 Runtime：业务扩展不能绕过治理

建议 Runtime 作为所有业务入口的唯一受控执行边界。

### 7.1 一次保存的大致执行流程

``` text
HTTP / UI / Integration / Job
             |
             v
       Command Handler
             |
             v
     Authenticate Principal
             |
             v
      Resolve Metadata Version
             |
             v
       Validate Command
             |
             v
      Begin Transaction
             |
             v
     Tenant + Permission Check
             |
             v
       Load Current State
             |
             v
      Optimistic Lock Check
             |
             v
      Metadata Rules + Kotlin
             |
             v
       Persist Parent/Child
             |
             v
        Audit + Outbox
             |
             v
       Commit Transaction
             |
             v
       Return Result / Events
```

这是逻辑流程。具体执行顺序需要明确区分"授权检查""业务校验""持久化前
Hook""持久化后 Hook"和"事务提交后事件投递"。

### 7.2 必须统一治理的能力

-   **租户隔离**：所有数据访问都带有可信的租户上下文；业务扩展不能自行指定任意租户。
-   **权限**：操作权限、记录权限、字段权限由 Runtime 在服务端执行。
-   **事务**：一个业务命令的相关数据库变更在明确事务边界内完成。
-   **乐观锁**：并发修改时检查版本号，冲突拒绝静默覆盖。
-   **审计**：记录关键操作主体、时间、对象和变化摘要。
-   **生命周期**：草稿、提交、取消等状态转换由统一机制控制。
-   **Outbox**：需要在事务提交后可靠发布的事件，先与业务数据一起写入
    Outbox，再异步投递。
-   **幂等性**：对外部请求、重复提交和消息重试提供幂等策略。
-   **扩展治理**：Hook
    的执行顺序、失败行为、超时、重试和可访问能力必须明确。

### 7.3 Hook 不是随意执行的回调

建议定义明确的扩展阶段，例如：

-   `beforeValidate`
-   `validate`
-   `beforeSave`
-   `afterSave`
-   `beforeSubmit`
-   `afterSubmit`
-   `beforeCancel`
-   `afterCancel`

命名只是提案，最终应形成稳定的生命周期契约。

必须说明：

-   哪些 Hook 在事务内执行。
-   哪些 Hook 允许修改当前文档。
-   哪些 Hook 只能读取数据。
-   哪些 Hook 失败会回滚。
-   哪些外部副作用必须通过 Outbox。
-   Hook 是否有优先级、依赖关系和执行顺序。
-   同一 Hook 多个扩展之间如何处理冲突。

不能在数据库事务中直接执行不可回滚的外部 HTTP
副作用，然后假设数据库回滚就能撤销外部操作。

------------------------------------------------------------------------

## 8. 业务能力平台：不要让每张单据重复造轮子

元数据平台回答"对象长什么样"；业务能力平台回答"业务对象如何协作"。

建议优先研究并设计下列可复用能力：

### 8.1 Document Lifecycle

统一处理草稿、提交、取消、作废、关闭等状态动作。不同 DocType
可以声明允许的动作和状态约束，但不能自行绕过状态机。

### 8.2 Child Record

统一处理父子关系、行
ID、顺序、增删改、引用和权限。对需要被其他单据引用的明细行提供稳定身份。

### 8.3 Document Mapping

例如从采购申请生成采购订单：

``` json
{
  "mapping": {
    "from": "PurchaseRequest",
    "to": "PurchaseOrder",
    "header": {
      "company": "company",
      "supplier": "supplier"
    },
    "lines": {
      "source": "items",
      "target": "lines",
      "fields": {
        "item": "item",
        "quantity": "requested_quantity"
      }
    }
  }
}
```

该配置只说明字段映射。剩余数量、允许部分转换、重复转换、单位换算和来源追踪仍需通用映射引擎提供严格语义。

### 8.3 Quantity Tracking

采购申请 → 采购订单 → 采购收货，涉及：

-   来源明细行 ID。
-   原始需求数量。
-   已转采购数量。
-   已收货数量。
-   已退货数量。
-   剩余可处理数量。
-   超额处理策略。
-   取消和冲销后的数量恢复。

这些不能只是简单的字段映射。它们需要事务内并发控制、可追溯关系和明确的反向操作语义。

### 8.4 Approval / Workflow

审批流程应支持声明式状态、条件、角色和动作，但复杂的资格判断仍可委托给受控业务规则。工作流不能替代业务状态机，也不能让审批通过直接绕过业务校验。

### 8.5 Calculation / Rule Engine

先实现有限、可审计、可静态验证的表达式能力，例如：

-   字段计算。
-   条件必填。
-   简单比较。
-   默认值。
-   受控引用查询。
-   公式依赖分析。

不要第一版就实现一个可以执行任意代码的通用脚本语言。规则表达式必须有类型检查、依赖检测、循环检测、资源限制和错误定位。

------------------------------------------------------------------------

## 9. 元数据编译：动态配置与 Kotlin 类型安全并存

建议不要每次请求都直接解释原始 JSON。采用元数据编译/准备流程：

``` text
Metadata JSON
     |
     v
Parse + Schema Validation
     |
     v
Semantic Validation
     |
     +--> Field Type Resolution
     +--> Relationship Resolution
     +--> Permission Policy Validation
     +--> Rule Dependency Validation
     |
     v
Build Runtime Definition
     |
     +--> Query Plan
     +--> Form/List Definition
     +--> Validation Plan
     +--> Lifecycle Plan
     +--> Kotlin Binding
     |
     v
Versioned Runtime Snapshot
     |
     v
Cache + Atomic Publish
```

这里的"编译"第一阶段可以只是验证后构建不可变的执行计划，不一定马上生成
JVM 字节码。先测量性能和开发体验，再决定哪些内容值得生成代码。

### 9.1 两种访问模式

**动态访问：**

``` kotlin
val value = document.get<Money>("total_amount")
```

适合运行时新增字段、租户自定义 DocType 和动态集成。

**标准类型安全访问：**

``` kotlin
val order: PurchaseOrder = documents.get(orderId)

val supplier = order.supplier
val total: Money = order.totalAmount
```

适合平台标准业务模块。类型绑定可以由构建插件或代码生成器从元数据产生。

### 9.2 关键约束

-   生成代码必须能追溯到元数据版本。
-   编译失败必须给出 JSON 路径、字段名和错误原因。
-   元数据发布必须产生不可变版本或快照。
-   已发布的 Kotlin 扩展必须声明兼容的元数据版本。
-   运行时动态字段不能伪装成编译期已经存在的属性。
-   不允许通过反射或不安全强转把类型错误推迟到生产环境。

------------------------------------------------------------------------

## 10. 数据模型与 PostgreSQL 原则

### 10.1 不要把所有业务数据都存成 JSONB

JSONB 适合：

-   不常被关联的扩展属性。
-   结构相对灵活的配置。
-   非核心、弱关系的附加信息。

关系型表更适合：

-   需要外键或稳定引用的业务对象。
-   需要独立查询、筛选、聚合和索引的明细行。
-   被其他单据引用的来源行。
-   需要并发控制和约束的关键业务数据。
-   高频报表和数量跟踪数据。

采购订单明细应优先采用有稳定 ID 的关系型 Child
Record，因为后续采购收货、退货和发票匹配需要准确引用订单行。

### 10.2 Schema 与表命名

按业务模块划分 PostgreSQL Schema，表名不重复模块前缀：

``` sql
CREATE TABLE pur.purchase_order (...);
CREATE TABLE pur.purchase_order_line (...);
CREATE TABLE pur.purchase_receipt (...);
```

不要同时使用 `pur` schema 和 `pur_purchase_order` 表名，避免冗余。

### 10.3 元数据迁移策略

-   新增字段可以采用 Expand-first 迁移。
-   不自动删除字段或缩窄类型。
-   破坏性迁移需要明确版本、影响分析和人工授权。
-   迁移过程应可重复、可审计、可恢复。
-   元数据版本与数据库结构版本必须保持可追踪关系。
-   已发布元数据的修改应产生新版本，不能静默改变历史定义。

------------------------------------------------------------------------

## 11. TypeScript 扩展的边界

TypeScript 扩展是 UI 扩展，不是服务端业务层。

允许：

-   字段联动和辅助填充。
-   局部提示和交互校验。
-   特殊按钮和快捷操作。
-   表单区域和自定义组件注册。
-   只读数据展示和轻量交互。

不允许将其作为唯一实现：

-   金额计算权威结果。
-   库存数量控制。
-   采购资格检查。
-   权限判断。
-   提交/取消状态控制。
-   跨单据数据一致性处理。

所有关键规则都必须在服务端重新验证。浏览器可以被篡改，客户端校验只用于改善体验。

------------------------------------------------------------------------

## 12. BDD、单元测试、集成测试和 UI 测试如何分工

### 12.1 Feature 文件：业务验收规格

`purchase_order.feature`
记录业务人员能理解的行为。它应该覆盖成功路径、拒绝路径、边界条件、状态转换和重要并发场景。

### 12.2 `tests/`：实现层测试

``` text
tests/
├── purchase_order_unit_test.kt
├── purchase_order_integration_test.kt
├── purchase_order_concurrency_test.kt
└── fixtures/
    ├── suppliers.json
    └── items.json
```

-   Unit Test：单个规则和计算，不依赖真实数据库。
-   Integration Test：验证 Runtime、数据库、事务、权限和扩展协作。
-   Concurrency Test：验证并发提交、数量占用、乐观锁和幂等性。
-   Fixture：可重复创建测试数据，不能依赖开发者个人数据库状态。

### 12.3 Playwright：用户界面验收

UI
测试验证表单、列表、导航、交互和权限表现，不代替服务端业务测试。应避免用大量
UI 点击测试验证所有底层业务规则。

### 12.4 测试命令

``` bash
ztx test purchase_order
ztx test purchase_order --unit
ztx test purchase_order --integration
ztx test purchase_order --bdd
ztx test purchase_order --ui
```

以上命令是目标 CLI
设计。统一测试入口应负责准备隔离测试数据库、运行迁移、加载测试扩展、执行场景、清理数据和输出报告。

### 12.5 BDD 的质量要求

-   Scenario 使用业务语言，不泄露内部实现。
-   每个场景聚焦一个业务规则。
-   避免把一个 Scenario 写成几十步的脚本。
-   Given/When/Then 应有可观察、可断言的结果。
-   公共步骤定义集中复用，避免步骤重复和歧义。
-   Feature 与代码在同一版本控制提交中演进。
-   失败报告应定位到 Feature、Scenario、Step 和相关业务对象。

------------------------------------------------------------------------

## 13. 模块与扩展的构建、发布和安全

### 13.1 标准模块

标准模块可以包含元数据、Kotlin 扩展、TypeScript 扩展、Feature
和测试。构建产物应包含模块版本、元数据版本、扩展
ABI/契约版本和依赖信息。

### 13.2 Kotlin 扩展不是任意租户脚本

Kotlin 代码编译成 JVM 字节码后拥有较强能力，不能把"限制几个
API"误认为完整沙箱。

建议区分：

-   平台官方/受信任模块：作为应用构建产物的一部分部署。
-   经审核的企业扩展：构建、签名、授权后部署。
-   租户在线自定义：优先使用受限元数据和规则 DSL，不允许默认上传任意
    Kotlin 字节码。

### 13.3 发布检查

发布前至少检查：

-   JSON Schema 与语义校验通过。
-   Kotlin 编译成功。
-   TypeScript 类型检查和构建成功。
-   Feature BDD 通过。
-   单元和集成测试通过。
-   元数据迁移计划可执行。
-   扩展与元数据版本兼容。
-   权限和租户隔离测试通过。
-   破坏性变更得到明确审批。

------------------------------------------------------------------------

## 14. 开发者日常工作流

### 14.1 创建功能

``` bash
ztx new doctype PurchaseOrder --module purchase
```

生成：

``` text
purchase_order/
├── purchase_order.json
└── purchase_order.feature
```

默认不生成空 `.kt`、`.ts`
和空目录。这样符合"没有特殊逻辑就不写代码"的原则。

### 14.2 开发

``` bash
ztx dev
```

开发模式监视文件：

-   JSON 变更：校验 Schema、语义、关系和迁移计划。
-   Kotlin 变更：增量编译并执行相关测试。
-   TypeScript 变更：类型检查和前端热更新。
-   Feature 变更：重新执行对应业务场景。

如果元数据存在破坏性迁移或 Kotlin
与元数据版本不兼容，应阻止发布，不应静默加载。

### 14.3 测试

``` bash
ztx test purchase_order
```

### 14.4 发布

``` bash
ztx build purchase
ztx publish purchase
```

命令只是拟议体验，最终应与 ZTX 项目级统一 CLI
设计一致。发布应生成可追溯、可回滚的版本化模块产物。

------------------------------------------------------------------------

## 15. 与 ERPNext 开发体验的比较

  维度         ERPNext / Frappe 常见方式   ZTX 建议方式
  ------------ --------------------------- -------------------------------
  业务对象     DocType JSON                JSON 元数据
  服务端逻辑   Python Controller           可选 Kotlin 扩展
  前端逻辑     JavaScript                  可选 TypeScript
  验收场景     测试代码/测试模块           同目录 Feature 规格
  子表         Child DocType               有稳定身份的 Child Record
  生命周期     Controller hooks            Runtime 统一管线 + 可选扩展
  通用 CRUD    框架提供                    Runtime 自动提供
  类型安全     Python 动态模型为主         动态访问 + Kotlin 类型绑定
  业务映射     框架工具与业务代码          声明式映射 + 通用执行引擎
  数量追踪     业务逻辑和控制器协作        可复用的领域能力
  事务和审计   框架与业务代码协作          Runtime 统一治理
  扩展治理     Python/JS 生态              受信任 Kotlin 扩展 + 受限规则

此表表达目标设计差异，不代表所有 ERPNext
功能均由同一种方式实现，也不表示 ZTX 已经达到这些能力。

------------------------------------------------------------------------

## 16. 可行性分析与主要风险

### 16.1 技术可行性

-   JSON 元数据解析、Schema
    校验、版本化和生成运行时描述，是成熟的软件工程做法。
-   Kotlin
    的数据类、密封类型、值类和代码生成机制，可以支持强类型业务绑定。
-   PostgreSQL 支持关系型事务、约束、索引和
    JSONB，足以支持混合存储模型。
-   Gherkin/Cucumber 提供跨语言的可执行业务规格；Kotlin
    可以作为步骤定义实现语言。
-   TypeScript 适合浏览器交互，但不能成为安全或数据一致性的边界。

### 16.2 主要风险

  -------------------------------------------------------------------------------------
  风险                    可能后果                 缓解措施
  ----------------------- ------------------------ ------------------------------------
  元数据 Schema 过度复杂  配置比代码更难理解       从真实业务案例反推最小 Schema

  规则 DSL 过度膨胀       自创一门难维护语言       只实现高频、有限、可验证表达式

  Runtime 过度抽象        框架复杂、业务难调试     以采购链路端到端验证每个抽象

  Kotlin 类型生成复杂     构建链路脆弱             先生成简单
                                                   binding，不急于编译任意元数据

  Hook 顺序不明确         行为不可预测             定义稳定阶段、排序规则和失败语义

  子表语义不清            后续收货/退货难追踪      明确 Child Record
                                                   身份、引用和删除策略

  BDD 场景太多太慢        开发反馈变慢             分层测试、并行执行、共享测试上下文

  租户脚本安全            越权或资源耗尽           不允许默认执行任意租户 Kotlin/JS

  元数据热更新            新旧版本混用             不可变版本快照和原子发布

  事务内外部副作用        数据库与外部系统不一致   Outbox、幂等消费和补偿机制
  -------------------------------------------------------------------------------------

### 16.3 不应过早承诺的事情

-   不能承诺"绝大多数 ERP 功能都零代码"，必须通过标准业务模块统计验证。
-   不能承诺 Kotlin DSL 一定比普通 Kotlin
    更简单，必须用真实采购、库存和生产规则做可用性比较。
-   不能承诺所有元数据都应该生成 Kotlin 类。
-   不能承诺所有子表都必须独立成为完整业务 DocType。
-   不能承诺一套通用 Workflow 能解决所有业务状态问题。

------------------------------------------------------------------------

## 17. 建议的验证路线

不要先建设一个庞大的通用平台。先以采购链路验证架构。

### 阶段 A：开发体验原型

实现一个最小 DocType：

-   JSON Schema。
-   自动表单和列表。
-   基础 CRUD。
-   权限和租户隔离。
-   Feature 执行入口。

验收：一个简单基础档案只需 JSON + Feature 就能创建、查询、编辑和测试。

### 阶段 B：Kotlin 扩展原型

实现采购订单：

-   Kotlin DSL。
-   服务端校验。
-   生命周期 Hook。
-   统一事务。
-   乐观锁。
-   审计。

验收：特殊业务只写业务代码，不需要自行创建 Controller/DAO/事务代码。

### 阶段 C：Child Record 与单据映射

实现采购申请 → 采购订单 → 采购收货：

-   有身份的明细行。
-   来源行追踪。
-   部分转换。
-   已转数量与剩余数量。
-   并发数量控制。
-   取消/反向操作。

验收：并发提交和部分收货不会导致超量或数量错乱。

### 阶段 D：前端扩展与 UI 验收

实现 TypeScript 表单扩展、Playwright 测试和发布流程。

验收：客户端交互与服务端规则一致，前端绕过不会破坏业务数据。

### 阶段 E：跨模块验证

选择销售订单、库存调拨或生产订单中的一个业务流程，验证通用能力是否真正复用，而不是采购订单专属框架。

------------------------------------------------------------------------

## 18. 需要持续坚持的架构判断

1.  不以现有 ZTX 类和模块结构作为新设计约束。
2.  不为每张 DocType 强制创建 Entity、Service、DAO、Controller。
3.  不让元数据承担所有复杂业务。
4.  不让 Kotlin 扩展绕过统一 Runtime。
5.  不把前端脚本当成服务端业务规则。
6.  不把所有明细都存成 JSONB。
7.  不把规则引擎做成任意代码执行器。
8.  不以抽象数量衡量架构质量。
9.  先让一个采购业务端到端成立，再推广平台抽象。
10. 每个重要能力都必须有 BDD 或相应自动化测试证明。

**最终开发者体验目标：**

``` text
定义业务：purchase_order.json
实现特殊规则：purchase_order.kt       # 可选
实现特殊交互：purchase_order.ts       # 可选
描述验收行为：purchase_order.feature

需要拆分时：
rules/
services/
tests/

平台负责：
数据库、API、UI、权限、租户、事务、生命周期、
审计、并发、业务能力执行、测试和发布。
```

ZTX 的竞争力不应来自"比 ERPNext
少写几行代码"，而应来自：**普通业务定义足够简单，复杂业务表达足够强，所有业务执行足够可靠。**

------------------------------------------------------------------------

## 19. 参考资料

以下资料用于支撑设计原则。它们是成熟框架和语言工具的官方文档，不代表 ZTX
必须逐项复制其实现。

1.  Frappe Framework --- DocType\
    https://frappe.io/framework/doctype\
    DocType 元数据、约定式开发、模块和 Controller 的设计思路。

2.  Frappe Framework --- Understanding DocTypes\
    https://docs.frappe.io/framework/user/en/basics/doctypes\
    DocType 的基本概念及元数据模型。

3.  Frappe Framework --- Controllers\
    https://docs.frappe.io/framework/user/en/basics/doctypes/controllers\
    Controller 的职责和文档生命周期钩子。

4.  Frappe Framework --- Child / Table DocType\
    https://docs.frappe.io/framework/user/en/basics/doctypes/child-doctype\
    父子单据和 Child DocType 的关系模型。

5.  Cucumber --- Gherkin Reference\
    https://cucumber.io/docs/gherkin/reference/\
    Feature、Rule、Scenario、Given/When/Then 的语法与用途。

6.  Cucumber --- Introduction\
    https://cucumber.io/docs/\
    Gherkin 作为可执行规格、自动化测试和行为文档的定位。

7.  Kotlin --- Data Classes\
    https://kotlinlang.org/docs/data-classes.html\
    Kotlin 数据类及编译器生成能力。

8.  Kotlin --- Sealed Classes and Interfaces\
    https://kotlinlang.org/docs/sealed-classes.html\
    使用受控类型层次表达有限状态和穷尽式分支的能力。

------------------------------------------------------------------------

## 20. 结论

ZTX 应该借鉴 ERPNext 的 DocType、模块约定、Child DocType、Controller
生命周期和低代码体验，但不应该把 Python Controller 的组织方式原样翻译成
Kotlin Controller。

更好的方向是：

-   JSON 定义业务对象和可声明的能力。
-   Kotlin 只承担确实需要代码的服务端业务。
-   TypeScript 只承担特殊客户端交互。
-   Feature 成为业务行为的可执行验收规格。
-   `rules/`、`services/`、`tests/` 为复杂功能提供自然的组织空间。
-   Runtime 统一处理安全、事务、权限、并发、生命周期和审计。
-   业务能力平台沉淀单据映射、数量跟踪、审批和状态转换等跨单据机制。
-   元数据编译与 Kotlin 类型绑定兼顾动态扩展和静态可靠性。

**ZTX 的目标是让开发人员只需要描述业务本身，而不必反复搭建 ERP
的基础设施。**