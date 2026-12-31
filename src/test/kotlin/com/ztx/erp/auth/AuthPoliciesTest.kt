package com.ztx.erp.auth

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class AuthPoliciesTest {
    // 场景：平台与租户认证共用相同的密码策略。
    @Test
    fun passwordPolicyRequiresLettersDigitsAndMinimumLength() {
        // Given：准备符合和不符合策略的密码样本。
        val valid = "CorrectPass123"
        val tooShort = "Abc123"
        val noDigits = "OnlyLetters"
        val noLetters = "12345678"

        // When：逐一验证密码策略。
        val results = listOf(valid, tooShort, noDigits, noLetters).map(PasswordPolicy::isValid)

        // Then：仅接受同时包含字母、数字且达到最小长度的密码。
        assertEquals(listOf(true, false, false, false), results)
    }

    // 场景：认证摘要在平台与租户之间保持一致且稳定。
    @Test
    fun authDigestUsesStableSha256Hex() {
        // Given：准备固定输入。
        val input = "test"

        // When：计算认证摘要。
        val digest = AuthDigest.sha256Hex(input)

        // Then：返回固定长度的 SHA-256 十六进制摘要。
        assertEquals("9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08", digest)
        assertEquals(64, digest.length)
    }

    // 场景：Cookie 读取只解析指定名称，并保留令牌内容。
    @Test
    fun sessionCookieReadsOnlyRequestedCookie() {
        // Given：准备包含多个 Cookie 的请求头。
        val header = "other=1; ztx_platform_session=locator.token.value; ztx_tenant_session=tenant.token"

        // When：分别读取平台 Cookie 和租户 Cookie。
        val platform = SessionCookie.read(header, "ztx_platform_session")
        val tenant = SessionCookie.read(header, "ztx_tenant_session")
        val missing = SessionCookie.read(header, "unknown")

        // Then：正确隔离 Cookie 名称，并对缺失项返回 null。
        assertEquals("locator.token.value", platform)
        assertEquals("tenant.token", tenant)
        assertNull(missing)
    }

    // 场景：平台和租户 Cookie 的 Max-Age 与数据库会话有效期来自同一 Duration。
    @Test
    fun sessionCookieLifetimeIsSharedByIssueAndClear() {
        // Given：使用共享会话时长生成 Cookie。
        val issued = SessionCookie.issue("ztx_session", "token", "/api/v1", secure = true)
        val cleared = SessionCookie.clear("ztx_session", "/api/v1", secure = true)

        // When：读取共享有效期及 Cookie 属性。
        val maxAge = "Max-Age=${AuthSessionLifetime.seconds}"

        // Then：签发和清理 Cookie 均使用统一属性，时长为八小时。
        assertEquals(28_800L, AuthSessionLifetime.seconds)
        assertTrue(issued.contains(maxAge))
        assertTrue(issued.contains("HttpOnly"))
        assertTrue(issued.contains("SameSite=Strict"))
        assertTrue(issued.endsWith("; Secure"))
        assertTrue(cleared.contains("Max-Age=0"))
        assertTrue(cleared.endsWith("; Secure"))
        assertFalse(issued.contains("Max-Age=0"))
    }

    // 场景：认证来源地址必须规范化为稳定的数值 IP。
    @Test
    fun authClientIpUsesCanonicalNumericPeerAddress() {
        // Given：准备等价 IPv6 表示、IPv4 地址及带括号的 IPv6 地址。
        val compactIpv6 = "::1"
        val expandedIpv6 = "0:0:0:0:0:0:0:1"
        val bracketedIpv6 = "[::1]"
        val ipv4 = "192.0.2.10"

        // When：将连接对端地址转换为认证来源标识。
        val compact = AuthClientIp.fromRemoteHost(compactIpv6)
        val expanded = AuthClientIp.fromRemoteHost(expandedIpv6)
        val bracketed = AuthClientIp.fromRemoteHost(bracketedIpv6)
        val normalizedIpv4 = AuthClientIp.fromRemoteHost(ipv4)

        // Then：等价 IPv6 得到相同标识，IPv4 保持为有效数值地址。
        assertEquals(compact, expanded)
        assertEquals(compact, bracketed)
        assertEquals("192.0.2.10", normalizedIpv4)
    }

    // 场景：认证来源不接受主机名或格式错误的地址。
    @Test
    fun authClientIpRejectsHostnamesAndMalformedAddresses() {
        // Given：准备主机名、空值和非法数值地址。
        val hostname = "attacker.example"
        val blank = " "
        val malformedIpv4 = "999.999.999.999"

        // When：尝试解析这些连接对端地址。
        val results = listOf(hostname, blank, malformedIpv4).map(AuthClientIp::fromRemoteHost)

        // Then：无法可靠识别为数值 IP 的地址一律返回 null。
        assertEquals(listOf(null, null, null), results)
    }
}
