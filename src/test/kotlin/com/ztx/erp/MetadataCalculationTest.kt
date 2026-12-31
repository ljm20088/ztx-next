package com.ztx.erp

import com.ztx.erp.runtime.DocumentNumberRule
import com.ztx.erp.runtime.DocumentRuntime
import com.ztx.erp.runtime.DocumentStore
import com.ztx.erp.runtime.MetadataException
import com.ztx.erp.runtime.MetadataRegistry
import io.vertx.core.Future
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.lang.reflect.Proxy
import java.math.BigDecimal
import java.util.UUID

class MetadataCalculationTest {
    // 场景：Metadata 的字段精度与计算舍入规则应解析为服务端可执行定义。
    @Test
    fun `Metadata 应解析数值精度和 HALF_UP 计算定义`() {
        // Given：准备声明数量精度、金额精度及两种计算操作的 DocType。
        val registry = calculationRegistry()
        val order = registry.get("Calculated Document")
        val line = order.children.single { it.doctype == "Calculated Line" }

        // When：读取解析后的字段定义。
        val quantity = line.fields.single { it.name == "quantity" }
        val unitPrice = line.fields.single { it.name == "unit_price" }
        val lineAmount = line.fields.single { it.name == "line_amount" }
        val totalAmount = order.field("total_amount")!!

        // Then：字段精度与计算定义保留，并明确采用 HALF_UP。
        assertEquals(6, quantity.precision)
        assertEquals(6, unitPrice.precision)
        assertEquals(2, lineAmount.precision)
        assertEquals(2, lineAmount.calculation!!.precision)
        assertEquals("HALF_UP", lineAmount.calculation!!.roundingMode.metadataValue)
        assertEquals("sum", totalAmount.calculation!!.operation.metadataValue)
    }

    // 场景：计算字段必须由 Metadata 声明只读，并引用有效的数值来源。
    @Test
    fun `非法计算字段配置应在 Metadata 加载阶段失败`() {
        // Given：准备金额计算引用不存在的来源字段。
        val parent = parentMetadata()
        val invalidChild = childMetadata().also { child ->
            child.getJsonArray("fields").getJsonObject(2)
                .put(
                    "calculation",
                    JsonObject()
                        .put("operation", "multiply")
                        .put("fields", JsonArray().add("quantity").add("missing_price"))
                        .put("precision", 2)
                        .put("roundingMode", "HALF_UP"),
                )
        }

        // When：加载包含未知来源字段的 Metadata。
        val failure = assertThrows(MetadataException::class.java) {
            MetadataRegistry.fromAll(listOf(parent, invalidChild))
        }

        // Then：拒绝发布并指出计算来源字段位置。
        assertTrue(failure.message!!.contains("calculation.fields"))
    }

    // 场景：Metadata 不接受超过数据库可存储范围的精度或未知舍入模式。
    @Test
    fun `数值精度和舍入规则超出支持范围时应拒绝 Metadata`() {
        // Given：数量字段声明七位精度，超过当前数据库 NUMERIC 六位小数范围。
        val invalidPrecision = JsonObject(
            """
            {
              "doctype": "Invalid Precision",
              "table": "test.invalid_precision",
              "fields": [{ "name": "quantity", "type": "Quantity", "precision": 7 }]
            }
            """.trimIndent(),
        )

        // When：加载超出当前数据库精度范围的定义。
        val precisionFailure = assertThrows(MetadataException::class.java) {
            MetadataRegistry.fromAll(listOf(invalidPrecision))
        }

        // Then：错误指出 precision 字段配置。
        assertTrue(precisionFailure.message!!.contains("precision"))

        // Given：金额计算声明不支持的舍入模式。
        val parent = parentMetadata()
        val invalidChild = childMetadata().also { child ->
            child.getJsonArray("fields").getJsonObject(2).getJsonObject("calculation").put("roundingMode", "UNKNOWN")
        }

        // When：加载未知舍入规则的定义。
        val roundingFailure = assertThrows(MetadataException::class.java) {
            MetadataRegistry.fromAll(listOf(parent, invalidChild))
        }

        // Then：错误指出 roundingMode 配置。
        assertTrue(roundingFailure.message!!.contains("roundingMode"))
    }

