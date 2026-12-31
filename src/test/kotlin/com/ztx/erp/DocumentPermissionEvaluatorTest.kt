package com.ztx.erp

import com.ztx.erp.runtime.DocumentOperation
import com.ztx.erp.runtime.DocumentPermissionEvaluator
import com.ztx.erp.runtime.DocumentScope
import com.ztx.erp.runtime.DocumentValidationException
import com.ztx.erp.runtime.RequestContext
import org.junit.jupiter.api.Assertions.assertDoesNotThrow
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.util.UUID

class DocumentPermissionEvaluatorTest {
    private val tenantId = UUID.fromString("00000000-0000-4000-8000-000000000001")
    private val userId = UUID.fromString("00000000-0000-4000-8000-000000000002")

    // 场景：租户管理员拥有当前租户 Runtime 的全部基础操作权限。
    @Test
    fun tenantAdminCanPerformEveryTenantOperation() {
        // Given：创建由认证上下文明确标记的租户管理员身份。
        val context = RequestContext.tenant(tenantId, userId, "TENANT_ADMIN")

        // When：逐项检查租户 Runtime 的操作权限。
        // Then：基础操作均应允许。
        DocumentOperation.values().forEach { operation ->
            assertDoesNotThrow {
                DocumentPermissionEvaluator.require(context, DocumentScope.TENANT, operation)
            }
        }
    }

    // 场景：普通租户用户默认只拥有只读权限。
    @Test
    fun tenantUserCanOnlyReadTenantDocuments() {
        // Given：创建由认证上下文明确标记的普通租户用户身份。
        val context = RequestContext.tenant(tenantId, userId, "TENANT_USER")
        val readable = setOf(DocumentOperation.READ, DocumentOperation.LIST, DocumentOperation.READ_FIELD)
        val denied = DocumentOperation.values().filterNot { it in readable }

        // When：分别检查读取操作与写入、动作和配置操作。
        // Then：读取操作允许，其余操作必须以权限错误拒绝。
        readable.forEach { operation ->
            assertDoesNotThrow {
                DocumentPermissionEvaluator.require(context, DocumentScope.TENANT, operation)
            }
        }
        denied.forEach { operation ->
            val failure = assertThrows(DocumentValidationException::class.java) {
                DocumentPermissionEvaluator.require(context, DocumentScope.TENANT, operation)
            }
            assertEquals("PERMISSION_DENIED", failure.code)
        }
    }

    // 场景：租户身份不能跨越 Runtime 作用域访问平台数据。
    @Test
    fun tenantIdentityCannotAccessPlatformRuntime() {
        // Given：创建已认证的租户管理员身份。
        val context = RequestContext.tenant(tenantId, userId, "TENANT_ADMIN")

        // When：尝试对平台 Runtime 执行读取。
        val failure = assertThrows(DocumentValidationException::class.java) {
            DocumentPermissionEvaluator.require(context, DocumentScope.PLATFORM, DocumentOperation.READ)
        }

        // Then：在检查角色权限前拒绝作用域不匹配。
        assertEquals("RUNTIME_SCOPE_MISMATCH", failure.code)
    }

    // 场景：平台管理员只能在平台 Runtime 中执行操作。
    @Test
    fun platformAdminCanPerformPlatformOperations() {
        // Given：创建平台认证层签发的平台管理员上下文。
        val context = RequestContext.platform(userId)

        // When：逐项检查平台 Runtime 的操作权限。
        // Then：平台操作全部允许。
        DocumentOperation.values().forEach { operation ->
            assertDoesNotThrow {
                DocumentPermissionEvaluator.require(context, DocumentScope.PLATFORM, operation)
            }
        }
    }
}
