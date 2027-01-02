package com.ztx.erp.purchase.purchaseorder

import com.ztx.erp.runtime.DocumentListQuery
import com.ztx.erp.runtime.DocumentNumberRule
import com.ztx.erp.runtime.DocumentRuntime
import com.ztx.erp.runtime.DocumentStore
import com.ztx.erp.runtime.DocumentValidationException
import com.ztx.erp.runtime.ExternalReferenceProvider
import com.ztx.erp.runtime.ExternalReferenceRegistry
import com.ztx.erp.runtime.MetadataRegistry
import io.vertx.core.Future
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.math.BigDecimal
import java.util.UUID
import java.util.concurrent.CompletionException

class PurchaseOrderRuntimeTest {
    private val supplierId = UUID.randomUUID().toString()
    private val currencyId = UUID.randomUUID().toString()
    private val itemId = UUID.randomUUID().toString()
    private val unitId = UUID.randomUUID().toString()

    // 场景：更新订单数量后 Runtime 应允许业务行为重新计算只读金额
    @Test
    fun `更新采购订单时应由业务行为重新计算明细金额和订单总额`() {
        // Given：数据库已有一张包含两条明细的草稿采购订单。
        val orderId = UUID.randomUUID()
        val lineId = UUID.randomUUID()
        val store = FakeDocumentStore().apply {
            currentDocument = JsonObject()
                .put("id", orderId.toString())
                .put("version", 1L)
                .put("purchase_order_no", "PO260001")
                .put("supplier", supplierId)
                .put("currency", currencyId)
                .put("order_date", "2026-12-01")
                .put("status", "Draft")
                .put("total_amount", BigDecimal("30.000000"))
                .put("items", JsonArray()
                    .add(JsonObject()
                        .put("id", lineId.toString())
                        .put("line_no", 1)
                        .put("item", itemId)
                        .put("item_display", "CI Updated Item")
                        .put("unit", unitId)
                        .put("quantity", 2)
                        .put("unit_price", BigDecimal("12.5"))
                        .put("amount", BigDecimal("25.000000"))
                        .put("received_quantity", BigDecimal("1.250000"))
                        .put("remaining_quantity", BigDecimal("0.750000")))
                    .add(JsonObject()
                        .put("id", UUID.randomUUID().toString())
                        .put("line_no", 2)
                        .put("item", itemId)
                        .put("unit", unitId)
                        .put("quantity", 1)
                        .put("unit_price", BigDecimal("5"))
                        .put("amount", BigDecimal("5.000000"))
                        .put("received_quantity", BigDecimal.ZERO)
                        .put("remaining_quantity", BigDecimal("1.000000"))))
        }
        val runtime = DocumentRuntime(
            MetadataRegistry.loadAll(),
            store,
            externalReferences = testExternalReferences(),
        )

        // When：提交第一条明细的数量变更，并新增第二条目标明细。
        val updated = runtime.update(
            "purchase_order",
            orderId.toString(),
            JsonObject()
                .put("version", 1L)
                .put("supplier", supplierId)
                .put("currency", currencyId)
                .put("order_date", "2026-12-02")
                .put("items", JsonArray()
                    .add(JsonObject()
                        .put("id", lineId.toString())
                        .put("item", itemId)
                        .put("unit", unitId)
                        .put("quantity", 3)
                        .put("unit_price", 12.5))
                    .add(JsonObject()
                        .put("item", itemId)
                        .put("unit", unitId)
                        .put("quantity", 1)
                        .put("unit_price", 5))),
        ).toCompletionStage().toCompletableFuture().join()

        // Then：系统按新的数量计算只读金额，且保留已有明细行 ID。
        assertEquals(2L, updated?.getLong("version"))
        assertEquals(BigDecimal("42.50"), BigDecimal(updated?.getValue("total_amount").toString()))
        assertEquals(2, updated?.getJsonArray("items")?.size())
        assertEquals(lineId.toString(), updated?.getJsonArray("items")?.getJsonObject(0)?.getString("id"))
        assertEquals(
            0,
            BigDecimal(updated?.getJsonArray("items")?.getJsonObject(0)?.getValue("received_quantity").toString())
                .compareTo(BigDecimal("1.250000")),
        )
        assertEquals(
            0,
            BigDecimal(updated?.getJsonArray("items")?.getJsonObject(0)?.getValue("remaining_quantity").toString())
                .compareTo(BigDecimal("0.750000")),
        )
        assertEquals(null, updated?.getJsonArray("items")?.getJsonObject(0)?.getValue("item_display"))
        assertEquals(BigDecimal("37.50"), BigDecimal(updated?.getJsonArray("items")?.getJsonObject(0)?.getValue("amount").toString()))
        assertEquals(BigDecimal("5.00"), BigDecimal(updated?.getJsonArray("items")?.getJsonObject(1)?.getValue("amount").toString()))
        assertEquals(1, store.updateCalls)
    }

