package com.ztx.erp.runtime

/**
 * Runtime 统一的粗粒度操作分类。
 *
 * 字段级规则和 Metadata 显式授权在此基础矩阵上收敛；租户数据范围由独立数据库保证。
 */
internal enum class DocumentOperation {
    READ,
    LIST,
    READ_FIELD,
    CREATE,
    UPDATE,
    DELETE,
    EXECUTE_ACTION,
    MANAGE_NUMBER_RULES,
}

internal object DocumentPermissionEvaluator {
    private val tenantUserReadOperations = setOf(
        DocumentOperation.READ,
        DocumentOperation.LIST,
        DocumentOperation.READ_FIELD,
    )

    fun require(
        context: RequestContext,
        expectedScope: DocumentScope,
        operation: DocumentOperation,
    ) {
        if (context.scope != expectedScope) {
            deny("请求身份与 Document Runtime 作用域不匹配", "RUNTIME_SCOPE_MISMATCH")
        }

        val allowed = when (context.principalRole) {
            RequestPrincipalRole.SYSTEM -> true
            RequestPrincipalRole.PLATFORM_ADMIN -> expectedScope == DocumentScope.PLATFORM
            RequestPrincipalRole.TENANT_ADMIN -> expectedScope == DocumentScope.TENANT
            RequestPrincipalRole.TENANT_USER ->
                expectedScope == DocumentScope.TENANT && operation in tenantUserReadOperations
        }
        if (!allowed) {
            deny("当前角色无权执行此操作", "PERMISSION_DENIED")
        }
    }

    private fun deny(message: String, code: String): Nothing =
        throw DocumentValidationException(message, "permission", code)
}
