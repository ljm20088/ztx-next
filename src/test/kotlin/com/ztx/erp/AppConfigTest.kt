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
        assertEquals(true, config.metadataHotReloadEnabled)
        assertEquals("apps", config.metadataDirectory)
    }
    // 生产环境默认只校验，不自动修改数据库结构
    @Test
    fun `生产环境默认使用只读数据库结构模式`() {
        // Given：提供生产环境必需的数据库连接参数。
        val environment = mapOf(
            "ZTX_PROFILE" to "prod",
            "POSTGRES_DB" to "ztx_erp",
            "POSTGRES_USER" to "ztx",
            "POSTGRES_PASSWORD" to "secret",
        )

        // When：加载生产配置。
        val config = AppConfig.load(environment)

        // Then：Flyway 和 Metadata Schema Synchronizer 都只执行校验。
        assertEquals("validate", config.flywayMode)
        assertEquals("validate", config.schemaSyncMode)
        assertEquals(false, config.metadataHotReloadEnabled)
    }

    // 部署任务可以显式启用迁移和结构同步
    @Test
    fun `生产部署任务可显式启用数据库迁移和结构同步`() {
        // Given：部署任务明确授权执行迁移和结构同步。
        val environment = mapOf(
            "ZTX_PROFILE" to "prod",
            "POSTGRES_DB" to "ztx_erp",
            "POSTGRES_USER" to "ztx",
            "POSTGRES_PASSWORD" to "secret",
            "ZTX_FLYWAY_MODE" to "migrate",
            "ZTX_SCHEMA_SYNC_MODE" to "apply",
        )

        // When：加载部署配置。
        val config = AppConfig.load(environment)

        // Then：仅显式指定时才启用写入模式。
        assertEquals("migrate", config.flywayMode)
        assertEquals("apply", config.schemaSyncMode)
    }

}
