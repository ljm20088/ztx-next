package com.ztx.erp

import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.SchemaPlanner
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test

class SchemaPlannerTest {
    // 场景：正式 Metadata 生成主表、有效子表和索引结构计划。
    @Test
    fun `元数据应生成主表、有效子表和索引结构计划`() {
        // Given：加载当前租户正式 Metadata。
        val registry = MetadataRegistry.loadAll()

        // When：生成主表、子表和索引结构计划。
        val plan = SchemaPlanner().plan(registry).joinToString("\n") { it.sql }

        // Then：计划只包含当前 Metadata 声明的结构，并保留业务字段约束。
        assertFalse(plan.contains("CREATE TABLE IF NOT EXISTS \"mtn\".\"maintenance_request\""))
        assertFalse(plan.contains("CREATE TABLE IF NOT EXISTS \"mtn\".\"maintenance_request_task\""))
        assertTrue(plan.contains("NUMERIC(12,6)"))
        assertTrue(plan.contains("\"line_no\" INTEGER NOT NULL"))
        assertTrue(plan.contains("UNIQUE (\"purchase_order_id\", \"line_no\")"))
        assertFalse(plan.contains("\"tenant_id\""))
        assertFalse(plan.contains("\"name\""))
        assertFalse(plan.contains("\"code\""))
    }

    // 场景：新增普通 DocType 只提供 Metadata 即可生成建表计划。
    @Test
    fun `新增普通 DocType 仅提供 Metadata 即可生成建表计划`() {
        // Given：定义只包含普通字段的最小 DocType Metadata。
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

        // When：根据 Metadata 生成建表计划。
        val plan = SchemaPlanner().plan(registry).joinToString("\n") { it.sql }

        // Then：建表计划包含 DocType 表及其字段定义。
        assertTrue(plan.contains("CREATE TABLE IF NOT EXISTS \"ci\".\"metadata_only_document\""))
        assertTrue(plan.contains("\"subject\" TEXT NOT NULL"))
        assertTrue(plan.contains("\"description\" TEXT"))
    }

    // 场景：超长索引名使用稳定哈希避免截断后发生碰撞。
    @Test
    fun longUniqueConstraintNamesShouldNotCollide() {
        // Given：两个唯一字段的约束名在旧 60 字符截断规则下会得到相同前缀。
        val fieldPrefix = "long_attribute_" + "x".repeat(43)
        val firstField = fieldPrefix + "a"
        val secondField = fieldPrefix + "b"
        val registry = MetadataRegistry.from(
            JsonObject()
                .put("doctype", "Long Index Name Document")
                .put("table", "ci.doc")
                .put(
                    "fields",
                    JsonArray()
                        .add(JsonObject().put("name", firstField).put("type", "Text").put("unique", true))
                        .add(JsonObject().put("name", secondField).put("type", "Text").put("unique", true))
                        .add(JsonObject().put("name", "subject").put("type", "Text").put("unique", true)),
                ),
        )

        // When：生成表结构计划并提取唯一约束名称。
        val plan = SchemaPlanner().plan(registry).joinToString("\n") { it.sql }
        val constraintNames = Regex("""CONSTRAINT "([^"]+)" UNIQUE""")
            .findAll(plan)
            .map { it.groupValues[1] }
            .toList()

        // Then：名称互不碰撞且不超过 60 字符；短名称保持原有命名。
        assertEquals(3, constraintNames.size)
        assertEquals(3, constraintNames.distinct().size)
        assertTrue(constraintNames.all { it.length <= 60 })
        assertTrue(constraintNames.contains("ix_doc_unique_subject"))
    }

    // 场景：租户 Schema Planner 不生成平台控制面表结构。
    @Test
    fun `租户 Schema Planner 不得生成平台控制面表结构`() {
        // Given：注册一个映射既有控制面表的 PLATFORM DocType。
        val registry = MetadataRegistry.from(
            JsonObject(
                """
                {
                  "doctype": "Platform Tenant",
                  "scope": "platform",
                  "table": "platform.tenant",
                  "fields": [
                    { "name": "tenant_code", "type": "Text" },
                    { "name": "tenant_name", "type": "Text" }
                  ]
                }
                """.trimIndent(),
            ),
        )

        // When：生成当前租户 Schema 计划。
        val plan = SchemaPlanner().plan(registry).joinToString("\\n") { it.sql }

        // Then：平台控制面表不应被租户 Schema Planner 管理。
        assertFalse(plan.contains("\"platform\".\"tenant\""))
    }

}
