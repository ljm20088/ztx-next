package com.ztx.erp.runtime

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path

class DocumentRuntimeArchitectureTest {
    private val projectRoot = Path.of("").toAbsolutePath().normalize()

    // 场景：Document Runtime 核心保持 DocType 无关。
    @Test
    fun `Document Runtime 核心不得依赖具体业务 DocType`() {
        // Given：读取 Runtime 核心实现文件。
        val coreFiles = listOf(
            "src/main/kotlin/com/ztx/erp/runtime/DocumentRuntime.kt",
            "src/main/kotlin/com/ztx/erp/runtime/MetadataRegistry.kt",
            "src/main/kotlin/com/ztx/erp/runtime/DocumentRoutes.kt",
            "src/main/kotlin/com/ztx/erp/runtime/PgDocumentStore.kt",
        ).map { projectRoot.resolve(it) }

        // When：检查核心实现中的业务耦合标识。
        val source = coreFiles.joinToString("\n") { Files.readString(it) }
        val businessCoupling = Regex(
            "Purchase Order|\\\\bSupplier\\\\b|\\\\bItem\\\\b|Work Order|purchase_order|\\\\bsupplier\\\\b|work_order",
            RegexOption.IGNORE_CASE,
        )

        // Then：核心实现不应包含具体 DocType 或业务字段判断。
        assertFalse(businessCoupling.containsMatchIn(source))
    }

    // 场景：应用启动入口不维护固定的 DocType Metadata 清单。
    @Test
    fun `Main 不得维护固定 DocType 元数据资源清单`() {
        // Given：读取应用启动入口。
        val source = Files.readString(projectRoot.resolve("src/main/kotlin/com/ztx/erp/Main.kt"))

        // When：检查固定资源清单和业务模块目录引用。
        val fixedMetadataResources = Regex("metadataResources|/apps/(purchase|master_data)/")

        // Then：Metadata 应由注册机制发现，不由 Main 固定列举。
        assertFalse(fixedMetadataResources.containsMatchIn(source))
    }

    // 场景：DocumentStore 和 DocumentRuntime 不提供默认 DocType 或默认成功的存在性检查。
    @Test
    fun `Document Runtime 不得提供默认 DocType 或默认成功的存在性检查`() {
        // Given：读取 Runtime 与 PostgreSQL Store 实现。
        val sourceFiles = listOf(
            "src/main/kotlin/com/ztx/erp/runtime/PgDocumentStore.kt",
            "src/main/kotlin/com/ztx/erp/runtime/DocumentRuntime.kt",
        ).map { projectRoot.resolve(it) }

        // When：检查默认定义、默认 CRUD 和默认成功检查实现。
        val source = sourceFiles.joinToString("\n") { Files.readString(it) }
        val forbiddenDefaults = Regex(
            "defaultDefinition|fun (create|get|update|list)\\(data: JsonObject|Future\\.succeededFuture\\(true\\)",
        )

        // Then：未实现的 DocType 行为不得通过默认成功或默认定义掩盖。
        assertFalse(forbiddenDefaults.containsMatchIn(source))
    }
}
