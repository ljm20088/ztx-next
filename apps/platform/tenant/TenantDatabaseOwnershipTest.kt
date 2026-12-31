package com.ztx.erp.auth

import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.TenantDatabaseNames
import com.ztx.erp.runtime.TenantDatabaseProvisioner
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestInstance
import org.testcontainers.junit.jupiter.Container
import org.testcontainers.junit.jupiter.Testcontainers
import org.testcontainers.postgresql.PostgreSQLContainer
import java.sql.DriverManager
import java.util.UUID

@Testcontainers
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class TenantDatabaseOwnershipTest {
    companion object {
        @Container
        @JvmField
        val postgres = PostgreSQLContainer("postgres:18.6")
            .withDatabaseName("postgres")
            .withUsername("ztx")
            .withPassword("ztx_local_dev_only")
    }

    private val createdDatabases = mutableListOf<String>()

    @AfterEach
    fun dropCreatedDatabases() {
        DriverManager.getConnection(postgres.jdbcUrl, postgres.username, postgres.password).use { connection ->
            createdDatabases.forEach { databaseName ->
                connection.prepareStatement(
                    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = ? AND pid <> pg_backend_pid()",
                ).use { statement ->
                    statement.setString(1, databaseName)
                    statement.execute()
                }
                connection.createStatement().use { statement ->
                    statement.execute("DROP DATABASE IF EXISTS \"$databaseName\"")
                }
            }
        }
        createdDatabases.clear()
    }

    // 场景：新租户数据库在执行迁移前写入不可变租户归属标记。
    @Test
    fun `新建租户数据库应先登记物理归属再执行迁移`() {
        // Given：平台维护数据库中不存在目标物理数据库。
        val tenantId = UUID.randomUUID()
        val databaseName = databaseName()
        val provisioner = provisioner()

        // When：通过租户身份执行完整数据库准备。
        provisioner.prepare(databaseName, tenantId)

        // Then：数据库注释包含唯一租户身份，且迁移已经创建 Flyway 历史。
        assertEquals("ztx:tenant:$tenantId", databaseComment(databaseName))
        assertTrue(databaseHasFlywayHistory(databaseName))
    }

    // 场景：已存在数据库登记了其他租户身份时，开通必须在迁移前拒绝。
    @Test
    fun `物理数据库归属不匹配时应在迁移前拒绝复用`() {
        // Given：目标数据库已有 tenant_info，且归属另一租户。
        val registeredTenantId = UUID.fromString("00000000-0000-4000-8000-000000000001")
        val requestedTenantId = UUID.fromString("00000000-0000-4000-8001-000000000001")
        val databaseName = TenantDatabaseNames.forTenant(registeredTenantId).also(createdDatabases::add)
        assertEquals(databaseName, TenantDatabaseNames.forTenant(requestedTenantId))
        createDatabase(databaseName)
        createTenantInfo(databaseName, registeredTenantId)

        // When：尝试将该数据库分配给另一个租户。
        val failure = assertThrows(IllegalStateException::class.java) {
            provisioner().prepareExistingForTenant(
                databaseName,
                requestedTenantId,
                flywayMode = "validate",
                schemaSyncMode = "plan",
            )
        }

        // Then：明确报告归属冲突，且尚未创建 Flyway 历史表。
        assertTrue(failure.message.orEmpty().contains("归属冲突"))
        assertTrue(!databaseHasFlywayHistory(databaseName))
    }

    // 场景：旧版本数据库没有物理标记时，只能凭匹配的 tenant_info 归属记录升级。
    @Test
    fun `旧租户数据库只有身份记录匹配时才允许补写归属标记`() {
        // Given：旧租户数据库存在唯一且匹配的 tenant_info 记录，但没有数据库注释。
        val databaseName = databaseName()
        val tenantId = UUID.randomUUID()
        createDatabase(databaseName)
        createTenantInfo(databaseName, tenantId)

        // When：受控准备验证旧库归属；后续 Flyway validate 因尚未迁移而停止。
        assertThrows(RuntimeException::class.java) {
            provisioner().prepareExistingForTenant(
                databaseName,
                tenantId,
                flywayMode = "validate",
                schemaSyncMode = "plan",
            )
        }

        // Then：旧库身份验证通过后写入归属标记，后续失败不会丢失已确认的身份。
        assertEquals("ztx:tenant:$tenantId", databaseComment(databaseName))
        assertTrue(!databaseHasFlywayHistory(databaseName))
    }

    // 场景：无物理标记且无 tenant_info 身份记录的已有数据库必须拒绝复用。
    @Test
    fun `未登记归属的已有数据库应默认拒绝`() {
        // Given：目标数据库存在，但没有平台租户身份表或归属标记。
        val databaseName = databaseName()
        createDatabase(databaseName)

        // When：尝试将该数据库作为租户数据库准备。
        val failure = assertThrows(IllegalStateException::class.java) {
            provisioner().prepareExistingForTenant(
                databaseName,
                UUID.randomUUID(),
                flywayMode = "validate",
                schemaSyncMode = "plan",
            )
        }

        // Then：在任何迁移之前拒绝复用。
        assertTrue(failure.message.orEmpty().contains("缺少归属记录"))
        assertTrue(!databaseHasFlywayHistory(databaseName))
    }

    private fun provisioner() = TenantDatabaseProvisioner(
        postgres.jdbcUrl,
        postgres.username,
        postgres.password,
        MetadataRegistry.loadAll(),
        flywayMode = "migrate",
        schemaSyncMode = "plan",
    )

    private fun databaseName(): String =
        "ztx_${UUID.randomUUID().toString().replace("-", "").take(16)}".also(createdDatabases::add)

    private fun createDatabase(databaseName: String) {
        DriverManager.getConnection(postgres.jdbcUrl, postgres.username, postgres.password).use { connection ->
            connection.createStatement().use { statement ->
                statement.execute("CREATE DATABASE \"$databaseName\"")
            }
        }
    }

    private fun createTenantInfo(databaseName: String, tenantId: UUID) {
        DriverManager.getConnection(databaseUrl(databaseName), postgres.username, postgres.password).use { connection ->
            connection.createStatement().use { statement ->
                statement.execute("CREATE SCHEMA platform")
                statement.execute(
                    "CREATE TABLE platform.tenant_info (id UUID PRIMARY KEY, code TEXT NOT NULL, name TEXT NOT NULL)",
                )
            }
            connection.prepareStatement(
                "INSERT INTO platform.tenant_info (id, code, name) VALUES (?, 'legacy', 'Legacy Tenant')",
            ).use { statement ->
                statement.setObject(1, tenantId)
                statement.executeUpdate()
            }
        }
    }

    private fun databaseUrl(databaseName: String): String =
        postgres.jdbcUrl.substringBeforeLast('/') + "/" + databaseName

    private fun databaseComment(databaseName: String): String? =
        DriverManager.getConnection(postgres.jdbcUrl, postgres.username, postgres.password).use { connection ->
            connection.prepareStatement(
                "SELECT shobj_description(oid, 'pg_database') FROM pg_database WHERE datname = ?",
            ).use { statement ->
                statement.setString(1, databaseName)
                statement.executeQuery().use { rows -> rows.next(); rows.getString(1) }
            }
        }

    private fun databaseHasFlywayHistory(databaseName: String): Boolean =
        DriverManager.getConnection(databaseUrl(databaseName), postgres.username, postgres.password).use { connection ->
            connection.prepareStatement("SELECT to_regclass('platform.flyway_schema_history') IS NOT NULL").use { statement ->
                statement.executeQuery().use { rows -> rows.next() && rows.getBoolean(1) }
            }
        }
}
