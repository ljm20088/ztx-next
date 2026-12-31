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
    // 场景：租户自定义路由缺少认证上下文时必须拒绝访问。
    @Test
    fun `租户 DocType 自定义路由拒绝隐式原型身份`() {
        // Given：租户 DocType 自定义路由没有安装认证上下文提供者。
        val vertx = Vertx.vertx()
        val router = Router.router(vertx)
        val registry = DocumentBehaviorRegistry.discover(
            MetadataRegistry.from(
                JsonObject(
                    """
                    {
                      "doctype": "Tenant Route Probe",
                      "table": "test.tenant_route_probe",
                      "fields": []
                    }
                    """.trimIndent(),
                ),
            ),
            additionalInstances = listOf(TenantRouteProbe()),
        )
        registerBusinessRoutes(router, registry)
        val server = vertx.createHttpServer().requestHandler(router).listen(0).toCompletionStage().toCompletableFuture().join()

        try {
            // When：未认证请求调用租户自定义 API。
            val response = HttpClient.newHttpClient().send(
                HttpRequest.newBuilder(URI("http://127.0.0.1:${server.actualPort()}/api/v1/tenant/route-probe"))
                    .GET()
                    .build(),
                HttpResponse.BodyHandlers.ofString(),
            )

            // Then：服务端返回 401，不自动创建 prototype RequestContext。
            assertEquals(401, response.statusCode())
            assertEquals("AUTH_REQUIRED", JsonObject(response.body()).getString("code"))
        } finally {
            server.close().toCompletionStage().toCompletableFuture().join()
            vertx.close().toCompletionStage().toCompletableFuture().join()
        }
    }

    // 场景：租户原型测试必须显式注入原型上下文。
    @Test
    fun `租户 DocType 自定义路由允许显式注入原型上下文`() {
        // Given：测试路由显式提供 prototype RequestContext。
        val vertx = Vertx.vertx()
        val router = Router.router(vertx)
        val registry = DocumentBehaviorRegistry.discover(
            MetadataRegistry.from(
                JsonObject(
                    """
                    {
                      "doctype": "Tenant Route Probe",
                      "table": "test.tenant_route_probe",
                      "fields": []
                    }
                    """.trimIndent(),
                ),
            ),
            additionalInstances = listOf(TenantRouteProbe()),
        )
        registerBusinessRoutes(
            router,
            registry,
            requestContextProvider = { Future.succeededFuture(RequestContext.prototype()) },
        )
        val server = vertx.createHttpServer().requestHandler(router).listen(0).toCompletionStage().toCompletableFuture().join()

        try {
            // When：调用显式配置原型上下文的租户 API。
            val response = HttpClient.newHttpClient().send(
                HttpRequest.newBuilder(URI("http://127.0.0.1:${server.actualPort()}/api/v1/tenant/route-probe"))
                    .GET()
                    .build(),
                HttpResponse.BodyHandlers.ofString(),
            )

            // Then：请求成功，原型身份只在显式测试配置下生效。
            assertEquals(200, response.statusCode())
            assertEquals("TENANT", JsonObject(response.body()).getString("scope"))
        } finally {
            server.close().toCompletionStage().toCompletableFuture().join()
            vertx.close().toCompletionStage().toCompletableFuture().join()
        }
    }

    // 场景：租户普通用户默认不能调用 DocType 自定义业务动作。
    @Test
    fun tenantUserIsDeniedCustomRouteWithoutMetadataPermission() {
        // Given：注册未声明普通用户动作权限的租户 DocType。
        val vertx = Vertx.vertx()
        val router = Router.router(vertx)
        val registry = DocumentBehaviorRegistry.discover(
            MetadataRegistry.from(
                JsonObject(
                    """
                    {
                      "doctype": "Tenant Route Probe",
                      "table": "test.tenant_route_probe",
                      "fields": []
                    }
                    """.trimIndent(),
                ),
            ),
            additionalInstances = listOf(TenantRouteProbe()),
        )
        registerBusinessRoutes(
            router,
            registry,
            requestContextProvider = {
                Future.succeededFuture(
                    RequestContext.tenant(
                        UUID.fromString("00000000-0000-4000-8000-000000000001"),
                        UUID.fromString("00000000-0000-4000-8000-000000000002"),
                        "TENANT_USER",
                    ),
                )
            },
        )
        val server = vertx.createHttpServer().requestHandler(router).listen(0).toCompletionStage().toCompletableFuture().join()

        try {
            // When：普通租户用户调用自定义业务路由。
            val response = HttpClient.newHttpClient().send(
                HttpRequest.newBuilder(URI("http://127.0.0.1:${server.actualPort()}/api/v1/tenant/route-probe"))
                    .GET()
                    .build(),
                HttpResponse.BodyHandlers.ofString(),
            )

            // Then：默认拒绝执行，并返回统一权限错误。
            assertEquals(403, response.statusCode())
            assertEquals("PERMISSION_DENIED", JsonObject(response.body()).getString("code"))
        } finally {
            server.close().toCompletionStage().toCompletableFuture().join()
            vertx.close().toCompletionStage().toCompletableFuture().join()
        }
    }

    // 场景：Metadata 可按自定义路由权限标识精确授权业务动作。
    @Test
    fun tenantUserCanInvokeOnlyExplicitlyAllowedCustomRoute() {
        // Given：Metadata 只为普通用户开放名为 route 的业务动作。
        val vertx = Vertx.vertx()
        val router = Router.router(vertx)
        val registry = DocumentBehaviorRegistry.discover(
            MetadataRegistry.from(
                JsonObject(
                    """
                    {
                      "doctype": "Tenant Route Probe",
                      "table": "test.tenant_route_probe",
                      "fields": [],
                      "permissions": {
                        "rules": [
                          { "role": "TENANT_USER", "resource": "ACTION", "name": "route", "operation": "EXECUTE_ACTION", "effect": "ALLOW" }
                        ]
                      }
                    }
                    """.trimIndent(),
                ),
            ),
            additionalInstances = listOf(TenantRouteProbe()),
        )
        registerBusinessRoutes(
            router,
            registry,
            requestContextProvider = {
                Future.succeededFuture(
                    RequestContext.tenant(
                        UUID.fromString("00000000-0000-4000-8000-000000000001"),
                        UUID.fromString("00000000-0000-4000-8000-000000000002"),
                        "TENANT_USER",
                    ),
                )
            },
        )
        val server = vertx.createHttpServer().requestHandler(router).listen(0).toCompletionStage().toCompletableFuture().join()

        try {
            // When：普通租户用户调用明确授权的自定义业务路由。
            val response = HttpClient.newHttpClient().send(
                HttpRequest.newBuilder(URI("http://127.0.0.1:${server.actualPort()}/api/v1/tenant/route-probe"))
                    .GET()
                    .build(),
                HttpResponse.BodyHandlers.ofString(),
            )

            // Then：指定动作允许执行，返回租户作用域结果。
            assertEquals(200, response.statusCode())
            assertEquals("TENANT", JsonObject(response.body()).getString("scope"))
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

@ZExtend(doctype = "Tenant Route Probe")
internal class TenantRouteProbe : DocumentBehaviorExtension {
    @ZRoute(method = "GET", path = "/api/v1/tenant/route-probe")
    fun route(context: ApiContext): Future<JsonObject> =
        Future.succeededFuture(JsonObject().put("scope", context.request.scope.name))
}
