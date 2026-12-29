package com.ztx.erp.auth

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class CredentialHasherTest {
    // 场景：密码应以带随机盐的慢哈希保存，且只能验证原密码
    @Test
    fun `密码哈希应验证正确密码并拒绝错误密码`() {
        // Given：用户设置一个符合长度要求的密码。
        val hasher = CredentialHasher()
        val password = "Ztx-secure-2026".toCharArray()

        // When：生成密码哈希并分别验证正确和错误密码。
        val encoded = hasher.hashPassword(password)
        val accepted = hasher.verifyPassword(password, encoded)
        val rejected = hasher.verifyPassword("incorrect-password".toCharArray(), encoded)

        // Then：哈希不包含明文，正确密码通过验证，错误密码被拒绝。
        assertNotEquals(String(password), encoded)
        assertTrue(accepted)
        assertFalse(rejected)
    }

    // 场景：相同密码重复哈希时必须使用不同随机盐
    @Test
    fun `相同密码应生成不同的密码哈希`() {
        // Given：同一个密码被两次独立保存。
        val hasher = CredentialHasher()
        val password = "Ztx-secure-2026".toCharArray()

        // When：分别生成两份密码哈希。
        val first = hasher.hashPassword(password)
        val second = hasher.hashPassword(password)

        // Then：随机盐使哈希不同，但两份哈希都能验证原密码。
        assertNotEquals(first, second)
        assertTrue(hasher.verifyPassword(password, first))
        assertTrue(hasher.verifyPassword(password, second))
    }

    // 场景：会话签发后只保存令牌摘要，原始令牌不可由摘要恢复
    @Test
    fun `会话令牌应使用不可逆摘要验证`() {
        // Given：认证服务签发一个随机会话令牌。
        val hasher = CredentialHasher()
        val issued = hasher.issueSessionToken()

        // When：使用原始令牌和错误令牌分别验证已保存的摘要。
        val accepted = hasher.verifySessionToken(issued.rawToken, issued.tokenHash)
        val rejected = hasher.verifySessionToken("different-token", issued.tokenHash)
        val lookedUpHash = hasher.hashSessionToken(issued.rawToken)

        // Then：原始令牌有效，错误令牌无效，摘要不等于原始令牌。
        assertNotNull(issued.rawToken)
        assertNotEquals(issued.rawToken, issued.tokenHash)
        assertEquals(issued.tokenHash, lookedUpHash)
        assertTrue(accepted)
        assertFalse(rejected)
    }

    // 场景：未知账号使用虚拟哈希执行相同的密码校验路径，但永远不能通过认证
    @Test
    fun `未知账号密码校验应执行虚拟哈希且始终失败`() {
        // Given：用户提交密码，但系统中不存在对应账号的密码哈希。
        val hasher = CredentialHasher()
        val password = "Ztx-secure-2026".toCharArray()

        // When：使用空哈希触发虚拟密码校验。
        val accepted = hasher.verifyPassword(password, null)

        // Then：执行虚拟哈希路径后仍必须拒绝未知账号。
        assertFalse(accepted)
    }

    // 场景：密码长度不足时不得生成可存储的密码哈希
    @Test
    fun `密码不足八个字符时应拒绝哈希`() {
        // Given：用户提交长度不足的密码。
        val hasher = CredentialHasher()

        // When：尝试生成密码哈希。
        val failure = runCatching { hasher.hashPassword("short".toCharArray()) }.exceptionOrNull()

        // Then：密码策略在写入存储前被强制执行。
        assertNotNull(failure)
    }
}
