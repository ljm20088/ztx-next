package com.ztx.erp

import com.ztx.erp.runtime.DocumentRuleDefinition
import com.ztx.erp.runtime.DocumentRuleEngine
import com.ztx.erp.runtime.MetadataRegistry
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.math.BigDecimal

class DocumentRuleEngineTest {
    // 场景：采购订单的基础校验与金额计算由 JSON 元数据规则驱动
    @Test
    fun `采购订单基础校验与金额计算由元数据规则驱动`() {
        val definition = MetadataRegistry.loadAll().get("purchase_order")
        val engine = DocumentRuleEngine()
        engine.validate(listOf(definition))
        val input =
            JsonObject().put(
                "items",
                JsonArray().add(
                    JsonObject()
                        .put("quantity", 2)
                        .put("unit_price", 12.5),
                ),
            )

        val prepared = engine.beforeCreate(definition, input)
        val line = prepared.getJsonArray("items").getJsonObject(0)

        assertEquals("Draft", prepared.getString("status"))
        assertEquals(BigDecimal("25.000000"), BigDecimal(prepared.getValue("total_amount").toString()))
        assertEquals(BigDecimal("25.000000"), BigDecimal(line.getValue("amount").toString()))
        assertEquals(0, line.getInteger("tax_rate"))
        assertEquals(2, line.getInteger("remaining_quantity"))
    }

    // 场景：不支持的规则类型必须在 Runtime 启动时拒绝
    @Test
    fun `不支持的规则类型必须在 Runtime 启动时拒绝`() {
        val definition = MetadataRegistry.loadAll().get("purchase_order")
        val invalidRule =
            DocumentRuleDefinition(
                event = "beforeSave",
                type = "unknownRule",
                config = JsonObject(),
            )
        val invalid = definition.copy(rules = listOf(invalidRule))

        assertThrows(IllegalArgumentException::class.java) {
            DocumentRuleEngine().validate(listOf(invalid))
        }
    }
}
