package com.ztx.erp.auth

import java.time.Duration

internal object AuthSessionLifetime {
    val duration: Duration = Duration.ofHours(8)
    val seconds: Long = duration.seconds
}

internal object SessionCookie {
    fun read(header: String?, name: String): String? =
        header?.split(';')?.firstNotNullOfOrNull { part ->
            val separator = part.indexOf('=')
            if (separator <= 0 || part.substring(0, separator).trim() != name) null
            else part.substring(separator + 1).trim().takeIf { it.isNotBlank() }
        }

    fun issue(name: String, value: String, path: String, secure: Boolean): String =
        "$name=$value; Path=$path; Max-Age=${AuthSessionLifetime.seconds}; HttpOnly; SameSite=Strict" +
            if (secure) "; Secure" else ""

    fun clear(name: String, path: String, secure: Boolean): String =
        "$name=; Path=$path; Max-Age=0; HttpOnly; SameSite=Strict" +
            if (secure) "; Secure" else ""
}
