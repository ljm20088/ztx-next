package com.ztx.erp.runtime

import io.vertx.core.Future
import io.vertx.core.json.JsonObject

class DocumentContext(
    val request: RequestContext,
    val attributes: MutableMap<String, Any> = linkedMapOf(),
)

interface DocumentBehavior {
    fun beforeCreate(document: JsonObject, context: DocumentContext) {}
    fun beforeUpdate(document: JsonObject, current: JsonObject, context: DocumentContext) {}
    fun validate(document: JsonObject, context: DocumentContext) {}
    fun beforeSave(document: JsonObject, context: DocumentContext) {}
    fun invokeAction(action: String, context: ApiContext): Future<JsonObject>? = null
}

interface DocumentBehaviorExtension {
    fun beforeCreate(document: JsonObject, context: DocumentContext) {}
    fun beforeUpdate(document: JsonObject, current: JsonObject, context: DocumentContext) {}
    fun validate(document: JsonObject, context: DocumentContext) {}
    fun beforeSave(document: JsonObject, context: DocumentContext) {}
    fun invokeAction(action: String, context: ApiContext): Future<JsonObject>? = null
}

@Target(AnnotationTarget.CLASS)
@Retention(AnnotationRetention.RUNTIME)
annotation class ZExtend(val doctype: String, val priority: Int = 0)

@Target(AnnotationTarget.CLASS)
@Retention(AnnotationRetention.RUNTIME)
annotation class ZOverride(val doctype: String)

@Target(AnnotationTarget.FUNCTION)
@Retention(AnnotationRetention.RUNTIME)
annotation class ZRoute(val method: String, val path: String, val permission: String = "")

data class ApiContext(
    val request: RequestContext,
    val body: JsonObject,
    val pathParameters: Map<String, String>,
    val queryParameters: Map<String, List<String>>,
    val services: Map<String, Any> = emptyMap(),
)

internal data class RegisteredBusinessRoute(
    val definition: DocumentDefinition,
    val actionName: String,
    val method: String,
    val path: String,
    val target: Any,
    val handler: java.lang.reflect.Method,
) {
    fun invoke(context: ApiContext): Future<JsonObject> {
        val result =
            try {
                handler.invoke(target, context)
            } catch (failure: java.lang.reflect.InvocationTargetException) {
                throw (failure.targetException ?: failure)
            }
        @Suppress("UNCHECKED_CAST")
        return result as? Future<JsonObject>
            ?: throw IllegalStateException("路由处理方法必须返回 Future<JsonObject>")
    }
}
