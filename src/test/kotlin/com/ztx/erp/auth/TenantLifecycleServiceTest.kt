package com.ztx.erp.auth

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.util.UUID

class TenantLifecycleServiceTest {
    // 场景：租户编码是可修改的业务标识，数据库名只依赖不可变租户 ID。
    @Test
    fun `租户编码与数据库身份相互独立`() {
        // Given：同一租户使用不同业务编码。
        val tenantId = UUID.fromString("3408516e-0b8a-4d46-a4c2-7435c4c90f31")

        // When：生成数据库名并规范化新编码。
        val databaseName = tenantDatabaseName(tenantId)
        val normalizedCode = normalizeTenantCode(" Acme-Global ")

        // Then：数据库名不包含业务编码，编码可独立修改。
        assertEquals("ztx_t_3408516e", databaseName)
        assertEquals("acme-global", normalizedCode)
        assertEquals(databaseName, tenantDatabaseName(tenantId))
        assertTrue(databaseName.matches(Regex("ztx_t_[0-9a-f]{8}")))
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
}
