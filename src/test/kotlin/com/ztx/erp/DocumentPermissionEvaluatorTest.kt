package com.ztx.erp

import com.ztx.erp.runtime.DocumentOperation
import com.ztx.erp.runtime.DocumentDefinition
import com.ztx.erp.runtime.FieldDefinition
import com.ztx.erp.runtime.FieldType
import com.ztx.erp.runtime.PermissionEffect
import com.ztx.erp.runtime.PermissionResource
import com.ztx.erp.runtime.PermissionRule
import com.ztx.erp.runtime.RequestPrincipalRole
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

    // 场景：Quick Entry 的入口可见性必须由目标 DocType 的创建权限决定。
    @Test
    fun quickEntryVisibilityUsesDocumentCreatePermission() {
        // Given：普通租户用户默认没有创建权限，目标 DocType 可显式授权或拒绝。
        val context = RequestContext.tenant(tenantId, userId, "TENANT_USER")
        val base = DocumentDefinition(
            doctype = "Supplier",
            name = "Supplier",
            version = 1,
            table = "md.supplier",
            fields = listOf(FieldDefinition("supplier_name", "供应商名称", FieldType.TEXT)),
            children = emptyList(),
            listFields = emptyList(),
        )
        val allowed = base.copy(permissions = listOf(
            PermissionRule(
                RequestPrincipalRole.TENANT_USER,
                PermissionResource.DOCUMENT,
                DocumentOperation.CREATE,
                PermissionEffect.ALLOW,
            ),
        ))
        val denied = base.copy(permissions = listOf(
            PermissionRule(
                RequestPrincipalRole.TENANT_USER,
                PermissionResource.DOCUMENT,
                DocumentOperation.CREATE,
                PermissionEffect.DENY,
            ),
        ))

        // When：分别读取目标档案的创建权限。
        // Then：默认拒绝，显式允许后显示入口，显式拒绝优先于允许。
        assertEquals(false, DocumentPermissionEvaluator.canCreate(context, DocumentScope.TENANT, base))
        assertEquals(true, DocumentPermissionEvaluator.canCreate(context, DocumentScope.TENANT, allowed))
        assertEquals(false, DocumentPermissionEvaluator.canCreate(context, DocumentScope.TENANT, denied))
    }

    // 场景：Quick Entry 的字段可编辑性应按 CREATE 操作而不是 UPDATE 操作计算。
    @Test
    fun quickEntryFieldPermissionUsesCreateOperation() {
        // Given：普通租户用户获得 DocType 创建权限，但 supplier_name 被单独禁止写入。
        val context = RequestContext.tenant(tenantId, userId, "TENANT_USER")
        val definition = DocumentDefinition(
            doctype = "Supplier",
            name = "Supplier",
            version = 1,
            table = "md.supplier",
            fields = listOf(FieldDefinition("supplier_name", "供应商名称", FieldType.TEXT)),
            children = emptyList(),
            listFields = emptyList(),
            permissions = listOf(
                PermissionRule(
                    RequestPrincipalRole.TENANT_USER,
                    PermissionResource.DOCUMENT,
                    DocumentOperation.CREATE,
                    PermissionEffect.ALLOW,
                ),
                PermissionRule(
                    RequestPrincipalRole.TENANT_USER,
                    PermissionResource.FIELD,
                    DocumentOperation.WRITE_FIELD,
                    PermissionEffect.DENY,
                    "supplier_name",
                ),
            ),
        )

        // When：检查创建操作下的字段写权限。
        // Then：该字段不得出现在快速创建表单中。
        assertEquals(
            false,
            DocumentPermissionEvaluator.canWriteField(
                context,
                DocumentScope.TENANT,
                definition,
                "supplier_name",
                DocumentOperation.CREATE,
            ),
        )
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
