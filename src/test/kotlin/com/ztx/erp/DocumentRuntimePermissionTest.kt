package com.ztx.erp

import com.ztx.erp.runtime.DocumentRuntime
import com.ztx.erp.runtime.DocumentStore
import com.ztx.erp.runtime.DocumentValidationException
import com.ztx.erp.runtime.MetadataRegistry
import com.ztx.erp.runtime.RequestContext
import io.vertx.core.Future
import io.vertx.core.json.JsonArray
import io.vertx.core.json.JsonObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.lang.reflect.Proxy
import java.util.UUID

class DocumentRuntimePermissionTest {
    private val tenantId = UUID.fromString("00000000-0000-4000-8000-000000000001")
    private val userId = UUID.fromString("00000000-0000-4000-8000-000000000002")
    private val documentId = "00000000-0000-4000-8000-000000000003"

    private fun runtime(rules: String, document: JsonObject): DocumentRuntime {
        val metadata = MetadataRegistry.from(
            JsonObject(
                """
                {
                  "doctype": "Permission Sample",
                  "table": "test.permission_sample",
                  "fields": [
                    { "name": "title", "type": "Text" },
                    { "name": "secret", "type": "Text" }
                  ],
                  "permissions": { "rules": $rules }
                }
                """.trimIndent(),
            ),
        )
        val store = Proxy.newProxyInstance(
            DocumentStore::class.java.classLoader,
            arrayOf(DocumentStore::class.java),
        ) { _, method, arguments ->
            when (method.name) {
                "get" -> Future.succeededFuture(JsonObject(document.encode()))
                "getNumberRule" -> Future.succeededFuture(null)
                "create" -> Future.succeededFuture(JsonObject((arguments[1] as JsonObject).encode()))
                "list" -> Future.succeededFuture(
                    JsonObject()
                        .put("items", JsonArray().add(JsonObject(document.encode())))
                        .put("total", 1)
                        .put("page", 1)
                        .put("pageSize", 20),
                )
                else -> Future.failedFuture("Unexpected DocumentStore call: ${method.name}")
            }
        } as DocumentStore
        return DocumentRuntime(metadata, store)
    }

    // 场景：读取文档时必须剔除当前主体无权读取的字段。
    @Test
    fun getFiltersFieldsDeniedByMetadata() {
        // Given：Metadata 明确禁止普通用户读取 secret 字段。
        val runtime = runtime(
            """[
              { "role": "TENANT_USER", "resource": "FIELD", "name": "secret", "operation": "READ_FIELD", "effect": "DENY" }
            ]""",
            JsonObject().put("id", documentId).put("title", "公开标题").put("secret", "机密"),
        )
        val context = RequestContext.tenant(tenantId, userId, "TENANT_USER")

        // When：普通用户读取完整文档。
        val result = runtime.get("Permission Sample", documentId, context).toCompletionStage().toCompletableFuture().join()

        // Then：可读字段保留，受限字段从响应中移除。
        assertTrue(result!!.containsKey("title"))
        assertFalse(result.containsKey("secret"))
    }

