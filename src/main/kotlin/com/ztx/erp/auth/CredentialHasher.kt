package com.ztx.erp.auth

import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/**
 * 密码与会话凭据的单向派生工具。
 *
 * 数据库只保存密码派生值和会话令牌摘要；原始会话令牌只在签发时返回一次。
 */
internal class CredentialHasher(
    private val random: SecureRandom = SecureRandom(),
) {
    fun hashPassword(password: CharArray): String {
        require(password.size >= MIN_PASSWORD_LENGTH) { "密码至少需要 8 个字符" }
        val salt = ByteArray(SALT_BYTES).also(random::nextBytes)
        val derived = derivePassword(password, salt, PASSWORD_ITERATIONS)
        return listOf(
            PASSWORD_ALGORITHM,
            PASSWORD_ITERATIONS.toString(),
            ENCODER.encodeToString(salt),
            ENCODER.encodeToString(derived),
        ).joinToString("$")
    }

    fun verifyPassword(password: CharArray, encoded: String?): Boolean {
        // 未知账号使用固定的虚拟 PBKDF2 哈希执行同等工作量，最终仍强制返回 false。
        val effectiveHash = encoded ?: DUMMY_PASSWORD_HASH
        val parts = effectiveHash.split("$")
        if (parts.size != 4 || parts[0] != PASSWORD_ALGORITHM) return false
        val iterations = parts[1].toIntOrNull() ?: return false
        if (iterations !in MIN_PASSWORD_ITERATIONS..MAX_PASSWORD_ITERATIONS) return false
        val salt = decode(parts[2]) ?: return false
        val expected = decode(parts[3]) ?: return false
        if (salt.size != SALT_BYTES || expected.size != DERIVED_BYTES) return false
        val actual = derivePassword(password, salt, iterations)
        val matches = MessageDigest.isEqual(expected, actual)
        return encoded != null && matches
    }

    fun issueSessionToken(): IssuedSessionToken {
        val tokenBytes = ByteArray(SESSION_TOKEN_BYTES).also(random::nextBytes)
        val rawToken = ENCODER.encodeToString(tokenBytes)
        return IssuedSessionToken(rawToken, hashSessionToken(rawToken))
    }

    fun verifySessionToken(rawToken: String, expectedHash: String): Boolean {
        if (rawToken.isBlank()) return false
        val expected = decode(expectedHash) ?: return false
        if (expected.size != SHA256_BYTES) return false
        val actual = MessageDigest.getInstance("SHA-256")
            .digest(rawToken.toByteArray(StandardCharsets.UTF_8))
        return MessageDigest.isEqual(expected, actual)
    }

    fun hashSessionToken(rawToken: String): String =
        ENCODER.encodeToString(
            MessageDigest.getInstance("SHA-256")
                .digest(rawToken.toByteArray(StandardCharsets.UTF_8)),
        )

    private fun derivePassword(password: CharArray, salt: ByteArray, iterations: Int): ByteArray {
        val spec = PBEKeySpec(password, salt, iterations, DERIVED_BYTES * 8)
        return try {
            SecretKeyFactory.getInstance(PASSWORD_ALGORITHM_JCA).generateSecret(spec).encoded
        } finally {
            spec.clearPassword()
        }
    }

    private fun decode(value: String): ByteArray? =
        runCatching { DECODER.decode(value) }.getOrNull()

    companion object {
        private const val PASSWORD_ALGORITHM = "pbkdf2-sha256"
        private const val PASSWORD_ALGORITHM_JCA = "PBKDF2WithHmacSHA256"
        private const val PASSWORD_ITERATIONS = 600_000
        private const val MIN_PASSWORD_ITERATIONS = 100_000
        private const val MAX_PASSWORD_ITERATIONS = 1_000_000
        private const val MIN_PASSWORD_LENGTH = 8
        private const val SALT_BYTES = 16
        private const val DERIVED_BYTES = 32
        private const val SESSION_TOKEN_BYTES = 32
        private const val SHA256_BYTES = 32
        private const val DUMMY_PASSWORD_HASH = "pbkdf2-sha256\$600000\$Q9NKPXIemm3oo9u5RJcDMA\$fd6LZTWWP26u8S4K5RqrWju8mH1EkE7xzU5VQoLcHkM"
        private val ENCODER = Base64.getUrlEncoder().withoutPadding()
        private val DECODER = Base64.getUrlDecoder()
    }
}

internal data class IssuedSessionToken(
    val rawToken: String,
    val tokenHash: String,
)
