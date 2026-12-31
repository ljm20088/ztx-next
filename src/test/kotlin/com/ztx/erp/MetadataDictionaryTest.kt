package com.ztx.erp

import com.ztx.erp.runtime.DocumentScope
import com.ztx.erp.runtime.FieldType
import com.ztx.erp.runtime.MetadataException
import com.ztx.erp.runtime.MetadataRegistry
import io.vertx.core.json.JsonObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class MetadataDictionaryTest {
    // 场景：Select 字段引用租户字典后无需在 Metadata 中重复维护选项。
    @Test
    fun `Select 字段可引用租户字典且不要求在 Metadata 中重复维护选项`() {
        // Given：Metadata 声明一个引用租户字典的 Select 字段。
        val registry = MetadataRegistry.fromAll(
            listOf(
                JsonObject(
                    """
                    {
                      "doctype": "Dictionary Test",
                      "table": "test.dictionary_test",
                      "fields": [
                        {
                          "name": "status",
                          "label": "状态",
                          "type": "Select",
                          "dictionary": "purchase_order_status"
                        }
                      ]
                    }
                    """.trimIndent(),
                ),
            ),
        )

        // When：读取解析后的 Select 字段定义。
        val field = registry.get("Dictionary Test").field("status")!!

        // Then：字典引用保留，选项不在 Metadata 中重复维护。
        assertEquals(FieldType.SELECT, field.type)
        assertEquals("Select", field.type.metadataValue)
        assertEquals("purchase_order_status", field.dictionary)
        assertEquals(emptyList<String>(), field.options)
    }

    // 场景：平台与企业使用独立 Metadata Registry 和数据库字典，不互相读取对方的数据定义。
    @Test
    fun `平台与企业分别加载各自作用域的字典 DocType`() {
        // Given：分别加载平台和企业正式 Metadata。
        val platform = MetadataRegistry.loadPlatformAll()
        val tenant = MetadataRegistry.loadAll()

        // When：读取两个作用域中同名的字典 DocType 和平台租户状态字段。
        val platformDictionary = platform.get("Option Dictionary")
        val tenantDictionary = tenant.get("Option Dictionary")
        val tenantStatus = platform.get("Platform Tenant").field("status")!!

        // Then：字典表、作用域和租户状态字典引用均保持隔离。
        assertEquals(DocumentScope.PLATFORM, platform.scope())
        assertEquals(DocumentScope.TENANT, tenant.scope())
        assertEquals("platform.option_dictionary", platformDictionary.table)
        assertEquals("md.option_dictionary", tenantDictionary.table)
        assertEquals("platform_tenant_status", tenantStatus.dictionary)
        assertEquals("Option Dictionary Item", platformDictionary.children.single().doctype)
    }

    // 场景：字典引用只允许配置在 Select 字段上。
    @Test
    fun `dictionary 只允许用于 Select 字段`() {
        // Given：Text 字段错误地声明了字典引用。
        val invalidMetadata = JsonObject(
            """
            {
              "doctype": "Invalid Dictionary Test",
              "table": "test.invalid_dictionary_test",
              "fields": [
                {
                  "name": "title",
                  "type": "Text",
                  "dictionary": "workflow_status"
                }
              ]
            }
            """.trimIndent(),
        )

        // When：加载包含非法字典配置的 Metadata。
        val failure = runCatching {
            MetadataRegistry.fromAll(listOf(invalidMetadata))
        }.exceptionOrNull()

        // Then：解析阶段必须以 MetadataException 拒绝该定义。
        assertEquals(MetadataException::class.java, failure?.javaClass)
    }

    // 场景：未知字段类型必须在 Metadata 加载阶段失败，而不是延迟到运行时。
    @Test
    fun `未知字段类型应在 Metadata 加载阶段报告字段位置`() {
        // Given：Metadata 声明了当前 Runtime 不支持的字段类型。
        val invalidMetadata = JsonObject(
            """
            {
              "doctype": "Invalid Field Type Test",
              "table": "test.invalid_field_type_test",
              "fields": [
                {
                  "name": "mystery_value",
                  "type": "Mystery"
                }
              ]
            }
            """.trimIndent(),
        )

        // When：加载包含未知字段类型的 Metadata。
        val failure = runCatching {
            MetadataRegistry.fromAll(listOf(invalidMetadata))
        }.exceptionOrNull()

        // Then：加载阶段拒绝定义，并指出具体字段和类型。
        assertEquals(MetadataException::class.java, failure?.javaClass)
        assertTrue(failure?.message.orEmpty().contains("Invalid Field Type Test"))
        assertTrue(failure?.message.orEmpty().contains("mystery_value.type"))
        assertTrue(failure?.message.orEmpty().contains("Mystery"))
    }
}