    // 场景：更新时不能通过请求体伪造采购明细只读金额
    @Test
    fun `更新采购订单时应拒绝伪造已有明细只读金额`() {
        // Given：数据库已有一条含税金额为 25 的采购明细。
        val orderId = UUID.randomUUID()
        val lineId = UUID.randomUUID()
        val store = FakeDocumentStore().apply {
            currentDocument = JsonObject()
                .put("id", orderId.toString())
                .put("version", 1L)
                .put("purchase_order_no", "PO260001")
                .put("supplier", supplierId)
                .put("currency", currencyId)
                .put("order_date", "2026-12-01")
                .put("status", "Draft")
                .put("total_amount", BigDecimal("25.000000"))
                .put("items", JsonArray().add(JsonObject()
                    .put("id", lineId.toString())
                    .put("line_no", 1)
                    .put("item", itemId)
                    .put("unit", unitId)
                    .put("quantity", 2)
                    .put("unit_price", BigDecimal("12.5"))
                    .put("amount", BigDecimal("25.000000"))
                    .put("received_quantity", BigDecimal.ZERO)
                    .put("remaining_quantity", BigDecimal("2.000000"))))
        }
        val runtime = DocumentRuntime(
            MetadataRegistry.loadAll(),
            store,
            externalReferences = testExternalReferences(),
        )

        // When：请求提交与数据库原值不同的只读金额。
        val failure = assertThrows(CompletionException::class.java) {
            runtime.update(
                "purchase_order",
                orderId.toString(),
                JsonObject()
                    .put("version", 1L)
                    .put("items", JsonArray().add(JsonObject()
                        .put("id", lineId.toString())
                        .put("item", itemId)
                        .put("unit", unitId)
                        .put("quantity", 2)
                        .put("unit_price", 12.5)
                        .put("amount", 999))),
            ).toCompletionStage().toCompletableFuture().join()
        }

        // Then：Runtime 根据数据库原值拒绝伪造请求，未调用 Store 更新。
        assertEquals("READ_ONLY", (failure.cause as DocumentValidationException).code)
        assertEquals(0, store.updateCalls)
    }

    // 场景：普通更新 API 不能篡改已有采购明细的收货进度字段
    @Test
    fun `更新采购订单时应拒绝伪造已收数量和剩余待收数量`() {
        // Given：数据库已有一条部分收货的采购明细。
        val orderId = UUID.randomUUID()
        val lineId = UUID.randomUUID()
        val store = FakeDocumentStore().apply {
            currentDocument = JsonObject()
                .put("id", orderId.toString())
                .put("version", 1L)
                .put("purchase_order_no", "PO260001")
                .put("supplier", supplierId)
                .put("currency", currencyId)
                .put("order_date", "2026-12-01")
                .put("status", "Draft")
                .put("items", JsonArray().add(JsonObject()
                    .put("id", lineId.toString())
                    .put("line_no", 1)
                    .put("item", itemId)
                    .put("unit", unitId)
                    .put("quantity", 2)
                    .put("unit_price", BigDecimal("12.5"))
                    .put("amount", BigDecimal("25.000000"))
                    .put("received_quantity", BigDecimal("1.250000"))
                    .put("remaining_quantity", BigDecimal("0.750000"))))
        }
        val runtime = DocumentRuntime(
            MetadataRegistry.loadAll(),
            store,
            externalReferences = testExternalReferences(),
        )

        // When：分别尝试通过普通更新请求篡改两个只读收货进度字段。
        listOf(
            "received_quantity" to 0,
            "remaining_quantity" to 2,
        ).forEach { (field, value) ->
            val failure = assertThrows(CompletionException::class.java) {
                runtime.update(
                    "purchase_order",
                    orderId.toString(),
                    JsonObject()
                        .put("version", 1L)
                        .put("items", JsonArray().add(JsonObject()
                            .put("id", lineId.toString())
                            .put("item", itemId)
                            .put("unit", unitId)
                            .put("quantity", 2)
                            .put("unit_price", 12.5)
                            .put(field, value))),
                ).toCompletionStage().toCompletableFuture().join()
            }
            // Then：每个字段都应由 Runtime 的只读校验拒绝，且不能进入 Store 更新。
            assertEquals("READ_ONLY", (failure.cause as DocumentValidationException).code)
            assertEquals("items[0].$field", (failure.cause as DocumentValidationException).field)
        }
        assertEquals(0, store.updateCalls)
    }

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

