package com.ztx.erp.runtime

import java.util.UUID

/**
 * 单次 Document 请求的可信执行上下文。
 *
 * tenantId/userId 必须由认证与租户解析层注入，不得从请求 Body、Query 或普通 Header 直接信任。
 * tenantId 用于可信租户身份、审计和租户级配置，不作为业务表行级隔离条件；
 * 租户数据隔离由认证层绑定的独立数据库连接保证。
 * requestId 用于日志与错误追踪，不参与授权判断。
 */
data class RequestContext(
    val tenantId: UUID,
    val userId: UUID,
    val requestId: String,
) {
    companion object {
        private val prototypeTenantId = UUID.fromString("00000000-0000-0000-0000-000000000001")
        private val prototypeSystemUserId = UUID.fromString("00000000-0000-0000-0000-000000000002")

        /**
         * 仅供当前无认证原型环境使用。正式环境必须由认证/租户中间件构造上下文。
         */
        fun prototype(requestId: String = UUID.randomUUID().toString()): RequestContext =
            RequestContext(prototypeTenantId, prototypeSystemUserId, requestId)
    }
}
