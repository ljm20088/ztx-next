package com.ztx.erp.purchase.purchaseorder

import com.ztx.erp.runtime.DocumentBehaviorRegistry
import com.ztx.erp.runtime.DocumentContext
import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.RequestContext
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.math.BigDecimal

class PurchaseOrderBehaviorDiscoveryTest {
    // 场景：加载企业 Metadata 时应自动发现采购订单 Kotlin 业务类
    @Test
    fun `加载企业 Metadata 后应发现采购订单业务行为`() {
        // Given：按演示数据任务相同的方式加载企业 DocType Metadata。
        val metadata = MetadataRegistry.loadAll()

        // When：按 Runtime 默认方式发现 DocType Kotlin 业务行为。
        val behaviors = DocumentBehaviorRegistry.discover(metadata)

        // Then：采购订单必须注册业务行为，不能静默跳过 beforeSave 金额计算。
        assertTrue(behaviors.hasBehavior("Purchase Order"))
    }
    // 场景：Windows 资源路径仍能推断采购模块并发现采购订单业务行为
    @Test
    fun `Windows 元数据路径应发现采购订单业务类并规范化采购进度字段`() {
        // Given：采购订单 Metadata 使用 Windows 反斜杠绝对资源路径。
        val metadata = MetadataRegistry.fromResources(
            listOf(
                """C:\actions\_work\ztx-next\build\resources\main\apps\purchase\purchase_order\purchase_order.json""" to
                    JsonObject()
                        .put("doctype", "Purchase Order")
                        .put("table", "pur.purchase_order")
                        .put("fields", JsonArray()),
            ),
        )

        // When：Runtime 根据 Metadata 推断采购订单默认业务类。
        val behaviors = DocumentBehaviorRegistry.discover(metadata)

        // Then：模块推断正确，默认业务类必须被发现。
        assertEquals("purchase", metadata.get("Purchase Order").module)
        assertTrue(behaviors.hasBehavior("Purchase Order"))

        // When：执行采购订单默认业务类的 beforeSave。
        val document = JsonObject().put(
            "items",
            JsonArray().add(JsonObject().put("quantity", 2).put("unit_price", 12.5)),
        )
        behaviors.beforeSave("Purchase Order", document, DocumentContext(RequestContext.prototype()))

        // Then：beforeSave 初始化税率与收货进度字段，金额由通用 Metadata Runtime 计算。
        val savedRow = document.getJsonArray("items").getJsonObject(0)
        assertEquals(BigDecimal.ZERO, BigDecimal(savedRow.getValue("tax_rate").toString()))
        assertEquals(BigDecimal.ZERO, BigDecimal(savedRow.getValue("received_quantity").toString()))
        assertEquals(BigDecimal("2.000000"), BigDecimal(savedRow.getValue("remaining_quantity").toString()))
        assertFalse(savedRow.containsKey("amount"))
    }

}
