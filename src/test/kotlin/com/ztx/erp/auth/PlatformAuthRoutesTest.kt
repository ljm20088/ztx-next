package com.ztx.erp.auth

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class PlatformAuthRoutesTest {
    // 场景：真实回环地址和回环 Host 可以开放首次初始化。
    @Test
    fun `仅真实回环来源和回环 Host 可以初始化`() {
        // Given：请求直接来自 IPv4 或 IPv6 回环地址，Host 也指向回环地址。
        val ipv4 = allowsLoopbackInitialization("127.0.0.1", "127.0.0.1:8080", false)
        val localhost = allowsLoopbackInitialization("127.0.0.1", "localhost:8080", false)
        val ipv6 = allowsLoopbackInitialization("::1", "[::1]:8080", false)

        // When：判断请求是否满足首次初始化来源约束。
        // Then：三种真实回环访问方式均允许初始化。
        assertTrue(ipv4)
        assertTrue(localhost)
        assertTrue(ipv6)
    }

    // 场景：代理转发头、非回环来源和伪造 Host 均不能开放首次初始化。
    @Test
    fun `代理头非回环来源或伪造 Host 必须拒绝初始化`() {
        // Given：请求可能来自代理、外部网络，或使用伪造的 Host。
        val forwarded = allowsLoopbackInitialization("127.0.0.1", "localhost:8080", true)
        val forwardedIp = allowsLoopbackInitialization("192.0.2.10", "localhost:8080", false)
        val spoofedHost = allowsLoopbackInitialization("127.0.0.1", "example.com", false)
        val malformedPort = allowsLoopbackInitialization("127.0.0.1", "localhost:99999", false)

        // When：判断这些请求是否可执行首次初始化。
        // Then：全部拒绝。
        assertFalse(forwarded)
        assertFalse(forwardedIp)
        assertFalse(spoofedHost)
        assertFalse(malformedPort)
    }
}
