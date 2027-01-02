package com.ztx.erp

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path

class DockerComposeConfigTest {
    // 场景：本地 PostgreSQL 端口只绑定 loopback，不暴露到所有网络接口。
    @Test
    fun `PostgreSQL Compose 端口仅绑定本机回环地址`() {
        // Given：读取仓库中的 Docker Compose 配置。
        val compose = Files.readString(Path.of("docker-compose.yml"))

        // When：检查 PostgreSQL 端口映射。
        val loopbackBinding = compose.contains("- \"127.0.0.1:5432:5432\"")

        // Then：只允许本机访问，不能保留监听所有网卡的端口映射。
        assertTrue(loopbackBinding)
        assertFalse(compose.contains("- \"5432:5432\""))
    }
}
