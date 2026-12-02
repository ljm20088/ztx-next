package com.ztx.erp

import com.ztx.erp.runtime.DocumentRuntime
import com.ztx.erp.runtime.DocumentStore
import com.ztx.erp.runtime.DocumentValidationException
import com.ztx.erp.runtime.ExternalReferenceProvider
import com.ztx.erp.runtime.ExternalReferenceRegistry
import com.ztx.erp.runtime.MetadataException
import com.ztx.erp.runtime.MetadataRegistry
import io.vertx.core.Future
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.math.BigDecimal
import java.util.UUID

class DocumentRuntimeBddTest {
    private val supplierId = UUID.randomUUID().toString()
    private val currencyId = UUID.randomUUID().toString()
    private val itemId = UUID.randomUUID().toString()
    private val unitId = UUID.randomUUID().toString()

    // 场景：有效采购订单通过 Runtime 创建并自动计算总金额
    @Test
    fun `创建有效采购订单时应保存主表明细并计算金额`() {
        // Given：已加载有效元数据，且采购订单包含一条有效明细。
        val store = FakeDocumentStore()
        val runtime =
            DocumentRuntime(
                MetadataRegistry.loadAll(),
                store,
                externalReferences = testExternalReferences(),
            )

        // When：通过 Document Runtime 创建采购订单。
        val created =
            runtime
                .create("purchase_order", validOrder())
                .toCompletionStage()
                .toCompletableFuture()
                .join()

        // Then：Runtime 设置草稿状态，计算总金额，并将数据交给统一 Store。
        assertEquals("Draft", created.getString("status"))
        assertEquals(BigDecimal("25.000000"), BigDecimal(created.getValue("total_amount").toString()))
        assertEquals(1, store.createCalls)
        assertEquals(1, created.getJsonArray("items").size())
    }


    // 场景：Table 字段的 required 元数据负责至少一条明细，不在 Kotlin 中重复维护
    @Test
    fun requiredTableMetadataRejectsEmptyPurchaseOrderItems() {
        // Given：采购订单的 items Table 字段声明 required=true。
        val store = FakeDocumentStore()
        val runtime =
            DocumentRuntime(
                MetadataRegistry.loadAll(),
                store,
                externalReferences = testExternalReferences(),
            )

        // When：提交空明细数组。
        val failure =
            assertThrows(DocumentValidationException::class.java) {
                runtime.create("purchase_order", validOrder().put("items", JsonArray()))
            }

        // Then：由字段级 Metadata 返回 REQUIRED，且 Store 未被调用。
        assertEquals("items", failure.field)
        assertEquals("REQUIRED", failure.code)
        assertEquals(0, store.createCalls)
    }

    // 场景：缺少数量时应由字段级 required 元数据报错，而不是 Kotlin 数值校验重复报错
    @Test
    fun missingPurchaseOrderQuantityIsReportedByFieldMetadata() {
        val store = FakeDocumentStore()
        val runtime =
            DocumentRuntime(
                MetadataRegistry.loadAll(),
                store,
                externalReferences = testExternalReferences(),
            )
        val invalid =
            validOrder().put(
                "items",
                JsonArray().add(
                    JsonObject()
                        .put("item", itemId)
                        .put("unit", unitId)
                        .put("unit_price", 12.5),
                ),
            )

        val failure =
            assertThrows(DocumentValidationException::class.java) {
                runtime.create("purchase_order", invalid)
            }

        assertEquals("items[0].quantity", failure.field)
        assertEquals("REQUIRED", failure.code)
        assertEquals(0, store.createCalls)
    }

    // 场景：采购订单明细数量不合法时必须在访问数据库前拒绝
    @Test
    fun `采购数量为零时应定位明细字段并拒绝保存`() {
        // Given：采购订单包含数量为零的明细。
        val store = FakeDocumentStore()
        val runtime =
            DocumentRuntime(
                MetadataRegistry.loadAll(),
                store,
                externalReferences = testExternalReferences(),
            )
        val invalid =
            validOrder().put(
                "items",
                JsonArray().add(
                    JsonObject()
                        .put("item", itemId)
                        .put("unit", unitId)
                        .put("quantity", 0)
                        .put("unit_price", 12.5),
                ),
            )

        // When：尝试创建采购订单。
        val failure =
            assertThrows(DocumentValidationException::class.java) {
                runtime.create("purchase_order", invalid)
            }

        // Then：错误精确定位到数量字段，且 Store 未被调用。
        assertEquals("items[0].quantity", failure.field)
        assertEquals("INVALID_QUANTITY", failure.code)
        assertEquals(0, store.createCalls)
    }


