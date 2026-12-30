package com.ztx.erp.auth

import io.vertx.core.Future
import io.vertx.core.json.JsonObject
import com.ztx.erp.runtime.RequestContext
import io.vertx.ext.web.Router
import io.vertx.ext.web.RoutingContext
import java.net.InetAddress

/** 首次初始化必须来自回环连接及回环 Host；任何代理转发头都会使请求失去初始化资格。 */
internal fun allowsLoopbackInitialization(
    remoteHost: String?,
    hostHeader: String?,
    hasForwardedHeaders: Boolean,
): Boolean {
    if (remoteHost.isNullOrBlank() || hostHeader.isNullOrBlank() || hasForwardedHeaders) return false

    val authority = hostHeader.trim().lowercase()
    if (authority.any(Char::isWhitespace) || authority.contains('@') || authority.contains('/') || authority.contains('\\')) {
        return false
    }
    val host = if (authority.startsWith("[")) {
        val closingBracket = authority.indexOf(']')
        if (closingBracket < 0) return false
        val suffix = authority.substring(closingBracket + 1)
        if (suffix.isNotEmpty() && !validPortSuffix(suffix)) return false
        authority.substring(1, closingBracket)
    } else {
        val parts = authority.split(':')
        if (parts.size > 2 || (parts.size == 2 && !validPort(parts[1]))) return false
        parts[0]
    }
    if (host !in setOf("localhost", "127.0.0.1", "::1")) return false

    val normalizedRemoteHost = remoteHost.removePrefix("[").removeSuffix("]")
    return runCatching { InetAddress.getByName(normalizedRemoteHost).isLoopbackAddress }.getOrDefault(false)
}

private fun validPortSuffix(value: String): Boolean =
    value.startsWith(':') && validPort(value.drop(1))

private fun validPort(value: String): Boolean =
    value.matches(Regex("[0-9]{1,5}")) && value.toIntOrNull()?.let { it in 1..65535 } == true

