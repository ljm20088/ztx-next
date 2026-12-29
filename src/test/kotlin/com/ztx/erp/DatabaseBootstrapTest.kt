package com.ztx.erp

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class DatabaseBootstrapTest {
    // 场景：平台数据库名合法时生成安全的建库语句。
    @Test
    fun `平台数据库名称合法时应生成带标识符引用的建库语句`() {
        // Given：平台数据库使用受限字符集。
        val databaseName = "ztx_platform"

        // When：生成 PostgreSQL 建库语句。
        val sql = createPlatformDatabaseSql(databaseName)

        // Then：数据库标识符使用双引号包裹。
        assertEquals("CREATE DATABASE \"ztx_platform\"", sql)
    }

    // 场景：平台数据库名非法时拒绝生成建库语句。
    @Test
    fun `平台数据库名称非法时应拒绝生成建库语句`() {
        // Given：数据库名称包含 SQL 标识符边界字符。
        val databaseName = "ztx_platform\"; DROP DATABASE ztx_erp; --"

        // When：尝试生成建库语句。
        val failure = assertThrows(IllegalArgumentException::class.java) {
            createPlatformDatabaseSql(databaseName)
        }

        // Then：非法名称在执行 SQL 前被拒绝。
        assertEquals(
            "平台控制面数据库名只能包含小写字母、数字和下划线，且以字母开头",
            failure.message,
        )
    }

    // 场景：PostgreSQL maintenance database 不能作为平台控制面数据库。
    @Test
    fun `平台数据库不能使用 postgres maintenance database`() {
        // Given：平台数据库名称与 PostgreSQL 内置维护数据库相同。
        val databaseName = "postgres"

        // When：生成建库语句。
        val failure = assertThrows(IllegalArgumentException::class.java) {
            createPlatformDatabaseSql(databaseName)
        }

        // Then：拒绝覆盖或混用维护数据库。
        assertEquals("平台控制面数据库不能使用 PostgreSQL maintenance database：postgres", failure.message)
    }
}