    // 场景：跨模块扩展验证失败时，DocumentStore 不得执行写入
    @Test
    fun purchaseOrderExtensionFailurePreventsStoreWrite() {
        // Given：采购订单通过主业务校验，但扩展声明拒绝本次保存。
        val store = FakeDocumentStore()
        val runtime =
            DocumentRuntime(
                MetadataRegistry.loadAll(),
                store,
                externalReferences = testExternalReferences(),
            )
        val rejected = validOrder().put("_test_fail_extension", true)

        // When：执行创建操作。
        val failure =
            assertThrows(DocumentValidationException::class.java) {
                runtime.create("purchase_order", rejected)
            }

        // Then：扩展错误被传播，Store 没有收到写入调用。
        assertEquals("EXTENSION_REJECTED", failure.code)
        assertEquals(0, store.createCalls)
    }

    // 场景：元数据引用不存在的 DocType 时必须在加载阶段拒绝
    @Test
    fun `Link 字段引用未知目标时应报告元数据位置`() {
        // Given：采购订单元数据声明了不存在的 Link 目标。
        val invalid =
            JsonObject()
                .put("doctype", "Purchase Order")
                .put("name", "purchase_order")
                .put("table", "pur.purchase_order")
                .put(
                    "fields",
                    JsonArray().add(
                        JsonObject().put("name", "supplier").put("type", "Link").put("target", "Missing Supplier"),
                    ),
                )

        // When：构建元数据 Runtime。
        val failure =
            assertThrows(IllegalArgumentException::class.java) {
                MetadataRegistry.from(invalid)
            }

        // Then：加载失败并指出关联字段位置。
        assertTrue(failure.message!!.contains("fields.supplier.target"))
    }

    // 场景：视图引用不存在的字段时必须在发布阶段拒绝
    @Test
    fun `视图引用未知字段时应定位视图定义`() {
        // Given：采购订单元数据列表视图引用了未定义字段。
        val invalid =
            JsonObject()
                .put("doctype", "Purchase Order")
                .put("name", "purchase_order")
                .put("table", "pur.purchase_order")
                .put("fields", JsonArray().add(JsonObject().put("name", "supplier").put("type", "Text")))
                .put(
                    "views",
                    JsonObject().put("list", JsonObject().put("fields", JsonArray().add("missing_field"))),
                )

        // When：执行元数据语义验证。
        val failure =
            assertThrows(IllegalArgumentException::class.java) {
                MetadataRegistry.from(invalid)
            }

        // Then：错误指出视图字段引用问题。
        assertTrue(failure.message!!.contains("views.fields"))
    }

    // 场景：元数据字段名称不符合约定时必须拒绝
    @Test
    fun `非法字段名称应在元数据解析时被拒绝`() {
        // Given：元数据字段名包含非法字符。
        val invalid =
            JsonObject()
                .put("doctype", "Purchase Order")
                .put("name", "purchase_order")
                .put("table", "pur.purchase_order")
                .put("fields", JsonArray().add(JsonObject().put("name", "bad-name").put("type", "Text")))

        // When：执行元数据验证。
        val failure =
            assertThrows(IllegalArgumentException::class.java) {
                MetadataRegistry.from(invalid)
            }

        // Then：错误定位到非法字段。
        assertTrue(failure.message!!.contains("fields.bad-name"))
    }

    // 场景：应用启动时自动发现所有模块的 DocType 元数据
    @Test
    fun `加载全部模块元数据时应自动发现五个 DocType`() {
        // Given：各业务模块的 DocType 元数据均已随应用打包。
        // When：创建完整 MetadataRegistry。
        val registry = MetadataRegistry.loadAll()

        // Then：四个定义均可按 DocType 取得，且数据库映射互不相同。
        assertEquals(
            setOf("Purchase Order", "Supplier", "Item", "Work Order", "Maintenance Request"),
            registry.all().map { it.doctype }.toSet(),
        )
        assertEquals("md.supplier", registry.get("Supplier").table)
        assertEquals("md.item", registry.get("Item").table)
        assertEquals("pur.purchase_order", registry.get("Purchase Order").table)
        assertEquals("mfg.work_order", registry.get("Work Order").table)
        assertEquals("Work Order", registry.raw("work_order").getString("doctype"))
    }

