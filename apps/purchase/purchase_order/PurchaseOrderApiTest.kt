package com.ztx.erp.purchase.purchaseorder

import com.ztx.erp.createRouter

import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.RequestContext
import io.vertx.core.Vertx
import io.vertx.core.json.JsonObject
import io.vertx.ext.web.client.WebClient
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.Test

class PurchaseOrderApiTest {
    companion object {
        private lateinit var vertx: Vertx
        private lateinit var client: WebClient
        private var port: Int = 0

        @JvmStatic
        @BeforeAll
        fun startServer() {
            vertx = Vertx.vertx()
            client = WebClient.create(vertx)
            vertx
                .createHttpServer()
                .requestHandler(
                    createRouter(vertx).also { router ->
                        // Given：该 HTTP 测试显式使用原型身份，不依赖生产路由隐式补充身份。
                        router.route("/api/v1/purchase-orders/*").order(-100).handler { context ->
                            context.put("ztx.requestContext", RequestContext.prototype())
                            context.next()
                        }
                        router.route("/api/v1/metadata/*").order(-100).handler { context ->
                            context.put("ztx.requestContext", RequestContext.prototype())
                            context.next()
                        }
                        router.route("/api/v1/test/purchase-orders/*").order(-100).handler { context ->
                            context.put("ztx.requestContext", RequestContext.prototype())
                            context.next()
                        }
                    },
                )
                .listen(0)
                .onSuccess { port = it.actualPort() }
                .toCompletionStage()
                .toCompletableFuture()
                .join()
        }

        @JvmStatic
        @AfterAll
        fun stopServer() {
            client.close()
            vertx
                .close()
                .toCompletionStage()
                .toCompletableFuture()
                .join()
        }
    }

    // 场景：通过 Metadata Runtime HTTP 路由加载有效采购订单元数据
    @Test
    fun `加载有效采购订单元数据时应返回有效定义`() {
        // Given：测试 Server 已启动，采购订单元数据已随应用资源打包。
        // When：通过 HTTP 访问真实 Metadata Runtime 路由。
        val response =
            client
                .get(port, "localhost", "/api/v1/metadata/purchase_order")
                .send()
                .toCompletionStage()
                .toCompletableFuture()
                .join()
        // Then：Runtime 应成功加载并验证采购订单定义。
        assertEquals(200, response.statusCode())
        val body = requireNotNull(response.bodyAsJsonObject())
        val metadata = requireNotNull(body.getJsonObject("metadata"))
        assertTrue(body.getBoolean("valid"))
        assertEquals("Purchase Order", metadata.getString("doctype"))
    }

    // 场景：子表作为独立 DocType 元数据发现，并由父单据统一挂接
    @Test
    fun `采购订单明细应独立定义并由父单据关联`() {
        // Given：自动发现采购模块中的父单据与子表 JSON 元数据。
        val registry = MetadataRegistry.loadAll()

        // When：读取采购订单定义及其子表关系。
        val purchaseOrder = registry.get("purchase_order")
        val itemsField = purchaseOrder.field("items")
        assertTrue(purchaseOrder.listFields.contains("order_date"))
        val child = purchaseOrder.children.single()

        // Then：模块、业务标识和子 DocType 身份均由路径 / 字段关系推断，不需要 JSON 重复标记。
        assertEquals("purchase", purchaseOrder.module)
        assertEquals("purchase_order_no", purchaseOrder.identifierField)
        assertEquals("purchase_order_item", itemsField?.target)
        assertEquals("Purchase Order Item", child.doctype)
        assertEquals("items", child.name)
        assertEquals("pur.purchase_order_line", child.table)
        val exposedChild = registry.raw("purchase_order").getJsonArray("children").getJsonObject(0)
        assertEquals("Purchase Order Item", exposedChild.getString("doctype"))
        assertFalse(exposedChild.containsKey("isChild"))
        assertFalse(registry.all().any { it.doctype == "Purchase Order Item" })
    }

    // 场景：显式声明的自定义 API 路由可被发现并通过 HTTP 调用
    @Test
    fun `自定义 API 路由可被发现并通过 HTTP 调用`() {
        // Given：Server 启动时已发现 PurchaseOrder.summary 路由。
        // When：通过 HTTP 请求自定义 API。
        val response =
            client
                .post(port, "localhost", "/api/v1/purchase-orders/PO-2026-001/summary")
                .sendJsonObject(JsonObject().put("note", "交期确认"))
                .toCompletionStage()
                .toCompletableFuture()
                .join()

        // Then：路由方法收到路径参数和请求体，并返回 JSON。
        assertEquals(200, response.statusCode())
        val body = requireNotNull(response.bodyAsJsonObject())
        assertEquals("PO-2026-001", body.getString("purchaseOrderId"))
        assertEquals("交期确认", body.getString("note"))
        assertEquals("PurchaseOrder.summary", body.getString("handler"))
    }

    // 场景：普通 public Kotlin 方法不会自动暴露为 HTTP API
    @Test
    fun `普通业务方法不会自动暴露为 HTTP 路由`() {
        // Given：PurchaseOrder.beforeSave 是 Runtime 生命周期方法，没有 @ZtxRoute。
        // When：尝试访问一个仿照方法名构造的 HTTP 路径。
        val response =
            client
                .post(port, "localhost", "/api/v1/purchase-orders/PO-2026-001/beforeSave")
                .sendJsonObject(JsonObject())
                .toCompletionStage()
                .toCompletableFuture()
                .join()

        // Then：Router 不应注册该路径。
        assertEquals(404, response.statusCode())
    }


    // 场景：自定义 API 的结构化业务错误应通过统一 HTTP 错误响应传播
    @Test
    fun `自定义 API 应传播结构化业务错误`() {
        // Given：Server 已注册会主动拒绝请求的测试 API。
        // When：调用该 API。
        val response =
            client
                .post(port, "localhost", "/api/v1/test/purchase-orders/PO-2026-001/reject")
                .sendJsonObject(JsonObject())
                .toCompletionStage()
                .toCompletableFuture()
                .join()

        // Then：响应保留业务错误码、字段定位和 traceId。
        assertEquals(400, response.statusCode())
        val body = requireNotNull(response.bodyAsJsonObject())
        assertEquals("API_BUSINESS_REJECTED", body.getString("code"))
        assertEquals("items", body.getJsonArray("fieldErrors").getJsonObject(0).getString("field"))
        assertTrue(body.getString("traceId").isNotBlank())
    }


}
