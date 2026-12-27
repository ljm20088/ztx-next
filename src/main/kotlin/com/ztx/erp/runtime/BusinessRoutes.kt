package com.ztx.erp.runtime

import io.vertx.core.Future
import io.vertx.core.http.HttpMethod
import io.vertx.core.json.JsonObject
import io.vertx.ext.web.Router
import io.vertx.ext.web.RoutingContext

fun registerBusinessRoutes(
    router: Router,
    registry: DocumentBehaviorRegistry,
    expectedScope: DocumentScope = DocumentScope.TENANT,
    services: Map<String, Any> = emptyMap(),
    requestContextProvider: ((RoutingContext) -> Future<RequestContext?>)? = null,
) {
    registry.routes.forEach { route ->
        router.route(route.path).method(HttpMethod.valueOf(route.method)).handler { routing ->
            val requestFuture = try {
                requestContextProvider?.invoke(routing) ?: Future.succeededFuture(
                    routing.get<RequestContext>("ztx.requestContext")
                        ?: if (expectedScope == DocumentScope.TENANT) RequestContext.prototype() else null,
                )
            } catch (failure: Throwable) {
                Future.failedFuture(failure)
            }
            requestFuture.onSuccess { request ->
                when {
                    request == null -> routing.response().setStatusCode(401).end(
                        JsonObject().put("code", "AUTH_REQUIRED").put("message", "需要经过验证的会话").encode(),
                    )
                    request.scope != expectedScope -> routing.response().setStatusCode(403).end(
                        JsonObject().put("code", "RUNTIME_SCOPE_MISMATCH").put("message", "请求身份与业务作用域不匹配").encode(),
                    )
                    else -> {
                        routing.put("ztx.requestId", request.requestId)
                        try {
                            val body = routing.body()?.asJsonObject() ?: JsonObject()
                            val pathParameters =
                                route.path.split("/")
                                    .filter { it.startsWith(":") }
                                    .associate { parameter ->
                                        val name = parameter.drop(1)
                                        name to (routing.pathParam(name) ?: "")
                                    }
                            val queryParameters =
                                routing.queryParams().names().associateWith { name ->
                                    routing.queryParams().getAll(name)
                                }
                            route.invoke(ApiContext(request, body, pathParameters, queryParameters, services))
                                .onSuccess { result -> routing.json(result) }
                                .onFailure { failure -> writeFailure(routing, failure) }
                        } catch (failure: Throwable) {
                            writeFailure(routing, failure)
                        }
                    }
                }
            }.onFailure {
                routing.response().setStatusCode(503).end(
                    JsonObject().put("code", "AUTH_UNAVAILABLE").put("message", "认证服务暂不可用").encode(),
                )
            }
        }
    }
}
