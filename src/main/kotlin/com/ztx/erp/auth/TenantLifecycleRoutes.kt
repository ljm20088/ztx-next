package com.ztx.erp.auth

import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.SchemaSynchronizer
import io.vertx.core.Future
import io.vertx.core.Vertx
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import io.vertx.ext.web.Router
import io.vertx.ext.web.RoutingContext
import io.vertx.sqlclient.Pool
import io.vertx.sqlclient.Row
import io.vertx.sqlclient.Tuple
import org.flywaydb.core.Flyway
import java.security.MessageDigest
import java.security.SecureRandom
import java.sql.DriverManager
import java.sql.Connection
import java.sql.SQLException
import java.util.Base64
import java.util.UUID

internal class TenantLifecycleRoutes(
    private val authService: PlatformAuthService,
    private val tenantService: TenantLifecycleService,
) {
    fun register(router: Router, registerLifecycleRoutes: Boolean = true) {
        if (registerLifecycleRoutes) {
        router.get("/api/v1/platform/tenants").handler { context ->
            withAdmin(context) {
                tenantService.list().onSuccess { tenants ->
                    val items = JsonArray()
                    tenants.forEach { items.add(toJson(it)) }
                    context.response()
                        .putHeader("cache-control", "no-store")
                        .putHeader("content-type", "application/json")
                        .end(JsonObject().put("items", items).encode())
                }.onFailure { fail(context, it, 503) }
            }
        }
        router.post("/api/v1/platform/tenants").handler { context ->
            withAdmin(context) { admin ->
                val body = context.body().asJsonObject() ?: JsonObject()
                tenantService.create(
                    body.getString("code", ""),
                    body.getString("name", ""),
                    admin.id,
                ).onSuccess { result ->
                    context.response()
                        .setStatusCode(201)
                        .putHeader("cache-control", "no-store")
                        .putHeader("content-type", "application/json")
                        .end(
                            JsonObject()
                                .put("tenant", toJson(result.tenant))
                                .put("setupToken", result.setupToken)
                                .encode(),
                        )
                }.onFailure { failure ->
                    val status = when {
                        failure.message?.startsWith("租户开通失败") == true -> 503
                        failure is IllegalArgumentException -> 400
                        else -> 409
                    }
                    fail(context, failure, status)
                }
            }
        }
        router.patch("/api/v1/platform/tenants/:id").handler { context ->
            withTenantAdmin(context) { admin, id ->
                val body = context.body().asJsonObject() ?: JsonObject()
                tenantService.updateDetails(id, body.getString("code", ""), body.getString("name", ""), admin.id).onSuccess { tenant ->
                    context.response()
                        .putHeader("cache-control", "no-store")
                        .putHeader("content-type", "application/json")
                        .end(toJson(tenant).encode())
                }.onFailure { failure ->
                    if ((failure is SQLException && failure.sqlState == "23505") || failure.message?.contains("uq_platform_tenant_code") == true) {
                        fail(context, IllegalStateException("租户编码已被使用"), 409)
                    } else {
                        fail(context, failure, if (failure is IllegalArgumentException) 400 else 409)
                    }
                }
            }
        }
        router.post("/api/v1/platform/tenants/:id/enable").handler { context ->
            withTenantAdmin(context) { admin, id ->
                tenantService.enable(id, admin.id).onSuccess { tenant ->
                    context.response()
                        .putHeader("content-type", "application/json")
                        .end(toJson(tenant).encode())
                }.onFailure { fail(context, it, 409) }
            }
        }
        router.post("/api/v1/platform/tenants/:id/disable").handler { context ->
            withTenantAdmin(context) { admin, id ->
                tenantService.disable(id, admin.id).onSuccess { tenant ->
                    context.response()
                        .putHeader("content-type", "application/json")
                        .end(toJson(tenant).encode())
                }.onFailure { fail(context, it, 409) }
            }
        }
        router.post("/api/v1/platform/tenants/:id/retry").handler { context ->
            withTenantAdmin(context) { admin, id ->
                tenantService.retry(id, admin.id).onSuccess { result ->
                    context.response()
                        .putHeader("content-type", "application/json")
                        .end(
                            JsonObject()
                                .put("tenant", toJson(result.tenant))
                                .put("setupToken", result.setupToken)
                                .encode(),
                        )
                }.onFailure { failure ->
                    fail(context, failure, if (failure.message?.startsWith("租户开通失败") == true) 503 else 409)
                }
            }
        }
        }
        router.post("/api/v1/tenant/setup").handler { context ->
            val body = context.body().asJsonObject() ?: JsonObject()
            tenantService.initializeTenantAdmin(
                body.getString("tenantCode", ""),
                body.getString("token", ""),
                body.getString("username", ""),
                body.getString("password", ""),
            ).onSuccess {
                context.response().setStatusCode(201).end()
            }.onFailure { failure ->
                fail(context, failure, if (failure is IllegalArgumentException) 400 else 503)
            }
        }
    }

    private fun withAdmin(context: RoutingContext, action: (PlatformAdmin) -> Unit) {
        val token = platformSessionToken(context)
        if (token == null) {
            fail(context, IllegalStateException("平台登录已失效"), 401)
            return
        }
        authService.authenticate(token).onSuccess { admin ->
            if (admin == null) fail(context, IllegalStateException("平台登录已失效"), 401)
            else action(admin)
        }.onFailure { fail(context, it, 503) }
    }

    private fun withTenantAdmin(context: RoutingContext, action: (PlatformAdmin, UUID) -> Unit) =
        withAdmin(context) { admin ->
            val tenantId = runCatching { UUID.fromString(context.pathParam("id")) }.getOrNull()
            if (tenantId == null) fail(context, IllegalArgumentException("租户 ID 格式不正确"), 400)
            else action(admin, tenantId)
        }

    private fun platformSessionToken(context: RoutingContext): String? =
        context.request().getHeader("cookie")
            ?.split(';')
            ?.firstNotNullOfOrNull { part ->
                val separator = part.indexOf('=')
                if (separator <= 0 || part.substring(0, separator).trim() != "ztx_platform_session") null
                else part.substring(separator + 1).trim().takeIf { it.isNotBlank() }
            }

    private fun toJson(tenant: TenantRecord): JsonObject =
        JsonObject()
            .put("id", tenant.id.toString())
            .put("code", tenant.code)
            .put("name", tenant.name)
            .put("status", tenant.status)
            .put("databaseName", tenant.databaseName)
            .put("lastError", tenant.lastError)

    private fun fail(context: RoutingContext, failure: Throwable, status: Int) {
        if (context.response().ended()) return
        val code = when (status) {
            400 -> "TENANT_BAD_REQUEST"
            401 -> "PLATFORM_AUTH_REQUIRED"
            409 -> "TENANT_STATE_CONFLICT"
            503 -> "TENANT_SERVICE_UNAVAILABLE"
            else -> "TENANT_REQUEST_FAILED"
        }
        val serverFailure = status >= 500
        val message = if (serverFailure) "租户服务暂不可用，请稍后重试"
        else failure.message ?: "租户请求被拒绝"
        if (serverFailure) {
            System.getLogger(TenantLifecycleRoutes::class.java.name).log(
                System.Logger.Level.ERROR,
                "Tenant lifecycle failure",
                failure,
            )
        }
        context.response()
            .setStatusCode(status)
            .putHeader("cache-control", "no-store")
            .putHeader("content-type", "application/json")
            .end(
                JsonObject()
                    .put("error", JsonObject().put("code", code).put("message", message))
                    .encode(),
            )
    }
}
