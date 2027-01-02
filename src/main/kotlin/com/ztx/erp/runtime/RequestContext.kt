package com.ztx.erp.runtime

import java.util.UUID

enum class RequestPrincipalRole {
    SYSTEM,
    PLATFORM_ADMIN,
    TENANT_ADMIN,
    TENANT_USER;

    companion object {
        fun tenant(role: String): RequestPrincipalRole =
            when (role) {
                "TENANT_ADMIN" -> TENANT_ADMIN
                "TENANT_USER" -> TENANT_USER
                else -> throw IllegalArgumentException("未知租户角色：$role")
            }
    }
}

/**
 * 单次 Document 请求的可信执行上下文。
 *
 * TENANT 请求由租户认证层注入 tenantId/userId，数据隔离由独立租户数据库连接保证。
 * PLATFORM 请求由平台管理员会话注入 userId，不属于任何企业租户。
 * scope、tenantId 与 userId 均不得从请求 Body、Query 或普通 Header 直接信任。
 */
data class RequestContext(
    val tenantId: UUID?,
    val userId: UUID,
    val requestId: String,
    val scope: DocumentScope = DocumentScope.TENANT,
    val principalRole: RequestPrincipalRole = RequestPrincipalRole.SYSTEM,
) {
    init {
        require((scope == DocumentScope.TENANT) == (tenantId != null)) {
            "RequestContext 的 scope 与 tenantId 不匹配"
        }
        require(
            when (scope) {
                DocumentScope.PLATFORM -> principalRole in setOf(
                    RequestPrincipalRole.SYSTEM,
                    RequestPrincipalRole.PLATFORM_ADMIN,
                )
                DocumentScope.TENANT -> principalRole in setOf(
                    RequestPrincipalRole.SYSTEM,
                    RequestPrincipalRole.TENANT_ADMIN,
                    RequestPrincipalRole.TENANT_USER,
                )
            },
        ) {
            "RequestContext 的角色与 scope 不匹配"
        }
    }

    companion object {
        private val prototypeTenantId = UUID.fromString("00000000-0000-0000-0000-000000000001")
        private val prototypeSystemUserId = UUID.fromString("00000000-0000-0000-0000-000000000002")

        /**
         * 仅供当前无认证原型环境使用。正式环境必须由认证/租户中间件构造上下文。
         */
        fun prototype(requestId: String = UUID.randomUUID().toString()): RequestContext =
            RequestContext(prototypeTenantId, prototypeSystemUserId, requestId)

        fun tenant(
            tenantId: UUID,
            userId: UUID,
            role: String,
            requestId: String = UUID.randomUUID().toString(),
        ): RequestContext = RequestContext(
            tenantId = tenantId,
            userId = userId,
            requestId = requestId,
            principalRole = RequestPrincipalRole.tenant(role),
        )

        fun platform(
            platformAdminId: UUID,
            requestId: String = UUID.randomUUID().toString(),
        ): RequestContext = RequestContext(
            tenantId = null,
            userId = platformAdminId,
            requestId = requestId,
            scope = DocumentScope.PLATFORM,
            principalRole = RequestPrincipalRole.PLATFORM_ADMIN,
        )
    }
}
