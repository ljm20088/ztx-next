package com.ztx.erp

import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.SchemaPlanner
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class SchemaPlannerTest {
    @Test
    fun `元数据应生成主表子表和索引结构计划`() {
        val plan = SchemaPlanner().plan(MetadataRegistry.loadAll()).joinToString("\n") { it.sql }
        assertTrue(plan.contains("CREATE TABLE IF NOT EXISTS \"mtn\".\"maintenance_request\""))
        assertTrue(plan.contains("CREATE TABLE IF NOT EXISTS \"mtn\".\"maintenance_request_task\""))
        assertTrue(plan.contains("NUMERIC(12,6)"))
        assertTrue(plan.contains("FOREIGN KEY (\"maintenance_request_id\")"))
    }
}
