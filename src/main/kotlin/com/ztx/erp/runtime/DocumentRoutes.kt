package com.ztx.erp.runtime

import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import io.vertx.ext.web.Router
import io.vertx.ext.web.RoutingContext

fun registerDocumentRoutes(
    router: Router,
    runtime: DocumentRuntime?,
) = registerDocumentRoutes(router, runtimeProvider = { runtime })

fun registerDocumentRoutes(
    router: Router,
    runtimeProvider: () -> DocumentRuntime?,
    apiPrefix: String = "/api/v1",
) {
    require(apiPrefix.startsWith("/") && !apiPrefix.endsWith("/")) {
        "Document API 前缀必须以 / 开头且不能以 / 结尾"
    }
    router.get(apiPrefix + "/number-rules").handler { context ->
        withRuntime(context, runtimeProvider()) { documentRuntime, requestContext ->
            documentRuntime.listNumberRules(requestContext)
                .onSuccess { context.json(JsonObject().put("items", it)) }
                .onFailure { writeFailure(context, it) }
        }
    }
    router.put(apiPrefix + "/number-rules/:doctype").handler { context ->
        withRuntime(context, runtimeProvider()) { documentRuntime, requestContext ->
            val body = context.body().asJsonObject()
                ?: throw IllegalArgumentException("请求体必须是 JSON 对象")
            documentRuntime.saveNumberRule(
                context.pathParam("doctype") ?: "",
                body,
                requestContext,
            ).onSuccess { context.json(it) }
                .onFailure { writeFailure(context, it) }
        }
    }
    router.get(apiPrefix + "/references/:target/:id/fetch").handler { context ->
        withRuntime(context, runtimeProvider()) { documentRuntime, requestContext ->
            val target = context.pathParam("target") ?: ""
            val id = context.pathParam("id") ?: ""
            val sourceDoctype = context.queryParam("sourceDoctype").firstOrNull()
                ?: throw IllegalArgumentException("Fetch From 请求缺少来源 DocType")
            val sourceField = context.queryParam("sourceField").firstOrNull()
                ?: throw IllegalArgumentException("Fetch From 请求缺少来源字段")
            val sourceValues = context.queryParam("sourceValues").firstOrNull()?.let(::JsonObject) ?: JsonObject()
            documentRuntime.fetchReferenceValues(
                target,
                id,
                sourceDoctype,
                sourceField,
                sourceValues,
                requestContext,
            ).onSuccess { values ->
                if (values == null) {
                    writeApiError(context, 404, "REFERENCE_NOT_FOUND", "引用记录不存在")
                } else {
                    context.json(JsonObject().put("values", values))
                }
            }.onFailure { writeFailure(context, it) }
        }
    }
    router.get(apiPrefix + "/references/:target").handler { context ->
        withRuntime(context, runtimeProvider()) { documentRuntime, requestContext ->
            val target = context.pathParam("target") ?: ""
            val id = context.queryParam("id").firstOrNull()
            if (id != null) {
                documentRuntime.getReference(target, id, requestContext)
                    .onSuccess { option ->
                        if (option == null) {
                            writeApiError(context, 404, "REFERENCE_NOT_FOUND", "引用记录不存在")
                        } else {
                            context.json(option)
                        }
                    }.onFailure { writeFailure(context, it) }
            } else {
                val search = context.queryParam("q").firstOrNull().orEmpty()
                val limit = context.queryParam("limit").firstOrNull()?.toIntOrNull() ?: 20
                val sourceDoctype = context.queryParam("sourceDoctype").firstOrNull()
                val sourceField = context.queryParam("sourceField").firstOrNull()
                val sourceValues = context.queryParam("sourceValues").firstOrNull()?.let(::JsonObject) ?: JsonObject()
                documentRuntime.searchReferences(
                    target,
                    search,
                    limit,
                    sourceDoctype,
                    sourceField,
                    sourceValues,
                    requestContext,
                )
                    .onSuccess { context.json(JsonObject().put("items", it)) }
                    .onFailure { writeFailure(context, it) }
            }
        }
    }
    router.post(apiPrefix + "/documents/:doctype/actions/:action").handler { context ->
        withRuntime(context, runtimeProvider()) { documentRuntime, requestContext ->
            val body = context.body().asJsonObject()
                ?: throw IllegalArgumentException("操作请求体必须是 JSON 对象")
            documentRuntime.invokeAction(
                context.pathParam("doctype") ?: "",
                context.pathParam("action") ?: "",
                body,
                requestContext,
            ).onSuccess { context.json(it) }
                .onFailure { writeFailure(context, it) }
        }
    }
    router.post(apiPrefix + "/documents/:doctype").handler { context ->
        withRuntime(context, runtimeProvider()) { documentRuntime, requestContext ->
            val body =
                context.body().asJsonObject()
                    ?: throw IllegalArgumentException("请求体必须是 JSON 对象")
            documentRuntime
                .create(context.pathParam("doctype") ?: "", body, requestContext)
                .onSuccess { document ->
                    context.response().setStatusCode(201).end(document.encode())
                }.onFailure { writeFailure(context, it) }
        }
    }
    router.get(apiPrefix + "/documents/:doctype").handler { context ->
        withRuntime(context, runtimeProvider()) { documentRuntime, requestContext ->
            val page = context.queryParam("page").firstOrNull()?.toIntOrNull() ?: 1
            val pageSize = context.queryParam("pageSize").firstOrNull()?.toIntOrNull() ?: 20
            val query = DocumentListQuery(
                search = context.queryParam("search").firstOrNull(),
                filterField = context.queryParam("filterField").firstOrNull(),
                filterValue = context.queryParam("filterValue").firstOrNull(),
                sortField = context.queryParam("sortField").firstOrNull(),
                sortDirection = context.queryParam("sortDirection").firstOrNull() ?: "desc",
                searchFields = context.queryParam("searchFields").firstOrNull()?.split(",")?.filter { it.isNotBlank() } ?: emptyList(),
                filters = context.queryParam("filters").firstOrNull()?.let { JsonObject(it) },
            )
            documentRuntime
                .list(context.pathParam("doctype") ?: "", page, pageSize, requestContext, query)
                .onSuccess { context.json(it) }
                .onFailure { writeFailure(context, it) }
        }
    }
    router.get(apiPrefix + "/documents/:doctype/:id/values/:field").handler { context ->
        withRuntime(context, runtimeProvider()) { documentRuntime, requestContext ->
            documentRuntime
                .getValue(
                    context.pathParam("doctype") ?: "",
                    context.pathParam("id") ?: "",
                    context.pathParam("field") ?: "",
                    requestContext,
                ).onSuccess { value ->
                    if (value == null) {
                        writeApiError(context, 404, "DOCUMENT_NOT_FOUND", "文档不存在")
                    } else {
                        context.json(value)
                    }
                }.onFailure { writeFailure(context, it) }
        }
    }
    router.get(apiPrefix + "/documents/:doctype/:id").handler { context ->
        withRuntime(context, runtimeProvider()) { documentRuntime, requestContext ->
            documentRuntime
                .get(
                    context.pathParam("doctype") ?: "",
                    context.pathParam("id") ?: "",
                    requestContext,
                ).onSuccess { document ->
                    if (document == null) {
                        writeApiError(context, 404, "DOCUMENT_NOT_FOUND", "文档不存在")
                    } else {
                        context.json(document)
                    }
                }.onFailure { writeFailure(context, it) }
        }
    }
    router.delete(apiPrefix + "/documents/:doctype/:id").handler { context ->
        withRuntime(context, runtimeProvider()) { documentRuntime, requestContext ->
            val body = context.body().asJsonObject()
                ?: throw IllegalArgumentException("DELETE 请求体必须包含 version")
            val version = body.getLong("version")
                ?: throw DocumentValidationException("删除文档需要版本号", "version", "VERSION_REQUIRED")
            documentRuntime.delete(
                context.pathParam("doctype") ?: "",
                context.pathParam("id") ?: "",
                version,
                requestContext,
            ).onSuccess { deleted ->
                if (deleted) context.response().setStatusCode(204).end()
                else writeApiError(context, 404, "DOCUMENT_NOT_FOUND", "文档不存在")
            }.onFailure { writeFailure(context, it) }
        }
    }
    // PUT 保留为兼容入口；单据更新语义是按提交字段合并，因此正式使用 PATCH。
    fun handleDocumentUpdate(context: RoutingContext) {
        withRuntime(context, runtimeProvider()) { documentRuntime, requestContext ->
            val body =
                context.body().asJsonObject()
                    ?: throw IllegalArgumentException("请求体必须是 JSON 对象")
            documentRuntime
                .update(
                    context.pathParam("doctype") ?: "",
                    context.pathParam("id") ?: "",
                    body,
                    requestContext,
                ).onSuccess { document ->
                    if (document == null) {
                        writeApiError(context, 404, "DOCUMENT_NOT_FOUND", "文档不存在")
                    } else {
                        context.json(document)
                    }
                }.onFailure { writeFailure(context, it) }
        }
    }
    val documentUpdatePath = apiPrefix + "/documents/:doctype/:id"
    router.patch(documentUpdatePath).handler(::handleDocumentUpdate)
    router.put(documentUpdatePath).handler(::handleDocumentUpdate)
}

