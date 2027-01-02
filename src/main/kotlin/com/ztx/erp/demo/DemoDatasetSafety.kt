package com.ztx.erp.demo

import com.ztx.erp.runtime.TenantDatabaseNames

/**
 * 演示数据只能显式运行在开发环境，并且只能写入服务端生成的租户数据库。
 *
 * 这里采用 fail-closed：profile 缺失、拼写错误或任何非 dev 值均拒绝执行。
 */
object DemoDatasetSafety {
    fun requireDevelopmentProfile(profile: String) {
        require(profile == "dev") {
            "演示数据任务仅允许在 ZTX_PROFILE=dev 的开发环境执行；当前 profile：$profile"
        }
    }

    fun requireLocalDatabaseHost(host: String) {
        require(host in setOf("localhost", "127.0.0.1", "::1")) {
            "演示数据仅允许连接本机 PostgreSQL，拒绝远程数据库：$host"
        }
    }

    fun requirePlatformDatabaseName(databaseName: String) {
        require(databaseName == "ztx_platform") {
            "租户演示数据仅允许用于 ztx_platform 控制面数据库"
        }
    }

    fun requireTenantDatabaseName(databaseName: String) {
        require(TenantDatabaseNames.isValid(databaseName)) {
            "演示数据只允许写入平台注册表中服务端生成的租户数据库"
        }
    }
}
