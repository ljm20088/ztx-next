package com.ztx.erp

import com.ztx.erp.demo.DemoDatasetSafety
import org.junit.jupiter.api.Assertions.assertDoesNotThrow
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class DemoDatasetSafetyTest {
    // 场景：明确指定开发环境时允许运行演示数据任务
    @Test
    fun `开发环境允许执行演示数据任务`() {
        // Given：运行 profile 明确为 dev
        // When：检查演示数据安全边界
        // Then：不应拒绝执行
        assertDoesNotThrow { DemoDatasetSafety.requireDevelopmentProfile("dev") }
    }

    // 场景：生产及其他非开发环境必须拒绝演示数据任务
    @Test
    fun `非开发环境拒绝执行演示数据任务`() {
        // Given：运行 profile 为 prod、test 或未设置
        // When：检查演示数据安全边界
        // Then：必须 fail-closed
        listOf("prod", "test", "staging", "").forEach { profile ->
            assertThrows(IllegalArgumentException::class.java) {
                DemoDatasetSafety.requireDevelopmentProfile(profile)
            }
        }
    }

    // 场景：演示数据只能写入服务端生成的租户数据库
    @Test
    fun `演示数据拒绝写入默认或平台数据库`() {
        // Given：数据库名不是服务端生成的租户数据库名
        // When：检查目标数据库安全边界
        // Then：拒绝写入
        listOf("postgres", "ztx_erp", "ztx_platform", "ztx_t_bad-name;").forEach { databaseName ->
            assertThrows(IllegalArgumentException::class.java) {
                DemoDatasetSafety.requireTenantDatabaseName(databaseName)
            }
        }
    }

    // 场景：合法租户数据库名允许执行演示数据任务
    @Test
    fun `合法租户数据库名允许写入演示数据`() {
        // Given：目标数据库名由租户开通服务生成
        // When：检查目标数据库安全边界
        // Then：允许写入
        assertDoesNotThrow {
            DemoDatasetSafety.requireTenantDatabaseName("ztx_t_acme_12345678")
        }
    }
}
