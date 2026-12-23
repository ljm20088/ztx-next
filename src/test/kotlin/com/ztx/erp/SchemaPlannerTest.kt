package com.ztx.erp

import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.SchemaPlanner
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test

class SchemaPlannerTest {
    @Test
    fun `元数据应生成主表子表和索引结构计划`() {
        val plan = SchemaPlanner().plan(MetadataRegistry.loadAll()).joinToString("\n") { it.sql }
        assertTrue(plan.contains("CREATE TABLE IF NOT EXISTS \"mtn\".\"maintenance_request\""))
        assertTrue(plan.contains("CREATE TABLE IF NOT EXISTS \"mtn\".\"maintenance_request_task\""))
        assertTrue(plan.contains("NUMERIC(12,6)"))
        assertTrue(plan.contains("FOREIGN KEY (\"maintenance_request_id\")"))
        assertTrue(plan.contains("\"line_no\" INTEGER NOT NULL"))
        assertTrue(plan.contains("UNIQUE (\"tenant_id\", \"purchase_order_id\", \"line_no\")"))
        assertFalse(plan.contains("\"name\""))
        assertFalse(plan.contains("\"code\""))
    }

    @Test
    fun `新增普通 DocType 仅提供 Metadata 即可生成建表计划`() {
        val registry =
            MetadataRegistry.from(
                JsonObject()
                    .put("doctype", "Metadata Only Document")
                    .put("name", "metadata_only_document")
                    .put("version", 1)
                    .put("table", "ci.metadata_only_document")
                    .put(
                        "fields",
                        JsonArray()
                            .add(JsonObject().put("name", "subject").put("type", "Text").put("required", true))
                            .add(JsonObject().put("name", "description").put("type", "Text")),
                    ),
            )

        val plan = SchemaPlanner().plan(registry).joinToString("\n") { it.sql }

        assertTrue(plan.contains("CREATE TABLE IF NOT EXISTS \"ci\".\"metadata_only_document\""))
        assertTrue(plan.contains("\"subject\" TEXT NOT NULL"))
        assertTrue(plan.contains("\"description\" TEXT"))
    }
}