    // 场景：Runtime 使用统一 Metadata 计算金额，精确执行输入归一化和正负 HALF_UP 舍入。
    @Test
    fun `Runtime 应按字段与计算精度执行精确金额计算`() {
        // Given：准备三条明细，包含正负半分边界和超过六位的数量输入。
        val runtime = DocumentRuntime(calculationRegistry(), calculationStore())
        val input = JsonObject().put(
            "items",
            JsonArray()
                .add(JsonObject().put("quantity", "1").put("unit_price", "1.005"))
                .add(JsonObject().put("quantity", "1").put("unit_price", "-1.005"))
                .add(JsonObject().put("quantity", "2.1234567").put("unit_price", "0.1")),
        )

        // When：通过通用 Document Runtime 创建计算单据。
        val created = runtime.create("calculated_document", input).toCompletionStage().toCompletableFuture().join()
        val rows = created.getJsonArray("items")

        // Then：输入按六位 HALF_UP 归一化，行金额和汇总按两位 HALF_UP 计算。
        assertEquals(BigDecimal("2.123457"), BigDecimal(rows.getJsonObject(2).getValue("quantity").toString()))
        assertEquals(BigDecimal("1.01"), BigDecimal(rows.getJsonObject(0).getValue("line_amount").toString()))
        assertEquals(BigDecimal("-1.01"), BigDecimal(rows.getJsonObject(1).getValue("line_amount").toString()))
        assertEquals(BigDecimal("0.21"), BigDecimal(rows.getJsonObject(2).getValue("line_amount").toString()))
        assertEquals(BigDecimal("0.21"), BigDecimal(created.getValue("total_amount").toString()))
    }

    // 场景：通用计算引擎应支持 HALF_EVEN 银行家舍入规则。
    @Test
    fun `Runtime 应按 Metadata 执行 HALF_EVEN 舍入`() {
        // Given：金额计算字段将舍入规则配置为 HALF_EVEN。
        val child = childMetadata().also { metadata ->
            metadata.getJsonArray("fields").getJsonObject(2).getJsonObject("calculation").put("roundingMode", "HALF_EVEN")
        }
        val runtime = DocumentRuntime(
            MetadataRegistry.fromAll(listOf(parentMetadata(), child)),
            calculationStore(),
        )

        // When：以 1.005 创建单行金额。
        val created = runtime.create(
            "calculated_document",
            JsonObject().put(
                "items",
                JsonArray().add(JsonObject().put("quantity", "1").put("unit_price", "1.005")),
            ),
        ).toCompletionStage().toCompletableFuture().join()

        // Then：HALF_EVEN 在正好半分时舍入到偶数分。
        assertEquals(BigDecimal("1.00"), BigDecimal(created.getJsonArray("items").getJsonObject(0).getValue("line_amount").toString()))
        assertEquals(BigDecimal("1.00"), BigDecimal(created.getValue("total_amount").toString()))
    }

    private fun calculationRegistry(): MetadataRegistry =
        MetadataRegistry.fromAll(listOf(parentMetadata(), childMetadata()))

    private fun parentMetadata() =
        JsonObject(
            """
            {
              "doctype": "Calculated Document",
              "table": "test.calculated_document",
              "fields": [
                { "name": "items", "type": "Table", "required": true, "target": "calculated_line" },
                {
                  "name": "total_amount",
                  "type": "Money",
                  "required": true,
                  "readOnly": true,
                  "precision": 2,
                  "calculation": {
                    "operation": "sum",
                    "table": "items",
                    "field": "line_amount",
                    "precision": 2,
                    "roundingMode": "HALF_UP"
                  }
                }
              ]
            }
            """.trimIndent(),
        )

    private fun childMetadata() =
        JsonObject(
            """
            {
              "doctype": "Calculated Line",
              "table": "test.calculated_line",
              "fields": [
                { "name": "quantity", "type": "Quantity", "required": true, "precision": 6 },
                { "name": "unit_price", "type": "Money", "required": true, "precision": 6 },
                {
                  "name": "line_amount",
                  "type": "Money",
                  "required": true,
                  "readOnly": true,
                  "precision": 2,
                  "calculation": {
                    "operation": "multiply",
                    "fields": ["quantity", "unit_price"],
                    "precision": 2,
                    "roundingMode": "HALF_UP"
                  }
                }
              ]
            }
            """.trimIndent(),
        )

    private fun calculationStore(): DocumentStore =
        Proxy.newProxyInstance(
            DocumentStore::class.java.classLoader,
            arrayOf(DocumentStore::class.java),
        ) { proxy, method, arguments ->
            when (method.name) {
                "getNumberRule" -> Future.succeededFuture<DocumentNumberRule?>(null)
                "create" -> {
                    val data = arguments!![1] as JsonObject
                    Future.succeededFuture(
                        data.copy().put("id", UUID.randomUUID().toString()).put("version", 1L),
                    )
                }
                "toString" -> "CalculationTestStore"
                "hashCode" -> System.identityHashCode(proxy)
                "equals" -> proxy === arguments?.firstOrNull()
                else -> throw UnsupportedOperationException("测试 Store 不应调用：${method.name}")
            }
        } as DocumentStore
}
