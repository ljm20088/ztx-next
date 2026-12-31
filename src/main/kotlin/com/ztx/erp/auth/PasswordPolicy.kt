package com.ztx.erp.auth

internal object PasswordPolicy {
    fun isValid(value: String): Boolean =
        value.length >= 8 && value.any(Char::isLetter) && value.any(Char::isDigit)
}
