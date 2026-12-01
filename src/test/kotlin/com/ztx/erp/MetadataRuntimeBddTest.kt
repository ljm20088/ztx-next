package com.ztx.erp

import io.vertx.core.Vertx
import io.vertx.ext.web.client.WebClient
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.Test

class MetadataRuntimeBddTest {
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
                .requestHandler(createRouter(vertx))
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

    // 加载有效的采购订单元数据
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
}