    @Test
    fun `重复 DocType 应报告全部冲突资源路径`() {
        val metadata = MetadataRegistry.loadAll().raw("work_order")
        val failure =
            assertThrows(MetadataException::class.java) {
                MetadataRegistry.fromResources(
                    listOf(
                        "apps/manufacturing/work_order/work_order.json" to metadata,
                        "apps/custom/work_order.json" to metadata.copy(),
                    ),
                )
            }

        assertTrue(failure.message!!.contains("apps/custom/work_order.json"))
    }

    @Test
    fun `无效 JSON 元数据应报告资源路径`() {
        val failure =
            assertThrows(MetadataException::class.java) {
                MetadataRegistry.parseMetadataResource("apps/broken/doctype.json", "{")
            }

        assertTrue(failure.message!!.contains("apps/broken/doctype.json"))
    }

    @Test
    fun `未注册外部 Link 提供者时 Runtime 应拒绝启动`() {
        assertThrows(IllegalArgumentException::class.java) {
            DocumentRuntime(MetadataRegistry.loadAll(), FakeDocumentStore())
        }
    }

    @Test
    fun `模块资源目录缺失时应明确失败`() {
        assertThrows(MetadataException::class.java) {
            MetadataRegistry.loadAll(ClassLoader.getPlatformClassLoader())
        }
    }

    @Test
    fun `重复元数据名称应拒绝注册`() {
        val workOrder = MetadataRegistry.loadAll().raw("work_order")
        val anotherDocType = workOrder.copy().put("doctype", "Custom Work Order")

        assertThrows(MetadataException::class.java) {
            MetadataRegistry.fromResources(
                listOf(
                    "apps/manufacturing/work_order/work_order.json" to workOrder,
                    "apps/custom/custom_work_order.json" to anotherDocType,
                ),
            )
        }
    }

    // 场景：供应商和物料通过同一套元数据 Runtime 创建
    @Test
    fun `供应商和物料应通过通用 Runtime 创建`() {
        // Given：已注册 Supplier 和 Item 两个 DocType。
        val store = FakeDocumentStore()
        val runtime = DocumentRuntime(MetadataRegistry.loadAll(), store, externalReferences = testExternalReferences())

        // When：分别通过通用 Runtime 创建供应商和物料。
        val supplier =
            runtime
                .create(
                    "supplier",
                    JsonObject().put("supplier_code", "SUP-001").put("supplier_name", "测试供应商").put("status", "Active"),
                ).toCompletionStage()
                .toCompletableFuture()
                .join()
        val item =
            runtime
                .create(
                    "item",
                    JsonObject().put("item_code", "ITEM-001").put("item_name", "测试物料").put("item_type", "Raw Material"),
                ).toCompletionStage()
                .toCompletableFuture()
                .join()

        // Then：两个 DocType 均由相同的 Store 接口处理。
        assertEquals("SUP-001", supplier.getString("supplier_code"))
        assertEquals("ITEM-001", item.getString("item_code"))
        assertEquals(2, store.createCalls)
    }

    // 场景：普通 DocType 的 Table 字段由通用 Runtime 校验
    @Test
    fun `通用 Runtime 应按子表元数据校验明细字段`() {
        // Given：注册一个包含 Table 子表的普通 DocType。
        val metadata = workOrderMetadata()
        val store = FakeDocumentStore()
        val runtime = DocumentRuntime(metadata, store)

        // When：提交有效主表和子表明细。
        val created =
            runtime
                .create(
                    "work_order",
                    JsonObject()
                        .put("subject", "装配工单")
                        .put("tasks", JsonArray().add(JsonObject().put("description", "准备物料"))),
                ).toCompletionStage()
                .toCompletableFuture()
                .join()

        // Then：通用 Runtime 保留子表结构并交由同一 Store 处理。
        assertEquals(1, created.getJsonArray("tasks").size())
        assertEquals(1, store.createCalls)
    }

