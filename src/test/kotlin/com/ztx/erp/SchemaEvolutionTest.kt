package com.ztx.erp

import com.ztx.erp.runtime.MetadataSchemaEvolutionValidator
import com.ztx.erp.runtime.SchemaMigrationRequiredException
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import org.junit.jupiter.api.Assertions.assertDoesNotThrow
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class SchemaEvolutionTest {
    private val validator = MetadataSchemaEvolutionValidator()

    @Test
    fun `新增字段允许由元数据同步器处理`() {
        val previous = metadata()
        val current =
            metadata().put(
                "fields",
                JsonArray()
                    .add(JsonObject().put("name", "subject").put("type", "Text").put("required", true))
                    .add(JsonObject().put("name", "priority").put("type", "Select").put("options", JsonArray().add("Low"))),
            )

        assertDoesNotThrow { validator.validate(previous, current) }
    }

    @Test
    fun `删除字段必须要求显式迁移`() {
        val previous =
            metadata().put(
                "fields",
                JsonArray()
                    .add(JsonObject().put("name", "subject").put("type", "Text").put("required", true))
                    .add(JsonObject().put("name", "priority").put("type", "Text")),
            )
        val current = metadata()

        assertThrows(SchemaMigrationRequiredException::class.java) {
            validator.validate(previous, current)
        }
    }

    @Test
    fun `仅修改 Select 的显示字典不需要数据库迁移`() {
        val previous = metadata().put(
            "fields",
            JsonArray().add(
                JsonObject()
                    .put("name", "priority")
                    .put("type", "Select")
                    .put("options", JsonArray().add("Low").add("High")),
            ),
        )
        val current = metadata().put(
            "fields",
            JsonArray().add(
                JsonObject()
                    .put("name", "priority")
                    .put("type", "Select")
                    .put("dictionary", "priority_level")
                    .put("options", JsonArray().add("Low").add("High")),
            ),
        )

        assertDoesNotThrow { validator.validate(previous, current) }
    }

    @Test
    fun `修改字段类型必须要求显式迁移`() {
        val previous = metadata()
        val current =
            metadata().put(
                "fields",
                JsonArray().add(JsonObject().put("name", "subject").put("type", "Date").put("required", true)),
            )

        assertThrows(SchemaMigrationRequiredException::class.java) {
            validator.validate(previous, current)
        }
    }

    @Test
    fun `删除子表必须要求显式迁移`() {
        val previous =
            metadata().put(
                "children",
                JsonArray().add(
                    JsonObject()
                        .put("name", "lines")
                        .put("table", "pur.test_line")
                        .put("fields", JsonArray().add(JsonObject().put("name", "description").put("type", "Text"))),
                ),
            )

        assertThrows(SchemaMigrationRequiredException::class.java) {
            validator.validate(previous, metadata())
        }
    }

    // 场景：V10 已迁移的通用 code 可以映射到唯一的业务编号字段
    @Test
    fun `通用 code 应允许迁移为明确的业务编号字段`() {
        val previous = metadata().put(
            "fields",
            JsonArray()
                .add(JsonObject().put("name", "subject").put("type", "Text").put("required", true))
                .add(JsonObject().put("name", "code").put("type", "Text").put("required", true)),
        )
        val current = metadata().put(
            "fields",
            JsonArray()
                .add(JsonObject().put("name", "subject").put("type", "Text").put("required", true))
                .add(JsonObject().put("name", "supplier_code").put("type", "Text").put("required", true).put("unique", true)),
        )

        assertDoesNotThrow { validator.validate(previous, current) }
    }

    // 场景：普通业务编号字段改名仍必须要求显式迁移
    @Test
    fun `普通业务编号字段改名必须要求显式迁移`() {
        val previous = metadata().put(
            "fields",
            JsonArray()
                .add(JsonObject().put("name", "subject").put("type", "Text").put("required", true))
                .add(JsonObject().put("name", "supplier_code").put("type", "Text").put("required", true)),
        )
        val current = metadata().put(
            "fields",
            JsonArray()
                .add(JsonObject().put("name", "subject").put("type", "Text").put("required", true))
                .add(JsonObject().put("name", "vendor_number").put("type", "Text").put("required", true)),
        )

        assertThrows(SchemaMigrationRequiredException::class.java) {
            validator.validate(previous, current)
        }
    }

    @Test
    fun childMetadataSnapshotUsesParentFieldInsteadOfRootName() {
        val previous = metadata().put(
            "children",
            JsonArray().add(
                JsonObject()
                    .put("doctype", "Purchase Order Item")
                    .put("parentField", "items")
                    .put("table", "pur.purchase_order_line")
                    .put("fields", JsonArray().add(
                        JsonObject().put("name", "quantity").put("type", "Quantity"),
                    )),
            ),
        )
        val current = metadata().put(
            "children",
            JsonArray().add(
                JsonObject()
                    .put("doctype", "Purchase Order Item")
                    .put("parentField", "items")
                    .put("table", "pur.purchase_order_line")
                    .put("fields", JsonArray().add(
                        JsonObject().put("name", "quantity").put("type", "Quantity"),
                    )),
            ),
        )

        assertDoesNotThrow { validator.validate(previous, current) }
    }

    private fun metadata() =
        JsonObject()
            .put("doctype", "Test Document")
            .put("table", "pur.test_document")
            .put(
                "fields",
                JsonArray().add(
                    JsonObject().put("name", "subject").put("type", "Text").put("required", true),
                ),
            ).put("children", JsonArray())
}
