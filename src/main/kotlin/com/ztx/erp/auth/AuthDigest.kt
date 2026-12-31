package com.ztx.erp.auth

import java.nio.charset.StandardCharsets
import java.security.MessageDigest

internal object AuthDigest {
    fun sha256Hex(value: String): String =
        MessageDigest.getInstance("SHA-256")
            .digest(value.toByteArray(StandardCharsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
}
