package com.ztx.erp

import com.ztx.erp.runtime.DocumentOperation
import com.ztx.erp.runtime.DocumentPermissionEvaluator
import com.ztx.erp.runtime.DocumentScope
import com.ztx.erp.runtime.DocumentValidationException
import com.ztx.erp.runtime.MetadataException
import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.RequestContext
import io.vertx.core.json.JsonObject
import org.junit.jupiter.api.Assertions.assertDoesNotThrow
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.util.UUID

class MetadataPermissionTest {
    private val tenantId = UUID.fromString("00000000-0000-4000-8000-000000000001")
    private val userId = UUID.fromString("00000000-0000-4000-8000-000000000002")

    private fun metadata(rules: String): MetadataRegistry =
        MetadataRegistry.from(
            JsonObject(
                """
                {
                  "doctype": "Permission Sample",
                  "table": "test.permission_sample",
                  "fields": [
                    { "name": "title", "type": "Text" }
                  ],
                  "permissions": {
                    "rules": $rules
                  }
                }
                """.trimIndent(),
            ),
        )

    // 场景：Metadata 权限规则应被解析为强类型声明。
    @Test
    fun metadataParsesDocumentAndFieldPermissionRules() {
        // Given：声明文档创建拒绝与字段读取拒绝规则。
        val registry = metadata(
            """
            [
              { "role": "TENANT_USER", "resource": "DOCUMENT", "operation": "CREATE", "effect": "DENY" },
              { "role": "TENANT_USER", "resource": "FIELD", "name": "title", "operation": "READ_FIELD", "effect": "DENY" }
            ]
            """.trimIndent(),
        )

        // When：读取解析后的 DocType 权限声明。
        val rules = registry.get("Permission Sample").permissions

        // Then：角色、资源、操作和效果均应准确保留。
        assertEquals(2, rules.size)
        assertEquals("TENANT_USER", rules.first().role.name)
        assertEquals("DOCUMENT", rules.first().resource.name)
        assertEquals("DENY", rules.first().effect.name)
        assertEquals("title", rules.last().name)
    }

    // 场景：同一操作同时出现 ALLOW 和 DENY 时必须以 DENY 为准。
    @Test
    fun denyRuleOverridesExplicitAllow() {
        // Given：同一租户用户的文档创建操作同时声明允许和拒绝。
        val definition = metadata(
            """
            [
              { "role": "TENANT_USER", "resource": "DOCUMENT", "operation": "CREATE", "effect": "ALLOW" },
              { "role": "TENANT_USER", "resource": "DOCUMENT", "operation": "CREATE", "effect": "DENY" }
            ]
            """.trimIndent(),
        ).get("Permission Sample")
        val context = RequestContext.tenant(tenantId, userId, "TENANT_USER")

        // When：检查该用户是否可以创建文档。
        val failure = assertThrows(DocumentValidationException::class.java) {
            DocumentPermissionEvaluator.require(context, DocumentScope.TENANT, DocumentOperation.CREATE, definition)
        }

        // Then：显式 DENY 必须覆盖 ALLOW 和基础矩阵。
        assertEquals("PERMISSION_DENIED", failure.code)
    }

    // 场景：Metadata 显式 ALLOW 可以为普通用户开放指定文档操作。
    @Test
    fun explicitAllowCanGrantSpecificDocumentOperation() {
        // Given：只为普通租户用户开放当前 DocType 的创建操作。
        val definition = metadata(
            """[
              { "role": "TENANT_USER", "resource": "DOCUMENT", "operation": "CREATE", "effect": "ALLOW" }
            ]""",
        ).get("Permission Sample")
        val context = RequestContext.tenant(tenantId, userId, "TENANT_USER")

        // When：检查指定 DocType 的创建权限。
        // Then：没有匹配 DENY 时，显式 ALLOW 生效。
        assertDoesNotThrow {
            DocumentPermissionEvaluator.require(context, DocumentScope.TENANT, DocumentOperation.CREATE, definition)
        }
    }

    // 场景：字段级 DENY 应覆盖普通用户默认的文档读取权限。
    @Test
    fun fieldDenyOverridesDocumentReadPermission() {
        // Given：普通用户可以读取文档，但被明确禁止读取 title 字段。
        val definition = metadata(
            """[
              { "role": "TENANT_USER", "resource": "FIELD", "name": "title", "operation": "READ_FIELD", "effect": "DENY" }
            ]""",
        ).get("Permission Sample")
        val context = RequestContext.tenant(tenantId, userId, "TENANT_USER")

        // When：检查 title 字段的读取权限。
        val failure = assertThrows(DocumentValidationException::class.java) {
            DocumentPermissionEvaluator.require(
                context,
                DocumentScope.TENANT,
                DocumentOperation.READ_FIELD,
                definition,
                "title",
            )
        }

        // Then：字段级 DENY 返回统一权限错误。
        assertEquals("PERMISSION_DENIED", failure.code)
    }

