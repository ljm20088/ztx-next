package com.ztx.erp.runtime

import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import io.vertx.ext.web.RoutingContext
import java.util.UUID

/** 所有 API 错误统一使用顶层 code/message/traceId/fieldErrors 信封。 */
internal fun writeApiError(
    context: RoutingContext,
    status: Int,
    code: String,
    message: String,
    fieldErrors: JsonArray = JsonArray(),
    failure: Throwable? = null,
) {
    if (context.response().ended()) return
    val traceId = context.get<String>("ztx.requestId") ?: UUID.randomUUID().toString()
    context.put("ztx.requestId", traceId)
    val body = JsonObject()
        .put("code", code)
        .put("message", message)
        .put("traceId", traceId)
        .put("fieldErrors", fieldErrors)
    if (status >= 500 && failure != null) {
        System.getLogger("com.ztx.erp.api").log(
            System.Logger.Level.ERROR,
            "API request failed traceId=$traceId code=$code",
            failure,
        )
    }
    context.response()
        .setStatusCode(status)
        .putHeader("cache-control", "no-store")
        .putHeader("x-trace-id", traceId)
        .putHeader("content-type", "application/json")
        .end(body.encode())
}