internal class PlatformAuthRoutes(
    private val service: PlatformAuthService,
    private val secureCookies: Boolean,
) {
    fun authenticateDocumentRequest(context: RoutingContext): Future<RequestContext?> {
        val token = sessionToken(context) ?: return Future.succeededFuture(null)
        return service.authenticate(token).map { admin ->
            admin?.let {
                RequestContext.platform(
                    it.id,
                    context.get<String>("ztx.requestId") ?: java.util.UUID.randomUUID().toString(),
                )
            }
        }
    }

    fun register(router: Router) {
        router.get("/api/v1/platform/auth/status").handler(::status)
        router.post("/api/v1/platform/auth/initialize").handler(::initialize)
        router.post("/api/v1/platform/auth/login").handler(::login)
        router.post("/api/v1/platform/auth/logout").handler(::logout)
        router.get("/api/v1/platform/auth/me").handler(::me)
        router.post("/api/v1/platform/auth/password").handler(::changePassword)
        router.post("/api/v1/platform/auth/mfa/enroll").handler(::enrollMfa)
        router.post("/api/v1/platform/auth/mfa/enable").handler(::enableMfa)
        router.get("/api/v1/platform/audit").handler(::audit)
        router.get("/api/v1/platform/operations/status").handler(::operationsStatus)
    }

    private fun status(context: RoutingContext) {
        service.initializationStatus().compose { initialized ->
            service.mfaEnabled().map { mfaEnabled -> initialized to mfaEnabled }
        }.onSuccess { (initialized, mfaEnabled) ->
            context.response()
                .putHeader("cache-control", "no-store")
                .putHeader("content-type", "application/json")
                .end(
                    JsonObject()
                        .put("initialized", initialized)
                        .put("canInitialize", !initialized && isLoopbackInitializationRequest(context))
                        .put("mfaEnabled", mfaEnabled)
                        .encode(),
                )
        }.onFailure { fail(context, it, 503) }
    }

    private fun initialize(context: RoutingContext) {
        if (!isLoopbackInitializationRequest(context)) {
            fail(context, IllegalArgumentException("首次初始化仅允许从服务器本机或 SSH 本地端口转发访问"), 403)
            return
        }
        val body = context.body().asJsonObject() ?: JsonObject()
        service.initialize(
            body.getString("username", "").trim(),
            body.getString("password", ""),
            sourceIp(context),
            context.request().getHeader("user-agent"),
        ).onSuccess { result ->
            context.response()
                .setStatusCode(201)
                .putHeader("set-cookie", sessionCookie(result.sessionToken))
                .putHeader("cache-control", "no-store")
                .putHeader("content-type", "application/json")
                .end(adminJson(result.admin).encode())
        }.onFailure { failure ->
            val status = when {
                failure.message?.contains("已初始化") == true -> 409
                failure is IllegalArgumentException -> 400
                else -> 503
            }
            fail(context, failure, status)
        }
    }

    private fun login(context: RoutingContext) {
        val body = context.body().asJsonObject() ?: JsonObject()
        service.login(
            body.getString("username", ""),
            body.getString("password", ""),
            body.getString("totp"),
            sourceIp(context),
            context.request().getHeader("user-agent"),
        ).onSuccess { result ->
            context.response()
                .putHeader("set-cookie", sessionCookie(result.sessionToken))
                .putHeader("cache-control", "no-store")
                .putHeader("content-type", "application/json")
                .end(adminJson(result.admin).encode())
        }.onFailure { failure ->
            val status = when (failure) {
                is PlatformLoginLockedException -> 429
                is PlatformAuthenticationException -> 401
                is IllegalArgumentException -> 400
                else -> 503
            }
            fail(context, failure, status)
        }
    }

    private fun logout(context: RoutingContext) {
        val token = sessionToken(context)
        if (token == null) {
            context.response()
                .putHeader("set-cookie", clearSessionCookie())
                .setStatusCode(204)
                .end()
            return
        }
        service.logout(token, sourceIp(context)).onSuccess {
            context.response()
                .putHeader("set-cookie", clearSessionCookie())
                .setStatusCode(204)
                .end()
        }.onFailure { fail(context, it, 503) }
    }

    private fun me(context: RoutingContext) = withAdmin(context) { admin ->
        context.response()
            .putHeader("cache-control", "no-store")
            .putHeader("content-type", "application/json")
            .end(adminJson(admin).encode())
    }

    private fun changePassword(context: RoutingContext) = withAdmin(context) { admin ->
        val body = context.body().asJsonObject() ?: JsonObject()
        val token = sessionToken(context)
        if (token == null) {
            fail(context, IllegalStateException("平台会话已失效"), 401)
            return@withAdmin
        }
        service.changePassword(
            admin,
            body.getString("oldPassword", ""),
            body.getString("newPassword", ""),
            token,
            sourceIp(context),
        ).onSuccess {
            context.response().setStatusCode(204).end()
        }.onFailure { failure ->
            val status = when (failure) {
                is PlatformSessionExpiredException -> 401
                is IllegalArgumentException -> 400
                else -> 409
            }
            fail(context, failure, status)
        }
    }

    private fun enrollMfa(context: RoutingContext) = withAdmin(context) { admin ->
        service.enrollMfa(admin).onSuccess { enrollment ->
            context.response()
                .putHeader("cache-control", "no-store")
                .putHeader("content-type", "application/json")
                .end(
                    JsonObject()
                        .put("secret", enrollment.secret)
                        .put("otpauthUri", enrollment.otpauthUri)
                        .encode(),
                )
        }.onFailure { fail(context, it, 400) }
    }

    private fun enableMfa(context: RoutingContext) = withAdmin(context) { admin ->
        val body = context.body().asJsonObject() ?: JsonObject()
        service.enableMfa(admin, body.getString("code", ""), sourceIp(context))
            .onSuccess { context.response().setStatusCode(204).end() }
            .onFailure { fail(context, it, 400) }
    }

    private fun audit(context: RoutingContext) = withAdmin(context) {
        service.recentAuditEvents().onSuccess { events ->
            context.response()
                .putHeader("cache-control", "no-store")
                .putHeader("content-type", "application/json")
                .end(events.encode())
        }.onFailure { fail(context, it, 503) }
    }

    private fun operationsStatus(context: RoutingContext) = withAdmin(context) {
        service.workerInstances().onSuccess { workers ->
            context.response()
                .putHeader("cache-control", "no-store")
                .putHeader("content-type", "application/json")
                .end(JsonObject().put("workers", workers).encode())
        }.onFailure { fail(context, it, 503) }
    }

    private fun withAdmin(context: RoutingContext, action: (PlatformAdmin) -> Unit) {
        val token = sessionToken(context)
        if (token == null) {
            fail(context, IllegalStateException("平台登录已失效"), 401)
            return
        }
        service.authenticate(token).onSuccess { admin ->
            if (admin == null) fail(context, IllegalStateException("平台登录已失效"), 401)
            else action(admin)
        }.onFailure { fail(context, it, 503) }
    }

    private fun isLoopbackInitializationRequest(context: RoutingContext): Boolean =
        allowsLoopbackInitialization(
            remoteHost = context.request().remoteAddress()?.host(),
            hostHeader = context.request().getHeader("host"),
            hasForwardedHeaders = listOf(
                "forwarded",
                "x-forwarded-for",
                "x-forwarded-host",
                "x-forwarded-proto",
                "x-forwarded-port",
                "x-real-ip",
            ).any { context.request().getHeader(it) != null },
        )

    private fun sessionToken(context: RoutingContext): String? =
        context.request().getHeader("cookie")
            ?.split(';')
            ?.firstNotNullOfOrNull { part ->
                val separator = part.indexOf('=')
                if (separator <= 0 || part.substring(0, separator).trim() != SESSION_COOKIE) null
                else part.substring(separator + 1).trim().takeIf { it.isNotBlank() }
            }

    private fun sourceIp(context: RoutingContext): String? =
        context.request().remoteAddress()?.host()
            ?.takeIf { it.matches(Regex("[0-9a-fA-F:.]+")) }

    private fun sessionCookie(token: String): String =
        "$SESSION_COOKIE=$token; Path=$SESSION_PATH; Max-Age=28800; HttpOnly; SameSite=Strict" +
            if (secureCookies) "; Secure" else ""

    private fun clearSessionCookie(): String =
        "$SESSION_COOKIE=; Path=$SESSION_PATH; Max-Age=0; HttpOnly; SameSite=Strict" +
            if (secureCookies) "; Secure" else ""

    private fun adminJson(admin: PlatformAdmin): JsonObject =
        JsonObject()
            .put("id", admin.id.toString())
            .put("username", admin.username)
            .put("mfaEnabled", admin.mfaEnabled)

    private fun fail(context: RoutingContext, failure: Throwable, status: Int) {
        if (context.response().ended()) return
        val serverFailure = status >= 500
        val code = when (status) {
            401 -> "PLATFORM_AUTH_REQUIRED"
            403 -> "PLATFORM_INITIALIZATION_FORBIDDEN"
            409 -> "PLATFORM_AUTH_CONFLICT"
            429 -> "PLATFORM_LOGIN_RATE_LIMITED"
            503 -> "PLATFORM_AUTH_UNAVAILABLE"
            else -> "PLATFORM_AUTH_REJECTED"
        }
        val message = if (serverFailure) "认证服务暂不可用，请稍后重试"
        else failure.message ?: "认证请求被拒绝"
        com.ztx.erp.runtime.writeApiError(
            context,
            status,
            code,
            message,
            failure = if (serverFailure) failure else null,
        )
    }

    private companion object {
        const val SESSION_COOKIE = "ztx_platform_session"
        const val SESSION_PATH = "/api/v1/platform"
    }
}
