package com.ztx.erp

import com.ztx.erp.runtime.DocumentScope
import com.ztx.erp.runtime.MetadataException
import com.ztx.erp.runtime.MetadataRegistry
import io.vertx.core.json.JsonObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class MetadataScopeTest {
    // 平台 DocType 可以显式声明平台作用域，且不会被默认归入企业租户作用域。
    @Test
    fun `显式平台作用域应解析为 PLATFORM`() {
        // Given：定义一个使用控制面 schema 的平台 DocType。
        val metadata = JsonObject(
            """
            {
              "doctype": "Platform Tenant",
              "scope": "platform",
              "table": "platform.tenant",
              "fields": [
                { "name": "tenant_code", "label": "租户编码", "type": "Text", "required": true }
              ]
            }
            """.trimIndent(),
        )

        // When：通过正式 MetadataRegistry 解析定义。
        val definition = MetadataRegistry.from(metadata).get("Platform Tenant")

        // Then：解析结果明确标记为平台作用域。
        assertEquals(DocumentScope.PLATFORM, definition.scope)
    }

    // 未声明作用域的既有业务 DocType 应保持企业租户作用域，确保兼容。
    @Test
    fun `未声明作用域应默认为 TENANT`() {
        // Given：使用既有格式且没有 scope 字段的企业 DocType。
        val metadata = JsonObject(
            """
            {
              "doctype": "Supplier",
              "table": "md.supplier",
              "fields": [
                { "name": "supplier_name", "label": "供应商名称", "type": "Text", "required": true }
              ]
            }
            """.trimIndent(),
        )

        // When：通过正式 MetadataRegistry 解析定义。
        val definition = MetadataRegistry.from(metadata).get("Supplier")

        // Then：默认作用域保持为企业租户。
        assertEquals(DocumentScope.TENANT, definition.scope)
    }

    // 未知作用域必须在 Metadata 加载阶段拒绝，不能静默回退到任一数据库。
    @Test
    fun `未知作用域应拒绝注册`() {
        // Given：定义一个使用未知 scope 值的 DocType。
        val metadata = JsonObject(
            """
            {
              "doctype": "Invalid Scope",
              "scope": "global",
              "table": "md.invalid_scope",
              "fields": []
            }
            """.trimIndent(),
        )

        // When：尝试通过正式 MetadataRegistry 注册。
        val failure = assertThrows(MetadataException::class.java) {
            MetadataRegistry.from(metadata)
        }

        // Then：错误应明确指向作用域配置。
        org.junit.jupiter.api.Assertions.assertTrue(failure.message!!.contains(".scope"))
    }

    // 平台字段名与控制面物理列名可以不同，避免把通用 name/code 暴露为业务字段。
    @Test
    fun `平台字段应解析显式物理列映射`() {
        // Given：平台租户字段使用领域字段名映射既有控制面列。
        val metadata = JsonObject(
            """
            {
              "doctype": "Platform Tenant",
              "scope": "platform",
              "table": "platform.tenant",
              "fields": [
                { "name": "tenant_code", "dbColumn": "code", "label": "租户编码", "type": "Text", "unique": true },
                { "name": "tenant_name", "dbColumn": "name", "label": "租户名称", "type": "Text" }
              ]
            }
            """.trimIndent(),
        )

        // When：注册平台 DocType 元数据。
        val definition = MetadataRegistry.from(metadata).get("Platform Tenant")

        // Then：领域字段名与物理列名分别保留。
        assertEquals("tenant_code", definition.fields[0].name)
        assertEquals("code", definition.fields[0].dbColumn)
        assertEquals("tenant_name", definition.fields[1].name)
        assertEquals("name", definition.fields[1].dbColumn)
    }

    // 企业 DocType 不得借助 dbColumn 绕过业务字段命名约束。
    @Test
    fun `企业字段不得声明平台物理列映射`() {
        // Given：企业 DocType 尝试声明物理列映射。
        val metadata = JsonObject(
            """
            {
              "doctype": "Supplier",
              "table": "md.supplier",
              "fields": [
                { "name": "supplier_name", "dbColumn": "name", "label": "供应商", "type": "Text" }
              ]
            }
            """.trimIndent(),
        )

        // When：尝试注册企业 DocType。
        val failure = assertThrows(MetadataException::class.java) {
            MetadataRegistry.from(metadata)
        }

        // Then：必须拒绝跨作用域使用物理列映射。
        org.junit.jupiter.api.Assertions.assertTrue(failure.message!!.contains("仅允许平台"))
    }

}
