package com.ztx.erp.runtime

import org.flywaydb.core.Flyway
import java.sql.Connection
import java.sql.DriverManager
import java.sql.SQLException
import java.util.UUID

private val logger = System.getLogger("com.ztx.erp.runtime.TenantDatabaseProvisioner")

/**
 * 租户数据库的基础设施准备：数据库创建、归属验证、Flyway 迁移和 Metadata Schema 同步。
 * 生命周期状态、租户数据和初始化凭据仍由对应 Platform Tenant DocType 负责。
 */
class TenantDatabaseProvisioner(
    private val maintenanceDatabaseJdbcUrl: String,
    private val databaseUser: String,
    private val databasePassword: String,
    private val metadataRegistry: MetadataRegistry,
    private val flywayMode: String = "migrate",
    private val schemaSyncMode: String = "apply",
) {
    fun jdbcUrl(databaseName: String): String {
        TenantDatabaseNames.requireValid(databaseName)
        val prefix = maintenanceDatabaseJdbcUrl.substringBeforeLast('/')
        return "$prefix/$databaseName"
    }

    /**
     * 新建或重试租户数据库时，先验证物理数据库归属，再执行任何 Flyway / Schema 写入。
     * 数据库名碰撞或遗留的未登记数据库均 fail closed。
     */
    fun prepare(databaseName: String, tenantId: UUID) {
        validatePreparationModes(flywayMode, schemaSyncMode)
        withDatabaseNameLock(databaseName) { maintenanceConnection ->
            val created = createDatabaseIfMissing(maintenanceConnection, databaseName)
            verifyDatabaseOwnership(maintenanceConnection, databaseName, tenantId, created)
            prepareExistingUnlocked(databaseName, flywayMode, schemaSyncMode)
        }
    }

    /**
     * 对控制面已登记的租户数据库执行准备。调用方必须先从可信注册表取得 tenantId。
     */
    fun prepareExistingForTenant(
        databaseName: String,
        tenantId: UUID,
        flywayMode: String = "migrate",
        schemaSyncMode: String = "apply",
    ) {
        validatePreparationModes(flywayMode, schemaSyncMode)
        withDatabaseNameLock(databaseName) { maintenanceConnection ->
            verifyDatabaseOwnership(maintenanceConnection, databaseName, tenantId, created = false)
            prepareExistingUnlocked(databaseName, flywayMode, schemaSyncMode)
        }
    }

    /**
     * 对已登记数据库执行迁移和 Schema 同步；该底层入口不负责租户身份验证。
     * 租户开通与运行时受控准备必须分别经 prepare / prepareExistingForTenant 进入。
     */
    fun prepareExisting(
        databaseName: String,
        flywayMode: String = "migrate",
        schemaSyncMode: String = "apply",
    ) {
        validatePreparationModes(flywayMode, schemaSyncMode)
        withDatabaseNameLock(databaseName) {
            prepareExistingUnlocked(databaseName, flywayMode, schemaSyncMode)
        }
    }

    private fun validatePreparationModes(flywayMode: String, schemaSyncMode: String) {
        require(flywayMode in setOf("migrate", "validate")) { "Flyway 模式不合法：$flywayMode" }
        require(schemaSyncMode in setOf("apply", "validate", "plan")) { "Schema 同步模式不合法：$schemaSyncMode" }
    }

    private fun prepareExistingUnlocked(
        databaseName: String,
        flywayMode: String,
        schemaSyncMode: String,
    ) {
        val jdbcUrl = jdbcUrl(databaseName)

        val migration = Flyway.configure()
            .dataSource(jdbcUrl, databaseUser, databasePassword)
            .locations("classpath:db/migration")
            .schemas("platform", "pur", "md", "mfg")
            .defaultSchema("platform")
            .load()
        if (flywayMode == "migrate") {
            migration.migrate()
        } else {
            migration.validate()
            val pending = migration.info().pending()
            require(pending.isEmpty()) {
                "租户数据库存在 ${pending.size} 个待执行 Flyway 迁移：$databaseName"
            }
        }

        val synchronizer = SchemaSynchronizer(jdbcUrl, databaseUser, databasePassword)
        when (schemaSyncMode) {
            "apply" -> synchronizer.synchronize(metadataRegistry)
            "validate" -> synchronizer.validate(metadataRegistry)
            "plan" -> synchronizer.diff(metadataRegistry).forEach { statement ->
                logger.log(System.Logger.Level.INFO, "[{0}]", statement.description)
                if (statement.sql.isNotBlank()) logger.log(System.Logger.Level.INFO, "{0}", statement.sql)
            }
        }
    }

    /** 管理租户数据库连接及事务边界；业务 SQL 仍由对应 DocType 提供。 */
    fun <T> withTransaction(databaseName: String, action: (Connection) -> T): T =
        DriverManager.getConnection(jdbcUrl(databaseName), databaseUser, databasePassword).use { connection ->
            connection.autoCommit = false
            try {
                action(connection).also { connection.commit() }
            } catch (failure: Throwable) {
                runCatching { connection.rollback() }.onFailure(failure::addSuppressed)
                throw failure
            }
        }

    private fun <T> withDatabaseNameLock(databaseName: String, action: (Connection) -> T): T {
        TenantDatabaseNames.requireValid(databaseName)
        return DriverManager.getConnection(maintenanceDatabaseJdbcUrl, databaseUser, databasePassword).use { connection ->
            connection.prepareStatement("SELECT pg_advisory_lock(hashtextextended(?, 0))").use { statement ->
                statement.setString(1, "ztx-tenant-database:$databaseName")
                statement.execute()
            }
            try {
                action(connection)
            } finally {
                connection.prepareStatement("SELECT pg_advisory_unlock(hashtextextended(?, 0))").use { statement ->
                    statement.setString(1, "ztx-tenant-database:$databaseName")
                    statement.execute()
                }
            }
        }
    }

    /** 返回 true 仅表示本次请求成功创建了数据库。 */
    private fun createDatabaseIfMissing(connection: Connection, databaseName: String): Boolean {
        val exists = connection.prepareStatement(
            "SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = ?)",
        ).use { statement ->
            statement.setString(1, databaseName)
            statement.executeQuery().use { rows -> rows.next() && rows.getBoolean(1) }
        }
        if (exists) return false

        return try {
            connection.createStatement().use { statement ->
                statement.execute("CREATE DATABASE \"$databaseName\"")
            }
            true
        } catch (failure: SQLException) {
            if (failure.sqlState == "42P04") false else throw failure
        }
    }

    private fun verifyDatabaseOwnership(
        maintenanceConnection: Connection,
        databaseName: String,
        tenantId: UUID,
        created: Boolean,
    ) {
        val expectedMarker = ownershipMarker(tenantId)
        val currentMarker = maintenanceConnection.prepareStatement(
            "SELECT shobj_description(oid, 'pg_database') FROM pg_database WHERE datname = ?",
        ).use { statement ->
            statement.setString(1, databaseName)
            statement.executeQuery().use { rows ->
                check(rows.next()) { "租户数据库不存在：$databaseName" }
                rows.getString(1)
            }
        }

        if (currentMarker != null) {
            check(currentMarker == expectedMarker) {
                "租户数据库归属冲突：$databaseName 已登记为其他租户"
            }
            verifyTenantInfo(databaseName, tenantId, allowEmpty = true)
            return
        }

        if (!created) {
            // 兼容旧版本：只有已有 tenant_info 明确登记了同一租户 UUID 才允许补写标记。
            verifyTenantInfo(databaseName, tenantId, allowEmpty = false)
        }

        setOwnershipMarker(maintenanceConnection, databaseName, expectedMarker)
    }

    private fun verifyTenantInfo(databaseName: String, tenantId: UUID, allowEmpty: Boolean) {
        val tenantIds = DriverManager.getConnection(jdbcUrl(databaseName), databaseUser, databasePassword).use { connection ->
            val tableExists = connection.prepareStatement(
                "SELECT to_regclass('platform.tenant_info') IS NOT NULL",
            ).use { statement ->
                statement.executeQuery().use { rows -> rows.next() && rows.getBoolean(1) }
            }
            if (!tableExists) {
                check(allowEmpty) { "租户数据库缺少归属记录，拒绝复用：$databaseName" }
                return@use emptyList()
            }
            connection.createStatement().use { statement ->
                statement.executeQuery("SELECT id FROM platform.tenant_info").use { rows ->
                    buildList {
                        while (rows.next()) add(rows.getObject(1, UUID::class.java))
                    }
                }
            }
        }

        check(tenantIds.size <= 1 && tenantIds.all { it == tenantId }) {
            "租户数据库归属冲突：$databaseName 的 tenant_info 与平台注册租户不一致"
        }
        check(allowEmpty || tenantIds.singleOrNull() == tenantId) {
            "租户数据库缺少匹配的归属记录，拒绝复用：$databaseName"
        }
    }

    private fun setOwnershipMarker(connection: Connection, databaseName: String, marker: String) {
        val escapedMarker = marker.replace("'", "''")
        connection.createStatement().use { statement ->
            statement.execute("COMMENT ON DATABASE \"$databaseName\" IS '$escapedMarker'")
        }
    }

    private fun ownershipMarker(tenantId: UUID): String = "ztx:tenant:$tenantId"
}
