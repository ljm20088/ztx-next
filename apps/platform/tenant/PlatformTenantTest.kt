package com.ztx.erp.auth

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import io.vertx.pgclient.PgException
import java.util.UUID

class PlatformTenantTest {
    // 场景：租户编码是可修改的业务标识，数据库名只依赖不可变租户 ID。
    @Test
    fun `租户编码与数据库身份相互独立`() {
        // Given：同一租户使用不同业务编码。
        val tenantId = UUID.fromString("3408516e-0b8a-4d46-a4c2-7435c4c90f31")

        // When：生成数据库名并规范化新编码。
        val databaseName = tenantDatabaseName(tenantId)
        val normalizedCode = normalizeTenantCode(" Acme-Global ")

        // Then：数据库名不包含业务编码，编码可独立修改。
        assertEquals("ztx_3408516e0b8a0f31", databaseName)
        assertEquals("acme-global", normalizedCode)
        assertEquals(databaseName, tenantDatabaseName(tenantId))
        assertTrue(databaseName.matches(Regex("ztx_[0-9a-f]{16}")))
        assertTrue(runCatching { normalizeTenantCode("!") }.isFailure)
    }

    // 场景：租户名称更新应去除首尾空白并执行长度校验。
    @Test
    fun `租户名称规范化保留有效名称并拒绝无效长度`() {
        // Given：管理员输入的租户名称可能包含首尾空格或长度不符合要求。
        val validName = "  Acme 精密制造  "

        // When：规范化租户名称。
        val normalizedName = normalizeTenantName(validName)

        // Then：保存名称去除首尾空格，空名称和超长名称均被拒绝。
        assertEquals("Acme 精密制造", normalizedName)
        assertTrue(runCatching { normalizeTenantName(" ") }.isFailure)
        assertTrue(runCatching { normalizeTenantName("A") }.isFailure)
        assertTrue(runCatching { normalizeTenantName("A".repeat(161)) }.isFailure)
    }

    // 场景：数据库名唯一约束冲突不得误报为租户编码冲突。
    @Test
    fun `数据库名唯一冲突应返回独立错误`() {
        // Given：PostgreSQL 报告 database_name 唯一约束冲突。
        val failure = postgresUniqueFailure(
            "uk_platform_tenant_database_name",
            "Key (database_name) already exists",
        )

        // When：转换租户唯一约束错误。
        val mapped = requireNotNull(tenantUniqueConstraintFailure(failure))

        // Then：错误字段和错误码明确指向数据库名。
        assertEquals("databaseName", mapped.field)
        assertEquals("TENANT_DATABASE_NAME_CONFLICT", mapped.code)
    }

    // 场景：租户编码唯一约束冲突保持原有业务错误。
    @Test
    fun `租户编码唯一冲突保持独立错误`() {
        // Given：PostgreSQL 报告 tenant_code 唯一约束冲突。
        val failure = postgresUniqueFailure(
            "uk_platform_tenant_tenant_code",
            "Key (tenant_code) already exists",
        )

        // When：转换租户唯一约束错误。
        val mapped = requireNotNull(tenantUniqueConstraintFailure(failure))

        // Then：错误字段和错误码仍指向租户编码。
        assertEquals("tenant_code", mapped.field)
        assertEquals("TENANT_CODE_CONFLICT", mapped.code)
    }

    // 场景：未识别的唯一约束冲突不能被错误归类为租户编码冲突。
    @Test
    fun `未知唯一约束冲突返回通用错误`() {
        // Given：PostgreSQL 报告另一个未分类的唯一约束冲突。
        val failure = postgresUniqueFailure(
            "uk_platform_tenant_other_value",
            "Key (other_value) already exists",
        )

        // When：转换租户唯一约束错误。
        val mapped = requireNotNull(tenantUniqueConstraintFailure(failure))

        // Then：返回通用唯一冲突，不冒充租户编码错误。
        assertEquals("tenant", mapped.field)
        assertEquals("TENANT_UNIQUE_CONFLICT", mapped.code)
    }

    private fun postgresUniqueFailure(constraint: String, detail: String) = PgException(
        "duplicate key value violates unique constraint \"$constraint\"",
        "ERROR",
        "23505",
        detail,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        constraint,
    )

}
