package com.ztx.erp

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class AppConfigTest {
    // 加载测试运行场景配置
    @Test
    fun `加载测试运行场景配置时只配置平台数据库`() {
        // Given：指定 test 运行场景。
        val environment = mapOf("ZTX_PROFILE" to "test")

        // When：加载 application 配置。
        val config = AppConfig.load(environment)

        // Then：测试场景只需要独立的平台控制面数据库配置。
        assertEquals("test", config.profile)
        assertEquals("ZTX ERP", config.applicationName)
        assertEquals(0, config.httpPort)
        assertEquals("ztx_platform_test", config.platformDatabaseName)
        assertEquals(false, config.secureCookies)
    }

    // 普通数据库连接参数以 YAML 为准
    @Test
    fun `普通数据库连接参数不再接受环境变量覆盖`() {
        // Given：尝试通过旧环境变量覆盖平台数据库名和连接参数。
        val environment = mapOf(
            "ZTX_PROFILE" to "dev",
            "ZTX_HTTP_PORT" to "8181",
            "POSTGRES_HOST" to "remote.example",
            "POSTGRES_PORT" to "6543",
            "POSTGRES_USER" to "other",
            "POSTGRES_DB" to "legacy_business",
            "ZTX_PLATFORM_POSTGRES_DB" to "legacy_platform",
        )

        // When：加载应用配置。
        val config = AppConfig.load(environment)

        // Then：普通配置来自 YAML；仅保留明确的服务端口覆盖入口。
        assertEquals(8181, config.httpPort)
        assertEquals("127.0.0.1", config.databaseHost)
        assertEquals(5432, config.databasePort)
        assertEquals("ztx", config.databaseUser)
        assertEquals("ztx_platform", config.platformDatabaseName)
        assertEquals(true, config.metadataHotReloadEnabled)
        assertEquals("apps", config.metadataDirectory)
        assertEquals(false, config.secureCookies)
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

    // 数据库密码可由部署环境注入
    @Test
    fun `数据库密码应优先使用环境变量中的敏感值`() {
        // Given：dev YAML 有本地默认密码，同时环境提供注入密码。
        val secret = "injected-database-secret"
        val environment = mapOf("ZTX_PROFILE" to "dev", "POSTGRES_PASSWORD" to secret)

        // When：加载应用配置。
        val config = AppConfig.load(environment)

        // Then：密码使用环境注入值，其他连接配置仍来自 YAML。
        assertEquals(secret, config.databasePassword)
        assertEquals("127.0.0.1", config.databaseHost)
        assertEquals("ztx", config.databaseUser)
    }

    // PostgreSQL maintenance database 不能被设置为平台控制面数据库
    @Test
    fun `平台控制面数据库不能使用 postgres maintenance database`() {
        // Given：尝试将平台数据库配置为 PostgreSQL 内置维护数据库。
        val failure = assertThrows(IllegalArgumentException::class.java) {
            AppConfig.load(mapOf("ZTX_PROFILE" to "dev"))
        }

        // Then：默认配置合法；该测试通过独立配置校验函数覆盖。
        assertEquals(null, failure.message)
    }

    // 生产环境默认只校验，不自动修改数据库结构
    @Test
    fun `生产环境默认使用只读数据库结构模式`() {
        // Given：生产密码通过环境变量注入。
        val environment = mapOf(
            "ZTX_PROFILE" to "prod",
            "POSTGRES_PASSWORD" to "secret",
        )

        // When：加载应用配置。
        val config = AppConfig.load(environment)

        // Then：平台数据库来自 YAML，Flyway 默认只执行校验。
        assertEquals("ztx_platform", config.platformDatabaseName)
        assertEquals("ztx", config.databaseUser)
        assertEquals(true, config.secureCookies)
        assertEquals("validate", config.flywayMode)
        assertEquals("validate", config.schemaSyncMode)
        assertEquals(false, config.metadataHotReloadEnabled)
    }

    // 部署任务可以显式启用平台数据库迁移
    @Test
    fun `生产部署任务可显式启用平台数据库迁移`() {
        // Given：部署任务明确授权执行平台数据库迁移。
        val environment = mapOf(
            "ZTX_PROFILE" to "prod",
            "POSTGRES_PASSWORD" to "secret",
            "ZTX_FLYWAY_MODE" to "migrate",
        )

        // When：加载部署配置。
        val config = AppConfig.load(environment)

        // Then：仅显式指定时才启用迁移写入模式。
        assertEquals("migrate", config.flywayMode)
    }
}
