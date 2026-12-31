package com.ztx.erp.runtime

import org.flywaydb.core.Flyway
import java.sql.Connection
import java.sql.DriverManager
import java.sql.SQLException

/**
 * 租户数据库的基础设施准备：数据库创建、Flyway 迁移和 Metadata Schema 同步。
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
        require(databaseName.matches(DATABASE_NAME_PATTERN)) {
            "租户数据库名称不合法"
        }
        val prefix = maintenanceDatabaseJdbcUrl.substringBeforeLast('/')
        return "$prefix/$databaseName"
    }

    fun prepare(databaseName: String) {
        createDatabaseIfMissing(databaseName)
        prepareExisting(databaseName, flywayMode, schemaSyncMode)
    }

    /**
     * 对已登记的租户数据库执行统一准备策略；CLI 与租户开通流程共用迁移和 Schema 同步实现。
     * 数据库登记状态由调用方在控制面校验，避免基础设施层依赖平台业务表结构。
     */
    fun prepareExisting(
        databaseName: String,
        flywayMode: String = "migrate",
        schemaSyncMode: String = "apply",
    ) {
        val jdbcUrl = jdbcUrl(databaseName)
        require(flywayMode in setOf("migrate", "validate")) { "Flyway 模式不合法：$flywayMode" }
        require(schemaSyncMode in setOf("apply", "validate", "plan")) { "Schema 同步模式不合法：$schemaSyncMode" }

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
                println("[${statement.description}]")
                if (statement.sql.isNotBlank()) println(statement.sql)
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

    private fun createDatabaseIfMissing(databaseName: String) {
        jdbcUrl(databaseName)
        DriverManager.getConnection(maintenanceDatabaseJdbcUrl, databaseUser, databasePassword).use { connection ->
            val exists = connection.prepareStatement(
                "SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = ?)",
            ).use { statement ->
                statement.setString(1, databaseName)
                statement.executeQuery().use { rows -> rows.next() && rows.getBoolean(1) }
            }
            if (!exists) {
                try {
                    connection.createStatement().use { statement ->
                        statement.execute("CREATE DATABASE \"$databaseName\"")
                    }
                } catch (failure: SQLException) {
                    if (failure.sqlState != "42P04") throw failure
                }
            }
        }
    }

    private companion object {
        // 新库使用 16 位十六进制后缀；已有 8 位命名在迁移期继续可读，不重命名物理数据库。
        val DATABASE_NAME_PATTERN = Regex("(?:ztx_[0-9a-f]{16}|ztx_[0-9a-f]{8}|ztx_t_[0-9a-f]{8})")
    }
}
