package com.ztx.erp.auth

import io.vertx.core.Future
import io.vertx.core.json.JsonObject
import io.vertx.ext.web.Router
import io.vertx.ext.web.RoutingContext
import java.util.UUID

internal class TenantAuthRoutes(
    private val service: TenantAuthService,
    private val initializeTenantAdmin: (String, String, String, String) -> Future<Void>,
    private val secureCookies: Boolean,
) {
    fun register(router: Router) {
        router.post("/api/v1/tenant/auth/login").handler(::login)
        router.post("/api/v1/tenant/auth/setup").handler(::setup)
        router.post("/api/v1/tenant/auth/logout").handler(::logout)
        router.get("/api/v1/tenant/auth/me").handler(::me)
        router.post("/api/v1/tenant/auth/password").handler(::changePassword)
    }

    fun protect(router: Router, paths: Collection<String>) {
        paths.distinct().forEach { path ->
            router.route(path).handler { context ->
                if (context.request().method().name() == "OPTIONS") {
                    context.next()
                } else {
                    val requestId = context.get<String>("ztx.requestId") ?: UUID.randomUUID().toString()
                    context.put("ztx.requestId", requestId)
                    service.resolveSessionCookie(context.request().getHeader("cookie"), requestId)
                        .onSuccess { session ->
                            if (session == null) {
                                writeAuthFailure(context, TenantSessionRequiredException())
                            } else {
                                context.response().endHandler { session.poolLease.release() }
                                context.put("ztx.requestId", requestId)
                                context.put("ztx.requestContext", session.requestContext)
                                context.put("ztx.documentRuntime", session.runtime)
                                context.put("ztx.tenantSession", session)
                                context.next()
                            }
                        }.onFailure { failure ->
                            writeAuthFailure(
                                context,
                                failure,
                                fallbackStatus = 503,
                                fallbackCode = "TENANT_AUTH_UNAVAILABLE",
                                fallbackMessage = "企业认证服务暂不可用，请稍后重试",
                            )
                        }
                }
            }
        }
    }

    private fun login(context: RoutingContext) {
        val body = context.body().asJsonObject() ?: JsonObject()
        service.login(
            body.getString("tenantCode", ""),
            body.getString("username", ""),
            body.getString("password", ""),
            sourceIp(context),
            context.request().getHeader("user-agent"),
        ).onSuccess { session ->
            context.response()
                .putHeader("set-cookie", sessionCookie(session.tenantId, session.rawToken))
                .putHeader("cache-control", "no-store")
                .putHeader("content-type", "application/json")
                .end(identityJson(session.identity).encode())
        }.onFailure { failure ->
            val status = (failure as? AuthFailure)?.statusCode ?: when (failure) {
                is IllegalArgumentException -> 400
                else -> 503
            }
            fail(context, failure, status)
        }
    }

    private fun setup(context: RoutingContext) {
        val body = context.body().asJsonObject() ?: JsonObject()
        val code = body.getString("tenantCode", "")
        val token = body.getString("token", "")
        val username = body.getString("username", "")
        val password = body.getString("password", "")
        initializeTenantAdmin(code, token, username, password)
            .compose {
                service.login(code, username, password, sourceIp(context), context.request().getHeader("user-agent"))
            }.onSuccess { session ->
                context.response()
                    .setStatusCode(201)
                    .putHeader("set-cookie", sessionCookie(session.tenantId, session.rawToken))
                    .putHeader("cache-control", "no-store")
                    .putHeader("content-type", "application/json")
                    .end(identityJson(session.identity).encode())
            }.onFailure { failure ->
                val status = (failure as? AuthFailure)?.statusCode ?: when (failure) {
                    is IllegalArgumentException -> 400
                    else -> 409
                }
                fail(context, failure, status)
            }
    }

    private fun logout(context: RoutingContext) {
        service.logout(context.request().getHeader("cookie"), sourceIp(context)).onSuccess {
            context.response()
                .putHeader("set-cookie", clearSessionCookie())
                .setStatusCode(204)
                .end()
        }.onFailure { fail(context, it, 503) }
    }

    private fun me(context: RoutingContext) = withSession(context) { session ->
        context.response()
            .putHeader("cache-control", "no-store")
            .putHeader("content-type", "application/json")
            .end(identityJson(session.identity).encode())
    }

    private fun changePassword(context: RoutingContext) = withSession(context) { session ->
        val body = context.body().asJsonObject() ?: JsonObject()
        val cookieValue = sessionCookieValue(context)
        val token = cookieValue?.substringAfter('.', "").orEmpty()
        if (token.isBlank()) {
            fail(context, TenantSessionRequiredException(), 401)
            return@withSession
        }
        service.changePassword(
            session,
            body.getString("oldPassword", ""),
            body.getString("newPassword", ""),
            token,
            sourceIp(context),
        ).onSuccess {
            context.response().setStatusCode(204).end()
        }.onFailure { failure ->
            fail(
                context,
                failure,
                (failure as? AuthFailure)?.statusCode ?: when (failure) {
                    is IllegalArgumentException -> 400
                    else -> 409
                },
            )
        }
    }

    private fun withSession(context: RoutingContext, action: (TenantRuntimeSession) -> Unit) {
        val cookie = context.request().getHeader("cookie")
        service.resolveSessionCookie(cookie).onSuccess { session ->
            if (session == null) {
                fail(context, TenantSessionRequiredException(), 401)
            } else {
                context.response().endHandler { session.poolLease.release() }
                action(session)
            }
        }.onFailure { fail(context, it, 503) }
    }

    private fun sessionCookieValue(context: RoutingContext): String? =
        SessionCookie.read(context.request().getHeader("cookie"), TenantAuthService.SESSION_COOKIE)

    private fun sessionCookie(tenantId: UUID, token: String): String =
        SessionCookie.issue(TenantAuthService.SESSION_COOKIE, "$tenantId.$token", "/api/v1", secureCookies)

    private fun clearSessionCookie(): String =
        SessionCookie.clear(TenantAuthService.SESSION_COOKIE, "/api/v1", secureCookies)

    private fun sourceIp(context: RoutingContext): String? =
        AuthClientIp.fromRemoteHost(context.request().remoteAddress()?.host())

    private fun identityJson(identity: TenantUserIdentity): JsonObject =
        JsonObject()
            .put("tenantCode", identity.tenantCode)
            .put("tenantId", identity.tenantId.toString())
            .put("userId", identity.userId.toString())
            .put("username", identity.username)
            .put("role", identity.role)

    private fun fail(context: RoutingContext, failure: Throwable, status: Int) {
        if (context.response().ended()) return
        val code = when (status) {
            400 -> "TENANT_BAD_REQUEST"
            401 -> "TENANT_AUTH_REQUIRED"
            409 -> "TENANT_AUTH_CONFLICT"
            429 -> "TENANT_LOGIN_RATE_LIMITED"
            else -> "TENANT_AUTH_UNAVAILABLE"
        }
        writeAuthFailure(
            context,
            failure,
            fallbackStatus = status,
            fallbackCode = code,
            fallbackMessage = if (status >= 500) "企业认证服务暂不可用，请稍后重试" else failure.message ?: "企业认证请求被拒绝",
        )
    }
}
