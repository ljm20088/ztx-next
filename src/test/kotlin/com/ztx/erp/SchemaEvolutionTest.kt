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

    @Test
    fun supplierAndItemCodeRenameUsesExplicitMigrationAlias() {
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
                .add(JsonObject().put("name", "code").put("type", "Text").put("required", true)),
        )

        assertDoesNotThrow { validator.validate(previous, current) }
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