    // 场景：通用 DocType 的子表缺少必填字段时必须拒绝保存
    @Test
    fun `通用 Runtime 应拒绝缺少必填字段的子表明细`() {
        // Given：注册包含必填明细描述字段的 Work Order。
        val metadata = workOrderMetadata()
        val store = FakeDocumentStore()
        val runtime = DocumentRuntime(metadata, store)

        // When：提交缺少 description 的子表行。
        val failure =
            assertThrows(DocumentValidationException::class.java) {
                runtime.create(
                    "work_order",
                    JsonObject()
                        .put("subject", "装配工单")
                        .put("tasks", JsonArray().add(JsonObject())),
                )
            }

        // Then：错误定位到明细描述，且 Store 不会被调用。
        assertEquals("tasks[0].description", failure.field)
        assertEquals(0, store.createCalls)
    }

    // 场景：数据库表映射不允许包含 SQL 标识符注入内容
    @Test
    fun `非法数据库表映射应在元数据加载时被拒绝`() {
        // Given：DocType 元数据把表名设置为包含 SQL 语句的字符串。
        val invalid =
            JsonObject()
                .put("doctype", "Unsafe Document")
                .put("name", "unsafe_document")
                .put("table", "pur.purchase_order;drop_table")
                .put("fields", JsonArray().add(JsonObject().put("name", "title").put("type", "Text")))

        // When：尝试注册该元数据。
        val failure =
            assertThrows(IllegalArgumentException::class.java) {
                MetadataRegistry.from(invalid)
            }

        // Then：元数据注册阶段拒绝不安全标识符。
        assertTrue(failure.message!!.contains("table"))
    }

    // 场景：通用 Runtime 不允许请求修改元数据声明的只读字段
    @Test
    fun `通用 Runtime 应拒绝写入只读字段`() {
        // Given：定义一个包含只读编号字段的 DocType。
        val metadata =
            MetadataRegistry.from(
                JsonObject()
                    .put("doctype", "Asset")
                    .put("name", "asset")
                    .put("table", "ast.asset")
                    .put(
                        "fields",
                        JsonArray()
                            .add(JsonObject().put("name", "asset_name").put("type", "Text").put("required", true))
                            .add(JsonObject().put("name", "asset_number").put("type", "Text").put("readOnly", true)),
                    ),
            )
        val store = FakeDocumentStore()
        val runtime = DocumentRuntime(metadata, store)

        // When：请求创建时传入只读字段。
        val failure =
            assertThrows(DocumentValidationException::class.java) {
                runtime.create(
                    "asset",
                    JsonObject().put("asset_name", "设备 A").put("asset_number", "AST-001"),
                )
            }

        // Then：Runtime 拒绝写入且 Store 未被调用。
        assertEquals("READ_ONLY", failure.code)
        assertEquals(0, store.createCalls)
    }

    // 场景：必填文本字段不能使用空白内容
    @Test
    fun `通用 Runtime 应拒绝空白必填字段`() {
        // Given：加载 Supplier 元数据并创建 Fake Store。
        val store = FakeDocumentStore()
        val runtime = DocumentRuntime(MetadataRegistry.loadAll(), store, externalReferences = testExternalReferences())

        // When：供应商编码只有空格。
        val failure =
            assertThrows(DocumentValidationException::class.java) {
                runtime.create(
                    "supplier",
                    JsonObject().put("supplier_code", "   ").put("supplier_name", "测试供应商"),
                )
            }

        // Then：必填校验拒绝空白值。
        assertEquals("REQUIRED", failure.code)
        assertEquals(0, store.createCalls)
    }

