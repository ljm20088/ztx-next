package com.ztx.erp.runtime

enum class DocumentOperation {
    READ,
    LIST,
    READ_FIELD,
    WRITE_FIELD,
    CREATE,
    UPDATE,
    DELETE,
    EXECUTE_ACTION,
    MANAGE_NUMBER_RULES,
}

enum class PermissionResource {
    DOCUMENT,
    FIELD,
    ACTION,
}

enum class PermissionEffect {
    ALLOW,
    DENY,
}

data class PermissionRule(
    val role: RequestPrincipalRole,
    val resource: PermissionResource,
    val operation: DocumentOperation,
    val effect: PermissionEffect,
    val name: String? = null,
)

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
        definition: DocumentDefinition? = null,
        name: String? = null,
    ) {
        if (context.scope != expectedScope) {
            deny("请求身份与 Document Runtime 作用域不匹配", "RUNTIME_SCOPE_MISMATCH")
        }

        val resource = when (operation) {
            DocumentOperation.READ_FIELD, DocumentOperation.WRITE_FIELD -> PermissionResource.FIELD
            DocumentOperation.EXECUTE_ACTION -> PermissionResource.ACTION
            else -> PermissionResource.DOCUMENT
        }
        val matchingRules = definition?.permissions.orEmpty().filter { rule ->
            rule.role == context.principalRole &&
                rule.resource == resource &&
                rule.operation == operation &&
                (rule.name == name || rule.name == "*")
        }
        if (matchingRules.any { it.effect == PermissionEffect.DENY }) {
            deny("Metadata 权限规则拒绝此操作", "PERMISSION_DENIED")
        }

        val explicitAllow = matchingRules.any { it.effect == PermissionEffect.ALLOW }
        val defaultAllowed = when (context.principalRole) {
            RequestPrincipalRole.SYSTEM -> true
            RequestPrincipalRole.PLATFORM_ADMIN -> expectedScope == DocumentScope.PLATFORM
            RequestPrincipalRole.TENANT_ADMIN -> expectedScope == DocumentScope.TENANT
            RequestPrincipalRole.TENANT_USER ->
                expectedScope == DocumentScope.TENANT && operation in tenantUserReadOperations
        }
        if (!explicitAllow && !defaultAllowed) {
            deny("当前角色无权执行此操作", "PERMISSION_DENIED")
        }
    }

    fun requireFieldWrite(
        context: RequestContext,
        expectedScope: DocumentScope,
        definition: DocumentDefinition,
        fieldPath: String,
        documentOperation: DocumentOperation,
    ) {
        require(context, expectedScope, documentOperation, definition)
        val denied = definition.permissions.any { rule ->
            rule.role == context.principalRole &&
                rule.resource == PermissionResource.FIELD &&
                rule.operation == DocumentOperation.WRITE_FIELD &&
                (rule.name == fieldPath || rule.name == "*") &&
                rule.effect == PermissionEffect.DENY
        }
        if (denied) {
            deny("Metadata 权限规则拒绝写入字段", "PERMISSION_DENIED")
        }
    }

    fun canReadField(
        context: RequestContext,
        expectedScope: DocumentScope,
        definition: DocumentDefinition,
        fieldPath: String,
    ): Boolean =
        try {
            require(context, expectedScope, DocumentOperation.READ_FIELD, definition, fieldPath)
            true
        } catch (failure: DocumentValidationException) {
            if (failure.code == "PERMISSION_DENIED") false else throw failure
        }

    fun canWriteField(
        context: RequestContext,
        expectedScope: DocumentScope,
        definition: DocumentDefinition,
        fieldPath: String,
        documentOperation: DocumentOperation = DocumentOperation.UPDATE,
    ): Boolean =
        try {
            requireFieldWrite(context, expectedScope, definition, fieldPath, documentOperation)
            true
        } catch (failure: DocumentValidationException) {
            if (failure.code == "PERMISSION_DENIED") false else throw failure
        }

    fun canCreate(
        context: RequestContext,
        expectedScope: DocumentScope,
        definition: DocumentDefinition,
    ): Boolean =
        try {
            require(context, expectedScope, DocumentOperation.CREATE, definition)
            true
        } catch (failure: DocumentValidationException) {
            if (failure.code == "PERMISSION_DENIED") false else throw failure
        }

    fun canExecuteAction(
        context: RequestContext,
        expectedScope: DocumentScope,
        definition: DocumentDefinition,
        action: String,
    ): Boolean =
        try {
            require(context, expectedScope, DocumentOperation.EXECUTE_ACTION, definition, action)
            true
        } catch (failure: DocumentValidationException) {
            if (failure.code == "PERMISSION_DENIED") false else throw failure
        }

    private fun deny(message: String, code: String): Nothing =
        throw DocumentValidationException(message, "permission", code)
}