    // 场景：文档级 ALLOW 不能覆盖字段级 DENY。
    @Test
    fun createRejectsFieldExplicitlyDeniedForUser() {
        // Given：普通用户获准创建此 DocType，但 secret 字段明确禁止写入。
        val runtime = runtime(
            """[
              { "role": "TENANT_USER", "resource": "DOCUMENT", "operation": "CREATE", "effect": "ALLOW" },
              { "role": "TENANT_USER", "resource": "FIELD", "name": "secret", "operation": "WRITE_FIELD", "effect": "DENY" }
            ]""",
            JsonObject(),
        )
        val context = RequestContext.tenant(tenantId, userId, "TENANT_USER")

        // When：提交包含受限字段的创建请求。
        val failure = assertThrows(DocumentValidationException::class.java) {
            runtime.create(
                "Permission Sample",
                JsonObject().put("title", "公开标题").put("secret", "不可写"),
                context,
            )
        }

        // Then：字段级 DENY 拒绝写入。
        assertTrue(failure.message!!.contains("拒绝写入字段"))
        assertTrue(failure.code == "PERMISSION_DENIED")
    }
    // 场景：创建成功响应也必须过滤当前主体无权读取的字段。
    @Test
    fun createResponseFiltersFieldsDeniedByMetadata() {
        // Given：普通用户获准创建文档，但不能读取 secret 字段。
        val runtime = runtime(
            """[
              { "role": "TENANT_USER", "resource": "DOCUMENT", "operation": "CREATE", "effect": "ALLOW" },
              { "role": "TENANT_USER", "resource": "FIELD", "name": "secret", "operation": "READ_FIELD", "effect": "DENY" }
            ]""",
            JsonObject(),
        )
        val context = RequestContext.tenant(tenantId, userId, "TENANT_USER")

        // When：创建同时包含公开字段和受限字段的文档。
        val result = runtime.create(
            "Permission Sample",
            JsonObject().put("title", "公开标题").put("secret", "不可返回"),
            context,
        ).toCompletionStage().toCompletableFuture().join()

        // Then：创建成功，但响应不得回显受限字段。
        assertTrue(result.containsKey("title"))
        assertFalse(result.containsKey("secret"))
    }

    // 场景：关联搜索和单条 Link 回显不得泄露被禁止读取的显示字段。
    @Test
    fun linkSearchAndLookupHideDeniedDisplayField() {
        // Given：目标 DocType 的显示字段被禁止读取，但编号字段仍可读取。
        val metadata = MetadataRegistry.fromAll(
            listOf(
                JsonObject(
                    """
                    {
                      "doctype": "Permission Target",
                      "table": "test.permission_target",
                      "identifierField": "target_code",
                      "displayField": "secret",
                      "listFields": ["secret", "target_code"],
                      "searchFields": ["secret", "target_code"],
                      "fields": [
                        { "name": "secret", "type": "Text" },
                        { "name": "target_code", "type": "Text", "unique": true }
                      ],
                      "permissions": {
                        "rules": [
                          { "role": "TENANT_USER", "resource": "FIELD", "name": "secret", "operation": "READ_FIELD", "effect": "DENY" }
                        ]
                      }
                    }
                    """.trimIndent(),
                ),
            ),
        )
        val target = JsonObject().put("id", documentId).put("secret", "机密显示名").put("target_code", "TGT-001")
        val store = Proxy.newProxyInstance(
            DocumentStore::class.java.classLoader,
            arrayOf(DocumentStore::class.java),
        ) { _, method, _ ->
            when (method.name) {
                "get" -> Future.succeededFuture(JsonObject(target.encode()))
                "list" -> Future.succeededFuture(
                    JsonObject().put("items", JsonArray().add(JsonObject(target.encode()))).put("total", 1),
                )
                else -> Future.failedFuture("Unexpected DocumentStore call: ${method.name}")
            }
        } as DocumentStore
        val runtime = DocumentRuntime(metadata, store)
        val context = RequestContext.tenant(tenantId, userId, "TENANT_USER")

        // When：搜索关联选项并读取单条关联回显。
        val options = runtime.searchReferences("Permission Target", "", 10, context = context)
            .toCompletionStage().toCompletableFuture().join()
        val option = runtime.getReference("Permission Target", documentId, context)
            .toCompletionStage().toCompletableFuture().join()

        // Then：显示名回退为 ID，允许读取的业务编号仍可作为描述返回。
        assertEquals(documentId, options.getJsonObject(0).getString("label"))
        assertEquals("TGT-001", options.getJsonObject(0).getString("description"))
        assertEquals(documentId, option!!.getString("label"))
        assertEquals("TGT-001", option.getString("description"))
    }

}