    // 场景：每个子 DocType 必须且只能归属于一个父 Table 字段
    @Test
    fun `Registry 应拒绝没有父级引用或被多个父级引用的子 DocType`() {
        // Given：一个独立子 DocType，但没有任何父 Table 字段引用它。
        val child =
            JsonObject()
                .put("doctype", "Order Line")
                .put("name", "order_line")
                .put("isChild", true)
                .put("table", "pur.order_line")
                .put("fields", JsonArray().add(JsonObject().put("name", "description").put("type", "Text")))

        // When / Then：没有父级引用时加载失败。
        assertThrows(MetadataException::class.java) {
            MetadataRegistry.fromAll(listOf(child))
        }

        // Given：两个父 DocType 都引用同一个子 DocType。
        fun parent(
            doctype: String,
            name: String,
        ) = JsonObject()
                .put("doctype", doctype)
                .put("name", name)
                .put("table", "pur.$name")
                .put(
                    "fields",
                    JsonArray().add(
                        JsonObject()
                            .put("name", "lines")
                            .put("type", "Table")
                            .put("target", "order_line"),
                    ),
                )

        // When / Then：多个父级引用时加载失败。
        assertThrows(MetadataException::class.java) {
            MetadataRegistry.fromAll(
                listOf(
                    parent("Order A", "order_a"),
                    parent("Order B", "order_b"),
                    child,
                ),
            )
        }
    }

    private fun workOrderMetadata(): MetadataRegistry =
        MetadataRegistry.fromAll(
            listOf(
                JsonObject()
                    .put("doctype", "Work Order")
                    .put("name", "work_order")
                    .put("table", "mfg.work_order")
                    .put(
                        "fields",
                        JsonArray()
                            .add(JsonObject().put("name", "subject").put("type", "Text").put("required", true))
                            .add(
                                JsonObject()
                                    .put("name", "tasks")
                                    .put("type", "Table")
                                    .put("target", "work_order_task"),
                            ),
                    ),
                JsonObject()
                    .put("doctype", "Work Order Task")
                    .put("name", "work_order_task")
                    .put("isChild", true)
                    .put("table", "mfg.work_order_task")
                    .put(
                        "fields",
                        JsonArray().add(
                            JsonObject().put("name", "description").put("type", "Text").put("required", true),
                        ),
                    ),
            ),
        )

    private fun testExternalReferences(): ExternalReferenceRegistry =
        ExternalReferenceRegistry.of(
            listOf(
                object : ExternalReferenceProvider {
                    override val targets = setOf("Currency", "Unit")

                    override fun exists(
                        target: String,
                        id: UUID,
                        context: com.ztx.erp.runtime.RequestContext,
                    ): Future<Boolean> = Future.succeededFuture(true)
                },
            ),
        )

    private fun validOrder(): JsonObject =
        JsonObject()
            .put("supplier", supplierId)
            .put("currency", currencyId)
            .put("order_date", "2026-12-01")
            .put(
                "items",
                JsonArray().add(
                    JsonObject()
                        .put("item", itemId)
                        .put("unit", unitId)
                        .put("quantity", 2)
                        .put("unit_price", 12.5),
                ),
            )

    private class FakeDocumentStore : DocumentStore {
        var createCalls = 0

        override fun exists(
            doctype: String,
            definition: com.ztx.erp.runtime.DocumentDefinition,
            id: UUID,
            context: com.ztx.erp.runtime.RequestContext,
        ): Future<Boolean> = Future.succeededFuture(true)

        override fun create(
            doctype: String,
            definition: com.ztx.erp.runtime.DocumentDefinition,
            data: JsonObject,
            context: com.ztx.erp.runtime.RequestContext,
        ): Future<JsonObject> {
            createCalls++
            return Future.succeededFuture(data.copy().put("id", UUID.randomUUID().toString()).put("version", 1L))
        }

        override fun get(
            doctype: String,
            definition: com.ztx.erp.runtime.DocumentDefinition,
            id: UUID,
            context: com.ztx.erp.runtime.RequestContext,
        ): Future<JsonObject?> = Future.succeededFuture(null)

        override fun update(
            doctype: String,
            definition: com.ztx.erp.runtime.DocumentDefinition,
            id: UUID,
            version: Long,
            data: JsonObject,
            context: com.ztx.erp.runtime.RequestContext,
        ): Future<JsonObject?> = Future.succeededFuture(null)

        override fun list(
            doctype: String,
            definition: com.ztx.erp.runtime.DocumentDefinition,
            page: Int,
            pageSize: Int,
            context: com.ztx.erp.runtime.RequestContext,
        ): Future<JsonObject> =
            Future.succeededFuture(
                JsonObject().put("items", JsonArray()).put("page", page).put("pageSize", pageSize),
            )
    }
}
