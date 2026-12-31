package com.ztx.erp

import com.ztx.erp.runtime.DocumentScope
import com.ztx.erp.runtime.RequestContext
import com.ztx.erp.runtime.RequestPrincipalRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.util.UUID

class RequestContextTest {
    // 场景：平台请求上下文不包含企业租户身份。
    @Test
    fun platformContextHasNoTenantIdentity() {
        // Given：一个已通过平台会话认证的平台管理员 ID。
        val adminId = UUID.randomUUID()

        // When：由认证层创建平台请求上下文。
        val context = RequestContext.platform(adminId)

        // Then：上下文只携带平台管理员身份，不伪造 tenantId。
        assertEquals(DocumentScope.PLATFORM, context.scope)
        assertNull(context.tenantId)
        assertEquals(adminId, context.userId)
    }

    // 场景：企业请求上下文必须绑定可信租户身份。
    @Test
    fun tenantContextRequiresTenantIdentity() {
        // Given：平台作用域与企业租户 ID 不应同时出现。
        val tenantId = UUID.randomUUID()
        val userId = UUID.randomUUID()

        // When：尝试用不匹配的身份字段构造上下文。
        // Then：构造阶段立即拒绝不一致的 scope 与 tenantId。
        assertThrows(IllegalArgumentException::class.java) {
            RequestContext(tenantId, userId, "request", DocumentScope.PLATFORM)
        }
        assertThrows(IllegalArgumentException::class.java) {
            RequestContext(null, userId, "request", DocumentScope.TENANT)
        }
    }
    // 场景：租户会话应将数据库验证的角色带入可信请求上下文。
    @Test
    fun tenantSessionRoleIsPropagatedToRequestContext() {
        // Given：租户会话分别持有两种受支持的角色。
        val tenantId = UUID.randomUUID()
        val userId = UUID.randomUUID()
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
    fun unknownTenantRoleIsRejected() {
        // Given：会话记录包含不受支持的角色值。
        val tenantId = UUID.randomUUID()
        val userId = UUID.randomUUID()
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
    fun tenantContextRejectsPlatformPrincipalRole() {
        // Given：请求同时声明租户作用域和平台管理员角色。
        val tenantId = UUID.randomUUID()
        val userId = UUID.randomUUID()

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
    fun platformContextCarriesPlatformAdminRole() {
        // Given：平台认证层提供已验证的平台管理员 ID。
        val adminId = UUID.randomUUID()

        // When：由认证层创建平台请求上下文。
        val context = RequestContext.platform(adminId)

        // Then：平台上下文不得带租户身份，并明确标记平台管理员角色。
        assertEquals(RequestPrincipalRole.PLATFORM_ADMIN, context.principalRole)
        assertNull(context.tenantId)
    }

}
