package com.ztx.erp

import com.ztx.erp.runtime.DocumentScope
import com.ztx.erp.runtime.RequestContext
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
}
