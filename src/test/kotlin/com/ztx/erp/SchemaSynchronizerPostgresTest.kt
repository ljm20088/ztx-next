package com.ztx.erp

import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.MetadataResourceLoader
import com.ztx.erp.runtime.SchemaSynchronizer
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestInstance
import org.testcontainers.junit.jupiter.Container
import org.testcontainers.junit.jupiter.Testcontainers
import org.testcontainers.postgresql.PostgreSQLContainer
import java.nio.file.Files
import java.sql.DriverManager

@Testcontainers
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class SchemaSynchronizerPostgresTest {
    companion object {
        @Container
        @JvmField
        val postgres = PostgreSQLContainer("postgres:18.6")
            .withDatabaseName("ztx_schema_test")
            .withUsername("ztx")
            .withPassword("ztx_local_dev_only")
    }

    private lateinit var metadataResources: List<Pair<String, JsonObject>>
    private lateinit var registry: MetadataRegistry
    private lateinit var synchronizer: SchemaSynchronizer

    @BeforeAll
    fun migrateDatabase() {
        Flyway.configure()
            .dataSource(postgres.jdbcUrl, postgres.username, postgres.password)
            .locations("classpath:db/migration")
            .schemas("platform", "pur", "md", "mfg")
            .defaultSchema("platform")
            .load()
            .migrate()
        metadataResources = MetadataResourceLoader.discover(Thread.currentThread().contextClassLoader)
        registry = MetadataRegistry.fromResources(metadataResources)
        synchronizer = SchemaSynchronizer(postgres.jdbcUrl, postgres.username, postgres.password)
    }

    // 场景：PostgreSQL Schema 同步、演进保护、结构漂移与生产只读校验均通过正式测试代码验收。
    @Test
    fun `Schema Synchronizer 应安全同步并拒绝不兼容的数据库结构漂移`() {
        // Given：空白租户数据库已完成 Flyway 迁移，当前 Metadata 是部署基线。
        synchronizer.synchronize(registry)
        synchronizer.validate(registry)

        // When：为 Supplier 增加可选字段，并执行两次同步。
        val withProbe = registryWithSupplierProbe(include = true)
        val addPlan = synchronizer.diff(withProbe)
        assertTrue(addPlan.any { it.description.contains("新增列 md.supplier.ci_schema_probe") })
        synchronizer.synchronize(withProbe)
        synchronizer.synchronize(withProbe)

        // Then：新列已创建且重复 apply 幂等。
        assertEquals("1", scalar(
            "SELECT count(*) FROM information_schema.columns WHERE table_schema='md' AND table_name='supplier' AND column_name='ci_schema_probe' AND data_type='text' AND is_nullable='YES'",
        ))
        assertTrue(synchronizer.diff(withProbe).isEmpty())

        // When：从已部署 Metadata 中删除字段。
        val removePlan = synchronizer.diff(registry)
        assertTrue(removePlan.any { it.description.contains("需要显式迁移：Supplier") })

        // Then：plan 明确要求迁移，apply 不得静默删除已部署字段。
        val removeFailure = assertThrows(IllegalStateException::class.java) {
            synchronizer.synchronize(registry)
        }
        assertTrue(removeFailure.message.orEmpty().contains("删除字段 fields.ci_schema_probe 需要显式迁移"))

        // When：恢复字段定义并将较窄的 VARCHAR 安全扩容为 TEXT。
        synchronizer.synchronize(withProbe)
        execute("ALTER TABLE md.supplier ALTER COLUMN supplier_code TYPE VARCHAR(32)")
        val widenPlan = synchronizer.diff(withProbe)

        // Then：plan 识别安全扩容，apply 后数据库类型为 TEXT。
        assertTrue(widenPlan.any { it.description.contains("安全扩容为 TEXT：md.supplier.supplier_code") })
        synchronizer.synchronize(withProbe)
        assertEquals("text", scalar(
            "SELECT data_type FROM information_schema.columns WHERE table_schema='md' AND table_name='supplier' AND column_name='supplier_code'",
        ))
        synchronizer.validate(withProbe)

        // When：缩小采购订单明细金额字段的数据库精度。
        execute("ALTER TABLE pur.purchase_order_line ALTER COLUMN amount TYPE NUMERIC(20,4)")
        val numericPlan = synchronizer.diff(withProbe)

        // Then：plan 和生产 validate 都必须识别不兼容的精度变化。
        assertTrue(numericPlan.any { it.description.contains("列结构不兼容 pur.purchase_order_line.amount") })
        assertThrows(IllegalStateException::class.java) { synchronizer.validate(withProbe) }
        execute("ALTER TABLE pur.purchase_order_line ALTER COLUMN amount TYPE NUMERIC(20,6)")
        synchronizer.validate(withProbe)

        // When：删除明细的父单据与行号唯一约束。
        execute("ALTER TABLE pur.purchase_order_line DROP CONSTRAINT ix_purchase_order_line_parent_line_no")
        val missingUniquePlan = synchronizer.diff(withProbe)

        // Then：plan、validate 和 apply 均不得忽略或自动重建缺失约束。
        assertTrue(missingUniquePlan.any { it.description.contains("需要显式迁移：缺少约束 pur.purchase_order_line") })
        assertThrows(IllegalStateException::class.java) { synchronizer.validate(withProbe) }
        assertThrows(IllegalStateException::class.java) { synchronizer.synchronize(withProbe) }
        execute(
            "ALTER TABLE pur.purchase_order_line ADD CONSTRAINT ix_purchase_order_line_parent_line_no UNIQUE (purchase_order_id, line_no)",
        )
        synchronizer.validate(withProbe)

        // When：用指向错误目标表的外键替换正确父单据外键。
        execute("ALTER TABLE pur.purchase_order_line DROP CONSTRAINT ix_purchase_order_line_parent_fk")
        execute(
            "ALTER TABLE pur.purchase_order_line ADD CONSTRAINT ci_wrong_parent_fk FOREIGN KEY (purchase_order_id) REFERENCES md.item(id) ON DELETE CASCADE NOT VALID",
        )
        val wrongForeignKeyPlan = synchronizer.diff(withProbe)

        // Then：错误外键不能冒充正确约束，validate 与 apply 都必须拒绝。
        assertTrue(wrongForeignKeyPlan.any { it.description.contains("需要显式迁移：缺少约束 pur.purchase_order_line") })
        assertThrows(IllegalStateException::class.java) { synchronizer.validate(withProbe) }
        assertThrows(IllegalStateException::class.java) { synchronizer.synchronize(withProbe) }
        execute("ALTER TABLE pur.purchase_order_line DROP CONSTRAINT ci_wrong_parent_fk")
        execute(
            "ALTER TABLE pur.purchase_order_line ADD CONSTRAINT ix_purchase_order_line_parent_fk FOREIGN KEY (purchase_order_id) REFERENCES pur.purchase_order(id) ON DELETE CASCADE NOT VALID",
        )
        execute("ALTER TABLE pur.purchase_order_line VALIDATE CONSTRAINT ix_purchase_order_line_parent_fk")
        synchronizer.validate(withProbe)

        // Given：Schema State 与 Flyway 历史已稳定。
        // When：记录只读校验前的数据库状态。
        val schemaStateBefore = schemaStateFingerprint()
        val flywayHistoryBefore = scalar("SELECT count(*) FROM platform.flyway_schema_history WHERE success")

        // When：删除采购订单索引并执行 plan 与生产只读 validate。
        execute("DROP INDEX pur.ix_purchase_order_created")
        val missingIndexPlan = synchronizer.diff(withProbe)

        // Then：plan 只报告需要创建索引，diff 与 validate 均不能修改数据库。
        assertTrue(missingIndexPlan.any { it.description.contains("创建索引 pur.ix_purchase_order_created") })
        assertEquals("t", scalar("SELECT to_regclass('pur.ix_purchase_order_created') IS NULL"))
        assertThrows(IllegalStateException::class.java) { synchronizer.validate(withProbe) }
        assertEquals("t", scalar("SELECT to_regclass('pur.ix_purchase_order_created') IS NULL"))
        assertEquals(schemaStateBefore, schemaStateFingerprint())
        assertEquals(flywayHistoryBefore, scalar("SELECT count(*) FROM platform.flyway_schema_history WHERE success"))

        // When：显式执行开发环境 apply，再次执行生产 validate。
        synchronizer.synchronize(withProbe)

        // Then：缺失索引被恢复，Flyway 历史未变化，生产只读校验通过。
        assertEquals("t", scalar("SELECT to_regclass('pur.ix_purchase_order_created') IS NOT NULL"))
        assertEquals(flywayHistoryBefore, scalar("SELECT count(*) FROM platform.flyway_schema_history WHERE success"))
        synchronizer.validate(withProbe)

        // When：Flyway 位置中出现尚未执行的迁移。
        val pendingDirectory = Files.createTempDirectory("ztx-pending-migration")
        try {
            Files.writeString(pendingDirectory.resolve("V999__ci_pending_migration.sql"), "SELECT 1;")
            val pendingMigration = Flyway.configure()
                .dataSource(postgres.jdbcUrl, postgres.username, postgres.password)
                .locations("classpath:db/migration", "filesystem:${pendingDirectory.toAbsolutePath()}")
                .schemas("platform", "pur", "md", "mfg")
                .defaultSchema("platform")
                .load()

            // Then：生产迁移校验拒绝尚未执行的迁移。
            val pendingFailure = assertThrows(RuntimeException::class.java) {
                validateTenantMigrations(pendingMigration, postgres.databaseName)
            }
            assertTrue(
                pendingFailure.message.orEmpty().contains("Migrations have failed validation") ||
                    pendingFailure.message.orEmpty().contains("待执行 Flyway 迁移"),
            )
        } finally {
            Files.deleteIfExists(pendingDirectory.resolve("V999__ci_pending_migration.sql"))
            Files.deleteIfExists(pendingDirectory)
        }
    }

    private fun registryWithSupplierProbe(include: Boolean): MetadataRegistry {
        val resources = metadataResources.map { (path, source) ->
            val metadata = JsonObject(source.encode())
            if (metadata.getString("doctype") == "Supplier") {
                val fields = metadata.getJsonArray("fields") ?: JsonArray()
                val updatedFields = JsonArray()
                fields.forEach { value ->
                    val field = value as JsonObject
                    if (field.getString("name") != "ci_schema_probe") updatedFields.add(field)
                }
                if (include) {
                    updatedFields.add(
                        JsonObject()
                            .put("name", "ci_schema_probe")
                            .put("label", "CI Schema Probe")
                            .put("type", "Text"),
                    )
                }
                metadata.put("fields", updatedFields)
            }
            path to metadata
        }
        return MetadataRegistry.fromResources(resources)
    }

    private fun execute(sql: String) {
        DriverManager.getConnection(postgres.jdbcUrl, postgres.username, postgres.password).use { connection ->
            connection.createStatement().use { statement -> statement.execute(sql) }
        }
    }

    private fun scalar(sql: String): String =
        DriverManager.getConnection(postgres.jdbcUrl, postgres.username, postgres.password).use { connection ->
            connection.createStatement().use { statement ->
                statement.executeQuery(sql).use { rows ->
                    check(rows.next()) { "SQL 未返回结果：$sql" }
                    rows.getString(1).orEmpty().trim()
                }
            }
        }

    private fun schemaStateFingerprint(): String = scalar(
        "SELECT md5(coalesce(string_agg(doctype || metadata_hash || metadata_snapshot::text || synchronized_at::text, '|' ORDER BY doctype), '')) FROM platform.ztx_schema_state",
    )
}