        // Then：Runtime 设置未审核状态，计算总金额，并将数据交给统一 Store。
        assertEquals("Draft", created.getString("status"))
        assertEquals(BigDecimal("25.00"), BigDecimal(created.getValue("total_amount").toString()))
        assertEquals(
            BigDecimal("25.00"),
            BigDecimal(created.getJsonArray("items").getJsonObject(0).getValue("amount").toString()),
        )
        assertEquals(
            BigDecimal("2.000000"),
            BigDecimal(created.getJsonArray("items").getJsonObject(0).getValue("remaining_quantity").toString()),
        )
        assertEquals(1, store.createCalls)
        assertEquals(1, created.getJsonArray("items").size())
    }


    // 场景：采购订单金额按 Metadata 精度执行 HALF_UP 舍入
    @Test
    fun `采购订单金额应按两位小数执行 HALF_UP 舍入`() {
        // Given：准备两个恰好位于半分边界的采购明细。
        val store = FakeDocumentStore()
        val runtime = DocumentRuntime(MetadataRegistry.loadAll(), store, externalReferences = testExternalReferences())
        val order = validOrder().put(
            "items",
            JsonArray()
                .add(JsonObject().put("item", itemId).put("unit", unitId).put("quantity", 1).put("unit_price", "1.005"))
                .add(JsonObject().put("item", itemId).put("unit", unitId).put("quantity", 1).put("unit_price", "0.005")),
        )

        // When：通过 Runtime 创建采购订单。
        val created = runtime.create("purchase_order", order).toCompletionStage().toCompletableFuture().join()
        val rows = created.getJsonArray("items")

        // Then：明细与总额均使用 Metadata 声明的两位精度及 HALF_UP 规则。
        assertEquals(BigDecimal("1.01"), BigDecimal(rows.getJsonObject(0).getValue("amount").toString()))
        assertEquals(BigDecimal("0.01"), BigDecimal(rows.getJsonObject(1).getValue("amount").toString()))
        assertEquals(BigDecimal("1.02"), BigDecimal(created.getValue("total_amount").toString()))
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
            assertThrows(CompletionException::class.java) {
                runtime.create("purchase_order", validOrder().put("items", JsonArray()))
                    .toCompletionStage().toCompletableFuture().join()
            }

        // Then：由字段级 Metadata 返回 REQUIRED，且 Store 未被调用。
        val validation = failure.cause as DocumentValidationException
        assertEquals("items", validation.field)
        assertEquals("REQUIRED", validation.code)
        assertEquals(0, store.createCalls)
    }

    // 场景：缺少采购数量时由字段级 required 元数据报告错误
    @Test
    fun `缺少采购数量时应由字段元数据报告必填错误`() {
        // Given：采购订单明细未提供 quantity 字段。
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

        // When：通过 Runtime 创建包含无效明细的采购订单。
        val failure =
            assertThrows(CompletionException::class.java) {
                runtime.create("purchase_order", invalid)
                    .toCompletionStage().toCompletableFuture().join()
            }

        // Then：错误定位到明细数量字段，且 Store 未执行写入。
        val validation = failure.cause as DocumentValidationException
        assertEquals("items[0].quantity", validation.field)
        assertEquals("REQUIRED", validation.code)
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


    // 场景：结构校验应在业务钩子前拒绝未声明字段
    @Test
    fun `采购订单应在业务钩子前拒绝未声明字段`() {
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

        // Then：未声明字段在业务钩子执行前被拒绝，Store 没有收到写入调用。
        assertEquals("UNKNOWN_FIELD", failure.code)
        assertEquals(0, store.createCalls)
    }

    // 场景：列表查询不能使用未声明为列表字段的表单 Table 字段
    @Test
    fun `列表查询应拒绝未声明的筛选字段`() {
        // Given：采购订单 items 是表单明细 Table，不是列表列。
        val store = FakeDocumentStore()
        val runtime =
            DocumentRuntime(
                MetadataRegistry.loadAll(),
                store,
                externalReferences = testExternalReferences(),
            )

        // When：客户端尝试按 items 字段筛选。
        val failure =
            assertThrows(IllegalArgumentException::class.java) {
                runtime.list("purchase_order", 1, 20, query = DocumentListQuery(filterField = "items"))
            }

        // Then：请求在访问 Store 前被拒绝。
        assertEquals("不允许筛选字段：items", failure.message)
        assertEquals(0, store.listCalls)
    }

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
        var updateCalls = 0
        var listCalls = 0
        var currentDocument: JsonObject? = null

        override fun getNumberRule(
            doctype: String,
            context: com.ztx.erp.runtime.RequestContext,
        ): Future<DocumentNumberRule?> =
            Future.succeededFuture(
                if (doctype == "Purchase Order") {
                    DocumentNumberRule(
                        doctype = doctype,
                        numberField = "purchase_order_no",
                        mode = "AUTO",
                        pattern = "PO{YY}{SEQ:4}",
                        resetPeriod = "YEARLY",
                        allowEditAfterCreate = false,
                    )
                } else {
                    null
                },
            )

        override fun nextNumber(
            rule: DocumentNumberRule,
            context: com.ztx.erp.runtime.RequestContext,
        ): Future<String> = Future.succeededFuture("PO260001")

        override fun isNumberAvailable(
            rule: DocumentNumberRule,
            value: String,
            excludeId: UUID?,
            context: com.ztx.erp.runtime.RequestContext,
        ): Future<Boolean> = Future.succeededFuture(true)

        override fun exists(
            definition: com.ztx.erp.runtime.DocumentDefinition,
            id: UUID,
            context: com.ztx.erp.runtime.RequestContext,
        ): Future<Boolean> = Future.succeededFuture(true)

        override fun create(
            definition: com.ztx.erp.runtime.DocumentDefinition,
            data: JsonObject,
            context: com.ztx.erp.runtime.RequestContext,
        ): Future<JsonObject> {
            createCalls++
            return Future.succeededFuture(data.copy().put("id", UUID.randomUUID().toString()).put("version", 1L))
        }

        override fun get(
            definition: com.ztx.erp.runtime.DocumentDefinition,
            id: UUID,
            context: com.ztx.erp.runtime.RequestContext,
        ): Future<JsonObject?> {
            if (definition.doctype != "Option Dictionary") {
                return Future.succeededFuture(currentDocument?.takeIf { it.getString("id") == id.toString() }?.copy())
            }
            val dictionaryId = UUID.nameUUIDFromBytes("purchase_order_status".toByteArray())
            if (id != dictionaryId) return Future.succeededFuture(null)
            val items = JsonArray()
                .add(JsonObject().put("value", "Draft").put("label", "未审核").put("status", "Active"))
                .add(JsonObject().put("value", "Open").put("label", "打开").put("status", "Active"))
                .add(JsonObject().put("value", "Closed").put("label", "关闭").put("status", "Active"))
                .add(JsonObject().put("value", "Cancelled").put("label", "取消").put("status", "Active"))
            return Future.succeededFuture(
                JsonObject()
                    .put("id", dictionaryId.toString())
                    .put("version", 1L)
                    .put("dictionary_code", "purchase_order_status")
                    .put("items", items),
            )
        }

        override fun update(
            definition: com.ztx.erp.runtime.DocumentDefinition,
            id: UUID,
            version: Long,
            data: JsonObject,
            context: com.ztx.erp.runtime.RequestContext,
        ): Future<JsonObject?> {
            updateCalls++
            val current = currentDocument
            if (current == null || current.getString("id") != id.toString() || current.getLong("version") != version) {
                return Future.succeededFuture(null)
            }
            val updated = current.copy().mergeIn(data).put("version", version + 1)
            currentDocument = updated
            return Future.succeededFuture(updated.copy())
        }

        override fun list(
            definition: com.ztx.erp.runtime.DocumentDefinition,
            page: Int,
            pageSize: Int,
            query: DocumentListQuery,
            context: com.ztx.erp.runtime.RequestContext,
        ): Future<JsonObject> {
            listCalls++
            if (definition.doctype != "Option Dictionary") {
                return Future.succeededFuture(
                    JsonObject().put("items", JsonArray()).put("total", 0).put("page", page).put("pageSize", pageSize),
                )
            }
            val dictionaryCode = query.filters?.getJsonArray("children")?.getJsonObject(0)?.getString("value")
            val items = JsonArray()
            if (dictionaryCode == "purchase_order_status") {
                items.add(
                    JsonObject()
                        .put("id", UUID.nameUUIDFromBytes("purchase_order_status".toByteArray()).toString())
                        .put("dictionary_code", "purchase_order_status"),
                )
            }
            return Future.succeededFuture(
                JsonObject().put("items", items).put("total", items.size()).put("page", page).put("pageSize", pageSize),
            )
        }

    }
}
