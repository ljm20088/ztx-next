package com.ztx.erp

import com.ztx.erp.runtime.ApiContext
import com.ztx.erp.runtime.DocumentBehaviorExtension
import com.ztx.erp.runtime.DocumentBehaviorRegistry
import com.ztx.erp.runtime.DocumentScope
import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.RequestContext
import com.ztx.erp.runtime.ZExtend
import com.ztx.erp.runtime.ZRoute
import com.ztx.erp.runtime.registerBusinessRoutes
import io.vertx.core.Future
import io.vertx.core.Vertx
import io.vertx.core.json.JsonObject
import io.vertx.ext.web.Router
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.util.UUID

class PlatformBusinessRoutesTest {
    // 场景：平台自定义路由使用平台认证注入的可信上下文。
    @Test
    fun `平台 DocType 自定义路由使用已验证的平台管理员上下文`() {
        // Given：平台 DocType 声明一个自定义 API，并由平台认证提供可信上下文。
        val vertx = Vertx.vertx()
        val router = Router.router(vertx)
        val registry = DocumentBehaviorRegistry.discover(
            MetadataRegistry.from(
                JsonObject(
                    """
                    {
                      "doctype": "Platform Route Probe",
                      "scope": "platform",
                      "table": "platform.route_probe",
                      "fields": []
                    }
                    """.trimIndent(),
                ),
            ),
            additionalInstances = listOf(PlatformRouteProbe()),
        )
        registerBusinessRoutes(
            router,
            registry,
            expectedScope = DocumentScope.PLATFORM,
            requestContextProvider = {
                Future.succeededFuture(RequestContext.platform(UUID.fromString("00000000-0000-0000-0000-000000000010")))
            },
        )
        val server = vertx.createHttpServer().requestHandler(router).listen(0).toCompletionStage().toCompletableFuture().join()

        try {
            // When：调用平台自定义 API。
            val response = HttpClient.newHttpClient().send(
                HttpRequest.newBuilder(URI("http://127.0.0.1:${server.actualPort()}/api/v1/platform/route-probe"))
                    .GET()
                    .build(),
                HttpResponse.BodyHandlers.ofString(),
            )

            // Then：路由收到 PLATFORM 上下文并正常返回。
            assertEquals(200, response.statusCode())
            assertEquals("PLATFORM", JsonObject(response.body()).getString("scope"))
        } finally {
            server.close().toCompletionStage().toCompletableFuture().join()
            vertx.close().toCompletionStage().toCompletableFuture().join()
        }
    }

    // 场景：平台自定义路由不允许缺少认证上下文的请求访问。
    @Test
    fun `平台 DocType 自定义路由拒绝缺少认证上下文的请求`() {
        // Given：平台 DocType 自定义路由没有配置认证上下文。
        val vertx = Vertx.vertx()
        val router = Router.router(vertx)
        val registry = DocumentBehaviorRegistry.discover(
            MetadataRegistry.from(
                JsonObject(
                    """
                    {
                      "doctype": "Platform Route Probe",
                      "scope": "platform",
                      "table": "platform.route_probe",
                      "fields": []
                    }
                    """.trimIndent(),
                ),
            ),
            additionalInstances = listOf(PlatformRouteProbe()),
        )
        registerBusinessRoutes(router, registry, expectedScope = DocumentScope.PLATFORM)
        val server = vertx.createHttpServer().requestHandler(router).listen(0).toCompletionStage().toCompletableFuture().join()

        try {
            // When：未认证请求调用平台自定义 API。
            val response = HttpClient.newHttpClient().send(
                HttpRequest.newBuilder(URI("http://127.0.0.1:${server.actualPort()}/api/v1/platform/route-probe"))
                    .GET()
                    .build(),
                HttpResponse.BodyHandlers.ofString(),
            )

            // Then：Runtime 拒绝请求，不允许平台接口回退到原型上下文。
            assertEquals(401, response.statusCode())
        } finally {
            server.close().toCompletionStage().toCompletableFuture().join()
            vertx.close().toCompletionStage().toCompletableFuture().join()
        }
    }
}

@ZExtend(doctype = "Platform Route Probe")
internal class PlatformRouteProbe : DocumentBehaviorExtension {
    @ZRoute(method = "GET", path = "/api/v1/platform/route-probe")
    fun route(context: ApiContext): Future<JsonObject> =
        Future.succeededFuture(JsonObject().put("scope", context.request.scope.name))
}
