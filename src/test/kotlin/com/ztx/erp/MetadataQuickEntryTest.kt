package com.ztx.erp

import com.ztx.erp.runtime.MetadataException
import com.ztx.erp.runtime.MetadataRegistry
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class MetadataQuickEntryTest {
    private fun metadata(fields: JsonArray): JsonObject =
        JsonObject()
            .put("doctype", "Quick Entry Sample")
            .put("table", "test.quick_entry_sample")
            .put("referenceTargets", JsonArray().add("Supplier"))
            .put(
                "fields",
                JsonArray()
                    .add(JsonObject().put("name", "title").put("type", "Text"))
                    .add(JsonObject().put("name", "status").put("type", "Select").put("options", JsonArray().add("Active")))
                    .add(JsonObject().put("name", "supplier").put("type", "Link").put("target", "Supplier"))
                    .add(JsonObject().put("name", "locked_value").put("type", "Text").put("readOnly", true)),
            ).put("quickEntry", JsonObject().put("fields", fields))

    // 场景：Quick Entry Metadata 只允许声明有效且可编辑的简单字段。
    @Test
    fun `解析有效的快速创建字段白名单`() {
        // Given：声明文本和字典选择字段作为快速创建字段。
        val definition = MetadataRegistry.from(
            metadata(JsonArray().add("title").add("status")),
        ).get("Quick Entry Sample")

        // When：读取解析后的快速创建字段白名单。
        // Then：按 Metadata 声明顺序保留字段名称。
        assertEquals(listOf("title", "status"), definition.quickEntryFields)
    }

    // 场景：Quick Entry 不得引用未定义字段。
    @Test
    fun `快速创建字段引用未知字段时拒绝 Metadata`() {
        // Given：快速创建配置引用未定义的字段。
        val invalid = metadata(JsonArray().add("missing_field"))

        // When：加载该 Metadata。
        val failure = assertThrows(MetadataException::class.java) {
            MetadataRegistry.from(invalid)
        }

        // Then：在加载阶段指出快速创建字段配置错误。
        assertEquals(true, failure.message!!.contains("未知字段"))
    }

    // 场景：Quick Entry 不允许重复声明字段。
    @Test
    fun `快速创建字段重复时拒绝 Metadata`() {
        // Given：同一字段在快速创建白名单中出现两次。
        val invalid = metadata(JsonArray().add("title").add("title"))

        // When：加载该 Metadata。
        val failure = assertThrows(MetadataException::class.java) {
            MetadataRegistry.from(invalid)
        }

        // Then：拒绝重复字段配置。
        assertEquals(true, failure.message!!.contains("不能重复"))
    }

    // 场景：Quick Entry 不支持 Link 和只读字段。
    @Test
    fun `快速创建不支持关联字段和只读字段`() {
        // Given：分别声明 Link 字段和只读字段作为快速创建字段。
        val linkFailure = assertThrows(MetadataException::class.java) {
            MetadataRegistry.from(metadata(JsonArray().add("supplier")))
        }
        val readOnlyFailure = assertThrows(MetadataException::class.java) {
            MetadataRegistry.from(metadata(JsonArray().add("locked_value")))
        }

        // Then：两种不受支持的字段均在 Metadata 加载阶段被拒绝。
        assertEquals(true, linkFailure.message!!.contains("不支持该字段类型"))
        assertEquals(true, readOnlyFailure.message!!.contains("只读字段"))
    }

    // 场景：Quick Entry 配置结构必须显式使用 fields 数组。
    @Test
    fun `快速创建配置不接受未知属性`() {
        // Given：quickEntry 同时包含未定义的额外属性。
        val invalid = metadata(JsonArray().add("title"))
            .put("quickEntry", JsonObject().put("fields", JsonArray().add("title")).put("enabled", true))

        // When：加载该 Metadata。
        val failure = assertThrows(MetadataException::class.java) {
            MetadataRegistry.from(invalid)
        }

        // Then：拒绝平行或未定义的配置属性。
        assertEquals(true, failure.message!!.contains("只允许 fields"))
    }
}
