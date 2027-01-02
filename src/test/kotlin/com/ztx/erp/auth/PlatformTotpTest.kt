package com.ztx.erp.auth

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import java.nio.ByteBuffer
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

class PlatformTotpTest {
    // 场景：RFC 6238 标准示例验证码应匹配对应计数器。
    @Test
    fun `RFC 6238 示例验证码返回对应计数器`() {
        // Given：RFC 6238 测试密钥在时间戳 59 秒对应验证码 287082。
        val secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"

        // When：按当前时间窗口及允许的相邻窗口校验验证码。
        val matched = matchingTotpCounter(secret, "287082", 59)

        // Then：返回实际匹配的计数器，而不只是布尔值。
        assertEquals(1L, matched)
    }

    // 场景：当前时间窗口内的有效验证码应返回实际计数器。
    @Test
    fun `当前时间窗口验证码返回对应计数器`() {
        // Given：固定时间戳和当前时间窗口的有效动态验证码。
        val now = 1_700_000_000L
        val counter = now / 30
        val code = totpCode(SECRET, counter)

        // When：匹配动态验证码。
        val matched = matchingTotpCounter(SECRET, code, now)

        // Then：返回验证码实际对应的计数器。
        assertEquals(counter, matched)
    }

    // 场景：动态验证码允许前后相邻窗口并返回实际匹配计数器。
    @Test
    fun `允许相邻时间窗口的验证码并返回实际计数器`() {
        // Given：当前时间窗口前后各一个窗口的有效验证码。
        val now = 1_700_000_000L
        val currentCounter = now / 30
        val previousCode = totpCode(SECRET, currentCounter - 1)
        val nextCode = totpCode(SECRET, currentCounter + 1)

        // When：分别匹配相邻窗口验证码。
        val previousMatched = matchingTotpCounter(SECRET, previousCode, now)
        val nextMatched = matchingTotpCounter(SECRET, nextCode, now)

        // Then：返回各自的真实计数器，供持久化层执行防重放比较。
        assertEquals(currentCounter - 1, previousMatched)
        assertEquals(currentCounter + 1, nextMatched)
    }

    // 场景：超出允许时间窗口或格式错误的动态验证码必须拒绝。
    @Test
    fun `拒绝超出允许时间窗口和格式错误的验证码`() {
        // Given：超出前后一个窗口的验证码及非六位数字输入。
        val now = 1_700_000_000L
        val currentCounter = now / 30
        val outsideWindowCode = totpCode(SECRET, currentCounter + 2)

        // When：匹配无效验证码。
        val outsideWindow = matchingTotpCounter(SECRET, outsideWindowCode, now)
        val nonNumeric = matchingTotpCounter(SECRET, "12A456", now)
        val wrongLength = matchingTotpCounter(SECRET, "12345", now)

        // Then：所有无效验证码均不匹配。
        assertNull(outsideWindow)
        assertNull(nonNumeric)
        assertNull(wrongLength)
    }

    private fun totpCode(secret: String, counter: Long): String {
        val mac = Mac.getInstance("HmacSHA1")
        mac.init(SecretKeySpec(decodeBase32(secret), "HmacSHA1"))
        val digest = mac.doFinal(ByteBuffer.allocate(8).putLong(counter).array())
        val offset = digest.last().toInt() and 0x0f
        val binary = ((digest[offset].toInt() and 0x7f) shl 24) or
            ((digest[offset + 1].toInt() and 0xff) shl 16) or
            ((digest[offset + 2].toInt() and 0xff) shl 8) or
            (digest[offset + 3].toInt() and 0xff)
        return (binary % 1_000_000).toString().padStart(6, '0')
    }

    private fun decodeBase32(value: String): ByteArray {
        val alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
        val result = ArrayList<Byte>()
        var buffer = 0
        var bits = 0
        value.forEach { character ->
            val digit = alphabet.indexOf(character)
            require(digit >= 0)
            buffer = (buffer shl 5) or digit
            bits += 5
            if (bits >= 8) {
                result += ((buffer shr (bits - 8)) and 0xff).toByte()
                bits -= 8
            }
        }
        return result.toByteArray()
    }

    private companion object {
        const val SECRET = "JBSWY3DPEHPK3PXP"
    }
}