private fun withRuntime(
    context: RoutingContext,
    runtime: DocumentRuntime?,
    action: (DocumentRuntime, RequestContext) -> Unit,
) {
    val resolvedRuntime = context.get<DocumentRuntime>("ztx.documentRuntime") ?: runtime
    if (resolvedRuntime == null) {
        writeApiError(context, 503, "RUNTIME_NOT_READY", "Document Runtime 尚未就绪")
        return
    }
    val requestContext = context.get<RequestContext>("ztx.requestContext")
    if (requestContext == null) {
        writeApiError(context, 401, "AUTH_REQUIRED", "需要经过验证的平台管理员会话")
        return
    }
    if (requestContext.scope != resolvedRuntime.scope()) {
        writeApiError(context, 403, "RUNTIME_SCOPE_MISMATCH", "请求身份与 Document Runtime 作用域不匹配")
        return
    }
    if (requestContext.scope == DocumentScope.PLATFORM) {
        context.response().putHeader("cache-control", "no-store")
    }
    try {
        context.put("ztx.requestId", requestContext.requestId)
        action(resolvedRuntime, requestContext)
    } catch (failure: Exception) {
        writeFailure(context, failure)
    }
}

internal fun writeFailure(
    context: RoutingContext,
    failure: Throwable,
) {
    val validation = failure as? DocumentValidationException
    val badRequest = validation != null || failure is IllegalArgumentException
    val status =
        when (validation?.code) {
            "PERMISSION_DENIED", "RUNTIME_SCOPE_MISMATCH" -> 403
            "VERSION_CONFLICT", "NUMBER_LOCKED", "DUPLICATE_NUMBER", "UNIQUE_CONFLICT",
            "DICTIONARY_IN_USE", "DICTIONARY_OPTION_IN_USE", "DICTIONARY_CODE_IN_USE",
            "TENANT_STATE_CONFLICT", "TENANT_CODE_CONFLICT" -> 409
            "TENANT_PROVISION_FAILED" -> 503
            else -> if (badRequest) 400 else 500
        }
    val message = if (status >= 500) "服务暂时无法处理请求，请稍后重试" else failure.message ?: "请求处理失败"
    val fieldErrors = JsonArray()
    if (validation?.field?.isNotBlank() == true) {
        fieldErrors.add(
            JsonObject().put("field", validation.field).put("code", validation.code).put("message", message),
        )
    }
    writeApiError(
        context,
        status,
        validation?.code ?: if (badRequest) "INVALID_REQUEST" else "INTERNAL_ERROR",
        message,
        fieldErrors,
        failure,
    )
}
