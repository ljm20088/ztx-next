package com.ztx.erp.runtime

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.util.UUID

class RequestContextTest {
    private val tenantId = UUID.fromString("00000000-0000-4000-8000-000000000001")
    private val userId = UUID.fromString("00000000-0000-4000-8000-000000000002")

    // 场景：租户会话应将数据库验证的角色带入可信请求上下文。
    @Test
    fun `租户管理员和普通用户角色应准确映射`() {
        // Given：租户会话分别持有两种受支持的角色。
        val admin = RequestContext.tenant(tenantId, userId, "TENANT_ADMIN")
        val user = RequestContext.tenant(tenantId, userId, "TENANT_USER")

        // When：读取上下文中的可信主体角色。
        val roles = listOf(admin.principalRole, user.principalRole)

        // Then：角色应与会话记录一致，且请求保持租户作用域。
        assertEquals(listOf(RequestPrincipalRole.TENANT_ADMIN, RequestPrincipalRole.TENANT_USER), roles)
        assertEquals(DocumentScope.TENANT, admin.scope)
        assertEquals(tenantId, user.tenantId)
    }

    // 场景：数据库中的未知租户角色不能被降级或默认授予权限。
    @Test
    fun `未知租户角色应拒绝创建请求上下文`() {
        // Given：会话记录包含不受支持的角色值。
        val unknownRole = "TENANT_SUPERUSER"

        // When：尝试从会话角色构造请求上下文。
        val failure = assertThrows(IllegalArgumentException::class.java) {
            RequestContext.tenant(tenantId, userId, unknownRole)
        }

        // Then：拒绝未知角色，不生成默认身份。
        assertEquals("未知租户角色：$unknownRole", failure.message)
    }

    // 场景：平台管理员身份不能被伪装成租户主体。
    @Test
    fun `平台角色不能用于租户作用域上下文`() {
        // Given：请求同时声明租户作用域和平台管理员角色。
        // When：尝试构造不匹配的身份上下文。
        val failure = assertThrows(IllegalArgumentException::class.java) {
            RequestContext(
                tenantId,
                userId,
                "request",
                DocumentScope.TENANT,
                RequestPrincipalRole.PLATFORM_ADMIN,
            )
        }

        // Then：上下文初始化应拒绝作用域与角色不匹配。
        assertEquals("RequestContext 的角色与 scope 不匹配", failure.message)
    }

    // 场景：平台认证上下文应显式携带平台管理员角色。
    @Test
    fun `平台认证上下文应绑定平台管理员角色`() {
        // Given：平台认证层提供已验证的平台管理员 ID。
        val context = RequestContext.platform(userId)

        // When：读取身份作用域和角色。
        val scope = context.scope
        val role = context.principalRole

        // Then：平台上下文不得带租户身份，并且角色明确为平台管理员。
        assertEquals(DocumentScope.PLATFORM, scope)
        assertEquals(RequestPrincipalRole.PLATFORM_ADMIN, role)
        assertEquals(null, context.tenantId)
    }
}
