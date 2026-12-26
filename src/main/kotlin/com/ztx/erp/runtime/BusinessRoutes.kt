package com.ztx.erp.runtime

import io.vertx.core.http.HttpMethod
import io.vertx.core.json.JsonObject
import io.vertx.ext.web.Router
import io.vertx.ext.web.handler.BodyHandler

fun registerBusinessRoutes(router: Router, registry: DocumentBehaviorRegistry) {
    registry.routes.map { it.path }.distinct().forEach { path ->
        router.route(path).handler(BodyHandler.create())
    }
    registry.routes.forEach { route ->
        router.route(route.path).method(HttpMethod.valueOf(route.method)).handler { routing ->
            val request = routing.get<RequestContext>("ztx.requestContext") ?: RequestContext.prototype()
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
                route.invoke(ApiContext(request, body, pathParameters, queryParameters))
                    .onSuccess { result -> routing.json(result) }
                    .onFailure { failure -> writeFailure(routing, failure) }
            } catch (failure: Throwable) {
                writeFailure(routing, failure)
            }
        }
    }
}
