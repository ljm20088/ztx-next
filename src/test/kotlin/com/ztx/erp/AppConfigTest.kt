package com.ztx.erp

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class AppConfigTest {
    // 场景：测试运行配置只配置平台数据库。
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

    // 场景：普通数据库连接参数统一从 YAML 读取。
    @Test
    fun `普通数据库连接参数统一从 YAML 读取`() {
        // Given：只选择 dev 配置，不提供普通数据库配置环境变量。
        val environment = mapOf("ZTX_PROFILE" to "dev")

        // When：加载应用配置。
        val config = AppConfig.load(environment)

        // Then：连接地址、端口、用户名、密码和平台库名均来自 YAML。
        assertEquals(8080, config.httpPort)
        assertEquals("127.0.0.1", config.databaseHost)
        assertEquals(5432, config.databasePort)
        assertEquals("ztx", config.databaseUser)
        assertEquals("ztx_local_dev_only", config.databasePassword)
        assertEquals("ztx_platform", config.platformDatabaseName)
        assertEquals(true, config.metadataHotReloadEnabled)
        assertEquals("apps", config.metadataDirectory)
        assertEquals(false, config.secureCookies)
    }

    // 场景：MFA 加密密钥支持环境变量覆盖。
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

    // 场景：数据库密码优先读取环境变量中的敏感值。
    @Test
    fun `数据库密码应优先使用环境变量中的敏感值`() {
        // Given：dev YAML 有本地默认密码，同时环境提供注入密码。
        val secret = "injected-database-secret"
        val environment = mapOf("ZTX_PROFILE" to "dev", "DATABASE_PASSWORD" to secret)

        // When：加载应用配置。
        val config = AppConfig.load(environment)

        // Then：密码使用环境注入值，其他连接配置仍来自 YAML。
        assertEquals(secret, config.databasePassword)
        assertEquals("127.0.0.1", config.databaseHost)
        assertEquals("ztx", config.databaseUser)
    }

    // 场景：生产环境默认使用只读数据库结构模式。
    @Test
    fun `生产环境默认使用只读数据库结构模式`() {
        // Given：生产密码通过环境变量注入。
        val environment = mapOf(
            "ZTX_PROFILE" to "prod",
            "DATABASE_PASSWORD" to "secret",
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

    // 场景：生产部署任务可显式启用平台数据库迁移。
    @Test
    fun `生产部署任务可显式启用平台数据库迁移`() {
        // Given：部署任务明确授权执行平台数据库迁移。
        val environment = mapOf(
            "ZTX_PROFILE" to "prod",
            "DATABASE_PASSWORD" to "secret",
            "ZTX_FLYWAY_MODE" to "migrate",
        )

        // When：加载部署配置。
        val config = AppConfig.load(environment)

        // Then：仅显式指定时才启用迁移写入模式。
        assertEquals("migrate", config.flywayMode)
    }
    // 场景：生产密码必须由环境变量提供，不能回退到任何 YAML 密码。
    @Test
    fun `生产环境缺少数据库密码环境变量时拒绝启动`() {
        // Given：生产配置意外包含 YAML 密码，但部署环境没有注入密码。
        // When：解析生产数据库密码。
        val failure = assertThrows(IllegalStateException::class.java) {
            AppConfig.resolveDatabasePassword("prod", null, "yaml-password")
        }

        // Then：生产配置不得回退使用 YAML 密码。
        assertEquals("生产环境必须通过 DATABASE_PASSWORD 提供非空数据库密码", failure.message)
    }

    // 场景：生产数据库密码为空白时必须拒绝启动。
    @Test
    fun `生产环境数据库密码为空白时拒绝启动`() {
        // Given：生产环境变量只提供空白密码，YAML 还残留本地密码。
        // When：解析生产数据库密码。
        val failure = assertThrows(IllegalStateException::class.java) {
            AppConfig.resolveDatabasePassword("prod", "  ", "ztx_local_dev_only")
        }

        // Then：空白环境变量不能触发 YAML 回退。
        assertEquals("生产环境必须通过 DATABASE_PASSWORD 提供非空数据库密码", failure.message)
    }

    // 场景：非生产环境显式注入的空密码也必须拒绝。
    @Test
    fun `非生产环境显式空数据库密码时拒绝启动`() {
        // Given：dev 环境变量显式设置了空密码。
        // When：解析数据库密码。
        val failure = assertThrows(IllegalArgumentException::class.java) {
            AppConfig.resolveDatabasePassword("dev", "", "ztx_local_dev_only")
        }

        // Then：显式空值不能被静默忽略并回退到 YAML。
        assertEquals("DATABASE_PASSWORD 不能为空", failure.message)
    }

}
