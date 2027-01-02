package com.ztx.erp.auth

import io.vertx.ext.web.RoutingContext

internal interface AuthFailure {
    val statusCode: Int
    val errorCode: String
    val publicMessage: String
}

internal class PlatformAuthenticationException :
    RuntimeException("账号、密码或动态验证码不正确"),
    AuthFailure {
    override val statusCode = 401
    override val errorCode = "PLATFORM_AUTH_INVALID"
    override val publicMessage = "账号、密码或动态验证码不正确"
}

internal class PlatformSessionExpiredException :
    RuntimeException("平台会话已失效，请重新登录"),
    AuthFailure {
    override val statusCode = 401
    override val errorCode = "PLATFORM_AUTH_REQUIRED"
    override val publicMessage = "平台会话已失效，请重新登录"
}

internal class PlatformLoginLockedException :
    RuntimeException("登录尝试次数过多，请 15 分钟后重试"),
    AuthFailure {
    override val statusCode = 429
    override val errorCode = "PLATFORM_LOGIN_RATE_LIMITED"
    override val publicMessage = "登录尝试次数过多，请 15 分钟后重试"
}

internal class PlatformAlreadyInitializedException :
    RuntimeException("平台管理员已初始化"),
    AuthFailure {
    override val statusCode = 409
    override val errorCode = "PLATFORM_AUTH_CONFLICT"
    override val publicMessage = "平台管理员已初始化"
}

internal class PlatformInitializationForbiddenException :
    RuntimeException("首次初始化仅允许从服务器本机或 SSH 本地端口转发访问"),
    AuthFailure {
    override val statusCode = 403
    override val errorCode = "PLATFORM_INITIALIZATION_FORBIDDEN"
    override val publicMessage = "首次初始化仅允许从服务器本机或 SSH 本地端口转发访问"
}

internal class TenantAuthenticationException :
    RuntimeException("企业编码、用户名或密码不正确"),
    AuthFailure {
    override val statusCode = 401
    override val errorCode = "TENANT_AUTH_INVALID"
    override val publicMessage = "企业编码、用户名或密码不正确"
}

internal class TenantSessionRequiredException :
    RuntimeException("企业登录已失效，请重新登录"),
    AuthFailure {
    override val statusCode = 401
    override val errorCode = "TENANT_AUTH_REQUIRED"
    override val publicMessage = "企业登录已失效，请重新登录"
}

internal class TenantSessionExpiredException :
    RuntimeException("企业登录已失效，请重新登录"),
    AuthFailure {
    override val statusCode = 401
    override val errorCode = "TENANT_AUTH_REQUIRED"
    override val publicMessage = "企业登录已失效，请重新登录"
}

internal class TenantLoginLockedException :
    RuntimeException("登录尝试次数过多，请 15 分钟后重试"),
    AuthFailure {
    override val statusCode = 429
    override val errorCode = "TENANT_LOGIN_RATE_LIMITED"
    override val publicMessage = "登录尝试次数过多，请 15 分钟后重试"
}

internal class TenantDatabasePoolLimitException :
    RuntimeException("租户数据库连接池已达到并发上限，请稍后重试"),
    AuthFailure {
    override val statusCode = 503
    override val errorCode = "TENANT_AUTH_UNAVAILABLE"
    override val publicMessage = "企业认证服务暂不可用，请稍后重试"
}

internal class AuthCryptoCapacityException :
    RuntimeException("认证计算资源繁忙，请稍后重试"),
    AuthFailure {
    override val statusCode = 503
    override val errorCode = "AUTH_CRYPTO_BUSY"
    override val publicMessage = "认证服务繁忙，请稍后重试"
}

internal fun writeAuthFailure(
    context: RoutingContext,
    failure: Throwable,
    fallbackStatus: Int = 503,
    fallbackCode: String = "AUTH_UNAVAILABLE",
    fallbackMessage: String = "认证服务暂不可用，请稍后重试",
) {
    if (context.response().ended()) return
    val typed = generateSequence(failure) { it.cause }
        .mapNotNull { it as? AuthFailure }
        .firstOrNull()
    val status = typed?.statusCode ?: fallbackStatus
    val code = typed?.errorCode ?: fallbackCode
    val message = if (status >= 500) {
        fallbackMessage
    } else {
        typed?.publicMessage ?: failure.message ?: fallbackMessage
    }
    com.ztx.erp.runtime.writeApiError(
        context,
        status,
        code,
        message,
        failure = if (status >= 500) failure else null,
    )
}
