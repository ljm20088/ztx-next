package com.ztx.erp.auth

import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.TenantDatabaseProvisioner
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class TenantDatabaseProvisionerTest {
    private fun provisioner() = TenantDatabaseProvisioner(
        "jdbc:postgresql://localhost:5432/postgres",
        "ztx",
        "test-password",
        MetadataRegistry.loadAll(),
    )

    // 场景：租户数据库连接地址只允许使用平台生成的数据库名。
    @Test
    fun `租户数据库连接地址由维护库地址和受控数据库名生成`() {
        // Given：平台维护数据库地址和服务端生成的租户数据库名。
        val provisioner = provisioner()

        // When：生成租户数据库连接地址。
        val jdbcUrl = provisioner.jdbcUrl("ztx_t_3408516e")

        // Then：连接地址保留主机端口，只替换数据库名。
        assertEquals("jdbc:postgresql://localhost:5432/ztx_t_3408516e", jdbcUrl)
    }

    // 场景：CLI 与租户开通流程共享同一套受控迁移和 Schema 同步模式。
    @Test
    fun `租户数据库准备拒绝未知迁移与结构同步模式`() {
        // Given：已构造租户数据库准备基础设施。
        val provisioner = provisioner()

        // When：传入未知的 Flyway 迁移模式。
        assertThrows(IllegalArgumentException::class.java) {
            provisioner.prepareExisting("ztx_t_3408516e", flywayMode = "repair")
        }

        // When：传入未知的 Schema 同步模式。
        assertThrows(IllegalArgumentException::class.java) {
            provisioner.prepareExisting("ztx_t_3408516e", schemaSyncMode = "drop")
        }

        // Then：两种未知模式均在建立数据库连接前被拒绝。
    }

    // 场景：租户数据库连接地址拒绝非服务端生成的数据库名。
    @Test
    fun `租户数据库连接地址拒绝不受控数据库名`() {
        // Given：租户数据库名称必须符合服务端生成格式。
        val provisioner = provisioner()

        // When：尝试使用非法数据库名生成连接地址。
        assertThrows(IllegalArgumentException::class.java) { provisioner.jdbcUrl("postgres") }

        // Then：SQL 注入内容也被拒绝。
        assertThrows(IllegalArgumentException::class.java) {
            provisioner.jdbcUrl("ztx_t_3408516e;DROP DATABASE postgres")
        }
    }
}
