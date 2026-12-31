package com.ztx.erp

import java.sql.DriverManager
import java.sql.SQLException

private val logger = System.getLogger("com.ztx.erp.DatabaseBootstrap")

/**
 * 开发启动时补建平台控制面数据库。
 * 使用 PostgreSQL 内置 maintenance database 连接，不依赖默认业务数据库。
 */
internal fun ensurePlatformDatabaseExists(config: AppConfig) {
    if (config.profile != "dev") return

    val jdbcUrl = "jdbc:postgresql://${config.databaseHost}:${config.databasePort}/postgres"
    DriverManager.getConnection(jdbcUrl, config.databaseUser, config.databasePassword).use { connection ->
        val exists = connection.prepareStatement(
            "SELECT 1 FROM pg_database WHERE datname = ?",
        ).use { statement ->
            statement.setString(1, config.platformDatabaseName)
            statement.executeQuery().use { result -> result.next() }
        }
        if (exists) return

        try {
            connection.createStatement().use { statement ->
                statement.execute(createPlatformDatabaseSql(config.platformDatabaseName))
            }
            logger.log(System.Logger.Level.INFO, "已创建平台控制面数据库：${config.platformDatabaseName}")
        } catch (failure: SQLException) {
            // 多个开发进程同时启动时，允许其中一个进程先完成 CREATE DATABASE。
            if (failure.sqlState != "42P04") throw failure
        }
    }
}

internal fun createPlatformDatabaseSql(databaseName: String): String {
    require(databaseName.matches(Regex("[a-z][a-z0-9_]{0,62}"))) {
        "平台控制面数据库名只能包含小写字母、数字和下划线，且以字母开头"
    }
    require(databaseName != "postgres") {
        "平台控制面数据库不能使用 PostgreSQL maintenance database：postgres"
    }
    return "CREATE DATABASE \"$databaseName\""
}