    // 场景：Metadata 不得引用不存在的字段或跨作用域角色。
    @Test
    fun invalidPermissionReferencesAreRejectedAtLoadTime() {
        // Given：权限规则引用未知字段。
        val unknownField = """
            [{ "role": "TENANT_USER", "resource": "FIELD", "name": "missing", "operation": "READ_FIELD", "effect": "DENY" }]
        """

        // When：加载包含错误字段引用的 Metadata。
        val fieldFailure = assertThrows(MetadataException::class.java) {
            metadata(unknownField)
        }

        // Then：Metadata 加载阶段拒绝未知字段。
        assertEquals(true, fieldFailure.message!!.contains("未知字段"))

        // Given：租户 DocType 声明平台管理员权限。
        val platformRole = """
            [{ "role": "PLATFORM_ADMIN", "resource": "DOCUMENT", "operation": "READ", "effect": "ALLOW" }]
        """

        // When：加载作用域与角色不匹配的 Metadata。
        val roleFailure = assertThrows(MetadataException::class.java) {
            metadata(platformRole)
        }

        // Then：Metadata 加载阶段拒绝跨作用域角色。
        assertEquals(true, roleFailure.message!!.contains("作用域不匹配"))
    }
    // 场景：业务动作必须按动作名称匹配 Metadata 授权。
    @Test
    fun explicitActionPermissionAppliesOnlyToNamedAction() {
        // Given：Metadata 只为普通用户开放 approve 动作。
        val definition = metadata(
            """[
              { "role": "TENANT_USER", "resource": "ACTION", "name": "approve", "operation": "EXECUTE_ACTION", "effect": "ALLOW" }
            ]""",
        ).get("Permission Sample")
        val context = RequestContext.tenant(tenantId, userId, "TENANT_USER")

        // When：分别检查已授权动作和未授权动作。
        // Then：approve 可执行，reject 仍默认拒绝。
        assertDoesNotThrow {
            DocumentPermissionEvaluator.require(
                context,
                DocumentScope.TENANT,
                DocumentOperation.EXECUTE_ACTION,
                definition,
                "approve",
            )
        }
        val failure = assertThrows(DocumentValidationException::class.java) {
            DocumentPermissionEvaluator.require(
                context,
                DocumentScope.TENANT,
                DocumentOperation.EXECUTE_ACTION,
                definition,
                "reject",
            )
        }
        assertEquals("PERMISSION_DENIED", failure.code)
    }

    // 场景：Metadata API 只向当前主体暴露可读字段，并标记不可写字段。
    @Test
    fun metadataProjectionHidesDeniedFieldsAndMarksReadOnlyFields() {
        // Given：普通用户被禁止读取 secret 字段，且默认没有文档更新权限。
        val registry = MetadataRegistry.from(
            JsonObject(
                """
                {
                  "doctype": "Permission Projection",
                  "table": "test.permission_projection",
                  "fields": [
                    { "name": "title", "type": "Text" },
                    { "name": "secret", "type": "Text" }
                  ],
                  "permissions": {
                    "rules": [
                      { "role": "TENANT_USER", "resource": "FIELD", "name": "secret", "operation": "READ_FIELD", "effect": "DENY" }
                    ]
                  },
                  "views": {
                    "list": { "fields": ["title", "secret"], "search": { "fields": ["title", "secret"], "defaultField": "secret" } },
                    "form": { "sections": [{ "label": "信息", "fields": ["title", "secret"] }] }
                  }
                }
                """.trimIndent(),
            ),
        )
        val context = RequestContext.tenant(tenantId, userId, "TENANT_USER")

        // When：按普通用户身份投影 Metadata。
        val projected = registry.raw("Permission Projection", context)

        // Then：受限字段及其列表/表单引用被移除，可见字段标记为只读。
        val fields = projected.getJsonArray("fields")
        assertEquals(listOf("title"), fields.map { (it as JsonObject).getString("name") })
        assertEquals(true, fields.first().let { (it as JsonObject).getBoolean("readOnly") })
        val list = projected.getJsonObject("views").getJsonObject("list")
        assertEquals(listOf("title"), list.getJsonArray("fields").map { it.toString() })
        assertEquals(listOf("title"), list.getJsonObject("search").getJsonArray("fields").map { it.toString() })
        assertEquals(null, list.getJsonObject("search").getString("defaultField"))
        val form = projected.getJsonObject("views").getJsonObject("form")
        assertEquals(listOf("title"), form.getJsonArray("sections").first().let {
            (it as JsonObject).getJsonArray("fields").map { value -> value.toString() }
        })
    }

    // 场景：数组形式的 Metadata 搜索配置也必须按字段权限裁剪。
    @Test
    fun metadataProjectionSupportsArraySearchConfiguration() {
        // Given：列表搜索字段使用旧版数组形式，并禁止普通用户读取其中一个字段。
        val registry = MetadataRegistry.from(
            JsonObject(
                """
                {
                  "doctype": "Permission Array Search",
                  "table": "test.permission_array_search",
                  "fields": [
                    { "name": "title", "type": "Text" },
                    { "name": "secret", "type": "Text" }
                  ],
                  "permissions": {
                    "rules": [
                      { "role": "TENANT_USER", "resource": "FIELD", "name": "secret", "operation": "READ_FIELD", "effect": "DENY" }
                    ]
                  },
                  "views": {
                    "list": { "fields": ["title", "secret"], "search": ["title", "secret"] }
                  }
                }
                """.trimIndent(),
            ),
        )
        val context = RequestContext.tenant(tenantId, userId, "TENANT_USER")

        // When：按普通用户身份投影数组形式的搜索配置。
        val projected = registry.raw("Permission Array Search", context)

        // Then：只保留主体可读取的搜索字段。
        assertEquals(listOf("title"), projected.getJsonObject("views").getJsonObject("list").getJsonArray("search").map { it.toString() })
    }

}
