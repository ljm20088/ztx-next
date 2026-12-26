package com.ztx.erp

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class AppConfigTest {
    // 加载测试运行场景配置
    @Test
    fun `加载测试运行场景配置时应使用独立数据库`() {
        // Given：指定 test 运行场景。
        val environment = mapOf("ZTX_PROFILE" to "test")

        // When：加载 application 配置。
        val config = AppConfig.load(environment)

        // Then：测试场景使用独立业务数据库和独立控制面数据库。
        assertEquals("test", config.profile)
        assertEquals("ZTX ERP", config.applicationName)
        assertEquals(0, config.httpPort)
        assertEquals("ztx_erp_test", config.databaseName)
        assertEquals("ztx_platform_test", config.platformDatabaseName)
        assertEquals(false, config.secureCookies)
    }

    // 环境变量覆盖开发运行场景配置
    @Test
    fun `环境变量应覆盖开发运行场景配置`() {
        // Given：dev 场景使用默认配置，并指定端口覆盖值。
        val environment = mapOf("ZTX_PROFILE" to "dev", "ZTX_HTTP_PORT" to "8181")

        // When：加载 application 配置。
        val config = AppConfig.load(environment)

        // Then：业务和平台数据库各自读取配置，其他配置保持原值。
        assertEquals(8181, config.httpPort)
        assertEquals("ztx_erp", config.databaseName)
        assertEquals("ztx_platform", config.platformDatabaseName)
        assertEquals(true, config.metadataHotReloadEnabled)
        assertEquals("apps", config.metadataDirectory)
        assertEquals(false, config.secureCookies)
    }

    // 平台控制面数据库名允许单独覆盖
    @Test
    fun `平台控制面数据库名应支持独立环境变量覆盖`() {
        // Given：dev 场景指定独立控制面数据库名。
        val environment = mapOf(
            "ZTX_PROFILE" to "dev",
            "ZTX_PLATFORM_POSTGRES_DB" to "ztx_control",
        )

        // When：加载 application 配置。
        val config = AppConfig.load(environment)

        // Then：业务数据库保持不变，控制面使用覆盖后的数据库名。
        assertEquals("ztx_erp", config.databaseName)
        assertEquals("ztx_control", config.platformDatabaseName)
    }

    // MFA 加密密钥可由部署环境安全注入
    @Test
    fun `MFA 加密密钥应支持环境变量覆盖`() {
        // Given：dev 场景提供独立的 MFA 加密密钥。
        val secret = "0123456789abcdef0123456789abcdef"
        val environment = mapOf("ZTX_PROFILE" to "dev", "ZTX_MFA_ENCRYPTION_KEY" to secret)

        // When：加载应用配置。
        val config = AppConfig.load(environment)

        // Then：密钥只从配置入口注入，不使用仓库内置默认值。
        assertEquals(secret, config.mfaEncryptionKey)
    }

    // 平台控制面和业务数据库不能指向同一个数据库
    @Test
    fun `平台控制面数据库不能与业务数据库同名`() {
        // Given：两个数据库配置为同一个名称。
        val environment = mapOf(
            "ZTX_PROFILE" to "dev",
            "ZTX_PLATFORM_POSTGRES_DB" to "ztx_erp",
        )

        // When：加载应用配置。
        val failure = assertThrows(IllegalArgumentException::class.java) {
            AppConfig.load(environment)
        }

        // Then：配置阶段直接拒绝混用控制面和业务数据。
        assertEquals("平台控制面数据库必须与业务数据库分离，不能使用同一个数据库", failure.message)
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

        // When：加载 application 配置。
        val config = AppConfig.load(environment)

        // Then：控制面数据库独立，Flyway 和 Metadata Schema Synchronizer 都只执行校验。
        assertEquals("ztx_platform", config.platformDatabaseName)
        assertEquals(true, config.secureCookies)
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
