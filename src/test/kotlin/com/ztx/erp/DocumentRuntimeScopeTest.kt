package com.ztx.erp

import com.ztx.erp.runtime.DocumentRuntime
import com.ztx.erp.runtime.DocumentScope
import com.ztx.erp.runtime.DocumentStore
import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.RequestContext
import io.vertx.core.json.JsonObject
import org.junit.jupiter.api.Assertions.assertDoesNotThrow
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.lang.reflect.Proxy

class DocumentRuntimeScopeTest {
    private fun registry(scope: String): MetadataRegistry =
        MetadataRegistry.from(
            JsonObject(
                """
                {
                  "doctype": "Scope Sample",
                  "scope": "$scope",
                  "table": "sample.document",
                  "fields": [
                    { "name": "title", "type": "Text" }
                  ]
                }
                """.trimIndent(),
            ),
        )

    private fun unusedStore(): DocumentStore =
        Proxy.newProxyInstance(
            DocumentStore::class.java.classLoader,
            arrayOf(DocumentStore::class.java),
        ) { _, _, _ -> null } as DocumentStore

    // 场景：企业 Runtime 必须拒绝绑定平台 Metadata Registry。
    @Test
    fun tenantRuntimeRejectsPlatformRegistry() {
        // Given：准备平台 scope 的 Registry 和企业默认 Runtime。
        val platformRegistry = registry("platform")
        val store = unusedStore()

        // When：尝试将平台 Registry 注入企业 Runtime。
        val failure = assertThrows(IllegalArgumentException::class.java) {
            DocumentRuntime(platformRegistry, store)
        }

        // Then：Runtime 在初始化阶段拒绝跨 scope 绑定。
        org.junit.jupiter.api.Assertions.assertTrue(failure.message!!.contains("scope 不匹配"))
    }

    // 场景：平台 Runtime 必须拒绝绑定企业 Metadata Registry。
    @Test
    fun platformRuntimeRejectsTenantRegistry() {
        // Given：准备 tenant scope 的 Registry。
        val tenantRegistry = registry("tenant")
        val store = unusedStore()

        // When：尝试将企业 Registry 注入平台 Runtime。
        val failure = assertThrows(IllegalArgumentException::class.java) {
            DocumentRuntime(tenantRegistry, store, expectedScope = DocumentScope.PLATFORM)
        }

        // Then：Runtime 在初始化阶段拒绝跨 scope 绑定。
        org.junit.jupiter.api.Assertions.assertTrue(failure.message!!.contains("scope 不匹配"))
    }

    // 场景：平台 Runtime 不得使用企业请求上下文执行操作。
    @Test
    fun platformRuntimeRejectsTenantContextForActionInvocation() {
        // Given：准备平台 Runtime 与企业请求上下文。
        val runtime = DocumentRuntime(registry("platform"), unusedStore(), expectedScope = DocumentScope.PLATFORM)
        val tenantContext = RequestContext.prototype()

        // When：使用企业上下文调用平台 DocType 操作。
        val failure = assertThrows(IllegalArgumentException::class.java) {
            runtime.invokeAction("Scope Sample", "probe", JsonObject(), tenantContext)
        }

        // Then：Runtime 在分发操作前拒绝跨作用域请求。
        org.junit.jupiter.api.Assertions.assertTrue(failure.message!!.contains("作用域不匹配"))
    }

    // 场景：平台 Runtime 接受平台作用域 Metadata Registry。
    @Test
    fun platformRuntimeAcceptsPlatformRegistry() {
        // Given：准备 platform scope 的 Registry。
        val platformRegistry = registry("platform")
        val store = unusedStore()

        // When：使用明确的平台 scope 创建 Runtime。
        // Then：匹配的 Registry 与 Runtime 可以正常绑定。
        assertDoesNotThrow {
            DocumentRuntime(platformRegistry, store, expectedScope = DocumentScope.PLATFORM)
        }
    }
}
