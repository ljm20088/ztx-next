package com.ztx.erp

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class AppConfigTest {
    // 加载测试运行场景配置
    @Test
    fun `加载测试运行场景配置时应使用独立数据库`() {
        // Given：指定 test 运行场景。
        val environment = mapOf("ZTX_PROFILE" to "test")

        // When：加载 application 配置。
        val config = AppConfig.load(environment)

        // Then：测试场景使用独立数据库和随机端口。
        assertEquals("test", config.profile)
        assertEquals("ZTX ERP", config.applicationName)
        assertEquals(0, config.httpPort)
        assertEquals("ztx_erp_test", config.databaseName)
    }

    // 环境变量覆盖开发运行场景配置
    @Test
    fun `环境变量应覆盖开发运行场景配置`() {
        // Given：dev 场景使用默认配置，并指定端口覆盖值。
        val environment = mapOf("ZTX_PROFILE" to "dev", "ZTX_HTTP_PORT" to "8181")

        // When：加载 application 配置。
        val config = AppConfig.load(environment)

        // Then：仅指定的配置项被覆盖。
        assertEquals(8181, config.httpPort)
        assertEquals("ztx_erp", config.databaseName)
    }
}
