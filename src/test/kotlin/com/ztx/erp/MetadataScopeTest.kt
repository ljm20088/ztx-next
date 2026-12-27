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

    // Metadata 不提供物理列映射；字段名必须与数据库列名一致。
    @Test
    fun `字段不得声明数据库列映射`() {
        // Given：DocType 尝试通过 dbColumn 将字段名映射到另一列。
        val metadata = JsonObject(
            """
            {
              "doctype": "Platform Tenant",
              "scope": "platform",
              "table": "platform.tenant",
              "fields": [
                { "name": "tenant_code", "dbColumn": "code", "label": "租户编码", "type": "Text" }
              ]
            }
            """.trimIndent(),
        )

        // When：注册平台 DocType 元数据。
        val failure = assertThrows(MetadataException::class.java) {
            MetadataRegistry.from(metadata)
        }

        // Then：Metadata 加载阶段明确拒绝映射定义。
        org.junit.jupiter.api.Assertions.assertTrue(failure.message!!.contains("不支持 dbColumn"))
    }

}
