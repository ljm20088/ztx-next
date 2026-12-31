package com.ztx.erp.auth

import java.net.InetAddress

/**
 * 认证来源只取 TCP 连接对端地址，不读取 Forwarded / X-Forwarded-For 等请求头。
 * 只有显式配置并校验可信代理链后，才允许扩展代理来源解析。
 */
internal object AuthClientIp {
    private val numericAddress = Regex("[0-9a-fA-F:.]+")

    fun fromRemoteHost(remoteHost: String?): String? {
        val candidate = remoteHost?.trim()
            ?.removePrefix("[")
            ?.removeSuffix("]")
            ?.takeIf { it.isNotEmpty() && numericAddress.matches(it) }
            ?: return null

        return runCatching { InetAddress.getByName(candidate).hostAddress }.getOrNull()
    }
}
