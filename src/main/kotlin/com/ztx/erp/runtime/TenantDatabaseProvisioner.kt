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
        val jdbcUrl = jdbcUrl(databaseName)
        Flyway.configure()
            .dataSource(jdbcUrl, databaseUser, databasePassword)
            .locations("classpath:db/migration")
            .schemas("platform", "pur", "md", "mfg")
            .defaultSchema("platform")
            .load()
            .migrate()

        SchemaSynchronizer(jdbcUrl, databaseUser, databasePassword).synchronize(metadataRegistry)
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
        val DATABASE_NAME_PATTERN = Regex("(?:ztx_[0-9a-f]{8}|ztx_t_[0-9a-f]{8})")
    }
}
