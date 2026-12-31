package com.ztx.erp.runtime

import java.util.UUID

/**
 * 租户物理数据库名称的唯一规则来源。
 *
 * 新库从不可变租户 UUID 中提取不含 version / variant 标志位的 64 个随机位；旧格式只用于读取和迁移，不再生成。
 */
object TenantDatabaseNames {
    private val supportedName = Regex("^(?:ztx_[0-9a-f]{16}|ztx_[0-9a-f]{8}|ztx_t_[0-9a-f]{8})$")

    fun forTenant(tenantId: UUID): String =
        "ztx_${tenantId.toString().replace("-", "").let { it.take(12) + it.takeLast(4) }}"

    fun isValid(databaseName: String): Boolean = supportedName.matches(databaseName)

    fun requireValid(databaseName: String) {
        require(isValid(databaseName)) { "租户数据库名称不合法" }
    }
}
